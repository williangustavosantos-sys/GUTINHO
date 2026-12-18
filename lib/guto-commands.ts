import type { OfficialReadView } from './guto-turn-intents';
import { createHash } from 'node:crypto';
import { actionFieldKey, captureOfficialActionChanges, officialActionRows, sameActionValue } from './guto-action-readback';
import {
  adaptWorkoutForMinutes,
  appendDecisionAudit,
  applyInitialCalibration,
  authorizeMissionCompletion,
  authorizePrescriptionChange,
  cancelOrRescheduleCommitmentWithCascade,
  closeCommitmentWithEffects,
  deriveSessionFeedbackEntries,
  registerSessionPainSafety,
  commitProposal,
  completeOfficialDailyMission,
  evaluateDietPlanSafetyStatus,
  evaluatePhysicalReadinessStatus,
  projectOfficialWorkoutStatus,
  finalizeWorkoutSession,
  generateDeterministicId,
  getActiveMemories,
  rejectProposal,
  sortCommitmentsChronologically,
  swapWorkoutExercise,
  updateCalibrationProfileAndReevaluate,
} from './guto-engine';
import { buildWorkoutSessionForDate, deriveEquipmentAvailability, enforceEquipmentAvailability, equipmentAllowedForAvailability } from './guto-plans';
import {
  getCatalogById,
  isOfficialExercisePrescribable,
  resolveCatalogMediaForSessionExercise,
} from './guto-exercise-catalog';
import { normalizeText } from './guto-training-kb';
import { detectClaimedMutationDomains, hasUnexecutedMutationClaim, replyClaimsCardPresented, type MutationClaimDomain } from './guto-declaration-semantics';
import { interpretFoodDeclarationsSemantically } from './guto-food-safety';
import {
  getProposalConfirmationLine,
  getProposalRejectionLine,
} from './guto-i18n';
import {
  collectAllConfirmedFoodExclusions,
  getActiveOperationalFacts,
  getPendingFoodClarifications,
  resolveFoodRestrictionClarificationDetailed,
} from './guto-memory';
import {
  IdempotencyConflictError,
  RevisionConflictError,
  serverFileGutoRepository,
  type GutoRepository,
  type IdempotencyStoredResult,
  type SaveRevisionOptions,
} from './guto-storage';
import {
  isRealIsoCalendarDate,
  validateOperationalDate,
} from './guto-time-and-bond';
import type {
  AppLanguage,
  BodyCalibration,
  Commitment,
  DailyMissionOutcome,
  DailyMissionType,
  DuplaMessage,
  ExecutedToolAudit,
  FitnessObjective,
  GoalSettings,
  GutoState,
  MealEntry,
  MemoryEntry,
  OfficialActionOutcomeKind,
  OfficialActionFieldChange,
  OfficialTurnActionReceipt,
  OnboardingStep,
  PendingProposal,
  TurnOfficialOutcome,
  VerifiedWorkoutSwapReceipt,
  WorkoutSession,
} from './guto-types';

export class CommandValidationError extends Error {
  readonly status: 400 | 422;

  constructor(message: string, status: 400 | 422 = 400) {
    super(message);
    this.name = 'CommandValidationError';
    this.status = status;
  }
}

export type DuoDomainCommand =
  | { type: 'confirm_proposal'; proposalId: string }
  | { type: 'reject_proposal'; proposalId: string }
  | { type: 'update_workout_session'; workout: WorkoutSession }
  | { type: 'adapt_workout_minutes'; minutes: number }
  | {
      type: 'swap_workout_exercise';
      targetExerciseName: string;
      replacementKbId: string;
      suggestedWeightKg?: number;
      /** OpenGym Coach: confirma a troca de exercício que já tem séries
       * registradas (o substituto é inserido ao lado do original). */
      loggedSwapConfirmed?: boolean;
      groupDisposition?: 'keep' | 'detach';
    }
  | { type: 'reset_workout_adaptation' }
  | {
      type: 'finalize_workout';
      outcome?: DailyMissionOutcome;
      /** Percepção única e opcional ao finalizar PELO APP (ui.feedback): um toque, sem questionário e sem IA. */
      feedbackDifficulty?: 'FACIL' | 'BOA' | 'PESADA' | 'DOR';
    }
  | {
      type: 'complete_official_mission';
      missionType?: DailyMissionType;
      outcome?: DailyMissionOutcome;
      opportunistic?: boolean;
      note?: string;
    }
  | { type: 'add_meal'; meal: MealEntry }
  | { type: 'delete_meal'; mealId: string }
  | { type: 'add_water'; amountMl: number }
  | { type: 'add_commitment'; commitment: Commitment }
  | { type: 'toggle_commitment'; commitmentId: string }
  | {
      type: 'edit_commitment';
      commitmentId: string;
      title?: string;
      date?: string;
      endDate?: string;
      startTime?: string;
      endTime?: string;
      clearTime?: boolean;
    }
  | {
      type: 'cancel_or_delete_commitment';
      commitmentId: string;
      removeFromList?: boolean;
      reason?: string;
    }
  | {
      type: 'update_calibration';
      age?: number;
      weightKg?: number;
      heightCm?: number;
      limitations?: string;
      naoComoText?: string;
      eatsEverything?: boolean;
      confirmPhysicalReadiness?: boolean;
      confirmFoodReadiness?: boolean;
    }
  | {
      type: 'resolve_food_restriction';
      idOrRawText: string;
      resolution: 'confirm' | 'remove';
      canonicalName?: string;
      confirmRetraction?: boolean;
      retractionReason?: string;
    }
  | { type: 'add_memory'; memory: MemoryEntry }
  | { type: 'toggle_pin_memory'; memoryId: string }
  | { type: 'delete_memory'; memoryId: string }
  | { type: 'toggle_xp_protection'; active: boolean; reason?: string }
  | { type: 'update_settings'; settings: Partial<GoalSettings>; duoName?: string }
  | {
      type: 'update_onboarding';
      step?: OnboardingStep;
      language?: AppLanguage;
      userName?: string;
      consentAccepted?: boolean;
      calibration?: BodyCalibration;
      objective?: FitnessObjective;
      replayActivation?: boolean;
    };

export function parseStrictExpectedRevision(raw: unknown): number | undefined {
  if (raw === undefined) return undefined;
  if (typeof raw !== 'number' || !Number.isSafeInteger(raw) || raw < 1) {
    throw new CommandValidationError(
      `Revisão esperada (expectedRevision) inválida ("${String(raw)}"): deve ser um inteiro positivo (>= 1).`,
      400,
    );
  }
  return raw;
}

/**
 * Comandos que representam edição de estado/preferência baseada em uma revisão vista pela UI.
 * Política pertencente EXCLUSIVAMENTE ao servidor:
 * - Exigem `expectedRevision` obrigatório (inteiro seguro >= 1).
 * - Para comandos NOVOS (chave inédita), uma revisão divergente (`expectedRevision !== serverState.revision`,
 *   seja antiga ou futura) é SEMPRE rejeitada com 409, nunca sobrescrevendo edição mais recente.
 * - Para REENVIO IDEMPOTENTE (mesma `idempotencyKey`, mesmo ator, mesmo comando e mesmo payload),
 *   a verificação de idempotência precede a verificação de revisão obsoleta para recuperar
 *   o resultado original após perda de resposta HTTP ou reinício do banco.
 */
export const STATE_EDIT_COMMANDS = new Set<DuoDomainCommand['type']>([
  'update_settings',
  'update_calibration',
  'update_workout_session',
  'update_onboarding',
  'resolve_food_restriction',
  'toggle_xp_protection',
  'delete_meal',
  'delete_memory',
  'toggle_pin_memory',
  'toggle_commitment',
  'edit_commitment',
  'cancel_or_delete_commitment',
  'confirm_proposal',
  'reject_proposal',
]);

function stableCanonicalSerialize(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => stableCanonicalSerialize(item)).join(',')}]`;
  }
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj)
    .filter((k) => obj[k] !== undefined)
    .sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${stableCanonicalSerialize(obj[k])}`).join(',')}}`;
}

export function computeCommandRequestHash(params: {
  actorId: string;
  command: DuoDomainCommand;
  operationalDate?: string;
}): string {
  const payload = stableCanonicalSerialize({
    actorId: params.actorId.trim(),
    command: params.command,
    operationalDate: params.operationalDate ?? null,
  });
  return createHash('sha256').update(payload).digest('hex');
}

function extractDuoCreationDay(state: GutoState): string | undefined {
  const raw = state.activation?.consentAcceptedAt;
  if (typeof raw === 'string' && raw.length >= 10) {
    const iso = raw.slice(0, 10);
    if (isRealIsoCalendarDate(iso)) return iso;
  }
  return undefined;
}

export interface RevisionReevaluationOptions<T> {
  userId: string;
  repository?: GutoRepository;
  expectedRevision?: number;
  /**
   * Server-side concurrency policy: when true, stale expectedRevision on read or commit
   * ALWAYS rejects with RevisionConflictError (409) without silent retry/overwrite.
   */
  rejectInitialStaleRevision?: boolean;
  saveOptions?: SaveRevisionOptions;
  maxAttempts?: number;
  execute: (
    currentServerState: GutoState,
    attempt: number,
  ) => Promise<{
    nextState: GutoState;
    shouldPersist?: boolean;
    result: T;
    idempotencyResult?: IdempotencyStoredResult;
  }>;
}

export interface RevisionReevaluationOutcome<T> {
  state: GutoState;
  persisted: boolean;
  attempts: number;
  result: T;
  idempotentReplayFromTx?: boolean;
  originalResultFromTx?: IdempotencyStoredResult | null;
}

/**
 * Executa uma mutação de domínio contra o estado oficial persistido no servidor (PostgreSQL)
 * com controle otimista de concorrência (`revision`) e barreira transacional de idempotência:
 * - Sempre lê a verdade oficial do banco antes de avaliar a operação.
 * - Persiste atomicamente com `saveWithRevisionCheckDetailed` (ou fallback `saveWithRevisionCheck`).
 * - Para comandos de edição (`rejectInitialStaleRevision: true`), rejeita imediatamente com
 *   `RevisionConflictError` se houver edição mais recente (tanto na leitura quanto no commit).
 * - Para comandos incrementais/append-only, em caso de `RevisionConflictError` durante a gravação,
 *   RELÊ o estado oficial mais recente e REAVALIA a operação do zero sobre o estado atualizado.
 */
export async function runWithServerRevisionReevaluation<T>(
  options: RevisionReevaluationOptions<T>,
): Promise<RevisionReevaluationOutcome<T>> {
  const validatedExpectedRevision = parseStrictExpectedRevision(options.expectedRevision);
  const repository = options.repository ?? serverFileGutoRepository;
  const maxAttempts = options.rejectInitialStaleRevision
    ? 1
    : Math.max(1, Math.min(options.maxAttempts ?? 3, 6));

  let lastConflict: RevisionConflictError | null = null;

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    const serverState = await repository.load(options.userId);
    if (!serverState) {
      throw new Error(`Dupla "${options.userId}" não encontrada no repositório oficial.`);
    }

    if (attempt === 1 && typeof validatedExpectedRevision === 'number') {
      // Future revisions NEVER exist and are ALWAYS rejected (409) for any command.
      if (validatedExpectedRevision > serverState.revision) {
        throw new RevisionConflictError(validatedExpectedRevision, serverState);
      }
      // For state edits, any mismatch (stale or future) on a new operation is rejected immediately (409).
      if (
        options.rejectInitialStaleRevision &&
        validatedExpectedRevision !== serverState.revision
      ) {
        throw new RevisionConflictError(validatedExpectedRevision, serverState);
      }
    }

    const evaluated = await options.execute(serverState, attempt);
    if (evaluated.shouldPersist === false) {
      return {
        state: serverState,
        persisted: false,
        attempts: attempt,
        result: evaluated.result,
      };
    }

    const effectiveSaveOptions: SaveRevisionOptions | undefined = options.saveOptions
      ? {
          ...options.saveOptions,
          result: evaluated.idempotencyResult ?? options.saveOptions.result,
        }
      : undefined;

    try {
      if (repository.saveWithRevisionCheckDetailed) {
        const detailed = await repository.saveWithRevisionCheckDetailed(
          options.userId,
          evaluated.nextState,
          serverState.revision,
          effectiveSaveOptions,
        );
        return {
          state: detailed.state,
          persisted: !detailed.idempotentReplay,
          attempts: attempt,
          result: evaluated.result,
          idempotentReplayFromTx: detailed.idempotentReplay,
          originalResultFromTx: detailed.originalResult,
        };
      }

      const saved = await repository.saveWithRevisionCheck(
        options.userId,
        evaluated.nextState,
        serverState.revision,
        effectiveSaveOptions,
      );
      return {
        state: saved,
        persisted: true,
        attempts: attempt,
        result: evaluated.result,
      };
    } catch (err) {
      if (err instanceof IdempotencyConflictError) {
        throw err;
      }
      if (
        err instanceof RevisionConflictError &&
        !options.rejectInitialStaleRevision &&
        attempt < maxAttempts
      ) {
        lastConflict = err;
        continue;
      }
      throw err;
    }
  }

  throw lastConflict ?? new Error('Falha de concorrência ao persistir estado oficial.');
}

export interface AuthoritativeCommandExecutionResult {
  ok: boolean;
  persisted: boolean;
  idempotentReplay?: boolean;
  originalResult?: IdempotencyStoredResult | null;
  state: GutoState;
  xpAwarded: number;
  message?: string;
  error?: string;
  attempts: number;
}

/**
 * Registra chave de idempotência no snapshot da Dupla.
 * Quando o repositório possui tabela dedicada (`hasIdempotencyKey` em PostgreSQL/SQLite),
 * o ledger durável no banco guarda 100% das chaves sem limite, mantendo apenas as 50 mais recentes
 * no JSON leve do snapshot. Em repositórios puramente em memória (testes sem tabela SQL),
 * mantém todas as chaves sem truncamento `.slice(-300)` para nunca descartar chaves antigas.
 */
function recordCommandKey(
  state: GutoState,
  key?: string,
  hasDurableLedger = false,
): GutoState {
  if (!key || !key.trim()) return state;
  const cleanKey = key.trim().slice(0, 120);
  const existing = state.appliedCommandKeys ?? [];
  if (existing.includes(cleanKey)) return state;
  const nextKeys = [...existing, cleanKey];
  return {
    ...state,
    appliedCommandKeys: hasDurableLedger ? nextKeys.slice(-50) : nextKeys,
  };
}

/**
 * Sanitiza uma atualização de sessão de treino enviada pelo cliente (séries, cargas, reps,
 * exercício ativo, dificuldade). O cliente NUNCA pode forjar `status = 'concluido'` por aqui —
 * a conclusão oficial exige o comando `finalize_workout` ou `complete_official_mission`.
 */
function mergeSafeWorkoutSessionUpdate(
  serverWorkout: WorkoutSession,
  clientWorkout: WorkoutSession,
): WorkoutSession {
  const safeStatus =
    serverWorkout.status === 'concluido'
      ? 'concluido'
      : clientWorkout.status === 'em_andamento' || clientWorkout.status === 'pendente'
        ? clientWorkout.status
        : serverWorkout.status;

  // Match exercises by ID against server's authoritative exercise list
  const clientById = new Map(clientWorkout.exercises.map((ex) => [ex.id, ex]));
  const nextExercises = serverWorkout.exercises.map((serverEx) => {
    const incoming = clientById.get(serverEx.id);
    if (!incoming) return serverEx;

    const incomingSetById = new Map(incoming.sets.map((s) => [s.id, s]));
    const nextSets = serverEx.sets.map((s) => {
      const incSet = incomingSetById.get(s.id);
      if (!incSet) return s;
      const weightKg =
        typeof incSet.weightKg === 'number' && Number.isFinite(incSet.weightKg) && incSet.weightKg >= 0
          ? Math.min(incSet.weightKg, 600)
          : s.weightKg;
      const reps =
        typeof incSet.reps === 'number' && Number.isFinite(incSet.reps) && incSet.reps >= 0
          ? Math.min(Math.round(incSet.reps), 200)
          : s.reps;
      return {
        ...s,
        weightKg,
        reps,
        completed: Boolean(incSet.completed),
      };
    });

    return {
      ...serverEx,
      sets: nextSets,
    };
  });

  const validActiveId =
    clientWorkout.activeExerciseId &&
    nextExercises.some((e) => e.id === clientWorkout.activeExerciseId)
      ? clientWorkout.activeExerciseId
      : serverWorkout.activeExerciseId;

  return {
    ...serverWorkout,
    status: safeStatus,
    activeExerciseId: validActiveId,
    exercises: nextExercises,
  };
}

export async function executeAuthoritativeDuoCommand(params: {
  userId: string;
  /** Authenticated actor executing the command (defaults to userId for self-service commands). */
  actorId?: string;
  command: DuoDomainCommand;
  expectedRevision?: number;
  /** Mandatory idempotency key for all material domain commands. */
  idempotencyKey?: string;
  /**
   * Dia operacional original (YYYY-MM-DD) em que o registro foi originado.
   * Validado contra o calendário real e a janela operacional antes de qualquer mutação,
   * e ancorado antes de qualquer retry para preservar o dia original na virada das 04:00.
   */
  operationalDate?: string;
  repository?: GutoRepository;
  useSemanticFoodInterpreter?: boolean;
}): Promise<AuthoritativeCommandExecutionResult> {
  const repository = params.repository ?? serverFileGutoRepository;
  const cleanIdemKey = params.idempotencyKey?.trim().slice(0, 120) || '';
  if (!cleanIdemKey) {
    throw new CommandValidationError(
      'Chave de idempotência (idempotencyKey) é obrigatória para comandos de domínio.',
      400,
    );
  }

  const validatedExpectedRevision = parseStrictExpectedRevision(params.expectedRevision);
  const isStateEdit = STATE_EDIT_COMMANDS.has(params.command.type);
  if (isStateEdit && validatedExpectedRevision === undefined) {
    throw new CommandValidationError(
      `Revisão esperada (expectedRevision) é obrigatória para o comando de edição "${params.command.type}".`,
      400,
    );
  }

  // Server-owned concurrency policy: STATE_EDIT_COMMANDS ALWAYS reject stale/future edits (409) on NEW operations.
  // Clients can never disable stale-revision protection.
  const shouldRejectStaleEdit = isStateEdit;
  const actorId = (params.actorId ?? params.userId).trim();
  const hasDurableLedger =
    typeof repository.getIdempotencyRecord === 'function' ||
    typeof repository.hasIdempotencyKey === 'function';

  // Validate explicit operationalDate format immediately (calendar + window checked once state is loaded)
  if (params.operationalDate !== undefined && !isRealIsoCalendarDate(params.operationalDate)) {
    throw new CommandValidationError(
      `Data operacional inválida no calendário real ("${String(params.operationalDate)}").`,
      400,
    );
  }
  let anchoredOperationalDate: string | undefined = params.operationalDate;

  const requestHash = computeCommandRequestHash({
    actorId,
    command: params.command,
    operationalDate: anchoredOperationalDate,
  });

  // CRITICAL ORDER (Blocker #3): Idempotency replay lookup MUST run BEFORE stale-revision rejection!
  // If an edit committed in PostgreSQL (advancing revision R -> R+1) and the HTTP response was lost
  // (or DB restarted), resending the exact same key + actor + command + expectedRevision=R MUST
  // recover the original stored result (200 idempotentReplay: true), NOT fail with 409!
  if (repository.getIdempotencyRecord) {
    const existingRec = await repository.getIdempotencyRecord(params.userId, cleanIdemKey);
    if (existingRec) {
      const serverState = await repository.load(params.userId);
      if (!serverState) {
        throw new Error(`Dupla "${params.userId}" não encontrada no repositório oficial.`);
      }
      if (
        typeof validatedExpectedRevision === 'number' &&
        validatedExpectedRevision > serverState.revision
      ) {
        throw new RevisionConflictError(validatedExpectedRevision, serverState);
      }
      const actorMatches = existingRec.actorId === '' || existingRec.actorId === actorId;
      const typeMatches = existingRec.commandType === params.command.type;
      const hashMatches =
        existingRec.requestHash === '' || existingRec.requestHash === requestHash;
      if (!actorMatches || !typeMatches || !hashMatches) {
        throw new IdempotencyConflictError(
          cleanIdemKey,
          existingRec.commandType,
          serverState,
        );
      }
      const orig = existingRec.result;
      return {
        ok: orig ? orig.ok : true,
        persisted: false,
        idempotentReplay: true,
        originalResult: orig,
        state: serverState,
        xpAwarded: orig ? orig.xpAwarded : 0,
        message: orig?.message ?? 'Comando já aplicado anteriormente (idempotente).',
        error: orig?.error,
        attempts: 1,
      };
    }
  } else {
    const preServerState = await repository.load(params.userId);
    if (preServerState) {
      const alreadyInSnapshot = (preServerState.appliedCommandKeys ?? []).includes(cleanIdemKey);
      const alreadyInLedger =
        !alreadyInSnapshot && repository.hasIdempotencyKey
          ? await repository.hasIdempotencyKey(params.userId, cleanIdemKey)
          : false;
      if (alreadyInSnapshot || alreadyInLedger) {
        if (
          typeof validatedExpectedRevision === 'number' &&
          validatedExpectedRevision > preServerState.revision
        ) {
          throw new RevisionConflictError(validatedExpectedRevision, preServerState);
        }
        return {
          ok: true,
          persisted: false,
          idempotentReplay: true,
          originalResult: null,
          state: preServerState,
          xpAwarded: 0,
          message: 'Comando já aplicado anteriormente (idempotente).',
          attempts: 1,
        };
      }
    }
  }

  // Pre-interpret natural-language food restrictions semantically with Gemini BEFORE entering
  // the revision retry loop so we only make one semantic LLM call even on a retry.
  let preInterpretedFoodRestrictions: Awaited<
    ReturnType<typeof interpretFoodDeclarationsSemantically>
  > | null = null;
  if (
    params.command.type === 'update_calibration' &&
    typeof params.command.naoComoText === 'string' &&
    params.command.naoComoText.trim().length > 0 &&
    params.command.eatsEverything !== true &&
    params.useSemanticFoodInterpreter !== false
  ) {
    const seedState = await repository.load(params.userId);
    preInterpretedFoodRestrictions = await interpretFoodDeclarationsSemantically(
      params.command.naoComoText,
      {
        language: seedState?.settings.language ?? 'pt-BR',
        source: 'settings',
      },
    );
  } else if (
    params.command.type === 'update_onboarding' &&
    params.command.calibration &&
    typeof params.command.calibration.dietaryRestrictions === 'string' &&
    params.command.calibration.dietaryRestrictions.trim().length > 0 &&
    !params.command.calibration.eatsEverything &&
    params.useSemanticFoodInterpreter !== false
  ) {
    const seedState = await repository.load(params.userId);
    preInterpretedFoodRestrictions = await interpretFoodDeclarationsSemantically(
      params.command.calibration.dietaryRestrictions,
      {
        language: params.command.language ?? seedState?.settings.language ?? 'pt-BR',
        source: 'calibration',
      },
    );
  }

  const outcome = await runWithServerRevisionReevaluation<{
    ok: boolean;
    idempotentReplay?: boolean;
    originalResult?: IdempotencyStoredResult | null;
    xpAwarded: number;
    message?: string;
    error?: string;
  }>({
    userId: params.userId,
    repository,
    expectedRevision: validatedExpectedRevision,
    rejectInitialStaleRevision: shouldRejectStaleEdit,
    saveOptions: {
      idempotencyKey: cleanIdemKey,
      actorId,
      commandType: params.command.type,
      requestHash,
    },
    execute: async (serverState) => {
      // Fast-path idempotency check (also re-verified atomically inside the DB transaction!)
      if (repository.getIdempotencyRecord) {
        const existingRec = await repository.getIdempotencyRecord(params.userId, cleanIdemKey);
        if (existingRec) {
          const actorMatches = existingRec.actorId === '' || existingRec.actorId === actorId;
          const typeMatches = existingRec.commandType === params.command.type;
          const hashMatches =
            existingRec.requestHash === '' || existingRec.requestHash === requestHash;
          if (!actorMatches || !typeMatches || !hashMatches) {
            throw new IdempotencyConflictError(
              cleanIdemKey,
              existingRec.commandType,
              serverState,
            );
          }
          const orig = existingRec.result;
          return {
            nextState: serverState,
            shouldPersist: false,
            result: {
              ok: orig ? orig.ok : true,
              idempotentReplay: true,
              originalResult: orig,
              xpAwarded: orig ? orig.xpAwarded : 0,
              message: orig?.message ?? 'Comando já aplicado anteriormente (idempotente).',
              error: orig?.error,
            },
          };
        }
      } else {
        const alreadyInSnapshot = (serverState.appliedCommandKeys ?? []).includes(cleanIdemKey);
        const alreadyInLedger =
          !alreadyInSnapshot && repository.hasIdempotencyKey
            ? await repository.hasIdempotencyKey(params.userId, cleanIdemKey)
            : false;
        if (alreadyInSnapshot || alreadyInLedger) {
          return {
            nextState: serverState,
            shouldPersist: false,
            result: {
              ok: true,
              idempotentReplay: true,
              originalResult: null,
              xpAwarded: 0,
              message: 'Comando já aplicado anteriormente (idempotente).',
            },
          };
        }
      }

      const duoCreationDay = extractDuoCreationDay(serverState);
      if (anchoredOperationalDate) {
        const opCheck = validateOperationalDate({
          date: anchoredOperationalDate,
          activeDate: serverState.activeDate,
          timeZone: serverState.timezone,
          allowFuture: false,
          maxPastDays: 30,
          minIsoDate: duoCreationDay,
        });
        if (!opCheck.ok) {
          throw new CommandValidationError(opCheck.error, 400);
        }
      } else {
        anchoredOperationalDate = serverState.activeDate;
      }
      const targetOperationalDate = anchoredOperationalDate;

      const stampKey = (next: GutoState) => recordCommandKey(next, cleanIdemKey, hasDurableLedger);
      const makeIdemResult = (r: {
        ok: boolean;
        xpAwarded: number;
        message?: string;
        error?: string;
      }): IdempotencyStoredResult => ({
        ok: r.ok,
        xpAwarded: r.xpAwarded,
        message: r.message,
        error: r.error,
        operationalDate: targetOperationalDate,
      });
      const nowIso = new Date().toISOString();
      const cmd = params.command;

      switch (cmd.type) {
        case 'confirm_proposal': {
          const res = commitProposal(serverState, cmd.proposalId);
          if (!res.ok) {
            const errMsg: DuplaMessage = {
              id: generateDeterministicId('msg-p'),
              role: 'guto',
              content: res.message,
              timestamp: nowIso,
            };
            const result = { ok: false, xpAwarded: 0, error: res.message, message: res.message };
            // Preserva sempre `res.nextState` (ex.: invalidação/rejeição de card obsoleto retornada por commitProposal)
            // para que PostgreSQL, resposta transacional e UI reflitam exatamente a mesma realidade.
            return {
              nextState: stampKey({
                ...res.nextState,
                messages: [...res.nextState.messages, errMsg],
              }),
              shouldPersist: true,
              result,
              idempotencyResult: makeIdemResult(result),
            };
          }
          const confirmMsg: DuplaMessage = {
            id: generateDeterministicId('msg-p'),
            role: 'guto',
            content: getProposalConfirmationLine(serverState.settings.language, res.message),
            timestamp: nowIso,
          };
          const result = { ok: true, xpAwarded: 0, message: res.message };
          return {
            nextState: stampKey({
              ...res.nextState,
              messages: [...res.nextState.messages, confirmMsg],
            }),
            shouldPersist: true,
            result,
            idempotencyResult: makeIdemResult(result),
          };
        }

        case 'reject_proposal': {
          const target = serverState.proposals.find((p) => p.id === cmd.proposalId);
          const next = rejectProposal(serverState, cmd.proposalId);
          const nextWithMsg = target
            ? {
                ...next,
                messages: [
                  ...next.messages,
                  {
                    id: generateDeterministicId('msg-r'),
                    role: 'guto' as const,
                    content: getProposalRejectionLine(serverState.settings.language, target.title),
                    timestamp: nowIso,
                  },
                ],
              }
            : next;
          const result = { ok: true, xpAwarded: 0, message: 'Proposta recusada.' };
          return {
            nextState: stampKey(nextWithMsg),
            shouldPersist: true,
            result,
            idempotencyResult: makeIdemResult(result),
          };
        }

        case 'update_workout_session': {
          const mergedWorkout = mergeSafeWorkoutSessionUpdate(serverState.workout, cmd.workout);
          // Fail-closed media authority (server-side, no catalog-API dependence):
          // starting a session or newly completing sets requires the verified
          // official demonstration for every affected exercise. Historical
          // reads, already-registered completions and uncompleting sets are
          // preserved. Media unavailability is never a physical restriction.
          const mediaRefusal = (exerciseName: string) => ({
            nextState: serverState,
            shouldPersist: false,
            result: {
              ok: false,
              xpAwarded: 0,
              error: `Demonstração oficial verificada indisponível para "${exerciseName}". A execução não foi liberada sem a demonstração obrigatória.`,
            },
          });
          const hasVerifiedMedia = (ex: WorkoutSession['exercises'][number]) =>
            Boolean(
              resolveCatalogMediaForSessionExercise({
                catalogId: ex.catalogId,
                kbId: ex.kbId,
                name: ex.name,
              })?.hasPhysicalMedia,
            );
          if (
            serverState.workout.status === 'concluido' &&
            JSON.stringify(mergedWorkout.exercises) !== JSON.stringify(serverState.workout.exercises)
          ) {
            return {
              nextState: serverState,
              shouldPersist: false,
              result: {
                ok: false,
                xpAwarded: 0,
                error:
                  'Sessão já concluída: atualizações pelo caminho de sessão não alteram o histórico registrado.',
              },
            };
          }
          const startsSession =
            serverState.workout.status !== 'em_andamento' && mergedWorkout.status === 'em_andamento';
          if (startsSession) {
            const unverified = mergedWorkout.exercises.find((ex) => !hasVerifiedMedia(ex));
            if (unverified) return mediaRefusal(unverified.name);
          }
          const serverSetCompleted = new Map(
            serverState.workout.exercises.flatMap((ex) =>
              ex.sets.map((s) => [`${ex.id}:${s.id}`, s.completed] as const),
            ),
          );
          for (const ex of mergedWorkout.exercises) {
            const newlyCompleted = ex.sets.some(
              (s) => s.completed && serverSetCompleted.get(`${ex.id}:${s.id}`) === false,
            );
            if (newlyCompleted && !hasVerifiedMedia(ex)) return mediaRefusal(ex.name);
          }
          const result = { ok: true, xpAwarded: 0, message: 'Sessão de treino sincronizada.' };
          return {
            nextState: stampKey({ ...serverState, workout: mergedWorkout }),
            shouldPersist: true,
            result,
            idempotencyResult: makeIdemResult(result),
          };
        }

        case 'adapt_workout_minutes': {
          if (
            serverState.workout.status === 'concluido' ||
            serverState.validatedWorkoutDates.includes(targetOperationalDate)
          ) {
            return {
              nextState: serverState,
              shouldPersist: false,
              result: {
                ok: false,
                xpAwarded: 0,
                error:
                  'Sessão já concluída: adaptação de tempo não altera o histórico. Correção explícita e coerente do desfecho é necessária antes de qualquer ajuste.',
              },
            };
          }
          const physicalReadiness = evaluatePhysicalReadinessStatus(serverState);
          if (!physicalReadiness.ready) {
            return {
              nextState: serverState,
              shouldPersist: false,
              result: {
                ok: false,
                xpAwarded: 0,
                error: physicalReadiness.reason ?? 'Confirme condições físicas no chat antes de adaptar o treino.',
              },
            };
          }
          const sessionAuth = authorizePrescriptionChange({
            state: serverState,
            domain: 'workout',
            changeKind: 'session_adaptation',
            actor: { role: 'student' },
          });
          if (!sessionAuth.allowed) {
            return {
              nextState: serverState,
              shouldPersist: false,
              result: {
                ok: false,
                xpAwarded: 0,
                error: sessionAuth.reason,
              },
            };
          }
          const clampedMin = Math.max(10, Math.min(180, Math.round(cmd.minutes)));
          const adaptedRaw = adaptWorkoutForMinutes(serverState.workout, clampedMin);
          // FIN-1: a adaptação temporária também respeita o inventário
          // declarado (sessão de Coach não é reescrita — autoridade).
          const cmdAvailability = deriveEquipmentAvailability(serverState.activation.calibration.trainingLocation);
          let adapted = adaptedRaw;
          if (cmdAvailability.mode !== 'unrestricted' && serverState.workout.prescribedBy !== 'coach') {
            const enforcedExercises = enforceEquipmentAvailability(adaptedRaw.exercises, cmdAvailability, serverState.settings.language);
            if (enforcedExercises.length === 0) {
              return {
                nextState: serverState,
                shouldPersist: false,
                result: {
                  ok: false,
                  xpAwarded: 0,
                  error: `Nenhum exercício da sessão é executável no ambiente declarado (${serverState.activation.calibration.trainingLocation}). Nada foi alterado.`,
                },
              };
            }
            adapted = { ...adaptedRaw, exercises: enforcedExercises };
          }
          const nextState = stampKey(
            appendDecisionAudit(
              { ...serverState, workout: adapted },
              {
                toolName: 'adapt_today_workout',
                humanLabel: 'Treino adaptado',
                summary: `Sessão de hoje ajustada para ${adapted.durationMin} min (base ${adapted.baseDurationMin} min preservada).`,
                ok: true,
                timestamp: nowIso,
              },
            ),
          );
          const result = {
            ok: true,
            xpAwarded: 0,
            message: `Sessão adaptada para ${adapted.durationMin} min.`,
          };
          return {
            nextState,
            shouldPersist: true,
            result,
            idempotencyResult: makeIdemResult(result),
          };
        }

        case 'swap_workout_exercise': {
          const physicalReadiness = evaluatePhysicalReadinessStatus(serverState);
          if (physicalReadiness.status === 'pending_confirmation') {
            return {
              nextState: serverState,
              shouldPersist: false,
              result: {
                ok: false,
                xpAwarded: 0,
                error: physicalReadiness.reason ?? 'Confirme condições físicas no chat antes de trocar exercícios.',
              },
            };
          }
          const sessionAuth = authorizePrescriptionChange({
            state: serverState,
            domain: 'workout',
            changeKind: 'session_adaptation',
            actor: { role: 'student' },
          });
          if (!sessionAuth.allowed) {
            return {
              nextState: serverState,
              shouldPersist: false,
              result: {
                ok: false,
                xpAwarded: 0,
                error: sessionAuth.reason,
              },
            };
          }
          const hasPain =
            getActiveMemories(serverState, {
              category: 'limitacao',
              includeNeedsFollowUp: true,
            }).length > 0 ||
            getActiveOperationalFacts(serverState.operationalFacts, serverState.activeDate, {
              factType: 'PHYSICAL_CONSTRAINT',
            }).length > 0;
          const swapped = swapWorkoutExercise(serverState.workout, {
            targetExerciseQuery: cmd.targetExerciseName,
            replacementKbIdOrName: cmd.replacementKbId,
            suggestedWeightKg: cmd.suggestedWeightKg,
            hasPain,
            loggedSwapConfirmed: cmd.loggedSwapConfirmed,
            groupDisposition: cmd.groupDisposition,
          });
          if (!swapped.ok) {
            return {
              nextState: serverState,
              shouldPersist: false,
              result: {
                ok: false,
                xpAwarded: 0,
                error: swapped.error ?? 'Não foi possível trocar o exercício.',
              },
            };
          }
          // FIN-1: substituição também respeita o inventário declarado.
          const swapAvailability = deriveEquipmentAvailability(serverState.activation.calibration.trainingLocation);
          if (
            swapAvailability.mode !== 'unrestricted' &&
            serverState.workout.prescribedBy !== 'coach' &&
            swapped.replacementEquipment &&
            !equipmentAllowedForAvailability(swapped.replacementEquipment, swapAvailability)
          ) {
            return {
              nextState: serverState,
              shouldPersist: false,
              result: {
                ok: false,
                xpAwarded: 0,
                error: `O exercício substituto usa ${swapped.replacementEquipment}, fora do ambiente declarado (${serverState.activation.calibration.trainingLocation}). Nada foi alterado.`,
              },
            };
          }
          const nextState = stampKey(
            appendDecisionAudit(
              { ...serverState, workout: swapped.nextWorkout },
              {
                toolName: 'adapt_today_workout',
                humanLabel: 'Exercício adaptado',
                summary: `"${swapped.replacedName}" trocado por "${swapped.replacementName}" na sessão de hoje.`,
                ok: true,
                timestamp: nowIso,
              },
            ),
          );
          const result = {
            ok: true,
            xpAwarded: 0,
            message: `Exercício trocado para ${swapped.replacementName}.`,
          };
          return {
            nextState,
            shouldPersist: true,
            result,
            idempotencyResult: makeIdemResult(result),
          };
        }

        case 'reset_workout_adaptation': {
          const fresh = buildWorkoutSessionForDate(
            serverState.weeklyPlan,
            serverState.activeDate,
            serverState.settings.objective,
            {
              availability: deriveEquipmentAvailability(serverState.activation.calibration.trainingLocation),
            },
          );
          const nextState = stampKey({
            ...serverState,
            workout: {
              ...fresh,
              status: serverState.workout.status === 'concluido' ? 'concluido' : fresh.status,
            },
          });
          const result = { ok: true, xpAwarded: 0, message: 'Treino original restaurado.' };
          return {
            nextState,
            shouldPersist: true,
            result,
            idempotencyResult: makeIdemResult(result),
          };
        }

        case 'finalize_workout': {
          const physicalReadiness = evaluatePhysicalReadinessStatus(serverState);
          if (!physicalReadiness.ready) {
            return {
              nextState: serverState,
              shouldPersist: false,
              result: {
                ok: false,
                xpAwarded: 0,
                error: physicalReadiness.reason ?? 'Confirme condições físicas no chat antes de finalizar o treino.',
              },
            };
          }
          if (
            serverState.workout.status === 'descanso' ||
            serverState.workout.exercises.length === 0
          ) {
            return {
              nextState: serverState,
              shouldPersist: false,
              result: {
                ok: false,
                xpAwarded: 0,
                error: 'Hoje não há treino prescrito para finalizar.',
              },
            };
          }
          const workoutAuth = authorizeMissionCompletion({
            outcome: cmd.outcome,
            authority: { kind: 'ui_confirmation', actorId },
          });
          if (!workoutAuth.allowed || !cmd.outcome || cmd.outcome === 'unknown') {
            return {
              nextState: serverState,
              shouldPersist: false,
              result: {
                ok: false,
                xpAwarded: 0,
                error:
                  workoutAuth.reason ??
                  'Confirmação explícita obrigatória (completed, interrupted_adapted, partial, interrupted ou not_done).',
              },
            };
          }
          const outcomeVal = cmd.outcome;
          const res =
            outcomeVal !== 'completed'
              ? completeOfficialDailyMission(serverState, {
                  type: 'WORKOUT',
                  outcome: outcomeVal,
                  operationalDate: targetOperationalDate,
                })
              : finalizeWorkoutSession(serverState, {
                  operationalDate: targetOperationalDate,
                });
          let finalizedState = res.nextState;
          if (
            cmd.feedbackDifficulty &&
            targetOperationalDate === serverState.activeDate &&
            !(res as { alreadyValidated?: boolean }).alreadyValidated
          ) {
            const historyEntry = finalizedState.workoutHistory.find(
              (h) => h.date === targetOperationalDate && h.status === 'concluido',
            );
            if (cmd.feedbackDifficulty === 'DOR') {
              // SEGURANÇA IMEDIATA: dor relatada pelo app é encaminhada no
              // ato — concluído, parcial ou interrompido — sem depender de
              // séries válidas nem do fechamento semanal.
              finalizedState = registerSessionPainSafety({
                state: finalizedState,
                session: finalizedState.workout,
                date: targetOperationalDate,
                historyEntryId: historyEntry?.id,
              });
            } else if (
              outcomeVal !== 'not_done' &&
              (outcomeVal !== 'completed' || historyEntry)
            ) {
              // JRN-02: percepção não dolorosa também é preservada em
              // desfecho parcial/interrompido — sem promover a execução a
              // treino concluído, sem XP e sem inventar séries. Com
              // histórico concluído, a proveniência é 'verified'; sem
              // ele, 'unverified' ancorada na sessão (não progride).
              const derived = deriveSessionFeedbackEntries({
                state: finalizedState,
                session: finalizedState.workout,
                date: targetOperationalDate,
                historyEntryId: historyEntry?.id,
                difficulty: cmd.feedbackDifficulty,
              });
              if (derived.length > 0) {
                finalizedState = {
                  ...finalizedState,
                  exerciseFeedbackHistory: [
                    ...(finalizedState.exerciseFeedbackHistory ?? []),
                    ...derived,
                  ].slice(-120),
                };
              }
            }
          }
          const nextState = stampKey(finalizedState);
          const result = {
            ok: true,
            xpAwarded: res.xpAwarded,
            message:
              res.xpAwarded > 0
                ? `Treino concluído (+${res.xpAwarded} XP).`
                : outcomeVal === 'partial'
                  ? 'Progresso parcial registrado no treino (0 XP; missão segue em andamento).'
                  : outcomeVal === 'interrupted'
                    ? 'Treino interrompido registrado (0 XP; sem conclusão oficial).'
                    : 'Treino registrado no histórico oficial.',
          };
          return {
            nextState,
            shouldPersist: true,
            result,
            idempotencyResult: makeIdemResult(result),
          };
        }

        case 'complete_official_mission': {
          const missionAuth = authorizeMissionCompletion({
            outcome: cmd.outcome,
            opportunistic: cmd.opportunistic,
            authority: { kind: 'ui_confirmation', actorId },
          });
          if (!missionAuth.allowed) {
            return {
              nextState: serverState,
              shouldPersist: false,
              result: {
                ok: false,
                xpAwarded: 0,
                error:
                  missionAuth.reason ??
                  'Resultado da missão não confirmado (unknown). Nenhuma conclusão ou XP foi atribuído.',
              },
            };
          }
          const res = completeOfficialDailyMission(serverState, {
            type: cmd.missionType,
            outcome: cmd.outcome,
            operationalDate: targetOperationalDate,
            opportunisticLabel: cmd.opportunistic
              ? (cmd.note ?? 'Treino oportunista')
              : undefined,
            note: cmd.note,
          });
          const audited = appendDecisionAudit(res.nextState, {
            toolName: 'complete_official_mission',
            humanLabel: cmd.opportunistic ? 'Treino oportunista' : 'Missão oficial',
            summary: cmd.opportunistic
              ? 'Treino oportunista registrado preservando a missão oficial de hoje (+0 XP extra).'
              : res.mission.status === 'PARTIAL'
                ? `Progresso parcial registrado na missão (${res.mission.type}) — ainda em andamento (+0 XP).`
                : res.mission.status === 'INTERRUPTED'
                  ? `Missão (${res.mission.type}) marcada como interrompida — sem conclusão nem XP (+0 XP).`
                  : res.mission.status === 'FAILED'
                    ? `Missão (${res.mission.type}) registrada como não realizada (+0 XP).`
                    : `Missão oficial (${res.mission.type}) concluída em boa-fé${res.xpAwarded > 0 ? ` (+${res.xpAwarded} XP)` : ''}.`,
            ok: true,
            timestamp: nowIso,
            xpAwarded: res.xpAwarded,
          });
          const result = {
            ok: true,
            xpAwarded: res.xpAwarded,
            message:
              res.xpAwarded > 0
                ? `Missão oficial concluída (+${res.xpAwarded} XP).`
                : res.mission.status === 'PARTIAL'
                  ? 'Progresso parcial registrado (missão segue em andamento).'
                  : res.mission.status === 'INTERRUPTED'
                    ? 'Missão interrompida registrada (0 XP; sem conclusão oficial).'
                    : res.mission.status === 'FAILED'
                      ? 'Missão registrada como não realizada (0 XP).'
                      : 'Missão oficial registrada.',
          };
          return {
            nextState: stampKey(audited),
            shouldPersist: true,
            result,
            idempotencyResult: makeIdemResult(result),
          };
        }

        case 'add_meal': {
          let mealDate = targetOperationalDate;
          if (cmd.meal.date !== undefined && String(cmd.meal.date).trim() !== '') {
            const mealDateCheck = validateOperationalDate({
              date: cmd.meal.date,
              activeDate: serverState.activeDate,
              timeZone: serverState.timezone,
              allowFuture: false,
              maxPastDays: 30,
              minIsoDate: duoCreationDay,
            });
            if (!mealDateCheck.ok) {
              throw new CommandValidationError(mealDateCheck.error, 400);
            }
            mealDate = mealDateCheck.date;
          }
          const meal: MealEntry = {
            id: cmd.meal.id || generateDeterministicId('meal'),
            date: mealDate,
            time: cmd.meal.time || '12:00',
            category: cmd.meal.category,
            name: String(cmd.meal.name || '').trim().slice(0, 140) || 'Refeição',
            calories: Math.max(0, Math.min(5000, Math.round(Number(cmd.meal.calories) || 0))),
            proteinGrams: Math.max(0, Math.min(400, Math.round(Number(cmd.meal.proteinGrams) || 0))),
            carbsGrams: Math.max(0, Math.min(800, Math.round(Number(cmd.meal.carbsGrams) || 0))),
            fatGrams: Math.max(0, Math.min(300, Math.round(Number(cmd.meal.fatGrams) || 0))),
            source: cmd.meal.source === 'guto' ? 'guto' : 'manual',
            isTemporarySubstitution: cmd.meal.isTemporarySubstitution,
          };
          const audited = appendDecisionAudit(
            { ...serverState, meals: [...serverState.meals, meal] },
            {
              toolName: 'log_daily_intake',
              humanLabel: 'Refeição registrada',
              summary: `${meal.name} (${meal.calories} kcal · ${meal.proteinGrams}g P)`,
              ok: true,
              timestamp: nowIso,
              xpAwarded: 0,
            },
          );
          const result = { ok: true, xpAwarded: 0, message: `Refeição "${meal.name}" registrada.` };
          return {
            nextState: stampKey(audited),
            shouldPersist: true,
            result,
            idempotencyResult: makeIdemResult(result),
          };
        }

        case 'delete_meal': {
          const nextState = stampKey({
            ...serverState,
            meals: serverState.meals.filter((m) => m.id !== cmd.mealId),
          });
          const result = { ok: true, xpAwarded: 0, message: 'Refeição removida.' };
          return {
            nextState,
            shouldPersist: true,
            result,
            idempotencyResult: makeIdemResult(result),
          };
        }

        case 'add_water': {
          const delta = Math.max(-2000, Math.min(5000, Math.round(Number(cmd.amountMl) || 0)));
          const current = serverState.waterByDate[targetOperationalDate] ?? 0;
          const nextAmount = Math.max(0, current + delta);
          const nextState = stampKey({
            ...serverState,
            waterByDate: {
              ...serverState.waterByDate,
              [targetOperationalDate]: nextAmount,
            },
          });
          const result = {
            ok: true,
            xpAwarded: 0,
            message: `Hidratação atualizada (${nextAmount} ml).`,
          };
          return {
            nextState,
            shouldPersist: true,
            result,
            idempotencyResult: makeIdemResult(result),
          };
        }

        case 'add_commitment': {
          const cmtDateCheck = validateOperationalDate({
            date: cmd.commitment.date,
            activeDate: serverState.activeDate,
            timeZone: serverState.timezone,
            allowFuture: true,
          });
          if (!cmtDateCheck.ok) {
            throw new CommandValidationError(cmtDateCheck.error, 400);
          }
          const cmt: Commitment = {
            ...cmd.commitment,
            date: cmtDateCheck.date,
            id: cmd.commitment.id || generateDeterministicId('cmt'),
            title: String(cmd.commitment.title || '').trim().slice(0, 140) || 'Compromisso',
            status: 'pendente',
          };
          const withCmt: GutoState = {
            ...serverState,
            commitments: sortCommitmentsChronologically([...serverState.commitments, cmt]),
          };
          const audited = appendDecisionAudit(withCmt, {
            toolName: 'schedule_commitment',
            humanLabel: 'Agenda atualizada',
            summary: `${cmt.title} (${cmt.date} · ${cmt.startTime}–${cmt.endTime})`,
            ok: true,
            timestamp: nowIso,
          });
          const result = { ok: true, xpAwarded: 0, message: `Compromisso "${cmt.title}" salvo.` };
          return {
            nextState: stampKey(audited),
            shouldPersist: true,
            result,
            idempotencyResult: makeIdemResult(result),
          };
        }

        case 'edit_commitment': {
          // FECHAMENTO (Contrato §05/§06.3 + blueprint v1.1, fluxo
          // viagem-direta): editar no Percurso e salvar É a autorização —
          // sem card duplicado. A remarcação passa pela MESMA cascata do
          // chat (invalida o card antigo incompatível e os efeitos
          // dependentes); o título é atualizado no mesmo ato.
          const target = serverState.commitments.find((c) => c.id === cmd.commitmentId);
          if (!target) {
            return {
              nextState: serverState,
              shouldPersist: false,
              result: { ok: false, xpAwarded: 0, error: 'Compromisso não encontrado.' },
            };
          }
          if (target.status !== 'pendente') {
            return {
              nextState: serverState,
              shouldPersist: false,
              result: {
                ok: false,
                xpAwarded: 0,
                error: `Compromisso "${target.title}" já está ${target.status}; não pode ser editado.`,
              },
            };
          }
          const nextTitle = typeof cmd.title === 'string' ? cmd.title.trim().slice(0, 140) : '';
          const titleChanged = nextTitle.length > 0 && nextTitle !== target.title;
          const effDate = cmd.date ?? target.date;
          const effEndDate = cmd.endDate ?? target.endDate;
          const effStart = cmd.startTime ?? target.startTime;
          const effEnd = cmd.endTime ?? target.endTime;
          const scheduleChanged =
            effDate !== target.date ||
            effEndDate !== target.endDate ||
            effStart !== target.startTime ||
            effEnd !== target.endTime;
          if (cmd.date !== undefined) {
            const dateCheck = validateOperationalDate({
              date: cmd.date,
              activeDate: serverState.activeDate,
              timeZone: serverState.timezone,
              allowFuture: true,
            });
            if (!dateCheck.ok) {
              throw new CommandValidationError(dateCheck.error, 400);
            }
          }
          if (!titleChanged && !scheduleChanged && cmd.clearTime !== true) {
            const result = { ok: true, xpAwarded: 0, message: `Nenhuma alteração em "${target.title}".` };
            return { nextState: serverState, shouldPersist: false, result, idempotencyResult: makeIdemResult(result) };
          }
          let working = serverState;
          if (scheduleChanged || cmd.clearTime === true) {
            const cascaded = cancelOrRescheduleCommitmentWithCascade(working, {
              commitmentId: target.id,
              action: 'reschedule',
              nextDate: cmd.date,
              nextEndDate: cmd.endDate,
              nextStartTime: cmd.startTime,
              nextEndTime: cmd.endTime,
              clearTime: cmd.clearTime === true,
              reason: 'Editado pelo usuário no Percurso',
            });
            if (!cascaded.ok) {
              return {
                nextState: serverState,
                shouldPersist: false,
                result: { ok: false, xpAwarded: 0, error: cascaded.message },
              };
            }
            working = cascaded.nextState;
          }
          if (titleChanged) {
            working = appendDecisionAudit(
              {
                ...working,
                commitments: working.commitments.map((c) =>
                  c.id === target.id ? { ...c, title: nextTitle } : c,
                ),
              },
              {
                toolName: 'edit_commitment',
                humanLabel: 'Compromisso editado no Percurso',
                summary: `"${target.title}" renomeado para "${nextTitle}".`,
                ok: true,
                timestamp: nowIso,
                xpAwarded: 0,
              },
            );
          }
          const edited = working.commitments.find((c) => c.id === target.id);
          const result = {
            ok: true,
            xpAwarded: 0,
            message: `Compromisso "${edited?.title ?? target.title}" atualizado no Percurso (${edited?.date ?? effDate}).`,
          };
          return {
            nextState: stampKey(working),
            shouldPersist: true,
            result,
            idempotencyResult: makeIdemResult(result),
          };
        }

        case 'toggle_commitment': {
          const target = serverState.commitments.find((c) => c.id === cmd.commitmentId);
          if (!target) {
            return {
              nextState: serverState,
              shouldPersist: false,
              result: { ok: false, xpAwarded: 0, error: 'Compromisso não encontrado.' },
            };
          }
          const nextStatus = target.status === 'concluido' ? 'pendente' : 'concluido';
          // FECHAMENTO (Contrato §05/§06.4): concluir pela interface
          // direta aplica os MESMOS efeitos do card de encerramento
          // confirmado no chat — salvar é a autorização, sem segundo card.
          if (nextStatus === 'concluido') {
            const closed = closeCommitmentWithEffects(serverState, target.id);
            if (!closed.ok) {
              return {
                nextState: serverState,
                shouldPersist: false,
                result: { ok: false, xpAwarded: 0, error: closed.message },
              };
            }
            const closeResult = { ok: true, xpAwarded: 0, message: closed.message };
            return {
              nextState: stampKey(closed.nextState),
              shouldPersist: true,
              result: closeResult,
              idempotencyResult: makeIdemResult(closeResult),
            };
          }
          const updated: GutoState = {
            ...serverState,
            commitments: serverState.commitments.map((c) =>
              c.id === cmd.commitmentId ? { ...c, status: nextStatus } : c,
            ),
          };
          const result = { ok: true, xpAwarded: 0, message: `Compromisso marcado como ${nextStatus}.` };
          return {
            nextState: stampKey(updated),
            shouldPersist: true,
            result,
            idempotencyResult: makeIdemResult(result),
          };
        }

        case 'cancel_or_delete_commitment': {
          const cascaded = cancelOrRescheduleCommitmentWithCascade(serverState, {
            commitmentId: cmd.commitmentId,
            action: 'cancel',
            reason: cmd.reason ?? 'Removido pelo usuário no Percurso',
          });
          if (!cascaded.ok) {
            return {
              nextState: serverState,
              shouldPersist: false,
              result: { ok: false, xpAwarded: 0, error: cascaded.message },
            };
          }
          const finalState = cmd.removeFromList
            ? {
                ...cascaded.nextState,
                commitments: cascaded.nextState.commitments.filter((c) => c.id !== cmd.commitmentId),
              }
            : cascaded.nextState;
          const result = { ok: true, xpAwarded: 0, message: cascaded.message };
          return {
            nextState: stampKey(finalState),
            shouldPersist: true,
            result,
            idempotencyResult: makeIdemResult(result),
          };
        }

        case 'update_calibration': {
          const updated = updateCalibrationProfileAndReevaluate(
            serverState,
            {
              age: cmd.age,
              weightKg: cmd.weightKg,
              heightCm: cmd.heightCm,
              limitations: cmd.limitations,
              dietaryRestrictions: cmd.naoComoText,
              eatsEverything: cmd.eatsEverything,
              confirmPhysicalReadiness: cmd.confirmPhysicalReadiness,
              confirmFoodReadiness: cmd.confirmFoodReadiness,
              interpretedFoodRestrictions: preInterpretedFoodRestrictions?.items,
            },
            'settings',
          );
          const result = { ok: true, xpAwarded: 0, message: 'Calibragem atualizada e reavaliada.' };
          return {
            nextState: stampKey(updated),
            shouldPersist: true,
            result,
            idempotencyResult: makeIdemResult(result),
          };
        }

        case 'resolve_food_restriction': {
          const list = serverState.foodRestrictions ?? [];
          const normNeedle = cmd.idOrRawText.toLowerCase().trim();
          const matched = list.find(
            (i) =>
              i.id === cmd.idOrRawText ||
              i.normalizedTarget.toLowerCase() === normNeedle ||
              i.rawText.toLowerCase().trim() === normNeedle,
          );
          if (!matched) {
            return {
              nextState: serverState,
              shouldPersist: false,
              result: { ok: false, xpAwarded: 0, error: 'Restrição alimentar não encontrada.' },
            };
          }
          const detailed = resolveFoodRestrictionClarificationDetailed({
            existing: list,
            restrictionId: matched.id,
            action: cmd.resolution === 'remove' ? 'retract' : 'confirm',
            resolvedTarget: cmd.canonicalName,
            explicitConfirmation: cmd.confirmRetraction === true,
            retractionReason: cmd.retractionReason,
          });
          if (!detailed.ok) {
            return {
              nextState: serverState,
              shouldPersist: false,
              result: {
                ok: false,
                xpAwarded: 0,
                error:
                  detailed.blockedReason ??
                  'Retratação de restrição protegida exige confirmação explícita e motivo declarado.',
              },
            };
          }
          const nextList = detailed.items;
          const confirmedText = nextList
            .filter((i) => i.status === 'confirmed')
            .map((i) => i.normalizedTarget)
            .join(', ');
          const updated = updateCalibrationProfileAndReevaluate(
            { ...serverState, foodRestrictions: nextList },
            {
              eatsEverything: confirmedText.length === 0,
              dietaryRestrictions: confirmedText || '',
              interpretedFoodRestrictions: nextList,
              allowRetractConfirmed: true,
            },
            'settings',
          );
          const result = { ok: true, xpAwarded: 0, message: 'Restrição alimentar atualizada.' };
          return {
            nextState: stampKey(updated),
            shouldPersist: true,
            result,
            idempotencyResult: makeIdemResult(result),
          };
        }

        case 'add_memory': {
          const mem: MemoryEntry = {
            ...cmd.memory,
            id: cmd.memory.id || generateDeterministicId('mem'),
            content: String(cmd.memory.content || '').trim().slice(0, 400),
          };
          if (!mem.content) {
            return {
              nextState: serverState,
              shouldPersist: false,
              result: { ok: false, xpAwarded: 0, error: 'Conteúdo da memória vazio.' },
            };
          }
          const audited = appendDecisionAudit(
            { ...serverState, memories: [mem, ...serverState.memories] },
            {
              toolName: 'save_memory',
              humanLabel: mem.scope === 'temporary' ? 'Contexto temporário' : 'Memória salva',
              summary: mem.content,
              ok: true,
              timestamp: nowIso,
            },
          );
          const result = { ok: true, xpAwarded: 0, message: 'Memória salva.' };
          return {
            nextState: stampKey(audited),
            shouldPersist: true,
            result,
            idempotencyResult: makeIdemResult(result),
          };
        }

        case 'toggle_pin_memory': {
          const result = { ok: true, xpAwarded: 0, message: 'Fixação da memória atualizada.' };
          return {
            nextState: stampKey({
              ...serverState,
              memories: serverState.memories.map((m) =>
                m.id === cmd.memoryId ? { ...m, pinned: !m.pinned } : m,
              ),
            }),
            shouldPersist: true,
            result,
            idempotencyResult: makeIdemResult(result),
          };
        }

        case 'delete_memory': {
          const result = { ok: true, xpAwarded: 0, message: 'Memória removida.' };
          return {
            nextState: stampKey({
              ...serverState,
              memories: serverState.memories.filter((m) => m.id !== cmd.memoryId),
            }),
            shouldPersist: true,
            result,
            idempotencyResult: makeIdemResult(result),
          };
        }

        case 'toggle_xp_protection': {
          const next: GutoState = {
            ...serverState,
            xpProtection: cmd.active
              ? {
                  active: true,
                  reason: cmd.reason || 'Proteção ativada manualmente na Casa do GUTO.',
                  activatedAt: nowIso,
                  activatedBy: 'user',
                }
              : { active: false },
          };
          const audited = appendDecisionAudit(next, {
            toolName: 'set_xp_protection',
            humanLabel: 'Proteção de XP',
            summary: cmd.active
              ? `Reserva protegida (${cmd.reason || 'sem ganho nem perda de XP'}).`
              : 'Proteção de XP encerrada.',
            ok: true,
            timestamp: nowIso,
          });
          const result = {
            ok: true,
            xpAwarded: 0,
            message: cmd.active ? 'Proteção ativada.' : 'Proteção encerrada.',
          };
          return {
            nextState: stampKey(audited),
            shouldPersist: true,
            result,
            idempotencyResult: makeIdemResult(result),
          };
        }

        case 'update_settings': {
          const s = cmd.settings;
          const nextSettings: GoalSettings = {
            ...serverState.settings,
            userName:
              typeof s.userName === 'string' && s.userName.trim()
                ? s.userName.trim().slice(0, 60)
                : serverState.settings.userName,
            objective: s.objective ?? serverState.settings.objective,
            dailyCalories:
              typeof s.dailyCalories === 'number' && Number.isFinite(s.dailyCalories)
                ? Math.max(1000, Math.min(6000, Math.round(s.dailyCalories)))
                : serverState.settings.dailyCalories,
            proteinGrams:
              typeof s.proteinGrams === 'number' && Number.isFinite(s.proteinGrams)
                ? Math.max(40, Math.min(400, Math.round(s.proteinGrams)))
                : serverState.settings.proteinGrams,
            carbsGrams:
              typeof s.carbsGrams === 'number' && Number.isFinite(s.carbsGrams)
                ? Math.max(20, Math.min(800, Math.round(s.carbsGrams)))
                : serverState.settings.carbsGrams,
            fatGrams:
              typeof s.fatGrams === 'number' && Number.isFinite(s.fatGrams)
                ? Math.max(20, Math.min(250, Math.round(s.fatGrams)))
                : serverState.settings.fatGrams,
            waterMl:
              typeof s.waterMl === 'number' && Number.isFinite(s.waterMl)
                ? Math.max(1000, Math.min(8000, Math.round(s.waterMl)))
                : serverState.settings.waterMl,
            preferredWorkoutWindow:
              typeof s.preferredWorkoutWindow === 'string' && s.preferredWorkoutWindow.trim()
                ? s.preferredWorkoutWindow.trim().slice(0, 40)
                : serverState.settings.preferredWorkoutWindow,
            gymEnvironment:
              typeof s.gymEnvironment === 'string' && s.gymEnvironment.trim()
                ? s.gymEnvironment.trim().slice(0, 80)
                : serverState.settings.gymEnvironment,
            theme: s.theme ?? serverState.settings.theme,
            voiceEnabled:
              typeof s.voiceEnabled === 'boolean'
                ? s.voiceEnabled
                : serverState.settings.voiceEnabled,
            language: s.language ?? serverState.settings.language,
          };
          const result = { ok: true, xpAwarded: 0, message: 'Preferências salvas.' };
          return {
            nextState: stampKey({
              ...serverState,
              settings: nextSettings,
              duoName:
                typeof cmd.duoName === 'string' && cmd.duoName.trim()
                  ? cmd.duoName.trim().slice(0, 60)
                  : serverState.duoName,
            }),
            shouldPersist: true,
            result,
            idempotencyResult: makeIdemResult(result),
          };
        }

        case 'update_onboarding': {
          // Invite gate (structural): the provisional pre-account state
          // ('pending-onboarding') has NOT redeemed an invite code and has no
          // real account, so it can never reach the final activation step (6)
          // nor complete activation. Earlier steps are local pre-account
          // collection and are not blocked here.
          const reachesFinalActivationStep =
            cmd.step === 6 ||
            (Boolean(cmd.calibration && cmd.objective) && (cmd.step ?? 6) === 6);
          if (
            serverState.access.userId === 'pending-onboarding' &&
            reachesFinalActivationStep
          ) {
            return {
              nextState: serverState,
              shouldPersist: false,
              result: {
                ok: false,
                xpAwarded: 0,
                error:
                  'Ativação final exige o resgate do código de convite e a criação da conta: o estado provisório (pending-onboarding) não pode avançar para a etapa 6.',
                message:
                  'Ativação final exige o resgate do código de convite e a criação da conta: o estado provisório (pending-onboarding) não pode avançar para a etapa 6.',
              },
            };
          }
          let next: GutoState = serverState;
          if (cmd.replayActivation) {
            next = {
              ...next,
              activation: { ...next.activation, completed: false, currentStep: 1 },
            };
          }
          if (cmd.language) {
            next = {
              ...next,
              settings: { ...next.settings, language: cmd.language },
            };
          }
          if (cmd.consentAccepted) {
            next = {
              ...next,
              activation: {
                ...next.activation,
                healthDataAccepted: true,
                termsAccepted: true,
                consentAcceptedAt: nowIso,
                currentStep: cmd.step ?? 4,
              },
            };
          }
          if (typeof cmd.userName === 'string' && cmd.userName.trim()) {
            next = {
              ...next,
              settings: { ...next.settings, userName: cmd.userName.trim().slice(0, 60) },
              activation: { ...next.activation, currentStep: cmd.step ?? 5 },
            };
          }
          if (cmd.calibration && cmd.objective) {
            next = applyInitialCalibration(next, cmd.calibration, cmd.objective);
            if (preInterpretedFoodRestrictions && preInterpretedFoodRestrictions.items.length > 0) {
              next = updateCalibrationProfileAndReevaluate(
                next,
                {
                  dietaryRestrictions: cmd.calibration.dietaryRestrictions,
                  eatsEverything: cmd.calibration.eatsEverything,
                  interpretedFoodRestrictions: preInterpretedFoodRestrictions.items,
                },
                'calibration',
              );
            }
            next = {
              ...next,
              activation: { ...next.activation, currentStep: cmd.step ?? 6 },
            };
          } else if (cmd.step) {
            next = {
              ...next,
              activation: { ...next.activation, currentStep: cmd.step },
            };
          }
          const result = { ok: true, xpAwarded: 0, message: 'Ativação atualizada.' };
          return {
            nextState: stampKey(next),
            shouldPersist: true,
            result,
            idempotencyResult: makeIdemResult(result),
          };
        }
      }
    },
  });

  // If the DB transaction itself intercepted a concurrent duplicate replay, return the
  // stored ORIGINAL operation result distinct from the current Duo state.
  if (outcome.idempotentReplayFromTx) {
    const orig = outcome.originalResultFromTx ?? null;
    return {
      ok: orig ? orig.ok : true,
      persisted: false,
      idempotentReplay: true,
      originalResult: orig,
      state: outcome.state,
      xpAwarded: orig ? orig.xpAwarded : 0,
      message: orig?.message ?? 'Comando já aplicado anteriormente (idempotente).',
      error: orig?.error,
      attempts: outcome.attempts,
    };
  }

  return {
    ok: outcome.result.ok,
    persisted: outcome.persisted,
    idempotentReplay: outcome.result.idempotentReplay,
    originalResult: outcome.result.originalResult,
    state: outcome.state,
    xpAwarded: outcome.result.xpAwarded,
    message: outcome.result.message,
    error: outcome.result.error,
    attempts: outcome.attempts,
  };
}

export interface TransactionalStreamEvent {
  event: 'phase' | 'action' | 'delta' | 'done' | 'error';
  data: Record<string, unknown>;
}

export interface TurnActionExecutionInput {
  toolName: string;
  /** CONTR-02: operação efetiva de uma superfície fundida; recibos e classificação seguem este nome quando presente. */
  effectiveToolName?: string;
  ok: boolean;
  outcomeKind?: OfficialActionOutcomeKind;
  summary?: string;
  error?: string;
  data?: Record<string, unknown>;
  changes?: OfficialActionFieldChange[];
}

export interface TransactionalTurnPayload {
  reply: string;
  /** V2 post-commit retention payload (consolidacao 2026-12-11): executed by the transactional core ONLY after the official commit is confirmed. */
  pendingMemoryRetention?: {
    userId: string;
    operationalDate: string;
    sourceTurnId?: string;
    messages: Array<{ role: 'user' | 'assistant'; content: string }>;
    metadata?: Record<string, unknown>;
  };
  userMessage?: string;
  history?: Array<{ role: 'user' | 'guto'; content: string }>;
  nextState: GutoState;
  actions:
    | ExecutedToolAudit[]
    | Array<{
        toolName?: string;
        humanLabel?: string;
        summary?: string;
        ok?: boolean;
        outcomeKind?: OfficialActionOutcomeKind;
        error?: string;
        timestamp?: string;
        xpAwarded?: number;
      }>;
  actionExecutions?: TurnActionExecutionInput[];
  createdProposals: PendingProposal[] | unknown[];
  modelsUsed: string[];
  latencyMs: number;
  groundedTurnProtocol?: boolean;
  requestedOfficialReads?: OfficialReadView[];
  contextualDialogue?: string;
  stageTimingsMs?: Record<string, number>;
  officialOutcome?: TurnOfficialOutcome;
  /** V2 Brain only: preserve GUTO's natural friend speech while still computing all official receipts. */
  preserveNaturalVoice?: boolean;
}

const TRANSACTIONAL_WRITE_TOOLS = new Set([
  'adapt_today_workout',
  'complete_today_workout',
  'complete_official_mission',
  'cancel_or_reschedule_commitment',
  'resolve_pending_proposal',
  'resolve_food_restriction',
  'update_calibration_profile',
  'evaluate_exercise_progression',
  'record_operational_fact',
  'record_relational_memory',
  'record_temporary_context',
  'log_daily_intake',
  'set_xp_protection',
  'resolve_commitment_status',
]);

const TRANSACTIONAL_PROPOSAL_TOOLS = new Set([
  'propose_weekly_plan_adjustment',
  'propose_commitment_change',
  'propose_official_diet_change',
  'propose_permanent_memory_or_setting',
  'propose_safety_readiness_confirmation',
]);

/**
 * CONTR-08: domínios de mutação que um recibo verificado sustenta. A
 * correspondência afirmação↔recibo é por domínio — água registrada não
 * sustenta afirmação sobre treino; proposta confirmada sustenta o domínio
 * do tipo da proposta resolvida.
 */
const TOOL_CLAIM_DOMAINS: Record<string, MutationClaimDomain[]> = {
  cancel_or_reschedule_commitment: ['agenda'],
  resolve_commitment_status: ['agenda'],
  adapt_today_workout: ['workout'],
  complete_today_workout: ['workout'],
  complete_official_mission: ['workout', 'xp'],
  evaluate_exercise_progression: ['workout'],
  resolve_food_restriction: ['diet'],
  record_relational_memory: ['memory'],
  record_temporary_context: ['memory'],
  set_xp_protection: ['xp'],
  record_operational_fact: ['diet', 'memory', 'workout'],
  update_calibration_profile: ['diet', 'workout'],
};

function proposalTypeClaimDomains(type: string): MutationClaimDomain[] {
  switch (type) {
    case 'schedule_commitment':
    case 'reschedule_commitment':
    case 'close_commitment':
      return ['agenda'];
    case 'update_weekly_plan':
    case 'adapt_today_workout':
      return ['workout'];
    case 'update_official_diet':
      return ['diet'];
    case 'update_calibration_profile':
      return ['memory', 'diet', 'workout'];
    case 'permanent_memory_or_setting':
      return ['memory'];
    case 'safety_readiness_confirmation':
      return ['diet', 'workout'];
    default:
      return [];
  }
}

const WORKOUT_DOMAIN_OPERATION_TOOLS = new Set([
  'adapt_today_workout',
  'find_exercise_alternatives',
  'get_workout_context',
  'lookup_exercise_catalog',
  'get_imported_routine',
  'evaluate_exercise_progression',
  'complete_today_workout',
]);

const EXERCISE_TOKEN_STOPWORDS = new Set([
  'com', 'sem', 'para', 'por', 'na', 'no', 'nas', 'nos', 'de', 'do', 'da', 'dos', 'das',
  'con', 'per', 'nel', 'nella', 'su', 'di', 'del', 'della',
  'with', 'for', 'on', 'in', 'of', 'the', 'and', 'to',
  'barra', 'halter', 'halteres', 'maquina', 'cabo', 'banco', 'bilanciere', 'manubri', 'barbell', 'dumbbell', 'machine', 'cable', 'flat', 'reto', 'piana',
]);

function textReferencesTodaySessionExercise(state: GutoState, text?: string): boolean {
  const raw = text?.trim() ?? '';
  if (!raw) return false;
  if (state.workout.status === 'descanso' || state.workout.exercises.length === 0) return false;

  const normMsg = normalizeText(raw);
  if (!normMsg) return false;
  const msgWords = new Set(normMsg.split(' ').filter(Boolean));

  for (const ex of state.workout.exercises) {
    const candidateNames = new Set<string>();
    if (ex.name) candidateNames.add(ex.name);
    if (ex.adaptedFromName) candidateNames.add(ex.adaptedFromName);
    const cat =
      (ex.catalogId ? getCatalogById(ex.catalogId) : null) ??
      (ex.kbId ? getCatalogById(ex.kbId) : null);
    if (cat) {
      candidateNames.add(cat.canonicalNamePt);
      candidateNames.add(cat.namesByLanguage['pt-BR']);
      candidateNames.add(cat.namesByLanguage['it-IT']);
      candidateNames.add(cat.namesByLanguage['en-US']);
      for (const a of cat.aliasesByLanguage['pt-BR'] ?? []) candidateNames.add(a);
      for (const a of cat.aliasesByLanguage['it-IT'] ?? []) candidateNames.add(a);
      for (const a of cat.aliasesByLanguage['en-US'] ?? []) candidateNames.add(a);
    }

    for (const name of candidateNames) {
      const normName = normalizeText(name);
      if (!normName) continue;
      if (normMsg.includes(normName)) return true;
      const headWords = normName
        .split(' ')
        .filter((w) => w.length >= 4 && !EXERCISE_TOKEN_STOPWORDS.has(w));
      if (headWords.length > 0 && msgWords.has(headWords[0])) {
        return true;
      }
    }
  }
  return false;
}

const WORKOUT_CONSULTATION_TOOLS = new Set([
  'find_exercise_alternatives',
  'get_workout_context',
  'lookup_exercise_catalog',
  'get_imported_routine',
]);

function previousTurnHadOpenWorkoutContext(
  preState: GutoState,
  history?: Array<{ role: 'user' | 'guto'; content: string }>,
): boolean {
  if (preState.workout.status === 'descanso' || preState.workout.exercises.length === 0) {
    return false;
  }
  const existingMsgs = Array.isArray(preState.messages) ? preState.messages : [];
  const lastGutoMsg = [...existingMsgs].reverse().find((m) => m.role === 'guto');
  if (lastGutoMsg) {
    const hadOpenConsultation =
      (lastGutoMsg.actions ?? []).some((a) => WORKOUT_CONSULTATION_TOOLS.has(a.toolName)) &&
      lastGutoMsg.officialOutcome?.kind !== 'verified_mutation';
    if (hadOpenConsultation) return true;
    if (
      lastGutoMsg.officialOutcome?.kind !== 'verified_mutation' &&
      textReferencesTodaySessionExercise(preState, lastGutoMsg.content)
    ) {
      return true;
    }
  }
  const lastHistoryGuto = Array.isArray(history)
    ? [...history].reverse().find((h) => h.role === 'guto')
    : undefined;
  if (lastHistoryGuto && textReferencesTodaySessionExercise(preState, lastHistoryGuto.content)) {
    return true;
  }
  return false;
}

export function buildOfficialWorkoutSwapConfirmationLine(
  lang: AppLanguage,
  receipt: VerifiedWorkoutSwapReceipt,
): string {
  const needsManualLoad = Boolean(receipt.loadRequiresManualAdjustment) || receipt.appliedWeightKg <= 0;
  if (needsManualLoad) {
    if (lang === 'it-IT') {
      return `Cambio applicato alla sessione di oggi: ${receipt.originalExerciseName} → ${receipt.replacementExerciseName}. Essendo cambiato l'attrezzo, non ho prescritto un carico numerico automatico: regolalo in sicurezza durante la sessione o conferma con il professionista. Piano settimanale preservato.`;
    }
    if (lang === 'en-US') {
      return `Swap applied to today's session: ${receipt.originalExerciseName} → ${receipt.replacementExerciseName}. Because the equipment changed, I didn't auto-prescribe a numeric load — adjust it safely in session or confirm with your coach. Weekly plan preserved.`;
    }
    return `Troca aplicada na sessão de hoje: ${receipt.originalExerciseName} → ${receipt.replacementExerciseName}. Como mudou o equipamento, não prescrevi carga numérica automática — ajuste na sessão com segurança ou confirme com o profissional. Plano semanal preservado.`;
  }
  const weightPart = ` (${receipt.appliedWeightKg} kg)`;
  if (lang === 'it-IT') {
    return `Cambio applicato alla sessione di oggi: ${receipt.originalExerciseName} → ${receipt.replacementExerciseName}${weightPart}. Piano settimanale preservato.`;
  }
  if (lang === 'en-US') {
    return `Swap applied to today's session: ${receipt.originalExerciseName} → ${receipt.replacementExerciseName}${weightPart}. Weekly plan preserved.`;
  }
  return `Troca aplicada na sessão de hoje: ${receipt.originalExerciseName} → ${receipt.replacementExerciseName}${weightPart}. Plano semanal preservado.`;
}

export function buildOfficialMutationNotAppliedLine(
  lang: AppLanguage,
  // A razão interna (erro de validação do executor) NUNCA vai ao usuário:
  // o parâmetro existe só para compatibilidade dos chamadores e é ignorado.
  _reason?: string,
): string {
  if (lang === 'it-IT') {
    return `Non è stato possibile confermare questa modifica nello stato ufficiale. Nessuna modifica è stata applicata.`;
  }
  if (lang === 'en-US') {
    return `Couldn't confirm that change in the official state. Nothing was changed.`;
  }
  return `Não foi possível confirmar essa alteração no estado oficial. Nada foi alterado.`;
}

/**
 * FIX-B (auditoria sobre 4ed9f37): a linha genérica "Nada foi alterado" saía
 * mesmo quando o turno tinha mutação oficialmente verificada — apagando da
 * resposta uma operação real. A resposta distingue as três classes:
 * realizadas (recibos oficiais), pendentes (linha do card) e não aplicadas
 * (a outra alteração mencionada). Sem nada verificado nem pendente, a linha
 * genérica permanece exata.
 */
export function buildScopedOutcomeReply(
  lang: AppLanguage,
  appliedSummaries: string[],
  pendingProposals: unknown[],
): string {
  const verified = appliedSummaries.map((x) => (x ?? '').trim()).filter(Boolean);
  if (verified.length === 0 && pendingProposals.length === 0) {
    return buildOfficialMutationNotAppliedLine(lang);
  }
  const parts = [...verified];
  if (pendingProposals.length > 0) {
    parts.push(buildOfficialPendingProposalReply(lang, pendingProposals));
  }
  parts.push(
    lang === 'it-IT'
      ? 'L’altra modifica menzionata non è stata applicata.'
      : lang === 'en-US'
        ? 'The other change mentioned was not applied.'
        : 'A outra alteração mencionada não foi aplicada.',
  );
  return parts.join(' ');
}

function formatLocalizedFoodTarget(target: string, lang: AppLanguage): string {
  const key = target.trim().toLowerCase();
  const labels: Record<string, { 'pt-BR': string; 'it-IT': string; 'en-US': string }> = {
    egg: { 'pt-BR': 'ovo', 'it-IT': 'uova', 'en-US': 'egg' },
    ovo: { 'pt-BR': 'ovo', 'it-IT': 'uova', 'en-US': 'egg' },
    milk_protein: { 'pt-BR': 'proteína do leite', 'it-IT': 'proteine del latte', 'en-US': 'milk protein' },
    milk: { 'pt-BR': 'leite', 'it-IT': 'latte', 'en-US': 'milk' },
    lactose: { 'pt-BR': 'lactose', 'it-IT': 'lattosio', 'en-US': 'lactose' },
    gluten: { 'pt-BR': 'glúten', 'it-IT': 'glutine', 'en-US': 'gluten' },
    peanut: { 'pt-BR': 'amendoim', 'it-IT': 'arachidi', 'en-US': 'peanut' },
    soy: { 'pt-BR': 'soja', 'it-IT': 'soia', 'en-US': 'soy' },
    shellfish: { 'pt-BR': 'frutos do mar', 'it-IT': 'crostacei', 'en-US': 'shellfish' },
  };
  return labels[key]?.[lang] ?? target;
}

export function buildOfficialFoodPendingClarificationReply(
  lang: AppLanguage,
  postState: GutoState,
): string {
  const confirmed = (postState.foodRestrictions ?? [])
    .filter((r) => r.status === 'confirmed')
    .map((r) => formatLocalizedFoodTarget(r.normalizedTarget || r.rawText, lang));
  const uniqueConfirmed = Array.from(new Set(confirmed.filter(Boolean)));
  const pending = getPendingFoodClarifications(postState.foodRestrictions);
  const pendingLabels = pending.map((p) => `"${p.rawText}"`).join(', ');
  const dietSafety = evaluateDietPlanSafetyStatus(postState);

  if (lang === 'it-IT') {
    const confPart = uniqueConfirmed.length > 0 ? `Ho registrato: ${uniqueConfirmed.join(', ')}. ` : '';
    const blockPart = dietSafety.suspended ? 'Il piano alimentare attuale resta in blocco preventivo. ' : '';
    return `${confPart}${blockPart}Per non sbagliare, ${pendingLabels} si riferisce a quale di questi alimenti (o a entrambi)?`;
  }
  if (lang === 'en-US') {
    const confPart = uniqueConfirmed.length > 0 ? `I recorded: ${uniqueConfirmed.join(', ')}. ` : '';
    const blockPart = dietSafety.suspended ? 'Your current meal plan remains on preventive hold. ' : '';
    return `${confPart}${blockPart}Just to be exact, which of those foods (or both) does ${pendingLabels} apply to?`;
  }
  const confPart = uniqueConfirmed.length > 0 ? `Registrei: ${uniqueConfirmed.join(', ')}. ` : '';
  const blockPart = dietSafety.suspended ? 'A dieta atual segue em bloqueio preventivo. ' : '';
  return `${confPart}${blockPart}Para não atribuir errado, ${pendingLabels} se refere a qual desses alimentos (ou a ambos)?`;
}

export function buildOfficialWorkoutContextReply(
  lang: AppLanguage,
  postState: GutoState,
): string {
  const workout = postState.workout;
  const official = projectOfficialWorkoutStatus(postState);
  if (official.status !== 'rest' && official.status !== 'completed' && official.status !== 'executable') {
    const { title, time, minutes, reason } = official;
    const when = time ? ` (${time}, ${minutes} min)` : '';
    return lang === 'it-IT'
      ? `Allenamento previsto: ${title}${when}, non eseguibile ora. ${reason ?? ''}`.trim()
      : lang === 'en-US'
        ? `Planned workout: ${title}${when}, not available to start now. ${reason ?? ''}`.trim()
        : `Treino previsto: ${title}${when}, não pode ser iniciado agora. ${reason ?? ''}`.trim();
  }
  if (official.status === 'rest') {
    if (lang === 'it-IT') return `Oggi è giorno di riposo (${workout.title}). Nessuna modifica è stata applicata.`;
    if (lang === 'en-US') return `Today is a rest day (${workout.title}). Nothing was changed.`;
    return `Hoje é dia de descanso (${workout.title}). Nenhuma alteração foi feita.`;
  }
  const exerciseSummaries = workout.exercises.map((ex) => {
    const weight = ex.sets.find((s) => !s.completed)?.weightKg ?? ex.sets[0]?.weightKg ?? 0;
    const reps = ` · ${ex.sets.map((set) => set.reps).join("/")}`;
    const loadStr =
      weight > 0
        ? ` (${weight} kg)`
        : ex.adaptedFromName
          ? lang === 'it-IT'
            ? ' (carico da regolare in sessione)'
            : lang === 'en-US'
              ? ' (load to adjust in session)'
              : ' (carga a ajustar na sessão)'
          : '';
    if (ex.adaptedFromName) {
      if (lang === 'it-IT') return `${ex.name}${loadStr}${reps} [al posto di ${ex.adaptedFromName}]`;
      if (lang === 'en-US') return `${ex.name}${loadStr}${reps} [replacing ${ex.adaptedFromName}]`;
      return `${ex.name}${loadStr}${reps} [no lugar de ${ex.adaptedFromName}]`;
    }
    return `${ex.name}${loadStr}${reps}`;
  });
  const timePart = workout.scheduledTime ? ` (${workout.scheduledTime}, ${workout.durationMin} min)` : ` (${workout.durationMin} min)`;
  if (lang === 'it-IT') {
    return `Sessione ufficiale di oggi — ${workout.title}${timePart}: ${exerciseSummaries.join(', ')}. Nessun nuovo cambio è stato applicato in questo turno.`;
  }
  if (lang === 'en-US') {
    return `Today's official session — ${workout.title}${timePart}: ${exerciseSummaries.join(', ')}. No new change was applied in this turn.`;
  }
  return `Sessão oficial de hoje — ${workout.title}${timePart}: ${exerciseSummaries.join(', ')}. Nenhuma nova troca foi aplicada neste turno.`;
}

export interface HistoricalWorkoutReadData {
  date: string;
  found: boolean;
  session: {
    title: string;
    status: string;
    durationMin: number;
    adapted?: boolean;
    adaptationSummary?: string | null;
  } | null;
  feedback?: Array<{
    exerciseName: string;
    difficulty?: string | null;
    cause?: string | null;
    pain?: unknown;
    painRegion?: string | null;
    sets?: Array<{ loadKg: number; reps: number; completed: boolean }>;
  }>;
  mission?: { type: string; status: string; xpDelta: number } | null;
}

/**
 * FECHAMENTO (auditoria sobre 6024daf): renderização oficial da consulta de
 * treino ENDEREÇADA POR DATA (D2). A leitura devolvia a sessão certa, mas a
 * resposta final montava sempre o treino de hoje. Como no FIX-A da dieta, a
 * renderização usa a data e os dados da leitura executada — sessão daquela
 * data ou ausência explícita, nunca o presente no lugar do passado.
 */
const MISSION_STATUS_LABELS: Record<string, { pt: string; en: string; it: string }> = {
  PARTIAL: { pt: 'parcial', en: 'partial', it: 'parziale' },
  INTERRUPTED: { pt: 'interrompida', en: 'interrupted', it: 'interrotta' },
  COMPLETED: { pt: 'concluída', en: 'completed', it: 'completata' },
  FAILED: { pt: 'não concluída', en: 'not completed', it: 'non completata' },
  PROTECTED: { pt: 'protegida', en: 'protected', it: 'protetta' },
  OPEN: { pt: 'em aberto', en: 'open', it: 'aperta' },
};

export function buildOfficialHistoricalWorkoutReply(
  lang: AppLanguage,
  data: HistoricalWorkoutReadData,
): string {
  const date = data.date;
  // JRN-03: a leitura representa CONJUNTAMENTE a sessao arquivada, o
  // desfecho oficial da missao do dia e o feedback existente. Fato valido
  // nao e descartado so porque nao existe sessao concluida no historico:
  // missao parcial/interrompida e feedback de dor sao a historia daquele
  // dia. Ausencia so e declarada quando nada disso existe.
  const mission = data.mission?.type === 'WORKOUT' ? data.mission : null;
  const feedbackCount = (data.feedback ?? []).length;
  if (!data.found || (!data.session && !mission && feedbackCount === 0)) {
    return lang === 'it-IT'
      ? `Il ${date} non c’è nessuna sessione registrata.`
      : lang === 'en-US'
        ? `No workout was recorded on ${date}.`
        : `Em ${date} não há registro de treino.`;
  }
  const s = data.session;
  const adaptedPart = s?.adapted
    ? lang === 'it-IT'
      ? ', sessione adattata'
      : lang === 'en-US'
        ? ', adapted session'
        : ', sessão adaptada'
    : '';
  const missionStatusLabel = mission
    ? (MISSION_STATUS_LABELS[mission.status]?.[
        lang === 'it-IT' ? 'it' : lang === 'en-US' ? 'en' : 'pt'
      ] ?? mission.status)
    : '';
  const missionClause = mission
    ? lang === 'it-IT'
      ? `Missione ufficiale del giorno: ${missionStatusLabel} (${mission.xpDelta} XP).`
      : lang === 'en-US'
        ? `Official mission for the day: ${missionStatusLabel} (${mission.xpDelta} XP).`
        : `Missão oficial do dia: ${missionStatusLabel} (${mission.xpDelta} XP).`
    : '';
  let head: string;
  if (s) {
    head =
      lang === 'it-IT'
        ? `Il ${date}: "${s.title}" (${s.status}, ${s.durationMin} min${adaptedPart}).`
        : lang === 'en-US'
          ? `On ${date}: "${s.title}" (${s.status}, ${s.durationMin} min${adaptedPart}).`
          : `Em ${date}: "${s.title}" (${s.status}, ${s.durationMin} min${adaptedPart}).`;
    if (mission && mission.status !== 'COMPLETED') head = `${head} ${missionClause}`;
  } else if (mission) {
    head =
      lang === 'it-IT'
        ? `Il ${date}: allenamento con esito ufficiale ${missionStatusLabel} (${mission.xpDelta} XP), senza sessione archiviata nello storico.`
        : lang === 'en-US'
          ? `On ${date}: workout officially closed as ${missionStatusLabel} (${mission.xpDelta} XP), with no session archived in the history.`
          : `Em ${date}: treino com desfecho oficial ${missionStatusLabel} (${mission.xpDelta} XP), sem sessão arquivada no histórico.`;
  } else {
    head =
      lang === 'it-IT'
        ? `Il ${date}: nessuna sessione archiviata nello storico, ma c'è feedback di allenamento registrato quel giorno.`
        : lang === 'en-US'
          ? `On ${date}: no session archived in the history, but workout feedback was recorded that day.`
          : `Em ${date}: sem sessão arquivada no histórico, mas há feedback de treino registrado nesse dia.`;
  }
  const feedback = (data.feedback ?? []).map((f) => {
    const sets = (f.sets ?? []).map((set) => `${set.loadKg} kg×${set.reps}`).join(', ');
    const extras = [
      f.difficulty ? String(f.difficulty) : null,
      typeof f.pain === 'string' && f.pain ? f.pain : null,
      f.painRegion ? String(f.painRegion) : null,
    ]
      .filter(Boolean)
      .join(', ');
    return `${f.exerciseName}${sets ? ` — ${sets}` : ''}${extras ? ` (${extras})` : ''}`;
  });
  if (!feedback.length) return head;
  const label = lang === 'it-IT' ? 'Feedback' : lang === 'en-US' ? 'Feedback' : 'Feedback';
  return `${head} ${label}: ${feedback.join('; ')}.`;
}

const PENDING_CONFIRMATION_CUE_RE =
  /\b(?:card|confirm|conferm|proposta|proposal|aprova|approva|accept|accett|aguard|attesa|await|pending|pendente|basta\s+confirmar|clic|toccar|tap)\b/i;

/**
 * Portão universal recuperado de `GUTOO/guto-backend/src/v3/flow.ts` (`hasUnexecutedMutationClaim`):
 * detecta qualquer afirmação de mutação concluída (agenda, carga, repetições, dieta, hidratação,
 * restrições, XP ou prescrição) quando nenhuma mutação oficial foi persistida.
 */
function replyFalselyClaimsUnexecutedMutation(reply: string, allowPendingCardCue: boolean): boolean {
  const norm = normalizeText(reply);
  if (!norm) return false;
  if (allowPendingCardCue && PENDING_CONFIRMATION_CUE_RE.test(norm)) return false;
  return hasUnexecutedMutationClaim(reply, false);
}

const WEEKDAY_MENTION_MAP: Array<{ dow: number; re: RegExp }> = [
  { dow: 0, re: /\b(?:domingo|sunday|domenica)\b/i },
  { dow: 1, re: /\b(?:segunda(?:-feira)?|monday|lunedi)\b/i },
  { dow: 2, re: /\b(?:terca(?:-feira)?|tuesday|martedi)\b/i },
  { dow: 3, re: /\b(?:quarta(?:-feira)?|wednesday|mercoledi)\b/i },
  { dow: 4, re: /\b(?:quinta(?:-feira)?|thursday|giovedi)\b/i },
  { dow: 5, re: /\b(?:sexta(?:-feira)?|friday|venerdi)\b/i },
  { dow: 6, re: /\b(?:sabado|saturday|sabato)\b/i },
];

const WORKOUT_DURATION_CONTEXT_RE =
  /\b(?:treino|sessao|ficha|workout|session|allenamento|seduta|scheda)\b/i;

function detectContradictedWorkoutDuration(
  reply: string,
  postState: GutoState,
): {
  contradicted: boolean;
  claimedMinutes: number;
  officialMinutes: number;
  sessionTitle: string;
} | null {
  const norm = normalizeText(reply);
  if (!norm || !WORKOUT_DURATION_CONTEXT_RE.test(norm)) return null;

  const matches = [...norm.matchAll(/\b(\d{1,3})\s*(?:min(?:utos?|utes?|uti)?)\b/gi)];
  if (matches.length === 0) return null;
  const mentionedMinutes = matches
    .map((m) => Number(m[1]))
    .filter((n) => Number.isFinite(n) && n >= 5 && n <= 180);
  if (mentionedMinutes.length === 0) return null;

  const mentionedDows = WEEKDAY_MENTION_MAP.filter((w) => w.re.test(norm)).map((w) => w.dow);
  const todayDow = new Date(`${postState.activeDate}T12:00:00Z`).getUTCDay();

  let officialMinutes = 0;
  let baseMinutes = 0;
  let sessionTitle = postState.workout.title;

  if (mentionedDows.length === 1 && mentionedDows[0] !== todayDow) {
    const planDay = postState.weeklyPlan?.days?.find((d) => d.dayOfWeek === mentionedDows[0]);
    if (!planDay || planDay.isRestDay || planDay.exercises.length === 0) return null;
    officialMinutes = planDay.durationMin;
    baseMinutes = planDay.durationMin;
    sessionTitle = planDay.title;
  } else if (postState.workout.status !== 'descanso' && postState.workout.exercises.length > 0) {
    officialMinutes = postState.workout.durationMin;
    baseMinutes = postState.workout.baseDurationMin || postState.workout.durationMin;
    sessionTitle = postState.workout.title;
  } else if (mentionedDows.length === 1) {
    const planDay = postState.weeklyPlan?.days?.find((d) => d.dayOfWeek === mentionedDows[0]);
    if (!planDay || planDay.isRestDay || planDay.exercises.length === 0) return null;
    officialMinutes = planDay.durationMin;
    baseMinutes = planDay.durationMin;
    sessionTitle = planDay.title;
  } else {
    return null;
  }

  if (officialMinutes <= 0) return null;
  if (mentionedMinutes.includes(officialMinutes)) return null;
  const claimed = mentionedMinutes.find((m) => m !== officialMinutes && m !== baseMinutes);
  if (claimed === undefined) return null;

  return {
    contradicted: true,
    claimedMinutes: claimed,
    officialMinutes,
    sessionTitle,
  };
}

function buildOfficialWorkoutDurationCorrectionLine(
  lang: AppLanguage,
  params: { sessionTitle: string; officialMinutes: number },
): string {
  if (lang === 'it-IT') {
    return `Lo stato ufficiale della sessione "${params.sessionTitle}" è di ${params.officialMinutes} min (nessuna modifica è stata applicata).`;
  }
  if (lang === 'en-US') {
    return `Your official session "${params.sessionTitle}" is currently ${params.officialMinutes} min (no change was applied).`;
  }
  return `O estado oficial da sessão "${params.sessionTitle}" segue em ${params.officialMinutes} min (nenhuma alteração foi aplicada).`;
}

export function buildOfficialAlternativesReply(
  lang: AppLanguage,
  altData?: Record<string, unknown>,
): string {
  const source = typeof altData?.sourceExercise === 'string' ? altData.sourceExercise : '';
  const rawAlts = Array.isArray(altData?.alternatives) ? altData.alternatives : [];
  const names = rawAlts
    .map((a) => (a && typeof a === 'object' && typeof (a as Record<string, unknown>).name === 'string' ? String((a as Record<string, unknown>).name) : ''))
    .filter(Boolean)
    .slice(0, 4);

  if (names.length === 0) {
    if (lang === 'it-IT') return 'Non ho trovato alternative compatibili nel catalogo ufficiale. Nessuna modifica è stata applicata alla sessione di oggi.';
    if (lang === 'en-US') return 'I did not find compatible alternatives in the official catalog. Nothing was changed in today’s session.';
    return 'Não encontrei alternativas compatíveis no catálogo oficial. Nada foi alterado na sessão de hoje.';
  }
  if (lang === 'it-IT') {
    const srcPart = source ? ` per ${source}` : '';
    return `Opzioni compatibili${srcPart}: ${names.join(', ')}. Non ho ancora cambiato la sessione di oggi — dimmi quale preferisci se vuoi applicare la sostituzione.`;
  }
  if (lang === 'en-US') {
    const srcPart = source ? ` for ${source}` : '';
    return `Compatible options${srcPart}: ${names.join(', ')}. I haven't changed today's session yet — let me know which one you'd like to apply.`;
  }
  const srcPart = source ? ` para ${source}` : '';
  return `Opções compatíveis${srcPart}: ${names.join(', ')}. Ainda não alterei a sessão de hoje — me diz qual você prefere se quiser aplicar a troca.`;
}

export function buildOfficialPendingProposalReply(
  lang: AppLanguage,
  proposals: unknown[],
): string {
  const first = proposals[0] as PendingProposal | undefined;
  const detail = first?.summary || first?.title || '';
  if (lang === 'it-IT') {
    return detail
      ? `Ho preparato una proposta in attesa di tua conferma nel card: ${detail}. Nessuna modifica ufficiale è ancora stata applicata.`
      : 'Ho preparato una proposta in attesa di tua conferma nel card. Nessuna modifica ufficiale è ancora stata applicata.';
  }
  if (lang === 'en-US') {
    return detail
      ? `I prepared a proposal awaiting your confirmation on the card: ${detail}. No official change has been applied yet.`
      : 'I prepared a proposal awaiting your confirmation on the card. No official change has been applied yet.';
  }
  return detail
    ? `Preparei uma proposta aguardando sua confirmação no card: ${detail}. Nenhuma alteração oficial foi aplicada ainda.`
    : 'Preparei uma proposta aguardando sua confirmação no card. Nenhuma alteração oficial foi aplicada ainda.';
}

export function verifyCommittedWorkoutSwap(params: {
  preState: GutoState;
  postState: GutoState;
  swapData?: Record<string, unknown>;
  attempt: number;
  committedRevision: number;
}): VerifiedWorkoutSwapReceipt | null {
  const { preState, postState, swapData, attempt, committedRevision } = params;

  // Must target today's exact session without mutating weeklyPlan, falsely completing mission, or changing XP
  if (
    postState.workout.id !== preState.workout.id ||
    postState.workout.date !== preState.workout.date ||
    postState.workout.status === 'concluido' ||
    postState.xpTotal !== preState.xpTotal ||
    JSON.stringify(postState.weeklyPlan) !== JSON.stringify(preState.weeklyPlan)
  ) {
    return null;
  }

  const expectedOrigId =
    typeof swapData?.originalExerciseId === 'string' ? swapData.originalExerciseId : undefined;
  const expectedOrigName =
    typeof swapData?.replacedExercise === 'string' ? swapData.replacedExercise : undefined;
  const expectedRepName =
    typeof swapData?.activeReplacementExercise === 'string'
      ? swapData.activeReplacementExercise
      : undefined;
  const expectedCatalogId =
    typeof swapData?.activeReplacementCatalogId === 'string'
      ? swapData.activeReplacementCatalogId
      : undefined;

  const swappedEx = postState.workout.exercises.find((postEx) => {
    const preEx = preState.workout.exercises.find((e) => e.id === postEx.id);
    if (!preEx) return false;
    if (expectedOrigId && postEx.id !== expectedOrigId) return false;
    const nameChanged = postEx.name !== preEx.name;
    const catalogChanged = postEx.catalogId !== preEx.catalogId;
    return nameChanged || catalogChanged;
  });

  if (!swappedEx) return null;
  const preEx = preState.workout.exercises.find((e) => e.id === swappedEx.id);
  if (!preEx) return null;

  const catalogId = swappedEx.catalogId ?? expectedCatalogId;
  if (!catalogId) return null;
  const catalogEntry = getCatalogById(catalogId);
  if (!catalogEntry) return null;
  if (!catalogEntry.videoUrl || !catalogEntry.videoUrl.endsWith('.mp4')) return null;
  if (!isOfficialExercisePrescribable(catalogEntry)) return null;

  if (expectedRepName && swappedEx.name !== expectedRepName) return null;
  const originalName = swappedEx.adaptedFromName ?? expectedOrigName ?? preEx.name;
  if (!originalName || swappedEx.name === originalName) return null;

  const appliedWeightKg =
    swappedEx.sets.find((s) => !s.completed)?.weightKg ?? swappedEx.sets[0]?.weightKg ?? 0;
  const preWeightKg =
    preEx.sets.find((s) => !s.completed)?.weightKg ?? preEx.sets[0]?.weightKg ?? 0;
  const preCatalog =
    (preEx.catalogId ? getCatalogById(preEx.catalogId) : null) ??
    (preEx.kbId ? getCatalogById(preEx.kbId) : null);
  const sourceEquipment =
    (typeof swapData?.sourceEquipment === 'string' ? swapData.sourceEquipment : undefined) ??
    preCatalog?.equipment ??
    preEx.equipment;
  const replacementEquipment =
    (typeof swapData?.replacementEquipment === 'string' ? swapData.replacementEquipment : undefined) ??
    catalogEntry.equipment;
  const crossEquipment = Boolean(
    sourceEquipment && replacementEquipment && sourceEquipment !== replacementEquipment,
  );

  // Segurança de carga: troca entre equipamentos diferentes NUNCA pode gravar carga numérica automática
  // (ex: 32 kg halteres -> 88 kg ou 32 kg máquina), e mesmo equipamento não pode inflar acima da prescrição.
  if (crossEquipment && appliedWeightKg > 0) {
    return null;
  }
  if (!crossEquipment && preWeightKg > 0 && appliedWeightKg > preWeightKg) {
    return null;
  }

  const loadRequiresManualAdjustment =
    swapData?.loadRequiresManualAdjustment === true || (crossEquipment && appliedWeightKg === 0);

  return {
    kind: 'workout_exercise_swap',
    sessionId: postState.workout.id,
    sessionDate: postState.workout.date,
    originalExerciseId: swappedEx.id,
    originalExerciseName: originalName,
    replacementExerciseName: swappedEx.name,
    replacementCatalogId: catalogEntry.id,
    replacementVideoUrl: catalogEntry.videoUrl,
    appliedWeightKg,
    loadRequiresManualAdjustment,
    sourceEquipment,
    replacementEquipment,
    preservesWeeklyPlan: true,
    missionCompleted: false,
    xpDelta: 0,
    attempt,
    committedRevision,
  };
}

function verifyWriteToolStateDiff(
  toolName: string,
  preState: GutoState,
  postState: GutoState,
  data?: Record<string, unknown>,
): { verified: boolean; reason?: string; entityId?: string } {
  if (data?.appliedToState === false) {
    return { verified: false, reason: 'a operação informou appliedToState=false' };
  }
  switch (toolName) {
    case 'cancel_or_reschedule_commitment':
    case 'resolve_commitment_status':
    case 'resolve_pending_proposal': {
      const commitmentsChanged =
        JSON.stringify(postState.commitments) !== JSON.stringify(preState.commitments);
      const proposalsChanged =
        JSON.stringify(postState.proposals) !== JSON.stringify(preState.proposals);
      return commitmentsChanged || proposalsChanged
        ? {
            verified: true,
            entityId:
              typeof data?.commitmentId === 'string'
                ? data.commitmentId
                : typeof data?.resolvedPendingProposalId === 'string'
                  ? data.resolvedPendingProposalId
                  : undefined,
          }
        : {
            verified: false,
            reason: 'nenhum compromisso ou proposta pendente foi alterado no estado oficial',
          };
    }
    case 'log_daily_intake': {
      const waterChanged =
        (postState.waterByDate[postState.activeDate] ?? 0) !==
        (preState.waterByDate[preState.activeDate] ?? 0);
      const mealsChanged = postState.meals.length !== preState.meals.length;
      return waterChanged || mealsChanged
        ? { verified: true }
        : { verified: false, reason: 'o registro de consumo não alterou o estado oficial' };
    }
    case 'record_operational_fact': {
      const factsChanged =
        JSON.stringify(postState.operationalFacts ?? []) !==
        JSON.stringify(preState.operationalFacts ?? []);
      const foodChanged =
        JSON.stringify(postState.foodRestrictions ?? []) !==
        JSON.stringify(preState.foodRestrictions ?? []);
      const versionChanged =
        (postState.foodSafetyVersion ?? 0) !== (preState.foodSafetyVersion ?? 0) ||
        (postState.physicalSafetyVersion ?? 0) !== (preState.physicalSafetyVersion ?? 0);
      return factsChanged || foodChanged || versionChanged
        ? {
            verified: true,
            entityId: typeof data?.factId === 'string' ? data.factId : undefined,
          }
        : { verified: false, reason: 'nenhum fato operacional foi gravado no estado oficial' };
    }
    case 'resolve_food_restriction': {
      const foodChanged =
        JSON.stringify(postState.foodRestrictions ?? []) !==
        JSON.stringify(preState.foodRestrictions ?? []);
      const dietChanged =
        postState.dietPlan.safetyBlocked !== preState.dietPlan.safetyBlocked;
      return foodChanged || dietChanged
        ? { verified: true }
        : { verified: false, reason: 'nenhuma restrição alimentar foi alterada no estado oficial' };
    }
    case 'evaluate_exercise_progression': {
      const feedbackChanged =
        (postState.exerciseFeedbackHistory?.length ?? 0) !==
        (preState.exerciseFeedbackHistory?.length ?? 0);
      const loadsChanged =
        JSON.stringify(postState.learnedLoadsByExercise ?? {}) !==
        JSON.stringify(preState.learnedLoadsByExercise ?? {});
      return feedbackChanged || loadsChanged
        ? { verified: true }
        : { verified: false, reason: 'nenhum feedback ou recomendação de carga foi persistido' };
    }
    case 'complete_today_workout':
    case 'complete_official_mission': {
      const missionsChanged =
        JSON.stringify(postState.dailyMissions ?? []) !==
        JSON.stringify(preState.dailyMissions ?? []);
      const workoutChanged = postState.workout.status !== preState.workout.status;
      const xpChanged = postState.xpTotal !== preState.xpTotal;
      const alreadyVal = data?.alreadyValidated === true;
      return missionsChanged || workoutChanged || xpChanged || alreadyVal
        ? { verified: true }
        : { verified: false, reason: 'nenhum desfecho de missão ou treino foi persistido' };
    }
    case 'set_xp_protection': {
      const protChanged =
        JSON.stringify(postState.xpProtection) !== JSON.stringify(preState.xpProtection);
      return protChanged
        ? { verified: true }
        : { verified: false, reason: 'a proteção de XP não foi alterada no estado oficial' };
    }
    case 'record_relational_memory':
    case 'record_temporary_context': {
      const memChanged =
        JSON.stringify(postState.memories) !== JSON.stringify(preState.memories);
      return memChanged
        ? {
            verified: true,
            entityId: typeof data?.memoryId === 'string' ? data.memoryId : undefined,
          }
        : { verified: false, reason: 'nenhuma memória foi gravada no estado oficial' };
    }
    case 'update_calibration_profile': {
      const calChanged =
        JSON.stringify(postState.activation.calibration) !==
          JSON.stringify(preState.activation.calibration) ||
        JSON.stringify(postState.foodRestrictions ?? []) !==
          JSON.stringify(preState.foodRestrictions ?? []) ||
        JSON.stringify(postState.proposals) !== JSON.stringify(preState.proposals);
      return calChanged
        ? { verified: true }
        : { verified: false, reason: 'nenhuma alteração de calibragem foi persistida' };
    }
    default:
      return { verified: false, reason: 'a operação não tem contrato de leitura oficial' };
  }
}

function buildOfficialPartialExecutionLine(
  lang: AppLanguage,
  params: {
    appliedReceipts: OfficialTurnActionReceipt[];
    pendingProposalReceipts: NonNullable<TurnOfficialOutcome['pendingProposalReceipts']>;
    failedActionReceipts: NonNullable<TurnOfficialOutcome['failedActionReceipts']>;
  },
): string {
  const parts: string[] = [];
  if (params.appliedReceipts.length > 0) {
    const appliedText = params.appliedReceipts.map((r) => r.summary || r.toolName).join('; ');
    parts.push(
      lang === 'it-IT'
        ? `Applicato nello stato ufficiale: ${appliedText}.`
        : lang === 'en-US'
          ? `Applied to official state: ${appliedText}.`
          : `Aplicado no estado oficial: ${appliedText}.`,
    );
  }
  if (params.pendingProposalReceipts.length > 0) {
    const pendingText = params.pendingProposalReceipts
      .map((p) => p.summary || p.title)
      .join('; ');
    parts.push(
      lang === 'it-IT'
        ? `In attesa di conferma nel card (non ancora applicato): ${pendingText}.`
        : lang === 'en-US'
          ? `Awaiting confirmation on card (not yet applied): ${pendingText}.`
          : `Aguardando confirmação no card (ainda não aplicado): ${pendingText}.`,
    );
  }
  if (params.failedActionReceipts.length > 0) {
    const failedText = params.failedActionReceipts.map((f) => f.reason).join('; ');
    parts.push(
      lang === 'it-IT'
        ? `Non applicato: ${failedText}.`
        : lang === 'en-US'
          ? `Not applied: ${failedText}.`
          : `Não aplicado: ${failedText}.`,
    );
  }
  return parts.join(' ');
}

/**
 * FIN-5: a fala livre de um turno de leitura contradiz os fatos oficiais
 * renderizados quando afirma um numero com unidade (ml, XP, min, kcal,
 * kg) que nao e nenhum dos valores oficiais daquela unidade. Formatos
 * com separador de milhar sao normalizados antes da comparacao.
 */
function replyContradictsRenderedNumbers(reply: string, partsText: string): boolean {
  const units = ['ml', 'xp', 'kcal', 'kg', 'min'];
  const normalize = (raw: string): string => raw.replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.');
  for (const unit of units) {
    const re = new RegExp('(\\d+(?:[.,]\\d+)?)\\s*' + unit + '\\b', 'gi');
    const official = new Set([...partsText.matchAll(re)].map((m) => normalize(m[1])));
    if (official.size === 0) continue;
    for (const m of reply.matchAll(re)) {
      if (!official.has(normalize(m[1]))) return true;
    }
  }
  return false;
}

export function verifyTurnOfficialOutcome(params: {
  preState: GutoState;
  postState: GutoState;
  turnResult: TransactionalTurnPayload;
  attempt: number;
  committedRevision: number;
  requireVerifiedMutation?: boolean;
}): {
  officialOutcome: TurnOfficialOutcome;
  governedReply: string;
  replyWasGoverned: boolean;
  normalizedActions: ExecutedToolAudit[];
} {
  const { preState, postState, turnResult, attempt, committedRevision, requireVerifiedMutation } =
    params;
  const lang = postState.settings.language;
  const nowIso = new Date().toISOString();

  const rawActions = Array.isArray(turnResult.actions) ? turnResult.actions : [];
  const executions = Array.isArray(turnResult.actionExecutions) ? turnResult.actionExecutions : [];

  const verifiedWorkoutSwaps: VerifiedWorkoutSwapReceipt[] = [];
  const normalizedActions: ExecutedToolAudit[] = [];
  const actionReceipts: OfficialTurnActionReceipt[] = [];
  const failedActionReceipts: Array<{ toolName: string; reason: string }> = [];
  let verifiedMutationsCount = 0;
  let failedActionsCount = 0;
  let readOnlyActionsCount = 0;
  let unknownActionsCount = 0;
  let firstFailureReason: string | undefined;

  const createdProposalsTyped = (Array.isArray(turnResult.createdProposals)
    ? turnResult.createdProposals
    : []
  ).filter((p): p is PendingProposal => Boolean(p && typeof p === 'object' && 'id' in p));

  const createdIds = new Set(createdProposalsTyped.map((p) => p.id));
  const preIds = new Set(preState.proposals.map((p) => p.id));
  const verifiedPendingProposals = postState.proposals.filter((p) =>
    createdIds.has(p.id) && !preIds.has(p.id) && p.status === 'pending');
  const pendingProposalReceipts = verifiedPendingProposals.map((p) => ({
    id: p.id,
    type: p.type,
    title: p.title,
    summary: p.summary,
    ...(typeof p.basedOnFoodVersion === 'number' ? { basedOnFoodVersion: p.basedOnFoodVersion } : {}),
    ...(typeof p.basedOnPhysicalVersion === 'number'
      ? { basedOnPhysicalVersion: p.basedOnPhysicalVersion }
      : {}),
  }));
  let pendingProposalsCount = pendingProposalReceipts.length;

  const knownChanges = new Map<number, OfficialActionFieldChange[]>();
  const declaredWrites = executions.filter((e) => e.ok && TRANSACTIONAL_WRITE_TOOLS.has(e.effectiveToolName ?? e.toolName) && e.outcomeKind !== 'read_only');
  const chains = new Map<string, { tool: string; first: unknown; last: unknown; indices: Set<number>; valid: boolean }>();
  for (const [index, e] of executions.entries()) {
    const effectiveTool = e.effectiveToolName ?? e.toolName;
    if (!e.ok || !TRANSACTIONAL_WRITE_TOOLS.has(effectiveTool)) continue;
    const hasSharedScope = declaredWrites.some((other) => other !== e &&
      officialActionRows(other.effectiveToolName ?? other.toolName, preState).some((b) =>
        officialActionRows(effectiveTool, preState).some((a) => a.field === b.field)));
    const changes = e.changes ?? (hasSharedScope ? [] : captureOfficialActionChanges(effectiveTool, preState, postState));
    knownChanges.set(index, changes);
    for (const c of changes) {
      const key = actionFieldKey(c.entityId, c.field);
      const old = chains.get(key);
      if (old) {
        old.valid &&= sameActionValue(old.last, c.before) && !sameActionValue(c.before, c.after);
        old.last = c.after;
        old.indices.add(index);
      } else {
        chains.set(key, { tool: effectiveTool, first: c.before, last: c.after, indices: new Set([index]), valid: !sameActionValue(c.before, c.after) });
      }
    }
  }
  const rejectedEvidence = new Set<number>();
  for (const [key, c] of chains) {
    const at = (state: GutoState) => officialActionRows(c.tool, state)
      .find((r) => actionFieldKey(r.entityId, r.field) === key)?.value;
    if (!c.valid || !sameActionValue(c.first, at(preState)) || !sameActionValue(c.last, at(postState))) {
      for (const index of c.indices) rejectedEvidence.add(index);
    }
  }

  const count = Math.max(rawActions.length, executions.length);
  for (let i = 0; i < count; i += 1) {
    const raw = rawActions[i];
    const exec = executions[i];
    const toolName = exec?.toolName ?? raw?.toolName ?? 'unknown_tool';
    const effectiveToolName = exec?.effectiveToolName ?? toolName;
    const ok = exec ? exec.ok : raw?.ok !== false;
    let summary = exec?.summary ?? raw?.summary ?? '';
    if (toolName === 'log_daily_intake') {
      const water = knownChanges.get(i)?.find((c) => c.field === 'waterMl');
      if (water && typeof water.after === 'number' && typeof water.before === 'number') {
        const ml = water.after - water.before;
        summary = lang === 'it-IT' ? `Acqua: +${ml} ml (${water.after} ml oggi)`
          : lang === 'en-US' ? `Water: +${ml} ml (${water.after} ml today)`
          : `Água: +${ml} ml (${water.after} ml hoje)`;
      }
    }
    const error = exec?.error ?? raw?.error;
    const data = exec?.data;

    let outcomeKind: OfficialActionOutcomeKind;
    let entityId: string | undefined;

    if (
      exec?.outcomeKind === 'pending_proposal' ||
      raw?.outcomeKind === 'pending_proposal' ||
      data?.requiresUserConfirmation === true ||
      data?.executionStatus === 'pending_user_confirmation' ||
      (TRANSACTIONAL_PROPOSAL_TOOLS.has(toolName) && ok)
    ) {
      outcomeKind = 'pending_proposal';
      entityId = typeof data?.proposalId === 'string' ? data.proposalId : undefined;
      const pending = entityId ? verifiedPendingProposals.find((p) => p.id === entityId)
        : verifiedPendingProposals.length === 1 ? verifiedPendingProposals[0] : undefined;
      if (!pending) {
        outcomeKind = 'unknown';
        unknownActionsCount += 1;
        const reason = 'o card indicado não consta como pendente no estado oficial';
        firstFailureReason ??= reason;
        failedActionReceipts.push({ toolName, reason });
      } else entityId = pending.id;
    } else if (!ok) {
      outcomeKind = 'failed';
      failedActionsCount += 1;
      const reason = error || summary || 'operação recusada pelo estado oficial';
      failedActionReceipts.push({ toolName, reason });
      if (!firstFailureReason) firstFailureReason = reason;
    } else if (
      exec?.outcomeKind === 'read_only' ||
      raw?.outcomeKind === 'read_only' ||
      data?.outcomeKind === 'read_only' ||
      data?.ignoredAsNonRestriction === true ||
      !TRANSACTIONAL_WRITE_TOOLS.has(effectiveToolName)
    ) {
      outcomeKind = 'read_only';
      readOnlyActionsCount += 1;
    } else if (rejectedEvidence.has(i) || (exec && !knownChanges.get(i)?.length && data?.alreadyValidated !== true)) {
      outcomeKind = 'unknown';
      unknownActionsCount += 1;
      const reason = 'a operação não tem uma alteração própria compatível com a leitura oficial';
      firstFailureReason ??= reason;
      failedActionReceipts.push({ toolName, reason });
    } else if (toolName === 'adapt_today_workout') {
      const isSwapAttempt =
        Boolean(data?.replacedExercise) ||
        Boolean(data?.activeReplacementExercise) ||
        Boolean(data?.originalExerciseId) ||
        preState.workout.exercises.some((preEx) => {
          const postEx = postState.workout.exercises.find((e) => e.id === preEx.id);
          return Boolean(
            postEx && (postEx.name !== preEx.name || postEx.catalogId !== preEx.catalogId),
          );
        });

      if (isSwapAttempt) {
        const receipt = verifyCommittedWorkoutSwap({
          preState,
          postState,
          swapData: data,
          attempt,
          committedRevision,
        });
        if (receipt) {
          outcomeKind = 'verified_mutation';
          entityId = receipt.sessionId;
          verifiedWorkoutSwaps.push(receipt);
          verifiedMutationsCount += 1;
        } else {
          outcomeKind = 'unknown';
          unknownActionsCount += 1;
          const reason = 'a troca não foi verificada na sessão oficial gravada';
          failedActionReceipts.push({ toolName, reason });
          if (!firstFailureReason) firstFailureReason = reason;
        }
      } else {
        const durationChanged =
          postState.workout.durationMin !== preState.workout.durationMin ||
          postState.workout.adaptedForMinutes !== preState.workout.adaptedForMinutes;
        const opportunisticCreated =
          preState.workout.exercises.length === 0 && postState.workout.exercises.length > 0;
        if ((durationChanged || opportunisticCreated) && postState.workout.status !== 'concluido') {
          outcomeKind = 'verified_mutation';
          entityId = postState.workout.id;
          verifiedMutationsCount += 1;
        } else {
          outcomeKind = 'unknown';
          unknownActionsCount += 1;
          const reason = 'a adaptação de duração não foi verificada no estado oficial';
          failedActionReceipts.push({ toolName, reason });
          if (!firstFailureReason) firstFailureReason = reason;
        }
      }
    } else {
      const diffCheck = verifyWriteToolStateDiff(effectiveToolName, preState, postState, data);
      const changes = knownChanges.get(i) ?? [];
      const targetsEntity = diffCheck.entityId === undefined || changes.some((c) => c.entityId === diffCheck.entityId);
      if (diffCheck.verified && targetsEntity && (changes.length || data?.alreadyValidated === true)) {
        outcomeKind = 'verified_mutation';
        entityId = diffCheck.entityId;
        verifiedMutationsCount += 1;
      } else {
        outcomeKind = 'unknown';
        unknownActionsCount += 1;
        const reason = diffCheck.reason ?? 'a mutação não foi verificada no estado oficial';
        failedActionReceipts.push({ toolName, reason });
        if (!firstFailureReason) firstFailureReason = reason;
      }
    }

    actionReceipts.push({
      toolName,
      effectiveToolName,
      outcomeKind,
      ok:
        outcomeKind === 'verified_mutation' ||
        outcomeKind === 'pending_proposal' ||
        outcomeKind === 'read_only',
      appliedToState: outcomeKind === 'verified_mutation',
      summary,
      ...(entityId ? { entityId } : {}),
      ...(outcomeKind === 'verified_mutation' ? {
        committedRevision,
        changes: knownChanges.get(i) ?? [],
      } : {}),
      ...(error ? { error } : {}),
    });

    normalizedActions.push({
      toolName,
      humanLabel: raw?.humanLabel ?? 'Operação',
      summary,
      ok:
        outcomeKind === 'verified_mutation' ||
        outcomeKind === 'pending_proposal' ||
        outcomeKind === 'read_only',
      outcomeKind,
      error,
      timestamp: raw?.timestamp ?? nowIso,
      xpAwarded: raw?.xpAwarded,
    });
  }

  const inWorkoutOperationContext =
    textReferencesTodaySessionExercise(preState, turnResult.userMessage) ||
    textReferencesTodaySessionExercise(preState, turnResult.reply) ||
    previousTurnHadOpenWorkoutContext(preState, turnResult.history);

  const executedWorkoutDomainTool = normalizedActions.some((a, idx) => {
    if (WORKOUT_DOMAIN_OPERATION_TOOLS.has(a.toolName)) return true;
    const execData = executions[idx]?.data;
    if (a.toolName === 'record_operational_fact' && execData?.factType === 'PHYSICAL_CONSTRAINT') {
      return true;
    }
    return false;
  });

  const unverifiedWorkoutOperation =
    inWorkoutOperationContext &&
    !executedWorkoutDomainTool &&
    verifiedWorkoutSwaps.length === 0 &&
    pendingProposalsCount === 0;

  const unverifiedRequiredMutation =
    Boolean(requireVerifiedMutation) &&
    verifiedMutationsCount === 0 &&
    pendingProposalsCount === 0;

  if (unverifiedWorkoutOperation && !firstFailureReason) {
    firstFailureReason = 'nenhuma operação oficial de treino foi executada na sessão de hoje';
  }

  const partialExecution =
    (verifiedMutationsCount > 0 && (failedActionsCount > 0 || unknownActionsCount > 0 || pendingProposalsCount > 0)) ||
    (pendingProposalsCount > 0 && failedActionsCount > 0);

  let kind: OfficialActionOutcomeKind;
  if (unknownActionsCount > 0 || unverifiedWorkoutOperation || unverifiedRequiredMutation) {
    kind = 'unknown';
  } else if (verifiedMutationsCount > 0) {
    kind = 'verified_mutation';
  } else if (failedActionsCount > 0) {
    kind = 'failed';
  } else if (pendingProposalsCount > 0) {
    kind = 'pending_proposal';
  } else {
    kind = 'read_only';
  }

  const foodMutationRan = normalizedActions.some((a, idx) => {
    if (a.outcomeKind !== 'verified_mutation') return false;
    if (a.toolName === 'update_calibration_profile' || a.toolName === 'resolve_food_restriction') {
      return true;
    }
    if (a.toolName === 'record_operational_fact') {
      const ft = executions[idx]?.data?.factType;
      return ft === 'FOOD_CONSTRAINT' || ft === 'FOOD_EXCLUSION';
    }
    return false;
  });
  const hasPendingFoodClarification =
    getPendingFoodClarifications(postState.foodRestrictions).length > 0;

  const alternativesExec = executions.find(
    (e) => e.toolName === 'find_exercise_alternatives' && e.ok,
  );
  const alternativesRan = normalizedActions.some(
    (a) => a.toolName === 'find_exercise_alternatives' && a.ok,
  );
  const workoutContextRan = normalizedActions.some(
    (a) => a.toolName === 'get_workout_context' && a.ok,
  );

  let governedReply = turnResult.reply;
  let replyWasGoverned = false;
  let officialConfirmationLine: string | undefined;

  const appliedReceipts = actionReceipts.filter((r) => r.outcomeKind === 'verified_mutation');
  const falsePendingClaim = replyFalselyClaimsUnexecutedMutation(turnResult.reply, true);
  const falseReadOnlyMutationClaim = replyFalselyClaimsUnexecutedMutation(turnResult.reply, false);
  const contradictedDuration =
    verifiedWorkoutSwaps.length === 0
      ? detectContradictedWorkoutDuration(turnResult.reply, postState)
      : null;

  // Governança da fala (EGM-B3): a voz natural do modelo é soberana. A
  // governança só intervém quando a fala afirma uma mutação que o estado
  // oficial NÃO confirma, quando contradiz um fato oficial material, ou
  // quando falta a fala. Falha intermediária já recuperada dentro do turno
  // nunca apaga a resposta — foi assim que um alerta real de glúten foi
  // apagado de um turno de produção. Recibos estruturados vivem em
  // officialOutcome para a UI, não despejados no chat.
  // Afirmar como executado o que só virou proposta pendente também é
  // afirmação falsa: o card ainda não foi confirmado pelo usuário.
  // A variante "pending" já se autoprotege: se a fala menciona o card em
  // espera de confirmação, ela não é afirmação falsa. Por isso ela vale
  // mesmo quando outra ação do turno foi verificada — a afirmação falsa
  // é sobre a proposta, não sobre a ação que deu certo.
  const falseMutationClaim = falsePendingClaim || falseReadOnlyMutationClaim;

  // CONTR-08: correspondência INDIVIDUAL afirmação↔operação↔recibo↔estado.
  // Cada domínio afirmado na fala precisa de um recibo verificado do mesmo
  // domínio; uma operação bem-sucedida não mascara outra que falhou ou que
  // só virou proposta. 'generic' é sustentado por qualquer mutação
  // verificada. Domínio afirmado que só existe como proposta pendente é
  // "proposta vendida como execução".
  const verifiedClaimDomains = new Set<MutationClaimDomain>();
  for (const receipt of appliedReceipts) {
    const tool = receipt.effectiveToolName ?? receipt.toolName;
    for (const d of TOOL_CLAIM_DOMAINS[tool] ?? []) verifiedClaimDomains.add(d);
    if (tool === 'log_daily_intake') {
      // CONTR-08R (auditoria sobre ae2ea86): correspondência por DOMÍNIO não
      // basta — a correspondência é por OPERAÇÃO. log_daily_intake registra
      // água e/ou refeições; o recibo só sustenta a operação que o diff do
      // estado oficial comprova neste turno.
      const day = postState.activeDate;
      if ((postState.waterByDate[day] ?? 0) !== (preState.waterByDate[day] ?? 0)) {
        verifiedClaimDomains.add('water');
      }
      if (JSON.stringify(postState.meals) !== JSON.stringify(preState.meals)) {
        verifiedClaimDomains.add('meal');
      }
    }
    if (tool === 'resolve_pending_proposal' && receipt.entityId) {
      const resolved = preState.proposals.find((p) => p.id === receipt.entityId);
      if (resolved) for (const d of proposalTypeClaimDomains(resolved.type)) verifiedClaimDomains.add(d);
    }
  }
  const pendingClaimDomains = new Set<MutationClaimDomain>();
  for (const proposal of verifiedPendingProposals) {
    for (const d of proposalTypeClaimDomains(proposal.type)) pendingClaimDomains.add(d);
  }
  const claimedDomains = detectClaimedMutationDomains(turnResult.reply);
  const uncoveredClaimDomains = claimedDomains.filter(
    (d) => d !== 'generic' && !verifiedClaimDomains.has(d),
  );
  const hasUncoveredClaim =
    uncoveredClaimDomains.length > 0 ||
    (claimedDomains.includes('generic') && verifiedMutationsCount === 0);
  const uncoveredClaimIsPending = uncoveredClaimDomains.some((d) => pendingClaimDomains.has(d));

  // CONTR-08R: contradição NUMÉRICA dentro do domínio verificado. A fala
  // afirmar 999 ml quando o estado oficial registra outro valor não é
  // sustentada pelo recibo da água: o número afirmado precisa ser o delta
  // do turno ou o total oficial do dia — qualquer outro valor contradiz o
  // estado, e anexar a linha oficial ao lado manteria a contradição na tela.
  const waterTotalAfter = postState.waterByDate[postState.activeDate] ?? 0;
  const waterDelta = waterTotalAfter - (preState.waterByDate[postState.activeDate] ?? 0);
  let contradictedWaterClaim = false;
  if (verifiedClaimDomains.has('water') && waterDelta !== 0) {
    for (const segment of turnResult.reply.split(/(?<=[.!?\n])\s*/u)) {
      if (segment.trimEnd().endsWith('?')) continue;
      if (!/\b(?:agua|water|acqua|ml)\b/u.test(segment.toLowerCase())) continue;
      for (const m of segment.matchAll(/(\d+(?:[.,]\d+)?)\s*ml\b/gu)) {
        const value = Number(m[1].replace(',', '.'));
        if (value !== Math.abs(waterDelta) && value !== waterTotalAfter) {
          contradictedWaterClaim = true;
        }
      }
    }
  }

  // CONTR-08R: afirmação de card apresentado sem card algum no estado — a
  // menção ao card não é mais salvo-conduto; só existe card se há proposta
  // pendente no estado oficial.
  const cardClaimWithoutCard =
    replyClaimsCardPresented(turnResult.reply) &&
    !postState.proposals.some((proposal) => proposal.status === 'pending');

  if (!turnResult.preserveNaturalVoice) {
    if (foodMutationRan && hasPendingFoodClarification) {
      // Esclarecimento de segurança pendente: a pergunta oficial é a fala —
      // enfeites do modelo sobre a restrição (gravidade inventada, promessa
      // de contaminação zero) não podem chegar ao usuário.
      officialConfirmationLine = buildOfficialFoodPendingClarificationReply(lang, postState);
      governedReply = officialConfirmationLine;
      replyWasGoverned = true;
    } else if (verifiedWorkoutSwaps.length > 0) {
      // Troca verificada: o recibo oficial é a fala — cargas e nomes não
      // podem ser parafraseados pelo modelo (segurança de carga).
      officialConfirmationLine = buildOfficialWorkoutSwapConfirmationLine(
        lang,
        verifiedWorkoutSwaps[0],
      );
      governedReply = officialConfirmationLine;
      replyWasGoverned = true;
    } else if (
      falseMutationClaim &&
      pendingProposalsCount > 0 &&
      (uncoveredClaimIsPending || hasUncoveredClaim)
    ) {
      // A fala vendeu como feito o que só virou proposta: a linha do card é
      // a fala honesta. Vale para afirmação de domínio descoberto E para a
      // afirmação genérica ("troquei!") sem nenhuma mutação verificada no
      // turno — hasUncoveredClaim cobre os dois casos.
      officialConfirmationLine = buildOfficialPendingProposalReply(
        lang,
        verifiedPendingProposals,
      );
      governedReply = officialConfirmationLine;
      replyWasGoverned = true;
    } else if (cardClaimWithoutCard && kind !== 'read_only') {
      // A fala afirma um card que não existe no estado oficial. (FIN-5:
      // turno de leitura nunca recebe a linha genérica de operação
      // recusada — menção conversacional a card numa resposta de consulta
      // não é afirmação de mutação.)
      officialConfirmationLine = buildScopedOutcomeReply(lang, appliedReceipts.map((r) => r.summary), verifiedPendingProposals);
      governedReply = officialConfirmationLine;
      replyWasGoverned = true;
    } else if (
      falseMutationClaim &&
      pendingProposalsCount === 0 &&
      (hasUncoveredClaim || unverifiedWorkoutOperation || unverifiedRequiredMutation)
    ) {
      officialConfirmationLine = buildScopedOutcomeReply(lang, appliedReceipts.map((r) => r.summary), verifiedPendingProposals);
      governedReply = officialConfirmationLine;
      replyWasGoverned = true;
    } else if (contradictedWaterClaim) {
      // O recibo oficial da água é a fala — o número falso não sobrevive
      // nem ao lado da linha oficial.
      const intakeReceipt = appliedReceipts.find(
        (r) => (r.effectiveToolName ?? r.toolName) === 'log_daily_intake',
      );
      officialConfirmationLine = intakeReceipt?.summary ?? buildScopedOutcomeReply(lang, appliedReceipts.map((r) => r.summary), verifiedPendingProposals);
      governedReply = officialConfirmationLine;
      replyWasGoverned = true;
    } else if (contradictedDuration) {
      officialConfirmationLine = buildOfficialWorkoutDurationCorrectionLine(lang, {
        sessionTitle: contradictedDuration.sessionTitle,
        officialMinutes: contradictedDuration.officialMinutes,
      });
      governedReply = officialConfirmationLine;
      replyWasGoverned = true;
    } else if (
      kind !== 'read_only' &&
      (unverifiedWorkoutOperation || unverifiedRequiredMutation) &&
      verifiedMutationsCount === 0 &&
      pendingProposalsCount === 0
    ) {
      // Sinal ESTRUTURAL (não lexical): o turno é de operação/mutação
      // exigida e nada foi verificado — nenhuma confirmação pode sair.
      officialConfirmationLine = buildOfficialMutationNotAppliedLine(lang);
      governedReply = officialConfirmationLine;
      replyWasGoverned = true;
    } else if ((kind === 'failed' || kind === 'unknown') && !governedReply.trim()) {
      officialConfirmationLine = buildScopedOutcomeReply(lang, appliedReceipts.map((r) => r.summary), verifiedPendingProposals);
      governedReply = officialConfirmationLine;
      replyWasGoverned = true;
    }

    if (!replyWasGoverned) {
      // Acréscimos curtos e factuais — nunca substituem a fala.
      const appends: string[] = [];
      if (
        pendingProposalsCount > 0 &&
        !PENDING_CONFIRMATION_CUE_RE.test(normalizeText(governedReply))
      ) {
        appends.push(buildOfficialPendingProposalReply(lang, verifiedPendingProposals));
      }
      // Mutação verificada cujo dado oficial (ex.: ml de água) a fala não
      // carregou: anexa o resumo oficial da ação, sem despejar recibos.
      const replyNumbers = new Set(
        (normalizeText(governedReply).match(/\d+(?:[.,]\d+)?/g) ?? []).map((n) =>
          n.replace(',', '.'),
        ),
      );
      for (const receipt of appliedReceipts.slice(0, 2)) {
        const summary = (receipt.summary || '').trim();
        if (!summary) continue;
        const summaryNumbers = (summary.match(/\d+(?:[.,]\d+)?/g) ?? []).map((n) =>
          n.replace(',', '.'),
        );
        if (summaryNumbers.length && !summaryNumbers.some((n) => replyNumbers.has(n))) {
          appends.push(summary.endsWith('.') ? summary : `${summary}.`);
        }
      }
      if (appends.length) {
        governedReply = [governedReply.trim(), ...appends].filter(Boolean).join(' ');
        officialConfirmationLine = governedReply;
        replyWasGoverned = true;
      }
    }
  }

  // Render official reads from the same confirmed state as the corresponding UI.
  const officialReads = new Set(normalizedActions.filter((a) => a.ok && a.outcomeKind === 'read_only').map((a) => a.toolName));
  const views = new Set(turnResult.requestedOfficialReads ?? []);
  const parts: string[] = [];
  if (!turnResult.preserveNaturalVoice) {
    const workoutReads = executions.filter((e) => e.ok && e.toolName === 'get_workout_context');
    const historicalWorkoutData = workoutReads
      .map((e) => e.data)
      .find(
        (d) =>
          Boolean(d) &&
          typeof (d as { date?: unknown }).date === 'string' &&
          (d as { date: string }).date !== postState.activeDate &&
          typeof (d as { found?: unknown }).found === 'boolean' &&
          'session' in (d as Record<string, unknown>),
      ) as HistoricalWorkoutReadData | undefined;
    if (historicalWorkoutData) {
      parts.push(buildOfficialHistoricalWorkoutReply(lang, historicalWorkoutData));
    } else if (workoutContextRan || views.has('workout')) {
      parts.push(buildOfficialWorkoutContextReply(lang, postState));
    }
    const nutritionReads = executions.filter((e) => e.ok && e.toolName === 'get_nutrition_plan');
    if (officialReads.has('get_nutrition_plan') || views.has('water') || views.has('diet')) {
      // FIX-A: a renderização oficial usa a data que a leitura consultou
      // (a data pedida pelo usuário), não sempre o dia atual.
      const requestedReadDate =
        nutritionReads
          .map((e) => (typeof e.data?.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(e.data.date) ? (e.data.date as string) : null))
          .find(Boolean) ?? null;
      const waterDate = requestedReadDate ?? postState.activeDate;
      const water = postState.waterByDate[waterDate] ?? 0;
      const safety = evaluateDietPlanSafetyStatus(postState);
      const status = safety.suspended ? (safety.reason ?? '') : '';
      const historical = waterDate !== postState.activeDate;
      parts.push(historical
        ? (lang === 'it-IT' ? `Il ${waterDate} hai registrato ${water} ml d’acqua. ${status}`.trim()
          : lang === 'en-US' ? `On ${waterDate} you logged ${water} ml of water. ${status}`.trim()
          : `Em ${waterDate} você registrou ${water} ml de água. ${status}`.trim())
        : (lang === 'it-IT' ? `Oggi hai registrato ${water} ml d’acqua. ${status}`.trim()
          : lang === 'en-US' ? `You logged ${water} ml of water today. ${status}`.trim()
          : `Hoje você registrou ${water} ml de água. ${status}`.trim()));
      if (views.has('diet') || nutritionReads.some((e) => e.data?.view !== 'hydration')) {
        const active = collectAllConfirmedFoodExclusions(postState);
        if (active.length) parts.push((lang === 'it-IT' ? 'Esclusioni: ' : lang === 'en-US' ? 'Exclusions: ' : 'Exclusões: ') + active.join(', ') + '.');
        if (!safety.suspended) {
          const requested = nutritionReads.flatMap((e) => Array.isArray(e.data?.officialPlanSlots) ? e.data.officialPlanSlots.map((x: { category?: string }) => x.category) : []);
          const slots = postState.dietPlan.slots.filter((slot) => (!requested.length && views.has('diet')) || requested.includes(slot.category));
          if (slots.length) parts.push(slots.map((slot) => `${slot.label}: ${slot.items.map((item) => `${item.name} (${item.grams} g)`).join(', ')}`).join('; ') + '.');
        }
      }
    }
    if (officialReads.has('get_dupla_trajectory') || views.has('xp')) {
      parts.push(views.has('xp') ? (lang === 'it-IT' ? `Saldo: ${postState.xpTotal} XP.` :
        lang === 'en-US' ? `Balance: ${postState.xpTotal} XP.` : `Saldo: ${postState.xpTotal} XP.`) : `${postState.xpTotal} XP.`);
    }
    if (views.has('xp_today')) {
      const today = postState.xpByDate[postState.activeDate] ?? 0;
      parts.push(lang === 'it-IT' ? `Oggi: ${today} XP.` : lang === 'en-US' ? `Today: ${today} XP.` : `Hoje: ${today} XP.`);
    }
    if (views.has('agenda') || views.has('next_commitment') || executions.some((e) => e.ok && e.toolName === 'query_memory_and_journey' && e.data?.view === 'agenda')) {
      const ordered = postState.commitments.filter((c) => c.date >= postState.activeDate && c.status === 'pendente')
        .sort((a, b) => `${a.date}T${a.startTime}`.localeCompare(`${b.date}T${b.startTime}`));
      const upcoming = views.has('next_commitment') && !views.has('agenda') ? ordered.slice(0, 1) : ordered;
      parts.push(upcoming.length ? upcoming.map((c) => `${c.title} (${c.date} ${c.startTime})`).join('; ') + '.'
        : lang === 'it-IT' ? 'Nessun impegno futuro confermato.' : lang === 'en-US' ? 'No confirmed upcoming commitments.' : 'Nenhum compromisso futuro confirmado.');
      const pending = postState.proposals.filter((p) => p.status === 'pending' && (p.type === 'schedule_commitment' || p.type === 'reschedule_commitment'));
      if (pending.length && (!views.has('next_commitment') || views.has('agenda'))) parts.push((lang === 'it-IT' ? 'Proposte aperte: ' : lang === 'en-US' ? 'Open proposals: ' : 'Propostas pendentes: ') + pending.map((p) => p.title).join('; ') + '.');
    }
    if (officialReads.has('get_weekly_plan') || views.has('week')) {
      const days = postState.weeklyPlan.days.filter((d) => !d.isRestDay && d.exercises.length);
      const locale = lang;
      const dayLabel = (index: number) => new Intl.DateTimeFormat(locale, { weekday: 'long', timeZone: 'UTC' }).format(Date.UTC(2026, 0, 4 + index));
      if (days.length) parts.push(days.map((day) => `${dayLabel(day.dayOfWeek)}: ${day.title}, ${day.scheduledTime ?? '—'}, ${day.durationMin} min`).join('; ') + '.');
    }
    // Contextual negotiation is a separate, explicitly typed channel; never
    // restore the draft's operational assertions after the official readback.
    const dialogue = turnResult.groundedTurnProtocol && kind !== 'failed' && kind !== 'unknown' && turnResult.contextualDialogue?.trim();
    if (parts.length) {
      if (kind === 'read_only') {
        // FIN-5 (vistoria longitudinal): turno de leitura PRESERVA a
        // resposta contextual do modelo — negociação, orientação e
        // acompanhamento não são apagados pela renderização oficial. Os
        // fatos oficiais abrem a resposta como âncora factual e a fala do
        // modelo segue. EXCEÇÕES (fatos continuam soberanos): turno do
        // protocolo fundamentado (o contexto vive no canal tipado de
        // diálogo), afirmação de mutação não executada, ou número da fala
        // que contradiz os fatos renderizados — nesses casos a
        // renderização oficial é a fala, como nos contratos anteriores.
        const partsText = parts.join(' ');
        const modelReply = governedReply.trim();
        const freestyleUnsafe =
          turnResult.groundedTurnProtocol === true ||
          falseMutationClaim ||
          replyContradictsRenderedNumbers(modelReply, partsText);
        if (freestyleUnsafe) {
          governedReply = [...parts, dialogue].filter(Boolean).join(' ');
        } else {
          const extra =
            modelReply && modelReply !== partsText && !partsText.includes(modelReply)
              ? modelReply
              : '';
          governedReply = [partsText, extra, dialogue && dialogue !== extra ? dialogue : '']
            .filter(Boolean)
            .join(' ');
        }
        officialConfirmationLine = governedReply;
        replyWasGoverned = true;
      } else {
        // Turno com escrita: compõe fatos oficiais SEM descartar a fala do
        // modelo e sem despejar recibos de falha no chat.
        const appliedLine = appliedReceipts.length
          ? appliedReceipts.map((r) => r.summary || r.toolName).join('; ') + '.'
          : '';
        const base =
          governedReply.trim() && governedReply.trim() !== (dialogue ?? '')
            ? governedReply.trim()
            : '';
        const composed = [
          base,
          appliedLine && !base.includes(appliedLine) ? appliedLine : '',
          ...parts,
          dialogue && dialogue !== base ? dialogue : '',
        ].filter(Boolean);
        governedReply = composed.join(' ');
        officialConfirmationLine = governedReply;
        replyWasGoverned = true;
      }
    }
  }

  const stateVersions = {
    planVersion: postState.weeklyPlan.planVersion ?? 1,
    foodSafetyVersion: postState.foodSafetyVersion ?? 0,
    physicalSafetyVersion: postState.physicalSafetyVersion ?? 0,
  };

  return {
    officialOutcome: {
      kind,
      ...(partialExecution ? { partialExecution: true } : {}),
      verifiedMutationsCount,
      pendingProposalsCount,
      failedActionsCount,
      readOnlyActionsCount,
      verifiedWorkoutSwaps,
      actionReceipts,
      ...(pendingProposalReceipts.length > 0 ? { pendingProposalReceipts } : {}),
      ...(failedActionReceipts.length > 0 ? { failedActionReceipts } : {}),
      stateVersions,
      ...(turnResult.groundedTurnProtocol ? { requestedOfficialReads: [...views] } : {}),
      officialConfirmationLine,
      committedRevision,
      winningAttempt: attempt,
      ...(turnResult.stageTimingsMs ? { stageTimingsMs: turnResult.stageTimingsMs } : {}),
    },
    governedReply,
    replyWasGoverned,
    normalizedActions,
  };
}

function patchPersistedTurnMessage(
  state: GutoState,
  params: {
    clientTurnId?: string;
    reply: string;
    actions: ExecutedToolAudit[];
    officialOutcome: TurnOfficialOutcome;
  },
): GutoState {
  const existing = Array.isArray(state.messages) ? state.messages : [];
  if (existing.length === 0) return state;
  const targetId = params.clientTurnId?.trim() ? `msg-g-${params.clientTurnId.trim()}` : undefined;
  let targetIdx = targetId ? existing.findIndex((m) => m.id === targetId) : -1;
  if (targetIdx === -1) {
    for (let i = existing.length - 1; i >= 0; i -= 1) {
      if (existing[i].role === 'guto') {
        targetIdx = i;
        break;
      }
    }
  }
  if (targetIdx === -1) return state;

  const nextMessages = existing.map((m, idx) =>
    idx === targetIdx
      ? {
          ...m,
          content: params.reply,
          actions: params.actions.length > 0 ? params.actions : m.actions,
          officialOutcome: params.officialOutcome,
        }
      : m,
  );
  return { ...state, messages: nextMessages };
}

export interface HonestTransactionalTurnOutcome<TTurnResult extends TransactionalTurnPayload> {
  ok: boolean;
  persisted: boolean;
  idempotentReplay: boolean;
  attempts: number;
  state: GutoState;
  reply: string;
  actions: ExecutedToolAudit[];
  createdProposals: unknown[];
  officialOutcome: TurnOfficialOutcome;
  modelsUsed: string[];
  latencyMs: number;
  replyWasGoverned: boolean;
  bufferedDeltas: string[];
  rawResult?: TTurnResult;
  memoryRetention?: {
    attempted: boolean;
    ok: boolean;
    error?: string;
    /** How many memories the post-commit retention actually stored (from retain()'s return). */
    storedCount?: number;
    /** Why retention stored nothing, when the retention layer reported a skip reason. */
    skippedReason?: string;
  };
}

/**
 * Núcleo transacional compartilhado (usado por `/api/guto` e `/api/guto/stream`):
 * 1) Recupera idempotentemente `clientTurnId` já gravado antes de reexecutar qualquer ação.
 * 2) Executa o turno sobre o estado oficial do repositório com controle otimista de `revision`.
 * 3) Verifica mutações de domínio (começando pela troca de exercício da sessão atual) contra
 *    o estado oficial gravado retornado pelo repositório.
 * 4) Governa a confirmação de mudança pelo desfecho estruturado oficial — nunca por prosa livre
 *    nem por `ok` genérico.
 */
export async function executeHonestTransactionalTurn<
  TTurnResult extends TransactionalTurnPayload,
>(params: {
  userId: string;
  clientTurnId?: string;
  expectedRevision?: number;
  repository?: GutoRepository;
  requireVerifiedMutation?: boolean;
  /** Executed exactly once, AFTER the official commit is confirmed, with the winning attempt's retention payload. Never fires for discarded attempts or idempotent replays. */
  onCommittedRetention?: (
    retention: NonNullable<TransactionalTurnPayload['pendingMemoryRetention']>,
  ) => Promise<
    | { storedCount?: number; stored?: unknown[]; skippedReason?: string }
    | void
  >;
  runTurn: (
    officialState: GutoState,
    callbacks: {
      onToolAction: (action: {
        toolName: string;
        humanLabel: string;
        ok: boolean;
        outcomeKind?: OfficialActionOutcomeKind;
        summary: string;
      }) => void;
      onTextDelta: (delta: string) => void;
    },
  ) => Promise<TTurnResult>;
}): Promise<HonestTransactionalTurnOutcome<TTurnResult>> {
  const repository = params.repository ?? serverFileGutoRepository;
  const cleanTurnId = params.clientTurnId?.trim().slice(0, 80) || undefined;

  // 1) Recuperação idempotente de turno já gravado (ex: resposta HTTP perdida após commit)
  if (cleanTurnId) {
    const existingState = await repository.load(params.userId);
    if (existingState) {
      const committedMsg = (existingState.messages ?? []).find(
        (m) => m.id === `msg-g-${cleanTurnId}` && m.role === 'guto',
      );
      if (committedMsg) {
        const recoveredProposals = (existingState.proposals ?? []).filter((p) =>
          (committedMsg.proposalIds ?? []).includes(p.id),
        );
        const recoveredOutcome: TurnOfficialOutcome = committedMsg.officialOutcome
          ? {
              ...committedMsg.officialOutcome,
              idempotentReplay: true,
              committedRevision: existingState.revision,
            }
          : {
              kind: (committedMsg.actions ?? []).some((a) => a.outcomeKind === 'verified_mutation')
                ? 'verified_mutation'
                : (committedMsg.proposalIds?.length ?? 0) > 0
                  ? 'pending_proposal'
                  : 'read_only',
              verifiedMutationsCount: (committedMsg.actions ?? []).filter(
                (a) => a.outcomeKind === 'verified_mutation',
              ).length,
              pendingProposalsCount: committedMsg.proposalIds?.length ?? 0,
              failedActionsCount: (committedMsg.actions ?? []).filter(
                (a) => a.outcomeKind === 'failed',
              ).length,
              readOnlyActionsCount: (committedMsg.actions ?? []).filter(
                (a) => a.outcomeKind === 'read_only',
              ).length,
              verifiedWorkoutSwaps: [],
              idempotentReplay: true,
              committedRevision: existingState.revision,
            };
        return {
          ok: true,
          persisted: false,
          idempotentReplay: true,
          attempts: 1,
          state: existingState,
          reply: committedMsg.content,
          actions: committedMsg.actions ?? [],
          createdProposals: recoveredProposals,
          officialOutcome: recoveredOutcome,
          modelsUsed: [],
          latencyMs: 0,
          replyWasGoverned: true,
          bufferedDeltas: committedMsg.content ? [committedMsg.content] : [],
        };
      }
    }
  }

  let winningPreState: GutoState | null = null;
  let bufferedDeltas: string[] = [];
  let preCommitReplyWasGoverned = false;

  const outcome = await runWithServerRevisionReevaluation<TTurnResult>({
    userId: params.userId,
    repository,
    expectedRevision: params.expectedRevision,
    saveOptions: cleanTurnId
      ? {
          idempotencyKey: `turn:${cleanTurnId}`,
          actorId: params.userId,
          commandType: 'chat_turn',
        }
      : undefined,
    execute: async (officialServerState, attempt) => {
      // Descarta completamente estado/deltas da tentativa obsoleta em caso de retry de revisão
      bufferedDeltas = [];
      winningPreState = officialServerState;

      const turnResult = await params.runTurn(officialServerState, {
        onToolAction: () => {
          // Ações são emitidas apenas a partir dos desfechos verificados após o commit oficial.
        },
        onTextDelta: (delta) => {
          if (delta) bufferedDeltas.push(delta);
        },
      });

      // Verifica e governa a fala antes do commit para que `state.messages` persistido
      // concorde 100% com a resposta final e com o streaming.
      const preVerified = verifyTurnOfficialOutcome({
        preState: officialServerState,
        postState: turnResult.nextState,
        turnResult,
        attempt,
        committedRevision: officialServerState.revision + 1,
        requireVerifiedMutation: params.requireVerifiedMutation,
      });
      preCommitReplyWasGoverned = preVerified.replyWasGoverned;

      const governedState = patchPersistedTurnMessage(turnResult.nextState, {
        clientTurnId: cleanTurnId,
        reply: preVerified.governedReply,
        actions: preVerified.normalizedActions,
        officialOutcome: preVerified.officialOutcome,
      });

      return {
        nextState: governedState,
        shouldPersist: true,
        result: turnResult,
      };
    },
  });

  // Re-verifica contra o estado oficial efetivamente GRAVADO retornado pelo repositório
  const postVerified = verifyTurnOfficialOutcome({
    preState: winningPreState ?? outcome.state,
    postState: outcome.state,
    turnResult: outcome.result,
    attempt: outcome.attempts,
    committedRevision: outcome.state.revision,
    requireVerifiedMutation: params.requireVerifiedMutation,
  });

  const finalReply = postVerified.governedReply;
  const finalOutcome = postVerified.officialOutcome;
  const finalActions = postVerified.normalizedActions;
  const finalState = patchPersistedTurnMessage(outcome.state, {
    clientTurnId: cleanTurnId,
    reply: finalReply,
    actions: finalActions,
    officialOutcome: finalOutcome,
  });

  // RETENCAO POS-COMMIT (consolidacao V2 2026-12-11): somente agora — commit
  // oficial confirmado e fala pos-verificada — a retencao de memoria do turno
  // vencedor e executada. Tentativas descartadas por conflito de revisao nunca
  // chegam aqui; replay idempotente tambem nao retem de novo.
  let memoryRetention:
    | {
        attempted: boolean;
        ok: boolean;
        error?: string;
        storedCount?: number;
        skippedReason?: string;
      }
    | undefined;
  if (
    outcome.persisted &&
    !outcome.idempotentReplayFromTx &&
    outcome.result.pendingMemoryRetention &&
    params.onCommittedRetention
  ) {
    try {
      const retentionResult = await params.onCommittedRetention(
        outcome.result.pendingMemoryRetention,
      );
      memoryRetention = {
        attempted: true,
        ok: true,
        ...(typeof retentionResult?.storedCount === 'number'
          ? { storedCount: retentionResult.storedCount }
          : Array.isArray(retentionResult?.stored)
            ? { storedCount: retentionResult.stored.length }
            : {}),
        ...(retentionResult?.skippedReason
          ? { skippedReason: retentionResult.skippedReason }
          : {}),
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err ?? 'unknown');
      console.error('[guto-commands] Post-commit Mem0 retention failed:', err);
      memoryRetention = { attempted: true, ok: false, error: msg.slice(0, 300) };
    }
  }

  return {
    ok: true,
    persisted: outcome.persisted,
    idempotentReplay: Boolean(outcome.idempotentReplayFromTx),
    attempts: outcome.attempts,
    state: finalState,
    reply: finalReply,
    actions: finalActions,
    createdProposals: outcome.result.createdProposals,
    officialOutcome: finalOutcome,
    modelsUsed: outcome.result.modelsUsed,
    latencyMs: outcome.result.latencyMs,
    replyWasGoverned: postVerified.replyWasGoverned || preCommitReplyWasGoverned,
    bufferedDeltas,
    memoryRetention,
    rawResult: outcome.result,
  };
}

/**
 * Núcleo transacional honesto para SSE:
 * - Delega ao mesmo núcleo `executeHonestTransactionalTurn` da rota JSON.
 * - Acumula ações e deltas em memória e SOMENTE emite `action`, `delta` e `done`
 *   DEPOIS que a persistência oficial e a verificação do estado gravado forem confirmadas.
 * - Em caso de conflito de revisão, descarta o buffer da tentativa obsoleta e reavalia do zero.
 * - Em caso de falha de persistência, emite exclusivamente `event: error` com `persisted: false`.
 */
export async function executeHonestTransactionalStreamTurn<
  TTurnResult extends TransactionalTurnPayload,
>(params: {
  userId: string;
  clientTurnId?: string;
  expectedRevision?: number;
  repository?: GutoRepository;
  requireVerifiedMutation?: boolean;
  onCommittedRetention?: (
    retention: NonNullable<TransactionalTurnPayload['pendingMemoryRetention']>,
  ) => Promise<
    | { storedCount?: number; stored?: unknown[]; skippedReason?: string }
    | void
  >;
  runTurn: (
    officialState: GutoState,
    callbacks: {
      onToolAction: (action: {
        toolName: string;
        humanLabel: string;
        ok: boolean;
        outcomeKind?: OfficialActionOutcomeKind;
        summary: string;
      }) => void;
      onTextDelta: (delta: string) => void;
    },
  ) => Promise<TTurnResult>;
  emit: (event: TransactionalStreamEvent['event'], data: Record<string, unknown>) => void;
}): Promise<{
  ok: boolean;
  persisted: boolean;
  idempotentReplay?: boolean;
  officialOutcome?: TurnOfficialOutcome;
}> {
  const streamStartedAt = Date.now();
  params.emit('phase', { status: 'thinking', startedAt: streamStartedAt });

  try {
    const outcome = await executeHonestTransactionalTurn<TTurnResult>({
      userId: params.userId,
      clientTurnId: params.clientTurnId,
      expectedRevision: params.expectedRevision,
      repository: params.repository,
      requireVerifiedMutation: params.requireVerifiedMutation,
      onCommittedRetention: params.onCommittedRetention,
      runTurn: params.runTurn,
    });

    // COMMIT OFICIAL E VERIFICAÇÃO CONCLUÍDOS! Emitir ações verificadas, resposta governada e estado final.
    for (const action of outcome.actions) {
      params.emit('action', {
        toolName: action.toolName,
        humanLabel: action.humanLabel,
        ok: action.ok,
        outcomeKind: action.outcomeKind,
        summary: action.summary,
        persisted: outcome.persisted || outcome.idempotentReplay,
      });
    }

    const firstEmitAt = Date.now();
    params.emit('phase', {
      status: 'streaming',
      ttftMs: firstEmitAt - streamStartedAt,
      persisted: outcome.persisted,
      idempotentReplay: outcome.idempotentReplay,
    });

    let streamedChunks = 0;
    if (
      !outcome.replyWasGoverned &&
      outcome.bufferedDeltas.length > 0 &&
      outcome.bufferedDeltas.join('') === outcome.reply
    ) {
      for (const delta of outcome.bufferedDeltas) {
        streamedChunks += 1;
        params.emit('delta', { text: delta, chunkIndex: streamedChunks, ts: Date.now() });
      }
    } else if (outcome.reply) {
      streamedChunks = 1;
      params.emit('delta', { text: outcome.reply, chunkIndex: 1, ts: Date.now() });
    }

    params.emit('done', {
      reply: outcome.reply,
      nextState: outcome.state,
      actions: outcome.actions,
      createdProposals: outcome.createdProposals,
      officialOutcome: outcome.officialOutcome,
      idempotentReplay: outcome.idempotentReplay,
      modelsUsed: outcome.modelsUsed,
      modelFallbackUsed: Boolean(
        (outcome.rawResult as { modelFallbackUsed?: boolean } | undefined)?.modelFallbackUsed,
      ),
      ...((outcome.rawResult as { modelFallbackNote?: string } | undefined)?.modelFallbackNote
        ? {
            modelFallbackNote: (outcome.rawResult as { modelFallbackNote?: string })
              .modelFallbackNote,
          }
        : {}),
      latencyMs: outcome.latencyMs,
      ...(outcome.officialOutcome.stageTimingsMs
        ? { stageTimingsMs: outcome.officialOutcome.stageTimingsMs }
        : {}),
      ttftMs: firstEmitAt - streamStartedAt,
      streamedChunks,
      attempts: outcome.attempts,
      persisted: outcome.persisted || outcome.idempotentReplay,
      ...(outcome.memoryRetention ? { memoryRetention: outcome.memoryRetention } : {}),
    });

    return {
      ok: true,
      persisted: outcome.persisted,
      idempotentReplay: outcome.idempotentReplay,
      officialOutcome: outcome.officialOutcome,
    };
  } catch (err) {
    if (err instanceof RevisionConflictError) {
      params.emit('error', {
        conflict: true,
        persisted: false,
        message: err.message,
        serverState: err.serverState,
      });
      return { ok: false, persisted: false };
    }
    params.emit('error', {
      persisted: false,
      message:
        err instanceof Error
          ? err.message
          : 'Não consegui gravar essa mudança no banco oficial. Nada foi confirmado — tente novamente.',
    });
    return { ok: false, persisted: false };
  }
}
