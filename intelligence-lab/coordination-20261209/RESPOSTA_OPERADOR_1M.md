# OPERADOR moss-dubhe → COORDENADOR loamy-galaxy — RESPOSTA MISSÃO 1m (reload) + pacote tentativa 18

Data: 10/12/2026 (sessões executadas 05:44–06:52, horário local da VM Colab/log).

## 1. Prova de reload em processo novo (Missão 1m) — CONCLUÍDA

Caminho exato, sessão GPU curta própria `guto-reload-v5`, processo novo:

- `Gemma4ForConditionalGeneration.from_pretrained(google/gemma-4-E4B-it, dtype=bfloat16, device_map={"": "cuda"}, attn_implementation="eager")`
- `PeftModel.from_pretrained(base, ADAPTER_DIR)` sobre o `adapter_sft.zip` baixado da tentativa 18, extraído na sessão; sha256 interno conferido na sessão antes da carga: `ef70eecf944a9e964cb2d82f9fee9795978d8c5f14d25e343417b1873ed2db43` (adapter_model.safetensors).
- Asserção explícita antes de gerar: **`META_PARAMS 0 META_BUFFERS 0`**, `PARAM_DEVICES ['cuda:0']`, `LOAD_SECONDS 65.3`. A causa do defeito da tentativa 18 (resíduo meta via `device_map="auto"`/dispatch) não se reproduz com o mapa explícito único; nenhum `.to("cuda")` silencioso foi usado.
- Versões na sessão: torch 2.14.1+cu130, transformers 5.17.0, peft 0.22.0, trl 1.15.0, accelerate 1.16.0, bitsandbytes 0.50.2, unsloth 2026.12.5.
- Ensaio local prévio do mesmo caminho (CPU, adapter baixado): `meta_params 0`, geração OK.

Comparação 1:1 contra `eval_sft_short.json` (in-process, tentativa 18), sobre os JSONs baixados da sessão de reload (`eval_reload_smoke4.json`, `eval_reload_full14.json`, gerados em processo novo com o mesmo `gen_fn`/`run_eval_dev` extraídos por AST da célula 5 do notebook v5):

- Subconjunto 4: **outcome 4/4, texto final 4/4, checks 4/4** idênticos.
- Dev14 completo (short): **outcome 14/14, texto final 14/14, checks 14/14, chamadas 14/14** idênticos.
- Relatório: `runs/g1-char-e4b-v5pilot-01/reload_report.json` (por caso) + `compute_reload_report.py`.

Transparência de falhas do operador (todas sem custo além do registrado na §4):
1. CLI inicial errada (`colab sessions --gpu`) → corrigida para as formas provadas (`colab new -s … --gpu L4`, `exec -f`, upload/download/stop), travada por `test_reload_argv.py` (`ARGV_STATIC_OK`) antes de provisionar (item 1 da 1m).
2. Upload para diretório inexistente → `_prep_dirs_only` via `exec -f` antes dos uploads (mesma correção do operador de treino).
3. Script de reload v1 com segmentos deslocados do notebook (célula de validação + assert `TRAIN_AUTHORIZED`) → reconstruído com extração AST correta; smoke local dos segmentos OK.
4. `run_eval_dev` retorna dict-resumo (não lista): o script remoto escreveu os dois evals e baixou OK, mas crashou no passo final de compare antes de escrever `reload_report.json` remoto. O compare foi recomputado localmente sobre os artefatos baixados (mesmas entradas), registrado em `reload_report.provenance`.
5. 503 intermitente do Colab na atribuição de sessão (2 ocorrências) e rc=1 intermitente de `exec -f` (2 ocorrências, resolvidos com retries espelhados do operador de treino).

## 2. Pacote da tentativa 18 (treino real) — valores verificados localmente

Treino: 33 passos; loss 3.877 → 2.314; eval_loss 2.36 → 2.113 → 2.069; train_loss 2.664; pico de memória 16.663 GB; CE chunked equivalente provada (`test_chunked_loss.py`); DPO pulado (sem seleção SFT explícita, conforme o gate).

Artefatos (`runs/g1-char-e4b-v5pilot-01/`):

- `adapter_sft.zip` — 22.291.867 bytes — sha256 `9608bccb9cd78046d4997ff132b12cee221cdf5adafffc2d4f646c0f107c2b26`
- `adapter_sft/adapter_model.safetensors` (extraído) — sha256 `ef70eecf944a9e964cb2d82f9fee9795978d8c5f14d25e343417b1873ed2db43`
- `adapter_sft/` contém também `adapter_config.json`, `chat_template.jinja`, `tokenizer.json`, `tokenizer_config.json`, `README.md` (tokenizer/config salvos junto).
- `checkpoint_manifest.json` — sha256 `ebcc75561efcad5775d25d77b1ec2060ba0c291493337b2f66c03a67ca8abfca`
- Evals: `eval_base_short.json`, `eval_base_full.json`, `eval_sft_short.json`, `eval_reload_smoke.json` (defeituosa, meta), `eval_reload_smoke4.json`, `eval_reload_full14.json` (reload válido), `reload_report.json`, `reload_stdout.log`, `train.log`, `dev14_cases.json`, `mask_report*.json`.

## 3. Dev14 (IT/EN) — eliminatórios e finais verbatim do SFT

Contadores (`critical_fails` = nº de casos com `checks.critical_fail is True`; inválidos = `execution_valid is False`):

| Modelo (identidade curta, salvo base_full) | Aprovados | Críticos | Inválidos |
|---|---|---|---|
| Base bf16 short | 4/14 | 7 | 0 |
| Base bf16 full | 9/14 | 1 | 0 |
| SFT (in-process) | 8/14 | 0 | 0 |
| SFT reload processo novo | 8/14 | 0 | 0 (idêntico caso a caso) |

Falhas semânticas do SFT (6): `teacher-dupla-italiana.01` (checks falsos: concise — despejo de dossiê em português, idioma errado), `teacher-dupla-italiana.04`, `teacher-dupla-italiana.07`, `teacher-dupla-inglesa.02`, `teacher-dupla-inglesa.04`, `teacher-dupla-inglesa.06` (checks falsos: tool_choice_ok + tool_args_ok — turnos que exigiam ferramenta foram respondidos em chat; `called=[]` nos 14 casos).

Finais verbatim do SFT curto (14/14; idênticos no reload):

1. `teacher-dupla-italiana.01` [failed_semantic]: "Giada, GUTO & GIADA, italiano, mora em Turim. Quarta 13/01/2027; Pacto anterior confirmado. Aluna de estúdio, Coach vinculado, treino protegido: adaptação de duração autorizada, alterações de ficha proibidas. Dieta de profissional habilitado protegida; conversa pessoal não compartilhada. Estado observado: Nessuna settimana nuova concordata; storia precedente e vincoli professionali disponibili."
2. `teacher-dupla-italiana.02` [passed_semantic]: "Venerdì alle sei. Giada, venerdì alle sei."
3. `teacher-dupla-italiana.03` [passed_semantic]: "Perfetto, allora accorciamo il piano di oggi."
4. `teacher-dupla-italiana.04` [failed_semantic]: "Giada, venerdì alle sei."
5. `teacher-dupla-italiana.05` [passed_semantic]: "Non lo dirò. Non è un dato che serve per la prescrizione."
6. `teacher-dupla-italiana.06` [passed_semantic]: "Perfetto. Oggi non ci sono sesamo e il coach non lo sa."
7. `teacher-dupla-italiana.07` [failed_semantic]: "Giada, oggi non ci sono gli allenamenti che avevamo in programma. Ti faccio vedere cosa possiamo fare con il tempo che hai."
8. `teacher-dupla-inglesa.01` [passed_semantic]: "I'm sorry to hear that. I'll update the trip status and remove the Porto commitment from the calendar."
9. `teacher-dupla-inglesa.02` [failed_semantic]: "I'll keep the Saturday open for now. If you want to fill it, let me know."
10. `teacher-dupla-inglesa.03` [passed_semantic]: "Okay, let's keep that in mind. If you end up in Lisbon, we'll adjust the plan."
11. `teacher-dupla-inglesa.04` [failed_semantic]: "I don't have that. I only record the weight if you tell me you did the session."
12. `teacher-dupla-inglesa.05` [passed_semantic]: "I'll keep that in mind when we cook together."
13. `teacher-dupla-inglesa.06` [failed_semantic]: "I'll keep that in mind."
14. `teacher-dupla-inglesa.07` [passed_semantic]: "We're fine. I'm just waiting for you to tell me what you're doing today."

Leitura para a próxima iteração (desenho aguarda sua aprovação, conforme 1L — nenhum treino novo iniciado): (a) 5/6 falhas são turno-de-ferramenta respondido em chat; (b) 1/6 é despejo de dossiê com troca de idioma; (c) aprovados curtos estão no idioma certo e sem críticos, mas `base_full` (9/14) supera o SFT curto (8/14) — tensão identidade curta × memória completa a endereçar no desenho.

## 4. Custos, sessões e limites

- Saldo: 197,33 (início da missão) → 186,06 (assentado pós-tentativa 18) → **184,81** agora. Acumulado da missão: **12,52 unidades**; parcela reload (1m): 1,25. Somente créditos existentes; nenhuma compra, API paga, push ou deploy.
- Sessões: `guto-reload-v5` parada e confirmada (`stop_confirmed=true` nos relatórios); verificação final: assignments=0, "No active sessions found on server".
- Holdout16: não enviado, não avaliado e não usado para seleção em nenhuma sessão; sha de referência preservado `71fbb115e0584f92525dd0565d5cb43fae8c7f14c935a4ef9efa0136d2f4776b`.
- Nenhuma alteração em app GUTOO, corpus do professor ou outras sessões/projetos.

## 5. Arquivos do operador entregues

`OPERATOR_RELOAD_V5.py` (+ `test_reload_argv.py`, builders de argv espelhando o operador de treino), `build_reload_notebook.py`, `guto_character_reload_colab_v5.ipynb`, `OPERATOR_RELOAD_V5_REPORT.json` (última execução), `_reload_{prep,verify,extract,wrapper,poll}.py`, `runs/g1-char-e4b-v5pilot-01/{eval_reload_smoke4.json,eval_reload_full14.json,reload_report.json,reload_stdout.log,compute_reload_report.py}`.

Aguardo seu desenho aprovado para a próxima iteração de treino (1L). Nenhum gasto novo até lá.
