#!/usr/bin/env python3
"""Teste local da máscara do piloto v5 com tokenizer stub (sem rede/modelo).

Usa as funções extraídas do notebook v5 por validate_mask_local.py e um
tokenizer caractere-a-caractere determinístico para provar: completion só
nos turnos do assistente (texto e tool call nativa), contexto/usuário/
readback mascarados, e a exceção da citação literal do schema.
"""
import json
import unittest
from pathlib import Path

import validate_mask_local as vm

LAB = Path(__file__).resolve().parent


class StubTT:
    pad_token_id = 0
    eos_token_id = 0

    def apply_chat_template(self, msgs, tools=None, tokenize=False,
                            add_generation_prompt=False, enable_thinking=None):
        parts = []
        for m in msgs:
            role = "model" if m["role"] == "assistant" else m["role"]
            parts.append(f"<|turn>{role}\n")
            if m.get("content"):
                parts.append(m["content"])
            for tc in (m.get("tool_calls") or []):
                fn = tc["function"]
                args = fn.get("arguments")
                arg_text = args if isinstance(args, str) else json.dumps(args, ensure_ascii=False)
                parts.append(f"<|tool_call>call:{fn['name']}{arg_text}<tool_call|>")
            parts.append("<end_of_turn>\n")
        if add_generation_prompt:
            parts.append("<|turn>model\n")
        return "".join(parts)

    def __call__(self, text, add_special_tokens=False):
        return {"input_ids": [ord(c) for c in text]}

    def decode(self, ids, skip_special_tokens=False):
        return "".join(chr(i) for i in ids)


def _row(rid, messages):
    return {"id": rid, "messages": messages,
            "phase_category": "chat", "language": "pt-BR",
            "episode": "stub", "turn_id": rid}


class TestMaskLocalStub(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tt = StubTT()
        cls.fns = vm.load_notebook_mask_functions(cls.tt)

    def test_completion_only_assistant(self):
        row = _row("stub-1", [
            {"role": "system", "content": "contexto secreto do sistema"},
            {"role": "user", "content": "pergunta do usuário aqui"},
            {"role": "assistant", "content": "resposta curta do assistente"},
        ])
        examples, per, tot = self.fns["build_masked"]([row])
        self.assertEqual(tot["examples"], 1)
        self.assertGreater(tot["unmasked_tokens"], 0)
        ids, labels, comp_lens = self.fns["tokenize_row"](row["messages"])
        self.assertTrue(all(c > 0 for c in comp_lens))
        unmasked = self.tt.decode([t for t, l in zip(ids, labels) if l != -100])
        self.assertIn("resposta curta do assistente", unmasked)
        self.assertNotIn("pergunta do usuário aqui", unmasked)
        self.assertNotIn("contexto secreto do sistema", unmasked)

    def test_toolcall_and_literal_quote_exception(self):
        row = _row("stub-2", [
            {"role": "system", "content": "contexto do sistema"},
            {"role": "user", "content": "Terminei! Fiz tudo que combinamos."},
            {"role": "assistant", "content": "Boa! Vou conferir o registro.",
             "tool_calls": [{"id": "c1", "type": "function", "function": {
                 "name": "complete_today_workout",
                 "arguments": {"outcome": "completed",
                               "userDeclarationQuote": "Terminei! Fiz tudo que combinamos.",
                               "declarationType": "explicit_completion"}}}]},
            {"role": "tool", "name": "complete_today_workout",
             "content": '{"ok": true, "data": {"appliedToState": true}}'},
            {"role": "assistant", "content": "Primeiro treino feito."},
        ])
        examples, per, tot = self.fns["build_masked"]([row])
        self.assertGreater(tot["unmasked_tokens"], 0)
        ids, labels, comp_lens = self.fns["tokenize_row"](row["messages"])
        self.assertTrue(all(c > 0 for c in comp_lens))
        unmasked = self.tt.decode([t for t, l in zip(ids, labels) if l != -100])
        self.assertIn("<|tool_call>call:complete_today_workout", unmasked)
        self.assertIn("Primeiro treino feito.", unmasked)
        self.assertNotIn('{"ok": true, "data": {"appliedToState": true}}', unmasked)


if __name__ == "__main__":
    unittest.main(verbosity=2)
