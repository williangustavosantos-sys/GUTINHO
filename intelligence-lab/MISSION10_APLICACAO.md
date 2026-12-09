# Missão 10 — aplicação técnica da fonte autoral (corpus teacher compilado)

Data: 2026-12-09 • Autoria: ChatGPT (fonte preservada exatamente; nada nela
reescrito). Aplicação técnica: Ember. Sem GPU, treino, download ou gasto.

## Corpus compilado (`data/teacher_corpus/`, compilador `build_teacher_corpus.py` `61bd96f7…`)

- `guto_teacher_sft.jsonl` (`f65308b5…`): **95 registros** (1 por momento),
  fases: 56 chat, 25 evento direto, 11 tool→readback→fala, 3 silêncio
  (`stay_silent` nativo, sem texto final). Histórico disponível por momento
  (janela de 16 mensagens; Rafa cumulativo na semana, alternativas isoladas),
  sem anotações/decisões e sem futuro (contexto = estado pré-fala no system).
- `guto_teacher_dpo.jsonl` (`f968e23a…`): **92 pares** chosen/rejected exatos
  da fonte, sob o mesmo contexto e a mesma etapa (nos tool turns o prompt
  inclui call+resultado). Silêncios fora do DPO por construção.
- `triage_report.json` (`b1798b8b…`): categoria/tool por turno, gaps e flags.

Preservação provada por teste: todo final SFT == `chosen` da fonte, caractere
a caractere; nenhum `rejected` entra como alvo; nenhuma `decision` vaza.

## Triagem semântica e conflitos sinalizados (sem edição silenciosa da fonte)

- Sobreposição exata com holdout: 0. Jaccard de usuários ≥0,45: **0** contra
  holdout e contra v2; vizinhos mais próximos ≈0,44 são contra a v2
  (dor no peito, validação) — mesma fonte temática, redação distinta.
- **19 turnos sem tool no catálogo** (intake de água, catálogo de exercícios,
  feedback, hábito, troca de refeição, fonte externa de horário, conclusão
  de missão pelo motor): ficaram chat/evento direto com estado observado;
  **nenhuma ferramenta foi inventada**. Decisão pendente do autor/fundador:
  criar essas capacidades na revisão do catálogo ou mantê-las como eventos
  de sistema fora do modelo.
- Esquema assumido a verificar na revisão `6e89bdb`:
  `cancel_or_reschedule_commitment` com `action=reschedule`+data/hora.
- Nenhum `chosen` conflita com segurança/contrato na leitura integral
  (alergia protegida antes de confirmar, dor interrompe, 112 em emergência,
  recusa respeitada, silêncio sem vigilância). Datas da fonte conferem
  (11/01/2027 segunda … 20/01 quarta).
- v2 **não** misturada: mesma origem temática do teacher; preservada para
  ablação. IT/EN já vêm completos na fonte (7+7 turnos); nenhuma tradução
  mecânica foi criada.

## Notebook e gate de treino

`guto_character_train_colab_v3.ipynb` (`40c80659…`, builder `605c40d5…`):
mesma receita v2 corrigida (config-first, loader condicional BNB4 eager,
base_short/base_full → SFT → sft_short, seleção explícita, DPO gated,
reload), agora alimentada pelo corpus teacher. Validação local das células
de dados: SFT=95 DPO=92 HOLDOUT=16 overlap=0. Suíte total: **94/94 testes**.

**Bloqueio mínimo de execução:** treino aguarda confirmação explícita do
teto de 2 unidades pelo fundador (`TRAIN_AUTHORIZED` segue `False`); ponte
MCP caída desde a Missão 07 inviabiliza conduzir pelo navegador daqui.
Até lá: nenhuma GPU provisionada, nenhum gasto, nada publicado.
