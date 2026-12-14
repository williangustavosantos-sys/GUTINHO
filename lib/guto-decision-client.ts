/**
 * GUTO Decision Client — wrapper around Google's `gemini-decision-1` Decisions API.
 *
 * Uses `apiVersion: 'v1beta'` and `ai.decisions.create({ model: 'gemini-decision-1', ... })`
 * to evaluate calibrated boolean (`noul`), categorical (`choice`), and rubric (`score`)
 * questions in a single batched call with 0 output tokens.
 *
 * Role in GUTO V2:
 * - Attention / domain focus & server pre-read selection
 * - 1st-person vs 3rd-person / hypothetical distinction
 * - Calibrated proactive silence gate
 * - Lightweight post-speech honesty check against official committed receipts
 *
 * NEVER generates dialogue or picks scripted replies — the generative model owns
 * all open-ended comprehension, negotiation, empathy, and natural speech.
 */


import { classifyKeyRotationReason, markGeminiApiKeyDepleted } from './gemini-server';

export const GUTO_DECISION_MODEL = 'gemini-decision-1';

export type DecisionQuestionSpec =
  | {
      id: string;
      kind: 'noul';
      question: string;
      trueLabel?: string;
      falseLabel?: string;
    }
  | {
      id: string;
      kind: 'choice';
      question: string;
      choices: Record<string, string>;
    }
  | {
      id: string;
      kind: 'score';
      question: string;
      criteria: string[];
    };

export interface DecisionChoiceOutcome {
  choice: string;
  confidence: number;
  probabilities: Record<string, number>;
}

export interface DecisionScoreOutcome {
  score: number;
  confidence: number;
  probabilities: number[];
}

export interface GutoDecisionBatchResult {
  noul: Record<string, number>;
  choice: Record<string, DecisionChoiceOutcome>;
  score: Record<string, DecisionScoreOutcome>;
  latencyMs: number;
  model: string;
}

export interface GutoDecisionClient {
  evaluate(params: {
    input: string;
    questions: DecisionQuestionSpec[];
  }): Promise<GutoDecisionBatchResult>;
}

interface RawDecisionAnswer {
  type?: string;
  confidence?: number;
  noul?: number;
  choice?: string;
  score?: number;
  probabilities?: Record<string, number>;
  legend?: Record<string, string>;
}

interface RawDecisionsResponse {
  answers?: Record<string, RawDecisionAnswer>;
  usage?: { total_tokens?: number; total_output_tokens?: number };
}

/**
 * Builds the REAL Decisions API question object (proven against the live API
 * on 2026-12-11, consolidacao V2): `questions` is an OBJECT keyed by question
 * id; each entry requires `type` and `instructions`; score and choice also
 * require `criteria` (score: ordered rubric levels; choice: option map).
 * The AI Studio integration sent an ARRAY of `{noul:{question}}` — the API
 * rejects it with HTTP 400 ("Expected an object, got array").
 */
function toApiQuestion(spec: DecisionQuestionSpec): Record<string, unknown> {
  if (spec.kind === 'noul') {
    const instructions =
      spec.trueLabel && spec.falseLabel
        ? `${spec.question} (True: ${spec.trueLabel}; False: ${spec.falseLabel})`
        : spec.question;
    return { type: 'noul', instructions };
  }
  if (spec.kind === 'choice') {
    return { type: 'choice', instructions: spec.question, criteria: spec.choices };
  }
  // Ruptura cont. P2 (2026-12-12): para perguntas `score`, o `criteria` da API
  // real e o ARRAY puro de descricoes de nivel, do menor para o maior
  // (provado contra a API viva: a forma em mapa-objeto e rejeitada com
  // HTTP 400 "Expected string, unexpected character: '{'"). O mapa-objeto
  // anterior fazia TODA avaliacao proativa V2 lancar 400 — o scheduler
  // capturava e reportava "avaliacao indisponivel", e nenhum contato
  // proativo com o app fechado jamais acontecia.
  return {
    type: 'score',
    instructions: spec.question,
    criteria: spec.criteria,
  };
}

export function createGeminiDecisionClient(
  apiKeyOrResolver: string | (() => string[]),
  options?: { timeoutMs?: number },
): GutoDecisionClient {
  const timeoutMs = options?.timeoutMs ?? 12_000;

  return {
    async evaluate({ input, questions }) {
      const started = Date.now();
      if (questions.length === 0) {
        return { noul: {}, choice: {}, score: {}, latencyMs: 0, model: GUTO_DECISION_MODEL };
      }

      const apiQuestions: Record<string, Record<string, unknown>> = {};
      for (const spec of questions) {
        apiQuestions[spec.id] = toApiQuestion(spec);
      }

      const keys =
        typeof apiKeyOrResolver === 'function'
          ? apiKeyOrResolver()
          : [apiKeyOrResolver].filter(Boolean);
      if (keys.length === 0) {
        throw new Error('Gemini Decisions API key not configured.');
      }

      let lastErr: unknown;
      let data: RawDecisionsResponse | null = null;

      for (let kIdx = 0; kIdx < keys.length; kIdx += 1) {
        const key = keys[kIdx];
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), timeoutMs);
        let resp: Response;
        try {
          resp = await fetch('https://generativelanguage.googleapis.com/v1beta/decisions', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'x-goog-api-key': key,
              'User-Agent': 'aistudio-build',
            },
            body: JSON.stringify({ model: GUTO_DECISION_MODEL, input, questions: apiQuestions }),
            signal: controller.signal,
          });
        } catch (err) {
          clearTimeout(timer);
          if (err instanceof Error && err.name === 'AbortError') {
            throw new Error(`DECISION_TIMEOUT (${timeoutMs}ms) on ${GUTO_DECISION_MODEL}`);
          }
          throw err;
        } finally {
          clearTimeout(timer);
        }

        if (!resp.ok) {
          const bodyText = await resp.text().catch(() => '');
          const httpErr = new Error(
            `Gemini Decisions API HTTP ${resp.status}: ${bodyText.slice(0, 240)}`,
          );
          lastErr = httpErr;
          const rotReason = classifyKeyRotationReason(httpErr);
          if (rotReason) {
            markGeminiApiKeyDepleted(key, rotReason);
            if (kIdx < keys.length - 1) {
              continue;
            }
          }
          throw httpErr;
        }

        data = (await resp.json()) as RawDecisionsResponse;
        break;
      }

      if (!data) {
        throw lastErr instanceof Error ? lastErr : new Error('Gemini Decisions API failed.');
      }
      const answers = data.answers ?? {};
      const noul: Record<string, number> = {};
      const choice: Record<string, DecisionChoiceOutcome> = {};
      const score: Record<string, DecisionScoreOutcome> = {};

      for (const spec of questions) {
        const ans = answers[spec.id];
        if (!ans) continue;
        if (spec.kind === 'noul' && typeof ans.noul === 'number') {
          noul[spec.id] = ans.noul;
        } else if (spec.kind === 'choice' && typeof ans.choice === 'string') {
          choice[spec.id] = {
            choice: ans.choice,
            confidence: typeof ans.confidence === 'number' ? ans.confidence : 0,
            probabilities: ans.probabilities ?? {},
          };
        } else if (spec.kind === 'score' && typeof ans.score === 'number') {
          const probs = ans.probabilities ?? {};
          const ordered = Object.keys(probs)
            .sort((a, b) => Number(a) - Number(b))
            .map((k) => probs[k]);
          score[spec.id] = {
            score: ans.score,
            confidence: typeof ans.confidence === 'number' ? ans.confidence : 0,
            probabilities: ordered,
          };
        }
      }

      return {
        noul,
        choice,
        score,
        latencyMs: Date.now() - started,
        model: GUTO_DECISION_MODEL,
      };
    },
  };
}
