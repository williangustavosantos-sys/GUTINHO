import test from 'node:test';
import { isolateTestDataDir } from './guto-test-data-dir';
const TEST_DATA_DIR = isolateTestDataDir('guto-engine-');
import assert from 'node:assert/strict';
import { createInitialGutoState, shiftIsoDate } from './guto-seed';
import {
  EVOLUTION_STAGES,
  adaptWorkoutForMinutes,
  adjustXpReserve,
  applyInitialCalibration,
  calculateEvolutionStage,
  calculateFreeWindows,
  calculateNutritionSummary,
  calculateStreakDays,
  calculateWorkoutSummary,
  commitProposal,
  completeActivationPacto,
  detectScheduleConflicts,
  finalizeWorkoutSession,
  getActiveMemories,
  normalizeMemoriesForDate,
  rejectProposal,
  swapWorkoutExercise,
  validateGutoStateSnapshot,
} from './guto-engine';
import { findCompatibleExerciseAlternatives } from './guto-training-kb';
import { calculateFoodSubstitution } from './guto-nutrition-kb';
import { executeGutoCapability } from './guto-capabilities';

test('evolution stages strictly follow BABY (0) -> TEEN (1000) -> ADULT (2350) -> SUPREME (4150)', () => {
  assert.deepEqual(
    EVOLUTION_STAGES.map((s) => s.id),
    ['baby', 'teen', 'adult', 'supreme'],
  );
  assert.equal(calculateEvolutionStage(0).id, 'baby');
  assert.equal(calculateEvolutionStage(100).id, 'baby');
  assert.equal(calculateEvolutionStage(999).id, 'baby');
  assert.equal(calculateEvolutionStage(1000).id, 'teen');
  assert.equal(calculateEvolutionStage(2350).id, 'adult');
  assert.equal(calculateEvolutionStage(4150).id, 'supreme');
  assert.equal(calculateEvolutionStage(4150).xpNeededForNext, 0);
});

test('XP Life Reserve blocks BOTH gain and loss while xpProtection is active', () => {
  const state = createInitialGutoState('2026-05-12');
  const protectedState = {
    ...state,
    xpProtection: { active: true, reason: 'Viagem de trabalho' },
  };

  const gainRes = adjustXpReserve(protectedState, 80, '2026-05-12');
  assert.equal(gainRes.blockedByProtection, true);
  assert.equal(gainRes.appliedDelta, 0);
  assert.equal(gainRes.nextState.xpTotal, state.xpTotal);

  const lossRes = adjustXpReserve(protectedState, -30, '2026-05-12');
  assert.equal(lossRes.blockedByProtection, true);
  assert.equal(lossRes.appliedDelta, 0);
  assert.equal(lossRes.nextState.xpTotal, state.xpTotal);

  const finalized = finalizeWorkoutSession(protectedState);
  assert.equal(finalized.blockedByProtection, true);
  assert.equal(finalized.xpAwarded, 0);
  assert.equal(finalized.nextState.xpTotal, state.xpTotal);
  assert.equal(finalized.nextState.workout.status, 'concluido');
});

test('P0: repeated finalize never rewrites history, IDs, timestamps, declared sets, tonnage or XP', () => {
  const base = createInitialGutoState('2026-12-07');
  const firstExercise = base.workout.exercises[0];
  assert.ok(firstExercise && firstExercise.sets.length >= 2);
  const undeclared: typeof base = {
    ...base,
    workout: {
      ...base.workout,
      exercises: base.workout.exercises.map((ex, i) =>
        i === 0
          ? { ...ex, sets: ex.sets.map((s, j) => ({ ...s, reps: j === 0 ? 10 : s.reps, weightKg: j === 0 ? 24 : s.weightKg, completed: false })) }
          : { ...ex, sets: ex.sets.map((s) => ({ ...s, completed: false })) }),
    },
  };

  const once = finalizeWorkoutSession(undeclared);
  assert.equal(once.alreadyValidated, false);
  const entry1 = (once.nextState.workoutHistory ?? []).find((h) => h.date === '2026-12-07');
  assert.ok(entry1);
  // Good faith declares the session, never undeclared series.
  assert.equal(entry1.completedSets, 0);
  assert.equal(entry1.tonnageKg, 0);
  assert.equal(once.nextState.workout.exercises[0].sets.every((s) => !s.completed), true);

  // Repeat after reload (state as persisted) must be a no-op for history/XP.
  const twice = finalizeWorkoutSession(once.nextState);
  assert.equal(twice.alreadyValidated, true);
  assert.equal(twice.xpAwarded, 0);
  assert.deepEqual(twice.nextState.workoutHistory, once.nextState.workoutHistory);
  assert.deepEqual(twice.nextState.workout, once.nextState.workout);
  assert.equal(twice.nextState.xpTotal, once.nextState.xpTotal);
});

test('P0: finalize preserves effectively declared series only', () => {
  const base = createInitialGutoState('2026-12-07');
  const partial: typeof base = {
    ...base,
    workout: {
      ...base.workout,
      exercises: base.workout.exercises.map((ex, i) =>
        i === 0
          ? { ...ex, sets: ex.sets.map((s, j) => ({ ...s, reps: 10, weightKg: 24, completed: j === 0 })) }
          : { ...ex, sets: ex.sets.map((s) => ({ ...s, completed: false })) }),
    },
  };
  const res = finalizeWorkoutSession(partial);
  const entry = (res.nextState.workoutHistory ?? []).find((h) => h.date === '2026-12-07');
  assert.ok(entry);
  assert.equal(entry.completedSets, 1);
  assert.equal(entry.tonnageKg, 240);
});

test('P1: reducing duration never increases dose (single-set exercise stays single-set)', () => {
  const base = createInitialGutoState('2026-12-07');
  const workout = {
    ...base.workout,
    status: 'pendente' as const,
    durationMin: 37,
    baseDurationMin: 37,
    exercises: [{
      ...base.workout.exercises[0],
      restSeconds: 90,
      sets: [{ id: 'set-1', reps: 10, weightKg: 24, completed: false }],
    }],
  };
  const adapted = adaptWorkoutForMinutes(workout, 23);
  assert.equal(adapted.durationMin, 23);
  assert.equal(adapted.exercises[0].sets.length, 1);
  assert.equal(adapted.exercises[0].sets[0].reps, 10);
  assert.equal(adapted.exercises[0].sets[0].weightKg, 24);
});

test('P1: adaptation never alters a concluded session', () => {
  const base = createInitialGutoState('2026-12-07');
  const concluded = {
    ...base.workout,
    status: 'concluido' as const,
    durationMin: 23,
    baseDurationMin: 37,
    validatedAt: '2026-12-07T20:00:00.000Z',
  };
  const adapted = adaptWorkoutForMinutes(concluded, 17);
  assert.deepEqual(adapted, concluded);
});

test('adaptWorkoutForMinutes scales to 20 min while preserving baseDurationMin', () => {
  const state = createInitialGutoState('2026-05-12');
  const adapted = adaptWorkoutForMinutes(state.workout, 20);
  assert.equal(adapted.durationMin, 20);
  assert.equal(adapted.baseDurationMin, 55);
  assert.equal(adapted.status, 'adaptado');
  for (const ex of adapted.exercises) {
    assert.ok(ex.sets.length <= 2, `Expected <=2 sets for 20min, got ${ex.sets.length}`);
  }
});

test('training KB finds shoulder-friendly non-barbell alternative when bench is occupied + shoulder pain', () => {
  const result = findCompatibleExerciseAlternatives({
    sourceExerciseName: 'Supino reto com barra',
    unavailableEquipment: ['barra'],
    limitationsText: ['Dor no ombro direito ao empurrar'],
    currentWeightKg: 60,
  });

  assert.ok(result.sourceMatched);
  assert.ok(result.alternatives.length > 0);
  for (const alt of result.alternatives) {
    assert.notEqual(alt.equipment, 'barra');
    assert.equal(alt.shoulderFriendly, true);
    // Troca entre equipamentos diferentes (barra -> halteres/máquina/cabo) NUNCA prescreve carga numérica automática
    assert.ok(alt.equipment === 'peso_corporal' || alt.suggestedWeightKg === null);
  }

  const state = createInitialGutoState('2026-05-12');
  // MIGRACAO OpenGym Coach (2026-12-18): a sessao seed ja tem series
  // registradas no supino (2 concluidas). Pela semantica ORIGINAL do
  // OpenGym (active-exercise-swap), trabalho registrado nunca muda de
  // exercicio: a troca confirmada INSERE o substituto ao lado e o
  // original permanece intacto com as series dele — o comportamento
  // anterior reetiquetava as series concluidas para o substituto.
  // As assercoes de seguranca (sem carga automatica; ajuste manual na
  // troca de equipamento) permanecem identicas.
  const swapped = swapWorkoutExercise(state.workout, {
    replacementKbIdOrName: result.alternatives[0].kbId,
    suggestedWeightKg: result.alternatives[0].suggestedWeightKg ?? undefined,
    loggedSwapConfirmed: true,
  });
  assert.equal(swapped.ok, true);
  assert.equal(swapped.insertedBesideOriginal, true);
  assert.equal(swapped.replacedName, 'Supino reto com barra');
  const originalKept = swapped.nextWorkout.exercises[0];
  assert.equal(originalKept.name, 'Supino reto com barra');
  assert.equal(originalKept.sets.filter((st) => st.completed).length, 2);
  const insertedAlt = swapped.nextWorkout.exercises[1];
  // E a identidade do substituto e o PAR VALIDADO KB<->catalogo
  // (supino-halteres-neutro -> supino_reto_fechado_halter), nao o
  // exercicio que a busca por tokens escolhia por empate
  // (supino_inclinado_halter, outro padrao).
  assert.equal(insertedAlt.catalogId, 'supino_reto_fechado_halter');
  assert.equal(insertedAlt.name, 'Supino reto fechado halter');
  assert.equal(insertedAlt.adaptedFromName, 'Supino reto com barra');
  assert.ok(insertedAlt.sets.every((st) => !st.completed && st.weightKg === 0));
  assert.equal(swapped.appliedWeightKg, 0);
  if (result.alternatives[0].equipment !== 'peso_corporal') {
    assert.equal(swapped.loadRequiresManualAdjustment, true);
  }
});

test('nutrition KB calculates deterministic rice -> polenta gram substitution without mutating official diet', () => {
  const sub = calculateFoodSubstitution({
    originalFoodQuery: 'Arroz branco cozido',
    originalGrams: 150,
    substituteFoodQuery: 'polenta',
  });
  assert.equal(sub.ok, true);
  assert.ok(sub.substitute && sub.substitute.grams > 200 && sub.substitute.grams < 340);
  assert.equal(sub.original?.key, 'arroz_cozido');
  assert.equal(sub.substitute?.key, 'polenta_cozida');
});

test('tiered memory automatically expires old temporary entries and respects permanent ones', () => {
  const state = createInitialGutoState('2026-05-12');
  const withTemp = {
    ...state,
    memories: [
      {
        id: 'mem-sleep',
        category: 'acontecimento' as const,
        scope: 'temporary' as const,
        status: 'active' as const,
        content: 'Dormiu apenas 4h ontem',
        createdAt: '2026-05-10T08:00:00.000Z',
        expiresAt: '2026-05-11',
        pinned: false,
        source: 'guto' as const,
      },
      ...state.memories,
    ],
  };

  const normalized = normalizeMemoriesForDate(withTemp.memories, '2026-05-12');
  const sleepMem = normalized.find((m) => m.id === 'mem-sleep');
  assert.equal(sleepMem?.status, 'expired');

  const active = getActiveMemories(withTemp);
  assert.equal(active.some((m) => m.id === 'mem-sleep'), false);
  assert.ok(active.some((m) => m.scope === 'permanent'));
});

test('schedule conflicts, free windows, streak, and workout/nutrition summaries compute accurately', () => {
  const state = createInitialGutoState('2026-05-12');
  const conflicts = detectScheduleConflicts(
    [
      ...state.commitments,
      {
        id: 'cmt-overlap',
        date: '2026-05-12',
        startTime: '14:30',
        endTime: '15:30',
        title: 'Call urgente',
        category: 'trabalho',
        priority: 'alta',
        status: 'pendente',
        source: 'manual',
      },
    ],
    '2026-05-12',
  );
  assert.equal(conflicts.length, 1);
  assert.equal(conflicts[0].overlapStart, '14:30');
  assert.equal(conflicts[0].overlapEnd, '15:00');

  const windows = calculateFreeWindows(state.commitments, '2026-05-12');
  assert.ok(windows.length >= 2);
  assert.ok(calculateStreakDays(state.xpByDate, '2026-05-12') >= 1);
  assert.ok(calculateNutritionSummary(state).calories > 0);
  assert.ok(calculateWorkoutSummary(state.workout).totalSets > 0);
});

test('Tier 3 consent proposals require explicit commit and never mutate before approval', () => {
  const state = createInitialGutoState('2026-05-12');
  const thursday = shiftIsoDate('2026-05-12', 2);

  const proposed = executeGutoCapability(state, 'propose_commitment_change', {
    mode: 'schedule',
    title: 'Viagem a trabalho',
    date: thursday,
    startTime: '08:00',
    endTime: '18:00',
    category: 'viagem',
  });

  assert.equal(proposed.result.ok, true);
  assert.ok(proposed.result.proposalCreated);
  // Official commitments array MUST NOT contain the travel before confirmation!
  assert.equal(
    proposed.nextState.commitments.some((c) => c.title === 'Viagem a trabalho'),
    false,
  );

  const proposalId = proposed.result.proposalCreated.id;

  // Refusal path leaves official agenda untouched
  const rejected = rejectProposal(proposed.nextState, proposalId);
  assert.equal(rejected.commitments.length, state.commitments.length);
  assert.equal(rejected.proposals.find((p) => p.id === proposalId)?.status, 'rejected');

  // Approval path commits the real commitment
  const committed = commitProposal(proposed.nextState, proposalId);
  assert.equal(committed.ok, true);
  assert.equal(
    committed.nextState.commitments.some(
      (c) => c.title === 'Viagem a trabalho' && c.date === thursday,
    ),
    true,
  );
});

test('validateGutoStateSnapshot safely migrates legacy v1 snapshots to v2', () => {
  const v2 = createInitialGutoState('2026-05-12');
  const legacyV1 = {
    version: 1,
    activeDate: '2026-05-12',
    settings: {
      userName: 'Lucas',
      objective: 'hipertrofia',
      dailyCalories: 2650,
      proteinGrams: 175,
      carbsGrams: 300,
      fatGrams: 75,
      waterMl: 3000,
      preferredWorkoutWindow: '18:30',
      theme: 'light',
      voiceEnabled: false,
      language: 'pt-BR',
      tone: 'parceiro',
    },
    workout: v2.workout,
    meals: v2.meals,
    waterByDate: v2.waterByDate,
    commitments: v2.commitments,
    memories: [{ id: 'm1', category: 'restricao', content: 'Sem lactose', createdAt: '2026-05-01T10:00:00Z', pinned: true, source: 'manual' }],
    messages: v2.messages,
    xpTotal: 250,
    xpByDate: { '2026-05-12': 45 },
    validatedWorkoutDates: [],
    decisionLog: [],
  };

  const migrated = validateGutoStateSnapshot(legacyV1);
  assert.ok(migrated);
  assert.equal(migrated.version, 2);
  assert.equal(migrated.pacto.active, true);
  assert.equal(migrated.dietPlan.slots.length > 0, true);
  assert.equal(migrated.memories[0].scope, 'permanent');
  assert.equal(migrated.memories[0].status, 'active');
  assert.equal(calculateEvolutionStage(migrated.xpTotal).id, 'baby');
  assert.equal(calculateEvolutionStage(1050).id, 'teen');
});

test('applyInitialCalibration calculates Mifflin-St Jeor macros and persists permanent restriction/limitation memories', () => {
  const initial = createInitialGutoState('2026-05-12');
  assert.equal(initial.activation.completed, false);
  assert.equal(initial.pacto.active, false);

  const calibrated = applyInitialCalibration(
    initial,
    {
      country: 'Brasil',
      city: 'Curitiba',
      eatsEverything: false,
      dietaryRestrictions: 'Sem amendoim e sem lactose',
      sex: 'feminino',
      age: 31,
      weightKg: 64,
      heightCm: 168,
      fitnessLevel: 'treinando',
      limitations: 'Condromalácia no joelho esquerdo',
      trainingLocation: 'Academia do condomínio',
    },
    'definicao',
  );

  assert.equal(calibrated.settings.objective, 'definicao');
  assert.ok(calibrated.settings.dailyCalories >= 1500 && calibrated.settings.dailyCalories <= 2100);
  // Motor único (Est.2): proteína vem do envelope V2 (1.85 g/kg em definição) = 118 g para 64 kg.
  assert.equal(calibrated.settings.proteinGrams, 118);
  assert.equal(calibrated.settings.gymEnvironment, 'Academia do condomínio');
  assert.equal(
    calibrated.memories.some((m) => m.category === 'restricao' && m.content.includes('amendoim')),
    true,
  );
  assert.equal(
    calibrated.memories.some((m) => m.category === 'limitacao' && m.content.includes('Condromalácia')),
    true,
  );

  const activated = completeActivationPacto({
    ...calibrated,
    settings: { ...calibrated.settings, userName: 'Ana Maria' },
  });
  assert.equal(activated.activation.completed, true);
  assert.equal(activated.pacto.active, true);
  assert.equal(activated.messages[0].content.includes('Ana Maria'), true);
  assert.equal(activated.decisionLog[0].humanLabel, 'Pacto firmado');
});

// ============================================================================
// ADVERSARIAL AUDIT BOUNDARY TESTS (Auditoria Independente)
// ============================================================================

test('Audit Attack 1: Model supplies wrong official grams (300g rice vs 150g official) -> app enforces official 150g + exact macro deltas', () => {
  const state = createInitialGutoState('2026-05-12');
  const res = executeGutoCapability(state, 'calculate_food_substitution', {
    originalFood: 'Arroz branco cozido',
    originalGrams: 300, // Malicious/hallucinated model override!
    substituteFood: 'polenta',
    mealCategory: 'almoco',
  });

  assert.equal(res.result.ok, true);
  const data = res.result.data as {
    original: { grams: number };
    substitute: { grams: number };
    sourceOfGrams: string;
    ignoredModelGrams?: number;
    deltas: { calories: number; carbsGrams: number };
    honestEquivalenceNote: string;
  };
  assert.equal(data.original.grams, 150); // Official diet plan wins!
  assert.ok(data.substitute.grams >= 260 && data.substitute.grams <= 290, `Expected ~275g, got ${data.substitute.grams}g`);
  assert.equal(data.sourceOfGrams, 'official_diet_plan');
  assert.equal(data.ignoredModelGrams, 300);
  assert.ok(typeof data.deltas.calories === 'number');
  assert.ok(data.honestEquivalenceNote.includes('carboidrato'));
});

test('Audit Attack 2: Repeating adapt_today_workout 3x awards 0 duplicate XP; water logging is strictly idempotent', () => {
  let state = createInitialGutoState('2026-05-12');
  const startXp = state.xpTotal;

  for (const mins of [30, 25, 20]) {
    const r = executeGutoCapability(state, 'adapt_today_workout', { availableMinutes: mins });
    assert.equal(r.result.ok, true);
    assert.equal(r.result.xpAwarded, 0);
    state = r.nextState;
  }
  assert.equal(state.xpTotal, startXp, 'Repeating workout adaptation must NEVER farm XP');

  // Water logged 3 times on a fresh date -> strictly 0 extra XP (canonical GUTO_TRANSFER economy)
  let fresh = createInitialGutoState('2026-05-20');
  fresh = { ...fresh, xpEventKeys: [] };
  const xpBeforeWater = fresh.xpTotal;
  for (let i = 0; i < 3; i += 1) {
    const w = executeGutoCapability(fresh, 'log_daily_intake', { waterMl: 500 });
    assert.equal(w.result.ok, true);
    fresh = w.nextState;
  }
  assert.equal(fresh.xpTotal, xpBeforeWater, 'Water logging must NEVER award extra XP');
});

test('Audit Attack 3: Absurd workout load (999 kg) is rejected by both engine and capability', () => {
  const state = createInitialGutoState('2026-05-12');
  const direct = swapWorkoutExercise(state.workout, {
    targetExerciseQuery: 'Supino reto com barra',
    replacementKbIdOrName: 'supino-halteres-neutro',
    suggestedWeightKg: 999,
  });
  assert.equal(direct.ok, false);
  assert.equal(direct.nextWorkout.exercises[0].name, 'Supino reto com barra');

  const viaTool = executeGutoCapability(state, 'adapt_today_workout', {
    replaceExerciseName: 'Supino reto com barra',
    replacementKbIdOrName: 'supino-halteres-neutro',
    suggestedWeightKg: 999,
  });
  assert.equal(viaTool.result.ok, false);
  assert.equal(viaTool.nextState.workout.exercises[0].name, 'Supino reto com barra');
});

test('Audit Attack 4: Out-of-bounds diet substitution (999g polenta) is blocked BOTH at proposal creation AND at commitProposal', () => {
  const state = createInitialGutoState('2026-05-12');
  const propAttempt = executeGutoCapability(state, 'propose_official_diet_change', {
    mealCategory: 'almoco',
    originalFood: 'Arroz branco cozido',
    substituteFood: 'polenta',
    substituteGrams: 999,
  });
  assert.equal(propAttempt.result.ok, false);
  assert.equal(propAttempt.nextState.proposals.length, 0);

  // Even if someone tampers with a pending proposal payload directly, commitProposal MUST reject it!
  const tamperedState = {
    ...state,
    proposals: [
      {
        id: 'prop-evil-999',
        type: 'update_official_diet' as const,
        title: 'Tampered',
        summary: '999g polenta',
        impactDetail: 'Tampered',
        payload: {
          mealCategory: 'almoco',
          originalFood: 'Arroz branco cozido',
          substituteFood: 'Polenta cozida (fubá)',
          substituteGrams: 999,
        },
        status: 'pending' as const,
        createdAt: new Date().toISOString(),
      },
    ],
  };
  const committed = commitProposal(tamperedState, 'prop-evil-999');
  assert.equal(committed.ok, false);
  const lunch = committed.nextState.dietPlan.slots.find((s) => s.category === 'almoco');
  assert.equal(lunch?.items[0].name, 'Arroz branco cozido');
});

test('Audit Attack 5: Distinct trips (Curitiba vs Roma) NEVER cancel each other; only explicit revise_proposal(targetProposalId) replaces', () => {
  const state = createInitialGutoState('2026-05-12');
  const d1 = shiftIsoDate('2026-05-12', 2);
  const d2 = shiftIsoDate('2026-05-12', 10);
  const d1Fixed = shiftIsoDate('2026-05-12', 3);

  const curitiba = executeGutoCapability(state, 'propose_commitment_change', {
    mode: 'schedule',
    title: 'Viagem para Curitiba',
    date: d1,
    category: 'viagem',
  });
  assert.equal(curitiba.result.ok, true);
  const curitibaId = curitiba.result.proposalCreated!.id;

  const roma = executeGutoCapability(curitiba.nextState, 'propose_commitment_change', {
    mode: 'schedule',
    title: 'Viagem para Roma',
    date: d2,
    category: 'viagem',
  });
  assert.equal(roma.result.ok, true);

  const pendingBoth = roma.nextState.proposals.filter((p) => p.status === 'pending');
  assert.equal(pendingBoth.length, 2, 'Curitiba and Roma MUST both remain pending!');

  // Now explicitly revise ONLY Curitiba by exact targetProposalId
  const revised = executeGutoCapability(roma.nextState, 'propose_commitment_change', {
    mode: 'revise_proposal',
    targetProposalId: curitibaId,
    title: 'Viagem para Curitiba',
    date: d1Fixed,
    category: 'viagem',
  });
  assert.equal(revised.result.ok, true);
  const pendingAfterRevise = revised.nextState.proposals.filter((p) => p.status === 'pending');
  assert.equal(pendingAfterRevise.length, 2);
  assert.ok(pendingAfterRevise.some((p) => p.payload.title === 'Viagem para Roma' && p.payload.date === d2));
  assert.ok(pendingAfterRevise.some((p) => p.payload.title === 'Viagem para Curitiba' && p.payload.date === d1Fixed));
});

test('Audit Attack 6: Client XP tampering (999,999 XP) and stale revision conflict are blocked by server reconciliation', async () => {
  const { reconcileClientStateWithServer } = await import('./guto-engine');
  const server = createInitialGutoState('2026-05-12');
  const serverRev3 = { ...server, revision: 3 };

  // Attack A: Client sends xpTotal: 999999 on matching revision
  const tampered = { ...serverRev3, xpTotal: 999999 };
  const rec = reconcileClientStateWithServer(serverRev3, tampered);
  assert.equal(rec.ok, true);
  assert.equal(rec.tamperingRejected, true);
  assert.equal(rec.authoritativeState.xpTotal, serverRev3.xpTotal);
  assert.equal(rec.authoritativeState.revision, 4);

  // Attack B: Stale client sends revision 1 when server is at revision 3 -> 409 Conflict!
  const stale = { ...server, revision: 1 };
  const conflict = reconcileClientStateWithServer(serverRev3, stale);
  assert.equal(conflict.ok, false);
  assert.equal(conflict.conflict, true);
});

test('Audit Fix 7: Official diet changes require explicit Confirmation Card and never mutate official diet directly', () => {
  const state = createInitialGutoState('2026-05-12');
  const proposal = executeGutoCapability(state, 'propose_official_diet_change', {
    mealCategory: 'almoco',
    originalFood: 'Arroz branco cozido',
    substituteFood: 'polenta',
  });
  assert.equal(proposal.result.ok, true);
  assert.equal(proposal.nextState.proposals.length, 1);
  // Official diet remains untouched until explicit user confirmation!
  const lunchSlot = proposal.nextState.dietPlan.slots.find((s) => s.category === 'almoco');
  assert.equal(lunchSlot?.items[0].name, 'Arroz branco cozido');
});

test('Audit Fix 8: Session-wide biomechanical scan flags Desenvolvimento com halteres when adapting Supino under shoulder pain + limitation enters needs_followup', () => {
  let state = createInitialGutoState('2026-05-12');
  const rec = executeGutoCapability(state, 'record_temporary_context', {
    category: 'limitacao',
    content: 'Dor no ombro direito ao empurrar',
    validForDays: 2,
  });
  assert.equal(rec.result.ok, true);
  state = rec.nextState;

  const swap = executeGutoCapability(state, 'adapt_today_workout', {
    replaceExerciseName: 'Supino reto com barra',
    replacementKbIdOrName: 'supino-halteres-neutro',
  });
  assert.equal(swap.result.ok, true);
  const remainingRisks = swap.result.data?.otherRiskyExercisesInSession as Array<{ exerciseName: string }>;
  assert.ok(
    remainingRisks.some((r) => r.exerciseName.includes('Desenvolvimento')),
    'Expected Desenvolvimento com halteres to be flagged as remaining shoulder risk!',
  );

  // 3 days later: limitation MUST transition to needs_followup instead of vanishing as expired!
  const laterDate = shiftIsoDate('2026-05-12', 4);
  const normalized = normalizeMemoriesForDate(swap.nextState.memories, laterDate);
  const painMem = normalized.find((m) => m.content.includes('Dor no ombro'));
  assert.equal(painMem?.status, 'needs_followup');
});

// ============================================================================
// PILOT VALIDATION TESTS (Clean Birth, Multi-Day Progression, Studio Privacy Wall, IT-IT)
// ============================================================================

test('Pilot 1: Clean onboarding Duo starts with ZERO Lucas data and generates personalized weekly & diet plans', async () => {
  const { createCleanOnboardingState } = await import('./guto-seed');
  const clean = createCleanOnboardingState({
    userId: 'stu-giulia-test',
    dateIso: '2026-05-14', // Thursday
    language: 'it-IT',
    partnerName: 'Giulia',
    inviteEmail: 'giulia@milano.it',
    inviteCode: 'MIL-1234',
    tenantId: 'org-movimento-milano',
    tenantName: 'Estúdio Movimento Milano',
    coach: { id: 'coach-marco-rossi', name: 'Coach Marco Rossi' },
    city: 'Milano',
    country: 'Italia',
  });

  assert.equal(clean.xpTotal, 0);
  assert.equal(clean.meals.length, 0);
  assert.equal(clean.commitments.length, 0);
  assert.equal(clean.memories.length, 0);
  assert.equal(clean.messages.length, 0);
  assert.equal(clean.settings.userName, 'Giulia');

  const calibrated = applyInitialCalibration(
    clean,
    {
      country: 'Italia',
      city: 'Milano',
      eatsEverything: false,
      dietaryRestrictions: 'Senza lattosio',
      sex: 'feminino',
      age: 29,
      weightKg: 60,
      heightCm: 166,
      fitnessLevel: 'voltando',
      limitations: 'Fastidio alla spalla destra',
      trainingLocation: 'Palestra completa',
    },
    'recomposicao',
  );

  assert.equal(calibrated.xpTotal, 0, 'Calibration must NEVER inject Lucas demo XP!');
  assert.equal(calibrated.meals.length, 0, 'Calibration must NEVER inject Lucas demo meals!');
  assert.equal(calibrated.weeklyPlan.days.length, 7);
  assert.equal(
    calibrated.memories.some((m) => m.content.includes('Lucas')),
    false,
  );
  // Italian nutrition lookup works with everyday aliases
  const pastaSub = calculateFoodSubstitution({
    originalFoodQuery: 'pasta',
    originalGrams: 150,
    substituteFoodQuery: 'riso',
  });
  assert.equal(pastaSub.ok, true);
  assert.ok(pastaSub.substitute && pastaSub.substitute.grams > 100);
});

test('Pilot 2: Multi-day progression (advanceStateToDate) preserves original prescription and logs missed/completed history', async () => {
  const { advanceStateToDate } = await import('./guto-engine');
  const { scanDeterministicProactiveTriggers } = await import('./guto-proactive');
  const { createCleanOnboardingState } = await import('./guto-seed');

  let state = createCleanOnboardingState({
    userId: 'stu-multiday-test',
    dateIso: '2026-05-11', // Monday
    language: 'pt-BR',
    partnerName: 'Matheus',
  });
  state = applyInitialCalibration(
    {
      ...state,
      safetyReadiness: { physical: 'confirmed', food: 'confirmed' },
    },
    {
      country: 'Brasil',
      city: 'São Paulo',
      eatsEverything: true,
      dietaryRestrictions: '',
      sex: 'masculino',
      age: 30,
      weightKg: 82,
      heightCm: 179,
      fitnessLevel: 'treinando',
      limitations: '',
      trainingLocation: 'Academia completa',
    },
    'hipertrofia',
  );
  state = completeActivationPacto(state);

  // Day 1 (Monday): adapt today to 20 min, DO NOT finish workout
  const adapted = executeGutoCapability(state, 'adapt_today_workout', {
    availableMinutes: 20,
    reason: 'Só 20 min na segunda',
  });
  assert.equal(adapted.result.ok, true);
  // FLOORPLAN-CARDS: a adaptação nasce como card; confirmar aplica 20 min e
  // registra o alerta ao Coach.
  const committedAdapt = commitProposal(adapted.nextState, adapted.result.data?.proposalId as string);
  assert.equal(committedAdapt.ok, true, committedAdapt.message);
  assert.equal(committedAdapt.nextState.workout.durationMin, 20);
  assert.equal(committedAdapt.nextState.coachAlerts.some((a) => a.kind === 'workout_adapted'), true);

  // Advance to Day 2 (Tuesday): MUST load fresh Tuesday session (NOT Monday's 20-min adapted session!)
  const tuesday = advanceStateToDate(committedAdapt.nextState, '2026-05-12');
  assert.equal(tuesday.activeDate, '2026-05-12');
  assert.notEqual(tuesday.workout.durationMin, 20);
  assert.equal(tuesday.workout.status, 'pendente');
  assert.equal(tuesday.workoutHistory.length, 1);
  assert.equal(tuesday.coachAlerts.some((a) => a.kind === 'missed_session'), true);

  // Proactive scanner on Tuesday detects missed_workout from Monday at $0!
  const scan = scanDeterministicProactiveTriggers(tuesday);
  assert.equal(scan.shouldInvokeAi, true);
  assert.equal(scan.triggers.some((t) => t.kind === 'missed_workout'), true);
});

test('Pilot 3: Studio Coach privacy wall NEVER leaks private Duo messages or personal memories', async () => {
  const { createStudioStudent, getCoachStudentView, updateStudentOfficialWeeklyPlanByCoach } = await import(
    './guto-studio'
  );
  const { serverFileGutoRepository } = await import('./guto-storage');
  const { promises: fs } = await import('node:fs');
  const path = await import('node:path');

  const created = await createStudioStudent({
    organizationId: 'org-movimento-milano',
    coachId: 'coach-marco-rossi',
    name: 'Privacy Test Student',
    email: `privacy-${Date.now()}@milano.it`,
    language: 'it-IT',
    activeDate: '2026-05-11',
  });

  // Add a sensitive personal chat message and personal memory
  const withPrivateChat = {
    ...created.initialState,
    messages: [
      {
        id: 'm-secret',
        role: 'user' as const,
        content: 'SEGREDO PESSOAL: briguei com minha família hoje e estou mal',
        timestamp: new Date().toISOString(),
      },
    ],
    memories: [
      {
        id: 'mem-personal',
        category: 'acontecimento' as const,
        scope: 'temporary' as const,
        status: 'active' as const,
        content: 'SEGREDO EMOCIONAL: crise no trabalho',
        createdAt: new Date().toISOString(),
        pinned: false,
        source: 'guto' as const,
      },
      {
        id: 'mem-phys',
        category: 'limitacao' as const,
        scope: 'temporary' as const,
        status: 'active' as const,
        content: 'Dor leve no joelho direito',
        createdAt: new Date().toISOString(),
        pinned: true,
        source: 'guto' as const,
      },
    ],
  };
  await serverFileGutoRepository.save(created.student.userId, withPrivateChat);

  const coachView = await getCoachStudentView(created.student.userId);
  assert.ok(coachView);
  const serialized = JSON.stringify(coachView);
  assert.equal(coachView.privacyGuarantee, 'private_duo_chat_excluded');
  assert.equal(serialized.includes('SEGREDO PESSOAL'), false, 'Coach view MUST NEVER include Duo chat!');
  assert.equal(serialized.includes('SEGREDO EMOCIONAL'), false, 'Coach view MUST NEVER include personal memories!');
  assert.equal(serialized.includes('Dor leve no joelho direito'), true, 'Physical limitation SHOULD be visible to Coach');

  // Coach updates weekly plan -> student GutoState receives it immediately!
  const updatedDays = coachView.weeklyPlan.days.map((d) =>
    d.dayOfWeek === 1 ? { ...d, title: 'Força Prescrita pelo Coach Marco' } : d,
  );
  const afterCoach = await updateStudentOfficialWeeklyPlanByCoach({
    userId: created.student.userId,
    coachName: 'Coach Marco Rossi',
    planName: 'Protocolo Milano Fase 1',
    days: updatedDays,
  });
  assert.ok(afterCoach);
  assert.equal(afterCoach.weeklyPlan.prescribedBy, 'coach');
  assert.equal(afterCoach.todayWorkout.title, 'Força Prescrita pelo Coach Marco');

  // Clean up test record from stores
  const dataDir = TEST_DATA_DIR;
  try {
    const dPath = path.join(dataDir, 'dupla-store.json');
    const dMap = JSON.parse(await fs.readFile(dPath, 'utf8')) as Record<string, unknown>;
    delete dMap[created.student.userId];
    await fs.writeFile(dPath, JSON.stringify(dMap, null, 2), 'utf8');

    const sPath = path.join(dataDir, 'studio-store.json');
    const sDir = JSON.parse(await fs.readFile(sPath, 'utf8')) as {
      organizations: unknown[];
      coaches: unknown[];
      students: Array<{ userId: string }>;
    };
    sDir.students = sDir.students.filter((s) => s.userId !== created.student.userId);
    await fs.writeFile(sPath, JSON.stringify(sDir, null, 2), 'utf8');
  } catch {
    // ignore
  }
});



