import crypto from 'node:crypto';
import { getGeminiServerClient } from './gemini-server';
import { createGeminiModelRunner, runProactiveCheck } from './guto-agent';
import {
  getEpisodeAssimilationState,
  runCognitiveConsolidationWithGemini,
} from './guto-cognitive-map';
import { advanceStateToDate } from './guto-engine';
import { embedTextsWithGemini } from './guto-memory';
import { serverFileGutoRepository } from './guto-storage';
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
  webPushDelivered: number;
  webPushAttempted: number;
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
export async function runServerProactiveSweep(options?: {
  now?: Date;
  enforceQuietHours?: boolean;
  triggerSource?: SweepTriggerSource;
  fetchWeather?: boolean;
  runCognitiveConsolidation?: boolean;
  leaseTtlMs?: number;
  lockName?: string;
}): Promise<ProactiveSweepSummary> {
  const now = options?.now ?? new Date();
  const nowIso = now.toISOString();
  const triggerSource: SweepTriggerSource = options?.triggerSource ?? 'manual_api';
  const enforceQuietHours =
    triggerSource === 'cloud_scheduler' || triggerSource === 'background_scheduler'
      ? (options?.enforceQuietHours ?? true)
      : (options?.enforceQuietHours ?? true);
  const lockName = options?.lockName ?? PROACTIVE_SWEEP_LOCK_NAME;
  const usePostgresLease = isCloudSqlConfigured();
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
    const userIds = await serverFileGutoRepository.listAllUserIds();
    const ai = getGeminiServerClient();
    const runner = ai ? createGeminiModelRunner(ai) : null;

    const results: ProactiveSweepUserResult[] = [];
    let rolledDaysCount = 0;
    let contacted = 0;
    let silent = 0;
    let queuedPushCount = 0;
    let totalPushDelivered = 0;

    for (const userId of userIds) {
      const loaded = await serverFileGutoRepository.load(userId);
      if (!loaded || !loaded.activation.completed) {
        results.push({
          userId,
          operationalDate: loaded?.activeDate ?? getOperationalDateForTimezone(now),
          bondState: loaded?.relationshipLifecycle?.state ?? 'ACTIVE',
          decision: 'skipped',
          triggersCount: 0,
          llmCalled: false,
          webPushDelivered: 0,
          webPushAttempted: 0,
          reason: 'Ativação ainda não concluída.',
        });
        continue;
      }

      const tz = loaded.timezone ?? 'America/Sao_Paulo';
      const currentOperationalDate = getOperationalDateForTimezone(now, tz);
      let workingState = loaded;
      let rolledDayFrom: string | undefined;

      if (currentOperationalDate > workingState.activeDate) {
        rolledDayFrom = workingState.activeDate;
        workingState = advanceStateToDate(workingState, currentOperationalDate);
        rolledDaysCount += 1;
      }

      // Evaluate deterministic relationship lifecycle (never mutates user data)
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

      // Assimilation-state & periodic REM cognitive consolidation (OWED -> MEANT persisted BEFORE Gemini -> LIVED / REFUSED)
      let cognitiveConsolidatedEpisodes = 0;
      let remSynthesized = false;
      let embeddingsBackfilled = 0;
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

      if (options?.runCognitiveConsolidation !== false && ai && (hasPendingCognitive || remDue)) {
        const consolidationMode = remDue && !hasPendingCognitive ? 'rem_review' : 'incremental';
        const consolidated = await runCognitiveConsolidationWithGemini({
          state: workingState,
          ai,
          mode: consolidationMode,
          onClaimBatchPersisted: async (claimedState) => {
            await serverFileGutoRepository.save(userId, claimedState);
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

      const check = await runProactiveCheck({
        state: workingState,
        modelRunner: runner,
        weather,
        now,
        enforceQuietHours,
      });

      let webPushDelivered = 0;
      let webPushAttempted = 0;

      if (check.contacted && check.proactiveMessage) {
        const pushRes = await sendWebPushToUser(userId, {
          title: `GUTO & ${workingState.settings.userName}`,
          body: check.proactiveMessage.content.slice(0, 180),
          url: '/',
          tag: `guto-${workingState.activeDate}`,
        });
        webPushDelivered = pushRes.delivered;
        webPushAttempted = pushRes.attempted;
        totalPushDelivered += pushRes.delivered;

        if (pushRes.delivered > 0 && check.nextState.proactive.queuedPushOutbox?.length) {
          check.nextState.proactive.queuedPushOutbox[0].delivered = true;
        }
      }

      const shouldPersist =
        Boolean(rolledDayFrom) ||
        lifecycleEval.transitioned ||
        cognitiveConsolidatedEpisodes > 0 ||
        remSynthesized ||
        check.contacted ||
        check.triggersEvaluated.length > 0;

      if (shouldPersist) {
        await serverFileGutoRepository.save(userId, check.nextState);
      }

      // After consolidation in PostgreSQL, pre-populate pgvector embeddings for freshly consolidated learnings/relations
      if (usePostgresLease && ai && (cognitiveConsolidatedEpisodes > 0 || remSynthesized)) {
        const activeLearnings = (check.nextState.cognitiveMap?.learnings ?? []).filter(
          (l) => l.status !== 'retracted',
        );
        const activeRelations = (check.nextState.cognitiveMap?.relations ?? []).filter(
          (r) => !r.validUntil,
        );
        if (activeLearnings.length > 0 || activeRelations.length > 0) {
          const texts = [
            ...activeLearnings.map((l) =>
              `[${l.domain}] ${l.statement} ${l.contextCondition ?? ''}`.trim(),
            ),
            ...activeRelations.map((r) => `${r.subject} ${r.relation} ${r.object}`),
          ];
          const vectors = await embedTextsWithGemini(ai, texts).catch(() => []);
          const learnMap = new Map<string, number[]>();
          const relMap = new Map<string, number[]>();
          for (let i = 0; i < activeLearnings.length; i += 1) {
            const v = vectors[i];
            if (v && v.length === 768) learnMap.set(activeLearnings[i].id, v);
          }
          for (let j = 0; j < activeRelations.length; j += 1) {
            const v = vectors[activeLearnings.length + j];
            if (v && v.length === 768) relMap.set(activeRelations[j].id, v);
          }
          const persistedEmb = await persistCognitiveEmbeddingsInPostgres({
            userId,
            learningEmbeddings: learnMap,
            relationEmbeddings: relMap,
          });
          embeddingsBackfilled = persistedEmb.learningsUpdated + persistedEmb.relationsUpdated;
        }
      }

      if (check.contacted) {
        contacted += 1;
      } else {
        silent += 1;
      }
      queuedPushCount += check.nextState.proactive.queuedPushOutbox?.length ?? 0;

      results.push({
        userId,
        operationalDate: workingState.activeDate,
        rolledDayFrom,
        bondState: check.nextState.relationshipLifecycle?.state ?? 'ACTIVE',
        decision: check.contacted ? 'contacted' : 'silent',
        triggersCount: check.triggersEvaluated.length,
        llmCalled: check.aiCallsCount > 0,
        cognitiveConsolidatedEpisodes,
        remSynthesized,
        embeddingsBackfilled,
        messagePreview: check.proactiveMessage?.content.slice(0, 140),
        webPushDelivered,
        webPushAttempted,
        reason: check.silenceReason,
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
export function startGutoBackgroundScheduler(intervalMs: number = DEFAULT_INTERVAL_MS): void {
  if (
    process.env.K_SERVICE ||
    process.env.GUTO_DISABLE_IN_PROCESS_SCHEDULER === 'true'
  ) {
    return;
  }

  const rt = getRuntime();
  if (rt.started) return;

  const safeInterval = Math.max(60_000, intervalMs);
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
