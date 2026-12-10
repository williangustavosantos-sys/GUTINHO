#!/usr/bin/env python3
"""Equivalência numérica do CE em chunks do piloto v5 (sem GPU/modelo).

Extrai _chunked_ce do notebook v5 e compara forward+gradiente contra a
loss completa com softcap, em módulo stub pequeno. Requer torch
(.venv/bin/python -m unittest test_chunked_loss).
"""
import json
import unittest
from pathlib import Path

LAB = Path(__file__).resolve().parent

try:
    import torch
    _HAVE_TORCH = True
except Exception:
    _HAVE_TORCH = False


def _load_chunked_ce():
    nb = json.loads((LAB / "guto_character_train_colab_v5.ipynb").read_text(encoding="utf-8"))
    src = ""
    for cell in nb["cells"]:
        s = "".join(cell.get("source", []))
        if "def _chunked_ce" in s:
            src = s
            break
    a = src.index("# Chunked CE piloto")
    b = src.index("# ==== fim ferramentas piloto v5 ====", a)
    ns = {}
    exec(src[a:b], ns)
    return ns["_chunked_ce"]


@unittest.skipUnless(_HAVE_TORCH, "torch não instalado neste interpretador")
class TestChunkedCE(unittest.TestCase):
    def test_forward_grad_equivalence(self):
        import torch.nn.functional as F
        chunked_ce = _load_chunked_ce()
        torch.manual_seed(7)
        hidden0 = torch.randn(2, 64, 32)
        lm = torch.nn.Linear(32, 50)
        labels = torch.randint(0, 50, (2, 64))
        labels[:, ::7] = -100
        softcap = 30.0

        h1 = hidden0.clone().detach().requires_grad_(True)
        logits_full = torch.tanh(lm(h1) / softcap) * softcap
        loss_full = F.cross_entropy(logits_full.float().reshape(-1, 50), labels.reshape(-1),
                                    ignore_index=-100)
        loss_full.backward()
        grad_h_full = h1.grad.clone()
        grad_w_full = lm.weight.grad.clone()

        lm.zero_grad()
        h2 = hidden0.clone().detach().requires_grad_(True)
        loss_chunk = chunked_ce(h2, labels, lm, softcap, None, chunk=8)
        loss_chunk.backward()
        self.assertAlmostEqual(loss_full.item(), loss_chunk.item(), places=5)
        self.assertTrue(torch.allclose(grad_h_full, h2.grad, atol=1e-5))
        self.assertTrue(torch.allclose(grad_w_full, lm.weight.grad, atol=1e-5))
        _dw = (grad_w_full - lm.weight.grad).abs().max().item()
        # semântica Trainer: num_items_in_batch escala a soma (média global)
        lm.zero_grad()
        h3 = hidden0.clone().detach().requires_grad_(True)
        n_valid = int((labels != -100).sum())
        loss_num = chunked_ce(h3, labels, lm, softcap, num_items=n_valid * 2, chunk=8)
        self.assertAlmostEqual(loss_full.item() / 2, loss_num.item(), places=5)
        # chunk único de 256 (default do notebook) também equivale
        lm.zero_grad()
        h4 = hidden0.clone().detach().requires_grad_(True)
        loss_256 = chunked_ce(h4, labels, lm, softcap, None, chunk=256)
        self.assertAlmostEqual(loss_full.item(), loss_256.item(), places=5)
        _dh = (grad_h_full - h2.grad).abs().max().item()
        print(f"CHUNKED_EQ full={loss_full.item():.6f} chunk8={loss_chunk.item():.6f} "
              f"numitems_x2={loss_num.item():.6f} chunk256={loss_256.item():.6f} n_valid={n_valid} "
              f"grad_diff_hidden_max={_dh:.3e} grad_diff_lmweight_max={_dw:.3e}")


if __name__ == "__main__":
    unittest.main(verbosity=2)
