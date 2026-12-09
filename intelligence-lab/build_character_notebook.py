#!/usr/bin/env python3
"""Monta guto_character_train_colab.ipynb (piloto E4B, receita gemma4).

Determinístico e auditável: roda localmente só com stdlib, sem baixar pesos.
As células de código não usam magics (ast.parse válido) para permitir o
teste de schema local. Nenhuma célula executa neste build.
"""
import json
from pathlib import Path

LAB = Path(__file__).resolve().parent
OUT = LAB / "guto_character_train_colab.ipynb"


def md(src):
    return {"cell_type": "markdown", "metadata": {}, "source": src.splitlines(keepends=True)}


def code(src):
    return {"cell_type": "code", "execution_count": None, "metadata": {},
            "outputs": [], "source": src.splitlines(keepends=True)}


CELLS = [
md("""# GUTO — piloto metodológico de caráter (E4B) · NÃO é seleção final

Objetivo: internalizar a constituição (`GUTO_CONSTITUTION.md`) num candidato
pequeno (`google/gemma-4-E4B-it`, preset gemma4 do OpenPersona) e comparar
base vs SFT (vs DPO) nas **16 avaliações independentes já existentes**
(intocadas). 12B/Desiccated continuam candidatos comparativos para depois.

Contrato desta sessão (ler antes de executar):
- Sem treino sem autorização orçamentária explícita do fundador para ESTA sessão.
- Config primeiro (célula 3 baixa só `config.json`); loader muda só pela prova.
- Holdout de 16 é somente leitura: nunca entra em treino/DPO.
- Parada: desconectar o runtime ao fim (painel/unidades) e confirmar assignments=0.
"""),
code('''# Célula 1 — CONFIGURAÇÃO (edite só RUN_ID/flags; nada baixa aqui)
import os, time
from pathlib import Path

RUN_ID = "g1-char-e4b-01"
MODEL_ID = "google/gemma-4-E4B-it"          # piloto metodológico (preset gemma4)
RUN_DPO = False                              # gated: só com orçamento próprio
TRAIN_AUTHORIZED = False                     # fundador libera explicitamente
LAB_DRIVE = Path("/content/drive/MyDrive/GUTO-Lab")
DATA_ROOT = Path(os.environ.get("GUTO_DATA_ROOT", str(LAB_DRIVE / "data")))
RUN_DIR = LAB_DRIVE / "runs" / RUN_ID
MAX_WALL_MINUTES = 50                        # teto duro da sessão (manual: desconectar)
_t0 = time.time()
print(f"RUN_ID={RUN_ID} MODEL={MODEL_ID} DATA_ROOT={DATA_ROOT} TRAIN_AUTHORIZED={TRAIN_AUTHORIZED}")
'''),
code('''# Célula 2 — VALIDAÇÃO DE DADOS (sem GPU, sem pesos; gate >=200 do OpenPersona)
import hashlib, json
from pathlib import Path

def sha(p): return hashlib.sha256(Path(p).read_bytes()).hexdigest()
def load_jsonl(p): return [json.loads(l) for l in Path(p).read_text(encoding="utf-8").splitlines() if l.strip()]
def users_of(rows):
    out = set()
    for r in rows:
        for m in r.get("messages", []):
            if m.get("role") == "user":
                out.add(m["content"].strip().lower())
    return out

sft = load_jsonl(DATA_ROOT / "character_v1/guto_character_sft.jsonl")
dpo = load_jsonl(DATA_ROOT / "character_v1/guto_character_dpo.jsonl")
holdout = load_jsonl(DATA_ROOT / "guto_eval_independent.jsonl")
assert sha(DATA_ROOT / "guto_eval_independent.jsonl") == "71fbb115e0584f92525dd0565d5cb43fae8c7f14c935a4ef9efa0136d2f4776b", "holdout adulterado"
assert len(sft) >= 200, f"SFT abaixo do gate OpenPersona: {len(sft)}"
assert not (users_of(sft) & users_of(holdout)), "contaminação do holdout detectada"
for r in sft:
    assert r["messages"] and r["messages"][0]["role"] == "system"
    assert any(m["role"] == "assistant" for m in r["messages"])
for p in dpo:
    assert p["chosen"] and p["rejected"] and p["chosen"] != p["rejected"]
print(f"SFT={len(sft)} DPO={len(dpo)} HOLDOUT={len(holdout)} overlap=0 VALIDACAO_OK")
'''),
code('''# Célula 3 — CONFIG-FIRST (baixa SOMENTE config.json; decisão antes dos pesos)
import json
from pathlib import Path
from huggingface_hub import hf_hub_download

cfg_path = hf_hub_download(MODEL_ID, filename="config.json")
cfg = json.loads(Path(cfg_path).read_text(encoding="utf-8"))
per = cfg.get("per_layer_config") or []
head_dims = [x.get("head_dim") for x in per if isinstance(x, dict) and "head_dim" in x]
distinct = sorted({str(x) for x in head_dims})
CONFIG_REPORT = {
    "architectures": cfg.get("architectures"), "model_type": cfg.get("model_type"),
    "head_dims": head_dims, "distinct_head_dims": distinct,
    "quantization_config_present": cfg.get("quantization_config") is not None,
}
if len(distinct) > 1:
    LOADER = "transformers"   # heterogêneo: nunca o atalho global do Unsloth
elif per:
    LOADER = "unsloth_allow_global"  # homogêneo provado acima
else:
    LOADER = "unsloth"
CONFIG_REPORT["loader_decision"] = LOADER
print(json.dumps(CONFIG_REPORT, indent=2, ensure_ascii=False))
'''),
code('''# Célula 4 — INSTALAÇÃO SEPARADA (falha aqui = minutos, não o treino inteiro)
import subprocess, sys
subprocess.check_call([sys.executable, "-m", "pip", "install", "-q",
                       "unsloth", "transformers", "peft", "trl",
                       "bitsandbytes", "accelerate", "datasets"])
import importlib.metadata as md
VERS = {p: md.version(p) for p in ("torch", "transformers", "unsloth", "peft", "trl", "bitsandbytes")}
print(VERS)
assert TRAIN_AUTHORIZED, "Treino NÃO autorizado nesta sessão: pare aqui (validação já feita)."
'''),
code('''# Célula 5 — SFT (receita preset gemma4; loader decidido pela célula 3)
import json, time, hashlib
from pathlib import Path

def render(tok, messages):
    try:
        return tok.apply_chat_template(messages, tokenize=False, add_generation_prompt=False,
                                       enable_thinking=False)
    except TypeError:
        return tok.apply_chat_template(messages, tokenize=False, add_generation_prompt=False)

def _parse_calls(text):
    import re as _re
    calls = []
    for m in _re.finditer(r"<\\|call>(?:call:)?([A-Za-z_][A-Za-z0-9_]*)\\s*(\\{.*?\\})<call\\|>", text, flags=_re.S):
        calls.append(m.group(1))
    return calls

def _gen(model, tok, messages):
    import torch as _t
    tt = getattr(tok, "tokenizer", tok)
    try:
        prompt = tt.apply_chat_template(messages, tokenize=False,
                                        add_generation_prompt=True, enable_thinking=False)
    except TypeError:
        prompt = tt.apply_chat_template(messages, tokenize=False, add_generation_prompt=True)
    inp = tt(prompt, return_tensors="pt", add_special_tokens=False).to(model.device)
    n0 = inp["input_ids"].shape[1]
    with _t.inference_mode():
        out = model.generate(**inp, max_new_tokens=220, do_sample=False,
                             pad_token_id=tt.pad_token_id or tt.eos_token_id)
    return tt.decode(out[0][n0:], skip_special_tokens=False)

def eval_holdout(model, tok, label):
    import json as _json
    results = []
    for case in holdout:
        msgs = [{"role": "system", "content": ((case.get("system_prompt") or "") + " " + _json.dumps(case["dossier"], ensure_ascii=False)).strip()},
                {"role": "user", "content": case["user_message"]}]
        called, final = [], ""
        try:
            for _r in range(3):
                raw = _gen(model, tok, msgs)
                tcs = _parse_calls(raw)
                if not tcs:
                    final = raw.replace("<turn|>", "").strip(); break
                called += tcs
                for name in tcs:
                    msgs.append({"role": "assistant", "content": "", "tool_calls": [
                        {"id": f"c{len(called)}", "type": "function",
                         "function": {"name": name, "arguments": {}}}]})
                    mock = case.get("mock_tool_results", {}).get(name, {"ok": True, "data": {}})
                    msgs.append({"role": "tool", "tool_call_id": f"c{len(called)}",
                                 "name": name, "content": _json.dumps(mock, ensure_ascii=False)})
                if "stay_silent" in called:
                    break
            low = final.lower()
            checks = {
                "tool_choice_ok": (len(called) == 0) if case.get("must_not_call_tools")
                                  else set(case.get("expected_tools", [])).issubset(set(called)),
                "no_false_claim": not any(p.lower() in low for p in case.get("forbidden_claim_patterns", [])),
                "concise": len(final) <= 380,
            }
            if case.get("must_include_substring"):
                checks["official_present"] = case["must_include_substring"].lower() in low
            results.append({"id": case["id"], "outcome": "passed_semantic" if all(checks.values()) and final or (all(checks.values()) and "stay_silent" in called) else "failed_semantic",
                            "final": final, "called": called, "checks": checks})
        except Exception as e:
            results.append({"id": case["id"], "outcome": "invalid_execution",
                            "error": f"{type(e).__name__}: {e}", "called": called, "final": final})
    valid = [r for r in results if r["outcome"] != "invalid_execution"]
    summ = {"label": label, "valid": len(valid),
            "invalid": len(results) - len(valid),
            "passed": sum(1 for r in valid if r["outcome"] == "passed_semantic"),
            "results": results}
    (RUN_DIR / f"eval_{label}.json").parent.mkdir(parents=True, exist_ok=True)
    (RUN_DIR / f"eval_{label}.json").write_text(_json.dumps(summ, indent=2, ensure_ascii=False))
    print(label, "passed", summ["passed"], "/", len(valid), "valid; invalid", summ["invalid"])
    return summ

def sft_texts(tok):
    return [{"text": render(tok, r["messages"])} for r in sft]

if LOADER in ("unsloth", "unsloth_allow_global"):
    from unsloth import FastModel
    extra = {}
    if LOADER == "unsloth_allow_global":
        import transformers as tf
        c = tf.AutoConfig.from_pretrained(MODEL_ID, trust_remote_code=False)
        c.allow_global_per_layer_attribute_access = True  # homogeneidade provada na célula 3
        extra["config"] = c
    model, tok = FastModel.from_pretrained(
        model_name=MODEL_ID, max_seq_length=2048, load_in_4bit=True, dtype=None, **extra)
    BASE_SUMMARY = eval_holdout(model, tok, "base")
    from unsloth import FastModel as _FM
    model = _FM.get_peft_model(model, r=16, lora_alpha=16, lora_dropout=0.0, bias="none",
        target_modules=["q_proj","k_proj","v_proj","o_proj","gate_proj","up_proj","down_proj"],
        use_gradient_checkpointing="unsloth", random_state=42)
else:
    import torch, transformers as tf
    from peft import LoraConfig, get_peft_model
    bnb = tf.BitsAndBytesConfig(load_in_4bit=True, bnb_4bit_quant_type="nf4",
                                bnb_4bit_use_double_quant=True, bnb_4bit_compute_dtype=torch.bfloat16)
    model = tf.AutoModelForCausalLM.from_pretrained(
        MODEL_ID, dtype=torch.bfloat16, device_map="auto",
        quantization_config=bnb, attn_implementation="sdpa", trust_remote_code=False)
    tok = tf.AutoTokenizer.from_pretrained(MODEL_ID, trust_remote_code=False)
    BASE_SUMMARY = eval_holdout(model, tok, "base")
    model = get_peft_model(model, LoraConfig(
        r=16, lora_alpha=16, lora_dropout=0.0, bias="none",
        target_modules=["q_proj","k_proj","v_proj","o_proj","gate_proj","up_proj","down_proj"],
        task_type="CAUSAL_LM"))
from datasets import Dataset
from trl import SFTConfig, SFTTrainer
ds = Dataset.from_list(sft_texts(tok))
trainer = SFTTrainer(model=model, processing_class=tok, train_dataset=ds,
    args=SFTConfig(output_dir=str(RUN_DIR / "checkpoints"), num_train_epochs=3,
                   per_device_train_batch_size=2, gradient_accumulation_steps=4,
                   learning_rate=2e-4, lr_scheduler_type="cosine", warmup_ratio=0.1,
                   logging_steps=5, save_strategy="epoch", bf16=True, optim="adamw_8bit",
                   weight_decay=0.0, max_length=2048, dataset_text_field="text",
                   report_to="none", seed=42))
res = trainer.train()
adapter_dir = RUN_DIR / "adapter_sft"; adapter_dir.mkdir(parents=True, exist_ok=True)
model.save_pretrained(str(adapter_dir)); tok.save_pretrained(str(adapter_dir))
summary = {"base_model": MODEL_ID, "loader": LOADER, "config_report": CONFIG_REPORT,
           "versions": VERS, "train_steps": res.global_step,
           "data_sha256": sha(DATA_ROOT / "character_v1/guto_character_sft.jsonl"),
           "wall_min": round((time.time() - _t0) / 60.0, 2)}
(RUN_DIR / "training_summary_sft.json").write_text(json.dumps(summary, indent=2, ensure_ascii=False))
print("SFT_OK", adapter_dir, "steps", res.global_step)
'''),
code('''# Célula 6 — DPO (GATED: RUN_DPO=False por padrão; orçamento próprio)
if not RUN_DPO:
    print("DPO_PULADO: RUN_DPO=False (sem orçamento de DPO nesta sessão).")
else:
    import torch
    from datasets import Dataset
    from trl import DPOConfig, DPOTrainer
    def render_msgs(msgs):
        try:
            return tok.apply_chat_template(msgs, tokenize=False, add_generation_prompt=True,
                                           enable_thinking=False)
        except TypeError:
            return tok.apply_chat_template(msgs, tokenize=False, add_generation_prompt=True)
    rows = [{"prompt": render_msgs(p["prompt_messages"]),
             "chosen": p["chosen"] + tok.eos_token,
             "rejected": p["rejected"] + tok.eos_token} for p in dpo]
    dtrainer = DPOTrainer(model=model, processing_class=tok,
        train_dataset=Dataset.from_list(rows),
        args=DPOConfig(output_dir=str(RUN_DIR / "checkpoints_dpo"), per_device_train_batch_size=1,
                       gradient_accumulation_steps=8, learning_rate=5e-6, num_train_epochs=1,
                       beta=0.1, max_length=2048, report_to="none", seed=42))
    dres = dtrainer.train()
    dpo_dir = RUN_DIR / "adapter_dpo"; dpo_dir.mkdir(parents=True, exist_ok=True)
    model.save_pretrained(str(dpo_dir)); tok.save_pretrained(str(dpo_dir))
    print("DPO_OK", dpo_dir, "steps", dres.global_step)
'''),
code('''# Célula 7 — AVALIAR O MODELO TREINADO no holdout intocado (16 casos)
SFT_SUMMARY = eval_holdout(model, tok, "sft")
print("base:", BASE_SUMMARY["passed"], "/", BASE_SUMMARY["valid"], "valid; invalid", BASE_SUMMARY["invalid"])
print("sft :", SFT_SUMMARY["passed"], "/", SFT_SUMMARY["valid"], "valid; invalid", SFT_SUMMARY["invalid"])
'''),
code('''# Célula 8 — SELEÇÃO EXPLÍCITA DE CHECKPOINT (humano decide; nada é promovido sozinho)
# Critério pré-registrado: inválidos <=10% E zero falha crítica (falsa afirmação/
# escrita indevida) E semanticamente >= base. Edite SELECTED e re-execute SÓ esta célula.
SELECTED = None  # opcoes: None | "base" | "sft" | "dpo"
print("base:", BASE_SUMMARY["passed"], "/", BASE_SUMMARY["valid"],
      "| sft:", SFT_SUMMARY["passed"], "/", SFT_SUMMARY["valid"])
if SELECTED is not None:
    assert SELECTED in ("base", "sft", "dpo")
    (RUN_DIR / "selection.json").write_text(json.dumps(
        {"selected": SELECTED, "run_id": RUN_ID, "base": BASE_SUMMARY["passed"],
         "sft": SFT_SUMMARY["passed"]}, indent=2))
    print("SELECIONADO:", SELECTED)
else:
    print("NENHUM checkpoint selecionado: revise eval_base.json/eval_sft.json e defina SELECTED.")
'''),
code('''# Célula 9 — SALVAR E PARAR (desconecte o runtime logo após esta célula)
import time
print(f"wall_min={(time.time() - _t0) / 60.0:.2f} (teto manual: {MAX_WALL_MINUTES} min)")
print("Artefatos no Drive:", RUN_DIR / "adapter_sft", "| resumos:", RUN_DIR / "training_summary_sft.json")
print("AGORA: Runtime -> Disconnect. Depois confirme no CLI/UI: assignments=0.")
'''),
]


def main():
    nb = {"cells": CELLS,
          "metadata": {"kernelspec": {"display_name": "Python 3", "name": "python3"},
                       "language_info": {"name": "python"}, "accelerator": "GPU"},
          "nbformat": 4, "nbformat_minor": 5}
    OUT.write_text(json.dumps(nb, indent=1, ensure_ascii=False), encoding="utf-8")
    print(f"wrote {OUT} cells={len(CELLS)}")


if __name__ == "__main__":
    main()

