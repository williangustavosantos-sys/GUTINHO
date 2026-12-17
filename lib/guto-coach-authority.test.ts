import test from 'node:test';
import assert from 'node:assert/strict';
import {
  advanceStateToDate,
  authorizePrescriptionChange,
  completeActivationPacto,
  evaluatePhysicalReadinessStatus,
} from './guto-engine';
import { executeGutoCapability } from './guto-capabilities';
import {
  executeAuthoritativeDuoCommand,
  executeHonestTransactionalTurn,
} from './guto-commands';
import { buildWorkoutSessionForDate } from './guto-plans';
import { createCleanOnboardingState, shiftIsoDate } from './guto-seed';
import {
  IdempotencyConflictError,
  RevisionConflictError,
  type GutoRepository,
  type IdempotencyLedgerRecord,
  type SaveRevisionOptions,
} from './guto-storage';
import type { DailyMissionOutcome, GutoState, WeeklyTrainingPlan } from './guto-types';

/**
 * Repositório em memória com controle de revisão e ledger de idempotência durável
 * (recarrega clones profundos para simular reload real do banco após cada gravação).
 */
function createMemoryRepoWithIdempotency(initialStates: Record<string, GutoState>): GutoRepository & {
  records: Map<string, IdempotencyLedgerRecord>;
} {
  const store = new Map<string, GutoState>();
  const records = new Map<string, IdempotencyLedgerRecord>();
  for (const [k, v] of Object.entries(initialStates)) {
    store.set(k, structuredClone(v));
  }

  const idemKeyOf = (userId: string, key: string) => `${userId}::${key}`;

  return {
    records,
    async load(userId: string) {
      const found = store.get(userId);
      return found ? structuredClone(found) : null;
    },
    async save(userId: string, state: GutoState) {
      const copy = structuredClone(state);
      store.set(userId, copy);
      return structuredClone(copy);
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
    async getIdempotencyRecord(userId: string, key: string) {
      const rec = records.get(idemKeyOf(userId, key));
      return rec ? structuredClone(rec) : null;
    },
    async hasIdempotencyKey(userId: string, key: string) {
      return records.has(idemKeyOf(userId, key));
    },
    async saveWithRevisionCheck(
      userId: string,
      nextState: GutoState,
      expectedRevision?: number,
      options?: SaveRevisionOptions,
    ) {
      const detailed = await this.saveWithRevisionCheckDetailed!(
        userId,
        nextState,
        expectedRevision,
        options,
      );
      return detailed.state;
    },
    async saveWithRevisionCheckDetailed(
      userId: string,
      nextState: GutoState,
      expectedRevision?: number,
      options?: SaveRevisionOptions,
    ) {
      const current = store.get(userId);
      if (options?.idempotencyKey) {
        const existing = records.get(idemKeyOf(userId, options.idempotencyKey));
        if (existing) {
          if (
            (existing.actorId && options.actorId && existing.actorId !== options.actorId) ||
            (existing.requestHash &&
              options.requestHash &&
              existing.requestHash !== options.requestHash)
          ) {
            throw new IdempotencyConflictError(
              options.idempotencyKey,
              existing.commandType,
              current ? structuredClone(current) : nextState,
            );
          }
          return {
            state: current ? structuredClone(current) : structuredClone(nextState),
            idempotentReplay: true,
            originalResult: existing.result ? structuredClone(existing.result) : null,
          };
        }
      }
      if (
        current &&
        typeof expectedRevision === 'number' &&
        expectedRevision !== current.revision
      ) {
        throw new RevisionConflictError(expectedRevision, structuredClone(current));
      }
      const committed: GutoState = {
        ...structuredClone(nextState),
        revision: (current?.revision ?? 0) + 1,
      };
      store.set(userId, committed);
      if (options?.idempotencyKey) {
        records.set(idemKeyOf(userId, options.idempotencyKey), {
          userId,
          idempotencyKey: options.idempotencyKey,
          actorId: options.actorId ?? userId,
          commandType: options.commandType ?? 'command',
          requestHash: options.requestHash ?? '',
          result: options.result
            ? { ...structuredClone(options.result), committedRevision: committed.revision }
            : null,
          createdAt: new Date().toISOString(),
        });
      }
      return {
        state: structuredClone(committed),
        idempotentReplay: false,
        originalResult: null,
      };
    },
  };
}

function buildSyntheticDuoState(params: {
  userId: string;
  userName: string;
  mode: 'individual' | 'coach';
  allowSessionAdaptation: boolean;
  startMonday?: string;
}): GutoState {
  const startMonday = params.startMonday ?? '2026-06-01'; // Monday (dayOfWeek = 1)
  const clean = createCleanOnboardingState({
    dateIso: startMonday,
    userId: params.userId,
    language: 'pt-BR',
  });

  const mondayExercise = {
    id: `ex-supino-${params.userId}`,
    kbId: 'supino-halteres',
    catalogId: 'supino-halteres',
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

  const weeklyPlan: WeeklyTrainingPlan = {
    updatedAt: `${startMonday}T08:00:00.000Z`,
    prescribedBy: params.mode === 'coach' ? 'coach' : 'guto',
    modality: params.mode === 'coach' ? 'professional' : 'guto',
    coachId: params.mode === 'coach' ? 'coach-marcos' : undefined,
    coachName: params.mode === 'coach' ? 'Coach Marcos' : undefined,
    lockedByProfessional: params.mode === 'coach',
    allowSessionAdaptation: params.allowSessionAdaptation,
    sourceLabel:
      params.mode === 'coach'
        ? 'Prescrição oficial · Coach Marcos (Academia)'
        : 'Plano individual · GUTO interno',
    days: [0, 1, 2, 3, 4, 5, 6].map((dow) => {
      if (dow === 1) {
        return {
          dayOfWeek: 1 as const,
          isRestDay: false,
          title: 'Treino A — Empurrar',
          focus: 'Peito e Ombros',
          durationMin: 22,
          scheduledTime: '19:00',
          exercises: [structuredClone(mondayExercise)],
        };
      }
      return {
        dayOfWeek: dow as 0 | 2 | 3 | 4 | 5 | 6,
        isRestDay: true,
        title: 'Descanso',
        focus: 'Recuperação',
        durationMin: 0,
        scheduledTime: '19:00',
        exercises: [],
      };
    }),
  };

  const workout = buildWorkoutSessionForDate(weeklyPlan, startMonday, 'hipertrofia');
  const withPacto = completeActivationPacto(
    {
      ...clean,
      duoName: `GUTO & ${params.userName}`,
      safetyReadiness: { physical: 'confirmed', food: 'confirmed' },
      settings: {
        ...clean.settings,
        userName: params.userName,
        objective: 'hipertrofia',
      },
      weeklyPlan,
      workout,
      prescriptionHistory: [
        {
          id: 'phist-initial-1',
          domain: 'workout',
          changeKind: params.mode === 'coach' ? 'professional_publish' : 'guto_generation',
          recordedAt: `${startMonday}T08:00:00.000Z`,
          actorRole: params.mode === 'coach' ? 'coach' : 'guto',
          actorName: params.mode === 'coach' ? 'Coach Marcos' : 'GUTO',
          nextModality: weeklyPlan.modality,
          nextPrescribedBy: weeklyPlan.prescribedBy,
          nextAuthorName: params.mode === 'coach' ? 'Coach Marcos' : 'GUTO',
          nextSourceLabel: weeklyPlan.sourceLabel,
        },
      ],
      access: {
        userId: params.userId,
        tenantId: params.mode === 'coach' ? 'org-studio-proof' : 'org-guto-individual',
        tenantName: params.mode === 'coach' ? 'Academia Performance' : 'GUTO Individual',
        linkedProfessionals:
          params.mode === 'coach'
            ? [
                {
                  id: 'coach-marcos',
                  role: 'treinador',
                  name: 'Coach Marcos',
                  canAccessDuplaConversation: false,
                },
              ]
            : [],
      },
    },
    `Oi ${params.userName}, pronta para começar?`,
  );

  return withPacto;
}

const PROGRESSION_FEEDBACK_ARGS = {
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
};

test('1. Sessão atual: autoridade do Coach bloqueia chat (adapt_today_workout), comandos de UI e não permite afirmar mudança falsa', async () => {
  const lockedCoachDuo = buildSyntheticDuoState({
    userId: 'duo-coach-locked',
    userName: 'Iara',
    mode: 'coach',
    allowSessionAdaptation: false,
  });
  const individualDuo = buildSyntheticDuoState({
    userId: 'duo-individual',
    userName: 'Caio',
    mode: 'individual',
    allowSessionAdaptation: true,
  });
  const repo = createMemoryRepoWithIdempotency({
    'duo-coach-locked': lockedCoachDuo,
    'duo-individual': individualDuo,
  });

  // 1a) Chat tool `adapt_today_workout` tentando reduzir 22 -> 20 min no plano bloqueado
  const chatTimeAttempt = executeGutoCapability(lockedCoachDuo, 'adapt_today_workout', {
    availableMinutes: 20,
    reason: 'Só tenho 20 minutos hoje',
  });
  assert.equal(chatTimeAttempt.result.ok, false);
  assert.equal(chatTimeAttempt.result.data?.blockedByCoachAuthority, true);
  assert.equal(chatTimeAttempt.result.data?.appliedToState, false);
  assert.equal(chatTimeAttempt.nextState.workout.durationMin, 22);

  // 1b) Chat tool `adapt_today_workout` tentando trocar exercício no plano bloqueado
  const chatSwapAttempt = executeGutoCapability(lockedCoachDuo, 'adapt_today_workout', {
    replaceExerciseName: 'Supino reto com halteres',
    replacementKbIdOrName: 'supino-maquina',
  });
  assert.equal(chatSwapAttempt.result.ok, false);
  assert.equal(chatSwapAttempt.result.data?.blockedByCoachAuthority, true);
  assert.equal(chatSwapAttempt.nextState.workout.exercises[0].name, 'Supino reto com halteres');

  // 1c) Turno transacional simulado (modelo tenta afirmar que reduziu para 20 min mesmo com ferramenta negada)
  const turnOutcome = await executeHonestTransactionalTurn({
    userId: 'duo-coach-locked',
    clientTurnId: 'turn-blocked-20min',
    repository: repo,
    runTurn: async (officialState) => {
      const exec = executeGutoCapability(officialState, 'adapt_today_workout', {
        availableMinutes: 20,
      });
      return {
        reply: 'Pronto, reduzi seu treino de hoje para 20 minutos!',
        userMessage: 'Reduz o treino de hoje para 20 minutos',
        nextState: exec.nextState,
        actions: [
          {
            toolName: 'adapt_today_workout',
            humanLabel: exec.result.humanLabel ?? 'Treino',
            summary: exec.result.summary,
            ok: exec.result.ok,
            error: exec.result.error,
          },
        ],
        actionExecutions: [
          {
            toolName: 'adapt_today_workout',
            ok: exec.result.ok,
            summary: exec.result.summary,
            error: exec.result.error,
            data: exec.result.data,
          },
        ],
        createdProposals: [],
        modelsUsed: ['simulated-model'],
        latencyMs: 5,
      };
    },
  });
  assert.equal(turnOutcome.officialOutcome.kind, 'failed');
  assert.equal(turnOutcome.replyWasGoverned, true);
  assert.match(turnOutcome.reply, /Nada foi alterado/i);
  const reloadedLockedAfterChat = await repo.load('duo-coach-locked');
  assert.equal(reloadedLockedAfterChat?.workout.durationMin, 22);

  // 1d) Comandos de interface (`adapt_workout_minutes` e `swap_workout_exercise`) bloqueados no servidor
  const uiMinRes = await executeAuthoritativeDuoCommand({
    userId: 'duo-coach-locked',
    command: { type: 'adapt_workout_minutes', minutes: 20 },
    idempotencyKey: 'ui-adapt-min-blocked',
    repository: repo,
  });
  assert.equal(uiMinRes.ok, false);
  assert.equal(uiMinRes.persisted, false);
  assert.equal((await repo.load('duo-coach-locked'))?.workout.durationMin, 22);

  const uiSwapRes = await executeAuthoritativeDuoCommand({
    userId: 'duo-coach-locked',
    command: {
      type: 'swap_workout_exercise',
      targetExerciseName: 'Supino reto com halteres',
      replacementKbId: 'supino-maquina',
    },
    idempotencyKey: 'ui-swap-blocked',
    repository: repo,
  });
  assert.equal(uiSwapRes.ok, false);
  assert.equal(uiSwapRes.persisted, false);
  assert.equal(
    (await repo.load('duo-coach-locked'))?.workout.exercises[0].name,
    'Supino reto com halteres',
  );

  // 1e) Controle permitido (Dupla individual): adaptação de hoje funciona e preserva weeklyPlan
  const indMinRes = await executeAuthoritativeDuoCommand({
    userId: 'duo-individual',
    command: { type: 'adapt_workout_minutes', minutes: 20 },
    idempotencyKey: 'ui-adapt-min-allowed',
    repository: repo,
  });
  assert.equal(indMinRes.ok, true);
  assert.equal(indMinRes.persisted, true);
  const reloadedInd = await repo.load('duo-individual');
  assert.equal(reloadedInd?.workout.durationMin, 20);
  assert.equal(
    reloadedInd?.weeklyPlan.days.find((d) => d.dayOfWeek === 1)?.durationMin,
    22,
    'weeklyPlan base duration must stay intact',
  );
});

test('2. Sessão futura (virada de data acelerada): compara com vs sem feedback, controle permitido, bloqueio do Coach e troca de permissão antes da próxima sessão', async () => {
  const startMonday = '2026-06-01';
  const nextMonday = shiftIsoDate(startMonday, 7); // 2026-06-08 (avanço de data acelerado)

  // --- A) Dupla Individual (GUTO interno, permitido): SEM feedback vs COM feedback ---
  const indNoFeedback = buildSyntheticDuoState({
    userId: 'ind-no-fb',
    userName: 'Caio Sem Feedback',
    mode: 'individual',
    allowSessionAdaptation: true,
    startMonday,
  });
  const indWithFeedback = buildSyntheticDuoState({
    userId: 'ind-with-fb',
    userName: 'Caio Com Feedback',
    mode: 'individual',
    allowSessionAdaptation: true,
    startMonday,
  });

  const repo = createMemoryRepoWithIdempotency({
    'ind-no-fb': indNoFeedback,
    'ind-with-fb': indWithFeedback,
  });

  // Sem feedback -> virada acelerada -> recarrega -> mantém 28 kg
  const indNoFbNext = advanceStateToDate(indNoFeedback, nextMonday);
  await repo.save('ind-no-fb', indNoFbNext);
  const indNoFbReloaded = await repo.load('ind-no-fb');
  assert.equal(indNoFbReloaded?.workout.exercises[0].sets[0].weightKg, 28);

  // Com feedback -> grava feedback + recomendação 30 kg -> virada acelerada -> recarrega.
  // CONTRATO v1.2: a recomendação é evidência registrada, NÃO prescrição —
  // a sessão seguinte mantém os 28 kg do plano (weeklyPlan segue 28 kg).
  const indProg = executeGutoCapability(
    indWithFeedback,
    'evaluate_exercise_progression',
    PROGRESSION_FEEDBACK_ARGS,
  );
  assert.equal(indProg.result.ok, true);
  assert.equal(indProg.result.data?.decision, 'PROGRESS');
  assert.equal(indProg.result.data?.recommendedNextLoadKg, 30);
  assert.equal(indProg.result.data?.appliedToNextSession, false);

  const indWithFbNext = advanceStateToDate(indProg.nextState, nextMonday);
  await repo.save('ind-with-fb', indWithFbNext);
  const indWithFbReloaded = await repo.load('ind-with-fb');
  assert.equal(indWithFbReloaded?.workout.exercises[0].sets[0].weightKg, 28);
  assert.equal(
    indWithFbReloaded?.weeklyPlan.days.find((d) => d.dayOfWeek === 1)?.exercises[0].sets[0].weightKg,
    28,
  );

  // --- B) Dupla Academia/Coach (allowSessionAdaptation: true — controle permitido) ---
  const coachAllowed = buildSyntheticDuoState({
    userId: 'coach-allowed',
    userName: 'Iara Permitida',
    mode: 'coach',
    allowSessionAdaptation: true,
    startMonday,
  });
  const coachAllowedProg = executeGutoCapability(
    coachAllowed,
    'evaluate_exercise_progression',
    PROGRESSION_FEEDBACK_ARGS,
  );
  assert.equal(coachAllowedProg.result.data?.appliedToNextSession, false);
  const coachAllowedNext = advanceStateToDate(coachAllowedProg.nextState, nextMonday);
  await repo.save('coach-allowed', coachAllowedNext);
  const coachAllowedReloaded = await repo.load('coach-allowed');
  assert.equal(coachAllowedReloaded?.workout.exercises[0].sets[0].weightKg, 28);
  assert.equal(
    coachAllowedReloaded?.weeklyPlan.days.find((d) => d.dayOfWeek === 1)?.exercises[0].sets[0].weightKg,
    28,
  );
  assert.equal(coachAllowedReloaded?.weeklyPlan.coachName, 'Coach Marcos');

  // --- C) Dupla Academia/Coach (allowSessionAdaptation: false — bloqueado) ---
  const coachLocked = buildSyntheticDuoState({
    userId: 'coach-locked',
    userName: 'Iara Bloqueada',
    mode: 'coach',
    allowSessionAdaptation: false,
    startMonday,
  });
  const coachLockedProg = executeGutoCapability(
    coachLocked,
    'evaluate_exercise_progression',
    PROGRESSION_FEEDBACK_ARGS,
  );
  // Separação: feedback gravado + recomendação calculada, mas NÃO aplicada automaticamente
  assert.equal(coachLockedProg.nextState.exerciseFeedbackHistory?.length, 1);
  assert.equal(
    Object.values(coachLockedProg.nextState.learnedLoadsByExercise ?? {})[0]?.nextLoadKg,
    30,
  );
  assert.equal(coachLockedProg.result.data?.appliedToNextSession, false);
  assert.equal(coachLockedProg.result.data?.requiresProfessionalReview, true);

  const coachLockedNext = advanceStateToDate(coachLockedProg.nextState, nextMonday);
  await repo.save('coach-locked', coachLockedNext);
  const coachLockedReloaded = await repo.load('coach-locked');

  // Sessão efetivamente entregue após recarregar mantém a carga prescrita pelo Coach (28 kg)!
  assert.equal(coachLockedReloaded?.workout.exercises[0].sets[0].weightKg, 28);
  assert.equal(
    coachLockedReloaded?.weeklyPlan.days.find((d) => d.dayOfWeek === 1)?.exercises[0].sets[0].weightKg,
    28,
  );
  // Autoria e histórico preservados
  assert.equal(coachLockedReloaded?.weeklyPlan.prescribedBy, 'coach');
  assert.equal(coachLockedReloaded?.weeklyPlan.coachName, 'Coach Marcos');
  assert.equal(coachLockedReloaded?.weeklyPlan.lockedByProfessional, true);
  assert.equal(coachLockedReloaded?.prescriptionHistory?.length, 1);
  // Recomendação exposta para revisão profissional no fluxo existente
  assert.ok(
    coachLockedReloaded?.coachAlerts.some(
      (a) => a.kind === 'progression_review' && a.summary.includes('28kg → 30kg'),
    ),
    'progression_review alert should be exposed to Coach',
  );
  assert.ok(
    coachLockedReloaded?.collaborationDrafts?.some(
      (d) =>
        d.domain === 'workout' &&
        d.status === 'pending_review' &&
        d.rationale.includes('28kg → 30kg'),
    ),
    'pending collaboration draft should be exposed for Coach review',
  );

  // --- D) Troca de permissão ENTRE coleta do feedback e a próxima sessão ---
  // D1 (v1.2): coleta sob bloqueio (false) -> Coach libera (true) antes da
  // virada. allowSessionAdaptation NÃO é autorização de carga: mesmo com a
  // permissão ligada, a recomendação continua sendo evidência para revisão
  // e a sessão mantém os 28 kg prescritos. Só uma aprovação pontual do
  // Coach (single_session) ou uma nova ficha aplicam carga diferente.
  const flippedFalseToTrue: GutoState = {
    ...structuredClone(coachLockedProg.nextState),
    weeklyPlan: {
      ...structuredClone(coachLockedProg.nextState.weeklyPlan),
      allowSessionAdaptation: true,
    },
  };
  const nextAfterUnlock = advanceStateToDate(flippedFalseToTrue, nextMonday);
  await repo.save('coach-flip-unlock', nextAfterUnlock);
  assert.equal((await repo.load('coach-flip-unlock'))?.workout.exercises[0].sets[0].weightKg, 28);

  // D2: Coleta sob permissão (true) -> Coach bloqueia (false) antes da virada -> mantém 28 kg e gera revisão!
  const flippedTrueToFalse: GutoState = {
    ...structuredClone(coachAllowedProg.nextState),
    weeklyPlan: {
      ...structuredClone(coachAllowedProg.nextState.weeklyPlan),
      allowSessionAdaptation: false,
    },
  };
  const nextAfterLock = advanceStateToDate(flippedTrueToFalse, nextMonday);
  await repo.save('coach-flip-lock', nextAfterLock);
  const reloadedFlipLock = await repo.load('coach-flip-lock');
  assert.equal(reloadedFlipLock?.workout.exercises[0].sets[0].weightKg, 28);
  assert.ok(
    reloadedFlipLock?.coachAlerts.some(
      (a) => a.kind === 'progression_review' && a.summary.includes('28kg → 30kg'),
    ),
  );
});

test('3. Relato de dor em sessão bloqueada: proteção pausa a sessão sem autorizar alteração da prescrição', () => {
  const lockedCoachDuo = buildSyntheticDuoState({
    userId: 'coach-pain-locked',
    userName: 'Iara Dor',
    mode: 'coach',
    allowSessionAdaptation: false,
  });

  // Registra dor no ombro ao empurrar + feedback de dor na progressão
  const painFact = executeGutoCapability(lockedCoachDuo, 'record_operational_fact', {
    factType: 'PHYSICAL_CONSTRAINT',
    canonicalKey: 'ombro_direito',
    summary: 'Dor no ombro direito ao empurrar',
  });
  const painProg = executeGutoCapability(painFact.nextState, 'evaluate_exercise_progression', {
    ...PROGRESSION_FEEDBACK_ARGS,
    difficulty: 'DOR',
    pain: true,
    painRegion: 'ombro direito',
  });
  assert.equal(painProg.result.data?.decision, 'PAIN_SAFETY_HOLD');

  // Segurança pausa a sessão incompatível (Supino reto com halteres) mesmo sem permissão de adaptação
  const readiness = evaluatePhysicalReadinessStatus(painProg.nextState);
  assert.equal(readiness.ready, false);
  assert.equal(readiness.status, 'paused_for_safety');
  assert.ok(readiness.unsafeExercises.some((u) => u.name.includes('Supino')));

  // Proteger/pausar NÃO autoriza alterar a sessão bloqueada pelo Coach
  const authCheck = authorizePrescriptionChange({
    state: painProg.nextState,
    domain: 'workout',
    changeKind: 'session_adaptation',
    actor: { role: 'student' },
  });
  assert.equal(authCheck.allowed, false);

  const attemptSwap = executeGutoCapability(painProg.nextState, 'adapt_today_workout', {
    replaceExerciseName: 'Supino reto com halteres',
    replacementKbIdOrName: 'supino-maquina',
  });
  assert.equal(attemptSwap.result.ok, false);
  assert.equal(attemptSwap.result.data?.blockedByCoachAuthority, true);
  assert.equal(attemptSwap.nextState.workout.exercises[0].name, 'Supino reto com halteres');
  assert.equal(attemptSwap.nextState.workout.exercises[0].sets[0].weightKg, 28);
});

test('4. Confirmação da Missão: rejeita outcome inválido sem gravar sucesso nem idempotência; preserva +30 XP único, partial 0 XP e reenvio idempotente', async () => {
  const duo = buildSyntheticDuoState({
    userId: 'duo-mission-proof',
    userName: 'Iara Missão',
    mode: 'coach',
    allowSessionAdaptation: false,
  });
  const initialXp = duo.xpTotal; // 100 XP do Pacto
  assert.equal(initialXp, 100);

  const repo = createMemoryRepoWithIdempotency({ 'duo-mission-proof': duo });

  // 4a) Outcome inválido em complete_official_mission -> rejeitado, sem persistir, sem gravar idempotência
  const invalidMission = await executeAuthoritativeDuoCommand({
    userId: 'duo-mission-proof',
    command: {
      type: 'complete_official_mission',
      missionType: 'WORKOUT',
      outcome: 'banana' as unknown as DailyMissionOutcome,
    },
    idempotencyKey: 'mission-invalid-key-1',
    repository: repo,
  });
  assert.equal(invalidMission.ok, false);
  assert.equal(invalidMission.persisted, false);
  assert.equal(invalidMission.xpAwarded, 0);
  assert.equal(await repo.getIdempotencyRecord!('duo-mission-proof', 'mission-invalid-key-1'), null);
  assert.equal((await repo.load('duo-mission-proof'))?.xpTotal, initialXp);

  // 4b) Outcome inválido em finalize_workout -> rejeitado, sem persistir, sem gravar idempotência
  const invalidFinalize = await executeAuthoritativeDuoCommand({
    userId: 'duo-mission-proof',
    command: {
      type: 'finalize_workout',
      outcome: 'totally_invalid' as unknown as DailyMissionOutcome,
    },
    idempotencyKey: 'finalize-invalid-key-1',
    repository: repo,
  });
  assert.equal(invalidFinalize.ok, false);
  assert.equal(invalidFinalize.persisted, false);
  assert.equal(invalidFinalize.xpAwarded, 0);
  assert.equal(await repo.getIdempotencyRecord!('duo-mission-proof', 'finalize-invalid-key-1'), null);
  assert.equal((await repo.load('duo-mission-proof'))?.xpTotal, initialXp);

  // 4c) Partial -> aceito com 0 XP, missão PARTIAL (ainda aberta para conclusão posterior)
  const partialRes = await executeAuthoritativeDuoCommand({
    userId: 'duo-mission-proof',
    command: {
      type: 'complete_official_mission',
      missionType: 'WORKOUT',
      outcome: 'partial',
      note: 'Fiz metade das séries',
    },
    idempotencyKey: 'mission-partial-key-1',
    repository: repo,
  });
  assert.equal(partialRes.ok, true);
  assert.equal(partialRes.persisted, true);
  assert.equal(partialRes.xpAwarded, 0);
  const afterPartial = await repo.load('duo-mission-proof');
  assert.equal(afterPartial?.xpTotal, initialXp);
  assert.equal(afterPartial?.dailyMissions?.[0]?.status, 'PARTIAL');

  // 4d) Conclusão válida -> +30 XP uma única vez
  const completedRes = await executeAuthoritativeDuoCommand({
    userId: 'duo-mission-proof',
    command: {
      type: 'complete_official_mission',
      missionType: 'WORKOUT',
      outcome: 'completed',
    },
    idempotencyKey: 'mission-complete-key-1',
    repository: repo,
  });
  assert.equal(completedRes.ok, true);
  assert.equal(completedRes.persisted, true);
  assert.equal(completedRes.xpAwarded, 30);
  const afterComplete = await repo.load('duo-mission-proof');
  assert.equal(afterComplete?.xpTotal, initialXp + 30);
  assert.equal(afterComplete?.dailyMissions?.[0]?.status, 'COMPLETED');

  // 4e) Reenvio duplicado com mesma idempotencyKey -> recupera resultado original (+30 XP) sem duplicar XP!
  const replayRes = await executeAuthoritativeDuoCommand({
    userId: 'duo-mission-proof',
    command: {
      type: 'complete_official_mission',
      missionType: 'WORKOUT',
      outcome: 'completed',
    },
    idempotencyKey: 'mission-complete-key-1',
    repository: repo,
  });
  assert.equal(replayRes.ok, true);
  assert.equal(replayRes.idempotentReplay, true);
  assert.equal(replayRes.persisted, false);
  assert.equal(replayRes.xpAwarded, 30);
  assert.equal(replayRes.originalResult?.xpAwarded, 30);
  assert.equal((await repo.load('duo-mission-proof'))?.xpTotal, initialXp + 30);

  // 4f) Nova tentativa com outra chave no mesmo dia -> 0 XP extra (idempotência diária preservada)
  const secondKeyRes = await executeAuthoritativeDuoCommand({
    userId: 'duo-mission-proof',
    command: {
      type: 'complete_official_mission',
      missionType: 'WORKOUT',
      outcome: 'completed',
    },
    idempotencyKey: 'mission-complete-key-2',
    repository: repo,
  });
  assert.equal(secondKeyRes.ok, true);
  assert.equal(secondKeyRes.xpAwarded, 0);
  assert.equal((await repo.load('duo-mission-proof'))?.xpTotal, initialXp + 30);
});
