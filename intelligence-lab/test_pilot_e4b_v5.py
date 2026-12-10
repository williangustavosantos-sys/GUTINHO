#!/usr/bin/env python3
"""Testes do piloto E4B v5 (split 81/14/79, dev-only, máscara, operador).

Sem modelo/rede/GPU. Garante as correções obrigatórias da revisão antes do
treino real: holdout16 fora do notebook/operador, treino só no train81,
avaliação só no dev14, máscara de loss presente e tools do corpus declaradas.
"""
import hashlib
import importlib.util
import json
import unittest
from pathlib import Path

LAB = Path(__file__).resolve().parent
CORPUS = LAB / "data/teacher_corpus_v2"
HOLDOUT_SHA = "71fbb115e0584f92525dd0565d5cb43fae8c7f14c935a4ef9efa0136d2f4776b"


def load_jsonl(p):
    return [json.loads(l) for l in Path(p).read_text(encoding="utf-8").splitlines() if l.strip()]


def sha(p):
    return hashlib.sha256(Path(p).read_bytes()).hexdigest()


def nb_src():
    nb = json.loads((LAB / "guto_character_train_colab_v5.ipynb").read_text(encoding="utf-8"))
    return "\n".join("".join(c.get("source", [])) for c in nb["cells"])


class TestPilotSplit(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.train = load_jsonl(CORPUS / "sft_train81.jsonl")
        cls.dev = load_jsonl(CORPUS / "sft_dev14.jsonl")
        cls.dpo = load_jsonl(CORPUS / "dpo_train.jsonl")
        cls.full = load_jsonl(CORPUS / "guto_teacher_sft.jsonl")
        cls.manifest = json.loads((CORPUS / "split_manifest.json").read_text(encoding="utf-8"))

    def test_counts_disjoint_union95(self):
        self.assertEqual((len(self.train), len(self.dev), len(self.dpo)), (81, 14, 79))
        train_turns = {r["turn_id"] for r in self.train}
        dev_turns = {r["turn_id"] for r in self.dev}
        self.assertFalse(train_turns & dev_turns)
        self.assertEqual(train_turns | dev_turns, {r["turn_id"] for r in self.full})
        self.assertEqual(train_turns, set(self.manifest["train_turns"]))
        self.assertEqual(dev_turns, set(self.manifest["dev_turns"]))

    def test_manifest_hashes_match_and_dev_languages(self):
        for fn, h in self.manifest["files"].items():
            self.assertEqual(sha(CORPUS / fn), h, fn)
        self.assertEqual({r["language"] for r in self.dev}, {"it-IT", "en-GB"})

    def test_holdout_sha_unchanged(self):
        self.assertEqual(sha(LAB / "data/guto_eval_independent.jsonl"), HOLDOUT_SHA)


class TestNotebookV5(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.src = nb_src()

    def test_authorized_and_split_loads(self):
        self.assertIn("TRAIN_AUTHORIZED = True", self.src)
        self.assertIn("sft_train81.jsonl", self.src)
        self.assertIn("sft_dev14.jsonl", self.src)
        self.assertIn("dpo_train.jsonl", self.src)

    def test_no_holdout_eval_path(self):
        self.assertNotIn("guto_eval_independent", self.src)
        self.assertNotIn("run_eval(holdout", self.src)
        self.assertNotIn("guto_teacher_sft.jsonl", self.src)

    def test_dev_only_evals(self):
        self.assertGreaterEqual(self.src.count("run_eval_dev(DEV_CASES"), 3)

    def test_mask_validation_present(self):
        self.assertIn("def tokenize_row", self.src)
        self.assertIn("MASK_OK", self.src)
        self.assertIn("vazamento {m['role']}", self.src)
        self.assertIn("userDeclarationQuote", self.src)

    def test_loader_and_native_toolcall_parsing(self):
        # E4B condicional provado na baseline => ramo transformers (config tm confunde)
        self.assertIn("ConditionalGeneration", self.src)
        # template Gemma4 renderiza <|tool_call>call:nome{...}<tool_call|> e exige
        # arguments como mapping (não string): parser nativo + normalização presentes
        self.assertIn("<|tool_call>call:", self.src)
        self.assertIn("def normalize_messages", self.src)
        self.assertIn("messages = normalize_messages(messages)", self.src)
        # máscara validada antes de criar o adapter (OOM do peft não apaga a prova)
        # peft 0.22.0 (Colab e venv local): LoraConfig não aceita autocast_adapter_dtype;
        # alvos explícitos casam Gemma4ClippableLinear (não suportado) — usar default da receita
        self.assertNotIn("autocast_adapter_dtype", self.src)
        self.assertNotIn("target_modules=", self.src)
        # transformers 5.17: warmup_ratio removido; smoke de 3 steps antes do treino cheio
        self.assertNotIn("warmup_ratio", self.src)
        self.assertIn("warmup_steps=3", self.src)
        self.assertIn("PEFT_INJECTED_MODULES", self.src)
        self.assertIn("SMOKE_STEPS_OK", self.src)
        self.assertIn('gradient_checkpointing_kwargs={"use_reentrant": False}', self.src)
        self.assertNotIn("gradient_checkpointing_enable(use_reentrant=False)", self.src)
        self.assertIn("TOWERS_FREED", self.src)
        self.assertIn("PKGFRZ", self.src)
        # sequência real medida 2836 tokens na 1ª tentativa de máscara: teto 4096
        self.assertIn("len(ids) <= 4096", self.src)
        self.assertLess(self.src.index("MASK_OK"),
                        self.src.index("model = get_peft_model(model, LoraConfig("))

    def test_corpus_tools_declared(self):
        rows = load_jsonl(CORPUS / "sft_train81.jsonl") + load_jsonl(CORPUS / "sft_dev14.jsonl")
        used = {tc["function"]["name"] for r in rows for m in r["messages"]
                for tc in (m.get("tool_calls") or [])}
        for name in used:
            self.assertIn(f'_tool("{name}"', self.src, name)


class TestOperatorV5(unittest.TestCase):
    def test_uploads_only_splits(self):
        spec = importlib.util.spec_from_file_location("op_v5", LAB / "OPERATOR_TRAIN_V5.py")
        mod = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(mod)
        self.assertEqual(mod.RUN_ID, "g1-char-e4b-v5pilot-01")
        self.assertEqual(mod.SESSION, "guto-train-v5pilot")
        ups = mod.uploads_all()
        names = [local.name for local, _ in ups]
        self.assertEqual(names, ["_train_v4_converted.py", "sft_train81.jsonl",
                                 "sft_dev14.jsonl", "dpo_train.jsonl", "split_manifest.json"])
        self.assertNotIn("guto_eval_independent.jsonl", names)
        self.assertNotIn("guto_teacher_sft.jsonl", names)


if __name__ == "__main__":
    unittest.main(verbosity=2)
