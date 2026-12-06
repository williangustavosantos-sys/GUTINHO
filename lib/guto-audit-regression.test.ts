import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseNaoComoRestrictions,
  collectAllConfirmedFoodExclusions,
} from './guto-memory';
import { interpretFoodDeclarationsSemantically } from './guto-food-safety';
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
} from './guto-engine';
import {
  runWithServerRevisionReevaluation,
  executeAuthoritativeDuoCommand,
  executeHonestTransactionalStreamTurn,
  type TransactionalStreamEvent,
} from './guto-commands';
import { RevisionConflictError, type GutoRepository } from './guto-storage';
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
        humanLabel: 'Refeição registrada',
        ok: true,
        summary: 'Frango com arroz registrado',
      });
      callbacks.onTextDelta('Anotei seu almoço no plano oficial!');
      return {
        reply: 'Anotei seu almoço no plano oficial!',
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
        humanLabel: 'Refeição registrada',
        ok: true,
        summary: 'Frango com arroz registrado',
      });
      callbacks.onTextDelta('Anotei seu almoço!');
      return {
        reply: 'Anotei seu almoço!',
        nextState: {
          ...officialState,
          waterByDate: { ...officialState.waterByDate, '2026-04-20': 350 },
        },
        actions: [{ toolName: 'log_daily_intake', ok: true }],
        createdProposals: [],
        modelsUsed: ['mock-model'],
        latencyMs: 10,
      };
    },
  });
  assert.equal(okRes.ok, true);
  assert.equal(okRes.persisted, true);
  assert.ok(emittedOk.some((e) => e.event === 'action' && e.data.persisted === true));
  assert.ok(emittedOk.some((e) => e.event === 'delta' && e.data.text === 'Anotei seu almoço!'));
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

test('P1 Official Mission Single-Event Consistency: WORKOUT mission completion reconciles mission, workout, validatedWorkoutDates, history and XP', () => {
  const base = makeActiveDuo('2026-04-20');
  const state: GutoState = {
    ...base,
    workout: {
      ...base.workout,
      status: 'pendente',
    },
  };

  const res = completeOfficialDailyMission(state, {
    type: 'WORKOUT',
    outcome: 'partial',
    note: 'Treino adaptado de 18 minutos',
  });

  assert.equal(res.mission.status, 'COMPLETED');
  assert.equal(res.xpAwarded, 30);
  assert.ok(
    res.nextState.validatedWorkoutDates.includes('2026-04-20'),
    'Completing WORKOUT official mission (partial/adapted) MUST record activeDate in validatedWorkoutDates so Arena/Percurso/Avatar stay consistent',
  );
  assert.equal(
    res.nextState.workout.status,
    'concluido',
    'Completing WORKOUT official mission MUST reconcile workout.status to concluido',
  );
  assert.ok(
    res.nextState.workoutHistory.some((h) => h.date === '2026-04-20' && h.status === 'concluido'),
    'Completing WORKOUT official mission MUST record workoutHistory entry for activeDate',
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
  assert.equal(
    toolRes.nextState.proactivePlannedActions?.[0]?.status,
    'invalidated',
    'resolve_commitment_status(cancelado) MUST invalidate linked proactive actions',
  );
  assert.equal(
    toolRes.nextState.xpProtection?.active,
    false,
    'resolve_commitment_status(cancelado) MUST revert XP protection bound to the cancelled commitment',
  );
  assert.equal(
    toolRes.nextState.memories.find((m) => m.id === 'mem-roma-1')?.status,
    'resolved',
    'Canceling a commitment MUST resolve linked temporary memory',
  );
  assert.equal(
    toolRes.nextState.workout.durationMin,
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
  // Real disk check: currently 0/89 MP4 files exist in public/exercise/visuals/
  assert.equal(
    isOfficialExercisePrescribable(sample),
    false,
    `Exercise "${sample.id}" must NOT be prescribable when its physical MP4 "${sample.videoUrl}" does not exist on disk!`,
  );

  const subsMissing = suggestExerciseSubstitutes('supino_reto');
  assert.equal(
    subsMissing.length,
    0,
    `suggestExerciseSubstitutes must return 0 candidates when no physical MP4 exists on disk, got: ${subsMissing.join(', ')}`,
  );

  // Simulated presence of valid physical MP4 files proves the catalog & substitutes activate cleanly once transferred
  assert.equal(
    isOfficialExercisePrescribable(sample, { mediaVerifier: () => true }),
    true,
    'Exercise with valid physical MP4 must be prescribable',
  );
  const subsAvailable = suggestExerciseSubstitutes('supino_reto', { mediaVerifier: () => true });
  assert.ok(
    subsAvailable.length > 0,
    'suggestExerciseSubstitutes must return valid substitutes when physical MP4s exist on disk',
  );
});
