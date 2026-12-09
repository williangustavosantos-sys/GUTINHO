#!/usr/bin/env python3
"""
GUTO Lab — Watchdog local da sessão G1 no Colab (operador, fora do sandbox).

Garante o teto TOTAL de unidades por fora do processo remoto:
  uso antes -> sessão CPU ($0 provado por uso depois) -> sessão GPU L4 ->
  lê a taxa REAL já com a GPU atribuída (o CLI não expõe taxa por variante
  antes do assign) -> calcula a parede restante até o teto menos margem ->
  timer local dispara `colab stop` no prazo duro, mesmo se o script remoto
  pendurar (o --timeout do CLI é por silêncio, não parede; script falante o
  contorna — por isso exec roda com --timeout 0 e quem limita é este timer).

Modos:
  --dry-run   apenas imprime o plano de comandos (não executa nada).
  (sem flag) executa de verdade; exige `colab` no PATH já autenticado
             no terminal do operador. Este sandbox não autentica
             (keychain negado) — ver MISSION03_G1_EVIDENCIA.md.
Sessões próprias com nomes derivados do run-id; sempre para no fim.
"""
import argparse
import json
import os
import re
import subprocess
import sys
import tempfile
import threading
import time
from pathlib import Path

LAB_DIR = Path(__file__).resolve().parent
LEAN_SCRIPT = LAB_DIR / "run_guto_colab_lean.py"
DATA_DIR = LAB_DIR / "data"
REMOTE_RUN_DIR = "/content/guto_run"
REMOTE_DATA_DIR = "/content/guto_data"


def parse_usage(text: str) -> dict:
    def grab(pattern, cast=float):
        m = re.search(pattern, text)
        if not m:
            raise ValueError(f"usage: campo não encontrado: {pattern}")
        return cast(m.group(1))
    return {
        "balance": grab(r"Current balance:\s*([0-9.]+)"),
        "rate_per_hour": grab(r"Usage rate:\s*([0-9.]+)/hr"),
        "assignments": grab(r"Active assignments:\s*([0-9.]+)", int),
    }


def compute_budget(rate_per_hour, cap_units=0.75, margin_units=0.05,
                   provisioning_min=0.0, reserve_min=2.0, min_script_min=3.0):
    """Parede total permitida pelo teto, já descontando provisão e margem."""
    if not rate_per_hour or rate_per_hour <= 0:
        raise ValueError("taxa por hora desconhecida/zero: teto não garantível")
    allowed_total_min = cap_units / rate_per_hour * 60.0
    margin_min = margin_units / rate_per_hour * 60.0
    remaining_min = allowed_total_min - margin_min - provisioning_min
    script_cap_min = remaining_min - reserve_min
    if script_cap_min < min_script_min:
        raise ValueError(
            f"sem parede útil dentro do teto: restantes={remaining_min:.2f}min "
            f"(taxa={rate_per_hour}/hr, provisão={provisioning_min:.2f}min)")
    return {"rate_per_hour": rate_per_hour, "cap_units": cap_units,
            "allowed_total_min": round(allowed_total_min, 2),
            "margin_units": margin_units, "margin_min": round(margin_min, 2),
            "provisioning_min": round(provisioning_min, 2),
            "remaining_min": round(remaining_min, 2),
            "script_max_wall_min": round(script_cap_min, 2),
            "reserve_min": reserve_min}


class SubprocessRunner:
    def __call__(self, cmd, timeout=None):
        try:
            proc = subprocess.run(cmd, capture_output=True, text=True, timeout=timeout)
            return proc.returncode, proc.stdout, proc.stderr
        except subprocess.TimeoutExpired as e:
            return 124, "", f"timeout after {timeout}s: {e}"


def parse_lean_exit(out_text):
    m = re.search(r"LEAN_EXIT_CODE\s+(-?\d+)", out_text or "")
    return int(m.group(1)) if m else None


class DryRunner:
    """Imprime comandos sem executar; respostas de usage são sintéticas."""
    def __init__(self, fake_rate=0.0):
        self.calls = []
        self.fake_rate = fake_rate

    def __call__(self, cmd, timeout=None):
        self.calls.append(list(cmd))
        print("[dry-run]", " ".join(cmd), flush=True)
        if "usage" in cmd:
            # Taxa sintética só aparece depois de um assign GPU no dry-run.
            gpu_assigned = any("--gpu" in c for prev in self.calls for c in prev)
            rate = self.fake_rate if gpu_assigned else 0.0
            return 0, ("Current balance: 197.95 compute units\n"
                       f"Usage rate: {rate:.2f}/hr\n"
                       "Active assignments: 0"), ""
        return 0, "", ""


CPU_SNIPPET = '''
import importlib.util, json, platform, hashlib
spec = importlib.util.spec_from_file_location("lean", __SCRIPT_PATH__)
lean = importlib.util.module_from_spec(spec); spec.loader.exec_module(lean)
report, train_rows, eval_cases = lean.verify_datasets(__DATA_DIR__)
proof = {"datasets": report, "platform": platform.platform(), "mount": "not_attempted"}
try:
    from google.colab import drive
    drive.mount("/content/drive", force_remount=False)
    proof["mount"] = "ok"
except Exception as e:
    proof["mount"] = f"failed: {type(e).__name__}: {e}"
import pathlib
pathlib.Path(__RUN_DIR__).mkdir(parents=True, exist_ok=True)
pathlib.Path(__RUN_DIR__ + "/persistence_marker.txt").write_text("guto-preflight-" + __RUN_ID__)
pathlib.Path(__RUN_DIR__ + "/preflight_proof.json").write_text(json.dumps(proof, indent=2))
print(json.dumps(proof, indent=2, ensure_ascii=False))
'''

GPU_WRAPPER_TEMPLATE = '''
import runpy, sys
sys.argv = ["run_guto_colab_lean.py", "--phase", "gpu-eval", "--arm", "base",
            "--run-id", {run_id!r}, "--data-dir", {data_dir!r},
            "--drive-lab", {drive_lab!r}{extra_args},
            "--max-wall-minutes", {script_cap!r}, "--units-per-hour", {rate!r}]
try:
    runpy.run_path({script_path!r}, run_name="__main__")
except SystemExit as e:
    print("LEAN_EXIT_CODE", e.code)
    raise SystemExit(e.code)
except Exception:
    print("LEAN_EXIT_CODE 1")
    raise
'''


def build_gpu_wrapper(run_id, script_cap, rate, drive_mode):
    """Wrapper VM: modo Drive monta Drive na VM; senão diretórios comuns + download."""
    if drive_mode:
        return GPU_WRAPPER_TEMPLATE.format(
            run_id=run_id, data_dir="/content/drive/MyDrive/GUTO-Lab/data",
            drive_lab="/content/drive/MyDrive/GUTO-Lab", extra_args="",
            script_cap=str(script_cap), rate=str(rate),
            script_path="/content/drive/MyDrive/GUTO-Lab/run_guto_colab_lean.py")
    return GPU_WRAPPER_TEMPLATE.format(
        run_id=run_id, data_dir=REMOTE_DATA_DIR, drive_lab=REMOTE_RUN_DIR,
        extra_args=', "--skip-drive-mount"',
        script_cap=str(script_cap), rate=str(rate),
        script_path=f"{REMOTE_RUN_DIR}/run_guto_colab_lean.py")


class Watchdog:
    """Orquestra CPU(preflight)→GPU(G1) com timer armado ANTES de alocar.

    Ordem corrigida (auditoria Missão 04): timer de provisão armado antes de
    `colab new`; ao ler a taxa, timer duro ancorado no assign substitui o de
    provisão ANTES dos uploads; cancelamento só depois de downloads E stop
    confirmado (poll de assignments==0). Todo subprocesso tem timeout.
    CPU é tratada como potencialmente faturável até a prova medida em contrário.
    """

    def __init__(self, runner, run_id="g1-20261209-a", cap_units=0.75,
                 margin_units=0.05, config=None, timer_factory=threading.Timer,
                 now_fn=time.time, dry_run=False, drive_mode=False,
                 sleep_fn=time.sleep, cpu_window_sec=180.0,
                 provisioning_window_sec=240.0, stop_attempts=12, stop_poll_sec=10.0):
        self.runner, self.run_id = runner, run_id
        self.cap_units, self.margin_units = cap_units, margin_units
        self.config, self.timer_factory, self.now = config, timer_factory, now_fn
        self.dry_run = dry_run
        self.drive_mode = drive_mode
        self.sleep_fn = sleep_fn
        self.cpu_window_sec = cpu_window_sec
        self.provisioning_window_sec = provisioning_window_sec
        self.stop_attempts, self.stop_poll_sec = stop_attempts, stop_poll_sec
        self.cpu_session = f"guto-{run_id}-cpu"
        self.gpu_session = f"guto-{run_id}-gpu"
        self.report = {"run_id": run_id, "cap_units": cap_units, "steps": [],
                       "timer_events": []}
        self._timer = None
        self._current_session = None

    def _cmd(self, *args):
        cmd = ["colab"]
        if self.config:
            cmd += ["--config", self.config]
        return cmd + list(args)

    def run(self, cmd, timeout=None):
        rc, out, err = self.runner(cmd, timeout=timeout)
        self.report["steps"].append({"cmd": cmd, "rc": rc, "timeout": timeout})
        return rc, out, err

    def run_checked(self, cmd, timeout, what):
        rc, out, err = self.run(cmd, timeout=timeout)
        if rc != 0:
            raise RuntimeError(f"{what} falhou (rc={rc}): {(err or out).strip()[:300]}")
        return out

    def usage(self):
        rc, out, err = self.run(self._cmd("usage"), timeout=60)
        if rc != 0:
            raise RuntimeError(f"colab usage falhou (rc={rc}): {err.strip()[:300]}")
        return parse_usage(out)

    # --- timer duro -----------------------------------------------------
    def _arm(self, seconds):
        self._cancel_timer()
        self._timer = self.timer_factory(float(seconds), self._hard_stop_current)
        self._timer.start()
        self.report["timer_events"].append(
            {"armed_sec": round(float(seconds), 1), "session": self._current_session})

    def _cancel_timer(self):
        if self._timer is not None:
            try:
                self._timer.cancel()
            except Exception:
                pass
            self._timer = None

    def _hard_stop_current(self):
        if self._current_session:
            try:
                self.run(self._cmd("stop", "-s", self._current_session), timeout=60)
            except Exception:
                pass

    def _stop_and_confirm(self, session):
        """stop + confirmação por poll (assignments==0). Retorna bool."""
        rc, _out, _err = self.run(self._cmd("stop", "-s", session), timeout=120)
        self.report[f"stop_rc_{session}"] = rc
        for attempt in range(self.stop_attempts):
            try:
                if self.usage()["assignments"] == 0:
                    self.report[f"stop_confirmed_{session}"] = True
                    return True
            except Exception:
                pass
            if attempt + 1 < self.stop_attempts:
                self.sleep_fn(self.stop_poll_sec)
        self.report[f"stop_confirmed_{session}"] = False
        self.report[f"release_unconfirmed_{session}"] = True
        return False

    def _exec_snippet(self, session, code, timeout):
        with tempfile.NamedTemporaryFile("w", suffix=".py", delete=False) as f:
            f.write(code)
            snippet_path = f.name
        try:
            return self.run(self._cmd("exec", "-s", session, "-f", snippet_path,
                                       "--timeout", str(timeout)), timeout=(timeout or 0) + 120)
        finally:
            try:
                os.unlink(snippet_path)
            except OSError:
                pass

    @property
    def remote_run_dir(self):
        return "/content/drive/MyDrive/GUTO-Lab" if self.drive_mode else REMOTE_RUN_DIR

    @property
    def remote_data_dir(self):
        return "/content/drive/MyDrive/GUTO-Lab/data" if self.drive_mode else REMOTE_DATA_DIR

    def _upload_all(self, session):
        self.run_checked(self._cmd("upload", "-s", session, str(LEAN_SCRIPT),
                                   f"{self.remote_run_dir}/run_guto_colab_lean.py"),
                         timeout=600, what="upload do script lean")
        for name in ("guto_pilot_train.jsonl", "guto_eval_independent.jsonl"):
            self.run_checked(self._cmd("upload", "-s", session, str(DATA_DIR / name),
                                       f"{self.remote_data_dir}/{name}"),
                             timeout=600, what=f"upload de {name}")

    def _verify_cpu_proof(self):
        """Confere prova baixada: marcador, hashes dos datasets e montagem."""
        if self.dry_run:
            self.report["cpu_proof"] = {"dry_run_skipped": True}
            return
        proof_path = LAB_DIR / f"preflight_proof_{self.run_id}.json"
        marker_path = LAB_DIR / f"persistence_marker_{self.run_id}.txt"
        proof = json.loads(proof_path.read_text(encoding="utf-8"))
        marker = marker_path.read_text(encoding="utf-8").strip()
        if marker != f"guto-preflight-{self.run_id}":
            raise RuntimeError(f"marcador de persistência divergente: {marker!r}")
        import hashlib as _hl
        local_shas = {}
        for key, fname in (("train_sha256", "guto_pilot_train.jsonl"),
                           ("eval_sha256", "guto_eval_independent.jsonl")):
            local_shas[key] = _hl.sha256((DATA_DIR / fname).read_bytes()).hexdigest()
        remote = proof.get("datasets", {})
        if remote.get("train_sha256") != local_shas["train_sha256"] or \
                remote.get("eval_sha256") != local_shas["eval_sha256"]:
            raise RuntimeError(f"hashes remotos divergem dos locais: {remote} != {local_shas}")
        mount = proof.get("mount", "missing")
        if self.drive_mode and mount != "ok":
            raise RuntimeError(f"montagem do Drive não comprovada (mount={mount!r})")
        self.report["cpu_proof"] = {"marker_ok": True, "hashes_ok": True, "mount": mount}

    def cpu_preflight(self):
        before = self.usage()
        self.report["usage_before"] = before
        if before["assignments"] != 0:
            raise RuntimeError(f"assignments ativos={before['assignments']}; recusa iniciar")
        confirmed = False
        self._current_session = self.cpu_session
        self._arm(self.cpu_window_sec)  # ANTES do new: CPU pode ser faturável
        try:
            self.run_checked(self._cmd("new", "-s", self.cpu_session),
                             timeout=240, what="colab new (CPU)")
            mid = self.usage()
            self.report["usage_cpu_assigned"] = mid
            if mid["rate_per_hour"] > 0:
                raise RuntimeError(
                    f"CPU NÃO é gratuita nesta conta (taxa={mid['rate_per_hour']}/hr); abortando")
            self._upload_all(self.cpu_session)
            snippet = (CPU_SNIPPET
                       .replace("__DATA_DIR__", repr(self.remote_data_dir))
                       .replace("__SCRIPT_PATH__", repr(f"{self.remote_run_dir}/run_guto_colab_lean.py"))
                       .replace("__RUN_DIR__", repr(self.remote_run_dir))
                       .replace("__RUN_ID__", repr(self.run_id)))
            rc, out, _err = self._exec_snippet(self.cpu_session, snippet, timeout=300)
            if rc != 0:
                raise RuntimeError(f"exec preflight CPU falhou (rc={rc})")
            self.report["cpu_preflight_rc"] = rc
            self.run_checked(self._cmd("download", "-s", self.cpu_session,
                                       f"{self.remote_run_dir}/preflight_proof.json",
                                       str(LAB_DIR / f"preflight_proof_{self.run_id}.json")),
                             timeout=300, what="download da prova de preflight")
            self.run_checked(self._cmd("download", "-s", self.cpu_session,
                                       f"{self.remote_run_dir}/persistence_marker.txt",
                                       str(LAB_DIR / f"persistence_marker_{self.run_id}.txt")),
                             timeout=300, what="download do marcador de persistência")
            self._verify_cpu_proof()
        finally:
            confirmed = self._stop_and_confirm(self.cpu_session)
            self._cancel_timer()
            self._current_session = None
        if not confirmed:
            raise RuntimeError("liberação da sessão CPU não confirmada; GPU NÃO autorizada")
        after = self.usage()
        self.report["usage_after_cpu"] = after
        delta = round(before["balance"] - after["balance"], 4)
        self.report["cpu_cost_delta"] = delta
        if delta > 0.005:
            raise RuntimeError(f"CPU custou {delta} unidades (esperado 0); GPU NÃO autorizada")
        return after

    def gpu_g1(self):
        before = self.usage()
        self.report["usage_before_gpu"] = before
        if before["assignments"] != 0:
            raise RuntimeError(f"assignments ativos={before['assignments']}; recusa iniciar")
        confirmed = False
        self._current_session = self.gpu_session
        self._arm(self.provisioning_window_sec)  # ANTES do new (assign faturável)
        t0 = self.now()
        try:
            self.run_checked(self._cmd("new", "-s", self.gpu_session, "--gpu", "L4"),
                             timeout=240, what="colab new (GPU L4)")
            rate = self.usage()["rate_per_hour"]
            provisioning_min = (self.now() - t0) / 60.0
            budget = compute_budget(rate, self.cap_units, self.margin_units,
                                    provisioning_min=provisioning_min)
            self.report["gpu_budget"] = budget
            # Timer duro (âncora t0) armado ANTES dos uploads; downloads ficam sob ele.
            hard_delay_sec = (t0 + (budget["allowed_total_min"] - budget["margin_min"]) * 60.0
                              - self.now())
            if hard_delay_sec <= 0:
                raise RuntimeError("prazo duro já vencido após ler a taxa; abortando")
            self._arm(hard_delay_sec)
            self._upload_all(self.gpu_session)
            hard_deadline = t0 + (budget["allowed_total_min"] - budget["margin_min"]) * 60.0
            remaining2_min = (hard_deadline - self.now()) / 60.0
            script_cap2 = remaining2_min - budget["reserve_min"]
            if script_cap2 < 3.0:
                raise RuntimeError(
                    f"provisão/uploads consumiram o teto (restam {remaining2_min:.2f}min); abortando")
            self.report["gpu_budget_at_exec"] = {
                "remaining_min_at_exec": round(remaining2_min, 2),
                "script_max_wall_min": round(script_cap2, 2)}
            wrapper = build_gpu_wrapper(self.run_id, round(script_cap2, 2), rate, self.drive_mode)
            rc, out, _err = self._exec_snippet(self.gpu_session, wrapper,
                                               timeout=int(remaining2_min * 60) + 60)
            self.report["gpu_exec_rc"] = rc
            lean_exit = parse_lean_exit(out)
            self.report["gpu_exec_exit"] = lean_exit
            self.report["gpu_exec_failed"] = (rc != 0 or lean_exit is None or lean_exit != 0)
            for remote_name in ("results_base.json", "status.json"):
                remote = f"{self.remote_run_dir}/runs/{self.run_id}/{remote_name}"
                local = LAB_DIR / f"g1_{remote_name.replace('.json', '')}_{self.run_id}.json"
                drc, _o, _e = self.run(
                    self._cmd("download", "-s", self.gpu_session, remote, str(local)),
                    timeout=300)
                self.report[f"download_{remote_name}_rc"] = drc
        finally:
            confirmed = self._stop_and_confirm(self.gpu_session)
            self._cancel_timer()
            self._current_session = None
        self.report["gpu_release_confirmed"] = confirmed
        after = self.usage()
        self.report["usage_after_gpu"] = after
        delta = round(before["balance"] - after["balance"], 4)
        self.report["gpu_cost_delta"] = delta
        self.report["within_cap"] = delta <= self.cap_units + 1e-9
        if not self.report["within_cap"]:
            self.report["cap_breach"] = True
        return after

def main(argv=None) -> int:
    p = argparse.ArgumentParser(description="Watchdog G1 Colab (teto total garantido por timer local)")
    p.add_argument("--dry-run", action="store_true", help="imprime comandos, não executa")
    p.add_argument("--phase", choices=["cpu", "gpu", "all"], default="all")
    p.add_argument("--run-id", default="g1-20261209-a")
    p.add_argument("--cap-units", type=float, default=0.75)
    p.add_argument("--margin-units", type=float, default=0.05)
    p.add_argument("--config", default=None, help="state file do CLI (isolamento de agente)")
    p.add_argument("--drive-mode", action="store_true",
                   help="monta Drive na VM (evidência/cache duráveis); padrão: /content + download")
    p.add_argument("--fake-rate", type=float, default=0.0,
                   help="dry-run: taxa/hora sintética exibida pelo usage falso")
    args = p.parse_args(argv)

    runner = DryRunner(args.fake_rate) if args.dry_run else SubprocessRunner()
    wd = Watchdog(runner, run_id=args.run_id, cap_units=args.cap_units,
                  margin_units=args.margin_units, config=args.config, dry_run=args.dry_run,
                  drive_mode=args.drive_mode)
    try:
        if args.phase in ("cpu", "all"):
            wd.cpu_preflight()
        if args.phase in ("gpu", "all"):
            wd.gpu_g1()
    except Exception as e:
        wd.report["aborted"] = f"{type(e).__name__}: {e}"
        print(json.dumps(wd.report, indent=2, ensure_ascii=False))
        print(f"ABORTADO: {wd.report['aborted']}", file=sys.stderr)
        return 1
    print(json.dumps(wd.report, indent=2, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    sys.exit(main())
