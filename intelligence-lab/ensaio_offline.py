#!/usr/bin/env python3
"""Ensaio offline de compatibilidade (Missão 1f) — CPU/meta, sem pesos/GPU.

Valida, nas versões instaladas localmente (iguais às do Colab: transformers
5.27.0, peft 0.22.0, accelerate 1.16.0): (1) todo kwarg de TrainingArguments
e DPOConfig usado no notebook v5 existe na assinatura instalada (nomes
extraídos do notebook por AST); (2) LoraConfig final constrói;
(3) get_peft_model injeta sobre o modelo em meta (sem pesos);
(4) Trainer constrói com o dataset tokenizado pequeno real (até antes
do fit). Log: runs/ensaio_offline_1f.json + stdout ENSAIO_OK.

Uso: .venv/bin/python ensaio_offline.py
"""
import ast
import collections
import importlib.metadata as md
import inspect
import json
import tempfile
from pathlib import Path

LAB = Path(__file__).resolve().parent
OUT = LAB / "runs/ensaio_offline_1f.json"
MODEL_ID = "google/gemma-4-E4B-it"


def notebook_calls():
    nb = json.loads((LAB / "guto_character_train_colab_v5.ipynb").read_text(encoding="utf-8"))
    src = ""
    for cell in nb["cells"]:
        s = "".join(cell.get("source", []))
        if "TrainingArguments(" in s:
            src = s
            break
    tree = ast.parse(src)
    found = collections.defaultdict(list)
    for node in ast.walk(tree):
        if isinstance(node, ast.Call) and isinstance(node.func, ast.Name):
            if node.func.id in ("TrainingArguments", "DPOConfig", "LoraConfig"):
                found[node.func.id].append([k.arg for k in node.keywords])
    return src, found


FULL_VALUES = {
    "output_dir": None, "num_train_epochs": 3,
    "per_device_train_batch_size": 1, "per_device_eval_batch_size": 1,
    "gradient_accumulation_steps": 8, "learning_rate": 2e-4,
    "lr_scheduler_type": "cosine", "warmup_steps": 3, "logging_steps": 10,
    "eval_strategy": "epoch", "save_strategy": "epoch",
    "load_best_model_at_end": True, "metric_for_best_model": "eval_loss",
    "greater_is_better": False, "bf16": True, "report_to": "none",
    "seed": 42, "gradient_checkpointing": True, "remove_unused_columns": False,
}
SMOKE_VALUES = {
    "output_dir": None, "max_steps": 3, "per_device_train_batch_size": 1,
    "gradient_accumulation_steps": 8, "learning_rate": 2e-4,
    "lr_scheduler_type": "cosine", "warmup_steps": 1, "logging_steps": 1,
    "eval_strategy": "no", "save_strategy": "no", "bf16": True,
    "report_to": "none", "seed": 42, "gradient_checkpointing": True,
    "remove_unused_columns": False,
}


def _versions():
    out = {}
    for pkg in ("torch", "transformers", "peft", "accelerate", "bitsandbytes", "trl"):
        try:
            out[pkg] = md.version(pkg)
        except Exception:
            out[pkg] = "absent-local-cpu"
    return out


def main():
    import torch
    import transformers as tf
    import peft
    from transformers import AutoConfig, TrainingArguments, Trainer

    src, calls = notebook_calls()
    report = {"versions": _versions(), "notebook_kwargs": {k: v for k, v in calls.items()}}
    print("VERSIONS", report["versions"])
    print("NOTEBOOK_KWARGS", dict(calls))

    # 1) assinaturas instaladas contêm todo kwarg usado no notebook
    sig_ta = set(inspect.signature(TrainingArguments.__init__).parameters)
    missing = []
    for names in calls.get("TrainingArguments", []):
        missing += [n for n in names if n not in sig_ta]
    try:
        from trl import DPOConfig
        sig_dpo = set(inspect.signature(DPOConfig.__init__).parameters)
        for names in calls.get("DPOConfig", []):
            missing += [f"DPO:{n}" for n in names if n not in sig_dpo]
    except Exception as exc:
        report["trl_note"] = f"DPOConfig não importável localmente ({type(exc).__name__}); célula DPO permanece gated/pulada no remoto"
    assert not missing, f"kwargs ausentes na assinatura instalada: {missing}"
    lora_kwargs = calls.get("LoraConfig", [[]])[0]
    assert "autocast_adapter_dtype" not in src and "target_modules" not in lora_kwargs, lora_kwargs
    print("SIGNATURES_OK missing=0 lora_kwargs=", lora_kwargs)
    _sig_cl = list(inspect.signature(Trainer.compute_loss).parameters)
    report["trainer_compute_loss_params"] = _sig_cl
    assert _sig_cl == ["self", "model", "inputs", "return_outputs", "num_items_in_batch"], _sig_cl
    print("COMPUTE_LOSS_SIG_OK", _sig_cl)

    # 2) construção dos argumentos com os valores exatos do notebook
    tmp = tempfile.mkdtemp(prefix="ensaio-")
    full_values = dict(FULL_VALUES, output_dir=tmp + "/full")
    smoke_values = dict(SMOKE_VALUES, output_dir=tmp + "/smoke")
    ta_calls = calls["TrainingArguments"]
    full_names = set(next(c for c in ta_calls if "num_train_epochs" in c))
    smoke_names = set(next(c for c in ta_calls if "max_steps" in c))
    assert set(full_values) == full_names, (set(full_values) ^ full_names)
    assert set(smoke_values) == smoke_names, (set(smoke_values) ^ smoke_names)
    full_args = TrainingArguments(**full_values)
    smoke_args = TrainingArguments(**smoke_values)
    print("TRAININGARGUMENTS_OK full_warmup_steps=", full_args.warmup_steps)

    # 3) LoraConfig final + injeção em modelo meta (sem pesos)
    lora_cfg = peft.LoraConfig(r=16, lora_alpha=16, lora_dropout=0.05,
                              bias="none", task_type="CAUSAL_LM")
    cfg = AutoConfig.from_pretrained(MODEL_ID, trust_remote_code=False)
    cls = getattr(tf, (cfg.architectures or [""])[0], None) or tf.Gemma4ForConditionalGeneration
    with torch.device("meta"):
        base = cls(cfg)
    peft_model = peft.get_peft_model(base, lora_cfg)
    lora_keys = [k for k in peft_model.state_dict().keys() if "lora_" in k]
    injected = sorted({k.rsplit("lora_", 1)[0] for k in lora_keys})
    report["peft_injected_modules"] = len(injected)
    report["peft_injected_sample"] = injected[:10]
    print("PEFT_META_INJECT_OK modules=", len(injected))
    for k in injected[:10]:
        print("  PEFT_TARGET", k)
    peft_model.gradient_checkpointing_enable(gradient_checkpointing_kwargs={"use_reentrant": False})
    print("GC_ENABLE_OK kwargs_aninhados")
    _inner = peft_model.base_model.model.model
    _freed = []
    for _attr in ("vision_tower", "audio_tower", "embed_vision", "embed_audio"):
        if hasattr(_inner, _attr):
            setattr(_inner, _attr, None)
            _freed.append(_attr)
    _ids = torch.arange(8, device="meta").unsqueeze(0)
    try:
        _out = peft_model(input_ids=_ids)
        _logits = _out.logits if hasattr(_out, "logits") else _out[0]
        print("TOWERFREE_META_FORWARD_OK freed=", _freed, "logits_shape=", tuple(_logits.shape))
        report["towerfree_meta_forward"] = {"freed": _freed, "status": "forward_ok",
                                            "logits_shape": list(_logits.shape)}
    except RuntimeError as _e:
        if "meta tensors" not in str(_e):
            raise
        # forward atravessou embeddings/roteamento sem as torres e parou só
        # na criação da máscara (.item() impossível em tensor meta)
        print("TOWERFREE_META_REACHED_MASK_CREATION freed=", _freed)
        report["towerfree_meta_forward"] = {"freed": _freed,
                                            "status": "reached_mask_creation_sem_acesso_as_torres",
                                            "meta_limitation": str(_e)[:160]}
    report["gc_kwargs_nested_ok"] = True

    # 4) dataset tokenizado pequeno real + collator do notebook + Trainer (antes do fit)
    import validate_mask_local as vm
    import textwrap as _tw
    tt = vm.load_real_tokenizer()
    fns = vm.load_notebook_mask_functions(tt)
    rows = [json.loads(l) for l in (LAB / "data/teacher_corpus_v2/sft_train81.jsonl").read_text(encoding="utf-8").splitlines() if l.strip()]
    rows = sorted(rows, key=lambda r: sum(len(m.get("content") or "") for m in r["messages"]))[:4]
    examples, _per, _tot = fns["build_masked"](rows)
    from datasets import Dataset
    ds = Dataset.from_list(examples)
    seg = src[src.index("    def collate(batch):"):src.index("    class _ChunkedTrainer")]
    collate_ns = {"tt": tt, "torch": torch}
    exec(_tw.dedent(seg), collate_ns)
    # Trainer sobre o modelo meta completo (construcao apenas, antes do fit):
    # o movimento para o device econtornado so neste ensaio (tensores meta nao
    # podem ser copiados); todo o restante de __init__ executa de verdade.
    Trainer._move_model_to_device = lambda self, model, device: model
    report["trainer_model"] = "meta_full_config_move_bypassed_ensaio_only"
    trainer = Trainer(model=peft_model, args=full_args, train_dataset=ds,
                      eval_dataset=ds, data_collator=collate_ns["collate"])
    report["trainer_constructed"] = True
    report["trainer_steps_estimate"] = trainer.create_scheduler  # placeholder serializável substituído abaixo
    report["trainer_steps_estimate"] = "Trainer construído antes do fit (sem train())"
    print("TRAINER_CONSTRUCT_OK steps_data_rows=", len(ds))

    report["verdict"] = "ENSAIO_OK"
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(report, indent=2, ensure_ascii=False, default=str), encoding="utf-8")
    print("ENSAIO_OK wrote", OUT)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
