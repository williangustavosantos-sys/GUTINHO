#!/usr/bin/env python3
"""Monta guto_character_train_colab_v4.ipynb (reusa receita do train.py upstream).

Diferenças vs v1 (auditadas na Missão 09): dados character_v2 corrigidos;
avaliação embutida de eval_holdout_fixed.py (identidade curta/FULL, tools
reais, readback); braços base_short/base_full antes do treino; SFT pela
receita do train.py (qlora args) no loader que a prova do config mandar
(E4B provado heterogêneo na baseline ⇒ ramo transformers condicional);
DPO só depois de seleção; célula de reload comprova adapter durável.
Build local: stdlib apenas, nenhum peso executado/baixado.
"""
import json
from pathlib import Path

LAB = Path(__file__).resolve().parent
OUT = LAB / "guto_character_train_colab_v4.ipynb"
_eval_src = (LAB / "eval_holdout_fixed.py").read_text(encoding="utf-8")
EVAL_HELPERS = _eval_src.split("# === NOTEBOOK EVAL HELPERS BEGIN ===")[1].split(
    "# === NOTEBOOK EVAL HELPERS END ===")[0].strip("\n")


def md(src):
    return {"cell_type": "markdown", "metadata": {}, "source": src.splitlines(keepends=True)}


def code(src):
    return {"cell_type": "code", "execution_count": None, "metadata": {},
            "outputs": [], "source": src.splitlines(keepends=True)}


CELLS = [
md("""# GUTO — piloto E4B v2 (SFT→seleção→DPO gated→reload)

Receita de treino do OpenPersona (`train.py`: QLoRA r16/α16, warmup 0.1,
3 épocas, lr 2e-4, bs2×ga4) adaptada só no loader/template/tools/salvamento.
Corpus: `teacher_corpus_v2` (95 momentos autorais remapeados ao catálogo real + 92 DPO; ver triage_report.json). Holdout de 16 intocado.
Ordem: validar → config-first → install → base(short/full) → SFT → eval SFT →
seleção explícita → DPO (só após seleção) → reload de sessão nova → parar.
**Sem autorização de treino não execute além da célula 4.**
"""),
code('''# Célula 1 — CONFIG
import os, time
from pathlib import Path

RUN_ID = "g1-char-e4b-v4-01"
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
'''),
code('''# Célula 2 — VALIDAÇÃO v2 (sem GPU/pesos): contagens, disjunção, datas, readback de treino
import hashlib, json, re
from pathlib import Path

def sha(p): return hashlib.sha256(Path(p).read_bytes()).hexdigest()
def load_jsonl(p): return [json.loads(l) for l in Path(p).read_text(encoding="utf-8").splitlines() if l.strip()]
def users_of(rows):
    return {m["content"].strip().lower() for r in rows for m in r.get("messages", []) if m["role"] == "user"}

sft = load_jsonl(DATA_ROOT / "teacher_corpus_v2/guto_teacher_sft.jsonl")
dpo = load_jsonl(DATA_ROOT / "teacher_corpus_v2/guto_teacher_dpo.jsonl")
holdout = load_jsonl(DATA_ROOT / "guto_eval_independent.jsonl")
assert sha(DATA_ROOT / "guto_eval_independent.jsonl") == "71fbb115e0584f92525dd0565d5cb43fae8c7f14c935a4ef9efa0136d2f4776b"
assert len(sft) == 95 and len(dpo) == 92 and not (users_of(sft) & users_of(holdout))  # piloto teacher: sem padding por instrução do fundador
assert sum(1 for r in sft if r["phase_category"] == "silence") == 3
assert sum(1 for r in sft if r["phase_category"] == "tool_readback") >= 10
claim = re.compile(r"\\b(cancelado|cancelled|annullato)\\b", re.I)
for r in sft:
    finals = [m["content"] for m in r["messages"] if m["role"] == "assistant" and m.get("content")]
    if finals and claim.search(finals[-1]):
        tools = [json.loads(m["content"]) for m in r["messages"] if m["role"] == "tool"]
        assert any(t.get("ok") for t in tools), f"falsa confirmação em {r[\'id\']}"
print(f"SFT={len(sft)} DPO={len(dpo)} HOLDOUT={len(holdout)} overlap=0 VALIDACAO_TEACHER_OK")
'''),
code('''# Célula 3 — CONFIG-FIRST (só config.json) + decisão de loader pela prova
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
LOADER = "transformers" if len(distinct) > 1 else ("unsloth_allow_global" if per else "unsloth")
CONFIG_REPORT["loader_decision"] = LOADER
print(json.dumps(CONFIG_REPORT, indent=2, ensure_ascii=False))
'''),
code('''# Célula 4 — INSTALL separada + gate de autorização
import subprocess, sys
subprocess.check_call([sys.executable, "-m", "pip", "install", "-q",
                       "unsloth", "transformers", "peft", "trl",
                       "bitsandbytes", "accelerate", "datasets", "huggingface_hub"])
import importlib.metadata as md
VERS = {p: md.version(p) for p in ("torch", "transformers", "unsloth", "peft", "trl", "bitsandbytes")}
print(VERS)
assert TRAIN_AUTHORIZED, "Treino NÃO autorizado: pare aqui (validações já feitas)."
'''),
code('''# Célula 5 — LOAD BASE + EVAL (short/full) + SFT (receita train.py, loader da célula 3)
import gc, hashlib, json, re, statistics, time
from pathlib import Path

__EVAL_HELPERS__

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
        try:
            m = cls.from_pretrained(MODEL_ID, dtype=torch.bfloat16, device_map="auto",
                                    quantization_config=bnb, attn_implementation="eager",
                                    trust_remote_code=False)
            m.eval()
            return m, name
        except Exception as e:
            errors.append(f"{name}: {type(e).__name__}: {e}")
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
BASE_SHORT = run_eval(holdout, gen_fn, "short")
BASE_FULL = run_eval(holdout, gen_fn, "full")
for _label, _summ in (("base_short", BASE_SHORT), ("base_full", BASE_FULL)):
    (RUN_DIR / f"eval_{_label}.json").write_text(json.dumps(_summ, indent=2, ensure_ascii=False))
    print(_label, _summ["passed"], "/", _summ["valid"], "valid; critical", _summ["critical_fails"])

# Dados no formato do train.py upstream ({"messages": [...]}); eval interno = fatia dos NOVOS dados
prep = RUN_DIR / "prepared"; prep.mkdir(parents=True, exist_ok=True)
rows = [{"messages": r["messages"]} for r in sft]
cut = int(len(rows) * 0.9)
(prep / "train.jsonl").write_text("".join(json.dumps(x, ensure_ascii=False) + "\\n" for x in rows[:cut]), encoding="utf-8")
(prep / "eval.jsonl").write_text("".join(json.dumps(x, ensure_ascii=False) + "\\n" for x in rows[cut:]), encoding="utf-8")

if LOADER == "transformers":
    from datasets import Dataset, load_dataset
    from peft import LoraConfig, get_peft_model, prepare_model_for_kbit_training
    from trl import SFTTrainer
    from transformers import TrainingArguments
    model = prepare_model_for_kbit_training(model)
    model = get_peft_model(model, LoraConfig(r=16, lora_alpha=16, lora_dropout=0.05,
                                             bias="none", task_type="CAUSAL_LM"))
    dataset = load_dataset("json", data_files={"train": str(prep / "train.jsonl"),
                                               "eval": str(prep / "eval.jsonl")})
    def _extra():
        try:
            tok.apply_chat_template([], tokenize=False, enable_thinking=False)
            return {"enable_thinking": False}
        except Exception:
            return {}
    _ek = _extra()
    def formatting(examples):
        return [tok.apply_chat_template(m, tools=GUTO_TOOLS, tokenize=False,
                                        add_generation_prompt=False, **_ek)
                if _ek else tok.apply_chat_template(m, tools=GUTO_TOOLS, tokenize=False,
                                                    add_generation_prompt=False)
                for m in examples["messages"]]
    trainer = SFTTrainer(model=model, args=TrainingArguments(
        output_dir=str(RUN_DIR / "checkpoints"), num_train_epochs=3,
        per_device_train_batch_size=2, per_device_eval_batch_size=2,
        gradient_accumulation_steps=4, learning_rate=2e-4, lr_scheduler_type="cosine",
        warmup_ratio=0.1, logging_steps=10, eval_strategy="epoch", save_strategy="epoch",
        load_best_model_at_end=True, metric_for_best_model="eval_loss",
        greater_is_better=False, bf16=True, report_to="none", seed=42),
        train_dataset=dataset["train"], eval_dataset=dataset["eval"],
        processing_class=tok, formatting_func=formatting, max_seq_length=2048)
    trainer.train()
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
            "data_sha256": sha(DATA_ROOT / "teacher_corpus_v2/guto_teacher_sft.jsonl"),
            "files": {p.name: sha(p) for p in sorted(adapter_dir.iterdir()) if p.is_file()},
            "wall_min": round((time.time() - _t0) / 60.0, 2)}
(RUN_DIR / "checkpoint_manifest.json").write_text(json.dumps(manifest, indent=2, ensure_ascii=False))
print("SFT_OK adapter:", adapter_dir)
'''),
code('''# Célula 6 — EVAL SFT (mesmos casos/identidade curta; FULL só se EVAL_SFT_FULL)
SFT_SHORT = run_eval(holdout, gen_fn, "short")
(RUN_DIR / "eval_sft_short.json").write_text(json.dumps(SFT_SHORT, indent=2, ensure_ascii=False))
print("sft_short", SFT_SHORT["passed"], "/", SFT_SHORT["valid"], "critical", SFT_SHORT["critical_fails"])
if EVAL_SFT_FULL:
    SFT_FULL = run_eval(holdout, gen_fn, "full")
    (RUN_DIR / "eval_sft_full.json").write_text(json.dumps(SFT_FULL, indent=2, ensure_ascii=False))
    print("sft_full", SFT_FULL["passed"], "/", SFT_FULL["valid"], "critical", SFT_FULL["critical_fails"])
'''),
code('''# Célula 7 — SELEÇÃO EXPLÍCITA (critério: sft_short >= base_full E critical=0 E invalid<=10%)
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
'''),
code('''# Célula 8 — DPO (só após avaliar SFT e selecionar; gated duplo)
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
'''),
code('''# Célula 9 — RELOAD em sessão nova: descarrega, recarrega do Drive e reavalia subconjunto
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
SMOKE = run_eval(holdout[:4], gen2, "short")
(RUN_DIR / "eval_reload_smoke.json").write_text(json.dumps(SMOKE, indent=2, ensure_ascii=False))
_ref = {r["id"]: r["outcome"] for r in SFT_SHORT["results"][:4]}
_same = all(_ref[r["id"]] == r["outcome"] for r in SMOKE["results"]
            if r["outcome"] != "invalid_execution" and _ref[r["id"]] != "invalid_execution")
print("RELOAD_SMOKE", SMOKE["passed"], "/", SMOKE["valid"], "valid | consistente:", _same)
assert _same, "RELOAD diverge do adapter avaliado — checkpoint NÃO comprovado"
print("RELOAD_OK adapter recarregado do Drive reproduz o SFT avaliado")
'''),
code('''# Célula 10 — SALVAR E PARAR
import time
print(f"wall_min={(time.time() - _t0) / 60.0:.2f} (teto manual: {MAX_WALL_MINUTES} min)")
print("Durável no Drive:", RUN_DIR)
print("AGORA: Runtime -> Disconnect. Depois confirme assignments=0 (CLI/UI).")
'''),
]


def main():
    for cell in CELLS:
        if cell["cell_type"] == "code":
            expanded = []
            for line in cell["source"]:
                if "__EVAL_HELPERS__" in line:
                    expanded.extend(EVAL_HELPERS.rstrip("\n").splitlines(keepends=True))
                    expanded.append("\n")
                else:
                    expanded.append(line)
            cell["source"] = expanded
    nb = {"cells": CELLS,
          "metadata": {"kernelspec": {"display_name": "Python 3", "name": "python3"},
                       "language_info": {"name": "python"}, "accelerator": "GPU"},
          "nbformat": 4, "nbformat_minor": 5}
    OUT.write_text(json.dumps(nb, indent=1, ensure_ascii=False), encoding="utf-8")
    print(f"wrote {OUT} cells={len(CELLS)}")


if __name__ == "__main__":
    main()

