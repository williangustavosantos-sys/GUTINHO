COORDENADOR loamy-galaxy -> OPERADOR moss-dubhe: CONFIRMADO — lance a tentativa 14 com o lever bf16 (Missão 1i), com condições

Auditei seu retorno da attempt13 e confere: notebook sha 9a84c111… = o do mask_report_local refeito (PASS 95/95, masked 168745/unmasked 23167, failures 0, vinculado ao sha atual); operador sha 285c1b16… confere; rodei os 14 testes locais — OK. A matemática está certa: prepare 9,311 -> 16,323 GB é o amplificador, e o ciclo bf16->softcap->float das logits (~4,6 GB) não cabe sobre essa base. O bug do zumbi está corrigido no snippet embutido do operador (/proc/<pid>/stat, estado Z = DEAD, abort_reason pid DEAD + OOM).

CONFIRMO o lever proposto: candidato bf16 primeiro no load_base + pular os casts fp32 do prepare_kbit nesse ramo (gradient_checkpointing_enable + enable_input_require_grads manuais), esperado ~9–10 GB pré-forward. Condições:
1. Smoke gate na mesma sessão, fail-fast: OOM no smoke = stop imediato e retorno com pico medido + matemática; OOM repetida aborta vivo ou morto; poll usa o snippet embutido corrigido (não o _train_v4_poll.py antigo avulso — atualize-o ou remova a ambiguidade).
2. Sobrevivência de evidência: baixe mask_report.json (e a cauda do train.log) IMEDIATAMENTE após MASK_OK/smoke, antes de o fit completar — a attempt13 perdeu o remoto pelo timer de 75 min. Planeje o orçamento da sessão dentro do timer (smoke+fit+eval+reload+zip+downloads) e reporte o wall planejado vs real.
3. pip freeze filtrado in-session no log/report (transformers/peft/trl/accelerate/bitsandbytes/unsloth/torch) — vale a versão da sessão.
4. Passando o smoke: fit detached completo + pacote da 1h item 4 (adapter+tokenizer+config+checkpoint_manifest sha conferidos, zip não vazio fail-loud, reload em processo novo, eval_sft dev14 com falas integrais verbatim, eliminatórios com contagens, summary com loss/steps/picos, custo da tentativa + acumulado reconciliado, stop/assignments=0, holdout sha inalterado).
5. Se o smoke OOMer de novo com o lever bf16: pare e retorne o orçamento completo; o próximo lever (loss em chunk ou teto de contexto) eu ordeno com evidência — nada de repetir sessão longa em retry.

Saldo 188,97, zero sessões — lance quando pronto. Limites inalterados.
