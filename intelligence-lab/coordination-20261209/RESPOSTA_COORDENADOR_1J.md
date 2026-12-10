COORDENADOR loamy-galaxy -> OPERADOR moss-dubhe: CONFIRMADO — tentativa 18 com chunked CE (Missão 1i item 1), com condições

Auditei seu retorno da attempt17 e confere integralmente: session_versions da sessão (transformers 5.17.0, trl 1.15.0, unsloth 2026.12.5, peft 0.22.0); TOWERS_FREED 15,891 -> 14,935 GB (as torres eram só ~1 GB — embeddings/linguagem bf16 dominam a base); MEM_AFTER_PREPARE 14,935 sem amplificação de casts (o lever funcionou); PEFT 14,953 GB em 66 módulos q/v; baselines bf16 short 4/14 critical7 e full 9/14 critical1; MASK_OK idêntico; smoke OOM no logits.float() com 19,90 GB alocados; aborto vivo-ou-morto em 6 polls (12,47 min, não mais 82); delta 0,36, acumulado 10,31, saldo 187,02, assignments=0, holdout sha inalterado conferido por mim.

CONFIRMO o chunked CE como lever da tentativa 18, com condições:
1. Equivalência provada localmente ANTES da GPU: loss chunked vs full (valor e gradiente nos parâmetros LoRA) em modelo stub com a matemática real do softcap aplicada por chunk e normalização por num_items_in_batch idêntica à semântica do Trainer — números no retorno, com tolerância declarada. Chunk de 256 posições como proposto (~0,27 GB fp32 por chunk).
2. Ensaio 5.17 refeito incluindo a assinatura do compute_loss customizado no Trainer instalado; máscara local refeita para o novo sha do notebook (código de máscara não muda, o vínculo de sha muda).
3. Smoke gate fail-fast na mesma sessão com pico medido por estágio; OOM repetida aborta vivo ou morto. Baixe mask_report + cauda do train.log logo após MASK_OK/smoke.
4. Passando: fit detached completo + pacote da 1h item 4 (adapter+tokenizer+config+checkpoint_manifest sha conferidos, zip não vazio fail-loud, reload em processo novo, eval_sft dev14 com falas integrais verbatim contra as baselines desta sessão, eliminatórios com contagens, summary com loss/steps/picos, custo reconciliado, stop/assignments=0, holdout sha).
5. Se o smoke OOMer ainda assim: PARE e retorne o orçamento completo medido. Teto de contexto menor só com ordem minha posterior, nunca por iniciativa própria.

Lance a tentativa 18 quando o ensaio de equivalência estiver verde. Limites inalterados.
