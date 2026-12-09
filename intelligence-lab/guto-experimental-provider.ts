/**
 * GUTO Intelligence Lab — Adaptador Experimental Isolado (AgentModelRunner)
 * Compatível com `runGutoTurn({ ..., modelRunner })` em `GUTINHO/lib/guto-agent.ts`.
 * NÃO altera GUTINHO, Gemini de produção, motores determinísticos nem PostgreSQL.
 */

export interface ExperimentalToolDeclaration {
  name: string;
  description?: string;
  parameters?: Record<string, unknown>;
}

export interface ExperimentalFunctionCall {
  name: string;
  args: Record<string, unknown>;
}

export interface ExperimentalRunnerTurnInput {
  systemInstruction: string;
  contents: Array<{
    role: 'user' | 'model' | 'tool';
    parts: Array<{
      text?: string;
      functionCall?: ExperimentalFunctionCall;
      functionResponse?: { name: string; response: Record<string, unknown> };
    }>;
  }>;
  declarations: ExperimentalToolDeclaration[];
  allowWebSearch?: boolean;
}

export interface ExperimentalRunnerTurnOutput {
  text: string;
  functionCalls: ExperimentalFunctionCall[];
  modelUsed: string;
  usage?: {
    promptTokens: number;
    completionTokens: number;
    totalTokens: number;
  };
}

export interface OpenAICompatibleProviderConfig {
  baseUrl: string;
  model: string;
  apiKey?: string;
  temperature?: number;
  maxTokens?: number;
  enableThinking?: boolean;
  timeoutMs?: number;
}

function normalizeSchemaTypesLowercase(node: unknown): unknown {
  if (Array.isArray(node)) return node.map(normalizeSchemaTypesLowercase);
  if (node && typeof node === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
      out[k] = k === 'type' && typeof v === 'string' ? v.toLowerCase() : normalizeSchemaTypesLowercase(v);
    }
    return out;
  }
  return node;
}

export function convertGeminiDeclarationsToOpenAITools(
  declarations: readonly ExperimentalToolDeclaration[],
) {
  return declarations.map((d) => ({
    type: 'function' as const,
    function: {
      name: d.name,
      description: d.description ?? '',
      parameters: normalizeSchemaTypesLowercase(d.parameters ?? { type: 'object', properties: {} }),
    },
  }));
}

export function createExperimentalOpenAICompatibleRunner(config: OpenAICompatibleProviderConfig) {
  const endpoint = `${config.baseUrl.replace(/\/$/, '')}/chat/completions`;
  const timeoutMs = config.timeoutMs ?? 25_000;

  return {
    async generateTurn(input: ExperimentalRunnerTurnInput): Promise<ExperimentalRunnerTurnOutput> {
      const messages: Array<Record<string, unknown>> = [
        { role: 'system', content: input.systemInstruction },
      ];
      let callCounter = 0;

      for (const turn of input.contents) {
        if (turn.role === 'user') {
          const text = turn.parts.map((p) => p.text ?? '').join('\n').trim();
          if (text) messages.push({ role: 'user', content: text });
        } else if (turn.role === 'model') {
          const text = turn.parts.map((p) => p.text ?? '').join('\n').trim();
          const toolCalls = turn.parts
            .filter((p) => p.functionCall)
            .map((p) => {
              callCounter += 1;
              return {
                id: `call_${callCounter}`,
                type: 'function',
                function: {
                  name: p.functionCall!.name,
                  arguments: JSON.stringify(p.functionCall!.args ?? {}),
                },
              };
            });
          messages.push({
            role: 'assistant',
            content: text || null,
            ...(toolCalls.length > 0 ? { tool_calls: toolCalls } : {}),
          });
        } else {
          for (const p of turn.parts) {
            if (p.functionResponse) {
              messages.push({
                role: 'tool',
                tool_call_id: `call_${callCounter}`,
                name: p.functionResponse.name,
                content: JSON.stringify(p.functionResponse.response ?? {}),
              });
            }
          }
        }
      }

      const tools = convertGeminiDeclarationsToOpenAITools(input.declarations);
      const body: Record<string, unknown> = {
        model: config.model,
        messages,
        temperature: config.temperature ?? 0.6,
        max_tokens: config.maxTokens ?? 320,
        ...(tools.length > 0 ? { tools, tool_choice: 'auto' } : {}),
        ...(config.enableThinking === false ? { chat_template_kwargs: { enable_thinking: false } } : {}),
      };

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      try {
        const res = await fetch(endpoint, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(config.apiKey ? { Authorization: `Bearer ${config.apiKey}` } : {}),
          },
          body: JSON.stringify(body),
          signal: controller.signal,
        });
        if (!res.ok) {
          throw new Error(`Experimental LLM HTTP ${res.status}: ${(await res.text().catch(() => '')).slice(0, 300)}`);
        }
        const json = (await res.json()) as {
          choices?: Array<{
            message?: {
              content?: string | null;
              tool_calls?: Array<{ function?: { name?: string; arguments?: string } }>;
            };
          }>;
          usage?: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number };
        };
        const msg = json.choices?.[0]?.message;
        const functionCalls: ExperimentalFunctionCall[] = (msg?.tool_calls ?? [])
          .filter((tc) => Boolean(tc.function?.name))
          .map((tc) => {
            let args: Record<string, unknown> = {};
            try {
              args = tc.function?.arguments ? JSON.parse(tc.function.arguments) : {};
            } catch {
              args = {};
            }
            return { name: tc.function!.name!, args };
          });
        return {
          text: (msg?.content ?? '').trim(),
          functionCalls,
          modelUsed: config.model,
          usage: json.usage
            ? {
                promptTokens: json.usage.prompt_tokens ?? 0,
                completionTokens: json.usage.completion_tokens ?? 0,
                totalTokens: json.usage.total_tokens ?? 0,
              }
            : undefined,
        };
      } finally {
        clearTimeout(timer);
      }
    },
  };
}
