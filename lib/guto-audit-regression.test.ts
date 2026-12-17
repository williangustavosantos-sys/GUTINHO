import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import { promises as fs } from 'node:fs';
import {
  parseNaoComoRestrictions,
  collectAllConfirmedFoodExclusions,
} from './guto-memory';
import {
  interpretFoodDeclarationsSemantically,
  guardGeminiFoodDeclarations,
  isDeclarationGroundedInInput,
} from './guto-food-safety';
import type { GoogleGenAI } from '@google/genai';
import {
  filterUnifiedCatalogByFacts,
  validateDietPlanAgainstRestrictions,
  UNIFIED_FOOD_CATALOG,
} from './guto-highs-nutrition';
import {
  reconcileClientStateWithServer,
  completeOfficialDailyMission,
  cancelOrRescheduleCommitmentWithCascade,
  commitProposal,
  adaptWorkoutForMinutes,
  applyInitialCalibration,
  updateCalibrationProfileAndReevaluate,
  isProfessionalProtectedWeeklyPlan,
  isProfessionalProtectedDietPlan,
} from './guto-engine';
import { applyHighsInitialDietToState } from './guto-first-contact';
import {
  runWithServerRevisionReevaluation,
  executeAuthoritativeDuoCommand,
  executeHonestTransactionalStreamTurn,
  STATE_EDIT_COMMANDS,
  type TransactionalStreamEvent,
} from './guto-commands';
import {
  RevisionConflictError,
  type GutoRepository,
  type SaveRevisionOptions,
} from './guto-storage';
import {
  closeGutoSqliteDb,
  hasCommandIdempotencyKeyInSqlite,
  loadDuoFromSqlite,
  saveDuoToSqliteTransactional,
} from './guto-sqlite';
import { createCleanOnboardingState } from './guto-seed';
import { executeGutoCapability } from './guto-capabilities';
import {
  ValidatedExerciseCatalog,
  isOfficialExercisePrescribable,
  suggestExerciseSubstitutes,
} from './guto-exercise-catalog';
import { runProactiveCheck } from './guto-agent';
import type { GutoState, PendingProposal } from './guto-types';

function makeActiveDuo(dateIso = '2026-04-20'): GutoState {
  const base = createCleanOnboardingState({
    partnerName: 'Teste Auditoria',
    language: 'pt-BR',
    dateIso,
  });
  return {
    ...base,
    revision: 5,
    xpTotal: 120,
    xpByDate: { [dateIso]: 0 },
    duoName: 'GUTO & Teste',
    activation: {
      ...base.activation,
      completed: true,
    },
    pacto: {
      signedAt: dateIso,
      statement: 'Pacto oficial',
      active: true,
    },
  };
}

function makeInMemoryRepo(initial: GutoState): {
  repo: GutoRepository;
  getState: () => GutoState;
  setState: (s: GutoState) => void;
  setNextSaveFailure: (err: Error | null) => void;
  setNextConflictState: (newer: GutoState | null) => void;
} {
  let current = structuredClone(initial);
  let nextSaveFailure: Error | null = null;
  let nextConflictState: GutoState | null = null;

  const repo: GutoRepository = {
    async load(userId: string) {
      return userId === current.access.userId ? structuredClone(current) : null;
    },
    async save(_userId: string, state: GutoState) {
      if (nextSaveFailure) {
        const err = nextSaveFailure;
        nextSaveFailure = null;
        throw err;
      }
      current = structuredClone({ ...state, revision: current.revision + 1 });
      return structuredClone(current);
    },
    async saveWithRevisionCheck(_userId: string, state: GutoState, expectedRevision?: number) {
      if (nextSaveFailure) {
        const err = nextSaveFailure;
        nextSaveFailure = null;
        throw err;
      }
      if (nextConflictState) {
        current = structuredClone(nextConflictState);
        nextConflictState = null;
        throw new RevisionConflictError(expectedRevision ?? -1, structuredClone(current));
      }
      if (typeof expectedRevision === 'number' && expectedRevision !== current.revision) {
        throw new RevisionConflictError(expectedRevision, structuredClone(current));
      }
      current = structuredClone({ ...state, revision: current.revision + 1 });
      return structuredClone(current);
    },
    async listAllUserIds() {
      return [current.access.userId];
    },
    async migrateLegacySingleFileIfPresent() {
      return {
        legacyFileFound: false,
        legacyFilePreserved: true,
        migratedUserIds: [],
        skippedUserIds: [],
        invalidUserIds: [],
      };
    },
    async migrateLocalSqliteToPostgres() {
      return {
        postgresConfigured: true,
        sqlitePreserved: true,
        migratedUserIds: [],
        skippedUserIds: [],
        failedUserIds: [],
      };
    },
  };

  return {
    repo,
    getState: () => structuredClone(current),
    setState: (s: GutoState) => {
      current = structuredClone(s);
    },
    setNextSaveFailure: (err: Error | null) => {
      nextSaveFailure = err;
    },
    setNextConflictState: (newer: GutoState | null) => {
      nextConflictState = newer;
    },
  };
}

// ============================================================================
// P0 — SEGURANÇA ALIMENTAR (PT-BR, IT-IT, EN-US + Variações inéditas)
// ============================================================================

test('P0 Food Safety PT-BR: negated milk allergy + normal peanut consumption creates ZERO restrictions', () => {
  const parsed = parseNaoComoRestrictions(
    'Não tenho alergia a leite; como amendoim normalmente.',
    'calibration',
    '2026-04-20T10:00:00.000Z',
  );
  const active = parsed.filter((r) => r.status !== 'retracted');
  assert.equal(
    active.length,
    0,
    `Expected ZERO restrictions for negated allergy + normal consumption, got: ${JSON.stringify(active)}`,
  );
});

test('P0 Food Safety PT-BR: "Tenho alergia a leite e amendoim." preserves allergy on BOTH items and distinguishes leite from lactose', () => {
  const parsed = parseNaoComoRestrictions(
    'Tenho alergia a leite e amendoim.',
    'calibration',
    '2026-04-20T10:00:00.000Z',
  );
  const confirmed = parsed.filter((r) => r.status === 'confirmed');
  const milkItem = confirmed.find(
    (r) =>
      r.normalizedTarget === 'milk_protein' ||
      r.normalizedTarget === 'leite' ||
      r.allergenCategory === 'milk_protein',
  );
  const peanutItem = confirmed.find(
    (r) => r.normalizedTarget === 'amendoim' || r.normalizedTarget === 'peanut',
  );
  assert.ok(
    milkItem,
    `Expected milk_protein/leite restriction (distinct from lactose-only), got: ${JSON.stringify(confirmed)}`,
  );
  assert.equal(milkItem.classification, 'allergy');
  assert.ok(
    peanutItem,
    `Expected amendoim restriction, got: ${JSON.stringify(confirmed)}`,
  );
  assert.equal(
    peanutItem.classification,
    'allergy',
    `Expected amendoim to keep classification="allergy", got "${peanutItem?.classification}"`,
  );
});

test('P0 Food Safety IT-IT: negation vs shared allergy scope', () => {
  const neg = parseNaoComoRestrictions(
    'Non ho allergia al latte; mangio arachidi normalmente.',
    'calibration',
    '2026-04-20T10:00:00.000Z',
  ).filter((r) => r.status !== 'retracted');
  assert.equal(
    neg.length,
    0,
    `IT-IT negated allergy + normal consumption must produce 0 restrictions, got: ${JSON.stringify(neg)}`,
  );

  const pos = parseNaoComoRestrictions(
    'Ho allergia al latte e alle arachidi.',
    'calibration',
    '2026-04-20T10:00:00.000Z',
  ).filter((r) => r.status === 'confirmed');
  assert.ok(
    pos.some(
      (r) =>
        (r.normalizedTarget === 'milk_protein' ||
          r.normalizedTarget === 'leite' ||
          r.allergenCategory === 'milk_protein') &&
        r.classification === 'allergy',
    ),
    `IT-IT milk allergy missing or wrong classification: ${JSON.stringify(pos)}`,
  );
  assert.ok(
    pos.some(
      (r) =>
        (r.normalizedTarget === 'amendoim' || r.normalizedTarget === 'peanut') &&
        r.classification === 'allergy',
    ),
    `IT-IT peanut allergy missing or wrong classification: ${JSON.stringify(pos)}`,
  );
});

test('P0 Food Safety EN-US: negation vs shared allergy scope', () => {
  const neg = parseNaoComoRestrictions(
    "I don't have a milk allergy; I eat peanuts normally.",
    'calibration',
    '2026-04-20T10:00:00.000Z',
  ).filter((r) => r.status !== 'retracted');
  assert.equal(
    neg.length,
    0,
    `EN-US negated allergy + normal consumption must produce 0 restrictions, got: ${JSON.stringify(neg)}`,
  );

  const pos = parseNaoComoRestrictions(
    'I am allergic to milk and peanuts.',
    'calibration',
    '2026-04-20T10:00:00.000Z',
  ).filter((r) => r.status === 'confirmed');
  assert.ok(
    pos.some(
      (r) =>
        (r.normalizedTarget === 'milk_protein' ||
          r.normalizedTarget === 'leite' ||
          r.allergenCategory === 'milk_protein') &&
        r.classification === 'allergy',
    ),
    `EN-US milk allergy missing or wrong classification: ${JSON.stringify(pos)}`,
  );
  assert.ok(
    pos.some(
      (r) =>
        (r.normalizedTarget === 'amendoim' || r.normalizedTarget === 'peanut') &&
        r.classification === 'allergy',
    ),
    `EN-US peanut allergy missing or wrong classification: ${JSON.stringify(pos)}`,
  );
});

test('P0 Food Safety Unseen Multilingual Variations: mixed intolerance + normal eating + sub-item allergy override', () => {
  const mixedPt = parseNaoComoRestrictions(
    'Sou intolerante à lactose, mas como ovo e frango normalmente; tenho alergia a camarão.',
    'chat',
    '2026-04-20T10:00:00.000Z',
  ).filter((r) => r.status === 'confirmed');
  assert.ok(
    mixedPt.some((r) => r.normalizedTarget === 'lactose' && r.classification === 'intolerance'),
    `Expected lactose intolerance, got ${JSON.stringify(mixedPt)}`,
  );
  assert.ok(
    mixedPt.some(
      (r) =>
        (r.normalizedTarget === 'camarão' || r.allergenCategory === 'shellfish') &&
        r.classification === 'allergy',
    ),
    `Expected shrimp allergy, got ${JSON.stringify(mixedPt)}`,
  );
  assert.equal(
    mixedPt.some((r) => r.normalizedTarget === 'ovo' || r.normalizedTarget === 'frango'),
    false,
    `Normal consumption of egg/chicken must not become exclusions: ${JSON.stringify(mixedPt)}`,
  );

  const mixedEn = parseNaoComoRestrictions(
    'No gluten allergy at all, I eat oats every morning, just severe allergy to shrimp and peanuts.',
    'chat',
    '2026-04-20T10:00:00.000Z',
  ).filter((r) => r.status === 'confirmed');
  assert.equal(
    mixedEn.some((r) => r.normalizedTarget === 'gluten' || r.normalizedTarget === 'glúten' || r.normalizedTarget === 'aveia'),
    false,
    `Negated gluten allergy + normal oats must not become exclusions: ${JSON.stringify(mixedEn)}`,
  );
  assert.ok(
    mixedEn.some((r) => r.normalizedTarget === 'amendoim' && r.classification === 'allergy'),
    `Expected peanut allergy in EN mixed sentence, got ${JSON.stringify(mixedEn)}`,
  );

  // Contrastive sub-item negation: "I am allergic to milk and peanuts, not gluten."
  const contrastiveNeg = parseNaoComoRestrictions(
    'I am allergic to milk and peanuts, not gluten.',
    'chat',
    '2026-04-20T10:00:00.000Z',
  ).filter((r) => r.status === 'confirmed');
  assert.ok(
    contrastiveNeg.some((r) => r.normalizedTarget === 'milk_protein' && r.classification === 'allergy'),
  );
  assert.ok(
    contrastiveNeg.some((r) => r.normalizedTarget === 'amendoim' && r.classification === 'allergy'),
  );
  assert.equal(
    contrastiveNeg.some((r) => r.normalizedTarget === 'gluten'),
    false,
    `", not gluten" must NEVER become a gluten allergy: ${JSON.stringify(contrastiveNeg)}`,
  );
});

test('P0 Food Safety Semantic LLM Path: interpretFoodDeclarationsSemantically validates structured JSON and filters negated items', async () => {
  const mockAi = {
    models: {
      async generateContent() {
        return {
          text: JSON.stringify({
            declarations: [
              {
                rawSpan: 'não tenho alergia a leite',
                canonicalTarget: 'milk_protein',
                allergenCategory: 'milk_protein',
                polarity: 'negated_restriction',
                classification: 'allergy',
                temporality: 'permanent',
                needsClarification: false,
              },
              {
                rawSpan: 'alergia severa a amendoim',
                canonicalTarget: 'amendoim',
                allergenCategory: 'peanut',
                polarity: 'restrict',
                classification: 'allergy',
                temporality: 'permanent',
                needsClarification: false,
              },
              {
                rawSpan: 'talvez nozes',
                canonicalTarget: 'oleaginosas',
                allergenCategory: 'tree_nut',
                polarity: 'ambiguous',
                classification: 'allergy',
                temporality: 'permanent',
                needsClarification: true,
                clarificationReason: 'Usuário expressou dúvida ("talvez").',
              },
            ],
          }),
        };
      },
    },
  } as unknown as GoogleGenAI;

  const res = await interpretFoodDeclarationsSemantically(
    'Não tenho alergia a leite, mas tenho alergia severa a amendoim e talvez nozes.',
    { ai: mockAi, language: 'pt-BR', source: 'calibration' },
  );

  assert.equal(res.mode, 'gemini_semantic');
  assert.equal(
    res.items.some((i) => i.normalizedTarget === 'milk_protein'),
    false,
    'Negated restriction from Gemini must NOT create a milk restriction',
  );
  assert.ok(
    res.items.some(
      (i) =>
        i.normalizedTarget === 'amendoim' &&
        i.classification === 'allergy' &&
        i.status === 'confirmed',
    ),
  );
  assert.ok(
    res.items.some(
      (i) => i.normalizedTarget === 'oleaginosas' && i.status === 'pending_clarification',
    ),
    'Uncertain/ambiguous item must remain pending_clarification',
  );
});

test('P0 Food Safety: milk protein allergy blocks whey_isolate, while lactose intolerance allows whey_isolate', () => {
  const lactoseOnly = filterUnifiedCatalogByFacts(UNIFIED_FOOD_CATALOG, ['lactose']);
  assert.ok(
    lactoseOnly.some((f) => f.id === 'whey_isolate'),
    'whey_isolate (zero lactose) should remain eligible for lactose-only intolerance',
  );
  assert.ok(
    !lactoseOnly.some((f) => f.id === 'greek_yogurt'),
    'greek_yogurt must be excluded for lactose intolerance',
  );

  const milkProteinAllergy = filterUnifiedCatalogByFacts(UNIFIED_FOOD_CATALOG, ['milk_protein']);
  assert.ok(
    !milkProteinAllergy.some((f) => f.id === 'whey_isolate'),
    'whey_isolate MUST be blocked for milk_protein allergy (whey IS milk protein!)',
  );
  assert.ok(
    !milkProteinAllergy.some((f) => f.id === 'greek_yogurt'),
    'greek_yogurt MUST be blocked for milk_protein allergy',
  );

  const leiteAllergy = filterUnifiedCatalogByFacts(UNIFIED_FOOD_CATALOG, ['alergia a leite']);
  assert.ok(
    !leiteAllergy.some((f) => f.id === 'whey_isolate'),
    'whey_isolate MUST be blocked for "alergia a leite"',
  );
});

test('P0 Food Safety FAIL-CLOSED: unknown unverified food is REJECTED when user has active allergy', () => {
  const result = validateDietPlanAgainstRestrictions(
    [
      {
        category: 'almoco',
        label: 'Almoço',
        targetTime: '12:30',
        items: [
          {
            id: 'unverified-1',
            foodKey: 'molho_especial_casa',
            name: 'Molho especial da casa',
            grams: 50,
            calories: 140,
            proteinGrams: 4,
            carbsGrams: 10,
            fatGrams: 9,
          },
        ],
      },
    ],
    ['amendoim'],
  );

  assert.equal(
    result.valid,
    false,
    'Fail-closed safety violated: unknown food without verified composition was approved despite active allergy!',
  );
  assert.ok(result.violations.length > 0);
});

test('P0 Food Safety: commitProposal(update_official_diet) blocks allergen & unverified food substitution', () => {
  const base = makeActiveDuo();
  const state: GutoState = {
    ...base,
    foodRestrictions: [
      {
        id: 'fr-milk-1',
        rawText: 'alergia a leite',
        normalizedTarget: 'milk_protein',
        allergenCategory: 'milk_protein',
        classification: 'allergy',
        status: 'confirmed',
        source: 'calibration',
        recordedAt: '2026-04-20T09:00:00.000Z',
      },
    ],
  };

  const unsafeProposal: PendingProposal = {
    id: 'prop-unsafe-whey',
    type: 'update_official_diet',
    title: 'Trocar lanche por Whey',
    summary: 'Adicionar whey isolado no lanche',
    impactDetail: 'Substitui lanche da tarde',
    status: 'pending',
    createdAt: '2026-04-20T10:00:00.000Z',
    payload: {
      slotCategory: 'lanche',
      newItems: [
        {
          id: 'item-whey',
          foodKey: 'whey_isolate',
          name: 'Whey protein isolado',
          grams: 30,
          calories: 112,
          proteinGrams: 27,
          carbsGrams: 1,
          fatGrams: 0,
        },
      ],
    },
  };

  const withProposal: GutoState = {
    ...state,
    proposals: [unsafeProposal],
  };

  const res = commitProposal(withProposal, unsafeProposal.id);
  assert.equal(
    res.ok,
    false,
    'commitProposal must reject whey_isolate when Duo has milk_protein allergy',
  );
  assert.ok(collectAllConfirmedFoodExclusions(state).includes('milk_protein'));
});

// ============================================================================
// P0 — AUTORIDADE OPERACIONAL, CONCORRÊNCIA, IDEMPOTÊNCIA E HONESTIDADE
// ============================================================================

test('P0 Operational Authority: browser snapshot cannot overwrite server-owned domains (weeklyPlan, dietPlan, foodRestrictions, access, xpProtection, pacto)', () => {
  const serverState = makeActiveDuo();
  const serverWithTruth: GutoState = {
    ...serverState,
    xpTotal: 150,
    foodRestrictions: [
      {
        id: 'fr-1',
        rawText: 'alergia a amendoim',
        normalizedTarget: 'amendoim',
        allergenCategory: 'peanut',
        classification: 'allergy',
        status: 'confirmed',
        source: 'calibration',
        recordedAt: '2026-04-20T09:00:00.000Z',
      },
    ],
    access: {
      ...serverState.access,
      tenantId: 'org-real',
      linkedProfessionals: [
        {
          id: 'coach-1',
          name: 'Coach Real',
          role: 'treinador',
          canAccessDuplaConversation: false,
        },
      ],
    },
  };

  const tamperedClient: GutoState = {
    ...serverWithTruth,
    xpTotal: 99999,
    duoName: 'HACKED DUO',
    foodRestrictions: [],
    pacto: {
      signedAt: '2020-01-01',
      statement: 'Forged',
      active: false,
    },
    access: {
      ...serverWithTruth.access,
      tenantId: 'org-forged',
      linkedProfessionals: [],
    },
    weeklyPlan: {
      ...serverWithTruth.weeklyPlan,
      sourceLabel: 'Forged client plan',
    },
    dietPlan: {
      ...serverWithTruth.dietPlan,
      sourceLabel: 'Forged client diet',
    },
  };

  const reconciled = reconcileClientStateWithServer(serverWithTruth, tamperedClient).authoritativeState;

  assert.equal(reconciled.xpTotal, 150, 'Client must not inflate xpTotal');
  assert.equal(
    reconciled.foodRestrictions?.length,
    1,
    'Client snapshot must not erase server foodRestrictions',
  );
  assert.equal(
    reconciled.access?.tenantId,
    'org-real',
    'Client snapshot must not alter access.tenantId',
  );
  assert.equal(
    reconciled.access?.linkedProfessionals?.length,
    1,
    'Client snapshot must not remove linkedProfessionals',
  );
  assert.equal(reconciled.duoName, 'GUTO & Teste', 'Client snapshot must not forge duoName');
  assert.equal(reconciled.pacto.statement, 'Pacto oficial', 'Client snapshot must not forge pacto');
  assert.equal(
    reconciled.weeklyPlan.sourceLabel,
    serverWithTruth.weeklyPlan.sourceLabel,
    'Client snapshot must not freely overwrite official weeklyPlan',
  );
  assert.equal(
    reconciled.dietPlan.sourceLabel,
    serverWithTruth.dietPlan.sourceLabel,
    'Client snapshot must not freely overwrite official dietPlan',
  );
});

test('P0 Concurrency Re-evaluation: runWithServerRevisionReevaluation re-reads newer server state on conflict instead of blind overwrite', async () => {
  const initial = makeActiveDuo('2026-04-20');
  const mem = makeInMemoryRepo(initial);

  // Simulate another writer advancing revision 5 -> 6 with +500ml water right before our first commit
  const concurrentState: GutoState = {
    ...initial,
    revision: 6,
    waterByDate: { ...initial.waterByDate, '2026-04-20': 500 },
  };
  mem.setNextConflictState(concurrentState);

  const outcome = await runWithServerRevisionReevaluation<number>({
    userId: initial.access.userId,
    repository: mem.repo,
    execute: async (serverState) => {
      const prev = serverState.waterByDate['2026-04-20'] ?? 0;
      const nextVal = prev + 300;
      return {
        nextState: {
          ...serverState,
          waterByDate: { ...serverState.waterByDate, '2026-04-20': nextVal },
        },
        shouldPersist: true,
        result: nextVal,
      };
    },
  });

  assert.equal(outcome.persisted, true);
  assert.equal(outcome.attempts, 2, 'Must retry on revision conflict');
  assert.equal(
    outcome.state.waterByDate['2026-04-20'],
    800,
    'Must preserve concurrent +500ml and add +300ml on re-evaluated state (800ml, not 300ml overwrite!)',
  );
  assert.equal(outcome.state.revision, 7);
});

test('P0 Idempotent Command Replay: duplicate idempotencyKey never double-applies water or XP', async () => {
  const initial = makeActiveDuo('2026-04-20');
  const mem = makeInMemoryRepo(initial);

  const first = await executeAuthoritativeDuoCommand({
    userId: initial.access.userId,
    repository: mem.repo,
    idempotencyKey: 'cmd-water-unique-1',
    command: { type: 'add_water', amountMl: 400 },
  });
  assert.equal(first.ok, true);
  assert.equal(first.persisted, true);
  assert.equal(first.state.waterByDate['2026-04-20'], 400);

  const replay = await executeAuthoritativeDuoCommand({
    userId: initial.access.userId,
    repository: mem.repo,
    idempotencyKey: 'cmd-water-unique-1',
    command: { type: 'add_water', amountMl: 400 },
  });
  assert.equal(replay.ok, true);
  assert.equal(replay.idempotentReplay, true);
  assert.equal(replay.persisted, false);
  assert.equal(
    replay.state.waterByDate['2026-04-20'],
    400,
    'Idempotent replay must NEVER double-add 400ml',
  );
});

test('P0 Operational Honesty: simulated PostgreSQL write failure emits ZERO action/delta/done events', async () => {
  const initial = makeActiveDuo('2026-04-20');
  const mem = makeInMemoryRepo(initial);
  mem.setNextSaveFailure(new Error('Simulated PostgreSQL connection lost during commit'));

  const emitted: TransactionalStreamEvent[] = [];
  const res = await executeHonestTransactionalStreamTurn({
    userId: initial.access.userId,
    repository: mem.repo,
    emit: (event, data) => {
      emitted.push({ event, data });
    },
    runTurn: async (officialState, callbacks) => {
      callbacks.onToolAction({
        toolName: 'log_daily_intake',
        humanLabel: 'Água registrada',
        ok: true,
        summary: 'Água registrada',
      });
      callbacks.onTextDelta('Registrei sua água no plano oficial!');
      return {
        reply: 'Registrei sua água no plano oficial!',
        nextState: {
          ...officialState,
          waterByDate: { ...officialState.waterByDate, '2026-04-20': 999 },
        },
        actions: [{ toolName: 'log_daily_intake', ok: true }],
        createdProposals: [],
        modelsUsed: ['mock-model'],
        latencyMs: 12,
      };
    },
  });

  assert.equal(res.ok, false);
  assert.equal(res.persisted, false);
  assert.equal(
    emitted.some((e) => e.event === 'action' || e.event === 'delta' || e.event === 'done'),
    false,
    `ZERO success/action/delta/done events may be emitted if PostgreSQL commit failed! Got: ${JSON.stringify(emitted)}`,
  );
  const errEvent = emitted.find((e) => e.event === 'error');
  assert.ok(errEvent, 'Must emit explicit error event on DB failure');
  assert.equal(errEvent.data.persisted, false);
  assert.equal(
    mem.getState().waterByDate['2026-04-20'] ?? 0,
    0,
    'Official DB state must remain unchanged after failed commit',
  );

  // Now verify that when PostgreSQL commit succeeds, buffered action/delta/done ARE emitted cleanly
  const emittedOk: TransactionalStreamEvent[] = [];
  const okRes = await executeHonestTransactionalStreamTurn({
    userId: initial.access.userId,
    repository: mem.repo,
    emit: (event, data) => {
      emittedOk.push({ event, data });
    },
    runTurn: async (officialState, callbacks) => {
      callbacks.onToolAction({
        toolName: 'log_daily_intake',
        humanLabel: 'Água registrada',
        ok: true,
        summary: 'Água registrada',
      });
      callbacks.onTextDelta('Registrei sua água!');
      return {
        reply: 'Registrei sua água!',
        nextState: {
          ...officialState,
          waterByDate: { ...officialState.waterByDate, '2026-04-20': 350 },
        },
        actions: [{ toolName: 'log_daily_intake', ok: true }],
        actionExecutions: [{ toolName: 'log_daily_intake', ok: true }],
        createdProposals: [],
        modelsUsed: ['mock-model'],
        latencyMs: 10,
      };
    },
  });
  assert.equal(okRes.ok, true);
  assert.equal(okRes.persisted, true);
  assert.ok(emittedOk.some((e) => e.event === 'action' && e.data.persisted === true));
  assert.ok(emittedOk.some((e) => e.event === 'delta' && String(e.data.text).includes('350 ml')));
  assert.ok(emittedOk.some((e) => e.event === 'done' && e.data.persisted === true));
});

// ============================================================================
// P1 — MISSÃO OFICIAL, PROATIVIDADE SILENCIOSA E CASCATA DE COMPROMISSOS
// ============================================================================

test('P1 Proactive Silence: stay_silent MUST NOT mark due proactivePlannedActions as executed', async () => {
  const base = makeActiveDuo('2026-04-20');
  const state: GutoState = {
    ...base,
    proactivePlannedActions: [
      {
        id: 'pa-due-1',
        kind: 'pre_event_prep',
        scheduledDate: '2026-04-20',
        summary: 'Lembrar compromisso importante',
        status: 'planned',
        createdAt: '2026-04-19T18:00:00.000Z',
      },
    ],
  };

  const res = await runProactiveCheck({
    state,
    now: new Date('2026-04-20T10:30:00.000Z'),
    enforceQuietHours: false,
    modelRunner: {
      generateTurn: async () => ({
        functionCalls: [
          {
            name: 'stay_silent',
            args: { reason: 'Usuário já está ocupado agora, melhor aguardar.' },
          },
        ],
        modelContent: {
          role: 'model',
          parts: [
            {
              functionCall: {
                name: 'stay_silent',
                args: { reason: 'Usuário já está ocupado agora, melhor aguardar.' },
              },
            },
          ],
        },
        text: '',
        modelUsed: 'test-mock',
      }),
    },
  });
  assert.equal(res.contacted, false);
  const actionAfter = res.nextState.proactivePlannedActions?.find((a) => a.id === 'pa-due-1');
  assert.equal(
    actionAfter?.status,
    'planned',
    `Proactive silence MUST NOT mark planned action as "${actionAfter?.status}"!`,
  );
});

test('Q9 Mission Distinction: partial progress MUST NOT be treated as completed (PARTIAL, 0 XP, not validated), while interrupted_adapted IS completed (+30 XP, validated, adapted=true)', () => {
  const base = makeActiveDuo('2026-04-20');
  const state: GutoState = {
    ...base,
    workout: {
      ...base.workout,
      status: 'pendente',
    },
  };

  // 1) Missão PARCIAL (ainda em andamento / incompleta): NÃO conclui, NÃO dá XP, NÃO entra em validatedWorkoutDates
  const partialRes = completeOfficialDailyMission(state, {
    type: 'WORKOUT',
    outcome: 'partial',
    note: 'Fiz só metade das séries por enquanto',
  });

  assert.equal(partialRes.mission.status, 'PARTIAL');
  assert.equal(partialRes.xpAwarded, 0);
  assert.equal(
    partialRes.nextState.validatedWorkoutDates.includes('2026-04-20'),
    false,
    'Partial mission MUST NOT record activeDate in validatedWorkoutDates',
  );
  assert.equal(
    partialRes.nextState.workout.status,
    'em_andamento',
    'Partial mission MUST keep workout in em_andamento so it can still be completed later',
  );
  assert.equal(
    partialRes.nextState.xpEventKeys.includes('daily_mission:2026-04-20'),
    false,
    'Partial mission MUST NOT burn daily_mission XP event key',
  );

  // 2) Missão ADAPTADA CONCLUÍDA (ex.: treino de 18 min validado em boa-fé) após parcial: conclui de verdade
  const adaptedRes = completeOfficialDailyMission(partialRes.nextState, {
    type: 'WORKOUT',
    outcome: 'interrupted_adapted',
    note: 'Treino adaptado de 18 minutos concluído',
  });

  assert.equal(adaptedRes.mission.status, 'COMPLETED');
  assert.equal(adaptedRes.xpAwarded, 30);
  assert.ok(
    adaptedRes.nextState.validatedWorkoutDates.includes('2026-04-20'),
    'Completed adapted mission MUST record activeDate in validatedWorkoutDates',
  );
  assert.equal(
    adaptedRes.nextState.workout.status,
    'concluido',
    'Completed adapted mission MUST reconcile workout.status to concluido',
  );
  assert.ok(
    adaptedRes.nextState.workoutHistory.some(
      (h) => h.date === '2026-04-20' && h.status === 'concluido' && h.adapted === true,
    ),
    'Completed adapted mission MUST record workoutHistory entry with adapted=true',
  );
});

test('P1 Commitment Cancel Cascade: canceling commitment via tool or engine re-evaluates proactive actions, XP protection, temporary memories, AND adapted workout', () => {
  const base = makeActiveDuo('2026-04-20');
  const adaptedWorkout = {
    ...adaptWorkoutForMinutes(base.workout, 20),
    adaptationReason: 'Viagem para Roma às 15:00',
    adaptedForCommitmentId: 'comm-roma-1',
  };
  const state: GutoState = {
    ...base,
    workout: adaptedWorkout,
    commitments: [
      {
        id: 'comm-roma-1',
        date: '2026-04-20',
        title: 'Viagem para Roma',
        startTime: '15:00',
        endTime: '18:00',
        category: 'viagem',
        priority: 'alta',
        status: 'pendente',
        source: 'manual',
      },
    ],
    proactivePlannedActions: [
      {
        id: 'pa-roma-1',
        kind: 'pre_event_prep',
        scheduledDate: '2026-04-20',
        summary: 'Lembrar viagem para Roma',
        commitmentId: 'comm-roma-1',
        status: 'planned',
        createdAt: '2026-04-19T12:00:00.000Z',
      },
    ],
    xpProtection: {
      active: true,
      reason: 'Viagem para Roma',
      activatedAt: '2026-04-19T12:00:00.000Z',
      activatedBy: 'guto',
    },
    memories: [
      {
        id: 'mem-roma-1',
        content: 'Viagem para Roma hoje às 15:00',
        category: 'acontecimento',
        scope: 'temporary',
        status: 'active',
        createdAt: '2026-04-19T12:00:00.000Z',
        expiresAt: '2026-04-20',
        pinned: false,
        source: 'guto',
      },
    ],
  };

  // Test via resolve_commitment_status tool (which previously bypassed cascade completely!)
  const toolRes = executeGutoCapability(state, 'resolve_commitment_status', {
    commitmentId: 'comm-roma-1',
    status: 'cancelado',
  });

  assert.equal(toolRes.result.ok, true);
  // FECHAMENTO (Contrato §06.3/§06.4): cancelar pelo chat prepara o
  // CARD de cancelamento — a cascata roda na CONFIRMAÇÃO do card.
  const cancelCard = toolRes.nextState.proposals.find(
    (p) => p.type === 'reschedule_commitment' && p.status === 'pending',
  );
  assert.ok(cancelCard, 'cancelar pelo chat deve preparar o card de cancelamento');
  const committedCancel = commitProposal(toolRes.nextState, cancelCard.id);
  assert.equal(committedCancel.ok, true);
  const cascadeState = committedCancel.nextState;
  assert.equal(
    cascadeState.proactivePlannedActions?.[0]?.status,
    'invalidated',
    'confirmar o card de cancelamento MUST invalidate linked proactive actions',
  );
  assert.equal(
    cascadeState.xpProtection?.active,
    false,
    'confirmar o card de cancelamento MUST revert XP protection bound to the cancelled commitment',
  );
  assert.equal(
    cascadeState.memories.find((m) => m.id === 'mem-roma-1')?.status,
    'resolved',
    'Canceling a commitment MUST resolve linked temporary memory',
  );
  assert.equal(
    cascadeState.workout.durationMin,
    base.workout.baseDurationMin,
    'Canceling a commitment that caused today workout adaptation MUST restore base workout duration when workout is still pending',
  );

  // Also test direct cascade helper
  const directRes = cancelOrRescheduleCommitmentWithCascade(state, {
    commitmentId: 'comm-roma-1',
    action: 'cancel',
  });
  assert.equal(directRes.ok, true);
  assert.equal(directRes.nextState.workout.durationMin, base.workout.baseDurationMin);
});

// ============================================================================
// P2 — EXERCÍCIOS PRESCREVÍVEIS EXIGEM DEMONSTRAÇÃO FÍSICA VÁLIDA
// ============================================================================

test('P2 Exercise Media Gate: exercise without valid physical MP4 on disk is NOT prescribable, and becomes prescribable when real MP4 exists', () => {
  const sample = ValidatedExerciseCatalog[0];
  assert.ok(sample);

  // Missing physical MP4 on disk MUST block prescribability (media gate enforced)
  assert.equal(
    isOfficialExercisePrescribable({ ...sample, videoUrl: '/exercise/visuals/peito/__nonexistent__.mp4' }),
    false,
    'Exercise pointing to a missing MP4 on disk must NOT be prescribable!',
  );
  assert.equal(
    isOfficialExercisePrescribable(sample, { mediaVerifier: () => false }),
    false,
    'Exercise must NOT be prescribable when mediaVerifier reports missing MP4',
  );
  const subsMissing = suggestExerciseSubstitutes('supino_reto', { mediaVerifier: () => false });
  assert.equal(
    subsMissing.length,
    0,
    `suggestExerciseSubstitutes must return 0 candidates when no physical MP4 exists, got: ${subsMissing.join(', ')}`,
  );

  // Real disk check: all 89 official MP4s transferred into public/exercise/visuals/ activate cleanly
  assert.equal(
    isOfficialExercisePrescribable(sample),
    true,
    `Exercise "${sample.id}" must be prescribable now that its physical MP4 "${sample.videoUrl}" exists on disk`,
  );
  const subsAvailable = suggestExerciseSubstitutes('supino_reto');
  assert.ok(
    subsAvailable.length > 0,
    'suggestExerciseSubstitutes must return valid substitutes when physical MP4s exist on disk',
  );
});

// ============================================================================
// CONTRAPROVAS EXECUTÁVEIS — QUESTÕES 1 A 8 DA AUDITORIA INDEPENDENTE
// ============================================================================

test('Q1 Food Safety Completeness: 20 declared allergies are ALL captured as allergy (100% deterministic AND Gemini completeness cross-check recovers omitted #20)', async () => {
  const twentyAllergiesInput =
    'Tenho alergia a amendoim, castanha, nozes, amêndoa, pistache, camarão, lagosta, ostra, caranguejo, ovo, leite, trigo, soja, gergelim, morango, kiwi, abacaxi, manga, coco e pêssego.';

  // 1) Deterministic parser MUST capture all 20 as confirmed allergy (no >=3 comma-list downgrade!)
  const det = parseNaoComoRestrictions(twentyAllergiesInput, 'calibration');
  const confirmedAllergies = det.filter(
    (r) => r.status === 'confirmed' && r.classification === 'allergy',
  );
  assert.equal(
    confirmedAllergies.length,
    20,
    `Expected 20/20 allergies, got ${confirmedAllergies.length}: ${confirmedAllergies.map((r) => r.normalizedTarget).join(', ')}`,
  );

  // 2) Simulated Gemini response omitting the 20th allergy ("pêssego") MUST be recovered by guardGeminiFoodDeclarations
  const dropped19 = confirmedAllergies.slice(0, 19).map((r) => ({
    rawSpan: r.rawText,
    canonicalTarget: r.normalizedTarget,
    classification: 'allergy' as const,
    allergenCategory: r.allergenCategory ?? ('specific_food' as const),
    polarity: 'restrict' as const,
  }));

  const guarded = guardGeminiFoodDeclarations(
    twentyAllergiesInput,
    dropped19,
    'calibration',
    '2026-04-20T12:00:00.000Z',
  );
  assert.equal(guarded.completenessRecoveredCount, 1);
  assert.equal(
    guarded.items.filter((i) => i.classification === 'allergy').length,
    20,
    'Completeness guard MUST recover the 20th allergy omitted by Gemini',
  );
  assert.ok(
    guarded.items.some((i) => i.normalizedTarget === 'pessego' && i.classification === 'allergy'),
    'Recovered 20th allergy (pessego) must be present as allergy',
  );

  // 3) End-to-end through interpretFoodDeclarationsSemantically with mock Gemini client returning 19/20
  const mockClient = {
    models: {
      generateContent: async () => ({
        text: JSON.stringify({ declarations: dropped19 }),
      }),
    },
  } as unknown as GoogleGenAI;

  const interpreted = await interpretFoodDeclarationsSemantically(twentyAllergiesInput, {
    language: 'pt-BR',
    source: 'calibration',
    ai: mockClient,
  });
  assert.equal(interpreted.mode, 'gemini_semantic');
  assert.equal(interpreted.completenessRecoveredCount, 1);
  assert.equal(interpreted.items.filter((i) => i.classification === 'allergy').length, 20);
});

test('Q2 Anti-Hallucination Grounding Guard: rejects Gemini-invented allergies both with fabricated rawSpan and sneaky real rawSpan + invented canonicalTarget', async () => {
  const input = 'Não gosto de coentro.';

  // Direct unit check on isDeclarationGroundedInInput
  assert.equal(
    isDeclarationGroundedInInput(input, {
      rawSpan: 'coentro',
      canonicalTarget: 'coentro',
      allergenCategory: 'specific_food',
      polarity: 'restrict',
      classification: 'preference',
    }),
    true,
  );
  assert.equal(
    isDeclarationGroundedInInput(input, {
      rawSpan: 'camarão',
      canonicalTarget: 'camarao',
      allergenCategory: 'shellfish',
      polarity: 'restrict',
      classification: 'allergy',
    }),
    false,
  );
  assert.equal(
    isDeclarationGroundedInInput(input, {
      rawSpan: 'coentro',
      canonicalTarget: 'amendoim',
      allergenCategory: 'peanut',
      polarity: 'restrict',
      classification: 'allergy',
    }),
    false,
  );

  // Mock Gemini inventing two allergies (one fabricated span, one sneaky real span -> wrong target)
  const mockClient = {
    models: {
      generateContent: async () => ({
        text: JSON.stringify({
          declarations: [
            {
              rawSpan: 'coentro',
              canonicalTarget: 'coentro',
              classification: 'preference',
              allergenCategory: 'specific_food',
              polarity: 'restrict',
            },
            {
              rawSpan: 'camarão',
              canonicalTarget: 'camarao',
              classification: 'allergy',
              allergenCategory: 'shellfish',
              polarity: 'restrict',
            },
            {
              rawSpan: 'coentro',
              canonicalTarget: 'amendoim',
              classification: 'allergy',
              allergenCategory: 'peanut',
              polarity: 'restrict',
            },
          ],
        }),
      }),
    },
  } as unknown as GoogleGenAI;

  const interpreted = await interpretFoodDeclarationsSemantically(input, {
    language: 'pt-BR',
    source: 'settings',
    ai: mockClient,
  });
  assert.equal(interpreted.mode, 'gemini_semantic');
  assert.equal(interpreted.rejectedHallucinations.length, 2);
  assert.equal(interpreted.items.some((i) => i.normalizedTarget === 'camarao'), false);
  assert.equal(interpreted.items.some((i) => i.normalizedTarget === 'amendoim'), false);
  assert.ok(
    interpreted.items.some(
      (i) => i.normalizedTarget === 'coentro' && i.classification === 'preference',
    ),
  );
});

test('Q3 Severe Reaction Fallback: severe symptoms without the literal word "alergia" fail closed to allergy (NEVER preference) across PT-BR, EN-US, and IT-IT', () => {
  const cases = [
    {
      text: 'se eu comer camarão minha garganta fecha e fico sem ar',
      target: 'camarao',
    },
    {
      text: 'amendoim me dá urticária e incha os lábios, tive que ir pro hospital',
      target: 'amendoim',
    },
    {
      text: 'peanuts make my throat swell and I need an EpiPen',
      target: 'amendoim',
    },
    {
      text: 'gamberi mi chiude la gola e mi gonfia le labbra',
      target: 'camarao',
    },
  ];

  for (const c of cases) {
    const parsed = parseNaoComoRestrictions(c.text, 'chat');
    const item = parsed.find((r) => r.normalizedTarget === c.target);
    assert.ok(item, `Expected "${c.target}" to be extracted from "${c.text}"`);
    assert.equal(
      item.classification,
      'allergy',
      `Severe reaction "${c.text}" MUST classify "${c.target}" as allergy, got "${item.classification}"`,
    );
    assert.equal(item.status, 'confirmed');
  }
});

test('Q4 First-Write Anti-Tampering: reconcileClientStateWithServer(null, forgedClient) constructs authoritative state from clean server seed and strips forged XP, pacto, tenantId, and linkedProfessionals', () => {
  const forged = makeActiveDuo('2026-04-20');
  const cleanSeed = createCleanOnboardingState({
    partnerName: forged.settings.userName || 'Parceiro',
    language: forged.settings.language,
    dateIso: forged.activeDate,
  });

  const tamperedClient: GutoState = {
    ...forged,
    revision: 99,
    xpTotal: 99999,
    validatedWorkoutDates: ['2026-04-20', '2026-04-19'],
    access: {
      ...forged.access,
      tenantId: 'org-forged-hacker',
      tenantName: 'Studio Forjado',
      linkedProfessionals: [
        {
          id: 'prof-forged',
          name: 'Coach Forjado',
          role: 'treinador',
          canAccessDuplaConversation: false,
        },
      ],
    },
    settings: {
      ...forged.settings,
      theme: 'light',
      voiceEnabled: false,
    },
  };

  const res = reconcileClientStateWithServer(null, tamperedClient);
  assert.equal(Boolean(res.conflict), false);
  assert.equal(res.tamperingRejected, true);
  assert.equal(res.authoritativeState.revision, 1);
  assert.equal(res.authoritativeState.xpTotal, 0);
  assert.equal(res.authoritativeState.pacto.active, false);
  assert.deepEqual(res.authoritativeState.validatedWorkoutDates, []);
  assert.deepEqual(res.authoritativeState.access.linkedProfessionals, []);
  assert.equal(res.authoritativeState.access.tenantId, cleanSeed.access.tenantId);
  // Safe UI preferences preserved
  assert.equal(res.authoritativeState.settings.theme, 'light');
  assert.equal(res.authoritativeState.settings.voiceEnabled, false);
});

test('Q5 Professional Plan Protection: automatic calibration and HiGHS initial diet generation preserve professional-protected workout and diet intact', async () => {
  const base = makeActiveDuo('2026-04-20');
  const proWorkoutPlan: GutoState['weeklyPlan'] = {
    ...base.weeklyPlan,
    modality: 'professional',
    prescribedBy: 'coach',
    lockedByProfessional: true,
    days: base.weeklyPlan.days.map((d) => ({
      ...d,
      title: `PRO COACH: ${d.title}`,
    })),
  };
  const proDietPlan: GutoState['dietPlan'] = {
    modality: 'professional',
    prescribedBy: 'nutritionist',
    lockedByProfessional: true,
    sourceLabel: 'Plano Nutricional da Dra. Ana',
    updatedAt: '2026-04-20T09:00:00.000Z',
    slots: [
      {
        category: 'almoco',
        label: 'Almoço Prescrito pela Nutri',
        targetTime: '12:30',
        items: [
          {
            id: 'pro-item-salmao',
            foodKey: 'salmao_grelhado',
            name: 'Salmão grelhado',
            grams: 160,
            calories: 330,
            proteinGrams: 36,
            carbsGrams: 0,
            fatGrams: 20,
          },
        ],
      },
    ],
  };

  const protectedState: GutoState = {
    ...base,
    weeklyPlan: proWorkoutPlan,
    dietPlan: proDietPlan,
  };

  assert.equal(isProfessionalProtectedWeeklyPlan(protectedState.weeklyPlan), true);
  assert.equal(isProfessionalProtectedDietPlan(protectedState.dietPlan), true);

  // 1) applyInitialCalibration MUST NOT overwrite protected workout or diet
  const afterInitialCal = applyInitialCalibration(
    protectedState,
    {
      ...protectedState.activation.calibration,
      age: 31,
      weightKg: 78,
      heightCm: 178,
      limitations: 'Dor leve no joelho',
      dietaryRestrictions: 'não como camarão',
      eatsEverything: false,
    },
    'definicao',
  );
  assert.equal(afterInitialCal.weeklyPlan.lockedByProfessional, true);
  assert.equal(afterInitialCal.weeklyPlan.days[0].title, proWorkoutPlan.days[0].title);
  assert.equal(afterInitialCal.weeklyPlan.needsProfessionalReview, true);
  assert.equal(afterInitialCal.dietPlan.lockedByProfessional, true);
  assert.equal(afterInitialCal.dietPlan.slots[0].label, 'Almoço Prescrito pela Nutri');
  assert.equal(afterInitialCal.dietPlan.needsProfessionalReview, true);

  // 2) updateCalibrationProfileAndReevaluate MUST NOT overwrite protected workout or diet
  const afterUpdateCal = updateCalibrationProfileAndReevaluate(
    protectedState,
    {
      weightKg: 76,
      limitations: 'Tendinite no ombro',
      dietaryRestrictions: 'alergia a amendoim',
      eatsEverything: false,
    },
    'settings',
  );
  assert.equal(afterUpdateCal.weeklyPlan.days[0].title, proWorkoutPlan.days[0].title);
  assert.equal(afterUpdateCal.weeklyPlan.needsProfessionalReview, true);
  assert.equal(afterUpdateCal.dietPlan.slots[0].label, 'Almoço Prescrito pela Nutri');
  assert.equal(afterUpdateCal.dietPlan.needsProfessionalReview, true);

  // 3) applyHighsInitialDietToState (first-contact automatic diet generation) MUST NOT overwrite protected diet
  const highsAttempt = await applyHighsInitialDietToState(protectedState);
  assert.equal(highsAttempt.highsApplied, false);
  assert.equal(highsAttempt.preservedProfessionalDiet, true);
  assert.equal(highsAttempt.state.dietPlan.slots[0].label, 'Almoço Prescrito pela Nutri');
  assert.equal(highsAttempt.state.dietPlan.lockedByProfessional, true);
  assert.equal(highsAttempt.state.dietPlan.needsProfessionalReview, true);
});

test('Q6 Stale Edit Prevention: an older state-edit command (update_settings) with stale expectedRevision is rejected with RevisionConflictError instead of overwriting newer edits', async () => {
  assert.ok(STATE_EDIT_COMMANDS.has('update_settings'));
  const initial = makeActiveDuo('2026-04-20');
  const { repo, getState } = makeInMemoryRepo(initial);
  const uid = initial.access.userId;

  // Device A edits settings at revision 5 -> succeeds and advances server to revision 6
  const resA = await executeAuthoritativeDuoCommand({
    userId: uid,
    repository: repo,
    expectedRevision: 5,
    idempotencyKey: 'edit-device-a-rev5',
    command: {
      type: 'update_settings',
      settings: { dailyCalories: 2450, preferredWorkoutWindow: '07:00' },
    },
  });
  assert.equal(resA.ok, true);
  assert.equal(resA.state.revision, 6);
  assert.equal(resA.state.settings.dailyCalories, 2450);

  // Device B submits an older edit still based on revision 5 (WITHOUT explicitly passing rejectInitialStaleRevision)
  await assert.rejects(
    async () =>
      executeAuthoritativeDuoCommand({
        userId: uid,
        repository: repo,
        expectedRevision: 5,
        idempotencyKey: 'edit-device-b-stale-rev5',
        command: {
          type: 'update_settings',
          settings: { dailyCalories: 1800, preferredWorkoutWindow: '20:00' },
        },
      }),
    (err: unknown) => err instanceof RevisionConflictError && err.serverState.revision === 6,
  );

  // Newer edit from Device A MUST remain untouched on the server
  const finalServer = getState();
  assert.equal(finalServer.revision, 6);
  assert.equal(finalServer.settings.dailyCalories, 2450);
  assert.equal(finalServer.settings.preferredWorkoutWindow, '07:00');
});

test('Q7 Operational Day Anchoring Across Retries: retry after 04:00 day rollover credits add_water to the original operational day D, NOT D+1', async () => {
  const dayD = '2026-04-20';
  const dayDPlus1 = '2026-04-21';
  let current: GutoState = {
    ...makeActiveDuo(dayD),
    waterByDate: { [dayD]: 500 },
  };
  let saveCalls = 0;

  const rolloverRepo: GutoRepository = {
    async load() {
      return structuredClone(current);
    },
    async save(_userId, next) {
      current = structuredClone(next);
      return structuredClone(current);
    },
    async saveWithRevisionCheck(_userId, next, expectedRevision) {
      saveCalls += 1;
      if (saveCalls === 1) {
        // Simulate concurrent 04:00 rollover committing between attempt 1 read and write!
        current = {
          ...current,
          revision: current.revision + 1,
          activeDate: dayDPlus1,
          waterByDate: { ...current.waterByDate, [dayDPlus1]: 0 },
        };
        throw new RevisionConflictError(expectedRevision ?? 0, structuredClone(current));
      }
      current = { ...structuredClone(next), revision: current.revision + 1 };
      return structuredClone(current);
    },
    async listAllUserIds() {
      return [current.access.userId];
    },
    async migrateLegacySingleFileIfPresent() {
      return {
        legacyFileFound: false,
        legacyFilePreserved: false,
        migratedUserIds: [],
        skippedUserIds: [],
        invalidUserIds: [],
      };
    },
    async migrateLocalSqliteToPostgres() {
      return {
        postgresConfigured: false,
        sqlitePreserved: true,
        migratedUserIds: [],
        skippedUserIds: [],
        failedUserIds: [],
      };
    },
  };

  const res = await executeAuthoritativeDuoCommand({
    userId: current.access.userId,
    repository: rolloverRepo,
    expectedRevision: current.revision,
    idempotencyKey: 'water-before-04h-rollover',
    command: { type: 'add_water', amountMl: 300 },
  });

  assert.equal(res.ok, true);
  assert.equal(res.attempts, 2, 'Should have retried once after rollover conflict');
  assert.equal(res.state.activeDate, dayDPlus1, 'Server activeDate rolled over to D+1');
  assert.equal(
    res.state.waterByDate[dayD],
    800,
    'Retry MUST credit 300ml to original operational day D (500 + 300 = 800)',
  );
  assert.equal(
    res.state.waterByDate[dayDPlus1],
    0,
    'Day D+1 MUST NOT receive water recorded on day D before 04:00 rollover',
  );
});

test('Q8 Durable Idempotency Beyond 300 Operations: after 310 distinct persisted commands in SQLite, replaying key #1 returns idempotentReplay=true with zero duplicate mutation', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'guto-idem-q8-'));
  const dbPath = path.join(tmpDir, 'idem-test.sqlite');
  const initial = makeActiveDuo('2026-04-20');
  const uid = initial.access.userId;

  const sqliteTestRepo: GutoRepository = {
    async load(userId) {
      return loadDuoFromSqlite(userId, dbPath);
    },
    async save(userId, state) {
      const r = await saveDuoToSqliteTransactional(userId, state, undefined, dbPath);
      if (!r.ok) throw new RevisionConflictError(0, r.serverState);
      return r.state;
    },
    async saveWithRevisionCheck(
      userId: string,
      state: GutoState,
      expectedRevision?: number,
      options?: SaveRevisionOptions,
    ) {
      const r = await saveDuoToSqliteTransactional(
        userId,
        state,
        expectedRevision,
        dbPath,
        options?.idempotencyKey
          ? { key: options.idempotencyKey, commandType: options.commandType }
          : undefined,
      );
      if (!r.ok) throw new RevisionConflictError(expectedRevision ?? 0, r.serverState);
      return r.state;
    },
    async hasIdempotencyKey(userId: string, key: string) {
      return hasCommandIdempotencyKeyInSqlite(userId, key, dbPath);
    },
    async listAllUserIds() {
      return [uid];
    },
    async migrateLegacySingleFileIfPresent() {
      return {
        legacyFileFound: false,
        legacyFilePreserved: false,
        migratedUserIds: [],
        skippedUserIds: [],
        invalidUserIds: [],
      };
    },
    async migrateLocalSqliteToPostgres() {
      return {
        postgresConfigured: false,
        sqlitePreserved: true,
        migratedUserIds: [],
        skippedUserIds: [],
        failedUserIds: [],
      };
    },
  };

  try {
    await sqliteTestRepo.save(uid, {
      ...initial,
      waterByDate: { '2026-04-20': 0 },
    });

    // Execute 310 distinct add_water (+10 ml) commands with unique keys
    for (let i = 1; i <= 310; i += 1) {
      const r = await executeAuthoritativeDuoCommand({
        userId: uid,
        repository: sqliteTestRepo,
        idempotencyKey: `idem-water-op-${i}`,
        operationalDate: '2026-04-20',
        command: { type: 'add_water', amountMl: 10 },
      });
      assert.equal(r.ok, true);
      assert.equal(r.persisted, true);
    }

    const after310 = await sqliteTestRepo.load(uid);
    assert.ok(after310);
    assert.equal(after310.waterByDate['2026-04-20'], 3100);
    // Snapshot JSON stays compact (<=50) while durable SQL ledger holds all 310 keys!
    assert.ok((after310.appliedCommandKeys?.length ?? 0) <= 50);
    assert.equal(
      (after310.appliedCommandKeys ?? []).includes('idem-water-op-1'),
      false,
      'Key #1 is no longer in compact snapshot window — proof that DB ledger is what catches the replay',
    );

    // Replay command #1 (older than 300 operations) -> MUST be detected via SQL command_idempotency_keys
    const replay = await executeAuthoritativeDuoCommand({
      userId: uid,
      repository: sqliteTestRepo,
      idempotencyKey: 'idem-water-op-1',
      operationalDate: '2026-04-20',
      command: { type: 'add_water', amountMl: 10 },
    });

    assert.equal(replay.ok, true);
    assert.equal(replay.idempotentReplay, true);
    assert.equal(replay.persisted, false);
    assert.equal(
      replay.state.waterByDate['2026-04-20'],
      3100,
      'Replaying key #1 after 310 operations MUST NOT duplicate water mutation',
    );
  } finally {
    closeGutoSqliteDb(dbPath);
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});
