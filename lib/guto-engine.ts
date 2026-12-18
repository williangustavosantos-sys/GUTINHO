import {
  buildPersonalizedDietPlan,
  buildPersonalizedWeeklyPlan,
  buildWorkoutSessionForDate,
  getDayOfWeekIndex,
  getLocalizedWeekdayName,
  deriveEquipmentAvailability,
  enforceEquipmentAvailability,
  findEquipmentConflicts,
  hasNoEquipmentDeclaration,
} from './guto-plans';
import { getCommitmentCardCopy } from './guto-i18n';
import { evaluateDifficultyPolicy, evaluateDoubleProgression } from './guto-progression';
import { createCleanOnboardingState, createInitialGutoState, shiftIsoDate } from './guto-seed';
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
  collectAllConfirmedFoodExclusions,
  getActiveOperationalFacts,
  hasMaterialPendingFoodSafetyBlock,
  mergeStructuredFoodRestrictions,
  parseNaoComoRestrictions,
  resolveFoodRestrictionClarificationDetailed,
  sanitizeNonFoodPendingRestrictions,
  upsertOperationalFact,
} from './guto-memory';
import {
  UNIFIED_FOOD_CATALOG,
  calculateNutritionTargetV2,
  validateDietPlanAgainstRestrictions,
} from './guto-highs-nutrition';
import {
  computeSafeConvertedLoad,
  lookupExerciseInKb, lookupExerciseInKbExact,
  normalizeText,
  scanSessionBiomechanicalRisks,
} from './guto-training-kb';
import {
  filterExercisesBySafety,
  getCatalogById,
  getExerciseName,
  isOfficialExercisePrescribable,
  resolveCatalogMediaForSessionExercise,
  ValidatedExerciseCatalog,
} from './guto-exercise-catalog';
import {
  computeMuscleRecoveryOpenGym,
  decideActiveSwapOpenGym,
  loadOpenGymFreeSwapConfig,
  setOpenGymStartConfigProvider,
  validateSessionSwapOpenGym,
} from './guto-opengym-coach';
import { getValidatedKbPair } from './guto-routine-engine-adapter';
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
  DomainReadinessStatus,
  EquipmentType,
  EvolutionStageId,
  EvolutionStageInfo,
  ExecutedToolAudit,
  FitnessObjective,
  FoodRestrictionItem,
  GutoState,
  MealCategory,
  MemoryCategory,
  PrescribedFoodItem,
  ProactivePlannedAction,
  MemoryEntry,
  NutritionSummary,
  PendingProposal,
  PrescriptionHistoryEntry,
  SafetyReadinessState,
  ScheduleConflict,
  ThemeMode,
  TimeWindow,
  WeekDayStripItem,
  WeeklyPlanDay,
  WeeklyTrainingPlan,
  WorkoutExercise,
  WorkoutHistoryEntry,
  WorkoutSession,
  WeeklyCycleDecision,
  WeeklyCycleReport,
  WeeklyProgramOutcome,
  WeeklyStructuralChange,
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

  const physicalPending = resolveSafetyReadiness(state).physical !== 'confirmed';
  const workoutBlockedByPlan = Boolean(state.weeklyPlan?.safetyBlocked);
  const isWorkoutPlanned =
    date === state.activeDate && !physicalPending && !workoutBlockedByPlan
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
 * Canonical guards for professional-owned prescriptions (Coach workout / Nutritionist diet).
 * Auto-generation (onboarding calibration, profile re-evaluation, HiGHS) MUST NEVER overwrite
 * any plan owned or locked by a professional.
 */
export function isProfessionalProtectedWeeklyPlan(
  plan: GutoState['weeklyPlan'] | undefined | null,
): boolean {
  return Boolean(
    plan &&
      (plan.lockedByProfessional ||
        plan.modality === 'professional' ||
        plan.prescribedBy === 'coach'),
  );
}

export function isProfessionalProtectedDietPlan(
  plan: GutoState['dietPlan'] | undefined | null,
): boolean {
  return Boolean(
    plan &&
      (plan.lockedByProfessional ||
        plan.modality === 'professional' ||
        plan.prescribedBy === 'nutritionist'),
  );
}

export type PrescriptionChangeKind =
  | 'guto_generation'
  | 'session_adaptation'
  | 'collaboration_proposal'
  | 'professional_publish'
  | 'authorized_modality_transition'
  | 'safety_review_hold';

export interface PrescriptionChangeActor {
  actorId?: string;
  actorName?: string;
  role: 'guto' | 'student' | 'coach' | 'nutritionist' | 'coach_nutritionist' | 'empresa' | 'admin';
  canPrescribeWorkout?: boolean;
  canPrescribeDiet?: boolean;
}

export interface PrescriptionChangeAuthorizationResult {
  allowed: boolean;
  status: number;
  code: string;
  reason: string;
  preservesAuthorship: boolean;
  requiresHistoryRecord: boolean;
}

/**
 * Regra de domínio universal e compartilhada para qualquer alteração de prescrição (treino ou dieta):
 * diferencia explicitamente geração automática GUTO, adaptação de sessão, proposta colaborativa,
 * publicação profissional, transição autorizada de modalidade e hold de segurança alimentar/física.
 */
export function authorizePrescriptionChange(params: {
  state: GutoState;
  domain: 'workout' | 'diet';
  changeKind: PrescriptionChangeKind;
  actor: PrescriptionChangeActor;
  explicitTransitionAuthorized?: boolean;
  reason?: string;
}): PrescriptionChangeAuthorizationResult {
  const isProtected =
    params.domain === 'workout'
      ? isProfessionalProtectedWeeklyPlan(params.state.weeklyPlan)
      : isProfessionalProtectedDietPlan(params.state.dietPlan);

  if (params.changeKind === 'safety_review_hold') {
    return {
      allowed: true,
      status: 200,
      code: 'SAFETY_REVIEW_HOLD_ALLOWED',
      reason: 'Segurança clínica/alimentar prevalece sobre trava profissional sem apagar autoria.',
      preservesAuthorship: true,
      requiresHistoryRecord: true,
    };
  }

  if (params.changeKind === 'collaboration_proposal') {
    return {
      allowed: true,
      status: 200,
      code: 'COLLABORATION_DRAFT_ALLOWED',
      reason: 'Rascunho colaborativo permitido sem alterar a prescrição ativa protegida.',
      preservesAuthorship: true,
      requiresHistoryRecord: false,
    };
  }

  if (params.changeKind === 'session_adaptation') {
    if (params.domain === 'workout') {
      if (params.state.weeklyPlan.allowSessionAdaptation === false) {
        return {
          allowed: false,
          status: 403,
          code: 'SESSION_ADAPTATION_DISABLED',
          reason: 'O Coach desabilitou adaptações automáticas de sessão neste plano.',
          preservesAuthorship: true,
          requiresHistoryRecord: false,
        };
      }
      return {
        allowed: true,
        status: 200,
        code: 'WORKOUT_SESSION_ADAPTATION_ALLOWED',
        reason: 'Adaptação legítima apenas da sessão de hoje preservando o plano semanal oficial.',
        preservesAuthorship: true,
        requiresHistoryRecord: false,
      };
    }
    return {
      allowed: false,
      status: 409,
      code: 'DIET_SESSION_MUTATION_NOT_ALLOWED',
      reason: 'Adaptações temporárias de refeição não podem mutar a dieta oficial prescrita.',
      preservesAuthorship: true,
      requiresHistoryRecord: false,
    };
  }

  if (params.changeKind === 'guto_generation') {
    if (isProtected) {
      const ownerName =
        params.domain === 'workout'
          ? params.state.weeklyPlan.coachName ?? 'profissional responsável'
          : params.state.dietPlan.authorName ?? 'nutricionista responsável';
      return {
        allowed: false,
        status: 409,
        code: 'PROTECTED_BY_PROFESSIONAL',
        reason: `Prescrição de ${params.domain === 'workout' ? 'treino' : 'dieta'} protegida por ${ownerName}. Geração automática do GUTO bloqueada; use rascunho colaborativo ou transição formal de modalidade.`,
        preservesAuthorship: true,
        requiresHistoryRecord: false,
      };
    }
    return {
      allowed: true,
      status: 200,
      code: 'GUTO_GENERATION_ALLOWED',
      reason: 'Plano em modalidade GUTO liberado para geração/atualização.',
      preservesAuthorship: false,
      requiresHistoryRecord: true,
    };
  }

  if (params.changeKind === 'professional_publish') {
    if (params.domain === 'workout') {
      const isCompetentCoach =
        (params.actor.role === 'coach' || params.actor.role === 'coach_nutritionist') &&
        params.actor.canPrescribeWorkout !== false;
      if (!isCompetentCoach) {
        return {
          allowed: false,
          status: 403,
          code: 'INSUFFICIENT_WORKOUT_COMPETENCE',
          reason:
            'Separação profissional: apenas o Coach vinculado com competência em treino pode publicar prescrição oficial de treino.',
          preservesAuthorship: true,
          requiresHistoryRecord: false,
        };
      }
      return {
        allowed: true,
        status: 200,
        code: 'COACH_WORKOUT_PUBLISH_ALLOWED',
        reason: 'Coach autorizado a publicar prescrição de treino.',
        preservesAuthorship: false,
        requiresHistoryRecord: true,
      };
    }

    const isCompetentNutritionist =
      params.actor.role !== 'admin' &&
      params.actor.role !== 'empresa' &&
      params.actor.role !== 'student' &&
      params.actor.role !== 'guto' &&
      (params.actor.role === 'nutritionist' ||
        params.actor.role === 'coach_nutritionist' ||
        params.actor.canPrescribeDiet === true);
    if (!isCompetentNutritionist) {
      return {
        allowed: false,
        status: 403,
        code: 'INSUFFICIENT_NUTRITION_COMPETENCE',
        reason:
          'Separação profissional: apenas profissional habilitado em nutrição pode prescrever ou publicar dieta oficial (Admin e Empresa não possuem atribuição nutricional automática).',
        preservesAuthorship: true,
        requiresHistoryRecord: false,
      };
    }
    return {
      allowed: true,
      status: 200,
      code: 'NUTRITIONIST_DIET_PUBLISH_ALLOWED',
      reason: 'Profissional habilitado em nutrição autorizado a publicar dieta oficial.',
      preservesAuthorship: false,
      requiresHistoryRecord: true,
    };
  }

  if (params.changeKind === 'authorized_modality_transition') {
    if (!params.explicitTransitionAuthorized || !params.reason?.trim()) {
      return {
        allowed: false,
        status: 409,
        code: 'EXPLICIT_TRANSITION_REQUIRED',
        reason:
          'Transição de modalidade de uma prescrição protegida exige autorização explícita e motivo registrado.',
        preservesAuthorship: true,
        requiresHistoryRecord: false,
      };
    }
    const canTransitionWorkout =
      params.actor.role === 'coach' ||
      params.actor.role === 'coach_nutritionist' ||
      params.actor.role === 'empresa';
    const canTransitionDiet =
      (params.actor.role === 'nutritionist' ||
        params.actor.role === 'coach_nutritionist' ||
        params.actor.canPrescribeDiet === true) &&
      params.actor.role !== 'admin' &&
      params.actor.role !== 'empresa';
    const allowedActor =
      params.domain === 'workout' ? canTransitionWorkout : canTransitionDiet;
    if (!allowedActor) {
      return {
        allowed: false,
        status: 403,
        code: 'UNAUTHORIZED_MODALITY_TRANSITION',
        reason:
          params.domain === 'diet'
            ? 'Apenas o profissional habilitado em nutrição pode autorizar transição de modalidade da dieta protegida.'
            : 'Apenas o Coach vinculado ou a Empresa responsável pode autorizar transição de modalidade do treino protegido.',
        preservesAuthorship: true,
        requiresHistoryRecord: false,
      };
    }
    return {
      allowed: true,
      status: 200,
      code: 'MODALITY_TRANSITION_ALLOWED',
      reason: 'Transição formal de modalidade autorizada com preservação de histórico e autoria anterior.',
      preservesAuthorship: true,
      requiresHistoryRecord: true,
    };
  }

  return {
    allowed: false,
    status: 403,
    code: 'UNSUPPORTED_PRESCRIPTION_CHANGE',
    reason: 'Alteração de prescrição não autorizada.',
    preservesAuthorship: true,
    requiresHistoryRecord: false,
  };
}

export function appendPrescriptionHistory(
  state: GutoState,
  entry: Omit<PrescriptionHistoryEntry, 'id' | 'recordedAt'> & { recordedAt?: string },
): GutoState {
  const record: PrescriptionHistoryEntry = {
    id: generateDeterministicId('phist'),
    recordedAt: entry.recordedAt ?? new Date().toISOString(),
    ...entry,
  };
  return {
    ...state,
    prescriptionHistory: [record, ...(state.prescriptionHistory ?? [])].slice(0, 100),
  };
}

const EXPLICIT_MISSION_OUTCOMES = new Set<DailyMissionOutcome>([
  'completed',
  'interrupted_adapted',
  'partial',
  'interrupted',
  'not_done',
  'unknown',
]);

/**
 * Conclui ou registra progresso da Missão Oficial do dia operacional (boa-fé / SELF_REPORT no Beta 1).
 * - Máximo 1 consequência oficial de mérito por dia operacional: +30 XP (idempotente).
 * - Distinção estrita de desfechos (GUTO_TRANSFER) — NUNCA assume `completed` por default!
 *   - `completed`: missão concluída integralmente -> status `COMPLETED`, +30 XP, treino validado.
 *   - `interrupted_adapted`: missão adaptada e concluída -> status `COMPLETED`, +30 XP, treino validado (`adapted: true`).
 *   - `partial`: progresso parcial (NÃO concluída) -> status `PARTIAL`, 0 XP, NÃO valida treino nem fecha a missão.
 *   - `interrupted`: interrompida sem conclusão adaptada -> status `INTERRUPTED`, 0 XP, NÃO valida treino nem gera XP.
 *   - `not_done`: não realizada -> status `FAILED`, 0 XP.
 *   - `unknown` ou ausente/inválido: NUNCA vira `completed` -> mantém status `OPEN` (não concluída), 0 XP, NÃO valida treino nem consome `xpEventKeys`.
 * - `operationalDate` opcional permite preservar o dia operacional original em retries após virada das 04:00.
 */
export function completeOfficialDailyMission(
  state: GutoState,
  params?: {
    type?: DailyMissionType;
    outcome?: DailyMissionOutcome;
    note?: string;
    opportunisticLabel?: string;
    operationalDate?: string;
  },
): {
  nextState: GutoState;
  xpAwarded: number;
  alreadyResolvedToday: boolean;
  blockedByProtection: boolean;
  mission: NonNullable<GutoState['dailyMissions']>[number];
} {
  const date = params?.operationalDate?.trim() || state.activeDate;
  const isCurrentActiveDay = date === state.activeDate;
  const nowIso = new Date().toISOString();
  const currentMission = resolveOfficialDailyMission(state, date);
  const requestedType = params?.type ?? currentMission.type;
  const outcome: DailyMissionOutcome =
    params?.outcome && EXPLICIT_MISSION_OUTCOMES.has(params.outcome)
      ? params.outcome
      : 'unknown';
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

  // Official merit (+30 XP) ONLY for explicit `completed` or `interrupted_adapted`.
  // `partial` -> PARTIAL (0 XP); `interrupted` -> INTERRUPTED (0 XP);
  // `not_done` -> FAILED (0 XP); `unknown`/missing -> OPEN (0 XP, never auto-completed!).
  const grantsMerit = outcome === 'completed' || outcome === 'interrupted_adapted';
  const isPartial = outcome === 'partial';
  const isInterrupted = outcome === 'interrupted';
  const isUnknown = outcome === 'unknown';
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

  // F08: If an OPEN/PARTIAL/INTERRUPTED HYDRATION/DIET mission is superseded by a WORKOUT, WORKOUT becomes the official mission cleanly
  const resolvedType: DailyMissionType =
    requestedType === 'WORKOUT' &&
    (currentMission.status === 'OPEN' ||
      currentMission.status === 'PARTIAL' ||
      currentMission.status === 'INTERRUPTED')
      ? 'WORKOUT'
      : requestedType;

  const nextStatus: NonNullable<GutoState['dailyMissions']>[number]['status'] = grantsMerit
    ? 'COMPLETED'
    : isPartial
      ? 'PARTIAL'
      : isInterrupted
        ? 'INTERRUPTED'
        : isUnknown
          ? currentMission.status === 'PARTIAL' || currentMission.status === 'INTERRUPTED'
            ? currentMission.status
            : 'OPEN'
          : 'FAILED';

  const completedMission: NonNullable<GutoState['dailyMissions']>[number] = {
    operationalDay: date,
    type: resolvedType,
    status: nextStatus,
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

  // Partial or interrupted workout progress: keeps workout in progress (em_andamento), NEVER validates or marks concluido
  if (resolvedType === 'WORKOUT' && (isPartial || isInterrupted) && isCurrentActiveDay) {
    working = {
      ...working,
      workout: {
        ...working.workout,
        status: working.workout.status === 'concluido' ? 'concluido' : 'em_andamento',
        adaptationReason: params?.note ?? working.workout.adaptationReason,
      },
    };
  }

  // P1 Single-Event Canonical Reconciliation:
  // Only when an Official WORKOUT Mission is actually completed (`completed` or `interrupted_adapted`),
  // reconcile workout.status, validatedWorkoutDates, and workoutHistory in ONE atomic transition!
  if (resolvedType === 'WORKOUT' && grantsMerit) {
    const alreadyValidatedDate = working.validatedWorkoutDates.includes(date);
    const reconciledWorkout: WorkoutSession = {
      ...working.workout,
      status: 'concluido',
      validatedAt: working.workout.validatedAt ?? nowIso,
      adaptationReason: params?.note ?? working.workout.adaptationReason,
      // Mission completion never invents series: declared set flags stand.
      exercises: working.workout.exercises,
    };
    const workoutSummary = calculateWorkoutSummary(reconciledWorkout);
    const wasAdapted =
      outcome === 'interrupted_adapted' ||
      Boolean(reconciledWorkout.adaptedForMinutes) ||
      reconciledWorkout.exercises.some((e) => Boolean(e.adaptedFromName));

    const existingDayHistory = (working.workoutHistory ?? []).find((h) => h.date === date);
    const reconciledHistoryEntry: WorkoutHistoryEntry = existingDayHistory ?? {
      id: generateDeterministicId('wh'),
      date,
      title: reconciledWorkout.title,
      status: 'concluido',
      durationMin: reconciledWorkout.durationMin,
      baseDurationMin: reconciledWorkout.baseDurationMin,
      adapted: wasAdapted,
      adaptationSummary: params?.note ?? reconciledWorkout.adaptationReason,
      completedSets: workoutSummary.completedSets,
      totalSets: workoutSummary.totalSets,
      tonnageKg: workoutSummary.completedTonnageKg,
      validatedAt: nowIso,
    };

    working = {
      ...working,
      workout: isCurrentActiveDay ? reconciledWorkout : working.workout,
      validatedWorkoutDates: alreadyValidatedDate
        ? working.validatedWorkoutDates
        : [...working.validatedWorkoutDates, date],
      workoutHistory: existingDayHistory
        ? working.workoutHistory
        : [
            reconciledHistoryEntry,
            ...(working.workoutHistory ?? []).filter((h) => h.date !== date),
          ].slice(0, 60),
    };
  }

  const labelByType: Record<DailyMissionType, string> = {
    WORKOUT: 'Missão de Treino',
    HYDRATION: 'Missão de Hidratação',
    DIET: 'Missão de Alimentação',
  };

  working = appendDecisionAudit(working, {
    toolName: 'complete_official_mission',
    humanLabel: `${labelByType[resolvedType]} (${outcome})`,
    summary: blockedByProtection && grantsMerit
      ? `${labelByType[resolvedType]} registrada sob proteção de XP (sem ganho nem perda).`
      : grantsMerit
        ? `${labelByType[resolvedType]} concluída (+${xpAwarded} XP oficial do dia).${params?.note ? ` ${params.note}` : ''}`
        : isPartial
          ? `${labelByType[resolvedType]} registrada como progresso parcial (ainda não concluída; 0 XP).${params?.note ? ` ${params.note}` : ''}`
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

/**
 * Resolve a prontidão de segurança separada por domínio (física vs alimentar).
 * Ausência de informação != confirmação de ausência:
 * - Novas Duplas nascem explicitamente com `pending_confirmation` nos dois domínios.
 * - Snapshots legados sem `safetyReadiness` mantêm compatibilidade como confirmados.
 */
export function resolveSafetyReadiness(state: GutoState): SafetyReadinessState {
  if (state.safetyReadiness) {
    return state.safetyReadiness;
  }
  return {
    physical: 'confirmed',
    food: 'confirmed',
  };
}

/**
 * FIN-6 (vistoria longitudinal): os carimbos physicalConfirmedAt /
 * foodConfirmedAt — dos quais o classificador de débitos de XP
 * (classifyXpDebits) deriva as janelas de prontidão — NÃO eram escritos
 * por nenhum código de produção: existiam só no tipo e em fixtures de
 * teste. Sem origem oficial, janela temporal nenhuma é verificável.
 * Agora toda escrita oficial de safetyReadiness passa por aqui: a
 * transição para 'confirmed' carimba o instante oficial da confirmação
 * (preservado enquanto a confirmação é contínua; renovado quando uma
 * nova confirmação sucede um período pendente), e voltar a pendente
 * limpa o carimbo — a janela da pendência atual não tem fronteira
 * oficial inventada.
 */
export function stampReadinessConfirmation(
  prev: SafetyReadinessState | undefined,
  next: { physical: DomainReadinessStatus; food: DomainReadinessStatus },
  nowIso: string,
): SafetyReadinessState {
  const stampFor = (
    status: DomainReadinessStatus,
    prevStatus: DomainReadinessStatus | undefined,
    prevStamp: string | undefined,
  ): string | undefined =>
    status === 'confirmed' ? (prevStatus === 'confirmed' && prevStamp ? prevStamp : nowIso) : undefined;
  const physicalConfirmedAt = stampFor(next.physical, prev?.physical, prev?.physicalConfirmedAt);
  const foodConfirmedAt = stampFor(next.food, prev?.food, prev?.foodConfirmedAt);
  return {
    physical: next.physical,
    food: next.food,
    ...(physicalConfirmedAt ? { physicalConfirmedAt } : {}),
    ...(foodConfirmedAt ? { foodConfirmedAt } : {}),
  };
}

export interface PhysicalReadinessStatus {
  ready: boolean;
  status: DomainReadinessStatus | 'paused_for_safety';
  reason: string | null;
  activeLimitations: string[];
  unsafeExercises: Array<{ id: string; name: string; reason: string }>;
}

export function projectOfficialWorkoutStatus(state: GutoState) {
  const workout = state.workout;
  const planned = state.weeklyPlan.days.find((day) => day.dayOfWeek === getDayOfWeekIndex(state.activeDate));
  const hasSession = workout.exercises.length > 0;
  const needsPlannedFallback = !hasSession && planned && !planned.isRestDay;
  const hasPlannedSession = hasSession || Boolean(needsPlannedFallback);
  const physical = evaluatePhysicalReadinessStatus(state);
  const status = workout.status === 'concluido' ? 'completed'
    : !hasPlannedSession ? 'rest'
    : !physical.ready ? physical.status
    : hasSession && workout.status !== 'descanso' ? 'executable'
    : 'planned_not_executable';
  return {
    id: workout.id, title: needsPlannedFallback ? planned.title : workout.title,
    time: needsPlannedFallback ? planned.scheduledTime : workout.scheduledTime,
    minutes: needsPlannedFallback ? planned.durationMin : workout.durationMin,
    status, reason: status !== 'rest' && status !== 'completed' ? physical.reason : null,
  };
}

export function collectActivePhysicalLimitations(state: GutoState): string[] {
  return Array.from(
    new Set(
      [
        ...getActiveOperationalFacts(state.operationalFacts, state.activeDate, {
          factType: 'PHYSICAL_CONSTRAINT',
        }).map((f) => f.summary || f.canonicalKey),
        // FECHAMENTO D4 (Contrato Floor Plan §03): fato de segurança tem UM
        // endereço oficial por natureza — limitação permanente vive em fato
        // operacional PHYSICAL_CONSTRAINT e na calibragem (Fachada); condição
        // temporária vive no contexto temporário do Treino (scope 'temporary',
        // com validade/acompanhamento próprios). Memória RELACIONAL
        // permanente (scope 'permanent') NÃO governa segurança: é relação,
        // não endereço oficial — a sombra relacional foi removida.
        ...getActiveMemories(state, {
          category: 'limitacao',
          scope: 'temporary',
          includeNeedsFollowUp: true,
        }).map((m) => m.content),
        state.activation.calibration.limitations?.trim() || '',
      ].filter(Boolean),
    ),
  );
}

export function evaluateWorkoutSessionSafety(
  state: GutoState,
  workout: WorkoutSession = state.workout,
): {
  safe: boolean;
  activeLimitations: string[];
  unsafeExercises: Array<{ id: string; name: string; reason: string }>;
} {
  const activeLimitations = collectActivePhysicalLimitations(state);
  if (workout.status === 'descanso' || workout.exercises.length === 0) {
    return { safe: true, activeLimitations, unsafeExercises: [] };
  }
  const joinedLimitationsNorm = normalizeText(activeLimitations.join(' '));
  const unsafeExercises: Array<{ id: string; name: string; reason: string }> = [];
  for (const ex of workout.exercises) {
    const check = isExerciseSafeForOpportunisticSession(
      ex,
      activeLimitations,
      joinedLimitationsNorm,
      { requireOfficialCatalogMedia: false },
    );
    if (!check.safe) {
      unsafeExercises.push({
        id: ex.id,
        name: ex.name,
        reason: check.reason ?? `Exercício "${ex.name}" incompatível com a limitação física ativa.`,
      });
    }
  }
  return {
    safe: unsafeExercises.length === 0,
    activeLimitations,
    unsafeExercises,
  };
}

/**
 * Verdade oficial única de prontidão física para Missão, adaptação de treino e sessão oportunista.
 * Diferencia: (a) aguardando aceite explícito (`pending_confirmation`),
 * (b) confirmado mas sessão de hoje pausada por incompatibilidade com limitação ativa (`paused_for_safety`),
 * (c) confirmado e apto para executar (`confirmed`).
 */
export function evaluatePhysicalReadinessStatus(state: GutoState): PhysicalReadinessStatus {
  const readiness = resolveSafetyReadiness(state);
  const activeLimitations = collectActivePhysicalLimitations(state);
  const lang = state.settings.language;
  if (readiness.physical !== 'confirmed') {
    return {
      ready: false,
      status: 'pending_confirmation',
      activeLimitations,
      unsafeExercises: [],
      reason:
        activeLimitations.length > 0
          ? lang === 'it-IT'
            ? `Limitazione registrata (${activeLimitations[0]}): conferma esplicitamente nel card in chat prima di sbloccare l’allenamento.`
            : lang === 'en-US'
              ? `Limitation recorded (${activeLimitations[0]}): explicitly confirm via the chat card before unlocking your workout.`
              : `Limitação registrada (${activeLimitations[0]}): confirme explicitamente no card do chat antes de liberar o treino.`
          : lang === 'it-IT'
            ? 'Prima di sbloccare l’allenamento, conferma in chat se hai dolori, infortuni o limitazioni fisiche (oppure se è tutto ok).'
            : lang === 'en-US'
              ? 'Before unlocking your workout, confirm in chat whether you have any pain, injuries, or physical limitations (or none).'
              : 'Antes de liberar o treino, confirme no chat se há alguma dor, lesão ou limitação física (ou confirme que está tudo liberado).',
    };
  }
  if (activeLimitations.length > 0 && state.workout.status !== 'descanso' && state.workout.exercises.length > 0) {
    const sessionSafety = evaluateWorkoutSessionSafety(state, state.workout);
    if (!sessionSafety.safe) {
      const names = sessionSafety.unsafeExercises.map((u) => u.name).join(', ');
      return {
        ready: false,
        status: 'paused_for_safety',
        activeLimitations,
        unsafeExercises: sessionSafety.unsafeExercises,
        reason:
          lang === 'it-IT'
            ? `Allenamento in pausa per sicurezza (${activeLimitations[0]}): ${names} non è compatibile. Adatta in chat o chiarisci prima di iniziare (la scheda del Coach resta preservata).`
            : lang === 'en-US'
              ? `Workout paused for safety (${activeLimitations[0]}): ${names} conflicts with your active limitation. Adapt or clarify in chat before starting (Coach plan preserved).`
              : `Treino pausado por segurança (${activeLimitations[0]}): ${names} conflita com sua limitação ativa. Adapte ou esclareça no chat antes de iniciar (a ficha original segue preservada).`,
      };
    }
  }
  return {
    ready: true,
    status: 'confirmed',
    activeLimitations,
    unsafeExercises: [],
    reason: null,
  };
}

export interface MissionPenaltyEligibilityResult {
  eligible: boolean;
  blockedBySafetyOrConfirmation: boolean;
  reason: string | null;
  protectedReason?: string;
  mission: NonNullable<GutoState['dailyMissions']>[number];
}

/**
 * Autoridade operacional única de elegibilidade para penalização (-20 XP) de missão não cumprida.
 * O GUTO nunca penaliza uma missão cuja execução ele próprio impediu por segurança
 * ou por confirmação obrigatória ainda pendente.
 */
export function evaluateDailyMissionPenaltyEligibility(
  state: GutoState,
  operationalDate: string = state.activeDate,
): MissionPenaltyEligibilityResult {
  const mission = resolveOfficialDailyMission(state, operationalDate);

  if (!state.activation.completed || !state.pacto.active) {
    return {
      eligible: false,
      blockedBySafetyOrConfirmation: false,
      reason: 'activation_or_pacto_incomplete',
      mission,
    };
  }
  if (state.xpProtection.active) {
    return {
      eligible: false,
      blockedBySafetyOrConfirmation: false,
      reason: 'xp_protection_active',
      mission,
    };
  }
  if (
    mission.status !== 'OPEN' ||
    (state.xpEventKeys ?? []).includes(`daily_mission:${operationalDate}`) ||
    (state.xpEventKeys ?? []).includes(`daily_mission_miss:${operationalDate}`) ||
    state.validatedWorkoutDates.includes(operationalDate)
  ) {
    return {
      eligible: false,
      blockedBySafetyOrConfirmation: false,
      reason: 'mission_already_resolved',
      mission,
    };
  }

  const physicalReadiness = evaluatePhysicalReadinessStatus(state);
  const dietSafety = evaluateDietPlanSafetyStatus(state);

  // Proteção decorre da indisponibilidade efetiva DA MISSÃO OFICIAL correspondente:
  // - Segurança física bloqueia apenas WORKOUT (nunca protege automaticamente HYDRATION ou DIET).
  // - Segurança alimentar bloqueia apenas DIET (nunca protege automaticamente WORKOUT ou HYDRATION).
  if (mission.type === 'WORKOUT') {
    if (physicalReadiness.status === 'pending_confirmation') {
      return {
        eligible: false,
        blockedBySafetyOrConfirmation: true,
        reason: 'physical_readiness_pending',
        protectedReason:
          physicalReadiness.reason ??
          'Confirmação obrigatória de segurança física pendente para o treino — sem penalização de XP.',
        mission,
      };
    }
    if (physicalReadiness.status === 'paused_for_safety' || Boolean(state.weeklyPlan.safetyBlocked)) {
      return {
        eligible: false,
        blockedBySafetyOrConfirmation: true,
        reason:
          physicalReadiness.status === 'paused_for_safety'
            ? 'workout_paused_for_safety'
            : 'workout_safety_blocked',
        protectedReason:
          physicalReadiness.reason ??
          state.weeklyPlan.safetyConflictReason ??
          'Sessão pausada por segurança física — sem penalização de XP.',
        mission,
      };
    }
  }

  if (mission.type === 'DIET' && dietSafety.suspended) {
    return {
      eligible: false,
      blockedBySafetyOrConfirmation: true,
      reason: dietSafety.requiresFoodReadinessConfirmation
        ? 'food_readiness_pending'
        : 'diet_safety_suspended',
      protectedReason:
        dietSafety.reason ?? 'Dieta suspensa por segurança alimentar — sem penalização de XP.',
      mission,
    };
  }

  return {
    eligible: true,
    blockedBySafetyOrConfirmation: false,
    reason: null,
    mission,
  };
}

export interface DietSafetyStatus {
  suspended: boolean;
  reason: string | null;
  violations: Array<{
    slotCategory: MealCategory;
    slotLabel: string;
    foodName: string;
    restrictedToken: string;
  }>;
  violatedSlotCategories: MealCategory[];
  pendingClarifications: FoodRestrictionItem[];
  requiresFoodReadinessConfirmation: boolean;
  requiresProfessionalReview: boolean;
  isProfessionalProtected: boolean;
  canOfferSafeAlternatives: boolean;
  authorName?: string;
  sourceLabel: string;
  modality: string;
}

/**
 * F11 — Verdade oficial única de segurança alimentar para TODAS as superfícies
 * (DietView, ferramentas do chat, dossiê do agente e Estúdio).
 * Combina prontidão alimentar (`safetyReadiness.food`), `dietPlan.safetyBlocked`,
 * pendências alimentares não esclarecidas e validação ao vivo de todos os slots.
 */
/**
 * CONTR-09 (item 9 do fundador): investigação e recuperação de débitos de
 * XP cobrados por missões que a Dupla não tinha como cumprir.
 *
 * A classificação completa (provavelmente indevido × legítimo ×
 * indeterminado, com a evidência de cada um) vive em classifyXpDebits
 * (CONTR-09R): o padrão é prova a partir do estado oficial, não janela
 * de datas — débito de hidratação com prontidão física pendente NÃO é
 * indevido por si só, porque pelo desenho por domínio essa pendência
 * nunca protegeu hidratação e, depois do DOT-02, a missão é acessível.
 */
export interface UndueXpDebit {
  operationalDay: string;
  missionType: string;
  xpDelta: number;
  gate: 'physical' | 'food';
  gateConfirmedAt?: string;
}

export type XpDebitVerdict = 'provably_undue' | 'legitimate' | 'indeterminate';

export interface ClassifiedXpDebit extends UndueXpDebit {
  verdict: XpDebitVerdict;
  evidence: string;
}

/**
 * CONTR-09R (auditoria do fundador sobre ae2ea86): a primeira versão do
 * detector marcava como indevido TODO débito anterior à confirmação de
 * prontidão — inclusive penalização legítima de hidratação posterior à
 * correção DOT-02 com a prontidão física ainda pendente (pelo desenho por
 * domínio, pendência física nunca protegeu hidratação). O padrão agora é
 * PROVA, não janela: cada débito FAILED com xpDelta negativo é classificado
 * com a evidência que o estado oficial sustenta, e só o comprovadamente
 * indevido entra em detectUndueXpDebits (e, portanto, na recuperação).
 *
 * - WORKOUT cobrado com prontidão física pendente naquele dia: o próprio
 *   motor protege esse caso — o débito contradiz a regra do motor.
 * - DIET cobrado com prontidão alimentar pendente naquele dia: idem.
 * - HYDRATION (e demais tipos) atrás do portão físico: indevido apenas com
 *   a assinatura completa do bloqueio — dia anterior à confirmação física
 *   E nenhum engajamento bem-sucedido até aquele dia (nenhuma missão
 *   COMPLETED, nenhuma água ou refeição registrada): a Dupla nunca tinha
 *   conseguido usar o app, e na interface anterior ao DOT-02 a tela de
 *   segurança substituía TODA a superfície de missões. Com engajamento
 *   comprovado, havia caminho de acesso e a cobrança segue o desenho.
 * - Sem data de confirmação para delimitar a janela (prontidão confirmada
 *   sem carimbo, ou ainda pendente hoje), o débito é INDETERMINADO:
 *   entra no relatório ao fundador, nunca na recuperação automática.
 */
export function classifyXpDebits(state: GutoState): ClassifiedXpDebit[] {
  const physicalDay = state.safetyReadiness?.physicalConfirmedAt?.slice(0, 10);
  const foodDay = state.safetyReadiness?.foodConfirmedAt?.slice(0, 10);
  const physicalConfirmed = state.safetyReadiness?.physical === 'confirmed';
  const foodConfirmed = state.safetyReadiness?.food === 'confirmed';
  const engagementDays = [
    ...(state.dailyMissions ?? [])
      .filter((m) => m.status === 'COMPLETED')
      .map((m) => m.operationalDay),
    ...Object.entries(state.waterByDate ?? {})
      .filter(([, v]) => (v ?? 0) > 0)
      .map(([d]) => d),
    ...(state.meals ?? []).map((m) => m.date),
  ].sort();
  const hadEngagementOnOrBefore = (day: string) => engagementDays.some((d) => d <= day);
  const out: ClassifiedXpDebit[] = [];
  for (const mission of state.dailyMissions ?? []) {
    if (mission.status !== 'FAILED' || (mission.xpDelta ?? 0) >= 0) continue;
    const day = mission.operationalDay;
    const base = {
      operationalDay: day,
      missionType: mission.type,
      xpDelta: mission.xpDelta ?? 0,
    };
    if (mission.type === 'WORKOUT' || mission.type === 'DIET') {
      const isWorkout = mission.type === 'WORKOUT';
      const gateDay = isWorkout ? physicalDay : foodDay;
      const gateConfirmed = isWorkout ? physicalConfirmed : foodConfirmed;
      const gate: 'physical' | 'food' = isWorkout ? 'physical' : 'food';
      const gateConfirmedAt = isWorkout
        ? state.safetyReadiness?.physicalConfirmedAt
        : state.safetyReadiness?.foodConfirmedAt;
      if (gateDay ? day < gateDay : !gateConfirmed) {
        out.push({
          ...base,
          gate,
          gateConfirmedAt,
          verdict: 'provably_undue',
          evidence: `Missão ${mission.type} cobrada em ${day} com a prontidão ${isWorkout ? 'física' : 'alimentar'} pendente naquele dia — o motor protege exatamente este caso; o débito contradiz a regra do próprio motor.`,
        });
      } else if (!gateDay) {
        out.push({
          ...base,
          gate,
          gateConfirmedAt,
          verdict: 'indeterminate',
          evidence: `Prontidão ${isWorkout ? 'física' : 'alimentar'} confirmada sem carimbo de data: não é possível delimitar a janela de pendência daquele dia.`,
        });
      } else {
        out.push({
          ...base,
          gate,
          gateConfirmedAt,
          verdict: 'legitimate',
          evidence: `Cobrança em ${day}, depois da confirmação de prontidão (${gateDay}): penalização do desenho econômico por domínio.`,
        });
      }
      continue;
    }
    // HYDRATION e demais tipos: o portão relevante é o físico (a tela que
    // substituía a superfície de missões na interface pré-DOT-02).
    if (physicalDay && day >= physicalDay) {
      out.push({
        ...base,
        gate: 'physical',
        gateConfirmedAt: state.safetyReadiness?.physicalConfirmedAt,
        verdict: 'legitimate',
        evidence: `Cobrança em ${day}, depois da confirmação física (${physicalDay}): a missão estava acessível.`,
      });
    } else if (physicalDay && day < physicalDay && !hadEngagementOnOrBefore(day)) {
      out.push({
        ...base,
        gate: 'physical',
        gateConfirmedAt: state.safetyReadiness?.physicalConfirmedAt,
        verdict: 'provably_undue',
        evidence: `Cobrança em ${day}, antes da confirmação física (${physicalDay}) e sem nenhum engajamento bem-sucedido até esse dia (nenhuma missão concluída, água ou refeição registrada): assinatura do bloqueio total da interface pré-DOT-02.`,
      });
    } else if (physicalDay && day < physicalDay) {
      out.push({
        ...base,
        gate: 'physical',
        gateConfirmedAt: state.safetyReadiness?.physicalConfirmedAt,
        verdict: 'legitimate',
        evidence: `Havia engajamento bem-sucedido até ${day}: existia caminho de acesso, e pelo desenho por domínio a pendência física não protege ${mission.type}.`,
      });
    } else {
      out.push({
        ...base,
        gate: 'physical',
        gateConfirmedAt: state.safetyReadiness?.physicalConfirmedAt,
        verdict: 'indeterminate',
        evidence: physicalConfirmed
          ? 'Prontidão física confirmada sem carimbo de data: a janela de pendência não é delimitável pelo estado.'
          : 'Prontidão física ainda pendente hoje: pelo desenho atual a cobrança é válida, e o estado não prova em que interface os dias passados correram. Requer contexto da jornada para decidir.',
      });
    }
  }
  return out;
}

export function detectUndueXpDebits(state: GutoState): UndueXpDebit[] {
  return classifyXpDebits(state)
    .filter((d) => d.verdict === 'provably_undue')
    .map(({ operationalDay, missionType, xpDelta, gate, gateConfirmedAt }) => ({
      operationalDay,
      missionType,
      xpDelta,
      gate,
      gateConfirmedAt,
    }));
}

/**
 * Recuperação (só executar com a regra aprovada pelo fundador): credita de
 * volta cada débito indevido no PRÓPRIO dia da cobrança (xpTotal e
 * xpByDate coerentes), converte a entrada do ledger em PROTECTED com
 * xpDelta 0 — a mesma forma que o motor usa para dias protegidos — e
 * preserva o valor original na razão e no log de auditoria de decisões.
 * Penalizações legítimas não são alteradas. Idempotente: depois da
 * recuperação, detectUndueXpDebits devolve vazio.
 */
export function recoverUndueXpDebits(state: GutoState): { nextState: GutoState; recovered: UndueXpDebit[] } {
  const recovered = detectUndueXpDebits(state);
  if (!recovered.length) return { nextState: state, recovered };
  const keys = new Set(recovered.map((r) => `${r.operationalDay}:${r.missionType}`));
  let next: GutoState = {
    ...state,
    dailyMissions: (state.dailyMissions ?? []).map((mission) => {
      if (!keys.has(`${mission.operationalDay}:${mission.type}`) || mission.status !== 'FAILED') return mission;
      const debit = recovered.find((r) => r.operationalDay === mission.operationalDay && r.missionType === mission.type);
      return {
        ...mission,
        status: 'PROTECTED' as const,
        xpDelta: 0,
        protectedReason: `Débito revertido (CONTR-09): missão ${mission.type} cobrada em ${mission.operationalDay} antes da confirmação de prontidão (${debit?.gate === 'food' ? 'alimentar' : 'física'}), quando a superfície de missões estava bloqueada pela tela de segurança. Valor original: ${mission.xpDelta} XP.`,
      };
    }),
  };
  for (const debit of recovered) {
    const credit = -debit.xpDelta;
    next = {
      ...next,
      xpTotal: next.xpTotal + credit,
      xpByDate: {
        ...next.xpByDate,
        [debit.operationalDay]: (next.xpByDate[debit.operationalDay] ?? 0) + credit,
      },
    };
    next = appendDecisionAudit(next, {
      toolName: 'recover_undue_xp_debit',
      humanLabel: 'Débito de XP indevido revertido',
      summary: `Missão ${debit.missionType} de ${debit.operationalDay}: ${debit.xpDelta} XP revertidos (portão ${debit.gate === 'food' ? 'alimentar' : 'físico'} confirmado em ${debit.gateConfirmedAt ?? 'pendente'}).`,
      ok: true,
      timestamp: new Date().toISOString(),
      xpAwarded: credit,
    });
  }
  return { nextState: next, recovered };
}

export function evaluateDietPlanSafetyStatus(state: GutoState): DietSafetyStatus {
  const isPro = isProfessionalProtectedDietPlan(state.dietPlan);
  const readiness = resolveSafetyReadiness(state);
  const foodReadinessPending = readiness.food !== 'confirmed';
  const pendingCheck = hasMaterialPendingFoodSafetyBlock(state);
  const activeExclusions = collectAllConfirmedFoodExclusions(state);
  const liveValidation =
    activeExclusions.length > 0
      ? validateDietPlanAgainstRestrictions(state.dietPlan.slots, activeExclusions)
      : { valid: true, violations: [] };

  const violatedSlotCategories: MealCategory[] = Array.from(
    new Set(
      liveValidation.violations
        .map((v) => state.dietPlan.slots.find((s) => s.label === v.slotLabel)?.category)
        .filter((c): c is MealCategory => Boolean(c)),
    ),
  );

  const violations = liveValidation.violations.map((v) => ({
    slotCategory:
      state.dietPlan.slots.find((s) => s.label === v.slotLabel)?.category ?? ('almoco' as MealCategory),
    slotLabel: v.slotLabel,
    foodName: v.foodName,
    restrictedToken: v.restrictedToken,
  }));

  const hasConflict = Boolean(state.dietPlan.safetyBlocked) || !liveValidation.valid;
  const suspended = foodReadinessPending || hasConflict || pendingCheck.blocked;

  let reason: string | null = null;
  if (foodReadinessPending) {
    const lang = state.settings.language;
    reason =
      lang === 'it-IT'
        ? 'Conferma le tue restrizioni o preferenze alimentari in chat prima di sbloccare la dieta.'
        : lang === 'en-US'
          ? 'Confirm your food restrictions or preferences in chat before unlocking your meal plan.'
          : 'Confirme suas restrições ou preferências alimentares no chat antes de liberar a dieta.';
  } else if (!liveValidation.valid) {
    const itemsText = violations
      .map((v) => `${v.foodName} (${v.slotLabel})`)
      .join(', ');
    reason =
      state.dietPlan.safetyConflictReason ||
      `Prescrição alimentar suspensa por segurança: conflito com restrição ativa em ${itemsText}.`;
  } else if (state.dietPlan.safetyBlocked) {
    reason =
      state.dietPlan.safetyConflictReason ||
      'Prescrição alimentar suspensa preventivamente por segurança alimentar até revisão.';
  } else if (pendingCheck.blocked) {
    reason = `Restrição alimentar pendente de esclarecimento (${pendingCheck.pendingItems
      .map((p) => p.rawText)
      .join(', ')}) — recomendação alimentar suspensa até confirmação.`;
  }

  return {
    suspended,
    reason,
    violations,
    violatedSlotCategories,
    pendingClarifications: pendingCheck.pendingItems,
    requiresFoodReadinessConfirmation: foodReadinessPending,
    requiresProfessionalReview: Boolean(isPro && (suspended || state.dietPlan.needsProfessionalReview)),
    isProfessionalProtected: isPro,
    canOfferSafeAlternatives: !isPro && !pendingCheck.blocked && !foodReadinessPending,
    authorName: state.dietPlan.authorName,
    sourceLabel: state.dietPlan.sourceLabel,
    modality: state.dietPlan.modality ?? state.dietPlan.prescribedBy ?? 'guto',
  };
}

export type MissionCompletionAuthority =
  | { kind: 'ui_confirmation'; actorId?: string }
  | {
      kind: 'model_turn';
      mode: 'chat' | 'proactive';
      turnUserMessage: string;
      userDeclarationQuote?: string;
      declarationType?: string;
    };

export interface MissionCompletionAuthorizationInput {
  outcome: DailyMissionOutcome | 'unknown' | undefined;
  opportunistic?: boolean;
  authority: MissionCompletionAuthority;
}

export interface MissionCompletionAuthorizationResult {
  allowed: boolean;
  reason?: string;
  requiresExplicitUserConfirmation?: boolean;
}

const CLAUSE_GRAMMATICAL_NEGATION_RE =
  /(?:^|\s)(?:nao|n|nem|nunca|jamais|sem|not|didn'?t|did\s+not|don'?t|do\s+not|haven'?t|have\s+not|couldn'?t|could\s+not|never|without|non|mai|senza)(?=\s|$)/i;

const CLAUSE_FUTURE_OR_INTENT_RE =
  /(?:^|\s)(?:vou|irei|quero|queria|pretendo|planejo|amanha|se\s+eu|going\s+to|gonna|will|want\s+to|plan\s+to|tomorrow|if\s+i|voglio|vorrei|andro|domani|se\s+finisco|devo|dovrei)(?=\s|$)/i;

const CLAUSE_RESTRICTIVE_OR_PARTIAL_RE =
  /(?:^|\s)(?:apenas|somente|metade|parcial|parcialmente|incompleto|incompleta|quase|interrompi|interrompido|parei|abandonei|desisti|faltou|faltam|falta|aquecimento|alongamento|only|half|part\s+of|partially|almost|stopped|quit|skipped|unfinished|incomplete|warm\s*-?\s*up|warmup|stretching|solo|soltanto|appena|parziale|parzialmente|quasi|interrotto|fermato|fermata|manca|mancano|riscaldamento)(?=\s|$)|\bso\s+(?:o|a|os|as|um|uma|uns|umas|fiz|consegui|deu|parte|metade|aquecimento|alongamento|\d+)\b/i;

const RAW_ITALIAN_HALF_RE = /\bmetà\b/i;

const THIRD_PARTY_PRONOUN_SUBJECT_RE =
  /^(?:ele|ela|eles|elas|he|she|they|lui|lei|loro)\b/i;

const THIRD_PARTY_PERSON_NOUN =
  '(?:irmao|irma|amigo|amiga|marido|esposa|namorado|namorada|companheiro|companheira|filho|filha|pai|mae|primo|prima|colega|parceiro|parceira|personal|coach|treinador|vizinho|vizinha|brother|sister|friend|husband|wife|boyfriend|girlfriend|partner|son|daughter|dad|father|mom|mother|coworker|colleague|trainer|neighbor|fratello|sorella|amico|amica|marito|moglie|fidanzato|fidanzata|compagno|compagna|figlio|figlia|padre|madre|collega|vicino)';

const THIRD_PARTY_SUBJECT_PHRASE_RE = new RegExp(
  `(?:^|\\s)(?:meu|minha|meus|minhas|seu|sua|o|a|um|uma|my|his|her|their|the|mio|mia|il\\s+mio|la\\s+mia|suo|sua)\\s+${THIRD_PARTY_PERSON_NOUN}(?=\\s|$)`,
  'i',
);

const COMITATIVE_THIRD_PARTY_RE = new RegExp(
  `(?:^|\\s)(?:com|with|con)\\s+(?:o\\s+|a\\s+|il\\s+|la\\s+)?(?:meu|minha|meus|minhas|seu|sua|my|his|her|their|mio|mia|suo|sua)?\\s*${THIRD_PARTY_PERSON_NOUN}(?=\\s|$)`,
  'i',
);

const THIRD_PARTY_SINGULAR_VERB_RE =
  /(?:^|\s)(?:terminou|concluiu|finalizou|completou|fez|cumpriu|treinou|ha\s+finito|ha\s+completato|ha\s+concluso|ha\s+fatto|si\s+e\s+allenat[oa])(?=\s|$)/i;

const COMPLETION_PREDICATE_RE =
  /(?:^|\s)(?:terminei|conclui|finalizei|fechei|completei|cumpri|bati|treinei|zerei|bebi|alcancei|feito|feita|concluido|concluida|finalizado|finalizada|completo|completa|pago|finished|completed|done|worked\s+out|crushed|wrapped\s+up|hit\s+my|met\s+my|drank\s+my|finito|completato|concluso|chiuso|allenato|allenata|raggiunto|bevuto)(?=\s|$)|\b(?:fiz|did|fatto)\s+(?:o\s+treino|todo|tudo|a\s+sessao|a\s+missao|a\s+hidratacao|a\s+dieta|my\s+workout|the\s+workout|today'?s\s+workout|l'?allenamento|il\s+workout|tutto)\b/i;

function normalizeCompletionQuote(text: string): string {
  return normalizeText(text)
    .replace(/[^a-z0-9\s']/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function splitMessageIntoStructuralClauses(rawMessage: string): Array<{ raw: string; endsWithQuestion: boolean }> {
  const results: Array<{ raw: string; endsWithQuestion: boolean }> = [];
  const primarySegments = rawMessage.match(/[^.!?\n;]+[.!?\n;]*/g) ?? [rawMessage];
  for (const seg of primarySegments) {
    const endsWithQuestion = seg.trim().endsWith('?');
    const stripped = seg.replace(/[.!?\n;]+$/g, '').trim();
    if (!stripped) continue;
    const conjParts = stripped
      .split(/\s+\b(?:mas|porem|porém|ma|però|pero|but|however)\b\s+/i)
      .map((c) => c.trim())
      .filter((c) => c.length > 0);
    for (let idx = 0; idx < conjParts.length; idx += 1) {
      results.push({
        raw: conjParts[idx],
        endsWithQuestion: endsWithQuestion && idx === conjParts.length - 1,
      });
    }
  }
  return results;
}

function hasThirdPartySubject(normClause: string): boolean {
  if (THIRD_PARTY_PRONOUN_SUBJECT_RE.test(normClause)) return true;
  if (THIRD_PARTY_SINGULAR_VERB_RE.test(normClause)) return true;
  if (THIRD_PARTY_SUBJECT_PHRASE_RE.test(normClause) && !COMITATIVE_THIRD_PARTY_RE.test(normClause)) {
    return true;
  }
  return false;
}

function hasPartialOrRestrictiveScope(rawClause: string, normClause: string): boolean {
  return CLAUSE_RESTRICTIVE_OR_PARTIAL_RE.test(normClause) || RAW_ITALIAN_HALF_RE.test(rawClause);
}

/**
 * Portão único de autoridade operacional para conclusão de treino/missão e concessão de mérito (+30 XP).
 * Impede que uma ferramenta ou modelo invente uma vitória sem evidência material vinculada:
 * - Confirmação explícita da interface (`ui_confirmation`) sempre autoriza desfechos explícitos.
 * - Em turno do modelo (`model_turn`), desfechos que concedem mérito (`completed` | `interrupted_adapted`)
 *   EXIGEM citação literal do usuário ancorada em fronteira de cláusula da mensagem deste turno e
 *   verificação estrutural/gramatical em 5 eixos (polaridade, modo/tempo, sujeito em 1ª pessoa,
 *   completude vs escopo parcial/restritivo e predicado explícito de conclusão), sem lista rígida de frases.
 * - Preserva o relato explícito de boa-fé (sem exigir foto, GPS, registro de séries ou confirmação repetida).
 */
const VALID_EXPLICIT_MISSION_OUTCOMES = new Set<DailyMissionOutcome>([
  'completed',
  'interrupted_adapted',
  'partial',
  'interrupted',
  'not_done',
]);

export function authorizeMissionCompletion(
  params: MissionCompletionAuthorizationInput,
): MissionCompletionAuthorizationResult {
  const rawOutcome = params.outcome;
  const outcome = rawOutcome ?? 'unknown';
  const isValidExplicitOutcome =
    typeof rawOutcome === 'string' &&
    VALID_EXPLICIT_MISSION_OUTCOMES.has(rawOutcome as DailyMissionOutcome);

  if (params.opportunistic) {
    if (rawOutcome !== undefined && !isValidExplicitOutcome) {
      return {
        allowed: false,
        requiresExplicitUserConfirmation: true,
        reason: `Desfecho inválido ("${String(rawOutcome)}"). Informe completed, interrupted_adapted, partial, interrupted ou not_done.`,
      };
    }
    if (params.authority.kind === 'model_turn' && params.authority.mode === 'proactive') {
      return {
        allowed: false,
        reason: 'Turno proativo não pode registrar treino oportunista sem declaração do usuário.',
      };
    }
    return { allowed: true };
  }

  if (!isValidExplicitOutcome) {
    return {
      allowed: false,
      requiresExplicitUserConfirmation: true,
      reason: `Desfecho real da missão ausente ou inválido ("${String(outcome)}"). Informe completed, interrupted_adapted, partial, interrupted ou not_done.`,
    };
  }

  const grantsMerit = outcome === 'completed' || outcome === 'interrupted_adapted';

  if (params.authority.kind === 'ui_confirmation') {
    return { allowed: true };
  }

  // Model turn: proactive turns can NEVER self-award merit or conclude a workout/mission.
  if (params.authority.mode === 'proactive') {
    return {
      allowed: false,
      requiresExplicitUserConfirmation: true,
      reason: 'Ação proativa não pode concluir missão ou conceder XP sem declaração ou confirmação do usuário.',
    };
  }

  // Non-merit honest outcomes (partial, interrupted, not_done) never award XP or mark workout completed.
  if (!grantsMerit) {
    return { allowed: true };
  }

  // Merit-granting outcome from model turn: MUST be bound to grounded user declaration evidence!
  const rawTurnMsg = params.authority.turnUserMessage?.trim() ?? '';
  const rawQuote = params.authority.userDeclarationQuote?.trim() ?? '';

  if (!rawTurnMsg || rawQuote.length < 4) {
    return {
      allowed: false,
      requiresExplicitUserConfirmation: true,
      reason:
        'Conclusão de treino/missão exige evidência literal da declaração do usuário neste turno (userDeclarationQuote) ou confirmação explícita na interface. Nenhuma ferramenta pode fabricar conclusão por conta própria.',
    };
  }

  if (
    params.authority.declarationType !== undefined &&
    params.authority.declarationType !== 'explicit_completion'
  ) {
    return {
      allowed: false,
      requiresExplicitUserConfirmation: true,
      reason:
        'Tipo de declaração não confirma conclusão explícita; nenhuma vitória ou XP foi atribuído.',
    };
  }

  const normQuote = normalizeCompletionQuote(rawQuote);
  if (normQuote.length < 4) {
    return {
      allowed: false,
      requiresExplicitUserConfirmation: true,
      reason: 'Citação de evidência insuficiente para comprovar conclusão.',
    };
  }

  // Structural clause-boundary grounding: quote MUST match a clause starting cleanly at a clause boundary
  // (prevents mid-clause slicing such as quoting "terminei o treino" out of "Não terminei o treino").
  const clauses = splitMessageIntoStructuralClauses(rawTurnMsg);
  let matchedClauseIndex = -1;
  for (let i = 0; i < clauses.length; i += 1) {
    const normClause = normalizeCompletionQuote(clauses[i].raw);
    if (!normClause) continue;
    if (normClause === normQuote || normClause.startsWith(`${normQuote} `)) {
      matchedClauseIndex = i;
      break;
    }
    // Also allow matching after a comma/colon boundary inside the clause when the prefix has no negation/third-party
    const subParts = clauses[i].raw.split(/[,:]+/).map((p) => p.trim()).filter(Boolean);
    for (let j = 0; j < subParts.length; j += 1) {
      const normSub = normalizeCompletionQuote(subParts[j]);
      if (normSub === normQuote || normSub.startsWith(`${normQuote} `)) {
        const prefixBeforeSub = normalizeCompletionQuote(subParts.slice(0, j).join(' '));
        if (
          !CLAUSE_GRAMMATICAL_NEGATION_RE.test(prefixBeforeSub) &&
          !hasThirdPartySubject(prefixBeforeSub)
        ) {
          matchedClauseIndex = i;
          break;
        }
      }
    }
    if (matchedClauseIndex >= 0) break;
  }

  if (matchedClauseIndex < 0) {
    return {
      allowed: false,
      requiresExplicitUserConfirmation: true,
      reason:
        'A citação de conclusão informada pelo modelo não corresponde a uma cláusula literal da mensagem do usuário — conclusão bloqueada.',
    };
  }

  const matchedClause = clauses[matchedClauseIndex];
  const matchedClauseNorm = normalizeCompletionQuote(matchedClause.raw);

  // Axis 1: Grammatical negation guard on the matched clause
  if (CLAUSE_GRAMMATICAL_NEGATION_RE.test(matchedClauseNorm)) {
    return {
      allowed: false,
      requiresExplicitUserConfirmation: true,
      reason:
        'A cláusula citada contém negação gramatical e não comprova conclusão — missão mantida sem vitória inventada.',
    };
  }

  // Axis 2: Interrogative / future / hypothetical mood guard
  if (matchedClause.endsWithQuestion || CLAUSE_FUTURE_OR_INTENT_RE.test(matchedClauseNorm)) {
    return {
      allowed: false,
      requiresExplicitUserConfirmation: true,
      reason:
        'A declaração está em forma interrogativa, futura ou hipotética e não comprova conclusão realizada — esclareça ou peça confirmação na interface.',
    };
  }

  // Axis 3: Grammatical person / third-party subject guard (e.g. "Meu irmão terminou o treino")
  if (hasThirdPartySubject(matchedClauseNorm)) {
    return {
      allowed: false,
      requiresExplicitUserConfirmation: true,
      reason:
        'A declaração refere-se à ação de outra pessoa (sujeito de 3ª pessoa) e não à conclusão pela própria pessoa da Dupla — 0 XP atribuído.',
    };
  }

  // Axis 4: Completeness / restrictive partial scope guard (e.g. "Fiz só o aquecimento", "Fiz metade")
  if (hasPartialOrRestrictiveScope(matchedClause.raw, matchedClauseNorm)) {
    return {
      allowed: false,
      requiresExplicitUserConfirmation: true,
      reason:
        'A declaração indica execução parcial ou restrita (ex.: apenas aquecimento ou parte da sessão) — registre como partial (0 XP) ou esclareça antes de concluir.',
    };
  }

  // Axis 5: Explicit completion/fulfillment predicate guard (blocks ambiguous non-completion remarks)
  if (!COMPLETION_PREDICATE_RE.test(matchedClauseNorm)) {
    return {
      allowed: false,
      requiresExplicitUserConfirmation: true,
      reason:
        'Falta evidência material de conclusão explícita na declaração do usuário — esclareça ou solicite confirmação pela interface.',
    };
  }

  // Trailing-clause guard: do not allow cherry-picking an earlier clause when a subsequent clause
  // negates or restricts completion (e.g. "Treinei hoje, mas parei na metade" / "Fui treinar. Não terminei.").
  const trailingClauses = clauses.slice(matchedClauseIndex + 1);
  if (trailingClauses.length > 0) {
    const lastClause = trailingClauses[trailingClauses.length - 1];
    const lastClauseNorm = normalizeCompletionQuote(lastClause.raw);
    if (
      CLAUSE_GRAMMATICAL_NEGATION_RE.test(lastClauseNorm) ||
      hasPartialOrRestrictiveScope(lastClause.raw, lastClauseNorm)
    ) {
      return {
        allowed: false,
        requiresExplicitUserConfirmation: true,
        reason:
          'A mensagem do usuário termina negando ou restringindo a conclusão da sessão — vitória bloqueada e 0 XP atribuído.',
      };
    }
  }

  return { allowed: true };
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

export interface LearnedLoadMatch {
  exerciseId: string;
  exerciseName: string;
  baseLoadKg: number;
  recommendedLoadKg: number;
  decision: NonNullable<GutoState['learnedLoadsByExercise']>[string]['decision'];
  reasonCode: string;
  updatedOnDate: string;
  entry: NonNullable<GutoState['learnedLoadsByExercise']>[string];
}

// FIX-E (recuperação de feedback com proveniência incorreta): registros
// anteriores à FIN-2 foram vinculados à sessão/data atuais sem prova — e
// cargas aprendidas derivadas deles seguiram influenciando sessões. A
// recuperação CLASSIFICA cada registro contra o histórico oficial
// (sessão existente, mesma data, não-descanso) e marca o que não pode ser
// comprovado como 'unverified'. NENHUM fato é reescrito: datas, séries e
// cargas ficam como estão — histórico ausente não é inventado. Carga
// marcada 'unverified' não se aplica automaticamente às próximas sessões.
export interface FeedbackProvenanceAudit {
  feedbackTotal: number;
  feedbackVerified: number;
  feedbackUnverified: number;
  loadsTotal: number;
  loadsVerified: number;
  loadsUnverified: number;
}

function sessionProvenanceVerifies(
  state: GutoState,
  sourceSessionId: string | undefined,
  date: string,
): boolean {
  if (!sourceSessionId) return false;
  const hist = (state.workoutHistory ?? []).find((h) => h.id === sourceSessionId);
  return Boolean(hist && hist.date === date && hist.status !== 'descanso');
}

export function auditFeedbackProvenance(state: GutoState): FeedbackProvenanceAudit {
  const feedback = state.exerciseFeedbackHistory ?? [];
  const loads = Object.values(state.learnedLoadsByExercise ?? {});
  const fv = feedback.filter((f) => sessionProvenanceVerifies(state, f.sourceSessionId, f.date)).length;
  const lv = loads.filter((l) => sessionProvenanceVerifies(state, l.sourceSessionId, l.updatedOnDate)).length;
  return {
    feedbackTotal: feedback.length,
    feedbackVerified: fv,
    feedbackUnverified: feedback.length - fv,
    loadsTotal: loads.length,
    loadsVerified: lv,
    loadsUnverified: loads.length - lv,
  };
}

export function recoverFeedbackProvenance(state: GutoState): { nextState: GutoState; audit: FeedbackProvenanceAudit } {
  const audit = auditFeedbackProvenance(state);
  const exerciseFeedbackHistory = (state.exerciseFeedbackHistory ?? []).map((f) => ({
    ...f,
    provenanceStatus: (sessionProvenanceVerifies(state, f.sourceSessionId, f.date) ? 'verified' : 'unverified') as 'verified' | 'unverified',
  }));
  const learnedLoadsByExercise = Object.fromEntries(
    Object.entries(state.learnedLoadsByExercise ?? {}).map(([key, l]) => [
      key,
      {
        ...l,
        provenanceStatus: (sessionProvenanceVerifies(state, l.sourceSessionId, l.updatedOnDate) ? 'verified' : 'unverified') as 'verified' | 'unverified',
      },
    ]),
  );
  return { nextState: { ...state, exerciseFeedbackHistory, learnedLoadsByExercise }, audit };
}

// ---------------------------------------------------------------------------
// CIRCUITO DE FEEDBACK E EVOLUÇÃO SEMANAL (Floorplan final: ui.feedback e
// cycle.week) — integração das peças existentes, sem motor novo:
// 1) o aplicativo deriva o feedback de execução da PRÓPRIA sessão oficial
//    (séries, cargas e reps já declarados no app) somado a UMA percepção
//    simples e opcional (FACIL/BOA/PESADA/DOR) — sem questionário, sem IA;
// 2) no fechamento da semana, o motor de progressão existente decide SOMENTE
//    com evidência de proveniência verificada, dentro da autoridade
//    existente (authorizePrescriptionChange + allowSessionAdaptation);
//    sem evidência suficiente, nenhuma progressão é inventada.
// ---------------------------------------------------------------------------

export type SessionFeedbackDifficulty = 'FACIL' | 'BOA' | 'PESADA' | 'DOR';

function feedbackExerciseSlug(name: string): string {
  return name
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '_');
}

export function weekStartOf(date: string): string {
  const d = new Date(`${date}T12:00:00.000Z`);
  const delta = (d.getUTCDay() + 6) % 7; // dias desde segunda-feira
  d.setUTCDate(d.getUTCDate() - delta);
  return d.toISOString().slice(0, 10);
}

export function addDaysToDate(date: string, days: number): string {
  const d = new Date(`${date}T12:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

type StoredFeedbackEntry = NonNullable<GutoState['exerciseFeedbackHistory']>[number];

/**
 * Deriva o feedback de execução de uma sessão finalizada PELO APLICATIVO:
 * as séries vêm da sessão oficial (o que o usuário declarou no app), a
 * percepção é o toque único e opcional dele. Exercício sem série concluída
 * ou sem faixa de reps não gera feedback — nada é inventado. Se a conversa
 * já registrou feedback da mesma sessão/exercício, a derivação não duplica
 * nem sobrescreve.
 */
export function deriveSessionFeedbackEntries(params: {
  state: GutoState;
  session: WorkoutSession;
  date: string;
  historyEntryId?: string;
  difficulty: SessionFeedbackDifficulty;
}): StoredFeedbackEntry[] {
  // JRN-02: a percepção registrada vale também para treino PARCIAL ou
  // INTERROMPIDO — a experiência do usuário não depende de conclusão
  // integral. Sem sessão arquivada no histórico, a proveniência é
  // declarada 'unverified' e a âncora é a própria sessão (mesmo padrão
  // honesto de registerSessionPainSafety): a percepção persiste e é
  // lida, mas NÃO serve de evidência para progressão semanal (o
  // fechamento só consome proveniência verificada). Nada é inventado:
  // exercício sem série regular concluída não gera entrada.
  const sourceSessionId = params.historyEntryId ?? params.session.id;
  const provenanceStatus = params.historyEntryId
    ? ('verified' as const)
    : ('unverified' as const);
  const existing = params.state.exerciseFeedbackHistory ?? [];
  const entries: StoredFeedbackEntry[] = [];
  for (const ex of params.session.exercises) {
    const sets = ex.sets.map((s, idx) => ({
      setNumber: idx + 1,
      loadKg: s.weightKg,
      reps: s.reps,
      techniqueType: (ex.techniqueType ?? 'STRAIGHT_SET') as
        | 'STRAIGHT_SET'
        | 'SUPERSET'
        | 'DROP_SET'
        | 'REST_PAUSE',
      completed: s.completed,
    }));
    const hasEvidence = sets.some(
      (s) =>
        s.completed &&
        s.reps > 0 &&
        s.techniqueType !== 'DROP_SET' &&
        s.techniqueType !== 'REST_PAUSE',
    );
    if (!hasEvidence) continue;
    if (typeof ex.repRangeLow !== 'number' || typeof ex.repRangeHigh !== 'number') continue;
    const exerciseId = feedbackExerciseSlug(ex.name);
    const alreadyRecorded = existing.some(
      (f) =>
        f.date === params.date &&
        f.sourceSessionId === sourceSessionId &&
        (f.exerciseId === exerciseId || feedbackExerciseSlug(f.exerciseName) === exerciseId),
    );
    if (alreadyRecorded) continue;
    entries.push({
      date: params.date,
      sourceSessionId,
      provenanceStatus,
      prescriptionVersion: params.state.weeklyPlan.planVersion ?? 1,
      exerciseId,
      exerciseName: ex.name,
      repRangeLow: ex.repRangeLow,
      repRangeHigh: ex.repRangeHigh,
      sets,
      difficulty: params.difficulty,
      cause: null,
      pain: params.difficulty === 'DOR',
    });
  }
  return entries;
}

/**
 * Segurança imediata de dor relatada PELO APLICATIVO (ui.feedback):
 * NÃO espera conclusão do treino, séries válidas nem o fechamento
 * semanal. No ato do encerramento da sessão (concluída, parcial ou
 * interrompida), registra o feedback de dor de cada exercício da sessão,
 * substitui qualquer progressão aprendida pela trava de segurança
 * (PAIN_SAFETY_HOLD — a recomendação antiga não continua valendo) e
 * emite o alerta oficial ao Coach. A proveniência é 'verified' quando a
 * sessão já virou histórico oficial; fora isso é declarada 'unverified',
 * sem que isso enfraqueça a trava (que age pela substituição).
 */
export function registerSessionPainSafety(params: {
  state: GutoState;
  session: WorkoutSession;
  date: string;
  historyEntryId?: string;
}): GutoState {
  const { state, session, date } = params;
  const provenanceStatus = params.historyEntryId
    ? ('verified' as const)
    : ('unverified' as const);
  const sourceSessionId = params.historyEntryId ?? session.id;
  const existing = state.exerciseFeedbackHistory ?? [];
  const newEntries: StoredFeedbackEntry[] = [];
  const learned: NonNullable<GutoState['learnedLoadsByExercise']> = {
    ...(state.learnedLoadsByExercise ?? {}),
  };
  const heldNames: string[] = [];
  const nowIso = new Date().toISOString();

  for (const ex of session.exercises) {
    if (typeof ex.repRangeLow !== 'number' || typeof ex.repRangeHigh !== 'number') continue;
    const exerciseId = feedbackExerciseSlug(ex.name);
    const sets = ex.sets.map((s, idx) => ({
      setNumber: idx + 1,
      loadKg: s.weightKg,
      reps: s.reps,
      techniqueType: (ex.techniqueType ?? 'STRAIGHT_SET') as
        | 'STRAIGHT_SET'
        | 'SUPERSET'
        | 'DROP_SET'
        | 'REST_PAUSE',
      completed: s.completed,
    }));
    const alreadyRecorded =
      existing.some(
        (f) =>
          f.date === date &&
          f.sourceSessionId === sourceSessionId &&
          (f.exerciseId === exerciseId || feedbackExerciseSlug(f.exerciseName) === exerciseId),
      ) || newEntries.some((f) => f.exerciseId === exerciseId);
    if (!alreadyRecorded) {
      newEntries.push({
        date,
        sourceSessionId,
        provenanceStatus,
        prescriptionVersion: state.weeklyPlan.planVersion ?? 1,
        exerciseId,
        exerciseName: ex.name,
        repRangeLow: ex.repRangeLow,
        repRangeHigh: ex.repRangeHigh,
        sets,
        difficulty: 'DOR',
        cause: null,
        pain: true,
      });
    }
    const workingLoad = sets.reduce((max, s) => Math.max(max, s.loadKg), 0);
    learned[exerciseId] = {
      exerciseKey: exerciseId,
      exerciseName: ex.name,
      previousLoadKg: workingLoad,
      nextLoadKg: workingLoad,
      decision: 'PAIN_SAFETY_HOLD',
      reasonCode: 'PAIN_REPORTED_IN_APP',
      repTarget: `${ex.repRangeLow}-${ex.repRangeHigh}`,
      updatedOnDate: date,
      updatedAt: nowIso,
      sourceSessionId,
      provenanceStatus,
      prescriptionVersion: state.weeklyPlan.planVersion ?? 1,
    };
    heldNames.push(ex.name);
  }

  if (heldNames.length === 0) return state;

  let working: GutoState = {
    ...state,
    exerciseFeedbackHistory: [...existing, ...newEntries].slice(-120),
    learnedLoadsByExercise: learned,
  };
  working = appendCoachAdaptationAlert(working, {
    date,
    kind: 'limitation_flagged',
    originalTitle: session.title,
    summary: `Dor relatada pelo aplicativo ao encerrar o treino de ${date} (${session.title}). Progressão travada por segurança de imediato, sem depender de conclusão do treino ou de séries válidas.`,
    appliedChanges: heldNames.map((name) => `PAIN_SAFETY_HOLD em ${name}`),
    preservesOriginalPrescription: true,
  });
  return working;
}

const LOWER_BODY_HINTS = [
  'perna',
  'glute',
  'glút',
  'quadr',
  'posterior',
  'panturr',
  'leg',
  'squat',
  'deadlift',
  'lunge',
];

/**
 * Fechamento semanal do circuito (cycle.week): organiza os resultados
 * oficiais da semana (segunda a domingo), avalia cada exercício com o
 * motor de progressão existente usando SOMENTE feedback de proveniência
 * verificada e aplica o resultado dentro da autoridade concedida:
 * - PROGRESS/REGRESS autorizados viram carga aprendida (aplicada na
 *   preparação das próximas sessões pelo caminho existente);
 * - sem autorização de adaptação, a recomendação vai para revisão do
 *   Coach (alerta oficial), sem tocar a prescrição;
 * - dor vira trava de segurança + alerta, como no caminho da conversa.
 * Idempotente por semana: fechar a mesma semana duas vezes não duplica.
 */
export function closeWeeklyCycle(state: GutoState, weekStart: string): GutoState {
  const weekEnd = addDaysToDate(weekStart, 6);
  if ((state.weeklyCycleReports ?? []).some((r) => r.weekStart === weekStart)) {
    return state;
  }
  const inWeek = (date: string) => date >= weekStart && date <= weekEnd;
  const verifiedFeedback = (state.exerciseFeedbackHistory ?? []).filter(
    (f) => inWeek(f.date) && sessionProvenanceVerifies(state, f.sourceSessionId, f.date),
  );
  const sessionsCompleted = (state.workoutHistory ?? []).filter(
    (h) => inWeek(h.date) && (h.status === 'concluido' || h.status === 'adaptado'),
  ).length;
  if (verifiedFeedback.length === 0 && sessionsCompleted === 0) {
    return state;
  }

  // =====================================================================
  // CONTRATO DE TREINO v1.2 — o fechamento semanal e a REVISAO DO
  // PROGRAMA, nao uma fabrica de cargas. O motor decide entre MANTER,
  // EVOLUIR a estrutura, ADAPTAR/REDUZIR o estimulo, PROTEGER (dor) ou
  // ENCAMINHAR ao profissional (ficha protegida). Nenhuma carga e
  // calculada, prescrita ou aplicada aqui: carga e do usuario na
  // execucao ou do profissional. A evolucao mexe em UMA variavel por
  // semana (complexidade, volume ou densidade), sustentada pela
  // evidencia da semana — um unico "Facil" nunca autoriza evoluir.
  // =====================================================================
  const nowIso = new Date().toISOString();
  let working = state;
  const changes: WeeklyStructuralChange[] = [];
  const reasonCodes: string[] = [];

  const reviewLang = state.settings.language;
  const loc = (pt: string, en: string, it: string) =>
    reviewLang === 'en-US' ? en : reviewLang === 'it-IT' ? it : pt;
  const setsDetail = (name: string, from: number, to: number) =>
    loc(`Séries de ${name}: ${from} → ${to}`, `Sets for ${name}: ${from} → ${to}`, `Serie di ${name}: ${from} → ${to}`);
  const restDetail = (name: string, from: number, to: number) =>
    loc(
      `Descanso de ${name}: ${from}s → ${to}s`,
      `Rest for ${name}: ${from}s → ${to}s`,
      `Recupero di ${name}: ${from}s → ${to}s`,
    );
  const swapDetail = (a: string, b: string) =>
    loc(`${a} substituído por ${b}`, `${a} replaced by ${b}`, `${a} sostituito con ${b}`);

  const groups = new Map<string, StoredFeedbackEntry[]>();
  for (const f of verifiedFeedback) {
    const key = feedbackExerciseSlug(f.exerciseName);
    groups.set(key, [...(groups.get(key) ?? []), f]);
  }

  // --- Dor: protecao imediata no fechamento tambem (a primeira linha e
  // o registro na sessao, em registerSessionPainSafety). A trava e
  // escrita como PAIN_SAFETY_HOLD e o Coach e alertado; nenhuma outra
  // decisao de estimulo sai numa semana com dor.
  const painGroups = [...groups.entries()].filter(([, entries]) =>
    entries.some((e) => e.pain || e.difficulty === 'DOR'),
  );
  const hasPain = painGroups.length > 0;
  if (hasPain) {
    reasonCodes.push('PAIN_REPORTED');
    for (const [key, entries] of painGroups) {
      const latest = entries[entries.length - 1];
      working = {
        ...working,
        learnedLoadsByExercise: {
          ...(working.learnedLoadsByExercise ?? {}),
          [key]: {
            exerciseKey: key,
            exerciseName: latest.exerciseName,
            previousLoadKg: 0,
            nextLoadKg: 0,
            decision: 'PAIN_SAFETY_HOLD',
            reasonCode: 'PAIN_REPORTED_AT_WEEKLY_CLOSE',
            repTarget:
              latest.repRangeLow != null && latest.repRangeHigh != null
                ? `${latest.repRangeLow}-${latest.repRangeHigh}`
                : '', 
            updatedOnDate: latest.date,
            updatedAt: nowIso,
            sourceSessionId: latest.sourceSessionId,
            provenanceStatus: 'verified' as const,
            prescriptionVersion: latest.prescriptionVersion,
          },
        },
      };
      working = appendCoachAdaptationAlert(working, {
        date: state.activeDate,
        kind: 'limitation_flagged',
        originalTitle: latest.exerciseName,
        summary: `Dor sinalizada durante ${latest.exerciseName} na semana de ${weekStart}. Programa protegido no fechamento semanal; nenhuma evolucao de estimulo foi aplicada.`,
        appliedChanges: [`PAIN_SAFETY_HOLD em ${latest.exerciseName}`],
        preservesOriginalPrescription: true,
      });
    }
  }

  // Evidencia valida = feedback da versao ATUAL da prescricao (feedback
  // de versao anterior nao sustenta decisao sobre a versao atual).
  const currentPlanVersion = state.weeklyPlan.planVersion;
  const currentEntries = verifiedFeedback.filter(
    (f) =>
      typeof currentPlanVersion !== 'number' ||
      typeof f.prescriptionVersion !== 'number' ||
      f.prescriptionVersion === currentPlanVersion,
  );

  const plannedSessions = weeklyFrequencyFromPlan(state.weeklyPlan);
  const adherenceComplete = plannedSessions > 0 && sessionsCompleted >= plannedSessions;
  const facilCount = currentEntries.filter((f) => f.difficulty === 'FACIL').length;
  const pesadaEntries = currentEntries.filter((f) => f.difficulty === 'PESADA');
  const anyPesada = pesadaEntries.length > 0;
  const userStateRecovery = pesadaEntries.some((f) => f.cause === 'user_state');

  // Exercicios com PESADA de causa TREINO repetida: o criterio e o da
  // politica de dificuldade existente (evaluateDifficultyPolicy:
  // ADAPT_REDUCE a partir de 3 sessoes duras consecutivas por treino).
  const reduceKeys = new Set<string>();
  if (!hasPain) {
    for (const [key, entries] of groups) {
      const currentForExercise = entries.filter((f) => currentEntries.includes(f));
      const hardTraining = currentForExercise.filter(
        (f) => f.difficulty === 'PESADA' && f.cause === 'training',
      ).length;
      const policy = evaluateDifficultyPolicy({
        difficulty: 'PESADA',
        cause: 'training',
        consecutiveTrainingHardSessions: hardTraining,
      });
      if (policy === 'ADAPT_REDUCE') reduceKeys.add(key);
    }
  }

  const auth = authorizePrescriptionChange({
    state: working,
    domain: 'workout',
    changeKind: 'guto_generation',
    actor: { role: 'guto' },
  });

  let outcome: WeeklyProgramOutcome;
  let nextPlan = state.weeklyPlan;

  if (hasPain) {
    outcome = 'PROTECT';
  } else if (reduceKeys.size > 0) {
    reasonCodes.push('PESADA_TRAINING_REPEATED');
    if (!auth.allowed) {
      outcome = 'REFER';
      reasonCodes.push('PROFESSIONAL_PLAN');
      working = appendCoachAdaptationAlert(working, {
        date: state.activeDate,
        kind: 'progression_review',
        originalTitle: state.weeklyPlan.days.find((d) => !d.isRestDay)?.title ?? 'Treino',
        summary: `Revisão semanal: estímulo pesado repetido por causa de treino (${[...reduceKeys].join(', ')}). A ficha é do profissional — redução de volume registrada para revisão do Coach, sem alteração automática.`,
        appliedChanges: [...reduceKeys].map((k) => `Redução de volume sugerida: ${k}`),
        preservesOriginalPrescription: true,
      });
    } else {
      outcome = 'ADAPT_REDUCE';
      const reduceNames = new Set<string>();
      for (const key of reduceKeys) {
        const entry = (groups.get(key) ?? [])[(groups.get(key) ?? []).length - 1];
        if (entry) reduceNames.add(entry.exerciseName);
      }
      nextPlan = mapPlanExercises(state.weeklyPlan, (ex) => {
        if (!reduceNames.has(ex.name) || ex.sets.length <= 2) return ex;
        const from = ex.sets.length;
        const to = from - 1;
        changes.push({
          kind: 'sets_change',
          exerciseName: ex.name,
          detail: setsDetail(ex.name, from, to),
        });
        return { ...ex, sets: ex.sets.slice(0, to) };
      });
    }
  } else if (
    adherenceComplete &&
    currentEntries.length >= 2 &&
    facilCount * 2 >= currentEntries.length &&
    !anyPesada
  ) {
    // Semana completa e sustentadamente facil: evolui UMA variavel.
    reasonCodes.push('EASY_SUSTAINED_FULL_ADHERENCE');
    if (!auth.allowed) {
      outcome = 'REFER';
      reasonCodes.push('PROFESSIONAL_PLAN');
      working = appendCoachAdaptationAlert(working, {
        date: state.activeDate,
        kind: 'progression_review',
        originalTitle: state.weeklyPlan.days.find((d) => !d.isRestDay)?.title ?? 'Treino',
        summary:
          'Revisão semanal: semana completa com treinos fáceis de forma sustentada. A ficha é do profissional — evolução estrutural registrada para revisão do Coach, sem alteração automática.',
        appliedChanges: ['Evolução estrutural sugerida ao Coach'],
        preservesOriginalPrescription: true,
      });
    } else {
      outcome = 'EVOLVE';
      const lang = state.settings.language;
      // Prioridade 1 — complexidade: substituto do catalogo oficial com
      // nivel maior que o do exercicio atual (o substituto preserva o
      // estimulo por definicao do catalogo; a dose nao muda).
      const levelRank: Record<string, number> = { beginner: 0, intermediate: 1, advanced: 2 };
      let swapped = false;
      nextPlan = mapPlanExercises(state.weeklyPlan, (ex) => {
        if (swapped || !ex.catalogId) return ex;
        const entry = getCatalogById(ex.catalogId);
        if (!entry?.level || !entry.substitutes) return ex;
        for (const subId of entry.substitutes) {
          const sub = getCatalogById(subId);
          if (!sub?.level) continue;
          if ((levelRank[sub.level] ?? 0) <= (levelRank[entry.level] ?? 0)) continue;
          changes.push({
            kind: 'exercise_swap',
            exerciseName: ex.name,
            detail: swapDetail(ex.name, getExerciseName(sub.id, lang)),
          });
          swapped = true;
          return {
            ...ex,
            kbId: undefined,
            catalogId: sub.id,
            name: getExerciseName(sub.id, lang),
            adaptedFromName: ex.name,
          };
        }
        return ex;
      });
      if (!swapped) {
        // Prioridade 2 — volume nos exercicios com evidencia FACIL.
        const facilNames = new Set(
          currentEntries.filter((f) => f.difficulty === 'FACIL').map((f) => f.exerciseName),
        );
        nextPlan = mapPlanExercises(nextPlan, (ex) => {
          if (!facilNames.has(ex.name) || ex.sets.length === 0) return ex;
          const from = ex.sets.length;
          const to = from + 1;
          const last = ex.sets[ex.sets.length - 1];
          changes.push({
            kind: 'sets_change',
            exerciseName: ex.name,
            detail: setsDetail(ex.name, from, to),
          });
          return {
            ...ex,
            sets: [
              ...ex.sets,
              { id: `${ex.id}-s${to}`, reps: last.reps, weightKg: 0, completed: false },
            ],
          };
        });
      }
      if (changes.length === 0) {
        // Prioridade 3 — densidade nos exercicios faceis.
        const facilNames = new Set(
          currentEntries.filter((f) => f.difficulty === 'FACIL').map((f) => f.exerciseName),
        );
        nextPlan = mapPlanExercises(nextPlan, (ex) => {
          if (!facilNames.has(ex.name) || ex.restSeconds <= 45) return ex;
          const from = ex.restSeconds;
          const to = Math.max(45, from - 15);
          changes.push({
            kind: 'rest_change',
            exerciseName: ex.name,
            detail: restDetail(ex.name, from, to),
          });
          return { ...ex, restSeconds: to };
        });
      }
      if (changes.length === 0) {
        outcome = 'MAINTAIN';
        reasonCodes.push('NO_APPLICABLE_LEVER');
      }
    }
  } else {
    outcome = 'MAINTAIN';
    if (userStateRecovery) reasonCodes.push('USER_STATE_RECOVERY');
    else if (!adherenceComplete && sessionsCompleted > 0) reasonCodes.push('INSUFFICIENT_ADHERENCE');
    else if (currentEntries.length > 0 && facilCount > 0 && facilCount * 2 < currentEntries.length)
      reasonCodes.push('EVIDENCE_MIXED');
    else if (currentEntries.length < 2 && facilCount > 0) reasonCodes.push('INSUFFICIENT_EVIDENCE');
    else reasonCodes.push('ON_TRACK');
  }

  // Um exercício pode aparecer em mais de um dia do plano: a mudança é
  // do programa (aplica nos dias), mas o fato comunicado é um só.
  const uniqueChanges = [...new Map(changes.map((c) => [c.detail, c])).values()];
  changes.length = 0;
  changes.push(...uniqueChanges);

  if (changes.length > 0) {
    nextPlan = {
      ...nextPlan,
      planVersion: (state.weeklyPlan.planVersion ?? 1) + 1,
      updatedAt: nowIso,
    };
    working = { ...working, weeklyPlan: nextPlan };
  }

  const report: WeeklyCycleReport = {
    id: generateDeterministicId('wcr'),
    weekStart,
    weekEnd,
    closedAt: nowIso,
    sessionsCompleted,
    feedbackEntries: verifiedFeedback.length,
    decisions: [],
    outcome,
    changes,
    reasonCodes,
    // OpenGym Coach ORIGINAL (muscleLoad): volume/recuperacao por musculo
    // como insumo oficial registrado da revisao. Nao decide nada aqui -
    // a decisao acima (outcome/changes) e exclusivamente do GUTO.
    recoveryByMuscle: computeMuscleRecoveryOpenGym(working, nowIso),
  };
  let next: GutoState = {
    ...working,
    weeklyCycleReports: [...(working.weeklyCycleReports ?? []), report].slice(-12),
  };

  if ((outcome === 'EVOLVE' || outcome === 'ADAPT_REDUCE') && changes.length > 0) {
    next = {
      ...next,
      proactivePlannedActions: [
        ...(next.proactivePlannedActions ?? []),
        {
          id: generateDeterministicId('ppa'),
          kind: 'weekly_opening' as const,
          scheduledDate: addDaysToDate(weekStart, 7),
          summary: `${
            outcome === 'EVOLVE' ? 'Evolução do programa aplicada' : 'Ajuste do programa aplicado'
          }: ${changes.map((c) => c.detail).join('; ')}.`,
          status: 'planned' as const,
          createdAt: nowIso,
        },
      ],
    };
  }
  return next;
}

/** Aplica uma transformação aos exercícios do plano, preservando dias e autoria. */
function mapPlanExercises(
  plan: GutoState['weeklyPlan'],
  fn: (ex: WorkoutExercise) => WorkoutExercise,
): GutoState['weeklyPlan'] {
  return {
    ...plan,
    days: plan.days.map((d) => ({ ...d, exercises: d.exercises.map(fn) })),
  };
}

/**
 * Calcula quais recomendações de carga aprendidas (`learnedLoadsByExercise`) se aplicam
 * aos exercícios de uma sessão, SEM mutar a sessão nem o `weeklyPlan`.
 */
export function findApplicableLearnedLoadRecommendations(
  workout: WorkoutSession,
  learnedLoads?: GutoState['learnedLoadsByExercise'],
  currentPlanVersion?: number,
): LearnedLoadMatch[] {
  if (!learnedLoads || Object.keys(learnedLoads).length === 0 || workout.status === 'descanso') {
    return [];
  }

  const normalizeKey = (raw: string) =>
    raw
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_|_$/g, '');

  const matches: LearnedLoadMatch[] = [];
  for (const ex of workout.exercises) {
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

    if (
      !match ||
      match.decision === 'PAIN_SAFETY_HOLD' ||
      match.reviewStatus === 'rejected' ||
      match.provenanceStatus === 'unverified' ||
      match.nextLoadKg <= 0
    ) {
      continue;
    }
    // Vinculação à versão da prescrição (recuperado de session-learning.ts do GUTO original):
    // feedback de uma versão anterior da ficha nunca vaza nem revive após publicação de nova versão.
    if (
      typeof currentPlanVersion === 'number' &&
      typeof match.prescriptionVersion === 'number' &&
      match.prescriptionVersion !== currentPlanVersion
    ) {
      continue;
    }
    // Autorização pontual (`single_session`) vale SOMENTE para a data autorizada; nunca vaza para outros dias!
    if (
      match.reviewStatus === 'approved' &&
      match.approvedScope === 'single_session' &&
      match.approvedTargetDate &&
      match.approvedTargetDate !== workout.date
    ) {
      continue;
    }

    const baseLoadKg = ex.sets[0]?.weightKg ?? 0;
    if (baseLoadKg === match.nextLoadKg) continue;

    matches.push({
      exerciseId: ex.id,
      exerciseName: ex.name,
      baseLoadKg,
      recommendedLoadKg: match.nextLoadKg,
      decision: match.decision,
      reasonCode: match.reasonCode,
      updatedOnDate: match.updatedOnDate,
      entry: match,
    });
  }

  return matches;
}

/**
 * Aplica cargas aprendidas por progressão dupla na próxima sessão aplicável
 * SEM alterar o `weeklyPlan` (prescrição-base do Coach).
 */
export function applyLearnedLoadsToWorkoutSession(
  workout: WorkoutSession,
  learnedLoads?: GutoState['learnedLoadsByExercise'],
  currentPlanVersion?: number,
): WorkoutSession {
  const recommendations = findApplicableLearnedLoadRecommendations(workout, learnedLoads, currentPlanVersion);
  if (recommendations.length === 0) return workout;

  const recByExerciseId = new Map(recommendations.map((r) => [r.exerciseId, r]));
  const exercises = workout.exercises.map((ex) => {
    const rec = recByExerciseId.get(ex.id);
    if (!rec) return ex;

    const noteSuffix = `Carga ajustada por progressão (${rec.entry.previousLoadKg}kg → ${rec.recommendedLoadKg}kg; prescrição-base preservada).`;
    return {
      ...ex,
      notes: ex.notes ? `${ex.notes} · ${noteSuffix}` : noteSuffix,
      sets: ex.sets.map((s) => ({
        ...s,
        weightKg: rec.recommendedLoadKg,
      })),
    };
  });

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

  // CIRCUITO SEMANAL (cycle.week): o fechamento da semana anterior roda
  // ANTES de preparar qualquer sessão da nova semana — a progressão
  // calculada precisa já estar nas cargas aprendidas quando a primeira
  // sessão for montada, para o treino exibido e o anúncio de evolução
  // nunca divergirem.
  const previousWeekStart = weekStartOf(state.activeDate);
  if (weekStartOf(targetDate) > previousWeekStart) {
    state = closeWeeklyCycle(state, previousWeekStart);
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

  }

  // Avalia elegibilidade de penalização pela autoridade operacional única:
  // missões bloqueadas por segurança ou confirmação obrigatória pendente NUNCA sofrem -20 XP nem viram FAILED.
  let workingAfterPenalty = state;
  const prevDate = state.activeDate;
  const penaltyEligibility = evaluateDailyMissionPenaltyEligibility(state, prevDate);
  const prevMission = penaltyEligibility.mission;

  if (
    prevWorkout.status !== 'descanso' &&
    prevWorkout.exercises.length > 0 &&
    !alreadyArchived &&
    prevWorkout.status !== 'concluido' &&
    targetDate > prevWorkout.date &&
    !state.xpProtection.active &&
    !penaltyEligibility.blockedBySafetyOrConfirmation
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

  let nextDailyMissions = [...(state.dailyMissions ?? [])];
  if (targetDate > prevDate && penaltyEligibility.eligible) {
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
  } else if (targetDate > prevDate && penaltyEligibility.blockedBySafetyOrConfirmation) {
    const protectedMission = {
      ...prevMission,
      status: 'PROTECTED' as const,
      xpDelta: 0,
      protectedReason: penaltyEligibility.protectedReason,
    };
    nextDailyMissions = [
      protectedMission,
      ...nextDailyMissions.filter((m) => m.operationalDay !== prevDate),
    ].slice(0, 60);
  }

  const builtNextWorkout = buildWorkoutSessionForDate(
    workingAfterPenalty.weeklyPlan,
    targetDate,
    workingAfterPenalty.settings.objective,
    {
      noEquipment: hasNoEquipmentDeclaration(workingAfterPenalty.activation.calibration.trainingLocation),
      availability: deriveEquipmentAvailability(workingAfterPenalty.activation.calibration.trainingLocation),
      language: workingAfterPenalty.settings.language,
    },
  );
  const physicalConfirmedForNextDay = resolveSafetyReadiness(workingAfterPenalty).physical === 'confirmed';
  const rawNextWorkout: WorkoutSession = physicalConfirmedForNextDay
    ? builtNextWorkout
    : {
        ...builtNextWorkout,
        status: 'pendente',
        exercises: [],
        activeExerciseId: undefined,
        adaptationReason:
          'Aguardando confirmação de condições físicas no chat antes de liberar o treino.',
      };

  const sessionAdaptationAuth = authorizePrescriptionChange({
    state: workingAfterPenalty,
    domain: 'workout',
    changeKind: 'session_adaptation',
    actor: { role: 'student' },
  });
  const activePlanVersion = workingAfterPenalty.weeklyPlan.planVersion ?? 1;
  const applicableRecommendations = findApplicableLearnedLoadRecommendations(
    rawNextWorkout,
    workingAfterPenalty.learnedLoadsByExercise,
    activePlanVersion,
  );

  let nextWorkout = rawNextWorkout;
  let nextCollaborationDrafts = [...(workingAfterPenalty.collaborationDrafts ?? [])];

  // CONTRATO DE TREINO v1.2: recomendação aprendida NÃO é mais aplicada
  // automaticamente à sessão — algoritmo não prescreve carga. Restam os
  // caminhos legítimos abaixo: (a) aprovação pontual do Coach para UMA
  // sessão/data (determinação do profissional) e (b) encaminhamento das
  // pendentes para revisão (alerta + rascunho colaborativo).
  void sessionAdaptationAuth;
  if (applicableRecommendations.length > 0) {
    // Se o Coach já autorizou pontualmente uma carga especificamente para `targetDate`,
    // aplica SOMENTE essa autorização na sessão de `targetDate` (preservando a ficha semanal).
    const coachApprovedForTargetDate = applicableRecommendations.filter(
      (r) =>
        r.entry.reviewStatus === 'approved' &&
        r.entry.approvedScope === 'single_session' &&
        r.entry.approvedTargetDate === targetDate,
    );
    if (coachApprovedForTargetDate.length > 0) {
      const approvedMap: NonNullable<GutoState['learnedLoadsByExercise']> = {};
      for (const rec of coachApprovedForTargetDate) {
        approvedMap[rec.entry.exerciseKey] = rec.entry;
      }
      nextWorkout = applyLearnedLoadsToWorkoutSession(rawNextWorkout, approvedMap, activePlanVersion);
    }

    const pendingRecommendations = applicableRecommendations.filter(
      (r) => r.entry.reviewStatus !== 'approved' && r.entry.reviewStatus !== 'rejected',
    );
    if (pendingRecommendations.length > 0) {
      const nowIso = new Date().toISOString();
      const targetDow = getDayOfWeekIndex(targetDate);
      const changeLines = pendingRecommendations.map(
        (r) =>
          `${r.exerciseName}: ${r.baseLoadKg}kg → ${r.recommendedLoadKg}kg (${r.decision} · ${r.reasonCode})`,
      );
      const reviewSummary = `Recomendação pontual de progressão aguardando revisão profissional (somente sessão de ${targetDate}; ficha-base semanal mantida intacta): ${changeLines.join('; ')}.`;
      const alertAlreadyExists = nextAlerts.some(
        (a) => a.date === targetDate && a.kind === 'progression_review' && a.summary === reviewSummary,
      );
      if (!alertAlreadyExists) {
        nextAlerts = [
          {
            id: generateDeterministicId('calert'),
            date: targetDate,
            createdAt: nowIso,
            kind: 'progression_review' as const,
            originalTitle: rawNextWorkout.title,
            summary: reviewSummary,
            appliedChanges: changeLines,
            preservesOriginalPrescription: true,
          },
          ...nextAlerts,
        ].slice(0, 40);
      }

      const draftRationale = `Sugestão pontual de ajuste de carga para revisão do Coach — somente sessão de ${targetDate} (${rawNextWorkout.title}; ficha-base semanal preservada): ${changeLines.join('; ')}.`;
      const structuredAdjustments = pendingRecommendations
        .filter((r) => r.decision === 'PROGRESS' || r.decision === 'REGRESS')
        .map((r) => ({
          exerciseKey: r.entry.exerciseKey,
          exerciseName: r.exerciseName,
          previousLoadKg: r.baseLoadKg,
          recommendedLoadKg: r.recommendedLoadKg,
          decision: r.decision as 'PROGRESS' | 'REGRESS',
          reasonCode: r.reasonCode,
          sourceFeedbackDate: r.updatedOnDate,
          targetDate,
          targetDayOfWeek: targetDow,
          targetSessionTitle: rawNextWorkout.title,
          scope: 'single_session' as const,
        }));
      const draftAlreadyExists = nextCollaborationDrafts.some(
        (d) =>
          d.domain === 'workout' &&
          d.status === 'pending_review' &&
          (d.rationale === draftRationale ||
            (d.kind === 'load_progression' &&
              Array.isArray(d.loadAdjustments) &&
              d.loadAdjustments.length === structuredAdjustments.length &&
              structuredAdjustments.every((sa) =>
                d.loadAdjustments!.some(
                  (da) =>
                    da.exerciseKey === sa.exerciseKey &&
                    da.recommendedLoadKg === sa.recommendedLoadKg &&
                    da.sourceFeedbackDate === sa.sourceFeedbackDate &&
                    da.targetDate === sa.targetDate,
                ),
              ))),
      );
      if (!draftAlreadyExists && structuredAdjustments.length > 0) {
        nextCollaborationDrafts = [
          {
            id: generateDeterministicId('cdraft'),
            domain: 'workout' as const,
            kind: 'load_progression' as const,
            status: 'pending_review' as const,
            proposedBy: 'guto' as const,
            proposedAt: nowIso,
            rationale: draftRationale,
            loadAdjustments: structuredAdjustments,
          },
          ...nextCollaborationDrafts,
        ].slice(0, 40);
      }
    }
  }

  const nextMemories = normalizeMemoriesForDate(workingAfterPenalty.memories, targetDate);

  return {
    ...workingAfterPenalty,
    activeDate: targetDate,
    workout: nextWorkout,
    workoutHistory: nextHistory,
    coachAlerts: nextAlerts,
    collaborationDrafts: nextCollaborationDrafts,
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

function isExerciseSafeForOpportunisticSession(
  ex: WorkoutExercise,
  activeLimitations: string[],
  joinedLimitationsNorm: string,
  options?: { requireOfficialCatalogMedia?: boolean },
): { safe: boolean; reason?: string } {
  const requireMedia = options?.requireOfficialCatalogMedia ?? true;
  const resolvedMedia = resolveCatalogMediaForSessionExercise({
    catalogId: ex.catalogId,
    kbId: ex.kbId,
    name: ex.name,
  });
  const catalogEntry = resolvedMedia?.entry;

  // Regra P2 de mídia oficial: nenhum exercício entra em sessão oportunista sem vídeo MP4 físico válido
  if (requireMedia && !resolvedMedia?.hasPhysicalMedia) {
    return {
      safe: false,
      reason: `Exercício "${ex.name}" sem mídia oficial verificada no catálogo.`,
    };
  }

  if (activeLimitations.length === 0) {
    return { safe: true };
  }

  // 1) Scan biomecânico da KB existente
  const kbRisks = scanSessionBiomechanicalRisks(
    [{ id: ex.id, kbId: ex.kbId ?? catalogEntry?.id, name: ex.name, sets: [{ completed: false }] }],
    activeLimitations,
  );
  if (kbRisks.length > 0) {
    return { safe: false, reason: kbRisks[0].reason };
  }

  // 2) Filtro determinístico de segurança do catálogo oficial
  if (catalogEntry) {
    const safeIds = filterExercisesBySafety([catalogEntry.id], {
      userBodyRegion: activeLimitations.join(' '),
    });
    if (!safeIds.includes(catalogEntry.id)) {
      return {
        safe: false,
        reason: `Exercício "${ex.name}" contraindicado pelo filtro de segurança para a limitação ativa.`,
      };
    }
  }

  // 3) Verificação de padrão motor de empurrar de membros superiores sob dor no ombro
  // (cobre supino máquina, supinos e peito/ombro empurrar, sem bloquear leg press de membros inferiores)
  const hasShoulderPain = /(ombro|shoulder|spalla|manguito|rotador)/.test(joinedLimitationsNorm);
  const resolvedMuscleGroup = normalizeText(catalogEntry?.muscleGroup ?? ex.muscleGroup ?? '');
  const isLowerBodyOnly = ['pernas', 'gluteos', 'panturrilha', 'core', 'abdomen', 'quadriceps', 'posterior'].includes(
    resolvedMuscleGroup,
  );
  const mp = normalizeText(`${ex.movementPattern ?? ''} ${catalogEntry?.movementPattern ?? ''}`);
  const exText = normalizeText(`${ex.name} ${catalogEntry?.canonicalNamePt ?? ''} ${catalogEntry?.id ?? ''}`);
  if (
    hasShoulderPain &&
    !isLowerBodyOnly &&
    (resolvedMuscleGroup === 'peito' ||
      resolvedMuscleGroup === 'ombro' ||
      mp.includes('empurr') ||
      mp.includes('push') ||
      mp.includes('adduc') ||
      /(supino|chest press|panca|bench|flexao|push.?up|crucifixo|voador|desenvolvimento|elevacao)/.test(exText))
  ) {
    return {
      safe: false,
      reason: `Exercício "${ex.name}" envolve empurrar/carga de ombro e conflita com a limitação ativa no ombro.`,
    };
  }

  return { safe: true };
}

/**
 * F08 — Cria uma sessão oportunista segura e autorizada em dia de descanso/hidratação:
 * - Exige prontidão física confirmada (ausência de informação != liberação).
 * - Respeita permissão profissional (`allowSessionAdaptation`), MAS permissão do Coach
 *   NUNCA substitui verificação física e de mídia oficial.
 * - Aplica segurança biomecânica + mídia MP4 física à sessão inteira.
 * - Se não houver sessão compatível ou faltar informação decisiva, NÃO grava sessão pronta.
 * - Preserva `weeklyPlan`, preserva a missão oficial de HIDRATAÇÃO e concede +0 XP extra.
 */
export function createOpportunisticWorkoutSession(
  state: GutoState,
  params?: {
    sourceDayOfWeek?: DayOfWeekIndex;
    availableMinutes?: number;
    reason?: string;
    /** FIX-C: ambiente temporário da sessão oportunista — não altera o habitual. */
    temporaryEnvironment?: string;
  },
): {
  ok: boolean;
  nextState: GutoState;
  error?: string;
  message?: string;
} {
  if (state.workout.status !== 'descanso' && state.workout.exercises.length > 0) {
    return {
      ok: false,
      nextState: state,
      error: 'Hoje já existe uma sessão de treino oficial planejada; adapte a sessão atual em vez de criar sessão oportunista.',
    };
  }

  const physicalReadiness = evaluatePhysicalReadinessStatus(state);
  if (!physicalReadiness.ready) {
    return {
      ok: false,
      nextState: state,
      error:
        physicalReadiness.reason ??
        'Falta confirmar condições físicas (dores ou limitações) antes de montar uma sessão oportunista.',
    };
  }

  const auth = authorizePrescriptionChange({
    state,
    domain: 'workout',
    changeKind: 'session_adaptation',
    actor: { role: 'student' },
  });
  if (!auth.allowed) {
    return {
      ok: false,
      nextState: state,
      error: auth.reason,
    };
  }

  // Coletor oficial único (FECHAMENTO D4): a sessão oportunista usa as
  // mesmas fontes de limitação que o restante do Treino — sem duplicar a
  // coleta inline, que mantinha a sombra relacional viva neste caminho.
  const activeLimitations = collectActivePhysicalLimitations(state);
  const joinedLimitationsNorm = normalizeText(activeLimitations.join(' '));

  const candidateDays =
    typeof params?.sourceDayOfWeek === 'number'
      ? state.weeklyPlan.days.filter(
          (d) => d.dayOfWeek === params.sourceDayOfWeek && !d.isRestDay && d.exercises.length > 0,
        )
      : state.weeklyPlan.days.filter((d) => !d.isRestDay && d.exercises.length > 0);

  if (candidateDays.length === 0) {
    return {
      ok: false,
      nextState: state,
      error: 'Não há sessão executável com exercícios válidos no plano semanal para montar o treino oportunista.',
    };
  }

  let selectedDay: WeeklyPlanDay | null = null;
  const rejectionReasons: string[] = [];

  for (const day of candidateDays) {
    const unsafeReasons: string[] = [];
    for (const ex of day.exercises) {
      const check = isExerciseSafeForOpportunisticSession(
        ex,
        activeLimitations,
        joinedLimitationsNorm,
      );
      if (!check.safe) {
        unsafeReasons.push(check.reason ?? `Exercício "${ex.name}" bloqueado por segurança.`);
      }
    }
    if (unsafeReasons.length === 0) {
      selectedDay = day;
      break;
    }
    rejectionReasons.push(`${day.title}: ${unsafeReasons[0]}`);
  }

  if (!selectedDay) {
    return {
      ok: false,
      nextState: state,
      error:
        activeLimitations.length > 0
          ? `Nenhuma sessão compatível com a limitação registrada (${activeLimitations[0]}) e mídia oficial verificada foi encontrada. ${rejectionReasons[0] ?? ''} Nenhuma sessão oportunista foi gravada.`
          : `Nenhuma sessão com mídia oficial verificada foi encontrada para montar o treino oportunista. ${rejectionReasons[0] ?? ''}`,
    };
  }

  const freshExercises: WorkoutExercise[] = selectedDay.exercises.map((ex, idx) => ({
    ...ex,
    id: `${ex.id}-opp-${idx + 1}`,
    sets: ex.sets.map((s, sIdx) => ({
      ...s,
      id: `${s.id}-opp-${sIdx + 1}`,
      completed: false,
    })),
  }));

  // FIN-1: a sessão oportunista também respeita o inventário declarado
  // (planos antigos podem anteceder a aplicação no plano semanal).
  const oppAvailability = deriveEquipmentAvailability(params?.temporaryEnvironment ?? state.activation.calibration.trainingLocation);
  const executableExercises =
    oppAvailability.mode !== 'unrestricted' && state.weeklyPlan.prescribedBy !== 'coach'
      ? enforceEquipmentAvailability(freshExercises, oppAvailability, state.settings.language)
      : freshExercises;
  if (executableExercises.length === 0) {
    return {
      ok: false,
      nextState: state,
      error: `Nenhum exercício executável no ambiente declarado (${state.activation.calibration.trainingLocation}) para montar a sessão oportunista.`,
    };
  }

  let opportunisticSession: WorkoutSession = {
    id: generateDeterministicId('wk-opp'),
    date: state.activeDate,
    title: `${selectedDay.title} (Oportunista)`,
    focus: selectedDay.focus,
    objective: state.settings.objective,
    durationMin: selectedDay.durationMin || 40,
    baseDurationMin: selectedDay.durationMin || 40,
    scheduledTime: state.settings.preferredWorkoutWindow || '18:00',
    status: 'adaptado',
    prescribedBy: state.weeklyPlan.prescribedBy,
    coachName: state.weeklyPlan.coachName,
    activeExerciseId: executableExercises[0]?.id,
    adaptationReason:
      params?.reason?.trim() ||
      'Sessão oportunista segura em dia de hidratação (missão oficial de hidratação preservada; +0 XP extra).',
    exercises: executableExercises,
  };

  if (typeof params?.availableMinutes === 'number' && Number.isFinite(params.availableMinutes)) {
    opportunisticSession = adaptWorkoutForMinutes(opportunisticSession, params.availableMinutes);
  }

  // Preserva a missão oficial de HIDRATAÇÃO do dia e registra a atividade oportunista sem gerar XP extra
  const currentMission = resolveOfficialDailyMission(state, state.activeDate);
  const preservedMission = {
    ...currentMission,
    opportunisticActivities: Array.from(
      new Set([
        ...(currentMission.opportunisticActivities ?? []),
        `Sessão oportunista: ${selectedDay.title} (${opportunisticSession.durationMin} min)`,
      ]),
    ),
  };
  const nextMissions = [
    preservedMission,
    ...(state.dailyMissions ?? []).filter((m) => m.operationalDay !== state.activeDate),
  ].slice(0, 60);

  const nextState = appendDecisionAudit(
    {
      ...state,
      workout: opportunisticSession,
      dailyMissions: nextMissions,
    },
    {
      toolName: 'adapt_today_workout',
      humanLabel: 'Sessão oportunista criada',
      summary: `Sessão oportunista "${opportunisticSession.title}" (${opportunisticSession.durationMin} min) criada após checagem de segurança e mídia, preservando a missão oficial de ${preservedMission.type} (+0 XP extra).`,
      ok: true,
      timestamp: new Date().toISOString(),
      xpAwarded: 0,
    },
  );

  return {
    ok: true,
    nextState,
    message: `Sessão oportunista "${opportunisticSession.title}" pronta (${opportunisticSession.durationMin} min). Sua missão oficial de ${preservedMission.type} continua preservada e não há mérito extra (+0 XP).`,
  };
}

export function adaptWorkoutForMinutes(
  workout: WorkoutSession,
  availableMinutes: number,
): WorkoutSession {
  // Never fabricate a timed workout on a rest day or empty exercise list.
  // A concluded session is history: time adaptation requires an explicit,
  // coherent correction, never a silent rewrite competing with the desfecho.
  if (workout.status === 'descanso' || workout.status === 'concluido' || workout.exercises.length === 0) {
    return workout;
  }
  const clampedMin = Math.max(15, Math.min(120, Math.round(availableMinutes)));
  const baseMin = Math.max(20, workout.baseDurationMin || workout.durationMin || 55);
  const ratio = clampedMin / baseMin;

  const adaptedExercises: WorkoutExercise[] = workout.exercises.map((exercise) => {
    const completedSets = exercise.sets.filter((s) => s.completed);
    // Dose invariant: adaptation may reduce sets when time shrinks, but it
    // never increases set count beyond the prescribed volume — no cloning
    // the last set to hit a minimum. Shorter time never means more work.
    const desiredSets =
      ratio <= 0.45
        ? Math.max(1, Math.min(2, exercise.sets.length))
        : ratio <= 0.75
          ? Math.max(2, Math.round(exercise.sets.length * ratio))
          : exercise.sets.length;
    const targetSets = Math.min(exercise.sets.length, desiredSets);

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
    status: 'adaptado',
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
    language?: AppLanguage;
    /** OpenGym Coach (swapActiveExercise): troca de exercício COM séries
     * registradas só prossegue com confirmação explícita — o substituto é
     * inserido ao lado do original, nunca reetiqueta o trabalho feito. */
    loggedSwapConfirmed?: boolean;
    /** Com confirmação e exercício em bloco: 'keep' mantém o substituto
     * no bloco; 'detach' o coloca depois do bloco. */
    groupDisposition?: 'keep' | 'detach';
  },
): {
  ok: boolean;
  nextWorkout: WorkoutSession;
  originalExerciseId?: string;
  replacedName?: string;
  replacementName?: string;
  replacementCatalogId?: string;
  replacementVideoUrl?: string;
  appliedWeightKg?: number;
  loadRequiresManualAdjustment?: boolean;
  /** OpenGym Coach: a troca exige confirmação porque o exercício já tem
   * séries registradas (nada foi alterado). */
  needsLoggedSwapConfirmation?: boolean;
  swapGrouped?: boolean;
  /** OpenGym Coach: o substituto foi INSERIDO ao lado do original
   * (o original e suas séries registradas ficam intactos). */
  insertedBesideOriginal?: boolean;
  sourceEquipment?: string;
  replacementEquipment?: string;
  error?: string;
} {
  if (workout.status === 'descanso' || workout.exercises.length === 0) {
    return {
      ok: false,
      nextWorkout: workout,
      error: 'Não há sessão executável com exercícios hoje para substituir.',
    };
  }

  const lang = params.language ?? 'pt-BR';
  const needleNorm = normalizeText(params.replacementKbIdOrName);
  const canonicalizeExerciseTokens = (text: string): string[] =>
    normalizeText(text)
      .split(/[^a-z0-9]+/)
      .filter(
        (t) =>
          t.length >= 3 &&
          !['com', 'sem', 'para', 'the', 'with', 'con', 'exercise', 'exercicio', 'esercizio'].includes(t),
      )
      .map((t) =>
        t
          .replace(/^halteres$/, 'halter')
          .replace(/^dumbbells$/, 'dumbbell')
          .replace(/^cabos$/, 'cabo')
          .replace(/^maquinas$/, 'maquina')
          .replace(/^barras$/, 'barra'),
      );
  const needleTokens = canonicalizeExerciseTokens(needleNorm);

  let catalogMatch = getCatalogById(params.replacementKbIdOrName) ?? null;
  if (!catalogMatch && needleNorm) {
    let bestScore = 0;
    for (const ex of ValidatedExerciseCatalog) {
      const names = [
        ex.id,
        ex.canonicalNamePt,
        ex.namesByLanguage['pt-BR'],
        ex.namesByLanguage['it-IT'],
        ex.namesByLanguage['en-US'],
        ...(ex.aliasesByLanguage['pt-BR'] ?? []),
        ...(ex.aliasesByLanguage['it-IT'] ?? []),
        ...(ex.aliasesByLanguage['en-US'] ?? []),
      ].map(normalizeText);

      let score = 0;
      if (names.some((n) => n === needleNorm)) {
        score = 1000;
      } else {
        const candidateTokens = new Set(names.flatMap(canonicalizeExerciseTokens));
        const matchedTokens = needleTokens.filter((t) => candidateTokens.has(t)).length;
        const requiredMatches =
          needleTokens.length >= 2 ? Math.ceil(needleTokens.length * 0.5) : 1;
        if (matchedTokens >= requiredMatches && matchedTokens > 0) {
          score = matchedTokens * 25 + (matchedTokens === needleTokens.length ? 40 : 0);
        }
        if (names.some((n) => n.includes(needleNorm))) {
          score += 20;
        } else if (names.some((n) => n.length >= 6 && needleNorm.includes(n))) {
          score += 10;
        }
      }
      if (score > bestScore) {
        bestScore = score;
        catalogMatch = ex;
      }
    }
    if (bestScore < 25) {
      catalogMatch = null;
    }
  }
  const replacementKb =
    lookupExerciseInKb(params.replacementKbIdOrName) ??
    (catalogMatch ? lookupExerciseInKb(catalogMatch.namesByLanguage['pt-BR']) : null);

  if (!replacementKb && !catalogMatch) {
    return {
      ok: false,
      nextWorkout: workout,
      error: `Alternativa "${params.replacementKbIdOrName}" não encontrada na base oficial de exercícios compatíveis.`,
    };
  }

  // Identidade auditada manda (correcao das correspondencias, fundador
  // 2026-12-18): quando a alternativa e um exercicio da KB com par
  // VALIDADO no catalogo, o par e a identidade do substituto. A busca
  // por tokens acima e so para texto livre sem par — ela escolhia, por
  // empate de tokens, exercicio de outro padrao (ex.: KB
  // supino-halteres-neutro, reto e neutro, resolvia para o supino
  // INCLINADO do catalogo em vez do par validado reto fechado).
  const exactKb = lookupExerciseInKbExact(params.replacementKbIdOrName);
  if (exactKb) {
    const validatedPair = getValidatedKbPair(exactKb.id);
    if (validatedPair) {
      catalogMatch = validatedPair.catalog;
    }
  }

  let targetIdx = -1;
  if (params.targetExerciseQuery) {
    const q = normalizeText(params.targetExerciseQuery);
    targetIdx = workout.exercises.findIndex(
      (ex) =>
        normalizeText(ex.name).includes(q) ||
        q.includes(normalizeText(ex.name)) ||
        (ex.kbId && normalizeText(ex.kbId) === q) ||
        (ex.catalogId && normalizeText(ex.catalogId) === q),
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

  // ── OpenGym Coach ORIGINAL (vendor/opengym-coach) ─────────────────────
  // validateAdapt valida estruturalmente a troca na sessão viva e
  // swapActiveExercise decide a colocação: sem séries registradas,
  // substitui no lugar; COM séries registradas, o trabalho feito nunca
  // muda de dono — sem confirmação explícita a troca para aqui, e com
  // confirmação o substituto é inserido ao lado do original (ramo
  // inserted_beside, abaixo). Se o carregador de fronteira estiver
  // indisponível neste runtime, o comportamento legado governa.
  const ogReplacementId = catalogMatch?.id ?? replacementKb?.id ?? '';
  const ogEntries = workout.exercises.map((ex) => ({
    id: ex.catalogId ?? ex.kbId ?? ex.id,
    sets: ex.sets.map((st) => ({ done: Boolean(st.completed) })),
    ...(ex.blockId ? { sg: ex.blockId } : {}),
  }));
  const ogValidation = catalogMatch
    ? validateSessionSwapOpenGym({
        entries: ogEntries,
        entryIndex: targetIdx,
        toCatalogId: catalogMatch.id,
      })
    : null;
  if (ogValidation && !ogValidation.ok) {
    return {
      ok: false,
      nextWorkout: workout,
      error: `Troca recusada pela validação estrutural (OpenGym Coach): ${ogValidation.errors[0]}`,
    };
  }
  const ogSwap = ogReplacementId
    ? decideActiveSwapOpenGym({
        entries: ogEntries,
        index: targetIdx,
        replacement: { id: ogReplacementId, sets: [] },
        loggedConfirmed: params.loggedSwapConfirmed,
        groupDisposition: params.groupDisposition,
      })
    : null;
  if (ogSwap?.decision.kind === 'needs_confirmation') {
    return {
      ok: false,
      nextWorkout: workout,
      needsLoggedSwapConfirmation: true,
      swapGrouped: ogSwap.decision.grouped,
      error:
        'O exercício já tem séries registradas nesta sessão, e trabalho registrado não muda de exercício. Confirme para inserir o substituto ao lado do original e continuar a sessão com ele.',
    };
  }

  const original = workout.exercises[targetIdx];
  const sourceKb = lookupExerciseInKb(original.kbId ?? original.name);
  const currentWeightKg =
    original.sets.find((s) => !s.completed)?.weightKg ?? original.sets[0]?.weightKg ?? 0;

  const normalizeEquip = (raw: string | undefined): EquipmentType | undefined => {
    if (!raw) return undefined;
    const n = normalizeText(raw);
    if (n.includes('barra') || n.includes('barbell')) return 'barra';
    if (n.includes('halter') || n.includes('dumbbell')) return 'halteres';
    if (n.includes('maquina') || n.includes('machine') || n.includes('smith')) return 'maquina';
    if (n.includes('cabo') || n.includes('cable') || n.includes('polia')) return 'cabo';
    if (n.includes('corporal') || n.includes('bodyweight')) return 'peso_corporal';
    if (n.includes('banco') || n.includes('bench')) return 'banco';
    return undefined;
  };

  const sourceEquipment: EquipmentType | undefined =
    original.equipment ?? sourceKb?.equipment ?? normalizeEquip(getCatalogById(original.catalogId ?? '')?.equipment);
  const resolvedEquipment: EquipmentType | undefined =
    replacementKb?.equipment ?? normalizeEquip(catalogMatch?.equipment) ?? original.equipment;

  let appliedWeightKg = currentWeightKg;
  let loadRequiresManualAdjustment = false;

  if (replacementKb) {
    const safeLoad = computeSafeConvertedLoad({
      sourceKb,
      replacementKb,
      sourceEquipment,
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
    appliedWeightKg = safeLoad.weightKg;
    loadRequiresManualAdjustment = Boolean(safeLoad.loadRequiresManualAdjustment);
  } else {
    const isCrossEquipment = Boolean(
      sourceEquipment && resolvedEquipment && sourceEquipment !== resolvedEquipment,
    );
    if (resolvedEquipment === 'peso_corporal') {
      appliedWeightKg = 0;
    } else if (isCrossEquipment) {
      if (typeof params.suggestedWeightKg === 'number' && params.suggestedWeightKg > 0) {
        return {
          ok: false,
          nextWorkout: workout,
          error: `Não é seguro prescrever ${params.suggestedWeightKg} kg automaticamente na troca de equipamento (${sourceEquipment} → ${resolvedEquipment}).`,
        };
      }
      appliedWeightKg = 0;
      loadRequiresManualAdjustment = true;
    } else if (typeof params.suggestedWeightKg === 'number' && Number.isFinite(params.suggestedWeightKg)) {
      if (
        params.suggestedWeightKg < 0 ||
        params.suggestedWeightKg > 260 ||
        (currentWeightKg > 0 && params.suggestedWeightKg > currentWeightKg)
      ) {
        return {
          ok: false,
          nextWorkout: workout,
          error: `Carga sugerida (${params.suggestedWeightKg} kg) excede a prescrição original (${currentWeightKg} kg) ou limites seguros.`,
        };
      }
      appliedWeightKg = Math.round(params.suggestedWeightKg);
    }
  }

  const resolvedName = catalogMatch
    ? getExerciseName(catalogMatch.id, lang)
    : replacementKb!.name;

  const crossEquipmentNote = loadRequiresManualAdjustment
    ? `Carga não prescrita automaticamente na troca de equipamento (${sourceEquipment ?? 'original'} → ${resolvedEquipment ?? 'substituto'}); ajuste a carga na sessão ou solicite revisão profissional.`
    : undefined;
  const baseNotes = replacementKb?.cue ?? original.notes;
  const mergedNotes = crossEquipmentNote
    ? baseNotes
      ? `${baseNotes} · ${crossEquipmentNote}`
      : crossEquipmentNote
    : baseNotes;

  if (ogSwap?.decision.kind === 'inserted_beside') {
    // OpenGym Coach (swapActiveExercise + freeSwapConfig ORIGINAIS): o
    // original e suas series registradas ficam INTOCADOS; o substituto
    // entra ao lado com a dose de abertura calculada pelo freeSwapConfig
    // (series/reps/descanso do slot quando o modo de trabalho coincide; a
    // carga NUNCA e herdada - nasce loadPending) e apenas as series que
    // faltam do slot. Sem o freeSwapConfig neste runtime, a dose e a do
    // slot restante com o descanso ja resolvido.
    setOpenGymStartConfigProvider(() => ({
      sets: 3,
      reps: 10,
      restSec: replacementKb?.defaultRestSeconds ?? original.restSeconds,
    }));
    const freeSwap = loadOpenGymFreeSwapConfig();
    const firstOpenSet = original.sets.find((st) => !st.completed) ?? original.sets[0];
    const slotConfig = {
      sets: original.sets.length,
      reps: firstOpenSet?.reps ?? 10,
      repsMin: original.repRangeLow,
      restSec: original.restSeconds,
      id: ogEntries[targetIdx].id,
    };
    const cfg = freeSwap ? freeSwap(slotConfig, ogReplacementId, null) : null;
    const insertedReps = typeof cfg?.reps === 'number' ? cfg.reps : slotConfig.reps;
    const insertedRest = typeof cfg?.restSec === 'number' ? cfg.restSec : original.restSeconds;
    const remainingCount = Math.max(1, original.sets.filter((st) => !st.completed).length);
    const keepGroup = params.groupDisposition === 'keep' && Boolean(original.blockId);
    const insertedExercise: WorkoutExercise = {
      id: `${original.id}-swap-${workout.exercises.length}`,
      kbId: replacementKb?.id ?? catalogMatch?.id,
      catalogId: catalogMatch?.id ?? original.catalogId,
      name: resolvedName,
      muscleGroup: replacementKb?.primaryMuscle ?? catalogMatch?.muscleGroup ?? original.muscleGroup,
      movementPattern: replacementKb?.movementPattern ?? original.movementPattern,
      equipment: resolvedEquipment,
      repRangeLow: original.repRangeLow,
      repRangeHigh: original.repRangeHigh,
      restSeconds: insertedRest,
      notes: mergedNotes,
      adaptedFromName: original.adaptedFromName ?? original.name,
      loadPending: resolvedEquipment !== 'peso_corporal',
      ...(keepGroup
        ? {
            blockId: original.blockId,
            blockKind: original.blockKind,
            blockPosition: (original.blockPosition ?? 0) + 0.5,
          }
        : {}),
      sets: Array.from({ length: remainingCount }, (_, i) => ({
        id: `${original.id}-swap-set-${i + 1}`,
        reps: insertedReps,
        weightKg: 0,
        completed: false,
      })),
    };
    const withInserted = [...workout.exercises];
    withInserted.splice(ogSwap.decision.index, 0, insertedExercise);
    return {
      ok: true,
      nextWorkout: {
        ...workout,
        status: workout.status === 'concluido' ? 'concluido' : 'adaptado',
        activeExerciseId: insertedExercise.id,
        exercises: withInserted,
      },
      originalExerciseId: original.id,
      replacedName: original.name,
      replacementName: resolvedName,
      replacementCatalogId: catalogMatch?.id,
      replacementVideoUrl: catalogMatch?.videoUrl,
      appliedWeightKg: 0,
      loadRequiresManualAdjustment: resolvedEquipment !== 'peso_corporal',
      sourceEquipment,
      replacementEquipment: resolvedEquipment,
      insertedBesideOriginal: true,
    };
  }

  const nextExercises = workout.exercises.map((ex, idx) => {
    if (idx !== targetIdx) return ex;
    return {
      ...ex,
      kbId: replacementKb?.id ?? catalogMatch!.id,
      catalogId: catalogMatch?.id ?? ex.catalogId,
      name: resolvedName,
      muscleGroup: replacementKb?.primaryMuscle ?? catalogMatch?.muscleGroup ?? ex.muscleGroup,
      movementPattern: replacementKb?.movementPattern ?? ex.movementPattern,
      equipment: resolvedEquipment,
      restSeconds: replacementKb?.defaultRestSeconds ?? ex.restSeconds,
      notes: mergedNotes,
      adaptedFromName: ex.adaptedFromName ?? ex.name,
      sets: ex.sets.map((s) =>
        s.completed
          ? s
          : {
              ...s,
              weightKg: appliedWeightKg,
            },
      ),
    };
  });

  return {
    ok: true,
    originalExerciseId: original.id,
    replacedName: original.name,
    replacementName: resolvedName,
    replacementCatalogId: catalogMatch?.id,
    replacementVideoUrl: catalogMatch?.videoUrl,
    appliedWeightKg,
    loadRequiresManualAdjustment,
    sourceEquipment,
    replacementEquipment: resolvedEquipment,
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
  options?: { operationalDate?: string; adapted?: boolean },
): { nextState: GutoState; xpAwarded: number; alreadyValidated: boolean; blockedByProtection: boolean } {
  const targetDate = options?.operationalDate?.trim() || state.activeDate;
  const isCurrentActiveDay = targetDate === state.activeDate;
  const alreadyValidated = state.validatedWorkoutDates.includes(targetDate);
  // Idempotence protects the whole first desfecho — history entry (ID,
  // timestamp, declared sets, tonnage), workout state and XP. A repeat
  // confirmation (any idempotency key, after reload) never rewrites it.
  if (alreadyValidated) {
    return { nextState: state, xpAwarded: 0, alreadyValidated: true, blockedByProtection: state.xpProtection.active };
  }
  const nowIso = new Date().toISOString();
  // Good faith declares session completion, never undeclared series: set
  // completion flags are preserved exactly as effectively declared.
  const completedWorkout: WorkoutSession = {
    ...state.workout,
    status: 'concluido',
    validatedAt: nowIso,
    exercises: state.workout.exercises,
  };

  const summary = calculateWorkoutSummary(completedWorkout);
  const wasAdapted =
    Boolean(options?.adapted) ||
    state.workout.status === 'adaptado' ||
    Boolean(completedWorkout.adaptedForMinutes) ||
    completedWorkout.exercises.some((e) => Boolean(e.adaptedFromName));

  const historyEntry: WorkoutHistoryEntry = {
    id: generateDeterministicId('wh'),
    date: targetDate,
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
    ...(state.workoutHistory ?? []).filter((h) => h.date !== targetDate),
  ].slice(0, 60);

  let nextState: GutoState = {
    ...state,
    workout: isCurrentActiveDay ? completedWorkout : state.workout,
    workoutHistory: nextHistory,
  };

  let xpAwarded = 0;
  let blockedByProtection = state.xpProtection.active;
  if (!alreadyValidated) {
    const outcome: DailyMissionOutcome = wasAdapted ? 'interrupted_adapted' : 'completed';
    const missionRes = completeOfficialDailyMission(nextState, {
      type: 'WORKOUT',
      outcome,
      operationalDate: targetDate,
      opportunisticLabel: `Treino adicional: ${completedWorkout.title}`,
      note: wasAdapted ? `Adaptado para ${completedWorkout.durationMin} min` : undefined,
    });
    nextState = {
      ...missionRes.nextState,
      validatedWorkoutDates: missionRes.nextState.validatedWorkoutDates.includes(targetDate)
        ? missionRes.nextState.validatedWorkoutDates
        : [...missionRes.nextState.validatedWorkoutDates, targetDate],
    };
    xpAwarded = missionRes.xpAwarded;
    blockedByProtection = missionRes.blockedByProtection;

    nextState = appendCoachAdaptationAlert(nextState, {
      date: targetDate,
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
    nextEndDate?: string;
    nextStartTime?: string;
    nextEndTime?: string;
    /** CONTR-06: intenção explícita de REMOVER o horário (distinta de preservar e de substituir). */
    clearTime?: boolean;
    reason?: string;
  },
): {
  ok: boolean;
  nextState: GutoState;
  invalidatedActionsCount: number;
  invalidatedProposalsCount: number;
  resolvedMemoriesCount: number;
  restoredWorkout: boolean;
  revertedXpProtection: boolean;
  message: string;
} {
  const target = state.commitments.find((c) => c.id === params.commitmentId);
  if (!target) {
    return {
      ok: false,
      nextState: state,
      invalidatedActionsCount: 0,
      invalidatedProposalsCount: 0,
      resolvedMemoriesCount: 0,
      restoredWorkout: false,
      revertedXpProtection: false,
      message: 'Compromisso não encontrado.',
    };
  }

  // CONTR-06 (auditoria sobre 7896d20): remarcação distingue PRESERVAR,
  // SUBSTITUIR e REMOVER horário — e sucesso exige mudança real. Antes, os
  // campos ausentes eram preservados com ?? e a mensagem anunciava
  // "remarcado" mesmo sem nada mudar: o executor confirmava uma remarcação
  // inexistente. Remover o horário é uma intenção própria e hoje não é
  // representável no Percurso (compromisso exige horário definido) — ela é
  // recusada explicitamente, nunca convertida em preservação silenciosa.
  if (params.action === 'reschedule') {
    const noChange = {
      ok: false,
      nextState: state,
      invalidatedActionsCount: 0,
      invalidatedProposalsCount: 0,
      resolvedMemoriesCount: 0,
      restoredWorkout: false,
      revertedXpProtection: false,
    };
    if (params.clearTime === true) {
      return {
        ...noChange,
        message: `Remover o horário deixaria "${target.title}" sem horário válido no Percurso. Ele continua em ${target.date} das ${target.startTime} às ${target.endTime}: defina um novo horário ou cancele o compromisso.`,
      };
    }
    const effDate = params.nextDate ?? target.date;
    const effEndDate = params.nextEndDate ?? target.endDate;
    const effStart = params.nextStartTime ?? target.startTime;
    const effEnd = params.nextEndTime ?? target.endTime;
    if (effDate === target.date && effEndDate === target.endDate && effStart === target.startTime && effEnd === target.endTime) {
      return {
        ...noChange,
        message: `Nenhuma alteração aplicada: "${target.title}" continua em ${target.date} das ${target.startTime} às ${target.endTime}. Para remarcar, informe a nova data ou o novo horário.`,
      };
    }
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
                  endDate: params.nextEndDate ?? c.endDate,
                  startTime: params.nextStartTime ?? c.startTime,
                  endTime: params.nextEndTime ?? c.endTime,
                }
              : c,
          ),
        );

  const normTargetTitle = normalizeText(target.title);
  const targetKeyPrefix = normTargetTitle.slice(0, Math.min(14, normTargetTitle.length));
  const COMMITMENT_STOPWORDS = new Set([
    'para', 'com', 'sem', 'uma', 'uns', 'umas', 'das', 'dos', 'pelo', 'pela',
    'this', 'that', 'with', 'from', 'have', 'class', 'event', 'meeting',
    'della', 'dello', 'delle', 'degli', 'nella', 'nelle', 'con', 'per',
  ]);
  const significantTitleTokens = normTargetTitle
    .split(/[^a-z0-9]+/)
    .filter((tok) => tok.length >= 4 && !COMMITMENT_STOPWORDS.has(tok));
  const textReferencesCommitment = (rawText: string | undefined): boolean => {
    if (!rawText) return false;
    const norm = normalizeText(rawText);
    if (!norm) return false;
    if (targetKeyPrefix.length >= 5 && norm.includes(targetKeyPrefix)) return true;
    if (significantTitleTokens.length === 1) {
      return significantTitleTokens[0].length >= 5 && norm.includes(significantTitleTokens[0]);
    }
    if (significantTitleTokens.length >= 2) {
      const matchedCount = significantTitleTokens.filter((tok) => norm.includes(tok)).length;
      return matchedCount >= Math.min(2, significantTitleTokens.length);
    }
    return false;
  };

  // 1) Invalidate ONLY proactive planned actions linked to THIS commitment (never touch independent commitments!)
  let invalidatedActionsCount = 0;
  const existingPlanned = Array.isArray(state.proactivePlannedActions)
    ? state.proactivePlannedActions
    : [];
  let nextPlanned: ProactivePlannedAction[] = existingPlanned.map((act) => {
    const legacyLinkedId = (act as ProactivePlannedAction & { linkedCommitmentId?: string }).linkedCommitmentId;
    const boundCommitmentId = act.commitmentId ?? legacyLinkedId;
    // Strict isolation: if an action is explicitly bound to ANOTHER commitmentId, NEVER invalidate it by text match!
    const isLinked = boundCommitmentId
      ? boundCommitmentId === target.id
      : textReferencesCommitment(act.summary) &&
        (!act.commitmentDate || act.commitmentDate === target.date);
    if (isLinked && act.status === 'planned') {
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
        commitmentDate: newDate,
        kind: 'pre_event_prep',
        scheduledDate: shiftIsoDate(newDate, -1),
        summary: `Preparação pré-evento para "${target.title}" (${newDate}).`,
        status: 'planned',
        createdAt: nowIso,
      },
      {
        id: generateDeterministicId('pact'),
        commitmentId: target.id,
        commitmentDate: newDate,
        kind: 'post_event_outcome',
        scheduledDate: shiftIsoDate(newDate, 1),
        summary: `Verificar desfecho real após "${target.title}" (${newDate}).`,
        status: 'planned',
        createdAt: nowIso,
      },
    ];
    nextPlanned = [...rescheduledActions, ...nextPlanned].slice(0, 80);
  }

  // 2) Clear stale handledTriggerKeys bound to this commitment so rescheduled events re-evaluate cleanly
  const nextHandledKeys = (state.proactive?.handledTriggerKeys ?? []).filter(
    (k) => !k.includes(target.id),
  );

  // 3) Revert XP protection (and PROTECTED daily mission) if bound to this cancelled commitment
  const xpProtWithCommitment = state.xpProtection as typeof state.xpProtection & {
    commitmentId?: string;
  };
  const shouldRevertProtection =
    params.action === 'cancel' &&
    state.xpProtection.active &&
    (xpProtWithCommitment.commitmentId === target.id ||
      textReferencesCommitment(state.xpProtection.reason));

  const nextXpProtection = shouldRevertProtection
    ? { active: false, reason: undefined, activatedAt: undefined, reviewAfterDate: undefined }
    : state.xpProtection;

  const nextDailyMissions =
    shouldRevertProtection && Array.isArray(state.dailyMissions)
      ? state.dailyMissions.map((m) =>
          m.status === 'PROTECTED' &&
          (m.operationalDay === target.date || m.operationalDay === state.activeDate)
            ? { ...m, status: 'OPEN' as const, protectedReason: undefined }
            : m,
        )
      : state.dailyMissions;

  // 4) Resolve dependent memories referencing the cancelled/moved commitment —
  // INCLUDING routine/permanent memories erroneously created for a one-off event!
  // Never touch safety-critical health/food restriction memories here.
  let resolvedMemoriesCount = 0;
  const nextMemories = state.memories.map((mem) => {
    if (mem.status !== 'active' && mem.status !== 'needs_followup') return mem;
    if (mem.category === 'restricao' || mem.category === 'limitacao') return mem;
    const mentionsCommitment = textReferencesCommitment(mem.content);
    if (mentionsCommitment) {
      resolvedMemoriesCount += 1;
      if (params.action === 'cancel') {
        return {
          ...mem,
          status: 'resolved' as const,
          resolvedAt: nowIso,
          expiresAt: state.activeDate,
          pinned: false,
        };
      }
      const movedDate = params.nextDate ?? target.date;
      return {
        ...mem,
        content: `${mem.content} (remarcado para ${movedDate})`,
        expiresAt: movedDate,
      };
    }
    return mem;
  });

  // 5) Supersede dependent operational facts referencing this cancelled commitment
  // (never touches FOOD_CONSTRAINT, FOOD_EXCLUSION, or PHYSICAL_CONSTRAINT)
  const nextFacts = (state.operationalFacts ?? []).map((fact) => {
    if (fact.supersededAt) return fact;
    if (
      fact.factType === 'FOOD_CONSTRAINT' ||
      fact.factType === 'FOOD_EXCLUSION' ||
      fact.factType === 'PHYSICAL_CONSTRAINT'
    ) {
      return fact;
    }
    const matchesFact =
      textReferencesCommitment(fact.summary) ||
      fact.canonicalKey.includes(target.id) ||
      textReferencesCommitment(fact.canonicalKey.replace(/[_-]+/g, ' '));
    if (matchesFact && params.action === 'cancel') {
      return {
        ...fact,
        supersededAt: nowIso,
        validTo: state.activeDate,
      };
    }
    return fact;
  });

  // 5b) Retract cognitiveMap learnings/relations referencing the cancelled commitment
  // so a cancelled event NEVER resurfaces as a fixed routine in future sessions (PT/IT/EN).
  const nextCognitiveMap = state.cognitiveMap
    ? {
        ...state.cognitiveMap,
        learnings: state.cognitiveMap.learnings.map((lrn) => {
          if (lrn.status === 'retracted' || lrn.domain === 'nutrition') {
            return lrn;
          }
          if (params.action === 'cancel' && textReferencesCommitment(lrn.statement)) {
            return { ...lrn, status: 'retracted' as const, updatedAt: nowIso };
          }
          return lrn;
        }),
        relations: state.cognitiveMap.relations.map((rel) => {
          if (rel.validUntil) return rel;
          if (
            params.action === 'cancel' &&
            (textReferencesCommitment(rel.subject) ||
              textReferencesCommitment(rel.object) ||
              textReferencesCommitment(rel.relation))
          ) {
            return { ...rel, validUntil: state.activeDate };
          }
          return rel;
        }),
      }
    : state.cognitiveMap;

  // 6) Re-evaluate today's workout adaptation ONLY if today's pending workout was adapted specifically for this commitment.
  // NEVER revert a confirmed weekly-plan workout schedule change (e.g. keeping Thursday's workout).
  let nextWorkout = state.workout;
  let restoredWorkout = false;
  const affectsTodayWorkout =
    state.workout.status !== 'concluido' &&
    Boolean(state.workout.adaptedForMinutes || state.workout.adaptationReason) &&
    (target.date === state.activeDate || state.workout.adaptedForCommitmentId === target.id) &&
    (params.action === 'cancel' || (params.nextDate !== undefined && params.nextDate !== state.activeDate));

  if (affectsTodayWorkout) {
    const adaptedDueToCommitment =
      state.workout.adaptedForCommitmentId === target.id ||
      textReferencesCommitment(state.workout.adaptationReason);

    if (adaptedDueToCommitment) {
      const rebuilt = buildWorkoutSessionForDate(
        state.weeklyPlan,
        state.activeDate,
        state.settings.objective,
      );
      nextWorkout = {
        ...rebuilt,
        durationMin: state.workout.baseDurationMin || rebuilt.baseDurationMin,
        baseDurationMin: state.workout.baseDurationMin || rebuilt.baseDurationMin,
        adaptedForMinutes: undefined,
        adaptationReason: undefined,
        adaptedForCommitmentId: undefined,
        status: rebuilt.status === 'descanso' ? 'descanso' : 'pendente',
      };
      restoredWorkout = true;
    }
  }

  // Cards are invalidated only by an explicit relationship to this commitment.
  const proposalRoots = state.proposals.filter((p) => p.status === 'pending' &&
    (p.dependsOnCommitmentId ?? (typeof p.payload.commitmentId === 'string' ? p.payload.commitmentId : undefined)) === target.id);
  const proposalState = proposalRoots.reduce((current, p) => rejectProposal(
    current, p.id, `Compromisso "${target.title}" alterado — proposta dependente encerrada.`, undefined, 'cancelled',
  ), state);
  const nextProposals = proposalState.proposals;
  const invalidatedProposalsCount = nextProposals.filter((p, index) => p.status === 'rejected' && state.proposals[index]?.status === 'pending').length;

  const affectedDate = params.action === 'reschedule' ? (params.nextDate ?? target.date) : target.date;
  const remainingConflicts = detectScheduleConflicts(nextCommitments, affectedDate);
  const updatedFreeWindows = calculateFreeWindows(nextCommitments, affectedDate);

  const cascadeDetails = [
    `${invalidatedActionsCount} ação(ões) proativa(s) dependente(s) invalidada(s)`,
    invalidatedProposalsCount > 0
      ? `${invalidatedProposalsCount} proposta(s) pendente(s) dependente(s) encerrada(s)`
      : null,
    shouldRevertProtection ? 'proteção de XP revertida' : null,
    resolvedMemoriesCount > 0 ? `${resolvedMemoriesCount} memória(s) dependente(s) atualizada(s)` : null,
    restoredWorkout ? `treino de hoje restaurado para ${nextWorkout.durationMin} min` : null,
    `${remainingConflicts.length} conflito(s) restante(s), ${updatedFreeWindows.length} janela(s) livre(s) em ${affectedDate}`,
  ]
    .filter(Boolean)
    .join('; ');

  const updated = appendDecisionAudit(
    {
      ...state,
      commitments: nextCommitments,
      proposals: nextProposals,
      proactivePlannedActions: nextPlanned,
      xpProtection: nextXpProtection,
      dailyMissions: nextDailyMissions,
      memories: nextMemories,
      operationalFacts: nextFacts,
      cognitiveMap: nextCognitiveMap,
      workout: nextWorkout,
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
          ? `"${target.title}" cancelado (${cascadeDetails}).`
          : `"${target.title}" movido para ${params.nextDate ?? target.date} (${cascadeDetails}).`,
      ok: true,
      timestamp: nowIso,
      xpAwarded: 0,
    },
  );

  return {
    ok: true,
    nextState: updated,
    invalidatedActionsCount,
    invalidatedProposalsCount,
    resolvedMemoriesCount,
    restoredWorkout,
    revertedXpProtection: shouldRevertProtection,
    message:
      params.action === 'cancel'
        ? `Compromisso "${target.title}" cancelado e consequências dependentes reavaliadas (${cascadeDetails}).`
        : `Compromisso "${target.title}" remarcado para ${params.nextDate ?? target.date} (${cascadeDetails}).`,
  };
}

/**
 * FECHAMENTO (Contrato Floor Plan §06.4): encerra um compromisso com os
 * efeitos compostos do encerramento — o compromisso vira história
 * ('concluido'), as condições temporárias VINCULADAS a ele são
 * descartadas (a rotina habitual volta a governar), propostas pendentes
 * dependentes são invalidadas e o Percurso preserva que o compromisso
 * aconteceu e foi encerrado. Evidência de segurança NUNCA é descartada:
 * memórias e fatos de restrição alimentar e de limitação física ficam
 * fora do descarte. Ações proativas NÃO são invalidadas aqui: a
 * pergunta de desfecho pós-evento é justamente o gatilho do
 * encerramento (§06.4). Usada pelo card de encerramento (commitProposal)
 * e pelo toggle direto da interface (§05: efeitos equivalentes).
 */
export function closeCommitmentWithEffects(
  state: GutoState,
  commitmentId: string,
): {
  ok: boolean;
  nextState: GutoState;
  discardedContextsCount: number;
  invalidatedProposalsCount: number;
  message: string;
} {
  const target = state.commitments.find((c) => c.id === commitmentId);
  if (!target) {
    return {
      ok: false,
      nextState: state,
      discardedContextsCount: 0,
      invalidatedProposalsCount: 0,
      message: 'Compromisso não encontrado.',
    };
  }
  if (target.status !== 'pendente') {
    return {
      ok: false,
      nextState: state,
      discardedContextsCount: 0,
      invalidatedProposalsCount: 0,
      message: `Compromisso "${target.title}" não está pendente (status atual: ${target.status}); o encerramento não se aplica.`,
    };
  }
  const nowIso = new Date().toISOString();
  // Mesmo pareamento textual da cascata de cancelamento/remarcação.
  const normTargetTitle = normalizeText(target.title);
  const targetKeyPrefix = normTargetTitle.slice(0, Math.min(14, normTargetTitle.length));
  const COMMITMENT_STOPWORDS = new Set([
    'para', 'com', 'sem', 'uma', 'uns', 'umas', 'das', 'dos', 'pelo', 'pela',
    'this', 'that', 'with', 'from', 'have', 'class', 'event', 'meeting',
    'della', 'dello', 'delle', 'degli', 'nella', 'nelle', 'con', 'per',
  ]);
  const significantTitleTokens = normTargetTitle
    .split(/[^a-z0-9]+/)
    .filter((tok) => tok.length >= 4 && !COMMITMENT_STOPWORDS.has(tok));
  const textReferencesCommitment = (rawText: string | undefined): boolean => {
    if (!rawText) return false;
    const norm = normalizeText(rawText);
    if (!norm) return false;
    if (targetKeyPrefix.length >= 5 && norm.includes(targetKeyPrefix)) return true;
    if (significantTitleTokens.length === 1) {
      return significantTitleTokens[0].length >= 5 && norm.includes(significantTitleTokens[0]);
    }
    if (significantTitleTokens.length >= 2) {
      const matchedCount = significantTitleTokens.filter((tok) => norm.includes(tok)).length;
      return matchedCount >= Math.min(2, significantTitleTokens.length);
    }
    return false;
  };

  const periodStart = target.date;
  const periodEnd = target.endDate ?? target.date;

  // 1) Descartar as condições temporárias vinculadas (nunca segurança).
  let discardedContextsCount = 0;
  const nextMemories = state.memories.map((mem) => {
    if (mem.scope !== 'temporary') return mem;
    if (mem.status !== 'active' && mem.status !== 'needs_followup') return mem;
    if (mem.category === 'restricao' || mem.category === 'limitacao') return mem;
    const createdDate = typeof mem.createdAt === 'string' ? mem.createdAt.slice(0, 10) : '';
    const createdWithinPeriod = createdDate >= periodStart && createdDate <= periodEnd;
    if (!textReferencesCommitment(mem.content) && !createdWithinPeriod) return mem;
    discardedContextsCount += 1;
    return {
      ...mem,
      status: 'resolved' as const,
      resolvedAt: nowIso,
      expiresAt: state.activeDate,
      pinned: false,
    };
  });

  // 2) Fatos operacionais vinculados (nunca os de segurança).
  const nextFacts = (state.operationalFacts ?? []).map((fact) => {
    if (fact.supersededAt) return fact;
    if (
      fact.factType === 'FOOD_CONSTRAINT' ||
      fact.factType === 'FOOD_EXCLUSION' ||
      fact.factType === 'PHYSICAL_CONSTRAINT'
    ) {
      return fact;
    }
    const matchesFact =
      textReferencesCommitment(fact.summary) ||
      fact.canonicalKey.includes(target.id) ||
      textReferencesCommitment(fact.canonicalKey.replace(/[_-]+/g, ' '));
    if (!matchesFact) return fact;
    return { ...fact, supersededAt: nowIso, validTo: state.activeDate };
  });

  // 3) Propostas pendentes dependentes invalidadas (mecanismo da cascata).
  const proposalRoots = state.proposals.filter(
    (p) =>
      p.status === 'pending' &&
      (p.dependsOnCommitmentId ??
        (typeof p.payload.commitmentId === 'string' ? p.payload.commitmentId : undefined)) ===
        target.id,
  );
  const proposalState = proposalRoots.reduce(
    (current, p) =>
      rejectProposal(
        current,
        p.id,
        `Compromisso "${target.title}" encerrado — proposta dependente encerrada.`,
        undefined,
        'cancelled',
      ),
    state,
  );
  const nextProposals = proposalState.proposals;
  const invalidatedProposalsCount = nextProposals.filter(
    (p, index) => p.status === 'rejected' && state.proposals[index]?.status === 'pending',
  ).length;

  const nextCommitments = state.commitments.map((c) =>
    c.id === target.id ? { ...c, status: 'concluido' as const } : c,
  );

  const details = [
    discardedContextsCount > 0
      ? `${discardedContextsCount} condição(ões) temporária(s) vinculada(s) descartada(s)`
      : 'nenhuma condição temporária vinculada',
    invalidatedProposalsCount > 0
      ? `${invalidatedProposalsCount} proposta(s) dependente(s) encerrada(s)`
      : null,
  ]
    .filter(Boolean)
    .join('; ');

  const updated = appendDecisionAudit(
    {
      ...state,
      commitments: nextCommitments,
      proposals: nextProposals,
      memories: nextMemories,
      operationalFacts: nextFacts,
    },
    {
      toolName: 'close_commitment',
      humanLabel: 'Compromisso encerrado',
      summary: `"${target.title}" encerrado (${details}).`,
      ok: true,
      timestamp: nowIso,
      xpAwarded: 0,
    },
  );

  return {
    ok: true,
    nextState: updated,
    discardedContextsCount,
    invalidatedProposalsCount,
    message: `Compromisso "${target.title}" encerrado (${details}). A história fica no Percurso e a rotina habitual volta a governar.`,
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
    const endDateRaw = typeof payload.endDate === 'string' ? payload.endDate : undefined;
    const endDate =
      endDateRaw && /^\d{4}-\d{2}-\d{2}$/.test(endDateRaw) && endDateRaw >= date ? endDateRaw : undefined;
    // DOT-05: confirmar proposta sem horário NÃO inventa 09:00–10:00. O
    // compromisso oficial exige horário real dito pela pessoa; sem ele, a
    // confirmação é recusada e a proposta segue pendente até ser definido.
    if (typeof payload.startTime !== 'string' || typeof payload.endTime !== 'string') {
      return {
        ok: false,
        nextState: state,
        // DOT-07: mensagem operacional no idioma da conversa.
        message: getCommitmentCardCopy(state.settings.language).noTimeDefinedMessage,
      };
    }
    const startTime = payload.startTime;
    const endTime = payload.endTime;
    const category = (payload.category as CommitmentCategory) ?? 'pessoal';
    const priority = (payload.priority as CommitmentPriority) ?? 'alta';
    const notes = typeof payload.notes === 'string' ? payload.notes : undefined;

    if (!title || parseTimeToMinutes(startTime) === null || parseTimeToMinutes(endTime) === null) {
      return { ok: false, nextState: state, message: 'Dados inválidos na proposta de compromisso.' };
    }

    const newItem: Commitment = {
      id: generateDeterministicId('cmt'),
      date,
      ...(endDate ? { endDate } : {}),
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
        commitmentDate: newItem.date,
        kind: 'pre_event_prep',
        scheduledDate: shiftIsoDate(newItem.date, -1),
        summary: `Preparação pré-evento para "${newItem.title}" (${newItem.date}).`,
        status: 'planned',
        createdAt: nowIso,
      },
      {
        id: generateDeterministicId('pact'),
        commitmentId: newItem.id,
        commitmentDate: newItem.date,
        kind: 'post_event_outcome',
        scheduledDate: shiftIsoDate(newItem.endDate ?? newItem.date, 1),
        summary: `Verificar desfecho real após "${newItem.title}" (${newItem.date}${newItem.endDate ? ` a ${newItem.endDate}` : ''}).`,
        status: 'planned',
        createdAt: nowIso,
      },
    ];

    working = {
      ...working,
      commitments: sortCommitmentsChronologically([...working.commitments, newItem]),
      proactivePlannedActions: [...linkedPlanned, ...(working.proactivePlannedActions ?? [])].slice(0, 80),
    };

    const wantsWorkoutReschedule = payload.rescheduleTodayWorkout === true;
    let rescheduledWorkoutTime = false;
    let blockedWorkoutRescheduleReason: string | null = null;

    if (
      wantsWorkoutReschedule &&
      working.workout.date === date &&
      working.workout.status !== 'descanso' &&
      working.workout.status !== 'concluido' &&
      working.workout.exercises.length > 0
    ) {
      const sessionAuth = authorizePrescriptionChange({
        state: working,
        domain: 'workout',
        changeKind: 'session_adaptation',
        actor: { role: 'student' },
      });
      if (sessionAuth.allowed) {
        const previousTime = working.workout.scheduledTime;
        const adaptationSummary = `Horário da sessão de hoje ajustado de ${previousTime} para ${startTime} (ficha semanal preservada).`;
        working = {
          ...working,
          workout: {
            ...working.workout,
            scheduledTime: startTime,
            status: working.workout.status === 'pendente' ? 'adaptado' : working.workout.status,
            adaptationReason: adaptationSummary,
          },
        };
        working = appendCoachAdaptationAlert(working, {
          date,
          kind: 'workout_adapted',
          originalTitle: working.workout.title,
          summary: adaptationSummary,
          appliedChanges: [`Horário ajustado: ${previousTime} → ${startTime}`],
          preservesOriginalPrescription: true,
        });
        rescheduledWorkoutTime = true;
      } else {
        blockedWorkoutRescheduleReason = sessionAuth.reason;
      }
    }

    // Agendar compromisso ou remarcar horário da sessão NÃO gera XP nem conclui a Missão
    working = appendDecisionAudit(working, {
      toolName: 'commit_proposal',
      humanLabel: rescheduledWorkoutTime ? 'Treino e Agenda atualizados' : 'Compromisso confirmado',
      summary: rescheduledWorkoutTime
        ? `${newItem.title} confirmado na Agenda e sessão oficial de hoje remarcada para ${startTime} (${newItem.date}; ficha semanal preservada).`
        : blockedWorkoutRescheduleReason
          ? `${newItem.title} salvo como sugestão na Agenda (${newItem.date} · ${startTime}–${endTime}); sessão oficial mantida às ${working.workout.scheduledTime} (${blockedWorkoutRescheduleReason}).`
          : `${newItem.title} confirmado no Percurso (${newItem.date} · ${newItem.startTime}–${newItem.endTime}).`,
      ok: true,
      timestamp: nowIso,
      xpAwarded: 0,
    });
    return {
      ok: true,
      nextState: working,
      message: rescheduledWorkoutTime
        ? `Confirmado: "${newItem.title}" salvo na Agenda e sessão oficial de hoje remarcada para ${startTime}.`
        : blockedWorkoutRescheduleReason
          ? `Confirmado apenas como sugestão na Agenda (${startTime}–${endTime}): o treino oficial segue às ${working.workout.scheduledTime} (${blockedWorkoutRescheduleReason}).`
          : state.settings.language === 'it-IT'
            ? `Confermato: "${newItem.title}" salvato nel Percorso (${newItem.date}${newItem.endDate ? ` – ${newItem.endDate}` : ''}).`
          : state.settings.language === 'en-US'
            ? `Confirmed: "${newItem.title}" saved in your Journey (${newItem.date}${newItem.endDate ? ` – ${newItem.endDate}` : ''}).`
          : `Confirmado: "${newItem.title}" salvo no Percurso (${newItem.date}${newItem.endDate ? ` a ${newItem.endDate}` : ''}).`,
    };
  }

  if (proposal.type === 'reschedule_commitment') {
    const commitmentId = typeof payload.commitmentId === 'string' ? payload.commitmentId : '';
    const titleQuery = typeof payload.title === 'string' ? normalizeText(payload.title) : '';
    const nextDate = typeof payload.date === 'string' ? payload.date : undefined;
    const nextEndDate = typeof payload.endDate === 'string' ? payload.endDate : undefined;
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
      nextEndDate,
      nextStartTime: nextStart,
      nextEndTime: nextEnd,
      clearTime: payload.clearTime === true,
    });
    return {
      ok: cascaded.ok,
      nextState: cascaded.nextState,
      message: cascaded.message,
    };
  }

  if (proposal.type === 'update_calibration_profile') {
    // FECHAMENTO (Contrato Floor Plan §03): a confirmação aplica a
    // correção de perfil com a MESMA reavaliação da porta direta e
    // encadeia os cards de prontidão que a correção exigir — decididos
    // sobre o estado atual, pela função única do motor.
    const applied = applyCalibrationUpdateWithReadinessCards(working, {
      age: typeof payload.age === 'number' ? payload.age : undefined,
      weightKg: typeof payload.weightKg === 'number' ? payload.weightKg : undefined,
      heightCm: typeof payload.heightCm === 'number' ? payload.heightCm : undefined,
      limitations: typeof payload.limitations === 'string' ? payload.limitations : undefined,
      dietaryRestrictions: typeof payload.naoComoText === 'string' ? payload.naoComoText : undefined,
      eatsEverything: typeof payload.eatsEverything === 'boolean' ? payload.eatsEverything : undefined,
      interpretedFoodRestrictions: Array.isArray(payload.interpretedFoodRestrictions)
        ? (payload.interpretedFoodRestrictions as FoodRestrictionItem[])
        : undefined,
      confirmPhysicalReadiness: payload.confirmPhysicalReadiness === true,
      confirmFoodReadiness: payload.confirmFoodReadiness === true,
    });
    const parts = ['Perfil atualizado e reavaliado.'];
    if (applied.createdProposals.length > 0) {
      parts.push(`Card(s) de prontidão criado(s): ${applied.createdProposals.map((p) => p.title).join(', ')} — aguardam confirmação.`);
    }
    if (applied.foodConfirmBlockedReason) {
      parts.push(applied.foodConfirmBlockedReason);
    }
    return { ok: true, nextState: applied.nextState, message: parts.join(' ') };
  }

  if (proposal.type === 'close_commitment') {
    // FECHAMENTO (Contrato Floor Plan §06.4): a confirmação executa o
    // encerramento composto. Se o compromisso já foi concluído ou
    // cancelado por outro caminho, o card está obsoleto e é rejeitado —
    // os efeitos nunca são reaplicados.
    const commitmentId = typeof payload.commitmentId === 'string' ? payload.commitmentId : '';
    const titleQuery = typeof payload.title === 'string' ? normalizeText(payload.title) : '';
    const target = working.commitments.find(
      (c) => (commitmentId && c.id === commitmentId) || (titleQuery && normalizeText(c.title).includes(titleQuery)),
    );
    if (!target) {
      return { ok: false, nextState: state, message: 'Compromisso original não encontrado para encerrar.' };
    }
    if (target.status !== 'pendente') {
      const staleReason = `Card de encerramento obsoleto: "${target.title}" já está ${target.status}.`;
      return {
        ok: false,
        nextState: rejectProposal(state, proposalId, staleReason, undefined, 'rejected'),
        message: staleReason,
      };
    }
    const closed = closeCommitmentWithEffects(working, target.id);
    return { ok: closed.ok, nextState: closed.nextState, message: closed.message };
  }

  if (proposal.type === 'update_official_diet') {
    // P0 Professional Authority Gate: NEVER directly mutate a professional-protected diet via student/GUTO proposal
    const dietAuth = authorizePrescriptionChange({
      state: working,
      domain: 'diet',
      changeKind: 'guto_generation',
      actor: { role: 'student' },
    });
    if (!dietAuth.allowed) {
      return {
        ok: false,
        nextState: state,
        message: dietAuth.reason,
      };
    }

    // Validação por versão de segurança alimentar (recuperado do GUTO original): proposta gerada
    // antes de nova restrição/alergia não pode ser aplicada tardiamente.
    if (
      typeof proposal.basedOnFoodVersion === 'number' &&
      proposal.basedOnFoodVersion !== (state.foodSafetyVersion ?? 0)
    ) {
      const staleReason =
        'Alteração alimentar obsoleta: as restrições alimentares mudaram após a criação deste card. Reavalie antes de aplicar.';
      return {
        ok: false,
        nextState: rejectProposal(state, proposalId, staleReason, undefined, 'rejected'),
        message: staleReason,
      };
    }
    // P0 Food Safety Hard Gate on ALL diet proposal commits
    const pendingBlock = hasMaterialPendingFoodSafetyBlock(working);
    if (pendingBlock.blocked) {
      return {
        ok: false,
        nextState: state,
        message: `Alteração alimentar bloqueada: existe restrição pendente de esclarecimento (${pendingBlock.pendingItems.map((i) => i.rawText).join(', ')}).`,
      };
    }

    const confirmedExclusions = collectAllConfirmedFoodExclusions(working);
    const mealCategory = ((payload.mealCategory ?? payload.slotCategory) as MealCategory) ?? 'almoco';

    // Support direct slot replacement (`newItems`) as well as single-food substitution (`substituteFood`)
    if (Array.isArray(payload.newItems) && payload.newItems.length > 0) {
      const candidateItems = payload.newItems as PrescribedFoodItem[];
      const targetSlot = working.dietPlan.slots.find((s) => s.category === mealCategory);
      const nextSlots = working.dietPlan.slots.map((slot) =>
        slot.category === mealCategory ? { ...slot, items: candidateItems } : slot,
      );
      const safetyCheck = validateDietPlanAgainstRestrictions(
        [{ category: mealCategory, label: targetSlot?.label ?? mealCategory, targetTime: targetSlot?.targetTime ?? '12:00', items: candidateItems }],
        confirmedExclusions,
      );
      if (!safetyCheck.valid) {
        return {
          ok: false,
          nextState: state,
          message: `Substituição alimentar bloqueada por segurança alimentar: ${safetyCheck.violations.map((v) => v.reason).join(' ')}`,
        };
      }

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
        summary: `Slot ${mealCategory} atualizado após validação de segurança alimentar.`,
        ok: true,
        timestamp: nowIso,
      });
      return {
        ok: true,
        nextState: working,
        message: `Dieta oficial atualizada no slot ${mealCategory}.`,
      };
    }

    const originalFoodQuery = String(payload.originalFood ?? '');
    const substituteFoodQuery = String(payload.substituteFood ?? '');
    const substituteGrams = Number(payload.substituteGrams ?? 0);

    const unifiedMatch = UNIFIED_FOOD_CATALOG.find(
      (f) =>
        f.id === substituteFoodQuery ||
        normalizeText(f.namesByLanguage['pt-BR']) === normalizeText(substituteFoodQuery) ||
        f.aliases.some((a) => normalizeText(a) === normalizeText(substituteFoodQuery)),
    );
    const subFood = lookupFoodInTable(substituteFoodQuery);
    if ((!subFood && !unifiedMatch) || !Number.isFinite(substituteGrams) || substituteGrams <= 0) {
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

    const newItem: PrescribedFoodItem = unifiedMatch
      ? {
          ...originalItem,
          foodKey: unifiedMatch.id,
          name: unifiedMatch.namesByLanguage[working.settings.language] ?? unifiedMatch.namesByLanguage['pt-BR'],
          grams: Math.max(15, Math.round(substituteGrams / 5) * 5),
          calories: Math.round((unifiedMatch.nutritionPer100g.calories * Math.max(15, Math.round(substituteGrams / 5) * 5)) / 100),
          proteinGrams: Math.round((unifiedMatch.nutritionPer100g.proteinGrams * Math.max(15, Math.round(substituteGrams / 5) * 5)) / 100),
          carbsGrams: Math.round((unifiedMatch.nutritionPer100g.carbsGrams * Math.max(15, Math.round(substituteGrams / 5) * 5)) / 100),
          fatGrams: Math.round((unifiedMatch.nutritionPer100g.fatGrams * Math.max(15, Math.round(substituteGrams / 5) * 5)) / 100),
        }
      : (() => {
          const newMacros = computeMacrosForGrams(subFood!, substituteGrams);
          return {
            ...originalItem,
            foodKey: subFood!.key,
            name: subFood!.name,
            grams: newMacros.grams,
            calories: newMacros.calories,
            proteinGrams: Math.round(newMacros.proteinGrams),
            carbsGrams: Math.round(newMacros.carbsGrams),
            fatGrams: Math.round(newMacros.fatGrams),
          };
        })();

    const bounds = validateNutritionalPortionBounds({
      originalGrams: originalItem.grams,
      substituteGrams: newItem.grams,
      originalCalories: originalItem.calories,
      substituteCalories: newItem.calories,
    });
    if (!bounds.ok) {
      return {
        ok: false,
        nextState: state,
        message: bounds.error ?? 'Porção substituta fora dos limites nutricionais seguros.',
      };
    }

    // Fail-closed allergen / restriction check BEFORE applying substitution!
    const safetyCheck = validateDietPlanAgainstRestrictions(
      [
        {
          category: mealCategory,
          label: slotFound?.label ?? mealCategory,
          targetTime: slotFound?.targetTime ?? '12:00',
          items: [newItem],
        },
      ],
      confirmedExclusions,
    );
    if (!safetyCheck.valid) {
      return {
        ok: false,
        nextState: state,
        message: `Substituição alimentar bloqueada por segurança alimentar: ${safetyCheck.violations.map((v) => v.reason).join(' ')}`,
      };
    }

    const nextSlots = working.dietPlan.slots.map((slot) => {
      if (slot.category !== mealCategory) return slot;
      return {
        ...slot,
        items: slot.items.map((item) => (item.id === originalItem.id ? newItem : item)),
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
      summary: `Substituição permanente aplicada: ${newItem.name} (${newItem.grams}g) no ${mealCategory}.`,
      ok: true,
      timestamp: nowIso,
    });
    return {
      ok: true,
      nextState: working,
      message: `Dieta oficial atualizada com ${newItem.name} (${newItem.grams}g).`,
    };
  }

  if (proposal.type === 'save_permanent_memory') {
    const content = String(payload.content ?? '').trim();
    const category = (payload.category as MemoryCategory) ?? 'ambiente';
    if (category === 'restricao' || category === 'limitacao') {
      const reason = 'Esta confirmação de segurança precisa de um card oficial do domínio.';
      return { ok: false, nextState: rejectProposal(state, proposalId, reason), message: reason };
    }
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
    // P0 Professional Authority Gate: NEVER directly mutate a Coach-protected weekly plan via student/GUTO proposal
    const workoutAuth = authorizePrescriptionChange({
      state: working,
      domain: 'workout',
      changeKind: 'guto_generation',
      actor: { role: 'student' },
    });
    if (!workoutAuth.allowed) {
      return {
        ok: false,
        nextState: state,
        message: workoutAuth.reason,
      };
    }

    const dayPatches = Array.isArray(payload.dayUpdates)
      ? (payload.dayUpdates as Array<Partial<WeeklyPlanDay> & { dayOfWeek: DayOfWeekIndex; copyExercisesFromDayOfWeek?: DayOfWeekIndex }>)
      : Array.isArray(payload.days)
        ? (payload.days as WeeklyPlanDay[])
        : null;
    if (!dayPatches || dayPatches.length === 0) {
      return { ok: false, nextState: state, message: 'Dias do plano semanal inválidos.' };
    }
    const liveDaysByDow = new Map(working.weeklyPlan.days.map((d) => [d.dayOfWeek, d]));
    const proposalTimeWindow =
      typeof payload.timeWindow === 'string' && TIME_PATTERN.test(payload.timeWindow.trim())
        ? payload.timeWindow.trim()
        : undefined;
    const updatedDays: WeeklyPlanDay[] = [];
    for (const existing of working.weeklyPlan.days) {
      const patch = dayPatches.find((u) => u.dayOfWeek === existing.dayOfWeek);
      if (!patch) {
        updatedDays.push(existing);
        continue;
      }
      const copyFromDow =
        'copyExercisesFromDayOfWeek' in patch && typeof patch.copyExercisesFromDayOfWeek === 'number'
          ? (patch.copyExercisesFromDayOfWeek as DayOfWeekIndex)
          : undefined;
      const sourceDay = copyFromDow !== undefined ? liveDaysByDow.get(copyFromDow) : undefined;
      const nextIsRest = patch.isRestDay ?? existing.isRestDay;
      const resolvedExercises = nextIsRest
        ? []
        : Array.isArray(patch.exercises) && patch.exercises.length > 0
          ? patch.exercises
          : sourceDay && sourceDay.exercises.length > 0
            ? sourceDay.exercises
            : existing.exercises.length > 0
              ? existing.exercises
              : [];
      if (!nextIsRest && resolvedExercises.length === 0) {
        return {
          ok: false,
          nextState: state,
          message:
            'Não há uma sessão de treino executável definida para esse dia. Informe qual sessão será movida ou defina uma sessão válida antes de confirmar.',
        };
      }
      const patchTime =
        typeof patch.scheduledTime === 'string' && TIME_PATTERN.test(patch.scheduledTime.trim())
          ? patch.scheduledTime.trim()
          : !nextIsRest && proposalTimeWindow
            ? proposalTimeWindow
            : existing.scheduledTime;
      updatedDays.push({
        ...existing,
        title: patch.title ?? existing.title,
        focus: patch.focus ?? existing.focus,
        isRestDay: nextIsRest,
        durationMin: nextIsRest ? 0 : (patch.durationMin ?? existing.durationMin),
        scheduledTime: patchTime,
        exercises: resolvedExercises,
      });
    }
    // CONTR-03 (auditoria sobre 7896d20): confirmar um ajuste semanal NÃO
    // pode preservar exercícios incompatíveis com o ambiente declarado e
    // anunciar sucesso — o plano RESULTANTE é validado contra o inventário
    // de equipamentos, com substituição real por equivalentes permitidos.
    // (Planos de profissional nem chegam aqui: o portão de autoridade acima
    // já os bloqueou.) Dia de treino que fica sem nenhum exercício
    // executável recusa a confirmação em vez de fingir adaptação.
    const availability = deriveEquipmentAvailability(working.activation.calibration.trainingLocation);
    let enforcedDays = updatedDays;
    if (availability.mode !== 'unrestricted') {
      enforcedDays = [];
      for (const day of updatedDays) {
        if (day.isRestDay) {
          enforcedDays.push(day);
          continue;
        }
        const exercises = enforceEquipmentAvailability(day.exercises, availability, working.settings.language);
        if (exercises.length === 0) {
          return {
            ok: false,
            nextState: state,
            message:
              'Ajuste recusado: com os equipamentos declarados, esse dia ficaria sem nenhum exercício executável. Defina uma sessão possível com o que você tem antes de confirmar.',
          };
        }
        enforcedDays.push({ ...day, exercises });
      }
    }
    const nextPlan: WeeklyTrainingPlan = {
      ...working.weeklyPlan,
      updatedAt: nowIso,
      planVersion: (working.weeklyPlan.planVersion ?? 1) + 1,
      days: enforcedDays,
    };
    const nextTodayWorkout =
      working.workout.status === 'concluido'
        ? working.workout
        : buildWorkoutSessionForDate(nextPlan, working.activeDate, working.settings.objective, {
            availability,
            language: working.settings.language,
          });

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

  if (proposal.type === 'retract_food_restriction') {
    const restrictionId = String(payload.restrictionId ?? '').trim();
    const retractionReason = String(payload.retractionReason ?? proposal.summary ?? '').trim();
    if (!restrictionId) {
      return { ok: false, nextState: state, message: 'ID da restrição alimentar ausente na proposta.' };
    }
    const detailed = resolveFoodRestrictionClarificationDetailed({
      existing: working.foodRestrictions,
      restrictionId,
      action: 'retract',
      explicitConfirmation: true,
      retractionReason: retractionReason || 'Retratação confirmada explicitamente pelo usuário via Card.',
      nowIso,
    });
    if (!detailed.ok) {
      return {
        ok: false,
        nextState: state,
        message: detailed.blockedReason ?? 'Não foi possível retratar a restrição alimentar.',
      };
    }
    const confirmedList = detailed.items
      .filter((i) => i.status === 'confirmed')
      .map((i) => i.normalizedTarget)
      .join(', ');
    const nextWithRestrictions: GutoState = {
      ...working,
      foodSafetyVersion: (working.foodSafetyVersion ?? 0) + 1,
      foodRestrictions: detailed.items,
      activation: {
        ...working.activation,
        calibration: {
          ...working.activation.calibration,
          dietaryRestrictions: confirmedList,
          eatsEverything: confirmedList.length === 0,
        },
      },
    };
    // Re-evaluate live diet safety after authorized retraction
    const nextSafety = evaluateDietPlanSafetyStatus({
      ...nextWithRestrictions,
      dietPlan: { ...nextWithRestrictions.dietPlan, safetyBlocked: false, safetyConflictReason: undefined },
    });
    const nextDietPlan = nextSafety.suspended
      ? {
          ...nextWithRestrictions.dietPlan,
          safetyBlocked: nextSafety.violations.length > 0,
          safetyConflictReason: nextSafety.reason ?? undefined,
        }
      : {
          ...nextWithRestrictions.dietPlan,
          safetyBlocked: false,
          safetyConflictReason: undefined,
        };
    working = {
      ...nextWithRestrictions,
      dietPlan: nextDietPlan,
    };
    working = appendDecisionAudit(working, {
      toolName: 'commit_proposal',
      humanLabel: 'Retratação alimentar confirmada',
      summary: proposal.summary,
      ok: true,
      timestamp: nowIso,
    });
    return {
      ok: true,
      nextState: working,
      message: 'Retratação alimentar confirmada explicitamente pelo usuário e segurança reavaliada.',
    };
  }

  if (proposal.type === 'confirm_safety_readiness') {
    const domain = payload.domain === 'physical' || payload.domain === 'food' ? payload.domain : null;
    if (!domain) {
      return { ok: false, nextState: state, message: 'Domínio de prontidão inválido na proposta.' };
    }
    const rejectObsoleteCard = (reason: string): { ok: false; nextState: GutoState; message: string } => ({
      ok: false,
      nextState: rejectProposal(state, proposalId, reason),
      message: reason,
    });
    if (domain === 'physical') {
      if (
        typeof proposal.basedOnPhysicalVersion === 'number' &&
        proposal.basedOnPhysicalVersion !== (state.physicalSafetyVersion ?? 0)
      ) {
        return rejectObsoleteCard(
          'Confirmação física desatualizada: novas informações físicas foram registradas após a criação deste card. Reavalie antes de confirmar.',
        );
      }
      const activePhysicalLimitations = collectActivePhysicalLimitations(state);
      if (payload.declarationKind === 'no_restrictions' && activePhysicalLimitations.length > 0) {
        return rejectObsoleteCard(
          `Confirmação física obsoleta/contradita: há limitação física ativa (${activePhysicalLimitations[0]}). O card de ausência de limitações foi invalidado.`,
        );
      }
      const limitationsVal =
        typeof payload.limitations === 'string' ? payload.limitations.trim() : undefined;
      const updated = updateCalibrationProfileAndReevaluate(
        working,
        {
          ...(limitationsVal !== undefined ? { limitations: limitationsVal } : {}),
          confirmPhysicalReadiness: true,
        },
        'chat',
      );
      const postPhysical = evaluatePhysicalReadinessStatus(updated);
      const finalState = appendDecisionAudit(updated, {
        toolName: 'commit_proposal',
        humanLabel: postPhysical.ready ? 'Prontidão física confirmada' : 'Prontidão física confirmada (treino pausado por segurança)',
        summary: postPhysical.ready
          ? `Confirmação física aprovada pelo usuário (${proposal.summary}).`
          : `${postPhysical.reason ?? 'Treino de hoje pausado por segurança após checagem das limitações ativas.'}`,
        ok: true,
        timestamp: nowIso,
        xpAwarded: 0,
      });
      return {
        ok: true,
        nextState: finalState,
        message: postPhysical.ready
          ? 'Prontidão física confirmada pelo usuário — treino de hoje liberado.'
          : postPhysical.reason ?? 'Prontidão física registrada, mas o treino de hoje ficou pausado por segurança até adaptação.',
      };
    }

    // domain === 'food'
    if (
      typeof proposal.basedOnFoodVersion === 'number' &&
      proposal.basedOnFoodVersion !== (state.foodSafetyVersion ?? 0)
    ) {
      return rejectObsoleteCard(
        'Confirmação alimentar desatualizada: a versão das restrições alimentares mudou após a criação deste card. Reavalie antes de confirmar.',
      );
    }
    const pendingCheck = hasMaterialPendingFoodSafetyBlock(state);
    if (pendingCheck.blocked) {
      return rejectObsoleteCard(
        `Confirmação alimentar bloqueada: ainda há pendência alimentar não esclarecida (${pendingCheck.pendingItems.map((p) => p.rawText).join(', ')}). Card obsoleto invalidado.`,
      );
    }
    const activeFoodRestrictions = (state.foodRestrictions ?? []).filter(
      (r) => r.status !== 'retracted',
    );
    const activeFoodFacts = getActiveOperationalFacts(state.operationalFacts, state.activeDate).filter(
      (f) => f.factType === 'FOOD_CONSTRAINT' || f.factType === 'FOOD_EXCLUSION',
    );
    const claimsNoRestrictions =
      payload.declarationKind === 'no_restrictions' || payload.eatsEverything === true;
    if (claimsNoRestrictions && (activeFoodRestrictions.length > 0 || activeFoodFacts.length > 0)) {
      return rejectObsoleteCard(
        'Confirmação alimentar contradita: já existe restrição/alergia alimentar registrada no perfil. Este card obsoleto foi invalidado e a proteção alimentar permanece ativa.',
      );
    }
    if (Array.isArray(proposal.basedOnRestrictionIds)) {
      const currentIds = activeFoodRestrictions.map((r) => r.id).sort();
      const snapshotIds = [...proposal.basedOnRestrictionIds].sort();
      if (JSON.stringify(currentIds) !== JSON.stringify(snapshotIds)) {
        return rejectObsoleteCard(
          'Confirmação alimentar desatualizada: novas restrições alimentares foram registradas após a criação deste card. Reavalie antes de confirmar.',
        );
      }
    }
    const eatsEverythingVal =
      typeof payload.eatsEverything === 'boolean' ? payload.eatsEverything : undefined;
    const naoComoVal =
      typeof payload.naoComoText === 'string' ? payload.naoComoText.trim() : undefined;
    const updated = updateCalibrationProfileAndReevaluate(
      working,
      {
        ...(naoComoVal !== undefined ? { dietaryRestrictions: naoComoVal } : {}),
        ...(eatsEverythingVal !== undefined ? { eatsEverything: eatsEverythingVal } : {}),
        confirmFoodReadiness: true,
      },
      'chat',
    );
    const postFood = evaluateDietPlanSafetyStatus(updated);
    const finalState = appendDecisionAudit(updated, {
      toolName: 'commit_proposal',
      humanLabel: postFood.suspended ? 'Prontidão alimentar registrada (dieta sob revisão)' : 'Prontidão alimentar confirmada',
      summary: postFood.suspended
        ? `${postFood.reason ?? 'Dieta permanece sob proteção de segurança.'}`
        : `Confirmação alimentar aprovada pelo usuário (${proposal.summary}).`,
      ok: true,
      timestamp: nowIso,
      xpAwarded: 0,
    });
    return {
      ok: true,
      nextState: finalState,
      message: postFood.suspended
        ? postFood.reason ?? 'Prontidão alimentar registrada, mas a dieta permanece suspensa por segurança.'
        : 'Prontidão alimentar confirmada pelo usuário — dieta segura liberada.',
    };
  }

  if (proposal.type === 'adapt_today_workout') {
    // FLOORPLAN-CARDS (decisão do fundador, 16/12/2026): a adaptação da sessão
    // de hoje negociada no chat só vira verdade oficial após a confirmação no
    // card. Aplica-se EXATAMENTE a sessão calculada na proposta, revalidada
    // contra o estado atual (dia, identidade da sessão, autoridade, ambiente).
    const storedWorkout = payload.workout as WorkoutSession | undefined;
    const sessionDate = typeof payload.sessionDate === 'string' ? payload.sessionDate : '';
    const isOpportunistic = payload.opportunistic === true;
    const rejectStale = (reason: string) => ({
      ok: false,
      nextState: rejectProposal(state, proposalId, reason, undefined, 'rejected'),
      message: reason,
    });
    if (!storedWorkout || typeof storedWorkout !== 'object' || !Array.isArray(storedWorkout.exercises)) {
      return { ok: false, nextState: state, message: 'Dados inválidos na proposta de adaptação do treino.' };
    }
    if (sessionDate !== state.activeDate) {
      return rejectStale(
        `Adaptação obsoleta: o card era para a sessão de ${sessionDate || 'outro dia'} e hoje é ${state.activeDate}. A sessão atual não foi alterada.`,
      );
    }
    if (state.workout.status === 'concluido') {
      return rejectStale('A sessão de hoje já foi concluída; a adaptação proposta não se aplica mais e nada foi alterado.');
    }
    if (isOpportunistic) {
      if (state.workout.status !== 'descanso' && state.workout.exercises.length > 0) {
        return rejectStale('A sessão de hoje mudou após a criação deste card; a sessão oportunista proposta não se aplica mais.');
      }
    } else if (state.workout.id !== storedWorkout.id) {
      return rejectStale('Adaptação obsoleta: a sessão de hoje mudou após a criação deste card. Reavalie antes de confirmar.');
    }
    // FECHAMENTO (auditoria sobre 6024daf): a confirmação revalida a
    // prontidão física ATUAL. Um card criado com prontidão confirmada NÃO
    // pode ser executado depois que ela volta a ficar pendente, nem aplicar
    // uma sessão que se tornou insegura — §04 passo 6: na execução o
    // aplicativo verifica novamente a segurança; uma confirmação não
    // autoriza uma ação insegura.
    const commitReadiness = evaluatePhysicalReadinessStatus(working);
    if (commitReadiness.status === 'pending_confirmation') {
      return rejectStale(
        commitReadiness.reason ??
          'Adaptação não aplicada: a prontidão física voltou a ficar pendente de confirmação. Confirme suas condições físicas e proponha a adaptação novamente.',
      );
    }
    const commitSafety = evaluateWorkoutSessionSafety(working, storedWorkout);
    if (!commitSafety.safe) {
      return rejectStale(
        `Adaptação não aplicada: a sessão proposta conflita com sua limitação física ativa (${commitSafety.unsafeExercises.map((u) => u.name).join(', ')}). Reavalie a adaptação.`,
      );
    }
    const sessionAuth = authorizePrescriptionChange({
      state: working,
      domain: 'workout',
      changeKind: 'session_adaptation',
      actor: { role: 'student' },
    });
    if (!sessionAuth.allowed) {
      return { ok: false, nextState: state, message: sessionAuth.reason };
    }
    const commitAvailability = deriveEquipmentAvailability(
      typeof payload.temporaryEnvironment === 'string' && payload.temporaryEnvironment
        ? payload.temporaryEnvironment
        : working.activation.calibration.trainingLocation,
    );
    if (commitAvailability.mode !== 'unrestricted' && storedWorkout.prescribedBy !== 'coach') {
      const conflicts = findEquipmentConflicts(storedWorkout.exercises, commitAvailability);
      if (conflicts.length > 0) {
        return {
          ok: false,
          nextState: state,
          message: `Adaptação não aplicada: ${conflicts.map((e) => e.name).join(', ')} não é executável no ambiente atual. Reavalie a adaptação.`,
        };
      }
    }
    const appliedChanges = Array.isArray(payload.changes)
      ? (payload.changes as string[])
      : [storedWorkout.adaptationReason ?? 'sessão adaptada'];
    let applied: GutoState = { ...working, workout: storedWorkout };
    if (isOpportunistic) {
      const note = typeof payload.opportunisticNote === 'string' ? payload.opportunisticNote : null;
      const missions = [...(applied.dailyMissions ?? [])];
      const idx = missions.findIndex((m) => m.operationalDay === sessionDate);
      if (idx >= 0) {
        if (note) {
          missions[idx] = {
            ...missions[idx],
            opportunisticActivities: Array.from(
              new Set([...(missions[idx].opportunisticActivities ?? []), note]),
            ),
          };
        }
      } else if (payload.opportunisticMission) {
        // Sem missão materializada para o dia, a confirmação materializa a
        // missão oficial resolvida na criação do card (ex.: HYDRATION em dia
        // de descanso) — mesmo efeito da aplicação direta anterior.
        const materialized = payload.opportunisticMission as NonNullable<GutoState['dailyMissions']>[number];
        missions.push(
          note
            ? {
                ...materialized,
                opportunisticActivities: Array.from(
                  new Set([...(materialized.opportunisticActivities ?? []), note]),
                ),
              }
            : materialized,
        );
      }
      applied = { ...applied, dailyMissions: missions };
    }
    applied = appendCoachAdaptationAlert(applied, {
      date: sessionDate,
      kind: 'workout_adapted',
      originalTitle: typeof payload.baseTitle === 'string' ? payload.baseTitle : storedWorkout.title,
      summary: `Sessão de hoje adaptada após confirmação no card: ${appliedChanges.join(' e ')}.`,
      appliedChanges,
      preservesOriginalPrescription: true,
    });
    applied = appendDecisionAudit(applied, {
      toolName: 'commit_proposal',
      humanLabel: 'Treino adaptado hoje',
      summary: `Adaptação da sessão de hoje confirmada no card e aplicada: ${appliedChanges.join(' e ')} (${storedWorkout.durationMin} min).`,
      ok: true,
      timestamp: nowIso,
      xpAwarded: 0,
    });
    return {
      ok: true,
      nextState: applied,
      message:
        state.settings.language === 'it-IT'
          ? `Fatto: allenamento di oggi adattato (${storedWorkout.durationMin} min).`
          : state.settings.language === 'en-US'
            ? `Done: today's workout adapted (${storedWorkout.durationMin} min).`
            : `Pronto: treino de hoje adaptado (${storedWorkout.durationMin} min).`,
    };
  }

  return { ok: false, nextState: state, message: 'Tipo de proposta não suportado.' };
}

export function rejectProposal(
  state: GutoState,
  proposalId: string,
  invalidationReason?: string,
  supersededByProposalId?: string,
  resolutionAction?: 'rejected' | 'cancelled' | 'superseded',
): GutoState {
  const nowIso = new Date().toISOString();
  const effectiveAction = resolutionAction ?? (supersededByProposalId ? 'superseded' : 'rejected');
  const target = state.proposals.find((p) => p.id === proposalId && p.status === 'pending');
  if (!target) return state;
  const closed = new Set([proposalId]);
  let added = true;
  while (added) {
    added = false;
    for (const p of state.proposals) {
      const parent = p.dependsOnProposalId ?? (typeof p.payload.dependsOnProposalId === 'string' ? p.payload.dependsOnProposalId : undefined);
      if (p.status !== 'pending' || closed.has(p.id) || !parent || !closed.has(parent)) continue;
      closed.add(p.id);
      added = true;
    }
  }
  return {
    ...state,
    proposals: state.proposals.map((p) => {
      if (p.status !== 'pending' || !closed.has(p.id)) return p;
      const root = p.id === proposalId;
      return {
        ...p,
        status: 'rejected' as const,
        resolvedAt: nowIso,
        resolutionAction: root ? effectiveAction : 'cancelled',
        invalidationReason: root ? invalidationReason : `Proposta dependente de ${proposalId} encerrada.`,
        ...(root && supersededByProposalId ? { supersededByProposalId } : {}),
      };
    }),
  };
}

/**
 * Invalida propostas pendentes contraditas por novos fatos de segurança (alimentar ou físico),
 * preservando o histórico em `state.proposals` e impedindo aceite tardio de cards obsoletos.
 */
export function invalidateContradictedSafetyProposals(
  proposals: PendingProposal[],
  domain: 'food' | 'physical',
  reason: string,
  nowIso: string = new Date().toISOString(),
): PendingProposal[] {
  return proposals.map((p) => {
    if (p.status !== 'pending') return p;
    if (domain === 'food') {
      const isContradictedFoodReadiness =
        p.type === 'confirm_safety_readiness' && p.payload.domain === 'food';
      const isContradictedDietChange = p.type === 'update_official_diet';
      if (isContradictedFoodReadiness || isContradictedDietChange) {
        return {
          ...p,
          status: 'rejected' as const,
          resolvedAt: nowIso,
          invalidationReason: reason,
        };
      }
    }
    if (domain === 'physical') {
      const isContradictedPhysReadiness =
        p.type === 'confirm_safety_readiness' &&
        p.payload.domain === 'physical' &&
        p.payload.declarationKind === 'no_restrictions';
      if (isContradictedPhysReadiness) {
        return {
          ...p,
          status: 'rejected' as const,
          resolvedAt: nowIso,
          invalidationReason: reason,
        };
      }
    }
    return p;
  });
}

/**
 * Calcula metas reais de calorias, macronutrientes e hidratação via Mifflin-St Jeor
 * a partir da Calibragem Inicial (Tela 05), reconstrói o plano semanal de treino e o
 * plano alimentar demonstrativo adequados ao perfil, e garante que uma nova Dupla
 * NUNCA herde dados fictícios de Lucas (0 XP, zero refeições/compromissos/memórias antigas).
 */
/** Frequência semanal derivada do plano oficial (mesma regra do first-contact e do optimize). */
export function weeklyFrequencyFromPlan(plan: GutoState['weeklyPlan']): number {
  return plan.days.filter((d) => !d.isRestDay).length || 3;
}

/**
 * MOTOR CALÓRICO ÚNICO (Missão Beta 1, Est.2): TODAS as metas de settings
 * nascem de calculateNutritionTargetV2 — calibragem inicial, atualização de
 * perfil, first-contact e Estúdio convergem para o mesmo envelope com pisos
 * por sexo e ajustes percentuais por objetivo. Nada de fórmula inline paralela.
 */
export function computeOfficialSettingsTargets(params: {
  calibration: BodyCalibration;
  objective: FitnessObjective;
  weeklyFrequency: number;
}): Pick<GutoState['settings'], 'dailyCalories' | 'proteinGrams' | 'carbsGrams' | 'fatGrams' | 'waterMl'> {
  const envelope = calculateNutritionTargetV2({
    sex: params.calibration.sex,
    age: params.calibration.age,
    weightKg: params.calibration.weightKg,
    heightCm: params.calibration.heightCm,
    weeklyFrequency: params.weeklyFrequency,
    objective: params.objective,
  });
  return {
    dailyCalories: envelope.calories.target,
    proteinGrams: envelope.proteinGrams.target,
    carbsGrams: envelope.carbsGrams.target,
    fatGrams: envelope.fatGrams.target,
    waterMl: Math.max(2000, Math.round((params.calibration.weightKg * 35) / 100) * 100),
  };
}

export function applyInitialCalibration(
  state: GutoState,
  calibration: BodyCalibration,
  objective: FitnessObjective,
): GutoState {
  const weight = Math.max(35, Math.min(240, Number(calibration.weightKg) || 75));
  const height = Math.max(120, Math.min(230, Number(calibration.heightCm) || 175));
  const age = Math.max(14, Math.min(95, Math.round(Number(calibration.age) || 26)));

  const { dailyCalories, proteinGrams, carbsGrams, fatGrams, waterMl } =
    computeOfficialSettingsTargets({
      calibration: { ...calibration, weightKg: weight, heightCm: height, age },
      objective,
      weeklyFrequency: weeklyFrequencyFromPlan(state.weeklyPlan),
    });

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

  const prevReadiness = resolveSafetyReadiness(state);
  // Relatar na calibragem inicial NÃO equivale a confirmação explícita pós-Pacto:
  // preserva o status anterior ('pending_confirmation' para novas Duplas, 'confirmed' em legados).
  const nextPhysicalReadiness: DomainReadinessStatus = prevReadiness.physical;
  const nextFoodReadiness: DomainReadinessStatus = prevReadiness.food;

  // Preserva integralmente prescrições protegidas pelo profissional (Coach ou Nutricionista)!
  const hasProWorkout = isProfessionalProtectedWeeklyPlan(state.weeklyPlan);
  const nextWeeklyPlan = hasProWorkout
    ? {
        ...state.weeklyPlan,
        needsProfessionalReview: true,
        reviewReason:
          state.weeklyPlan.reviewReason ??
          'Calibragem inicial concluída — prescrição do profissional preservada para revisão.',
      }
    : buildPersonalizedWeeklyPlan({
        calibration,
        objective,
        language: state.settings.language,
        seed: state.access.userId,
      });

  const builtWorkout = buildWorkoutSessionForDate(nextWeeklyPlan, state.activeDate, objective);
  const nextWorkout: WorkoutSession =
    nextPhysicalReadiness === 'confirmed'
      ? builtWorkout
      : {
          ...builtWorkout,
          status: 'pendente',
          exercises: [],
          activeExerciseId: undefined,
          adaptationReason:
            'Aguardando confirmação de condições físicas no chat antes de liberar o treino.',
        };

  const hasProDiet = isProfessionalProtectedDietPlan(state.dietPlan);
  const nextDietPlan = hasProDiet
    ? {
        ...state.dietPlan,
        needsProfessionalReview: true,
        safetyBlocked:
          nextFoodReadiness !== 'confirmed' ? true : state.dietPlan.safetyBlocked,
        safetyConflictReason:
          nextFoodReadiness !== 'confirmed'
            ? 'Aguardando confirmação de restrições alimentares no chat antes de liberar a dieta.'
            : state.dietPlan.safetyConflictReason,
        reviewReason:
          state.dietPlan.reviewReason ??
          'Calibragem inicial concluída — dieta prescrita pelo profissional preservada para revisão.',
      }
    : nextFoodReadiness !== 'confirmed'
      ? {
          ...state.dietPlan,
          updatedAt: nowIso,
          dailyCalories,
          proteinGrams,
          carbsGrams,
          fatGrams,
          safetyBlocked: true,
          safetyConflictReason:
            'Aguardando confirmação de restrições alimentares no chat antes de liberar a dieta.',
          slots: [],
        }
      : buildPersonalizedDietPlan({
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
    safetyReadiness: stampReadinessConfirmation(
      prevReadiness,
      { physical: nextPhysicalReadiness, food: nextFoodReadiness },
      nowIso,
    ),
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
  options?: { omitFallbackMessage?: boolean },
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

  const trimmedCustom = customIntroMessage?.trim() ?? '';
  const shouldEmitIntro = trimmedCustom.length > 0 || !options?.omitFallbackMessage;
  const introMessage = shouldEmitIntro
    ? {
        id: generateDeterministicId('msg-pacto'),
        role: 'guto' as const,
        content: trimmedCustom || fallbackIntro,
        timestamp: nowIso,
      }
    : null;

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

  const nextMessages = introMessage
    ? state.messages.length > 0 && state.messages.some((m) => m.id.startsWith('msg-pacto'))
      ? state.messages
      : [introMessage, ...state.messages]
    : state.messages;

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
      signedAt: state.pacto.active ? state.pacto.signedAt : state.activeDate,
      statement: 'Presença real, verdade sem desculpas e constância no ritmo da vida real.',
      active: true,
    },
    messages: nextMessages,
  };

  // Regra canônica do produto: ao selar o Pacto, a Dupla nasce com reserva inicial de +100 XP (buffer),
  // estritamente idempotente via 'pacto:initial_reserve' (retries NUNCA concedem outros +100 XP),
  // e NÃO infla o mérito diário/semanal/mensal na Arena nem conta como streak fictício.
  if (!withPacto.xpEventKeys.includes('pacto:initial_reserve')) {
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
export type PercursoMaterialEventKind =
  | 'commitment_created'
  | 'commitment_rescheduled'
  | 'commitment_cancelled'
  | 'commitment_closed'
  | 'workout_adapted'
  | 'workout_session'
  | 'diet_updated'
  | 'profile_updated'
  | 'plan_updated'
  | 'readiness_confirmed'
  | 'mission_outcome'
  | 'weekly_progression';

export interface PercursoMaterialEvent {
  id: string;
  date: string; // YYYY-MM-DD
  timestamp: string;
  kind: PercursoMaterialEventKind;
  title: string;
  detail: string;
}

/**
 * FECHAMENTO (Contrato Floor Plan §07): a história material da Dupla,
 * projetada SOMENTE das fontes oficiais — propostas EXECUTADAS,
 * histórico de treinos, compromissos resolvidos e desfechos de missão.
 * O decisionLog (auditoria técnica, teto de 50/15) NÃO é esta história:
 * proposta pendente não aparece, e nada aqui é inventado a partir de
 * texto livre. Sem teto de itens: é a história, não um resumo.
 */
export function buildPercursoMaterialEvents(state: GutoState): PercursoMaterialEvent[] {
  const events: PercursoMaterialEvent[] = [];
  const coveredCommitments = new Set<string>();
  for (const proposal of state.proposals) {
    if (proposal.status !== 'approved' || !proposal.resolvedAt) continue;
    const base = {
      date: proposal.resolvedAt.slice(0, 10),
      timestamp: proposal.resolvedAt,
      title: proposal.title,
      detail: proposal.summary,
    };
    const commitmentId =
      typeof proposal.payload.commitmentId === 'string' ? proposal.payload.commitmentId : undefined;
    switch (proposal.type) {
      case 'adapt_today_workout':
        events.push({ id: `ev-${proposal.id}`, kind: 'workout_adapted', ...base });
        break;
      case 'reschedule_commitment':
        if (commitmentId) coveredCommitments.add(commitmentId);
        events.push({
          id: `ev-${proposal.id}`,
          kind: proposal.payload.cancel === true ? 'commitment_cancelled' : 'commitment_rescheduled',
          ...base,
        });
        break;
      case 'close_commitment':
        if (commitmentId) coveredCommitments.add(commitmentId);
        events.push({ id: `ev-${proposal.id}`, kind: 'commitment_closed', ...base });
        break;
      case 'schedule_commitment':
        events.push({ id: `ev-${proposal.id}`, kind: 'commitment_created', ...base });
        break;
      case 'update_official_diet':
        events.push({ id: `ev-${proposal.id}`, kind: 'diet_updated', ...base });
        break;
      case 'update_calibration_profile':
        events.push({ id: `ev-${proposal.id}`, kind: 'profile_updated', ...base });
        break;
      case 'update_weekly_plan':
        events.push({ id: `ev-${proposal.id}`, kind: 'plan_updated', ...base });
        break;
      case 'confirm_safety_readiness':
        events.push({ id: `ev-${proposal.id}`, kind: 'readiness_confirmed', ...base });
        break;
      default:
        break;
    }
  }
  for (const entry of state.workoutHistory) {
    if (entry.status !== 'concluido' && entry.status !== 'adaptado') continue;
    events.push({
      id: `ev-hist-${entry.id}`,
      date: entry.date,
      timestamp: entry.validatedAt ?? `${entry.date}T12:00:00.000Z`,
      kind: 'workout_session',
      title: entry.title,
      detail:
        entry.adapted && entry.adaptationSummary
          ? entry.adaptationSummary
          : `${entry.durationMin} min · ${entry.completedSets}/${entry.totalSets} séries`,
    });
  }
  // JRN-03: a missao so e suprimida quando a sessao daquela data REALMENTE
  // vira evento (concluido/adaptado). Arquivo 'em_andamento' nao rende
  // evento nem pode apagar o desfecho oficial da missao do Percurso.
  const historyDates = new Set(
    state.workoutHistory
      .filter((e) => e.status === 'concluido' || e.status === 'adaptado')
      .map((e) => e.date),
  );
  for (const commitment of state.commitments) {
    if (coveredCommitments.has(commitment.id)) continue;
    if (commitment.status !== 'concluido' && commitment.status !== 'cancelado') continue;
    events.push({
      id: `ev-cmt-${commitment.id}`,
      date: commitment.date,
      timestamp: `${commitment.date}T12:00:00.000Z`,
      kind: commitment.status === 'cancelado' ? 'commitment_cancelled' : 'commitment_closed',
      title: commitment.title,
      detail: '',
    });
  }
  for (const mission of state.dailyMissions ?? []) {
    if (mission.status === 'OPEN') continue;
    if (mission.type === 'WORKOUT' && historyDates.has(mission.operationalDay)) continue;
    events.push({
      id: `ev-mission-${mission.operationalDay}-${mission.type}`,
      date: mission.operationalDay,
      timestamp: mission.completedAt ?? `${mission.operationalDay}T12:00:00.000Z`,
      kind: 'mission_outcome',
      title: mission.type,
      detail: mission.outcome ?? mission.status,
    });
  }
  for (const report of state.weeklyCycleReports ?? []) {
    if (report.feedbackEntries === 0 && report.decisions.length === 0 && !report.outcome) continue;
    // v1.2: o acontecimento e a revisao do PROGRAMA (desfecho + mudancas
    // estruturais). Relatorios legados (sem outcome) seguem com a
    // leitura historica de cargas, sem reescrever o passado.
    if (report.outcome) {
      const changeLines = (report.changes ?? []).map((c) => c.detail);
      const outcomeLabel =
        report.outcome === 'EVOLVE'
          ? 'Programa evoluído'
          : report.outcome === 'ADAPT_REDUCE'
            ? 'Programa ajustado'
            : report.outcome === 'PROTECT'
              ? 'Programa protegido (dor)'
              : report.outcome === 'REFER'
                ? 'Encaminhado ao profissional'
                : 'Programa mantido';
      events.push({
        id: `ev-week-${report.weekStart}`,
        date: report.weekEnd,
        timestamp: report.closedAt,
        kind: 'weekly_progression',
        title: 'Fechamento da semana',
        detail:
          changeLines.length > 0
            ? `${outcomeLabel} — ${changeLines.join('; ')}`
            : `${outcomeLabel} — revisão da semana registrada.`,
      });
      continue;
    }
    const appliedLines = report.decisions
      .filter((d) => d.appliedVia === 'learned_load')
      .map((d) => `${d.exerciseName}: ${d.previousLoadKg}kg → ${d.nextLoadKg}kg`);
    events.push({
      id: `ev-week-${report.weekStart}`,
      date: report.weekEnd,
      timestamp: report.closedAt,
      kind: 'weekly_progression',
      title: 'Fechamento da semana',
      detail:
        appliedLines.length > 0
          ? `Evolução aplicada — ${appliedLines.join('; ')}`
          : 'Feedback da semana organizado; nenhuma progressão sustentada pelos dados.',
    });
  }
  events.sort((a, b) => b.date.localeCompare(a.date) || b.timestamp.localeCompare(a.timestamp));
  return events;
}

export interface CalibrationUpdateFields {
  age?: number;
  /** Disponibilidade de treino (contrato v1.2): frequência, dias e duração. */
  trainingDaysPerWeek?: number;
  availableWeekdays?: number[];
  sessionDurationMin?: number;
  weightKg?: number;
  heightCm?: number;
  limitations?: string;
  dietaryRestrictions?: string;
  eatsEverything?: boolean;
  interpretedFoodRestrictions?: FoodRestrictionItem[];
  confirmPhysicalReadiness?: boolean;
  confirmFoodReadiness?: boolean;
}

/**
 * FECHAMENTO (Contrato Floor Plan §03): aplica uma atualização de
 * calibragem/Fachada com a reavaliação oficial e encadeia os cards de
 * prontidão que a atualização exigir (limitações esvaziadas ou
 * eatsEverything) — a MESMA lógica sirva à porta direta de prontidão e
 * à confirmação do card de perfil (commitProposal), para os dois
 * caminhos nunca divergirem. eatsEverything só é aplicado quando a
 * prontidão alimentar já está confirmada; caso contrário ele alimenta
 * o card de prontidão, nunca uma liberação silenciosa.
 */
export function applyCalibrationUpdateWithReadinessCards(
  state: GutoState,
  fields: CalibrationUpdateFields,
): {
  nextState: GutoState;
  createdProposals: PendingProposal[];
  foodConfirmBlockedReason: string | null;
} {
  const rawLimitations = fields.limitations;
  const rawNaoComo = fields.dietaryRestrictions;
  const eatsEverything = fields.eatsEverything;
  const prevReadiness = resolveSafetyReadiness(state);
  const wantsPhysicalConfirmCard =
    fields.confirmPhysicalReadiness === true ||
    (rawLimitations !== undefined && rawLimitations.trim() === '' && prevReadiness.physical !== 'confirmed');
  const wantsFoodConfirmCard =
    fields.confirmFoodReadiness === true ||
    (eatsEverything === true && prevReadiness.food !== 'confirmed');

  let nextState = updateCalibrationProfileAndReevaluate(
    state,
    {
      age: fields.age,
      trainingDaysPerWeek: fields.trainingDaysPerWeek,
      availableWeekdays: fields.availableWeekdays,
      sessionDurationMin: fields.sessionDurationMin,
      weightKg: fields.weightKg,
      heightCm: fields.heightCm,
      limitations: rawLimitations,
      dietaryRestrictions: rawNaoComo,
      eatsEverything: prevReadiness.food === 'confirmed' ? eatsEverything : undefined,
      interpretedFoodRestrictions: fields.interpretedFoodRestrictions,
    },
    'chat',
  );

  const createdProposals: PendingProposal[] = [];
  const nowIso = new Date().toISOString();
  const lang = nextState.settings.language;
  if (wantsPhysicalConfirmCard && resolveSafetyReadiness(nextState).physical !== 'confirmed') {
    const trimmedLim = rawLimitations?.trim() ?? '';
    const prop: PendingProposal = {
      id: generateDeterministicId('prop-ready-phys'),
      type: 'confirm_safety_readiness',
      title:
        lang === 'it-IT'
          ? 'Conferma prontezza fisica'
          : lang === 'en-US'
            ? 'Confirm physical readiness'
            : 'Confirmar prontidão física',
      summary: trimmedLim
        ? lang === 'it-IT'
          ? `Confermare la limitazione fisica segnalata: ${trimmedLim}`
          : lang === 'en-US'
            ? `Confirm reported physical limitation: ${trimmedLim}`
            : `Confirmar limitação física registrada: ${trimmedLim}`
        : lang === 'it-IT'
          ? 'Confermare che non ci sono dolori o limitazioni fisiche per sbloccare l’allenamento.'
          : lang === 'en-US'
            ? 'Confirm there is no pain or physical limitation to unlock your workout.'
            : 'Confirmar que não há dores ou limitações físicas para liberar o treino.',
      impactDetail:
        lang === 'it-IT'
          ? 'Confermando, la tua prontezza fisica viene convalidata e l’allenamento controllato rispetto a eventuali limitazioni.'
          : lang === 'en-US'
            ? 'By approving, your physical readiness is confirmed and your workout is validated against any limitations.'
            : 'Ao aprovar, sua prontidão física é confirmada e a sessão de treino é validada contra eventuais limitações.',
      payload: {
        domain: 'physical',
        declarationKind: trimmedLim ? 'restrictions_declared' : 'no_restrictions',
        ...(rawLimitations !== undefined ? { limitations: trimmedLim } : {}),
      },
      status: 'pending',
      createdAt: nowIso,
    };
    createdProposals.push(prop);
    nextState = {
      ...nextState,
      proposals: [
        prop,
        ...nextState.proposals.filter((p) => !(p.type === 'confirm_safety_readiness' && p.status === 'pending' && p.payload.domain === 'physical')),
      ],
    };
  }
  let foodConfirmBlockedReason: string | null = null;
  if (wantsFoodConfirmCard && resolveSafetyReadiness(nextState).food !== 'confirmed') {
    const pendingBlock = hasMaterialPendingFoodSafetyBlock(nextState);
    const activeFoodList = (nextState.foodRestrictions ?? []).filter((r) => r.status !== 'retracted');
    const contradictsNoRestrictions = eatsEverything === true && activeFoodList.length > 0;
    if (pendingBlock.blocked) {
      foodConfirmBlockedReason = `Pendência alimentar em aberto (${pendingBlock.pendingItems.map((p) => p.rawText).join(', ')}) impede liberação genérica da dieta.`;
    } else if (contradictsNoRestrictions) {
      foodConfirmBlockedReason = 'Já existem restrições/alergias alimentares registradas — confirmação genérica de ausência de restrições bloqueada.';
    } else {
      const newFoodPropId = generateDeterministicId('prop-ready-food');
      const prop: PendingProposal = {
        id: newFoodPropId,
        type: 'confirm_safety_readiness',
        title:
          lang === 'it-IT'
            ? 'Conferma prontezza alimentare'
            : lang === 'en-US'
              ? 'Confirm nutrition readiness'
              : 'Confirmar prontidão alimentar',
        summary: eatsEverything === true
          ? lang === 'it-IT'
            ? 'Confermare assenza di allergie o restrizioni alimentari per sbloccare il piano.'
            : lang === 'en-US'
              ? 'Confirm no food allergies or restrictions to unlock your nutrition plan.'
              : 'Confirmar ausência de alergias ou restrições alimentares para liberar a dieta.'
          : lang === 'it-IT'
            ? 'Confermare le condizioni alimentari dichiarate per sbloccare un piano sicuro.'
            : lang === 'en-US'
              ? 'Confirm declared dietary conditions to unlock a safe nutrition plan.'
              : 'Confirmar condições alimentares declaradas para liberar a dieta segura.',
        impactDetail:
          lang === 'it-IT'
            ? 'Confermando, la tua prontezza alimentare viene convalidata nel rispetto di tutte le restrizioni attive.'
            : lang === 'en-US'
              ? 'By approving, your nutrition readiness is confirmed while respecting all active restrictions.'
              : 'Ao aprovar, sua prontidão alimentar é confirmada e a dieta é liberada respeitando restrições ativas.',
        payload: {
          domain: 'food',
          declarationKind: eatsEverything === true ? 'no_restrictions' : 'restrictions_declared',
          ...(eatsEverything !== undefined ? { eatsEverything } : {}),
          ...(rawNaoComo !== undefined ? { naoComoText: rawNaoComo.trim() } : {}),
        },
        basedOnRestrictionIds: activeFoodList.map((r) => r.id),
        status: 'pending',
        createdAt: nowIso,
      };
      createdProposals.push(prop);
      nextState = {
        ...nextState,
        proposals: [
          prop,
          ...nextState.proposals.map((p) =>
            p.type === 'confirm_safety_readiness' && p.status === 'pending' && p.payload.domain === 'food'
              ? { ...p, status: 'rejected' as const, resolvedAt: nowIso, invalidationReason: 'Substituída por nova proposta de prontidão alimentar.', supersededByProposalId: newFoodPropId }
              : p,
          ),
        ],
      };
    }
  }
  return { nextState, createdProposals, foodConfirmBlockedReason };
}

export function updateCalibrationProfileAndReevaluate(
  state: GutoState,
  patch: Partial<BodyCalibration> & {
    objective?: FitnessObjective;
    userName?: string;
    interpretedFoodRestrictions?: FoodRestrictionItem[];
    /**
     * Confirma explicitamente prontidão física (sem dores/limitações ou limitações declaradas).
     */
    confirmPhysicalReadiness?: boolean;
    /**
     * Confirma explicitamente prontidão alimentar (sem restrições ou restrições declaradas).
     */
    confirmFoodReadiness?: boolean;
    /**
     * Only when explicitly authorized (e.g. via explicit user retraction with reason or `resolve_food_restriction`),
     * previously confirmed health restrictions (allergies/intolerances) may be retracted.
     */
    allowRetractConfirmed?: boolean;
    retractionReason?: string;
  },
  source: 'calibration' | 'chat' | 'settings' | 'studio' = 'settings',
): GutoState {
  const nowIso = new Date().toISOString();
  const prevCal = state.activation.calibration;
  const {
    interpretedFoodRestrictions,
    confirmPhysicalReadiness,
    confirmFoodReadiness,
    allowRetractConfirmed,
    retractionReason,
    ...calPatch
  } = patch;
  const foodFieldTouched =
    patch.dietaryRestrictions !== undefined ||
    patch.eatsEverything !== undefined ||
    interpretedFoodRestrictions !== undefined;

  const existingRestrictions = state.foodRestrictions ?? [];
  const existingProtectedHealth = existingRestrictions.filter(
    (r) =>
      r.status !== 'retracted' &&
      (r.classification === 'allergy' ||
        r.classification === 'intolerance' ||
        r.protectiveSafetyHold),
  );

  const requestedEatsEverything =
    patch.dietaryRestrictions !== undefined
      ? patch.dietaryRestrictions.trim().length === 0 && patch.eatsEverything !== false
      : patch.eatsEverything ?? prevCal.eatsEverything;

  let nextFoodRestrictions: FoodRestrictionItem[];
  if (!foodFieldTouched) {
    // FIN-4 (vistoria longitudinal): a confirmação de prontidão alimentar
    // com restrições conhecidas retornava por este ramo SEM passar pela
    // reconciliação — duplicados pré-existentes e divergências entre a
    // lista armazenada e o texto declarado sobreviviam à confirmação que
    // deveria saneá-los. Confirmar prontidão agora canonicaliza a lista
    // pela mesma reconciliação (histórico preservado: duplicado vira
    // retraído com nota, nada é apagado).
    nextFoodRestrictions = confirmFoodReadiness
      ? mergeStructuredFoodRestrictions(existingRestrictions, [], nowIso)
      : existingRestrictions;
  } else if (requestedEatsEverything) {
    if (allowRetractConfirmed || existingProtectedHealth.length === 0) {
      nextFoodRestrictions = existingRestrictions.map((r) => ({
        ...r,
        status: 'retracted' as const,
        retractedAt: nowIso,
        retractionReason: retractionReason ?? r.retractionReason,
      }));
    } else {
      // Fail-closed: NEVER silently erase confirmed allergies/intolerances via a generic eatsEverything flag!
      // Keep them under protectiveSafetyHold + pending_clarification until explicitly retracted with justification.
      nextFoodRestrictions = existingRestrictions.map((r) => {
        if (
          r.status !== 'retracted' &&
          (r.classification === 'allergy' ||
            r.classification === 'intolerance' ||
            r.protectiveSafetyHold)
        ) {
          return {
            ...r,
            status: 'pending_clarification' as const,
            protectiveSafetyHold: true,
            contradictionNote:
              'Tentativa de marcar "como de tudo" conflita com restrição de saúde previamente registrada — mantida sob proteção preventiva até retratação explícita.',
            updatedAt: nowIso,
          };
        }
        return { ...r, status: 'retracted' as const, retractedAt: nowIso };
      });
    }
  } else {
    const parsedIncoming =
      interpretedFoodRestrictions !== undefined
        ? interpretedFoodRestrictions
        : parseNaoComoRestrictions(patch.dietaryRestrictions ?? prevCal.dietaryRestrictions, source, nowIso);

    if (allowRetractConfirmed) {
      nextFoodRestrictions = parsedIncoming;
    } else {
      // FIN-4: a base da reconciliação é a lista TODA, não só o subconjunto
      // de saúde. Antes, mergear sobre existingProtectedHealth preservava
      // alergias, mas APAGAVA em silêncio toda restrição confirmada que não
      // fosse alergia/intolerância (exclusões e preferências confirmadas
      // sumiam na primeira atualização alimentar que não as repetisse).
      // A reconciliação já protege o que é válido (confirmado não rebaixa,
      // alergia não perde severidade) e remoção tem caminho próprio
      // (resolve_food_restriction / retratação explícita) — omissão em
      // texto novo não é retratação.
      const merged = mergeStructuredFoodRestrictions(existingRestrictions, parsedIncoming, nowIso);
      nextFoodRestrictions = merged;
    }
  }

  const hasActiveRestrictions = nextFoodRestrictions.some(
    (r) => r.status === 'confirmed' || (r.status === 'pending_clarification' && r.protectiveSafetyHold),
  );

  const nextCal: BodyCalibration = {
    ...prevCal,
    ...calPatch,
    eatsEverything: requestedEatsEverything && !hasActiveRestrictions,
    dietaryRestrictions:
      patch.dietaryRestrictions !== undefined
        ? patch.dietaryRestrictions
        : prevCal.dietaryRestrictions,
  };
  const nextObjective = patch.objective ?? state.settings.objective;
  const nextUserName = patch.userName?.trim() || state.settings.userName;
  const nextTz = inferTimeZoneFromLocation(
    nextCal.country,
    nextCal.city,
    state.settings.language,
  );

  let nextFacts = Array.isArray(state.operationalFacts)
    ? state.operationalFacts.map((f) => {
        if (
          foodFieldTouched &&
          (f.factType === 'FOOD_CONSTRAINT' || f.factType === 'FOOD_EXCLUSION') &&
          !f.supersededAt
        ) {
          return { ...f, supersededAt: nowIso, validTo: state.activeDate };
        }
        return f;
      })
    : [];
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
  if ((nextCal.trainingLocation ?? '').trim() || nextCal.city?.trim() || nextCal.country?.trim()) {
    syncFact(
      'LOCATION',
      'profile_location',
      [nextCal.trainingLocation, nextCal.city, nextCal.country].filter(Boolean).join(' · '),
      {
        trainingLocation: nextCal.trainingLocation ?? '',
        city: nextCal.city,
        country: nextCal.country,
      },
    );
  }
  if ((nextCal.limitations ?? '').trim()) {
    syncFact(
      'PHYSICAL_CONSTRAINT',
      'calibration_physical_limitation',
      (nextCal.limitations ?? '').trim(),
      {
        limitation: (nextCal.limitations ?? '').trim(),
      },
    );
  }
  for (const fr of nextFoodRestrictions) {
    if (fr.status === 'confirmed' || (fr.status === 'pending_clarification' && fr.protectiveSafetyHold)) {
      syncFact(
        fr.classification === 'allergy' || fr.classification === 'intolerance' || fr.protectiveSafetyHold
          ? 'FOOD_CONSTRAINT'
          : 'FOOD_EXCLUSION',
        `food:${fr.normalizedTarget}`,
        `${fr.normalizedTarget} (${fr.classification}${fr.clinicalUncertainty === 'reported_severe_reaction_unconfirmed' ? ' · proteção preventiva' : ''})`,
        {
          target: fr.normalizedTarget,
          allergenCategory: fr.allergenCategory,
          classification: fr.classification,
          clinicalUncertainty: fr.clinicalUncertainty,
          protectiveSafetyHold: fr.protectiveSafetyHold,
          rawText: fr.rawText,
        },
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

  const isProWorkout = isProfessionalProtectedWeeklyPlan(state.weeklyPlan);
  const isProDiet = isProfessionalProtectedDietPlan(state.dietPlan);
  // MOTOR ÚNICO também na atualização: peso/altura/idade/objetivo/nível mudaram
  // ⇒ metas recalculadas pelo mesmo envelope V2 (dieta profissional prescrita
  // preserva as metas do profissional — ele é o autor do orçamento).
  const targetsAffected =
    nextObjective !== state.settings.objective ||
    nextCal.weightKg !== prevCal.weightKg ||
    nextCal.heightCm !== prevCal.heightCm ||
    nextCal.age !== prevCal.age ||
    nextCal.fitnessLevel !== prevCal.fitnessLevel;
  const nextTargets =
    targetsAffected && !isProDiet
      ? computeOfficialSettingsTargets({
          calibration: nextCal,
          objective: nextObjective,
          weeklyFrequency: weeklyFrequencyFromPlan(state.weeklyPlan),
        })
      : null;
  const effectiveSettings = nextTargets ? { ...state.settings, ...nextTargets } : state.settings;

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
            nextCal.limitations !== prevCal.limitations ||
            // DOT-04: mudar o ambiente declarado (ex.: passar a treinar em
            // casa sem equipamentos) regenera o plano do GUTO — o plano
            // antigo não pode continuar prescrevendo o que não existe mais.
            nextCal.trainingLocation !== prevCal.trainingLocation)
        ? buildPersonalizedWeeklyPlan({
            calibration: nextCal,
            objective: nextObjective,
            language: state.settings.language,
            seed: state.access.userId,
          })
        : state.weeklyPlan;

  const activeExclusionTokens = nextFoodRestrictions
    .filter((r) => r.status === 'confirmed' || (r.status === 'pending_clarification' && r.protectiveSafetyHold))
    .flatMap((r) => [
      r.normalizedTarget,
      ...(r.allergenCategory &&
      r.allergenCategory !== 'specific_food' &&
      r.allergenCategory !== 'unknown' &&
      r.allergenCategory !== 'ethical'
        ? [r.allergenCategory]
        : []),
    ]);

  const dietValidation =
    activeExclusionTokens.length > 0
      ? validateDietPlanAgainstRestrictions(state.dietPlan.slots, activeExclusionTokens)
      : { valid: true, violations: [] };
  const currentDietViolatesNewRestrictions = !dietValidation.valid;
  const safetyConflictText = currentDietViolatesNewRestrictions
    ? `Conflito de segurança alimentar detectado na dieta ativa: ${dietValidation.violations
        .map((v) => `${v.foodName} (${v.slotLabel})`)
        .join(', ')}. Orientação insegura bloqueada até revisão.`
    : undefined;

  const hasPendingFoodBlock = nextFoodRestrictions.some((r) => r.status === 'pending_clarification');

  const prevReadiness = resolveSafetyReadiness(state);
  // Relatar uma limitação física ou preferência alimentar (ex: "prefiro não comer tilápia")
  // NUNCA auto-confirma prontidão: apenas o aceite explícito (`confirmPhysicalReadiness` / `confirmFoodReadiness`) confirma.
  const nextPhysicalReadiness: DomainReadinessStatus =
    confirmPhysicalReadiness === true ? 'confirmed' : prevReadiness.physical;
  const nextFoodReadiness: DomainReadinessStatus =
    confirmFoodReadiness === true && !hasPendingFoodBlock ? 'confirmed' : prevReadiness.food;

  const builtTodayWorkout = buildWorkoutSessionForDate(nextWeeklyPlan, state.activeDate, nextObjective, {
    noEquipment: hasNoEquipmentDeclaration(nextCal.trainingLocation),
    availability: deriveEquipmentAvailability(nextCal.trainingLocation),
    language: state.settings.language,
  });
  const nextWorkout: WorkoutSession =
    nextPhysicalReadiness !== 'confirmed'
      ? {
          ...state.workout,
          status: 'pendente',
          exercises: [],
          activeExerciseId: undefined,
          adaptationReason:
            'Aguardando confirmação de condições físicas no chat antes de liberar o treino.',
        }
      : state.workout.status === 'concluido'
        ? state.workout
        : state.workout.exercises.length === 0 ||
            nextWeeklyPlan !== state.weeklyPlan
          ? builtTodayWorkout
          : state.workout;

  const nextDietPlan =
    nextFoodReadiness !== 'confirmed'
      ? isProDiet
        ? {
            ...state.dietPlan,
            needsProfessionalReview: true,
            safetyBlocked: true,
            safetyConflictReason:
              safetyConflictText ??
              state.dietPlan.safetyConflictReason ??
              'Aguardando confirmação de restrições alimentares no chat antes de liberar a dieta.',
          }
        : {
            ...state.dietPlan,
            updatedAt: nowIso,
            safetyBlocked: true,
            safetyConflictReason:
              safetyConflictText ??
              'Aguardando confirmação de restrições alimentares no chat antes de liberar a dieta.',
            slots: [],
          }
      : (materialChange || currentDietViolatesNewRestrictions) && isProDiet
        ? {
            ...state.dietPlan,
            needsProfessionalReview: true,
            safetyBlocked:
              currentDietViolatesNewRestrictions ||
              (prevReadiness.food === 'confirmed' && Boolean(state.dietPlan.safetyBlocked)),
            safetyConflictReason: currentDietViolatesNewRestrictions
              ? safetyConflictText
              : prevReadiness.food === 'confirmed'
                ? state.dietPlan.safetyConflictReason
                : undefined,
            reviewReason: currentDietViolatesNewRestrictions
              ? 'Nova restrição alimentar conflita com item da dieta prescrita — plano profissional preservado e marcado para revisão urgente de segurança.'
              : 'Perfil/restrições alimentares atualizados — revisar prescrição nutricional.',
          }
        : !isProDiet &&
            !hasPendingFoodBlock &&
            (currentDietViolatesNewRestrictions ||
              state.dietPlan.slots.length === 0 ||
              prevReadiness.food !== 'confirmed')
          ? buildPersonalizedDietPlan({
              calibration: nextCal,
              settings: effectiveSettings,
              confirmedExclusions: activeExclusionTokens,
            })
          : currentDietViolatesNewRestrictions
            ? {
                ...state.dietPlan,
                safetyBlocked: true,
                safetyConflictReason: safetyConflictText,
              }
            : prevReadiness.food !== 'confirmed' && isProDiet && !currentDietViolatesNewRestrictions
              ? {
                  ...state.dietPlan,
                  safetyBlocked: false,
                  safetyConflictReason: undefined,
                }
              : state.dietPlan;

  let nextProposals = state.proposals;
  if (foodFieldTouched && !confirmFoodReadiness && (hasActiveRestrictions || hasPendingFoodBlock)) {
    nextProposals = invalidateContradictedSafetyProposals(
      nextProposals,
      'food',
      'Restrição/alergia alimentar declarada ou pendente contradiz proposta alimentar anterior.',
      nowIso,
    );
  }
  if (patch.limitations !== undefined && patch.limitations.trim().length > 0 && !confirmPhysicalReadiness) {
    nextProposals = invalidateContradictedSafetyProposals(
      nextProposals,
      'physical',
      'Limitação física declarada contradiz proposta anterior de ausência de limitações.',
      nowIso,
    );
  }

  const protectionIdentity = (items: FoodRestrictionItem[] | undefined) => JSON.stringify(
    (items ?? []).filter((item) => item.status !== 'retracted').map((item) =>
      JSON.stringify([item.normalizedTarget, item.allergenCategory, item.classification, item.status, Boolean(item.protectiveSafetyHold)]))
      .sort(),
  );
  const protectionChanged = protectionIdentity(state.foodRestrictions) !== protectionIdentity(nextFoodRestrictions);
  const nextFoodSafetyVersion =
    foodFieldTouched && (!confirmFoodReadiness || protectionChanged)
      ? (state.foodSafetyVersion ?? 0) + 1
      : (state.foodSafetyVersion ?? 0);
  const nextPhysicalSafetyVersion =
    patch.limitations !== undefined && patch.limitations.trim() !== (prevCal.limitations ?? '').trim()
      ? (state.physicalSafetyVersion ?? 0) + 1
      : (state.physicalSafetyVersion ?? 0);
  const versionedDietPlan = {
    ...nextDietPlan,
    validatedAgainstFoodVersion: nextFoodSafetyVersion,
  };

  let nextState: GutoState = {
    ...state,
    timezone: nextTz,
    foodSafetyVersion: nextFoodSafetyVersion,
    physicalSafetyVersion: nextPhysicalSafetyVersion,
    safetyReadiness: stampReadinessConfirmation(
      state.safetyReadiness,
      { physical: nextPhysicalReadiness, food: nextFoodReadiness },
      nowIso,
    ),
    settings: {
      ...state.settings,
      ...(nextTargets ?? {}),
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
    proposals: nextProposals,
    weeklyPlan: nextWeeklyPlan,
    workout: nextWorkout,
    dietPlan: versionedDietPlan,
  };

  if (currentDietViolatesNewRestrictions && isProDiet) {
    nextState = appendPrescriptionHistory(nextState, {
      domain: 'diet',
      changeKind: 'safety_review_hold',
      actorRole: 'guto',
      actorName: 'GUTO',
      reason: safetyConflictText,
      previousModality: state.dietPlan.modality,
      previousPrescribedBy: state.dietPlan.prescribedBy,
      previousAuthorName: state.dietPlan.authorName,
      previousSourceLabel: state.dietPlan.sourceLabel,
      nextModality: nextDietPlan.modality,
      nextPrescribedBy: nextDietPlan.prescribedBy,
      nextAuthorName: nextDietPlan.authorName,
      nextSourceLabel: nextDietPlan.sourceLabel,
    });
  }

  return appendDecisionAudit(nextState, {
    toolName: 'update_calibration_profile',
    humanLabel: 'Perfil operacional atualizado',
    summary: `Perfil sincronizado (${source}): ${nextFoodRestrictions.length} restrição(ões) estruturada(s), objetivo ${nextObjective}.`,
    ok: true,
    timestamp: nowIso,
    xpAwarded: 0,
  });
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
// A legacy snapshot has no proven safety version. Never infer it from a pending card.
function normalizeSafetyVersion(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : undefined;
}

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
            : '',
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
    safetyReadiness:
      candidate.safetyReadiness &&
      typeof candidate.safetyReadiness === 'object' &&
      ((candidate.safetyReadiness as Record<string, unknown>).physical === 'pending_confirmation' ||
        (candidate.safetyReadiness as Record<string, unknown>).physical === 'confirmed') &&
      ((candidate.safetyReadiness as Record<string, unknown>).food === 'pending_confirmation' ||
        (candidate.safetyReadiness as Record<string, unknown>).food === 'confirmed')
        ? (candidate.safetyReadiness as SafetyReadinessState)
        : undefined,
    foodSafetyVersion: normalizeSafetyVersion(candidate.foodSafetyVersion),
    physicalSafetyVersion: normalizeSafetyVersion(candidate.physicalSafetyVersion),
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
    weeklyCycleReports: Array.isArray(candidate.weeklyCycleReports)
      ? (candidate.weeklyCycleReports as GutoState['weeklyCycleReports'])
      : undefined,
    coachAlerts: rawCoachAlerts,
    dietPlan:
      rawDietPlan && Array.isArray(rawDietPlan.slots)
        ? rawDietPlan
        : defaults.dietPlan,
    foodRestrictions: Array.isArray(candidate.foodRestrictions)
      ? sanitizeNonFoodPendingRestrictions(
          candidate.foodRestrictions as FoodRestrictionItem[],
        ).items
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
    prescriptionHistory: Array.isArray(candidate.prescriptionHistory)
      ? (candidate.prescriptionHistory as GutoState['prescriptionHistory'])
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
    appliedCommandKeys: Array.isArray(candidate.appliedCommandKeys)
      ? (candidate.appliedCommandKeys as unknown[])
          .filter((k): k is string => typeof k === 'string' && k.trim().length > 0)
          .slice(-300)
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
 * Autoridade única no servidor para estado e verdade oficial da Dupla:
 * 1) Concorrência otimista por `revision`: rejeita escrita obsoleta com conflito (HTTP 409).
 * 2) NUNCA usa o snapshot do cliente como base indiscriminada (`{ ...clientState }`).
 *    Quando já existe estado no servidor, a reconciliação parte ESTRITAMENTE de `serverState`,
 *    aceitando apenas preferências cosméticas de interface (tema, voz, idioma, janela/ambiente)
 *    e preservando integralmente todos os domínios autoritativos da Dupla (XP, missões, treinos,
 *    dieta, restrições alimentares, compromissos, memórias, mapa cognitivo, proatividade, pacto,
 *    acesso, alertas de coach e histórico). Mutações reais de domínio DEVEM passar por comandos
 *    explicitos validados no servidor (`POST /api/state` ou rotas de domínio dedicadas).
 */
export function reconcileClientStateWithServer(
  serverState: GutoState | null,
  clientState: GutoState,
): ServerStateReconciliationResult {
  if (!serverState) {
    // Primeira gravação da Dupla no servidor: NUNCA aceita estado oficial construído pelo navegador!
    // Constrói a verdade inicial estritamente a partir de `createCleanOnboardingState` no servidor,
    // preservando apenas preferências seguras de interface (tema, voz, idioma, janela/ambiente).
    const cleanSeed = createCleanOnboardingState({
      dateIso: clientState.activeDate,
      userId: clientState.access.userId,
      language: clientState.settings.language,
    });

    const firstWriteTamperingReasons: string[] = [];
    if (
      clientState.xpTotal > 0 ||
      (clientState.xpEventKeys?.length ?? 0) > 0 ||
      Object.keys(clientState.xpByDate ?? {}).length > 0
    ) {
      firstWriteTamperingReasons.push(
        `XP inicial enviado pelo cliente (${clientState.xpTotal}) rejeitado na criação da Dupla`,
      );
    }
    if (
      (clientState.validatedWorkoutDates?.length ?? 0) > 0 ||
      (clientState.workoutHistory?.length ?? 0) > 0
    ) {
      firstWriteTamperingReasons.push(
        'treinos validados/histórico enviados pelo cliente na primeira gravação rejeitados',
      );
    }
    if (clientState.pacto?.active || clientState.activation?.completed) {
      firstWriteTamperingReasons.push(
        'ativação/Pacto pré-assinado pelo cliente na primeira gravação rejeitado',
      );
    }
    if (
      (Boolean(clientState.access?.tenantId) &&
        clientState.access.tenantId !== cleanSeed.access.tenantId) ||
      (clientState.access?.linkedProfessionals?.length ?? 0) > 0
    ) {
      firstWriteTamperingReasons.push(
        'vínculo institucional/profissional forjado na primeira gravação rejeitado',
      );
    }
    if ((clientState.dailyMissions?.length ?? 0) > 0) {
      firstWriteTamperingReasons.push(
        'missões oficiais injetadas pelo cliente na primeira gravação rejeitadas',
      );
    }
    if (
      (clientState.meals?.length ?? 0) > 0 ||
      Object.keys(clientState.waterByDate ?? {}).length > 0
    ) {
      firstWriteTamperingReasons.push(
        'registros de refeições/hidratação injetados na primeira gravação rejeitados',
      );
    }
    if (
      isProfessionalProtectedWeeklyPlan(clientState.weeklyPlan) ||
      isProfessionalProtectedDietPlan(clientState.dietPlan)
    ) {
      firstWriteTamperingReasons.push(
        'prescrição profissional forjada pelo cliente na primeira gravação rejeitada',
      );
    }

    const authoritativeFirstState: GutoState = {
      ...cleanSeed,
      revision: 1,
      settings: {
        ...cleanSeed.settings,
        theme: clientState.settings.theme,
        voiceEnabled: clientState.settings.voiceEnabled,
        language: clientState.settings.language,
        preferredWorkoutWindow: clientState.settings.preferredWorkoutWindow,
        gymEnvironment: clientState.settings.gymEnvironment || cleanSeed.settings.gymEnvironment,
      },
    };

    const tamperingRejected = firstWriteTamperingReasons.length > 0;
    return {
      ok: true,
      tamperingRejected,
      reason: tamperingRejected ? `${firstWriteTamperingReasons.join('; ')}.` : undefined,
      authoritativeState: authoritativeFirstState,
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

  // Detecção explícita de tentativa de adulteração de domínios pertencentes ao servidor
  const tamperingReasons: string[] = [];
  if (clientState.xpTotal > serverState.xpTotal) {
    tamperingReasons.push(
      `XP do cliente (${clientState.xpTotal}) ignorado; servidor manteve ${serverState.xpTotal} XP autoritativos`,
    );
  }
  const serverFoodCount = serverState.foodRestrictions?.length ?? 0;
  const clientFoodCount = clientState.foodRestrictions?.length ?? 0;
  if (serverFoodCount > clientFoodCount) {
    tamperingReasons.push('tentativa de apagar restrições alimentares oficiais bloqueada');
  }
  const serverProactiveCount = serverState.proactivePlannedActions?.length ?? 0;
  const clientProactiveCount = clientState.proactivePlannedActions?.length ?? 0;
  if (serverProactiveCount > clientProactiveCount) {
    tamperingReasons.push('tentativa de apagar ações proativas planejadas bloqueada');
  }
  if (
    clientState.access.tenantId !== serverState.access.tenantId ||
    clientState.access.tenantName !== serverState.access.tenantName ||
    clientState.access.userId !== serverState.access.userId ||
    JSON.stringify(clientState.access.linkedProfessionals) !==
      JSON.stringify(serverState.access.linkedProfessionals)
  ) {
    tamperingReasons.push('tentativa de alterar vínculo/plano de acesso pelo cliente bloqueada');
  }
  if (
    JSON.stringify(clientState.dietPlan.slots) !== JSON.stringify(serverState.dietPlan.slots) ||
    clientState.dietPlan.modality !== serverState.dietPlan.modality
  ) {
    tamperingReasons.push('alteração direta da dieta oficial via snapshot bloqueada');
  }
  if (
    JSON.stringify(clientState.weeklyPlan.days) !== JSON.stringify(serverState.weeklyPlan.days) ||
    clientState.weeklyPlan.modality !== serverState.weeklyPlan.modality
  ) {
    tamperingReasons.push('alteração direta do plano semanal via snapshot bloqueada');
  }
  if (
    (clientState.dailyMissions?.length ?? 0) !== (serverState.dailyMissions?.length ?? 0) ||
    JSON.stringify(clientState.dailyMissions ?? []) !== JSON.stringify(serverState.dailyMissions ?? [])
  ) {
    tamperingReasons.push('alteração direta de missões oficiais via snapshot bloqueada');
  }
  if (
    (clientState.validatedWorkoutDates?.length ?? 0) > (serverState.validatedWorkoutDates?.length ?? 0)
  ) {
    tamperingReasons.push('injeção direta de treinos validados via snapshot bloqueada');
  }
  if (
    clientState.duoName !== serverState.duoName ||
    clientState.pacto.statement !== serverState.pacto.statement ||
    clientState.pacto.active !== serverState.pacto.active
  ) {
    tamperingReasons.push('alteração direta de identidade/pacto da Dupla via snapshot bloqueada');
  }

  // Parte ESTRITAMENTE do estado oficial do servidor; mescla somente preferências de UI seguras.
  const authoritative: GutoState = {
    ...serverState,
    revision: serverState.revision + 1,
    settings: {
      ...serverState.settings,
      theme: clientState.settings.theme,
      voiceEnabled: clientState.settings.voiceEnabled,
      language: clientState.settings.language,
      preferredWorkoutWindow: clientState.settings.preferredWorkoutWindow,
      gymEnvironment: clientState.settings.gymEnvironment,
    },
  };

  const tamperingRejected = tamperingReasons.length > 0;

  return {
    ok: true,
    tamperingRejected,
    reason: tamperingRejected ? `${tamperingReasons.join('; ')}.` : undefined,
    authoritativeState: authoritative,
  };
}
