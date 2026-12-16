import crypto from 'node:crypto';
import { getGutoIntelligence, isGutoBrainV2Enabled } from './guto-intelligence';
import { runProactiveCheckV2 } from './guto-brain-v2';
import { runProactiveCheck, type AgentModelRunner } from './guto-agent';
import {
  getEpisodeAssimilationState,
  runCognitiveConsolidationWithGemini,
  syncCognitiveEmbeddingsForState,
} from './guto-cognitive-map';
import { advanceStateToDate } from './guto-engine';
import { serverFileGutoRepository, type GutoRepository } from './guto-storage';
import {
  evaluateRelationshipLifecycle,
  getOperationalDateForTimezone,
} from './guto-time-and-bond';
import { fetchLocalWeatherForCity } from './guto-weather';
import { sendWebPushToUser } from './guto-webpush';
import {
  acquireSchedulerLease,
  getSchedulerLeaseStatus,
  isCloudSqlConfigured,
  persistCognitiveEmbeddingsInPostgres,
  releaseSchedulerLease,
} from '../src/db/guto-pg-repository.ts';
import type { GutoState } from './guto-types';

export type SweepTriggerSource = 'cloud_scheduler' | 'background_scheduler' | 'manual_api';

export interface ProactiveSweepUserResult {
  userId: string;
  operationalDate: string;
  rolledDayFrom?: string;
  bondState: string;
  decision: 'contacted' | 'silent' | 'skipped';
  triggersCount: number;
  llmCalled: boolean;
  cognitiveConsolidatedEpisodes?: number;
  remSynthesized?: boolean;
  embeddingsBackfilled?: number;
  messagePreview?: string;
  notificationUrl?: string;
  webPushDelivered: number;
  webPushAcceptedByService: number;
  webPushAttempted: number;
  deviceDeliveryVerified: false;
  reason?: string;
}

export interface ProactiveSweepSummary {
  ok: true;
  skipped?: boolean;
  skipReason?: string;
  lockHeldBy?: string;
  lockExpiresAt?: string;
  lockBackend: 'postgres_distributed_lease' | 'in_process_guard';
  ranAt: string;
  triggerSource: SweepTriggerSource;
  enforceQuietHours: boolean;
  evaluated: number;
  rolledDaysCount: number;
  contacted: number;
  silent: number;
  queuedPushCount: number;
  totalPushDelivered: number;
  pushDeliveryMode: 'web_push_vapid_and_persisted_outbox';
  results: ProactiveSweepUserResult[];
}

interface SchedulerRuntimeState {
  started: boolean;
  startedAt: string | null;
  intervalMs: number;
  runsCount: number;
  lastSweepAt: string | null;
  nextSweepAt: string | null;
  inFlight: boolean;
  lastSummary: ProactiveSweepSummary | null;
  lastError: string | null;
  timer?: ReturnType<typeof setInterval>;
}

const DEFAULT_INTERVAL_MS = 15 * 60 * 1000; // 15 minutes
export const PROACTIVE_SWEEP_LOCK_NAME = 'guto_proactive_sweep';
const DEFAULT_LEASE_TTL_MS = 5 * 60 * 1000; // 5 minutes automatic recovery TTL

const globalScheduler = globalThis as typeof globalThis & {
  __gutoSchedulerState?: SchedulerRuntimeState;
};

function getRuntime(): SchedulerRuntimeState {
  if (!globalScheduler.__gutoSchedulerState) {
    globalScheduler.__gutoSchedulerState = {
      started: false,
      startedAt: null,
      intervalMs: DEFAULT_INTERVAL_MS,
      runsCount: 0,
      lastSweepAt: null,
      nextSweepAt: null,
      inFlight: false,
      lastSummary: null,
      lastError: null,
    };
  }
  return globalScheduler.__gutoSchedulerState;
}

/**
 * Executa a varredura real do servidor sobre todas as Duplas persistidas:
 * 0) Adquire trava distribuída no PostgreSQL (`scheduler_locks`) + guarda em processo
 *    para impedir execuções concorrentes ou sobrepostas entre instâncias Cloud Run.
 * 1) Vira automaticamente o dia operacional (corte 04:00 no fuso local de cada pessoa) via advanceStateToDate.
 * 2) Atualiza o ciclo de vida relacional (ACTIVE -> AT_RISK -> DECAYING -> DORMANT_PENDING_VALIDATION).
 * 3) Consolida episódios novos (OWED -> MEANT persistido antes do Gemini -> LIVED / REFUSED) + revisão REM semanal
 *    e persiste embeddings no pgvector do PostgreSQL.
 * 4) Reavalia compromissos, clima, limitações e gatilhos determinísticos ($0) respeitando silêncio noturno
 *    e deduplicação (`handledTriggerKeys`).
 * 5) Aciona Gemini apenas quando há gatilho real inédito — decidindo entre falar ou silêncio respeitoso.
 * 6) Tenta entrega real via Web Push VAPID + outbox persistido quando o app está fechado.
 */
export interface ProactiveDispatchRevalidation {
  ok: boolean;
  reason?: 'commitment_cancelled_after_save' | 'user_resumed_chat' | 'outbox_entry_no_longer_queued';
}

/**
 * Revalidacao na fronteira de despacho (consolidacao V2 2026-12-11, regressoes
 * do HANDOFF-TOM): entre a gravacao da intervencao proativa e o disparo do Web
 * Push, o estado oficial pode ter mudado. Antes de despachar, recarregue o
 * estado e confirme que a intervencao continua vigente:
 *  - cancel-after-save: o compromisso vinculado (commitmentId) foi cancelado
 *    ou removido depois da gravacao -> NAO enviar.
 *  - chat-during-model: o usuario retomou o chat depois da avaliacao (nova
 *    mensagem de usuario que nao existia no estado avaliado) -> a intervencao
 *    perde a vez, NAO enviar.
 *  - a entrada da fila oficial (outbox) nao esta mais enfileirada -> NAO enviar.
 */
export function revalidateProactiveDispatchAtBoundary(params: {
  persistedState: GutoState;
  latestState: GutoState;
}): ProactiveDispatchRevalidation {
  const { persistedState, latestState } = params;
  const entry = persistedState.proactive.queuedPushOutbox?.[0];

  if (entry?.commitmentId) {
    const commitment = latestState.commitments?.find((c) => c.id === entry.commitmentId);
    if (!commitment || commitment.status === 'cancelado') {
      return { ok: false, reason: 'commitment_cancelled_after_save' };
    }
  }

  if (entry) {
    const stillQueued = (latestState.proactive.queuedPushOutbox ?? []).some(
      (e) => e.id === entry.id && !e.delivered,
    );
    if (!stillQueued && latestState.revision !== persistedState.revision) {
      return { ok: false, reason: 'outbox_entry_no_longer_queued' };
    }
  }

  const knownUserMsgIds = new Set(
    (persistedState.messages ?? []).filter((m) => m.role === 'user').map((m) => m.id),
  );
  const userResumed = (latestState.messages ?? []).some(
    (m) => m.role === 'user' && !knownUserMsgIds.has(m.id),
  );
  if (userResumed) {
    return { ok: false, reason: 'user_resumed_chat' };
  }

  return { ok: true };
}

export async function runServerProactiveSweep(options?: {
  now?: Date;
  enforceQuietHours?: boolean;
  triggerSource?: SweepTriggerSource;
  fetchWeather?: boolean;
  runCognitiveConsolidation?: boolean;
  leaseTtlMs?: number;
  lockName?: string;
  repository?: GutoRepository;
  modelRunner?: AgentModelRunner | null;
  pushDispatcher?: typeof sendWebPushToUser;
  userIds?: string[];
}): Promise<ProactiveSweepSummary> {
  const now = options?.now ?? new Date();
  const nowIso = now.toISOString();
  const triggerSource: SweepTriggerSource = options?.triggerSource ?? 'manual_api';
  const enforceQuietHours =
    triggerSource === 'cloud_scheduler' || triggerSource === 'background_scheduler'
      ? (options?.enforceQuietHours ?? true)
      : (options?.enforceQuietHours ?? true);
  const lockName = options?.lockName ?? PROACTIVE_SWEEP_LOCK_NAME;
  const repository = options?.repository ?? serverFileGutoRepository;
  const pushDispatcher = options?.pushDispatcher ?? sendWebPushToUser;
  const usePostgresLease = !options?.repository && isCloudSqlConfigured();
  const lockBackend = usePostgresLease ? 'postgres_distributed_lease' : 'in_process_guard';
  const rt = getRuntime();

  // In-process concurrency guard (fast path)
  if (rt.inFlight) {
    return {
      ok: true,
      skipped: true,
      skipReason: 'sweep_already_in_progress',
      lockHeldBy: `local-pid-${process.pid}`,
      lockBackend,
      ranAt: nowIso,
      triggerSource,
      enforceQuietHours,
      evaluated: 0,
      rolledDaysCount: 0,
      contacted: 0,
      silent: 0,
      queuedPushCount: 0,
      totalPushDelivered: 0,
      pushDeliveryMode: 'web_push_vapid_and_persisted_outbox',
      results: [],
    };
  }

  const ownerId = `${process.env.K_REVISION || 'node'}-${process.pid}-${crypto.randomBytes(4).toString('hex')}`;
  let pgLeaseAcquired = false;

  if (usePostgresLease) {
    const lease = await acquireSchedulerLease({
      lockName,
      ownerId,
      leaseTtlMs: options?.leaseTtlMs ?? DEFAULT_LEASE_TTL_MS,
      triggerSource,
    });
    if (!lease.acquired) {
      return {
        ok: true,
        skipped: true,
        skipReason: 'sweep_already_in_progress',
        lockHeldBy: lease.heldBy,
        lockExpiresAt: lease.expiresAt,
        lockBackend,
        ranAt: nowIso,
        triggerSource,
        enforceQuietHours,
        evaluated: 0,
        rolledDaysCount: 0,
        contacted: 0,
        silent: 0,
        queuedPushCount: 0,
        totalPushDelivered: 0,
        pushDeliveryMode: 'web_push_vapid_and_persisted_outbox',
        results: [],
      };
    }
    pgLeaseAcquired = true;
  }

  rt.inFlight = true;
  let finalLockStatus: 'completed' | 'failed' = 'completed';

  try {
    const userIds = options?.userIds ?? (await repository.listAllUserIds());
    const intelligence = options?.modelRunner !== undefined ? null : getGutoIntelligence();
    const runner =
      options?.modelRunner !== undefined
        ? options.modelRunner
        : intelligence
          ? intelligence.modelRunner
          : null;

    const results: ProactiveSweepUserResult[] = [];
    let rolledDaysCount = 0;
    let contacted = 0;
    let silent = 0;
    let queuedPushCount = 0;
    let totalPushDelivered = 0;

    for (const userId of userIds) {
      const loaded = await repository.load(userId);
      if (!loaded || !loaded.activation.completed) {
        results.push({
          userId,
          operationalDate: loaded?.activeDate ?? getOperationalDateForTimezone(now),
          bondState: loaded?.relationshipLifecycle?.state ?? 'ACTIVE',
          decision: 'skipped',
          triggersCount: 0,
          llmCalled: false,
          webPushDelivered: 0,
          webPushAcceptedByService: 0,
          webPushAttempted: 0,
          deviceDeliveryVerified: false,
          reason: 'Ativação ainda não concluída.',
        });
        continue;
      }

      let workingState = loaded;
      let expectedRev = loaded.revision;
      let rolledDayFrom: string | undefined;
      let cognitiveConsolidatedEpisodes = 0;
      let remSynthesized = false;
      let embeddingsBackfilled = 0;
      let check: Awaited<ReturnType<typeof runProactiveCheck>> | null = null;
      let persistedState: GutoState = loaded;
      let didPersist = false;
      let persistenceFailedReason: string | undefined;
      let proactiveEvaluationFailed = false;

      // Reavaliação transacional com concorrência otimista (`saveWithRevisionCheck`) ANTES de qualquer Web Push:
      // se a gravação no PostgreSQL falhar ou der conflito não resolvido, NENHUM Web Push é disparado!
      for (let attempt = 1; attempt <= 2; attempt += 1) {
        const latestLoaded = attempt === 1 ? loaded : await repository.load(userId);
        if (!latestLoaded || !latestLoaded.activation.completed) {
          check = null;
          break;
        }
        workingState = latestLoaded;
        expectedRev = latestLoaded.revision;
        persistedState = latestLoaded;
        cognitiveConsolidatedEpisodes = 0;
        remSynthesized = false;

        const currentOpDate = getOperationalDateForTimezone(now, workingState.timezone ?? 'America/Sao_Paulo');
        if (currentOpDate > workingState.activeDate) {
          // A virada, Missão e XP oficiais não aguardam o provedor da conversa.
          const previousDate = workingState.activeDate;
          try {
            workingState = await repository.saveWithRevisionCheck(
              userId,
              advanceStateToDate(workingState, currentOpDate),
              expectedRev,
            );
            expectedRev = workingState.revision;
            persistedState = workingState;
            rolledDayFrom = previousDate;
            rolledDaysCount += 1;
          } catch (err) {
            if (err instanceof Error && err.name === 'RevisionConflictError' && attempt < 2) continue;
            persistenceFailedReason = err instanceof Error ? err.message : 'Virada operacional não persistida.';
            break;
          }
        }

        const currentLifecycle = workingState.relationshipLifecycle ?? {
          state: 'ACTIVE' as const,
          lastPresenceDay: workingState.activeDate,
          consecutiveAbsenceDays: 0,
          enteredStateAt: nowIso,
          lastEvaluatedAt: nowIso,
        };
        const lifecycleEval = evaluateRelationshipLifecycle(
          currentLifecycle,
          workingState.activeDate,
          nowIso,
        );
        if (
          lifecycleEval.transitioned ||
          lifecycleEval.snapshot.consecutiveAbsenceDays !== currentLifecycle.consecutiveAbsenceDays
        ) {
          workingState = {
            ...workingState,
            relationshipLifecycle: lifecycleEval.snapshot,
          };
        }

        const cogMap = workingState.cognitiveMap;
        const hasPendingCognitive =
          (cogMap?.episodes.some(
            (e) =>
              !e.retracted &&
              (getEpisodeAssimilationState(e) === 'OWED' ||
                getEpisodeAssimilationState(e) === 'MEANT'),
          ) ??
            false) ||
          (cogMap?.learnings.some((l) => l.needsRevalidation && l.status !== 'retracted') ?? false);
        const lastRemMs = cogMap?.lastRemSynthesisAt ? Date.parse(cogMap.lastRemSynthesisAt) : 0;
        const remDue =
          (cogMap?.learnings.some((l) => l.status !== 'retracted') ?? false) &&
          (!lastRemMs || now.getTime() - lastRemMs >= 7 * 86_400_000);

        // CONGELADO (Missão Beta 1, Est.1): consolidação cognitiva, síntese REM
        // e backfill de embeddings NÃO rodam no Beta 1 (exigem GUTO_COGNITIVE_JOBS=1
        // explícito, além da opção da chamada). Sem consolidação, o backfill de
        // embeddings abaixo também não dispara (contadores permanecem 0).
        if (
          process.env.GUTO_COGNITIVE_JOBS === '1' &&
          options?.runCognitiveConsolidation !== false &&
          intelligence &&
          (hasPendingCognitive || remDue)
        ) {
          const consolidationMode = remDue && !hasPendingCognitive ? 'rem_review' : 'incremental';
          const consolidated = await runCognitiveConsolidationWithGemini({
            state: workingState,
            structuredRunner: intelligence.structuredRunner,
            mode: consolidationMode,
            onClaimBatchPersisted: async (claimedState) => {
              const claimed = await repository.saveWithRevisionCheck(
                userId,
                claimedState,
                expectedRev,
              );
              expectedRev = claimed.revision;
            },
          }).catch(() => null);
          if (
            consolidated?.ran &&
            (consolidated.episodesProcessed > 0 ||
              consolidated.recoveredEpisodeIds.length > 0 ||
              consolidated.updatedLearnings.length > 0 ||
              consolidated.livingProfileUpdated)
          ) {
            workingState = consolidated.nextState;
            cognitiveConsolidatedEpisodes = consolidated.episodesProcessed;
            remSynthesized = consolidationMode === 'rem_review' || consolidated.livingProfileUpdated;
          }
        }

        const city = workingState.activation.calibration.city?.trim() ?? '';
        const weather =
          options?.fetchWeather !== false && city
            ? await fetchLocalWeatherForCity(city, workingState.activation.calibration.country).catch(
                () => null,
              )
            : null;

        let evaluatedCheck: Awaited<ReturnType<typeof runProactiveCheck>>;
        try {
          // MESMA INTELIGENCIA EM TODAS AS SUPERFICIES (consolidacao V2 2026-12-11):
          // com a flag V2 ligada e a inteligencia real disponivel, o scheduler usa
          // runProactiveCheckV2 — o mesmo cerebro do chat/streaming/proatividade HTTP.
          // Sem inteligencia real (ex.: testes com modelRunner injetado), o caminho V1
          // permanece como fallback explicito desta varredura.
          if (isGutoBrainV2Enabled() && intelligence?.decisionClient && intelligence?.v2VoiceRunner) {
            evaluatedCheck = await runProactiveCheckV2({
              state: workingState,
              decisionClient: intelligence.decisionClient,
              voiceRunner: intelligence.v2VoiceRunner,
              executorRunner: intelligence.v2ExecutorRunner,
              memoryPort: intelligence.memoryPort,
              weather,
              now,
              enforceQuietHours,
            });
          } else {
            evaluatedCheck = await runProactiveCheck({
              state: workingState,
              modelRunner: runner,
              weather,
              now,
              enforceQuietHours,
            });
          }
        } catch {
          proactiveEvaluationFailed = true;
          break;
        }

        const shouldPersist =
          lifecycleEval.transitioned ||
          cognitiveConsolidatedEpisodes > 0 ||
          remSynthesized ||
          evaluatedCheck.contacted ||
          evaluatedCheck.triggersEvaluated.length > 0;

        if (!shouldPersist) {
          check = evaluatedCheck;
          persistedState = workingState;
          didPersist = false;
          break;
        }

        try {
          // HONESTIDADE OPERACIONAL: persiste oficialmente ANTES de disparar Web Push!
          persistedState = await repository.saveWithRevisionCheck(
            userId,
            evaluatedCheck.nextState,
            expectedRev,
          );
          check = { ...evaluatedCheck, nextState: persistedState };
          didPersist = true;
          persistenceFailedReason = undefined;
          break;
        } catch (err) {
          const isRevConflict = err instanceof Error && err.name === 'RevisionConflictError';
          if (isRevConflict && attempt < 2) {
            continue;
          }
          persistenceFailedReason =
            err instanceof Error ? err.message : 'Falha ao persistir varredura no PostgreSQL.';
          check = null;
          didPersist = false;
          break;
        }
      }

      if (!check) {
        results.push({
          userId,
          operationalDate: persistedState.activeDate,
          rolledDayFrom,
          bondState: persistedState.relationshipLifecycle?.state ?? 'ACTIVE',
          decision: 'skipped',
          triggersCount: 0,
          llmCalled: proactiveEvaluationFailed && runner !== null,
          webPushDelivered: 0,
          webPushAcceptedByService: 0,
          webPushAttempted: 0,
          deviceDeliveryVerified: false,
          reason: proactiveEvaluationFailed
            ? 'Avaliação proativa indisponível; nenhum contato enviado. Ações pendentes permanecem disponíveis.'
            : persistenceFailedReason ?? 'Persistência oficial não concluída; nenhum push enviado.',
        });
        continue;
      }

      let webPushDelivered = 0;
      let webPushAttempted = 0;
      const latestOutbox = persistedState.proactive.queuedPushOutbox?.[0];
      const notificationUrl = latestOutbox?.url ?? '/?tab=guto';
      const notificationTag = latestOutbox?.tag ?? `guto-${persistedState.activeDate}`;

      // REVALIDACAO NA FRONTEIRA DE DESPACHO: recarrega o estado oficial e confirma
      // que a intervencao continua vigente ANTES de qualquer Web Push.
      let dispatchSuppressedReason: string | undefined;
      if (didPersist && check.contacted && check.proactiveMessage) {
        const latestForDispatch = await repository.load(userId).catch(() => null);
        if (latestForDispatch && latestForDispatch.revision !== persistedState.revision) {
          const revalidation = revalidateProactiveDispatchAtBoundary({
            persistedState,
            latestState: latestForDispatch,
          });
          if (!revalidation.ok) {
            dispatchSuppressedReason = revalidation.reason;
          }
        }
      }

      // SOMENTE dispara Web Push depois de persistência confirmada no repositório oficial!
      if (didPersist && check.contacted && check.proactiveMessage && !dispatchSuppressedReason) {
        const pushRes = await pushDispatcher(userId, {
          title: `GUTO & ${persistedState.settings.userName}`,
          body: check.proactiveMessage.content.slice(0, 180),
          url: notificationUrl,
          tag: notificationTag,
        });
        webPushDelivered = pushRes.delivered;
        webPushAttempted = pushRes.attempted;
        totalPushDelivered += pushRes.delivered;

        if (pushRes.delivered > 0 && persistedState.proactive.queuedPushOutbox?.length) {
          const markedOutbox = persistedState.proactive.queuedPushOutbox.map((entry, idx) =>
            idx === 0 ? { ...entry, delivered: true } : entry,
          );
          await repository
            .saveWithRevisionCheck(
              userId,
              {
                ...persistedState,
                proactive: {
                  ...persistedState.proactive,
                  queuedPushOutbox: markedOutbox,
                },
              },
              persistedState.revision,
            )
            .catch(() => null);
        }
      }

      // After consolidation in PostgreSQL, pre-populate pgvector embeddings for freshly consolidated learnings/relations
      if (usePostgresLease && intelligence && (cognitiveConsolidatedEpisodes > 0 || remSynthesized)) {
        const persistedEmb = await syncCognitiveEmbeddingsForState({
          embeddingClient: intelligence.embeddingClient,
          userId,
          state: persistedState,
          persistEmbeddings: persistCognitiveEmbeddingsInPostgres,
        }).catch(() => ({ learningsUpdated: 0, relationsUpdated: 0 }));
        embeddingsBackfilled = persistedEmb.learningsUpdated + persistedEmb.relationsUpdated;
      }

      if (check.contacted) {
        contacted += 1;
      } else {
        silent += 1;
      }
      queuedPushCount += persistedState.proactive.queuedPushOutbox?.length ?? 0;

      results.push({
        userId,
        operationalDate: persistedState.activeDate,
        rolledDayFrom,
        bondState: persistedState.relationshipLifecycle?.state ?? 'ACTIVE',
        decision: check.contacted ? 'contacted' : 'silent',
        triggersCount: check.triggersEvaluated.length,
        llmCalled: check.aiCallsCount > 0,
        cognitiveConsolidatedEpisodes,
        remSynthesized,
        embeddingsBackfilled,
        messagePreview: check.proactiveMessage?.content.slice(0, 140),
        notificationUrl: check.contacted ? notificationUrl : undefined,
        webPushDelivered,
        webPushAcceptedByService: webPushDelivered,
        webPushAttempted,
        deviceDeliveryVerified: false,
        reason: dispatchSuppressedReason
          ? `Push suprimido na fronteira de despacho: ${dispatchSuppressedReason}.`
          : check.silenceReason,
      });
    }

    const summary: ProactiveSweepSummary = {
      ok: true,
      lockBackend,
      ranAt: nowIso,
      triggerSource,
      enforceQuietHours,
      evaluated: results.length,
      rolledDaysCount,
      contacted,
      silent,
      queuedPushCount,
      totalPushDelivered,
      pushDeliveryMode: 'web_push_vapid_and_persisted_outbox',
      results,
    };

    rt.runsCount += 1;
    rt.lastSweepAt = nowIso;
    rt.lastSummary = summary;
    rt.lastError = null;
    if (rt.started) {
      rt.nextSweepAt = new Date(Date.now() + rt.intervalMs).toISOString();
    }

    return summary;
  } catch (err) {
    finalLockStatus = 'failed';
    rt.lastError = err instanceof Error ? err.message : 'Erro na varredura agendada.';
    throw err;
  } finally {
    rt.inFlight = false;
    if (pgLeaseAcquired) {
      await releaseSchedulerLease({
        lockName,
        ownerId,
        status: finalLockStatus,
        triggerSource,
      }).catch(() => null);
    }
  }
}

/**
 * Inicia o agendador contínuo local em segundo plano (chamado via instrumentation.ts).
 * Em Cloud Run (`K_SERVICE` definido) ou quando `GUTO_DISABLE_IN_PROCESS_SCHEDULER=true`,
 * o agendador em processo não é iniciado pois o Cloud Scheduler externo aciona `/api/guto/proactive/sweep`.
 */
export function startGutoBackgroundScheduler(intervalMs?: number): void {
  if (
    process.env.K_SERVICE ||
    process.env.GUTO_DISABLE_IN_PROCESS_SCHEDULER === 'true'
  ) {
    return;
  }

  const rt = getRuntime();
  if (rt.started) return;

  const envIntervalRaw = process.env.GUTO_SCHEDULER_INTERVAL_MS?.trim();
  const envInterval = envIntervalRaw ? Number(envIntervalRaw) : NaN;
  const requestedInterval =
    typeof intervalMs === 'number' && Number.isFinite(intervalMs)
      ? intervalMs
      : Number.isFinite(envInterval) && envInterval > 0
        ? envInterval
        : DEFAULT_INTERVAL_MS;
  const safeInterval = Math.max(60_000, Math.round(requestedInterval));
  rt.started = true;
  rt.startedAt = new Date().toISOString();
  rt.intervalMs = safeInterval;
  rt.nextSweepAt = new Date(Date.now() + safeInterval).toISOString();

  const tick = async () => {
    if (rt.inFlight) return;
    try {
      await runServerProactiveSweep({
        triggerSource: 'background_scheduler',
        enforceQuietHours: true,
      });
    } catch (err) {
      rt.lastError = err instanceof Error ? err.message : 'Erro na varredura agendada.';
    } finally {
      rt.nextSweepAt = new Date(Date.now() + rt.intervalMs).toISOString();
    }
  };

  rt.timer = setInterval(() => {
    void tick();
  }, safeInterval);
  if (typeof rt.timer.unref === 'function') {
    rt.timer.unref();
  }
}

export async function getSchedulerStatus() {
  const rt = getRuntime();
  const distributedLease = await getSchedulerLeaseStatus(PROACTIVE_SWEEP_LOCK_NAME);
  return {
    started: rt.started,
    startedAt: rt.startedAt,
    intervalMs: rt.intervalMs,
    runsCount: rt.runsCount,
    lastSweepAt: rt.lastSweepAt,
    nextSweepAt: rt.nextSweepAt,
    inFlight: rt.inFlight,
    distributedLease,
    lastError: rt.lastError,
    lastSummary: rt.lastSummary
      ? {
          ranAt: rt.lastSummary.ranAt,
          triggerSource: rt.lastSummary.triggerSource,
          enforceQuietHours: rt.lastSummary.enforceQuietHours,
          evaluated: rt.lastSummary.evaluated,
          rolledDaysCount: rt.lastSummary.rolledDaysCount,
          contacted: rt.lastSummary.contacted,
          silent: rt.lastSummary.silent,
          totalPushDelivered: rt.lastSummary.totalPushDelivered,
        }
      : null,
  };
}
