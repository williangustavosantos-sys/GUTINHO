# Missão 05 — Diagnóstico do load G1, patch mínimo e run c

Data: 2026-12-09 • Execução remota pelo ChatGPT; nenhum gasto/download/inferência
nesta sessão. Run b preservado (`OPERATOR_G1_20261209.log`, report e status).
Próximo run: **`g1-20261209-c`**. Orçamento operacional restante: **4,82 un**
(5,00 − 0,18 do run b). Sem treino, sem G2, sem troca silenciosa de modelo.

## 1. O que o run b provou (e o que não provou)

Taxa L4 real: **2,73 un/h** (lida com GPU atribuída). Parede assign→stop ≈5 min;
saldo imediato mostrou 197,95 (atualização atrasada) e o assentado foi
**197,77 (−0,18)** — lição: o delta final só vale após re-leitura assentada.
Hashes remotos, uploads, dirs, install (0,63 min) e VRAM (22,03 GiB) OK.
Versões: Unsloth 2026.12.5, Transformers 5.17.0, Torch 2.14.1+cu130,
Triton 3.8.0; xformers incompatível com esse Torch (fallback de atenção avisado).

A falha foi **no load** de `unsloth/gemma-4-12b-it` via `FastModel`, antes de
qualquer caso: `AmbiguousGlobalPerLayerAttributeError: 'head_dim' is a
per-layer attribute and may vary across layers`. **Zero resultados de
avaliação existem**: ausência de score não é reprovação semântica do modelo.

## 2. Diagnóstico

O Transformers 5.17 passou a barrar a leitura global `config.head_dim` quando
o atributo é definido por camada (`config.per_layer_config[i].head_dim`) e
pode variar. A arquitetura Gemma4 do repo tem configuração por camada; algum
código do caminho de load leu o valor global como se fosse único. Quem leu —
patch do Unsloth ou modeling do Transformers — **não é recuperável do run b**:
a fase capturava só `tipo: mensagem`, sem traceback. Por isso o patch captura
`error_traceback_tail` no status: no run c, o frame culpado decide o próximo
movimento sem chute.

Hipotese ordenada, com o teste que a refuta embutido no run c:
1. **Patch Unsloth lê `head_dim` global** (provável): contornar o Unsloth no
   eval (Path A abaixo) resolve; traceback, se aparecer, apontará unsloth/.
2. **Modeling do Transformers lê global**: Path A falha igual, com traceback
   em transformers/ apontando o lugar; aí o lever é pin de versão (abaixo).
3. **`max_seq_length` recalcula algo global no Unsloth**: só se cogita depois
   que 1–2 forem lidas no traceback; não gastar tentativa às cegas nisto.

`allow_global_per_layer_attribute_access=True` sem prova repetiria o valor
global para camadas heterogêneas: mascararia o erro corrompendo head_dim de
parte das camadas. Só é aceitável com **homogeneidade provada no config**.

## 3. Patch (mínimo, em run_guto_colab_lean.py; mesmo modelo, mesma avaliação)

Ordem nova em todo load: **config.json primeiro (KBs), decisão, só então pesos**.
`fetch_and_validate_config` baixa apenas `config.json`, extrai
`per_layer_config[].head_dim`, presença de `quantization_config` e conclui:

| Prova no config | Loader | Por quê |
|---|---|---|
| `head_dim` heterogêneo | **Transformers nativo** (`load_arm_transformers`) | Unsloth/global usaria valor errado; caminho nativo é o único que não assume homogeneidade |
| Por-camadas homogêneo | Unsloth + `allow_global…=True` | Valor global = único valor real; prova registrada no status |
| Sem `per_layer_config` | Unsloth como antes | Guarda não se aplica |

Path A mantém o mesmo repo `unsloth/gemma-4-12b-it`, tokenizer do mesmo repo
(mesmo chat template/ferramentas), greedy `do_sample=False`, 220 tokens, 3
rounds e os mesmos 16 casos/checks. Quantização: se o repo trouxer
`quantization_config` embutida, ela é respeitada; senão BitsAndBytes nf4
explícito (registrado no status). Classe Auto: tenta
`AutoModelForCausalLM` e cai para `AutoModelForImageTextToText` só com o erro
registrado; `sdpa`→`eager` idem, uma vez. `trust_remote_code=False` sempre.
Status agora grava `config_report` (decisão antes dos pesos), `env`
(versões via metadata) e, em erro, `error_traceback_tail`.

Testes sintéticos novos (`test_lean_loadpath.py`, 15): análise de config
hetero/homo/dict, decisão (heterogêneo **nunca** usa o atalho), quantização
embutida vs explícita, downloader pedindo só `config.json`, traceback em
`error_record`, e loader nativo com módulos falsos (causal, fallback de
classe, fallback sdpa→eager). Total da suíte: **71/71**. Nada foi baixado ou
inferido localmente; pesquisa externa foi impossível daqui (DNS do sandbox
não resolveu huggingface.co; sem transformers/unsloth locais) — os fatos do
config serão lidos pela validação remota do próprio run c, antes dos pesos.

## 4. Dependências e riscos registrados

| Item | Run b (provado) | Risco/observação |
|---|---|---|
| Unsloth / Transformers / Torch | 2026.12.5 / 5.17.0 / 2.14.1+cu130 | Par que falhou; Path A não usa Unsloth no eval |
| bitsandbytes/accelerate | presentes via install do Unsloth (versões agora gravadas no status) | Se faltarem, Path A falha rápido com traceback; corrigir com pin exato na sessão seguinte, sem repetir load cego |
| xformers | incompatível com Torch 2.14 (aviso no log) | Não afeta Path A (sdpa/eager do Transformers) |
| Classe Auto errada | — | Fallback único registrado; classe usada vai ao status |
| Quantização dupla | — | Embutida tem precedência; explícita só na ausência dela |
| Download de pesos | repetido a cada VM efêmera sem Drive (~0,15–0,25 un/ tentativa falha rápida observada) | Config-first evita pagar download quando a decisão já aborta |

Se o Path A falhar com o mesmo `AmbiguousGlobalPerLayerAttributeError`, o
traceback dirá o arquivo; o próximo lever é **um** pin por tentativa
(transformers da geração anterior à guarda, mantendo o mesmo modelo), nunca
os dois loaders ao mesmo tempo nem o atalho global sem homogeneidade.

## 5. Comando do run c (operador, fora do sandbox) e critérios

```sh
cd /Users/williandossantos/Projects/guto-intelligence-lab
python3 OPERATOR_G1_20261209_C.py   # run-id g1-20261209-c, teto operacional 4,82 (parede limitada a 40 min ≈1,82 un @2,73/h)
```

Sucesso: `status.json` com `config_report` + `env`, `results_base.json` com
contagens válido/inválido, downloads rc=0, stop confirmado, assignments 0 e
delta **assentado** (reler `colab usage` após ≥60 s do stop) dentro de 4,82.
Falha de load/config: abortar sem retentar igual; guardar
`error_traceback_tail` — ausência de resultados continua sendo falha de
execução (`invalid_execution` de sessão), jamais nota semântica. Stop: o
watchdog do operador mantém o teto de parede de 40 min e a confirmação de
liberação do run b; delta imediato zero não encerra a contabilidade.
