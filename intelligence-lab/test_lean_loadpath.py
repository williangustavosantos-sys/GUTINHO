#!/usr/bin/env python3
"""Testes sintéticos do caminho de load (sem downloads, sem modelo, sem GPU)."""
import json
import sys
import tempfile
import types
import unittest
from pathlib import Path

import run_guto_colab_lean as lean


def hetero_config():
    return {"architectures": ["Gemma4ForConditionalGeneration"],
            "model_type": "gemma4_unified",
            "per_layer_config": [{"head_dim": 256}, {"head_dim": 512},
                                 {"head_dim": 256}, {"hidden_size": 1}]}


def homo_config():
    return {"architectures": ["Gemma4ForConditionalGeneration"],
            "model_type": "gemma4_unified",
            "per_layer_config": [{"head_dim": 256}, {"head_dim": 256}]}


class TestAnalyzeConfig(unittest.TestCase):
    def test_heterogeneous_detected(self):
        r = lean.analyze_config(hetero_config())
        self.assertTrue(r["heterogeneous_head_dim"])
        self.assertFalse(r["homogeneous_head_dim"])
        self.assertEqual(r["head_dims"], [256, 512, 256])

    def test_homogeneous_detected(self):
        r = lean.analyze_config(homo_config())
        self.assertTrue(r["per_layer_present"] and r["homogeneous_head_dim"])
        self.assertFalse(r["heterogeneous_head_dim"])

    def test_no_per_layer_and_dict_style(self):
        r = lean.analyze_config({"architectures": [], "model_type": "x"})
        self.assertFalse(r["per_layer_present"])
        self.assertEqual(r["head_dims"], [])
        r2 = lean.analyze_config({"per_layer_config": {"1": {"head_dim": 128},
                                                       "0": {"head_dim": 64}}})
        self.assertEqual(r2["head_dims"], [64, 128])  # ordenado por chave


class TestDecideLoadPath(unittest.TestCase):
    def test_heterogeneous_never_allow_global(self):
        d = lean.decide_load_path(lean.analyze_config(hetero_config()))
        self.assertEqual(d["loader"], "transformers")
        self.assertFalse(d["allow_global_per_layer_attribute_access"])

    def test_homogeneous_allow_global_with_proof(self):
        d = lean.decide_load_path(lean.analyze_config(homo_config()))
        self.assertEqual(d["loader"], "unsloth_allow_global")
        self.assertTrue(d["allow_global_per_layer_attribute_access"])

    def test_no_per_layer_plain_unsloth(self):
        d = lean.decide_load_path(lean.analyze_config({"model_type": "x"}))
        self.assertEqual(d["loader"], "unsloth")
        self.assertFalse(d["allow_global_per_layer_attribute_access"])


class TestQuantKwargs(unittest.TestCase):
    def test_embedded_respected(self):
        r = lean.analyze_config({"quantization_config": {"quant_method": "bnb"}})
        self.assertEqual(lean.choose_quant_kwargs(r)["mode"], "embedded")

    def test_explicit_when_absent(self):
        q = lean.choose_quant_kwargs(lean.analyze_config({}))
        self.assertEqual(q["bnb_4bit_quant_type"], "nf4")
        self.assertTrue(q["load_in_4bit"])


class TestFetchValidateConfig(unittest.TestCase):
    def test_downloader_receives_only_config_json(self):
        seen = {}

        def fake_downloader(model_id, filename):
            seen["args"] = (model_id, filename)
            with tempfile.NamedTemporaryFile("w", suffix=".json", delete=False) as f:
                json.dump(hetero_config(), f)
                return f.name

        report = lean.fetch_and_validate_config("unsloth/gemma-4-12b-it",
                                                downloader=fake_downloader)
        self.assertEqual(seen["args"], ("unsloth/gemma-4-12b-it", "config.json"))
        self.assertEqual(report["decision"]["loader"], "transformers")


class TestErrorRecordAndEnv(unittest.TestCase):
    def test_error_record_keeps_traceback_tail(self):
        try:
            1 / 0
        except ZeroDivisionError as e:
            rec = lean.error_record(e)
        self.assertIn("ZeroDivisionError", rec["error"])
        self.assertIn("test_error_record_keeps_traceback_tail",
                      rec["error_traceback_tail"][-6000:])

    def test_env_versions_keys(self):
        env = lean.collect_env_versions(torch_version="2.x-test")
        for k in ("torch", "transformers", "unsloth", "bitsandbytes",
                  "accelerate", "peft", "trl"):
            self.assertIn(k, env)
        self.assertEqual(env["torch"], "2.x-test")


class FakeModel:
    def eval(self):
        return self


def install_fake_transformers(causal_behavior, image_behavior=None):
    """behavior: callable(kwargs)->FakeModel ou Exception para lançar."""
    calls = {"causal": [], "image": [], "bnb": []}
    tf = types.ModuleType("transformers")

    class BitsAndBytesConfig:
        def __init__(self, **kw):
            calls["bnb"].append(kw)

    class Causal:
        @staticmethod
        def from_pretrained(model_id, **kw):
            calls["causal"].append(kw)
            return causal_behavior(kw)

    tf.BitsAndBytesConfig = BitsAndBytesConfig
    tf.AutoModelForCausalLM = Causal
    tf.AutoTokenizer = types.SimpleNamespace(
        from_pretrained=staticmethod(lambda mid, **kw: object()))
    if image_behavior is not None:
        class ImageText:
            @staticmethod
            def from_pretrained(model_id, **kw):
                calls["image"].append(kw)
                return image_behavior(kw)
        tf.AutoModelForImageTextToText = ImageText
    torch = types.ModuleType("torch")
    torch.bfloat16 = "bfloat16"
    saved = {k: sys.modules.get(k) for k in ("torch", "transformers")}
    sys.modules["torch"] = torch
    sys.modules["transformers"] = tf
    return calls, saved


def restore_modules(saved):
    for k, v in saved.items():
        if v is None:
            sys.modules.pop(k, None)
        else:
            sys.modules[k] = v


class TestLoadArmTransformers(unittest.TestCase):
    def test_explicit_quant_and_causal_class(self):
        calls, saved = install_fake_transformers(lambda kw: FakeModel())
        try:
            model, _tok, cls_name = lean.load_arm_transformers(
                "unsloth/gemma-4-12b-it", lean.analyze_config(hetero_config()))
        finally:
            restore_modules(saved)
        self.assertEqual(cls_name, "AutoModelForCausalLM")
        self.assertEqual(len(calls["bnb"]), 1)
        self.assertTrue(calls["bnb"][0]["load_in_4bit"])
        self.assertEqual(calls["causal"][0]["attn_implementation"], "sdpa")

    def test_embedded_quant_skips_explicit_bnb(self):
        cfg = hetero_config()
        cfg["quantization_config"] = {"quant_method": "bnb"}
        calls, saved = install_fake_transformers(lambda kw: FakeModel())
        try:
            lean.load_arm_transformers("m", lean.analyze_config(cfg))
        finally:
            restore_modules(saved)
        self.assertEqual(calls["bnb"], [])
        self.assertNotIn("quantization_config", calls["causal"][0])

    def test_falls_back_to_image_text_class(self):
        def fail(kw):
            raise ValueError("no causal mapping")
        calls, saved = install_fake_transformers(fail, image_behavior=lambda kw: FakeModel())
        try:
            _m, _t, cls_name = lean.load_arm_transformers(
                "m", lean.analyze_config(hetero_config()))
        finally:
            restore_modules(saved)
        self.assertEqual(cls_name, "AutoModelForImageTextToText")

    def test_sdpa_failure_retries_eager(self):
        state = {"n": 0}

        def flaky(kw):
            state["n"] += 1
            if kw.get("attn_implementation") == "sdpa":
                raise ValueError("attn_implementation sdpa unsupported")
            return FakeModel()
        calls, saved = install_fake_transformers(flaky)
        try:
            _m, _t, cls_name = lean.load_arm_transformers(
                "m", lean.analyze_config(hetero_config()))
        finally:
            restore_modules(saved)
        self.assertEqual(cls_name, "AutoModelForCausalLM+eager-fallback")
        self.assertEqual(calls["causal"][1]["attn_implementation"], "eager")


if __name__ == "__main__":
    unittest.main(verbosity=2)
