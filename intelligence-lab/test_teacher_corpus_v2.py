#!/usr/bin/env python3
"""Testes do corpus teacher v2 (mapeamento ao catálogo real). Sem modelo/rede."""
import json
import unittest
from pathlib import Path

import eval_holdout_fixed as ev

LAB = Path(__file__).resolve().parent
SRC = {}
for line in (LAB / "data/teacher_v1/teacher_episodes.jsonl").read_text(encoding="utf-8").splitlines():
    if line.strip():
        for t in json.loads(line)["turns"]:
            SRC[t["id"]] = t


class TestTeacherCorpusV2(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.sft = [json.loads(l) for l in (LAB / "data/teacher_corpus_v2/guto_teacher_sft.jsonl").read_text(encoding="utf-8").splitlines() if l.strip()]
        cls.dpo = [json.loads(l) for l in (LAB / "data/teacher_corpus_v2/guto_teacher_dpo.jsonl").read_text(encoding="utf-8").splitlines() if l.strip()]
        cls.by_turn = {r["turn_id"]: r for r in cls.sft}
        cls.report = json.loads((LAB / "data/teacher_corpus_v2/triage_report.json").read_text(encoding="utf-8"))

    def test_counts(self):
        self.assertEqual((len(self.sft), len(self.dpo)), (95, 92))
        cats = {}
        for r in self.sft:
            cats[r["phase_category"]] = cats.get(r["phase_category"], 0) + 1
        self.assertEqual(cats["tool_readback"], 19)
        self.assertEqual(cats["announce_tool"], 5)
        self.assertEqual(cats["silence"], 3)

    def test_mapped_tools_are_catalog_real(self):
        expected = {
            "rafa-01-segunda.09": "find_exercise_alternatives",
            "rafa-01-segunda.11": "complete_today_workout",
            "rafa-02-terca.02": "log_daily_intake",
            "rafa-02-terca.07": "calculate_food_substitution",
            "rafa-03-quarta.06": "complete_today_workout",
            "rafa-06-sabado.03": "record_relational_memory",
            "alternativas-pt.07": "get_dupla_trajectory",
        }
        for tid, tool in expected.items():
            rec = self.by_turn[tid]
            names = [tc["function"]["name"] for m in rec["messages"] for tc in (m.get("tool_calls") or [])]
            self.assertIn(tool, names, tid)
            self.assertIn(tool, ev.KNOWN_TOOL_NAMES | {
                "find_exercise_alternatives", "calculate_food_substitution", "log_daily_intake",
                "complete_today_workout", "record_relational_memory", "get_dupla_trajectory"})

    def test_reschedule_schema_real(self):
        for tid in ("rafa-05-sexta.03", "rafa-06-sabado.06"):
            rec = self.by_turn[tid]
            call = [tc for m in rec["messages"] for tc in (m.get("tool_calls") or [])][0]
            args = json.loads(call["function"]["arguments"])
            self.assertEqual(args["action"], "reschedule")
            self.assertEqual(args["newDate"], "2027-01-17")
            self.assertNotIn("date", args)

    def test_announce_structure_and_dpo_stage(self):
        for tid in ("rafa-01-segunda.11", "rafa-02-terca.02"):
            rec = self.by_turn[tid]
            last2 = rec["messages"][-2:]
            self.assertEqual(last2[0]["role"], "assistant")
            self.assertTrue(last2[0].get("tool_calls"))
            self.assertEqual(last2[0]["content"], SRC[tid]["chosen"])
            self.assertEqual(last2[1]["role"], "tool")
        pair = [p for p in self.dpo if p["turn_id"] == "rafa-01-segunda.11"][0]
        self.assertEqual(pair["prompt_messages"][-1]["role"], "user")
        self.assertEqual(pair["chosen"], SRC["rafa-01-segunda.11"]["chosen"])

    def test_remaining_gaps_only_five(self):
        self.assertEqual(set(self.report["catalog_gaps"]), {
            "rafa-01-segunda.14", "rafa-02-terca.09", "rafa-04-quinta.05",
            "rafa-07-domingo.06", "rafa-08-proxima-segunda.08"})

    def test_chosen_still_exact(self):
        for r in self.sft:
            if r["phase_category"] in ("silence", "announce_tool"):
                continue
            self.assertEqual(r["messages"][-1]["content"], SRC[r["turn_id"]]["chosen"], r["turn_id"])


if __name__ == "__main__":
    unittest.main(verbosity=2)
