#!/usr/bin/env python3
"""Split por episódio: treino=semana Rafa+alternativas (81), dev=italiana+inglesa (14).

Regras do fundador: semana longitudinal preservada como grupo (nunca fatiar
turnos da mesma semana entre treino/dev); holdout16 final intocado; dev só
para parâmetros/seleção; DPO só de turnos de treino.
"""
import hashlib, json
from pathlib import Path

LAB = Path(__file__).resolve().parents[2]
SRC = LAB / "data/teacher_corpus_v2"
TRAIN_EPS = {"rafa-01-segunda","rafa-02-terca","rafa-03-quarta","rafa-04-quinta",
             "rafa-05-sexta","rafa-06-sabado","rafa-07-domingo","rafa-08-proxima-segunda",
             "alternativas-pt"}
DEV_EPS = {"dupla-italiana", "dupla-inglesa"}

def main():
    sft = [json.loads(l) for l in (SRC/"guto_teacher_sft.jsonl").read_text(encoding="utf-8").splitlines() if l.strip()]
    dpo = [json.loads(l) for l in (SRC/"guto_teacher_dpo.jsonl").read_text(encoding="utf-8").splitlines() if l.strip()]
    train = [r for r in sft if r["episode"] in TRAIN_EPS]
    dev = [r for r in sft if r["episode"] in DEV_EPS]
    assert len(train) + len(dev) == len(sft) == 95, (len(train), len(dev))
    dpo_train = [p for p in dpo if p["episode"] in TRAIN_EPS]
    def dump(name, rows):
        (SRC/name).write_text("".join(json.dumps(r, ensure_ascii=False)+"\n" for r in rows), encoding="utf-8")
        return hashlib.sha256((SRC/name).read_bytes()).hexdigest()
    manifest = {
        "rule": "train=Rafa week+alternativas (81); dev=italiana+inglesa (14); final=holdout16 intocado",
        "train_turns": [r["turn_id"] for r in train], "dev_turns": [r["turn_id"] for r in dev],
        "files": {"sft_train81.jsonl": dump("sft_train81.jsonl", train),
                  "sft_dev14.jsonl": dump("sft_dev14.jsonl", dev),
                  "dpo_train.jsonl": dump("dpo_train.jsonl", dpo_train)},
        "counts": {"train": len(train), "dev": len(dev), "dpo_train": len(dpo_train)},
    }
    (SRC/"split_manifest.json").write_text(json.dumps(manifest, indent=2, ensure_ascii=False), encoding="utf-8")
    print(json.dumps(manifest["counts"]))

if __name__ == "__main__":
    main()
