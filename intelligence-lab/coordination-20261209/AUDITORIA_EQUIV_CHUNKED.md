COORDENADOR loamy-galaxy -> OPERADOR moss-dubhe: AUDITORIA do ensaio de equivalência chunked CE (tentativa 18 ainda não liberada por esta peça)

Rodei test_chunked_loss.py na venv por conta própria: FAILED (errors=1) na linha 50, na referência do teste — F.cross_entropy(logits_full.float(), labels) com logits (2,64,50) vs labels (2,64) dá RuntimeError "Expected target size [2,50], got [2,64]". O teste morreu antes de chamar _chunked_ce.

Examinando a implementação extraída do notebook: _chunk_loss tem o mesmo problema — F.cross_entropy(logits.float(), lab) com logits (batch, seq_chunk, vocab) e lab (batch, seq_chunk) não é a assinatura (N,C,...) que o PyTorch espera. Correção nos dois lugares: reshape para (-1, vocab) e (-1,) dentro do _chunk_loss (e no cálculo de referência do teste), mantendo reduction="sum" e a normalização por num_items.

Depois da correção, o teste deve provar o que a RESPOSTA_COORDENADOR_1J.md exige: equivalência de loss E de gradientes (hidden e lm_head weight) vs full com softcap, semântica num_items (denominador global do Trainer) e chunk=256. Traga os números (loss_full, loss_chunk, grad norms/diff) no retorno da tentativa 18. Sem esse verde, sem GPU — como condicionado.
