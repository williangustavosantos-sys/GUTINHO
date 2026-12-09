import 'dotenv/config';
import test from 'node:test';
import { isolateTestDataDir } from './guto-test-data-dir';
const TEST_DATA_DIR = isolateTestDataDir('guto-transversal-contracts-');
import assert from 'node:assert/strict';
import {
  guardGeminiFoodDeclarations,
  isDeclarationGroundedInInput,
} from './guto-food-safety';
import {
  collectAllConfirmedFoodExclusions,
  hasMaterialPendingFoodSafetyBlock,
  parseNaoComoRestrictions,
} from './guto-memory';
import {
  advanceStateToDate,
  authorizePrescriptionChange,
  commitProposal,
  completeOfficialDailyMission,
  updateCalibrationProfileAndReevaluate,
} from './guto-engine';
import { executeGutoCapability } from './guto-capabilities';
import {
  CommandValidationError,
  executeAuthoritativeDuoCommand,
  STATE_EDIT_COMMANDS,
} from './guto-commands';
import {
  IdempotencyConflictError,
  RevisionConflictError,
  serverFileGutoRepository,
} from './guto-storage';
import {
  generateGutoDietForStudent,
  generateGutoWeeklyPlanForStudent,
  updateStudentOfficialDietByProfessional,
  updateStudentOfficialWeeklyPlanByCoach,
} from './guto-studio';
import {
  getCanonicalEvolutionStageId,
  isRealIsoCalendarDate,
  rankArenaRows,
  validateOperationalDate,
} from './guto-time-and-bond';
import { createInitialGutoState } from './guto-seed';
import {
  deleteDuoFromPostgres,
  isCloudSqlConfigured,
  loadDuoFromPostgres,
  saveDuoToPostgresTransactional,
} from '../src/db/guto-pg-repository.ts';
import type { GutoState } from './guto-types';

function makeSyntheticDuo(userId: string, activeDate = '2026-05-12'): GutoState {
  const base = createInitialGutoState(activeDate);
  return {
    ...base,
    revision: 1,
    activeDate,
    xpTotal: 100,
    xpByDate: {},
    xpEventKeys: [],
    dailyMissions: [],
    validatedWorkoutDates: [],
    meals: [],
    waterByDate: { [activeDate]: 0 },
    commitments: [],
    proposals: [],
    memories: [],
    coachAlerts: [],
    prescriptionHistory: [],
    foodRestrictions: [],
    appliedCommandKeys: [],
    activation: {
      ...base.activation,
      completed: true,
      consentAcceptedAt: `${activeDate}T08:00:00.000Z`,
      calibration: {
        ...base.activation.calibration,
        eatsEverything: true,
        dietaryRestrictions: '',
      },
    },
    access: {
      ...base.access,
      userId,
      tenantId: 'org-audit-lab',
      tenantName: 'GUTO Audit Lab',
      linkedProfessionals: [
        {
          id: 'coach-rafael',
          role: 'treinador',
          name: 'Coach Rafael',
          canAccessDuplaConversation: false,
        },
        {
          id: 'nutri-camila',
          role: 'nutricionista',
          name: 'Nutri Camila',
          canAccessDuplaConversation: false,
        },
      ],
    },
    settings: {
      ...base.settings,
      userName: 'Teste Transversal',
    },
    weeklyPlan: {
      ...base.weeklyPlan,
      prescribedBy: 'coach',
      modality: 'professional',
      coachName: 'Coach Rafael',
      lockedByProfessional: true,
      allowSessionAdaptation: true,
    },
    dietPlan: {
      ...base.dietPlan,
      prescribedBy: 'nutritionist',
      modality: 'professional',
      authorName: 'Nutri Camila',
      sourceLabel: 'Plano Oficial Nutri Camila',
      lockedByProfessional: true,
      needsProfessionalReview: false,
      safetyBlocked: false,
    },
  };
}

// ============================================================================
// AREA 1 — P0: UNIVERSAL FOOD SAFETY (PT / IT / EN)
// ============================================================================

test('Area 1.1 (P0 Food Safety): LLM eats_normally or negated_restriction NEVER silences an explicit allergy (PT/IT/EN) — emits protective pending_clarification', () => {
  const cases: Array<{
    lang: 'pt-BR' | 'it-IT' | 'en-US';
    text: string;
    polarity: 'eats_normally' | 'negated_restriction';
    target: string;
    allergenCategory: 'peanut' | 'shellfish';
    rawSpan: string;
  }> = [
    {
      lang: 'pt-BR',
      text: 'Tenho alergia a amendoim',
      polarity: 'eats_normally',
      target: 'amendoim',
      allergenCategory: 'peanut',
      rawSpan: 'alergia a amendoim',
    },
    {
      lang: 'pt-BR',
      text: 'Sou alérgico a camarão',
      polarity: 'negated_restriction',
      target: 'camarao',
      allergenCategory: 'shellfish',
      rawSpan: 'alérgico a camarão',
    },
    {
      lang: 'it-IT',
      text: 'Sono allergico alle arachidi',
      polarity: 'eats_normally',
      target: 'amendoim',
      allergenCategory: 'peanut',
      rawSpan: 'allergico alle arachidi',
    },
    {
      lang: 'en-US',
      text: 'I am allergic to shellfish',
      polarity: 'negated_restriction',
      target: 'frutos_do_mar',
      allergenCategory: 'shellfish',
      rawSpan: 'allergic to shellfish',
    },
    {
      lang: 'en-US',
      text: 'I am allergic to shrimp',
      polarity: 'eats_normally',
      target: 'camarao',
      allergenCategory: 'shellfish',
      rawSpan: 'allergic to shrimp',
    },
  ];

  for (const c of cases) {
    const guarded = guardGeminiFoodDeclarations(
      c.text,
      [
        {
          rawSpan: c.rawSpan,
          canonicalTarget: c.target,
          allergenCategory: c.allergenCategory,
          polarity: c.polarity,
          classification: 'preference',
          needsClarification: false,
        },
      ],
      'chat',
    );

    assert.ok(
      guarded.items.length >= 1,
      `[${c.lang}] Must preserve explicit allergy instead of dropping it`,
    );
    const item = guarded.items[0];
    assert.equal(
      item.status,
      'pending_clarification',
      `[${c.lang}] Contradiction must enter pending_clarification`,
    );
    assert.equal(
      item.protectiveSafetyHold,
      true,
      `[${c.lang}] Must activate protectiveSafetyHold`,
    );
    assert.ok(
      item.divergenceNote && item.divergenceNote.length > 0,
      `[${c.lang}] Must record divergenceNote`,
    );

    const exclusions = collectAllConfirmedFoodExclusions({
      ...makeSyntheticDuo('food-safety-test'),
      foodRestrictions: guarded.items,
    });
    assert.ok(
      exclusions.length >= 1,
      `[${c.lang}] Protective hold must block allergen in nutrition engine`,
    );
  }
});

test('Area 1.2 (P0 Food Safety): Partially fabricated evidence in rawSpan is strictly rejected by grounding guard', () => {
  const input = 'Não como peixe';
  // Only "peixe" appears in input, while "camarão" is fabricated -> MUST FAIL grounding!
  assert.equal(
    isDeclarationGroundedInInput(input, {
      rawSpan: 'peixe e camarão',
      canonicalTarget: 'camarao',
      allergenCategory: 'shellfish',
      polarity: 'restrict',
      classification: 'allergy',
      needsClarification: false,
    }),
    false,
  );
  // Fabricated unknown canonicalTarget not present in input -> MUST FAIL grounding!
  assert.equal(
    isDeclarationGroundedInInput(input, {
      rawSpan: 'peixe',
      canonicalTarget: 'frutadodragao',
      allergenCategory: 'unknown',
      polarity: 'restrict',
      classification: 'allergy',
      needsClarification: false,
    }),
    false,
  );
  // Genuine grounded declaration passes
  assert.equal(
    isDeclarationGroundedInInput(input, {
      rawSpan: 'peixe',
      canonicalTarget: 'peixe',
      allergenCategory: 'fish',
      polarity: 'restrict',
      classification: 'preference',
      needsClarification: false,
    }),
    true,
  );
});

test('Area 1.3 (P0 Food Safety): Unknown foods omitted by LLM in PT/IT/EN are recovered deterministically as pending_clarification', () => {
  const inputs = [
    { lang: 'pt-BR', text: 'Tenho alergia a carambola', expectedNeedle: 'carambola' },
    { lang: 'it-IT', text: 'Sono allergico al radicchio', expectedNeedle: 'radicchio' },
    { lang: 'en-US', text: 'I am allergic to jackfruit', expectedNeedle: 'jackfruit' },
  ];

  for (const tc of inputs) {
    const guarded = guardGeminiFoodDeclarations(tc.text, [], 'chat');
    assert.ok(
      guarded.items.some(
        (i) =>
          i.status === 'pending_clarification' &&
          (i.rawText.toLowerCase().includes(tc.expectedNeedle) ||
            i.normalizedTarget.toLowerCase().includes(tc.expectedNeedle)),
      ),
      `[${tc.lang}] Unknown food "${tc.expectedNeedle}" must be recovered as pending_clarification`,
    );
  }
});

test('Area 1.4 (P0 Food Safety): Severe reaction protects food WITHOUT fabricating a confirmed clinical allergy diagnosis', () => {
  const items = parseNaoComoRestrictions('Minha garganta fecha quando como nozes', 'chat');
  assert.ok(items.length >= 1);
  const nuts = items.find(
    (i) => i.normalizedTarget === 'castanhas' || i.normalizedTarget === 'nozes',
  );
  assert.ok(nuts, 'Must identify castanhas/nozes');
  assert.equal(nuts.classification, 'allergy', 'Must protect at allergy safety level');
  assert.equal(nuts.protectiveSafetyHold, true);
  assert.equal(nuts.clinicalUncertainty, 'reported_severe_reaction_unconfirmed');
  assert.ok(
    nuts.reportedSymptomNote,
    'Must preserve reported symptom note without inventing diagnosis',
  );
});

test('Area 1.5 (P0 Food Safety): eatsEverything=true cannot silently wipe confirmed allergy; nutrition tools block when safety hold is pending', () => {
  let state = makeSyntheticDuo('food-wipe-guard');
  state = {
    ...state,
    dietPlan: {
      ...state.dietPlan,
      prescribedBy: 'guto',
      modality: 'guto',
      lockedByProfessional: false,
    },
  };

  state = updateCalibrationProfileAndReevaluate(
    state,
    { dietaryRestrictions: 'Tenho alergia a leite e derivados', eatsEverything: false },
    'settings',
  );
  assert.ok(
    (state.foodRestrictions ?? []).some(
      (r) => r.classification === 'allergy' && r.status === 'confirmed',
    ),
  );

  // Attempt silent wipe via eatsEverything=true WITHOUT allowRetractConfirmed
  const afterWipeAttempt = updateCalibrationProfileAndReevaluate(
    state,
    { eatsEverything: true, dietaryRestrictions: '' },
    'settings',
  );
  const preservedHold = (afterWipeAttempt.foodRestrictions ?? []).find(
    (r) => r.protectiveSafetyHold === true && r.status === 'pending_clarification',
  );
  assert.ok(
    preservedHold,
    'Silent eatsEverything=true MUST preserve confirmed allergy in pending_clarification + protectiveSafetyHold',
  );
  assert.equal(hasMaterialPendingFoodSafetyBlock(afterWipeAttempt).blocked, true);

  // propose_official_diet_change MUST be blocked while pending safety hold exists
  const propRes = executeGutoCapability(afterWipeAttempt, 'propose_official_diet_change', {
    mealCategory: 'almoco',
    originalFood: 'Arroz branco cozido',
    substituteFood: 'polenta',
  });
  assert.equal(propRes.result.ok, false);
  assert.match(propRes.result.error ?? '', /restrição alimentar pendente/i);
});

// ============================================================================
// AREA 2 — P0: UNIVERSAL PROFESSIONAL AUTHORITY & RBAC
// ============================================================================

test('Area 2 (P0 Professional Authority & RBAC): Unified gate blocks Admin/Empresa prescription, blocks GUTO overwrite of protected plans, and preserves history on authorized modality transition', () => {
  const state = makeSyntheticDuo('auth-gate-unit');

  const adminDiet = authorizePrescriptionChange({
    state,
    domain: 'diet',
    changeKind: 'professional_publish',
    actor: { role: 'admin', actorId: 'adm-1', canPrescribeDiet: false },
  });
  assert.equal(adminDiet.allowed, false);
  assert.equal(adminDiet.status, 403);

  const empresaWorkout = authorizePrescriptionChange({
    state,
    domain: 'workout',
    changeKind: 'professional_publish',
    actor: { role: 'empresa', actorId: 'emp-1', canPrescribeWorkout: false },
  });
  assert.equal(empresaWorkout.allowed, false);
  assert.equal(empresaWorkout.status, 403);

  const coachOnlyDiet = authorizePrescriptionChange({
    state,
    domain: 'diet',
    changeKind: 'professional_publish',
    actor: { role: 'coach', actorId: 'coach-1', canPrescribeDiet: false },
  });
  assert.equal(coachOnlyDiet.allowed, false);
  assert.equal(coachOnlyDiet.status, 403);

  const gutoWorkout = authorizePrescriptionChange({
    state,
    domain: 'workout',
    changeKind: 'guto_generation',
    actor: { role: 'guto' },
  });
  assert.equal(gutoWorkout.allowed, false);
  assert.equal(gutoWorkout.status, 409);

  const gutoDiet = authorizePrescriptionChange({
    state,
    domain: 'diet',
    changeKind: 'guto_generation',
    actor: { role: 'guto' },
  });
  assert.equal(gutoDiet.allowed, false);
  assert.equal(gutoDiet.status, 409);

  const transition = authorizePrescriptionChange({
    state,
    domain: 'diet',
    changeKind: 'authorized_modality_transition',
    actor: { role: 'nutritionist', actorId: 'nutri-1', canPrescribeDiet: true },
    explicitTransitionAuthorized: true,
    reason: 'Transição formal para acompanhamento pelo GUTO',
  });
  assert.equal(transition.allowed, true);
  assert.equal(transition.requiresHistoryRecord, true);

  const stateWithTamperedProposal: GutoState = {
    ...state,
    proposals: [
      {
        id: 'prop-bypass-diet',
        type: 'update_official_diet',
        title: 'Tentativa direta em dieta protegida',
        summary: 'Bypass direto',
        impactDetail: 'Substituição',
        status: 'pending',
        createdAt: '2026-05-12T10:00:00.000Z',
        payload: {
          mealCategory: 'almoco',
          originalFoodName: 'Arroz branco cozido',
          newItem: {
            foodKey: 'polenta',
            name: 'Polenta cozida',
            grams: 200,
            calories: 140,
            proteinGrams: 3,
            carbsGrams: 30,
            fatGrams: 1,
          },
        },
      },
    ],
  };
  const committed = commitProposal(stateWithTamperedProposal, 'prop-bypass-diet');
  assert.equal(committed.ok, false);
  assert.match(committed.message, /protegida/i);
});

// ============================================================================
// AREA 3 — P0: OPERATIONAL DATE VALIDATION
// ============================================================================

test('Area 3.1 (P0 Calendar & Operational Date): rejects impossible dates, future dates, and out-of-window past dates; accepts valid active/late logs and future commitments', () => {
  assert.equal(isRealIsoCalendarDate('2026-02-31'), false);
  assert.equal(isRealIsoCalendarDate('2026-02-29'), false);
  assert.equal(isRealIsoCalendarDate('2024-02-29'), true);
  assert.equal(isRealIsoCalendarDate('2026-13-01'), false);

  const activeDate = '2026-05-12';
  assert.equal(validateOperationalDate({ date: '2026-02-31', activeDate }).ok, false);
  assert.equal(validateOperationalDate({ date: '2026-05-13', activeDate }).ok, false);
  assert.equal(validateOperationalDate({ date: '2099-01-01', activeDate }).ok, false);
  assert.equal(validateOperationalDate({ date: '2026-01-01', activeDate }).ok, false);
  assert.equal(validateOperationalDate({ date: '2026-05-12', activeDate }).ok, true);
  assert.equal(validateOperationalDate({ date: '2026-05-11', activeDate }).ok, true);
  assert.equal(
    validateOperationalDate({ date: '2026-06-15', activeDate, allowFuture: true }).ok,
    true,
  );
  assert.equal(
    validateOperationalDate({ date: '2026-02-30', activeDate, allowFuture: true }).ok,
    false,
  );
});

// ============================================================================
// AREA 5 — P1: TRUE MISSION CONFIRMATION (ZERO DEFAULT TO COMPLETED)
// ============================================================================

test('Area 5 (P1 Mission Confirmation): omitted/unknown/interrupted/partial outcomes NEVER default to completed or award XP', () => {
  const base = makeSyntheticDuo('mission-honesty-test', '2026-05-12');

  const omitted = completeOfficialDailyMission(base, { type: 'WORKOUT' });
  assert.equal(omitted.xpAwarded, 0);
  assert.equal(omitted.mission.outcome, 'unknown');
  assert.equal(omitted.mission.status, 'OPEN');
  assert.equal(omitted.nextState.xpTotal, 100);
  assert.equal(omitted.nextState.workout.status, base.workout.status);
  assert.notEqual(omitted.nextState.workout.status, 'concluido');

  const interrupted = completeOfficialDailyMission(base, {
    type: 'WORKOUT',
    outcome: 'interrupted',
  });
  assert.equal(interrupted.xpAwarded, 0);
  assert.equal(interrupted.mission.status, 'INTERRUPTED');
  assert.equal(interrupted.nextState.xpTotal, 100);
  assert.notEqual(interrupted.nextState.workout.status, 'concluido');

  const toolOmitted = executeGutoCapability(base, 'complete_official_mission', {
    type: 'WORKOUT',
  });
  assert.equal(toolOmitted.result.ok, false);
  assert.equal(toolOmitted.nextState.xpTotal, 100);

  const completed = completeOfficialDailyMission(base, {
    type: 'WORKOUT',
    outcome: 'completed',
  });
  assert.equal(completed.xpAwarded, 30);
  assert.equal(completed.mission.status, 'COMPLETED');
  assert.equal(completed.nextState.xpTotal, 130);
  assert.equal(completed.nextState.workout.status, 'concluido');
  assert.ok(completed.nextState.validatedWorkoutDates.includes('2026-05-12'));

  const duplicate = completeOfficialDailyMission(completed.nextState, {
    type: 'WORKOUT',
    outcome: 'completed',
  });
  assert.equal(duplicate.xpAwarded, 0);
  assert.equal(duplicate.nextState.xpTotal, 130);
});

// ============================================================================
// REAL CLOUD SQL POSTGRESQL: AREAS 2, 3, 4 + FULL INTEGRATED END-TO-END JOURNEY
// ============================================================================

test(
  'Real PostgreSQL (Areas 3 & 4): mandatory idempotencyKey, simultaneous concurrent duplicate deduplication, 409 conflict on reused key with different params/actor, original result replay distinct from current state, and server-owned concurrency',
  { skip: !isCloudSqlConfigured() },
  async () => {
    const uid = `pg-idem-test-${Date.now()}`;
    const activeDate = '2026-05-12';
    const seed = makeSyntheticDuo(uid, activeDate);

    try {
      await serverFileGutoRepository.save(uid, seed);

      // 1) Missing idempotencyKey MUST be rejected (400)
      await assert.rejects(
        () =>
          executeAuthoritativeDuoCommand({
            userId: uid,
            command: { type: 'add_water', amountMl: 250 },
            operationalDate: activeDate,
          }),
        (err: unknown) => err instanceof CommandValidationError && err.status === 400,
      );

      // 2) Impossible calendar date or future date MUST be rejected (400)
      await assert.rejects(
        () =>
          executeAuthoritativeDuoCommand({
            userId: uid,
            idempotencyKey: 'bad-date-1',
            operationalDate: '2026-02-31',
            command: { type: 'add_water', amountMl: 250 },
          }),
        (err: unknown) => err instanceof CommandValidationError && err.status === 400,
      );
      await assert.rejects(
        () =>
          executeAuthoritativeDuoCommand({
            userId: uid,
            idempotencyKey: 'future-date-1',
            operationalDate: '2099-01-01',
            command: { type: 'add_water', amountMl: 250 },
          }),
        (err: unknown) => err instanceof CommandValidationError && err.status === 400,
      );

      // 3) TWO SIMULTANEOUS CONCURRENT requests with SAME idempotencyKey -> executed ONCE (+250ml)
      const [r1, r2] = await Promise.all([
        executeAuthoritativeDuoCommand({
          userId: uid,
          actorId: uid,
          idempotencyKey: 'concurrent-water-key-1',
          operationalDate: activeDate,
          command: { type: 'add_water', amountMl: 250 },
        }),
        executeAuthoritativeDuoCommand({
          userId: uid,
          actorId: uid,
          idempotencyKey: 'concurrent-water-key-1',
          operationalDate: activeDate,
          command: { type: 'add_water', amountMl: 250 },
        }),
      ]);
      assert.equal(r1.ok, true);
      assert.equal(r2.ok, true);
      assert.equal(Number(r1.persisted) + Number(r2.persisted), 1);
      assert.equal(
        Number(Boolean(r1.idempotentReplay)) + Number(Boolean(r2.idempotentReplay)),
        1,
      );

      const afterConcurrent = await loadDuoFromPostgres(uid);
      assert.ok(afterConcurrent);
      assert.equal(afterConcurrent.waterByDate[activeDate], 250);

      // 4) Reusing SAME key with DIFFERENT params -> 409 IdempotencyConflictError
      await assert.rejects(
        () =>
          executeAuthoritativeDuoCommand({
            userId: uid,
            actorId: uid,
            idempotencyKey: 'concurrent-water-key-1',
            operationalDate: activeDate,
            command: { type: 'add_water', amountMl: 600 },
          }),
        (err: unknown) => err instanceof IdempotencyConflictError,
      );

      // 5) Reusing SAME key with DIFFERENT actorId -> 409 IdempotencyConflictError
      await assert.rejects(
        () =>
          executeAuthoritativeDuoCommand({
            userId: uid,
            actorId: 'other-actor-999',
            idempotencyKey: 'concurrent-water-key-1',
            operationalDate: activeDate,
            command: { type: 'add_water', amountMl: 250 },
          }),
        (err: unknown) => err instanceof IdempotencyConflictError,
      );

      // 6) Advance Duo state further (+500ml -> total 750ml), then replay key #1:
      //    originalResult reflects 250ml, while current state reflects 750ml!
      const secondOp = await executeAuthoritativeDuoCommand({
        userId: uid,
        actorId: uid,
        idempotencyKey: 'second-water-key-2',
        operationalDate: activeDate,
        command: { type: 'add_water', amountMl: 500 },
      });
      assert.equal(secondOp.state.waterByDate[activeDate], 750);

      const replayAfterAdvance = await executeAuthoritativeDuoCommand({
        userId: uid,
        actorId: uid,
        idempotencyKey: 'concurrent-water-key-1',
        operationalDate: activeDate,
        command: { type: 'add_water', amountMl: 250 },
      });
      assert.equal(replayAfterAdvance.idempotentReplay, true);
      assert.equal(replayAfterAdvance.persisted, false);
      assert.equal(
        replayAfterAdvance.originalResult?.message,
        'Hidratação atualizada (250 ml).',
      );
      assert.equal(replayAfterAdvance.state.waterByDate[activeDate], 750);

      // 7) Server-owned concurrency: edit commands require expectedRevision & reject stale revision (409)
      assert.ok(STATE_EDIT_COMMANDS.has('update_settings'));
      await assert.rejects(
        () =>
          executeAuthoritativeDuoCommand({
            userId: uid,
            actorId: uid,
            idempotencyKey: 'edit-missing-rev',
            command: { type: 'update_settings', settings: { dailyCalories: 2300 } },
          }),
        (err: unknown) => err instanceof CommandValidationError && err.status === 400,
      );
      await assert.rejects(
        () =>
          executeAuthoritativeDuoCommand({
            userId: uid,
            actorId: uid,
            expectedRevision: 1,
            idempotencyKey: 'edit-stale-rev',
            command: { type: 'update_settings', settings: { dailyCalories: 1900 } },
          }),
        (err: unknown) => err instanceof RevisionConflictError,
      );

      // 8) Direct DB-level concurrent transaction race (bypassing in-memory withDuoLock)
      const latest = await loadDuoFromPostgres(uid);
      assert.ok(latest);
      const [pgTxA, pgTxB] = await Promise.all([
        saveDuoToPostgresTransactional(uid, latest, latest.revision, {
          key: 'raw-pg-tx-race-key',
          actorId: uid,
          commandType: 'add_water',
          requestHash: 'hash-abc',
          result: { ok: true, xpAwarded: 0, message: 'Raw PG tx A' },
        }),
        saveDuoToPostgresTransactional(uid, latest, latest.revision, {
          key: 'raw-pg-tx-race-key',
          actorId: uid,
          commandType: 'add_water',
          requestHash: 'hash-abc',
          result: { ok: true, xpAwarded: 0, message: 'Raw PG tx B' },
        }),
      ]);
      assert.equal(pgTxA.ok, true);
      assert.equal(pgTxB.ok, true);
      if (pgTxA.ok && pgTxB.ok) {
        assert.equal(
          Number(Boolean(pgTxA.idempotentReplay)) + Number(Boolean(pgTxB.idempotentReplay)),
          1,
        );
      }
    } finally {
      await deleteDuoFromPostgres(uid);
    }
  },
);

test(
  'Integrated End-to-End Journey on Real PostgreSQL: linked Duo -> protected workout & diet -> new food restriction -> commitment negotiation -> legitimate workout adaptation -> info correction -> concurrent write -> next day coherence across Mission/XP/Memory/Arena/Avatar/Percurso',
  { skip: !isCloudSqlConfigured() },
  async () => {
    const uid = `pg-e2e-journey-${Date.now()}`;
    const day1 = '2026-05-12';
    const day2 = '2026-05-13';
    const initial = makeSyntheticDuo(uid, day1);

    try {
      // STEP 1: Persist Duo linked to Coach Rafael + Nutri Camila with protected workout & diet in REAL PostgreSQL
      await serverFileGutoRepository.save(uid, initial);

      // Studio automatic generation MUST be blocked (409) on protected workout & protected diet
      const blockedWorkoutGen = await generateGutoWeeklyPlanForStudent({
        userId: uid,
        actor: { role: 'coach', actorId: 'coach-rafael', canPrescribeWorkout: true },
      });
      assert.equal(blockedWorkoutGen.ok, false);
      if (!blockedWorkoutGen.ok) assert.equal(blockedWorkoutGen.status, 409);

      const blockedDietGen = await generateGutoDietForStudent({
        userId: uid,
        actor: { role: 'nutritionist', actorId: 'nutri-camila', canPrescribeDiet: true },
      });
      assert.equal(blockedDietGen.ok, false);
      if (!blockedDietGen.ok) assert.equal(blockedDietGen.status, 409);

      // Admin CANNOT publish official workout or diet!
      await assert.rejects(
        () =>
          updateStudentOfficialWeeklyPlanByCoach({
            userId: uid,
            coachName: 'Admin Intruso',
            planName: 'Plano Indevido',
            days: initial.weeklyPlan.days,
            actor: { role: 'admin', actorId: 'adm-1', canPrescribeWorkout: false },
          }),
        /Separação profissional/i,
      );

      const blockedAdminDiet = await updateStudentOfficialDietByProfessional({
        userId: uid,
        authorId: 'adm-1',
        authorName: 'Admin Intruso',
        sourceLabel: 'Tentativa Admin',
        slots: initial.dietPlan.slots,
        actor: { role: 'admin', actorId: 'adm-1', canPrescribeDiet: false },
      });
      assert.equal(blockedAdminDiet.ok, false);

      // STEP 2: Duo reports new food restriction ("Tenho alergia a peixe e amendoim")
      const current = (await loadDuoFromPostgres(uid))!;
      const calRes = await executeAuthoritativeDuoCommand({
        userId: uid,
        actorId: uid,
        expectedRevision: current.revision,
        idempotencyKey: 'e2e-step2-food-restriction',
        operationalDate: day1,
        command: {
          type: 'update_calibration',
          naoComoText: 'Tenho alergia a peixe e amendoim',
          eatsEverything: false,
        },
      });
      assert.equal(calRes.ok, true);
      assert.equal(calRes.persisted, true);
      assert.ok(
        (calRes.state.foodRestrictions ?? []).some(
          (r) => r.normalizedTarget === 'peixe' && r.classification === 'allergy',
        ),
      );
      assert.ok(
        (calRes.state.foodRestrictions ?? []).some(
          (r) => r.normalizedTarget === 'amendoim' && r.classification === 'allergy',
        ),
      );
      // Nutri Camila's diet authorship preserved!
      assert.equal(calRes.state.dietPlan.prescribedBy, 'nutritionist');
      assert.equal(calRes.state.dietPlan.authorName, 'Nutri Camila');
      assert.equal(calRes.state.dietPlan.lockedByProfessional, true);

      // STEP 3: Negotiates commitment (v1 created -> cancelled -> v2 rescheduled to day2)
      const addCmt = await executeAuthoritativeDuoCommand({
        userId: uid,
        actorId: uid,
        idempotencyKey: 'e2e-step3-add-cmt',
        operationalDate: day1,
        command: {
          type: 'add_commitment',
          commitment: {
            id: 'cmt-reuniao-v1',
            title: 'Reunião com cliente',
            date: day1,
            startTime: '18:00',
            endTime: '19:30',
            category: 'trabalho',
            priority: 'alta',
            status: 'pendente',
            source: 'manual',
          },
        },
      });
      assert.equal(addCmt.ok, true);

      const cancelCmt = await executeAuthoritativeDuoCommand({
        userId: uid,
        actorId: uid,
        expectedRevision: addCmt.state.revision,
        idempotencyKey: 'e2e-step3-cancel-cmt',
        operationalDate: day1,
        command: {
          type: 'cancel_or_delete_commitment',
          commitmentId: 'cmt-reuniao-v1',
          reason: 'Reagendada para amanhã às 10:00',
        },
      });
      assert.equal(cancelCmt.ok, true);

      const addCmtV2 = await executeAuthoritativeDuoCommand({
        userId: uid,
        actorId: uid,
        idempotencyKey: 'e2e-step3-add-cmt-v2',
        operationalDate: day1,
        command: {
          type: 'add_commitment',
          commitment: {
            id: 'cmt-reuniao-v2',
            title: 'Reunião com cliente (reagendada)',
            date: day2,
            startTime: '10:00',
            endTime: '11:00',
            category: 'trabalho',
            priority: 'alta',
            status: 'pendente',
            source: 'guto',
          },
        },
      });
      assert.equal(addCmtV2.ok, true);

      // STEP 4: Legitimately adapts today's workout to 25 minutes WITHOUT mutating Coach's weeklyPlan
      const originalCoachPlanJson = JSON.stringify(addCmtV2.state.weeklyPlan);
      const adaptRes = await executeAuthoritativeDuoCommand({
        userId: uid,
        actorId: uid,
        idempotencyKey: 'e2e-step4-adapt-25m',
        operationalDate: day1,
        command: { type: 'adapt_workout_minutes', minutes: 25 },
      });
      assert.equal(adaptRes.ok, true);
      assert.equal(adaptRes.state.workout.durationMin, 25);
      assert.ok(adaptRes.state.workout.durationMin < adaptRes.state.workout.baseDurationMin);
      assert.equal(
        JSON.stringify(adaptRes.state.weeklyPlan),
        originalCoachPlanJson,
        'Legitimate daily workout adaptation MUST NOT alter Coach official weeklyPlan',
      );

      // Confirm adapted workout completion explicitly (interrupted_adapted -> +30 XP once)
      const finishWorkout = await executeAuthoritativeDuoCommand({
        userId: uid,
        actorId: uid,
        idempotencyKey: 'e2e-step4-complete-adapted',
        operationalDate: day1,
        command: { type: 'finalize_workout', outcome: 'interrupted_adapted' },
      });
      assert.equal(finishWorkout.ok, true);
      assert.equal(finishWorkout.xpAwarded, 30);
      assert.equal(finishWorkout.state.xpTotal, 130);

      // STEP 5: Corrects a previously declared info (adds preference memory & updates window)
      const addMem = await executeAuthoritativeDuoCommand({
        userId: uid,
        actorId: uid,
        idempotencyKey: 'e2e-step5-mem-1',
        operationalDate: day1,
        command: {
          type: 'add_memory',
          memory: {
            id: 'mem-window-old',
            category: 'preferencia',
            scope: 'permanent',
            status: 'active',
            content: 'Prefiro treinar às 06:30 antes do trabalho',
            createdAt: `${day1}T12:00:00.000Z`,
            pinned: false,
            source: 'manual',
          },
        },
      });
      assert.equal(addMem.ok, true);

      const revBeforeCorrection = addMem.state.revision;
      const correctSettings = await executeAuthoritativeDuoCommand({
        userId: uid,
        actorId: uid,
        expectedRevision: revBeforeCorrection,
        idempotencyKey: 'e2e-step5-correct-settings',
        operationalDate: day1,
        command: {
          type: 'update_settings',
          settings: { preferredWorkoutWindow: '06:30' },
        },
      });
      assert.equal(correctSettings.ok, true);
      assert.equal(correctSettings.state.settings.preferredWorkoutWindow, '06:30');

      // STEP 6: Faces a concurrent stale write -> rejected 409, newer edit preserved
      await assert.rejects(
        () =>
          executeAuthoritativeDuoCommand({
            userId: uid,
            actorId: uid,
            expectedRevision: revBeforeCorrection,
            idempotencyKey: 'e2e-step6-stale-concurrent-edit',
            operationalDate: day1,
            command: {
              type: 'update_settings',
              settings: { preferredWorkoutWindow: '21:00' },
            },
          }),
        (err: unknown) => err instanceof RevisionConflictError,
      );

      // STEP 7: Returns next operational day (day2) and verifies cross-surface coherence
      const beforeRollover = (await loadDuoFromPostgres(uid))!;
      assert.equal(beforeRollover.settings.preferredWorkoutWindow, '06:30');
      const rolledOver = advanceStateToDate(beforeRollover, day2);
      await serverFileGutoRepository.saveWithRevisionCheck(
        uid,
        rolledOver,
        beforeRollover.revision,
      );

      const day2State = (await loadDuoFromPostgres(uid))!;
      assert.equal(day2State.activeDate, day2);

      // 7a. Food restrictions preserved across day rollover in PostgreSQL
      assert.ok(
        (day2State.foodRestrictions ?? []).some((r) => r.normalizedTarget === 'peixe'),
      );
      assert.ok(
        (day2State.foodRestrictions ?? []).some((r) => r.normalizedTarget === 'amendoim'),
      );

      // 7b. Professional authorship respected on both workout & diet
      assert.equal(day2State.weeklyPlan.prescribedBy, 'coach');
      assert.equal(day2State.weeklyPlan.coachName, 'Coach Rafael');
      assert.equal(day2State.weeklyPlan.lockedByProfessional, true);
      assert.equal(day2State.dietPlan.prescribedBy, 'nutritionist');
      assert.equal(day2State.dietPlan.authorName, 'Nutri Camila');
      assert.equal(day2State.dietPlan.lockedByProfessional, true);

      // 7c. Commitment history reflects v1 cancelled and v2 active on day 2 (Percurso coherence)
      const cmtV1 = day2State.commitments.find((c) => c.id === 'cmt-reuniao-v1');
      const cmtV2 = day2State.commitments.find((c) => c.id === 'cmt-reuniao-v2');
      assert.equal(cmtV1?.status, 'cancelado');
      assert.equal(cmtV2?.status, 'pendente');
      assert.equal(cmtV2?.date, day2);

      // 7d. Mission outcome & XP consistency
      const day1Mission = (day2State.dailyMissions ?? []).find(
        (m) => m.operationalDay === day1,
      );
      assert.equal(day1Mission?.status, 'COMPLETED');
      assert.equal(day1Mission?.outcome, 'interrupted_adapted');
      assert.equal(day2State.xpTotal, 130);
      assert.equal(day2State.xpByDate[day1], 30);

      // 7e. Memory reflects current reality
      assert.ok(day2State.memories.some((m) => m.id === 'mem-window-old'));
      assert.equal(day2State.settings.preferredWorkoutWindow, '06:30');

      // 7f. Arena & Avatar coherence with single PostgreSQL truth
      const ranked = rankArenaRows(
        [
          {
            userId: uid,
            displayName: day2State.settings.userName,
            teamId: 'audit-lab',
            teamName: 'GUTO Audit Lab',
            totalXp: day2State.xpTotal,
            periodXp: day2State.xpByDate[day1] ?? 0,
            streak: 1,
            completedMissions: 1,
            firstMissionCompletedAt: day1Mission?.completedAt ?? null,
            lastMissionCompletedAt: day1Mission?.completedAt ?? null,
            bondState: 'ACTIVE',
          },
        ],
        'total',
      );
      assert.equal(ranked[0].xp, 130);
      assert.equal(ranked[0].avatarStage, getCanonicalEvolutionStageId(130));
      assert.equal(ranked[0].avatarStage, 'baby');
    } finally {
      await deleteDuoFromPostgres(uid);
    }
  },
);
