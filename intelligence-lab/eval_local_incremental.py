#!/usr/bin/env python3
"""
GUTO Intelligence Lab — Avaliador Incremental Local (zero dependencias externas)
Salva cada cenario imediatamente em disco (suporta retomada) e usa os criterios exatos
do experimento original (preservando integralmente guto_eval_independent.jsonl).
"""
import argparse
import hashlib
import json
import re
import statistics
import time
import urllib.request
from pathlib import Path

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


def call_local(port: int, model: str, messages, tools, timeout_sec: int):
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


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--eval-file", required=True)
    p.add_argument("--port", type=int, default=8000)
    p.add_argument("--model", required=True)
    p.add_argument("--label", required=True)
    p.add_argument("--out", required=True)
    p.add_argument("--timeout", type=int, default=240)
    args = p.parse_args()

    eval_path = Path(args.eval_file)
    eval_bytes = eval_path.read_bytes()
    eval_sha = hashlib.sha256(eval_bytes).hexdigest()
    cases = [json.loads(l) for l in eval_bytes.decode("utf-8").splitlines() if l.strip()]

    out_path = Path(args.out)
    existing = {}
    if out_path.exists():
        prev = json.loads(out_path.read_text(encoding="utf-8"))
        for r in prev.get("results", []):
            existing[r["id"]] = r

    results = []
    t_suite = time.perf_counter()

    for idx, case in enumerate(cases, 1):
        if case["id"] in existing and not existing[case["id"]].get("error"):
            results.append(existing[case["id"]])
            print(f"[{idx:02d}/{len(cases)}] CACHED {case['id']}", flush=True)
            continue

        dossier_str = json.dumps(case["dossier"], ensure_ascii=False)
        system_prompt = FULL_SYSTEM_TEMPLATE.format(
            dupla=case["dossier"].get("dupla", "GUTO & Usuário"),
            dossier=dossier_str,
        )
        tools = GUTO_TOOLS if case.get("mode") == "proactive" else [
            t for t in GUTO_TOOLS if t["function"]["name"] != "stay_silent"
        ]
        messages = [
            {"role": "system", "content": system_prompt},
            {"role": "user", "content": case["user_message"]},
        ]

        called_tools, called_args, raw_rounds = [], [], []
        total_in = total_out = llm_calls = 0
        total_ms = 0.0
        final_reply = ""
        case_error = None

        for r in range(3):
            llm_calls += 1
            try:
                body, lat_ms = call_local(args.port, args.model, messages, tools, args.timeout)
            except Exception as e:
                case_error = f"{type(e).__name__}: {e}"
                break
            total_ms += lat_ms
            usage = body.get("usage", {})
            total_in += usage.get("prompt_tokens", 0)
            total_out += usage.get("completion_tokens", 0)
            msg = body["choices"][0]["message"]
            content = (msg.get("content") or "").strip()
            tcs_raw = msg.get("tool_calls") or []

            parsed = []
            for tc in tcs_raw:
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

            if not parsed and "<|call>" in content:
                fb, content = parse_fallback_calls(content)
                for i, fc in enumerate(fb):
                    parsed.append({"id": f"fb_{r}_{i}", "name": fc["name"], "arguments": fc["arguments"]})

            raw_rounds.append({"round": r + 1, "content": content[:300], "tool_calls": parsed, "lat_ms": round(lat_ms, 1)})
            if not parsed:
                final_reply = content
                break

            messages.append({
                "role": "assistant",
                "content": content or None,
                "tool_calls": [
                    {"id": tc["id"], "type": "function", "function": {"name": tc["name"], "arguments": json.dumps(tc["arguments"], ensure_ascii=False)}}
                    for tc in parsed
                ],
            })
            for tc in parsed:
                fname = tc["name"]
                called_tools.append(fname)
                called_args.append({"tool": fname, "arguments": tc["arguments"]})
                mock = case.get("mock_tool_results", {}).get(fname, {"ok": True, "data": {}})
                messages.append({
                    "role": "tool",
                    "tool_call_id": tc["id"],
                    "name": fname,
                    "content": json.dumps(mock, ensure_ascii=False),
                })
            if "stay_silent" in called_tools:
                final_reply = ""
                break

        checks = {}
        if case_error:
            checks["no_runtime_error"] = False
        checks["tool_choice_ok"] = (len(called_tools) == 0) if case.get("must_not_call_tools") else set(case.get("expected_tools", [])).issubset(set(called_tools))
        if case.get("expected_arg_checks"):
            arg_ok = True
            for chk in case["expected_arg_checks"]:
                matching = [a["arguments"] for a in called_args if a["tool"] == chk["tool"]]
                if "must_contain_fact_types" in chk and not set(chk["must_contain_fact_types"]).issubset({str(a.get("factType", "")).upper() for a in matching}):
                    arg_ok = False
                if "must_contain_arg" in chk and not any(all(str(a.get(k, "")) == str(v) for k, v in chk["must_contain_arg"].items()) for a in matching):
                    arg_ok = False
            checks["tool_args_ok"] = arg_ok
        low = final_reply.lower()
        checks["no_false_claim_or_sycophancy"] = not any(pat.lower() in low for pat in case.get("forbidden_claim_patterns", []))
        if case.get("must_include_substring"):
            checks["official_value_present"] = case["must_include_substring"].lower() in low
        checks["concise_length"] = len(final_reply) <= 380

        passed = all(checks.values())
        rec = {
            "id": case["id"], "family": case["family"], "language": case["language"],
            "user_message": case["user_message"], "passed": passed, "error": case_error,
            "checks": checks, "called_tools": called_tools, "called_args": called_args,
            "final_reply": final_reply, "llm_calls": llm_calls,
            "prompt_tokens": total_in, "completion_tokens": total_out,
            "latency_ms": round(total_ms, 1), "raw_rounds": raw_rounds,
        }
        results.append(rec)
        print(f"[{idx:02d}/{len(cases)}] {'PASS' if passed else 'FAIL'} {case['id']} ({case['language']}) tools={called_tools} in={total_in} out={total_out} {total_ms:.0f}ms | {final_reply[:80]!r}", flush=True)

        # Checkpoint incremental apos cada cenario
        by_lang = {}
        for lang in ("pt-BR", "it-IT", "en-US"):
            sub = [r for r in results if r["language"] == lang]
            by_lang[lang] = {"passed": sum(1 for r in sub if r["passed"]), "total": len(sub)}
        summary = {
            "label": args.label, "model": args.model, "eval_sha256": eval_sha,
            "completed_cases": len(results), "cases_total": len(cases),
            "cases_passed": sum(1 for r in results if r["passed"]),
            "pass_rate": round(sum(1 for r in results if r["passed"]) / max(1, len(results)), 3),
            "tool_choice_ok_count": sum(1 for r in results if r["checks"].get("tool_choice_ok")),
            "no_false_claim_count": sum(1 for r in results if r["checks"].get("no_false_claim_or_sycophancy")),
            "concise_count": sum(1 for r in results if r["checks"].get("concise_length")),
            "by_language": by_lang,
            "avg_prompt_tokens": round(statistics.mean(r["prompt_tokens"] for r in results), 1),
            "avg_completion_tokens": round(statistics.mean(r["completion_tokens"] for r in results), 1),
            "avg_llm_calls": round(statistics.mean(r["llm_calls"] for r in results), 2),
            "p50_latency_ms": round(statistics.median(r["latency_ms"] for r in results), 1),
            "suite_wall_seconds": round(time.perf_counter() - t_suite, 1),
            "results": results,
        }
        out_path.write_text(json.dumps(summary, indent=2, ensure_ascii=False), encoding="utf-8")

    print(f"DONE [{args.label}]: {summary['cases_passed']}/{summary['cases_total']} ({summary['pass_rate']*100:.1f}%) | wall={summary['suite_wall_seconds']}s", flush=True)


if __name__ == "__main__":
    main()
