# Missão 11 — treino real autorizado: execução pronta, bloqueio de sessão provado

Autorização do fundador (09/12): créditos existentes do Colab para treinar/
avaliar/itinerar, sem teto de 2 unidades, sem comprar unidades ou API paga.
Saldo informado/verificado pelo fundador: 197,33, zero assignments.
**Nenhuma GPU foi provisionada por esta sessão; nenhum gasto ocorreu aqui.**

## Bloqueio específico (provado com o próprio operador, não por relatório)

`python3 OPERATOR_TRAIN_V4.py --execute` falha no primeiro `colab usage`:
o CLI quebra em `setup_logging` (`PermissionError` em
`~/.config/colab-cli/colab.log`) antes de autenticar — esta sessão segue em
sandbox por política de lançamento (escalonamento `require_escalated`
recusado, Missões 03/11; keychain negado −50, Missão 03). A ponte MCP oficial
também está morta nesta sessão (`stdio connection is closed`, Missões 07/11).
Nenhuma segurança foi contornada.

**Ação mínima (uma das duas):**
A) No Terminal comum autenticado (caminho provado no run b):
```sh
cd /Users/williandossantos/Projects/guto-intelligence-lab
python3 OPERATOR_TRAIN_V4.py --execute
```
B) Relançar esta sessão com `--yolo resume copper-zosma` e eu executo direto.

## O que foi corrigido e está pronto para executar

Catálogo real (`lib/guto-capabilities.ts`, somente leitura) conferido:
`find_exercise_alternatives`, `lookup_exercise_catalog`,
`calculate_food_substitution`, `log_daily_intake`, `complete_today_workout`,
`complete_official_mission`, `record_relational_memory`,
`get_dupla_trajectory`, `resolve_pending_proposal` etc. existente. Os 19 gaps
foram remapeados (corpus `data/teacher_corpus_v2/`, `e3f8b7d6…`):
19 turnos tool→readback→fala, 5 announce+tool (anúncio autoral + chamada na
mesma resposta: conclusão com citação literal, intake 500 ml, cálculo de
troca, busca de alternativas, consulta de registro), 3 silêncios. Restam
**5 gaps honestos** (feedback sem tool dedicada; confirmações comprimidas
pelo motor) — nenhum `chosen` autoral foi alterado. Schema de remarcação
corrigido para o real (`action`+`newDate`+`newStartTime`).

Notebook v4 (`acfdb18b…`) = v2 corrigida + corpus v2 +
`TRAIN_AUTHORIZED=True` + `GUTO_LAB_DIR` para CLI. Operador
(`9180ecd0…`): sessão GPU L4 própria `guto-train-v4`, timer duro de 75 min,
uploads mínimos, exec do notebook convertido, zip do adapter + downloads
(`runs/g1-char-e4b-v4-01/`), stop confirmado e saldo imediato+assentado.
Teste local do operador em dry-plan OK; suíte total **100/100**.

Custo esperado (estimativa, taxa real 2,73/h do run b): 25–50 min de parede
≈0,7–1,4 unidades; teto duro do operador 75 min ≈3,4. Critério de sucesso:
`eval_base_short/full` e `eval_sft_short` (readback, critical=0), reload
consistente, adapter+tokenizer+manifest baixados com sha, delta assentado
registrado, assignments=0. DPO só se o SFT for aprovado na seleção da célula —
nesta execução ele permanece pulado por desenho (`SELECTED=None`).
