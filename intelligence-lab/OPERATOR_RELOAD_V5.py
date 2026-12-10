#!/usr/bin/env python3
"""Operador reload-only E4B via Colab CLI (sessão curta, sem treino).

Espelha as construções PROVADAS do OPERATOR_TRAIN_V5.py (18 tentativas):
`colab new -s SESSAO --gpu L4` -> prep de diretórios via `exec -f` ANTES dos
uploads (upload para diretório inexistente falha) -> uploads -> verificação
de sha256 remoto vs local -> wrapper detached via `exec -f` -> poll -> stop
confirmado. Todos os argv são montados por builders testados estaticamente
(test_reload_argv.py) antes de provisionar. Sem --execute: só imprime o plano.
"""
import argparse
import hashlib
import json
import re
import threading
import time
from pathlib import Path

import OPERATOR_TRAIN_V5 as OT

LAB = Path(__file__).resolve().parent
RUN = LAB / "runs" / "g1-char-e4b-v5pilot-01"
SESSION = "guto-reload-v5"
OT.SESSION = SESSION
RELOAD_NB = LAB / "guto_character_reload_colab_v5.ipynb"
REPORT_PATH = LAB / "OPERATOR_RELOAD_V5_REPORT.json"
WALL_MIN = 45.0


# ---- argv builders (formas provadas do OPERATOR_TRAIN_V5) ----
def argv_new():
    return ["colab", "new", "-s", SESSION, "--gpu", "L4"]


def argv_upload(local, remote):
    return ["colab", "upload", "-s", SESSION, str(local), remote]


def argv_exec(snippet_path, timeout_s):
    return ["colab", "exec", "-s", SESSION, "-f", str(snippet_path),
            "--timeout", str(timeout_s)]


def argv_download(remote, local):
    return ["colab", "download", "-s", SESSION, remote, str(local)]


def argv_stop():
    return ["colab", "stop", "-s", SESSION]


def self_check_argv():
    assert argv_new() == ["colab", "new", "-s", SESSION, "--gpu", "L4"]
    assert argv_upload("L", "R") == ["colab", "upload", "-s", SESSION, "L", "R"]
    assert argv_exec("S.py", 120) == ["colab", "exec", "-s", SESSION, "-f",
                                      "S.py", "--timeout", "120"]
    assert argv_download("R", "L") == ["colab", "download", "-s", SESSION, "R", "L"]
    assert argv_stop() == ["colab", "stop", "-s", SESSION]
    for a in (argv_new(), argv_stop()):
        assert "sessions" not in a


def sha(p):
    return hashlib.sha256(Path(p).read_bytes()).hexdigest()


def uploads_all():
    return [
        (RUN / "reload_script.py", "/content/guto_run/reload_script.py"),
        (LAB / "_reload_wrapper.py", "/content/guto_run/wrapper.py"),
        (RUN / "adapter_sft.zip", "/content/guto_run/adapter_sft.zip"),
        (RUN / "dev14_cases.json", "/content/guto_data/dev14_cases.json"),
        (RUN / "eval_sft_short.json", "/content/guto_data/eval_sft_short.json"),
    ]


def _prep_dirs_only():
    """Upload para diretório inexistente falha (causa documentada no treino)."""
    dirs = ["/content/guto_run", "/content/guto_data"]
    snippet = LAB / "_reload_prep.py"
    snippet.write_text(
        "import os\n" +
        "".join(f"os.makedirs({d!r}, exist_ok=True)\n" for d in dirs) +
        "print('DIRS_OK')\n", encoding="utf-8")
    for attempt in range(4):
        rc, out, _e = OT.run(argv_exec(snippet, 120), timeout=240)
        if rc == 0 and "DIRS_OK" in out:
            return
        print(f"prep tentativa {attempt + 1} falhou rc={rc}; aguardando kernel...",
              flush=True)
        time.sleep(20)
    raise AssertionError(f"preparo de diretórios falhou rc={rc}")


def _verify_hashes(report):
    verify = LAB / "_reload_verify.py"
    targets = [remote for _local, remote in uploads_all()]
    verify.write_text(
        "import hashlib\n"
        "for p in " + repr(targets) + ":\n"
        "    print(hashlib.sha256(open(p,'rb').read()).hexdigest(), p)\n",
        encoding="utf-8")
    out = ""
    for vtry in range(3):
        rc, out, _e = OT.run(argv_exec(verify, 120), timeout=240)
        if rc == 0:
            break
        print(f"verify tentativa {vtry + 1} falhou rc={rc}; aguardando...", flush=True)
        time.sleep(20)
    assert rc == 0, f"verificação de hashes falhou rc={rc}"
    remote_hashes = {}
    for line in out.splitlines():
        parts = line.split()
        if len(parts) == 2 and len(parts[0]) == 64:
            remote_hashes[parts[1]] = parts[0]
    for local, remote in uploads_all():
        assert remote_hashes.get(remote) == sha(local), f"hash divergente: {remote}"
    report["upload_hashes_ok"] = len(targets)
    print("UPLOAD_HASHES_OK", len(targets), "arquivos", flush=True)


def _convert_notebook():
    nb = json.loads(RELOAD_NB.read_text(encoding="utf-8"))
    parts = []
    for i, cell in enumerate(nb["cells"]):
        if cell["cell_type"] == "code":
            parts.append(f"\n# ==== cell {i} ====\n{''.join(cell['source'])}\n")
    script = RUN / "reload_script.py"
    script.write_text("".join(parts), encoding="utf-8")
    compile(script.read_text(encoding="utf-8"), str(script), "exec")
    return script


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--execute", action="store_true")
    args = ap.parse_args()
    self_check_argv()
    if not args.execute:
        print(json.dumps({
            "session": SESSION, "notebook": str(RELOAD_NB),
            "argv_new": argv_new(), "argv_stop": argv_stop(),
            "uploads": [r for _l, r in uploads_all()],
            "downloads": ["eval_reload_smoke4.json", "eval_reload_full14.json",
                          "reload_report.json", "reload_stdout.log"],
        }, indent=2, ensure_ascii=False))
        return 0

    report = {"session": SESSION, "started_at": time.time(), "steps": []}
    created = False
    t0 = time.time()
    inner_sha = sha(RUN / "adapter_sft_extracted/adapter_sft/adapter_model.safetensors")
    timer = threading.Timer(WALL_MIN * 60,
                            lambda: OT.run(argv_stop(), timeout=120))
    try:
        rc, _, _ = OT.run(["python3", str(LAB / "build_reload_notebook.py")],
                          timeout=120)
        assert rc == 0, "build_reload_notebook falhou"
        _convert_notebook()
        before = OT.usage()
        report["usage_before"] = before
        assert before["assignments"] == 0, f"assignments ativos: {before}"
        wrapper = LAB / "_reload_wrapper.py"
        wrapper.write_text(
            "import os, subprocess, sys\n"
            "os.environ['GUTO_DATA_ROOT'] = '/content/guto_data'\n"
            "os.environ['GUTO_LAB_DIR'] = '/content/guto_run'\n"
            "os.environ['PYTHONUNBUFFERED'] = '1'\n"
            "_log = open('/content/guto_run/reload_stdout.log', 'w')\n"
            "_p = subprocess.Popen([sys.executable, '/content/guto_run/reload_script.py'], "
            "stdout=_log, stderr=subprocess.STDOUT, start_new_session=True, "
            "cwd='/content/guto_run')\n"
            "open('/content/guto_run/reload.pid', 'w').write(str(_p.pid))\n"
            "print('DETACHED_PID', _p.pid, flush=True)\n", encoding="utf-8")
        rc, _o, _e = OT.run(argv_new(), timeout=300)
        assert rc == 0, "colab new L4 falhou"
        created = True
        timer.start()
        _prep_dirs_only()
        for local, remote in uploads_all():
            rc, out, err = OT.run(argv_upload(local, remote), timeout=600)
            report["steps"].append({"upload": remote, "rc": rc,
                                    "out_tail": (out or "")[-400:]})
            assert rc == 0, f"upload falhou: {local}"
        _verify_hashes(report)
        # Extrai adapter e confere sha interno contra o manifesto local.
        extract = LAB / "_reload_extract.py"
        extract.write_text(
            "import hashlib, os, zipfile\n"
            "with zipfile.ZipFile('/content/guto_run/adapter_sft.zip') as z:\n"
            "    z.extractall('/content/guto_run')\n"
            "p = '/content/guto_run/adapter_sft/adapter_model.safetensors'\n"
            "print('ADAPTER_SHA', hashlib.sha256(open(p,'rb').read()).hexdigest())\n"
            "print('ADAPTER_FILES', sorted(os.listdir('/content/guto_run/adapter_sft')))\n"
            "print('EXTRACT_OK')\n", encoding="utf-8")
        out = ""
        for etry in range(3):
            rc, out, _e = OT.run(argv_exec(extract, 180), timeout=300)
            if rc == 0 and "EXTRACT_OK" in (out or ""):
                break
            print(f"extract tentativa {etry + 1} falhou rc={rc}; aguardando...",
                  flush=True)
            time.sleep(20)
        report["extract_out_tail"] = (out or "")[-1200:]
        assert rc == 0 and inner_sha in (out or "") and "EXTRACT_OK" in (out or ""), \
            "extração/hash interno do adapter falhou; spawn NÃO executado"
        # Spawn detached (gate): wrapper imprime DETACHED_PID (retries como no treino).
        m = None
        for spawn_try in range(3):
            rc, out, err = OT.run(argv_exec(wrapper, 120), timeout=300)
            m = re.search(r"DETACHED_PID (\d+)", out or "")
            report["steps"].append({
                "spawn_try": spawn_try, "rc": rc,
                "out_tail": (out or "")[-400:], "err_tail": (err or "")[-800:]})
            if rc == 0 and m:
                break
            print(f"spawn tentativa {spawn_try + 1} falhou rc={rc}; aguardando...",
                  flush=True)
            time.sleep(20)
        assert rc == 0 and m, f"spawn não confirmado rc={rc}"
        pid = int(m.group(1))
        report["spawn"] = {"pid": pid, "confirmed": True}
        poll_snippet = LAB / "_reload_poll.py"
        poll_snippet.write_text(
            "import json, os\n"
            "_pid = open('/content/guto_run/reload.pid').read().strip()\n"
            "_p = '/content/guto_run/reload_stdout.log'\n"
            "_s = open(_p, encoding='utf-8', errors='replace').read() "
            "if os.path.exists(_p) else ''\n"
            "print(json.dumps({'size': len(_s), "
            "'alive': os.path.exists('/proc/' + _pid), "
            "'reload_ok': 'RELOAD_OK' in _s, 'tail': _s[-400:]}))\n",
            encoding="utf-8")
        last_size, last_change, done, st = -1, time.time(), False, {}
        while time.time() - t0 < WALL_MIN * 60:
            rc, out, _e = OT.run(argv_exec(poll_snippet, 120), timeout=240)
            try:
                st = json.loads((out or "").strip().splitlines()[-1])
            except Exception:
                st = {}
            if st.get("size", -1) != last_size:
                last_size, last_change = st.get("size", -1), time.time()
            if st.get("reload_ok"):
                done = True
                break
            if "Traceback" in str(st.get("tail") or ""):
                report["poll_fatal_traceback"] = True
                break
            if st and not st.get("alive", True):
                break
            if time.time() - last_change > 12 * 60:
                report["poll_no_progress_timeout"] = True
                break
            time.sleep(45)
        report["reload_ok_seen"] = done
        report["poll_state"] = st
        report["downloads"] = {}
        for name in ("eval_reload_smoke4.json", "eval_reload_full14.json",
                     "reload_report.json", "reload_stdout.log"):
            rc, _o, _e = OT.run(argv_download(f"/content/guto_run/{name}",
                                              RUN / name), timeout=600)
            report["downloads"][name] = {"rc": rc, "exists": (RUN / name).exists()}
        logp = RUN / "reload_stdout.log"
        if logp.exists():
            txt = logp.read_text(encoding="utf-8", errors="replace")
            report["stdout_tail"] = txt[-2500:]
            for pat in (r"META_PARAMS (\d+) META_BUFFERS (\d+)",
                        r"COMPARE_SUBSET4 .*", r"COMPARE_FULL14 .*",
                        r"RELOAD_REPORT_WRITTEN .*"):
                mm = re.search(pat, txt)
                if mm:
                    report.setdefault("markers", []).append(mm.group(0))
    except Exception as e:  # noqa: BLE001 - report always in finally
        report["error"] = f"{type(e).__name__}: {e}"
    finally:
        try:
            timer.cancel()
        except Exception:
            pass
        try:
            report["usage_after"] = OT.usage()
        except Exception as e:  # noqa: BLE001
            report["usage_after_error"] = f"{type(e).__name__}: {e}"
        if created:
            try:
                report["stop_confirmed"] = OT.stop_and_confirm()
            except Exception as e:  # noqa: BLE001
                report["stop_error"] = f"{type(e).__name__}: {e}"
        try:
            time.sleep(20)
            report["usage_settled"] = OT.usage()
            if isinstance(report.get("usage_before"), dict) and \
                    "balance" in report.get("usage_settled", {}):
                report["delta_settled"] = round(
                    report["usage_before"]["balance"]
                    - report["usage_settled"]["balance"], 4)
        except Exception as e:  # noqa: BLE001
            report["usage_settled_error"] = f"{type(e).__name__}: {e}"
        report["wall_min"] = round((time.time() - t0) / 60, 2)
        try:
            REPORT_PATH.write_text(json.dumps(report, indent=2,
                                              ensure_ascii=False),
                                   encoding="utf-8")
        except Exception:
            pass
    print(json.dumps({k: report.get(k) for k in
                      ("usage_before", "usage_settled", "delta_settled",
                       "stop_confirmed", "wall_min", "error",
                       "reload_ok_seen", "downloads", "markers")},
                     indent=2, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
