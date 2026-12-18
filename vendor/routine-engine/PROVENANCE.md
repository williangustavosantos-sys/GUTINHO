# Provenance — Routine Engine (vendored)

This directory contains an **unmodified copy** of the Routine Engine, a
deterministic strength-training program generator, vendored as an internal
component of GUTO's official training-program generation.

## Source

- **Repository:** https://github.com/sugarshaneaz/routine-engine
- **Revision (commit):** `57351436f472e1cbe73b8cf8af17bb3e9a5e17f1`
  ("Deterministic training-program generator", 2026-08-13)
- **License:** MIT — see [LICENSE](LICENSE) in this directory, preserved
  verbatim from the source repository.
- **Copied on:** 2026-12-18, from the evaluation clone at
  `~/Projects/engine-eval-20261217/routine-engine` (HEAD verified at the
  revision above before copying). `diff -r` against the clone confirmed the
  copy is byte-identical for `src/`, `test/` and `LICENSE`.

## What was copied

- `src/` — the engine itself (5 TypeScript files, 591 lines:
  `engine.ts`, `index.ts`, `patterns.ts`, `templates.ts`, `types.ts`).
- `test/` — the engine's own test suite (`engine.test.ts`, `fixtures.ts`),
  copied for reference and verification.
- `LICENSE`, `README.md`, `package.json`, `tsconfig.json` — as in the
  source repository.

## Modifications to the vendored code

**None.** No algorithm, template, type or test was rewritten, translated or
adjusted. All adaptation lives outside this directory, in
`lib/guto-routine-engine-adapter.ts` (catalogue mapping, safety pre-filter,
equipment mapping) and in `lib/guto-plans.ts` (integration into the official
weekly plan). If a future change to a vendored file ever becomes necessary,
it must be recorded in this note, line by line, before it lands.

## Authorization

Vendoring, executing the engine's test suite and importing the engine into
the GUTO build were specifically authorized by the founder (Will) on
2026-12-18, after an automated execution-risk check had stopped a first
attempt: he confirmed, in his own words, "Autorizo: copiar a revisão
5735143, rodar os testes e importar no build" — aware of the alert.

## Role change — 2026-12-18 (final integration round)

On 2026-12-18, in the final round of the training-system integration,
the founder's architecture decision moved the **programmer role to the
Workout Splits engine** (vendored separately in `vendor/workout-splits`,
MIT). From that round on:

- The Routine Engine is **no longer in the decision path** of initial
  program generation: `buildWeek`/`buildSession` are not called by
  `lib/guto-plans.ts` anymore, and no new plan records
  `generation.decidedBy: 'routine-engine'` (the value remains in the
  type for historical plans generated earlier the same day).
- The engine stays **vendored, unmodified and preserved** in this
  directory, with its own test suite still exercised by the GUTO test
  suite (RE-ENGINE-* / RE-ADAPTER-* tests) — removal was not ordered;
  the founder's rule is to preserve prior work.
- What remains in active use from this integration is the **pattern
  taxonomy of its adapter** (`buildRoutineEngineCatalogue` /
  `enginePatternOf` in `lib/guto-routine-engine-adapter.ts`), consumed
  as a classification utility by GUTO's organization layer, and the
  adapter's unified prescribable-pool / safety pre-filter helpers,
  which every generation path uses. Classification is not decision:
  each generated week has exactly one recorded decider in
  `plan.generation`.

## How GUTO used it (first integration, 2026-12-18 — superseded above)

- The engine is the **exercise-selection and weekly-shape authority** for
  standard program generation (2–6 training days) via
  `buildWeek`/`buildSession`, fed by the GUTO catalogue through the adapter.
- The engine does **not** prescribe loads (its model has no weights), does
  **not** receive feedback, and does **not** decide weekly evolution — that
  remains `closeWeeklyCycle` in `lib/guto-engine.ts`.
- Its 4-week block/deload periodization (`BLOCK_WEEKS`) is exposed as plan
  metadata (an available resource), not imposed as a rule: GUTO generates
  week 0 of a block and the weekly review owns subsequent evolution.
- Cases the engine does not cover (1 training day; circuit sessions for
  short declared durations; environments the admitted catalogue pool cannot
  serve at the product's completeness floor) are decided by GUTO's
  organization layer in `lib/guto-plans.ts`, and the plan records which
  layer decided (`generation.decidedBy`).
