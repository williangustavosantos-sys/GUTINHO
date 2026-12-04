import {
  type Content,
  type FunctionCall,
  type FunctionDeclaration,
  type GoogleGenAI,
  type Part,
  ThinkingLevel,
} from '@google/genai';
import {
  executeGutoCapability,
  getFunctionDeclarationsForDomains,
  inferInitialDomainsForTurn,
  type CapabilityDomain,
} from './guto-capabilities';
import {
  calculateEvolutionStage,
  generateDeterministicId,
  getActiveMemories,
  getMemoriesNeedingFollowUp,
} from './guto-engine';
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

/**
 * Modelo operacional principal: `gemini-3.1-flash-lite` (menor custo, ~3-4s de latência,
 * maior cota gratuita e function calling multi-domínio real comprovado).
 * Contingência automática real em 503/429: `gemini-4-hydrogen`.
 * TODAS as tentativas (incluindo falhas) são contabilizadas honestamente em `providerAttempts`.
 */
export const PRIMARY_GEMINI_MODEL = 'gemini-3.1-flash-lite';
export const FALLBACK_GEMINI_MODEL = 'gemini-4-hydrogen';
const PRIMARY_COOLDOWN_MS = 60_000;
let primaryCooldownUntil = 0;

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
    msg.includes('ETIMEDOUT')
  );
}

async function runWithModelFallback<T>(
  invoke: (model: string) => Promise<T>,
): Promise<{ result: T; modelUsed: string; providerAttempts: ProviderAttemptRecord[] }> {
  const attempts: ProviderAttemptRecord[] = [];

  if (Date.now() >= primaryCooldownUntil) {
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const t0 = Date.now();
      try {
        const result = await invoke(PRIMARY_GEMINI_MODEL);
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
        if (isTransient && attempt < 2) {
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
      const result = await invoke(FALLBACK_GEMINI_MODEL);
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
 * Usado TANTO para conversa quanto para proatividade unificada.
 */
export function createGeminiModelRunner(ai: GoogleGenAI): AgentModelRunner {
  return {
    async generateTurn({ systemInstruction, contents, declarations, allowWebSearch }) {
      const tools = allowWebSearch
        ? [{ googleSearch: {} }, { functionDeclarations: declarations }]
        : [{ functionDeclarations: declarations }];

      const { result: response, modelUsed, providerAttempts } = await runWithModelFallback((model) =>
        ai.models.generateContent({
          model,
          contents,
          config: {
            systemInstruction,
            tools,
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
  };
}

function getLanguageDirective(lang: GutoState['settings']['language']): string {
  if (lang === 'en-US') return 'Speak natural, concise English with GUTO’s fixed personality.';
  if (lang === 'it-IT') return 'Parla italiano naturale e conciso mantenendo la personalità fissa di GUTO.';
  return 'Fale em português do Brasil natural, direto e humano.';
}

/**
 * Orientação compacta de custo fixo (~190 tokens).
 * Carrega o pulso essencial (incluindo IDs de propostas pendentes para correção precisa)
 * e define o tom humano de melhor amigo leal — sem relatórios operacionais robóticos.
 */
export function buildCompactOrientationPrompt(
  state: GutoState,
  options?: { mountedDomains?: Set<CapabilityDomain>; mode?: 'chat' | 'proactive' },
): string {
  const stage = calculateEvolutionStage(state.xpTotal);
  const activeEx =
    state.workout.exercises.find((e) => e.id === state.workout.activeExerciseId) ??
    state.workout.exercises.find((e) => e.sets.some((s) => !s.completed));
  const activeLimitations = getActiveMemories(state, { category: 'limitacao' }).map((m) => m.content);
  const followUpLimitations = getMemoriesNeedingFollowUp(state).map((m) => m.content);
  const pendingProposals = state.proposals
    .filter((p) => p.status === 'pending')
    .map((p) => ({
      id: p.id,
      title: typeof p.payload.title === 'string' ? p.payload.title : p.title,
      date: p.payload.date,
    }));

  const compactPulse = {
    today: state.activeDate,
    dupla: `GUTO & ${state.settings.userName}`,
    city: state.activation.calibration.city || null,
    stage: stage.label,
    xpProtection: state.xpProtection.active,
    workout: `${state.workout.title} (${state.workout.status}, ${state.workout.durationMin}m, ativo: ${activeEx?.name ?? 'fim'})`,
    limitations: activeLimitations,
    ...(followUpLimitations.length > 0 ? { limitationsToCheck: followUpLimitations } : {}),
    ...(pendingProposals.length > 0 ? { pendingProposals } : {}),
  };

  const mounted = options?.mountedDomains
    ? Array.from(options.mountedDomains).join(',')
    : 'core,training,nutrition,meta';

  const modeNote =
    options?.mode === 'proactive'
      ? 'MODO PROATIVO: Você pode usar suas ferramentas de leitura/proposta normalmente. Se falar agora NÃO trouxer ajuda concreta, chame stay_silent com o motivo. Nunca altere agenda ou dieta oficial sem Card de Confirmação.'
      : 'Tom: melhor amigo leal, sincero e breve (2 a 4 frases naturais). Sem listas numeradas de sistema, sem narrar ferramentas nem cobrar XP à toa.';

  return [
    'Você é o GUTO — companheiro ativo desta Dupla. Uma verdade, uma Dupla, um GUTO.',
    modeNote,
    getLanguageDirective(state.settings.language),
    'Princípios:',
    '- Nunca invente números nem contrarie o retorno das ferramentas. Em trocas alimentares, seja transparente sobre diferenças de calorias/macros (deltas).',
    '- Nunca adivinhe palavras ambíguas ou digitadas erradas (ex: "abos" -> pergunte antes de agir). Se o usuário recusar alteração ("não mexe/não salva"), respeite e apenas oriente.',
    '- Ao detectar dor/limitação no treino, observe todos os exercícios afetados na sessão (sessionBiomechanicalRisks / otherRiskyExercisesInSession), não só o primeiro.',
    '- Para corrigir um Card pendente, use propose_commitment_change com mode="revise_proposal" e o targetProposalId exato do pulso. Para um novo evento distinto, use mode="schedule".',
    `- Domínios carregados agora: [${mounted}]. Se precisar de outro (training/nutrition/meta), chame unlock_capabilities.`,
    `Pulso: ${JSON.stringify(compactPulse)}`,
  ].join('\n');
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
  activeTab?: AppTab;
  mode?: 'chat' | 'proactive';
  proactiveTriggerKinds?: string[];
  allowWebSearch?: boolean;
  liveWeather?: LocalWeatherSnapshot | null;
  resolveLiveWeather?: () => Promise<LocalWeatherSnapshot | null>;
  maxRounds?: number;
}): Promise<RunGutoTurnResult> {
  const startedAt = Date.now();
  let workingState: GutoState = params.state;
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

  const mountedDomains = inferInitialDomainsForTurn({
    userMessage: params.userMessage,
    activeTab: params.activeTab,
    mode: params.mode ?? 'chat',
    proactiveTriggerKinds: params.proactiveTriggerKinds,
  });

  const recentHistory = Array.isArray(params.history) ? params.history.slice(-6) : [];
  const contents: Content[] = recentHistory.map((item) => ({
    role: item.role === 'user' ? 'user' : 'model',
    parts: [{ text: item.content }],
  }));
  contents.push({
    role: 'user',
    parts: [{ text: params.userMessage }],
  });

  let finalReply = '';
  const maxRounds = params.maxRounds ?? 5;
  let lastDeclCount = 0;

  for (let round = 0; round < maxRounds; round += 1) {
    aiCallsCount += 1;
    const declarations = getFunctionDeclarationsForDomains(mountedDomains);
    lastDeclCount = declarations.length;

    const turn = await params.modelRunner.generateTurn({
      systemInstruction: buildCompactOrientationPrompt(workingState, {
        mountedDomains,
        mode: params.mode ?? 'chat',
      }),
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

        const execution = executeGutoCapability(workingState, toolName, args, {
          liveWeather: resolvedWeather,
          userMessage: params.userMessage,
          mode: params.mode ?? 'chat',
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

        executedActions.push({
          toolName,
          humanLabel: execution.result.humanLabel ?? 'Operação',
          summary: execution.result.summary,
          ok: execution.result.ok,
          error: execution.result.error,
          xpAwarded: execution.result.xpAwarded,
          timestamp: new Date().toISOString(),
        });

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
 * 2) Mesmo loop `runGutoTurn` com acesso às capacidades (ler treino, checar alternativas,
 *    criar Card de Proposta) e à ferramenta explícita `stay_silent`.
 */
export async function runProactiveCheck(params: {
  state: GutoState;
  modelRunner: AgentModelRunner | null;
  weather?: LocalWeatherSnapshot | null;
}): Promise<ProactiveCheckResult> {
  const startedAt = Date.now();
  const zeroUsage: TokenUsageStats = { promptTokens: 0, outputTokens: 0, thinkingTokens: 0, totalTokens: 0 };
  const scan = scanDeterministicProactiveTriggers(params.state, {
    weather: params.weather,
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

  const proactivePrompt = [
    `[AVALIAÇÃO PROATIVA INTERNA — ${params.state.activeDate}]`,
    'O scanner determinístico encontrou estes sinais inéditos:',
    JSON.stringify(scan.triggers.map((t) => ({ kind: t.kind, headline: t.headline, detail: t.detail }))),
    'Se quiser consultar treino/alternativas antes de falar, use suas ferramentas. Se julgar melhor não interromper agora, chame stay_silent(reason). Caso fale, escreva uma mensagem breve, humana e útil (2 a 3 frases).',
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
      },
    },
  };
}
