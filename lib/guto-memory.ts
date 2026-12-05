import type { GoogleGenAI } from '@google/genai';
import { normalizeText } from './guto-training-kb';
import type {
  GutoState,
  MemoryEntry,
  OperationalFact,
  OperationalFactDomain,
  OperationalFactType,
} from './guto-types';

/**
 * Operational Fact Impact Map (canonical separation from legacy facts.ts):
 * - FOOD_EXCLUSION ("não gosta de tilápia") impacts ONLY NUTRITION — NEVER fires Coach workout alerts!
 * - PHYSICAL_CONSTRAINT ("dor no ombro") impacts WORKOUT — fires biomechanical scan & Coach alert.
 * - BEHAVIORAL_PREFERENCE ("prefere treinar de manhã") impacts [] — permanent preference, NEVER expires in 1 day.
 */
export const FACT_IMPACT_MAP: Readonly<Record<OperationalFactType, readonly OperationalFactDomain[]>> = {
  GOAL: ['WORKOUT', 'NUTRITION'],
  BODY_WEIGHT: ['NUTRITION', 'PROGRESS'],
  TRAINING_FREQUENCY: ['WORKOUT', 'PROGRESS'],
  EXPERIENCE_LEVEL: ['WORKOUT'],
  FOOD_CONSTRAINT: ['NUTRITION'],
  FOOD_EXCLUSION: ['NUTRITION'],
  PHYSICAL_CONSTRAINT: ['WORKOUT'],
  LOCATION: ['SESSION', 'NUTRITION', 'PROACTIVITY'],
  BEHAVIORAL_PREFERENCE: [],
};

export const OPERATIONAL_FACT_TYPES: readonly OperationalFactType[] = [
  'GOAL',
  'BODY_WEIGHT',
  'TRAINING_FREQUENCY',
  'EXPERIENCE_LEVEL',
  'FOOD_CONSTRAINT',
  'FOOD_EXCLUSION',
  'PHYSICAL_CONSTRAINT',
  'LOCATION',
  'BEHAVIORAL_PREFERENCE',
];

/**
 * Single-value fact types automatically supersede previous active facts of the same type
 * (e.g., changing BODY_WEIGHT from 82kg to 80kg, or TRAINING_FREQUENCY from 4x to 3x).
 * Multi-value fact types (FOOD_EXCLUSION, FOOD_CONSTRAINT, PHYSICAL_CONSTRAINT, BEHAVIORAL_PREFERENCE)
 * allow multiple active entries and supersede only when matching subject/supersedesQuery.
 */
const SINGLE_VALUE_FACT_TYPES = new Set<OperationalFactType>([
  'GOAL',
  'BODY_WEIGHT',
  'TRAINING_FREQUENCY',
  'EXPERIENCE_LEVEL',
  'LOCATION',
]);

export function getFactImpactDomains(factType: OperationalFactType): readonly OperationalFactDomain[] {
  return FACT_IMPACT_MAP[factType] ?? [];
}

export function getActiveOperationalFacts(
  facts: readonly OperationalFact[] | undefined,
  asOfDate: string,
  filter?: { factType?: OperationalFactType; impactDomain?: OperationalFactDomain },
): OperationalFact[] {
  if (!Array.isArray(facts)) return [];
  return facts.filter((f) => {
    if (f.supersededAt) return false;
    if (f.validTo && f.validTo < asOfDate) return false;
    if (filter?.factType && f.factType !== filter.factType) return false;
    if (filter?.impactDomain && !getFactImpactDomains(f.factType).includes(filter.impactDomain)) {
      return false;
    }
    return true;
  });
}

export function upsertOperationalFact(params: {
  existingFacts: readonly OperationalFact[] | undefined;
  factType: OperationalFactType;
  canonicalKey: string;
  summary: string;
  value?: Record<string, unknown>;
  scope?: 'profile' | 'session';
  activeDate: string;
  validTo?: string | null;
  supersedesQuery?: string;
  resolveOnly?: boolean;
  source?: 'user_declared' | 'calibration' | 'system';
  newId: string;
  nowIso?: string;
}): {
  facts: OperationalFact[];
  created?: OperationalFact;
  supersededCount: number;
  impactDomains: readonly OperationalFactDomain[];
} {
  const nowIso = params.nowIso ?? new Date().toISOString();
  const existing = Array.isArray(params.existingFacts) ? params.existingFacts : [];
  const normKey = normalizeText(params.canonicalKey);
  const normQuery = params.supersedesQuery ? normalizeText(params.supersedesQuery) : null;
  const scope = params.scope ?? 'profile';

  let supersededCount = 0;
  const updated = existing.map((f) => {
    if (f.supersededAt) return f;

    const sameSingleType =
      SINGLE_VALUE_FACT_TYPES.has(params.factType) &&
      f.factType === params.factType &&
      f.scope === scope;

    const sameKey = f.factType === params.factType && normalizeText(f.canonicalKey) === normKey;

    const queryMatch =
      normQuery !== null &&
      normQuery.length > 0 &&
      (normalizeText(f.summary).includes(normQuery) || normalizeText(f.canonicalKey).includes(normQuery));

    if (sameSingleType || sameKey || queryMatch) {
      supersededCount += 1;
      return {
        ...f,
        supersededAt: nowIso,
        supersededBy: params.resolveOnly ? 'resolved' : params.newId,
        validTo: params.activeDate,
      };
    }
    return f;
  });

  const impactDomains = getFactImpactDomains(params.factType);

  if (params.resolveOnly) {
    return {
      facts: updated,
      supersededCount,
      impactDomains,
    };
  }

  const created: OperationalFact = {
    id: params.newId,
    factType: params.factType,
    canonicalKey: normKey || normalizeText(params.summary).slice(0, 48),
    summary: params.summary.trim(),
    value: params.value ?? {},
    scope,
    source: params.source ?? 'user_declared',
    validFrom: params.activeDate,
    validTo: scope === 'session' ? (params.validTo ?? params.activeDate) : (params.validTo ?? null),
    recordedAt: nowIso,
    supersededAt: null,
    supersededBy: null,
  };

  return {
    facts: [created, ...updated],
    created,
    supersededCount,
    impactDomains,
  };
}

// =========================================================================
// SEMANTIC RETRIEVAL (gemini-embedding-2 + COSINE SIMILARITY + LEXICAL FALLBACK)
// =========================================================================

export const GEMINI_EMBEDDING_MODEL = 'gemini-embedding-2';
const GEMINI_EMBEDDING_CANDIDATES = [
  'gemini-embedding-2',
  'gemini-embedding-2-preview',
  'gemini-embedding-001',
] as const;

let resolvedEmbeddingModel: string | null = null;
let lastEmbeddingError: string | null = null;

export function getResolvedEmbeddingModel(): string {
  return resolvedEmbeddingModel ?? GEMINI_EMBEDDING_MODEL;
}

export function getLastEmbeddingError(): string | null {
  return lastEmbeddingError;
}

const embeddingCache = new Map<string, number[]>();
const MAX_EMBEDDING_CACHE = 400;

export function cosineSimilarity(a: readonly number[], b: readonly number[]): number {
  if (a.length === 0 || a.length !== b.length) return 0;
  let dot = 0;
  let magA = 0;
  let magB = 0;
  for (let i = 0; i < a.length; i += 1) {
    dot += a[i] * b[i];
    magA += a[i] * a[i];
    magB += b[i] * b[i];
  }
  const denom = Math.sqrt(magA) * Math.sqrt(magB);
  return denom > 0 ? dot / denom : 0;
}

async function embedSingleTextWithFallback(
  ai: GoogleGenAI,
  text: string,
): Promise<number[] | null> {
  const candidates = resolvedEmbeddingModel
    ? [
        resolvedEmbeddingModel,
        ...GEMINI_EMBEDDING_CANDIDATES.filter((m) => m !== resolvedEmbeddingModel),
      ]
    : [...GEMINI_EMBEDDING_CANDIDATES];

  for (const model of candidates) {
    try {
      const response = await ai.models.embedContent({
        model,
        contents: text,
        config: { outputDimensionality: 768 },
      });
      const vec = response.embeddings?.[0]?.values;
      if (Array.isArray(vec) && vec.length === 768) {
        resolvedEmbeddingModel = model;
        lastEmbeddingError = null;
        return vec;
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      lastEmbeddingError = `${model}: ${msg.slice(0, 180)}`;
      const isModelNotFound =
        /\b404\b|not found|not supported|unrecognized|invalid model/i.test(msg);
      if (!isModelNotFound) {
        console.warn('[GUTO embedding] embedContent failed:', lastEmbeddingError);
        return null;
      }
    }
  }

  if (lastEmbeddingError) {
    console.warn('[GUTO embedding] all candidate models failed:', lastEmbeddingError);
  }
  return null;
}

/**
 * Generates and caches normalized 768-dim text embeddings via server-side Gemini embeddings
 * (`gemini-embedding-2` with automatic fallback to `gemini-embedding-2-preview` / `gemini-embedding-001`).
 * Embeds each text individually (bounded concurrency) so multimodal embedding models never merge
 * multiple texts into a single vector.
 */
export async function embedTextsWithGemini(
  ai: GoogleGenAI | null | undefined,
  texts: string[],
): Promise<Array<number[] | null>> {
  if (!ai || texts.length === 0) return texts.map(() => null);

  const results: Array<number[] | null> = new Array(texts.length).fill(null);
  const missingIndices: number[] = [];
  const missingTexts: string[] = [];

  for (let i = 0; i < texts.length; i += 1) {
    const key = texts[i].trim().slice(0, 600);
    if (!key) continue;
    const cached = embeddingCache.get(key);
    if (cached) {
      results[i] = cached;
    } else {
      missingIndices.push(i);
      missingTexts.push(key);
    }
  }

  if (missingTexts.length === 0) return results;

  // Probe the first missing text serially so resolvedEmbeddingModel is cached before parallelizing
  const firstVec = await embedSingleTextWithFallback(ai, missingTexts[0]);
  if (firstVec) {
    results[missingIndices[0]] = firstVec;
    if (embeddingCache.size >= MAX_EMBEDDING_CACHE) {
      const oldest = embeddingCache.keys().next().value;
      if (oldest) embeddingCache.delete(oldest);
    }
    embeddingCache.set(missingTexts[0], firstVec);
  } else {
    // If the first probe failed (offline / bad key), avoid hammering the API for the remaining items
    return results;
  }

  const CONCURRENCY = 4;
  for (let offset = 1; offset < missingTexts.length; offset += CONCURRENCY) {
    const slice = missingTexts.slice(offset, offset + CONCURRENCY);
    const vecs = await Promise.all(slice.map((t) => embedSingleTextWithFallback(ai, t)));
    for (let k = 0; k < vecs.length; k += 1) {
      const vec = vecs[k];
      if (!vec) continue;
      const idx = missingIndices[offset + k];
      const key = missingTexts[offset + k];
      results[idx] = vec;
      if (embeddingCache.size >= MAX_EMBEDDING_CACHE) {
        const oldest = embeddingCache.keys().next().value;
        if (oldest) embeddingCache.delete(oldest);
      }
      embeddingCache.set(key, vec);
    }
  }

  return results;
}

const LEXICAL_STOPWORDS = new Set([
  'como', 'para', 'com', 'sem', 'que', 'uma', 'uns', 'umas', 'meu', 'minha', 'meus', 'minhas',
  'seu', 'sua', 'isso', 'essa', 'esse', 'aqui', 'hoje', 'agora', 'sobre', 'esta', 'este',
  'the', 'and', 'for', 'with', 'how', 'what', 'when', 'where', 'this', 'that', 'my',
  'come', 'con', 'per', 'che', 'una', 'mio', 'mia', 'oggi',
]);

function lexicalScore(query: string, candidate: string): number {
  const qTokens = normalizeText(query)
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 3 && !LEXICAL_STOPWORDS.has(w));
  if (qTokens.length === 0) return 0;
  const candNorm = normalizeText(candidate);
  let hits = 0;
  for (const tok of qTokens) {
    if (candNorm.includes(tok)) hits += 1;
  }
  return hits / qTokens.length;
}

const LOW_SIGNAL_GREETINGS = new Set([
  'oi',
  'ola',
  'opa',
  'eai',
  'e ai',
  'fala',
  'salve',
  'bom dia',
  'boa tarde',
  'boa noite',
  'tudo bem',
  'tudo certo',
  'hi',
  'hey',
  'hello',
  'sup',
  'good morning',
  'good afternoon',
  'good evening',
  'ciao',
  'ehi',
  'buongiorno',
  'buonasera',
  'come va',
  'tutto bene',
  'ok',
  'blz',
  'beleza',
  'valeu',
  'obrigado',
  'obrigada',
  'grazie',
  'thanks',
]);

function isLowSignalQuery(query: string): boolean {
  const norm = normalizeText(query).replace(/[!?.:,;]+/g, '').trim();
  if (norm.length < 3) return true;
  if (LOW_SIGNAL_GREETINGS.has(norm)) return true;
  // Also catch simple greetings addressing GUTO directly (e.g. "oi guto", "ciao guto")
  const withoutGuto = norm.replace(/\bguto\b/g, '').trim();
  if (withoutGuto.length < 3 || LOW_SIGNAL_GREETINGS.has(withoutGuto)) return true;
  return false;
}

export interface RetrievedMemoryMatch {
  memory: MemoryEntry;
  score: number;
  retrievalMode: 'semantic_gemini' | 'lexical_fallback' | 'pinned_active';
}

/**
 * Retrieves ONLY genuinely relevant active relational memories for the user's current message.
 * - Permanent memories NEVER decay arbitrarily at 30/60/90 days — they remain eligible indefinitely.
 * - Zero-relevance queries (e.g. "Oi", "Tudo bem?") return 0 memories instead of flooding context.
 * - Memories must pass a real semantic (>= 0.50) or lexical (>= 0.25) threshold to enter the prompt.
 */
export async function retrieveRelevantMemories(params: {
  memories: readonly MemoryEntry[];
  activeDate: string;
  queryText: string;
  ai?: GoogleGenAI | null;
  limit?: number;
}): Promise<{
  matches: RetrievedMemoryMatch[];
  mode: 'semantic_gemini' | 'lexical_fallback';
}> {
  const limit = params.limit ?? 8;
  const eligible = params.memories.filter((m) => {
    if (m.status === 'resolved' || m.status === 'superseded' || m.status === 'expired') {
      return false;
    }
    // Permanent memories NEVER expire arbitrarily
    if (m.scope === 'permanent') return true;
    // Temporary memories stay valid until natural expiration or while needing follow-up
    if (m.expiresAt && m.expiresAt < params.activeDate) return false;
    return true;
  });

  if (eligible.length === 0) {
    return { matches: [], mode: 'lexical_fallback' };
  }

  const query = params.queryText.trim();
  if (isLowSignalQuery(query)) {
    return { matches: [], mode: 'lexical_fallback' };
  }

  let usedSemantic = false;
  const lexicalScores = eligible.map((m) => lexicalScore(query, `${m.category} ${m.content}`));
  let semanticScores: number[] = eligible.map(() => 0);

  if (params.ai && query.length >= 3) {
    const vectors = await embedTextsWithGemini(params.ai, [
      query,
      ...eligible.map((m) => `[${m.category}] ${m.content}`),
    ]);
    const queryVec = vectors[0];
    if (queryVec) {
      usedSemantic = true;
      semanticScores = eligible.map((_m, idx) => {
        const memVec = vectors[idx + 1];
        return memVec ? cosineSimilarity(queryVec, memVec) : 0;
      });
    }
  }

  const MIN_SEMANTIC = 0.5;
  const MIN_LEXICAL = 0.25;

  const scored: RetrievedMemoryMatch[] = [];
  for (let idx = 0; idx < eligible.length; idx += 1) {
    const memory = eligible[idx];
    const sem = semanticScores[idx] ?? 0;
    const lex = lexicalScores[idx] ?? 0;

    const passesRelevance = usedSemantic
      ? sem >= MIN_SEMANTIC || lex >= MIN_LEXICAL
      : lex >= MIN_LEXICAL;

    if (!passesRelevance) continue;

    const baseRelevance = usedSemantic ? Math.max(sem, lex * 0.85) : lex;
    const pinnedBoost = memory.pinned ? 0.08 : 0;
    const followUpBoost =
      memory.status === 'needs_followup' ||
      (memory.followUpAfter && memory.followUpAfter <= params.activeDate)
        ? 0.1
        : 0;

    scored.push({
      memory,
      score: Number((baseRelevance + pinnedBoost + followUpBoost).toFixed(4)),
      retrievalMode:
        usedSemantic && sem >= MIN_SEMANTIC
          ? 'semantic_gemini'
          : memory.pinned
            ? 'pinned_active'
            : 'lexical_fallback',
    });
  }

  scored.sort((a, b) => b.score - a.score);
  return {
    matches: scored.slice(0, limit),
    mode: usedSemantic ? 'semantic_gemini' : 'lexical_fallback',
  };
}

// =========================================================================
// PRE-ASSEMBLED CONTEXT DOSSIER (DELIVERED READY TO THE LLM)
// =========================================================================

export interface ReadyContextDossier {
  operationalFacts: {
    workoutConstraints: string[];
    nutritionConstraintsAndExclusions: string[];
    preferencesAndRoutine: string[];
    profileFacts: string[];
  };
  relevantMemories: Array<{
    id: string;
    category: string;
    scope: string;
    status: string;
    content: string;
    retrievalMode: string;
  }>;
  unresolvedSituations: Array<{
    id: string;
    category: string;
    content: string;
    followUpAfter?: string;
  }>;
  retrievalMode: 'semantic_gemini' | 'lexical_fallback';
}

export async function buildReadyContextDossier(params: {
  state: GutoState;
  userMessage: string;
  ai?: GoogleGenAI | null;
}): Promise<ReadyContextDossier> {
  const activeFacts = getActiveOperationalFacts(params.state.operationalFacts, params.state.activeDate);

  const workoutConstraints = activeFacts
    .filter((f) => f.factType === 'PHYSICAL_CONSTRAINT')
    .map((f) => f.summary);

  const nutritionConstraintsAndExclusions = activeFacts
    .filter((f) => f.factType === 'FOOD_CONSTRAINT' || f.factType === 'FOOD_EXCLUSION')
    .map((f) => `${f.factType === 'FOOD_EXCLUSION' ? 'Não gosta/evita' : 'Restrição'}: ${f.summary}`);

  const preferencesAndRoutine = activeFacts
    .filter((f) => f.factType === 'BEHAVIORAL_PREFERENCE' || f.factType === 'LOCATION')
    .map((f) => f.summary);

  const profileFacts = activeFacts
    .filter(
      (f) =>
        f.factType === 'GOAL' ||
        f.factType === 'BODY_WEIGHT' ||
        f.factType === 'TRAINING_FREQUENCY' ||
        f.factType === 'EXPERIENCE_LEVEL',
    )
    .map((f) => `${f.factType}: ${f.summary}`);

  const retrieved = await retrieveRelevantMemories({
    memories: params.state.memories,
    activeDate: params.state.activeDate,
    queryText: params.userMessage,
    ai: params.ai,
    limit: 8,
  });

  const unresolvedSituations = params.state.memories
    .filter(
      (m) =>
        m.status === 'needs_followup' ||
        (m.status === 'active' && m.followUpAfter && m.followUpAfter <= params.state.activeDate),
    )
    .map((m) => ({
      id: m.id,
      category: m.category,
      content: m.content,
      followUpAfter: m.followUpAfter,
    }));

  return {
    operationalFacts: {
      workoutConstraints,
      nutritionConstraintsAndExclusions,
      preferencesAndRoutine,
      profileFacts,
    },
    relevantMemories: retrieved.matches.map((m) => ({
      id: m.memory.id,
      category: m.memory.category,
      scope: m.memory.scope,
      status: m.memory.status,
      content: m.memory.content,
      retrievalMode: m.retrievalMode,
    })),
    unresolvedSituations,
    retrievalMode: retrieved.mode,
  };
}
