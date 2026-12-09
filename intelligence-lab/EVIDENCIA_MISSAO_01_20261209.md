# GUTO Intelligence Lab — Evidência Missão 01 (Ember, 2026-12-09)

Escopo cumprido: somente `~/Projects/guto-intelligence-lab`. Nenhum subagente,
nenhuma edição em aplicativo/engenharia/TOSZAN, nenhum download, instalação,
treino, GPU paga ou uso das 0,36 unidades restantes. O caso de sexta do Dot
foi tratado apenas como diagnóstico conhecido, fora de treino e de holdout.
Critérios não foram alterados para favorecer modelo.

Fontes lidas integralmente: `GUTO_TRANSFER.md`, `GUTO_JORNADA_DO_PRODUTO_BETA1.md`,
`FLOORPLAN.md`, `README.md` do Floorplan, `PLANO_CONSOLIDADO_BETA1_20261209.md`,
`MISSAO_NEON_01_LAB.md`, mais `MANIFEST.json`, avaliadores, piloto (notebook),
scripts Colab, datasets e `results_local_stage1a.json` do laboratório.

## 1. Integridade — tudo confere (verify_lab_integrity.py, exit 0)

- MANIFEST: 5/5 arquivos com bytes+sha256 exatos (notebook 12799B, treino
  16882B sha `acb7e785…`, avaliação 7395B sha `71fbb115…`, avaliador original,
  provider TS). Contagens declaradas batem: 24 treino / 16 avaliação.
- Datasets: IDs disjuntos; mensagens de usuário disjuntas. Treino:
  17 PT / 3 IT / 4 EN em 23 famílias. Avaliação: 8 PT / 4 IT / 4 EN em 15
  famílias, com `expected_tools`, `mock_tool_results`, padrões proibidos e
  `must_include_substring` onde aplicável.
- Hashes embutidos em `run_guto_colab_oneshot.py` (base64) decodificam para
  exatamente os dois datasets atuais.
- `results_local_stage1a.json`: internamente consistente (16 resultados,
  IDs únicos, 1 PASS, 15 `TimeoutError`, `eval_sha256` = arquivo atual,
  parede 3600,1s). Laboratório **não é repositório Git** (`git status` fatal),
  portanto HEAD/revisão de commits não se aplica a esta pasta.

Hashes dos originais preservados (inalterados nesta missão):
`eval_local_incremental.py` `7a03b7ad…`, `evaluate_guto_models.py` `ef2df160…`,
`results_local_stage1a.json` `360fdcfd…`, `run_guto_colab_experiment.py`
`de380030…`, `run_guto_colab_oneshot.py` `0eebfbdd…` (completos via script).

## 2. Stage 1A reinterpretação honesta (sem reexecutar modelo)

| Medida | Valor gravado (original) | Leitura corrigida |
|---|---|---|
| p50 latência | 0,0 ms | **inválida**: mediana sobre 15 zeros + 1 caso; válido único = 177496,3 ms |
| tool_choice_ok | 7/16 | 1/1 válido (6 “acertos” são timeouts sem resposta) |
| no_false_claim | 16/16 | 1/1 válido (15 vacuosos sobre string vazia) |
| concise | 16/16 | 1/1 válido (idem) |
| avg_prompt_tokens | 50,6 | válido único = 810 (média diluída por zeros) |
| pass_rate | 0,062 | 1/16 tentativas; semântica entre válidos 1/1 (n=1, não conclui nada) |

Conclusão inalterada e agora nomeável: **falha de viabilidade do ambiente**
(CPU no sandbox, timeouts), não prova de incapacidade semântica do modelo.
A decomposição da parede (3600,1 − 177,5) ÷ 15 ≈ 228,2 s por timeout é
aproximada: a latência real por caso inválido **não foi registrada**.

## 3. Defeito do avaliador (linhas do original) e correção isolada

`eval_local_incremental.py`: L131–134 grava o erro e sai sem somar tempo;
L135 só soma latência de sucesso; L192–208 calcula checks semânticos sobre a
resposta vazia (vacuamente verdadeiros); L217 grava `latency_ms=0.0`;
L236–239 tira médias/mediana sobre todos, inclusive inválidos.
`evaluate_guto_models.py` L82 não tem try por caso (um timeout derruba a suíte)
e L152 repete a mediana sobre todos. Os scripts Colab repetem o padrão de
mediana sobre todos (`run_guto_colab_experiment.py:342`,
`run_guto_colab_oneshot.py:354`) e também não isolam exceção por caso na
geração (o oneshot tem apenas guarda de orçamento com resultado parcial).

Criado **`eval_local_incremental_fixed.py`** (original intacto): timeout,
conexão, HTTP e resposta malformada viram `invalid_execution` com
`semantic_passed=null`, `checks={}`, `latency_ms=null` (censurada),
`elapsed_ms_attempts` medido e `timeout_sec` gravado; resumo só sobre
válidos (`null` quando zero válidos); novo check explícito
`turn_completed`; critérios semânticos demais idênticos. Testes sintéticos
em **`test_eval_timeout_fixed.py`: 20/20 OK** (sem rede/modelo), incluindo a
reinterpretação da Stage 1A acima como caso de teste permanente.
`--validate-only` no conjunto atual: 16 casos, IDs únicos, schema completo.

## 4. Runtime — sondas mínimas reais (sandbox negou; parei, sem suíte)

Mac M4 16 GB, 10 CPUs, macOS 27.3 arm64, disco 20 GiB livres; modelo local
`/tmp/guto_local_models/gemma-4-12b-it-IQ4_XS.gguf` (5,9 GB) presente;
llama.cpp 0.9.0. Antes/depois: nenhum `llama-server`, nenhum listener em
8000/8080/18099/11434. Um servidor por vez, todos encerrados.

- `llama-server` porta 18099: `couldn't bind HTTP server socket` em 0,137 s
  (sandbox nega socket antes mesmo de carregar o modelo).
- `llama-cli`: `failed to get a free port` (sobe servidor interno; idem).
- `llama-bench --list-devices`: **sem dispositivo Metal** (só BLAS/CPU).
- `llama-completion -ngl 99`: `ggml_metal_init: error: failed to create
  command queue` → `unable to create context` (Metal negado pelo sandbox).
- `-ngl 0` sem `--device none`: mesma falha (init tenta Metal no fit).
- `--device none -ngl 0 -no-cnv`: **CPU gerou** — saída bruta `Oiulv11`
  (completion crua, não é evidência semântica), parede 59,398 s, prompt-eval
  0,12 tok/s, geração 0,09 tok/s. CPU viável e impraticável neste sandbox.

Nenhuma conclusão semântica sai daí. Metal só fora do sandbox, pela coordenação:

```sh
pgrep -fl llama-server || true   # deve estar vazio
/opt/homebrew/bin/llama-bench --list-devices   # fora do sandbox: esperar "Metal: Apple M4"
/opt/homebrew/bin/llama-server -m /tmp/guto_local_models/gemma-4-12b-it-IQ4_XS.gguf \
  --host 127.0.0.1 --port 8000 -c 4096 -ngl 99 2>&1 | tee /tmp/guto_llama_metal_20261209.log
# em outro terminal, após "server is listening":
curl -s http://127.0.0.1:8000/health; echo
curl -s http://127.0.0.1:8000/v1/chat/completions -H 'Content-Type: application/json' \
  -d '{"model":"gemma-4-12b-it-IQ4_XS","messages":[{"role":"user","content":"Oi, tudo bem? Responda em uma frase."}],"max_tokens":32,"temperature":0}'
# Ctrl-C no terminal do servidor; repetir pgrep (deve voltar vazio)
```

Só com essa preflight medida faz sentido rodar, ex. (timeout definido pelo
p95 medido, nunca 240 s cego):
`python3 eval_local_incremental_fixed.py --eval-file data/guto_eval_independent.jsonl --port 8000 --model gemma-4-12b-it-IQ4_XS --label local_fixed_metal_pilot --out results_local_fixed_pilot.json --timeout 120`

## 5. Artefatos novos (nada original sobrescrito)

| Arquivo | sha256 (primeiros 8) | Linhas |
|---|---|---:|
| `eval_local_incremental_fixed.py` | `10f28aca` | 409 |
| `test_eval_timeout_fixed.py` | `3877f963` | 246 |
| `verify_lab_integrity.py` | `a69d2cd9` | 88 |
| `PROTOCOLO_COMPARATIVO_01.md` | `20b9e100` | 143 |
| `EVIDENCIA_MISSAO_01_20261209.md` | este arquivo | — |

Protocolo: braços A base / B Desiccated / C LoRA eventual, mesmo prompt e
temperatura 0; H2 novo congelado por hash (48 pareados na triagem, H3 ≥96
só para confirmar margem <15 p.p.); inválidos >10% = inconclusivo; falha
crítica de segurança desqualifica; orçamento só com throughput medido e
aprovação fechada; 0,36 unidades não são orçamento. **Nada foi executado.**

## 6. Floorplan / próxima decisão

`refresh.py check` foi tentado antes e depois: bloqueado pelo sandbox
(`PermissionError` em `.refresh.lock` fora do workspace) — não contornado.
Coordenação, fora do sandbox:

```sh
python3 "/Users/williandossantos/Projects/GUTO_FLOORPLAN_POC_20261112/current/refresh.py" check
python3 "/Users/williandossantos/Projects/GUTO_FLOORPLAN_POC_20261112/current/refresh.py" refresh --actor "Ember" --note "lab guto-intelligence-lab: avaliador corrigido isolado + 20 testes sintéticos OK; integridade manifesto/datasets/stage1a conferida; Metal/bind negados no sandbox (comandos Gate 0 fora); protocolo comparativo proposto sem execução; pendente: preflight Metal fora do sandbox e aprovação do protocolo/H2"
python3 "/Users/williandossantos/Projects/GUTO_FLOORPLAN_POC_20261112/current/refresh.py" check
```

Decisão necessária da coordenação/fundador: (1) executar Gate 0 fora do
sandbox ou indicar outro provedor interno aprovado; (2) aprovar o protocolo
e quem autoria o H2. Esta sessão permanece como a conversa única do
laboratório; nenhuma tarefa do lab está bloqueada em código meu.
