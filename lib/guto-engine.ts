import {
  buildPersonalizedDietPlan,
  buildPersonalizedWeeklyPlan,
  buildWorkoutSessionForDate,
  getLocalizedWeekdayName,
} from './guto-plans';
import { createInitialGutoState, shiftIsoDate } from './guto-seed';
import {
  CANONICAL_EVOLUTION_THRESHOLDS,
  DAILY_MISSION_COMPLETE_XP,
  DAILY_MISSION_MISS_PENALTY,
  PACTO_INITIAL_XP_RESERVE,
  inferTimeZoneFromLocation,
  recordOfficialUserPresence,
  type DailyMissionType,
} from './guto-time-and-bond';
import {
  mergeStructuredFoodRestrictions,
  parseNaoComoRestrictions,
  upsertOperationalFact,
} from './guto-memory';
import {
  computeSafeConvertedLoad,
  lookupExerciseInKb,
  normalizeText,
} from './guto-training-kb';
import {
  computeMacrosForGrams,
  lookupFoodInTable,
  validateNutritionalPortionBounds,
} from './guto-nutrition-kb';
import type {
  ActivationState,
  AppLanguage,
  BodyCalibration,
  CoachAdaptationAlert,
  Commitment,
  CommitmentCategory,
  CommitmentPriority,
  DailyMissionOutcome,
  DayOfWeekIndex,
  EvolutionStageId,
  EvolutionStageInfo,
  ExecutedToolAudit,
  FitnessObjective,
  GutoState,
  MealCategory,
  MemoryCategory,
  ProactivePlannedAction,
  MemoryEntry,
  NutritionSummary,
  PendingProposal,
  ScheduleConflict,
  ThemeMode,
  TimeWindow,
  WeekDayStripItem,
  WeeklyPlanDay,
  WeeklyTrainingPlan,
  WorkoutExercise,
  WorkoutHistoryEntry,
  WorkoutSession,
  WorkoutSummary,
} from './guto-types';

const TIME_PATTERN = /^([01]\d|2[0-3]):([0-5]\d)$/;

/**
 * Estágios oficiais canônicos da trajetória do GUTO:
 * baby (0), teen (1000), adult (2350) e supreme (4150).
 */
export const EVOLUTION_STAGES = CANONICAL_EVOLUTION_THRESHOLDS;

export function calculateEvolutionStage(xpTotal: number): EvolutionStageInfo {
  const safeXp = Math.max(0, Math.round(xpTotal));
  let active = EVOLUTION_STAGES[0];
  for (const stage of EVOLUTION_STAGES) {
    if (safeXp >= stage.minXp) {
      active = stage;
    }
  }

  if (active.nextMinXp === null) {
    return {
      ...active,
      xpInStage: safeXp - active.minXp,
      xpNeededForNext: 0,
      progressPct: 100,
    };
  }

  const span = Math.max(1, active.nextMinXp - active.minXp);
  const xpInStage = Math.max(0, safeXp - active.minXp);
  const xpNeededForNext = Math.max(0, active.nextMinXp - safeXp);
  const progressPct = Math.min(100, Math.round((xpInStage / span) * 100));

  return {
    ...active,
    xpInStage,
    xpNeededForNext,
    progressPct,
  };
}

export function calculateStreakDays(
  xpByDate: Record<string, number>,
  activeDate: string,
): number {
  let streak = 0;
  let cursor = activeDate;
  for (let i = 0; i < 365; i += 1) {
    const dayXp = xpByDate[cursor] ?? 0;
    if (dayXp > 0) {
      streak += 1;
      cursor = shiftIsoDate(cursor, -1);
    } else {
      break;
    }
  }
  return streak;
}

const WEEKDAY_LABELS = ['SEG.', 'TER.', 'QUA.', 'QUI.', 'SEX.', 'SÁB.', 'DOM.'] as const;

export function getWeekStrip(
  activeDate: string,
  xpByDate: Record<string, number>,
): WeekDayStripItem[] {
  const [y, m, d] = activeDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const utcDay = dt.getUTCDay();
  const diffToMonday = utcDay === 0 ? -6 : 1 - utcDay;

  return WEEKDAY_LABELS.map((label, idx) => {
    const itemDate = shiftIsoDate(activeDate, diffToMonday + idx);
    const dayNumber = Number(itemDate.slice(8, 10));
    const xp = xpByDate[itemDate] ?? 0;
    return {
      date: itemDate,
      dayLabel: label,
      dayNumber,
      xp,
      isToday: itemDate === activeDate,
      hasActivity: xp > 0,
    };
  });
}

/**
 * Reserva de vida (XP): durante proteção ativa, NÃO há ganho nem perda de XP.
 */
export function adjustXpReserve(
  state: GutoState,
  delta: number,
  date: string = state.activeDate,
  options?: { recordAsPeriodicMerit?: boolean },
): { nextState: GutoState; appliedDelta: number; blockedByProtection: boolean } {
  if (state.xpProtection.active) {
    return { nextState: state, appliedDelta: 0, blockedByProtection: true };
  }
  const rounded = Math.round(delta);
  if (rounded === 0) {
    return { nextState: state, appliedDelta: 0, blockedByProtection: false };
  }
  const nextTotal = Math.max(0, state.xpTotal + rounded);
  const actualDelta = nextTotal - state.xpTotal;
  const recordPeriodic = options?.recordAsPeriodicMerit ?? true;
  const currentDayXp = state.xpByDate[date] ?? 0;
  return {
    nextState: {
      ...state,
      xpTotal: nextTotal,
      xpByDate: recordPeriodic
        ? {
            ...state.xpByDate,
            [date]: Math.max(0, currentDayXp + actualDelta),
          }
        : state.xpByDate,
    },
    appliedDelta: actualDelta,
    blockedByProtection: false,
  };
}

export function awardXp(
  state: GutoState,
  amount: number,
  date: string = state.activeDate,
): GutoState {
  if (amount <= 0) return state;
  return adjustXpReserve(state, amount, date).nextState;
}

/**
 * Concede ou deduz XP de forma ESTRITAMENTE idempotente via ledger `xpEventKeys`.
 * Impede farming de XP e garante no máximo 1 consequência oficial de mérito por dia operacional.
 */
export function awardIdempotentXp(
  state: GutoState,
  eventKey: string,
  amount: number,
  date: string = state.activeDate,
  options?: { recordAsPeriodicMerit?: boolean },
): { nextState: GutoState; appliedDelta: number; blockedByProtection: boolean; alreadyAwarded: boolean } {
  if (!eventKey || amount === 0) {
    return { nextState: state, appliedDelta: 0, blockedByProtection: false, alreadyAwarded: false };
  }
  const existingKeys = Array.isArray(state.xpEventKeys) ? state.xpEventKeys : [];
  if (existingKeys.includes(eventKey)) {
    return { nextState: state, appliedDelta: 0, blockedByProtection: false, alreadyAwarded: true };
  }
  const res = adjustXpReserve(state, amount, date, options);
  if (res.blockedByProtection) {
    return { nextState: res.nextState, appliedDelta: 0, blockedByProtection: true, alreadyAwarded: false };
  }
  return {
    nextState: {
      ...res.nextState,
      xpEventKeys: [...existingKeys, eventKey].slice(-200),
    },
    appliedDelta: res.appliedDelta,
    blockedByProtection: false,
    alreadyAwarded: false,
  };
}

/**
 * Resolve a Missão Oficial única do dia operacional (04:00 local).
 * Prioridade: treino planejado (WORKOUT) > hidratação/dieta (HYDRATION / DIET) em dias sem treino.
 */
export function resolveOfficialDailyMission(
  state: GutoState,
  date: string = state.activeDate,
): NonNullable<GutoState['dailyMissions']>[number] {
  const existing = (state.dailyMissions ?? []).find((m) => m.operationalDay === date);
  if (existing) return existing;

  const isWorkoutPlanned =
    date === state.activeDate
      ? state.workout.status !== 'descanso' && state.workout.exercises.length > 0
      : (() => {
          const dow = new Date(`${date}T12:00:00Z`).getUTCDay();
          const planDay = state.weeklyPlan?.days?.find((d) => d.dayOfWeek === dow);
          return Boolean(planDay && !planDay.isRestDay && planDay.exercises.length > 0);
        })();

  const defaultType: DailyMissionType = isWorkoutPlanned ? 'WORKOUT' : 'HYDRATION';
  const alreadyValidatedWorkout = state.validatedWorkoutDates.includes(date);

  return {
    operationalDay: date,
    type: defaultType,
    status: state.xpProtection.active
      ? 'PROTECTED'
      : alreadyValidatedWorkout
        ? 'COMPLETED'
        : 'OPEN',
    outcome: alreadyValidatedWorkout ? 'completed' : undefined,
    validationMode: 'SELF_REPORT',
    protectedReason: state.xpProtection.active ? state.xpProtection.reason : undefined,
  };
}

/**
 * Conclui a Missão Oficial do dia operacional (boa-fé / SELF_REPORT no Beta 1).
 * - Máximo 1 consequência oficial de mérito por dia operacional: +30 XP (idempotente).
 * - F08: Se HYDRATION já foi concluída e o usuário faz um treino oportunista depois,
 *   preserva HYDRATION, registra o treino e NÃO concede segundo mérito (+0 XP).
 * - F08: Se HYDRATION ainda estava OPEN e o usuário conclui WORKOUT, WORKOUT assume
 *   legitimamente a Missão Oficial do dia sem marcar hidratação como falha (+30 XP único).
 */
export function completeOfficialDailyMission(
  state: GutoState,
  params?: {
    type?: DailyMissionType;
    outcome?: DailyMissionOutcome;
    note?: string;
    opportunisticLabel?: string;
  },
): {
  nextState: GutoState;
  xpAwarded: number;
  alreadyResolvedToday: boolean;
  blockedByProtection: boolean;
  mission: NonNullable<GutoState['dailyMissions']>[number];
} {
  const date = state.activeDate;
  const nowIso = new Date().toISOString();
  const currentMission = resolveOfficialDailyMission(state, date);
  const requestedType = params?.type ?? currentMission.type;
  const outcome: DailyMissionOutcome = params?.outcome ?? 'completed';
  const meritKey = `daily_mission:${date}`;
  const alreadyMeritAwarded = (state.xpEventKeys ?? []).includes(meritKey);

  // F08: Explicit opportunistic activity (e.g. extra night workout on rest day) -> 0 extra XP, preserves official mission status
  const isExplicitOpportunistic =
    Boolean(params?.opportunisticLabel) &&
    currentMission.status !== 'COMPLETED' &&
    currentMission.type !== 'WORKOUT';

  if (currentMission.status === 'COMPLETED' || alreadyMeritAwarded || isExplicitOpportunistic) {
    const updatedMission = {
      ...currentMission,
      opportunisticActivities: Array.from(
        new Set([
          ...(currentMission.opportunisticActivities ?? []),
          ...(params?.opportunisticLabel ? [params.opportunisticLabel] : []),
        ]),
      ),
    };
    const nextMissions = [
      updatedMission,
      ...(state.dailyMissions ?? []).filter((m) => m.operationalDay !== date),
    ].slice(0, 60);

    return {
      nextState: {
        ...state,
        dailyMissions: nextMissions,
      },
      xpAwarded: 0,
      alreadyResolvedToday: currentMission.status === 'COMPLETED' || alreadyMeritAwarded,
      blockedByProtection: state.xpProtection.active,
      mission: updatedMission,
    };
  }

  // Official merit: +30 XP once per operational day for completed/partial/interrupted_adapted good-faith completion
  const grantsMerit = outcome !== 'not_done';
  let working = state;
  let xpAwarded = 0;
  let blockedByProtection = state.xpProtection.active;

  if (grantsMerit) {
    const xpRes = awardIdempotentXp(working, meritKey, DAILY_MISSION_COMPLETE_XP, date, {
      recordAsPeriodicMerit: true,
    });
    working = xpRes.nextState;
    xpAwarded = xpRes.appliedDelta;
    blockedByProtection = xpRes.blockedByProtection;
  }

  // F08: If an OPEN HYDRATION/DIET mission is superseded by a completed WORKOUT, WORKOUT becomes the official mission cleanly
  const resolvedType: DailyMissionType =
    requestedType === 'WORKOUT' && currentMission.status === 'OPEN'
      ? 'WORKOUT'
      : requestedType;

  const completedMission: NonNullable<GutoState['dailyMissions']>[number] = {
    operationalDay: date,
    type: resolvedType,
    status: grantsMerit ? 'COMPLETED' : 'FAILED',
    outcome,
    validationMode: 'SELF_REPORT',
    xpDelta: xpAwarded,
    completedAt: grantsMerit ? nowIso : undefined,
    opportunisticActivities: currentMission.opportunisticActivities,
  };

  const nextMissions = [
    completedMission,
    ...(working.dailyMissions ?? []).filter((m) => m.operationalDay !== date),
  ].slice(0, 60);

  working = {
    ...working,
    dailyMissions: nextMissions,
  };

  const labelByType: Record<DailyMissionType, string> = {
    WORKOUT: 'Missão de Treino',
    HYDRATION: 'Missão de Hidratação',
    DIET: 'Missão de Alimentação',
  };

  working = appendDecisionAudit(working, {
    toolName: 'complete_official_mission',
    humanLabel: `${labelByType[resolvedType]} (${outcome})`,
    summary: blockedByProtection
      ? `${labelByType[resolvedType]} registrada sob proteção de XP (sem ganho nem perda).`
      : grantsMerit
        ? `${labelByType[resolvedType]} concluída (+${xpAwarded} XP oficial do dia).${params?.note ? ` ${params.note}` : ''}`
        : `${labelByType[resolvedType]} marcada como não realizada.`,
    ok: true,
    timestamp: nowIso,
    xpAwarded,
  });

  return {
    nextState: working,
    xpAwarded,
    alreadyResolvedToday: false,
    blockedByProtection,
    mission: completedMission,
  };
}

export function appendDecisionAudit(
  state: GutoState,
  audit: ExecutedToolAudit,
): GutoState {
  return {
    ...state,
    decisionLog: [audit, ...state.decisionLog].slice(0, 50),
  };
}

/**
 * Registra sinal técnico estruturado para o Coach (NUNCA inclui conversa pessoal da Dupla).
 */
export function appendCoachAdaptationAlert(
  state: GutoState,
  alert: Omit<CoachAdaptationAlert, 'id' | 'createdAt'>,
): GutoState {
  const entry: CoachAdaptationAlert = {
    ...alert,
    id: generateDeterministicId('calert'),
    createdAt: new Date().toISOString(),
  };
  return {
    ...state,
    coachAlerts: [entry, ...(state.coachAlerts ?? [])].slice(0, 40),
  };
}

/**
 * Aplica cargas aprendidas por progressão dupla na próxima sessão aplicável
 * SEM alterar o `weeklyPlan` (prescrição-base do Coach).
 */
export function applyLearnedLoadsToWorkoutSession(
  workout: WorkoutSession,
  learnedLoads?: GutoState['learnedLoadsByExercise'],
): WorkoutSession {
  if (!learnedLoads || Object.keys(learnedLoads).length === 0 || workout.status === 'descanso') {
    return workout;
  }

  const normalizeKey = (raw: string) =>
    raw
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_|_$/g, '');

  let changed = false;
  const exercises = workout.exercises.map((ex) => {
    const candidates = [
      ex.catalogId ? normalizeKey(ex.catalogId) : null,
      ex.kbId ? normalizeKey(ex.kbId) : null,
      normalizeKey(ex.name),
    ].filter((k): k is string => Boolean(k));

    let match = null as NonNullable<GutoState['learnedLoadsByExercise']>[string] | null;
    for (const key of candidates) {
      if (learnedLoads[key]) {
        match = learnedLoads[key];
        break;
      }
    }
    if (!match) {
      const normName = normalizeKey(ex.name);
      for (const entry of Object.values(learnedLoads)) {
        const entryKey = normalizeKey(entry.exerciseName);
        if (entryKey && (normName.includes(entryKey) || entryKey.includes(normName))) {
          match = entry;
          break;
        }
      }
    }

    if (!match || match.decision === 'PAIN_SAFETY_HOLD' || match.nextLoadKg <= 0) {
      return ex;
    }

    const baseLoad = ex.sets[0]?.weightKg ?? 0;
    if (baseLoad === match.nextLoadKg) return ex;

    changed = true;
    const noteSuffix = `Carga ajustada por progressão (${match.previousLoadKg}kg → ${match.nextLoadKg}kg; prescrição-base preservada).`;
    return {
      ...ex,
      notes: ex.notes ? `${ex.notes} · ${noteSuffix}` : noteSuffix,
      sets: ex.sets.map((s) => ({
        ...s,
        weightKg: match!.nextLoadKg,
      })),
    };
  });

  if (!changed) return workout;
  return {
    ...workout,
    exercises,
  };
}

/**
 * Avança a linha do tempo da Dupla para uma nova data (ex: dia seguinte numa jornada de 7 dias):
 * - Arquiva a sessão anterior no histórico se houve treino ou conclusão;
 * - Registra alerta técnico de sessão perdida se havia treino planejado e não foi concluído sem proteção;
 * - Carrega a sessão FRESCA do `weeklyPlan` para `targetDate` (preservando a prescrição original —
 *   adaptações temporárias de ontem NUNCA vazam para amanhã!) e aplica cargas aprendidas na próxima sessão;
 * - Atualiza o ciclo de vida da memória (`needs_followup` para limitações).
 */
export function advanceStateToDate(state: GutoState, targetDate: string): GutoState {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(targetDate) || targetDate === state.activeDate) {
    return state;
  }

  let nextHistory = [...(state.workoutHistory ?? [])];
  let nextAlerts = [...(state.coachAlerts ?? [])];
  const prevWorkout = state.workout;
  const prevSummary = calculateWorkoutSummary(prevWorkout);
  const alreadyArchived = nextHistory.some((h) => h.date === prevWorkout.date);

  if (prevWorkout.status !== 'descanso' && prevWorkout.exercises.length > 0 && !alreadyArchived) {
    const wasAdapted =
      prevWorkout.status === 'adaptado' ||
      Boolean(prevWorkout.adaptedForMinutes) ||
      prevWorkout.exercises.some((e) => Boolean(e.adaptedFromName));

    if (prevWorkout.status === 'concluido' || prevSummary.completedSets > 0 || wasAdapted) {
      nextHistory = [
        {
          id: generateDeterministicId('wh'),
          date: prevWorkout.date,
          title: prevWorkout.title,
          status: prevWorkout.status,
          durationMin: prevWorkout.durationMin,
          baseDurationMin: prevWorkout.baseDurationMin,
          adapted: wasAdapted,
          adaptationSummary: prevWorkout.adaptationReason,
          completedSets: prevSummary.completedSets,
          totalSets: prevSummary.totalSets,
          tonnageKg: prevSummary.completedTonnageKg,
          validatedAt: prevWorkout.validatedAt,
        },
        ...nextHistory,
      ].slice(0, 60);
    }

    if (
      prevWorkout.status !== 'concluido' &&
      targetDate > prevWorkout.date &&
      !state.xpProtection.active
    ) {
      nextAlerts = [
        {
          id: generateDeterministicId('calert'),
          date: prevWorkout.date,
          createdAt: new Date().toISOString(),
          kind: 'missed_session' as const,
          originalTitle: prevWorkout.title,
          summary: `Sessão planejada "${prevWorkout.title}" (${prevWorkout.date}) não foi concluída.`,
          appliedChanges: ['Sessão não concluída na data prevista'],
          preservesOriginalPrescription: true,
        },
        ...nextAlerts,
      ].slice(0, 40);
    }
  }

  // Canonical -20 XP penalty when the previous operational day's official mission was NOT completed and NOT protected
  let workingAfterPenalty = state;
  const prevDate = state.activeDate;
  const prevMission = resolveOfficialDailyMission(state, prevDate);
  const canPenalizePrevDay =
    targetDate > prevDate &&
    state.activation.completed &&
    state.pacto.active &&
    !state.xpProtection.active &&
    prevMission.status === 'OPEN' &&
    !(state.xpEventKeys ?? []).includes(`daily_mission:${prevDate}`) &&
    !(state.xpEventKeys ?? []).includes(`daily_mission_miss:${prevDate}`) &&
    !state.validatedWorkoutDates.includes(prevDate);

  let nextDailyMissions = [...(state.dailyMissions ?? [])];
  if (canPenalizePrevDay) {
    const penaltyRes = awardIdempotentXp(
      workingAfterPenalty,
      `daily_mission_miss:${prevDate}`,
      -DAILY_MISSION_MISS_PENALTY,
      prevDate,
      { recordAsPeriodicMerit: true },
    );
    workingAfterPenalty = penaltyRes.nextState;
    const failedMission = {
      ...prevMission,
      status: 'FAILED' as const,
      outcome: 'not_done' as const,
      xpDelta: penaltyRes.appliedDelta,
    };
    nextDailyMissions = [
      failedMission,
      ...nextDailyMissions.filter((m) => m.operationalDay !== prevDate),
    ].slice(0, 60);
  }

  const rawNextWorkout = buildWorkoutSessionForDate(
    workingAfterPenalty.weeklyPlan,
    targetDate,
    workingAfterPenalty.settings.objective,
  );
  const nextWorkout = applyLearnedLoadsToWorkoutSession(
    rawNextWorkout,
    workingAfterPenalty.learnedLoadsByExercise,
  );
  const nextMemories = normalizeMemoriesForDate(workingAfterPenalty.memories, targetDate);

  return {
    ...workingAfterPenalty,
    activeDate: targetDate,
    workout: nextWorkout,
    workoutHistory: nextHistory,
    coachAlerts: nextAlerts,
    dailyMissions: nextDailyMissions,
    memories: nextMemories,
  };
}

/**
 * Ciclo de vida da memória além do calendário simples:
 * - Memórias temporárias efêmeras (ex: "dormiu mal", "sem arroz hoje") expiram após expiresAt.
 * - Limitações físicas temporárias (ex: "dor no ombro") NÃO desaparecem magicamente pelo relógio:
 *   transitam para `needs_followup` para o GUTO verificar se a dor passou antes de encerrar!
 */
export function normalizeMemoriesForDate(
  memories: MemoryEntry[],
  activeDate: string,
): MemoryEntry[] {
  return memories.map((mem) => {
    if (mem.scope !== 'temporary' || mem.status !== 'active') return mem;
    const cutoff = mem.followUpAfter ?? mem.expiresAt;
    if (cutoff && cutoff < activeDate) {
      if (mem.category === 'limitacao') {
        return { ...mem, status: 'needs_followup' };
      }
      return { ...mem, status: 'expired' };
    }
    return mem;
  });
}

export function getMemoriesNeedingFollowUp(state: GutoState): MemoryEntry[] {
  const normalized = normalizeMemoriesForDate(state.memories, state.activeDate);
  return normalized.filter((m) => m.status === 'needs_followup');
}

export function getActiveMemories(
  state: GutoState,
  options?: {
    category?: MemoryCategory;
    scope?: 'permanent' | 'temporary';
    query?: string;
    includeNeedsFollowUp?: boolean;
  },
): MemoryEntry[] {
  const normalized = normalizeMemoriesForDate(state.memories, state.activeDate);
  const q = options?.query ? normalizeText(options.query) : '';

  return normalized.filter((mem) => {
    const isVisible =
      mem.status === 'active' ||
      (options?.includeNeedsFollowUp && mem.status === 'needs_followup');
    if (!isVisible) return false;
    if (options?.category && mem.category !== options.category) return false;
    if (options?.scope && mem.scope !== options.scope) return false;
    if (q) {
      const hay = normalizeText(`${mem.category} ${mem.content}`);
      const tokens = q.split(/\s+/).filter((t) => t.length > 2);
      if (tokens.length > 0 && !tokens.some((tok) => hay.includes(tok))) {
        return false;
      }
    }
    return true;
  });
}

export function adaptWorkoutForMinutes(
  workout: WorkoutSession,
  availableMinutes: number,
): WorkoutSession {
  const clampedMin = Math.max(15, Math.min(120, Math.round(availableMinutes)));
  const baseMin = Math.max(20, workout.baseDurationMin || workout.durationMin || 55);
  const ratio = clampedMin / baseMin;

  const adaptedExercises: WorkoutExercise[] = workout.exercises.map((exercise) => {
    const completedSets = exercise.sets.filter((s) => s.completed);
    const targetSets =
      ratio <= 0.45
        ? Math.max(1, Math.min(2, exercise.sets.length))
        : ratio <= 0.75
          ? Math.max(2, Math.min(exercise.sets.length, Math.round(exercise.sets.length * ratio)))
          : Math.max(
              exercise.sets.length,
              Math.min(5, Math.round(exercise.sets.length * Math.min(1.25, ratio))),
            );

    const nextRest =
      ratio <= 0.5
        ? Math.max(45, Math.round(exercise.restSeconds * 0.6))
        : ratio <= 0.8
          ? Math.max(50, Math.round(exercise.restSeconds * 0.8))
          : exercise.restSeconds;

    let nextSets = exercise.sets.map((s) => ({ ...s }));
    if (nextSets.length > targetSets) {
      const keepCount = Math.max(targetSets, completedSets.length);
      nextSets = nextSets.slice(0, keepCount);
    } else if (nextSets.length < targetSets && nextSets.length > 0) {
      const template = nextSets[nextSets.length - 1];
      while (nextSets.length < targetSets) {
        nextSets.push({
          id: generateDeterministicId('set-adapt'),
          reps: template.reps,
          weightKg: template.weightKg,
          completed: false,
        });
      }
    }

    return {
      ...exercise,
      restSeconds: nextRest,
      sets: nextSets,
    };
  });

  return {
    ...workout,
    durationMin: clampedMin,
    baseDurationMin: baseMin,
    adaptedForMinutes: clampedMin,
    status: workout.status === 'concluido' ? 'concluido' : 'adaptado',
    exercises: adaptedExercises,
  };
}

export function swapWorkoutExercise(
  workout: WorkoutSession,
  params: {
    targetExerciseQuery?: string;
    replacementKbIdOrName: string;
    suggestedWeightKg?: number;
    hasPain?: boolean;
  },
): {
  ok: boolean;
  nextWorkout: WorkoutSession;
  replacedName?: string;
  replacementName?: string;
  appliedWeightKg?: number;
  error?: string;
} {
  const replacementKb = lookupExerciseInKb(params.replacementKbIdOrName);
  if (!replacementKb) {
    return {
      ok: false,
      nextWorkout: workout,
      error: `Alternativa "${params.replacementKbIdOrName}" não encontrada na base de exercícios compatíveis.`,
    };
  }

  let targetIdx = -1;
  if (params.targetExerciseQuery) {
    const q = normalizeText(params.targetExerciseQuery);
    targetIdx = workout.exercises.findIndex(
      (ex) =>
        normalizeText(ex.name).includes(q) ||
        q.includes(normalizeText(ex.name)) ||
        (ex.kbId && normalizeText(ex.kbId) === q),
    );
  }
  if (targetIdx === -1 && workout.activeExerciseId) {
    targetIdx = workout.exercises.findIndex((ex) => ex.id === workout.activeExerciseId);
  }
  if (targetIdx === -1) {
    targetIdx = workout.exercises.findIndex((ex) => ex.sets.some((s) => !s.completed));
  }
  if (targetIdx === -1) {
    return {
      ok: false,
      nextWorkout: workout,
      error: 'Não há exercício pendente identificado nesta sessão para substituir.',
    };
  }

  const original = workout.exercises[targetIdx];
  const sourceKb = lookupExerciseInKb(original.kbId ?? original.name);
  const currentWeightKg =
    original.sets.find((s) => !s.completed)?.weightKg ?? original.sets[0]?.weightKg ?? 0;

  const safeLoad = computeSafeConvertedLoad({
    sourceKb,
    replacementKb,
    currentWeightKg,
    hasPain: Boolean(params.hasPain),
    requestedWeightKg: params.suggestedWeightKg,
  });

  if (!safeLoad.ok) {
    return {
      ok: false,
      nextWorkout: workout,
      error: safeLoad.error ?? 'Carga fora dos limites físicos seguros.',
    };
  }

  const nextExercises = workout.exercises.map((ex, idx) => {
    if (idx !== targetIdx) return ex;
    return {
      ...ex,
      kbId: replacementKb.id,
      name: replacementKb.name,
      muscleGroup: replacementKb.primaryMuscle,
      movementPattern: replacementKb.movementPattern,
      equipment: replacementKb.equipment,
      restSeconds: replacementKb.defaultRestSeconds,
      notes: replacementKb.cue,
      adaptedFromName: ex.adaptedFromName ?? ex.name,
      sets: ex.sets.map((s) =>
        s.completed
          ? s
          : {
              ...s,
              weightKg: safeLoad.weightKg,
            },
      ),
    };
  });

  return {
    ok: true,
    replacedName: original.name,
    replacementName: replacementKb.name,
    appliedWeightKg: safeLoad.weightKg,
    nextWorkout: {
      ...workout,
      status: workout.status === 'concluido' ? 'concluido' : 'adaptado',
      activeExerciseId: original.id,
      exercises: nextExercises,
    },
  };
}

export function getIsoWeekStart(isoDate: string): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  if (!y || !m || !d) return isoDate;
  const dt = new Date(Date.UTC(y, m - 1, d));
  const day = dt.getUTCDay(); // 0=Sun..6=Sat
  const diffToMonday = day === 0 ? -6 : 1 - day;
  dt.setUTCDate(dt.getUTCDate() + diffToMonday);
  return dt.toISOString().slice(0, 10);
}

export function countWorkoutsInIsoWeek(validatedDates: string[], activeDate: string): number {
  const weekStart = getIsoWeekStart(activeDate);
  const uniqueInWeek = new Set(
    validatedDates.filter((d) => typeof d === 'string' && getIsoWeekStart(d) === weekStart),
  );
  return uniqueInWeek.size;
}

export function finalizeWorkoutSession(
  state: GutoState,
): { nextState: GutoState; xpAwarded: number; alreadyValidated: boolean; blockedByProtection: boolean } {
  const alreadyValidated = state.validatedWorkoutDates.includes(state.activeDate);
  const nowIso = new Date().toISOString();
  const completedWorkout: WorkoutSession = {
    ...state.workout,
    status: 'concluido',
    validatedAt: nowIso,
    exercises: state.workout.exercises.map((ex) => ({
      ...ex,
      sets: ex.sets.map((s) => ({ ...s, completed: true })),
    })),
  };

  const summary = calculateWorkoutSummary(completedWorkout);
  const wasAdapted =
    Boolean(completedWorkout.adaptedForMinutes) ||
    completedWorkout.exercises.some((e) => Boolean(e.adaptedFromName));

  const historyEntry: WorkoutHistoryEntry = {
    id: generateDeterministicId('wh'),
    date: state.activeDate,
    title: completedWorkout.title,
    status: 'concluido',
    durationMin: completedWorkout.durationMin,
    baseDurationMin: completedWorkout.baseDurationMin,
    adapted: wasAdapted,
    adaptationSummary: completedWorkout.adaptationReason,
    completedSets: summary.completedSets,
    totalSets: summary.totalSets,
    tonnageKg: summary.completedTonnageKg,
    validatedAt: nowIso,
  };

  const nextHistory = [
    historyEntry,
    ...(state.workoutHistory ?? []).filter((h) => h.date !== state.activeDate),
  ].slice(0, 60);

  let nextState: GutoState = {
    ...state,
    workout: completedWorkout,
    workoutHistory: nextHistory,
    validatedWorkoutDates: alreadyValidated
      ? state.validatedWorkoutDates
      : [...state.validatedWorkoutDates, state.activeDate],
  };

  let xpAwarded = 0;
  let blockedByProtection = state.xpProtection.active;
  if (!alreadyValidated) {
    const outcome: DailyMissionOutcome = wasAdapted ? 'interrupted_adapted' : 'completed';
    const missionRes = completeOfficialDailyMission(nextState, {
      type: 'WORKOUT',
      outcome,
      opportunisticLabel: `Treino adicional: ${completedWorkout.title}`,
      note: wasAdapted ? `Adaptado para ${completedWorkout.durationMin} min` : undefined,
    });
    nextState = missionRes.nextState;
    xpAwarded = missionRes.xpAwarded;
    blockedByProtection = missionRes.blockedByProtection;

    nextState = appendCoachAdaptationAlert(nextState, {
      date: state.activeDate,
      kind: 'workout_completed',
      originalTitle: completedWorkout.title,
      summary: wasAdapted
        ? `Treino concluído com adaptação (${completedWorkout.durationMin} min vs ${completedWorkout.baseDurationMin} min; ${summary.completedSets} séries, ${summary.completedTonnageKg} kg).`
        : `Treino oficial concluído integralmente (${completedWorkout.durationMin} min; ${summary.completedSets} séries, ${summary.completedTonnageKg} kg).`,
      appliedChanges: wasAdapted
        ? [completedWorkout.adaptationReason ?? `Duração ajustada para ${completedWorkout.durationMin} min`]
        : ['Prescrição seguida na íntegra'],
      preservesOriginalPrescription: true,
    });
  }

  return { nextState, xpAwarded, alreadyValidated, blockedByProtection };
}

/**
 * F06 — Invalidação causal em cascata ao cancelar ou remarcar um compromisso confirmado:
 * - Versões antigas deixam de governar imediatamente.
 * - Ações proativas planejadas vinculadas ao compromisso são invalidadas (ou recriadas na nova data).
 * - Proteção de XP atrelada especificamente àquele compromisso é revertida ao cancelar.
 */
export function cancelOrRescheduleCommitmentWithCascade(
  state: GutoState,
  params: {
    commitmentId: string;
    action: 'cancel' | 'reschedule';
    nextDate?: string;
    nextStartTime?: string;
    nextEndTime?: string;
    reason?: string;
  },
): { ok: boolean; nextState: GutoState; invalidatedActionsCount: number; message: string } {
  const target = state.commitments.find((c) => c.id === params.commitmentId);
  if (!target) {
    return {
      ok: false,
      nextState: state,
      invalidatedActionsCount: 0,
      message: 'Compromisso não encontrado.',
    };
  }

  const nowIso = new Date().toISOString();
  const nextCommitments =
    params.action === 'cancel'
      ? state.commitments.map((c) =>
          c.id === target.id
            ? {
                ...c,
                status: 'cancelado' as const,
                notes: params.reason ? `${c.notes ? `${c.notes} | ` : ''}Cancelado: ${params.reason}` : c.notes,
              }
            : c,
        )
      : sortCommitmentsChronologically(
          state.commitments.map((c) =>
            c.id === target.id
              ? {
                  ...c,
                  date: params.nextDate ?? c.date,
                  startTime: params.nextStartTime ?? c.startTime,
                  endTime: params.nextEndTime ?? c.endTime,
                }
              : c,
          ),
        );

  let invalidatedActionsCount = 0;
  const existingPlanned = Array.isArray(state.proactivePlannedActions)
    ? state.proactivePlannedActions
    : [];
  let nextPlanned: ProactivePlannedAction[] = existingPlanned.map((act) => {
    if (act.commitmentId === target.id && act.status === 'planned') {
      invalidatedActionsCount += 1;
      return {
        ...act,
        status: 'invalidated',
        resolvedAt: nowIso,
        invalidationReason:
          params.action === 'cancel'
            ? `Compromisso "${target.title}" cancelado — intervenção proativa dependente anulada.`
            : `Compromisso "${target.title}" remarcado para ${params.nextDate ?? target.date}.`,
      };
    }
    return act;
  });

  if (params.action === 'reschedule') {
    const newDate = params.nextDate ?? target.date;
    const rescheduledActions: ProactivePlannedAction[] = [
      {
        id: generateDeterministicId('pact'),
        commitmentId: target.id,
        kind: 'pre_event_prep',
        scheduledDate: shiftIsoDate(newDate, -1),
        summary: `Preparação pré-evento para "${target.title}" (${newDate}).`,
        status: 'planned',
        createdAt: nowIso,
      },
      {
        id: generateDeterministicId('pact'),
        commitmentId: target.id,
        kind: 'post_event_outcome',
        scheduledDate: shiftIsoDate(newDate, 1),
        summary: `Verificar desfecho real após "${target.title}" (${newDate}).`,
        status: 'planned',
        createdAt: nowIso,
      },
    ];
    nextPlanned = [...rescheduledActions, ...nextPlanned].slice(0, 80);
  }

  // Clear stale handledTriggerKeys bound to this commitment so rescheduled events re-evaluate cleanly
  const nextHandledKeys = (state.proactive?.handledTriggerKeys ?? []).filter(
    (k) => !k.includes(target.id),
  );

  // If XP protection was activated specifically for this cancelled trip/commitment, revert it cleanly
  const shouldRevertProtection =
    params.action === 'cancel' &&
    state.xpProtection.active &&
    Boolean(state.xpProtection.reason) &&
    normalizeText(state.xpProtection.reason ?? '').includes(normalizeText(target.title).slice(0, 12));

  const nextXpProtection = shouldRevertProtection
    ? { active: false, reason: undefined, activatedAt: undefined, reviewAfterDate: undefined }
    : state.xpProtection;

  const updated = appendDecisionAudit(
    {
      ...state,
      commitments: nextCommitments,
      proactivePlannedActions: nextPlanned,
      xpProtection: nextXpProtection,
      proactive: {
        ...state.proactive,
        handledTriggerKeys: nextHandledKeys,
      },
    },
    {
      toolName: params.action === 'cancel' ? 'cancel_commitment_cascade' : 'reschedule_commitment_cascade',
      humanLabel: params.action === 'cancel' ? 'Compromisso cancelado (cascata)' : 'Compromisso remarcado (cascata)',
      summary:
        params.action === 'cancel'
          ? `"${target.title}" cancelado; ${invalidatedActionsCount} ação(ões) proativa(s) dependente(s) invalidada(s).`
          : `"${target.title}" movido para ${params.nextDate ?? target.date}; ações dependentes atualizadas.`,
      ok: true,
      timestamp: nowIso,
      xpAwarded: 0,
    },
  );

  return {
    ok: true,
    nextState: updated,
    invalidatedActionsCount,
    message:
      params.action === 'cancel'
        ? `Compromisso "${target.title}" cancelado e ações dependentes invalidadas.`
        : `Compromisso "${target.title}" remarcado para ${params.nextDate ?? target.date}.`,
  };
}

/**
 * Executa uma proposta previamente negociada APENAS mediante aprovação explícita do usuário.
 */
export function commitProposal(
  state: GutoState,
  proposalId: string,
): { ok: boolean; nextState: GutoState; message: string } {
  const proposal = state.proposals.find((p) => p.id === proposalId);
  if (!proposal) {
    return { ok: false, nextState: state, message: 'Proposta não encontrada.' };
  }
  if (proposal.status !== 'pending') {
    return {
      ok: false,
      nextState: state,
      message: `Esta proposta já foi ${proposal.status === 'approved' ? 'confirmada' : 'recusada'}.`,
    };
  }

  const nowIso = new Date().toISOString();
  const payload = proposal.payload;
  let working: GutoState = {
    ...state,
    proposals: state.proposals.map((p) =>
      p.id === proposalId ? { ...p, status: 'approved', resolvedAt: nowIso } : p,
    ),
  };

  if (proposal.type === 'schedule_commitment') {
    const title = String(payload.title ?? '').trim();
    const date = String(payload.date ?? state.activeDate);
    const startTime = String(payload.startTime ?? '09:00');
    const endTime = String(payload.endTime ?? '10:00');
    const category = (payload.category as CommitmentCategory) ?? 'pessoal';
    const priority = (payload.priority as CommitmentPriority) ?? 'alta';
    const notes = typeof payload.notes === 'string' ? payload.notes : undefined;

    if (!title || parseTimeToMinutes(startTime) === null || parseTimeToMinutes(endTime) === null) {
      return { ok: false, nextState: state, message: 'Dados inválidos na proposta de compromisso.' };
    }

    const newItem: Commitment = {
      id: generateDeterministicId('cmt'),
      date,
      startTime,
      endTime,
      title,
      category,
      priority,
      status: 'pendente',
      notes,
      source: 'guto',
    };

    const linkedPlanned: ProactivePlannedAction[] = [
      {
        id: generateDeterministicId('pact'),
        commitmentId: newItem.id,
        kind: 'pre_event_prep',
        scheduledDate: shiftIsoDate(newItem.date, -1),
        summary: `Preparação pré-evento para "${newItem.title}" (${newItem.date}).`,
        status: 'planned',
        createdAt: nowIso,
      },
      {
        id: generateDeterministicId('pact'),
        commitmentId: newItem.id,
        kind: 'post_event_outcome',
        scheduledDate: shiftIsoDate(newItem.date, 1),
        summary: `Verificar desfecho real após "${newItem.title}" (${newItem.date}).`,
        status: 'planned',
        createdAt: nowIso,
      },
    ];

    working = {
      ...working,
      commitments: sortCommitmentsChronologically([...working.commitments, newItem]),
      proactivePlannedActions: [...linkedPlanned, ...(working.proactivePlannedActions ?? [])].slice(0, 80),
    };
    // Agendar compromisso na agenda NÃO gera XP artificial
    working = appendDecisionAudit(working, {
      toolName: 'commit_proposal',
      humanLabel: 'Compromisso confirmado',
      summary: `${newItem.title} confirmado no Percurso (${newItem.date} · ${newItem.startTime}–${newItem.endTime}).`,
      ok: true,
      timestamp: nowIso,
      xpAwarded: 0,
    });
    return {
      ok: true,
      nextState: working,
      message: `Confirmado: "${newItem.title}" salvo no Percurso (${newItem.date}).`,
    };
  }

  if (proposal.type === 'reschedule_commitment') {
    const commitmentId = typeof payload.commitmentId === 'string' ? payload.commitmentId : '';
    const titleQuery = typeof payload.title === 'string' ? normalizeText(payload.title) : '';
    const nextDate = typeof payload.date === 'string' ? payload.date : undefined;
    const nextStart = typeof payload.startTime === 'string' ? payload.startTime : undefined;
    const nextEnd = typeof payload.endTime === 'string' ? payload.endTime : undefined;
    const isCancel = payload.cancel === true || payload.status === 'cancelado';

    const target = working.commitments.find(
      (c) => (commitmentId && c.id === commitmentId) || (titleQuery && normalizeText(c.title).includes(titleQuery)),
    );
    if (!target) {
      return { ok: false, nextState: state, message: 'Compromisso original não encontrado para atualizar.' };
    }

    const cascaded = cancelOrRescheduleCommitmentWithCascade(working, {
      commitmentId: target.id,
      action: isCancel ? 'cancel' : 'reschedule',
      nextDate,
      nextStartTime: nextStart,
      nextEndTime: nextEnd,
    });
    return {
      ok: cascaded.ok,
      nextState: cascaded.nextState,
      message: cascaded.message,
    };
  }

  if (proposal.type === 'update_official_diet') {
    const mealCategory = (payload.mealCategory as MealCategory) ?? 'almoco';
    const originalFoodQuery = String(payload.originalFood ?? '');
    const substituteFoodQuery = String(payload.substituteFood ?? '');
    const substituteGrams = Number(payload.substituteGrams ?? 0);

    const subFood = lookupFoodInTable(substituteFoodQuery);
    if (!subFood || !Number.isFinite(substituteGrams) || substituteGrams <= 0) {
      return { ok: false, nextState: state, message: 'Substituição alimentar inválida.' };
    }

    const slotFound = working.dietPlan.slots.find((s) => s.category === mealCategory);
    const originalItem = slotFound?.items.find(
      (item) =>
        normalizeText(item.name).includes(normalizeText(originalFoodQuery)) ||
        item.foodKey === originalFoodQuery,
    );
    if (!originalItem) {
      return {
        ok: false,
        nextState: state,
        message: `Alimento "${originalFoodQuery}" não encontrado no slot ${mealCategory} da dieta oficial.`,
      };
    }

    const newMacros = computeMacrosForGrams(subFood, substituteGrams);
    const bounds = validateNutritionalPortionBounds({
      originalGrams: originalItem.grams,
      substituteGrams: newMacros.grams,
      originalCalories: originalItem.calories,
      substituteCalories: newMacros.calories,
    });
    if (!bounds.ok) {
      return {
        ok: false,
        nextState: state,
        message: bounds.error ?? 'Porção substituta fora dos limites nutricionais seguros.',
      };
    }

    const nextSlots = working.dietPlan.slots.map((slot) => {
      if (slot.category !== mealCategory) return slot;
      return {
        ...slot,
        items: slot.items.map((item) =>
          item.id === originalItem.id
            ? {
                ...item,
                foodKey: subFood.key,
                name: subFood.name,
                grams: newMacros.grams,
                calories: newMacros.calories,
                proteinGrams: Math.round(newMacros.proteinGrams),
                carbsGrams: Math.round(newMacros.carbsGrams),
                fatGrams: Math.round(newMacros.fatGrams),
              }
            : item,
        ),
      };
    });

    working = {
      ...working,
      dietPlan: {
        ...working.dietPlan,
        updatedAt: nowIso,
        slots: nextSlots,
      },
    };
    working = appendDecisionAudit(working, {
      toolName: 'commit_proposal',
      humanLabel: 'Dieta oficial atualizada',
      summary: `Substituição permanente aplicada: ${subFood.name} (${newMacros.grams}g) no ${mealCategory}.`,
      ok: true,
      timestamp: nowIso,
    });
    return {
      ok: true,
      nextState: working,
      message: `Dieta oficial atualizada com ${subFood.name} (${newMacros.grams}g).`,
    };
  }

  if (proposal.type === 'save_permanent_memory') {
    const content = String(payload.content ?? '').trim();
    const category = (payload.category as MemoryCategory) ?? 'ambiente';
    const supersedesQuery = typeof payload.supersedesQuery === 'string' ? normalizeText(payload.supersedesQuery) : '';

    if (!content) {
      return { ok: false, nextState: state, message: 'Conteúdo da memória permanente vazio.' };
    }

    const newId = generateDeterministicId('mem');
    const updatedMemories = working.memories.map((m) => {
      if (
        m.status === 'active' &&
        supersedesQuery &&
        normalizeText(m.content).includes(supersedesQuery)
      ) {
        return { ...m, status: 'superseded' as const, supersededById: newId };
      }
      return m;
    });

    const newMemory: MemoryEntry = {
      id: newId,
      category,
      scope: 'permanent',
      status: 'active',
      content,
      createdAt: nowIso,
      pinned: true,
      source: 'guto',
    };

    working = {
      ...working,
      memories: [newMemory, ...updatedMemories],
      settings:
        category === 'ambiente'
          ? { ...working.settings, gymEnvironment: content }
          : working.settings,
    };
    working = appendDecisionAudit(working, {
      toolName: 'commit_proposal',
      humanLabel: 'Memória permanente atualizada',
      summary: content,
      ok: true,
      timestamp: nowIso,
    });
    return { ok: true, nextState: working, message: 'Memória permanente confirmada.' };
  }

  if (proposal.type === 'update_settings') {
    const nextSettings = { ...working.settings };
    if (typeof payload.dailyCalories === 'number' && payload.dailyCalories >= 1000 && payload.dailyCalories <= 6500) {
      nextSettings.dailyCalories = Math.round(payload.dailyCalories);
    }
    if (typeof payload.proteinGrams === 'number' && payload.proteinGrams >= 40 && payload.proteinGrams <= 400) {
      nextSettings.proteinGrams = Math.round(payload.proteinGrams);
    }
    if (typeof payload.waterMl === 'number' && payload.waterMl >= 1000 && payload.waterMl <= 8000) {
      nextSettings.waterMl = Math.round(payload.waterMl);
    }
    if (typeof payload.gymEnvironment === 'string' && payload.gymEnvironment.trim()) {
      nextSettings.gymEnvironment = payload.gymEnvironment.trim();
    }
    if (
      typeof payload.objective === 'string' &&
      ['hipertrofia', 'recomposicao', 'definicao', 'performance'].includes(payload.objective)
    ) {
      nextSettings.objective = payload.objective as FitnessObjective;
    }

    working = { ...working, settings: nextSettings };
    working = appendDecisionAudit(working, {
      toolName: 'commit_proposal',
      humanLabel: 'Metas atualizadas',
      summary: proposal.summary,
      ok: true,
      timestamp: nowIso,
    });
    return { ok: true, nextState: working, message: 'Configurações atualizadas com sucesso.' };
  }

  if (proposal.type === 'update_weekly_plan') {
    const updatedDays = Array.isArray(payload.days) ? (payload.days as WeeklyPlanDay[]) : null;
    if (!updatedDays || updatedDays.length === 0) {
      return { ok: false, nextState: state, message: 'Dias do plano semanal inválidos.' };
    }
    const nextPlan: WeeklyTrainingPlan = {
      ...working.weeklyPlan,
      updatedAt: nowIso,
      days: working.weeklyPlan.days.map((existing) => {
        const replacement = updatedDays.find((u) => u.dayOfWeek === existing.dayOfWeek);
        return replacement ? { ...existing, ...replacement } : existing;
      }),
    };
    const nextTodayWorkout =
      working.workout.status === 'concluido'
        ? working.workout
        : buildWorkoutSessionForDate(nextPlan, working.activeDate, working.settings.objective);

    working = {
      ...working,
      weeklyPlan: nextPlan,
      workout: nextTodayWorkout,
    };
    working = appendDecisionAudit(working, {
      toolName: 'commit_proposal',
      humanLabel: 'Semana de treino atualizada',
      summary: proposal.summary,
      ok: true,
      timestamp: nowIso,
    });
    return { ok: true, nextState: working, message: 'Planejamento semanal atualizado.' };
  }

  return { ok: false, nextState: state, message: 'Tipo de proposta não suportado.' };
}

export function rejectProposal(state: GutoState, proposalId: string): GutoState {
  const nowIso = new Date().toISOString();
  return {
    ...state,
    proposals: state.proposals.map((p) =>
      p.id === proposalId && p.status === 'pending'
        ? { ...p, status: 'rejected', resolvedAt: nowIso }
        : p,
    ),
  };
}

/**
 * Calcula metas reais de calorias, macronutrientes e hidratação via Mifflin-St Jeor
 * a partir da Calibragem Inicial (Tela 05), reconstrói o plano semanal de treino e o
 * plano alimentar demonstrativo adequados ao perfil, e garante que uma nova Dupla
 * NUNCA herde dados fictícios de Lucas (0 XP, zero refeições/compromissos/memórias antigas).
 */
export function applyInitialCalibration(
  state: GutoState,
  calibration: BodyCalibration,
  objective: FitnessObjective,
): GutoState {
  const weight = Math.max(35, Math.min(240, Number(calibration.weightKg) || 75));
  const height = Math.max(120, Math.min(230, Number(calibration.heightCm) || 175));
  const age = Math.max(14, Math.min(95, Math.round(Number(calibration.age) || 26)));

  const bmr =
    calibration.sex === 'feminino'
      ? 10 * weight + 6.25 * height - 5 * age - 161
      : 10 * weight + 6.25 * height - 5 * age + 5;

  const activityMultiplier =
    calibration.fitnessLevel === 'parado'
      ? 1.32
      : calibration.fitnessLevel === 'voltando'
        ? 1.45
        : calibration.fitnessLevel === 'avancado'
          ? 1.68
          : 1.55;

  const tdee = bmr * activityMultiplier;
  const objectiveOffset =
    objective === 'definicao'
      ? -350
      : objective === 'hipertrofia'
        ? 250
        : objective === 'performance'
          ? 180
          : 0;

  const dailyCalories = Math.max(1350, Math.round((tdee + objectiveOffset) / 10) * 10);
  const proteinGrams = Math.round(weight * (objective === 'definicao' ? 2.1 : 1.9));
  const fatGrams = Math.round(weight * 0.8);
  const remainingKcal = Math.max(200, dailyCalories - proteinGrams * 4 - fatGrams * 9);
  const carbsGrams = Math.round(remainingKcal / 4);
  const waterMl = Math.max(2000, Math.round((weight * 35) / 100) * 100);

  const nowIso = new Date().toISOString();
  const isFreshBirth = !state.activation.completed;
  const nextMemories: MemoryEntry[] = isFreshBirth ? [] : [...state.memories];

  const upsertMemory = (category: MemoryCategory, rawValue: string, formatted: string, marker: string) => {
    const cleanVal = normalizeText(rawValue);
    if (!cleanVal) return;
    const exists = nextMemories.some(
      (m) =>
        m.status === 'active' &&
        m.category === category &&
        (normalizeText(m.content).includes(cleanVal) || cleanVal.includes(normalizeText(m.content))),
    );
    if (!exists) {
      nextMemories.unshift({
        id: generateDeterministicId(`mem-${marker}`),
        category,
        scope: 'permanent',
        status: 'active',
        content: formatted,
        createdAt: nowIso,
        pinned: true,
        source: 'manual',
      });
    }
  };

  if (!calibration.eatsEverything && calibration.dietaryRestrictions.trim()) {
    upsertMemory(
      'restricao',
      calibration.dietaryRestrictions,
      `Restrição alimentar: ${calibration.dietaryRestrictions.trim()}.`,
      'rest',
    );
  }
  if (calibration.limitations.trim()) {
    upsertMemory(
      'limitacao',
      calibration.limitations,
      `Limitação informada na calibragem: ${calibration.limitations.trim()}.`,
      'lim',
    );
  }
  if (calibration.trainingLocation.trim()) {
    upsertMemory(
      'ambiente',
      calibration.trainingLocation,
      `Local padrão de treino: ${calibration.trainingLocation.trim()}.`,
      'env',
    );
  }
  upsertMemory(
    'objetivo',
    objective,
    `Objetivo principal: ${objective} (${calibration.fitnessLevel}, ${weight} kg, ${height} cm, ${age} anos).`,
    'obj',
  );

  // Preserva prescrição do Coach caso já exista um plano oficial do estúdio para este aluno!
  const hasCoachPlan = state.weeklyPlan?.prescribedBy === 'coach';
  const nextWeeklyPlan = hasCoachPlan
    ? state.weeklyPlan
    : buildPersonalizedWeeklyPlan({
        calibration,
        objective,
        language: state.settings.language,
      });

  const nextWorkout = buildWorkoutSessionForDate(nextWeeklyPlan, state.activeDate, objective);
  const nextDietPlan = buildPersonalizedDietPlan({
    calibration,
    settings: {
      dailyCalories,
      proteinGrams,
      carbsGrams,
      fatGrams,
      language: state.settings.language,
    },
  });

  return {
    ...state,
    duoCreatedAt: isFreshBirth ? state.activeDate : state.duoCreatedAt,
    activation: {
      ...state.activation,
      calibration,
    },
    settings: {
      ...state.settings,
      objective,
      dailyCalories,
      proteinGrams,
      carbsGrams,
      fatGrams,
      waterMl,
      gymEnvironment: calibration.trainingLocation.trim() || state.settings.gymEnvironment,
    },
    weeklyPlan: nextWeeklyPlan,
    workout: nextWorkout,
    dietPlan: nextDietPlan,
    memories: nextMemories,
    ...(isFreshBirth
      ? {
          meals: [],
          waterByDate: {},
          commitments: [],
          proposals: [],
          messages: [],
          workoutHistory: [],
          coachAlerts: [],
          xpTotal: 0,
          xpByDate: {},
          xpEventKeys: [],
          validatedWorkoutDates: [],
          decisionLog: [],
          proactive: { handledTriggerKeys: [], queuedPushOutbox: [] },
        }
      : {}),
  };
}

/**
 * Confirma o Pacto (Tela 06 — Pressione e Segure) e desbloqueia a Fase 2 do aplicativo.
 * Aceita uma mensagem real gerada pelo Gemini (`customIntroMessage`) para que o primeiro
 * contato seja genuinamente individualizado (sem frase genérica fixa).
 */
export function completeActivationPacto(
  state: GutoState,
  customIntroMessage?: string,
): GutoState {
  const nowIso = new Date().toISOString();
  const partner = state.settings.userName.trim() || 'Parceiro';
  const lang = state.settings.language;
  const weekday = getLocalizedWeekdayName(state.activeDate, lang);
  const lim = state.activation.calibration.limitations.trim();

  const fallbackIntro =
    lang === 'it-IT'
      ? `Ehi ${partner}, eccomi qui. Oggi è ${weekday}${state.workout.status === 'descanso' ? ' — giorno più leggero per partire bene.' : ` e abbiamo "${state.workout.title}" già tarato su di te.`}${lim ? ` Tengo d'occhio ${lim.toLowerCase()}.` : ''} Com'è messa la tua settimana?`
      : lang === 'en-US'
        ? `Hey ${partner}, I'm here. It's ${weekday}${state.workout.status === 'descanso' ? ' — easy start today.' : ` and we've got "${state.workout.title}" lined up for you.`}${lim ? ` I'm keeping ${lim.toLowerCase()} in mind.` : ''} How's the rest of your week looking?`
        : `Fala ${partner}, tô aqui. Hoje é ${weekday}${state.workout.status === 'descanso' ? ' — dia leve pra gente organizar o terreno.' : ` e já deixei "${state.workout.title}" alinhado pro teu perfil.`}${lim ? ` Já tô de olho em ${lim.toLowerCase()}.` : ''} Como tá o resto da tua semana?`;

  const introMessage = {
    id: generateDeterministicId('msg-pacto'),
    role: 'guto' as const,
    content: customIntroMessage?.trim() || fallbackIntro,
    timestamp: nowIso,
  };

  const cal = state.activation.calibration;
  const tz =
    state.timezone ?? inferTimeZoneFromLocation(cal.country, cal.city, state.settings.language);

  let seededFacts = Array.isArray(state.operationalFacts) ? [...state.operationalFacts] : [];
  const seedFact = (
    factType: NonNullable<GutoState['operationalFacts']>[number]['factType'],
    canonicalKey: string,
    summary: string,
    value: Record<string, unknown> = {},
  ) => {
    seededFacts = upsertOperationalFact({
      existingFacts: seededFacts,
      factType,
      canonicalKey,
      summary,
      value,
      scope: 'profile',
      activeDate: state.activeDate,
      source: 'calibration',
      newId: generateDeterministicId('fact-cal'),
      nowIso,
    }).facts;
  };

  seedFact('GOAL', state.settings.objective, `Objetivo principal: ${state.settings.objective}`, {
    code: state.settings.objective,
  });
  seedFact('BODY_WEIGHT', 'body_weight', `${cal.weightKg} kg`, { weightKg: cal.weightKg });
  seedFact('EXPERIENCE_LEVEL', cal.fitnessLevel, `Nível de treino: ${cal.fitnessLevel}`, {
    level: cal.fitnessLevel,
  });
  if (cal.trainingLocation.trim()) {
    seedFact('LOCATION', 'training_location', cal.trainingLocation.trim(), {
      location: cal.trainingLocation.trim(),
    });
  }
  const parsedFoodRestrictions =
    !cal.eatsEverything && cal.dietaryRestrictions.trim()
      ? mergeStructuredFoodRestrictions(
          state.foodRestrictions,
          parseNaoComoRestrictions(cal.dietaryRestrictions, 'calibration', nowIso),
          nowIso,
        )
      : state.foodRestrictions ?? [];

  for (const fr of parsedFoodRestrictions) {
    if (fr.status === 'confirmed') {
      seedFact(
        fr.classification === 'allergy' || fr.classification === 'intolerance'
          ? 'FOOD_CONSTRAINT'
          : 'FOOD_EXCLUSION',
        `food_${fr.normalizedTarget}`,
        `${fr.normalizedTarget} (${fr.classification})`,
        {
          target: fr.normalizedTarget,
          classification: fr.classification,
          rawText: fr.rawText,
        },
      );
    }
  }
  if (cal.limitations.trim()) {
    seedFact('PHYSICAL_CONSTRAINT', 'calibration_physical_limitation', cal.limitations.trim(), {
      limitation: cal.limitations.trim(),
    });
  }

  let withPacto: GutoState = {
    ...state,
    duoName: state.duoName?.trim() || `GUTO & ${partner}`,
    timezone: tz,
    duoCreatedAt: state.duoCreatedAt ?? state.activeDate,
    relationshipLifecycle: recordOfficialUserPresence(
      state.relationshipLifecycle,
      state.activeDate,
      nowIso,
    ),
    operationalFacts: seededFacts,
    foodRestrictions: parsedFoodRestrictions,
    activation: {
      ...state.activation,
      completed: true,
      currentStep: 6,
    },
    pacto: {
      signedAt: state.activeDate,
      statement: 'Presença real, verdade sem desculpas e constância no ritmo da vida real.',
      active: true,
    },
    messages: [introMessage],
  };

  // Regra canônica do produto: ao selar o Pacto, a Dupla nasce com reserva inicial de +100 XP (buffer),
  // que NÃO infla o mérito diário/semanal/mensal na Arena nem conta como streak fictício.
  if (!withPacto.xpEventKeys.includes('pacto:initial_reserve') && withPacto.xpTotal === 0) {
    const reserveRes = awardIdempotentXp(
      withPacto,
      'pacto:initial_reserve',
      PACTO_INITIAL_XP_RESERVE,
      state.activeDate,
      { recordAsPeriodicMerit: false },
    );
    withPacto = {
      ...reserveRes.nextState,
      pactoBufferDate: state.activeDate,
    };
  }

  return appendDecisionAudit(withPacto, {
    toolName: 'pacto_dupla',
    humanLabel: 'Pacto firmado',
    summary: `Pacto da Dupla ${withPacto.duoName} ativado com reserva inicial de ${PACTO_INITIAL_XP_RESERVE} XP.`,
    ok: true,
    timestamp: nowIso,
  });
}

/**
 * Atualiza calibragem operacional a partir de Configurações, Chat ou Painel Autorizado:
 * - Reinterpreta "NÃO COMO" individualmente em `foodRestrictions` (preservando pendências/contradições).
 * - Atualiza fatos operacionais e fuso/mercado (país/cidade separado do idioma).
 * - Se o plano atual for de autoria profissional protegida, NÃO sobrescreve silenciosamente — marca `needsProfessionalReview`.
 */
export function updateCalibrationProfileAndReevaluate(
  state: GutoState,
  patch: Partial<BodyCalibration> & { objective?: FitnessObjective; userName?: string },
  source: 'calibration' | 'chat' | 'settings' | 'studio' = 'settings',
): GutoState {
  const nowIso = new Date().toISOString();
  const prevCal = state.activation.calibration;
  const nextCal: BodyCalibration = {
    ...prevCal,
    ...patch,
    eatsEverything:
      patch.dietaryRestrictions !== undefined
        ? patch.dietaryRestrictions.trim().length === 0
        : patch.eatsEverything ?? prevCal.eatsEverything,
  };
  const nextObjective = patch.objective ?? state.settings.objective;
  const nextUserName = patch.userName?.trim() || state.settings.userName;
  const nextTz = inferTimeZoneFromLocation(
    nextCal.country,
    nextCal.city,
    state.settings.language,
  );

  // Re-parse single "NÃO COMO" into individual structured items
  const nextFoodRestrictions = nextCal.eatsEverything
    ? (state.foodRestrictions ?? []).map((r) => ({ ...r, status: 'retracted' as const, retractedAt: nowIso }))
    : parseNaoComoRestrictions(nextCal.dietaryRestrictions, source, nowIso);

  let nextFacts = Array.isArray(state.operationalFacts) ? [...state.operationalFacts] : [];
  const syncFact = (
    factType: NonNullable<GutoState['operationalFacts']>[number]['factType'],
    canonicalKey: string,
    summary: string,
    value: Record<string, unknown>,
  ) => {
    nextFacts = upsertOperationalFact({
      existingFacts: nextFacts,
      factType,
      canonicalKey,
      summary,
      value,
      scope: 'profile',
      activeDate: state.activeDate,
      source: source === 'chat' ? 'user_declared' : 'calibration',
      newId: generateDeterministicId('fact-upd'),
      nowIso,
    }).facts;
  };

  syncFact('GOAL', nextObjective, `Objetivo principal: ${nextObjective}`, { code: nextObjective });
  syncFact('BODY_WEIGHT', 'body_weight', `${nextCal.weightKg} kg`, { weightKg: nextCal.weightKg });
  syncFact('EXPERIENCE_LEVEL', nextCal.fitnessLevel, `Nível de treino: ${nextCal.fitnessLevel}`, {
    level: nextCal.fitnessLevel,
  });
  if (nextCal.trainingLocation.trim() || nextCal.city?.trim() || nextCal.country?.trim()) {
    syncFact(
      'LOCATION',
      'profile_location',
      [nextCal.trainingLocation, nextCal.city, nextCal.country].filter(Boolean).join(' · '),
      {
        trainingLocation: nextCal.trainingLocation,
        city: nextCal.city,
        country: nextCal.country,
      },
    );
  }
  if (nextCal.limitations.trim()) {
    syncFact('PHYSICAL_CONSTRAINT', 'calibration_physical_limitation', nextCal.limitations.trim(), {
      limitation: nextCal.limitations.trim(),
    });
  }
  for (const fr of nextFoodRestrictions) {
    if (fr.status === 'confirmed') {
      syncFact(
        fr.classification === 'allergy' || fr.classification === 'intolerance'
          ? 'FOOD_CONSTRAINT'
          : 'FOOD_EXCLUSION',
        `food_${fr.normalizedTarget}`,
        `${fr.normalizedTarget} (${fr.classification})`,
        { target: fr.normalizedTarget, classification: fr.classification, rawText: fr.rawText },
      );
    }
  }

  const materialChange =
    nextObjective !== state.settings.objective ||
    nextCal.weightKg !== prevCal.weightKg ||
    nextCal.heightCm !== prevCal.heightCm ||
    nextCal.age !== prevCal.age ||
    nextCal.fitnessLevel !== prevCal.fitnessLevel ||
    nextCal.trainingLocation !== prevCal.trainingLocation ||
    nextCal.limitations !== prevCal.limitations ||
    nextCal.dietaryRestrictions !== prevCal.dietaryRestrictions ||
    nextCal.country !== prevCal.country ||
    nextCal.city !== prevCal.city;

  const isProWorkout =
    state.weeklyPlan.prescribedBy === 'coach' || state.weeklyPlan.lockedByProfessional;
  const isProDiet =
    state.dietPlan.prescribedBy === 'nutritionist' || state.dietPlan.lockedByProfessional;

  const nextWeeklyPlan =
    materialChange && isProWorkout
      ? {
          ...state.weeklyPlan,
          needsProfessionalReview: true,
          reviewReason: 'Perfil/calibragem do aluno atualizado — revisar prescrição de treino.',
        }
      : materialChange &&
          (nextObjective !== state.settings.objective ||
            nextCal.fitnessLevel !== prevCal.fitnessLevel ||
            nextCal.limitations !== prevCal.limitations)
        ? buildPersonalizedWeeklyPlan({
            calibration: nextCal,
            objective: nextObjective,
            language: state.settings.language,
          })
        : state.weeklyPlan;

  const nextDietPlan =
    materialChange && isProDiet
      ? {
          ...state.dietPlan,
          needsProfessionalReview: true,
          reviewReason: 'Perfil/restrições alimentares atualizados — revisar prescrição nutricional.',
        }
      : state.dietPlan;

  return appendDecisionAudit(
    {
      ...state,
      timezone: nextTz,
      settings: {
        ...state.settings,
        userName: nextUserName,
        objective: nextObjective,
        gymEnvironment: nextCal.trainingLocation || state.settings.gymEnvironment,
      },
      activation: {
        ...state.activation,
        calibration: nextCal,
      },
      operationalFacts: nextFacts,
      foodRestrictions: nextFoodRestrictions,
      weeklyPlan: nextWeeklyPlan,
      dietPlan: nextDietPlan,
    },
    {
      toolName: 'update_calibration_profile',
      humanLabel: 'Perfil operacional atualizado',
      summary: `Perfil sincronizado (${source}): ${nextFoodRestrictions.length} restrição(ões) estruturada(s), objetivo ${nextObjective}.`,
      ok: true,
      timestamp: nowIso,
      xpAwarded: 0,
    },
  );
}

export function parseTimeToMinutes(hhmm: string): number | null {
  if (typeof hhmm !== 'string') return null;
  const match = TIME_PATTERN.exec(hhmm.trim());
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  return hours * 60 + minutes;
}

export function formatMinutesToTime(totalMinutes: number): string {
  const clamped = Math.max(0, Math.min(23 * 60 + 59, Math.round(totalMinutes)));
  const hours = Math.floor(clamped / 60);
  const minutes = clamped % 60;
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
}

export function generateDeterministicId(prefix: string): string {
  const random = Math.random().toString(36).slice(2, 8);
  return `${prefix}-${Date.now().toString(36)}-${random}`;
}

export function calculateNutritionSummary(
  state: GutoState,
  date: string = state.activeDate,
): NutritionSummary {
  const dayMeals = state.meals.filter((m) => m.date === date);
  const calories = dayMeals.reduce((acc, m) => acc + m.calories, 0);
  const proteinGrams = dayMeals.reduce((acc, m) => acc + m.proteinGrams, 0);
  const carbsGrams = dayMeals.reduce((acc, m) => acc + m.carbsGrams, 0);
  const fatGrams = dayMeals.reduce((acc, m) => acc + m.fatGrams, 0);
  const waterMl = state.waterByDate[date] ?? 0;

  const dailyCalories = Math.max(1, state.settings.dailyCalories);
  const proteinGoal = Math.max(1, state.settings.proteinGrams);
  const waterGoal = Math.max(1, state.settings.waterMl);

  return {
    calories,
    proteinGrams,
    carbsGrams,
    fatGrams,
    waterMl,
    remainingCalories: state.settings.dailyCalories - calories,
    remainingProtein: state.settings.proteinGrams - proteinGrams,
    remainingWaterMl: state.settings.waterMl - waterMl,
    caloriePct: Math.min(150, Math.round((calories / dailyCalories) * 100)),
    proteinPct: Math.min(150, Math.round((proteinGrams / proteinGoal) * 100)),
    waterPct: Math.min(150, Math.round((waterMl / waterGoal) * 100)),
    mealCount: dayMeals.length,
  };
}

export function calculateWorkoutSummary(workout: WorkoutSession): WorkoutSummary {
  let totalSets = 0;
  let completedSets = 0;
  let completedTonnageKg = 0;
  let plannedTonnageKg = 0;

  for (const exercise of workout.exercises) {
    for (const set of exercise.sets) {
      totalSets += 1;
      const setVolume = set.reps * set.weightKg;
      plannedTonnageKg += setVolume;
      if (set.completed) {
        completedSets += 1;
        completedTonnageKg += setVolume;
      }
    }
  }

  return {
    totalExercises: workout.exercises.length,
    totalSets,
    completedSets,
    completionPct: totalSets > 0 ? Math.round((completedSets / totalSets) * 100) : 0,
    completedTonnageKg: Math.round(completedTonnageKg),
    plannedTonnageKg: Math.round(plannedTonnageKg),
  };
}

export function sortCommitmentsChronologically(commitments: Commitment[]): Commitment[] {
  return [...commitments].sort((a, b) => {
    if (a.date !== b.date) return a.date.localeCompare(b.date);
    const startA = parseTimeToMinutes(a.startTime) ?? 0;
    const startB = parseTimeToMinutes(b.startTime) ?? 0;
    if (startA !== startB) return startA - startB;
    const endA = parseTimeToMinutes(a.endTime) ?? 0;
    const endB = parseTimeToMinutes(b.endTime) ?? 0;
    return endA - endB;
  });
}

export function detectScheduleConflicts(
  commitments: Commitment[],
  date: string,
): ScheduleConflict[] {
  const active = sortCommitmentsChronologically(
    commitments.filter((c) => c.date === date && c.status !== 'cancelado'),
  );
  const conflicts: ScheduleConflict[] = [];

  for (let i = 0; i < active.length; i += 1) {
    const a = active[i];
    const startA = parseTimeToMinutes(a.startTime);
    const endA = parseTimeToMinutes(a.endTime);
    if (startA === null || endA === null) continue;

    for (let j = i + 1; j < active.length; j += 1) {
      const b = active[j];
      const startB = parseTimeToMinutes(b.startTime);
      const endB = parseTimeToMinutes(b.endTime);
      if (startB === null || endB === null) continue;

      if (startB < endA && startA < endB) {
        conflicts.push({
          commitmentAId: a.id,
          commitmentATitle: a.title,
          commitmentBId: b.id,
          commitmentBTitle: b.title,
          overlapStart: formatMinutesToTime(Math.max(startA, startB)),
          overlapEnd: formatMinutesToTime(Math.min(endA, endB)),
        });
      }
    }
  }

  return conflicts;
}

export function calculateFreeWindows(
  commitments: Commitment[],
  date: string,
  dayStart: string = '07:00',
  dayEnd: string = '22:00',
  minWindowMin: number = 30,
): TimeWindow[] {
  const startLimit = parseTimeToMinutes(dayStart) ?? 420;
  const endLimit = parseTimeToMinutes(dayEnd) ?? 1320;
  const active = sortCommitmentsChronologically(
    commitments.filter((c) => c.date === date && c.status !== 'cancelado'),
  );

  const windows: TimeWindow[] = [];
  let cursor = startLimit;

  for (const item of active) {
    const itemStart = parseTimeToMinutes(item.startTime);
    const itemEnd = parseTimeToMinutes(item.endTime);
    if (itemStart === null || itemEnd === null) continue;

    const clippedStart = Math.max(startLimit, itemStart);
    const clippedEnd = Math.min(endLimit, itemEnd);
    if (clippedEnd <= startLimit || clippedStart >= endLimit) continue;

    if (clippedStart - cursor >= minWindowMin) {
      windows.push({
        startTime: formatMinutesToTime(cursor),
        endTime: formatMinutesToTime(clippedStart),
        durationMin: clippedStart - cursor,
      });
    }
    cursor = Math.max(cursor, clippedEnd);
  }

  if (endLimit - cursor >= minWindowMin) {
    windows.push({
      startTime: formatMinutesToTime(cursor),
      endTime: formatMinutesToTime(endLimit),
      durationMin: endLimit - cursor,
    });
  }

  return windows;
}

const VALID_THEMES: ThemeMode[] = ['light', 'dark'];
const VALID_OBJECTIVES: FitnessObjective[] = [
  'hipertrofia',
  'recomposicao',
  'definicao',
  'performance',
];
const VALID_LANGUAGES: AppLanguage[] = ['pt-BR', 'en-US', 'it-IT'];

/**
 * Valida snapshots v2 e migra snapshots legados v1 de forma segura sem quebrar continuidade.
 */
export function validateGutoStateSnapshot(raw: unknown): GutoState | null {
  if (!raw || typeof raw !== 'object') return null;
  const candidate = raw as Record<string, unknown>;
  const ver = candidate.version;
  if (ver !== 1 && ver !== 2) return null;

  const activeDate = candidate.activeDate;
  if (typeof activeDate !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(activeDate)) {
    return null;
  }

  const defaults = createInitialGutoState(activeDate);
  const rawSettings = candidate.settings as Record<string, unknown> | undefined;
  const rawWorkout = candidate.workout as WorkoutSession | undefined;
  if (!rawSettings || typeof rawSettings !== 'object') return null;
  if (!rawWorkout || typeof rawWorkout !== 'object' || !Array.isArray(rawWorkout.exercises)) {
    return null;
  }
  if (!Array.isArray(candidate.meals) || !Array.isArray(candidate.commitments) || !Array.isArray(candidate.memories)) {
    return null;
  }
  if (!candidate.waterByDate || typeof candidate.waterByDate !== 'object') return null;

  const VALID_MEM_STATUSES = new Set(['active', 'needs_followup', 'resolved', 'superseded', 'expired']);
  const normalizedMemories: MemoryEntry[] = normalizeMemoriesForDate(
    (candidate.memories as Array<Partial<MemoryEntry>>).map((m) => ({
      id: typeof m.id === 'string' ? m.id : generateDeterministicId('mem'),
      category: (m.category as MemoryCategory) ?? 'decisao',
      scope: m.scope === 'temporary' ? 'temporary' : 'permanent',
      status:
        typeof m.status === 'string' && VALID_MEM_STATUSES.has(m.status)
          ? (m.status as MemoryEntry['status'])
          : 'active',
      content: typeof m.content === 'string' ? m.content : '',
      createdAt: typeof m.createdAt === 'string' ? m.createdAt : new Date().toISOString(),
      expiresAt: typeof m.expiresAt === 'string' ? m.expiresAt : undefined,
      followUpAfter: typeof m.followUpAfter === 'string' ? m.followUpAfter : undefined,
      resolvedAt: typeof m.resolvedAt === 'string' ? m.resolvedAt : undefined,
      supersededById: typeof m.supersededById === 'string' ? m.supersededById : undefined,
      pinned: Boolean(m.pinned),
      source: m.source === 'guto' ? 'guto' : 'manual',
    })),
    activeDate,
  );

  const normalizedDecisionLog: ExecutedToolAudit[] = Array.isArray(candidate.decisionLog)
    ? (candidate.decisionLog as Array<Partial<ExecutedToolAudit>>).map((d) => ({
        toolName: typeof d.toolName === 'string' ? d.toolName : 'acao',
        humanLabel: typeof d.humanLabel === 'string' ? d.humanLabel : 'Ação registrada',
        summary: typeof d.summary === 'string' ? d.summary : '',
        ok: d.ok !== false,
        error: typeof d.error === 'string' ? d.error : undefined,
        timestamp: typeof d.timestamp === 'string' ? d.timestamp : new Date().toISOString(),
        xpAwarded: typeof d.xpAwarded === 'number' ? d.xpAwarded : undefined,
      }))
    : defaults.decisionLog;

  const rawDietPlan = candidate.dietPlan as GutoState['dietPlan'] | undefined;
  const rawPacto = candidate.pacto as GutoState['pacto'] | undefined;
  const rawXpProtection = candidate.xpProtection as GutoState['xpProtection'] | undefined;
  const rawProactive = candidate.proactive as GutoState['proactive'] | undefined;
  const rawAccess = candidate.access as GutoState['access'] | undefined;
  const rawActivation = candidate.activation as Partial<ActivationState> | undefined;

  const isLegacyV1 = candidate.version === 1;
  const normalizedPacto =
    rawPacto && typeof rawPacto.signedAt === 'string'
      ? rawPacto
      : isLegacyV1
        ? { ...defaults.pacto, active: true }
        : defaults.pacto;

  const normalizedActivation: ActivationState = rawActivation
    ? {
        completed: Boolean(rawActivation.completed),
        currentStep:
          rawActivation.currentStep &&
          [1, 2, 3, 4, 5, 6].includes(rawActivation.currentStep)
            ? rawActivation.currentStep
            : 1,
        inviteEmail: typeof rawActivation.inviteEmail === 'string' ? rawActivation.inviteEmail : '',
        inviteCode:
          typeof rawActivation.inviteCode === 'string' && rawActivation.inviteCode.trim()
            ? rawActivation.inviteCode
            : 'GUTO-BETA',
        healthDataAccepted: Boolean(rawActivation.healthDataAccepted),
        termsAccepted: Boolean(rawActivation.termsAccepted),
        consentAcceptedAt:
          typeof rawActivation.consentAcceptedAt === 'string'
            ? rawActivation.consentAcceptedAt
            : undefined,
        calibration: {
          ...defaults.activation.calibration,
          ...(rawActivation.calibration ?? {}),
        },
      }
    : {
        ...defaults.activation,
        completed: Boolean(normalizedPacto.active),
        currentStep: normalizedPacto.active ? 6 : 1,
      };

  const revision =
    typeof candidate.revision === 'number' && Number.isInteger(candidate.revision) && candidate.revision >= 1
      ? candidate.revision
      : 1;

  const rawWeeklyPlan = candidate.weeklyPlan as WeeklyTrainingPlan | undefined;
  const rawWorkoutHistory = Array.isArray(candidate.workoutHistory)
    ? (candidate.workoutHistory as WorkoutHistoryEntry[])
    : defaults.workoutHistory;
  const rawCoachAlerts = Array.isArray(candidate.coachAlerts)
    ? (candidate.coachAlerts as CoachAdaptationAlert[])
    : [];

  return {
    version: 2,
    revision,
    activeDate,
    timezone:
      typeof candidate.timezone === 'string' && candidate.timezone.trim()
        ? candidate.timezone.trim()
        : inferTimeZoneFromLocation(
            normalizedActivation.calibration.country,
            normalizedActivation.calibration.city,
            VALID_LANGUAGES.includes(rawSettings.language as AppLanguage)
              ? (rawSettings.language as AppLanguage)
              : 'pt-BR',
          ),
    duoCreatedAt:
      typeof candidate.duoCreatedAt === 'string' ? candidate.duoCreatedAt : defaults.duoCreatedAt,
    activation: normalizedActivation,
    pacto: normalizedPacto,
    xpProtection:
      rawXpProtection && typeof rawXpProtection.active === 'boolean'
        ? rawXpProtection
        : defaults.xpProtection,
    relationshipLifecycle:
      candidate.relationshipLifecycle && typeof candidate.relationshipLifecycle === 'object'
        ? (candidate.relationshipLifecycle as GutoState['relationshipLifecycle'])
        : recordOfficialUserPresence(undefined, activeDate),
    duoName:
      typeof candidate.duoName === 'string' && candidate.duoName.trim()
        ? candidate.duoName.trim()
        : undefined,
    pactoBufferDate:
      typeof candidate.pactoBufferDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(candidate.pactoBufferDate)
        ? candidate.pactoBufferDate
        : undefined,
    dailyMissions: Array.isArray(candidate.dailyMissions)
      ? (candidate.dailyMissions as GutoState['dailyMissions'])
      : [],
    settings: {
      userName:
        typeof rawSettings.userName === 'string' && rawSettings.userName.trim()
          ? rawSettings.userName.trim()
          : defaults.settings.userName,
      objective: VALID_OBJECTIVES.includes(rawSettings.objective as FitnessObjective)
        ? (rawSettings.objective as FitnessObjective)
        : defaults.settings.objective,
      dailyCalories:
        typeof rawSettings.dailyCalories === 'number'
          ? rawSettings.dailyCalories
          : defaults.settings.dailyCalories,
      proteinGrams:
        typeof rawSettings.proteinGrams === 'number'
          ? rawSettings.proteinGrams
          : defaults.settings.proteinGrams,
      carbsGrams:
        typeof rawSettings.carbsGrams === 'number'
          ? rawSettings.carbsGrams
          : defaults.settings.carbsGrams,
      fatGrams:
        typeof rawSettings.fatGrams === 'number'
          ? rawSettings.fatGrams
          : defaults.settings.fatGrams,
      waterMl:
        typeof rawSettings.waterMl === 'number'
          ? rawSettings.waterMl
          : defaults.settings.waterMl,
      preferredWorkoutWindow:
        typeof rawSettings.preferredWorkoutWindow === 'string'
          ? rawSettings.preferredWorkoutWindow
          : defaults.settings.preferredWorkoutWindow,
      gymEnvironment:
        typeof rawSettings.gymEnvironment === 'string' && rawSettings.gymEnvironment.trim()
          ? rawSettings.gymEnvironment
          : defaults.settings.gymEnvironment,
      theme: VALID_THEMES.includes(rawSettings.theme as ThemeMode)
        ? (rawSettings.theme as ThemeMode)
        : 'light',
      voiceEnabled:
        typeof rawSettings.voiceEnabled === 'boolean' ? rawSettings.voiceEnabled : false,
      language: VALID_LANGUAGES.includes(rawSettings.language as AppLanguage)
        ? (rawSettings.language as AppLanguage)
        : 'pt-BR',
    },
    workout: {
      ...rawWorkout,
      objective: VALID_OBJECTIVES.includes(rawWorkout.objective)
        ? rawWorkout.objective
        : defaults.workout.objective,
      baseDurationMin:
        typeof rawWorkout.baseDurationMin === 'number'
          ? rawWorkout.baseDurationMin
          : rawWorkout.durationMin ?? 55,
      activeExerciseId:
        typeof rawWorkout.activeExerciseId === 'string'
          ? rawWorkout.activeExerciseId
          : rawWorkout.exercises.find((e) => e.sets.some((s) => !s.completed))?.id ??
            rawWorkout.exercises[0]?.id,
    },
    weeklyPlan:
      rawWeeklyPlan && Array.isArray(rawWeeklyPlan.days) && rawWeeklyPlan.days.length > 0
        ? rawWeeklyPlan
        : defaults.weeklyPlan,
    workoutHistory: rawWorkoutHistory,
    exerciseFeedbackHistory: Array.isArray(candidate.exerciseFeedbackHistory)
      ? (candidate.exerciseFeedbackHistory as GutoState['exerciseFeedbackHistory'])
      : [],
    learnedLoadsByExercise:
      candidate.learnedLoadsByExercise &&
      typeof candidate.learnedLoadsByExercise === 'object' &&
      !Array.isArray(candidate.learnedLoadsByExercise)
        ? (candidate.learnedLoadsByExercise as GutoState['learnedLoadsByExercise'])
        : undefined,
    coachAlerts: rawCoachAlerts,
    dietPlan:
      rawDietPlan && Array.isArray(rawDietPlan.slots)
        ? rawDietPlan
        : defaults.dietPlan,
    foodRestrictions: Array.isArray(candidate.foodRestrictions)
      ? (candidate.foodRestrictions as GutoState['foodRestrictions'])
      : [],
    collaborationDrafts: Array.isArray(candidate.collaborationDrafts)
      ? (candidate.collaborationDrafts as GutoState['collaborationDrafts'])
      : [],
    proactivePlannedActions: Array.isArray(candidate.proactivePlannedActions)
      ? (candidate.proactivePlannedActions as GutoState['proactivePlannedActions'])
      : [],
    membershipHistory: Array.isArray(candidate.membershipHistory)
      ? (candidate.membershipHistory as GutoState['membershipHistory'])
      : [],
    meals: candidate.meals as GutoState['meals'],
    waterByDate: candidate.waterByDate as Record<string, number>,
    commitments: candidate.commitments as Commitment[],
    operationalFacts: Array.isArray(candidate.operationalFacts)
      ? (candidate.operationalFacts as GutoState['operationalFacts'])
      : [],
    memories: normalizedMemories,
    cognitiveMap:
      candidate.cognitiveMap &&
      typeof candidate.cognitiveMap === 'object' &&
      Array.isArray((candidate.cognitiveMap as Record<string, unknown>).episodes) &&
      Array.isArray((candidate.cognitiveMap as Record<string, unknown>).learnings) &&
      Array.isArray((candidate.cognitiveMap as Record<string, unknown>).relations)
        ? (candidate.cognitiveMap as GutoState['cognitiveMap'])
        : undefined,
    proposals: Array.isArray(candidate.proposals)
      ? (candidate.proposals as PendingProposal[])
      : [],
    messages: Array.isArray(candidate.messages)
      ? (candidate.messages as GutoState['messages'])
      : defaults.messages,
    proactive:
      rawProactive && Array.isArray(rawProactive.handledTriggerKeys)
        ? rawProactive
        : defaults.proactive,
    xpTotal:
      typeof candidate.xpTotal === 'number' && Number.isFinite(candidate.xpTotal) && candidate.xpTotal >= 0
        ? Math.round(candidate.xpTotal)
        : defaults.xpTotal,
    xpByDate:
      candidate.xpByDate && typeof candidate.xpByDate === 'object'
        ? (candidate.xpByDate as Record<string, number>)
        : defaults.xpByDate,
    xpEventKeys: Array.isArray(candidate.xpEventKeys)
      ? (candidate.xpEventKeys as unknown[]).filter((k): k is string => typeof k === 'string').slice(-200)
      : defaults.xpEventKeys,
    validatedWorkoutDates: Array.isArray(candidate.validatedWorkoutDates)
      ? (candidate.validatedWorkoutDates as string[])
      : [],
    decisionLog: normalizedDecisionLog,
    access:
      rawAccess && typeof rawAccess.userId === 'string'
        ? rawAccess
        : defaults.access,
  };
}

export interface ServerStateReconciliationResult {
  ok: boolean;
  conflict?: boolean;
  tamperingRejected?: boolean;
  reason?: string;
  authoritativeState: GutoState;
}

/**
 * Autoridade única no servidor para estado e progressão:
 * 1) Concorrência otimista por `revision`: rejeita escrita obsoleta com conflito (HTTP 409).
 * 2) Progressão (xpTotal, xpByDate, xpEventKeys, validatedWorkoutDates) NUNCA é aceita cegamente do cliente:
 *    o servidor recalcula o XP permitido apenas a partir de marcos reais novos (treino concluído hoje,
 *    refeição nova por categoria ou água nova no dia) com idempotência estrita.
 */
export function reconcileClientStateWithServer(
  serverState: GutoState | null,
  clientState: GutoState,
): ServerStateReconciliationResult {
  const MAX_INITIAL_XP = 300; // Teto máximo permitido ao semear uma conta sem registro prévio no servidor

  if (!serverState) {
    // Primeira gravação da conta no servidor: bloqueia injeção arbitrária de XP (ex: 999999)
    if (clientState.xpTotal > MAX_INITIAL_XP) {
      const seed = createInitialGutoState(clientState.activeDate);
      return {
        ok: true,
        tamperingRejected: true,
        reason: `XP inicial (${clientState.xpTotal}) excede o limite autorizado pelo servidor; progressão preservada pelo servidor.`,
        authoritativeState: {
          ...clientState,
          revision: 1,
          xpTotal: seed.xpTotal,
          xpByDate: seed.xpByDate,
          xpEventKeys: seed.xpEventKeys,
          validatedWorkoutDates: seed.validatedWorkoutDates,
        },
      };
    }
    return {
      ok: true,
      authoritativeState: {
        ...clientState,
        revision: 1,
      },
    };
  }

  // Concorrência otimista: cliente enviou revisão mais antiga que a persistida no servidor
  if (clientState.revision < serverState.revision) {
    return {
      ok: false,
      conflict: true,
      reason: `Conflito de revisão: cliente enviou rev ${clientState.revision}, mas o servidor já está na rev ${serverState.revision}.`,
      authoritativeState: serverState,
    };
  }

  // Inicia a reconciliação sempre preservando a progressão autoritativa e memória cognitiva do servidor
  let authoritative: GutoState = {
    ...clientState,
    revision: serverState.revision + 1,
    xpTotal: serverState.xpTotal,
    xpByDate: { ...serverState.xpByDate },
    xpEventKeys: [...serverState.xpEventKeys],
    validatedWorkoutDates: [...serverState.validatedWorkoutDates],
    cognitiveMap:
      serverState.cognitiveMap &&
      (!clientState.cognitiveMap ||
        (serverState.cognitiveMap.episodes.length >= clientState.cognitiveMap.episodes.length &&
          serverState.cognitiveMap.learnings.length >= clientState.cognitiveMap.learnings.length))
        ? serverState.cognitiveMap
        : clientState.cognitiveMap,
    learnedLoadsByExercise: {
      ...(serverState.learnedLoadsByExercise ?? {}),
      ...(clientState.learnedLoadsByExercise ?? {}),
    },
  };

  // Recalcula ganhos legítimos de XP somente se houve evento real novo no estado do cliente
  const today = authoritative.activeDate;
  const newlySealedPacto =
    clientState.pacto.active &&
    !serverState.pacto.active &&
    !authoritative.xpEventKeys.includes('pacto:initial_reserve') &&
    authoritative.xpTotal === 0;
  if (newlySealedPacto) {
    const pactoRes = awardIdempotentXp(
      authoritative,
      'pacto:initial_reserve',
      PACTO_INITIAL_XP_RESERVE,
      today,
      { recordAsPeriodicMerit: false },
    );
    authoritative = {
      ...pactoRes.nextState,
      pactoBufferDate: today,
    };
  }

  // Canonical single daily official merit authority (+30 XP max once per operational day):
  // - Completing planned workout OR official daily mission (WORKOUT / HYDRATION / DIET) by good-faith.
  // - ZERO extra XP for water glasses, individual meals, commitments, streak bonuses, or avatar taps.
  const clientTodayMission = (clientState.dailyMissions ?? []).find((m) => m.operationalDay === today);
  const serverTodayMission = (serverState.dailyMissions ?? []).find((m) => m.operationalDay === today);
  const newlyCompletedWorkout =
    clientState.workout.status === 'concluido' &&
    !serverState.validatedWorkoutDates.includes(today);
  const newlyCompletedDailyMission =
    clientTodayMission?.status === 'COMPLETED' &&
    serverTodayMission?.status !== 'COMPLETED';

  if (newlyCompletedWorkout) {
    authoritative = {
      ...authoritative,
      validatedWorkoutDates: Array.from(new Set([...authoritative.validatedWorkoutDates, today])),
    };
    const mRes = completeOfficialDailyMission(authoritative, {
      type: 'WORKOUT',
      outcome: clientState.workout.adaptedForMinutes ? 'interrupted_adapted' : 'completed',
      opportunisticLabel: `Treino adicional: ${clientState.workout.title}`,
    });
    authoritative = mRes.nextState;
  } else if (newlyCompletedDailyMission && clientTodayMission) {
    const mRes = completeOfficialDailyMission(authoritative, {
      type: clientTodayMission.type,
      outcome: clientTodayMission.outcome ?? 'completed',
    });
    authoritative = mRes.nextState;
  }

  const tamperingRejected = clientState.xpTotal > authoritative.xpTotal + 25;

  return {
    ok: true,
    tamperingRejected,
    reason: tamperingRejected
      ? `Tentativa de alterar XP pelo cliente (${clientState.xpTotal}) ignorada; servidor manteve ${authoritative.xpTotal} XP autoritativos.`
      : undefined,
    authoritativeState: authoritative,
  };
}
