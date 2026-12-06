import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseNaoComoRestrictions,
  mergeStructuredFoodRestrictions,
  resolveFoodRestrictionClarification,
  collectAllConfirmedFoodExclusions,
  hasMaterialPendingFoodSafetyBlock,
} from './guto-memory';
import {
  solveNutritionPlanWithHiGHS,
  validateDietPlanAgainstRestrictions,
} from './guto-highs-nutrition';
import {
  activateDuoWithPacto,
  resolveOfficialDailyMission,
  completeOfficialDailyMission,
  cancelOrRescheduleCommitmentWithCascade,
  updateCalibrationProfileAndReevaluate,
  advanceStateToDate,
} from './guto-engine';
import { createCleanOnboardingState, createInitialGutoState } from './guto-seed';
import { executeGutoCapability } from './guto-capabilities';
import { scanDeterministicProactiveTriggers } from './guto-proactive';

test('Fidelity P1: 20+ simultaneous distinct restrictions outside top-k, "plango" pending clarification, contradiction detection, and HiGHS safety guard', async () => {
  const twentyOneDistinctRestrictions = [
    'amendoim',
    'camarão',
    'peixe',
    'ovo',
    'leite',
    'soja',
    'tofu',
    'grão de bico',
    'lentilha',
    'feijão',
    'aveia',
    'banana',
    'abacate',
    'mel',
    'castanha',
    'gergelim',
    'mostarda',
    'milho',
    'álcool',
    'café',
    'fígado',
    'plango',
  ].join(', ');

  const parsed = parseNaoComoRestrictions(twentyOneDistinctRestrictions, 'calibration');
  assert.ok(
    parsed.length >= 21,
    `Expected >= 21 distinct items parsed without truncation, got ${parsed.length}`,
  );

  const plango = parsed.find((r) => r.normalizedTarget === 'plango');
  assert.ok(plango, 'Unknown term "plango" must be preserved without guessing');
  assert.equal(plango.status, 'pending_clarification');

  const stateWithPending = {
    ...createInitialGutoState('2026-06-10'),
    foodRestrictions: parsed,
  };

  // Verify material safety block prevents silent diet generation while "plango" is unresolved
  const safetyBlock = hasMaterialPendingFoodSafetyBlock(stateWithPending);
  assert.equal(safetyBlock.blocked, true);
  assert.ok(safetyBlock.pendingItems.some((i) => i.normalizedTarget === 'plango'));

  // Contradiction detection: "vegano, mas como frango"
  const contradictionParsed = parseNaoComoRestrictions(
    'vegano, mas como frango',
    'calibration',
  );
  assert.ok(
    contradictionParsed.some((r) => r.status === 'pending_clarification' && r.contradictionNote),
    'Contradiction between vegano and positive frango must be flagged pending_clarification',
  );

  const confirmedBefore = collectAllConfirmedFoodExclusions(stateWithPending);
  assert.ok(
    confirmedBefore.length >= 20,
    `All 20+ known restrictions must remain outside top-k, got ${confirmedBefore.length}`,
  );

  // Resolve "plango" -> "frango"
  const resolved = resolveFoodRestrictionClarification({
    existing: parsed,
    restrictionId: plango.id,
    action: 'confirm',
    resolvedTarget: 'frango',
    classification: 'preference',
  });
  const stateResolved = {
    ...stateWithPending,
    foodRestrictions: resolved,
  };
  assert.equal(hasMaterialPendingFoodSafetyBlock(stateResolved).blocked, false);

  const confirmedAfter = collectAllConfirmedFoodExclusions(stateResolved);
  assert.ok(confirmedAfter.some((x) => x.includes('frango')));

  // HiGHS solver honors confirmed exclusions and validateDietPlanAgainstRestrictions catches violations
  const solved = await solveNutritionPlanWithHiGHS({
    targetCalories: 2000,
    targetProteinGrams: 120,
    targetCarbsGrams: 220,
    targetFatGrams: 60,
    language: 'pt-BR',
    activeDate: '2026-06-10',
    excludedTerms: ['amendoim', 'frango', 'camarão', 'leite'],
  });
  assert.equal(solved.ok, true);
  if (solved.ok && solved.dietPlan) {
    const safeSubset = parseNaoComoRestrictions('amendoim, frango, camarão, leite', 'calibration');
    const check = validateDietPlanAgainstRestrictions(solved.dietPlan, safeSubset);
    assert.equal(
      check.safe,
      true,
      `Expected safe diet, violations: ${JSON.stringify(check.violations)}`,
    );

    // Injecting peanut butter into diet plan MUST be caught by allergy hard-guard
    const poisonedPlan = {
      ...solved.dietPlan,
      slots: [
        {
          ...solved.dietPlan.slots[0],
          items: [
            {
              id: 'poison-1',
              name: 'Pasta de amendoim integral',
              grams: 40,
              calories: 240,
              proteinGrams: 10,
              carbsGrams: 8,
              fatGrams: 18,
            },
          ],
        },
      ],
    };
    const badCheck = validateDietPlanAgainstRestrictions(poisonedPlan, safeSubset);
    assert.equal(badCheck.safe, false, 'Allergy hard-guard must reject forbidden peanut butter');
    assert.ok(badCheck.violations.length > 0);
  }
});

test('Fidelity P2 & P3: Canonical +30/-20 XP, +100 Pacto buffer excluded from periodic merit, rest-day Hydration + F08 opportunistic workout, and F06 cascade', () => {
  // Brand-new Day 1 Duo on Sunday 2026-06-14 (rest day in default weekly plan)
  const clean = createCleanOnboardingState({ dateIso: '2026-06-14', language: 'pt-BR' });
  const state = activateDuoWithPacto(clean, 'Teste Fidelidade');
  assert.equal(state.xpTotal, 100, 'Initial Pacto reserve is 100 XP');
  assert.equal(
    state.xpByDate['2026-06-14'] ?? 0,
    0,
    'Initial Pacto +100 XP buffer must NOT be credited into periodic xpByDate merit',
  );

  // Official mission on Sunday is HYDRATION with SELF_REPORT good-faith verification
  const mission = resolveOfficialDailyMission(state);
  assert.equal(mission.type, 'HYDRATION');
  assert.equal(mission.validationMode, 'SELF_REPORT');

  // F08: Opportunistic workout on rest day gives 0 extra XP and preserves HYDRATION official mission
  const opp = completeOfficialDailyMission(state, {
    type: 'WORKOUT',
    outcome: 'opportunistic',
    opportunisticLabel: 'Treino de noite mesmo sendo descanso',
  });
  assert.equal(opp.xpAwarded, 0);
  assert.equal(opp.nextState.xpTotal, 100);
  assert.equal(resolveOfficialDailyMission(opp.nextState).status, 'OPEN');

  // Completing official HYDRATION mission grants +30 XP once
  const hyd = completeOfficialDailyMission(opp.nextState, {
    type: 'HYDRATION',
    outcome: 'completed',
  });
  assert.equal(hyd.xpAwarded, 30);
  assert.equal(hyd.nextState.xpTotal, 130);
  const hydAgain = completeOfficialDailyMission(hyd.nextState, {
    type: 'HYDRATION',
    outcome: 'completed',
  });
  assert.equal(hydAgain.xpAwarded, 0, 'Official mission cannot award duplicate XP on same day');

  // F06: Cancelling a commitment automatically invalidates dependent planned proactive actions
  const withAction = {
    ...hyd.nextState,
    commitments: [
      {
        id: 'cmt-futebol-1',
        date: '2026-06-14',
        startTime: '19:00',
        endTime: '20:30',
        title: 'Futebol com amigos',
        category: 'pessoal' as const,
        status: 'pendente' as const,
      },
    ],
    proactivePlannedActions: [
      {
        id: 'pa-futebol-1',
        kind: 'commitment_check' as const,
        scheduledDate: '2026-06-14',
        scheduledTime: '21:00',
        title: 'Perguntar como foi o futebol',
        linkedCommitmentId: 'cmt-futebol-1',
        status: 'pending' as const,
        createdAt: '2026-06-14T10:00:00Z',
      },
    ],
  };

  const cascaded = cancelOrRescheduleCommitmentWithCascade(withAction, {
    commitmentId: 'cmt-futebol-1',
    action: 'cancel',
    reason: 'Choveu e cancelaram o futebol',
  });
  assert.equal(cascaded.ok, true);
  assert.equal(cascaded.invalidatedActionsCount, 1);
  assert.equal(cascaded.nextState.proactivePlannedActions?.[0]?.status, 'invalidated');

  // Scanner must NOT fire invalidated proactive action
  const scanAfterCancel = scanDeterministicProactiveTriggers(cascaded.nextState, {
    now: new Date('2026-06-15T00:30:00Z'), // 21:30 BRT
    enforceQuietHours: false,
  });
  assert.equal(
    scanAfterCancel.triggers.some((t) => t.kind === 'planned_action_due'),
    false,
    'Cancelled commitment must not trigger orphaned follow-up',
  );

  // Missed day advances with canonical -20 XP penalty (not -30)
  const monClean = activateDuoWithPacto(
    createCleanOnboardingState({ dateIso: '2026-06-15', language: 'pt-BR' }),
    'Teste Penalidade',
  );
  const tuesday = advanceStateToDate(monClean, '2026-06-16');
  assert.equal(tuesday.xpTotal, 80, 'Missed official day applies canonical -20 XP penalty (100 - 20 = 80)');

  // Updating calibration profile re-evaluates restrictions cleanly
  const calState = updateCalibrationProfileAndReevaluate(
    tuesday,
    {
      dietaryRestrictions: 'amendoim, plango',
      weightKg: 82,
    },
    'settings',
  );
  assert.equal(hasMaterialPendingFoodSafetyBlock(calState).blocked, true);
  assert.equal(calState.activation.calibration.weightKg, 82);
});

test('Fidelity Tool Wiring: complete_official_mission and resolve_food_restriction work cleanly via executeGutoCapability', () => {
  const clean = createCleanOnboardingState({ dateIso: '2026-06-14', language: 'pt-BR' });
  let state = activateDuoWithPacto(clean, 'Teste Tools');
  const parsedPlango = parseNaoComoRestrictions('plango', 'calibration');
  state = {
    ...state,
    foodRestrictions: mergeStructuredFoodRestrictions(state.foodRestrictions, parsedPlango),
  };

  const resClarify = executeGutoCapability(state, 'resolve_food_restriction', {
    rawOrId: 'plango',
    resolution: 'confirm',
    canonicalName: 'frango',
    classification: 'preference',
  });
  assert.equal(resClarify.result.ok, true);
  assert.equal(hasMaterialPendingFoodSafetyBlock(resClarify.nextState).blocked, false);

  const resMission = executeGutoCapability(resClarify.nextState, 'complete_official_mission', {
    type: 'HYDRATION',
    outcome: 'completed',
  });
  assert.equal(resMission.result.ok, true);
  assert.equal(resMission.result.xpAwarded, 30);
  assert.equal(resMission.nextState.xpTotal, 130);
});
