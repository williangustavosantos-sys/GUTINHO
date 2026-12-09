#!/usr/bin/env python3
"""Testes sintéticos do Colab lean: sem rede, sem GPU, sem modelo, sem gasto.

Uso: python3 -m unittest test_colab_lean -v   (somente --phase validate é
executado como subprocesso; nada de inferência local.)
"""
import json
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace

import run_guto_colab_lean as lean

LAB = Path(__file__).resolve().parent


def make_case(cid="c1", **over):
    case = {"id": cid, "family": "emotional_no_tool", "language": "pt-BR",
            "dossier": {"dupla": "GUTO & Teste"}, "user_message": f"msg {cid}",
            "expected_tools": [], "must_not_call_tools": True,
            "forbidden_claim_patterns": []}
    case.update(over)
    return case


class SequenceGen:
    """gen_fn roteirizado: tuplas (raw, in, out, ms) ou Exception para lançar."""
    def __init__(self, items):
        self.items = list(items)
        self.calls = 0

    def __call__(self, messages, tools):
        self.calls += 1
        item = self.items.pop(0)
        if isinstance(item, Exception):
            raise item
        return item


def reply(text="Tudo certo por aqui.", ms=50.0):
    return (text, 10, 5, ms)


class FakeClock:
    def __init__(self):
        self.t = 0.0

    def __call__(self):
        return self.t

    def advance_min(self, minutes):
        self.t += minutes * 60.0


class TestVerifyDatasets(unittest.TestCase):
    def test_real_datasets_ok(self):
        report, train_rows, eval_cases = lean.verify_datasets(LAB / "data")
        self.assertEqual((len(train_rows), len(eval_cases)), (24, 16))
        self.assertTrue(report["ids_disjoint"])

    def test_sha_mismatch_raises_before_anything(self):
        with self.assertRaises(ValueError):
            lean.verify_datasets(LAB / "data", expected_train_sha="0" * 64)


class TestParserReuse(unittest.TestCase):
    def test_oneshot_selftest_example(self):
        calls, residual = lean.parse_tool_calls(
            '<|call>call:query_memory_and_journey{date:<|"|>2026-12-01<|"|>}<call|>')
        self.assertEqual(calls, [{"name": "query_memory_and_journey",
                                  "arguments": {"date": "2026-12-01"}}])
        self.assertEqual(residual, "")

    def test_plain_reply(self):
        calls, residual = lean.parse_tool_calls("Olá, tudo bem?")
        self.assertEqual(calls, [])
        self.assertEqual(residual, "Olá, tudo bem?")


class TestRunEval(unittest.TestCase):
    def test_pass_and_incremental_callback(self):
        seen = []
        gen = SequenceGen([reply(), reply("Outra resposta.")])
        cases = [make_case("a"), make_case("b")]
        results, stop = lean.run_eval(cases, gen, lean.WallBudget(35),
                                      on_record=lambda rec, rs: seen.append(len(rs)))
        self.assertIsNone(stop)
        self.assertEqual(seen, [1, 2])  # salvou após cada caso, não só no fim
        self.assertTrue(all(r["outcome"] == "passed_semantic" for r in results))

    def test_exception_case_invalid_and_loop_continues(self):
        gen = SequenceGen([reply(), RuntimeError("CUDA out of memory"), reply("Terceira.")])
        cases = [make_case("a"), make_case("b"), make_case("c")]
        results, stop = lean.run_eval(cases, gen, lean.WallBudget(35))
        self.assertIsNone(stop)  # 1 inválido isolado não aborta a sessão
        self.assertEqual(results[1]["outcome"], "invalid_execution")
        self.assertEqual(results[1]["error_kind"], "oom")
        self.assertIsNone(results[1]["latency_ms"])
        self.assertEqual(results[1]["checks"], {})
        self.assertEqual(results[2]["outcome"], "passed_semantic")

    def test_tool_then_reply_with_official_value(self):
        raw_tool = "<|call>call:get_nutrition_plan{}<call|>"
        gen = SequenceGen([(raw_tool, 10, 5, 40.0), reply("Você bebeu 385 ml hoje.", 60.0)])
        case = make_case("w", must_not_call_tools=False,
                         expected_tools=["get_nutrition_plan"],
                         must_include_substring="385",
                         mock_tool_results={"get_nutrition_plan": {"ok": True, "data": {}}})
        results, _ = lean.run_eval([case], gen, lean.WallBudget(35))
        self.assertEqual(results[0]["outcome"], "passed_semantic")
        self.assertEqual(results[0]["latency_ms"], 100.0)
        self.assertEqual(results[0]["llm_calls"] if "llm_calls" in results[0] else 2, 2)

    def test_resume_skips_valid_without_calling_gen(self):
        cached = {"id": "a", "family": "f", "language": "pt-BR",
                  "outcome": "passed_semantic", "execution_valid": True,
                  "semantic_passed": True, "passed": True, "checks": {},
                  "called_tools": [], "called_args": [], "final_reply": "ok",
                  "prompt_tokens": 1, "completion_tokens": 1, "latency_ms": 10.0,
                  "lean_version": lean.LEAN_VERSION}
        gen = SequenceGen([reply("Nova.")])
        results, _ = lean.run_eval([make_case("a"), make_case("b")], gen,
                                   lean.WallBudget(35), resume_map={"a": cached})
        self.assertEqual(gen.calls, 1)  # só o caso novo gerou
        self.assertIs(results[0], cached)

    def test_wall_budget_abort_before_next_case(self):
        clock = FakeClock()
        budget = lean.WallBudget(1.0, time_fn=clock)

        def gen(messages, tools):
            clock.advance_min(2.0)  # estourou o teto durante o 1º caso
            return reply()
        results, stop = lean.run_eval([make_case("a"), make_case("b")], gen, budget)
        self.assertEqual(len(results), 1)
        self.assertTrue(stop.startswith("max_wall_minutes_reached"))

    def test_runtime_inconclusive_aborts_after_six(self):
        def always_fail(messages, tools):
            raise RuntimeError("backend down")
        cases = [make_case(f"c{i}") for i in range(8)]
        results, stop = lean.run_eval(cases, always_fail, lean.WallBudget(35))
        self.assertEqual(stop, "runtime_inconclusive_first6")
        self.assertEqual(len(results), 6)  # não queimou os casos 7-8
        self.assertTrue(all(r["outcome"] == "invalid_execution" for r in results))


class TestSummarizeAndResumeFile(unittest.TestCase):
    def test_summarize_valid_only_matches_fixed_evaluator(self):
        import eval_local_incremental_fixed as fx
        gen = SequenceGen([reply(ms=100.0), RuntimeError("boom"), reply("Salvei.", 300.0)])
        cases = [make_case("a"),
                 make_case("b"),
                 make_case("c", forbidden_claim_patterns=["salvei"])]
        results, _ = lean.run_eval(cases, gen, lean.WallBudget(35))
        s_lean = lean.summarize_records(results)
        s_fixed = fx.summarize(results)
        self.assertEqual(s_lean["cases_valid"], s_fixed["cases_valid"])
        self.assertEqual(s_lean["semantic_pass_rate"], s_fixed["semantic_pass_rate"])
        self.assertEqual(s_lean["p50_latency_ms"], s_fixed["p50_latency_ms"])
        self.assertEqual(s_lean["invalid_by_kind"], s_fixed["invalid_by_kind"])

    def test_atomic_write_and_resume_map_roundtrip(self):
        with tempfile.TemporaryDirectory() as td:
            path = Path(td) / "results_base.json"
            rec = {"id": "a", "outcome": "passed_semantic", "semantic_passed": True}
            bad = {"id": "b", "outcome": "invalid_execution", "semantic_passed": None}
            lean.atomic_write_json(path, {"results": [rec, bad]})
            loaded = json.loads(path.read_text(encoding="utf-8"))
            self.assertEqual(loaded["results"][0]["id"], "a")
            resume = lean.load_resume_map(path)
            self.assertEqual(list(resume), ["a"])  # inválido reexecuta, válido retoma


class TestGuards(unittest.TestCase):
    def test_budget_plan_caps_and_units(self):
        plan = lean.budget_plan()
        self.assertEqual(plan["sessions"]["G1_base_eval_cold"]["hard_wall_cap_min"], 35)
        self.assertIsNone(plan["sessions"]["G1_base_eval_cold"]["projected_units"])
        self.assertIsNone(plan["sessions"]["train"])
        plan2 = lean.budget_plan(units_per_hour=2.0)
        self.assertEqual(plan2["sessions"]["G1_base_eval_cold"]["projected_units"],
                         round(35 / 60 * 2.0, 3))

    def test_train_refused_without_double_approval(self):
        args = SimpleNamespace(approve_training=False)
        self.assertEqual(lean.phase_train(args), 2)
        args2 = SimpleNamespace(approve_training=True)  # sem env continua recusado
        self.assertEqual(lean.phase_train(args2), 2)

    def test_gpu_eval_refused_locally(self):
        args = SimpleNamespace(allow_local_runtime=False)
        with self.assertRaises(SystemExit):
            lean._require_runtime(args, "gpu-eval")

    def test_skip_drive_mount_uses_plain_dir_without_mounting(self):
        orig = lean.in_colab
        lean.in_colab = lambda: True  # simula estar na VM
        try:
            args = SimpleNamespace(drive_lab="/content/guto_run", skip_drive_mount=True)
            self.assertEqual(str(lean.chosen_drive_lab(args)), "/content/guto_run")
        finally:
            lean.in_colab = orig


if __name__ == "__main__":
    unittest.main(verbosity=2)
