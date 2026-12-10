#!/usr/bin/env python3
"""Driver AutoFinetune GUTO (adaptado): valida splits, registra resultados.tsv.

Sem --launch: apenas valida e imprime o próximo experimento da fila.
Com --launch: chama OPERATOR_TRAIN_V4.py --execute (exige terminal autenticado
fora do sandbox; nesta sessão sandboxed ele falha antes de provisionar).
"""
import argparse
import hashlib
import json
import subprocess
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
LAB = HERE.parents[1]
SRC = LAB / "data/teacher_corpus_v2"
TSV = HERE / "results.tsv"

QUEUE = [
    {"exp": "e4b-base", "lr": "-", "epochs": 0, "rank": 0, "seed": 42, "stage": "baseline"},
    {"exp": "e4b-sft-r16-lr2e4-ep3", "lr": "2e-4", "epochs": 3, "rank": 16, "seed": 42, "stage": "sft"},
    {"exp": "e4b-sft-r16-lr1e4-ep2", "lr": "1e-4", "epochs": 2, "rank": 16, "seed": 42, "stage": "sft"},
    {"exp": "e4b-sft-r32-lr2e4-ep3-s7", "lr": "2e-4", "epochs": 3, "rank": 32, "seed": 7, "stage": "sft"},
    {"exp": "e4b-dpo-sobre-sft-selecionado", "lr": "5e-6", "epochs": 1, "rank": 16, "seed": 42, "stage": "dpo"},
]
HEADER = ["exp", "stage", "lr", "epochs", "rank", "seed", "dev_pass", "critical",
          "holdout_pass", "p50_ms", "tokens", "cost_units", "adapter_sha256", "notes"]


def sha(p):
    return hashlib.sha256(Path(p).read_bytes()).hexdigest()


def validate_splits():
    man = json.loads((SRC / "split_manifest.json").read_text(encoding="utf-8"))
    for name, want in man["files"].items():
        assert sha(SRC / name) == want, f"hash divergente: {name}"
    holdout_sha = sha(LAB / "data/guto_eval_independent.jsonl")
    assert holdout_sha == "71fbb115e0584f92525dd0565d5cb43fae8c7f14c935a4ef9efa0136d2f4776b"
    return man


def append_result(row):
    exists = TSV.exists()
    with TSV.open("a", encoding="utf-8") as f:
        if not exists:
            f.write("\t".join(HEADER) + "\n")
        f.write("\t".join(str(row.get(h, "")) for h in HEADER) + "\n")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--launch", action="store_true", help="invoca o operador de treino (terminal autenticado)")
    ap.add_argument("--record", action="store_true", help="grava linha pendente no results.tsv")
    args = ap.parse_args()
    man = validate_splits()
    print(f"SPLITS_OK train={man['counts']['train']} dev={man['counts']['dev']} "
          f"dpo_train={man['counts']['dpo_train']} holdout_sha=OK")
    done = set()
    if TSV.exists():
        for line in TSV.read_text(encoding="utf-8").splitlines()[1:]:
            if line.strip():
                done.add(line.split("\t")[0])
    nxt = next((q for q in QUEUE if q["exp"] not in done), None)
    print("next:", nxt or "fila concluída")
    if args.record and nxt:
        append_result({**nxt, "dev_pass": "", "critical": "", "holdout_pass": "",
                       "p50_ms": "", "tokens": "", "cost_units": "",
                       "adapter_sha256": "", "notes": "pendente-execucao"})
        print("recorded:", nxt["exp"])
    if args.launch:
        # A sessão sandbox atual falha aqui de propósito (log/keychain); fora dela executa.
        raise SystemExit(subprocess.call(
            [sys.executable, str(LAB / "OPERATOR_TRAIN_V4.py"), "--execute"]))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
