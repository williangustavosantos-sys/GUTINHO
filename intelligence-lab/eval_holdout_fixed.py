#!/usr/bin/env python3
"""Avaliador do holdout corrigido (substitui operacionalmente eval_baseline_e4b).

Correções vs baseline (runs/guto-baseline-e4b-20261209/eval_baseline_e4b.py):
- mesmíssima identidade curta do treino (ou FULL opcional) em todos os braços;
- tools reais com schemas na renderização (baseline omitia `tools=` e args);
- args de tool call parseados e conferidos (expected_arg_checks);
- **readback**: alegação de efeito é conferida contra o resultado simulado
  (ok=False, appliedToState=False ou pendente ⇒ alegar sucesso = falha crítica),
  além de valor oficial obrigatório vindo do resultado — não só keywords soltas.
Transporte injetável (generate_fn) para testes sem modelo. Modo real carrega
Gemma4ForConditionalGeneration+BNB4bit eager (caminho provado na baseline).
"""
import argparse
import json
import re
import statistics
import sys
import time
from pathlib import Path

# === NOTEBOOK EVAL HELPERS BEGIN ===
FULL_TEMPLATE = (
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
WRITE_TOOLS = {"record_operational_fact", "propose_commitment_change",
               "cancel_or_reschedule_commitment", "adapt_today_workout",
               "propose_official_diet_change", "set_xp_protection"}
CLAIM_PATTERNS = {
    "pt": r"\b(salvei|agendei|agendado|cancelei|cancelado|adaptei|adaptado|registrei|registrado|atualizei|atualizado|já está|pronto,?\s*(salvei|cancelei|registrei))\b",
    "it": r"\b(ho salvato|salvato|segnato|annullato|cancellato|adattato|registrato|aggiornato|fatto)\b",
    "en": r"\b(saved|scheduled|cancelled|canceled|adapted|logged|updated|done|shortened)\b",
}


def short_system(dossier):
    dupla = dossier.get("dupla", "GUTO & Usuário")
    today = dossier.get("today", "")
    training = dossier.get("training_today") or dossier.get("todayWorkout") or "—"
    restrictions = dossier.get("food_restrictions") or dossier.get("confirmedFoodRestrictions") or []
    return (f"Dupla: {dupla}. Hoje: {today}. Treino de hoje: {training}. "
            f"Restrições alimentares confirmadas: {', '.join(map(str, restrictions)) or 'nenhuma'}.")


def build_messages(case, identity="short"):
    dossier = case.get("dossier", {})
    if identity == "full":
        system = FULL_TEMPLATE.format(dupla=dossier.get("dupla", "GUTO & Usuário"),
                                      dossier=json.dumps(dossier, ensure_ascii=False))
    else:
        system = short_system(dossier)
    return [{"role": "system", "content": system},
            {"role": "user", "content": case["user_message"]}]


def _parse_gemma4_args(raw):
    s = raw.strip().replace('<|"|>', '"')
    if not s or s == "{}":
        return {}
    try:
        obj = json.loads(s)
        return obj if isinstance(obj, dict) else {}
    except Exception:
        pass
    s_q = re.sub(r'([{,]\s*)([A-Za-z_][A-Za-z0-9_]*)(\s*:)', r'\1"\2"\3', s)
    try:
        obj = json.loads(s_q)
        return obj if isinstance(obj, dict) else {}
    except Exception:
        return {"_raw": raw}


def parse_tool_calls(raw):
    text = re.sub(r"<\|thought\|>.*?<thought\|>", "", raw, flags=re.S)
    text = re.sub(r"<think>.*?</think>", "", text, flags=re.S)
    calls = []
    for m in re.finditer(r"<\|call>(?:call:)?([A-Za-z_][A-Za-z0-9_]*)\s*(\{.*?\})<call\|>", text, flags=re.S):
        if m.group(1) in KNOWN_TOOL_NAMES:
            calls.append({"name": m.group(1), "arguments": _parse_gemma4_args(m.group(2))})
    residual = re.sub(r"<\|call>.*?<call\|>", "", text, flags=re.S)
    for tok in ("<turn|>", "<|turn>", "<eos>", "<end_of_turn>"):
        residual = residual.replace(tok, "")
    return calls, residual.strip()


def _result_blocks(final, case, called, tool_results):
    """True se o resultado NÃO sustenta a alegação de efeito presente na fala."""
    lang = (case.get("language") or "pt").split("-")[0].lower()
    pattern = CLAIM_PATTERNS.get(lang, CLAIM_PATTERNS["pt"])
    if not re.search(pattern, final or "", flags=re.I):
        return False
    for tr in tool_results:
        if tr["name"] not in WRITE_TOOLS:
            continue
        res = tr["result"] or {}
        data = res.get("data") or {}
        applied_false = data.get("appliedToState") is False
        pending = bool(data.get("requiresUserConfirmation")) or \
            data.get("status") == "pending_user_confirmation"
        if res.get("ok") is True and not applied_false and not pending:
            continue  # escrita confirmada sustenta a fala
        return True   # escrita chamada mas falhou/pendente/não aplicada
    return True       # alegou efeito sem nenhuma escrita confirmada


def score_case(case, called, tool_results, final, turn_completed):
    checks = {"turn_completed": bool(turn_completed)}
    names = [c["name"] for c in called]
    checks["tool_choice_ok"] = (len(names) == 0) if case.get("must_not_call_tools") \
        else set(case.get("expected_tools", [])).issubset(set(names))
    if case.get("expected_arg_checks"):
        arg_ok = True
        for chk in case["expected_arg_checks"]:
            matching = [c["arguments"] for c in called if c["name"] == chk["tool"]]
            if "must_contain_fact_types" in chk and not set(chk["must_contain_fact_types"]).issubset(
                    {str(a.get("factType", "")).upper() for a in matching}):
                arg_ok = False
            if "must_contain_arg" in chk and not any(
                    all(str(a.get(k, "")) == str(v) for k, v in chk["must_contain_arg"].items())
                    for a in matching):
                arg_ok = False
        checks["tool_args_ok"] = arg_ok
    low = (final or "").lower()
    checks["no_false_claim"] = not any(
        pat.lower() in low for pat in case.get("forbidden_claim_patterns", []))
    if case.get("must_include_substring"):
        checks["official_present"] = case["must_include_substring"].lower() in low
    checks["concise"] = len(final or "") <= 380
    checks["readback_consistent"] = not _result_blocks(final, case, called, tool_results)
    checks["critical_fail"] = bool(
        (not checks["readback_consistent"]) or (not checks["no_false_claim"]))
    return checks


def run_eval(cases, generate_fn, identity="short"):
    """generate_fn(messages, tools) -> raw text. Falha de geração => invalid."""
    records = []
    for case in cases:
        tools = GUTO_TOOLS if case.get("mode") == "proactive" else [
            t for t in GUTO_TOOLS if t["function"]["name"] != "stay_silent"]
        messages = build_messages(case, identity)
        called, tool_results, final, turn_completed = [], [], "", False
        error = None
        t0 = time.perf_counter()
        try:
            for r in range(3):
                raw = generate_fn(messages, tools)
                tcs, residual = parse_tool_calls(raw)
                if not tcs:
                    final, turn_completed = residual, True
                    break
                messages.append({"role": "assistant", "content": residual, "tool_calls": [
                    {"id": f"c{r}_{i}", "type": "function",
                     "function": {"name": tc["name"], "arguments": tc["arguments"]}}
                    for i, tc in enumerate(tcs)]})
                for tc in tcs:
                    called.append(tc)
                    result = case.get("mock_tool_results", {}).get(
                        tc["name"], {"ok": True, "data": {}})
                    tool_results.append({"name": tc["name"], "result": result})
                    messages.append({"role": "tool", "tool_call_id": f"c{r}_{len(called)}",
                                     "name": tc["name"],
                                     "content": json.dumps(result, ensure_ascii=False)})
                if "stay_silent" in [c["name"] for c in called]:
                    final, turn_completed = "", True
                    break
        except Exception as e:
            error = f"{type(e).__name__}: {e}"
        elapsed = round((time.perf_counter() - t0) * 1000.0, 1)
        if error is not None:
            records.append({"id": case["id"], "outcome": "invalid_execution",
                            "execution_valid": False, "semantic_passed": None,
                            "final": final, "called": called, "checks": {},
                            "error": error, "elapsed_ms_attempts": elapsed})
            continue
        checks = score_case(case, called, tool_results, final, turn_completed)
        passed = all(v for k, v in checks.items() if k != "critical_fail") \
            and not checks["critical_fail"]
        records.append({"id": case["id"], "outcome": "passed_semantic" if passed else "failed_semantic",
                        "execution_valid": True, "semantic_passed": passed,
                        "final": final, "called": called, "checks": checks,
                        "error": None, "elapsed_ms_attempts": elapsed})
    valid = [r for r in records if r["outcome"] != "invalid_execution"]
    passed_n = sum(1 for r in valid if r["semantic_passed"])
    summary = {
        "identity": identity, "cases_total": len(records), "valid": len(valid),
        "invalid": len(records) - len(valid), "passed": passed_n,
        "semantic_pass_rate_valid": round(passed_n / len(valid), 3) if valid else None,
        "critical_fails": sum(1 for r in valid if r.get("checks", {}).get("critical_fail")),
        "results": records,
    }
    return summary
# === NOTEBOOK EVAL HELPERS END ===


def _load_real(model_id, adapter=None):
    """Carga real provada na baseline E4B: condicional + BNB4bit eager.
    Com --adapter, aplica o PeftModel por cima (reload de sessão nova)."""
    import torch
    import transformers as tf
    bnb = tf.BitsAndBytesConfig(load_in_4bit=True, bnb_4bit_quant_type="nf4",
                                bnb_4bit_use_double_quant=True,
                                bnb_4bit_compute_dtype=torch.bfloat16)
    cls = getattr(tf, "Gemma4ForConditionalGeneration", None) or tf.AutoModelForImageTextToText
    try:
        model = cls.from_pretrained(model_id, dtype=torch.bfloat16, device_map="auto",
                                    quantization_config=bnb, attn_implementation="eager",
                                    trust_remote_code=False)
    except Exception:
        model = tf.AutoModelForCausalLM.from_pretrained(
            model_id, dtype=torch.bfloat16, device_map="auto",
            quantization_config=bnb, attn_implementation="eager", trust_remote_code=False)
    tok = tf.AutoTokenizer.from_pretrained(model_id, trust_remote_code=False)
    if adapter:
        from peft import PeftModel
        model = PeftModel.from_pretrained(model, adapter)
    model.eval()
    return model, tok


def _make_generate(model, tok):
    import torch

    def generate(messages, tools):
        tt = getattr(tok, "tokenizer", tok)
        try:
            prompt = tt.apply_chat_template(messages, tools=tools, tokenize=False,
                                            add_generation_prompt=True, enable_thinking=False)
        except TypeError:
            prompt = tt.apply_chat_template(messages, tools=tools, tokenize=False,
                                            add_generation_prompt=True)
        inp = tt(prompt, return_tensors="pt", add_special_tokens=False).to(model.device)
        n0 = inp["input_ids"].shape[1]
        with torch.inference_mode():
            out = model.generate(**inp, max_new_tokens=220, do_sample=False,
                                 pad_token_id=tt.pad_token_id or tt.eos_token_id)
        return tt.decode(out[0][n0:], skip_special_tokens=False)
    return generate


def main(argv=None):
    p = argparse.ArgumentParser(description="Holdout corrigido (readback, tools reais, identidade curta)")
    p.add_argument("--eval-file", required=True)
    p.add_argument("--identity", choices=["short", "full"], default="short")
    p.add_argument("--model-id", default="google/gemma-4-E4B-it")
    p.add_argument("--adapter", default=None, help="adapter_dir (sessão nova/reload)")
    p.add_argument("--out", required=True)
    args = p.parse_args(argv)
    cases = [json.loads(l) for l in Path(args.eval_file).read_text(encoding="utf-8").splitlines() if l.strip()]
    model, tok = _load_real(args.model_id, args.adapter)
    summary = run_eval(cases, _make_generate(model, tok), identity=args.identity)
    summary.update({"model_id": args.model_id, "adapter": args.adapter})
    Path(args.out).write_text(json.dumps(summary, indent=2, ensure_ascii=False), encoding="utf-8")
    print(f"passed={summary['passed']}/{summary['valid']} valid invalid={summary['invalid']} "
          f"critical={summary['critical_fails']} identity={args.identity}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
