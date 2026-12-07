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
  generateFullDayPlanWithHighs,
  validateDietPlanAgainstRestrictions,
} from './guto-highs-nutrition';
import {
  completeActivationPacto,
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
  const solved = await generateFullDayPlanWithHighs({
    target: {
      bmr: 1650,
      activityFactor: 1.55,
      tdee: 2550,
      calories: { min: 1840, target: 2000, max: 2160 },
      proteinGrams: { min: 110, target: 120, max: 135 },
      carbsGrams: { min: 195, target: 220, max: 245 },
      fatGrams: { min: 48, target: 60, max: 72 },
      fiberGrams: { min: 22, target: 28 },
    },
    restrictionsAndExclusions: ['amendoim', 'frango', 'camarão', 'leite'],
    language: 'pt-BR',
  });
  assert.equal(solved.ok, true);
  assert.ok(solved.slots.length > 0);
  const generatedPlan = {
    ...stateResolved.dietPlan,
    slots: solved.slots,
  };
  const restrictionStrings = ['amendoim', 'frango', 'camarão', 'leite'];
  const check = validateDietPlanAgainstRestrictions(generatedPlan.slots, restrictionStrings);
  assert.equal(
    check.valid,
    true,
    `Expected safe diet, violations: ${JSON.stringify(check.violations)}`,
  );

  // Injecting peanut butter into diet plan MUST be caught by allergy hard-guard
  const poisonedSlots = [
    {
      ...generatedPlan.slots[0],
      items: [
        {
          id: 'poison-1',
          foodKey: 'pasta_de_amendoim',
          name: 'Pasta de amendoim integral',
          grams: 40,
          calories: 240,
          proteinGrams: 10,
          carbsGrams: 8,
          fatGrams: 18,
        },
      ],
    },
  ];
  const badCheck = validateDietPlanAgainstRestrictions(poisonedSlots, restrictionStrings);
  assert.equal(badCheck.valid, false, 'Allergy hard-guard must reject forbidden peanut butter');
  assert.ok(badCheck.violations.length > 0);
});

test('Fidelity P2 & P3: Canonical +30/-20 XP, +100 Pacto buffer excluded from periodic merit, rest-day Hydration + F08 opportunistic workout, and F06 cascade', () => {
  // Brand-new Day 1 Duo on Sunday 2026-06-14 (rest day in default weekly plan)
  const clean = createCleanOnboardingState({ dateIso: '2026-06-14', language: 'pt-BR' });
  const state = completeActivationPacto(clean);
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
    outcome: 'completed',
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
        priority: 'media' as const,
        status: 'pendente' as const,
        source: 'manual' as const,
      },
    ],
    proactivePlannedActions: [
      {
        id: 'pa-futebol-1',
        kind: 'post_event_outcome' as const,
        scheduledDate: '2026-06-14',
        summary: 'Perguntar como foi o futebol e checar energia pós-jogo',
        commitmentId: 'cmt-futebol-1',
        status: 'planned' as const,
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

  // Missed available day advances with canonical -20 XP penalty (not -30)
  const monClean = updateCalibrationProfileAndReevaluate(
    completeActivationPacto(
      createCleanOnboardingState({ dateIso: '2026-06-15', language: 'pt-BR' }),
    ),
    { confirmPhysicalReadiness: true },
    'chat',
  );
  const tuesday = advanceStateToDate(monClean, '2026-06-16');
  assert.equal(
    tuesday.xpTotal,
    80,
    'Missed official day applies canonical -20 XP penalty (100 - 20 = 80)',
  );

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
  let state = completeActivationPacto(clean);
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

  const resMission = executeGutoCapability(
    resClarify.nextState,
    'complete_official_mission',
    {
      missionType: 'HYDRATION',
      outcome: 'completed',
      userDeclarationQuote: 'concluí a hidratação',
      declarationType: 'explicit_completion',
    },
    {
      mode: 'chat',
      userMessage: 'Bebi toda a água de hoje, concluí a hidratação!',
    },
  );
  assert.equal(resMission.result.ok, true);
  assert.equal(resMission.result.xpAwarded, 30);
  assert.equal(resMission.nextState.xpTotal, 130);
});
