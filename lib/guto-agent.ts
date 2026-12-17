import { officialReadViews, turnCoverageDeclaration, type OfficialReadView } from './guto-turn-intents';
import { shiftIsoDate } from './guto-seed';
import {
  type Content,
  type FunctionCall,
  type FunctionDeclaration,
  type GoogleGenAI,
  type Part,
  ThinkingLevel,
} from '@google/genai';
import {
  executeGutoCapabilityAsync,
  getFunctionDeclarationsForDomains,
  inferInitialDomainsForTurn,
  type CapabilityDomain,
} from './guto-capabilities';
import {
  gutoContentsFromMessages,
  gutoDeclarationsFromTools,
  type GutoEmbeddingClient,
  type GutoModelRunner,
} from './guto-model-provider';
import {
  calculateEvolutionStage,
  calculateNutritionSummary,
  projectOfficialWorkoutStatus,
  calculateStreakDays,
  collectActivePhysicalLimitations,
  evaluateDietPlanSafetyStatus,
  generateDeterministicId,
  resolveOfficialDailyMission,
  resolveSafetyReadiness,
} from './guto-engine';
import {
  buildReadyContextDossier,
  collectAllConfirmedFoodExclusions,
  createGeminiEmbeddingClient,
  getPendingFoodClarifications,
  type ReadyContextDossier,
} from './guto-memory';
import {
  buildCompactCognitiveContext,
  buildSemanticCognitiveContext,
  captureCognitiveEpisode,
  type CompactCognitiveContextSlice,
} from './guto-cognitive-map';
import { searchCognitiveFtsBm25 } from './guto-sqlite';
import {
  isCloudSqlConfigured,
  persistCognitiveEmbeddingsInPostgres,
  searchCognitivePostgresHybrid,
} from '../src/db/guto-pg-repository.ts';
import { getLocalizedWeekdayName } from './guto-plans';
import { recordOfficialUserPresence } from './guto-time-and-bond';
import { canCompleteOfficialRead, captureOfficialActionChanges, effectiveActionTool } from './guto-action-readback';
import { buildGutoVoiceInstruction } from './guto-voice';
import {
  scanDeterministicProactiveTriggers,
  ensurePlannedActionCommunication,
  selectProactiveFocusTriggers,
  type ProactiveTriggerSignal,
} from './guto-proactive';
import type { LocalWeatherSnapshot } from './guto-weather';
import type {
  AppTab,
  DuplaMessage,
  ExecutedToolAudit,
  GutoState,
  OfficialActionOutcomeKind,
  OfficialActionFieldChange,
  PendingProposal,
  TurnOfficialOutcome,
} from './guto-types';

export interface TokenUsageStats {
  promptTokens: number;
  outputTokens: number;
  thinkingTokens: number;
  totalTokens: number;
}

export interface ProviderAttemptRecord {
  model: string;
  ok: boolean;
  error?: string;
  latencyMs: number;
}

export interface AgentTurnModelResponse {
  text?: string;
  functionCalls?: FunctionCall[];
  modelContent?: Content;
  usage?: TokenUsageStats;
  modelUsed?: string;
  providerAttempts?: ProviderAttemptRecord[];
}

export interface AgentModelRunner {
  /** Real chat protocol; scripted legacy callers can exercise their original contract. */
  groundedTurnProtocol?: boolean;
  generateTurn(params: {
    systemInstruction: string;
    contents: Content[];
    declarations: FunctionDeclaration[];
    allowWebSearch?: boolean;
  }): Promise<AgentTurnModelResponse>;
  generateTurnStream?(params: {
    systemInstruction: string;
    contents: Content[];
    declarations: FunctionDeclaration[];
    allowWebSearch?: boolean;
    onTextDelta?: (delta: string) => void;
  }): Promise<AgentTurnModelResponse>;
}

function extractTokenUsage(meta?: {
  promptTokenCount?: number;
  candidatesTokenCount?: number;
  thoughtsTokenCount?: number;
  totalTokenCount?: number;
}): TokenUsageStats {
  return {
    promptTokens: meta?.promptTokenCount ?? 0,
    outputTokens: meta?.candidatesTokenCount ?? 0,
    thinkingTokens: meta?.thoughtsTokenCount ?? 0,
    totalTokens: meta?.totalTokenCount ?? 0,
  };
}

function addTokenUsage(a: TokenUsageStats, b?: TokenUsageStats): TokenUsageStats {
  if (!b) return a;
  return {
    promptTokens: a.promptTokens + b.promptTokens,
    outputTokens: a.outputTokens + b.outputTokens,
    thinkingTokens: a.thinkingTokens + b.thinkingTokens,
    totalTokens: a.totalTokens + b.totalTokens,
  };
}

export const PRIMARY_GEMINI_MODEL = 'gemini-3.1-flash-lite';
export const FALLBACK_GEMINI_MODEL = 'gemini-4-hydrogen';
const PRIMARY_COOLDOWN_MS = 45_000;
const MODEL_CALL_TIMEOUT_MS = 45_000;
let primaryCooldownUntil = 0;

function withModelTimeout<T>(promise: Promise<T>, ms: number, model: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`MODEL_TIMEOUT (${ms}ms) on ${model}`));
    }, ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      },
    );
  });
}

function isQuotaOrUnavailableError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err ?? '');
  return (
    msg.includes('429') ||
    msg.includes('RESOURCE_EXHAUSTED') ||
    msg.includes('503') ||
    msg.includes('UNAVAILABLE') ||
    msg.includes('high demand') ||
    msg.includes('overloaded') ||
    msg.includes('ECONNRESET') ||
    msg.includes('ETIMEDOUT') ||
    msg.includes('MODEL_TIMEOUT')
  );
}

async function runWithModelFallback<T>(
  invoke: (model: string) => Promise<T>,
): Promise<{ result: T; modelUsed: string; providerAttempts: ProviderAttemptRecord[] }> {
  const attempts: ProviderAttemptRecord[] = [];

  if (Date.now() >= primaryCooldownUntil) {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const t0 = Date.now();
      try {
        const result = await withModelTimeout(
          invoke(PRIMARY_GEMINI_MODEL),
          MODEL_CALL_TIMEOUT_MS,
          PRIMARY_GEMINI_MODEL,
        );
        attempts.push({ model: PRIMARY_GEMINI_MODEL, ok: true, latencyMs: Date.now() - t0 });
        return { result, modelUsed: PRIMARY_GEMINI_MODEL, providerAttempts: attempts };
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err ?? '');
        attempts.push({
          model: PRIMARY_GEMINI_MODEL,
          ok: false,
          error: msg.slice(0, 180),
          latencyMs: Date.now() - t0,
        });
        const isTransient =
          msg.includes('503') ||
          msg.includes('UNAVAILABLE') ||
          msg.includes('high demand') ||
          msg.includes('overloaded');
        const isQuota = msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED');
        if (isTransient && attempt < 1) {
          await new Promise((r) => setTimeout(r, 900 * (attempt + 1)));
          continue;
        }
        if (isQuota) {
          primaryCooldownUntil = Date.now() + PRIMARY_COOLDOWN_MS;
          break;
        }
        if (!isQuotaOrUnavailableError(err)) {
          throw err;
        }
        break;
      }
    }
  }

  let lastFallbackErr: unknown;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const t0 = Date.now();
    try {
      const result = await withModelTimeout(
        invoke(FALLBACK_GEMINI_MODEL),
        MODEL_CALL_TIMEOUT_MS + 10_000,
        FALLBACK_GEMINI_MODEL,
      );
      attempts.push({ model: FALLBACK_GEMINI_MODEL, ok: true, latencyMs: Date.now() - t0 });
      return { result, modelUsed: FALLBACK_GEMINI_MODEL, providerAttempts: attempts };
    } catch (fallbackErr) {
      const msg = fallbackErr instanceof Error ? fallbackErr.message : String(fallbackErr ?? '');
      attempts.push({
        model: FALLBACK_GEMINI_MODEL,
        ok: false,
        error: msg.slice(0, 180),
        latencyMs: Date.now() - t0,
      });
      lastFallbackErr = fallbackErr;
      const isTransient = msg.includes('503') || msg.includes('UNAVAILABLE') || msg.includes('high demand');
      if (attempt < 1 && isTransient) {
        await new Promise((r) => setTimeout(r, 800));
        continue;
      }
      const summary = attempts
        .map((a) => `${a.model}:${a.ok ? 'ok' : (a.error ?? 'fail').slice(0, 120)}`)
        .join(' | ');
      throw new Error(`Falha nos provedores Gemini [${summary}]`);
    }
  }
  throw lastFallbackErr;
}

/**
 * Executor único do CÉREBROGUTO conectado ao SDK @google/genai (server-side).
 * Usado TANTO para conversa quanto para primeiro contato e proatividade unificada.
 */
/**
 * Mesmo runner Google de produção exposto pela interface normalizada:
 * delega integralmente a `createGeminiModelRunner` (fallback, timeout e
 * tentativas preservados) e apenas traduz mensagens/ferramentas. Um
 * checkpoint candidato pluga implementando `GutoModelRunner` e sendo
 * ligado via `asAgentModelRunner` — sem tocar o loop nem os prompts.
 */
export function createGoogleGutoModelRunner(ai: GoogleGenAI): GutoModelRunner {
  const agentRunner = createGeminiModelRunner(ai);
  return {
    async generateTurn(request) {
      const res = await agentRunner.generateTurn({
        systemInstruction: request.systemInstruction,
        contents: gutoContentsFromMessages(request.messages),
        declarations: gutoDeclarationsFromTools(request.tools),
        allowWebSearch: request.allowWebSearch,
      });
      return {
        text: res.text,
        toolCalls: (res.functionCalls ?? []).map((c) => ({
          id: c.id,
          name: c.name ?? '',
          args: (c.args ?? {}) as Record<string, unknown>,
        })),
        usage: res.usage,
        modelUsed: res.modelUsed,
        providerAttempts: res.providerAttempts,
      };
    },
  };
}

export function createGeminiModelRunner(ai: GoogleGenAI): AgentModelRunner {
  return {
    groundedTurnProtocol: true,
    async generateTurn({ systemInstruction, contents, declarations, allowWebSearch }) {
      const tools = allowWebSearch
        ? [{ googleSearch: {} }, { functionDeclarations: declarations }]
        : declarations.length > 0
          ? [{ functionDeclarations: declarations }]
          : undefined;

      const { result: response, modelUsed, providerAttempts } = await runWithModelFallback((model) =>
        ai.models.generateContent({
          model,
          contents,
          config: {
            systemInstruction,
            ...(tools ? { tools } : {}),
            ...(allowWebSearch ? { toolConfig: { includeServerSideToolInvocations: true } } : {}),
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          },
        }),
      );

      return {
        text: response.text ?? '',
        functionCalls: response.functionCalls,
        modelContent: response.candidates?.[0]?.content,
        usage: extractTokenUsage(response.usageMetadata),
        modelUsed,
        providerAttempts,
      };
    },

    async generateTurnStream({
      systemInstruction,
      contents,
      declarations,
      allowWebSearch,
      onTextDelta,
    }) {
      const tools = allowWebSearch
        ? [{ googleSearch: {} }, { functionDeclarations: declarations }]
        : declarations.length > 0
          ? [{ functionDeclarations: declarations }]
          : undefined;

      const { result, modelUsed, providerAttempts } = await runWithModelFallback(async (model) => {
        const stream = await ai.models.generateContentStream({
          model,
          contents,
          config: {
            systemInstruction,
            ...(tools ? { tools } : {}),
            ...(allowWebSearch ? { toolConfig: { includeServerSideToolInvocations: true } } : {}),
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          },
        });

        let fullText = '';
        const collectedCalls: FunctionCall[] = [];
        const collectedParts: Part[] = [];
        let lastUsage: TokenUsageStats = {
          promptTokens: 0,
          outputTokens: 0,
          thinkingTokens: 0,
          totalTokens: 0,
        };

        for await (const chunk of stream) {
          if (chunk.usageMetadata) {
            lastUsage = extractTokenUsage(chunk.usageMetadata);
          }

          const candidateParts = chunk.candidates?.[0]?.content?.parts ?? [];
          let chunkEmittedText = '';
          for (const part of candidateParts) {
            if (part.functionCall) {
              collectedCalls.push(part.functionCall);
              collectedParts.push(part);
            } else if (typeof part.text === 'string' && part.text.length > 0 && !part.thought) {
              chunkEmittedText += part.text;
              collectedParts.push({ text: part.text });
            }
          }

          if (!chunkEmittedText && typeof chunk.text === 'string' && chunk.text.length > 0 && collectedCalls.length === 0) {
            chunkEmittedText = chunk.text;
          }

          if (chunkEmittedText) {
            fullText += chunkEmittedText;
            // Only stream text deltas to UI when this round is not a pure function-call round
            if (collectedCalls.length === 0) {
              onTextDelta?.(chunkEmittedText);
            }
          }
        }

        const modelContent: Content | undefined =
          collectedParts.length > 0 ? { role: 'model', parts: collectedParts } : undefined;

        return {
          text: fullText,
          functionCalls: collectedCalls.length > 0 ? collectedCalls : undefined,
          modelContent,
          usage: lastUsage,
        };
      });

      return {
        ...result,
        modelUsed,
        providerAttempts,
      };
    },
  };
}

function computeDaysTogether(duoCreatedAt: string | undefined, activeDate: string): number {
  if (!duoCreatedAt) return 1;
  const a = new Date(`${duoCreatedAt}T00:00:00Z`).getTime();
  const b = new Date(`${activeDate}T00:00:00Z`).getTime();
  if (!Number.isFinite(a) || !Number.isFinite(b)) return 1;
  return Math.max(1, Math.round((b - a) / 86_400_000) + 1);
}

/**
 * Identidade permanente do GUTO (GUTO Voice) + Dossiê Contextual Pronto entregue pelo aplicativo.
 * Sem scripts engessados por situação nem prompt inchado: o aplicativo entrega os fatos
 * relevantes, memórias recuperadas semanticamente e a linha do tempo real; a IA compreende e decide.
 */
export function buildPromptLayers(
  state: GutoState,
  options?: {
    mountedDomains?: Set<CapabilityDomain>;
    mode?: 'chat' | 'proactive' | 'first_contact';
    dossier?: ReadyContextDossier;
    cognitiveSlice?: CompactCognitiveContextSlice;
    userMessage?: string;
  },
): {
  personality: string;
  operationalRules: string;
  modeDirective: string;
  contextDossierJson: Record<string, unknown>;
  fullSystemInstruction: string;
} {
  const stage = calculateEvolutionStage(state.xpTotal);
  const streak = calculateStreakDays(state.xpByDate, state.activeDate);
  const daysTogether = computeDaysTogether(state.duoCreatedAt, state.activeDate);
  const weekday = getLocalizedWeekdayName(state.activeDate, state.settings.language);

  const coach = state.access.linkedProfessionals?.find((p) => p.role === 'treinador');
  const pendingProposals = state.proposals
    .filter((p) => p.status === 'pending')
    .map((p) => ({
      id: p.id,
      type: p.type,
      title: typeof p.payload.title === 'string' ? p.payload.title : p.title,
      summary: p.summary,
      date: p.payload.date,
      endDate: p.payload.endDate,
    }));
  const dayShort = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
  const weeklyPlanSummary =
    (state.weeklyPlan?.days ?? [])
      .filter((d) => !d.isRestDay && d.exercises.length > 0)
      .map((d) => `${dayShort[d.dayOfWeek] ?? d.dayOfWeek}:${d.durationMin}m`)
      .join(', ') || 'sem sessões';
  const activeCommitmentsCount = (state.commitments ?? []).filter((c) => c.status !== 'cancelado').length;

  // Histórico recente de missões diárias (DOT-06): o desfecho de cada dia
  // (tipo, status, XP) vive em state.dailyMissions, mas não chegava ao
  // dossiê — ao resumir a semana, o modelo só via a água de HOJE e omitia
  // missões concluídas em dias anteriores (ex.: hidratação concluída com
  // +30 XP). Conclusão de missão é fato próprio, distinto do volume de
  // água do dia atual (0 ml hoje não apaga a missão concluída de ontem).
  const recentDailyMissions = (state.dailyMissions ?? [])
    .filter((m) => m.status !== 'OPEN')
    .slice(-7)
    .reverse()
    .map(
      (m) =>
        `${m.operationalDay} ${m.type} ${m.status}${typeof m.xpDelta === 'number' ? ` ${m.xpDelta > 0 ? '+' : ''}${m.xpDelta}XP` : ''}`,
    );
  const completedHistory = (state.workoutHistory ?? []).filter((h) => h.status === 'concluido');
  const recentWorkouts = (state.workoutHistory ?? []).slice(0, 3).map((h) => ({
    date: h.date,
    title: h.title,
    status: h.status,
    adapted: h.adapted,
  }));

  const cognitiveSlice =
    options?.cognitiveSlice ?? buildCompactCognitiveContext(state, options?.userMessage ?? '');

  const cal = state.activation.calibration;
  const readiness = resolveSafetyReadiness(state);
  const nutritionSummary = calculateNutritionSummary(state);
  const dietSafety = evaluateDietPlanSafetyStatus(state);
  const pendingFoods = getPendingFoodClarifications(state.foodRestrictions);
  const confirmedFoodExclusions = collectAllConfirmedFoodExclusions(state);
  const activePhysicalLimitations = collectActivePhysicalLimitations(state);
  const upcomingCommitments = (state.commitments ?? [])
    .filter((c) => c.status !== 'cancelado' && c.date >= state.activeDate)
    .slice(0, 5)
    .map((c) => ({
      id: c.id,
      date: c.date,
      ...(c.endDate ? { endDate: c.endDate } : {}),
      time: `${c.startTime}-${c.endTime}`,
      title: c.title,
      status: c.status,
    }));

  // Agregado semanal determinístico (7 dias) — calculado pelo app, não pela IA.
  const weekStart = shiftIsoDate(state.activeDate, -6);
  const workoutsLast7d = (state.workoutHistory ?? []).filter(
    (h) => h.date >= weekStart && h.date <= state.activeDate,
  );
  const agregadoSemanal = {
    treinosConcluidos7d: workoutsLast7d.filter((h) => h.status === 'concluido').length,
    treinosAdaptados7d: workoutsLast7d.filter((h) => h.adapted).length,
    xp7d: Object.entries(state.xpByDate ?? {})
      .filter(([d]) => d >= weekStart && d <= state.activeDate)
      .reduce((acc, [, v]) => acc + (typeof v === 'number' ? v : 0), 0),
    compromissosProximos7d: (state.commitments ?? []).filter(
      (c) =>
        c.status !== 'cancelado' &&
        c.date >= state.activeDate &&
        c.date <= shiftIsoDate(state.activeDate, 7),
    ).length,
  };
  // Memória relacional complementar PEQUENA (EGM): teto de 15 itens no total,
  // com prioridade para preferências/rotina e situações em aberto.
  const relationalPrefs = (options?.dossier?.operationalFacts.preferencesAndRoutine ?? []).slice(0, 5);
  const relationalUnresolved = (options?.dossier?.unresolvedSituations ?? []).slice(0, 4);
  const relationalMemories = (options?.dossier?.relevantMemories ?? []).slice(
    0,
    Math.max(0, 15 - relationalPrefs.length - relationalUnresolved.length),
  );

  // PROJETOR ÚNICO — ordem do fundador: Percurso → Dieta (observações →
  // objetivo → dados) → Treino (idem) → Missão/XP → Perfil → Relacional.
  const compactPulse: Record<string, unknown> = {
    today: `${state.activeDate} (${weekday})`,
    timezone: state.timezone,
    duoCreatedAt: state.duoCreatedAt ?? state.activeDate,
    daysTogether,
    bondState: state.relationshipLifecycle?.state ?? 'ACTIVE',
    ...(state.relationshipLifecycle?.returnedFromDormant ? { returnedFromDormant: true } : {}),
    dupla: `GUTO & ${state.settings.userName}`,
    safetyReadiness: { physical: readiness.physical, food: readiness.food },
    stateVersions: {
      plan: state.weeklyPlan.planVersion ?? 1,
      food: state.foodSafetyVersion ?? 0,
      physical: state.physicalSafetyVersion ?? 0,
    },
    // PERCURSO
    ...(upcomingCommitments.length > 0 ? { upcomingCommitments } : {}),
    activeCommitmentsCount,
    ...(pendingProposals.length > 0 ? { pendingProposals } : {}),
    // DIETA — observações primeiro
    ...(confirmedFoodExclusions.length > 0 ? { confirmedFoodRestrictions: confirmedFoodExclusions } : {}),
    ...(pendingFoods.length > 0
      ? {
          pendingFoodClarifications: pendingFoods.map((pf) => ({
            id: pf.id,
            rawText: pf.rawText,
            contradictionNote: pf.contradictionNote,
          })),
        }
      : {}),
    ...(dietSafety.suspended
      ? {
          dietSafety: {
            status: 'suspended',
            reason: dietSafety.reason,
            requiresProfessionalReview: dietSafety.requiresProfessionalReview,
            canOfferSafeAlternatives: dietSafety.canOfferSafeAlternatives,
            violatedFoods: dietSafety.violations.map((v) => `${v.foodName} (${v.slotLabel})`),
          },
        }
      : {}),
    ...(state.dietPlan.suspended
      ? {
          dietPrescription: {
            status: 'suspended_by_professional',
            by: state.dietPlan.suspendedBy,
            reason: state.dietPlan.suspensionReason,
          },
        }
      : {}),
    nutritionToday: {
      waterMl: `${nutritionSummary.waterMl}/${state.settings.waterMl}`,
      kcal: `${nutritionSummary.calories}/${state.settings.dailyCalories}`,
      proteinG: `${nutritionSummary.proteinGrams}/${state.settings.proteinGrams}`,
      dietStatus: dietSafety.suspended
        ? 'suspended'
        : state.dietPlan.suspended
          ? 'suspended_by_professional'
          : 'active',
      dietModality: dietSafety.modality,
    },
    // TREINO — observações primeiro
    ...(activePhysicalLimitations.length > 0 ? { activePhysicalLimitations } : {}),
    todayWorkout: projectOfficialWorkoutStatus(state),
    ...(state.workout.exercises.length > 0
      ? {
          todayWorkoutExercises: state.workout.exercises.map((e) => {
            const load = e.sets[0]?.weightKg ?? 0;
            const reps = e.sets[0]?.reps ?? 0;
            const spec = `${e.sets.length}x${reps}${load > 0 ? `@${load}kg` : ''}`;
            return e.adaptedFromName ? `${e.name} (${spec}<-${e.adaptedFromName})` : `${e.name} (${spec})`;
          }),
        }
      : {}),
    weeklyPlanSummary,
    workoutAuth: {
      prescribedBy: state.weeklyPlan.prescribedBy,
      allowSessionAdaptation: state.weeklyPlan.allowSessionAdaptation !== false,
    },
    ...(recentWorkouts.length > 0 ? { recentWorkouts } : {}),
    // MISSÃO E XP
    officialMissionToday: (() => {
      const m = resolveOfficialDailyMission(state);
      return `${m.type} (${m.status}${m.outcome ? `, ${m.outcome}` : ''}${(m.opportunisticActivities?.length ?? 0) > 0 ? ', +oportunista' : ''})`;
    })(),
    ...(recentDailyMissions.length > 0 ? { recentDailyMissions } : {}),
    xpReserve: state.xpTotal,
    streakDays: streak,
    stage: stage.label,
    ...(state.xpProtection.active ? { xpProtection: state.xpProtection.reason ?? true } : {}),
    completedWorkoutsTotal: completedHistory.length,
    // PERFIL
    city: cal.city || null,
    profile: `${cal.sex},${cal.age}a,${cal.weightKg}kg,${cal.heightCm}cm,${cal.fitnessLevel},${state.settings.objective},${state.settings.gymEnvironment}`,
    ...(coach ? { coach: coach.name } : {}),
    agregadoSemanal,
    // RELACIONAL COMPLEMENTAR (teto aplicado acima)
    ...(relationalPrefs.length > 0
      ? { operationalFacts: { preferencesAndRoutine: relationalPrefs } }
      : {}),
    ...(relationalMemories.length > 0
      ? {
          relevantMemories: relationalMemories.map((m) => ({
            category: m.category,
            scope: m.scope,
            content: m.content,
          })),
        }
      : {}),
    ...(relationalUnresolved.length > 0 ? { unresolvedSituations: relationalUnresolved } : {}),
    ...(cognitiveSlice.livingProfileSummary
      ? { livingProfileSummary: cognitiveSlice.livingProfileSummary }
      : {}),
    ...(cognitiveSlice.activeLearnings.length > 0
      ? { cognitiveLearnings: cognitiveSlice.activeLearnings }
      : {}),
    ...(cognitiveSlice.activeRelations.length > 0
      ? { cognitiveRelations: cognitiveSlice.activeRelations }
      : {}),
  };

  const personality = buildGutoVoiceInstruction(state.settings.language);
  const modeDirective =
    options?.mode === 'first_contact'
      ? 'PRIMEIRO CONTATO REAL APÓS O PACTO (F02): A Dupla nasceu hoje (Dia 1, 0 treinos feitos). Fale em 1–2 frases curtas e humanas usando apenas o que já consta no dossiê (nunca invente cidade/localização se `city` for null, nunca repita o formulário da calibragem nem copie frases prontas). Tome a iniciativa para descobrir como encaixar os 3 treinos desta primeira semana na rotina real e se há alguma dor ou restrição alimentar para considerar.'
      : options?.mode === 'proactive'
        ? 'MODO PROATIVO (F02–F09): Você tomou iniciativa sem ser chamado. Só fale se houver ajuda real, preparo antecipado, checagem de desfecho ou reconhecimento genuíno. Se interromper agora não ajudar (ou se o plano foi cancelado), chame stay_silent(reason). Nunca altere agenda ou dieta oficial sem Card de Confirmação.'
        : 'MODO CONVERSA: Seja presente, conciso e humano (1–2 frases curtas por padrão). Negocie alternativas viáveis antes de aceitar desistência (F03), mas respeite recusa legítima sem insistir (F04).';

  const operationalRules =
    options?.mode === 'first_contact'
      ? [
          'REGRAS DO PRIMEIRO CONTATO:',
          '- Os dados da calibragem já foram salvos pelo aplicativo — NÃO chame ferramentas, NÃO retorne JSON nem listas.',
          '- Use somente fatos presentes no dossiê: nunca invente cidade/localização se `city` estiver vazio, nunca recite peso/altura/idade e não copie frases de exemplo.',
          '- Escreva 1 a 2 frases curtas, diretas e humanas no idioma exato da pessoa, abrindo a conversa prática sobre em quais dias/horários os 3 treinos cabem nesta semana e se existe alguma dor ou restrição alimentar.',
        ].join('\n')
      : [
          'REGRAS OPERACIONAIS:',
          '- HONESTIDADE: só confirme recibos aplicados. Card pendente não é mudança; não contradiga o estado oficial. Preferência registrada não é aplicada: não afirme aplicação sem mecanismo no estado.',
          '- SEGURANÇA ALIMENTAR: ausência de info não é ausência de alergia: nunca crie `no_restrictions`/`eatsEverything=true` sem declaração explícita. Perguntas não são restrições; respeite `pendingFoodClarifications` e `dietSafety.status="suspended"`.',
          '- MISSÃO E XP: 1 missão oficial/dia (+30 XP) só com `userDeclarationQuote` explícito; oportunista, água, refeições e agenda = 0 XP.',
          '- AGENDA: proposta ≠ compromisso. Desistência/recusa explícita encerra o card por ID, mesmo havendo consulta junto. Dependências: IDs. Correção: revise_proposal.',
          '- LEITURA: água/dieta get_nutrition_plan, XP get_dupla_trajectory, treino get_workout_context/get_weekly_plan, agenda query_memory_and_journey(view=agenda). Leitura completa: completeWithReadback=true. Alergia/dor: fato operacional e card de segurança, não memória geral.',
          '- PRESCRIÇÃO: respeite `workoutAuth` (só a sessão de hoje, se permitido, ficha do profissional preservada); nunca invente dados.',
        ].join('\n');

  const fullSystemInstruction = [
    personality,
    operationalRules,
    modeDirective,
    `Dossiê pronto da Dupla: ${JSON.stringify(compactPulse)}`,
  ].join('\n\n');

  return {
    personality,
    operationalRules,
    modeDirective,
    contextDossierJson: compactPulse,
    fullSystemInstruction,
  };
}

export function buildCompactOrientationPrompt(
  state: GutoState,
  options?: {
    mountedDomains?: Set<CapabilityDomain>;
    mode?: 'chat' | 'proactive' | 'first_contact';
    dossier?: ReadyContextDossier;
    cognitiveSlice?: CompactCognitiveContextSlice;
    userMessage?: string;
  },
): string {
  return buildPromptLayers(state, options).fullSystemInstruction;
}

export interface ToolCallTrace {
  round: number;
  toolName: string;
  args: Record<string, unknown>;
  ok: boolean;
  summary: string;
  error?: string;
}

export interface ActionExecutionDetail {
  toolName: string;
  /** CONTR-02: operação efetiva quando a superfície é uma ferramenta fundida (ex.: progressão via get_workout_context). Classificação, recibo e readback seguem este nome. */
  effectiveToolName?: string;
  ok: boolean;
  outcomeKind: OfficialActionOutcomeKind;
  summary: string;
  error?: string;
  data?: Record<string, unknown>;
  changes?: OfficialActionFieldChange[];
}

export interface RunGutoTurnResult {
  reply: string;
  userMessage?: string;
  history?: Array<{ role: 'user' | 'guto'; content: string }>;
  nextState: GutoState;
  actions: ExecutedToolAudit[];
  actionExecutions?: ActionExecutionDetail[];
  requestedOfficialReads?: OfficialReadView[];
  contextualDialogue?: string;
  groundedTurnProtocol?: boolean;
  officialOutcome?: TurnOfficialOutcome;
  toolTraces: ToolCallTrace[];
  createdProposals: PendingProposal[];
  stateChanged: boolean;
  stayedSilent?: boolean;
  silenceReason?: string;
  aiCallsCount: number;
  providerAttempts: number;
  failedAttempts: number;
  modelAttemptsLog: ProviderAttemptRecord[];
  modelsUsed: string[];
  domainsMounted: string[];
  declarationsCount: number;
  usage: TokenUsageStats;
  latencyMs: number;
  stageTimingsMs?: Record<string, number>;
  preserveNaturalVoice?: boolean;
  /** V2 post-commit retention payload: the brain NEVER retains inside the turn; the transactional core executes this ONLY after the official commit is confirmed. A discarded attempt retains nothing. */
  pendingMemoryRetention?: {
    userId: string;
    operationalDate: string;
    sourceTurnId?: string;
    messages: Array<{ role: "user" | "assistant"; content: string }>;
    metadata?: Record<string, unknown>;
  };
  /** Explicit controlled model fallback: true when a fallback model (not the primary V2 model) actually answered. Such evaluations are NOT full-V2 evaluations. */
  modelFallbackUsed?: boolean;
  modelFallbackNote?: string;
}

export const WRITE_TOOLS = new Set([
  'adapt_today_workout',
  'complete_today_workout',
  'complete_official_mission',
  'cancel_or_reschedule_commitment',
  'resolve_pending_proposal',
  'resolve_food_restriction',
  'update_calibration_profile',
  'evaluate_exercise_progression',
  'propose_weekly_plan_adjustment',
  'propose_safety_readiness_confirmation',
  'record_operational_fact',
  'record_relational_memory',
  'record_temporary_context',
  'log_daily_intake',
  'set_xp_protection',
  'resolve_commitment_status',
  'propose_commitment_change',
  'propose_official_diet_change',
  'propose_permanent_memory_or_setting',
]);

const PROPOSAL_TOOLS = new Set([
  'propose_weekly_plan_adjustment',
  'propose_commitment_change',
  'propose_official_diet_change',
  'propose_permanent_memory_or_setting',
  'propose_safety_readiness_confirmation',
]);

export function classifyToolActionOutcome(
  toolName: string,
  result: {
    ok: boolean;
    proposalCreated?: PendingProposal;
    data?: Record<string, unknown>;
  },
): OfficialActionOutcomeKind {
  const data = result.data ?? {};
  if (
    result.proposalCreated ||
    data.requiresUserConfirmation === true ||
    data.executionStatus === 'pending_user_confirmation' ||
    (PROPOSAL_TOOLS.has(toolName) && result.ok)
  ) {
    return 'pending_proposal';
  }
  if (!result.ok) {
    return 'failed';
  }
  if (data.outcomeKind === 'read_only' || data.ignoredAsNonRestriction === true) {
    return 'read_only';
  }
  if (!WRITE_TOOLS.has(toolName)) {
    return 'read_only';
  }
  if (data.appliedToState === false) {
    return 'unknown';
  }
  return 'verified_mutation';
}

export async function runGutoTurn(params: {
  state: GutoState;
  userMessage: string;
  clientTurnId?: string;
  history?: Array<{ role: 'user' | 'guto'; content: string }>;
  modelRunner: AgentModelRunner;
  embeddingClient?: GoogleGenAI | GutoEmbeddingClient | null;
  activeTab?: AppTab;
  mode?: 'chat' | 'proactive' | 'first_contact';
  proactiveTriggerKinds?: string[];
  allowWebSearch?: boolean;
  liveWeather?: LocalWeatherSnapshot | null;
  resolveLiveWeather?: () => Promise<LocalWeatherSnapshot | null>;
  maxRounds?: number;
  onTextDelta?: (delta: string) => void;
  onToolAction?: (action: ExecutedToolAudit) => void;
}): Promise<RunGutoTurnResult> {
  const startedAt = Date.now();
  let workingState: GutoState =
    params.mode === 'proactive'
      ? params.state
      : {
          ...params.state,
          relationshipLifecycle: recordOfficialUserPresence(
            params.state.relationshipLifecycle,
            params.state.activeDate,
          ),
        };
  // Missão Beta 1 (Est.1): sem captura cognitiva automática por mensagem no
  // caminho do chat — fato novo entra pelo endereço oficial via ferramentas.
  const executedActions: ExecutedToolAudit[] = [];
  const actionExecutions: ActionExecutionDetail[] = [];
  const toolTraces: ToolCallTrace[] = [];
  const createdProposals: PendingProposal[] = [];
  let finalRoundDeltas: string[] = [];
  const modelsUsedSet = new Set<string>();
  const modelAttemptsLog: ProviderAttemptRecord[] = [];
  let aiCallsCount = 0;
  let usage: TokenUsageStats = { promptTokens: 0, outputTokens: 0, thinkingTokens: 0, totalTokens: 0 };
  let resolvedWeather: LocalWeatherSnapshot | null | undefined = params.liveWeather;
  let stayedSilent = false;
  let silenceReason: string | undefined;

  const mountedDomains =
    params.mode === 'first_contact'
      ? new Set<CapabilityDomain>(['core', 'training'])
      : inferInitialDomainsForTurn({
          userMessage: params.userMessage,
          activeTab: params.activeTab,
          mode: params.mode === 'proactive' ? 'proactive' : 'chat',
          proactiveTriggerKinds: params.proactiveTriggerKinds,
        });

  // Missão Beta 1 (Est.1): contexto oficial = dossiê DETERMINÍSTICO (fatos
  // operacionais + memórias relacionais do PG) projetado pelo compactPulse.
  // Embeddings, grafo cognitivo e recuperação semântica estão FORA do caminho
  // obrigatório do chat (congelados para avaliação separada).
  const dossierStart = Date.now();
  let currentDossier = await buildReadyContextDossier({
    state: workingState,
    userMessage: params.userMessage,
    embeddingClient: null,
  });
  const dossierMs = Date.now() - dossierStart;

  const initialCognitiveSlice: CompactCognitiveContextSlice = {
    activeLearnings: [],
    activeRelations: [],
    retrievalMode: 'lexical_fallback',
  };
  const cognitiveMs = 0;

  // Continuidade: o histórico oficial persistido da Dupla no servidor tem precedência
  // sobre o history enviado pelo cliente (evita duplicação e não perde contexto quando o cliente omite history).
  const persistedHistory: Array<{ role: 'user' | 'guto'; content: string }> = Array.isArray(
    workingState.messages,
  )
    ? workingState.messages
        .filter((m) => m && typeof m.content === 'string' && m.content.trim().length > 0)
        .slice(-8)
        .map((m) => ({
          role: m.role === 'user' ? ('user' as const) : ('guto' as const),
          content: m.content.trim(),
        }))
    : [];
  const clientHistory: Array<{ role: 'user' | 'guto'; content: string }> = Array.isArray(
    params.history,
  )
    ? params.history
        .filter((item) => item && typeof item.content === 'string' && item.content.trim().length > 0)
        .slice(-8)
        .map((item) => ({
          role: item.role === 'user' ? ('user' as const) : ('guto' as const),
          content: item.content.trim(),
        }))
    : [];
  const recentHistory = persistedHistory.length > 0 ? persistedHistory : clientHistory;
  let llmRoundsMs = 0;
  let toolExecutionsMs = 0;
  let dossierRefreshMs = 0;
  const contents: Content[] = recentHistory.map((item) => ({
    role: item.role === 'user' ? 'user' : 'model',
    parts: [{ text: item.content.trim() }],
  }));
  contents.push({
    role: 'user',
    parts: [{ text: params.userMessage.trim() || 'Olá' }],
  });

  const groundedTurnProtocol = (params.mode ?? 'chat') === 'chat' && params.modelRunner.groundedTurnProtocol === true;
  const requestedOfficialReads = new Set<OfficialReadView>();
  let contextualDialogue: string | undefined;
  let finalReply = '';
  const maxRounds = params.maxRounds ?? 5;
  let lastDeclCount = 0;

  for (let round = 0; round < maxRounds; round += 1) {
    aiCallsCount += 1;
    const declarations =
      params.mode === 'first_contact' ? [] : getFunctionDeclarationsForDomains(mountedDomains);
    if (groundedTurnProtocol) declarations.push(turnCoverageDeclaration);
    lastDeclCount = declarations.length;

    let systemInstruction = buildCompactOrientationPrompt(workingState, {
      mountedDomains,
      mode: params.mode ?? 'chat',
      dossier: currentDossier,
      cognitiveSlice: initialCognitiveSlice,
      userMessage: params.userMessage,
    });

    if (groundedTurnProtocol) systemInstruction += '\nUse declare_turn_coverage para reunir as consultas, mesmo com escritas. Use record_operational_fact com citação literal e classificação por oração; só afirme fatos próprios. Se a pessoa NEGA ter a condição ou restrição ("não tenho", "non ho", "I have no", "no restrictions"), classifique assertion=self_denied: nunca grave a negação como fato novo — ela encerra o registro falso do mesmo tipo, mesmo sem id do fato. Responda em todas as frentes, sem misturar proposta e execução.';
    // Coleta deltas por rodada em buffer isolado: rodadas intermediárias com tool-calling
    // NUNCA vazam texto especulativo para o stream antes do desfecho oficial final.
    const roundDeltas: string[] = [];
    const llmStart = Date.now();
    const turn =
      params.onTextDelta && params.modelRunner.generateTurnStream
        ? await params.modelRunner.generateTurnStream({
            systemInstruction,
            contents,
            declarations,
            allowWebSearch: params.allowWebSearch,
            onTextDelta: (delta) => {
              if (delta) roundDeltas.push(delta);
            },
          })
        : await params.modelRunner.generateTurn({
            systemInstruction,
            contents,
            declarations,
            allowWebSearch: params.allowWebSearch,
          });
    llmRoundsMs += Date.now() - llmStart;

    usage = addTokenUsage(usage, turn.usage);
    if (turn.modelUsed) modelsUsedSet.add(turn.modelUsed);
    if (turn.providerAttempts && turn.providerAttempts.length > 0) {
      modelAttemptsLog.push(...turn.providerAttempts);
    } else {
      modelAttemptsLog.push({
        model: turn.modelUsed ?? 'custom-runner',
        ok: true,
        latencyMs: 0,
      });
    }

    const calls = turn.functionCalls;
    if (calls && calls.length > 0 && turn.modelContent) {
      // Descarta qualquer texto especulativo emitido antes das chamadas de ferramenta nesta rodada.
      roundDeltas.length = 0;
      contents.push(turn.modelContent);

      const responseParts: Part[] = [];
      let completeFromReadback = params.mode !== 'proactive';
      let coverageReady = false;
      let dossierChanged = false;
      for (const call of calls) {
        const toolName = call.name ?? 'unknown_tool';
        const args = (call.args ?? {}) as Record<string, unknown>;
        if (groundedTurnProtocol && toolName === 'declare_turn_coverage') {
          for (const view of officialReadViews(args.reads)) requestedOfficialReads.add(view);
          if (typeof args.dialogue === 'string' && args.dialogue.trim()) contextualDialogue = args.dialogue.trim().slice(0, 500);
          coverageReady ||= args.readyToRender === true;
          completeFromReadback = false;
          responseParts.push({ functionResponse: { id: call.id, name: toolName,
            response: { ok: true, views: [...requestedOfficialReads], appliedToState: false } } });
          continue;
        }
        if (toolName === 'get_local_weather' && resolvedWeather === undefined && params.resolveLiveWeather) {
          resolvedWeather = await params.resolveLiveWeather();
        }

        const toolStart = Date.now();
        const execution = await executeGutoCapabilityAsync(workingState, toolName, args, {
          liveWeather: resolvedWeather,
          userMessage: params.userMessage,
          mode: params.mode === 'proactive' ? 'proactive' : 'chat',
          requireFactEvidence: groundedTurnProtocol,
          sourceTurnId: params.clientTurnId,
        });
        toolExecutionsMs += Date.now() - toolStart;
        completeFromReadback &&= canCompleteOfficialRead(toolName, args, execution.result.ok);
        const effectiveTool = effectiveActionTool(toolName, args);
        const changes = captureOfficialActionChanges(effectiveTool, workingState, execution.nextState);
        dossierChanged ||= execution.result.ok && changes.some((change) =>
          change.field === 'operationalFact' || change.field === 'foodRestriction' || change.field === 'memory' ||
          change.field === 'profile');
        workingState = execution.nextState;

        if (toolName === 'unlock_capabilities' && execution.result.ok) {
          const unlocked = execution.result.data?.unlockedDomains;
          if (Array.isArray(unlocked)) {
            for (const d of unlocked) {
              if (d === 'training' || d === 'nutrition' || d === 'meta') {
                mountedDomains.add(d);
              }
            }
          }
        }

        if (toolName === 'stay_silent' && execution.result.ok) {
          stayedSilent = true;
          silenceReason = execution.result.summary;
        }

        if (execution.result.proposalCreated) {
          createdProposals.push(execution.result.proposalCreated);
        }

        const outcomeKind = classifyToolActionOutcome(effectiveTool, execution.result);
        actionExecutions.push({
          toolName,
          effectiveToolName: effectiveTool,
          ok: execution.result.ok,
          outcomeKind,
          summary: execution.result.summary,
          error: execution.result.error,
          data: execution.result.data,
          changes,
        });

        toolTraces.push({
          round: round + 1,
          toolName,
          args,
          ok: execution.result.ok,
          summary: execution.result.summary,
          error: execution.result.error,
        });

        const actionRecord: ExecutedToolAudit = {
          toolName,
          humanLabel: execution.result.humanLabel ?? 'Operação',
          summary: execution.result.summary,
          ok: execution.result.ok,
          outcomeKind,
          error: execution.result.error,
          xpAwarded: execution.result.xpAwarded,
          timestamp: new Date().toISOString(),
        };
        executedActions.push(actionRecord);
        params.onToolAction?.(actionRecord);

        // A suspended prescription is never an input for recommendations. The
        // archive stays in the server tool result and doesn't need to be sent back to Gemini.
        const { suspendedPrescriptionArchive: _archive, ...modelData } = execution.result.data ?? {};
        void _archive;
        responseParts.push({
          functionResponse: {
            id: call.id,
            name: toolName,
            response: {
              ok: execution.result.ok,
              outcomeKind,
              summary: execution.result.summary,
              error: execution.result.error,
              xpAwarded: execution.result.xpAwarded ?? 0,
              data: modelData,
            },
          },
        });
      }

      if (stayedSilent) {
        finalReply = '';
        break;
      }

      if (coverageReady && requestedOfficialReads.size > 0 && actionExecutions.every((e) => e.ok)) {
        finalReply = '';
        break;
      }
      if (completeFromReadback && actionExecutions.every((e) => e.outcomeKind === 'read_only')) {
        // The transactional chat renderer will attach official values after readback.
        finalReply = '';
        break;
      }
      contents.push({
        role: 'user',
        parts: responseParts,
      });
      // Refresh only if a domain snapshot actually changed, not for every
      // attempted or duplicate fact. Existing lexical/semantic memory remains.
      if (dossierChanged) {
        const refreshStart = Date.now();
        currentDossier = await buildReadyContextDossier({
          state: workingState,
          userMessage: params.userMessage,
          ai: null,
        });
        dossierRefreshMs += Date.now() - refreshStart;
      }
      continue;
    }

    finalRoundDeltas = roundDeltas;
    finalReply = (turn.text ?? '').trim();
    break;
  }

  if (!stayedSilent && params.onTextDelta && finalRoundDeltas.length > 0) {
    for (const delta of finalRoundDeltas) {
      params.onTextDelta(delta);
    }
  }

  if (!stayedSilent && !finalReply) {
    if (executedActions.length > 0) {
      finalReply = executedActions
        .filter((a) => a.ok)
        .map((a) => a.summary)
        .join(' ');
    }
    if (!finalReply && requestedOfficialReads.size > 0) finalReply = contextualDialogue ?? '';
    if (!finalReply && requestedOfficialReads.size === 0) {
      throw new Error('O modelo não retornou uma resposta válida nesta interação.');
    }
  }

  // Persistir atomicamente ambos os turnos (mensagem do usuário + resposta do GUTO) no estado oficial
  // quando mode === 'chat', com deduplicação por clientTurnId para que retries de revisão nunca dupliquem!
  if ((params.mode ?? 'chat') === 'chat' && !stayedSilent && (finalReply || requestedOfficialReads.size > 0)) {
    const trimmedUserMsg = params.userMessage.trim();
    const turnKey = params.clientTurnId?.trim();
    const userMsgId = turnKey ? `msg-u-${turnKey}` : generateDeterministicId('msg-u');
    const gutoMsgId = turnKey ? `msg-g-${turnKey}` : generateDeterministicId('msg-g');
    const nowIso = new Date().toISOString();

    const existingMsgs = Array.isArray(workingState.messages) ? workingState.messages : [];
    const alreadyHasTurn = Boolean(
      turnKey && (existingMsgs.some((m) => m.id === userMsgId) || existingMsgs.some((m) => m.id === gutoMsgId)),
    );

    if (!alreadyHasTurn) {
      const appended: DuplaMessage[] = [
        ...(trimmedUserMsg
          ? [
              {
                id: userMsgId,
                role: 'user' as const,
                content: trimmedUserMsg,
                timestamp: nowIso,
              },
            ]
          : []),
        {
          id: gutoMsgId,
          role: 'guto' as const,
          content: finalReply,
          timestamp: nowIso,
          actions: executedActions.length > 0 ? executedActions : undefined,
          proposalIds:
            createdProposals.length > 0 ? createdProposals.map((p) => p.id) : undefined,
        },
      ];
      workingState = {
        ...workingState,
        messages: [...existingMsgs, ...appended].slice(-200),
      };
    }
  }

  const stateChanged = executedActions.some((a) => a.ok && WRITE_TOOLS.has(a.toolName));
  const failedAttempts = modelAttemptsLog.filter((a) => !a.ok).length;

  return {
    reply: finalReply,
    ...(groundedTurnProtocol ? { groundedTurnProtocol, requestedOfficialReads: [...requestedOfficialReads], contextualDialogue } : {}),
    userMessage: params.userMessage,
    history: recentHistory,
    nextState: workingState,
    actions: executedActions,
    actionExecutions,
    toolTraces,
    createdProposals,
    stateChanged,
    stayedSilent,
    silenceReason,
    aiCallsCount,
    providerAttempts: modelAttemptsLog.length,
    failedAttempts,
    modelAttemptsLog,
    modelsUsed: Array.from(modelsUsedSet),
    domainsMounted: Array.from(mountedDomains),
    declarationsCount: lastDeclCount,
    usage,
    latencyMs: Date.now() - startedAt,
    stageTimingsMs: {
      dossierMs,
      cognitiveMs,
      llmRoundsMs,
      toolExecutionsMs,
      dossierRefreshMs,
      totalMs: Date.now() - startedAt,
    },
  };
}

/**
 * Gera a mensagem REAL de nascimento da Dupla via Gemini imediatamente após o Pacto (Tela 06).
 * Considera dia da semana, calibragem completa, limitações, Coach vinculado e idioma.
 */
export async function generateFirstContactGreeting(params: {
  state: GutoState;
  modelRunner: AgentModelRunner;
}): Promise<RunGutoTurnResult> {
  const lang = params.state.settings.language;
  const weekday = getLocalizedWeekdayName(params.state.activeDate, lang);
  const name = params.state.settings.userName;

  const prompt =
    lang === 'it-IT'
      ? `Oggi è ${weekday} (${params.state.activeDate}) e abbiamo appena stretto il Patto. Scrivi il tuo primo saluto naturale a ${name} in 1-2 frasi brevi (senza JSON, senza ripetere il modulo, senza inventare la città se assente), aprendo subito su quali giorni/orari incastrare i 3 allenamenti di questa settimana e se c'è qualche dolore o restrizione alimentare da considerare.`
      : lang === 'en-US'
        ? `Today is ${weekday} (${params.state.activeDate}) and we just sealed the Pact. Write your first natural greeting to ${name} in 1-2 short sentences (no JSON, no repeating form numbers, never inventing a city if null), opening on when the 3 workouts fit this week and whether there are any aches or food restrictions to keep in mind.`
        : `Hoje é ${weekday} (${params.state.activeDate}) e acabamos de selar o Pacto. Escreva seu primeiro contato natural e direto para ${name} em 1 a 2 frases curtas (sem JSON, sem recitar o formulário e sem inventar cidade se ausente), abrindo o papo sobre quais dias/horários encaixam os 3 treinos desta semana e se há alguma dor ou restrição alimentar para levar em conta.`;

  const turn = await runGutoTurn({
    state: params.state,
    userMessage: prompt,
    modelRunner: params.modelRunner,
    mode: 'first_contact',
    maxRounds: 1,
  });

  // Safety guard: never return accidental JSON pseudo-tool output as the Duo's birth greeting
  const trimmed = turn.reply.trim();
  if (trimmed.startsWith('{') && /"action"|"tool"|"function"/i.test(trimmed)) {
    const safeGreeting =
      lang === 'it-IT'
        ? `Ciao ${name}, patto stretto. Oggi è ${weekday}, partiamo con calma e costanza: quando vuoi iniziare, dimmelo pure.`
        : lang === 'en-US'
          ? `Hey ${name}, pact sealed. It's ${weekday} and Day 1 is officially underway — whenever you're ready to get moving, I'm here.`
          : `Fala, ${name}. Pacto selado — hoje é ${weekday} e nosso Dia 1 começou. Quando quiser puxar o ritmo ou ajustar qualquer coisa, manda ver.`;
    return { ...turn, reply: safeGreeting };
  }

  return turn;
}

export interface ProactiveCheckResult {
  contacted: boolean;
  aiCallsCount: number;
  providerAttempts: number;
  failedAttempts: number;
  modelsUsed: string[];
  modelUsed?: string;
  silenceReason?: string;
  triggersEvaluated: ProactiveTriggerSignal[];
  actions: ExecutedToolAudit[];
  createdProposals: PendingProposal[];
  proactiveMessage?: DuplaMessage;
  nextState: GutoState;
  usage: TokenUsageStats;
  latencyMs: number;
}

/**
 * Proatividade UNIFICADA no mesmo runtime CÉREBROGUTO (uma única inteligência):
 * 1) Scanner determinístico ($0, 0 chamadas de IA). Sem sinal inédito -> silêncio imediato.
 * 2) Mesmo loop `runGutoTurn` com acesso às capacidades e à ferramenta explícita `stay_silent`.
 * 3) Enfileira aviso no `queuedPushOutbox` pronto para entrega push quando o app estiver fechado.
 */
export async function runProactiveCheck(params: {
  state: GutoState;
  modelRunner: AgentModelRunner | null;
  weather?: LocalWeatherSnapshot | null;
  now?: Date;
  enforceQuietHours?: boolean;
}): Promise<ProactiveCheckResult> {
  const startedAt = Date.now();
  const zeroUsage: TokenUsageStats = { promptTokens: 0, outputTokens: 0, thinkingTokens: 0, totalTokens: 0 };
  const scan = scanDeterministicProactiveTriggers(params.state, {
    weather: params.weather,
    now: params.now,
    enforceQuietHours: params.enforceQuietHours,
  });
  // JRN-01: com acao planejada vencida, a avaliacao se dedica a ela —
  // 'executed' so nasce de comunicacao gerada para aquele acontecimento.
  const focusTriggers = selectProactiveFocusTriggers(
    scan.triggers,
    params.state.proactivePlannedActions ?? [],
  );
  const nowIso = new Date().toISOString();

  if (!scan.shouldInvokeAi) {
    return {
      contacted: false,
      aiCallsCount: 0,
      providerAttempts: 0,
      failedAttempts: 0,
      modelsUsed: [],
      silenceReason: scan.silenceReason,
      triggersEvaluated: [],
      actions: [],
      createdProposals: [],
      usage: zeroUsage,
      latencyMs: Date.now() - startedAt,
      nextState: {
        ...params.state,
        proactive: {
          ...params.state.proactive,
          lastEvaluatedAt: nowIso,
          lastDecision: 'silent',
          lastSilenceReason: scan.silenceReason,
        },
      },
    };
  }

  if (!params.modelRunner) {
    return {
      contacted: false,
      aiCallsCount: 0,
      providerAttempts: 0,
      failedAttempts: 0,
      modelsUsed: [],
      silenceReason:
        'Gatilhos detectados, mas GEMINI_API_KEY não está configurada para avaliação contextual.',
      triggersEvaluated: scan.triggers,
      actions: [],
      createdProposals: [],
      usage: zeroUsage,
      latencyMs: Date.now() - startedAt,
      nextState: params.state,
    };
  }

  const weekday = getLocalizedWeekdayName(params.state.activeDate, params.state.settings.language);
  const proactivePrompt = [
    `[AVALIAÇÃO PROATIVA INTERNA — ${params.state.activeDate} (${weekday})]`,
    'O scanner determinístico encontrou estes sinais inéditos:',
    JSON.stringify(focusTriggers.map((t) => ({ kind: t.kind, headline: t.headline, detail: t.detail }))),
    'Se quiser consultar treino/semana/memória antes de falar, use suas ferramentas. Se julgar melhor não interromper agora, chame stay_silent(reason). Caso fale, escreva como um amigo de verdade: curto, natural e útil (1 a 3 frases), sem parecer notificação automática.',
  ].join('\n');

  const turn = await runGutoTurn({
    state: params.state,
    userMessage: proactivePrompt,
    modelRunner: params.modelRunner,
    mode: 'proactive',
    proactiveTriggerKinds: focusTriggers.map((t) => t.kind),
    liveWeather: params.weather,
    maxRounds: 3,
  });

  const executedPlannedIds = new Set(
    focusTriggers
      .filter((t) => t.kind === 'planned_action_due' && t.key.startsWith('planned:'))
      .map((t) => t.key.slice('planned:'.length)),
  );

  if (turn.stayedSilent || !turn.reply) {
    const reason = turn.silenceReason ?? 'GUTO avaliou o contexto e optou por manter silêncio.';
    // Silêncio proativo NUNCA pode marcar uma ação planejada como 'executed' nem consumir sua chave `planned:*`!
    const nonPlannedHandled = Array.from(
      new Set([
        ...turn.nextState.proactive.handledTriggerKeys,
        ...focusTriggers
          .filter((t) => t.kind !== 'planned_action_due')
          .map((t) => t.key),
      ]),
    ).slice(-120);
    return {
      contacted: false,
      aiCallsCount: turn.aiCallsCount,
      providerAttempts: turn.providerAttempts,
      failedAttempts: turn.failedAttempts,
      modelsUsed: turn.modelsUsed,
      modelUsed: turn.modelsUsed[0],
      silenceReason: reason,
      triggersEvaluated: scan.triggers,
      actions: turn.actions,
      createdProposals: turn.createdProposals,
      usage: turn.usage,
      latencyMs: Date.now() - startedAt,
      nextState: {
        ...turn.nextState,
        proactivePlannedActions: turn.nextState.proactivePlannedActions ?? [],
        proactive: {
          ...turn.nextState.proactive,
          handledTriggerKeys: nonPlannedHandled,
          lastEvaluatedAt: nowIso,
          lastDecision: 'silent',
          lastSilenceReason: reason,
        },
      },
    };
  }

  // JRN-01 (contrato de comunicacao): a mensagem entregue precisa
  // carregar o fato oficial da acao em foco — senao a linha oficial
  // do scanner abre a mensagem (o texto do modelo segue como voz).
  const finalReply = ensurePlannedActionCommunication({
    reply: turn.reply,
    state: params.state,
    focusTriggers,
    plannedActions: params.state.proactivePlannedActions ?? [],
  });

  const nextHandled = Array.from(
    new Set([
      ...turn.nextState.proactive.handledTriggerKeys,
      ...focusTriggers.map((t) => t.key),
    ]),
  ).slice(-120);

  const updatedPlannedActions = (turn.nextState.proactivePlannedActions ?? []).map((act) =>
    executedPlannedIds.has(act.id) && act.status === 'planned'
      ? { ...act, status: 'executed' as const, resolvedAt: nowIso }
      : act,
  );

  const proactiveMessage: DuplaMessage = {
    id: generateDeterministicId('msg-pro'),
    role: 'guto',
    content: finalReply,
    timestamp: nowIso,
    isProactive: true,
    actions: turn.actions.length > 0 ? turn.actions : undefined,
    proposalIds:
      turn.createdProposals.length > 0 ? turn.createdProposals.map((p) => p.id) : undefined,
  };

  const primaryCommitmentId = focusTriggers.find((t) => Boolean(t.commitmentId))?.commitmentId;
  const primaryProposalId = turn.createdProposals[0]?.id;
  const pushParams = new URLSearchParams();
  if (primaryCommitmentId || primaryProposalId) {
    pushParams.set('tab', 'percurso');
    pushParams.set('section', 'agenda');
    if (primaryCommitmentId) pushParams.set('commitment', primaryCommitmentId);
    if (primaryProposalId) pushParams.set('proposal', primaryProposalId);
  } else {
    pushParams.set('tab', 'guto');
  }
  const pushUrl = `/?${pushParams.toString()}`;
  const pushTag = `guto-${params.state.activeDate}-${focusTriggers[0]?.key?.slice(0, 48) ?? 'proactive'}`;

  const pushEntry = {
    id: generateDeterministicId('push'),
    createdAt: nowIso,
    date: params.state.activeDate,
    title: `GUTO & ${params.state.settings.userName}`,
    body: finalReply.slice(0, 180),
    url: pushUrl,
    tag: pushTag,
    commitmentId: primaryCommitmentId,
    proposalId: primaryProposalId,
    triggerKinds: focusTriggers.map((t) => t.kind),
    delivered: false,
  };

  return {
    contacted: true,
    aiCallsCount: turn.aiCallsCount,
    providerAttempts: turn.providerAttempts,
    failedAttempts: turn.failedAttempts,
    modelsUsed: turn.modelsUsed,
    modelUsed: turn.modelsUsed[0],
    triggersEvaluated: scan.triggers,
    actions: turn.actions,
    createdProposals: turn.createdProposals,
    proactiveMessage,
    usage: turn.usage,
    latencyMs: Date.now() - startedAt,
    nextState: {
      ...turn.nextState,
      proactivePlannedActions: updatedPlannedActions,
      messages: [...turn.nextState.messages, proactiveMessage],
      proactive: {
        handledTriggerKeys: nextHandled,
        lastEvaluatedAt: nowIso,
        lastDecision: 'contacted',
        queuedPushOutbox: [pushEntry, ...(turn.nextState.proactive.queuedPushOutbox ?? [])].slice(0, 30),
      },
    },
  };
}
