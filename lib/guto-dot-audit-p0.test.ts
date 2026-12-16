import test from 'node:test';
import { isolateTestDataDir } from './guto-test-data-dir';
const TEST_DATA_DIR = isolateTestDataDir('guto-dot-audit-p0-');
import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import {
  advanceStateToDate,
  calculateEvolutionStage,
  completeActivationPacto,
  evaluateDailyMissionPenaltyEligibility,
  evaluatePhysicalReadinessStatus,
  updateCalibrationProfileAndReevaluate,
} from './guto-engine';
import { executeGutoCapability } from './guto-capabilities';
import { buildWorkoutSessionForDate } from './guto-plans';
import { runServerProactiveSweep } from './guto-scheduler';
import { createCleanOnboardingState, shiftIsoDate } from './guto-seed';
import { serverFileGutoRepository, type GutoRepository } from './guto-storage';
import {
  createStudioStudent,
  detachStudentToIndividual,
  getCoachStudentView,
  publishCollaborationDraft,
  redeemInviteCode,
  rejectCollaborationDraft,
  resolveEffectiveOrganizationId,
  updateStudentOfficialWeeklyPlanByCoach,
} from './guto-studio';
import { findLocalUserByEmail } from './guto-auth';
import { rankArenaRows } from './guto-time-and-bond';
import type { GutoState, WeeklyTrainingPlan } from './guto-types';

function createInMemoryRepo(initial: Record<string, GutoState>): GutoRepository {
  const store = new Map<string, GutoState>();
  for (const [k, v] of Object.entries(initial)) {
    store.set(k, structuredClone(v));
  }
  return {
    async load(userId: string) {
      const found = store.get(userId);
      return found ? structuredClone(found) : null;
    },
    async save(userId: string, state: GutoState) {
      const copy = structuredClone(state);
      store.set(userId, copy);
      return structuredClone(copy);
    },
    async saveWithRevisionCheck(userId: string, nextState: GutoState, expectedRevision?: number) {
      const current = store.get(userId);
      if (current && typeof expectedRevision === 'number' && expectedRevision !== current.revision) {
        const err = new Error('RevisionConflictError');
        err.name = 'RevisionConflictError';
        throw err;
      }
      const committed: GutoState = {
        ...structuredClone(nextState),
        revision: (current?.revision ?? 0) + 1,
      };
      store.set(userId, committed);
      return structuredClone(committed);
    },
    async listAllUserIds() {
      return [...store.keys()];
    },
    async migrateLegacySingleFileIfPresent() {
      return {
        legacyFileFound: false,
        legacyFilePreserved: false,
        migratedUserIds: [],
        skippedUserIds: [],
        invalidUserIds: [],
      };
    },
    async migrateLocalSqliteToPostgres() {
      return {
        postgresConfigured: false,
        sqlitePreserved: true,
        migratedUserIds: [],
        skippedUserIds: [],
        failedUserIds: [],
      };
    },
  };
}

function buildDuoWithPendingOrConfirmedSafety(params: {
  userId: string;
  userName: string;
  dateIso: string;
  physical: 'pending_confirmation' | 'confirmed';
  food: 'pending_confirmation' | 'confirmed';
}): GutoState {
  const clean = createCleanOnboardingState({
    dateIso: params.dateIso,
    userId: params.userId,
    language: 'pt-BR',
  });

  const exercise = {
    id: `ex-supino-${params.userId}`,
    kbId: 'supino-halteres-neutro',
    catalogId: 'supino-halteres-neutro',
    name: 'Supino reto com halteres',
    muscleGroup: 'peito',
    movementPattern: 'horizontal_push' as const,
    equipment: 'halteres' as const,
    repRangeLow: 8,
    repRangeHigh: 12,
    restSeconds: 75,
    sets: [
      { id: 's1', reps: 10, weightKg: 28, completed: false },
      { id: 's2', reps: 10, weightKg: 28, completed: false },
      { id: 's3', reps: 10, weightKg: 28, completed: false },
    ],
  };

  // Every day has a workout planned so 2026-12-08, 09, 10 all have planned WORKOUT missions
  const weeklyPlan: WeeklyTrainingPlan = {
    updatedAt: `${params.dateIso}T08:00:00.000Z`,
    prescribedBy: 'coach',
    modality: 'professional',
    coachId: 'coach-marco-rossi',
    coachName: 'Coach Marco Rossi',
    lockedByProfessional: true,
    allowSessionAdaptation: false,
    sourceLabel: 'Plano Oficial Coach Marco',
    days: ([0, 1, 2, 3, 4, 5, 6] as const).map((dow) => ({
      dayOfWeek: dow,
      isRestDay: false,
      title: 'Treino A — Empurrar',
      focus: 'Peito e Ombros',
      durationMin: 30,
      scheduledTime: '19:00',
      exercises: [structuredClone(exercise)],
    })),
  };

  const builtWorkout = buildWorkoutSessionForDate(weeklyPlan, params.dateIso, 'hipertrofia');
  const workout =
    params.physical === 'confirmed'
      ? builtWorkout
      : {
          ...builtWorkout,
          status: 'pendente' as const,
          exercises: [],
          activeExerciseId: undefined,
          adaptationReason:
            'Aguardando confirmação de condições físicas no chat antes de liberar o treino.',
        };

  return completeActivationPacto(
    {
      ...clean,
      timezone: 'Europe/Rome',
      duoName: `GUTO & ${params.userName}`,
      safetyReadiness: { physical: params.physical, food: params.food },
      settings: {
        ...clean.settings,
        userName: params.userName,
        objective: 'hipertrofia',
      },
      weeklyPlan,
      workout,
    },
    `Oi ${params.userName}!`,
  );
}

test('P0.1a: Scheduler não penaliza (-20 XP) nem marca FAILED quando segurança física está pendente (virada 08 -> 09 -> 10/12)', async () => {
  const userId = 'p01-pending-phys';
  const initial = buildDuoWithPendingOrConfirmedSafety({
    userId,
    userName: 'Elio Simulado',
    dateIso: '2026-12-08',
    physical: 'pending_confirmation',
    food: 'pending_confirmation',
  });
  assert.equal(initial.xpTotal, 100);

  const repo = createInMemoryRepo({ [userId]: initial });

  // Virada 08 -> 09/12 via scheduler
  await runServerProactiveSweep({
    now: new Date('2026-12-09T12:00:00Z'),
    enforceQuietHours: false,
    fetchWeather: false,
    runCognitiveConsolidation: false,
    repository: repo,
    modelRunner: null,
    userIds: [userId],
  });

  const day9 = await repo.load(userId);
  assert.ok(day9);
  assert.equal(day9.activeDate, '2026-12-09');
  assert.equal(day9.xpTotal, 100, 'Não pode descontar 20 XP na virada 08->09 com segurança pendente');
  assert.equal(day9.workout.exercises.length, 0, 'Virada de dia não pode vazar treino executável antes da confirmação física');
  assert.equal(day9.dailyMissions?.find((m) => m.operationalDay === '2026-12-08')?.status, 'PROTECTED');
  assert.equal(day9.xpEventKeys.includes('daily_mission_miss:2026-12-08'), false);
  assert.equal(day9.coachAlerts.some((a) => a.kind === 'missed_session'), false);

  // Virada 09 -> 10/12 via scheduler (cenário exato reportado pelo Dot)
  await runServerProactiveSweep({
    now: new Date('2026-12-10T12:00:00Z'),
    enforceQuietHours: false,
    fetchWeather: false,
    runCognitiveConsolidation: false,
    repository: repo,
    modelRunner: null,
    userIds: [userId],
  });

  const day10 = await repo.load(userId);
  assert.ok(day10);
  assert.equal(day10.activeDate, '2026-12-10');
  assert.equal(day10.xpTotal, 100, 'Não pode descontar 20 XP na virada 09->10 com segurança pendente');
  assert.equal(day10.workout.exercises.length, 0);
  assert.equal(day10.dailyMissions?.find((m) => m.operationalDay === '2026-12-09')?.status, 'PROTECTED');
  assert.equal(day10.xpEventKeys.includes('daily_mission_miss:2026-12-09'), false);
  assert.equal(day10.coachAlerts.some((a) => a.kind === 'missed_session'), false);

  // Projeções (Avatar e Arena) coerentes com 100 XP preservados
  assert.equal(calculateEvolutionStage(day10.xpTotal).id, 'baby');
  const arena = rankArenaRows(
    [
      {
        userId,
        displayName: day10.duoName!,
        teamId: 'org-test',
        teamName: 'Teste',
        totalXp: day10.xpTotal,
        periodXp: 0,
        streak: 0,
        completedMissions: 0,
        firstMissionCompletedAt: null,
        lastMissionCompletedAt: null,
        bondState: day10.relationshipLifecycle?.state ?? 'ACTIVE',
      },
    ],
    'total',
  );
  assert.equal(arena[0].xp, 100);
});

test('P0.1b: Mudança de disponibilidade durante o dia (bloqueado->liberado penaliza; disponível->pausado por dor protege; dieta suspensa protege; sem penalização duplicada)', () => {
  // 1) Bloqueado de manhã -> confirmado à tarde (disponível) -> não realiza -> penaliza -20 XP na virada
  const startBlocked = buildDuoWithPendingOrConfirmedSafety({
    userId: 'p01-unlock-midday',
    userName: 'Liberada Tarde',
    dateIso: '2026-12-09',
    physical: 'pending_confirmation',
    food: 'confirmed',
  });
  const unlockedMidday = updateCalibrationProfileAndReevaluate(
    startBlocked,
    { confirmPhysicalReadiness: true },
    'chat',
  );
  assert.equal(evaluatePhysicalReadinessStatus(unlockedMidday).ready, true);
  assert.equal(evaluateDailyMissionPenaltyEligibility(unlockedMidday, '2026-12-09').eligible, true);

  const afterRolloverPenalized = advanceStateToDate(unlockedMidday, '2026-12-10');
  assert.equal(afterRolloverPenalized.xpTotal, 80, 'Missão liberada e não realizada continua sujeita a -20 XP');
  assert.equal(
    afterRolloverPenalized.dailyMissions?.find((m) => m.operationalDay === '2026-12-09')?.status,
    'FAILED',
  );
  assert.equal(afterRolloverPenalized.xpEventKeys.includes('daily_mission_miss:2026-12-09'), true);

  // Reenvio / repetição da mesma data não gera penalização duplicada
  const repeatSameDate = advanceStateToDate(afterRolloverPenalized, '2026-12-10');
  assert.equal(repeatSameDate.xpTotal, 80);

  // 2) Disponível de manhã -> dor incompatível à tarde (paused_for_safety) -> sem penalização na virada
  const startAvailable = buildDuoWithPendingOrConfirmedSafety({
    userId: 'p01-pain-midday',
    userName: 'Pausada Dor',
    dateIso: '2026-12-09',
    physical: 'confirmed',
    food: 'confirmed',
  });
  const withPain = executeGutoCapability(startAvailable, 'record_operational_fact', {
    factType: 'PHYSICAL_CONSTRAINT',
    canonicalKey: 'ombro_direito',
    summary: 'Dor no ombro direito ao empurrar',
  }).nextState;
  assert.equal(evaluatePhysicalReadinessStatus(withPain).status, 'paused_for_safety');
  assert.equal(evaluateDailyMissionPenaltyEligibility(withPain, '2026-12-09').eligible, false);

  const afterPainRollover = advanceStateToDate(withPain, '2026-12-10');
  assert.equal(afterPainRollover.xpTotal, 100, 'Treino pausado por segurança não pode perder 20 XP');
  assert.equal(
    afterPainRollover.dailyMissions?.find((m) => m.operationalDay === '2026-12-09')?.status,
    'PROTECTED',
  );
  assert.equal(afterPainRollover.coachAlerts.some((a) => a.kind === 'missed_session'), false);

  // 3) Missão DIET com segurança alimentar suspensa -> não elegível para penalização
  const dietMissionState: GutoState = {
    ...startAvailable,
    safetyReadiness: { physical: 'confirmed', food: 'pending_confirmation' },
    dailyMissions: [
      {
        operationalDay: '2026-12-09',
        type: 'DIET',
        status: 'OPEN',
        validationMode: 'SELF_REPORT',
      },
    ],
  };
  const dietElig = evaluateDailyMissionPenaltyEligibility(dietMissionState, '2026-12-09');
  assert.equal(dietElig.eligible, false);
  assert.equal(dietElig.blockedBySafetyOrConfirmation, true);
  assert.equal(dietElig.reason, 'food_readiness_pending');
});

test('P0.2: Coach revisa recomendação pontual de carga (aprovar, editar com limites seguros, recusar sem apagar feedback nem reaplicar, e retrocompatibilidade 59e7745)', async () => {
  const uniqueEmail = `p02-audit-${Date.now()}@example.com`;
  const created = await createStudioStudent({
    organizationId: 'org-movimento-milano',
    coachId: 'coach-marco-rossi',
    name: 'Sofia P02',
    email: uniqueEmail,
    language: 'pt-BR',
    activeDate: '2026-06-01',
  });
  const userId = created.student.userId;

  const cleanup = async () => {
    // Limpa apenas a Dupla sintética criada neste teste (sem tocar em Elio, Rita, pg-dot ou test-env)
    const studioFile = path.join(TEST_DATA_DIR, 'studio-store.json');
    try {
      const raw = await fs.readFile(studioFile, 'utf8');
      const parsed = JSON.parse(raw) as { students?: Array<{ userId: string }> };
      if (Array.isArray(parsed.students)) {
        parsed.students = parsed.students.filter((s) => s.userId !== userId);
        await fs.writeFile(studioFile, JSON.stringify(parsed, null, 2), 'utf8');
      }
    } catch {
      // ignore
    }
    await fs.rm(path.join(TEST_DATA_DIR, 'duplas', userId), {
      recursive: true,
      force: true,
    });
  };

  try {
    const mondayExercise = {
      id: `ex-supino-${userId}`,
      kbId: 'supino-halteres-neutro',
      catalogId: 'supino-halteres-neutro',
      name: 'Supino reto com halteres',
      muscleGroup: 'peito',
      movementPattern: 'horizontal_push' as const,
      equipment: 'halteres' as const,
      repRangeLow: 8,
      repRangeHigh: 12,
      restSeconds: 75,
      sets: [
        { id: 's1', reps: 10, weightKg: 28, completed: false },
        { id: 's2', reps: 10, weightKg: 28, completed: false },
        { id: 's3', reps: 10, weightKg: 28, completed: false },
      ],
    };

    const days = ([0, 1, 2, 3, 4, 5, 6] as const).map((dow) =>
      dow === 1
        ? {
            dayOfWeek: 1 as const,
            isRestDay: false,
            title: 'Treino A — Empurrar',
            focus: 'Peito',
            durationMin: 25,
            scheduledTime: '19:00',
            exercises: [structuredClone(mondayExercise)],
          }
        : {
            dayOfWeek: dow,
            isRestDay: true,
            title: 'Descanso',
            focus: 'Recuperação',
            durationMin: 0,
            scheduledTime: '19:00',
            exercises: [],
          },
    );

    // Coach publica ficha protegida e trava adaptações de sessão
    await updateStudentOfficialWeeklyPlanByCoach({
      userId,
      coachName: 'Coach Marco Rossi',
      planName: 'Ficha Oficial Marco',
      days,
      actor: {
        actorId: 'coach-marco-rossi',
        actorName: 'Coach Marco Rossi',
        role: 'coach',
        canPrescribeWorkout: true,
      },
    });

    const loaded0 = (await serverFileGutoRepository.load(userId))!;
    const readyLocked = completeActivationPacto(
      {
        ...loaded0,
        safetyReadiness: { physical: 'confirmed', food: 'confirmed' },
        weeklyPlan: {
          ...loaded0.weeklyPlan,
          allowSessionAdaptation: false,
        },
        workout: buildWorkoutSessionForDate(loaded0.weeklyPlan, '2026-06-01', 'hipertrofia'),
      },
      'Oi Sofia!',
    );

    // Feedback fácil 3x12 com 28kg -> recomendação 30kg -> virada para segunda seguinte (2026-06-08)
    const prog = executeGutoCapability(readyLocked, 'evaluate_exercise_progression', {
      exerciseName: 'Supino reto com halteres',
      repRangeLow: 8,
      repRangeHigh: 12,
      difficulty: 'FACIL',
      pain: false,
      isLowerBody: false,
      sets: [
        { loadKg: 28, reps: 12, techniqueType: 'STRAIGHT_SET', completed: true },
        { loadKg: 28, reps: 12, techniqueType: 'STRAIGHT_SET', completed: true },
        { loadKg: 28, reps: 12, techniqueType: 'STRAIGHT_SET', completed: true },
      ],
    });
    const nextMondayState = advanceStateToDate(prog.nextState, shiftIsoDate('2026-06-01', 7));
    await serverFileGutoRepository.save(userId, nextMondayState);

    const viewBefore = (await getCoachStudentView(userId))!;
    const punctualDraft = viewBefore.collaborationDrafts.find(
      (d) => d.status === 'pending_review' && d.kind === 'load_progression',
    );
    assert.ok(punctualDraft, 'Recomendação pontual de carga deve existir em collaborationDrafts');
    assert.equal(punctualDraft.loadAdjustments?.[0]?.previousLoadKg, 28);
    assert.equal(punctualDraft.loadAdjustments?.[0]?.recommendedLoadKg, 30);

    // 1) RBAC: Admin sem competência de treino não pode publicar recomendação pontual
    const adminBlocked = await publishCollaborationDraft({
      userId,
      draftId: punctualDraft.id,
      reviewerId: 'admin-1',
      reviewerName: 'Admin',
      actor: { actorId: 'admin-1', actorName: 'Admin', role: 'admin', canPrescribeWorkout: false },
    });
    assert.equal(adminBlocked.ok, false);
    assert.equal(adminBlocked.status, 403);

    // 2) Edição fora de limite seguro (999 kg) é rejeitada com 400
    const unsafeEdit = await publishCollaborationDraft({
      userId,
      draftId: punctualDraft.id,
      reviewerId: 'coach-marco-rossi',
      reviewerName: 'Coach Marco Rossi',
      editedLoadAdjustments: [
        { exerciseKey: punctualDraft.loadAdjustments![0].exerciseKey, approvedLoadKg: 999 },
      ],
    });
    assert.equal(unsafeEdit.ok, false);
    assert.equal(unsafeEdit.status, 400);

    // 3) Coach edita dentro dos limites seguros (30 -> 29.5 kg) e aprova explicitamente como progressão semanal permanente
    const editedApprove = await publishCollaborationDraft({
      userId,
      draftId: punctualDraft.id,
      reviewerId: 'coach-marco-rossi',
      reviewerName: 'Coach Marco Rossi',
      approvedScope: 'all_occurrences',
      editedLoadAdjustments: [
        { exerciseKey: punctualDraft.loadAdjustments![0].exerciseKey, approvedLoadKg: 29.5 },
      ],
      reviewNote: 'Subir gradualmente para 29.5 kg',
    });
    assert.equal(editedApprove.ok, true);

    // Verifica alteração efetivamente entregue ao aluno (reload do repositório)
    const reloadedApproved = (await serverFileGutoRepository.load(userId))!;
    assert.equal(
      reloadedApproved.weeklyPlan.days.find((d) => d.dayOfWeek === 1)?.exercises[0].sets[0].weightKg,
      29.5,
    );
    assert.equal(reloadedApproved.workout.exercises[0].sets[0].weightKg, 29.5);
    assert.equal(reloadedApproved.weeklyPlan.prescribedBy, 'coach');
    assert.equal(reloadedApproved.weeklyPlan.coachName, 'Coach Marco Rossi');
    assert.equal(reloadedApproved.weeklyPlan.lockedByProfessional, true);
    assert.equal(
      reloadedApproved.collaborationDrafts?.find((d) => d.id === punctualDraft.id)?.status,
      'published',
    );
    assert.ok(
      reloadedApproved.coachAlerts
        .filter((a) => a.kind === 'progression_review')
        .every((a) => a.acknowledgedByCoach === true),
    );

    // Reenvio da mesma aprovação retorna 409 sem duplicação
    const dupPublish = await publishCollaborationDraft({
      userId,
      draftId: punctualDraft.id,
      reviewerId: 'coach-marco-rossi',
      reviewerName: 'Coach Marco Rossi',
    });
    assert.equal(dupPublish.ok, false);
    assert.equal(dupPublish.status, 409);

    // 4) Novo feedback (29.5 -> 32 kg) + RECUSA pelo Coach:
    //    preserva feedback na história da Dupla e impede reaplicação automática posterior!
    const prog2 = executeGutoCapability(reloadedApproved, 'evaluate_exercise_progression', {
      exerciseName: 'Supino reto com halteres',
      repRangeLow: 8,
      repRangeHigh: 12,
      difficulty: 'FACIL',
      pain: false,
      isLowerBody: false,
      sets: [
        { loadKg: 29.5, reps: 12, techniqueType: 'STRAIGHT_SET', completed: true },
        { loadKg: 29.5, reps: 12, techniqueType: 'STRAIGHT_SET', completed: true },
        { loadKg: 29.5, reps: 12, techniqueType: 'STRAIGHT_SET', completed: true },
      ],
    });
    const nextMonday2 = advanceStateToDate(prog2.nextState, shiftIsoDate('2026-06-08', 7));
    await serverFileGutoRepository.save(userId, nextMonday2);

    const draft2 = nextMonday2.collaborationDrafts?.find((d) => d.status === 'pending_review');
    assert.ok(draft2);

    const rejected = await rejectCollaborationDraft({
      userId,
      draftId: draft2.id,
      reviewerId: 'coach-marco-rossi',
      reviewerName: 'Coach Marco Rossi',
      reviewNote: 'Manter 29.5 kg por mais uma semana para consolidar técnica.',
    });
    assert.equal(rejected.ok, true);

    const afterReject = (await serverFileGutoRepository.load(userId))!;
    assert.equal(afterReject.exerciseFeedbackHistory?.length, 2, 'Feedback original da Dupla deve ser preservado');
    assert.equal(
      afterReject.collaborationDrafts?.find((d) => d.id === draft2.id)?.status,
      'rejected',
    );
    assert.equal(afterReject.workout.exercises[0].sets[0].weightKg, 29.5);

    // Mesmo se o Coach liberar adaptações depois, a recomendação JÁ RECUSADA não pode ser auto-aplicada!
    const unlockedAfterReject: GutoState = {
      ...afterReject,
      weeklyPlan: { ...afterReject.weeklyPlan, allowSessionAdaptation: true },
    };
    const nextMonday3 = advanceStateToDate(unlockedAfterReject, shiftIsoDate('2026-06-15', 7));
    assert.equal(
      nextMonday3.workout.exercises[0].sets[0].weightKg,
      29.5,
      'Recomendação recusada pelo Coach jamais pode ser reaplicada automaticamente depois',
    );

    // 5) Retrocompatibilidade: rascunho legado criado pelo commit 59e7745 (sem loadAdjustments, só rationale)
    const legacyState = (await serverFileGutoRepository.load(userId))!;
    const legacyDraftId = 'cdraft-legacy-59e7745';
    const learnedKey = Object.keys(legacyState.learnedLoadsByExercise ?? {})[0];
    await serverFileGutoRepository.save(userId, {
      ...legacyState,
      learnedLoadsByExercise: {
        ...legacyState.learnedLoadsByExercise,
        [learnedKey]: {
          ...legacyState.learnedLoadsByExercise![learnedKey],
          nextLoadKg: 31,
          reviewStatus: undefined,
        },
      },
      collaborationDrafts: [
        {
          id: legacyDraftId,
          domain: 'workout',
          status: 'pending_review',
          proposedBy: 'guto',
          proposedAt: new Date().toISOString(),
          rationale:
            'Sugestão de ajuste de carga para revisão do Coach (2026-06-22): Supino reto com halteres: 29.5kg → 31kg (PROGRESS · DOUBLE_PROGRESSION_UPPER).',
        },
        ...(legacyState.collaborationDrafts ?? []),
      ],
    });
    const legacyPublished = await publishCollaborationDraft({
      userId,
      draftId: legacyDraftId,
      reviewerId: 'coach-marco-rossi',
      reviewerName: 'Coach Marco Rossi',
    });
    assert.equal(legacyPublished.ok, true, 'Rascunho legado sem loadAdjustments deve publicar sem erro');
    const afterLegacyPublish = (await serverFileGutoRepository.load(userId))!;
    // Como a data-alvo do rascunho legado é 2026-06-22 (escopo pontual), 2026-06-15 permanece em 29.5 kg
    assert.equal(afterLegacyPublish.workout.exercises[0].sets[0].weightKg, 29.5);
    // E ao chegar na sessão autorizada de 2026-06-22, o aluno recebe 31 kg sem vazar para a ficha semanal!
    const onLegacyTargetDate = advanceStateToDate(afterLegacyPublish, '2026-06-22');
    assert.equal(onLegacyTargetDate.workout.exercises[0].sets[0].weightKg, 31);
  } finally {
    await cleanup();
  }
});

test('P1: leaving the gym reconciles auth, directory and Duo link; Arena uses the official link', async () => {
  const uniqueEmail = `arena-detach-${Date.now()}@example.com`;
  const created = await createStudioStudent({
    organizationId: 'org-movimento-milano',
    coachId: 'coach-marco-rossi',
    name: 'Sofia Arena Detach',
    email: uniqueEmail,
    language: 'pt-BR',
    activeDate: '2026-06-01',
  });
  const userId = created.student.userId;
  try {
    const redeemed = await redeemInviteCode({
      inviteCode: created.student.inviteCode,
      email: uniqueEmail,
      password: 'ArenaDetach2026!',
      language: 'pt-BR',
      activeDate: '2026-06-01',
    });
    assert.equal(redeemed.ok, true, redeemed.ok ? '' : redeemed.error);
    const before = await findLocalUserByEmail(uniqueEmail);
    assert.equal(before?.orgId, 'org-movimento-milano');

    const detached = await detachStudentToIndividual({ userId });
    assert.equal(detached.ok, true, detached.ok ? '' : detached.error);

    // Same Duo preserved; official link migrated everywhere it is read.
    assert.equal(detached.ok && detached.state.access.tenantId, 'org-guto-individual');
    const after = await findLocalUserByEmail(uniqueEmail);
    assert.equal(after?.orgId, 'org-guto-individual');

    // Arena authority: directory/state (official, migrated) outrank the stale session claim.
    assert.equal(
      resolveEffectiveOrganizationId({
        sessionOrgId: 'org-movimento-milano',
        directoryOrgId: 'org-guto-individual',
        stateTenantId: 'org-guto-individual',
      }),
      'org-guto-individual',
    );
    assert.equal(
      resolveEffectiveOrganizationId({ sessionOrgId: 'org-movimento-milano', directoryOrgId: null, stateTenantId: null }),
      'org-movimento-milano',
    );
  } finally {
    const studioFile = path.join(TEST_DATA_DIR, 'studio-store.json');
    try {
      const raw = await fs.readFile(studioFile, 'utf8');
      const parsed = JSON.parse(raw) as { students?: Array<{ userId: string }> };
      if (Array.isArray(parsed.students)) {
        parsed.students = parsed.students.filter((s) => s.userId !== userId);
        await fs.writeFile(studioFile, JSON.stringify(parsed, null, 2), 'utf8');
      }
    } catch { /* ignore */ }
    await fs.rm(path.join(TEST_DATA_DIR, 'duplas', userId), { recursive: true, force: true }).catch(() => undefined);
  }
});

test('P1: Studio coach view projects physical eligibility distinctly from execution status', async () => {
  const uniqueEmail = `studio-physical-${Date.now()}@example.com`;
  const created = await createStudioStudent({
    organizationId: 'org-movimento-milano',
    coachId: 'coach-marco-rossi',
    name: 'Sofia Physical',
    email: uniqueEmail,
    language: 'pt-BR',
    activeDate: '2026-06-01',
  });
  const userId = created.student.userId;
  try {
    const loaded = (await serverFileGutoRepository.load(userId))!;
    const shoulderPain = {
      ...loaded,
      safetyReadiness: { physical: 'pending_confirmation' as const, food: 'confirmed' as const },
      operationalFacts: [
        ...(loaded.operationalFacts ?? []),
        {
          id: 'fact-shoulder-test', factType: 'PHYSICAL_CONSTRAINT' as const, canonicalKey: 'ombro',
          summary: 'Dor no ombro direito ao empurrar', scope: 'profile' as const,
          source: 'user_declared' as const, createdAt: '2026-06-01T10:00:00.000Z', updatedAt: '2026-06-01T10:00:00.000Z',
          active: true,
        },
      ],
      workout: {
        ...loaded.workout,
        status: 'pendente' as const,
        exercises: [{
          id: 'ex-supino-test', kbId: 'supino-reto-barra', catalogId: 'supino_reto',
          name: 'Supino reto com barra', muscleGroup: 'Peitoral', movementPattern: 'horizontal_push',
          equipment: 'barra', restSeconds: 120,
          sets: [{ id: 'set-sup-test', reps: 10, weightKg: 24, completed: false }],
        }],
      },
    };
    await serverFileGutoRepository.save(userId, shoulderPain as GutoState);

    const pendingView = (await getCoachStudentView(userId))!;
    assert.equal(pendingView.todayWorkout.status, 'pendente');
    assert.equal(pendingView.physicalReadiness.ready, false);
    assert.equal(pendingView.physicalReadiness.status, 'pending_confirmation');

    const confirmed = {
      ...shoulderPain,
      safetyReadiness: { physical: 'confirmed' as const, food: 'confirmed' as const },
    };
    await serverFileGutoRepository.save(userId, confirmed as GutoState);
    const pausedView = (await getCoachStudentView(userId))!;
    assert.equal(pausedView.todayWorkout.status, 'pendente');
    assert.equal(pausedView.physicalReadiness.ready, false);
    assert.equal(pausedView.physicalReadiness.status, 'paused_for_safety');
    assert.ok(pausedView.physicalReadiness.unsafeExerciseNames.includes('Supino reto com barra'));
  } finally {
    const studioFile = path.join(TEST_DATA_DIR, 'studio-store.json');
    try {
      const raw = await fs.readFile(studioFile, 'utf8');
      const parsed = JSON.parse(raw) as { students?: Array<{ userId: string }> };
      if (Array.isArray(parsed.students)) {
        parsed.students = parsed.students.filter((s) => s.userId !== userId);
        await fs.writeFile(studioFile, JSON.stringify(parsed, null, 2), 'utf8');
      }
    } catch { /* ignore */ }
    await fs.rm(path.join(TEST_DATA_DIR, 'duplas', userId), { recursive: true, force: true }).catch(() => undefined);
  }
});
