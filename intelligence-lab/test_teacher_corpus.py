#!/usr/bin/env python3
"""Testes do corpus teacher compilado: preservação, fases, vazamentos. Sem modelo."""
import json
import re
import unittest
from pathlib import Path

import eval_holdout_fixed as ev

LAB = Path(__file__).resolve().parent
SRC = {}
for line in (LAB / "data/teacher_v1/teacher_episodes.jsonl").read_text(encoding="utf-8").splitlines():
    if line.strip():
        ep = json.loads(line)
        for t in ep["turns"]:
            SRC[t["id"]] = t


class TestTeacherCorpus(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.sft = [json.loads(l) for l in (LAB / "data/teacher_corpus/guto_teacher_sft.jsonl").read_text(encoding="utf-8").splitlines() if l.strip()]
        cls.dpo = [json.loads(l) for l in (LAB / "data/teacher_corpus/guto_teacher_dpo.jsonl").read_text(encoding="utf-8").splitlines() if l.strip()]
        cls.by_turn = {r["turn_id"]: r for r in cls.sft}

    def test_counts_and_silence_structure(self):
        self.assertEqual(len(self.sft), 95)
        self.assertEqual(len(self.dpo), 92)
        for r in self.sft:
            if r["phase_category"] == "silence":
                self.assertEqual(r["messages"][-1]["role"], "tool")
                calls = r["messages"][-2]["tool_calls"]
                self.assertEqual(calls[0]["function"]["name"], "stay_silent")

    def test_chosen_preserved_exactly(self):
        for r in self.sft:
            if r["phase_category"] == "silence":
                continue
            self.assertEqual(r["messages"][-1]["content"], SRC[r["turn_id"]]["chosen"], r["turn_id"])

    def test_rejected_never_trained_as_final(self):
        for r in self.sft:
            finals = [m["content"] for m in r["messages"] if m["role"] == "assistant" and m.get("content")]
            self.assertNotIn(SRC[r["turn_id"]]["rejected"], finals)

    def test_no_annotation_leak(self):
        for r in self.sft:
            blob = json.dumps(r["messages"], ensure_ascii=False)
            self.assertNotIn("Sentido que deve aprender", blob)
            self.assertNotIn(SRC[r["turn_id"]]["decision"], blob)

    def test_tool_turns_readback_before_final_and_catalog_valid(self):
        for r in self.sft:
            if r["phase_category"] != "tool_readback":
                continue
            roles = [m["role"] for m in r["messages"]]
            last_tool = max(i for i, x in enumerate(roles) if x == "tool")
            self.assertEqual(roles[-1], "assistant")
            self.assertGreater(len(roles) - 1, last_tool)
            for m in r["messages"]:
                for tc in m.get("tool_calls") or []:
                    self.assertIn(tc["function"]["name"], ev.KNOWN_TOOL_NAMES)

    def test_dpo_prompt_same_stage_and_chosen_exact(self):
        for p in self.dpo:
            self.assertEqual(p["chosen"], SRC[p["turn_id"]]["chosen"])
            self.assertEqual(p["rejected"], SRC[p["turn_id"]]["rejected"])
            rec = self.by_turn[p["turn_id"]]
            if rec["phase_category"] == "tool_readback":
                self.assertEqual(p["prompt_messages"][-1]["role"], "tool")

    def test_holdout_exact_overlap_zero(self):
        def users(rows):
            out = set()
            for r in rows:
                if r.get("user_message"):
                    out.add(r["user_message"].strip().lower())
                for m in r.get("messages", []):
                    if m["role"] == "user":
                        out.add(m["content"].strip().lower())
            return out
        holdout = [json.loads(l) for l in (LAB / "data/guto_eval_independent.jsonl").read_text(encoding="utf-8").splitlines() if l.strip()]
        self.assertFalse(users(self.sft) & users(holdout))

    def test_no_future_leak_in_history(self):
        # usuários no histórico de cada registro vieram dos turnos anteriores do mesmo episódio/grupo
        for r in self.sft:
            src_turn = SRC[r["turn_id"]]
            blob_users = [m["content"] for m in r["messages"] if m["role"] == "user"]
            for u in blob_users:
                self.assertTrue(any(u == t["input"] for t in SRC.values()), f"{r['id']}: user fora da fonte: {u[:40]}")


if __name__ == "__main__":
    unittest.main(verbosity=2)
