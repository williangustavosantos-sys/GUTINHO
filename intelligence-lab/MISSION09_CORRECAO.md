# Missão 09 — correção mínima: dados v2, avaliação com readback, notebook v2

Data: 2026-12-09 • Sem GPU/treino pago, sem download de pesos, sem push,
sem tocar aplicativo/outras sessões. Originais preservados (v1 intacta).

## 1. Auditoria dos dados → correções (diff v1→v2: 22/248 registros)

| Defeito provado | Evidência | Correção v2 | Teste |
|---|---|---|---|
| Sábado inexistente: proposta em 2026-12-13 (domingo) | args de `propose_commitment` (8 regs) | data 2026-12-12 (sábado conferido) | `test_propose_dates_are_saturday_2026_12_12` |
| Falsa confirmação de cancelamento sem tool result | `mt_cancel_flow` (7): final "Cancelado" em chat puro | fluxo multiturno+tool: pergunta→confirma→**tool call→resultado ok/falha→fala** | `test_no_cancel_claim_without_successful_tool_result` |
| Prompt DPO sem o readback | chosen do mt_cancel vinha sem tool result no prompt | prompt inclui call+resultado; chosen é pós-readback | `test_mt_cancel_dpo_prompt_includes_tool_result` |
| "Anoto/Annullato" fingindo registro | `mt_correction_flow` (7) | "preferência dita, ainda não fato"; IT "Lasciato andare" | diff por família |
| Chatbotês/termos internos/XP inventado | varredura nos finais SFT: **0 ocorrências** (mantido como regressão) | — | `test_no_chatbot_or_xp_numbers_in_finals` |

Contagens v2 inalteradas: 248 SFT / 144 DPO, overlap holdout 0. Autoridade,
alergia, terceiro, consentimento e silêncio já estavam corretos por construção
e foram travados por testes, não por relatório.

## 2. Baseline E4B: por que 2/16 não mede qualidade

`runs/guto-baseline-e4b-20261209/eval_base.json`: 2/16 com ferramentas
**omitidas** (template sem `tools=`, args sempre `{}`), identidade = só o
dossiê em JSON, e scoring sem readback (alegação de efeito não era conferida
contra ok/appliedToState/pendente). Os finais mostram o esperado:
"Como um modelo de linguagem…", relatório com emoji, plano "atualizado"
com ferramenta bloqueada. O que a baseline **prova** de útil: E4B é
heterogêneo (`head_dims [256,512]`) e carrega via
`Gemma4ForConditionalGeneration`+BNB4bit eager (66 s, pico 9,3 GB).

## 3. Avaliação corrigida (`eval_holdout_fixed.py`, `aa3947d2…`)

Mesma identidade curta do treino (braço FULL opcional) nos braços, tools
reais com schemas, args parseados e conferidos, e **readback**: resultado
falho/bloqueado/pendente + fala alegando efeito = falha crítica, além de
valor oficial obrigatório. 15 testes adversariais novos (falsa confirmação
sem tool, pendente alegado agendado sem keyword proibida, bloqueado alegado
feito, honesto aprovado, slow…), suíte total **86/86** com as anteriores.

## 4. Notebook v2 reaproveitando o upstream

`guto_character_train_colab_v2.ipynb` (`e91714e9…`, 11 células AST-válidas,
dry-run local das células de validação OK): config-first → install separada
→ load base provado → eval **base_short/base_full** → prepara
`train.jsonl/eval.jsonl` no formato do `train.py` (fatia interna só dos
dados novos) → SFT pela receita upstream (r16/α16, warmup 0.1, 3 épocas,
2e-4, bs2×ga4) no loader que a prova mandar (E4B: ramo transformers
condicional adaptado — o `qlora` upstream usa `AutoModelForCausalLM`,
classe errada p/ este repo, e o `unsloth` esbarra no guarda heterogêneo;
`tools=` entra no formatting, única adaptação de template) → adapter+
tokenizer+`checkpoint_manifest.json` (hashes por arquivo, versões, config)
no Drive → eval sft_short → seleção explícita (sft_short ≥ base_full,
critical=0, inválidos ≤10%) → DPO só após selecionar → **reload**: descarrega,
recarrega do Drive em sessão nova e reavalia subconjunto contra o registrado.

O `prepare_data.py` upstream (linhas 187–213) foi confirmado incompatível
com tools (reduz a pares system/user/assistant) — por isso o formato
estruturado foi mantido e só a receita/salvamento foram reaproveitados.

## 5. Duas provas diferentes (não confundir)

- **Simulada (feita aqui):** tools mockadas em testes locais — prova decisão
  e readback de fala, não efeito real.
- **Real (especificada, não executada):** UI→modelo→capability existente
  (fronteira `fb49951`/`6e89bdb`)→PostgreSQL isolado→readback→nova
  sessão→consequência, com duas Duplas sintéticas cobrindo correção/
  cancelamento, alergia, XP idempotente, falha de persistência e silêncio.
  Exige autorização no corpo real; nenhum segundo motor foi criado.

## Bloqueios mínimos

Treino: aguardando liberação específica (proposta 2 unidades; notebook já
exige `TRAIN_AUTHORIZED=True`). Validação por API: credencial dedicada
autorizada (nenhuma fornecida). Execução pelo navegador: ponte MCP caída
(Missão 07). Nada disso foi contornado nem simulado como feito.
