# GUTO Lab — Colab enxuto recuperável: diagnóstico, orçamento proposto e abortos

Data: 2026-12-09 • **Proposta para aprovação. Nada foi provisionado, baixado,
instalado ou executado em GPU.** Script novo:
`run_guto_colab_lean.py` (743 linhas, sha256 `419ffc92…`); testes:
`test_colab_lean.py` (199 linhas, `c7dcc251…`). One-shot anterior preservado
sem edição (sha256 `0eebfbdd…` inalterado), assim como datasets, manifesto e
resultados. Nenhuma inferência/benchmark local foi feita nesta rodada.

## 1. Por que 1,64/2 unidades viraram zero treino (causa no código)

| # | Causa | Evidência no one-shot |
|---|---|---|
| 1 | Tudo numa sessão GPU só, treino por último: install → download/load base 12B → eval 1A (16 casos) → download LoRA → eval 1B → só então SFT (3 épocas) → evals 3C/3D | L226–228, L360, L364, L375–376, L387–440 |
| 2 | Teto padrão de 18 min para esse pipeline inteiro; guarda só checada entre casos/fases — install, download e load não são interrompíveis por ela | L186, L297, L372, L388; handler L69–73 só seta flag |
| 3 | Persistência só em `/content` (VM efêmera): out-dir e bundle locais, **sem Drive**; restart repaga install+download inteiros | L187, L192; `drive.mount` ausente no arquivo |
| 4 | Bundle exclui checkpoints de treino; resultados em RAM até o fim da suíte/estágio (kill no meio = perda total do estágio) | L103, L111, L294, L366 |
| 5 | `generate` sem proteção por caso: 1 exceção/OOM derruba a suíte inteira | L284–290, L309 (sem try) |
| 6 | Custo repetido de export: re-hash + re-tar de tudo após cada estágio, dentro da janela paga | L368, L385, L427, L435, L446 |
| 7 | Sem preflight grátis: GPU era ligada antes de validar ambiente/disco/cotas | instalação começa em L219 sem etapa $0 separada |

A repartição exata das 1,64 entre install/downloads/evals **não é recuperável**:
os timings viviam em `status.json` dentro da VM perdida. O que o código prova
é o mecanismo: as fases pagas iniciais podiam consumir o teto inteiro antes
do primeiro passo de treino, sem deixar artefato durável.

## 2. Desenho lean (o que muda)

Uma sessão GPU = **um braço só** (`--arm base|desiccated`), sem treino junto.
Fases: `validate` ($0, local ou CPU) → `preflight` (CPU no Colab, $0: sha,
Drive, escrita de prova) → `gpu-eval` (GPU, teto de parede próprio) →
`train` (bloqueado por flag+env+aprovação separada). Durável no Drive em
`GUTO-Lab/runs/<run-id>/`: `results_<arm>.json` regravado **a cada caso**
(escrita atômica), `status.json` com timings por fase; caches `hf_cache/` e
`pip_cache/` no Drive (restart não repaga modelo/pacote). Retomada: mesmo
`--run-id` reutiliza válidos, reexecuta inválidos. Exceção de geração vira
`invalid_execution` e o loop continua — semântica idêntica à do avaliador
corrigido local (teste cruzado incluso). Ao terminar, o script grava o status
e instrui desconectar; disconnect automático é best-effort com
`GUTO_COLAB_DISCONNECT=1` (o botão continua sendo o controle primário).

## 3. Orçamento proposto (parede é o teto duro; unidades derivam da taxa lida)

Taxa units/hora da GPU **não é conhecida de antemão**: o operador lê na UI do
Colab no lançamento e passa `--units-per-hour`; projeção = teto_min ÷ 60 × taxa
(gravada no `status.json`). **Não iniciar se a projeção no teto passar do
teto de unidades aprovado abaixo.**

| Sessão | Teto de parede (script) | Teto de unidades proposto* | Conteúdo |
|---|---:|---:|---|
| validate/preflight | 0 GPU | 0 | hashes, Drive, cotas |
| G1 base, cache frio | **35 min** (`--max-wall-minutes 35`) | **0,75 un** | install ≤10 + download/load ≤13 + eval 16 ≤12 |
| G1 base, cache quente (retomada) | **17 min** | 0,40 un | install ≤2 + load ≤3 + eval ≤12 |
| G2 Desiccated (mesclado), frio | **35 min** | **0,75 un**, só após G1 revisado | download/load ≤13 + eval ≤12 + buffer |
| train | sem número | sem número | só com throughput medido no G1 + dataset expandido + aprovação própria; as 0,36 restantes **não** são este orçamento |

\* Proposta para o fundador aprovar/ajustar. Referência: a tentativa anterior
queimou 1,64 sem treino fazendo estritamente mais (2 downloads, 4 suítes,
treino e re-exports). G1 faz menos, uma vez, com cache. Se a taxa lida fizer
35 min projetarem >0,75 un, preferir reduzir o item, não estourar o teto:
rodar `--limit-cases 6` como smoke pago antes dos 16 (o load já foi pago na
sessão; os 6 casos dizem se runtime/semântica estão sãos).

## 4. Critérios de abortar (automáticos no script + ação do operador)

Automáticos: sha divergente (antes de instalar); sem CUDA ou VRAM <20 GB
(antes do load); Drive ausente em gpu-eval/train; parede ≥ teto → salva
parcial e encerra; **≥4 inválidos nos 6 primeiros casos → aborta o braço**
(runtime inconclusivo: corrija a causa, não queime os 16); falha de escrita.
Do operador: taxa projetada acima do teto aprovado → nem ligar a GPU;
unidades caindo rápido demais na UI → desconectar já (o parcial está no
Drive por construção); quota de Drive/cache estourando no preflight →
resolver antes da GPU. Após qualquer aborto: reler `status.json` para
decidir retomar (quente) ou corrigir — nunca repetir sessão fria cega.

## 5. Roteiro do operador (quando aprovado)

1. Drive: subir `run_guto_colab_lean.py` e `data/guto_pilot_train.jsonl` +
   `data/guto_eval_independent.jsonl` para `GUTO-Lab/` (manter nomes/hashes).
2. Runtime **CPU**: `python3 run_guto_colab_lean.py --phase preflight --run-id lean1` ($0).
3. Ler units/hora da GPU L4 na UI; conferir projeção do teto (passo §3).
4. Runtime **GPU L4**: `python3 run_guto_colab_lean.py --phase gpu-eval --arm base --run-id lean1 --max-wall-minutes 35 --units-per-hour <taxa lida>` (acrescentar `--limit-cases 6` se quiser smoke antes dos 16 completos).
5. Ao fim/aborto: desconectar na hora; ler `runs/lean1/results_base.json` e `status.json` do Drive; coordenação decide G2 ou correção. Treino continua dissociado (Gate 4 do protocolo anterior).

## 6. Validação feita aqui (leve, $0, sem modelo/GPU/rede)

- `py_compile` OK; `--phase validate` exit 0 com hashes 24/16 conferidos e
  plano de orçamento impresso (`projected_units` null sem taxa; com
  `--units-per-hour 2.0` → G1 frio = 1,167, exibindo o formato da projeção).
- `python3 -m unittest test_colab_lean`: **15/15 OK** — sha antes de tudo,
  parser reusado do one-shot, salvar-por-caso, exceção vira inválido e
  continua, retomada sem re-gerar válidos, abortos de parede e de
  runtime-inconclusivo, equivalência de resumo com o avaliador corrigido,
  recusas de train sem dupla aprovação e de gpu-eval fora do Colab.
- Regressão: `test_eval_timeout_fixed` 20/20 e `verify_lab_integrity.py`
  ALL OK; hashes dos originais inalterados. Limite honesto: parsing de chat
  template, Unsloth e TRL contra versões reais do Colab **não** foram
  exercitados aqui (seriam execução paga) — por isso o smoke de 6 casos no
  roteiro antes dos 16.

**Pedidos de aprovação:** (a) tetos de parede/unidades da tabela §3 por
sessão; (b) quem opera e quem lê o `status.json` entre G1 e G2; (c) manter
treino fora até Gate 4 com dataset expandido. Sem esses três, o próximo
passo correto é nenhum: não ligar GPU.
