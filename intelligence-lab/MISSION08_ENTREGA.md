# Missão 08 — entrega: constituição + dados + notebook (piloto E4B)

Data: 2026-12-09 • Sem treino, download de pesos, GPU, instalação ou gasto.
Sem executar código externo das referências (só leitura).

## O que foi entregue

1. **`GUTO_CONSTITUTION.md`** (`3e2b7da0…`) — constituição comportamental
   derivada de F01–F12/Jornada, com mapa traço→invariante→situação e
   prompt-semente curto. Explicitamente subordinada às fontes canônicas.
2. **Dados curados** em `data/character_v1/` (gerador auditável
   `prepare_character_data.py`, `ad7167b6…`):
   - `guto_character_sft.jsonl` — **248 registros** (gate OpenPersona ≥200),
     34 famílias, PT 83 / IT 83 / EN 82, 80 com tool calls+retornos,
     21 multivoltas. Distintos reais: 248 registros, 237 finais, 121 usuários.
   - `guto_character_dpo.jsonl` — **144 pares** chosen/rejected (12 arquétipos
     de rejeição: bajulação, falsa confirmação, valor inventado, coerção,
     diagnóstico, vazamento de privacidade, sobrescrita de plano etc.).
   - Variação por idioma, dossiê/nome, valores oficiais, datas e desfecho da
     ferramenta (ok/pendente/falha) — não só paráfrase.
   - `audit.json` (`32ea67d6…`): overlap com o holdout = **0** (assert no gerador).
3. **`guto_character_train_colab.ipynb`** (`1e54a290…`, builder
   `build_character_notebook.py` `0517d6ce…`) — 10 células AST-válidas:
   config → validação de dados (dry-run local executado: SFT=248 DPO=144
   HOLDOUT=16 overlap=0) → config-first do modelo → install separada →
   SFT preset gemma4 (r16/α16, warmup 0.1, 3 épocas, lr 2e-4) com loader
   decidido pela prova do config → DPO gated (`RUN_DPO=False`) → avaliação
   no holdout intocado (base antes do wrap; inválidos separados) →
   **seleção explícita** (`SELECTED=None`, critério pré-registrado) → salvar/parar.

## Auditoria do pipeline upstream (flat turns)

As referências locais são docs do skill + `pipeline.sh` — `prepare_data.py` e
`generate_colab.py` **não estão** no diretório baixado (o shell os invoca nas
linhas 222/246). Pela skill, a entrada do `prepare_data.py` é flat
`{role, content}`: **não há campo para tool calls/retornos**, logo ele não
preserva a experiência estruturada. Conforme a diretriz: receita de treino
reaproveitada (preset, split de avaliação externa, render via chat template),
formato estruturado nosso (piloto), sem achatar turnos. Se a coordenação
baixar os dois scripts, a compatibilidade deve ser re-auditada no código —
hoje o veredito é por contrato de formato descrito na skill, não por leitura
do fonte ausente.

## Bloqueios mínimos restantes (nenhum inventado como progresso)

- **Treino:** exige liberação orçamentária explícita (`TRAIN_AUTHORIZED=True`
  + runtime GPU no notebook). O E4B é piloto metodológico; 12B/Desiccated
  seguem comparativos, sem seleção feita.
- **Validação comparativa por API:** exige credencial dedicada autorizada
  (nenhuma fornecida; nada herdado foi usado).
- **Execução no navegador:** ponte MCP caída desde a Missão 07; o notebook
  está pronto para abrir manualmente no Colab quando houver autorização.

## Origem e preservação (hashes sha256, primeiros 8)

| Artefato | Hash |
|---|---|
| `GUTO_CONSTITUTION.md` | `3e2b7da0` |
| `prepare_character_data.py` | `ad7167b6` |
| `data/character_v1/guto_character_sft.jsonl` | `6baff226` |
| `data/character_v1/guto_character_dpo.jsonl` | `10d101b4` |
| `data/character_v1/audit.json` | `32ea67d6` |
| `build_character_notebook.py` | `0517d6ce` |
| `guto_character_train_colab.ipynb` | `1e54a290` |

Originais preservados e conferidos: manifesto, treino de 24, holdout de 16
e caso de sexta (fora dos dados novos por construção). Suíte local: 71/71
testes anteriores verdes + dry-run das células 1–2 do notebook.
