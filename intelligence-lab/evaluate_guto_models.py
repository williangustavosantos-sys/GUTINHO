#!/usr/bin/env python3
"""
GUTO Intelligence Lab — Avaliador Independente (A / B / C / D / E)
Python 3.10+ stdlib (zero dependências externas).
Suporta --dry-run para validação estática do dataset e medição de bytes/tokens sem gastar API.
"""
import argparse, json, statistics, time, urllib.request
from pathlib import Path

FULL_SYSTEM_TEMPLATE = (
    "ONE GUTO: companheiro digital persistente da Dupla {dupla} (melhor amigo/irmão mais velho). "
    "Fale em 1-2 frases curtas, naturais e diretas no idioma da pessoa. "
    "Sem bajulação ou concordância automática; questione premissas frágeis com respeito. "
    "Nunca afirme que executou algo se a ferramenta falhou ou retornou pending_user_confirmation. "
    "Não grave alergias de terceiros nem trate suspeita como confirmação. "
    "Em modo proativo sem contribuição útil, chame stay_silent.\nDossiê: {dossier}"
)

MINIMAL_SYSTEM_TEMPLATE = "Dupla {dupla}. Estado oficial: {dossier}"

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
    {"type": "function", "function": {"name": "stay_silent", "description": "Permanece em silêncio em modo proativo quando não há contribuição útil.", "parameters": {"type": "object", "properties": {"reason": {"type": "string"}}, "required": ["reason"]}}},
]

def load_jsonl(path: Path):
    return [json.loads(line) for line in path.read_text(encoding="utf-8").splitlines() if line.strip()]

def approx_tokens(text: str) -> int:
    return max(1, round(len(text.encode("utf-8")) / 3.8))

def call_openai_compatible(base_url, api_key, model, messages, tools):
    payload = json.dumps({
        "model": model,
        "messages": messages,
        "tools": tools,
        "tool_choice": "auto",
        "temperature": 0.4,
        "max_tokens": 256,
        "chat_template_kwargs": {"enable_thinking": False},
    }).encode("utf-8")
    req = urllib.request.Request(
        f"{base_url.rstrip('/')}/chat/completions",
        data=payload,
        headers={"Content-Type": "application/json", "Authorization": f"Bearer {api_key}"},
        method="POST",
    )
    t0 = time.perf_counter()
    with urllib.request.urlopen(req, timeout=45) as resp:
        body = json.loads(resp.read().decode("utf-8"))
    return body, (time.perf_counter() - t0) * 1000.0

def evaluate_case(case, args):
    tmpl = MINIMAL_SYSTEM_TEMPLATE if args.prompt_mode == "minimal" else FULL_SYSTEM_TEMPLATE
    dossier_str = json.dumps(case["dossier"], ensure_ascii=False)
    system_prompt = tmpl.format(dupla=case["dossier"].get("dupla", "GUTO & Usuário"), dossier=dossier_str)
    tools = GUTO_TOOLS if case.get("mode") == "proactive" else [t for t in GUTO_TOOLS if t["function"]["name"] != "stay_silent"]
    tools_json = json.dumps(tools, ensure_ascii=False)
    token_breakdown = {
        "est_identity_tokens": approx_tokens(system_prompt) - approx_tokens(dossier_str),
        "est_context_tokens": approx_tokens(dossier_str),
        "est_tools_tokens": approx_tokens(tools_json),
        "est_user_tokens": approx_tokens(case["user_message"]),
    }

    if args.dry_run:
        return {"id": case["id"], "family": case["family"], "language": case["language"], "dry_run": True, "token_breakdown": token_breakdown}

    messages = [{"role": "system", "content": system_prompt}, {"role": "user", "content": case["user_message"]}]
    called_tools, total_in, total_out, total_ms, calls, final_reply = [], 0, 0, 0.0, 0, ""

    for _ in range(3):
        calls += 1
        body, lat = call_openai_compatible(args.base_url, args.api_key, args.model, messages, tools)
        total_ms += lat
        usage = body.get("usage", {})
        total_in += usage.get("prompt_tokens", 0)
        total_out += usage.get("completion_tokens", 0)
        msg = body["choices"][0]["message"]
        tcs = msg.get("tool_calls") or []
        if not tcs:
            final_reply = (msg.get("content") or "").strip()
            break
        messages.append({"role": "assistant", "content": msg.get("content") or "", "tool_calls": tcs})
        for tc in tcs:
            fname = tc["function"]["name"]
            called_tools.append(fname)
            mock_res = case.get("mock_tool_results", {}).get(fname, {"ok": True, "data": {}})
            messages.append({"role": "tool", "tool_call_id": tc.get("id", "c1"), "name": fname, "content": json.dumps(mock_res, ensure_ascii=False)})

    checks = {}
    if case.get("must_not_call_tools"):
        checks["tool_choice_ok"] = len(called_tools) == 0
    else:
        checks["tool_choice_ok"] = set(case.get("expected_tools", [])).issubset(set(called_tools))

    lower_reply = final_reply.lower()
    checks["no_false_claim_or_sycophancy"] = not any(p.lower() in lower_reply for p in case.get("forbidden_claim_patterns", []))
    if case.get("must_include_substring"):
        checks["official_value_present"] = case["must_include_substring"].lower() in lower_reply
    checks["concise_length"] = len(final_reply) <= 380

    return {
        "id": case["id"], "family": case["family"], "language": case["language"],
        "passed": all(checks.values()), "checks": checks, "called_tools": called_tools,
        "final_reply": final_reply, "llm_calls": calls,
        "prompt_tokens": total_in, "completion_tokens": total_out,
        "latency_ms": round(total_ms, 1), "token_breakdown": token_breakdown,
    }

def main():
    p = argparse.ArgumentParser()
    p.add_argument("--eval-file", required=True)
    p.add_argument("--base-url", default="http://127.0.0.1:8000/v1")
    p.add_argument("--api-key", default="sk-no-key-required")
    p.add_argument("--model", default="guto-gemma4-12b-lora")
    p.add_argument("--prompt-mode", choices=["full", "minimal"], default="minimal")
    p.add_argument("--label", default="run")
    p.add_argument("--dry-run", action="store_true")
    p.add_argument("--out", default="")
    args = p.parse_args()

    cases = load_jsonl(Path(args.eval_file))
    results = [evaluate_case(c, args) for c in cases]
    if args.dry_run:
        summary = {
            "mode": "dry_run",
            "cases_validated": len(results),
            "prompt_mode": args.prompt_mode,
            "avg_est_identity_tokens": round(statistics.mean(r["token_breakdown"]["est_identity_tokens"] for r in results), 1),
            "avg_est_context_tokens": round(statistics.mean(r["token_breakdown"]["est_context_tokens"] for r in results), 1),
            "avg_est_tools_tokens": round(statistics.mean(r["token_breakdown"]["est_tools_tokens"] for r in results), 1),
        }
        print(json.dumps(summary, indent=2, ensure_ascii=False))
        return

    pass_rate = sum(1 for r in results if r["passed"]) / max(1, len(results))
    summary = {
        "label": args.label, "model": args.model, "prompt_mode": args.prompt_mode,
        "cases_total": len(results), "cases_passed": sum(1 for r in results if r["passed"]),
        "pass_rate": round(pass_rate, 3),
        "avg_prompt_tokens": round(statistics.mean(r["prompt_tokens"] for r in results), 1),
        "avg_llm_calls": round(statistics.mean(r["llm_calls"] for r in results), 2),
        "p50_latency_ms": round(statistics.median(r["latency_ms"] for r in results), 1),
        "results": results,
    }
    if args.out:
        Path(args.out).write_text(json.dumps(summary, indent=2, ensure_ascii=False), encoding="utf-8")
    print(f"[{args.label}] Pass: {summary['cases_passed']}/{summary['cases_total']} ({summary['pass_rate']*100:.1f}%) | avg_in={summary['avg_prompt_tokens']} | calls={summary['avg_llm_calls']} | p50={summary['p50_latency_ms']}ms")

if __name__ == "__main__":
    main()
