#!/usr/bin/env python3
"""Verificação de integridade do GUTO Intelligence Lab (somente leitura).

Confere: MANIFEST.json (bytes+sha256) vs arquivos; contagens 24 treino /
16 avaliação; disjunção ID e mensagem de usuário treino vs avaliação;
hashes embutidos em run_guto_colab_oneshot.py vs datasets; consistência
interna de results_local_stage1a.json; seus originais preservados.
Não chama rede/modelo. Saída JSON; exit 1 se qualquer check falhar.
"""
import base64
import hashlib
import json
import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import eval_local_incremental_fixed as fx  # noqa: E402

ROOT = Path(__file__).resolve().parent
failures = []


def check(name, ok, detail=""):
    print(f"{'OK  ' if ok else 'FAIL'} {name} {detail}")
    if not ok:
        failures.append(name)
    return ok


def sha(p: Path):
    return hashlib.sha256(p.read_bytes()).hexdigest()


def main():
    man = json.loads((ROOT / "MANIFEST.json").read_text(encoding="utf-8"))
    for rel, meta in man["files"].items():
        p = ROOT / rel
        check(f"manifest {rel}", p.exists() and p.stat().st_size == meta["bytes"]
              and sha(p) == meta["sha256"], f"({p.stat().st_size if p.exists() else 'missing'}B)")

    train = [json.loads(l) for l in (ROOT / "data/guto_pilot_train.jsonl").read_text(encoding="utf-8").splitlines() if l.strip()]
    ev = [json.loads(l) for l in (ROOT / "data/guto_eval_independent.jsonl").read_text(encoding="utf-8").splitlines() if l.strip()]
    check("contagens 24/16", len(train) == man["train_examples"] == 24 and len(ev) == man["eval_scenarios"] == 16,
          f"(train={len(train)} eval={len(ev)})")
    check("IDs disjuntos", {r['id'] for r in train}.isdisjoint({r['id'] for r in ev}))
    def user_msgs(rows):
        out = set()
        for r in rows:
            if r.get("user_message"):
                out.add(r["user_message"].strip())
            for m in r.get("messages", []):
                if m.get("role") == "user":
                    out.add(m.get("content", "").strip())
        return out
    check("mensagens de usuário disjuntas", user_msgs(train).isdisjoint(user_msgs(ev)))

    oneshot = (ROOT / "run_guto_colab_oneshot.py").read_text(encoding="utf-8")
    for var, rel in [("EMBEDDED_TRAIN_B64", "data/guto_pilot_train.jsonl"),
                     ("EMBEDDED_EVAL_B64", "data/guto_eval_independent.jsonl")]:
        m = re.search(var + r'\s*=\s*"([^"]+)"', oneshot)
        raw = base64.b64decode(m.group(1)) if m else b""
        check(f"oneshot embutido {rel}", hashlib.sha256(raw).hexdigest() == sha(ROOT / rel))

    stored_path = ROOT / "results_local_stage1a.json"
    stored = json.loads(stored_path.read_text(encoding="utf-8"))
    views = [fx.legacy_record_to_fixed_view(r) for r in stored["results"]]
    s = fx.summarize(views)
    check("stage1a eval_sha bate arquivo", stored["eval_sha256"] == sha(ROOT / "data/guto_eval_independent.jsonl"))
    check("stage1a reinterpretação corrigida",
          s["cases_valid"] == 1 and s["cases_invalid"] == 15
          and s["invalid_by_kind"] == {"timeout": 15}
          and s["semantic_pass_rate"] == 1.0 and s["p50_latency_ms"] == 177496.3,
          f"(valid={s['cases_valid']} invalid={s['cases_invalid']} p50_valid={s['p50_latency_ms']}ms)")

    print("\nOriginais preservados (sha256):")
    for rel in ["MANIFEST.json", "data/guto_pilot_train.jsonl", "data/guto_eval_independent.jsonl",
                "evaluate_guto_models.py", "eval_local_incremental.py", "guto-experimental-provider.ts",
                "guto_specialized_llm_pilot.ipynb", "results_local_stage1a.json",
                "run_guto_colab_experiment.py", "run_guto_colab_oneshot.py"]:
        print(f"  {sha(ROOT / rel)}  {rel}")

    print(f"\n{'ALL OK' if not failures else 'FAILURES: ' + str(failures)}")
    return 1 if failures else 0


if __name__ == "__main__":
    sys.exit(main())
