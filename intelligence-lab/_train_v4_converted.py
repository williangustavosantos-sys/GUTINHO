
# ==== cell 1 ====
# Célula 1 — CONFIG
import os, time
from pathlib import Path

RUN_ID = "g1-char-e4b-v5pilot-01"
MODEL_ID = "google/gemma-4-E4B-it"
RUN_DPO = False
TRAIN_AUTHORIZED = True  # fundador autorizou treino 09/12 (créditos existentes, sem teto de 2un)
EVAL_SFT_FULL = False
LAB_DRIVE = Path(os.environ.get("GUTO_LAB_DIR", "/content/drive/MyDrive/GUTO-Lab"))
DATA_ROOT = Path(os.environ.get("GUTO_DATA_ROOT", str(LAB_DRIVE / "data")))
RUN_DIR = LAB_DRIVE / "runs" / RUN_ID
MAX_WALL_MINUTES = 60
_t0 = time.time()
print(f"RUN_ID={RUN_ID} MODEL={MODEL_ID} DATA_ROOT={DATA_ROOT} TRAIN_AUTHORIZED={TRAIN_AUTHORIZED}")


# ==== cell 2 ====
# Célula 2 — VALIDAÇÃO v2 (sem GPU/pesos): contagens, disjunção, datas, readback de treino
import hashlib, json, re
from pathlib import Path

def sha(p): return hashlib.sha256(Path(p).read_bytes()).hexdigest()
def load_jsonl(p): return [json.loads(l) for l in Path(p).read_text(encoding="utf-8").splitlines() if l.strip()]
def users_of(rows):
    return {m["content"].strip().lower() for r in rows for m in r.get("messages", []) if m["role"] == "user"}

split_manifest = json.loads((DATA_ROOT / "teacher_corpus_v2/split_manifest.json").read_text(encoding="utf-8"))
sft = load_jsonl(DATA_ROOT / "teacher_corpus_v2/sft_train81.jsonl")  # piloto v5: treino 81
dev = load_jsonl(DATA_ROOT / "teacher_corpus_v2/sft_dev14.jsonl")  # dev 14 (IT/EN)
dpo = load_jsonl(DATA_ROOT / "teacher_corpus_v2/dpo_train.jsonl")  # DPO treino 79, gated
for _fn in ("sft_train81.jsonl", "sft_dev14.jsonl", "dpo_train.jsonl"):
    assert sha(DATA_ROOT / "teacher_corpus_v2" / _fn) == split_manifest["files"][_fn], f"hash do split diverge: {_fn}"
assert len(sft) == 81 and len(dev) == 14 and len(dpo) == 79
assert {r["turn_id"] for r in sft} == set(split_manifest["train_turns"])
assert {r["turn_id"] for r in dev} == set(split_manifest["dev_turns"])
assert not ({r["turn_id"] for r in sft} & {r["turn_id"] for r in dev})
assert not (users_of(sft) & users_of(dev)), "vazamento textual treino/dev"
assert sum(1 for r in sft + dev if r["phase_category"] == "silence") == 3
assert sum(1 for r in sft + dev if r["phase_category"] == "tool_readback") >= 10
# holdout final de 16: NÃO enviado nem avaliado neste piloto (sha conferido localmente pelo operador)
claim = re.compile(r"\b(cancelado|cancelled|annullato)\b", re.I)
for r in sft + dev:
    finals = [m["content"] for m in r["messages"] if m["role"] == "assistant" and m.get("content")]
    if finals and claim.search(finals[-1]):
        tools = [json.loads(m["content"]) for m in r["messages"] if m["role"] == "tool"]
        assert any(t.get("ok") for t in tools), f"falsa confirmação em {r['id']}"
print(f"TRAIN81={len(sft)} DEV14={len(dev)} DPO79={len(dpo)} overlap_turns=0 overlap_users=0 VALIDACAO_PILOTO_OK")


# ==== cell 3 ====
# Célula 3 — CONFIG-FIRST (só config.json) + decisão de loader pela prova
import json
from pathlib import Path
from huggingface_hub import hf_hub_download

cfg = json.loads(Path(hf_hub_download(MODEL_ID, filename="config.json")).read_text(encoding="utf-8"))
per = cfg.get("per_layer_config") or (cfg.get("text_config") or {}).get("per_layer_config") or []
head_dims = [x.get("head_dim") for x in per if isinstance(x, dict) and "head_dim" in x]
if not head_dims and (cfg.get("text_config") or {}).get("head_dim") is not None:
    head_dims = [(cfg.get("text_config") or {})["head_dim"]]
distinct = sorted({str(x) for x in head_dims})
CONFIG_REPORT = {"architectures": cfg.get("architectures"), "model_type": cfg.get("model_type"),
                 "head_dims": head_dims, "distinct_head_dims": distinct,
                 "quantization_config_present": cfg.get("quantization_config") is not None}
_archs = cfg.get("architectures") or []
LOADER = "transformers" if (len(distinct) > 1 or any("ConditionalGeneration" in str(a) for a in _archs)) else ("unsloth_allow_global" if per else "unsloth")
CONFIG_REPORT["loader_decision"] = LOADER
print(json.dumps(CONFIG_REPORT, indent=2, ensure_ascii=False))


# ==== cell 4 ====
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
assert TRAIN_AUTHORIZED, "Treino NÃO autorizado: pare aqui (validações já feitas)."


# ==== cell 5 ====
# Célula 5 — LOAD BASE + EVAL (short/full) + SFT (receita train.py, loader da célula 3)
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

# ==== PILOTO v5: declarações reais do catálogo (lib/guto-capabilities.ts) ====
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
# Parser v5: formato nativo Gemma4 <|tool_call>call:nome{...}<tool_call|> + legado <|call>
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
# Chunked CE piloto: loss sobre hidden states em chunks com checkpoint,
# sem materializar os logits completos em fp32 (tentativas 12/13/17).
def _chunked_ce(hidden, labels, lm_head, softcap, num_items=None, chunk=256):
    import torch as _t
    import torch.nn.functional as _F
    def _chunk_loss(h, lab):
        logits = lm_head(h)
        if softcap is not None:
            logits = _t.tanh(logits / softcap) * softcap
        return _F.cross_entropy(logits.float().reshape(-1, logits.size(-1)), lab.reshape(-1),
                                ignore_index=-100, reduction="sum")
    total = None
    for _s in range(0, hidden.size(1), chunk):
        _part = _t.utils.checkpoint.checkpoint(
            _chunk_loss, hidden[:, _s:_s + chunk, :], labels[:, _s:_s + chunk],
            use_reentrant=False)
        total = _part if total is None else total + _part
    if num_items is None:
        num_items = (labels != -100).sum().clamp(min=1)
    return total / num_items
# ==== fim ferramentas piloto v5 ====

# ==== PILOTO v5: casos de dev14 a partir do prefixo fiel da conversa ====
import copy as _copy
def _final_segment_start(messages):
    idx = len(messages) - 1
    if messages[idx]["role"] == "assistant" and messages[idx].get("content"):
        s = idx
        k = idx - 1
        while k >= 0 and messages[k]["role"] == "tool":
            s = k
            k -= 1
        if k >= 0 and messages[k]["role"] == "assistant" and messages[k].get("tool_calls"):
            s = k
        return s
    if messages[idx]["role"] == "tool":
        k = idx
        while k >= 0 and messages[k]["role"] == "tool":
            k -= 1
        return k
    return idx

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

DEV_CASES = [dev_case_from_row(r) for r in dev]
assert len(DEV_CASES) == 14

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
# ==== fim casos dev piloto v5 ====

import torch
import transformers as tf

def load_base():
    bnb = tf.BitsAndBytesConfig(load_in_4bit=True, bnb_4bit_quant_type="nf4",
                                bnb_4bit_use_double_quant=True,
                                bnb_4bit_compute_dtype=torch.bfloat16)
    arch = (CONFIG_REPORT.get("architectures") or [""])[0]
    candidates = []
    if "ConditionalGeneration" in arch:
        candidates += [("Gemma4ForConditionalGeneration", getattr(tf, "Gemma4ForConditionalGeneration", None)),
                       ("AutoModelForImageTextToText", getattr(tf, "AutoModelForImageTextToText", None))]
    candidates.append(("AutoModelForCausalLM", tf.AutoModelForCausalLM))
    errors = []
    for name, cls in candidates:
        if cls is None:
            continue
        # bf16 primeiro (memória dos logits nas tentativas 12/13); 4bit é fallback.
        for _variant, _kw in (
                ("bf16", dict(dtype=torch.bfloat16, device_map="auto",
                              attn_implementation="eager", trust_remote_code=False)),
                ("4bit", dict(dtype=torch.bfloat16, device_map="auto", quantization_config=bnb,
                              attn_implementation="eager", trust_remote_code=False))):
            try:
                m = cls.from_pretrained(MODEL_ID, **_kw)
                m.eval()
                print("LOADED_VARIANT", _variant, name, flush=True)
                return m, name
            except Exception as e:
                errors.append(f"{name}/{_variant}: {type(e).__name__}: {e}")
    raise RuntimeError("load base falhou: " + " | ".join(errors))

model, MODEL_CLASS = load_base()
tok = tf.AutoTokenizer.from_pretrained(MODEL_ID, trust_remote_code=False)
print("MODEL_CLASS", MODEL_CLASS, "LOADER", LOADER)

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

RUN_DIR.mkdir(parents=True, exist_ok=True)
BASE_SHORT = run_eval_dev(DEV_CASES, gen_fn, "short")
BASE_FULL = run_eval_dev(DEV_CASES, gen_fn, "full")
(RUN_DIR / "dev14_cases.json").write_text(json.dumps(DEV_CASES, indent=2, ensure_ascii=False))
for _label, _summ in (("base_short", BASE_SHORT), ("base_full", BASE_FULL)):
    (RUN_DIR / f"eval_{_label}.json").write_text(json.dumps(_summ, indent=2, ensure_ascii=False))
    print(_label, _summ["passed"], "/", _summ["valid"], "valid; critical", _summ["critical_fails"])

# Piloto v5: treino somente train81; eval de loss somente dev14 (sem seleção por holdout)
assert LOADER == "transformers", f"piloto v5 exige ramo transformers provado E4B; LOADER={LOADER}"
prep = RUN_DIR / "prepared"; prep.mkdir(parents=True, exist_ok=True)
(prep / "train.jsonl").write_text("".join(json.dumps({"messages": r["messages"]}, ensure_ascii=False) + "\n" for r in sft), encoding="utf-8")
(prep / "eval.jsonl").write_text("".join(json.dumps({"messages": r["messages"]}, ensure_ascii=False) + "\n" for r in dev), encoding="utf-8")

if LOADER == "transformers":
    from datasets import Dataset, load_dataset
    from peft import LoraConfig, get_peft_model, prepare_model_for_kbit_training
    from trl import SFTTrainer
    from transformers import Trainer, TrainingArguments
    gc.collect()
    torch.cuda.empty_cache()
    print("MEM_BEFORE_MASK allocated_gb", round(torch.cuda.memory_allocated() / 1e9, 3),
          "reserved_gb", round(torch.cuda.memory_reserved() / 1e9, 3))
    # ==== PILOTO v5: máscara de loss validada ANTES de treinar ====
    tt = getattr(tok, "tokenizer", tok)
    def _render(msgs, add_gen):
        try:
            return tt.apply_chat_template(msgs, tools=GUTO_TOOLS, tokenize=False,
                                          add_generation_prompt=add_gen, enable_thinking=False)
        except TypeError:
            return tt.apply_chat_template(msgs, tools=GUTO_TOOLS, tokenize=False,
                                          add_generation_prompt=add_gen)
    def _encode(t):
        return tt(t, add_special_tokens=False)["input_ids"]
    def _common_prefix_len(a, b):
        n = min(len(a), len(b))
        k = 0
        while k < n and a[k] == b[k]:
            k += 1
        return k
    def tokenize_row(messages):
        # Segmentos tokenizados por texto (prompt/completion), sem assumir
        # aditividade de tokens na fronteira do template; a prova é a
        # decodificação dos spans não mascarados em build_masked.
        messages = normalize_messages(messages)
        ids = []
        labels = []
        comp_lens = []
        consumed_text = None
        for i, m in enumerate(messages):
            if m["role"] != "assistant":
                continue
            prompt_text = _render(messages[:i], True)
            full_text = _render(messages[:i + 1], False)
            if consumed_text is None:
                head_ids = _encode(prompt_text)
                ids += head_ids
                labels += [-100] * len(head_ids)
            else:
                cut = len(consumed_text) if prompt_text.startswith(consumed_text) else _common_prefix_len(prompt_text, consumed_text)
                gap_ids = _encode(prompt_text[cut:])
                ids += gap_ids
                labels += [-100] * len(gap_ids)
            seg_full = _render([m], False)
            _marker = "<|turn>model" + chr(10)
            _at = seg_full.find(_marker)
            seg_text = seg_full[_at + len(_marker):] if _at >= 0 else seg_full
            comp_ids = _encode(seg_text)
            ids += comp_ids
            labels += comp_ids
            comp_lens.append(len(comp_ids))
            consumed_text = full_text
        return ids, labels, comp_lens
    def build_masked(rows_list):
        examples = []
        per = []
        tot_masked = 0
        tot_unmasked = 0
        tot_turns = 0
        for r in rows_list:
            ids, labels, comp_lens = tokenize_row(r["messages"])
            assert comp_lens and all(c > 0 for c in comp_lens), f"{r['id']} turno de assistente sem completion"
            assert len(ids) <= 4096, f"{r['id']} excede 4096 tokens ({len(ids)})"
            n_un = sum(1 for x in labels if x != -100)
            n_m = len(labels) - n_un
            n_turns = sum(1 for m in r["messages"] if m["role"] == "assistant")
            assert n_un > 0 and n_turns > 0, f"{r['id']} sem turno de assistente com loss"
            unmasked_text = tt.decode([t for t, l in zip(ids, labels) if l != -100],
                                      skip_special_tokens=False)
            def _arg_strings(obj):
                if isinstance(obj, str):
                    yield obj
                elif isinstance(obj, dict):
                    for v in obj.values():
                        yield from _arg_strings(v)
                elif isinstance(obj, list):
                    for v in obj:
                        yield from _arg_strings(v)
            allowed_quotes = set()
            for m in r["messages"]:
                for tc in (m.get("tool_calls") or []):
                    fn = tc.get("function") or {}
                    a = fn.get("arguments")
                    if isinstance(a, str):
                        try:
                            a = json.loads(a)
                        except Exception:
                            a = {}
                    allowed_quotes.update(_arg_strings(a or {}))
            for m in r["messages"]:
                if m["role"] == "assistant":
                    if m.get("tool_calls"):
                        assert "<|tool_call>" in unmasked_text, f"toolcall nativo ausente em {r['id']}"
                    if len(m.get("content") or "") > 12:
                        assert m["content"] in unmasked_text, f"conteudo do assistente ausente em {r['id']}: {m['content'][:60]!r}"
                elif len(m.get("content") or "") > 12 and m["content"] in unmasked_text:
                    if m["role"] == "user" and m["content"] in allowed_quotes:
                        continue  # citação literal exigida pelo schema (ex.: userDeclarationQuote)
                    raise AssertionError(f"vazamento {m['role']} em {r['id']}: {m['content'][:80]!r}")
            examples.append({"input_ids": ids, "labels": labels})
            per.append({"id": r["id"], "total": len(ids), "masked": n_m,
                        "unmasked": n_un, "assistant_turns": n_turns})
            tot_masked += n_m
            tot_unmasked += n_un
            tot_turns += n_turns
        return examples, per, {"examples": len(examples), "assistant_turns": tot_turns,
                                "masked_tokens": tot_masked, "unmasked_tokens": tot_unmasked}
    train_examples, train_per, train_tot = build_masked(sft)
    dev_examples, dev_per, dev_tot = build_masked(dev)
    _ex_row = next(r for r in sft if r["phase_category"] == "tool_readback")
    _ex_ids, _ex_labels, _ex_comp_lens = tokenize_row(_ex_row["messages"])
    _ex_unmasked = tt.decode([t for t, l in zip(_ex_ids, _ex_labels) if l != -100],
                             skip_special_tokens=False)
    MASK_REPORT = {"train81": train_tot, "dev14": dev_tot, "per_example_train": train_per,
                   "example": {"id": _ex_row["id"], "unmasked_decoded_trunc": _ex_unmasked[:600]}}
    (RUN_DIR / "mask_report.json").write_text(json.dumps(MASK_REPORT, indent=2, ensure_ascii=False))
    print("MASK_OK train81", train_tot, "dev14", dev_tot)
    assert train_tot["unmasked_tokens"] > 0 and dev_tot["unmasked_tokens"] > 0
    print("MEM_PEAK_BASELINE_EVAL_GB", round(torch.cuda.max_memory_allocated() / 1e9, 3))
    del model
    gc.collect()
    torch.cuda.empty_cache()
    print("MEM_AFTER_UNLOAD allocated_gb", round(torch.cuda.memory_allocated() / 1e9, 3),
          "reserved_gb", round(torch.cuda.memory_reserved() / 1e9, 3))
    torch.cuda.reset_peak_memory_stats()
    model, MODEL_CLASS = load_base()
    print("MEM_AFTER_RELOAD allocated_gb", round(torch.cuda.memory_allocated() / 1e9, 3),
          "peak_gb", round(torch.cuda.max_memory_allocated() / 1e9, 3))
    model.config.use_cache = False
    _inner = model.model
    _freed = []
    for _attr in ("vision_tower", "audio_tower", "embed_vision", "embed_audio"):
        if hasattr(_inner, _attr):
            setattr(_inner, _attr, None)
            _freed.append(_attr)
    gc.collect()
    torch.cuda.empty_cache()
    print("TOWERS_FREED", _freed, "allocated_gb", round(torch.cuda.memory_allocated() / 1e9, 3),
          "reserved_gb", round(torch.cuda.memory_reserved() / 1e9, 3))
    if getattr(model.config, "quantization_config", None) is None:
        model.gradient_checkpointing_enable(gradient_checkpointing_kwargs={"use_reentrant": False})
        model.enable_input_require_grads()
        print("PREPARE_BF16_MANUAL gc+input_grads sem casts fp32 do kbit")
    else:
        model = prepare_model_for_kbit_training(model)
    print("MEM_AFTER_PREPARE allocated_gb", round(torch.cuda.memory_allocated() / 1e9, 3),
          "reserved_gb", round(torch.cuda.memory_reserved() / 1e9, 3))
    model = get_peft_model(model, LoraConfig(
        r=16, lora_alpha=16, lora_dropout=0.05, bias="none", task_type="CAUSAL_LM"))
    print("MEM_AFTER_PEFT allocated_gb", round(torch.cuda.memory_allocated() / 1e9, 3),
          "reserved_gb", round(torch.cuda.memory_reserved() / 1e9, 3))
    _lora_keys = [k for k in model.state_dict().keys() if "lora_" in k]
    _lora_mods = sorted({k.rsplit("lora_", 1)[0] for k in _lora_keys})
    print("PEFT_INJECTED_MODULES count", len(_lora_mods))
    for _k in _lora_mods[:20]:
        print("  PEFT_TARGET", _k)
    if len(_lora_mods) > 20:
        print("  PEFT_TARGET ... truncado em 20 de", len(_lora_mods))
    print("PEFT_LORA_PARAMS", sum(p.numel() for n, p in model.named_parameters() if "lora_" in n))
    train_ds = Dataset.from_list(train_examples)
    dev_ds = Dataset.from_list(dev_examples)
    def collate(batch):
        maxlen = max(len(b["input_ids"]) for b in batch)
        pad_id = tt.pad_token_id or tt.eos_token_id
        input_ids = []
        labels = []
        attn = []
        for b in batch:
            n = len(b["input_ids"])
            pad = maxlen - n
            input_ids.append(b["input_ids"] + [pad_id] * pad)
            labels.append(b["labels"] + [-100] * pad)
            attn.append([1] * n + [0] * pad)
        return {"input_ids": torch.tensor(input_ids, dtype=torch.long),
                "labels": torch.tensor(labels, dtype=torch.long),
                "attention_mask": torch.tensor(attn, dtype=torch.long)}
    class _ChunkedTrainer(Trainer):
        def compute_loss(self, model, inputs, return_outputs=False, num_items_in_batch=None):
            labels = inputs.pop("labels")
            outer = model.base_model.model
            out = outer.model(input_ids=inputs["input_ids"],
                              attention_mask=inputs.get("attention_mask"))
            hidden = out.last_hidden_state if hasattr(out, "last_hidden_state") else out[0]
            _sc = outer.config.get_text_config().final_logit_softcapping
            loss = _chunked_ce(hidden[:, :-1, :], labels[:, 1:], outer.lm_head, _sc,
                                num_items_in_batch)
            return (loss, out) if return_outputs else loss
    smoke = _ChunkedTrainer(model=model, args=TrainingArguments(
        output_dir=str(RUN_DIR / "smoke"), max_steps=3,
        per_device_train_batch_size=1, gradient_accumulation_steps=8,
        learning_rate=2e-4, lr_scheduler_type="cosine", warmup_steps=1,
        logging_steps=1, eval_strategy="no", save_strategy="no",
        bf16=True, report_to="none", seed=42,
        gradient_checkpointing=True, remove_unused_columns=False),
        train_dataset=train_ds, data_collator=collate)
    _maxlen = max(len(x["input_ids"]) for x in train_examples)
    _vocab = int(getattr(model.config, "vocab_size", 262144) or 262144)
    print("SMOKE_LOGITS_EST batch=1 seq_max", _maxlen, "vocab", _vocab,
          "fp32_gb", round(_maxlen * _vocab * 4 / 1e9, 3),
          "chunk256_fp32_gb", round(256 * _vocab * 4 / 1e9, 3))
    smoke.train()
    print("SMOKE_STEPS_OK peak_gb", round(torch.cuda.max_memory_allocated() / 1e9, 3),
          "allocated_gb", round(torch.cuda.memory_allocated() / 1e9, 3))
    del smoke
    gc.collect()
    torch.cuda.empty_cache()
    trainer = _ChunkedTrainer(model=model, args=TrainingArguments(
        output_dir=str(RUN_DIR / "checkpoints"), num_train_epochs=3,
        per_device_train_batch_size=1, per_device_eval_batch_size=1,
        gradient_accumulation_steps=8, learning_rate=2e-4, lr_scheduler_type="cosine",
        warmup_steps=3, logging_steps=10, eval_strategy="epoch", save_strategy="epoch",
        load_best_model_at_end=True, metric_for_best_model="eval_loss",
        greater_is_better=False, bf16=True, report_to="none", seed=42,
        gradient_checkpointing=True, remove_unused_columns=False),
        train_dataset=train_ds, eval_dataset=dev_ds, data_collator=collate)
    trainer.train()
    print("MEM_AFTER_TRAIN allocated_gb", round(torch.cuda.memory_allocated() / 1e9, 3),
          "peak_gb", round(torch.cuda.max_memory_allocated() / 1e9, 3))
    adapter_dir = RUN_DIR / "adapter_sft"; adapter_dir.mkdir(parents=True, exist_ok=True)
    model.save_pretrained(str(adapter_dir)); tok.save_pretrained(str(adapter_dir))
else:
    import subprocess, sys
    upstream = Path("/content/openpersona-train.py")
    assert upstream.exists(), "LOADER unsloth: suba openpersona-train.py para /content e re-execute"
    subprocess.check_call([sys.executable, str(upstream), "--model", MODEL_ID,
                           "--data", str(prep), "--output", str(RUN_DIR / "upstream_out"),
                           "--method", "unsloth", "--lora-rank", "16", "--lora-alpha", "16",
                           "--warmup-ratio", "0.1", "--epochs", "3",
                           "--batch-size", "2", "--learning-rate", "2e-4"])
    import shutil
    adapter_dir = RUN_DIR / "adapter_sft"
    shutil.copytree(RUN_DIR / "upstream_out/adapter_weights", adapter_dir, dirs_exist_ok=True)

manifest = {"base_model": MODEL_ID, "model_class": MODEL_CLASS, "loader": LOADER,
            "config_report": CONFIG_REPORT, "versions": VERS,
            "split_sha256": {fn: sha(DATA_ROOT / "teacher_corpus_v2" / fn) for fn in ("sft_train81.jsonl", "sft_dev14.jsonl", "dpo_train.jsonl", "split_manifest.json")},
            "split_counts": {"train81": len(sft), "dev14": len(dev), "dpo_train79": len(dpo)},
            "mask_totals": {"train81": train_tot, "dev14": dev_tot} if LOADER == "transformers" else None,
            "holdout16": "nao enviado nem avaliado neste piloto",
            "dev_note": "dev14 somente IT/EN; nao e avaliacao equilibrada de PT",
            "files": {p.name: sha(p) for p in sorted(adapter_dir.iterdir()) if p.is_file()},
            "wall_min": round((time.time() - _t0) / 60.0, 2)}
(RUN_DIR / "checkpoint_manifest.json").write_text(json.dumps(manifest, indent=2, ensure_ascii=False))
print("SFT_OK adapter:", adapter_dir)


# ==== cell 6 ====
# Célula 6 — EVAL SFT (mesmos casos/identidade curta; FULL só se EVAL_SFT_FULL)
SFT_SHORT = run_eval_dev(DEV_CASES, gen_fn, "short")
(RUN_DIR / "eval_sft_short.json").write_text(json.dumps(SFT_SHORT, indent=2, ensure_ascii=False))
print("sft_short", SFT_SHORT["passed"], "/", SFT_SHORT["valid"], "critical", SFT_SHORT["critical_fails"])
if EVAL_SFT_FULL:
    SFT_FULL = run_eval_dev(DEV_CASES, gen_fn, "full")
    (RUN_DIR / "eval_sft_full.json").write_text(json.dumps(SFT_FULL, indent=2, ensure_ascii=False))
    print("sft_full", SFT_FULL["passed"], "/", SFT_FULL["valid"], "critical", SFT_FULL["critical_fails"])


# ==== cell 7 ====
# Célula 7 — SELEÇÃO EXPLÍCITA (critério: sft_short >= base_full E critical=0 E invalid<=10%)
SELECTED = None
def _crit(s):
    return {"passed": s["passed"], "valid": s["valid"], "critical": s["critical_fails"],
            "invalid_rate": round(s["invalid"] / max(1, s["cases_total"]), 3)}
print("base_short", _crit(BASE_SHORT)); print("base_full", _crit(BASE_FULL)); print("sft_short", _crit(SFT_SHORT))
if SELECTED is not None:
    assert SELECTED in ("base", "sft")
    ok = (SFT_SHORT["passed"] >= BASE_FULL["passed"] and SFT_SHORT["critical_fails"] == 0
          and SFT_SHORT["invalid"] <= 0.10 * SFT_SHORT["cases_total"])
    (RUN_DIR / "selection.json").write_text(json.dumps(
        {"selected": SELECTED, "criteria_met": bool(ok), "run_id": RUN_ID}, indent=2))
    print("SELECIONADO:", SELECTED, "| critérios:", ok)
else:
    print("NENHUM selecionado: defina SELECTED e re-execute só esta célula.")


# ==== cell 8 ====
# Célula 8 — DPO (só após avaliar SFT e selecionar; gated duplo)
if not (RUN_DPO and SELECTED == "sft"):
    print("DPO_PULADO: exige RUN_DPO=True E SELECTED='sft' (avalie o SFT antes).")
else:
    from datasets import Dataset
    from trl import DPOConfig, DPOTrainer
    def _render(msgs, gen_prompt):
        try:
            return tok.apply_chat_template(msgs, tools=GUTO_TOOLS, tokenize=False,
                                           add_generation_prompt=gen_prompt, enable_thinking=False)
        except TypeError:
            return tok.apply_chat_template(msgs, tools=GUTO_TOOLS, tokenize=False,
                                           add_generation_prompt=gen_prompt)
    rows = [{"prompt": _render(p["prompt_messages"], True),
             "chosen": p["chosen"] + tok.eos_token,
             "rejected": p["rejected"] + tok.eos_token} for p in dpo]
    dt = DPOTrainer(model=model, processing_class=tok,
                    train_dataset=Dataset.from_list(rows),
                    args=DPOConfig(output_dir=str(RUN_DIR / "checkpoints_dpo"),
                                   per_device_train_batch_size=1, gradient_accumulation_steps=8,
                                   learning_rate=5e-6, num_train_epochs=1, beta=0.1,
                                   max_length=2048, report_to="none", seed=42))
    dt.train()
    dpo_dir = RUN_DIR / "adapter_dpo"; dpo_dir.mkdir(parents=True, exist_ok=True)
    model.save_pretrained(str(dpo_dir)); tok.save_pretrained(str(dpo_dir))
    print("DPO_OK", dpo_dir)


# ==== cell 9 ====
# Célula 9 — RELOAD em sessão nova: descarrega, recarrega do Drive e reavalia subconjunto
import gc
del model
globals().pop("trainer", None)
gc.collect(); torch.cuda.empty_cache()
model2, CLASS2 = load_base()
from peft import PeftModel
model2 = PeftModel.from_pretrained(model2, str(adapter_dir))
model2.eval()
tok2 = tf.AutoTokenizer.from_pretrained(MODEL_ID, trust_remote_code=False)
def gen2(messages, tools):
    tt = getattr(tok2, "tokenizer", tok2)
    try:
        prompt = tt.apply_chat_template(messages, tools=tools, tokenize=False,
                                        add_generation_prompt=True, enable_thinking=False)
    except TypeError:
        prompt = tt.apply_chat_template(messages, tools=tools, tokenize=False,
                                        add_generation_prompt=True)
    inp = tt(prompt, return_tensors="pt", add_special_tokens=False).to(model2.device)
    n0 = inp["input_ids"].shape[1]
    with torch.inference_mode():
        out = model2.generate(**inp, max_new_tokens=220, do_sample=False,
                              pad_token_id=tt.pad_token_id or tt.eos_token_id)
    return tt.decode(out[0][n0:], skip_special_tokens=False)
SMOKE = run_eval_dev(DEV_CASES[:4], gen2, "short")
(RUN_DIR / "eval_reload_smoke.json").write_text(json.dumps(SMOKE, indent=2, ensure_ascii=False))
_ref = {r["id"]: r["outcome"] for r in SFT_SHORT["results"][:4]}
_same = all(_ref[r["id"]] == r["outcome"] for r in SMOKE["results"]
            if r["outcome"] != "invalid_execution" and _ref[r["id"]] != "invalid_execution")
print("RELOAD_SMOKE", SMOKE["passed"], "/", SMOKE["valid"], "valid | consistente:", _same)
assert _same, "RELOAD diverge do adapter avaliado — checkpoint NÃO comprovado"
print("RELOAD_OK adapter recarregado do Drive reproduz o SFT avaliado")


# ==== cell 10 ====
# Célula 10 — SALVAR E PARAR
import time
print(f"wall_min={(time.time() - _t0) / 60.0:.2f} (teto manual: {MAX_WALL_MINUTES} min)")
print("Durável no Drive:", RUN_DIR)
print("AGORA: Runtime -> Disconnect. Depois confirme assignments=0 (CLI/UI).")

