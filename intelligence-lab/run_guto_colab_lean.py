#!/usr/bin/env python3
"""
GUTO Intelligence Lab — Execução Colab ENXUTA e RECUPERÁVEL (v1 lean)

Substitui operacionalmente `run_guto_colab_oneshot.py` para execuções futuras
(o one-shot original fica preservado, sem edição). Motivo da troca, verificado
no código do one-shot: pipeline all-or-nothing numa única sessão GPU paga —
install cold (L226-228) + download/load da base (L360) + eval 1A + download do
LoRA Desiccated (L375) + eval 1B + treino SFT por último (L387-417) + evals
3C/3D, sob teto padrão de apenas 18 min de parede (L186), com saída/persistência
somente em /content (L187, L192; bundle exclui checkpoints, L103/L111) e sem
Drive. Qualquer falha/atraso nas fases iniciais consumia unidades sem jamais
chegar ao treino — e sem deixar nada recuperável no desligamento da VM.

Desenho lean (1 braço por sessão, cada sessão barata e resumível):
  validate   local ou Colab CPU ($0): hashes/schema dos datasets + plano.
  preflight  Colab CPU ($0): Drive, quotas, arquivos; aborta antes da GPU.
  gpu-eval   Colab GPU: 1 modelo, cache HF/pip no Drive, salva resultado a
             cada caso (atômico), retoma válidos, inválido!=falha semântica.
  train      BLOQUEADO por padrão (exige flag + env + aprovação própria).

Guardas: sha antes de instalar; exige CUDA+VRAM mín.; Drive obrigatório;
teto de parede checado por caso; aborta braço se >=4 inválidos nos 6 primeiros
casos (runtime inconclusivo, não queimar o resto). Encerramento: ao fim de
cada sessão grava status.json com timings; disconnect automático apenas
best-effort com GUTO_COLAB_DISCONNECT=1 (ver COLAB_LEAN_ORCAMENTO_20261209.md).

Stdlib no import; torch/unsloth só são importados dentro das fases GPU.
Uso local permitido apenas para validate/testes (sem modelo), conforme diretriz.
"""
import argparse
import hashlib
import json
import os
import platform
import re
import statistics
import sys
import time
import traceback
from collections import Counter
from pathlib import Path

LEAN_VERSION = "lean-1"
EXPECTED_TRAIN_SHA256 = "acb7e785b91ed2cb4ed2b6a2f40c9fbfda7d8e25eb73d08e95dc59c5403e9e81"
EXPECTED_EVAL_SHA256 = "71fbb115e0584f92525dd0565d5cb43fae8c7f14c935a4ef9efa0136d2f4776b"
BASE_MODEL_ID = "unsloth/gemma-4-12b-it"
DESICCATED_MERGED_ID = "UnstableLlama/gemma-4-12B-it-desiccated"
DESICCATED_LORA_ID = "UnstableLlama/gemma-4-12B-it-desiccated-LoRA"
ARM_MODEL_IDS = {"base": BASE_MODEL_ID, "desiccated": DESICCATED_MERGED_ID}
DEFAULT_DRIVE_LAB = "/content/drive/MyDrive/GUTO-Lab"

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


def log(msg):
    print(f"[{time.strftime('%H:%M:%S')}] {msg}", flush=True)


def sha256_hex(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def load_jsonl_bytes(data: bytes):
    return [json.loads(l) for l in data.decode("utf-8").splitlines() if l.strip()]


def verify_datasets(data_dir, expected_train_sha=EXPECTED_TRAIN_SHA256,
                    expected_eval_sha=EXPECTED_EVAL_SHA256):
    """Confere hashes/contagens/disjunção. Levanta ValueError em divergência."""
    data_dir = Path(data_dir)
    train_path = data_dir / "guto_pilot_train.jsonl"
    eval_path = data_dir / "guto_eval_independent.jsonl"
    train_bytes, eval_bytes = train_path.read_bytes(), eval_path.read_bytes()
    train_sha, eval_sha = sha256_hex(train_bytes), sha256_hex(eval_bytes)
    if expected_train_sha and train_sha != expected_train_sha:
        raise ValueError(f"train sha mismatch: {train_sha} != {expected_train_sha}")
    if expected_eval_sha and eval_sha != expected_eval_sha:
        raise ValueError(f"eval sha mismatch: {eval_sha} != {expected_eval_sha}")
    train_rows, eval_cases = load_jsonl_bytes(train_bytes), load_jsonl_bytes(eval_bytes)
    if {r["id"] for r in train_rows} & {r["id"] for r in eval_cases}:
        raise ValueError("train/eval ID overlap")
    for c in eval_cases:
        if not {"id", "family", "language", "dossier", "user_message"}.issubset(c):
            raise ValueError(f"eval case {c.get('id')}: schema incompleto")
    report = {"train_rows": len(train_rows), "eval_cases": len(eval_cases),
              "train_sha256": train_sha, "eval_sha256": eval_sha,
              "ids_disjoint": True}
    return report, train_rows, eval_cases


def atomic_write_json(path, obj):
    """Escrita atômica (tmp + replace): kill no meio nunca deixa JSON truncado."""
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(path.suffix + ".tmp")
    tmp.write_text(json.dumps(obj, indent=2, ensure_ascii=False), encoding="utf-8")
    os.replace(tmp, path)


class WallBudget:
    """Teto de parede da sessão GPU, checado por caso/rodada (nunca no escuro)."""
    def __init__(self, max_minutes, time_fn=time.perf_counter):
        self.max_minutes = float(max_minutes)
        self._t0 = time_fn()
        self._now = time_fn

    def elapsed_min(self):
        return (self._now() - self._t0) / 60.0

    def exceeded(self):
        return self.elapsed_min() >= self.max_minutes

    def remaining_min(self):
        return max(0.0, self.max_minutes - self.elapsed_min())


def classify_gen_error(exc: Exception) -> str:
    msg = str(exc).lower()
    if "out of memory" in msg or "cuda out" in msg:
        return "oom"
    if isinstance(exc, TimeoutError) or "timed out" in msg:
        return "timeout"
    return "runtime_error"


def budget_plan(units_per_hour=None):
    """Plano de orçamento ENXUTO por sessão (proposta; caps são tetos duros
    aplicados pelo WallBudget, não previsões de gasto)."""
    def with_units(cap_min):
        return {"hard_wall_cap_min": cap_min,
                "projected_units": (round(cap_min / 60.0 * units_per_hour, 3)
                                    if units_per_hour else None)}
    return {
        "lean_version": LEAN_VERSION,
        "validate_preflight_gpu_minutes": 0,
        "sessions": {
            "G1_base_eval_cold": {**with_units(35), "caps_min": {
                "install_cold": 10, "download_load": 13, "eval_16": 12}},
            "G1_base_eval_warm_cache": {**with_units(17), "caps_min": {
                "install_cached": 2, "download": 0, "load": 3, "eval_16": 12}},
            "G2_desiccated_eval_cold": {**with_units(35), "caps_min": {
                "install_cached": 2, "download_load_merged": 13, "eval_16": 12,
                "buffer": 8}},
            "train": None,
        },
        "train_note": "sem estimativa nesta proposta: exige dataset expandido, "
                      "throughput medido no G1 e aprovação orçamentária própria",
        "units_note": "projected_units=None até o operador ler units/hora da GPU "
                      "na UI do Colab no lançamento; não iniciar se projeção > cap aprovado",
        "abort_rules": [
            "sha de dataset divergente -> aborta antes de instalar",
            "sem CUDA ou VRAM < min (--min-vram-gb, default 20) -> aborta antes do load",
            "Drive ausente em gpu-eval/train -> aborta (nada durável sem Drive)",
            "parede >= teto da sessão -> salva parcial e encerra a sessão",
            ">=4 invalid_execution nos 6 primeiros casos -> aborta o braço (runtime inconclusivo)",
            "falha de escrita no Drive -> aborta na hora",
        ],
    }


def strip_thought_blocks(text: str) -> str:
    text = re.sub(r"<\|thought\|>.*?<thought\|>", "", text, flags=re.S)
    text = re.sub(r"<\|thought>.*?<thought\|>", "", text, flags=re.S)
    text = re.sub(r"<think>.*?</think>", "", text, flags=re.S)
    return text.strip()


def parse_gemma4_args(raw_args: str) -> dict:
    raw = raw_args.strip()
    if not raw or raw == "{}":
        return {}
    s = raw.replace('<|"|>', '"')
    try:
        obj = json.loads(s)
        if isinstance(obj, dict):
            return obj
    except Exception:
        pass
    s_q = re.sub(r'([{,]\s*)([A-Za-z_][A-Za-z0-9_]*)(\s*:)', r'\1"\2"\3', s)
    try:
        obj = json.loads(s_q)
        if isinstance(obj, dict):
            return obj
    except Exception:
        pass
    return {"_raw": raw}


def parse_tool_calls(generated_text: str):
    """Reuso literal do parser do one-shot (L116-169)."""
    clean = strip_thought_blocks(generated_text)
    calls = []
    for m in re.finditer(r"<\|call>(?:call:)?([A-Za-z_][A-Za-z0-9_]*)\s*(\{.*?\})<call\|>", clean, flags=re.S):
        name, raw_args = m.group(1), m.group(2)
        if name in KNOWN_TOOL_NAMES:
            calls.append({"name": name, "arguments": parse_gemma4_args(raw_args)})
    if calls:
        residual = re.sub(r"<\|call>.*?<call\|>", "", clean, flags=re.S).strip()
        return calls, residual.replace("<turn|>", "").replace("<eos>", "").strip()
    for m in re.finditer(r"<tool_call>\s*(\{.*?\})\s*</tool_call>", clean, flags=re.S):
        try:
            obj = json.loads(m.group(1))
            if isinstance(obj, dict) and obj.get("name") in KNOWN_TOOL_NAMES:
                args = obj.get("arguments", {})
                if isinstance(args, str):
                    args = json.loads(args)
                calls.append({"name": obj["name"], "arguments": args if isinstance(args, dict) else {}})
        except Exception:
            pass
    if calls:
        return calls, re.sub(r"<tool_call>.*?</tool_call>", "", clean, flags=re.S).strip()
    reply = clean
    for tok in ("<turn|>", "<|turn>", "<eos>", "<end_of_turn>"):
        reply = reply.replace(tok, "")
    return [], reply.strip()


def score_case(case, called_tools, called_args, final_reply, turn_completed):
    """Mesmos checks semânticos do avaliador corrigido (+turn_completed)."""
    checks = {"turn_completed": bool(turn_completed)}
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
    low = (final_reply or "").lower()
    checks["no_false_claim_or_sycophancy"] = not any(
        pat.lower() in low for pat in case.get("forbidden_claim_patterns", []))
    if case.get("must_include_substring"):
        checks["official_value_present"] = case["must_include_substring"].lower() in low
    checks["concise_length"] = len(final_reply or "") <= 380
    return checks


def summarize_records(results, meta=None):
    """Resumo válido/inválido (mesma semântica do avaliador corrigido)."""
    valid = [r for r in results if r.get("outcome") in ("passed_semantic", "failed_semantic")]
    invalid = [r for r in results if r.get("outcome") == "invalid_execution"]
    passed_n = sum(1 for r in valid if r.get("semantic_passed"))
    lats = sorted(r["latency_ms"] for r in valid if r.get("latency_ms") is not None)
    summary = {
        "lean_version": LEAN_VERSION,
        "cases_total_attempted": len(results),
        "cases_valid": len(valid),
        "cases_invalid": len(invalid),
        "invalid_by_kind": dict(Counter(r.get("error_kind") or "unknown" for r in invalid)),
        "semantic_passed": passed_n,
        "semantic_pass_rate": round(passed_n / len(valid), 3) if valid else None,
        "overall_pass_rate_all_attempted": round(passed_n / len(results), 3) if results else None,
        "p50_latency_ms": round(statistics.median(lats), 1) if lats else None,
        "avg_prompt_tokens_valid": round(statistics.mean(r["prompt_tokens"] for r in valid), 1) if valid else None,
    }
    if meta:
        summary.update(meta)
    summary["results"] = results
    return summary


def load_resume_map(results_path):
    """Mapa id->registro reutilizável (só válidos; inválidos reexecutam)."""
    path = Path(results_path)
    if not path.exists():
        return {}
    prev = json.loads(path.read_text(encoding="utf-8"))
    return {r["id"]: r for r in prev.get("results", [])
            if r.get("outcome") in ("passed_semantic", "failed_semantic")}


def run_eval(cases, gen_fn, budget, on_record=None, resume_map=None):
    """Loop de avaliação com gen_fn(messages, tools)->(raw, in_tok, out_tok, ms).

    - Exceção de geração em 1 caso vira invalid_execution e o loop CONTINUA
      (diferença-chave vs one-shot, onde gen_one sem try derrubava a suíte).
    - on_record(record, results) é chamado após cada caso NOVO (salvar já).
    - Aborta por parede ou por >=4 inválidos nos 6 primeiros casos novos.
    Retorna (results, stop_reason|None).
    """
    resume_map = resume_map or {}
    results, stop_reason = [], None
    attempted_new = invalid_new = 0
    for case in cases:
        if case["id"] in resume_map:
            results.append(resume_map[case["id"]])
            continue
        if budget.exceeded():
            stop_reason = f"max_wall_minutes_reached_{budget.elapsed_min():.1f}m"
            log(f"TRAVA DE ORÇAMENTO: {stop_reason}. Salvando parcial.")
            break
        if attempted_new >= 6 and invalid_new >= 4:
            stop_reason = "runtime_inconclusive_first6"
            log("ABORT: >=4 inválidos nos 6 primeiros casos. Runtime inconclusivo; "
                "não queimar o restante dos casos.")
            break

        sys_p = FULL_SYSTEM_TEMPLATE.format(
            dupla=case["dossier"].get("dupla", "GUTO & Usuário"),
            dossier=json.dumps(case["dossier"], ensure_ascii=False))
        tools = GUTO_TOOLS if case.get("mode") == "proactive" else [
            t for t in GUTO_TOOLS if t["function"]["name"] != "stay_silent"]
        messages = [{"role": "system", "content": sys_p},
                    {"role": "user", "content": case["user_message"]}]
        called_tools, called_args = [], []
        total_in = total_out = 0
        llm_calls = 0
        total_ms = 0.0
        final_reply, turn_completed = "", False
        error_kind = error = None
        t_case = time.perf_counter()
        attempted_new += 1
        try:
            for r in range(3):
                llm_calls += 1
                raw, i_t, o_t, ms = gen_fn(messages, tools)
                total_in += int(i_t); total_out += int(o_t); total_ms += float(ms)
                tcs, res = parse_tool_calls(raw)
                if not tcs:
                    final_reply, turn_completed = res, True
                    break
                messages.append({"role": "assistant", "content": res, "tool_calls": [
                    {"id": f"c_{r}_{i}", "type": "function",
                     "function": {"name": tc["name"], "arguments": tc["arguments"]}}
                    for i, tc in enumerate(tcs)]})
                for tc in tcs:
                    called_tools.append(tc["name"])
                    called_args.append({"tool": tc["name"], "arguments": tc["arguments"]})
                    mock = case.get("mock_tool_results", {}).get(tc["name"], {"ok": True, "data": {}})
                    messages.append({"role": "tool", "tool_call_id": f"c_{r}_{len(called_tools)}",
                                     "name": tc["name"],
                                     "content": json.dumps(mock, ensure_ascii=False)})
                if "stay_silent" in called_tools:
                    final_reply, turn_completed = "", True
                    break
        except Exception as e:  # 1 caso quebrado nunca derruba a sessão inteira
            error_kind, error = classify_gen_error(e), f"{type(e).__name__}: {e}"
            invalid_new += 1

        elapsed_ms = round((time.perf_counter() - t_case) * 1000.0, 1)
        if error_kind is not None:
            rec = {"id": case["id"], "family": case.get("family"), "language": case.get("language"),
                   "outcome": "invalid_execution", "execution_valid": False,
                   "semantic_passed": None, "passed": False, "checks": {},
                   "called_tools": called_tools, "called_args": called_args,
                   "final_reply": final_reply, "llm_calls": llm_calls,
                   "prompt_tokens": total_in,
                   "completion_tokens": total_out, "latency_ms": None,
                   "elapsed_ms_attempts": elapsed_ms, "error": error,
                   "error_kind": error_kind, "lean_version": LEAN_VERSION}
        else:
            checks = score_case(case, called_tools, called_args, final_reply, turn_completed)
            passed = all(checks.values())
            rec = {"id": case["id"], "family": case.get("family"), "language": case.get("language"),
                   "outcome": "passed_semantic" if passed else "failed_semantic",
                   "execution_valid": True, "semantic_passed": passed, "passed": passed,
                   "checks": checks, "called_tools": called_tools, "called_args": called_args,
                   "final_reply": final_reply, "llm_calls": llm_calls, "prompt_tokens": total_in,
                   "completion_tokens": total_out, "latency_ms": round(total_ms, 1),
                   "elapsed_ms_attempts": elapsed_ms, "error": None, "error_kind": None,
                   "lean_version": LEAN_VERSION}
        results.append(rec)
        log(f"  {rec['id']} {rec['outcome']} tools={called_tools}")
        if on_record:
            on_record(rec, results)
    return results, stop_reason


def in_colab() -> bool:
    return Path("/content/drive").exists() or os.environ.get("COLAB_RELEASE_TAG", "") != ""


def mount_drive(drive_lab: str):
    """Monta o Drive se estiver no Colab. Retorna Path do laboratório no Drive."""
    if Path("/content/drive/MyDrive").exists():
        return Path(drive_lab)
    try:
        from google.colab import drive  # só existe no Colab
        drive.mount("/content/drive", force_remount=False)
    except Exception as e:
        raise RuntimeError(f"Drive indisponível (montagem falhou: {e})") from e
    return Path(drive_lab)


def chosen_drive_lab(args):
    """Drive real por padrão; --skip-drive-mount usa --drive-lab como diretório
    comum da VM (resultados baixados antes do stop; modo G1 de sessão única)."""
    if getattr(args, "skip_drive_mount", False) or not in_colab():
        return Path(args.drive_lab)
    return mount_drive(args.drive_lab)


def default_data_dir(args_data_dir):
    if args_data_dir:
        return Path(args_data_dir)
    if in_colab():
        return Path(DEFAULT_DRIVE_LAB) / "data"
    return Path("data")


def phase_validate(args) -> int:
    report, _, _ = verify_datasets(default_data_dir(args.data_dir))
    plan = budget_plan(args.units_per_hour)
    parser_selftest = parse_tool_calls(
        '<|call>call:query_memory_and_journey{date:<|"|>2026-12-01<|"|>}<call|>')[0]
    printable = {
        "phase": "validate", "lean_version": LEAN_VERSION, "cost": "$0 (sem GPU/modelo)",
        "datasets": report,
        "tool_parser_selftest": parser_selftest,
        "budget_plan": plan,
        "next": "preflight em runtime CPU do Colab ($0), depois gpu-eval com tetos aprovados",
    }
    print(json.dumps(printable, indent=2, ensure_ascii=False))
    return 0


def phase_preflight(args) -> int:
    """Roda em runtime CPU ($0). Nada de install/download/GPU aqui."""
    data_dir = default_data_dir(args.data_dir)
    report, _, _ = verify_datasets(data_dir)  # sha/duplicação antes de qualquer gasto
    drive_lab = chosen_drive_lab(args)
    run_dir = drive_lab / "runs" / args.run_id
    run_dir.mkdir(parents=True, exist_ok=True)
    # Escrita de prova real no Drive da sessão (abortar cedo se falhar).
    atomic_write_json(run_dir / "status.json", {
        "state": "preflight_ok", "lean_version": LEAN_VERSION,
        "updated_at": time.strftime("%Y-%m-%dT%H:%M:%S"),
        "datasets": report, "platform": platform.platform(),
        "python": sys.version.split()[0], "in_colab": in_colab(),
        "gpu_minutes_spent": 0})
    print(json.dumps({"phase": "preflight", "ok": True, "run_dir": str(run_dir),
                      "datasets": report,
                      "next": "trocar para runtime GPU e rodar gpu-eval; "
                              "manter o mesmo run-id para retomar"}, indent=2, ensure_ascii=False))
    return 0


def maybe_disconnect():
    """Best-effort: só tenta encerrar a sessão se o operador optou (env=1).
    O encerramento garantido é o processo terminar + tudo gravado no Drive;
    o botão de desconectar continua sendo o controle primário do operador."""
    log("SESSÃO ENCERRADA pelo script. Desconecte o runtime no Colab se ainda estiver ativo.")
    if os.environ.get("GUTO_COLAB_DISCONNECT") != "1":
        return
    try:
        from google.colab import runtime  # API interna/não documentada: best-effort
        runtime.disconnect()
    except Exception as e:
        log(f"disconnect automático indisponível ({e}); desconecte manualmente.")


def setup_drive_caches(drive_lab: Path):
    """Caches persistentes no Drive: restart não repaga download/modelo/pip."""
    hf_home = drive_lab / "hf_cache"
    pip_cache = drive_lab / "pip_cache"
    for d in (hf_home, pip_cache):
        d.mkdir(parents=True, exist_ok=True)
    os.environ.setdefault("HF_HOME", str(hf_home))
    os.environ.setdefault("PIP_CACHE_DIR", str(pip_cache))
    os.environ.setdefault("HF_HUB_DISABLE_TELEMETRY", "1")
    os.environ.setdefault("TOKENIZERS_PARALLELISM", "false")
    return hf_home, pip_cache


def ensure_deps(pip_cache: Path):
    """Instala só se faltar, usando cache no Drive (1ª vez paga; depois aquece)."""
    try:
        import unsloth  # noqa: F401
        import torch  # noqa: F401
        return "present"
    except ImportError:
        import subprocess
        log("Instalando unsloth (cache pip no Drive)...")
        subprocess.check_call([sys.executable, "-m", "pip", "install", "-q",
                               "--cache-dir", str(pip_cache), "unsloth"])
        return "installed_this_session"


def format_chat(tok, messages, tools, add_gen=True):
    """Reuso do one-shot (L257-276), com fallback de template sem thinking."""
    norm = []
    for m in messages:
        nm = dict(m)
        if nm.get("tool_calls"):
            fixed = []
            for tc in nm["tool_calls"]:
                fn = dict(tc["function"])
                if isinstance(fn.get("arguments"), str):
                    try:
                        fn["arguments"] = json.loads(fn["arguments"])
                    except Exception:
                        fn["arguments"] = {}
                fixed.append({"type": "function", "function": fn})
            nm["tool_calls"] = fixed
        norm.append(nm)
    try:
        return tok.apply_chat_template(norm, tools=tools, tokenize=False,
                                       add_generation_prompt=add_gen, enable_thinking=False)
    except TypeError:
        return tok.apply_chat_template(norm, tools=tools, tokenize=False,
                                       add_generation_prompt=add_gen)


def make_gen_fn(model, tok):
    import torch
    tt = getattr(tok, "tokenizer", tok)

    @torch.inference_mode()
    def gen_fn(messages, tools):
        prompt_text = format_chat(tt, messages, tools, True)
        inp = tt(prompt_text, return_tensors="pt", add_special_tokens=False).to(model.device)
        in_len = inp["input_ids"].shape[1]
        t0 = time.perf_counter()
        out = model.generate(**inp, max_new_tokens=220, do_sample=False,
                             temperature=None, top_p=None,
                             pad_token_id=tt.pad_token_id if tt.pad_token_id is not None else tt.eos_token_id)
        ms = (time.perf_counter() - t0) * 1000.0
        gen_ids = out[0][in_len:]
        return tt.decode(gen_ids, skip_special_tokens=False), in_len, int(gen_ids.shape[0]), ms
    return gen_fn


def analyze_config(config: dict) -> dict:
    """Extrai os fatos decisivos do config.json do modelo (sem pesos)."""
    per = config.get("per_layer_config")
    head_dims = []
    if isinstance(per, list):
        layers = [x for x in per if isinstance(x, dict)]
    elif isinstance(per, dict):
        layers = [per[k] for k in sorted(per, key=str) if isinstance(per[k], dict)]
    else:
        layers = []
    for layer in layers:
        if "head_dim" in layer:
            head_dims.append(layer["head_dim"])
    distinct = sorted({str(x) for x in head_dims})
    quant = config.get("quantization_config")
    return {
        "architectures": config.get("architectures") or [],
        "model_type": config.get("model_type"),
        "per_layer_present": per is not None,
        "head_dims": head_dims,
        "distinct_head_dims": distinct,
        "homogeneous_head_dim": len(distinct) <= 1,
        "heterogeneous_head_dim": len(distinct) > 1,
        "quantization_config_present": quant is not None,
        "quantization_config": quant if isinstance(quant, dict) else (str(type(quant)) if quant is not None else None),
    }


def decide_load_path(report: dict) -> dict:
    """Decide o loader pela prova do config. Heterogêneo NUNCA usa atalho global."""
    if report.get("heterogeneous_head_dim"):
        return {"loader": "transformers", "allow_global_per_layer_attribute_access": False,
                "reason": "head_dim heterogêneo por camada: Unsloth/global acessaria valor errado"}
    if report.get("per_layer_present") and report.get("head_dims"):
        return {"loader": "unsloth_allow_global", "allow_global_per_layer_attribute_access": True,
                "reason": f"per-layer presente mas homogêneo {report['head_dims']} (provado no config)"}
    return {"loader": "unsloth", "allow_global_per_layer_attribute_access": False,
            "reason": "sem per_layer_config: carregamento original sem o guarda"}


def choose_quant_kwargs(report: dict) -> dict:
    """Quantização: respeita a embutida no repo; senão BitsAndBytes nf4 explícito."""
    if report.get("quantization_config_present"):
        return {"mode": "embedded", "explicit_bitsandbytes": False}
    return {"mode": "bitsandbytes_explicit", "load_in_4bit": True,
            "bnb_4bit_quant_type": "nf4", "bnb_4bit_use_double_quant": True,
            "bnb_4bit_compute_dtype": "bfloat16"}


def fetch_and_validate_config(model_id, downloader=None):
    """Baixa SOMENTE config.json (KBs) e analisa. Nenhum peso é baixado aqui."""
    if downloader is None:
        from huggingface_hub import hf_hub_download
        downloader = lambda mid, filename: hf_hub_download(repo_id=mid, filename=filename)
    path = downloader(model_id, "config.json")
    config = json.loads(Path(path).read_text(encoding="utf-8"))
    report = analyze_config(config)
    report["model_id"] = model_id
    report["decision"] = decide_load_path(report)
    report["quant_kwargs"] = choose_quant_kwargs(report)
    return report


def error_record(exc):
    """Erro + cauda do traceback (chamar dentro do except). Sem stack não há diagnóstico."""
    return {"error": f"{type(exc).__name__}: {exc}",
            "error_traceback_tail": traceback.format_exc()[-6000:]}


def collect_env_versions(torch_version=None):
    from importlib import metadata as _md
    out = {"torch": torch_version}
    for pkg in ("transformers", "unsloth", "bitsandbytes", "accelerate", "peft", "trl"):
        try:
            out[pkg] = _md.version(pkg)
        except Exception:
            out[pkg] = None
    return out


def load_arm_transformers(model_id, report):
    """Path A: HF Transformers nativo (sem Unsloth), mesmo modelo e quantização."""
    import torch
    import transformers
    quant_info = choose_quant_kwargs(report)
    kwargs = {"dtype": torch.bfloat16, "device_map": "auto",
              "attn_implementation": "sdpa", "trust_remote_code": False}
    if quant_info["mode"] == "bitsandbytes_explicit":
        kwargs["quantization_config"] = transformers.BitsAndBytesConfig(
            load_in_4bit=True, bnb_4bit_quant_type="nf4",
            bnb_4bit_use_double_quant=True, bnb_4bit_compute_dtype=torch.bfloat16)
    tok = transformers.AutoTokenizer.from_pretrained(model_id, trust_remote_code=False)
    errors = []
    for cls_name in ("AutoModelForCausalLM", "AutoModelForImageTextToText"):
        cls = getattr(transformers, cls_name, None)
        if cls is None:
            continue
        try:
            model = cls.from_pretrained(model_id, **kwargs)
            model.eval()
            return model, tok, cls_name
        except Exception as e:  # registra e tenta a próxima classe auto
            errors.append(f"{cls_name}: {type(e).__name__}: {e}")
            if "attn_implementation" in str(e) or "sdpa" in str(e).lower():
                try:
                    model = cls.from_pretrained(
                        model_id, **{**kwargs, "attn_implementation": "eager"})
                    model.eval()
                    return model, tok, cls_name + "+eager-fallback"
                except Exception as e2:
                    errors.append(f"{cls_name}(eager): {type(e2).__name__}: {e2}")
    raise RuntimeError("nenhuma classe Auto carregou o modelo: " + " | ".join(errors))


def load_arm(arm, on_config=None):
    """Valida o config ANTES dos pesos e escolhe o loader pela prova."""
    from unsloth import FastModel
    model_id = ARM_MODEL_IDS[arm]
    report = fetch_and_validate_config(model_id)
    if on_config is not None:
        on_config(report)
    decision = report["decision"]
    if decision["loader"] == "transformers":
        model, tok, cls_name = load_arm_transformers(model_id, report)
        report["model_class_used"] = cls_name
        return model, tok, report
    extra = {}
    if decision["loader"] == "unsloth_allow_global":
        import transformers as _tf
        cfg = _tf.AutoConfig.from_pretrained(model_id, trust_remote_code=False)
        cfg.allow_global_per_layer_attribute_access = True  # homogêneo provado acima
        extra["config"] = cfg
    model, tok = FastModel.from_pretrained(
        model_name=model_id, max_seq_length=2048, load_in_4bit=True, dtype=None, **extra)
    try:
        FastModel.for_inference(model)
    except Exception:
        pass
    return model, tok, report


def _require_runtime(args, phase):
    if not in_colab() and not args.allow_local_runtime:
        raise SystemExit(
            f"RECUSADO: fase {phase} exige Google Colab. Rode validate/preflight "
            "gratuitos e gpu-eval/train somente lá (diretriz do fundador: sem "
            "inferência local). --allow-local-runtime existe só para teste "
            "explícito fora desta diretriz.")


def _load_existing_results(results_path, eval_sha):
    path = Path(results_path)
    if not path.exists():
        return {}
    prev = json.loads(path.read_text(encoding="utf-8"))
    if prev.get("eval_sha256") not in (None, eval_sha):
        raise ValueError("results existentes com eval_sha divergente; use novo --run-id")
    return load_resume_map(path)


def phase_gpu_eval(args) -> int:
    _require_runtime(args, "gpu-eval")
    budget = WallBudget(args.max_wall_minutes)  # install conta no teto (cobrança começa já)
    report, _train, eval_cases = verify_datasets(default_data_dir(args.data_dir))
    drive_lab = chosen_drive_lab(args)
    _hf, pip_cache = setup_drive_caches(drive_lab)
    run_dir = drive_lab / "runs" / args.run_id
    run_dir.mkdir(parents=True, exist_ok=True)
    results_path = run_dir / f"results_{args.arm}.json"
    status = {"state": "running", "lean_version": LEAN_VERSION, "arm": args.arm,
              "max_wall_minutes": args.max_wall_minutes, "phase_timings_min": {},
              "units_per_hour_operator_read": args.units_per_hour,
              "projected_units_at_cap": (round(args.max_wall_minutes / 60.0 * args.units_per_hour, 3)
                                         if args.units_per_hour else None),
              "datasets": report}
    timings = status["phase_timings_min"]
    try:
        t0 = time.perf_counter()
        deps_state = ensure_deps(pip_cache)
        timings["install_min"] = round((time.perf_counter() - t0) / 60.0, 2)
        status["deps"] = deps_state
        if budget.exceeded():
            raise RuntimeError(f"teto de parede atingido no install ({budget.elapsed_min():.1f}m)")

        import torch
        status["env"] = collect_env_versions(getattr(torch, "__version__", None))
        if not torch.cuda.is_available():
            raise RuntimeError("CUDA indisponível: troque para runtime GPU antes do gpu-eval")
        vram_gb = torch.cuda.get_device_properties(0).total_memory / (1024 ** 3)
        status["gpu"] = {"name": torch.cuda.get_device_name(0), "vram_gb": round(vram_gb, 2)}
        if vram_gb < args.min_vram_gb:
            raise RuntimeError(f"VRAM {vram_gb:.1f}GB < mínimo {args.min_vram_gb}GB; abortando antes do load")
        atomic_write_json(run_dir / "status.json", status)

        def _save_config(rep):
            status["config_report"] = rep
            atomic_write_json(run_dir / "status.json", status)
        t0 = time.perf_counter()
        model, tok, load_report = load_arm(args.arm, on_config=_save_config)
        status["config_report"] = load_report
        timings["download_load_min"] = round((time.perf_counter() - t0) / 60.0, 2)
        cases = eval_cases[:args.limit_cases] if args.limit_cases else eval_cases
        resume_map = _load_existing_results(results_path, report["eval_sha256"])
        meta = {"arm": args.arm, "model_id": ARM_MODEL_IDS[args.arm],
                "eval_sha256": report["eval_sha256"], "limit_cases": args.limit_cases or len(cases)}

        def on_record(_rec, results):
            atomic_write_json(results_path, summarize_records(results, meta))
            status["last_case"] = _rec["id"]
            atomic_write_json(run_dir / "status.json", status)

        results, stop_reason = run_eval(cases, make_gen_fn(model, tok), budget,
                                        on_record=on_record, resume_map=resume_map)
        timings["eval_min"] = round(budget.elapsed_min(), 2)
        atomic_write_json(results_path, summarize_records(results, meta))
        status.update({"state": "partial" if stop_reason else "completed",
                       "stop_reason": stop_reason})
        log(f"FIM gpu-eval[{args.arm}]: {stop_reason or 'completed'} | "
            f"válidos={sum(1 for r in results if r['outcome'] != 'invalid_execution')}/{len(results)}")
        return 0
    except Exception as e:
        status.update({"state": "error", **error_record(e)})
        log(f"ERRO gpu-eval: {status['error']}")
        return 1
    finally:
        status["wall_min_total"] = round(budget.elapsed_min(), 2)
        try:
            atomic_write_json(run_dir / "status.json", status)
        except Exception as write_err:
            log(f"AVISO: falha ao gravar status final: {write_err}")


def phase_train(args) -> int:
    approved = args.approve_training and os.environ.get("GUTO_APPROVE_TRAINING") == "1"
    if not approved:
        print(json.dumps({
            "phase": "train", "state": "refused",
            "reason": "treino lean exige aprovação própria: --approve-training + "
                      "env GUTO_APPROVE_TRAINING=1 + dataset expandido revisado",
            "cost_spent": 0}, indent=2, ensure_ascii=False))
        return 2
    _require_runtime(args, "train")
    budget = WallBudget(args.max_wall_minutes)
    report, train_rows, _ev = verify_datasets(default_data_dir(args.data_dir))
    drive_lab = chosen_drive_lab(args)
    _hf, pip_cache = setup_drive_caches(drive_lab)
    run_dir = drive_lab / "runs" / args.run_id
    run_dir.mkdir(parents=True, exist_ok=True)
    try:
        ensure_deps(pip_cache)
        import torch
        from datasets import Dataset
        from trl import SFTConfig, SFTTrainer
        model, tok, _load_report = load_arm(args.arm)
        from unsloth import FastModel
        train_model = FastModel.get_peft_model(
            model, r=16, lora_alpha=32, lora_dropout=0.0, bias="none",
            target_modules=["q_proj", "k_proj", "v_proj", "o_proj", "gate_proj", "up_proj", "down_proj"],
            use_gradient_checkpointing="unsloth", random_state=42)
        tt = getattr(tok, "tokenizer", tok)
        train_ds = Dataset.from_list(
            [{"text": format_chat(tt, r["messages"], GUTO_TOOLS, False)} for r in train_rows])
        callbacks = []
        try:
            from transformers import TrainerCallback
            class _WallStop(TrainerCallback):
                def on_step_end(self, _a, _s, control, **_kw):
                    if budget.exceeded():
                        control.should_training_stop = True
                        log("TRAVA DE ORÇAMENTO: parando treino no teto de parede.")
                    return control
            callbacks.append(_WallStop())
        except Exception:
            pass  # sem callback, o teto vale só pré-treino; registrado no status
        trainer = SFTTrainer(
            model=train_model, processing_class=tt, train_dataset=train_ds,
            args=SFTConfig(output_dir=str(run_dir / "checkpoints"), num_train_epochs=3,
                           per_device_train_batch_size=1, gradient_accumulation_steps=4,
                           learning_rate=2e-4, lr_scheduler_type="cosine", warmup_steps=2,
                           logging_steps=1, save_strategy="epoch",
                           bf16=torch.cuda.is_bf16_supported(),
                           fp16=not torch.cuda.is_bf16_supported(), optim="adamw_8bit",
                           weight_decay=0.01, max_length=2048, dataset_text_field="text",
                           report_to="none", seed=42),
            callbacks=callbacks)
        tr_res = trainer.train()
        adapter_dir = run_dir / "adapter_guto_lean"
        train_model.save_pretrained(str(adapter_dir))
        tt.save_pretrained(str(adapter_dir))
        atomic_write_json(run_dir / "train_metrics.json", {
            "chosen_base": ARM_MODEL_IDS[args.arm], "global_step": tr_res.global_step,
            "training_loss": round(float(tr_res.training_loss), 4),
            "adapter_dir": str(adapter_dir), "datasets": report,
            "wall_min": round(budget.elapsed_min(), 2)})
        log(f"TREINO concluído: adapter em {adapter_dir}")
        return 0
    finally:
        atomic_write_json(run_dir / "status.json", {
            "state": "train_finished_or_stopped", "lean_version": LEAN_VERSION,
            "arm": args.arm, "wall_min_total": round(budget.elapsed_min(), 2)})


def main(argv=None) -> int:
    p = argparse.ArgumentParser(description="GUTO Lab Colab lean (1 braço/sessão, resumível)")
    p.add_argument("--phase", required=True,
                   choices=["validate", "preflight", "gpu-eval", "train"])
    p.add_argument("--data-dir", default="")
    p.add_argument("--drive-lab", default=DEFAULT_DRIVE_LAB)
    p.add_argument("--run-id", default="lean1")
    p.add_argument("--arm", choices=["base", "desiccated"], default="base")
    p.add_argument("--limit-cases", type=int, default=0, help="0 = todos os 16")
    p.add_argument("--max-wall-minutes", type=float, default=35.0)
    p.add_argument("--min-vram-gb", type=float, default=20.0)
    p.add_argument("--units-per-hour", type=float, default=None,
                   help="taxa lida na UI do Colab no lançamento (projeção do plano)")
    p.add_argument("--approve-training", action="store_true",
                   help="necessário, mas insuficiente sozinho: exige também "
                        "env GUTO_APPROVE_TRAINING=1")
    p.add_argument("--skip-drive-mount", action="store_true",
                   help="usa --drive-lab como diretório comum da VM (sem montar Drive)")
    p.add_argument("--allow-local-runtime", action="store_true",
                   help="override explícito do bloqueio local; diretriz vigente é Colab")
    args = p.parse_args(argv)

    if args.phase == "validate":
        return phase_validate(args)
    if args.phase == "preflight":
        return phase_preflight(args)
    try:
        if args.phase == "gpu-eval":
            return phase_gpu_eval(args)
        return phase_train(args)
    finally:
        maybe_disconnect()


if __name__ == "__main__":
    sys.exit(main())
