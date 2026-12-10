
# ==== cell 1 ====
import os
from pathlib import Path
MODEL_ID = "google/gemma-4-E4B-it"
DATA_ROOT = Path(os.environ.get("GUTO_DATA_ROOT", "/content/guto_data"))
LAB_DIR = Path(os.environ.get("GUTO_LAB_DIR", "/content/guto_run"))
OUT_DIR = str(LAB_DIR)
RUN_DIR = LAB_DIR
ADAPTER_DIR = str(LAB_DIR / "adapter_sft")
DEV_CASES_PATH = str(DATA_ROOT / "dev14_cases.json")
REF_EVAL_PATH = str(DATA_ROOT / "eval_sft_short.json")
print("RELOAD_CONFIG", MODEL_ID, ADAPTER_DIR, DEV_CASES_PATH, REF_EVAL_PATH)


# ==== cell 2 ====
# Célula 4 — INSTALL separada + gate de autorização
import subprocess, sys
subprocess.check_call([sys.executable, "-m", "pip", "install", "-q",
                       "unsloth", "transformers", "peft", "trl",
                       "bitsandbytes", "accelerate", "datasets", "huggingface_hub"])
import importlib.metadata as md
VERS = {}
for _p in ("torch", "transformers", "peft", "trl", "accelerate", "bitsandbytes", "unsloth"):
    try:
        VERS[_p] = md.version(_p)
    except Exception:
        VERS[_p] = "absent"
    print("PKGFRZ", _p, VERS[_p], flush=True)
print(VERS)
print("RELOAD_MODE_NO_TRAIN")


# ==== cell 3 ====
import hashlib, json, re

from pathlib import Path

def sha(p): return hashlib.sha256(Path(p).read_bytes()).hexdigest()

def load_jsonl(p): return [json.loads(l) for l in Path(p).read_text(encoding="utf-8").splitlines() if l.strip()]

def users_of(rows):
    return {m["content"].strip().lower() for r in rows for m in r.get("messages", []) if m["role"] == "user"}

# ==== cell 4 ====
import gc, hashlib, json, re, statistics, time

from pathlib import Path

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
    return True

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

def _tool(name, desc, props, required=None):
    params = {"type": "object", "properties": props}
    if required:
        params["required"] = required
    return {"type": "function", "function": {"name": name, "description": desc.split(". ")[0], "parameters": params}}

def _s(d):
    return {"type": "string", "description": ""}

def _n(d):
    return {"type": "number", "description": ""}

def _b(d):
    return {"type": "boolean", "description": ""}

GUTO_TOOLS = [
    _tool("get_nutrition_plan", "Lê plano alimentar oficial (refeições, alimentos, gramas), status de segurança alimentar, consumo de hoje, metas e restrições.", {"view": {"type": "string", "enum": ["hydration", "diet"], "description": "hydration: só água; diet: dieta oficial e segurança."}, "mealCategory": _s("cafe, almoco, lanche, jantar ou pos_treino.")}),
    _tool("get_workout_context", "Lê treino oficial de hoje (exercícios, séries, cargas, duração) e riscos biomecânicos da sessão.", {}),
    _tool("get_weekly_plan", "Lê plano semanal oficial de 7 dias, se foi prescrito por Coach, dia da semana de hoje e histórico recente de treinos.", {}),
    _tool("query_memory_and_journey", "Lê memórias ativas/em acompanhamento, compromissos, conflitos, janelas livres e propostas pendentes.", {"view": {"type": "string", "enum": ["agenda"], "description": "agenda: apenas compromissos oficiais e cards pendentes."}, "topicQuery": _s("Filtro opcional por tema."), "date": _s("Data YYYY-MM-DD opcional.")}),
    _tool("record_operational_fact", "Salva, atualiza ou encerra fato operacional estruturado com impacto automático por domínio. FOOD_CONSTRAINT para alergia/intolerância; FOOD_EXCLUSION para alimento que não gosta; PHYSICAL_CONSTRAINT só para dor/lesão física.", {"factType": _s("GOAL, BODY_WEIGHT, TRAINING_FREQUENCY, EXPERIENCE_LEVEL, FOOD_CONSTRAINT, FOOD_EXCLUSION, PHYSICAL_CONSTRAINT, LOCATION ou BEHAVIORAL_PREFERENCE."), "canonicalKey": _s("Chave curta normalizada (ex: tilapia, ombro_direito)."), "summary": _s("Descrição objetiva do fato."), "scope": _s("profile (duradouro) ou session (só hoje).")}, ["factType", "summary"]),
    _tool("adapt_today_workout", "Adapta apenas o treino de hoje (tempo e/ou troca de exercício), ou cria sessão oportunista segura e autorizada em dia de hidratação/descanso sem apagar a missão oficial nem gerar XP extra.", {"availableMinutes": _n("Minutos disponíveis (15 a 120)."), "replaceExerciseName": _s("Exercício atual a trocar."), "replacementKbIdOrName": _s("kbId ou nome da alternativa."), "suggestedWeightKg": _n("Opcional: ajuste dentro dos limites seguros."), "opportunistic": _b("true somente para sessão oportunista segura em dia de hidratação/descanso (+0 XP extra)."), "sourceDayOfWeek": _n("Opcional (0-6): dia do plano semanal usado como base."), "reason": _s("Motivo objetivo da adaptação.")}),
    _tool("propose_commitment_change", "Cria Card de Confirmação no Percurso. mode schedule cria novo; revise_proposal exige targetProposalId exato; reschedule reagenda compromisso já confirmado.", {"mode": _s("schedule, revise_proposal ou reschedule."), "title": _s("Título claro."), "date": _s("Data YYYY-MM-DD."), "startTime": _s("Início HH:MM."), "endTime": _s("Término HH:MM."), "category": _s("viagem, trabalho, saude, pessoal ou estudo."), "priority": _s("alta, media ou baixa."), "targetProposalId": _s("ID exato da proposta pendente (obrigatório em revise_proposal)."), "supersedesProposalId": _s("ID de proposta pendente anterior que esta substitui."), "commitmentId": _s("ID do compromisso confirmado (para reschedule).")}, ["mode", "title", "date"]),
    _tool("propose_official_diet_change", "Cria Card de Confirmação para trocar permanentemente um item do plano oficial. Os gramas substitutos são calculados e validados pelo aplicativo.", {"mealCategory": _s("cafe, almoco, lanche ou jantar."), "originalFood": _s("Alimento atual na dieta oficial."), "substituteFood": _s("Novo alimento substituto.")}, ["mealCategory", "originalFood", "substituteFood"]),
    _tool("cancel_or_reschedule_commitment", "Cancela ou remarca compromisso real da agenda, invalidando automaticamente ações proativas dependentes e avisos futuros.", {"commitmentIdOrTitle": _s("ID ou trecho do título do compromisso existente."), "action": _s("cancel para cancelar ou reschedule para remarcar."), "newDate": _s("Nova data YYYY-MM-DD (obrigatório quando action=reschedule)."), "newStartTime": _s("Novo horário inicial HH:mm (opcional)."), "newEndTime": _s("Novo horário final HH:mm (opcional)."), "reason": _s("Motivo curto da mudança.")}, ["commitmentIdOrTitle", "action"]),
    _tool("set_xp_protection", "Ativa ou encerra Proteção de XP diante de impossibilidade real (lesão, doença, viagem emergencial).", {"active": _b("true ativa; false encerra."), "reason": _s("Motivo contextual.")}, ["active"]),
    _tool("stay_silent", "Escolha explícita de permanecer em silêncio em avaliação proativa quando falar agora não ajuda. No catálogo é domínio proactive; incluída aqui para ensinar/avaliar o silêncio.", {"reason": _s("Motivo curto do silêncio.")}, ["reason"]),
    _tool("find_exercise_alternatives", "Busca substitutos compatíveis e checa riscos na sessão inteira frente a equipamento ocupado/dor.", {"sourceExerciseName": _s("Exercício a substituir (default: ativo)."), "unavailableEquipment": _s("barra, halteres, maquina, cabo, peso_corporal ou banco."), "extraLimitation": _s("Limitação relatada agora.")}),
    _tool("complete_today_workout", "Finaliza e valida o treino de hoje somente quando a pessoa declarou explicitamente que concluiu, exigindo outcome explícito e citação literal da declaração do usuário neste turno. Parcial/interrompido/não feito recebem outcome correspondente (0 XP).", {"outcome": _s("completed, interrupted_adapted, partial, interrupted ou not_done. Nunca inventar completed."), "userDeclarationQuote": _s("Trecho literal da mensagem do usuário que declara a conclusão."), "declarationType": _s("explicit_completion, partial_report, interrupted_report ou not_done_report."), "note": _s("Observação curta do desfecho real.")}, ["outcome"]),
    _tool("log_daily_intake", "Registra água ou refeição realmente consumida hoje no diário. Nunca altera dieta oficial.", {"waterMl": _n("Água em ml (50 a 3000)."), "mealName": _s("Descrição da refeição consumida."), "mealCategory": _s("cafe, almoco, lanche, jantar ou pos_treino."), "calories": _n("Calorias (0 a 3500)."), "proteinGrams": _n("Proteína em g."), "carbsGrams": _n("Carboidratos em g."), "fatGrams": _n("Gorduras em g."), "isTemporarySubstitution": _b("true se substituição pontual.")}),
    _tool("record_relational_memory", "Salva, atualiza ou encerra memória relacional: rotina recorrente, rotina, história pessoal, acontecimento em andamento ou preferência duradoura.", {"category": _s("preferencia, rotina, acontecimento, decisao, ambiente ou hipotese."), "content": _s("Resumo claro e objetivo."), "permanence": _s("permanent, ongoing_situation ou single_day."), "followUpInDays": _n("Para ongoing_situation, em quantos dias reavaliar."), "supersedesQuery": _s("Trecho de memória anterior contradita/atualizada."), "resolveOnly": _b("true para apenas marcar como resolvida uma situação anterior.")}),
    _tool("calculate_food_substitution", "Calcula troca nutricional usando sempre os gramas oficiais do plano. Retorna deltas reais de kcal/macros. Respeita bloqueio de segurança alimentar e alergias. Não altera a dieta.", {"originalFood": _s("Alimento do plano (ex: arroz branco cozido)."), "substituteFood": _s("Substituto (ex: polenta cozida)."), "mealCategory": _s("cafe, almoco, lanche ou jantar."), "offPlanGrams": _n("Somente se o alimento não existir no plano oficial.")}, ["originalFood", "substituteFood"]),
    _tool("get_dupla_trajectory", "Consulta Pacto, reserva de XP, proteção de XP, estágio e sequência.", {}),
]

KNOWN_TOOL_NAMES = {t["function"]["name"] for t in GUTO_TOOLS}

WRITE_TOOLS = {"record_operational_fact", "propose_commitment_change", "propose_official_diet_change", "cancel_or_reschedule_commitment", "set_xp_protection", "adapt_today_workout", "complete_today_workout", "log_daily_intake", "record_relational_memory"}

def parse_tool_calls(raw):
    text = re.sub(r"<\|thought\|>.*?<thought\|>", "", raw, flags=re.S)
    text = re.sub(r"<think>.*?</think>", "", text, flags=re.S)
    found = []
    for m in re.finditer(r"<\|call>(?:call:)?([A-Za-z_][A-Za-z0-9_]*)\s*(\{.*?\})<call\|>", text, flags=re.S):
        found.append((m.start(), m.group(1), m.group(2)))
    for m in re.finditer(r"<\|tool_call>call:([A-Za-z_][A-Za-z0-9_]*)\s*(\{.*?\})(?:<tool_call\|>)?", text, flags=re.S):
        found.append((m.start(), m.group(1), m.group(2)))
    found.sort()
    calls = []
    for _pos, name, args_raw in found:
        if name in KNOWN_TOOL_NAMES:
            calls.append({"name": name, "arguments": _parse_gemma4_args(args_raw)})
    residual = re.sub(r"<\|tool_call>call:.*?(?:<tool_call\|>|$)", "", text, flags=re.S)
    residual = re.sub(r"<\|call>(?:call:)?.*?<call\|>", "", residual, flags=re.S)
    for tok_ in ("<turn|>", "<|turn>", "<eos>", "<end_of_turn>", "<|tool_call>", "<tool_call|>", "<|call>", "<call|>"):
        residual = residual.replace(tok_, "")
    return calls, residual.strip()

def normalize_messages(messages):
    import copy as _cp
    out = _cp.deepcopy(messages)
    for m in out:
        for tc in (m.get("tool_calls") or []):
            fn = tc.get("function") or {}
            args = fn.get("arguments")
            if isinstance(args, str):
                try:
                    fn["arguments"] = json.loads(args)
                except Exception:
                    pass
    return out

import copy as _copy

def dev_case_from_row(r):
    s = _final_segment_start(r["messages"])
    assert 0 < s < len(r["messages"]), f"segmento final inválido em {r['id']}"
    prompt = r["messages"][:s]
    seg = r["messages"][s:]
    assert prompt[0]["role"] == "system"
    expected = []
    mocks = {}
    arg_checks = []
    seen = set()
    for m in seg:
        for tc in (m.get("tool_calls") or []):
            nm = tc["function"]["name"]
            expected.append(nm)
            if nm not in seen:
                seen.add(nm)
                args = tc["function"].get("arguments")
                parsed = json.loads(args) if isinstance(args, str) else (args or {})
                arg_checks.append({"tool": nm, "must_contain_arg": parsed})
        if m["role"] == "tool":
            try:
                mocks[m.get("name")] = json.loads(m["content"])
            except Exception:
                mocks[m.get("name")] = {"ok": True, "data": {}}
    gold_final = seg[-1]["content"] if seg and seg[-1]["role"] == "assistant" else ""
    return {"id": r["id"], "language": r.get("language"), "prompt_messages": prompt,
            "expected_tools": expected, "expected_arg_checks": arg_checks,
            "mock_tool_results": mocks, "gold_final": gold_final,
            "mode": "proactive" if "stay_silent" in expected else "chat",
            "must_not_call_tools": False, "forbidden_claim_patterns": []}

def run_eval_dev(cases, generate_fn, identity="short"):
    records = []
    for case in cases:
        tools = GUTO_TOOLS if case.get("mode") == "proactive" else [
            t for t in GUTO_TOOLS if t["function"]["name"] != "stay_silent"]
        messages = normalize_messages(_copy.deepcopy(case["prompt_messages"]))
        if identity == "full":
            orig = messages[0]["content"]
            dupla = orig.split(".")[0].replace("Dupla:", "").strip() or "GUTO & Usuário"
            messages[0] = {"role": "system", "content": FULL_TEMPLATE.format(dupla=dupla, dossier=orig)}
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
                            "final": final, "gold_final": case.get("gold_final", ""),
                            "called": called, "checks": {},
                            "error": error, "elapsed_ms_attempts": elapsed})
            continue
        checks = score_case(case, called, tool_results, final, turn_completed)
        passed = all(v for k, v in checks.items() if k != "critical_fail")             and not checks["critical_fail"]
        records.append({"id": case["id"], "outcome": "passed_semantic" if passed else "failed_semantic",
                        "execution_valid": True, "semantic_passed": passed,
                        "final": final, "gold_final": case.get("gold_final", ""),
                        "called": called, "checks": checks,
                        "error": None, "elapsed_ms_attempts": elapsed})
    valid = [r for r in records if r["outcome"] != "invalid_execution"]
    passed_n = sum(1 for r in valid if r["semantic_passed"])
    return {"identity": identity, "cases_total": len(records), "valid": len(valid),
            "invalid": len(records) - len(valid), "passed": passed_n,
            "semantic_pass_rate_valid": round(passed_n / len(valid), 3) if valid else None,
            "critical_fails": sum(1 for r in valid if r.get("checks", {}).get("critical_fail")),
            "split": "dev14 piloto (IT/EN apenas); holdout16 nao avaliado",
            "results": records}

import torch

import transformers as tf

def gen_fn(messages, tools):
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

# ==== cell 5 ====
import json as _json, time as _time
import torch as _torch
from peft import PeftModel
from transformers import AutoTokenizer, Gemma4ForConditionalGeneration
_t0 = _time.time()
tok = AutoTokenizer.from_pretrained(MODEL_ID, trust_remote_code=False)
print("TOK_OK", tok.__class__.__name__, tok.vocab_size, flush=True)
# Explicit single-device map: no accelerate dispatch split, so no module can
# be left on meta by tied-weight dispatch (the attempt-18 reload defect).
base = Gemma4ForConditionalGeneration.from_pretrained(
    MODEL_ID, dtype=_torch.bfloat16, device_map={"": "cuda"},
    attn_implementation="eager", trust_remote_code=False)
print("BASE_LOADED_DEVICES", sorted({str(p.device) for p in base.parameters()}), flush=True)
model = PeftModel.from_pretrained(base, ADAPTER_DIR)
model.eval()
_meta_p = [n for n, p in model.named_parameters() if p.device.type == "meta"]
_meta_b = [n for n, b in model.named_buffers() if b.device.type == "meta"]
print("META_PARAMS", len(_meta_p), "META_BUFFERS", len(_meta_b), flush=True)
if _meta_p or _meta_b:
    raise SystemExit("META_RESIDUAL " + repr((_meta_p[:3], _meta_b[:3])))
print("PARAM_DEVICES", sorted({str(p.device) for p in model.parameters()}), flush=True)
print("LOAD_SECONDS", round(_time.time() - _t0, 1), flush=True)
_dev_raw = _json.loads(open(DEV_CASES_PATH, encoding="utf-8").read())
_dev_cases = _dev_raw["cases"] if isinstance(_dev_raw, dict) else _dev_raw
assert len(_dev_cases) == 14, len(_dev_cases)
_ref = _json.loads(open(REF_EVAL_PATH, encoding="utf-8").read())
_ref_by_id = {r["id"]: r for r in _ref["results"]}
def _write(name, records, label):
    path = os.path.join(OUT_DIR, name)
    open(path, "w", encoding="utf-8").write(_json.dumps(
        {"label": label, "identity": "short", "n": len(records),
         "results": records}, ensure_ascii=False, indent=1))
    print("WROTE", path, len(records), flush=True)
def _compare(results, label):
    rows = []
    for r in results:
        ref = _ref_by_id.get(r["id"], {})
        rows.append({"case_id": r["id"], "outcome": r.get("outcome"),
                     "ref_outcome": ref.get("outcome"),
                     "same_outcome": r.get("outcome") == ref.get("outcome"),
                     "final_equal": r.get("final") == ref.get("final"),
                     "checks_equal": r.get("checks") == ref.get("checks")})
    same = sum(1 for x in rows if x["same_outcome"])
    feq = sum(1 for x in rows if x["final_equal"])
    print(f"COMPARE_{label} same_outcome={same}/{len(rows)} final_equal={feq}/{len(rows)}", flush=True)
    return rows
R4 = run_eval_dev(_dev_cases[:4], gen_fn, identity="short")
_write("eval_reload_smoke4.json", R4, "reload_smoke4")
FULL = run_eval_dev(_dev_cases, gen_fn, identity="short")
_write("eval_reload_full14.json", FULL, "reload_full14")
_cmp4 = _compare(R4, "SUBSET4")
_cmp14 = _compare(FULL, "FULL14")
_report = {"subset4": _cmp4, "full14": _cmp14,
           "subset4_same_outcome": sum(1 for x in _cmp4 if x["same_outcome"]),
           "subset4_final_equal": sum(1 for x in _cmp4 if x["final_equal"]),
           "full14_same_outcome": sum(1 for x in _cmp14 if x["same_outcome"]),
           "full14_final_equal": sum(1 for x in _cmp14 if x["final_equal"]),
           "meta_params": len(_meta_p), "meta_buffers": len(_meta_b)}
open(os.path.join(OUT_DIR, "reload_report.json"), "w", encoding="utf-8").write(
    _json.dumps(_report, ensure_ascii=False, indent=1))
print("RELOAD_REPORT_WRITTEN", _report["subset4_same_outcome"], _report["full14_same_outcome"], flush=True)
print("RELOAD_OK", flush=True)

