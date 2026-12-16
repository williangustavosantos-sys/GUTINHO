import test from 'node:test';
import assert from 'node:assert/strict';
import { createCleanOnboardingState } from './guto-seed';
import { applyInitialCalibration, completeActivationPacto, commitProposal } from './guto-engine';
import { executeGutoCapability } from './guto-capabilities';
import type { GutoState, WorkoutExercise, WorkoutSession } from './guto-types';

// FIX-C: a adaptação em ambiente temporário (hotel, viagem) usa o
// inventário temporário só na sessão de hoje — o ambiente habitual do
// perfil permanece intacto.

function exercise(id: string, name: string, equipment: WorkoutExercise['equipment']): WorkoutExercise {
  return {
    id,
    name,
    equipment,
    restSeconds: 60,
    sets: [
      { id: `${id}-s1`, reps: 10, weightKg: 0, completed: false },
      { id: `${id}-s2`, reps: 10, weightKg: 0, completed: false },
      { id: `${id}-s3`, reps: 10, weightKg: 0, completed: false },
    ],
  } as WorkoutExercise;
}

const HABITUAL = 'Casa com halteres e barra';

function makeState(): GutoState {
  let state = createCleanOnboardingState({ dateIso: '2026-12-14', partnerName: 'Test' });
  state = applyInitialCalibration(
    state,
    { ...state.activation.calibration, country: 'Brasil', city: 'São Paulo', weightKg: 70, trainingLocation: HABITUAL },
    'recomposicao',
  );
  state = completeActivationPacto(state);
  const workout: WorkoutSession = {
    ...state.workout,
    title: 'Full Body A',
    durationMin: 40,
    baseDurationMin: 40,
    status: 'pendente',
    prescribedBy: 'guto',
    exercises: [
      exercise('ex-h1', 'Remada com halteres', 'halteres'),
      exercise('ex-b1', 'Agachamento com barra', 'barra'),
      exercise('ex-pc', 'Flexão de braço', 'peso_corporal'),
    ],
  };
  return {
    ...state,
    workout,
    safetyReadiness: {
      physical: 'confirmed',
      food: 'confirmed',
      physicalConfirmedAt: '2026-12-10T09:00:00.000Z',
      foodConfirmedAt: '2026-12-10T09:05:00.000Z',
    },
  };
}

test('FIX-C: ambiente temporário governa a sessão de hoje sem tocar no habitual', () => {
  const state = makeState();
  const gymBefore = state.settings.gymEnvironment;
  const res = executeGutoCapability(state, 'adapt_today_workout', {
    availableMinutes: 30,
    temporaryEnvironment: 'Academia do hotel, só halteres',
  });
  assert.equal(res.result.ok, true, res.result.error);
  assert.equal(res.result.data?.environmentScope, 'temporary');
  // FLOORPLAN-CARDS: a sessão do hotel só vira oficial após confirmar o card.
  const committed = commitProposal(res.nextState, res.result.data?.proposalId as string);
  assert.equal(committed.ok, true, committed.message);
  const equipments = committed.nextState.workout.exercises.map((e) => e.equipment);
  assert.ok(!equipments.includes('barra'), 'a barra do ambiente habitual não entra na sessão do hotel');
  assert.equal(committed.nextState.activation.calibration.trainingLocation, HABITUAL, 'o ambiente habitual permanece o de origem');
  assert.equal(committed.nextState.settings.gymEnvironment, gymBefore, 'settings.gymEnvironment intocado');
});

test('FIX-C: sem ambiente temporário, vale o habitual (a barra permanece)', () => {
  const state = makeState();
  const res = executeGutoCapability(state, 'adapt_today_workout', { availableMinutes: 30 });
  assert.equal(res.result.ok, true, res.result.error);
  assert.equal(res.result.data?.environmentScope, 'habitual');
  const equipments = res.nextState.workout.exercises.map((e) => e.equipment);
  assert.ok(equipments.includes('barra'), 'no ambiente habitual a barra é executável');
});
