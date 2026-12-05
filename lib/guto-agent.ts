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
  calculateEvolutionStage,
  calculateStreakDays,
  generateDeterministicId,
} from './guto-engine';
import {
  buildReadyContextDossier,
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
import { buildGutoVoiceInstruction } from './guto-voice';
import {
  scanDeterministicProactiveTriggers,
  type ProactiveTriggerSignal,
} from './guto-proactive';
import type { LocalWeatherSnapshot } from './guto-weather';
import type {
  AppTab,
  DuplaMessage,
  ExecutedToolAudit,
  GutoState,
  PendingProposal,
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
export function createGeminiModelRunner(ai: GoogleGenAI): AgentModelRunner {
  return {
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
  const activeEx =
    state.workout.exercises.find((e) => e.id === state.workout.activeExerciseId) ??
    state.workout.exercises.find((e) => e.sets.some((s) => !s.completed));

  const coach = state.access.linkedProfessionals?.find((p) => p.role === 'treinador');
  const pendingProposals = state.proposals
    .filter((p) => p.status === 'pending')
    .map((p) => ({
      id: p.id,
      title: typeof p.payload.title === 'string' ? p.payload.title : p.title,
      date: p.payload.date,
    }));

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
  const compactPulse: Record<string, unknown> = {
    today: `${state.activeDate} (${weekday})`,
    timezone: state.timezone ?? 'America/Sao_Paulo',
    duoCreatedAt: state.duoCreatedAt ?? state.activeDate,
    daysTogether,
    completedWorkoutsTotal: completedHistory.length,
    bondState: state.relationshipLifecycle?.state ?? 'ACTIVE',
    returnedFromDormant: Boolean(state.relationshipLifecycle?.returnedFromDormant),
    dupla: `GUTO & ${state.settings.userName}`,
    streakDays: streak,
    xpReserve: state.xpTotal,
    stage: stage.label,
    city: cal.city || null,
    profile: `${cal.sex}, ${cal.age}a, ${cal.weightKg}kg, ${cal.heightCm}cm, nível: ${cal.fitnessLevel}, obj: ${state.settings.objective}, local: ${state.settings.gymEnvironment}`,
    coach: coach ? coach.name : null,
    xpProtection: state.xpProtection.active ? state.xpProtection.reason ?? true : false,
    todayWorkout:
      state.workout.status === 'descanso'
        ? `Descanso (${state.workout.title})`
        : `${state.workout.title} (${state.workout.status}, ${state.workout.durationMin}m${state.workout.prescribedBy === 'coach' ? `, prescrito pelo Coach ${state.workout.coachName ?? ''}` : ''}, ativo: ${activeEx?.name ?? 'fim'})`,
    recentWorkouts,
    ...(options?.dossier
      ? {
          operationalFacts: options.dossier.operationalFacts,
          relevantMemories: options.dossier.relevantMemories.map((m) => ({
            category: m.category,
            scope: m.scope,
            content: m.content,
          })),
          ...(options.dossier.unresolvedSituations.length > 0
            ? { unresolvedSituations: options.dossier.unresolvedSituations }
            : {}),
        }
      : {}),
    ...(cognitiveSlice.livingProfileSummary
      ? { livingProfileSummary: cognitiveSlice.livingProfileSummary }
      : {}),
    ...(cognitiveSlice.activeLearnings.length > 0
      ? { cognitiveLearnings: cognitiveSlice.activeLearnings }
      : {}),
    ...(cognitiveSlice.activeRelations.length > 0
      ? { cognitiveRelations: cognitiveSlice.activeRelations }
      : {}),
    ...(pendingProposals.length > 0 ? { pendingProposals } : {}),
  };

  const personality = buildGutoVoiceInstruction(state.settings.language);
  const modeDirective =
    options?.mode === 'first_contact'
      ? 'PRIMEIRO CONTATO REAL APÓS O PACTO: A Dupla acabou de nascer hoje (dia 1, 0 treinos feitos ainda). Cumprimente de forma curta, natural e humana (2 a 3 frases), mostrando que já conhece a calibragem sem recitar a ficha inteira e sabendo o dia da semana.'
      : options?.mode === 'proactive'
        ? 'MODO PROATIVO: Você tomou iniciativa sem ser chamado. Só fale se houver ajuda, cuidado ou continuidade real. Se interromper agora não ajudar, chame stay_silent(reason). Nunca altere agenda ou dieta oficial sem Card de Confirmação.'
        : 'MODO CONVERSA: Seja presente, real e natural. Conecte treino, dieta, agenda e vida quando fizer sentido no mesmo turno.';

  const operationalRules =
    options?.mode === 'first_contact'
      ? [
          'REGRAS DO PRIMEIRO CONTATO:',
          '- Todas as informações da calibragem já foram salvas pelo aplicativo — NÃO chame ferramentas, NÃO retorne JSON nem blocos de código.',
          '- Escreva EXCLUSIVAMENTE uma saudação humana e natural em texto corrido (2 a 3 frases), no idioma exato da pessoa, sem recitar números da ficha inteira nem inventar treinos já concluídos.',
        ].join('\n')
      : [
          'REGRAS OPERACIONAIS OBJETIVAS:',
          '- HONESTIDADE DE EXECUÇÃO: NUNCA diga que anotou, salvou, adaptou ou registrou algo sem realmente executar a ferramenta correspondente neste turno. Quando a pessoa revelar um fato novo relevante (exclusão/restrição alimentar, dor/limitação física, preferência permanente, rotina recorrente ou mudança de hábito), chame record_operational_fact e/ou record_relational_memory antes de responder.',
          '- Use as ferramentas do aplicativo para consultar e calcular treino, nutrição, agenda, clima e Mapa Cognitivo (query_cognitive_map para detalhar evidências) — nunca invente gramagens, macros ou histórico de treinos que não estejam em recentWorkouts/completedWorkoutsTotal.',
          '- Memória: use record_operational_fact para fatos estruturados (FOOD_EXCLUSION para alimento que não gosta, FOOD_CONSTRAINT para alergia/intolerância, PHYSICAL_CONSTRAINT somente para dor/lesão física, BEHAVIORAL_PREFERENCE para preferência permanente, GOAL/BODY_WEIGHT/TRAINING_FREQUENCY/LOCATION). Use record_relational_memory para rotina recorrente, histórias e acontecimentos em aberto.',
          '- Aprendizados cognitivos (`cognitiveLearnings`): trate aprendizados consolidados como conhecimento real sobre a pessoa (usando de forma natural, sem recitar "meu mapa diz"), trate `emerging_hypothesis` e `contested` com humildade e nunca sobrescreva prescrições oficiais.',
          '- Se o usuário recusar alteração no treino/dieta, respeite sem executar a ferramenta de alteração. Se o Coach prescreveu o treino, adapte só o dia preservando a prescrição oficial.',
          '- Mudanças oficiais (compromissos, dieta oficial, plano semanal, metas) passam por Card de Confirmação; para revisar um card pendente use propose_commitment_change(mode="revise_proposal", targetProposalId).',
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

export interface RunGutoTurnResult {
  reply: string;
  nextState: GutoState;
  actions: ExecutedToolAudit[];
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
}

const WRITE_TOOLS = new Set([
  'adapt_today_workout',
  'complete_today_workout',
  'evaluate_exercise_progression',
  'propose_weekly_plan_adjustment',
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

export async function runGutoTurn(params: {
  state: GutoState;
  userMessage: string;
  history?: Array<{ role: 'user' | 'guto'; content: string }>;
  modelRunner: AgentModelRunner;
  embeddingClient?: GoogleGenAI | null;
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
  // Captura espontânea de episódio bruto imutável no Nível 5 (com surprisal gating — ignora saudações vazias)
  if ((params.mode ?? 'chat') === 'chat') {
    const epCapture = captureCognitiveEpisode(workingState, {
      rawExcerpt: params.userMessage,
      date: workingState.activeDate,
      source: 'chat',
    });
    workingState = epCapture.nextState;
  }
  const executedActions: ExecutedToolAudit[] = [];
  const toolTraces: ToolCallTrace[] = [];
  const createdProposals: PendingProposal[] = [];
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

  // Dossiê contextual + fatia cognitiva pré-montados com recuperação semântica gemini-embedding-2
  let currentDossier = await buildReadyContextDossier({
    state: workingState,
    userMessage: params.userMessage,
    ai: params.embeddingClient,
  });
  const initialCognitiveSlice = await buildSemanticCognitiveContext({
    state: workingState,
    userMessage: params.userMessage,
    ai: params.embeddingClient,
    ...(isCloudSqlConfigured()
      ? {
          hybridSearch: searchCognitivePostgresHybrid,
          persistEmbeddings: persistCognitiveEmbeddingsInPostgres,
        }
      : {
          ftsSearch: searchCognitiveFtsBm25,
        }),
  });

  const recentHistory = Array.isArray(params.history)
    ? params.history
        .filter((item) => item && typeof item.content === 'string' && item.content.trim().length > 0)
        .slice(-10)
    : [];
  const contents: Content[] = recentHistory.map((item) => ({
    role: item.role === 'user' ? 'user' : 'model',
    parts: [{ text: item.content.trim() }],
  }));
  contents.push({
    role: 'user',
    parts: [{ text: params.userMessage.trim() || 'Olá' }],
  });

  let finalReply = '';
  const maxRounds = params.maxRounds ?? 5;
  let lastDeclCount = 0;

  for (let round = 0; round < maxRounds; round += 1) {
    aiCallsCount += 1;
    const declarations =
      params.mode === 'first_contact' ? [] : getFunctionDeclarationsForDomains(mountedDomains);
    lastDeclCount = declarations.length;

    const systemInstruction = buildCompactOrientationPrompt(workingState, {
      mountedDomains,
      mode: params.mode ?? 'chat',
      dossier: currentDossier,
      cognitiveSlice: initialCognitiveSlice,
      userMessage: params.userMessage,
    });

    const turn =
      params.onTextDelta && params.modelRunner.generateTurnStream
        ? await params.modelRunner.generateTurnStream({
            systemInstruction,
            contents,
            declarations,
            allowWebSearch: params.allowWebSearch,
            onTextDelta: params.onTextDelta,
          })
        : await params.modelRunner.generateTurn({
            systemInstruction,
            contents,
            declarations,
            allowWebSearch: params.allowWebSearch,
          });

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
      contents.push(turn.modelContent);

      const responseParts: Part[] = [];
      for (const call of calls) {
        const toolName = call.name ?? 'unknown_tool';
        const args = (call.args ?? {}) as Record<string, unknown>;
        if (toolName === 'get_local_weather' && resolvedWeather === undefined && params.resolveLiveWeather) {
          resolvedWeather = await params.resolveLiveWeather();
        }

        const execution = await executeGutoCapabilityAsync(workingState, toolName, args, {
          liveWeather: resolvedWeather,
          userMessage: params.userMessage,
          mode: params.mode === 'proactive' ? 'proactive' : 'chat',
        });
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
          error: execution.result.error,
          xpAwarded: execution.result.xpAwarded,
          timestamp: new Date().toISOString(),
        };
        executedActions.push(actionRecord);
        params.onToolAction?.(actionRecord);

        responseParts.push({
          functionResponse: {
            id: call.id,
            name: toolName,
            response: {
              ok: execution.result.ok,
              summary: execution.result.summary,
              error: execution.result.error,
              xpAwarded: execution.result.xpAwarded ?? 0,
              data: execution.result.data ?? {},
            },
          },
        });
      }

      if (stayedSilent) {
        finalReply = '';
        break;
      }

      contents.push({
        role: 'user',
        parts: responseParts,
      });
      // Reatualiza dossiê se fatos/memórias mudaram nesta rodada (sem refazer chamadas desnecessárias de embedding)
      if (
        calls.some(
          (c) =>
            c.name === 'record_operational_fact' ||
            c.name === 'record_relational_memory' ||
            c.name === 'record_temporary_context',
        )
      ) {
        currentDossier = await buildReadyContextDossier({
          state: workingState,
          userMessage: params.userMessage,
          ai: params.embeddingClient,
        });
      }
      continue;
    }

    finalReply = (turn.text ?? '').trim();
    break;
  }

  if (!stayedSilent && !finalReply) {
    if (executedActions.length > 0) {
      finalReply = executedActions
        .filter((a) => a.ok)
        .map((a) => a.summary)
        .join(' ');
    }
    if (!finalReply) {
      throw new Error('O modelo não retornou uma resposta válida nesta interação.');
    }
  }

  const stateChanged = executedActions.some((a) => a.ok && WRITE_TOOLS.has(a.toolName));
  const failedAttempts = modelAttemptsLog.filter((a) => !a.ok).length;

  return {
    reply: finalReply,
    nextState: workingState,
    actions: executedActions,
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
      ? `Oggi è ${weekday} (${params.state.activeDate}) e abbiamo appena stretto il Patto. Scrivi il tuo primo saluto naturale e diretto a ${name} in italiano (2-3 frasi di testo semplice, senza JSON né elenchi), sapendo che oggi è il giorno 1.`
      : lang === 'en-US'
        ? `Today is ${weekday} (${params.state.activeDate}) and we just sealed the Pact. Write your first natural, direct greeting to ${name} in English (2-3 plain conversational sentences, no JSON or lists), knowing today is Day 1.`
        : `Hoje é ${weekday} (${params.state.activeDate}) e acabamos de selar o Pacto. Escreva seu primeiro contato natural e direto para ${name} em português brasileiro (2 a 3 frases em texto simples, sem JSON nem listas), sabendo que hoje é o dia 1.`;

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
    JSON.stringify(scan.triggers.map((t) => ({ kind: t.kind, headline: t.headline, detail: t.detail }))),
    'Se quiser consultar treino/semana/memória antes de falar, use suas ferramentas. Se julgar melhor não interromper agora, chame stay_silent(reason). Caso fale, escreva como um amigo de verdade: curto, natural e útil (1 a 3 frases), sem parecer notificação automática.',
  ].join('\n');

  const turn = await runGutoTurn({
    state: params.state,
    userMessage: proactivePrompt,
    modelRunner: params.modelRunner,
    mode: 'proactive',
    proactiveTriggerKinds: scan.triggers.map((t) => t.kind),
    liveWeather: params.weather,
    maxRounds: 3,
  });

  const nextHandled = Array.from(
    new Set([
      ...turn.nextState.proactive.handledTriggerKeys,
      ...scan.triggers.map((t) => t.key),
    ]),
  ).slice(-120);

  if (turn.stayedSilent || !turn.reply) {
    const reason = turn.silenceReason ?? 'GUTO avaliou o contexto e optou por manter silêncio.';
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
        proactive: {
          ...turn.nextState.proactive,
          handledTriggerKeys: nextHandled,
          lastEvaluatedAt: nowIso,
          lastDecision: 'silent',
          lastSilenceReason: reason,
        },
      },
    };
  }

  const proactiveMessage: DuplaMessage = {
    id: generateDeterministicId('msg-pro'),
    role: 'guto',
    content: turn.reply,
    timestamp: nowIso,
    isProactive: true,
    actions: turn.actions.length > 0 ? turn.actions : undefined,
    proposalIds:
      turn.createdProposals.length > 0 ? turn.createdProposals.map((p) => p.id) : undefined,
  };

  const pushEntry = {
    id: generateDeterministicId('push'),
    createdAt: nowIso,
    date: params.state.activeDate,
    title: `GUTO & ${params.state.settings.userName}`,
    body: turn.reply.slice(0, 180),
    triggerKinds: scan.triggers.map((t) => t.kind),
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
