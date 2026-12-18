# PROVENANCE — Workout Splits (vendor/workout-splits)

- **Fonte:** https://github.com/SaikiranMadupoju/workout-splits (Workout Splits — "trainwithmk")
- **Revisão vendorizada:** `d41474a9763593c5a495b58a9a116a0e8c028f52` ("1.3.0")
- **Licença:** MIT (Copyright (c) 2026 Saikiran Madupoju) — arquivo `LICENSE` copiado verbatim.
- **Autorização específica do fundador (Will), 2026-12-18 13:43 (Europe/Rome):**
  "Autorizo as 4 fontes: Workout Splits, MoveYourBody, Workout Free Videos e Wger" —
  ciente do alerta de risco de execução, autorizou copiar, executar e importar os
  componentes compatíveis das quatro fontes.

## Arquivos copiados BYTE-IDÊNTICOS (sha256 conferido contra o clone)

| Arquivo | sha256 |
|---|---|
| `js/engine.js` | `7a1d5524185baca38afc9a766a2cb5ea6e9c96f07305cb3a7b31a0cb0c23c2e4` |
| `js/data/exercises.js` | `90b20652ad3378680ceb6d9c9dd50b400602fa8a29e37709eba402d82ae6a84a` |
| `js/data/splits.js` | `5a5205f951c4f8ec886cab020bacb07008ff05d75d7249b5b47eb525036a423c` |
| `LICENSE` | `23e3d3545c2c1f6eecf01a54c293e934c3136ae0d8f1866df37f046f09f450dc` |

NÃO copiados: `js/data/movement.js` (conteúdo de HIIT/Pilates/longevidade do app
deles, não é o motor de programação), `js/data/conditions.js` e
`js/data/demos.js` (não são referenciados por `engine.js`/`splits.js` no caminho
de decisão), nem a UI (HTML/CSS) do projeto.

## O que está conectado (fronteira: `lib/guto-workout-splits-adapter.ts`)

- `WS.engine.recommend` + `WS.engine.buildPlan` decidem a programação de
  2–6 dias/semana do GUTO sobre o **catálogo unificado pré-filtrado** (o
  adaptador substitui `WS.EXERCISES` pela tradução do pool prescritível do
  GUTO e `WS.SPLITS` pela lista filtrada abaixo, só durante a chamada).
- Divisões FORA da borda (nunca apresentadas ao motor): `strength-5x5`,
  `strength-531` e `gvt` — os esquemas delas são progressão de CARGA
  (5×5 "add 2.5 kg", ondas %TM do 5/3/1, GVT "60% of 1RM"), e o GUTO não
  prescreve carga (contrato de treino v1.2); `specialization` — exige uma
  área de foco que a Fachada do GUTO não coleta.
- A borda descarta qualquer texto de progressão de carga dos esquemas e
  converte séries/reps/descanso das strings da fonte para os tipos
  numéricos do GUTO; todo exercício nasce `loadPending`, sem kg.
- O `gender` do perfil é fixado na borda: na fonte ele só altera strings
  cosméticas de descanso de isolados; fixado, sexo nunca muda o programa
  (contrato GEN-2 do GUTO).
