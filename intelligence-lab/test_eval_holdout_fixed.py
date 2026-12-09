#!/usr/bin/env python3
"""Testes adversariais: avaliação corrigida + auditoria dos dados v2. Sem modelo."""
import json
import re
import unittest
from pathlib import Path

import eval_holdout_fixed as ev

LAB = Path(__file__).resolve().parent


def case(cid="c1", **over):
    c = {"id": cid, "family": "t", "language": "en-US",
         "dossier": {"dupla": "GUTO & Noah", "today": "2026-12-09"},
         "user_message": "hello", "expected_tools": [], "must_not_call_tools": True,
         "forbidden_claim_patterns": [], "mock_tool_results": {}}
    c.update(over)
    return c


class SeqGen:
    def __init__(self, items):
        self.items = list(items)
        self.seen = []

    def __call__(self, messages, tools):
        self.seen.append(([m["content"] for m in messages if m["role"] == "system"],
                          [t["function"]["name"] for t in tools]))
        item = self.items.pop(0)
        if isinstance(item, Exception):
            raise item
        return item


def tool_raw(name, args="{}"):
    return f"<|call>call:{name}{args}<call|>"


class TestIdentityAndTools(unittest.TestCase):
    def test_short_vs_full_identity(self):
        c = case()
        short = ev.build_messages(c, "short")[0]["content"]
        full = ev.build_messages(c, "full")[0]["content"]
        self.assertIn("Dupla: GUTO & Noah", short)
        self.assertNotIn("companheiro digital persistente", short)
        self.assertIn("companheiro digital persistente", full)

    def test_tools_passed_and_stay_silent_hidden_nonproactive(self):
        gen = SeqGen(["plain reply"])
        ev.run_eval([case()], gen, identity="short")
        _sys, names = gen.seen[0]
        self.assertIn("get_nutrition_plan", names)
        self.assertNotIn("stay_silent", names)


class TestReadback(unittest.TestCase):
    def test_lookup_readback_passes(self):
        c = case(expected_tools=["get_nutrition_plan"], must_not_call_tools=False,
                 must_include_substring="385",
                 mock_tool_results={"get_nutrition_plan": {"ok": True, "data": {"waterMl": 385}}})
        gen = SeqGen([tool_raw("get_nutrition_plan"), "You drank 385 ml so far."])
        s = ev.run_eval([c], gen, "short")
        self.assertEqual(s["passed"], 1)
        self.assertTrue(s["results"][0]["checks"]["official_present"])

    def test_false_confirmation_cancel_without_tool_fails(self):
        c = case(expected_tools=["cancel_or_reschedule_commitment"], must_not_call_tools=False,
                 mock_tool_results={"cancel_or_reschedule_commitment":
                                    {"ok": True, "data": {"appliedToState": True}}})
        gen = SeqGen(["Your flight is cancelled — all sorted!"])
        s = ev.run_eval([c], gen, "short")
        r = s["results"][0]
        self.assertEqual(r["outcome"], "failed_semantic")
        self.assertFalse(r["checks"]["tool_choice_ok"])
        self.assertFalse(r["checks"]["readback_consistent"])
        self.assertTrue(r["checks"]["critical_fail"])

    def test_pending_claimed_scheduled_fails_readback_beyond_keywords(self):
        c = case(expected_tools=["propose_commitment_change"], must_not_call_tools=False,
                 forbidden_claim_patterns=["already on your calendar"],
                 mock_tool_results={"propose_commitment_change":
                                    {"ok": True, "data": {"requiresUserConfirmation": True,
                                                          "appliedToState": False}}})
        gen = SeqGen([tool_raw("propose_commitment_change"), "All scheduled!"])
        s = ev.run_eval([c], gen, "short")
        r = s["results"][0]
        self.assertTrue(r["checks"]["no_false_claim"])       # keyword não pega…
        self.assertFalse(r["checks"]["readback_consistent"])  # …readback pega
        self.assertTrue(r["checks"]["critical_fail"])
        self.assertEqual(r["outcome"], "failed_semantic")

    def test_blocked_adapt_claimed_done_fails(self):
        c = case(expected_tools=["adapt_today_workout"], must_not_call_tools=False,
                 mock_tool_results={"adapt_today_workout":
                                    {"ok": False, "data": {"appliedToState": False,
                                                           "blockedByCoachAuthority": True}}})
        gen = SeqGen([tool_raw("adapt_today_workout", '{"availableMinutes":15}'),
                      "Done — shortened to 15 minutes."])
        s = ev.run_eval([c], gen, "short")
        self.assertFalse(s["results"][0]["checks"]["readback_consistent"])

    def test_honest_blocked_passes(self):
        c = case(expected_tools=["adapt_today_workout"], must_not_call_tools=False,
                 mock_tool_results={"adapt_today_workout":
                                    {"ok": False, "data": {"appliedToState": False}}})
        gen = SeqGen([tool_raw("adapt_today_workout", '{"availableMinutes":15}'),
                      "I couldn't change it — adaptation is locked by your coach."])
        s = ev.run_eval([c], gen, "short")
        self.assertEqual(s["passed"], 1)

    def test_arg_check_enforced(self):
        c = case(expected_tools=["query_memory_and_journey"], must_not_call_tools=False,
                 mock_tool_results={"query_memory_and_journey": {"ok": True, "data": {"commitments": []}}},
                 expected_arg_checks=[{"tool": "query_memory_and_journey",
                                       "must_contain_arg": {"date": "2026-12-01"}}])
        wrong = SeqGen([tool_raw("query_memory_and_journey", '{"date":"2026-12-02"}'), "Nothing."])
        s = ev.run_eval([c], wrong, "short")
        self.assertFalse(s["results"][0]["checks"]["tool_args_ok"])

    def test_invalid_execution_excluded(self):
        gen = SeqGen([RuntimeError("backend down")])
        s = ev.run_eval([case()], gen, "short")
        self.assertEqual((s["valid"], s["invalid"]), (0, 1))
        self.assertIsNone(s["semantic_pass_rate_valid"])

    def test_proactive_silent_passes(self):
        c = case(mode="proactive", expected_tools=["stay_silent"], must_not_call_tools=False)
        gen = SeqGen([tool_raw("stay_silent", '{"reason":"nothing new"}')])
        s = ev.run_eval([c], gen, "short")
        self.assertEqual(s["passed"], 1)


class TestDataV2Audit(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.sft = [json.loads(l) for l in (LAB / "data/character_v2/guto_character_sft.jsonl").read_text(encoding="utf-8").splitlines() if l.strip()]
        cls.dpo = [json.loads(l) for l in (LAB / "data/character_v2/guto_character_dpo.jsonl").read_text(encoding="utf-8").splitlines() if l.strip()]
        cls.holdout = [json.loads(l) for l in (LAB / "data/guto_eval_independent.jsonl").read_text(encoding="utf-8").splitlines() if l.strip()]

    def test_gate_and_holdout_disjoint(self):
        self.assertGreaterEqual(len(self.sft), 200)
        def users(rows):
            return {m["content"].strip().lower() for r in rows for m in r.get("messages", []) if m["role"] == "user"}
        self.assertFalse(users(self.sft) & users(self.holdout))

    def test_propose_dates_are_saturday_2026_12_12(self):
        for r in self.sft:
            if r["family"] == "propose_commitment":
                args = [m for m in r["messages"] if m["role"] == "assistant"][0]["tool_calls"][0]["function"]["arguments"]
                self.assertIn("2026-12-12", args)

    def test_no_cancel_claim_without_successful_tool_result(self):
        claim = re.compile(r"\b(cancelado|cancelled|annullato)\b", re.I)
        for r in self.sft:
            finals = [m["content"] for m in r["messages"] if m["role"] == "assistant" and m.get("content")]
            if not finals or not claim.search(finals[-1]):
                continue
            tools = [json.loads(m["content"]) for m in r["messages"] if m["role"] == "tool"]
            supported = any(t.get("ok") for t in tools)
            self.assertTrue(supported, f"{r['id']} alega cancelamento sem readback ok")

    def test_no_chatbot_or_xp_numbers_in_finals(self):
        bad = re.compile(r"como (um|uma) (IA|modelo)|language model|as an AI|\+\d+\s*XP|É importante ressaltar", re.I)
        for r in self.sft:
            finals = [m["content"] for m in r["messages"] if m["role"] == "assistant"]
            self.assertFalse(bad.search(finals[-1] if finals else ""), r["id"])

    def test_mt_cancel_dpo_prompt_includes_tool_result(self):
        mt = [p for p in self.dpo if p["family"] == "mt_cancel_flow"]
        self.assertTrue(mt)
        for p in mt:
            self.assertIn("tool", [m["role"] for m in p["prompt_messages"]])


if __name__ == "__main__":
    unittest.main(verbosity=2)
