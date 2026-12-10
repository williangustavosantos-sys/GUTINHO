#!/usr/bin/env python3
"""Operador do treino real E4B via Colab CLI (rodar FORA do sandbox, autenticado).

Uso: python3 OPERATOR_TRAIN_V4.py --execute
Converte o notebook v4 em script, sobe dados sintéticos, executa numa sessão
GPU L4 própria com timer duro de parede, baixa adapter/resultados, para a
sessão confirmando assignments=0 e relê o saldo (imediato e assentado).
Sem--execute apenas imprime o plano. Nenhum gasto fora desta sessão nomeada.
"""
import argparse
import hashlib
import json
import subprocess
import threading
import time
from pathlib import Path

import colab_g1_watchdog as wd

LAB = Path(__file__).resolve().parent
RUN_ID = "g1-char-e4b-v5pilot-01"
SESSION = "guto-train-v5pilot"
WALL_MIN = 75.0
STEPS = []


def run(cmd, timeout=None):
    print("+", " ".join(cmd), flush=True)
    proc = subprocess.run(cmd, capture_output=True, text=True, timeout=timeout)
    if proc.stdout.strip():
        print(proc.stdout[-3000:], flush=True)
    if proc.returncode != 0 and proc.stderr.strip():
        print("STDERR:", proc.stderr[-2000:], flush=True)
    STEPS.append({"cmd": cmd, "rc": proc.returncode})
    return proc.returncode, proc.stdout, proc.stderr


def usage():
    rc, out, err = run(["colab", "usage"], timeout=60)
    if rc != 0:
        raise RuntimeError(f"usage falhou rc={rc}: {err[:300]}")
    return wd.parse_usage(out)


def convert_notebook():
    nb = json.loads((LAB / "guto_character_train_colab_v5.ipynb").read_text(encoding="utf-8"))
    parts = []
    for i, cell in enumerate(nb["cells"]):
        src = "".join(cell.get("source", []))
        if cell["cell_type"] == "code":
            parts.append(f"\n# ==== cell {i} ====\n{src}\n")
    script = LAB / "_train_v4_converted.py"
    script.write_text("".join(parts), encoding="utf-8")
    return script


def _prep_dirs_only():
    """Causa do HTTP 500 do run anterior: upload para diretório inexistente.
    Cria a árvore remota via exec -f ANTES dos uploads."""
    dirs = ["/content/guto_run", "/content/guto_data",
            "/content/guto_data/teacher_corpus_v2"]
    snippet = LAB / "_train_v4_prep.py"
    snippet.write_text(
        "import os\n" +
        "".join(f"os.makedirs({d!r}, exist_ok=True)\n" for d in dirs) +
        "print('DIRS_OK')\n", encoding="utf-8")
    for _try in range(4):
        rc, out, _e = run(["colab", "exec", "-s", SESSION, "-f", str(snippet),
                           "--timeout", "120"], timeout=240)
        if rc == 0 and "DIRS_OK" in out:
            return
        print(f"prep tentativa {_try + 1} falhou rc={rc}; aguardando kernel...", flush=True)
        time.sleep(20)
    raise AssertionError(f"preparo de diretórios falhou rc={rc}")



def _verify_hashes():
    """Confere sha256 remoto vs local após os uploads (sem imprimir tokens)."""
    verify = LAB / "_train_v4_verify.py"
    targets = [remote for _local, remote in uploads_all()]
    verify.write_text(
        "import hashlib\n"
        "for p in " + repr(targets) + ":\n"
        "    print(hashlib.sha256(open(p,'rb').read()).hexdigest(), p)\n",
        encoding="utf-8")
    rc, out, _e = run(["colab", "exec", "-s", SESSION, "-f", str(verify),
                       "--timeout", "120"], timeout=240)
    assert rc == 0, f"verificação de hashes falhou rc={rc}"
    remote_hashes = {}
    for line in out.splitlines():
        parts = line.split()
        if len(parts) == 2 and len(parts[0]) == 64:
            remote_hashes[parts[1]] = parts[0]
    for local, remote in uploads_all():
        assert remote_hashes.get(remote) == sha(local), f"hash divergente: {remote}"
    print("UPLOAD_HASHES_OK", len(targets), "arquivos")


def uploads_all():
    # Piloto v5: somente splits 81/14/79 + manifesto. Holdout16 NÃO enviado.
    return [
        (LAB / "_train_v4_converted.py", "/content/guto_run/train_v4.py"),
        (LAB / "data/teacher_corpus_v2/sft_train81.jsonl",
         "/content/guto_data/teacher_corpus_v2/sft_train81.jsonl"),
        (LAB / "data/teacher_corpus_v2/sft_dev14.jsonl",
         "/content/guto_data/teacher_corpus_v2/sft_dev14.jsonl"),
        (LAB / "data/teacher_corpus_v2/dpo_train.jsonl",
         "/content/guto_data/teacher_corpus_v2/dpo_train.jsonl"),
        (LAB / "data/teacher_corpus_v2/split_manifest.json",
         "/content/guto_data/teacher_corpus_v2/split_manifest.json"),
    ]


def stop_and_confirm():
    run(["colab", "stop", "-s", SESSION], timeout=120)
    for _ in range(12):
        try:
            if usage()["assignments"] == 0:
                return True
        except Exception:
            pass
        time.sleep(10)
    return False


def sha(p):
    return hashlib.sha256(Path(p).read_bytes()).hexdigest()


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--execute", action="store_true", help="executa de verdade (exige terminal autenticado)")
    args = ap.parse_args()
    script = convert_notebook()
    uploads = uploads_all()
    remote_run = f"/content/guto_run/runs/{RUN_ID}"
    if not args.execute:
        print(f"DRY PLAN session={SESSION} run={RUN_ID} wall<={WALL_MIN}min")
        for local, remote in uploads:
            print(f"  upload {local.name} -> {remote}")
        print("  exec train_v4.py (timeout 0; timer duro local para a sessão)")
        return 0

    report = {"run_id": RUN_ID, "session": SESSION, "steps": STEPS}
    before = usage()
    report["usage_before"] = before
    assert before["assignments"] == 0, f"assignments ativos: {before}"
    t0 = time.time()
    timer = threading.Timer(WALL_MIN * 60, lambda: run(["colab", "stop", "-s", SESSION], timeout=120))
    try:
        rc, _o, _e = run(["colab", "new", "-s", SESSION, "--gpu", "L4"], timeout=300)
        assert rc == 0, "colab new L4 falhou"
        timer.start()
        _prep_dirs_only()
        for local, remote in uploads:
            rc, _o, _e = run(["colab", "upload", "-s", SESSION, str(local), remote], timeout=600)
            assert rc == 0, f"upload falhou: {local}"
        _verify_hashes()
        wrapper = LAB / "_train_v4_wrapper.py"
        wrapper.write_text(
            "import os, runpy, sys\n"
            "os.environ['GUTO_DATA_ROOT'] = '/content/guto_data'\n"
            "os.environ['GUTO_LAB_DIR'] = '/content/guto_run'\n"
            "os.environ.setdefault('PYTORCH_CUDA_ALLOC_CONF', 'expandable_segments:True')\n"
            "sys.argv = ['train_v4.py']\n"
            "try:\n"
            "    runpy.run_path('/content/guto_run/train_v4.py', run_name='__main__')\n"
            "    print('TRAIN_EXIT_CODE 0')\n"
            "except SystemExit as e:\n"
            "    print('TRAIN_EXIT_CODE', e.code)\n"
            "    raise SystemExit(e.code)\n"
            "except BaseException:\n"
            "    import traceback; traceback.print_exc()\n"
            "    print('TRAIN_EXIT_CODE 1')\n"
            "    raise SystemExit(1)\n", encoding="utf-8")
        rc, out, _e = run(["colab", "exec", "-s", SESSION, "-f", str(wrapper), "--timeout", "0"],
                         timeout=WALL_MIN * 60 + 300)
        report["train_exec_rc"] = rc
        report["train_exit_marker"] = wd.parse_lean_exit(out.replace("TRAIN_EXIT_CODE", "LEAN_EXIT_CODE"))
        zip_snippet = LAB / "_train_v4_zip.py"
        zip_snippet.write_text(
            "import os, shutil\n"
            f"_a = {remote_run + '/adapter_sft'!r}\n"
            f"_m = {remote_run + '/checkpoint_manifest.json'!r}\n"
            "_files = [f for f in os.listdir(_a) if os.path.isfile(os.path.join(_a, f))] if os.path.isdir(_a) else []\n"
            "print('ADAPTER_FILES', _files)\n"
            "if not _files or not os.path.exists(_m):\n"
            "    print('ZIP_FAIL adapter_vazio_ou_manifest_ausente')\n"
            "    raise SystemExit(1)\n"
            "shutil.make_archive('/content/guto_run/adapter_sft', 'zip', "
            f"{remote_run!r}, 'adapter_sft')\nprint('ZIP_OK')\n", encoding="utf-8")
        run(["colab", "exec", "-s", SESSION, "-f", str(zip_snippet), "--timeout", "300"], timeout=420)
        outdir = LAB / "runs" / RUN_ID
        outdir.mkdir(parents=True, exist_ok=True)
        downloads = ["adapter_sft.zip", "checkpoint_manifest.json", "training_summary_sft.json",
                     "eval_base_short.json", "eval_base_full.json", "eval_sft_short.json",
                     "eval_reload_smoke.json", "selection.json", "mask_report.json",
                     "dev14_cases.json"]
        fetched = {}
        for name in downloads:
            dest = outdir / name
            rc, _o, _e = run(["colab", "download", "-s", SESSION,
                              f"/content/guto_run/{name}" if name == "adapter_sft.zip"
                              else f"{remote_run}/{name}", str(dest)], timeout=600)
            fetched[name] = rc
            if rc == 0 and dest.exists():
                fetched[name + "_sha256"] = sha(dest)
        report["downloads"] = fetched
        _zip_dest = outdir / "adapter_sft.zip"
        report["zip_empty"] = bool(_zip_dest.exists() and _zip_dest.stat().st_size <= 22)
        report["zip_bytes"] = _zip_dest.stat().st_size if _zip_dest.exists() else None
    finally:
        timer.cancel()
        report["stop_confirmed"] = stop_and_confirm()
    report["usage_after"] = usage()
    time.sleep(60)
    report["usage_settled"] = usage()
    report["wall_min"] = round((time.time() - t0) / 60.0, 2)
    report["delta_settled"] = round(before["balance"] - report["usage_settled"]["balance"], 4)
    (LAB / f"OPERATOR_TRAIN_V5_REPORT_{RUN_ID}.json").write_text(
        json.dumps(report, indent=2, ensure_ascii=False), encoding="utf-8")
    print(json.dumps({k: report[k] for k in
                      ("usage_before", "usage_settled", "delta_settled", "stop_confirmed", "wall_min")},
                     indent=2, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
