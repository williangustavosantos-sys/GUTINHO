import {
  type Content,
  type FunctionCall,
  type FunctionDeclaration,
  type GoogleGenAI,
  ThinkingLevel,
} from '@google/genai';
import { getGeminiServerClient } from './gemini-server';
import {
  createGeminiModelRunner,
  type AgentModelRunner,
  type AgentTurnModelResponse,
  type ProviderAttemptRecord,
} from './guto-agent';
import {
  createGeminiStructuredRunner,
  type GutoEmbeddingClient,
  type GutoStructuredRunner,
} from './guto-model-provider';
import { createGeminiEmbeddingClient } from './guto-memory';
import {
  createGeminiDecisionClient,
  type GutoDecisionClient,
} from './guto-decision-client';
import { getGutoMemoryPort, type GutoMemoryPort } from './guto-memory-port';

export const GUTO_V2_HYDROGEN_MODEL = 'gemini-4-hydrogen';
export const GUTO_V2_NEON_MODEL = 'gemini-4-neon';
export const GUTO_V2_FALLBACK_MODEL = 'gemini-3.5-flash';

/**
 * Temporary comparison & rollback flag for GUTO Brain V2.
 * Preserves V1 untouched when unset so every existing regression test and route
 * remains reversible until founder sign-off.
 */
export function isGutoBrainV2Enabled(env: NodeJS.ProcessEnv = process.env): boolean {
  const raw = env.GUTO_BRAIN_V2?.trim().toLowerCase();
  return raw === '1' || raw === 'true' || raw === 'yes' || raw === 'on';
}

export function isGeminiNeonEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  const raw = env.GUTO_ALLOW_NEON?.trim().toLowerCase();
  return raw === '1' || raw === 'true' || raw === 'yes' || raw === 'on';
}

function isRetryableOrUnavailableModelError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err ?? '');
  return (
    msg.includes('404') ||
    msg.includes('NOT_FOUND') ||
    msg.includes('403') ||
    msg.includes('PERMISSION_DENIED') ||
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

function withTimeout<T>(promise: Promise<T>, ms: number, model: string): Promise<T> {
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

function extractUsage(meta?: {
  promptTokenCount?: number;
  candidatesTokenCount?: number;
  thoughtsTokenCount?: number;
  totalTokenCount?: number;
}) {
  return {
    promptTokens: meta?.promptTokenCount ?? 0,
    outputTokens: meta?.candidatesTokenCount ?? 0,
    thinkingTokens: meta?.thoughtsTokenCount ?? 0,
    totalTokens: meta?.totalTokenCount ?? 0,
  };
}

/**
 * Creates a clean Gemini 4 model runner for GUTO V2.
 * - Uses `gemini-4-hydrogen` (and optionally `gemini-4-neon` when available without
 *   extra paid contracts) with ThinkingLevel.LOW or ThinkingLevel.MEDIUM.
 * - NEVER passes `temperature: 0` (which degrades Gemini 4 reasoning and tone).
 */
export function createGemini4ModelRunner(
  ai: GoogleGenAI,
  options: {
    models: string[];
    thinkingLevel: ThinkingLevel;
    timeoutMs?: number;
  },
): AgentModelRunner {
  const timeoutMs = options.timeoutMs ?? 45_000;

  async function runChain<T>(
    invoke: (model: string) => Promise<T>,
  ): Promise<{ result: T; modelUsed: string; providerAttempts: ProviderAttemptRecord[] }> {
    const attempts: ProviderAttemptRecord[] = [];
    let lastErr: unknown;
    for (let i = 0; i < options.models.length; i += 1) {
      const model = options.models[i];
      const started = Date.now();
      try {
        const result = await withTimeout(invoke(model), timeoutMs, model);
        attempts.push({ model, ok: true, latencyMs: Date.now() - started });
        return { result, modelUsed: model, providerAttempts: attempts };
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err ?? 'unknown');
        attempts.push({ model, ok: false, error: message, latencyMs: Date.now() - started });
        lastErr = err;
        const hasNext = i < options.models.length - 1;
        if (!hasNext || !isRetryableOrUnavailableModelError(err)) {
          throw err;
        }
      }
    }
    throw lastErr instanceof Error ? lastErr : new Error('Nenhum modelo Gemini 4 respondeu.');
  }

  function buildTools(declarations: FunctionDeclaration[], allowWebSearch?: boolean) {
    const tools: Array<{ functionDeclarations?: FunctionDeclaration[]; googleSearch?: Record<string, never> }> = [];
    if (declarations.length > 0) {
      tools.push({ functionDeclarations: declarations });
    }
    if (allowWebSearch) {
      tools.push({ googleSearch: {} });
    }
    return tools.length > 0 ? tools : undefined;
  }

  return {
    groundedTurnProtocol: false,

    async generateTurn({ systemInstruction, contents, declarations, allowWebSearch }): Promise<AgentTurnModelResponse> {
      const { result, modelUsed, providerAttempts } = await runChain((model) =>
        ai.models.generateContent({
          model,
          contents,
          config: {
            systemInstruction,
            tools: buildTools(declarations, allowWebSearch),
            thinkingConfig: { thinkingLevel: options.thinkingLevel },
          },
        }),
      );

      const candidate = result.candidates?.[0];
      return {
        text: result.text ?? '',
        functionCalls: result.functionCalls ?? [],
        modelContent: candidate?.content,
        usage: extractUsage(result.usageMetadata),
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
    }): Promise<AgentTurnModelResponse> {
      const { result, modelUsed, providerAttempts } = await runChain(async (model) => {
        const stream = await ai.models.generateContentStream({
          model,
          contents,
          config: {
            systemInstruction,
            tools: buildTools(declarations, allowWebSearch),
            thinkingConfig: { thinkingLevel: options.thinkingLevel },
          },
        });

        let fullText = '';
        const functionCalls: FunctionCall[] = [];
        let lastContent: Content | undefined;
        let lastUsage: AgentTurnModelResponse['usage'];

        for await (const chunk of stream) {
          const piece = chunk.text ?? '';
          if (piece) {
            fullText += piece;
            onTextDelta?.(piece);
          }
          if (chunk.functionCalls && chunk.functionCalls.length > 0) {
            functionCalls.push(...chunk.functionCalls);
          }
          if (chunk.candidates?.[0]?.content) {
            lastContent = chunk.candidates[0].content;
          }
          if (chunk.usageMetadata) {
            lastUsage = extractUsage(chunk.usageMetadata);
          }
        }

        return {
          text: fullText,
          functionCalls,
          modelContent: lastContent,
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

/**
 * Composicao unica da inteligencia substituivel. Rotas e scheduler
 * consomem somente estas interfaces; o provedor concreto (hoje
 * Google/Gemini) fica confinado aos adaptadores. Trocar a
 * inteligencia aprovada = trocar esta fabrica, sem tocar prompts,
 * memoria, guardas, estado ou persistencia (unicos).
 */
export interface GutoIntelligence {
  /** V1 runner (preserved intact while GUTO_BRAIN_V2 is off). */
  modelRunner: AgentModelRunner;
  structuredRunner: GutoStructuredRunner;
  embeddingClient: GutoEmbeddingClient;
  /** V2 Google ecosystem components (Gemini Decision 1, Gemini 4 Hydrogen/Neon, Mem0 OSS). */
  decisionClient: GutoDecisionClient;
  v2ExecutorRunner: AgentModelRunner;
  v2VoiceRunner: AgentModelRunner;
  v2DeepRunner: AgentModelRunner;
  memoryPort: GutoMemoryPort;
}

export function getGutoIntelligence(): GutoIntelligence | null {
  const ai = getGeminiServerClient();
  const apiKey = process.env.GEMINI_API_KEY?.trim() ?? '';
  if (!ai || !apiKey) return null;

  const allowNeon = isGeminiNeonEnabled();

  return {
    modelRunner: createGeminiModelRunner(ai),
    structuredRunner: createGeminiStructuredRunner(ai),
    embeddingClient: createGeminiEmbeddingClient(ai),
    decisionClient: createGeminiDecisionClient(apiKey),
    v2ExecutorRunner: createGemini4ModelRunner(ai, {
      models: [GUTO_V2_HYDROGEN_MODEL, GUTO_V2_FALLBACK_MODEL],
      thinkingLevel: ThinkingLevel.MEDIUM,
    }),
    v2VoiceRunner: createGemini4ModelRunner(ai, {
      models: [GUTO_V2_HYDROGEN_MODEL, GUTO_V2_FALLBACK_MODEL],
      thinkingLevel: ThinkingLevel.LOW,
    }),
    v2DeepRunner: createGemini4ModelRunner(ai, {
      models: allowNeon
        ? [GUTO_V2_NEON_MODEL, GUTO_V2_HYDROGEN_MODEL, GUTO_V2_FALLBACK_MODEL]
        : [GUTO_V2_HYDROGEN_MODEL, GUTO_V2_FALLBACK_MODEL],
      thinkingLevel: ThinkingLevel.MEDIUM,
    }),
    memoryPort: getGutoMemoryPort(),
  };
}
