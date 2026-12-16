import {
  type Content,
  type FunctionCall,
  type FunctionDeclaration,
  type GoogleGenAI,
  ThinkingLevel,
} from '@google/genai';
import {
  classifyKeyRotationReason,
  getActiveGeminiApiKey,
  getGeminiServerClient,
  getGeminiServerClientForKey,
  listRotatedHealthyGeminiApiKeys,
  markGeminiApiKeyDepleted,
} from './gemini-server';
import {
  createRotatingGeminiModelRunner,
  createRotatingGeminiStructuredRunner,
} from './guto-key-rotation';
import {
  type AgentModelRunner,
  type AgentTurnModelResponse,
  type ProviderAttemptRecord,
} from './guto-agent';
import {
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

export function isGutoBrainV2Enabled(env: NodeJS.ProcessEnv = process.env): boolean {
  // CONGELADO (Missão Beta 1, Est.1, 2026-12-16): o brain-v2 (Decisions API +
  // Mem0 + segundo portão de honestidade) está FORA do caminho do Beta 1,
  // independentemente de GUTO_BRAIN_V2. O cérebro oficial é o V1
  // (runGutoTurn + runner @google/genai grounded). Reativar exige decisão
  // nova do fundador e remoção deliberada deste kill switch.
  void env;
  return false;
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

function isTransientCapacityError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err ?? '');
  return (
    msg.includes('503') ||
    msg.includes('UNAVAILABLE') ||
    msg.includes('high demand') ||
    msg.includes('overloaded') ||
    msg.includes('ECONNRESET')
  );
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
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

export function createGemini4ModelRunner(
  ai: GoogleGenAI,
  options: {
    models: string[];
    thinkingLevel: ThinkingLevel;
    timeoutMs?: number;
    resolveApiKeys?: () => string[];
  },
): AgentModelRunner {
  const timeoutMs = options.timeoutMs ?? 75_000;

  async function runChain<T>(
    invoke: (client: GoogleGenAI, model: string, thinkingLevel: ThinkingLevel) => Promise<T>,
  ): Promise<{ result: T; modelUsed: string; providerAttempts: ProviderAttemptRecord[] }> {
    const attempts: ProviderAttemptRecord[] = [];
    let lastErr: unknown;
    // Effective thinking level for this chain: starts at the configured level and is
    // downgraded to LOW (once) if the provider rejects the configured level.
    let effectiveThinkingLevel = options.thinkingLevel;
    for (let i = 0; i < options.models.length; i += 1) {
      const model = options.models[i];
      const keys = options.resolveApiKeys ? options.resolveApiKeys() : [];
      const keyCandidates = keys.length > 0 ? keys : ['__default__'];

      for (let kIdx = 0; kIdx < keyCandidates.length; kIdx += 1) {
        const keyCandidate = keyCandidates[kIdx];
        const client =
          keyCandidate === '__default__' ? ai : getGeminiServerClientForKey(keyCandidate);
        const maxTransientAttempts = 2;
        let rotateNextKey = false;

        for (let tAttempt = 0; tAttempt < maxTransientAttempts; tAttempt += 1) {
          const started = Date.now();
          try {
            const result = await withTimeout(
              invoke(client, model, effectiveThinkingLevel),
              timeoutMs,
              model,
            );
            attempts.push({ model, ok: true, latencyMs: Date.now() - started });
            return { result, modelUsed: model, providerAttempts: attempts };
          } catch (err) {
            const message = err instanceof Error ? err.message : String(err ?? 'unknown');
            attempts.push({ model, ok: false, error: message, latencyMs: Date.now() - started });
            lastErr = err;
            if (
              effectiveThinkingLevel !== ThinkingLevel.LOW &&
              /Thinking level .* is not supported/i.test(message)
            ) {
              // Provider rejected the configured thinking level (e.g. MINIMAL on
              // gemini-4-hydrogen): downgrade to LOW and retry the SAME model/key
              // once, without consuming a transient-capacity attempt.
              effectiveThinkingLevel = ThinkingLevel.LOW;
              tAttempt -= 1;
              continue;
            }
            const rotReason =
              keyCandidate !== '__default__' ? classifyKeyRotationReason(err) : null;
            if (rotReason) {
              markGeminiApiKeyDepleted(keyCandidate, rotReason);
              rotateNextKey = true;
              break;
            }
            if (isTransientCapacityError(err) && tAttempt < maxTransientAttempts - 1) {
              await sleep(1_500);
              continue;
            }
            break;
          }
        }

        if (rotateNextKey && kIdx < keyCandidates.length - 1) {
          continue;
        }
        if (isTransientCapacityError(lastErr) && kIdx < keyCandidates.length - 1) {
          // Try next configured project key on the EXACT SAME primary model before falling back.
          continue;
        }
        break;
      }

      const hasNextModel = i < options.models.length - 1;
      if (!hasNextModel || !isRetryableOrUnavailableModelError(lastErr)) {
        throw lastErr;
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
      const { result, modelUsed, providerAttempts } = await runChain((client, model, thinkingLevel) =>
        client.models.generateContent({
          model,
          contents,
          config: {
            systemInstruction,
            tools: buildTools(declarations, allowWebSearch),
            thinkingConfig: { thinkingLevel },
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
      const { result, modelUsed, providerAttempts } = await runChain(async (client, model, thinkingLevel) => {
        const stream = await client.models.generateContentStream({
          model,
          contents,
          config: {
            systemInstruction,
            tools: buildTools(declarations, allowWebSearch),
            thinkingConfig: { thinkingLevel },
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

export interface GutoIntelligence {
  modelRunner: AgentModelRunner;
  structuredRunner: GutoStructuredRunner;
  embeddingClient: GutoEmbeddingClient;
  decisionClient: GutoDecisionClient;
  v2ExecutorRunner: AgentModelRunner;
  v2VoiceRunner: AgentModelRunner;
  v2DeepRunner: AgentModelRunner;
  memoryPort: GutoMemoryPort;
}

export function getGutoIntelligence(): GutoIntelligence | null {
  const ai = getGeminiServerClient();
  const apiKey = getActiveGeminiApiKey();
  if (!ai || !apiKey) return null;

  const allowNeon = isGeminiNeonEnabled();
  const resolveApiKeys = () => listRotatedHealthyGeminiApiKeys();

  return {
    modelRunner: createRotatingGeminiModelRunner(ai, { resolveApiKeys }),
    structuredRunner: createRotatingGeminiStructuredRunner(ai, { resolveApiKeys }),
    embeddingClient: createGeminiEmbeddingClient(ai),
    decisionClient: createGeminiDecisionClient(resolveApiKeys),
    v2ExecutorRunner: createGemini4ModelRunner(ai, {
      models: [GUTO_V2_HYDROGEN_MODEL, GUTO_V2_FALLBACK_MODEL],
      thinkingLevel: ThinkingLevel.LOW,
      timeoutMs: 75_000,
      resolveApiKeys,
    }),
    v2VoiceRunner: createGemini4ModelRunner(ai, {
      models: [GUTO_V2_HYDROGEN_MODEL, GUTO_V2_FALLBACK_MODEL],
      thinkingLevel: ThinkingLevel.LOW,
      timeoutMs: 75_000,
      resolveApiKeys,
    }),
    v2DeepRunner: createGemini4ModelRunner(ai, {
      models: allowNeon
        ? [GUTO_V2_NEON_MODEL, GUTO_V2_HYDROGEN_MODEL, GUTO_V2_FALLBACK_MODEL]
        : [GUTO_V2_HYDROGEN_MODEL, GUTO_V2_FALLBACK_MODEL],
      thinkingLevel: ThinkingLevel.LOW,
      timeoutMs: 75_000,
      resolveApiKeys,
    }),
    memoryPort: getGutoMemoryPort(),
  };
}
