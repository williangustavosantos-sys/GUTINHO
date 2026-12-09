#!/usr/bin/env python3
"""Testes adversariais do watchdog G1: runner falso, nenhum `colab` real."""
import hashlib
import io
import json
import unittest
from contextlib import redirect_stdout
from pathlib import Path

import colab_g1_watchdog as wd

LAB = Path(__file__).resolve().parent


def usage_text(balance, rate, assignments):
    return (f"Current balance: {balance:.2f} compute units\n"
            f"Usage rate: {rate:.2f}/hr\nActive assignments: {assignments}")


def local_sha(fname):
    return hashlib.sha256((LAB / "data" / fname).read_bytes()).hexdigest()


class FakeClock:
    def __init__(self):
        self.t = 1000.0

    def __call__(self):
        return self.t


class FakeRunner:
    def __init__(self, usage_queue, clock=None, advance_on=None, events=None,
                 fail_tokens=(), exec_out="LEAN_EXIT_CODE 0", proof_mount="ok",
                 tamper_marker=False):
        self.usage_queue = list(usage_queue)
        self.calls, self.timeouts = [], []
        self.clock, self.advance_on = clock, advance_on or {}
        self.events = events if events is not None else []
        self.fail_tokens, self.exec_out = fail_tokens, exec_out
        self.proof_mount, self.tamper_marker = proof_mount, tamper_marker

    def __call__(self, cmd, timeout=None):
        self.calls.append(list(cmd))
        self.timeouts.append(timeout)
        self.events.append(("CMD", " ".join(cmd)))
        if self.clock:
            for token, seconds in self.advance_on.items():
                if token in cmd:
                    self.clock.t += seconds
        if "usage" in cmd:
            balance, rate, assignments = self.usage_queue.pop(0)
            return 0, usage_text(balance, rate, assignments), ""
        if any(tok in cmd for tok in self.fail_tokens):
            return 1, "", "forced fail"
        if "exec" in cmd:
            return 0, self.exec_out, ""
        if "download" in cmd:
            dest, src = Path(cmd[-1]), cmd[-2]
            if "preflight_proof" in src:
                dest.write_text(json.dumps({
                    "datasets": {"train_sha256": local_sha("guto_pilot_train.jsonl"),
                                 "eval_sha256": local_sha("guto_eval_independent.jsonl")},
                    "mount": self.proof_mount}), encoding="utf-8")
            elif "persistence_marker" in src:
                run_id = dest.stem.split("_", 2)[-1] if False else dest.name.replace("persistence_marker_", "").replace(".txt", "")
                dest.write_text("WRONG" if self.tamper_marker else f"guto-preflight-{run_id}",
                                encoding="utf-8")
            elif "results_base" in src or src.endswith("status.json"):
                dest.write_text("{}", encoding="utf-8")
        return 0, "", ""

    def called(self, *tokens):
        return [c for c in self.calls if all(t in c for t in tokens)]


class FakeTimer:
    def __init__(self, delay, fn, events):
        self.delay, self.fn, self.events = delay, fn, events
        self.started = self.cancelled = False

    def start(self):
        self.started = True
        self.events.append(("ARM", round(self.delay, 1)))

    def cancel(self):
        self.cancelled = True
        self.events.append(("CANCEL", round(self.delay, 1)))


def make_watchdog(runner, clock=None, **kw):
    events = runner.events
    timers = []

    def factory(delay, fn):
        t = FakeTimer(delay, fn, events)
        timers.append(t)
        return t

    w = wd.Watchdog(runner, run_id=kw.pop("run_id", "test1"), timer_factory=factory,
                    now_fn=clock or FakeClock(), sleep_fn=lambda _s: None, **kw)
    w._test_timers = timers
    return w


def cleanup_artifacts(run_id="test1"):
    for p in LAB.glob(f"*{run_id}*"):
        if p.is_file():
            p.unlink()


class TestParseAndBudget(unittest.TestCase):
    def test_parse_usage(self):
        self.assertEqual(wd.parse_usage(usage_text(197.95, 0.0, 0)),
                         {"balance": 197.95, "rate_per_hour": 0.0, "assignments": 0})

    def test_compute_budget_math_and_rejections(self):
        b = wd.compute_budget(1.5, cap_units=0.75, margin_units=0.05, provisioning_min=0.0)
        self.assertEqual((b["allowed_total_min"], b["margin_min"], b["script_max_wall_min"]),
                         (30.0, 2.0, 26.0))
        with self.assertRaises(ValueError):
            wd.compute_budget(0.0)
        with self.assertRaises(ValueError):
            wd.compute_budget(100.0, cap_units=0.75)

    def test_parse_lean_exit(self):
        self.assertEqual(wd.parse_lean_exit("LEAN_EXIT_CODE 0"), 0)
        self.assertEqual(wd.parse_lean_exit("LEAN_EXIT_CODE 2"), 2)
        self.assertIsNone(wd.parse_lean_exit("sem marcador"))

    def test_wrapper_propagates_failure(self):
        w = wd.build_gpu_wrapper("r1", 23.0, 1.5, drive_mode=False)
        self.assertIn("raise SystemExit(e.code)", w)
        self.assertIn("raise", w.split("except Exception:")[1])

    def test_subprocess_timeout_returns_124(self):
        orig = wd.subprocess.run

        def boom(*a, **k):
            raise wd.subprocess.TimeoutExpired(cmd="x", timeout=5)
        wd.subprocess.run = boom
        try:
            rc, _out, err = wd.SubprocessRunner()(["x"], timeout=5)
        finally:
            wd.subprocess.run = orig
        self.assertEqual(rc, 124)
        self.assertIn("timeout", err)


class TestCpuPreflight(unittest.TestCase):
    def setUp(self):
        cleanup_artifacts()

    def tearDown(self):
        cleanup_artifacts()

    def test_happy_proof_verified_and_timer_before_new(self):
        runner = FakeRunner([(197.95, 0.0, 0), (197.95, 0.0, 1),
                             (197.95, 0.0, 0), (197.95, 0.0, 0)])
        w = make_watchdog(runner)
        w.cpu_preflight()
        self.assertEqual(w.report["cpu_cost_delta"], 0.0)
        self.assertEqual(w.report["cpu_proof"]["mount"], "ok")
        self.assertTrue(w.report["cpu_proof"]["hashes_ok"])
        events = runner.events
        arm_idx = next(i for i, e in enumerate(events) if e[0] == "ARM")
        new_idx = next(i for i, e in enumerate(events)
                       if e[0] == "CMD" and " new " in " " + e[1])
        self.assertLess(arm_idx, new_idx)  # timer armado ANTES do assign
        self.assertTrue(all(t.cancelled for t in w._test_timers))
        self.assertTrue(all(t is not None for t in runner.timeouts))
        self.assertTrue(runner.called("stop", w.cpu_session))

    def test_cpu_charged_aborts_before_upload(self):
        runner = FakeRunner([(197.95, 0.0, 0), (197.95, 2.0, 1), (197.95, 0.0, 0)])
        w = make_watchdog(runner)
        with self.assertRaises(RuntimeError):
            w.cpu_preflight()
        self.assertEqual(runner.called("upload"), [])
        self.assertTrue(runner.called("stop", w.cpu_session))

    def test_upload_rc_failure_aborts(self):
        runner = FakeRunner([(197.95, 0.0, 0), (197.95, 0.0, 1), (197.95, 0.0, 0)],
                            fail_tokens=("upload",))
        w = make_watchdog(runner)
        with self.assertRaises(RuntimeError):
            w.cpu_preflight()

    def test_exec_rc_failure_aborts(self):
        runner = FakeRunner([(197.95, 0.0, 0), (197.95, 0.0, 1), (197.95, 0.0, 0)],
                            fail_tokens=("exec",))
        w = make_watchdog(runner)
        with self.assertRaises(RuntimeError):
            w.cpu_preflight()

    def test_tampered_marker_aborts(self):
        runner = FakeRunner([(197.95, 0.0, 0), (197.95, 0.0, 1), (197.95, 0.0, 0)],
                            tamper_marker=True)
        w = make_watchdog(runner)
        with self.assertRaises(RuntimeError):
            w.cpu_preflight()

    def test_drive_mode_requires_mount_ok_skip_mode_records_failure(self):
        runner = FakeRunner([(197.95, 0.0, 0), (197.95, 0.0, 1), (197.95, 0.0, 0)],
                            proof_mount="failed: interactive auth required")
        w = make_watchdog(runner, drive_mode=True)
        with self.assertRaises(RuntimeError):
            w.cpu_preflight()
        cleanup_artifacts()
        runner2 = FakeRunner([(197.95, 0.0, 0), (197.95, 0.0, 1),
                              (197.95, 0.0, 0), (197.95, 0.0, 0)],
                             proof_mount="failed: interactive auth required")
        w2 = make_watchdog(runner2, drive_mode=False)
        w2.cpu_preflight()  # modo skip-digit: falha de mount registrada, não fatal
        self.assertIn("failed", w2.report["cpu_proof"]["mount"])

    def test_unconfirmed_release_raises(self):
        runner = FakeRunner([(197.95, 0.0, 0), (197.95, 0.0, 1),
                             (197.95, 0.0, 1), (197.95, 0.0, 1)])
        w = make_watchdog(runner, stop_attempts=2)
        with self.assertRaises(RuntimeError):
            w.cpu_preflight()
        self.assertTrue(w.report[f"release_unconfirmed_{w.cpu_session}"])

    def test_active_assignments_refused(self):
        runner = FakeRunner([(197.95, 0.0, 1)])
        w = make_watchdog(runner)
        with self.assertRaises(RuntimeError):
            w.cpu_preflight()
        self.assertEqual(runner.called("new"), [])


class TestGpuG1(unittest.TestCase):
    def setUp(self):
        cleanup_artifacts()

    def tearDown(self):
        cleanup_artifacts()

    def test_happy_timer_order_downloads_before_cancel(self):
        clock = FakeClock()
        runner = FakeRunner([(197.95, 0.0, 0), (197.95, 1.5, 1),
                             (197.95, 0.0, 0), (197.40, 0.0, 0)],
                            clock=clock, advance_on={"new": 120, "upload": 20})
        w = make_watchdog(runner, clock)
        w.gpu_g1()
        # Provisão 240s; timer duro armado aos 2min (após ler a taxa) com
        # 1560s restantes até t0+28min — dispara no prazo, não no exec.
        self.assertEqual([round(t.delay, 1) for t in w._test_timers], [240.0, 1560.0])
        self.assertEqual(w.report["gpu_budget_at_exec"]["remaining_min_at_exec"], 25.0)
        self.assertEqual(w.report["gpu_budget_at_exec"]["script_max_wall_min"], 23.0)
        events = runner.events
        dl_idx = max(i for i, e in enumerate(events) if e[0] == "CMD" and "download" in e[1])
        cancel_idx = max(i for i, e in enumerate(events) if e[0] == "CANCEL")
        self.assertLess(dl_idx, cancel_idx)  # cancel só depois dos downloads
        self.assertFalse(w.report["gpu_exec_failed"])
        self.assertEqual(w.report["gpu_cost_delta"], 0.55)
        self.assertTrue(w.report["within_cap"] and w.report["gpu_release_confirmed"])

    def test_unknown_rate_stops_before_uploads(self):
        runner = FakeRunner([(197.95, 0.0, 0), (197.95, 0.0, 1), (197.95, 0.0, 0)])
        w = make_watchdog(runner)
        with self.assertRaises(ValueError):
            w.gpu_g1()
        self.assertEqual(runner.called("upload"), [])
        self.assertTrue(runner.called("stop", w.gpu_session))

    def test_missing_exit_marker_marks_failure_but_completes_flow(self):
        runner = FakeRunner([(197.95, 0.0, 0), (197.95, 1.5, 1),
                             (197.95, 0.0, 0), (197.40, 0.0, 0)], exec_out="sem marcador")
        w = make_watchdog(runner)
        w.gpu_g1()
        self.assertTrue(w.report["gpu_exec_failed"])
        self.assertIsNone(w.report["gpu_exec_exit"])
        self.assertTrue(runner.called("download"))

    def test_nonzero_lean_exit_marks_failure(self):
        runner = FakeRunner([(197.95, 0.0, 0), (197.95, 1.5, 1),
                             (197.95, 0.0, 0), (197.40, 0.0, 0)], exec_out="LEAN_EXIT_CODE 1")
        w = make_watchdog(runner)
        w.gpu_g1()
        self.assertTrue(w.report["gpu_exec_failed"])
        self.assertEqual(w.report["gpu_exec_exit"], 1)

    def test_unconfirmed_release_is_flagged_not_hidden(self):
        runner = FakeRunner([(197.95, 0.0, 0), (197.95, 1.5, 1),
                             (197.95, 0.0, 1), (197.95, 0.0, 1), (197.40, 0.0, 1)])
        w = make_watchdog(runner, stop_attempts=2)
        w.gpu_g1()
        self.assertFalse(w.report["gpu_release_confirmed"])
        self.assertTrue(w.report[f"release_unconfirmed_{w.gpu_session}"])

    def test_cap_breach_reported(self):
        runner = FakeRunner([(197.95, 0.0, 0), (197.95, 1.5, 1),
                             (197.95, 0.0, 0), (197.0, 0.0, 0)])
        w = make_watchdog(runner)
        w.gpu_g1()
        self.assertFalse(w.report["within_cap"])
        self.assertTrue(w.report["cap_breach"])


class TestDryRunMain(unittest.TestCase):
    def test_dry_run_all_and_drive_mode(self):
        for extra in ([], ["--drive-mode"]):
            buf = io.StringIO()
            with redirect_stdout(buf):
                rc = wd.main(["--dry-run", "--phase", "all", "--run-id", "dry1",
                              "--fake-rate", "1.5"] + extra)
            self.assertEqual(rc, 0)
            self.assertIn('"within_cap": true', buf.getvalue())


if __name__ == "__main__":
    unittest.main(verbosity=2)
