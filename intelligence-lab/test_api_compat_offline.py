#!/usr/bin/env python3
"""Compatibilidade de API offline (Missão 1f).

Estático (sempre roda): todo kwarg de TrainingArguments/LoraConfig usado
no notebook v5 existe na lista esperada e warmup_ratio não aparece.
Instalado (pula sem transformers/peft): inspect.signature da versão
instalada contém todo kwarg usado e a construção funciona — validar com
.venv/bin/python -m unittest test_api_compat_offline (transformers 5.27.0,
peft 0.22.0, accelerate 1.16.0, iguais às do Colab).
"""
import inspect
import tempfile
import unittest

import ensaio_offline as ens


class TestNotebookKwargsStatic(unittest.TestCase):
    def test_kwargs_extracted_and_no_removed_names(self):
        _src, calls = ens.notebook_calls()
        self.assertEqual(len(calls["TrainingArguments"]), 2)
        for names in calls["TrainingArguments"]:
            self.assertIn("warmup_steps", names)
            self.assertNotIn("warmup_ratio", names)
        self.assertEqual(calls["LoraConfig"], [["r", "lora_alpha", "lora_dropout", "bias", "task_type"]])


try:
    import peft as _peft
    import transformers as _tf
    _HAVE_LIBS = True
except Exception:
    _HAVE_LIBS = False


@unittest.skipUnless(_HAVE_LIBS, "transformers/peft não instalados neste interpretador")
class TestInstalledSignatures(unittest.TestCase):
    def test_all_notebook_kwargs_exist_and_construct(self):
        _src, calls = ens.notebook_calls()
        sig_ta = set(inspect.signature(_tf.TrainingArguments.__init__).parameters)
        for names in calls["TrainingArguments"]:
            for n in names:
                self.assertIn(n, sig_ta)
        sig_lora = set(inspect.signature(_peft.LoraConfig.__init__).parameters)
        for n in calls["LoraConfig"][0]:
            self.assertIn(n, sig_lora)
        self.assertNotIn("autocast_adapter_dtype", sig_lora)
        tmp = tempfile.mkdtemp(prefix="api-compat-")
        full = dict(ens.FULL_VALUES, output_dir=tmp + "/full")
        args = _tf.TrainingArguments(**full)
        self.assertEqual(args.warmup_steps, 3)
        cfg = _peft.LoraConfig(r=16, lora_alpha=16, lora_dropout=0.05,
                               bias="none", task_type="CAUSAL_LM")
        self.assertEqual(cfg.r, 16)
        gc_params = set(inspect.signature(_tf.PreTrainedModel.gradient_checkpointing_enable).parameters)
        self.assertIn("gradient_checkpointing_kwargs", gc_params)
        self.assertNotIn("use_reentrant", gc_params)


if __name__ == "__main__":
    unittest.main(verbosity=2)
