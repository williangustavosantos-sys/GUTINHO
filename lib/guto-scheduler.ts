import { getGeminiServerClient } from './gemini-server';
import { createGeminiModelRunner, runProactiveCheck } from './guto-agent';
import {
  getEpisodeAssimilationState,
  runCognitiveConsolidationWithGemini,
} from './guto-cognitive-map';
import { advanceStateToDate } from './guto-engine';
import { serverFileGutoRepository } from './guto-storage';
import {
  evaluateRelationshipLifecycle,
  getOperationalDateForTimezone,
} from './guto-time-and-bond';
import { fetchLocalWeatherForCity } from './guto-weather';
import { sendWebPushToUser } from './guto-webpush';

export interface ProactiveSweepUserResult {
  userId: string;
  operationalDate: string;
  rolledDayFrom?: string;
  bondState: string;
  decision: 'contacted' | 'silent' | 'skipped';
  triggersCount: number;
  llmCalled: boolean;
  cognitiveConsolidatedEpisodes?: number;
  messagePreview?: string;
  webPushDelivered: number;
  webPushAttempted: number;
  reason?: string;
}

export interface ProactiveSweepSummary {
  ok: true;
  ranAt: string;
  triggerSource: 'background_scheduler' | 'manual_api';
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
 * 1) Vira automaticamente o dia operacional (corte 04:00 no fuso local de cada pessoa) via advanceStateToDate,
 *    atualizando Missão, cargas aprendidas, alertas de treino não concluído e ciclo de vida da memória.
 * 2) Atualiza o ciclo de vida relacional (ACTIVE -> AT_RISK -> DECAYING -> DORMANT_PENDING_VALIDATION).
 * 3) Consolida episódios novos do Mapa Cognitivo (Nível 5 -> Nível 6) quando houver novidade real.
 * 4) Reavalia compromissos, clima, limitações e gatilhos determinísticos ($0).
 * 5) Aciona Gemini apenas quando há gatilho real inédito — decidindo entre falar ou silêncio respeitoso.
 * 6) Tenta entrega real via Web Push VAPID + outbox persistido quando o app está fechado.
 */
export async function runServerProactiveSweep(options?: {
  now?: Date;
  enforceQuietHours?: boolean;
  triggerSource?: 'background_scheduler' | 'manual_api';
  fetchWeather?: boolean;
  runCognitiveConsolidation?: boolean;
}): Promise<ProactiveSweepSummary> {
  const now = options?.now ?? new Date();
  const nowIso = now.toISOString();
  const triggerSource = options?.triggerSource ?? 'manual_api';
  const enforceQuietHours = options?.enforceQuietHours ?? triggerSource === 'background_scheduler';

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

    // Assimilation-state & periodic REM cognitive consolidation (OWED -> MEANT -> LIVED / REFUSED + stale MEANT recovery)
    let cognitiveConsolidatedEpisodes = 0;
    const cogMap = workingState.cognitiveMap;
    const hasPendingCognitive =
      (cogMap?.episodes.some(
        (e) =>
          !e.retracted &&
          (getEpisodeAssimilationState(e) === 'OWED' || getEpisodeAssimilationState(e) === 'MEANT'),
      ) ??
        false) ||
      (cogMap?.learnings.some((l) => l.needsRevalidation && l.status !== 'retracted') ?? false);
    const lastRemMs = cogMap?.lastRemSynthesisAt ? Date.parse(cogMap.lastRemSynthesisAt) : 0;
    const remDue =
      (cogMap?.learnings.some((l) => l.status !== 'retracted') ?? false) &&
      (!lastRemMs || now.getTime() - lastRemMs >= 7 * 86_400_000);

    if (options?.runCognitiveConsolidation !== false && ai && (hasPendingCognitive || remDue)) {
      const consolidated = await runCognitiveConsolidationWithGemini({
        state: workingState,
        ai,
        mode: remDue && !hasPendingCognitive ? 'rem_review' : 'incremental',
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

    if (
      rolledDayFrom ||
      lifecycleEval.transitioned ||
      cognitiveConsolidatedEpisodes > 0 ||
      check.contacted ||
      check.triggersEvaluated.length > 0
    ) {
      await serverFileGutoRepository.save(userId, check.nextState);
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
      messagePreview: check.proactiveMessage?.content.slice(0, 140),
      webPushDelivered,
      webPushAttempted,
      reason: check.silenceReason,
    });
  }

  const summary: ProactiveSweepSummary = {
    ok: true,
    ranAt: nowIso,
    triggerSource,
    evaluated: results.length,
    rolledDaysCount,
    contacted,
    silent,
    queuedPushCount,
    totalPushDelivered,
    pushDeliveryMode: 'web_push_vapid_and_persisted_outbox',
    results,
  };

  const rt = getRuntime();
  rt.runsCount += 1;
  rt.lastSweepAt = nowIso;
  rt.lastSummary = summary;
  rt.lastError = null;
  if (rt.started) {
    rt.nextSweepAt = new Date(Date.now() + rt.intervalMs).toISOString();
  }

  return summary;
}

/**
 * Inicia o agendador contínuo real em segundo plano no servidor Node.js (chamado via instrumentation.ts).
 */
export function startGutoBackgroundScheduler(intervalMs: number = DEFAULT_INTERVAL_MS): void {
  const rt = getRuntime();
  if (rt.started) return;

  const safeInterval = Math.max(60_000, intervalMs);
  rt.started = true;
  rt.startedAt = new Date().toISOString();
  rt.intervalMs = safeInterval;
  rt.nextSweepAt = new Date(Date.now() + safeInterval).toISOString();

  const tick = async () => {
    if (rt.inFlight) return;
    rt.inFlight = true;
    try {
      await runServerProactiveSweep({
        triggerSource: 'background_scheduler',
        enforceQuietHours: true,
      });
    } catch (err) {
      rt.lastError = err instanceof Error ? err.message : 'Erro na varredura agendada.';
    } finally {
      rt.inFlight = false;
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

export function getSchedulerStatus() {
  const rt = getRuntime();
  return {
    started: rt.started,
    startedAt: rt.startedAt,
    intervalMs: rt.intervalMs,
    runsCount: rt.runsCount,
    lastSweepAt: rt.lastSweepAt,
    nextSweepAt: rt.nextSweepAt,
    inFlight: rt.inFlight,
    lastError: rt.lastError,
    lastSummary: rt.lastSummary
      ? {
          ranAt: rt.lastSummary.ranAt,
          triggerSource: rt.lastSummary.triggerSource,
          evaluated: rt.lastSummary.evaluated,
          rolledDaysCount: rt.lastSummary.rolledDaysCount,
          contacted: rt.lastSummary.contacted,
          silent: rt.lastSummary.silent,
          totalPushDelivered: rt.lastSummary.totalPushDelivered,
        }
      : null,
  };
}
