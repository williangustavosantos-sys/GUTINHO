import { createHash } from 'node:crypto';
import {
  adaptWorkoutForMinutes,
  appendDecisionAudit,
  applyInitialCalibration,
  authorizeMissionCompletion,
  cancelOrRescheduleCommitmentWithCascade,
  commitProposal,
  completeOfficialDailyMission,
  finalizeWorkoutSession,
  generateDeterministicId,
  getActiveMemories,
  rejectProposal,
  sortCommitmentsChronologically,
  swapWorkoutExercise,
  updateCalibrationProfileAndReevaluate,
} from './guto-engine';
import { buildWorkoutSessionForDate } from './guto-plans';
import { interpretFoodDeclarationsSemantically } from './guto-food-safety';
import {
  getProposalConfirmationLine,
  getProposalRejectionLine,
} from './guto-i18n';
import {
  getActiveOperationalFacts,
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
  FitnessObjective,
  GoalSettings,
  GutoState,
  MealEntry,
  MemoryEntry,
  OnboardingStep,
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
    }
  | { type: 'reset_workout_adaptation' }
  | { type: 'finalize_workout'; outcome?: DailyMissionOutcome }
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
            return {
              nextState: stampKey({ ...serverState, messages: [...serverState.messages, errMsg] }),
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
          const result = { ok: true, xpAwarded: 0, message: 'Sessão de treino sincronizada.' };
          return {
            nextState: stampKey({ ...serverState, workout: mergedWorkout }),
            shouldPersist: true,
            result,
            idempotencyResult: makeIdemResult(result),
          };
        }

        case 'adapt_workout_minutes': {
          const clampedMin = Math.max(10, Math.min(180, Math.round(cmd.minutes)));
          const adapted = adaptWorkoutForMinutes(serverState.workout, clampedMin);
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
          const nextState = stampKey(res.nextState);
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
          const updated: GutoState = {
            ...serverState,
            commitments: serverState.commitments.map((c) =>
              c.id === cmd.commitmentId ? { ...c, status: nextStatus } : c,
            ),
          };
          const audited =
            nextStatus === 'concluido'
              ? appendDecisionAudit(updated, {
                  toolName: 'update_commitment_status',
                  humanLabel: 'Compromisso concluído',
                  summary: target.title,
                  ok: true,
                  timestamp: nowIso,
                  xpAwarded: 0,
                })
              : updated;
          const result = { ok: true, xpAwarded: 0, message: `Compromisso marcado como ${nextStatus}.` };
          return {
            nextState: stampKey(audited),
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

/**
 * Núcleo transacional honesto para SSE:
 * - Lê SEMPRE o estado oficial do servidor (PostgreSQL) via `runWithServerRevisionReevaluation`.
 * - Acumula ações de ferramenta (`action`) e fragmentos de resposta (`delta`) em buffer em memória.
 * - SOMENTE emite `action`, `delta` e `done` (`persisted: true`) DEPOIS que a persistência oficial
 *   com `saveWithRevisionCheck` for confirmada no PostgreSQL.
 * - Em caso de conflito de revisão, descarta o buffer da tentativa obsoleta, relê o estado oficial
 *   atualizado e reavalia o turno do zero.
 * - Em caso de falha de persistência, NENHUMA ação ou texto confirmando sucesso é emitido ao usuário:
 *   emite exclusivamente `event: error` com `persisted: false`.
 */
export async function executeHonestTransactionalStreamTurn<
  TTurnResult extends {
    reply: string;
    nextState: GutoState;
    actions: unknown[];
    createdProposals: unknown[];
    modelsUsed: string[];
    latencyMs: number;
  },
>(params: {
  userId: string;
  expectedRevision?: number;
  repository?: GutoRepository;
  runTurn: (
    officialState: GutoState,
    callbacks: {
      onToolAction: (action: {
        toolName: string;
        humanLabel: string;
        ok: boolean;
        summary: string;
      }) => void;
      onTextDelta: (delta: string) => void;
    },
  ) => Promise<TTurnResult>;
  emit: (event: TransactionalStreamEvent['event'], data: Record<string, unknown>) => void;
}): Promise<{ ok: boolean; persisted: boolean }> {
  const streamStartedAt = Date.now();
  params.emit('phase', { status: 'thinking', startedAt: streamStartedAt });

  try {
    let bufferedActions: Array<{
      toolName: string;
      humanLabel: string;
      ok: boolean;
      summary: string;
    }> = [];
    let bufferedDeltas: string[] = [];

    const outcome = await runWithServerRevisionReevaluation<TTurnResult>({
      userId: params.userId,
      repository: params.repository ?? serverFileGutoRepository,
      expectedRevision: params.expectedRevision,
      execute: async (officialServerState) => {
        bufferedActions = [];
        bufferedDeltas = [];

        const turnResult = await params.runTurn(officialServerState, {
          onToolAction: (action) => {
            bufferedActions.push({
              toolName: action.toolName,
              humanLabel: action.humanLabel,
              ok: action.ok,
              summary: action.summary,
            });
          },
          onTextDelta: (delta) => {
            if (delta) bufferedDeltas.push(delta);
          },
        });

        return {
          nextState: turnResult.nextState,
          shouldPersist: true,
          result: turnResult,
        };
      },
    });

    // COMMIT NO POSTGRESQL CONFIRMADO! Agora é honesto emitir ações, resposta e estado final.
    for (const action of bufferedActions) {
      params.emit('action', { ...action, persisted: true });
    }

    const firstEmitAt = Date.now();
    params.emit('phase', {
      status: 'streaming',
      ttftMs: firstEmitAt - streamStartedAt,
      persisted: true,
    });

    let streamedChunks = 0;
    if (bufferedDeltas.length > 0) {
      for (const delta of bufferedDeltas) {
        streamedChunks += 1;
        params.emit('delta', { text: delta, chunkIndex: streamedChunks, ts: Date.now() });
      }
    } else if (outcome.result.reply) {
      streamedChunks = 1;
      params.emit('delta', { text: outcome.result.reply, chunkIndex: 1, ts: Date.now() });
    }

    params.emit('done', {
      reply: outcome.result.reply,
      nextState: outcome.state,
      actions: outcome.result.actions,
      createdProposals: outcome.result.createdProposals,
      modelsUsed: outcome.result.modelsUsed,
      latencyMs: outcome.result.latencyMs,
      ttftMs: firstEmitAt - streamStartedAt,
      streamedChunks,
      attempts: outcome.attempts,
      persisted: outcome.persisted,
    });

    return { ok: true, persisted: outcome.persisted };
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
