import test from 'node:test';
import assert from 'node:assert/strict';
import { createInitialGutoState } from './guto-seed';
import { auditFeedbackProvenance, recoverFeedbackProvenance, findApplicableLearnedLoadRecommendations } from './guto-engine';
import type { GutoState, WorkoutSession } from './guto-types';

// FIX-E: feedback gravado antes da FIN-2 carregava proveniência incorreta
// (vinculado à sessão/data atuais sem prova) e as cargas aprendidas dele
// influenciavam sessões futuras. A recuperação classifica contra o
// histórico oficial e marca o não comprovado — sem reescrever fato algum.

function feedbackEntry(over: Record<string, unknown>) {
  return {
    date: '2026-12-12',
    exerciseId: 'ex1',
    exerciseName: 'Supino com halteres',
    repRangeLow: 8,
    repRangeHigh: 12,
    sets: [{ setNumber: 1, loadKg: 20, reps: 10, techniqueType: 'STRAIGHT_SET' as const, completed: true }],
    difficulty: 'BOA' as const,
    cause: 'training' as const,
    pain: false,
    ...over,
  };
}

function setup(): GutoState {
  const s = createInitialGutoState('2026-12-14');
  return {
    ...s,
    workoutHistory: [
      { id: 'sess-1', date: '2026-12-12', title: 'Treino A', status: 'concluido', durationMin: 40, baseDurationMin: 40, adapted: false, completedSets: 9, totalSets: 9, tonnageKg: 1000 },
    ],
    exerciseFeedbackHistory: [
      feedbackEntry({ date: '2026-12-12', sourceSessionId: 'sess-1' }),
      feedbackEntry({ date: '2026-12-13' }),
      feedbackEntry({ date: '2026-12-11', sourceSessionId: 'sess-1' }),
    ],
    learnedLoadsByExercise: {
      supino_com_halteres: {
        exerciseKey: 'supino_com_halteres',
        exerciseName: 'Supino com halteres',
        previousLoadKg: 20,
        nextLoadKg: 22.5,
        decision: 'PROGRESS',
        reasonCode: 'LEGACY',
        repTarget: '8-12',
        updatedOnDate: '2026-12-13',
        updatedAt: '2026-12-13T10:00:00.000Z',
      },
    },
  } as GutoState;
}

test('FIX-E: a auditoria separa proveniência comprovada de não comprovada', () => {
  const audit = auditFeedbackProvenance(setup());
  assert.deepEqual(audit, {
    feedbackTotal: 3,
    feedbackVerified: 1,
    feedbackUnverified: 2,
    loadsTotal: 1,
    loadsVerified: 0,
    loadsUnverified: 1,
  });
});

test('FIX-E: a recuperação marca sem reescrever fato algum', () => {
  const s = setup();
  const { nextState } = recoverFeedbackProvenance(s);
  const entries = nextState.exerciseFeedbackHistory ?? [];
  assert.equal(entries[0]?.provenanceStatus, 'verified');
  assert.equal(entries[1]?.provenanceStatus, 'unverified');
  assert.equal(entries[2]?.provenanceStatus, 'unverified', 'sessão existe, mas a data não confere');
  for (let i = 0; i < entries.length; i += 1) {
    assert.equal(entries[i]?.date, (s.exerciseFeedbackHistory ?? [])[i]?.date, 'data preservada');
    assert.deepEqual(entries[i]?.sets, (s.exerciseFeedbackHistory ?? [])[i]?.sets, 'séries preservadas');
  }
  const load = nextState.learnedLoadsByExercise?.supino_com_halteres;
  assert.equal(load?.provenanceStatus, 'unverified');
  assert.equal(load?.nextLoadKg, 22.5, 'a carga registrada não é apagada nem alterada');
});

test('FIX-E: carga de proveniência não comprovada não se aplica à próxima sessão', () => {
  const s = setup();
  const workout = {
    ...s.workout,
    status: 'pendente' as const,
    exercises: [
      { id: 'ex1', name: 'Supino com halteres', equipment: 'halteres' as const, restSeconds: 60, sets: [{ id: 's1', reps: 10, weightKg: 20, completed: false }] },
    ],
  } as unknown as WorkoutSession;
  const before = findApplicableLearnedLoadRecommendations(workout, s.learnedLoadsByExercise);
  assert.equal(before.length, 1, 'antes da recuperação, a carga legada ainda se aplicava (o defeito)');
  const { nextState } = recoverFeedbackProvenance(s);
  const after = findApplicableLearnedLoadRecommendations(workout, nextState.learnedLoadsByExercise);
  assert.equal(after.length, 0, 'depois da recuperação, a carga não comprovada não influencia a sessão');
});
