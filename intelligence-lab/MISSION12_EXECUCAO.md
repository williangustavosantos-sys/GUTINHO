# Missão 12 — Tunix/AutoFinetune: diagnóstico de sessão, correções e prontidão de execução

Ordem do fundador cumprida no que esta sessão permite; execução remota real
**não** ocorreu daqui (bloqueio provado abaixo). Nenhum gasto, tab ou ponte nova.

## Diagnóstico da sessão (por que YOLO da UI não basta)

- UI YOLO ≠ sandbox liberado: nesta sessão o bash continua sandboxed
  (escrita fora do lab negada no log do CLI; escalonamento recusado pela
  política de lançamento; DNS não resolve github/huggingface/npm).
- CLI Colab: quebra antes de autenticar (`PermissionError` em
  `~/.config/colab-cli/colab.log`; keychain −50 com HOME em /tmp — Missões 03/11).
- MCP oficial `colab-guto`: `stdio connection is closed` (invocado de novo
  nesta missão; servidor não relançado pelo harness).

**Comando exato de retomada da MESMA sessão com rede/sandbox liberados**
(do diretório do lab; flags raiz valem antes/depois de `resume`):
```sh
cd /Users/williandossantos/Projects/guto-intelligence-lab
muse --disable-sandbox --disable-approval resume copper-zosma
```
Alternativa já provada (run b): Terminal comum autenticado.

## Correção concreta do erro do operador v4 (HTTP 500 no upload)

`OPERATOR_TRAIN_V4.py` agora prepara a árvore remota via `colab exec -f`
(`os.makedirs` em `/content/guto_run`, `/content/guto_data`,
`.../teacher_corpus_v2`) **antes** de qualquer upload e confere sha256 de
cada arquivo depois (assert por arquivo). O upload direto para diretório
inexistente não se repete.

## (1) FunctionGemma 270M / Tunix — NÃO executado (bloqueio duplo)

Fontes Tunix/AutoFinetune **não existem neste disco** e o DNS impede baixar
(github.com ENOTFOUND, conferido). Sem o fonte oficial não escrevi API do
Tunix de memória. Pronto localmente: `data/functiongemma_smoke_cases.jsonl`
(10 casos operacionais com schemas reais do catálogo: alternativas, intake,
substituição, sem-ação, silêncio, multi-intenção, pendente pós-readback,
alergia bloqueada, conclusão com citação, ambíguo). Ação mínima: coordenação
baixa `google/tunix`+`google/autofinetune` para `references/` e a sessão é
relançada com o comando acima; então smoke TPU v5e-1 (ou GPU equivalente)
roda sem alegar companheiro completo — benchmark de função apenas.

## (2) E4B completo — caminho provado pronto, execução bloqueada só pela sessão

Notebook v4 (Transformers condicional + BNB4 eager do run baseline provado)
+ operador corrigido com preparo/hash. Comando no terminal autenticado:
`python3 OPERATOR_TRAIN_V4.py --execute` ou, relançada a sessão acima,
execução direta por mim com timer duro, downloads e reload. Custo esperado
pela taxa conhecida (2,73/h): ~0,7–1,4 un; saldo informado 197,33.

## (3) AutoFinetune — scaffold aplicado ao lab

`experiments/guto_autofinetune/{program.md,run.py,make_splits.py,results.tsv}`:
split por episódio (treino 81 = semana Rafa íntegra+alternativas; dev 14 =
italiana+inglesa; DPO treino 79; holdout16 só final), fila de parâmetros/
seeds, critérios eliminatórios (falsa mutação, segurança/autoridade/
privacidade, XP duplicado) e log tabular. `run.py` validado localmente
(SPLITS_OK, holdout sha OK). Upstream real ainda pendente de download —
o scaffold é adaptação nossa declarada, não cópia.

## (4) GRPO multi-turno — especificado, não iniciado

Critérios e recompensas por estado pós-readback estão no `program.md`;
nenhum ambiente GRPO foi criado antes de SFT real aprovado (etapa 2 manda).
Capacidade v6e-1 vs exemplo v6e-8 continua a verificar na execução.

Suíte local: 100/100 testes. Originais e evidências preservados.
