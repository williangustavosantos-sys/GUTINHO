# Missão 04 — Revisão do watchdog G1: correções e decisão necessária

Data: 2026-12-09 • **Nenhuma chamada remota, GPU/CPU Colab ou gasto foi feito.**
Saldo confirmado pelo fundador: 197,95 unidades, zero assignments (reexecutou
os 50 testes anteriores: verdes). Watchdog anterior **não autorizado** — não
foi executado. Este documento corrige os defeitos apontados e substitui
operacionalmente a Missão 03 (preservada). Arquivos: `colab_g1_watchdog.py`
449 linhas sha256 `b8110ee8…`, `test_colab_g1_watchdog.py` 314 linhas
`0a1f9d99…`. Regressão total: **56/56 testes** (20 watchdog + 16 lean + 20 fixed).

## 1. Defeito → correção → teste adversarial

| Defeito auditado | Correção mínima | Teste que prova |
|---|---|---|
| `new`+uploads antes do timer | Timer de provisão armado **antes** de qualquer `new`; timer duro (âncora no assign) armado antes dos uploads | ordem ARM<new nos eventos; delays [240, 1560] ancorados em t0 |
| Timer cancelado antes dos downloads | Cancelamento só no `finally`, **após** downloads e stop confirmado | índice do download < índice do cancelamento |
| `subprocess.run` sem timeout | Todo comando com timeout (usage 60, new 240, upload 600, download 300, stop 120, exec limitado); `TimeoutExpired`→rc 124 | runner falso grava timeouts; timeout real simulado retorna 124 |
| `_upload_all` ignora rc | `run_checked` em upload/download/new: rc≠0 aborta (stop no finally) | falha forçada de upload/exec aborta a CPU |
| `cpu_preflight` ignora rc e prova | Prova baixada e **verificada**: marcador de persistência exato, sha256 dos datasets conferidos contra os arquivos locais, mount exigido no modo Drive (registrado no modo skip) | marcador adulterado aborta; mount falho aborta só no Drive |
| Wrapper engole `SystemExit` | Wrapper re-lança `SystemExit`/exceção; watchdog exige marcador `LEAN_EXIT_CODE` e trata ausência/não-zero como `gpu_exec_failed` (baixando parciais mesmo assim) | marcador ausente e código 1 marcados; wrapper contém `raise` |
| `stop` não confirma liberação | `_stop_and_confirm`: poll de `assignments==0`; CPU não confirmada **impede** a GPU; GPU sinaliza `release_unconfirmed_*` | polls falsos → flag/raises nos dois fluxos |
| CPU presumida grátis | CPU tratada como faturável: timer antes do `new`, taxa lida com ela atribuída, delta de saldo exigido == 0 | taxa CPU >0 aborta antes de qualquer upload |

## 2. Cotação pré-assign / limite do provedor: NÃO EXISTE no CLI (pesquisado)

Varredura no código instalado (`client.py`, `consumption.py`, `commands/*`,
`README.md`, `SKILL.md`): o único dado tarifário é `consumptionRateHourly` de
`GET /tun/m/ccu-info` — a taxa **corrente da conta** com assignments ativas.
`PostAssignmentResponse` não traz taxa; `colab run/new` não têm estimativa,
preço por variante nem limite de unidades; `--timeout` é silêncio, não parede.

**Conclusão explícita: garantia absoluta de ≤0,75 unidade é impossível** sem
um teto tarifário superior verificável **antes** de provisionar, porque a
taxa só é revelada depois do assign — e o assign já é faturável (`colab new`
aloca VM faturável, SKILL.md). O timer de provisão (240 s) limita **duração**,
não unidades: a exposição préleitura é `taxa × segundos_até_a_leitura`, com a
taxa desconhecida até então. Nenhum código local muda isso.

## 3. Alternativas e decisão necessária (sem promessa de garantia)

- **A — Risco medido explícito (recomendado se G1 for agora):** o fundador
  aceita por escrito o teto *operacional* de 0,75 **medido por delta de
  saldo**, com janela de provisão ≤240 s, timer duro ancorado no assign,
  stop confirmado e relatório de breach se ocorrer. O resíduo inevitável é
  a provisão até a primeira leitura da taxa (segundos na prática, gasto
  reportado com transparência, nunca escondido). Se `taxa × janela` já
  projetar perto do teto, o watchdog aborta sem executar a avaliação.
- **B — Alternativa oficial gratuita:** runtime gratuito pela UI web do
  Colab (sem unidades Pro), fora deste CLI. Sem garantia de disponibilidade
  de L4 nem de limites de uso da plataforma; execução manual do operador.
- **C — Não executar:** manter dry-run local até existir teto tarifário
  verificável no provedor/conta. Custo zero, G1 adiado.

**Decisão necessária do fundador:** escolher A, B ou C. Sem essa escolha, o
estado correto é nenhum: não ligar GPU, não repetir preparação. Escolhido A,
um único comando externo (já validado em dry-run) executa CPU→GPU→stop com
todas as travas acima e reporta o delta real contra 0,75.
