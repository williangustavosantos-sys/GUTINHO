import test from 'node:test';
import { isolateTestDataDir } from './guto-test-data-dir';
const TEST_DATA_DIR = isolateTestDataDir('guto-dot-coherence-p0-');
import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import {
  advanceStateToDate,
  commitProposal,
  completeActivationPacto,
  evaluateDailyMissionPenaltyEligibility,
  evaluateDietPlanSafetyStatus,
  evaluatePhysicalReadinessStatus,
} from './guto-engine';
import { executeGutoCapability, executeGutoCapabilityAsync } from './guto-capabilities';
import {
  executeHonestTransactionalTurn,
  verifyTurnOfficialOutcome,
} from './guto-commands';
import { buildWorkoutSessionForDate } from './guto-plans';
import { createCleanOnboardingState, shiftIsoDate } from './guto-seed';
import { serverFileGutoRepository, type GutoRepository } from './guto-storage';
import {
  createStudioStudent,
  getCoachStudentView,
  publishCollaborationDraft,
  rejectCollaborationDraft,
  updateStudentOfficialWeeklyPlanByCoach,
} from './guto-studio';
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

function makeExercise(id: string, name: string, kbId: string, weightKg: number) {
  return {
    id,
    kbId,
    catalogId: kbId,
    name,
    muscleGroup: kbId.includes('remada') ? 'costas' : 'peito',
    movementPattern: kbId.includes('remada')
      ? ('horizontal_pull' as const)
      : ('horizontal_push' as const),
    equipment: 'halteres' as const,
    repRangeLow: 8,
    repRangeHigh: 12,
    restSeconds: 75,
    sets: [
      { id: `${id}-s1`, reps: 10, weightKg, completed: false },
      { id: `${id}-s2`, reps: 10, weightKg, completed: false },
      { id: `${id}-s3`, reps: 10, weightKg, completed: false },
    ],
  };
}

function buildMatrixDuo(params: {
  userId: string;
  userName: string;
  dateIso: string;
  language?: 'pt-BR' | 'it-IT' | 'en-US';
  physical: 'pending_confirmation' | 'confirmed';
  food: 'pending_confirmation' | 'confirmed';
  trainingDays: number[];
  durationMin?: number;
}): GutoState {
  const clean = createCleanOnboardingState({
    dateIso: params.dateIso,
    userId: params.userId,
    language: params.language ?? 'pt-BR',
  });
  const dur = params.durationMin ?? 40;
  const weeklyPlan: WeeklyTrainingPlan = {
    updatedAt: `${params.dateIso}T08:00:00.000Z`,
    prescribedBy: 'coach',
    modality: 'professional',
    coachId: 'coach-marco-rossi',
    coachName: 'Coach Marco Rossi',
    lockedByProfessional: true,
    allowSessionAdaptation: false,
    sourceLabel: 'Plano Oficial Coach Marco',
    days: ([0, 1, 2, 3, 4, 5, 6] as const).map((dow) =>
      params.trainingDays.includes(dow)
        ? {
            dayOfWeek: dow,
            isRestDay: false,
            title: dow === 5 ? 'Treino Sexta — Superior' : 'Treino A — Empurrar',
            focus: 'Peito e Costas',
            durationMin: dur,
            scheduledTime: '19:00',
            exercises: [
              makeExercise(`ex-supino-d${dow}`, 'Supino reto com halteres', 'supino-halteres-neutro', 28),
              makeExercise(`ex-remada-d${dow}`, 'Remada curvada com halteres', 'remada-unilateral-halter', 36),
            ],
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
    ),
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
          adaptationReason: 'Aguardando confirmação física.',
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

test('P0.1: Matriz de elegibilidade de penalização por tipo de missão (WORKOUT, HYDRATION, DIET) x disponibilidade efetiva', () => {
  // 2026-12-09 é quarta-feira (dayOfWeek = 3). Treinos apenas Seg (1) e Sex (5) => quarta é HYDRATION!
  const restDayPendingPhysical = buildMatrixDuo({
    userId: 'p01-hydration-phys-pending',
    userName: 'Hydration PendingPhys',
    dateIso: '2026-12-09',
    physical: 'pending_confirmation',
    food: 'pending_confirmation',
    trainingDays: [1, 5],
  });

  // 1) HYDRATION disponível com segurança física pendente -> DEVE ser elegível para -20 XP!
  const hydElig = evaluateDailyMissionPenaltyEligibility(restDayPendingPhysical, '2026-12-09');
  assert.equal(hydElig.mission.type, 'HYDRATION');
  assert.equal(
    hydElig.eligible,
    true,
    'Segurança física pendente NÃO pode proteger automaticamente uma missão de HYDRATION disponível',
  );
  assert.equal(hydElig.blockedBySafetyOrConfirmation, false);

  const afterHydRollover = advanceStateToDate(restDayPendingPhysical, '2026-12-10');
  assert.equal(afterHydRollover.xpTotal, 80, 'Falta em missão HYDRATION disponível deve descontar 20 XP');
  assert.equal(
    afterHydRollover.dailyMissions?.find((m) => m.operationalDay === '2026-12-09')?.status,
    'FAILED',
  );

  // 2) WORKOUT bloqueado por confirmação física pendente -> NÃO penaliza (0 XP, PROTECTED)
  const workoutDayPendingPhysical = buildMatrixDuo({
    userId: 'p01-workout-phys-pending',
    userName: 'Workout PendingPhys',
    dateIso: '2026-12-09',
    physical: 'pending_confirmation',
    food: 'confirmed',
    trainingDays: [3],
  });
  const wkPendingElig = evaluateDailyMissionPenaltyEligibility(workoutDayPendingPhysical, '2026-12-09');
  assert.equal(wkPendingElig.mission.type, 'WORKOUT');
  assert.equal(wkPendingElig.eligible, false);
  assert.equal(wkPendingElig.blockedBySafetyOrConfirmation, true);
  assert.equal(advanceStateToDate(workoutDayPendingPhysical, '2026-12-10').xpTotal, 100);

  // 3) WORKOUT disponível com restrição alimentar / dieta suspensa -> DEVE ser elegível para -20 XP!
  const workoutAvailableDietSuspended = buildMatrixDuo({
    userId: 'p01-workout-diet-suspended',
    userName: 'Workout DietSuspended',
    dateIso: '2026-12-09',
    physical: 'confirmed',
    food: 'pending_confirmation',
    trainingDays: [3],
  });
  assert.equal(evaluateDietPlanSafetyStatus(workoutAvailableDietSuspended).suspended, true);
  const wkDietElig = evaluateDailyMissionPenaltyEligibility(workoutAvailableDietSuspended, '2026-12-09');
  assert.equal(wkDietElig.mission.type, 'WORKOUT');
  assert.equal(
    wkDietElig.eligible,
    true,
    'Restrição alimentar pendente NÃO pode proteger automaticamente uma missão de WORKOUT disponível',
  );
  assert.equal(advanceStateToDate(workoutAvailableDietSuspended, '2026-12-10').xpTotal, 80);

  // 4) DIET disponível com segurança física pendente -> DEVE ser elegível para -20 XP!
  const dietAvailablePhysPending: GutoState = {
    ...restDayPendingPhysical,
    safetyReadiness: { physical: 'pending_confirmation', food: 'confirmed' },
    dietPlan: {
      ...restDayPendingPhysical.dietPlan,
      safetyBlocked: false,
      safetyConflictReason: undefined,
    },
    dailyMissions: [
      {
        operationalDay: '2026-12-09',
        type: 'DIET',
        status: 'OPEN',
        validationMode: 'SELF_REPORT',
      },
    ],
  };
  const dietAvailElig = evaluateDailyMissionPenaltyEligibility(dietAvailablePhysPending, '2026-12-09');
  assert.equal(dietAvailElig.mission.type, 'DIET');
  assert.equal(
    dietAvailElig.eligible,
    true,
    'Segurança física pendente NÃO pode proteger automaticamente uma missão de DIET disponível',
  );

  // 5) DIET suspensa por segurança alimentar -> protegida (0 XP)
  const dietSuspendedState: GutoState = {
    ...restDayPendingPhysical,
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
  const dietSuspElig = evaluateDailyMissionPenaltyEligibility(dietSuspendedState, '2026-12-09');
  assert.equal(dietSuspElig.eligible, false);
  assert.equal(dietSuspElig.blockedBySafetyOrConfirmation, true);
});

test('P0.2: Recomendação pontual para 14/12 afeta SOMENTE 14/12 sem alterar sexta-feira nem a ficha-base; progressão permanente exige escopo explícito', async () => {
  const uniqueEmail = `p02-scope-${Date.now()}@example.com`;
  const created = await createStudioStudent({
    organizationId: 'org-movimento-milano',
    coachId: 'coach-marco-rossi',
    name: 'Clara P02 Scope',
    email: uniqueEmail,
    language: 'pt-BR',
    activeDate: '2026-12-07', // Segunda-feira
  });
  const userId = created.student.userId;

  const cleanup = async () => {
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
    // Mesmo exercício (Supino reto com halteres, 28kg) na Segunda (1) e na Sexta (5) + Remada (36kg)
    const days = ([0, 1, 2, 3, 4, 5, 6] as const).map((dow) =>
      dow === 1 || dow === 5
        ? {
            dayOfWeek: dow,
            isRestDay: false,
            title: dow === 1 ? 'Treino A — Segunda' : 'Treino B — Sexta',
            focus: 'Peito e Costas',
            durationMin: 40,
            scheduledTime: '19:00',
            exercises: [
              makeExercise(`ex-supino-${dow}`, 'Supino reto com halteres', 'supino-halteres-neutro', 28),
              makeExercise(`ex-remada-${dow}`, 'Remada curvada com halteres', 'remada-unilateral-halter', 36),
            ],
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

    await updateStudentOfficialWeeklyPlanByCoach({
      userId,
      coachName: 'Coach Marco Rossi',
      planName: 'Ficha Oficial Seg+Sex',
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
        weeklyPlan: { ...loaded0.weeklyPlan, allowSessionAdaptation: false },
        workout: buildWorkoutSessionForDate(loaded0.weeklyPlan, '2026-12-07', 'hipertrofia'),
      },
      'Oi Clara!',
    );

    // Feedback fácil na segunda 07/12 -> recomendação 30kg para segunda seguinte 14/12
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
    const mon14 = advanceStateToDate(prog.nextState, '2026-12-14');
    await serverFileGutoRepository.save(userId, mon14);

    const viewBefore = (await getCoachStudentView(userId))!;
    const draft14 = viewBefore.collaborationDrafts.find(
      (d) => d.status === 'pending_review' && d.kind === 'load_progression',
    );
    assert.ok(draft14);
    assert.equal(draft14.loadAdjustments?.[0]?.targetDate, '2026-12-14');

    // Coach aprova recomendação pontual para 14/12 (sem autorizar alteração permanente da ficha semanal)
    const approved = await publishCollaborationDraft({
      userId,
      draftId: draft14.id,
      reviewerId: 'coach-marco-rossi',
      reviewerName: 'Coach Marco Rossi',
    });
    assert.equal(approved.ok, true);

    const afterMon14 = (await serverFileGutoRepository.load(userId))!;
    // Sessão de 14/12 entregue ao aluno recebe 30 kg no Supino, mantendo Remada em 36 kg
    assert.equal(afterMon14.workout.exercises[0].sets[0].weightKg, 30);
    assert.equal(afterMon14.workout.exercises[1].sets[0].weightKg, 36);
    // Ficha semanal base (tanto segunda quanto sexta!) permanece 100% PRESERVADA em 28 kg!
    assert.equal(
      afterMon14.weeklyPlan.days.find((d) => d.dayOfWeek === 1)?.exercises[0].sets[0].weightKg,
      28,
      'Autorização pontual para 14/12 NÃO pode alterar a ficha-base de segunda-feira',
    );
    assert.equal(
      afterMon14.weeklyPlan.days.find((d) => d.dayOfWeek === 5)?.exercises[0].sets[0].weightKg,
      28,
      'Autorização pontual para 14/12 NÃO pode alterar a sessão de sexta-feira',
    );

    // Avançando para sexta-feira 18/12: sessão de sexta continua em 28 kg (sem vazamento!)
    const fri18 = advanceStateToDate(afterMon14, '2026-12-18');
    assert.equal(
      fri18.workout.exercises[0].sets[0].weightKg,
      28,
      'Sessão de sexta 18/12 deve permanecer em 28 kg quando apenas 14/12 foi autorizado',
    );
  } finally {
    await cleanup();
  }
});

test('P0.3: Invalidação automática de card "sem alergias" contradito por declaração de alergia e bloqueio de aceite de card obsoleto', async () => {
  const base = buildMatrixDuo({
    userId: 'p03-elio-sim',
    userName: 'Elio Sim',
    dateIso: '2026-12-09',
    language: 'it-IT',
    physical: 'confirmed',
    food: 'pending_confirmation',
    trainingDays: [1, 3, 5],
  });

  // 1) Suponha que um card de "sem alergias" foi criado antes da declaração de alergia
  const cardCreated = executeGutoCapability(base, 'propose_safety_readiness_confirmation', {
    domain: 'food',
    declarationKind: 'no_restrictions',
    eatsEverything: true,
    summary: 'Conferma assenza di allergie alimentari',
  });
  assert.equal(cardCreated.result.ok, true);
  const staleCardId = cardCreated.result.proposalCreated!.id;
  assert.equal(
    cardCreated.nextState.proposals.find((p) => p.id === staleCardId)?.status,
    'pending',
  );

  // 2) Usuário recusa / declara alergia a avelã (via record_operational_fact)
  const afterAllergy = await executeGutoCapabilityAsync(
    cardCreated.nextState,
    'record_operational_fact',
    {
      factType: 'FOOD_CONSTRAINT',
      canonicalKey: 'nocciole',
      summary: 'Allergia alle nocciole',
    },
    { userMessage: 'No, sono allergico alle nocciole', mode: 'chat' },
  );
  assert.equal(afterAllergy.result.ok, true);

  // O card antigo de "sem alergias" DEVE ter sido invalidado automaticamente (não pode continuar pendente!)
  const oldCardAfter = afterAllergy.nextState.proposals.find((p) => p.id === staleCardId);
  assert.ok(oldCardAfter, 'Histórico do card contradito deve ser preservado');
  assert.notEqual(
    oldCardAfter.status,
    'pending',
    'Card contradito ("sem alergias") NÃO pode continuar pendente após declaração de alergia',
  );

  // 3) Tentativa concorrente/tardia de aceitar o card obsoleto (ex: aba antiga recarregada) DEVE falhar
  //    e jamais liberar a dieta ou remover a restrição protetiva!
  const staleStateWithPendingCard: GutoState = {
    ...afterAllergy.nextState,
    proposals: afterAllergy.nextState.proposals.map((p) =>
      p.id === staleCardId ? { ...p, status: 'pending' as const } : p,
    ),
  };
  const staleCommit = commitProposal(staleStateWithPendingCard, staleCardId);
  assert.equal(
    staleCommit.ok,
    false,
    'Aceite tardio/concorrente de card obsoleto "sem alergias" deve ser rejeitado quando há alergia registrada',
  );
  assert.equal(evaluateDietPlanSafetyStatus(staleCommit.nextState).suspended, true);
});

test('P0.4: Cancelar proposta pendente e substituir proposta corrigida sem deixar proposta anterior aberta', () => {
  const base = buildMatrixDuo({
    userId: 'p04-proposals',
    userName: 'Rita Sim',
    dateIso: '2026-12-09',
    language: 'pt-BR',
    physical: 'confirmed',
    food: 'confirmed',
    trainingDays: [1, 3, 5],
  });

  // Caso A (Elio): cria proposta pendente de retirada do violoncelo e cancela ANTES de confirmar
  const propCello = executeGutoCapability(base, 'propose_commitment_change', {
    mode: 'schedule',
    title: 'Retirada do violoncelo',
    date: '2026-12-10',
    startTime: '15:00',
    endTime: '16:00',
    category: 'pessoal',
  });
  const celloProposalId = propCello.result.proposalCreated!.id;
  assert.equal(propCello.nextState.commitments.length, 0);

  const cancelledCello = executeGutoCapability(propCello.nextState, 'cancel_or_reschedule_commitment', {
    commitmentIdOrTitle: 'Retirada do violoncelo',
    action: 'cancel',
    reason: 'Usuário cancelou a retirada',
  });
  assert.equal(cancelledCello.result.ok, true, 'Cancelar proposta pendente deve resolver a proposta correspondente');
  assert.equal(
    cancelledCello.nextState.proposals.find((p) => p.id === celloProposalId)?.status,
    'rejected',
    'Proposta cancelada não pode permanecer pending no banco',
  );

  // Caso B (Rita): proposta errada (treino no sábado) -> corrigida para plantão no sábado
  const wrongWorkoutProp = executeGutoCapability(base, 'propose_commitment_change', {
    mode: 'schedule',
    title: 'Treino no sábado',
    date: '2026-12-12',
    startTime: '10:00',
    endTime: '11:00',
    category: 'saude',
  });
  const wrongId = wrongWorkoutProp.result.proposalCreated!.id;

  const correctedShiftProp = executeGutoCapability(wrongWorkoutProp.nextState, 'propose_commitment_change', {
    mode: 'schedule',
    title: 'Plantão no sábado',
    date: '2026-12-12',
    startTime: '08:00',
    endTime: '20:00',
    category: 'trabalho',
    supersedesProposalId: wrongId,
  });
  assert.equal(correctedShiftProp.result.ok, true);
  assert.equal(
    correctedShiftProp.nextState.proposals.find((p) => p.id === wrongId)?.status,
    'rejected',
    'Proposta anterior corrigida (treino no sábado) deve ser encerrada e não continuar pendente',
  );
  const pendingAfterCorrection = correctedShiftProp.nextState.proposals.filter((p) => p.status === 'pending');
  assert.equal(pendingAfterCorrection.length, 1);
  assert.equal(pendingAfterCorrection[0].payload.title, 'Plantão no sábado');
});

test('P0.5: Fala vinculada à verdade operacional (não afirma agenda salva se só há proposta; não afirma 20 min se PostgreSQL tem 40 min)', async () => {
  // Caso 1 (Elio em inglês): proposta de agenda pendente (commitments vazio) mas modelo afirma que colocou no calendário
  const elioEn = buildMatrixDuo({
    userId: 'p05-elio-en',
    userName: 'Elio',
    dateIso: '2026-12-09',
    language: 'en-US',
    physical: 'confirmed',
    food: 'confirmed',
    trainingDays: [1, 3, 5],
  });
  const propExec = executeGutoCapability(elioEn, 'propose_commitment_change', {
    mode: 'schedule',
    title: 'Cello pickup',
    date: '2026-12-10',
    startTime: '15:00',
    endTime: '16:00',
    category: 'pessoal',
  });
  const verifiedCalendar = verifyTurnOfficialOutcome({
    preState: elioEn,
    postState: propExec.nextState,
    attempt: 1,
    committedRevision: 2,
    turnResult: {
      reply: "Done! I've put the cello pickup on your calendar for tomorrow at 15:00.",
      userMessage: 'Can we put the cello pickup tomorrow at 15:00?',
      nextState: propExec.nextState,
      actions: [
        {
          toolName: 'propose_commitment_change',
          humanLabel: 'Aguardando confirmação',
          summary: propExec.result.summary,
          ok: true,
          outcomeKind: 'pending_proposal',
          timestamp: new Date().toISOString(),
        },
      ],
      actionExecutions: [
        {
          toolName: 'propose_commitment_change',
          ok: true,
          outcomeKind: 'pending_proposal',
          summary: propExec.result.summary,
          data: propExec.result.data,
        },
      ],
      createdProposals: [propExec.result.proposalCreated!],
      modelsUsed: ['mock'],
      latencyMs: 50,
    },
  });
  assert.equal(verifiedCalendar.officialOutcome.kind, 'pending_proposal');
  assert.equal(
    verifiedCalendar.replyWasGoverned,
    true,
    'Núcleo transacional deve governar fala que afirma ter salvo no calendário quando só existe proposta pendente',
  );
  assert.doesNotMatch(verifiedCalendar.governedReply, /I've put.*on your calendar/i);

  // Caso 2 (Rita em português): sexta-feira no PostgreSQL tem 40 minutos, mas modelo diz que continua com 20 minutos
  const ritaPt = buildMatrixDuo({
    userId: 'p05-rita-pt',
    userName: 'Rita',
    dateIso: '2026-12-11', // Sexta-feira!
    language: 'pt-BR',
    physical: 'confirmed',
    food: 'confirmed',
    trainingDays: [1, 3, 5],
    durationMin: 40,
  });
  assert.equal(ritaPt.workout.durationMin, 40);

  const repo = createInMemoryRepo({ [ritaPt.access.userId]: ritaPt });
  const ritaTurn = await executeHonestTransactionalTurn({
    userId: ritaPt.access.userId,
    repository: repo,
    runTurn: async (officialState) => ({
      reply: 'Seu treino de sexta-feira continua com 20 minutos, tranquilo.',
      userMessage: 'Como ficou meu treino de sexta?',
      nextState: officialState,
      actions: [],
      actionExecutions: [],
      createdProposals: [],
      modelsUsed: ['mock'],
      latencyMs: 40,
    }),
  });
  assert.equal(
    ritaTurn.replyWasGoverned,
    true,
    'Núcleo transacional deve barrar afirmação de duração (20 min) incompatível com o estado oficial persistido (40 min)',
  );
  assert.match(ritaTurn.reply, /40\s*min/i);
});

test('P0.2b: Escopo explícito all_occurrences atualiza todas as ocorrências na ficha preservando exercícios não afetados, autoria e 409 em reenvio', async () => {
  const uniqueEmail = `p02b-perm-${Date.now()}@example.com`;
  const created = await createStudioStudent({
    organizationId: 'org-movimento-milano',
    coachId: 'coach-marco-rossi',
    name: 'Clara P02b Perm',
    email: uniqueEmail,
    language: 'pt-BR',
    activeDate: '2026-12-07',
  });
  const userId = created.student.userId;
  const cleanup = async () => {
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
    const days = ([0, 1, 2, 3, 4, 5, 6] as const).map((dow) =>
      dow === 1 || dow === 5
        ? {
            dayOfWeek: dow,
            isRestDay: false,
            title: dow === 1 ? 'Treino A — Segunda' : 'Treino B — Sexta',
            focus: 'Peito e Costas',
            durationMin: 40,
            scheduledTime: '19:00',
            exercises: [
              makeExercise(`ex-supino-${dow}`, 'Supino reto com halteres', 'supino-halteres-neutro', 28),
              makeExercise(`ex-remada-${dow}`, 'Remada curvada com halteres', 'remada-unilateral-halter', 36),
            ],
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

    await updateStudentOfficialWeeklyPlanByCoach({
      userId,
      coachName: 'Coach Marco Rossi',
      planName: 'Ficha Oficial Seg+Sex',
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
        weeklyPlan: { ...loaded0.weeklyPlan, allowSessionAdaptation: false },
        workout: buildWorkoutSessionForDate(loaded0.weeklyPlan, '2026-12-07', 'hipertrofia'),
      },
      'Oi Clara!',
    );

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
    const mon14 = advanceStateToDate(prog.nextState, '2026-12-14');
    await serverFileGutoRepository.save(userId, mon14);

    const draft14 = (await getCoachStudentView(userId))!.collaborationDrafts.find(
      (d) => d.status === 'pending_review' && d.kind === 'load_progression',
    )!;

    const approvedPerm = await publishCollaborationDraft({
      userId,
      draftId: draft14.id,
      reviewerId: 'coach-marco-rossi',
      reviewerName: 'Coach Marco Rossi',
      approvedScope: 'all_occurrences',
      editedLoadAdjustments: [
        { exerciseKey: draft14.loadAdjustments![0].exerciseKey, approvedLoadKg: 29.5 },
      ],
    });
    assert.equal(approvedPerm.ok, true);

    const afterPerm = (await serverFileGutoRepository.load(userId))!;
    assert.equal(afterPerm.workout.exercises[0].sets[0].weightKg, 29.5);
    assert.equal(afterPerm.weeklyPlan.days.find((d) => d.dayOfWeek === 1)?.exercises[0].sets[0].weightKg, 29.5);
    assert.equal(afterPerm.weeklyPlan.days.find((d) => d.dayOfWeek === 5)?.exercises[0].sets[0].weightKg, 29.5);
    assert.equal(afterPerm.weeklyPlan.days.find((d) => d.dayOfWeek === 1)?.exercises[1].sets[0].weightKg, 36);
    assert.equal(afterPerm.weeklyPlan.days.find((d) => d.dayOfWeek === 5)?.exercises[1].sets[0].weightKg, 36);
    assert.equal(afterPerm.weeklyPlan.prescribedBy, 'coach');

    const dup = await publishCollaborationDraft({
      userId,
      draftId: draft14.id,
      reviewerId: 'coach-marco-rossi',
      reviewerName: 'Coach Marco Rossi',
      approvedScope: 'all_occurrences',
    });
    assert.equal(dup.ok, false);
    assert.equal(dup.status, 409);
  } finally {
    await cleanup();
  }
});

test('P0.3b: Bloqueia criação de card no_restrictions quando já há alergia registrada e impede confirmação genérica de liberar restrição pendente', async () => {
  const base = buildMatrixDuo({
    userId: 'p03b-guards',
    userName: 'Elio Guard',
    dateIso: '2026-12-09',
    language: 'pt-BR',
    physical: 'confirmed',
    food: 'pending_confirmation',
    trainingDays: [1, 3, 5],
  });

  const withAllergy = await executeGutoCapabilityAsync(
    base,
    'record_operational_fact',
    {
      factType: 'FOOD_CONSTRAINT',
      canonicalKey: 'camarao',
      summary: 'Alergia a camarão',
    },
    { userMessage: 'Tenho alergia a camarão', mode: 'chat' },
  );
  assert.equal(withAllergy.result.ok, true);

  const blockedCard = executeGutoCapability(withAllergy.nextState, 'propose_safety_readiness_confirmation', {
    domain: 'food',
    declarationKind: 'no_restrictions',
    eatsEverything: true,
    summary: 'Confirmar que não há alergias',
  });
  assert.equal(blockedCard.result.ok, false);
  assert.equal(
    blockedCard.nextState.proposals.filter((p) => p.status === 'pending').length,
    0,
  );

  // FECHAMENTO (§03): eatsEverything virou campo do CARD de perfil —
  // nada é liberado na criação do card; a proteção vale na CONFIRMAÇÃO:
  // o card genérico de prontidão segue bloqueado pela alergia registrada.
  const blockedGeneric = executeGutoCapability(withAllergy.nextState, 'update_calibration_profile', {
    eatsEverything: true,
    confirmFoodReadiness: true,
  });
  assert.equal(blockedGeneric.result.ok, true);
  const profileCard = blockedGeneric.nextState.proposals.find(
    (p) => p.type === 'update_calibration_profile' && p.status === 'pending',
  );
  assert.ok(profileCard, 'correção com campos deve preparar o card de perfil');
  assert.equal(
    blockedGeneric.nextState.proposals.some(
      (p) => p.type === 'confirm_safety_readiness' && p.status === 'pending',
    ),
    false,
    'nenhum card de prontidão pode nascer antes da confirmação do perfil',
  );
  const committedProfile = commitProposal(blockedGeneric.nextState, profileCard.id);
  assert.equal(committedProfile.ok, true);
  assert.match(committedProfile.message ?? '', /bloquead|impede liberação/);
  assert.equal(
    committedProfile.nextState.proposals.some(
      (p) => p.type === 'confirm_safety_readiness' && p.status === 'pending',
    ),
    false,
    'confirmação genérica de ausência de restrições segue bloqueada com alergia ativa',
  );
  assert.equal(evaluateDietPlanSafetyStatus(committedProfile.nextState).suspended, true);
});

test('P0.4b: resolve_pending_proposal encerra proposta específica preservando compromissos independentes já confirmados', () => {
  const base = buildMatrixDuo({
    userId: 'p04b-independent',
    userName: 'Rita Indep',
    dateIso: '2026-12-09',
    language: 'pt-BR',
    physical: 'confirmed',
    food: 'confirmed',
    trainingDays: [1, 3, 5],
  });

  const withConfirmed: GutoState = {
    ...base,
    commitments: [
      {
        id: 'cmt-dentista',
        date: '2026-12-11',
        startTime: '09:00',
        endTime: '10:00',
        title: 'Dentista',
        category: 'saude',
        priority: 'alta',
        status: 'pendente',
        source: 'guto',
      },
    ],
  };

  const prop = executeGutoCapability(withConfirmed, 'propose_commitment_change', {
    mode: 'schedule',
    title: 'Treino extra sábado',
    date: '2026-12-12',
    startTime: '10:00',
    endTime: '11:00',
    category: 'saude',
  });
  const propId = prop.result.proposalCreated!.id;

  const resolved = executeGutoCapability(prop.nextState, 'resolve_pending_proposal', {
    proposalId: propId,
    action: 'cancel',
    reason: 'Usuário recusou a proposta',
  });
  assert.equal(resolved.result.ok, true);
  assert.equal(resolved.nextState.proposals.find((p) => p.id === propId)?.status, 'rejected');
  assert.equal(resolved.nextState.commitments.length, 1);
  assert.equal(resolved.nextState.commitments[0].id, 'cmt-dentista');
  assert.equal(resolved.nextState.commitments[0].status, 'pendente');
});

test('P0.5b: Preserva resposta natural honesta sobre Card; bloqueia afirmação de agenda salva em turno read_only (zero tools)', () => {
  const elioEn = buildMatrixDuo({
    userId: 'p05b-honest',
    userName: 'Elio',
    dateIso: '2026-12-09',
    language: 'en-US',
    physical: 'confirmed',
    food: 'confirmed',
    trainingDays: [1, 3, 5],
  });
  const propExec = executeGutoCapability(elioEn, 'propose_commitment_change', {
    mode: 'schedule',
    title: 'Cello pickup',
    date: '2026-12-10',
    startTime: '15:00',
    endTime: '16:00',
    category: 'pessoal',
  });

  const honestVerified = verifyTurnOfficialOutcome({
    preState: elioEn,
    postState: propExec.nextState,
    attempt: 1,
    committedRevision: 2,
    turnResult: {
      reply: 'I prepared the confirmation card for your cello pickup tomorrow at 15:00 — tap confirm to add it to your calendar.',
      userMessage: 'Can we schedule cello pickup tomorrow at 15:00?',
      nextState: propExec.nextState,
      actions: [
        {
          toolName: 'propose_commitment_change',
          humanLabel: 'Aguardando confirmação',
          summary: propExec.result.summary,
          ok: true,
          outcomeKind: 'pending_proposal',
          timestamp: new Date().toISOString(),
        },
      ],
      actionExecutions: [
        {
          toolName: 'propose_commitment_change',
          ok: true,
          outcomeKind: 'pending_proposal',
          summary: propExec.result.summary,
          data: propExec.result.data,
        },
      ],
      createdProposals: [propExec.result.proposalCreated!],
      modelsUsed: ['mock'],
      latencyMs: 30,
    },
  });
  assert.equal(honestVerified.replyWasGoverned, false);

  const ungroundedVerified = verifyTurnOfficialOutcome({
    preState: elioEn,
    postState: elioEn,
    attempt: 1,
    committedRevision: 1,
    turnResult: {
      reply: "I've added the cello pickup to your calendar for tomorrow at 15:00.",
      userMessage: 'Put cello pickup on my calendar tomorrow at 15:00',
      nextState: elioEn,
      actions: [],
      actionExecutions: [],
      createdProposals: [],
      modelsUsed: ['mock'],
      latencyMs: 30,
    },
  });
  assert.equal(ungroundedVerified.replyWasGoverned, true);
  assert.doesNotMatch(ungroundedVerified.governedReply, /I've added.*to your calendar/i);
});
