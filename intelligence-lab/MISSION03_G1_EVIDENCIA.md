# Missão 03 — G1 Colab: bloqueio de ambiente + pacote pronto para operador

Data: 2026-12-09 • Teto autorizado: **0,75 unidade TOTAL** (incl. provisão/setup),
sem treino, sem G2. Run-id reservado: **`g1-20261209-a`** (não executado).
Sessões planejadas (não criadas): `guto-g1-20261209-a-cpu`, `guto-g1-20261209-a-gpu`.

## Saldo — antes/depois, com fonte de cada número

- **Antes (informado pelo fundador, não verificado por mim):** 197,95 unidades,
  taxa 0,00/hr, zero assignments.
- **Depois (por mim):** nenhuma sessão foi criada e nenhum gasto foi feito
  nesta sessão. A releitura do saldo aqui é impossível pela mesma causa do
  bloqueio abaixo; portanto o "depois" está **não verificado**, não inventado.

## Bloqueio 1 — o CLI não autentica dentro deste sandbox (provado, 3 tentativas)

1. `colab usage` (HOME real): quebra em `setup_logging` —
   `PermissionError: [Errno 1] Operation not permitted:
   '/Users/williandossantos/.config/colab-cli/colab.log'` (log hardcoded em
   `common.py:247`, fora das raízes graváveis do sandbox).
2. Retry com escalonamento sancionado: `launch policy forbids unsandboxed
   execution` (política de lançamento desta sessão; não contornado).
3. `HOME=/tmp/guto-colab-home` + OAuth explícito + `--config` em `/tmp`
   (dentro das raízes permitidas): `Could not read the OAuth token from the
   OS keyring (Can't get password from keychain: (-50, 'Unknown Error'))` →
   cai no fluxo OAuth interativo → `EOF when reading a line`.
   Verificações de apoio: `~/.config/colab-cli/token.json` ausente; ADC em
   arquivo (`application_default_credentials.json`) ausente em
   `~/.config/gcloud/`. Sem keychain, sem token legado e sem ADC em arquivo,
   não há autenticação possível daqui. Cliente **não** foi instalado/atualizado.

## Bloqueio 2 — taxa da GPU não existe antes do assign (lido no fonte do CLI)

- `colab usage` reporta a **taxa corrente da conta** (soma das assignments
  ativas, `consumption.py`): parado, é 0,00/hr — é o que o fundador viu.
  Não há taxa por variante (L4/T4) pré-assign nos modelos de resposta.
- `colab run --timeout` é silêncio sem saída, **não** teto de parede:
  script falante o contorna. Logo, garantia de 0,75 só é construível assim:
  assign → ler taxa real → parede restante = (0,75 − margem)/taxa − provisão
  medida desde o assign → timer local com `colab stop` no prazo duro.
  Foi exatamente esse o mecanismo implementado (abaixo); ele só pode rodar
  onde o CLI autentica.
- CPU gratuita: **não comprovada aqui** (nenhuma sessão pôde nascer). O
  procedimento do watchdog a prova empiricamente antes da GPU — taxa deve
  permanecer 0,00/hr com a CPU atribuída e o saldo deve terminar igual;
  qualquer cobrança aborta antes da GPU (com a sessão CPU parada no ato).

## O que foi implementado e provado localmente ($0, sem modelo/GPU/rede)

- `run_guto_colab_lean.py` (753 linhas, sha256 `267b90f2…`): ganhou
  `--skip-drive-mount` (fallback `/content` + download) mantendo Drive como
  padrão; `--phase validate` exit 0 nos datasets atuais.
- `colab_g1_watchdog.py` (329 linhas, `05ca8e89…`): orquestra
  usage→CPU(prova grátis)→stop→usage→GPU L4→taxa real→orçamento→timer duro→
  exec (1 braço, sem treino)→downloads→stop→usage final com delta vs teto.
  `--dry-run` imprime o plano completo sem executar (conferido com taxa fake).
- Testes: `test_colab_g1_watchdog.py` (184 linhas, `368a84f9…`) +
  `test_colab_lean.py` (16) + `test_eval_timeout_fixed.py` (20):
  **50/50 OK**, incluindo runner falso com relógio: CPU cobrada aborta antes
  do upload, taxa zero recusa, timer ancorado no assign (uploads descontam),
  breach >0,75 é reportado, stop sempre chamado nos finally.
- Originais preservados: one-shot `0eebfbdd…`, manifesto/datasets/resultados
  inalterados (`verify_lab_integrity.py` ALL OK nesta rodada).

Limite honesto: mount de Drive dentro da VM via kernel headless e o chat
template real do Unsloth seguem não exercitados (exigem a sessão paga). O
modo `--drive-mode` do watchdog persiste tudo no Drive; se o mount exigir
interação e falhar, a sessão cai cedo (custo: provisão+uploads) e o operador
repete **sem** `--drive-mode` com run-id novo — evidência baixa via download.

## Comandos exatos para o operador (Terminal comum, fora do sandbox)

```sh
cd /Users/williandossantos/Projects/guto-intelligence-lab
colab usage; colab sessions            # conferir 197,95 / 0 assignments
python3 colab_g1_watchdog.py --dry-run --phase all --run-id g1-20261209-a --fake-rate 1.5
python3 colab_g1_watchdog.py --phase all --run-id g1-20261209-a --drive-mode
colab sessions                          # deve voltar vazio ao fim
```

Saídas esperadas em `guto-intelligence-lab/`: relatório JSON do watchdog no
stdout, `preflight_proof_g1-20261209-a.json`,
`g1_results_base_g1-20261209-a.json`, `g1_status_g1-20261209-a.json`.
No Drive (modo drive): `GUTO-Lab/runs/g1-20261209-a/` com os mesmos arquivos
e caches `hf_cache/`/`pip_cache/`. Critério de aceite da missão pelo operador:
`cpu_cost_delta == 0`, `gpu_cost_delta <= 0.75`, `within_cap == true`,
assignments finais = 0. Qualquer desvio: parar de insistir e relatar com
este arquivo + o JSON do watchdog. Nenhum outro gasto está autorizado.
