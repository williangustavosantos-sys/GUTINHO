# PROVENANCE — OpenGym Coach (módulos originais)

- **Fonte:** https://github.com/DuarteSantos8/openGym
- **Revisão copiada:** `1160bc003c7f568482331a089dcba18e6a472036` (clone local de 2026-12-18, branch main)
- **Licença:** GNU AGPL-3.0 (arquivo `LICENSE` copiado verbatim da raiz do repositório). Registro conforme a decisão do fundador de 2026-12-18: licenças GPL/AGPL não são descartadas automaticamente; a revisão comercial ocorre quando o produto estiver funcional e houver decisão de distribuição.
- **Autorização específica do fundador (2026-12-18 11:25, Europe/Rome):** "Autorizo: copiar, executar e importar os módulos do OpenGym original" — dada ciente do alerta automático de risco de execução, nos mesmos termos do precedente do Routine Engine (2026-12-18 00:19).
- **Integridade:** todos os arquivos abaixo foram conferidos byte a byte (sha256) contra o clone no ato da cópia — idênticos. Qualquer alteração futura em arquivo vendorizado deve ser registrada neste documento ANTES de ser feita.

## Arquivos copiados (byte-idênticos)

| Arquivo | Papel |
|---|---|
| `frontend/src/lib/exercise-substitutes.js` | Famílias de substituição revisadas + ranking de substitutos relacionados |
| `frontend/src/lib/active-exercise-swap.js` | Semântica de troca em sessão ativa (nunca reetiquetar trabalho registrado) |
| `frontend/src/lib/swap-plan.ts` | `freeSwapConfig`: a dose de abertura do substituto (séries/reps/descanso do slot; carga nunca herdada) |
| `frontend/src/lib/coach-adapt.js` | Aplicador de adaptações do Coach na sessão deles (ver compatibilidade) |
| `frontend/src/lib/programmes.js` | Programas multissemana/rotação deles (ver compatibilidade) |
| `frontend/src/lib/progression.ts` | Políticas de progressão de CARGA deles (ver compatibilidade) |
| `api/coach/core/validate.js` | Validação estrutural fechada de alterações (plano/revisão/adaptação) |
| `api/coach/core/context.js` | Análise de contexto: `muscleLoad` (volume/recuperação por músculo) etc. |
| `api/coach/core/library.js`, `library-data.js`, `glyphs.js`, `ask-actions.js` | Dependências internas de `validate.js`/`context.js` |
| `api/coach/prompts/review.md`, `adapt.md` | Prompts de referência da revisão/adaptação deles |

## O que está CONECTADO e executando no GUTO (via `lib/guto-opengym-coach.ts`)

1. **`relatedSubstitutes` / `suggestedSubstitutes`** (exercise-substitutes.js, sem dependências): ranking oficial de `suggestExerciseSubstitutes` no catálogo — os filtros de segurança/mídia/validação continuam do GUTO; a ORDEM vem do algoritmo original.
2. **`swapActiveExercise`** (active-exercise-swap.js): decide a colocação da troca dentro de `swapWorkoutExercise` — sem séries registradas, substitui no lugar; com séries registradas, exige confirmação explícita e INSERE o substituto ao lado do original (o trabalho registrado nunca muda de dono). O arquivo e importado estaticamente pela fronteira; as funcoes-folha que ele importa (`supersetUnits`/`unitOf` de `./history.ts`, `hasCompletedWork` de `./workout-model.ts`) sao supridas por ADAPTADORES DE INTERFACE do GUTO vendorizados nesses caminhos (arquivos autorais do GUTO, NAO do OpenGym — ver a secao de adaptadores abaixo), sobre o formato de entrada que a fronteira constroi (grupos = `blockId` do GUTO; serie registrada = `done`). O algoritmo de decisao e o original, sem edicao. (A primeira ligacao era um carregador por leitura de arquivo + avaliacao em memoria; ela quebrava o bundle do Next — `node:fs` nao existe no cliente — e foi substituida pela ligacao estatica.)
3. **`freeSwapConfig`** (swap-plan.ts): calcula a dose de abertura do substituto inserido (séries/reps/descanso do slot quando o modo de trabalho coincide; a carga nunca é herdada). E importado estaticamente pela fronteira (o Next/tsx transpila o TypeScript); `pickedExerciseConfig`/`modeOf`/`isPerSide` sao supridos pelo adaptador de interface do GUTO em `./history.ts`, com a configuracao de abertura provida pelo chamador da troca sobre os dados do catalogo/KB do GUTO.
4. **`validateAdapt`** (validate.js + dependências vendorizadas): validação estrutural original de toda troca de exercício em sessão viva dentro de `swapWorkoutExercise` — lista fechada de tipos de alteração, uma alteração por exercício, séries totalmente registradas intocáveis, substituto fora da sessão e presente no catálogo (via `ctx.customIds`). O tipo `weight` do vocabulário deles NUNCA é emitido pela fronteira: o GUTO não aplica alteração de carga por esse caminho (a carga segue as regras próprias de `swapWorkoutExercise`). Equipamento continua sendo autoridade do GUTO (a fronteira não delega essa checagem ao LIBRARY deles).
5. **`muscleLoad`** (context.js): análise original de volume/recuperação por músculo (séries em 7d, média semanal de 4 semanas, últimas 72h, dias desde o último treino) alimentada pelo histórico de feedback do GUTO através do ponto de extensão `customEx` do próprio código original (bp = músculo do catálogo enriquecido). O resultado é gravado em `WeeklyCycleReport.recoveryByMuscle` no fechamento semanal — INSUMO oficial da revisão; a DECISÃO continua exclusivamente do `closeWeeklyCycle` do GUTO.

## O que foi vendorizado mas NÃO está no caminho de decisão (com o motivo)

- **`progression.ts`** — o núcleo é prescrição automática de carga (incrementos, deload por peso, 1RM, Wendler/DUP), contratualmente excluído no GUTO (a carga é do usuário ou do profissional; evolução é estrutural). Depende ainda de ~15 módulos internos de estado deles. As constantes de densidade dele (passo de 15s, piso de 45s) coincidem com a alavanca de densidade que o fechamento semanal do GUTO já aplica. Preservado para referência e auditoria; nenhuma função dele decide treino no GUTO.
- **`programmes.js`** — programas multissemana ancorados em políticas de carga/rotação deles (importa `onerm.ts`, `rotation.js`, `queue.ts`, `format.ts`, `i18n-core.ts`); a organização semanal do GUTO é do motor de programação + camada de organização própria. Incompatível como código de decisão sem importar o modelo de estado inteiro deles.
- **`coach-adapt.js`** — aplicador de adaptações inseparável da maquinaria de sessão deles (`session-start.js`, `supersetFlow.js`, `plates.ts`, `warmup-snap.js`, `ex-unit.js`, `session-noprog.js`...). O CONTRATO de adaptação que ele serve é o mesmo que `validateAdapt` (conectado) impõe; a aplicação no GUTO segue o motor de comandos próprio, que é onde vivem autoridade, cards e auditoria do GUTO.
- **`api/coach/prompts/*.md`** — prompts para um LLM propor revisão/adaptação. No GUTO, quem decide é o sistema determinístico e o Gemini apenas comunica o resultado oficial; os prompts ficam como referência documental da estrutura de leitura deles, sem uso no caminho do produto.


## Adaptadores de interface do GUTO (NAO sao codigo do OpenGym)

Tres arquivos dentro desta arvore sao autorais do GUTO e existem apenas
para que os modulos originais executem sem modificacao sobre o modelo
de sessao do GUTO. Eles NAO contem algoritmos do OpenGym nem decisoes
de treino — apenas a traducao das funcoes-folha que os originais
importam:

- `frontend/src/lib/history.ts` — `supersetUnits`/`unitOf` (unidades =
  entradas consecutivas com o mesmo `sg`/`blockId`), `pickedExerciseConfig`
  (configuracao de abertura provida pelo chamador via
  `__setGutoPickedConfigProvider`), `modeOf`, `isPerSide`.
- `frontend/src/lib/workout-model.ts` — `hasCompletedWork` (`done === true`).
- `frontend/src/types/history.ts` — o tipo `StartState` (somente tipo,
  apagado na transpilacao).

Os arquivos ORIGINAIS do OpenGym permanecem byte-identicos ao clone
(sha256 conferidos); os adaptadores sao os unicos arquivos desta
arvore sem contraparte no repositorio de origem.
