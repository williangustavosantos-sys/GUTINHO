/**
 * Fronteira normalizada de provedores do GUTO (Missão 06).
 *
 * Tipos próprios para geração conversacional/estruturada e embeddings,
 * separados de propósito: geração nunca troca vetores e embeddings nunca
 * geram texto. O adaptador Google continua sendo o caminho de produção;
 * um checkpoint candidato do laboratório de inteligência pluga aqui depois
 * implementando `GutoModelRunner` (ver `guto-experimental-provider.ts` no
 * lab: seus tipos `Experimental*` mapeiam 1:1 para os tipos abaixo), sem
 * tocar loop do agente, prompts ou guardas determinísticas.
 */
import type { GoogleGenAI, Content, FunctionDeclaration } from '@google/genai';
import type { AgentModelRunner, AgentTurnModelResponse } from './guto-agent';

// ─── Geração conversacional (tipos próprios) ────────────────────────────────

export interface GutoModelToolDeclaration {
  name: string;
  description?: string;
  parameters?: Record<string, unknown>;
}

export interface GutoModelToolCall {
  id?: string;
  name: string;
  args: Record<string, unknown>;
}

export interface GutoModelToolResult {
  id?: string;
  name: string;
  response: Record<string, unknown>;
}

export interface GutoModelMessage {
  role: 'user' | 'model';
  text?: string;
  toolCalls?: GutoModelToolCall[];
  toolResults?: GutoModelToolResult[];
}

export interface GutoModelTurnRequest {
  systemInstruction: string;
  messages: GutoModelMessage[];
  tools: GutoModelToolDeclaration[];
  allowWebSearch?: boolean;
}

export interface GutoModelUsage {
  promptTokens: number;
  outputTokens: number;
  thinkingTokens: number;
  totalTokens: number;
}

export interface GutoModelProviderAttempt {
  model: string;
  ok: boolean;
  error?: string;
  latencyMs: number;
}

export interface GutoModelTurnResponse {
  text?: string;
  toolCalls?: GutoModelToolCall[];
  usage?: GutoModelUsage;
  modelUsed?: string;
  providerAttempts?: GutoModelProviderAttempt[];
}

export interface GutoModelRunner {
  generateTurn(request: GutoModelTurnRequest): Promise<GutoModelTurnResponse>;
}

// ─── Erros normalizados ─────────────────────────────────────────────────────

export type GutoModelErrorKind =
  | 'quota_exhausted'
  | 'unavailable'
  | 'timeout'
  | 'validation'
  | 'provider_error'
  | 'unknown';

export class GutoModelProviderError extends Error {
  readonly kind: GutoModelErrorKind;
  readonly retryable: boolean;
  constructor(kind: GutoModelErrorKind, message: string, retryable?: boolean) {
    super(message);
    this.name = 'GutoModelProviderError';
    this.kind = kind;
    this.retryable = retryable ?? (kind === 'quota_exhausted' || kind === 'unavailable' || kind === 'timeout' || kind === 'provider_error');
  }
}

export function classifyModelProviderError(err: unknown): GutoModelProviderError {
  if (err instanceof GutoModelProviderError) return err;
  const msg = err instanceof Error ? err.message : String(err ?? '');
  if (/429|RESOURCE_EXHAUSTED|quota/i.test(msg)) return new GutoModelProviderError('quota_exhausted', msg);
  if (/MODEL_TIMEOUT|timeout|ETIMEDOUT/i.test(msg)) return new GutoModelProviderError('timeout', msg);
  if (/503|UNAVAILABLE|high demand|overloaded|ECONNRESET|ECONNREFUSED|fetch failed/i.test(msg)) {
    return new GutoModelProviderError('unavailable', msg);
  }
  if (/400|validation|invalid.*request/i.test(msg)) return new GutoModelProviderError('validation', msg, false);
  if (/HTTP 5\d\d|provider_error/i.test(msg)) return new GutoModelProviderError('provider_error', msg);
  return new GutoModelProviderError('unknown', msg || 'unknown model provider error', false);
}

// ─── Conversões mensagens/ferramentas (tipos próprios ⇄ SDK) ───────────────

type SdkPartLike = {
  text?: string;
  functionCall?: { id?: string; name?: string; args?: Record<string, unknown> };
  functionResponse?: { id?: string; name?: string; response?: Record<string, unknown> };
};

export function gutoMessagesFromContents(contents: readonly Content[]): GutoModelMessage[] {
  return contents.map((content) => {
    const message: GutoModelMessage = { role: content.role === 'model' ? 'model' : 'user' };
    const texts: string[] = [];
    const toolCalls: GutoModelToolCall[] = [];
    const toolResults: GutoModelToolResult[] = [];
    for (const part of content.parts ?? []) {
      const p = part as SdkPartLike;
      if (typeof p.text === 'string' && p.text) texts.push(p.text);
      if (p.functionCall?.name) {
        toolCalls.push({ id: p.functionCall.id, name: p.functionCall.name, args: p.functionCall.args ?? {} });
      }
      if (p.functionResponse?.name) {
        toolResults.push({
          id: p.functionResponse.id,
          name: p.functionResponse.name,
          response: p.functionResponse.response ?? {},
        });
      }
    }
    if (texts.length) message.text = texts.join('\n');
    if (toolCalls.length) message.toolCalls = toolCalls;
    if (toolResults.length) message.toolResults = toolResults;
    return message;
  });
}

export function gutoContentsFromMessages(messages: readonly GutoModelMessage[]): Content[] {
  return messages.map((message) => {
    const parts: NonNullable<Content['parts']> = [];
    if (message.text) parts.push({ text: message.text });
    for (const call of message.toolCalls ?? []) {
      parts.push({ functionCall: { id: call.id, name: call.name, args: call.args } });
    }
    for (const result of message.toolResults ?? []) {
      parts.push({ functionResponse: { id: result.id, name: result.name, response: result.response } });
    }
    return { role: message.role, parts } as Content;
  });
}

export function gutoToolsFromDeclarations(
  declarations: readonly FunctionDeclaration[],
): GutoModelToolDeclaration[] {
  return declarations.map((d) => ({
    name: d.name ?? '',
    description: d.description,
    parameters: (d.parameters ?? { type: 'object', properties: {} }) as Record<string, unknown>,
  }));
}

export function gutoDeclarationsFromTools(
  tools: readonly GutoModelToolDeclaration[],
): FunctionDeclaration[] {
  return tools.map((t) => ({
    name: t.name,
    description: t.description,
    parameters: (t.parameters ?? { type: 'object', properties: {} }) as never,
  }));
}

/**
 * Liga um runner normalizado à interface existente do loop do agente.
 * Falhas são classificadas e relançadas — nunca há fallback silencioso.
 */
export function asAgentModelRunner(runner: GutoModelRunner): AgentModelRunner {
  return {
    async generateTurn(params): Promise<AgentTurnModelResponse> {
      let res: GutoModelTurnResponse;
      try {
        res = await runner.generateTurn({
          systemInstruction: params.systemInstruction,
          messages: gutoMessagesFromContents(params.contents),
          tools: gutoToolsFromDeclarations(params.declarations),
          allowWebSearch: params.allowWebSearch,
        });
      } catch (err) {
        throw classifyModelProviderError(err);
      }
      const toolCalls = res.toolCalls ?? [];
      return {
        text: res.text,
        functionCalls: toolCalls.map((tc) => ({ id: tc.id, name: tc.name, args: tc.args })),
        modelContent:
          toolCalls.length > 0
            ? ({
                role: 'model',
                parts: [
                  ...(res.text ? [{ text: res.text }] : []),
                  ...toolCalls.map((tc) => ({ functionCall: { id: tc.id, name: tc.name, args: tc.args } })),
                ],
              } as Content)
            : undefined,
        usage: res.usage,
        modelUsed: res.modelUsed,
        providerAttempts: res.providerAttempts,
      };
    },
  };
}

// ─── Geração estruturada (JSON) — interface separada da conversacional ─────

export interface GutoStructuredGenerationRequest {
  systemInstruction?: string;
  prompt: string;
  jsonSchema?: Record<string, unknown>;
  temperature?: number;
  timeoutMs?: number;
  models?: readonly string[];
  thinkingLevel?: 'LOW' | 'MEDIUM' | 'HIGH';
}

export interface GutoStructuredAttempt {
  model: string;
  ok: boolean;
  error?: string;
  ms: number;
}

export interface GutoStructuredGenerationResult {
  value: unknown;
  text: string;
  modelUsed: string;
  attempts: GutoStructuredAttempt[];
}

export interface GutoStructuredRunner {
  generateStructured(
    request: GutoStructuredGenerationRequest,
  ): Promise<GutoStructuredGenerationResult>;
}

function withStructuredTimeout<T>(promise: Promise<T>, ms: number, model: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`MODEL_TIMEOUT (${ms}ms) on ${model}`)), ms);
    promise.then(
      (v) => { clearTimeout(timer); resolve(v); },
      (e) => { clearTimeout(timer); reject(e); },
    );
  });
}

/**
 * Adaptador Google para geração estruturada: mesma cadeia de modelos,
 * timeout e registro de tentativas hoje embutidos em cada chamador.
 * Sem modelo disponível ou com todos falhos, lança erro classificado
 * (com `attempts` anexado) — o chamador decide o fallback determinístico.
 */
export function createGeminiStructuredRunner(
  ai: GoogleGenAI,
  defaults?: { models: readonly string[]; timeoutMs?: number },
): GutoStructuredRunner {
  return {
    async generateStructured(request) {
      const models = request.models?.length ? request.models : (defaults?.models ?? []);
      if (models.length === 0) {
        throw new GutoModelProviderError('validation', 'structured generation requires at least one model', false);
      }
      const timeoutMs = request.timeoutMs ?? defaults?.timeoutMs ?? 15_000;
      const attempts: GutoStructuredAttempt[] = [];
      let lastError: unknown;
      for (const model of models) {
        const t0 = Date.now();
        try {
          const res = await withStructuredTimeout(
            ai.models.generateContent({
              model,
              contents: [{ role: 'user', parts: [{ text: request.prompt }] }],
              config: {
                systemInstruction: request.systemInstruction,
                temperature: request.temperature ?? 0,
                responseMimeType: 'application/json',
                ...(request.jsonSchema ? { responseSchema: request.jsonSchema as never } : {}),
                ...(request.thinkingLevel
                  ? { thinkingConfig: { thinkingLevel: request.thinkingLevel } as never }
                  : {}),
              },
            }),
            timeoutMs,
            model,
          );
          const text = (res.text ?? '').trim();
          if (!text) throw new Error('empty_response');
          const value = JSON.parse(text) as unknown;
          attempts.push({ model, ok: true, ms: Date.now() - t0 });
          return { value, text, modelUsed: model, attempts };
        } catch (err) {
          lastError = err;
          attempts.push({
            model,
            ok: false,
            error: err instanceof Error ? err.message.slice(0, 140) : String(err),
            ms: Date.now() - t0,
          });
        }
      }
      const classified = classifyModelProviderError(lastError);
      Object.assign(classified, { attempts });
      throw classified;
    },
  };
}

// ─── Embeddings — interface separada; dimensão dos vetores existentes ──────

export const GUTO_EMBEDDING_DIMENSIONS = 768;

export interface GutoEmbeddingClient {
  embed(texts: string[]): Promise<number[][]>;
}
