import test from 'node:test';
import assert from 'node:assert/strict';
import { createCleanOnboardingState } from './guto-seed';
import {
  advanceStateToDate,
  applyInitialCalibration,
  applyLearnedLoadsToWorkoutSession,
  auditFeedbackProvenance,
  buildPercursoMaterialEvents,
  closeWeeklyCycle,
  completeActivationPacto,
  deriveSessionFeedbackEntries,
} from './guto-engine';
import { executeAuthoritativeDuoCommand } from './guto-commands';
import { scanDeterministicProactiveTriggers } from './guto-proactive';
import { RevisionConflictError, type GutoRepository } from './guto-storage';
import type { GutoState, WorkoutExercise, WorkoutSession } from './guto-types';

// CIRCUITO DE FEEDBACK E EVOLUÇÃO SEMANAL (Floorplan final: ui.feedback,
// cycle.week — fundador, 17/12/2026): coleta simples pelo app sem IA,
// derivada da sessão oficial + percepção opcional de um toque; fechamento
// semanal com o motor existente, só com evidência verificada e dentro da
// autoridade concedida; sem evidência, nenhuma progressão é inventada.

function exercise(
  id: string,
  name: string,
  muscleGroup: string,
  repRangeLow: number,
  repRangeHigh: number,
  weightKg: number,
  reps: number,
  completed: boolean,
): WorkoutExercise {
  return {
    id,
    name,
    muscleGroup,
    equipment: 'halteres',
    restSeconds: 60,
    repRangeLow,
    repRangeHigh,
    sets: [1, 2, 3].map((n) => ({
      id: `${id}-s${n}`,
      reps,
      weightKg,
      completed,
    })),
  } as WorkoutExercise;
}

function makeState(activeDate = '2026-12-14'): GutoState {
  let state = createCleanOnboardingState({ dateIso: activeDate, partnerName: 'Test' });
  state = applyInitialCalibration(
    state,
    { ...state.activation.calibration, country: 'Brasil', city: 'São Paulo', weightKg: 70 },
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
      exercise('ex-sup', 'Supino com halteres', 'Peito', 8, 12, 20, 12, true),
      exercise('ex-agach', 'Agachamento com barra', 'Pernas', 6, 10, 60, 10, true),
      exercise('ex-rem', 'Remada curvada', 'Costas', 8, 12, 30, 0, false),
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

function historyEntry(id: string, date: string) {
  return {
    id,
    date,
    title: 'Full Body A',
    status: 'concluido' as const,
    durationMin: 40,
    baseDurationMin: 40,
    adapted: false,
    completedSets: 6,
    totalSets: 9,
    tonnageKg: 2400,
    validatedAt: `${date}T18:00:00.000Z`,
  };
}

function supinoFeedback(date: string, sessionId: string, overrides: Record<string, unknown> = {}) {
  return {
    date,
    sourceSessionId: sessionId,
    provenanceStatus: 'verified' as const,
    prescriptionVersion: 1,
    exerciseId: 'supino_com_halteres',
    exerciseName: 'Supino com halteres',
    repRangeLow: 8,
    repRangeHigh: 12,
    sets: [1, 2, 3].map((n) => ({
      setNumber: n,
      loadKg: 10,
      reps: 12,
      techniqueType: 'STRAIGHT_SET' as const,
      completed: true,
    })),
    difficulty: 'FACIL' as const,
    cause: null,
    pain: false,
    ...overrides,
  };
}

function makeInMemoryRepo(initial: GutoState): GutoRepository {
  let current = structuredClone(initial);
  return {
    async load(userId: string) {
      return userId === current.access.userId ? structuredClone(current) : null;
    },
    async save(_userId: string, state: GutoState) {
      current = structuredClone({ ...state, revision: current.revision + 1 });
      return structuredClone(current);
    },
    async saveWithRevisionCheck(_userId: string, state: GutoState, expectedRevision?: number) {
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
      return { legacyFileFound: false, legacyFilePreserved: true, migratedUserIds: [], skippedUserIds: [], invalidUserIds: [] };
    },
    async migrateLocalSqliteToPostgres() {
      return { postgresConfigured: false, sqlitePreserved: true, migratedUserIds: [], skippedUserIds: [], failedUserIds: [] };
    },
  } as GutoRepository;
}

test('FB-1: derivação pelo app usa as séries da sessão oficial + percepção, com proveniência verificada', () => {
  const base = makeState();
  const state: GutoState = { ...base, workoutHistory: [historyEntry('wh-1', '2026-12-14')] };
  const entries = deriveSessionFeedbackEntries({
    state,
    session: state.workout,
    date: '2026-12-14',
    historyEntryId: 'wh-1',
    difficulty: 'FACIL',
  });
  // Remada não tem série concluída -> sem feedback (nada inventado)
  assert.equal(entries.length, 2);
  assert.deepEqual(entries.map((e) => e.exerciseName).sort(), ['Agachamento com barra', 'Supino com halteres']);
  const supino = entries.find((e) => e.exerciseName === 'Supino com halteres')!;
  assert.equal(supino.provenanceStatus, 'verified');
  assert.equal(supino.sourceSessionId, 'wh-1');
  assert.equal(supino.difficulty, 'FACIL');
  assert.equal(supino.cause, null);
  assert.equal(supino.pain, false);
  assert.equal(supino.sets.length, 3);
  assert.equal(supino.sets.every((s) => s.completed && s.loadKg === 20 && s.reps === 12), true);
  const withFeedback: GutoState = { ...state, exerciseFeedbackHistory: entries };
  const audit = auditFeedbackProvenance(withFeedback);
  assert.equal(audit.feedbackVerified, 2);
  assert.equal(audit.feedbackUnverified, 0);
});

test('FB-2: feedback da conversa para a mesma sessão não é duplicado pela derivação do app', () => {
  const base = makeState();
  const chatEntry = supinoFeedback('2026-12-14', 'wh-1');
  const state: GutoState = {
    ...base,
    workoutHistory: [historyEntry('wh-1', '2026-12-14')],
    exerciseFeedbackHistory: [chatEntry],
  };
  const entries = deriveSessionFeedbackEntries({
    state,
    session: state.workout,
    date: '2026-12-14',
    historyEntryId: 'wh-1',
    difficulty: 'BOA',
  });
  assert.equal(entries.length, 1);
  assert.equal(entries[0].exerciseName, 'Agachamento com barra');
});

test('FB-3: percepção DOR deriva feedback com pain=true', () => {
  const state = makeState();
  const entries = deriveSessionFeedbackEntries({
    state,
    session: state.workout,
    date: '2026-12-14',
    historyEntryId: 'wh-1',
    difficulty: 'DOR',
  });
  assert.equal(entries.length, 2);
  assert.equal(entries.every((e) => e.pain && e.difficulty === 'DOR'), true);
});

test('CMD-1: finalize_workout pelo app com percepção grava o feedback; sem percepção, nada é derivado', async () => {
  const state = makeState();
  const repo = makeInMemoryRepo(state);
  const userId = state.access.userId;
  const withPerception = await executeAuthoritativeDuoCommand({
    userId,
    command: { type: 'finalize_workout', outcome: 'completed', feedbackDifficulty: 'BOA' },
    expectedRevision: state.revision,
    idempotencyKey: 'circuito-cmd-1',
    repository: repo,
  });
  assert.equal(withPerception.ok, true);
  const after = (await repo.load(userId))!;
  assert.equal((after.exerciseFeedbackHistory ?? []).length, 2);
  const audit = auditFeedbackProvenance(after);
  assert.equal(audit.feedbackVerified, 2);

  const state2 = makeState();
  const repo2 = makeInMemoryRepo(state2);
  const noPerception = await executeAuthoritativeDuoCommand({
    userId: state2.access.userId,
    command: { type: 'finalize_workout', outcome: 'completed' },
    expectedRevision: state2.revision,
    idempotencyKey: 'circuito-cmd-2',
    repository: repo2,
  });
  assert.equal(noPerception.ok, true);
  const after2 = (await repo2.load(state2.access.userId))!;
  assert.equal((after2.exerciseFeedbackHistory ?? []).length, 0);
});

test('WK-1 (v1.2): uma sessão e um feedback Fácil NÃO evoluem o programa — a revisão mantém e nada agenda', () => {
  const base = makeState('2026-12-16');
  const state: GutoState = {
    ...base,
    workoutHistory: [historyEntry('wh-1', '2026-12-16')],
    exerciseFeedbackHistory: [supinoFeedback('2026-12-16', 'wh-1')],
  };
  const closed = closeWeeklyCycle(state, '2026-12-14');
  const reports = closed.weeklyCycleReports ?? [];
  assert.equal(reports.length, 1);
  assert.equal(reports[0].weekStart, '2026-12-14');
  assert.equal(reports[0].weekEnd, '2026-12-20');
  assert.equal(reports[0].sessionsCompleted, 1);
  assert.equal(reports[0].feedbackEntries, 1);
  // Contrato v1.2: o fechamento é revisão do PROGRAMA. Evidência de uma
  // única sessão é insuficiente para evoluir — e carga nunca é decidida.
  assert.equal(reports[0].decisions.length, 0);
  assert.equal(reports[0].outcome, 'MAINTAIN');
  assert.equal(closed.learnedLoadsByExercise?.['supino_com_halteres'], undefined);
  assert.equal((closed.proactivePlannedActions ?? []).some((a) => a.kind === 'weekly_opening'), false);
});

test('WK-2: sem evidência de séries, o fechamento não inventa progressão; semana vazia não gera relatório', () => {
  const base = makeState('2026-12-16');
  const noEvidence = supinoFeedback('2026-12-16', 'wh-1', {
    sets: [1, 2, 3].map((n) => ({
      setNumber: n,
      loadKg: 20,
      reps: 0,
      techniqueType: 'STRAIGHT_SET' as const,
      completed: false,
    })),
  });
  const state: GutoState = {
    ...base,
    workoutHistory: [historyEntry('wh-1', '2026-12-16')],
    exerciseFeedbackHistory: [noEvidence],
  };
  const closed = closeWeeklyCycle(state, '2026-12-14');
  assert.equal((closed.weeklyCycleReports ?? []).length, 1);
  assert.equal(closed.weeklyCycleReports![0].decisions.length, 0);
  assert.equal(closed.learnedLoadsByExercise?.['supino_com_halteres'], undefined);
  assert.equal((closed.proactivePlannedActions ?? []).some((a) => a.kind === 'weekly_opening'), false);

  const empty = closeWeeklyCycle(makeState('2026-12-16'), '2026-12-14');
  assert.equal((empty.weeklyCycleReports ?? []).length, 0);
});

test('WK-3 (v1.2): allowSessionAdaptation=false não é portão da revisão de programa — sem evidência suficiente, mantém e nada vai a revisão de carga', () => {
  const base = makeState('2026-12-16');
  const state: GutoState = {
    ...base,
    weeklyPlan: { ...base.weeklyPlan, allowSessionAdaptation: false },
    workoutHistory: [historyEntry('wh-1', '2026-12-16')],
    exerciseFeedbackHistory: [supinoFeedback('2026-12-16', 'wh-1')],
  };
  const closed = closeWeeklyCycle(state, '2026-12-14');
  assert.equal(closed.weeklyCycleReports![0].outcome, 'MAINTAIN');
  assert.equal(closed.weeklyCycleReports![0].decisions.length, 0);
  assert.equal(closed.learnedLoadsByExercise?.['supino_com_halteres'], undefined);
  assert.equal(closed.coachAlerts.some((a) => a.kind === 'progression_review'), false);
});

test('WK-4 (v1.2): dor no fechamento PROTEGE o programa (safety hold), alerta o Coach e nenhuma carga é aplicada', () => {
  const base = makeState('2026-12-16');
  const painFeedback = supinoFeedback('2026-12-16', 'wh-1', { difficulty: 'DOR', pain: true });
  const state: GutoState = {
    ...base,
    workoutHistory: [historyEntry('wh-1', '2026-12-16')],
    exerciseFeedbackHistory: [painFeedback],
  };
  const closed = closeWeeklyCycle(state, '2026-12-14');
  assert.equal(closed.weeklyCycleReports![0].outcome, 'PROTECT');
  assert.equal(closed.learnedLoadsByExercise?.['supino_com_halteres']?.decision, 'PAIN_SAFETY_HOLD');
  assert.equal(closed.coachAlerts.some((a) => a.kind === 'limitation_flagged'), true);
  const session = closed.workout;
  const before = session.exercises.find((e) => e.name === 'Supino com halteres')!.sets.map((s) => s.weightKg);
  const applied = applyLearnedLoadsToWorkoutSession(session, closed.learnedLoadsByExercise, 1);
  const supino = applied.exercises.find((e) => e.name === 'Supino com halteres')!;
  assert.deepEqual(supino.sets.map((s) => s.weightKg), before, 'a trava de dor nunca vira aplicação de carga');
});

test('WK-5 (v1.2): fechamento é idempotente, a virada de semana o dispara e o Percurso reflete a decisão do programa', () => {
  const base = makeState('2026-12-16');
  const state: GutoState = {
    ...base,
    workoutHistory: [historyEntry('wh-1', '2026-12-16')],
    exerciseFeedbackHistory: [supinoFeedback('2026-12-16', 'wh-1')],
  };
  const once = closeWeeklyCycle(state, '2026-12-14');
  const twice = closeWeeklyCycle(once, '2026-12-14');
  assert.equal((twice.weeklyCycleReports ?? []).length, 1);

  const advanced = advanceStateToDate(state, '2026-12-21');
  assert.equal((advanced.weeklyCycleReports ?? []).length, 1);
  assert.equal(advanced.weeklyCycleReports![0].weekStart, '2026-12-14');

  const events = buildPercursoMaterialEvents(advanced);
  const weekly = events.find((e) => e.kind === 'weekly_progression');
  assert.ok(weekly);
  assert.match(weekly.detail, /Programa mantido/);
});

test('WK-6: séries abaixo do topo da faixa mantêm a carga (sem progressão prematura)', () => {
  const base = makeState('2026-12-16');
  const consolidating = supinoFeedback('2026-12-16', 'wh-1', {
    difficulty: 'BOA',
    sets: [1, 2, 3].map((n) => ({
      setNumber: n,
      loadKg: 20,
      reps: 9,
      techniqueType: 'STRAIGHT_SET' as const,
      completed: true,
    })),
  });
  const state: GutoState = {
    ...base,
    workoutHistory: [historyEntry('wh-1', '2026-12-16')],
    exerciseFeedbackHistory: [consolidating],
  };
  const closed = closeWeeklyCycle(state, '2026-12-14');
  assert.equal(closed.weeklyCycleReports![0].decisions.length, 0);
  assert.equal(closed.learnedLoadsByExercise?.['supino_com_halteres'], undefined);
});

test('PR-1 (v1.2): semana MANTIDA não agenda abertura — silêncio é o comportamento correto (o gatilho da evolução vive em guto-treino-v12)', () => {
  const base = makeState('2026-12-16');
  const state: GutoState = {
    ...base,
    workoutHistory: [historyEntry('wh-1', '2026-12-16')],
    exerciseFeedbackHistory: [supinoFeedback('2026-12-16', 'wh-1')],
  };
  const closed = closeWeeklyCycle(state, '2026-12-14');
  const monday: GutoState = { ...closed, activeDate: '2026-12-21' };
  const scan = scanDeterministicProactiveTriggers(monday);
  const trigger = scan.triggers.find((t) => t.kind === 'planned_action_due');
  assert.equal(trigger, undefined, 'sem evolução estrutural, não há abertura para comunicar');
});

// ---------------------------------------------------------------------------
// Rodada de correção (auditoria independente sobre 3ec1b77):
// 1) o fechamento semanal roda ANTES de preparar a primeira sessão;
// 2) dor é encaminhada na hora, em qualquer desfecho.
// ---------------------------------------------------------------------------

function makeOrderState(feedbackVersion: number, planVersion: number): GutoState {
  const base = makeState('2026-12-20');
  const mondayExercise = exercise('ex-sup-barra', 'Supino reto com barra', 'Peito', 8, 12, 28, 12, false);
  const days = [0, 1, 2, 3, 4, 5, 6].map((dow) => ({
    dayOfWeek: dow as 0 | 1 | 2 | 3 | 4 | 5 | 6,
    isRestDay: dow !== 1,
    title: dow === 1 ? 'Peito' : 'Descanso',
    focus: dow === 1 ? 'Peito' : 'Descanso',
    durationMin: 60,
    scheduledTime: '07:00',
    exercises: dow === 1 ? [mondayExercise] : [],
  }));
  return {
    ...base,
    weeklyPlan: { ...base.weeklyPlan, planVersion, days },
    workoutHistory: [historyEntry('wh-1', '2026-12-16')],
    exerciseFeedbackHistory: [
      supinoFeedback('2026-12-16', 'wh-1', {
        exerciseName: 'Supino reto com barra',
        exerciseId: 'supino_reto_com_barra',
        prescriptionVersion: feedbackVersion,
        sets: [1, 2, 3].map((n) => ({
          setNumber: n,
          loadKg: 28,
          reps: 12,
          techniqueType: 'STRAIGHT_SET' as const,
          completed: true,
        })),
      }),
    ],
  };
}

test('ORD-1 (v1.2): o fechamento roda antes da primeira sessão e NÃO reescreve cargas — os 28 kg registrados ficam 28 kg', () => {
  const advanced = advanceStateToDate(makeOrderState(1, 1), '2026-12-21');
  const report = advanced.weeklyCycleReports?.[0];
  assert.ok(report);
  // Um único feedback verificado não sustenta evolução (contrato v1.2) e
  // o fechamento nunca decide carga: a sessão nasce com o que o plano tem.
  assert.equal(report.outcome, 'MAINTAIN');
  assert.equal(report.decisions.length, 0);
  assert.equal(advanced.weeklyPlan.planVersion, 1);
  const monday = advanced.workout.exercises.find((e) => e.name === 'Supino reto com barra');
  assert.ok(monday, 'sessão de segunda materializada a partir do plano');
  assert.ok(
    monday.sets.every((s) => s.weightKg === 28),
    `a carga registrada não pode ser reescrita pelo fechamento, veio ${monday.sets.map((s) => s.weightKg).join('/')}`,
  );
  assert.equal(advanced.learnedLoadsByExercise?.['supino_reto_com_barra'], undefined);
  assert.equal((advanced.proactivePlannedActions ?? []).some((a) => a.kind === 'weekly_opening'), false);
});

test('ORD-2: feedback de versão anterior da prescrição não progride nem é anunciado', () => {
  const advanced = advanceStateToDate(makeOrderState(1, 2), '2026-12-21');
  const monday = advanced.workout.exercises.find((e) => e.name === 'Supino reto com barra');
  assert.ok(monday);
  assert.ok(monday.sets.every((s) => s.weightKg === 28));
  assert.equal(advanced.learnedLoadsByExercise?.['supino_reto_com_barra'], undefined);
  assert.equal((advanced.proactivePlannedActions ?? []).some((a) => a.kind === 'weekly_opening'), false);
  const report = advanced.weeklyCycleReports?.[0];
  assert.ok(report);
  assert.equal(report.decisions.length, 0);
});

test('DOR-1: treino INTERROMPIDO com dor encaminha a segurança na hora', async () => {
  const base = makeState();
  const interrupted: GutoState = {
    ...base,
    workout: {
      ...base.workout,
      exercises: base.workout.exercises.map((ex) => ({
        ...ex,
        sets: ex.sets.map((s) => ({ ...s, completed: false, reps: 0 })),
      })),
    },
  };
  const repo = makeInMemoryRepo(interrupted);
  const userId = interrupted.access.userId;
  const res = await executeAuthoritativeDuoCommand({
    userId,
    command: { type: 'finalize_workout', outcome: 'interrupted', feedbackDifficulty: 'DOR' },
    expectedRevision: interrupted.revision,
    idempotencyKey: 'circuito-dor-1',
    repository: repo,
  });
  assert.equal(res.ok, true, JSON.stringify(res));
  const after = (await repo.load(userId))!;
  const painEntries = (after.exerciseFeedbackHistory ?? []).filter((f) => f.pain);
  assert.ok(painEntries.length >= 3, `esperava feedback de dor dos 3 exercícios, veio ${painEntries.length}`);
  assert.equal(after.learnedLoadsByExercise?.['supino_com_halteres']?.decision, 'PAIN_SAFETY_HOLD');
  assert.equal(after.learnedLoadsByExercise?.['remada_curvada']?.decision, 'PAIN_SAFETY_HOLD');
  assert.ok((after.coachAlerts ?? []).some((a) => a.kind === 'limitation_flagged'));
});

test('DOR-2: no fechamento semanal, dor é avaliada mesmo SEM séries válidas', () => {
  const base = makeState('2026-12-16');
  const painNoEvidence = supinoFeedback('2026-12-16', 'wh-1', {
    difficulty: 'DOR' as const,
    pain: true,
    sets: [1, 2, 3].map((n) => ({
      setNumber: n,
      loadKg: 10,
      reps: 0,
      techniqueType: 'STRAIGHT_SET' as const,
      completed: false,
    })),
  });
  const state: GutoState = {
    ...base,
    workoutHistory: [historyEntry('wh-1', '2026-12-16')],
    exerciseFeedbackHistory: [painNoEvidence],
  };
  const closed = closeWeeklyCycle(state, '2026-12-14');
  const report = closed.weeklyCycleReports?.[0];
  assert.ok(report);
  // v1.2: a dor no fechamento protege o programa mesmo sem evidência de
  // séries — trava registrada e alerta ao Coach, sem decisão de carga.
  assert.equal(report.outcome, 'PROTECT');
  assert.equal(report.decisions.length, 0);
  assert.equal(closed.learnedLoadsByExercise?.['supino_com_halteres']?.decision, 'PAIN_SAFETY_HOLD');
  assert.ok(closed.coachAlerts.some((a) => a.kind === 'limitation_flagged'));
});

test('DOR-3: concluído com dor cobre também o exercício sem série concluída', async () => {
  const state = makeState();
  const repo = makeInMemoryRepo(state);
  const userId = state.access.userId;
  const res = await executeAuthoritativeDuoCommand({
    userId,
    command: { type: 'finalize_workout', outcome: 'completed', feedbackDifficulty: 'DOR' },
    expectedRevision: state.revision,
    idempotencyKey: 'circuito-dor-3',
    repository: repo,
  });
  assert.equal(res.ok, true, JSON.stringify(res));
  const after = (await repo.load(userId))!;
  const remada = (after.exerciseFeedbackHistory ?? []).find((f) => f.exerciseName === 'Remada curvada');
  assert.ok(remada, 'feedback de dor da remada (sem série concluída) precisa existir');
  assert.equal(remada.pain, true);
  assert.equal(after.learnedLoadsByExercise?.['remada_curvada']?.decision, 'PAIN_SAFETY_HOLD');
  assert.ok((after.coachAlerts ?? []).some((a) => a.kind === 'limitation_flagged'));
});
