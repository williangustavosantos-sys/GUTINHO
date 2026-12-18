import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeMuscleRecoveryOpenGym,
  decideActiveSwapOpenGym,
  rankSubstitutesWithOpenGym,
  validateSessionSwapOpenGym,
} from './guto-opengym-coach';
import {
  getCatalogByGroup,
  getCatalogById,
  isOfficialExercisePrescribable,
  suggestExerciseSubstitutes,
  validateExerciseSubstitute,
  ValidatedExerciseCatalog,
} from './guto-exercise-catalog';
import { closeWeeklyCycle, swapWorkoutExercise } from './guto-engine';
import {
  applyInitialCalibration,
  completeActivationPacto,
} from './guto-engine';
import { createCleanOnboardingState } from './guto-seed';
import type { GutoState, WorkoutExercise, WorkoutSession } from './guto-types';

// OPENGYM COACH (fundador, 2026-12-18): os módulos originais do OpenGym
// (vendor/opengym-coach, AGPL, revisão 1160bc0) EXECUTAM dentro do GUTO
// pela fronteira lib/guto-opengym-coach.ts — ranking de substitutos,
// semântica de troca em sessão viva, validação estrutural de alterações
// e análise de recuperação. Estes testes são a contraprova permanente
// de que o código que decide esses pontos é o original, e de que as
// fronteiras do GUTO (segurança, autoridade, carga nunca herdada)
// continuam soberanas.

function baseState(): GutoState {
  let state = createCleanOnboardingState({ dateIso: '2026-12-14', partnerName: 'Test' });
  state = applyInitialCalibration(
    state,
    { ...state.activation.calibration, country: 'Brasil', city: 'São Paulo', weightKg: 70 },
    'recomposicao',
  );
  state = completeActivationPacto(state);
  return state;
}

function sessionWith(exercises: WorkoutExercise[]): WorkoutSession {
  const state = baseState();
  return {
    ...state.workout,
    title: 'Treino',
    durationMin: 40,
    baseDurationMin: 40,
    status: 'pendente',
    prescribedBy: 'guto',
    exercises,
  } as WorkoutSession;
}

function ex(partial: Partial<WorkoutExercise> & { id: string }): WorkoutExercise {
  return {
    name: partial.id,
    muscleGroup: 'Peito',
    restSeconds: 90,
    sets: [{ id: `${partial.id}-s1`, reps: 10, weightKg: 0, completed: false }],
    ...partial,
  } as WorkoutExercise;
}

test('OG-SUB-1: o ranking de substitutos é o algoritmo ORIGINAL do OpenGym executando sobre o catálogo', () => {
  const original = getCatalogById('supino_reto')!;
  const candidateIds = [
    'supino_reto_maquina',
    'supino_reto_fechado_halter',
    'flexao',
    'crucifixo_maquina',
  ];
  const candidates = candidateIds
    .map((id) => getCatalogById(id))
    .filter((c): c is NonNullable<typeof c> => Boolean(c));
  const ogRanked = rankSubstitutesWithOpenGym(original, candidates);
  // O original prefere mesmo tipo+alvo (relatedSubstitutes): a máquina de
  // supino lidera; o halter de pegada fechada (alvo/categoria divergentes
  // na fonte) fica fora do ranking deles — comportamento do algoritmo
  // original, não de uma ordenação local.
  assert.ok(ogRanked.length >= 2, 'o algoritmo original não ordenou nada');
  assert.equal(ogRanked[0].id, 'supino_reto_maquina');
  assert.ok(!ogRanked.some((c) => c.id === 'supino_reto_fechado_halter'));
  // E a função pública do catálogo reflete a ordem do original na cabeça
  // da lista: reconstruo a MESMA piscina de candidatos que ela usa
  // (curados do registro ou pares do grupo, com os filtros do GUTO) e
  // confiro que a cabeça da sugestão é exatamente o ranking do
  // algoritmo original sobre essa piscina (o filtro de segurança final
  // só remove, nunca reordena).
  const pool = (original.substitutes && original.substitutes.length > 0
    ? original.substitutes
        .map((sid) => getCatalogById(sid))
        .filter((c): c is NonNullable<typeof c> => Boolean(c))
    : getCatalogByGroup(original.muscleGroup).filter((c) => c.id !== original.id)
  ).filter(
    (c) =>
      isOfficialExercisePrescribable(c) &&
      validateExerciseSubstitute(original, c).valid &&
      Boolean(c.videoUrl),
  );
  const ogPoolRanked = rankSubstitutesWithOpenGym(original, pool);
  assert.ok(ogPoolRanked.length >= 2, 'o original não ordenou a piscina real');
  const suggested = suggestExerciseSubstitutes('supino_reto');
  const expectedHead = ogPoolRanked.map((c) => c.id).filter((id) => suggested.includes(id));
  assert.deepEqual(suggested.slice(0, expectedHead.length), expectedHead);
  // Migração (unificação de fontes, 2026-12-18): catálogo de 126 registros.
  assert.equal(ValidatedExerciseCatalog.length, 126);
});

test('OG-SWAP-1: troca sem séries registradas substitui no lugar (caminho clássico preservado)', () => {
  const workout = sessionWith([
    ex({ id: 'ex-sup', catalogId: 'supino_reto', name: 'Supino reto com barra', equipment: 'barra' }),
  ]);
  const swapped = swapWorkoutExercise(workout, {
    targetExerciseQuery: 'Supino reto com barra',
    replacementKbIdOrName: 'flexao',
  });
  assert.equal(swapped.ok, true, swapped.error);
  assert.equal(swapped.replacementCatalogId, 'flexao');
  assert.equal(swapped.insertedBesideOriginal, undefined);
  assert.equal(swapped.nextWorkout.exercises.length, 1);
  assert.equal(swapped.nextWorkout.exercises[0].catalogId, 'flexao');
});

test('OG-SWAP-2: exercício com séries registradas NÃO é reetiquetado — sem confirmação, a troca para', () => {
  const workout = sessionWith([
    ex({
      id: 'ex-sup',
      catalogId: 'supino_reto',
      name: 'Supino reto com barra',
      equipment: 'barra',
      sets: [
        { id: 'ex-sup-s1', reps: 10, weightKg: 40, completed: true },
        { id: 'ex-sup-s2', reps: 10, weightKg: 0, completed: false },
      ],
    }),
  ]);
  const swapped = swapWorkoutExercise(workout, {
    targetExerciseQuery: 'Supino reto com barra',
    replacementKbIdOrName: 'supino_reto_maquina',
  });
  assert.equal(swapped.ok, false);
  assert.equal(swapped.needsLoggedSwapConfirmation, true);
  // Nada mudou: o original continua lá, com a série registrada dele.
  assert.equal(swapped.nextWorkout.exercises.length, 1);
  assert.equal(swapped.nextWorkout.exercises[0].catalogId, 'supino_reto');
  assert.equal(swapped.nextWorkout.exercises[0].sets[0].completed, true);
  assert.equal(swapped.nextWorkout.exercises[0].sets[0].weightKg, 40);
});

test('OG-SWAP-3: com confirmação, o substituto é INSERIDO ao lado — original intacto, dose do slot, carga nunca herdada', () => {
  const workout = sessionWith([
    ex({
      id: 'ex-sup',
      catalogId: 'supino_reto',
      name: 'Supino reto com barra',
      equipment: 'barra',
      blockId: 'blk-1',
      blockKind: 'superset',
      blockPosition: 1,
      repRangeLow: 8,
      repRangeHigh: 12,
      sets: [
        { id: 'ex-sup-s1', reps: 10, weightKg: 40, completed: true },
        { id: 'ex-sup-s2', reps: 10, weightKg: 0, completed: false },
        { id: 'ex-sup-s3', reps: 10, weightKg: 0, completed: false },
      ],
    }),
  ]);
  const swapped = swapWorkoutExercise(workout, {
    targetExerciseQuery: 'Supino reto com barra',
    replacementKbIdOrName: 'supino_reto_maquina',
    loggedSwapConfirmed: true,
    groupDisposition: 'keep',
  });
  assert.equal(swapped.ok, true, swapped.error);
  assert.equal(swapped.insertedBesideOriginal, true);
  const exercises = swapped.nextWorkout.exercises;
  assert.equal(exercises.length, 2);
  const original = exercises[0];
  assert.equal(original.catalogId, 'supino_reto');
  assert.equal(original.sets.length, 3);
  assert.equal(original.sets[0].weightKg, 40);
  const inserted = exercises[1];
  assert.equal(inserted.catalogId, 'supino_reto_maquina');
  // Só as séries que faltam do slot (2), nenhuma concluída, carga 0
  // pendente — a carga do original NÃO atravessa para outro exercício.
  assert.equal(inserted.sets.length, 2);
  assert.ok(inserted.sets.every((s) => !s.completed && s.weightKg === 0));
  assert.equal(inserted.loadPending, true);
  // groupDisposition 'keep': o substituto permanece no bloco.
  assert.equal(inserted.blockId, 'blk-1');
});

test('OG-VAL-1: validateAdapt original recusa substituto que já está na sessão', () => {
  const res = validateSessionSwapOpenGym({
    entries: [
      { id: 'supino_reto', sets: [{ done: false }] },
      { id: 'flexao', sets: [{ done: false }] },
    ],
    entryIndex: 0,
    toCatalogId: 'flexao',
  });
  assert.ok(res);
  assert.equal(res.ok, false);
  assert.ok(res.errors.some((e) => e.includes('already in today')));
});

test('OG-VAL-2: entrada totalmente registrada não é "alteração" — quem governa é a confirmação do swapActiveExercise', () => {
  const res = validateSessionSwapOpenGym({
    entries: [{ id: 'supino_reto', sets: [{ done: true }, { done: true }] }],
    entryIndex: 0,
    toCatalogId: 'flexao',
  });
  assert.equal(res, null);
  const decision = decideActiveSwapOpenGym({
    entries: [{ id: 'supino_reto', sets: [{ done: true }, { done: true }] }],
    index: 0,
    replacement: { id: 'flexao', sets: [] },
  });
  assert.equal(decision?.decision.kind, 'needs_confirmation');
});

test('OG-REC-1: muscleLoad original calcula volume/recuperação sobre o histórico do GUTO', () => {
  const state = {
    exerciseFeedbackHistory: [
      {
        date: '2026-12-15',
        exerciseId: 'supino_reto',
        exerciseName: 'Supino reto com barra',
        repRangeLow: 8,
        repRangeHigh: 12,
        difficulty: 'BOA',
        cause: 'training',
        pain: false,
        sets: [
          { setNumber: 1, loadKg: 40, reps: 10, techniqueType: 'STRAIGHT_SET', completed: true },
          { setNumber: 2, loadKg: 40, reps: 9, techniqueType: 'STRAIGHT_SET', completed: true },
          { setNumber: 3, loadKg: 40, reps: 8, techniqueType: 'STRAIGHT_SET', completed: false },
        ],
      },
    ],
  } as unknown as GutoState;
  const rows = computeMuscleRecoveryOpenGym(state, '2026-12-18T12:00:00.000Z');
  assert.ok(rows);
  const chest = rows.find((r) => r.muscle === 'pectorals');
  assert.ok(chest, 'pectorals não apareceu na análise');
  assert.equal(chest.sets7d, 2);
  assert.equal(chest.sets72h, 2);
  assert.equal(chest.daysSince, 3);
});

test('OG-REC-2: o fechamento semanal grava recoveryByMuscle (muscleLoad) como insumo oficial da revisão', () => {
  const state = baseState();
  const withWeek: GutoState = {
    ...state,
    weeklyPlan: { ...state.weeklyPlan, planVersion: 1 },
    workoutHistory: [
      {
        id: 'wh-og-1',
        date: '2026-12-16',
        status: 'concluido',
        completedSets: 3,
        totalSets: 3,
        tonnageKg: 0,
        validatedAt: '2026-12-16T18:00:00.000Z',
      } as GutoState['workoutHistory'][number],
    ],
    exerciseFeedbackHistory: [
      {
        date: '2026-12-16',
        sourceSessionId: 'wh-og-1',
        provenanceStatus: 'verified',
        prescriptionVersion: 1,
        exerciseId: 'supino_reto',
        exerciseName: 'Supino reto com barra',
        repRangeLow: 8,
        repRangeHigh: 12,
        difficulty: 'BOA',
        cause: 'training',
        pain: false,
        sets: [1, 2, 3].map((n) => ({
          setNumber: n,
          loadKg: 40,
          reps: 10,
          techniqueType: 'STRAIGHT_SET' as const,
          completed: true,
        })),
      },
    ],
  };
  const closed = closeWeeklyCycle(withWeek, '2026-12-14');
  const report = closed.weeklyCycleReports?.[closed.weeklyCycleReports.length - 1];
  assert.ok(report, 'o fechamento não produziu relatório');
  assert.ok(report.recoveryByMuscle, 'recoveryByMuscle ausente do relatório');
  const chest = report.recoveryByMuscle.find((r) => r.muscle === 'pectorals');
  assert.ok(chest);
  assert.equal(chest.sets7d, 3);
});
