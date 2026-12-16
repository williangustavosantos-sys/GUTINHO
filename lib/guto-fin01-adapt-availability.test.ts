import test from 'node:test';
import assert from 'node:assert/strict';
import { createCleanOnboardingState } from './guto-seed';
import { applyInitialCalibration, completeActivationPacto, commitProposal } from './guto-engine';
import { executeGutoCapability } from './guto-capabilities';
import type { GutoState, WorkoutExercise, WorkoutSession } from './guto-types';

// FIN-1 (vistoria longitudinal sobre 48869ad): a disponibilidade de
// equipamentos não estava integrada ao adapt_today_workout — reduzir a
// sessão de 40 para 15 min mantinha dois exercícios com halteres e um com
// barra fora do ambiente declarado. A disponibilidade agora vale para a
// sessão atual, adaptações temporárias e substituições, preservando a
// autoridade profissional.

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

function makeState(trainingLocation: string, prescribedBy?: WorkoutSession['prescribedBy']): GutoState {
  let state = createCleanOnboardingState({ dateIso: '2026-12-14', partnerName: 'Test' });
  state = applyInitialCalibration(
    state,
    { ...state.activation.calibration, country: 'Brasil', city: 'São Paulo', weightKg: 70, trainingLocation },
    'recomposicao',
  );
  state = completeActivationPacto(state);
  const workout: WorkoutSession = {
    ...state.workout,
    title: 'Full Body A',
    durationMin: 40,
    baseDurationMin: 40,
    status: 'pendente',
    prescribedBy: prescribedBy ?? 'guto',
    exercises: [
      exercise('ex-h1', 'Remada com halteres', 'halteres'),
      exercise('ex-h2', 'Desenvolvimento com halteres', 'halteres'),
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

test('FIN-1: reduzir 40→15 min não mantém exercício fora do inventário declarado', () => {
  const state = makeState('Só halteres em casa');
  const res = executeGutoCapability(state, 'adapt_today_workout', { availableMinutes: 15 });
  assert.equal(res.result.ok, true, res.result.error);
  // FLOORPLAN-CARDS: a adaptação nasce como proposta; a sessão oficial só
  // muda após a confirmação do card (commitProposal).
  assert.equal(res.nextState.workout.durationMin, 40, 'antes do card, a sessão oficial não muda');
  const committed = commitProposal(res.nextState, res.result.data?.proposalId as string);
  assert.equal(committed.ok, true, committed.message);
  assert.equal(committed.nextState.workout.durationMin, 15);
  const equipments = committed.nextState.workout.exercises.map((e) => e.equipment);
  assert.ok(!equipments.includes('barra'), 'a barra não pode sobreviver à adaptação fora do inventário');
  assert.ok(equipments.includes('halteres'), 'os halteres declarados permanecem');
  for (const ex of committed.nextState.workout.exercises) {
    assert.ok(
      !ex.equipment || ex.equipment === 'halteres' || ex.equipment === 'peso_corporal',
      `exercício incompatível sobreviveu: ${ex.name} (${ex.equipment})`,
    );
  }
});

test('FIN-1: ambiente só peso corporal remove halteres e barra na adaptação', () => {
  const state = makeState('Só cadeira e chão');
  const res = executeGutoCapability(state, 'adapt_today_workout', { availableMinutes: 15 });
  assert.equal(res.result.ok, true, res.result.error);
  const committed = commitProposal(res.nextState, res.result.data?.proposalId as string);
  assert.equal(committed.ok, true, committed.message);
  for (const ex of committed.nextState.workout.exercises) {
    assert.ok(
      !ex.equipment || ex.equipment === 'peso_corporal',
      `exercício incompatível sobreviveu: ${ex.name} (${ex.equipment})`,
    );
  }
  assert.ok(committed.nextState.workout.exercises.length > 0, 'a sessão adaptada continua executável');
});

test('FIN-1: sessão prescrita por Coach não é reescrita; o conflito é reportado', () => {
  const state = makeState('Só halteres em casa', 'coach');
  const res = executeGutoCapability(state, 'adapt_today_workout', { availableMinutes: 15 });
  // A autoridade pode bloquear a adaptação do aluno (ok:false) ou permiti-la
  // sem reescrever a prescrição: nos dois casos, a barra do Coach não some
  // em silêncio por regra de equipamento.
  if (res.result.ok) {
    // A sessão proposta (payload do card) preserva a prescrição do Coach.
    const proposed = res.result.proposalCreated?.payload.workout as WorkoutSession;
    const names = proposed.exercises.map((e) => e.name);
    assert.ok(names.includes('Agachamento com barra'), 'a prescrição do Coach não é reescrita pela disponibilidade');
    assert.ok(
      (res.result.data?.equipmentConflicts as string[] | undefined)?.includes('Agachamento com barra'),
      'o conflito de equipamento é reportado nos dados',
    );
  }
});
