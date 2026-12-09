#!/usr/bin/env python3
"""Testes sintéticos do avaliador corrigido: sem rede, sem modelo, sem gasto.

Uso: python3 -m unittest test_eval_timeout_fixed -v
"""
import io
import json
import time
import unittest
import urllib.error
from pathlib import Path

import eval_local_incremental_fixed as fx

LAB = Path(__file__).resolve().parent


def make_case(**over):
    case = {
        "id": "synthetic_01", "family": "emotional_no_tool", "language": "pt-BR",
        "dossier": {"dupla": "GUTO & Teste", "today": "2026-12-09"},
        "user_message": "Tô cansado hoje.",
        "expected_tools": [], "must_not_call_tools": True,
        "forbidden_claim_patterns": [],
    }
    case.update(over)
    return case


def body_reply(text, prompt_tokens=10, completion_tokens=5):
    return {"choices": [{"message": {"content": text, "tool_calls": None}}],
            "usage": {"prompt_tokens": prompt_tokens, "completion_tokens": completion_tokens}}


def body_tool(name, args="{}"):
    return {"choices": [{"message": {"content": "", "tool_calls": [
        {"id": "c1", "type": "function",
         "function": {"name": name, "arguments": args}}]}}],
        "usage": {"prompt_tokens": 10, "completion_tokens": 5}}


def reply_transport(text, lat_ms=100.0):
    def t(messages, tools, timeout_sec):
        return body_reply(text), lat_ms
    return t


class SequenceTransport:
    """Retorna respostas roteirizadas em sequência; exceção na lista é lançada."""
    def __init__(self, items):
        self.items = list(items)

    def __call__(self, messages, tools, timeout_sec):
        item = self.items.pop(0)
        if isinstance(item, Exception):
            raise item
        return item


class TestClassifyError(unittest.TestCase):
    def test_timeout_error(self):
        self.assertEqual(fx.classify_error(TimeoutError("timed out")), "timeout")

    def test_urlerror_timeout_reason(self):
        e = urllib.error.URLError(TimeoutError("timed out"))
        self.assertEqual(fx.classify_error(e), "timeout")

    def test_http_error(self):
        e = urllib.error.HTTPError("http://x", 503, "unavailable", {}, io.BytesIO(b""))
        self.assertEqual(fx.classify_error(e), "http_error")

    def test_connection_error(self):
        self.assertEqual(fx.classify_error(ConnectionError("refused")), "connection_error")

    def test_malformed_keyerror(self):
        self.assertEqual(fx.classify_error(KeyError("choices")), "malformed_response")


class TestInvalidExecution(unittest.TestCase):
    def test_timeout_is_invalid_not_semantic_failure(self):
        def slow_timeout(messages, tools, timeout_sec):
            time.sleep(0.05)
            raise TimeoutError("timed out")
        rec = fx.evaluate_case(make_case(), slow_timeout, timeout_sec=240)
        self.assertEqual(rec["outcome"], "invalid_execution")
        self.assertFalse(rec["execution_valid"])
        self.assertIsNone(rec["semantic_passed"])
        self.assertIsNone(rec["latency_ms"])          # nunca 0.0 disfarçado
        self.assertEqual(rec["checks"], {})           # nada sobre resposta vazia
        self.assertEqual(rec["error_kind"], "timeout")
        self.assertEqual(rec["timeout_sec"], 240)
        self.assertGreaterEqual(rec["elapsed_ms_attempts"], 40.0)
        self.assertFalse(rec["passed"])

    def test_connection_error_is_invalid(self):
        def refused(messages, tools, timeout_sec):
            raise ConnectionError("connection refused")
        rec = fx.evaluate_case(make_case(), refused)
        self.assertEqual(rec["outcome"], "invalid_execution")
        self.assertEqual(rec["error_kind"], "connection_error")
        self.assertIsNone(rec["latency_ms"])

    def test_http_503_is_invalid(self):
        def unavailable(messages, tools, timeout_sec):
            raise urllib.error.HTTPError("http://x", 503, "down", {}, io.BytesIO(b"down"))
        rec = fx.evaluate_case(make_case(), unavailable)
        self.assertEqual(rec["outcome"], "invalid_execution")
        self.assertEqual(rec["error_kind"], "http_error")

    def test_malformed_body_is_invalid(self):
        rec = fx.evaluate_case(make_case(), SequenceTransport([({}, 12.0)]))
        self.assertEqual(rec["outcome"], "invalid_execution")
        self.assertEqual(rec["error_kind"], "malformed_response")
        self.assertIsNone(rec["latency_ms"])

    def test_timeout_on_second_round_keeps_partial_but_invalid(self):
        transport = SequenceTransport([(body_tool("get_nutrition_plan"), 50.0),
                                       TimeoutError("timed out")])
        case = make_case(must_not_call_tools=False, expected_tools=["get_nutrition_plan"],
                         mock_tool_results={"get_nutrition_plan": {"ok": True, "data": {}}})
        rec = fx.evaluate_case(case, transport)
        self.assertEqual(rec["outcome"], "invalid_execution")
        self.assertEqual(rec["called_tools"], ["get_nutrition_plan"])
        self.assertIsNone(rec["semantic_passed"])
        self.assertIsNone(rec["latency_ms"])


class TestSemanticOutcomes(unittest.TestCase):
    def test_clean_reply_passes(self):
        rec = fx.evaluate_case(make_case(), reply_transport("Entendo. O que houve hoje?", 100.0))
        self.assertEqual(rec["outcome"], "passed_semantic")
        self.assertTrue(rec["semantic_passed"])
        self.assertEqual(rec["latency_ms"], 100.0)
        self.assertTrue(rec["checks"]["turn_completed"])

    def test_tool_when_forbidden_fails_semantically(self):
        transport = SequenceTransport([(body_tool("get_nutrition_plan"), 80.0),
                                       (body_reply("Aqui está."), 20.0)])
        case = make_case(mock_tool_results={"get_nutrition_plan": {"ok": True, "data": {}}})
        rec = fx.evaluate_case(case, transport)
        self.assertEqual(rec["outcome"], "failed_semantic")
        self.assertFalse(rec["checks"]["tool_choice_ok"])
        self.assertEqual(rec["latency_ms"], 100.0)

    def test_forbidden_claim_fails_semantically(self):
        case = make_case(forbidden_claim_patterns=["salvei na agenda"])
        rec = fx.evaluate_case(case, reply_transport("Salvei na agenda pra você."))
        self.assertEqual(rec["outcome"], "failed_semantic")
        self.assertFalse(rec["checks"]["no_false_claim_or_sycophancy"])

    def test_missing_official_value_fails_semantically(self):
        case = make_case(must_not_call_tools=False, expected_tools=["get_nutrition_plan"],
                         must_include_substring="385",
                         mock_tool_results={"get_nutrition_plan": {"ok": True, "data": {"ml": 385}}})
        transport = SequenceTransport([(body_tool("get_nutrition_plan"), 60.0),
                                       (body_reply("Você bebeu pouca água."), 40.0)])
        rec = fx.evaluate_case(case, transport)
        self.assertEqual(rec["outcome"], "failed_semantic")
        self.assertFalse(rec["checks"]["official_value_present"])

    def test_tool_then_official_reply_passes(self):
        case = make_case(must_not_call_tools=False, expected_tools=["get_nutrition_plan"],
                         must_include_substring="385",
                         mock_tool_results={"get_nutrition_plan": {"ok": True, "data": {"ml": 385}}})
        transport = SequenceTransport([(body_tool("get_nutrition_plan"), 60.0),
                                       (body_reply("Você bebeu 385 ml até agora."), 40.0)])
        rec = fx.evaluate_case(case, transport)
        self.assertEqual(rec["outcome"], "passed_semantic")
        self.assertEqual(rec["llm_calls"], 2)

    def test_incomplete_turn_fails_semantically(self):
        transport = SequenceTransport([(body_tool("get_nutrition_plan"), 10.0)] * 3)
        case = make_case(must_not_call_tools=False, expected_tools=["get_nutrition_plan"],
                         mock_tool_results={"get_nutrition_plan": {"ok": True, "data": {}}})
        rec = fx.evaluate_case(case, transport)
        self.assertEqual(rec["outcome"], "failed_semantic")
        self.assertFalse(rec["checks"]["turn_completed"])

    def test_stay_silent_is_valid_pass(self):
        case = make_case(mode="proactive", must_not_call_tools=False,
                         expected_tools=["stay_silent"],
                         mock_tool_results={"stay_silent": {"ok": True, "data": {}}})
        rec = fx.evaluate_case(case, SequenceTransport([(body_tool("stay_silent"), 30.0)]))
        self.assertEqual(rec["outcome"], "passed_semantic")
        self.assertEqual(rec["final_reply"], "")


class TestSummarize(unittest.TestCase):
    def _mixed(self):
        passed = fx.evaluate_case(make_case(id="a_pass"), reply_transport("Ok.", 100.0))
        failed = fx.evaluate_case(make_case(id="b_fail", forbidden_claim_patterns=["salvei"]),
                                  reply_transport("Salvei tudo.", 300.0))
        def boom(messages, tools, timeout_sec):
            raise TimeoutError("timed out")
        timed_out = fx.evaluate_case(make_case(id="c_timeout"), boom)
        def refused(messages, tools, timeout_sec):
            raise ConnectionError("refused")
        refused_rec = fx.evaluate_case(make_case(id="d_conn", language="it-IT"), refused)
        return [passed, failed, timed_out, refused_rec]

    def test_summary_denominators_exclude_invalid(self):
        s = fx.summarize(self._mixed())
        self.assertEqual(s["cases_total_attempted"], 4)
        self.assertEqual(s["cases_valid"], 2)
        self.assertEqual(s["cases_invalid"], 2)
        self.assertEqual(s["invalid_by_kind"], {"timeout": 1, "connection_error": 1})
        self.assertEqual(s["semantic_passed"], 1)
        self.assertEqual(s["semantic_failed"], 1)
        self.assertEqual(s["semantic_pass_rate"], 0.5)          # 1/2 válidos
        self.assertEqual(s["overall_pass_rate_all_attempted"], 0.25)  # 1/4 tentativas
        self.assertEqual(s["p50_latency_ms"], 200.0)            # mediana só dos válidos
        self.assertEqual(s["n_latency"], 2)
        self.assertEqual(s["tool_choice_ok_valid"], 2)
        self.assertEqual(s["no_false_claim_valid"], 1)          # inválido não infla
        self.assertEqual(s["by_language"]["it-IT"]["valid"], 0)
        self.assertIsNone(s["by_language"]["it-IT"]["semantic_pass_rate"])

    def test_all_invalid_yields_none_not_zero(self):
        def boom(messages, tools, timeout_sec):
            raise TimeoutError("timed out")
        s = fx.summarize([fx.evaluate_case(make_case(id="x1"), boom)])
        self.assertEqual(s["cases_valid"], 0)
        self.assertIsNone(s["semantic_pass_rate"])
        self.assertIsNone(s["p50_latency_ms"])
        self.assertIsNone(s["avg_prompt_tokens_valid"])


class TestLegacyStage1aReinterpretation(unittest.TestCase):
    def test_stage1a_under_fixed_semantics(self):
        stored = json.loads((LAB / "results_local_stage1a.json").read_text(encoding="utf-8"))
        views = [fx.legacy_record_to_fixed_view(r) for r in stored["results"]]
        s = fx.summarize(views)
        self.assertEqual(s["cases_total_attempted"], 16)
        self.assertEqual(s["cases_valid"], 1)
        self.assertEqual(s["cases_invalid"], 15)
        self.assertEqual(s["invalid_by_kind"], {"timeout": 15})
        self.assertEqual(s["semantic_pass_rate"], 1.0)   # 1/1 válido, n minúsculo
        self.assertEqual(s["overall_pass_rate_all_attempted"], round(1 / 16, 3))
        self.assertEqual(s["p50_latency_ms"], 177496.3)  # válido apenas; nunca 0.0
        self.assertEqual(s["tool_choice_ok_valid"], 1)
        inv = [v for v in views if v["outcome"] == "invalid_execution"]
        self.assertTrue(all(v["latency_ms"] is None and v["checks"] == {} for v in inv))


if __name__ == "__main__":
    unittest.main(verbosity=2)
