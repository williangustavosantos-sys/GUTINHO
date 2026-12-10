#!/usr/bin/env python3
"""Diagnóstico local (CPU/meta) dos módulos-alvo do PEFT no Gemma4 E4B.

Instancia Gemma4ForConditionalGeneration em dispositivo meta a partir da
config publicada (sem baixar pesos) e conta, por torre e por sufixo
q/k/v/o/gate/up/down_proj, os tipos de módulo que uma configuração LoRA
encontraria: (a) sufixo simples (q_proj) e (b) sufixo .linear restrito à
torre de linguagem. Saída: runs/peft_diagnosis_1e.json + resumo no stdout.

Uso: .venv/bin/python diagnose_peft_targets.py
"""
import collections
import json
from pathlib import Path

LAB = Path(__file__).resolve().parent
OUT = LAB / "runs/peft_diagnosis_1e.json"
MODEL_ID = "google/gemma-4-E4B-it"
SUFFIXES = ["q_proj", "k_proj", "v_proj", "o_proj", "gate_proj", "up_proj", "down_proj"]


def tower_of(key):
    if "vision_tower" in key:
        return "vision_tower"
    if "multi_modal_projector" in key:
        return "multi_modal_projector"
    if "language_model" in key:
        return "language_model"
    return key.split(".")[0]


def main():
    import torch
    import transformers as tf
    from transformers import AutoConfig

    cfg = AutoConfig.from_pretrained(MODEL_ID, trust_remote_code=False)
    arch = (cfg.architectures or [""])[0]
    cls = getattr(tf, arch, None) or getattr(tf, "Gemma4ForConditionalGeneration")
    with torch.device("meta"):
        model = cls(cfg)

    by_pattern = {}
    for pat_name, suffixes in (
        ("bare_suffix", SUFFIXES),
        ("language_linear_suffix", [f"language_model.{s}.linear" if False else s for s in SUFFIXES]),
    ):
        pass  # preenchido abaixo de forma explícita

    counts = {}
    examples = {}
    for key, module in model.named_modules():
        for sfx in SUFFIXES:
            if key.endswith(sfx) or key.endswith(sfx + ".linear"):
                tower = tower_of(key)
                kind = "linear_inner" if key.endswith(sfx + ".linear") else "bare"
                bucket = counts.setdefault(f"{tower}|{sfx}|{kind}", collections.Counter())
                bucket[type(module).__name__] += 1
                examples.setdefault(f"{tower}|{sfx}|{kind}", key)
    counts = {k: dict(v) for k, v in sorted(counts.items())}

    # simulação do matching do peft: chave termina com o alvo declarado
    def matched(targets):
        hits = [(k, type(m).__name__) for k, m in model.named_modules()
                if any(k.endswith(t) for t in targets)]
        return collections.Counter(f"{tower_of(k)}|{t}" for k, t in hits), hits

    bare_counter, bare_hits = matched(SUFFIXES)
    lang_linear_targets = [f"self_attn.{s}.linear" for s in SUFFIXES[:4]] + \
                          [f"mlp.{s}.linear" for s in SUFFIXES[4:]]
    lang_counter, lang_hits = matched(lang_linear_targets)
    lang_only = [(k, t) for k, t in lang_hits if tower_of(k) == "language_model"]
    exact_lang = [(k, type(m).__name__) for k, m in model.named_modules()
                  if tower_of(k) == "language_model" and any(k.endswith(s) for s in SUFFIXES)]

    report = {
        "model_id": MODEL_ID,
        "architectures": cfg.architectures,
        "model_type": cfg.model_type,
        "counts_by_tower_suffix_kind": counts,
        "examples_by_bucket": examples,
        "bare_suffix_match": {
            "targets": SUFFIXES,
            "hit_counter": dict(sorted(bare_counter.items())),
            "total_hits": len(bare_hits),
            "sample_hits": bare_hits[:5],
        },
        "language_linear_match": {
            "targets": lang_linear_targets,
            "hit_counter": dict(sorted(lang_counter.items())),
            "total_hits": len(lang_hits),
            "language_hits": len(lang_only),
            "sample_hits": lang_hits[:5],
        },
        "exact_language_names": {
            "count": len(exact_lang),
            "types": dict(sorted(collections.Counter(t for _, t in exact_lang).items())),
            "sample": exact_lang[:5],
        },
        "versions": {"transformers": tf.__version__, "torch": torch.__version__},
        "note": "instanciação em meta a partir da config publicada; nenhum peso baixado; tipos são os da versão local do transformers",
    }
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(report, indent=2, ensure_ascii=False), encoding="utf-8")
    print("arch:", cfg.architectures, "model_type:", cfg.model_type)
    print("bare_suffix total:", len(bare_hits), dict(sorted(bare_counter.items())[:12]))
    print("language_linear total:", len(lang_hits), "language:", len(lang_only))
    print("sample bare:", bare_hits[:3])
    print("sample lang_linear:", lang_hits[:3])
    print("wrote", OUT)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
