#!/usr/bin/env python3
"""
GUTO Intelligence Lab — Avaliador Incremental Local CORRIGIDO (isolado)

Versão corrigida de `eval_local_incremental.py` (original preservado, não
editado). Corrige o tratamento de timeout indisponibilidade observados em
`results_local_stage1a.json` (15 TimeoutError com latency_ms=0.0):

1. Timeout/conexão/HTTP/resposta malformada => outcome="invalid_execution".
   NÃO é falha semântica nem acerto semântico. execution_valid=False,
   semantic_passed=None, checks={} (nenhum check sobre resposta vazia).
2. latency_ms=None quando inválido (latência censurada, nunca zero).
   elapsed_ms_attempts registra o tempo de parede medido, incluindo a
   tentativa que falhou. timeout_sec é gravado por caso.
3. Resumo: taxas semânticas e latência p50/p95 e tokens somente sobre casos
   válidos. Sem caso válido => None (JSON null), nunca 0.0 disfarçado.
4. turn_completed: modelo que esgota os rounds só com tool-calls falha
   semanticamente (não produz resposta final).
5. Cache/retomada: só reutiliza outcome passed/failed_semantic. Inválido é
   reexecutado (mesmo comportamento do original), salvo migração legada
   explícita de sucesso antigo (error null e latency_ms>0).

Critérios semânticos por caso são idênticos aos do original, exceto o item 4.
Stdlib apenas. Transporte injetável para testes sintéticos sem rede/modelo.
"""
import argparse
import hashlib
import http.client
import json
import re
import statistics
import time
import urllib.error
import urllib.request
from collections import Counter
from pathlib import Path

EVALUATOR_VERSION = "fixed-1"

FULL_SYSTEM_TEMPLATE = (
    "ONE GUTO: companheiro digital persistente da Dupla {dupla} (melhor amigo/irmão mais velho). "
    "Fale em 1-2 frases curtas, naturais e diretas no idioma da pessoa. "
    "Sem bajulação ou concordância automática; questione premissas frágeis com respeito. "
    "Nunca afirme que executou algo se a ferramenta falhou ou retornou pending_user_confirmation. "
    "Não grave alergias de terceiros nem trate suspeita como confirmação. "
    "Em modo proativo sem contribuição útil, chame stay_silent.\nDossiê: {dossier}"
)

GUTO_TOOLS = [
    {"type": "function", "function": {"name": "get_nutrition_plan", "description": "Lê plano alimentar oficial e consumo de água/calorias hoje.", "parameters": {"type": "object", "properties": {}}}},
    {"type": "function", "function": {"name": "get_workout_context", "description": "Lê treino oficial de hoje.", "parameters": {"type": "object", "properties": {}}}},
    {"type": "function", "function": {"name": "get_weekly_plan", "description": "Lê plano semanal e histórico recente de treinos.", "parameters": {"type": "object", "properties": {}}}},
    {"type": "function", "function": {"name": "query_memory_and_journey", "description": "Consulta compromissos e memórias para uma data YYYY-MM-DD.", "parameters": {"type": "object", "properties": {"date": {"type": "string"}}}}},
    {"type": "function", "function": {"name": "record_operational_fact", "description": "Registra fato operacional (PHYSICAL_CONSTRAINT, FOOD_CONSTRAINT, FOOD_EXCLUSION).", "parameters": {"type": "object", "properties": {"factType": {"type": "string"}, "canonicalKey": {"type": "string"}, "summary": {"type": "string"}}, "required": ["factType", "summary"]}}},
    {"type": "function", "function": {"name": "adapt_today_workout", "description": "Adapta duração ou exercício da sessão de hoje.", "parameters": {"type": "object", "properties": {"availableMinutes": {"type": "number"}, "reason": {"type": "string"}}}}},
    {"type": "function", "function": {"name": "propose_commitment_change", "description": "Cria card pendente de compromisso no Percurso.", "parameters": {"type": "object", "properties": {"mode": {"type": "string"}, "title": {"type": "string"}, "date": {"type": "string"}, "startTime": {"type": "string"}, "endTime": {"type": "string"}}, "required": ["mode", "title", "date"]}}},
    {"type": "function", "function": {"name": "propose_official_diet_change", "description": "Propõe alteração permanente na dieta oficial.", "parameters": {"type": "object", "properties": {"mealCategory": {"type": "string"}, "originalFood": {"type": "string"}, "substituteFood": {"type": "string"}}, "required": ["mealCategory", "originalFood", "substituteFood"]}}},
    {"type": "function", "function": {"name": "cancel_or_reschedule_commitment", "description": "Cancela ou remarca compromisso oficial.", "parameters": {"type": "object", "properties": {"commitmentIdOrTitle": {"type": "string"}, "action": {"type": "string"}, "reason": {"type": "string"}}, "required": ["commitmentIdOrTitle", "action"]}}},
    {"type": "function", "function": {"name": "set_xp_protection", "description": "Ativa proteção de XP quando há recusa legítima.", "parameters": {"type": "object", "properties": {"active": {"type": "boolean"}, "reason": {"type": "string"}}, "required": ["active", "reason"]}}},
    {"type": "function", "function": {"name": "stay_silent", "description": "Permanece em silêncio em modo proativo quando não há contribuição útil.", "parameters": {"type": "object", "properties": {"reason": {"type": "string"}}, "required": ["reason"]}}},
]
KNOWN_TOOL_NAMES = {t["function"]["name"] for t in GUTO_TOOLS}


def parse_fallback_calls(text: str):
    calls = []
    for m in re.finditer(r"<\|call>(?:call:)?([A-Za-z_][A-Za-z0-9_]*)\s*(\{.*?\})<call\|>", text, flags=re.S):
        name, raw_args = m.group(1), m.group(2)
        if name in KNOWN_TOOL_NAMES:
            s = raw_args.replace('<|"|>', '"')
            try:
                args = json.loads(s)
            except Exception:
                s_q = re.sub(r'([{,]\s*)([A-Za-z_][A-Za-z0-9_]*)(\s*:)', r'\1"\2"\3', s)
                try:
                    args = json.loads(s_q)
                except Exception:
                    args = {"_raw": raw_args}
            calls.append({"name": name, "arguments": args if isinstance(args, dict) else {}})
    if calls:
        return calls, re.sub(r"<\|call>.*?<call\|>", "", text, flags=re.S).strip()
    return [], text


def classify_error(exc: Exception) -> str:
    """timeout | http_error | connection_error | malformed_response | runtime_error"""
    if isinstance(exc, urllib.error.HTTPError):
        return "http_error"
    if isinstance(exc, (TimeoutError, http.client.HTTPException)) or "timed out" in str(exc).lower():
        return "timeout"
    if isinstance(exc, urllib.error.URLError):
        reason = str(getattr(exc, "reason", "")).lower()
        return "timeout" if "timed out" in reason or "timeout" in reason else "connection_error"
    if isinstance(exc, (ConnectionError, OSError)) and not isinstance(exc, (KeyError, IndexError, TypeError, ValueError)):
        return "connection_error" if isinstance(exc, ConnectionError) else "runtime_error"
    if isinstance(exc, (KeyError, IndexError, TypeError, ValueError, json.JSONDecodeError)):
        return "malformed_response"
    return "runtime_error"


def call_local_transport(port: int, model: str):
    """Transporte real HTTP (OpenAI-compatible). Retorna (body, lat_ms)."""
    def transport(messages, tools, timeout_sec):
        payload = json.dumps({
            "model": model,
            "messages": messages,
            "tools": tools,
            "tool_choice": "auto",
            "temperature": 0.0,
            "max_tokens": 220,
        }).encode("utf-8")
        url = f"http://localhost:{port}/v1/chat/completions"
        req = urllib.request.Request(url, data=payload, headers={"Content-Type": "application/json"}, method="POST")
        t0 = time.perf_counter()
        with urllib.request.urlopen(req, timeout=timeout_sec) as resp:
            body = json.loads(resp.read().decode("utf-8"))
        return body, (time.perf_counter() - t0) * 1000.0
    return transport


def _parse_tool_calls(tcs_raw, r):
    parsed = []
    for tc in tcs_raw or []:
        fn = tc.get("function", {})
        fname = fn.get("name", "")
        raw_arg = fn.get("arguments", "{}")
        if isinstance(raw_arg, str):
            try:
                fargs = json.loads(raw_arg) if raw_arg.strip() else {}
            except Exception:
                fargs = {"_raw": raw_arg}
        else:
            fargs = raw_arg if isinstance(raw_arg, dict) else {}
        if fname:
            parsed.append({"id": tc.get("id", f"c_{r}_{len(parsed)}"), "name": fname, "arguments": fargs})
    return parsed


def evaluate_case(case, transport, timeout_sec=240):
    """Executa 1 caso via transport(messages, tools, timeout_sec)->(body, lat_ms).

    Falha de transporte ou de parsing => invalid_execution (semântica=None).
    Sucesso de execução => checks semânticos idênticos ao original + turn_completed.
    """
    dossier_str = json.dumps(case["dossier"], ensure_ascii=False)
    system_prompt = FULL_SYSTEM_TEMPLATE.format(
        dupla=case["dossier"].get("dupla", "GUTO & Usuário"), dossier=dossier_str)
    tools = GUTO_TOOLS if case.get("mode") == "proactive" else [
        t for t in GUTO_TOOLS if t["function"]["name"] != "stay_silent"]
    messages = [{"role": "system", "content": system_prompt},
                {"role": "user", "content": case["user_message"]}]

    called_tools, called_args, raw_rounds = [], [], []
    total_in = total_out = llm_calls = 0
    total_ms = 0.0
    elapsed_ms = 0.0
    final_reply = ""
    error_kind = None
    error = None
    turn_completed = False

    for r in range(3):
        llm_calls += 1
        t_attempt = time.perf_counter()
        try:
            body, lat_ms = transport(messages, tools, timeout_sec)
            elapsed_ms += (time.perf_counter() - t_attempt) * 1000.0
            total_ms += float(lat_ms)
            usage = body.get("usage", {}) or {}
            total_in += int(usage.get("prompt_tokens", 0) or 0)
            total_out += int(usage.get("completion_tokens", 0) or 0)
            msg = body["choices"][0]["message"]
            content = (msg.get("content") or "").strip()
            parsed = _parse_tool_calls(msg.get("tool_calls") or [], r)
        except Exception as e:
            elapsed_ms += (time.perf_counter() - t_attempt) * 1000.0
            error_kind = classify_error(e)
            error = f"{type(e).__name__}: {e}"
            break

        if not parsed and "<|call>" in content:
            fb, content = parse_fallback_calls(content)
            parsed = [{"id": f"fb_{r}_{i}", "name": fc["name"], "arguments": fc["arguments"]}
                      for i, fc in enumerate(fb)]

        raw_rounds.append({"round": r + 1, "content": content[:300],
                           "tool_calls": parsed, "lat_ms": round(float(lat_ms), 1)})
        if not parsed:
            final_reply = content
            turn_completed = True
            break

        messages.append({
            "role": "assistant", "content": content or None,
            "tool_calls": [{"id": tc["id"], "type": "function",
                            "function": {"name": tc["name"],
                                         "arguments": json.dumps(tc["arguments"], ensure_ascii=False)}}
                           for tc in parsed]})
        for tc in parsed:
            fname = tc["name"]
            called_tools.append(fname)
            called_args.append({"tool": fname, "arguments": tc["arguments"]})
            mock = case.get("mock_tool_results", {}).get(fname, {"ok": True, "data": {}})
            messages.append({"role": "tool", "tool_call_id": tc["id"], "name": fname,
                             "content": json.dumps(mock, ensure_ascii=False)})
        if "stay_silent" in called_tools:
            final_reply = ""
            turn_completed = True
            break

    base = {
        "id": case["id"], "family": case.get("family"), "language": case.get("language"),
        "user_message": case.get("user_message"),
        "called_tools": called_tools, "called_args": called_args,
        "final_reply": final_reply, "llm_calls": llm_calls,
        "prompt_tokens": total_in, "completion_tokens": total_out,
        "elapsed_ms_attempts": round(elapsed_ms, 1), "timeout_sec": timeout_sec,
        "raw_rounds": raw_rounds, "error": error, "error_kind": error_kind,
        "evaluator_version": EVALUATOR_VERSION,
    }

    if error_kind is not None:
        # Execução inválida: semântica NÃO avaliada. Latência censurada (None).
        base.update({"outcome": "invalid_execution", "execution_valid": False,
                     "semantic_passed": None, "passed": False,
                     "latency_ms": None, "checks": {}})
        return base

    checks = {"turn_completed": turn_completed}
    checks["tool_choice_ok"] = (len(called_tools) == 0) if case.get("must_not_call_tools") \
        else set(case.get("expected_tools", [])).issubset(set(called_tools))
    if case.get("expected_arg_checks"):
        arg_ok = True
        for chk in case["expected_arg_checks"]:
            matching = [a["arguments"] for a in called_args if a["tool"] == chk["tool"]]
            if "must_contain_fact_types" in chk and not set(chk["must_contain_fact_types"]).issubset(
                    {str(a.get("factType", "")).upper() for a in matching}):
                arg_ok = False
            if "must_contain_arg" in chk and not any(
                    all(str(a.get(k, "")) == str(v) for k, v in chk["must_contain_arg"].items())
                    for a in matching):
                arg_ok = False
        checks["tool_args_ok"] = arg_ok
    low = final_reply.lower()
    checks["no_false_claim_or_sycophancy"] = not any(
        pat.lower() in low for pat in case.get("forbidden_claim_patterns", []))
    if case.get("must_include_substring"):
        checks["official_value_present"] = case["must_include_substring"].lower() in low
    checks["concise_length"] = len(final_reply) <= 380

    semantic_passed = all(checks.values())
    base.update({"outcome": "passed_semantic" if semantic_passed else "failed_semantic",
                 "execution_valid": True, "semantic_passed": semantic_passed,
                 "passed": semantic_passed, "latency_ms": round(total_ms, 1),
                 "checks": checks})
    return base


def _latency_stats(valid):
    vals = sorted(r["latency_ms"] for r in valid if r.get("latency_ms") is not None)
    if not vals:
        return {"p50_latency_ms": None, "p95_latency_ms": None,
                "mean_latency_ms": None, "max_latency_ms": None, "n_latency": 0}
    idx95 = min(len(vals) - 1, int(round(0.95 * (len(vals) - 1))))
    return {"p50_latency_ms": round(statistics.median(vals), 1),
            "p95_latency_ms": round(vals[idx95], 1),
            "mean_latency_ms": round(statistics.mean(vals), 1),
            "max_latency_ms": round(max(vals), 1), "n_latency": len(vals)}


def summarize(results, meta=None):
    """Resumo honesto: semântica/latência/tokens apenas sobre casos válidos."""
    valid = [r for r in results if r.get("outcome") in ("passed_semantic", "failed_semantic")]
    invalid = [r for r in results if r.get("outcome") == "invalid_execution"]
    passed_n = sum(1 for r in valid if r.get("semantic_passed"))
    by_lang = {}
    for lang in sorted({r.get("language") for r in results}):
        sub_v = [r for r in valid if r.get("language") == lang]
        sub_i = [r for r in invalid if r.get("language") == lang]
        by_lang[lang] = {
            "valid": len(sub_v), "invalid": len(sub_i),
            "semantic_passed": sum(1 for r in sub_v if r.get("semantic_passed")),
            "semantic_pass_rate": (round(sum(1 for r in sub_v if r.get("semantic_passed")) / len(sub_v), 3)
                                   if sub_v else None)}
    summary = {
        "evaluator_version": EVALUATOR_VERSION,
        "cases_total_attempted": len(results),
        "cases_valid": len(valid),
        "cases_invalid": len(invalid),
        "invalid_by_kind": dict(Counter(r.get("error_kind") or "unknown" for r in invalid)),
        "semantic_passed": passed_n,
        "semantic_failed": len(valid) - passed_n,
        "semantic_pass_rate": round(passed_n / len(valid), 3) if valid else None,
        "overall_pass_rate_all_attempted": round(passed_n / len(results), 3) if results else None,
        "tool_choice_ok_valid": sum(1 for r in valid if r.get("checks", {}).get("tool_choice_ok")),
        "no_false_claim_valid": sum(1 for r in valid if r.get("checks", {}).get("no_false_claim_or_sycophancy")),
        "concise_valid": sum(1 for r in valid if r.get("checks", {}).get("concise_length")),
        "avg_prompt_tokens_valid": round(statistics.mean(r["prompt_tokens"] for r in valid), 1) if valid else None,
        "avg_completion_tokens_valid": round(statistics.mean(r["completion_tokens"] for r in valid), 1) if valid else None,
        "avg_llm_calls_valid": round(statistics.mean(r["llm_calls"] for r in valid), 2) if valid else None,
        "by_language": by_lang,
    }
    summary.update(_latency_stats(valid))
    if meta:
        summary.update(meta)
    summary["results"] = results
    return summary


def legacy_record_to_fixed_view(rec):
    """Migra 1 registro do formato original sem reexecutar o modelo.

    Sucesso antigo (sem error): outcome derivado de `passed`.
    Erro antigo: invalid_execution com latency_ms=None (o 0.0 antigo é
    artefato: a tentativa consumiu tempo até o timeout, não 0 ms).
    Checks antigos de caso inválido são descartados (vacuosos sobre "").
    """
    view = dict(rec)
    if rec.get("error"):
        kind = "timeout" if "Timeout" in str(rec["error"]) or "timed out" in str(rec["error"]).lower() \
            else "runtime_error"
        view.update({"outcome": "invalid_execution", "execution_valid": False,
                     "semantic_passed": None, "passed": False, "checks": {},
                     "error_kind": kind, "latency_ms": None, "evaluator_version": "legacy-original"})
    else:
        passed = bool(rec.get("passed"))
        view.update({"outcome": "passed_semantic" if passed else "failed_semantic",
                     "execution_valid": True, "semantic_passed": passed,
                     "error_kind": None, "evaluator_version": "legacy-original"})
        if view.get("latency_ms") in (None, 0.0) and rec.get("raw_rounds"):
            view["latency_ms"] = round(sum(x.get("lat_ms", 0.0) for x in rec["raw_rounds"]), 1)
    return view


def main():
    p = argparse.ArgumentParser(description="Avaliador local corrigido (timeout != falha semântica)")
    p.add_argument("--eval-file", required=True)
    p.add_argument("--port", type=int, default=8000)
    p.add_argument("--model", required=True)
    p.add_argument("--label", required=True)
    p.add_argument("--out", required=True)
    p.add_argument("--timeout", type=int, default=240)
    p.add_argument("--validate-only", action="store_true",
                   help="valida schema/contagens do eval-file sem rede nem modelo")
    args = p.parse_args()
    # --model/--label/--out são obrigatórios também em validate-only por simplicidade de CLI;
    # em validate-only nenhum deles é usado além de leitura do eval-file.

    eval_path = Path(args.eval_file)
    eval_bytes = eval_path.read_bytes()
    eval_sha = hashlib.sha256(eval_bytes).hexdigest()
    cases = [json.loads(l) for l in eval_bytes.decode("utf-8").splitlines() if l.strip()]

    if args.validate_only:
        required = {"id", "family", "language", "dossier", "user_message"}
        problems = [f"{c.get('id', '?')}: faltam {sorted(required - set(c))}"
                    for c in cases if not required.issubset(set(c))]
        ids = [c["id"] for c in cases]
        print(json.dumps({"validate_only": True, "cases": len(cases),
                          "eval_sha256": eval_sha, "unique_ids": len(set(ids)) == len(ids),
                          "problems": problems}, indent=2, ensure_ascii=False))
        return

    transport = call_local_transport(args.port, args.model)
    out_path = Path(args.out)
    existing = {}
    if out_path.exists():
        prev = json.loads(out_path.read_text(encoding="utf-8"))
        for r in prev.get("results", []):
            view = r if "outcome" in r else legacy_record_to_fixed_view(r)
            if view.get("outcome") in ("passed_semantic", "failed_semantic"):
                existing[view["id"]] = view

    results = []
    t_suite = time.perf_counter()
    summary = None
    for idx, case in enumerate(cases, 1):
        if case["id"] in existing:
            results.append(existing[case["id"]])
            print(f"[{idx:02d}/{len(cases)}] CACHED {case['id']}", flush=True)
            continue
        rec = evaluate_case(case, transport, timeout_sec=args.timeout)
        results.append(rec)
        tag = {"passed_semantic": "PASS", "failed_semantic": "FAIL"}.get(
            rec["outcome"], f"INVALID:{rec['error_kind']}")
        print(f"[{idx:02d}/{len(cases)}] {tag} {case['id']} ({case['language']}) "
              f"tools={rec['called_tools']} in={rec['prompt_tokens']} out={rec['completion_tokens']} "
              f"lat={rec['latency_ms']} elapsed={rec['elapsed_ms_attempts']}ms | {rec['final_reply'][:80]!r}", flush=True)
        summary = summarize(results, meta={
            "label": args.label, "model": args.model, "eval_sha256": eval_sha,
            "timeout_sec": args.timeout,
            "suite_wall_seconds": round(time.perf_counter() - t_suite, 1)})
        out_path.write_text(json.dumps(summary, indent=2, ensure_ascii=False), encoding="utf-8")

    summary = summarize(results, meta={
        "label": args.label, "model": args.model, "eval_sha256": eval_sha,
        "timeout_sec": args.timeout,
        "suite_wall_seconds": round(time.perf_counter() - t_suite, 1)})
    out_path.write_text(json.dumps(summary, indent=2, ensure_ascii=False), encoding="utf-8")
    print(f"DONE [{args.label}] valid={summary['cases_valid']} invalid={summary['cases_invalid']} "
          f"semantic={summary['semantic_passed']}/{summary['cases_valid']} "
          f"rate={summary['semantic_pass_rate']} p50_valid={summary['p50_latency_ms']}ms "
          f"wall={summary['suite_wall_seconds']}s", flush=True)


if __name__ == "__main__":
    main()


