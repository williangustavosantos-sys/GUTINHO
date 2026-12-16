import test from 'node:test';
import assert from 'node:assert/strict';
import { createCleanOnboardingState } from './guto-seed';
import { applyInitialCalibration, completeActivationPacto } from './guto-engine';
import { executeGutoCapability } from './guto-capabilities';
import type { GutoState, WorkoutExercise } from './guto-types';

// FIN-2 (vistoria longitudinal sobre 48869ad): o executor de progressão
// vinculava TODO feedback à data, à sessão e à versão de prescrição
// atuais — inclusive feedback sem séries, vinculado a uma sessão de
// descanso, e feedback sobre uma sessão histórica relatada pelo aluno.
// A proveniência agora precisa existir no registro oficial.

function exercise(id: string, name: string): WorkoutExercise {
  return {
    id,
    name,
    equipment: 'halteres',
    restSeconds: 60,
    sets: [
      { id: `${id}-s1`, reps: 10, weightKg: 20, completed: false },
      { id: `${id}-s2`, reps: 10, weightKg: 20, completed: false },
      { id: `${id}-s3`, reps: 10, weightKg: 20, completed: false },
    ],
  } as WorkoutExercise;
}

function baseState(): GutoState {
  let state = createCleanOnboardingState({ dateIso: '2026-12-14', partnerName: 'Test' });
  state = applyInitialCalibration(
    state,
    { ...state.activation.calibration, country: 'Brasil', city: 'São Paulo', weightKg: 70 },
    'recomposicao',
  );
  state = completeActivationPacto(state);
  return {
    ...state,
    exerciseFeedbackHistory: [],
    learnedLoadsByExercise: {},
    workoutHistory: [
      {
        id: 'wk-hist-1',
        date: '2026-12-11',
        title: 'Full Body A',
        status: 'concluido',
        durationMin: 40,
        baseDurationMin: 40,
        adapted: false,
        completedSets: 9,
        totalSets: 9,
        tonnageKg: 1200,
      },
    ],
  };
}

const goodSets = [
  { loadKg: 20, reps: 12, techniqueType: 'STRAIGHT_SET', completed: true },
  { loadKg: 20, reps: 12, techniqueType: 'STRAIGHT_SET', completed: true },
  { loadKg: 20, reps: 11, techniqueType: 'STRAIGHT_SET', completed: true },
];

test('FIN-2: feedback em dia de descanso sem referência histórica é comentário, não feedback', () => {
  const base = baseState();
  const state: GutoState = {
    ...base,
    workout: { ...base.workout, status: 'descanso', exercises: [] },
  };
  const res = executeGutoCapability(state, 'evaluate_exercise_progression', {
    exerciseName: 'Remada com halteres',
    difficulty: 'BOA',
    sets: [],
  });
  assert.equal(res.result.ok, true);
  assert.equal(res.result.data?.recordedAs, 'comment');
  assert.equal(res.result.data?.progressionEvaluated, false);
  assert.equal((res.nextState.exerciseFeedbackHistory ?? []).length, 0, 'nada é gravado como feedback de execução');
  assert.deepEqual(res.nextState.learnedLoadsByExercise, {}, 'nenhuma carga aprendida muda');
});

test('FIN-2: feedback sobre sessão histórica é vinculado a ELA, não à sessão atual', () => {
  const base = baseState();
  const state: GutoState = {
    ...base,
    workout: {
      ...base.workout,
      id: 'wk-today',
      status: 'planejado',
      exercises: [exercise('ex-1', 'Remada com halteres')],
    },
  };
  const res = executeGutoCapability(state, 'evaluate_exercise_progression', {
    exerciseName: 'Remada com halteres',
    difficulty: 'FACIL',
    sessionDate: '2026-12-11',
    sets: goodSets,
  });
  assert.equal(res.result.ok, true, res.result.summary);
  assert.equal(res.result.data?.recordedAs, 'progression_evidence');
  const prov = res.result.data?.provenance as { kind: string; sessionId: string; date: string };
  assert.equal(prov.kind, 'historical');
  assert.equal(prov.sessionId, 'wk-hist-1');
  assert.equal(prov.date, '2026-12-11');
  const history = res.nextState.exerciseFeedbackHistory ?? [];
  assert.equal(history.length, 1);
  assert.equal(history[0].date, '2026-12-11', 'a data gravada é a da sessão histórica');
  assert.equal(history[0].sourceSessionId, 'wk-hist-1');
  assert.equal(history[0].prescriptionVersion, undefined, 'versão de prescrição histórica não é inventada');
});

test('FIN-2: sessão histórica inexistente não ganha vínculo inventado', () => {
  const base = baseState();
  const state: GutoState = {
    ...base,
    workout: {
      ...base.workout,
      id: 'wk-today',
      status: 'planejado',
      exercises: [exercise('ex-1', 'Remada com halteres')],
    },
  };
  const res = executeGutoCapability(state, 'evaluate_exercise_progression', {
    exerciseName: 'Remada com halteres',
    difficulty: 'BOA',
    sessionDate: '2026-12-01',
    sets: goodSets,
  });
  assert.equal(res.result.data?.recordedAs, 'comment');
  assert.equal((res.nextState.exerciseFeedbackHistory ?? []).length, 0);
});

test('FIN-2: feedback real sem séries é registrado, mas não recalcula progressão', () => {
  const base = baseState();
  const state: GutoState = {
    ...base,
    workout: {
      ...base.workout,
      id: 'wk-today',
      status: 'planejado',
      exercises: [exercise('ex-1', 'Remada com halteres')],
    },
  };
  const res = executeGutoCapability(state, 'evaluate_exercise_progression', {
    exerciseName: 'Remada com halteres',
    difficulty: 'PESADA',
    cause: 'user_state',
    sets: [],
  });
  assert.equal(res.result.ok, true);
  assert.equal(res.result.data?.recordedAs, 'feedback');
  assert.equal(res.result.data?.decision, 'MAINTAIN');
  assert.equal(res.result.data?.reasonCode, 'NO_SET_EVIDENCE');
  const history = res.nextState.exerciseFeedbackHistory ?? [];
  assert.equal(history.length, 1, 'a sensação é feedback real e fica registrada');
  assert.equal(history[0].sourceSessionId, 'wk-today');
  assert.deepEqual(res.nextState.learnedLoadsByExercise, {}, 'sem séries, nenhuma carga aprendida muda');
});
