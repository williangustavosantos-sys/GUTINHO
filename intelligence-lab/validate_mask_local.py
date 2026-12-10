#!/usr/bin/env python3
"""Validação LOCAL (CPU) da máscara de loss do piloto E4B v5.

Extrai em tempo de execução as funções de máscara da célula 5 do notebook
v5 (_render/_encode/tokenize_row/build_masked) e as declarações de
ferramentas, sem copiar código à mão. Usa o tokenizer real do modelo
(sem baixar pesos) e prova por span: labels só na saída do assistente
(texto + tool calls nativas); usuário/contexto/readback mascarados,
exceto a citação literal que o próprio schema exige dentro dos
argumentos de uma tool call do assistente (diagnóstico explícito).

Uso (ambiente do projeto):
    uv venv --python 3.12 .venv
    uv pip install --python .venv/bin/python transformers
    .venv/bin/python validate_mask_local.py
Saída: runs/g1-char-e4b-v5pilot-01/mask_report_local.json
"""
import hashlib
import json
import statistics
import textwrap
from pathlib import Path

LAB = Path(__file__).resolve().parent
NB_PATH = LAB / "guto_character_train_colab_v5.ipynb"
MODEL_ID = "google/gemma-4-E4B-it"
OUT_PATH = LAB / "runs/g1-char-e4b-v5pilot-01/mask_report_local.json"


def _cell5_source():
    nb = json.loads(NB_PATH.read_text(encoding="utf-8"))
    for cell in nb["cells"]:
        src = "".join(cell.get("source", []))
        if "def tokenize_row" in src:
            return src
    raise RuntimeError("célula de máscara não encontrada no notebook v5")


def load_notebook_mask_functions(tt):
    """Executa os trechos exatos do notebook e devolve as funções de máscara."""
    src = _cell5_source()

    def _segment(start_marker, end_marker):
        a = src.index(start_marker)
        b = src.index(end_marker, a)
        return src[a:b]

    tools_ns = {}
    exec(_segment("def _tool(", "# Parser v5"), tools_ns)
    norm_ns = {"json": json}
    exec(_segment("def normalize_messages", "# ==== fim ferramentas"), norm_ns)
    mask_src = _segment("    def _render", "    train_examples, train_per, train_tot = build_masked(sft)")
    mask_ns = {"tt": tt, "json": json,
               "GUTO_TOOLS": tools_ns["GUTO_TOOLS"],
               "normalize_messages": norm_ns["normalize_messages"]}
    exec(textwrap.dedent(mask_src), mask_ns)
    return {
        "GUTO_TOOLS": tools_ns["GUTO_TOOLS"],
        "normalize_messages": norm_ns["normalize_messages"],
        "tokenize_row": mask_ns["tokenize_row"],
        "build_masked": mask_ns["build_masked"],
    }


def load_real_tokenizer():
    from transformers import AutoTokenizer
    tok = AutoTokenizer.from_pretrained(MODEL_ID, trust_remote_code=False)
    return getattr(tok, "tokenizer", tok)


def labelled_spans(tt, ids, labels):
    spans = []
    start = None
    for i, lab in enumerate(labels):
        if lab != -100 and start is None:
            start = i
        elif lab == -100 and start is not None:
            spans.append((start, i))
            start = None
    if start is not None:
        spans.append((start, len(ids)))
    return [{"start": s, "end": e,
             "decoded_trunc": tt.decode(ids[s:e], skip_special_tokens=False)[:100]}
            for s, e in spans]


def diagnose_leak(row, tt, tokenize_row):
    """Recalcula a linha e devolve o trecho decodificado sem máscara."""
    ids, labels, _comp = tokenize_row(row["messages"])
    unmasked = tt.decode([t for t, l in zip(ids, labels) if l != -100],
                         skip_special_tokens=False)
    out = {"unmasked_len_chars": len(unmasked)}
    probe = "Terminei"
    at = unmasked.find(probe)
    if at >= 0:
        out["excerpt_around_Terminei"] = unmasked[max(0, at - 120):at + 220]
    return out


def main():
    tt = load_real_tokenizer()
    fns = load_notebook_mask_functions(tt)
    tokenize_row = fns["tokenize_row"]
    build_masked = fns["build_masked"]

    def load(name):
        p = LAB / "data/teacher_corpus_v2" / name
        return [json.loads(l) for l in p.read_text(encoding="utf-8").splitlines() if l.strip()]

    splits = {"train81": load("sft_train81.jsonl"), "dev14": load("sft_dev14.jsonl")}
    per_row = []
    failures = []
    lengths = []
    tot_masked = 0
    tot_unmasked = 0
    for split_name, rows in splits.items():
        for row in rows:
            try:
                _examples, per, _tot = build_masked([row])
                entry = per[0]
                ids, labels, _c = tokenize_row(row["messages"])
                entry = dict(entry)
                entry["split"] = split_name
                entry["labelled_spans"] = labelled_spans(tt, ids, labels)
                entry["status"] = "ok"
                lengths.append(entry["total"])
                tot_masked += entry["masked"]
                tot_unmasked += entry["unmasked"]
            except AssertionError as exc:
                entry = {"id": row["id"], "split": split_name, "status": "fail",
                         "error": str(exc)}
                if row["id"] == "teacher-rafa-01-segunda.11":
                    entry["diagnosis"] = diagnose_leak(row, tt, tokenize_row)
                    entry["diagnosis"]["classification"] = (
                        "falso_positivo_citacao_literal: a frase do usuário aparece "
                        "como valor de userDeclarationQuote nos argumentos da tool "
                        "call do assistente (complete_today_workout), que é saída "
                        "do assistente e deve receber loss")
                failures.append(entry)
            per_row.append(entry)

    lengths_sorted = sorted(lengths)
    dist = {
        "examples_ok": len(lengths),
        "max_tokens": max(lengths_sorted) if lengths_sorted else None,
        "p95_tokens": lengths_sorted[int(0.95 * (len(lengths_sorted) - 1))] if lengths_sorted else None,
        "median_tokens": int(statistics.median(lengths_sorted)) if lengths_sorted else None,
    }
    derived_ceiling = 4096
    if dist["max_tokens"] and dist["max_tokens"] > derived_ceiling:
        derived_ceiling = int(((dist["max_tokens"] + 1023) // 1024) * 1024)
    dist["derived_ceiling"] = derived_ceiling

    # reprova cada linha contra o teto derivado (a função do notebook usa 4096)
    over = [e["id"] for e in per_row if e.get("status") == "ok" and e["total"] > derived_ceiling]

    report = {
        "kind": "mask_report_local_cpu",
        "model_tokenizer": MODEL_ID,
        "notebook_sha256": hashlib.sha256(NB_PATH.read_bytes()).hexdigest(),
        "provenance": "funções _render/_encode/tokenize_row/build_masked extraídas da célula 5 do notebook v5 em tempo de execução",
        "splits": {k: len(v) for k, v in splits.items()},
        "totals_ok_rows": {"masked_tokens": tot_masked, "unmasked_tokens": tot_unmasked},
        "distribution": dist,
        "rows_over_derived_ceiling": over,
        "failures": failures,
        "per_row": per_row,
        "verdict": "PASS" if not failures and not over else "FAIL",
    }
    OUT_PATH.parent.mkdir(parents=True, exist_ok=True)
    OUT_PATH.write_text(json.dumps(report, indent=2, ensure_ascii=False), encoding="utf-8")
    print("MASK_LOCAL verdict=", report["verdict"], "distribution=", dist)
    print("totals=", report["totals_ok_rows"], "failures=", len(failures))
    for f in failures:
        print("FAIL", f["id"], f["error"][:200])
    print("wrote", OUT_PATH)
    return 0 if report["verdict"] == "PASS" else 1


if __name__ == "__main__":
    raise SystemExit(main())
