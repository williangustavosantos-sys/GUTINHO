import type { GoogleGenAI } from '@google/genai';
import type { GutoEmbeddingClient } from './guto-model-provider';
import { normalizeText } from './guto-training-kb';
import type {
  FoodAllergenCategory,
  FoodRestrictionClassification,
  FoodRestrictionItem,
  FoodRestrictionStatus,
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
  supersedesFactId?: string;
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

    const explicitMatch = f.factType === params.factType && f.id === params.supersedesFactId;
    if (sameSingleType || sameKey || queryMatch || explicitMatch) {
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

/**
 * Adaptador Google para a interface separada de embeddings. Preserva
 * modelos, fallback, cache e as 768 dimensões dos vetores existentes —
 * nenhum vetor é reindexado ou convertido por esta fronteira.
 */
export function createGeminiEmbeddingClient(
  ai: GoogleGenAI | null | undefined,
): GutoEmbeddingClient {
  return {
    async embed(texts: string[]): Promise<number[][]> {
      const vectors = await embedTextsWithGemini(ai, texts);
      return vectors.map((v) => v ?? []);
    },
  };
}

export async function embedTextsWithClient(
  client: GutoEmbeddingClient | null | undefined,
  texts: string[],
): Promise<Array<number[] | null>> {
  if (!client || texts.length === 0) return texts.map(() => null);
  const vectors = await client.embed(texts);
  return texts.map((_, i) => (vectors[i]?.length ? vectors[i] : null));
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
  embeddingClient?: GutoEmbeddingClient | null;
  limit?: number;
}): Promise<{
  matches: RetrievedMemoryMatch[];
  mode: 'semantic_gemini' | 'lexical_fallback';
}> {
  const effectiveEmbeddingClient =
    params.embeddingClient ?? (params.ai ? createGeminiEmbeddingClient(params.ai) : null);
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

  // Eficiência de IA: não acionar embeddings remotos para coleções pequenas (<= 6 memórias)
  // onde fatos estruturados já vêm por endereço no dossiê e busca lexical é imediata ($0).
  const shouldUseRemoteEmbeddings = Boolean(effectiveEmbeddingClient && query.length >= 3 && eligible.length > 6);
  if (shouldUseRemoteEmbeddings && effectiveEmbeddingClient) {
    const vectors = await embedTextsWithClient(effectiveEmbeddingClient, [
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
    pendingFoodClarifications?: Array<{
      id: string;
      rawText: string;
      classification: string;
      contradictionNote?: string;
      protectiveSafetyHold?: boolean;
      clinicalUncertainty?: FoodRestrictionItem['clinicalUncertainty'];
      reportedSymptomNote?: string;
    }>;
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
  embeddingClient?: GutoEmbeddingClient | null;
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
    embeddingClient: params.embeddingClient,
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

  const structuredRestrictions = Array.isArray(params.state.foodRestrictions)
    ? params.state.foodRestrictions
    : [];
  const confirmedStructured = getConfirmedFoodRestrictions(structuredRestrictions);
  const pendingClarifications = getPendingFoodClarifications(structuredRestrictions);

  const mergedNutritionConstraints = Array.from(
    new Set([
      ...nutritionConstraintsAndExclusions,
      ...confirmedStructured.map((r) => {
        const meta: string[] = [];
        if (r.protectiveSafetyHold) meta.push('proteção preventiva ativa');
        if (r.clinicalUncertainty === 'reported_severe_reaction_unconfirmed') {
          meta.push('reação grave autorrelatada, sem confirmação clínica');
        }
        const suffix = meta.length > 0 ? ` [${meta.join(' · ')}]` : '';
        return `[${r.classification.toUpperCase()}] ${r.normalizedTarget} (${r.rawText})${suffix}`;
      }),
      ...pendingClarifications
        .filter((r) => r.protectiveSafetyHold)
        .map(
          (r) =>
            `[PROTEÇÃO PROVISÓRIA · PENDENTE DE ESCLARECIMENTO] ${r.normalizedTarget} (${r.reportedSymptomNote ?? r.rawText})`,
        ),
    ]),
  );

  return {
    operationalFacts: {
      workoutConstraints,
      nutritionConstraintsAndExclusions: mergedNutritionConstraints,
      pendingFoodClarifications: pendingClarifications.map((r) => ({
        id: r.id,
        rawText: r.rawText,
        classification: r.classification,
        contradictionNote: r.contradictionNote,
        protectiveSafetyHold: r.protectiveSafetyHold,
        clinicalUncertainty: r.clinicalUncertainty,
        reportedSymptomNote: r.reportedSymptomNote,
      })),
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

// =========================================================================
// STRUCTURED FOOD RESTRICTIONS ("NÃO COMO" SINGLE INPUT -> INDIVIDUAL TRUTH)
// Zero top-k truncation: ALL confirmed restrictions govern every nutrition path.
// Unknown/ambiguous terms (e.g. "plango") stay pending_clarification — NEVER guessed.
// Explicitly distinguishes `milk_protein` (leite/dairy/casein/whey) vs `lactose`!
// =========================================================================

export interface SemanticFoodDeclaration {
  rawSpan: string;
  canonicalTarget: string;
  allergenCategory: FoodAllergenCategory;
  polarity: 'restrict' | 'negated_restriction' | 'eats_normally' | 'ambiguous' | 'informational_question';
  classification: FoodRestrictionClassification;
  temporality?: 'permanent' | 'temporary';
  needsClarification?: boolean;
  clarificationReason?: string;
  clinicalUncertainty?: FoodRestrictionItem['clinicalUncertainty'];
  protectiveSafetyHold?: boolean;
  reportedSymptomNote?: string;
  divergenceNote?: string;
}

export const KNOWN_FOOD_TARGETS: ReadonlyArray<{
  canonical: string;
  aliases: readonly string[];
  group?: string;
  allergenCategory: FoodAllergenCategory;
}> = [
  // STRICT SEPARATION: lactose (sugar intolerance) vs milk_protein (dairy/leite/whey/casein allergy or avoidance)
  {
    canonical: 'lactose',
    aliases: ['lactose', 'lattosio', 'sem lactose', 'senza lattosio', 'lactose free', 'lactose-free'],
    group: 'dairy_lactose',
    allergenCategory: 'lactose',
  },
  {
    canonical: 'milk_protein',
    aliases: [
      'milk_protein',
      'milk protein',
      'proteina do leite',
      'proteinas do leite',
      'proteine del latte',
      'caseina',
      'casein',
      'whey',
      'leite',
      'latte',
      'milk',
      'laticinio',
      'laticinios',
      'dairy',
      'derivados do leite',
      'latticini',
      'queijo',
      'queijos',
      'formaggio',
      'cheese',
      'manteiga',
      'burro',
      'butter',
      'iogurte',
      'yogurt',
      'requeijao',
      'creme de leite',
    ],
    group: 'dairy',
    allergenCategory: 'milk_protein',
  },
  { canonical: 'gluten', aliases: ['gluten', 'trigo', 'farinha de trigo', 'cevada', 'centeio', 'celiaco', 'celiaca', 'celiac', 'glutine', 'wheat'], group: 'gluten', allergenCategory: 'gluten' },
  { canonical: 'ovo', aliases: ['ovo', 'ovos', 'uova', 'uovo', 'egg', 'eggs', 'clara', 'gema'], group: 'animal_egg', allergenCategory: 'egg' },
  { canonical: 'soja', aliases: ['soja', 'tofu', 'soia', 'soy', 'edamame', 'shoyu'], group: 'soy', allergenCategory: 'soy' },
  { canonical: 'amendoim', aliases: ['amendoim', 'arachidi', 'arachide', 'peanut', 'peanuts', 'pasta de amendoim', 'peanut butter'], group: 'peanut', allergenCategory: 'peanut' },
  // Distinct tree nuts — each keeps its own canonical so declaring both "castanha" and "nozes" never drops one,
  // while all carry allergenCategory: 'tree_nut' and group: 'nuts'.
  { canonical: 'oleaginosas', aliases: ['oleaginosas', 'oleaginosa', 'tree nuts', 'tree nut', 'nuts', 'frutta secca'], group: 'nuts', allergenCategory: 'tree_nut' },
  { canonical: 'castanha', aliases: ['castanha', 'castanhas', 'castanha de caju', 'castanha do para', 'caju', 'cashew', 'cashews', 'brazil nut'], group: 'nuts', allergenCategory: 'tree_nut' },
  { canonical: 'nozes', aliases: ['nozes', 'noz', 'noci', 'walnut', 'walnuts'], group: 'nuts', allergenCategory: 'tree_nut' },
  { canonical: 'amendoa', aliases: ['amendoa', 'amendoas', 'mandorle', 'mandorla', 'almond', 'almonds'], group: 'nuts', allergenCategory: 'tree_nut' },
  { canonical: 'avela', aliases: ['avela', 'avelas', 'nocciole', 'hazelnut', 'hazelnuts'], group: 'nuts', allergenCategory: 'tree_nut' },
  { canonical: 'pistache', aliases: ['pistache', 'pistacchi', 'pistachio', 'pistachios'], group: 'nuts', allergenCategory: 'tree_nut' },
  { canonical: 'macadamia', aliases: ['macadamia'], group: 'nuts', allergenCategory: 'tree_nut' },
  // Distinct shellfish — each keeps its own canonical while carrying allergenCategory: 'shellfish'.
  { canonical: 'frutos do mar', aliases: ['frutos do mar', 'shellfish', 'seafood', 'crostacei', 'frutti di mare'], group: 'seafood', allergenCategory: 'shellfish' },
  { canonical: 'camarao', aliases: ['camarao', 'camaroes', 'shrimp', 'prawns', 'gamberi', 'gamberetti'], group: 'seafood', allergenCategory: 'shellfish' },
  { canonical: 'lagosta', aliases: ['lagosta', 'lobster', 'aragosta'], group: 'seafood', allergenCategory: 'shellfish' },
  { canonical: 'lula', aliases: ['lula', 'squid', 'calamari'], group: 'seafood', allergenCategory: 'shellfish' },
  { canonical: 'polvo', aliases: ['polvo', 'octopus', 'polpo'], group: 'seafood', allergenCategory: 'shellfish' },
  { canonical: 'marisco', aliases: ['marisco', 'mariscos', 'mexilhao', 'mussels', 'cozze'], group: 'seafood', allergenCategory: 'shellfish' },
  { canonical: 'ostra', aliases: ['ostra', 'ostras', 'oyster', 'oysters', 'ostriche'], group: 'seafood', allergenCategory: 'shellfish' },
  { canonical: 'caranguejo', aliases: ['caranguejo', 'siri', 'crab', 'granchio'], group: 'seafood', allergenCategory: 'shellfish' },
  { canonical: 'peixe', aliases: ['peixe', 'peixes', 'pesce', 'fish', 'bacalhau', 'sardinha', 'merluza', 'pescada'], group: 'fish', allergenCategory: 'fish' },
  { canonical: 'tilapia', aliases: ['tilapia'], group: 'fish', allergenCategory: 'fish' },
  { canonical: 'salmao', aliases: ['salmao', 'salmone', 'salmon'], group: 'fish', allergenCategory: 'fish' },
  { canonical: 'atum', aliases: ['atum', 'tonno', 'tuna'], group: 'fish', allergenCategory: 'fish' },
  { canonical: 'frango', aliases: ['frango', 'peito de frango', 'pollo', 'chicken', 'ave', 'aves', 'peru', 'tacchino', 'turkey'], group: 'meat', allergenCategory: 'poultry' },
  { canonical: 'carne vermelha', aliases: ['carne vermelha', 'carne bovina', 'boi', 'bovina', 'patinho', 'bife', 'manzo', 'beef', 'red meat', 'carne', 'bresaola', 'cordeiro'], group: 'meat', allergenCategory: 'red_meat' },
  { canonical: 'porco', aliases: ['porco', 'suino', 'carne de porco', 'bacon', 'presunto', 'linguica', 'maiale', 'pork', 'prosciutto', 'ham'], group: 'meat', allergenCategory: 'pork' },
  { canonical: 'feijao', aliases: ['feijao', 'feijoes', 'fagioli', 'beans', 'feijao preto', 'feijao carioca'], group: 'legume', allergenCategory: 'specific_food' },
  { canonical: 'lentilha', aliases: ['lentilha', 'lentilhas', 'lenticchie', 'lentils'], group: 'legume', allergenCategory: 'specific_food' },
  { canonical: 'grao de bico', aliases: ['grao de bico', 'grao-de-bico', 'ceci', 'chickpeas', 'homus', 'hummus'], group: 'legume', allergenCategory: 'specific_food' },
  { canonical: 'ervilha', aliases: ['ervilha', 'ervilhas', 'piselli', 'peas'], group: 'legume', allergenCategory: 'specific_food' },
  { canonical: 'arroz', aliases: ['arroz', 'arroz branco', 'arroz integral', 'riso', 'rice'], group: 'grain', allergenCategory: 'specific_food' },
  { canonical: 'aveia', aliases: ['aveia', 'avena', 'oats', 'oatmeal'], group: 'grain', allergenCategory: 'specific_food' },
  { canonical: 'pao', aliases: ['pao', 'pao integral', 'pane', 'bread'], group: 'grain', allergenCategory: 'specific_food' },
  { canonical: 'macarrao', aliases: ['macarrao', 'massa', 'pasta', 'espaguete'], group: 'grain', allergenCategory: 'specific_food' },
  { canonical: 'batata', aliases: ['batata', 'batata inglesa', 'patate', 'potato', 'potatoes'], group: 'tuber', allergenCategory: 'specific_food' },
  { canonical: 'batata-doce', aliases: ['batata doce', 'batata-doce', 'patata dolce', 'sweet potato'], group: 'tuber', allergenCategory: 'specific_food' },
  { canonical: 'mandioca', aliases: ['mandioca', 'aipim', 'macaxeira', 'tapioca', 'cassava'], group: 'tuber', allergenCategory: 'specific_food' },
  { canonical: 'brocolis', aliases: ['brocolis', 'broccoli'], group: 'veg', allergenCategory: 'specific_food' },
  { canonical: 'couve-flor', aliases: ['couve flor', 'couve-flor', 'cauliflower', 'cavolfiore'], group: 'veg', allergenCategory: 'specific_food' },
  { canonical: 'espinafre', aliases: ['espinafre', 'spinaci', 'spinach'], group: 'veg', allergenCategory: 'specific_food' },
  { canonical: 'tomate', aliases: ['tomate', 'tomates', 'pomodoro', 'pomodori', 'tomato', 'tomatoes'], group: 'veg', allergenCategory: 'specific_food' },
  { canonical: 'cebola', aliases: ['cebola', 'cebolas', 'cipolla', 'cipolle', 'onion', 'onions'], group: 'veg', allergenCategory: 'specific_food' },
  { canonical: 'alho', aliases: ['alho', 'aglio', 'garlic'], group: 'veg', allergenCategory: 'specific_food' },
  { canonical: 'pimentao', aliases: ['pimentao', 'peperone', 'bell pepper'], group: 'veg', allergenCategory: 'specific_food' },
  { canonical: 'berinjela', aliases: ['berinjela', 'melanzana', 'eggplant'], group: 'veg', allergenCategory: 'specific_food' },
  { canonical: 'abobrinha', aliases: ['abobrinha', 'zucchine', 'zucchini'], group: 'veg', allergenCategory: 'specific_food' },
  { canonical: 'cenoura', aliases: ['cenoura', 'carota', 'carrot'], group: 'veg', allergenCategory: 'specific_food' },
  { canonical: 'beterraba', aliases: ['beterraba', 'barbabietola', 'beet'], group: 'veg', allergenCategory: 'specific_food' },
  { canonical: 'pepino', aliases: ['pepino', 'cetriolo', 'cucumber'], group: 'veg', allergenCategory: 'specific_food' },
  { canonical: 'cogumelo', aliases: ['cogumelo', 'cogumelos', 'champignon', 'funghi', 'mushroom', 'mushrooms'], group: 'veg', allergenCategory: 'specific_food' },
  { canonical: 'coentro', aliases: ['coentro', 'coriandolo', 'cilantro'], group: 'herb', allergenCategory: 'specific_food' },
  { canonical: 'pimenta', aliases: ['pimenta', 'peperoncino', 'pepper', 'spicy', 'apimentado'], group: 'herb', allergenCategory: 'specific_food' },
  { canonical: 'banana', aliases: ['banana', 'bananas'], group: 'fruit', allergenCategory: 'specific_food' },
  { canonical: 'maca', aliases: ['maca', 'macas', 'mela', 'apple', 'apples'], group: 'fruit', allergenCategory: 'specific_food' },
  { canonical: 'abacate', aliases: ['abacate', 'avocado'], group: 'fruit', allergenCategory: 'specific_food' },
  { canonical: 'mamao', aliases: ['mamao', 'papaya'], group: 'fruit', allergenCategory: 'specific_food' },
  { canonical: 'morango', aliases: ['morango', 'morangos', 'fragole', 'strawberry', 'strawberries'], group: 'fruit', allergenCategory: 'specific_food' },
  { canonical: 'abacaxi', aliases: ['abacaxi', 'ananas', 'pineapple'], group: 'fruit', allergenCategory: 'specific_food' },
  { canonical: 'laranja', aliases: ['laranja', 'laranjas', 'arancia', 'orange', 'oranges'], group: 'fruit', allergenCategory: 'specific_food' },
  { canonical: 'melancia', aliases: ['melancia', 'anguria', 'watermelon'], group: 'fruit', allergenCategory: 'specific_food' },
  { canonical: 'uva', aliases: ['uva', 'uvas', 'grapes', 'grape'], group: 'fruit', allergenCategory: 'specific_food' },
  { canonical: 'kiwi', aliases: ['kiwi'], group: 'fruit', allergenCategory: 'specific_food' },
  { canonical: 'manga', aliases: ['manga', 'mango'], group: 'fruit', allergenCategory: 'specific_food' },
  { canonical: 'mel', aliases: ['mel', 'miele', 'honey'], group: 'sweetener', allergenCategory: 'specific_food' },
  { canonical: 'acucar', aliases: ['acucar', 'zucchero', 'sugar', 'doces'], group: 'sweetener', allergenCategory: 'specific_food' },
  { canonical: 'cafeina', aliases: ['cafe', 'cafeina', 'caffe', 'coffee', 'caffeine'], group: 'beverage', allergenCategory: 'specific_food' },
  { canonical: 'alcool', aliases: ['alcool', 'alcol', 'alcohol', 'vinho', 'cerveja'], group: 'beverage', allergenCategory: 'specific_food' },
  { canonical: 'azeite', aliases: ['azeite', 'azeite de oliva', 'olio', 'olive oil', 'azeitona', 'azeitonas'], group: 'fat', allergenCategory: 'specific_food' },
  { canonical: 'gergelim', aliases: ['gergelim', 'sesamo', 'sesame'], group: 'seed', allergenCategory: 'specific_food' },
  { canonical: 'mostarda', aliases: ['mostarda', 'senape', 'mustard'], group: 'condiment', allergenCategory: 'specific_food' },
  { canonical: 'milho', aliases: ['milho', 'mais', 'corn'], group: 'grain', allergenCategory: 'specific_food' },
  { canonical: 'quiabo', aliases: ['quiabo', 'okra'], group: 'veg', allergenCategory: 'specific_food' },
  { canonical: 'jilo', aliases: ['jilo', 'scarlet eggplant'], group: 'veg', allergenCategory: 'specific_food' },
  { canonical: 'chuchu', aliases: ['chuchu', 'chayote'], group: 'veg', allergenCategory: 'specific_food' },
  { canonical: 'abobora', aliases: ['abobora', 'moranga', 'zucca', 'pumpkin', 'squash'], group: 'veg', allergenCategory: 'specific_food' },
  { canonical: 'repolho', aliases: ['repolho', 'cavolo', 'cabbage'], group: 'veg', allergenCategory: 'specific_food' },
  { canonical: 'couve', aliases: ['couve', 'couve manteiga', 'kale'], group: 'veg', allergenCategory: 'specific_food' },
  { canonical: 'alface', aliases: ['alface', 'lattuga', 'lettuce'], group: 'veg', allergenCategory: 'specific_food' },
  { canonical: 'rucula', aliases: ['rucula', 'arugula', 'rucola'], group: 'veg', allergenCategory: 'specific_food' },
  { canonical: 'agriao', aliases: ['agriao', 'watercress'], group: 'veg', allergenCategory: 'specific_food' },
  { canonical: 'vagem', aliases: ['vagem', 'fagiolini', 'green beans'], group: 'veg', allergenCategory: 'specific_food' },
  { canonical: 'palmito', aliases: ['palmito', 'hearts of palm'], group: 'veg', allergenCategory: 'specific_food' },
  { canonical: 'aspargo', aliases: ['aspargo', 'aspargos', 'asparagus', 'asparagi'], group: 'veg', allergenCategory: 'specific_food' },
  { canonical: 'alcachofra', aliases: ['alcachofra', 'artichoke', 'carciofi'], group: 'veg', allergenCategory: 'specific_food' },
  { canonical: 'rabanete', aliases: ['rabanete', 'radish', 'ravanelli'], group: 'veg', allergenCategory: 'specific_food' },
  { canonical: 'inhame', aliases: ['inhame', 'cara', 'yam'], group: 'tuber', allergenCategory: 'specific_food' },
  { canonical: 'figo', aliases: ['figo', 'figos', 'fichi', 'fig', 'figs'], group: 'fruit', allergenCategory: 'specific_food' },
  { canonical: 'pera', aliases: ['pera', 'peras', 'pear', 'pears'], group: 'fruit', allergenCategory: 'specific_food' },
  { canonical: 'coco', aliases: ['coco', 'coconut', 'cocco'], group: 'fruit', allergenCategory: 'specific_food' },
  { canonical: 'pessego', aliases: ['pessego', 'pessegos', 'peach', 'peaches', 'pesca'], group: 'fruit', allergenCategory: 'specific_food' },
  { canonical: 'ameixa', aliases: ['ameixa', 'ameixas', 'plum', 'plums', 'prugna'], group: 'fruit', allergenCategory: 'specific_food' },
  { canonical: 'goiaba', aliases: ['goiaba', 'guava'], group: 'fruit', allergenCategory: 'specific_food' },
  { canonical: 'maracuja', aliases: ['maracuja', 'passion fruit'], group: 'fruit', allergenCategory: 'specific_food' },
  { canonical: 'caqui', aliases: ['caqui', 'persimmon', 'cachi'], group: 'fruit', allergenCategory: 'specific_food' },
  { canonical: 'limao', aliases: ['limao', 'limoes', 'lemon', 'lime', 'limone'], group: 'fruit', allergenCategory: 'specific_food' },
  { canonical: 'tangerina', aliases: ['tangerina', 'mexerica', 'tangerine', 'mandarino'], group: 'fruit', allergenCategory: 'specific_food' },
  { canonical: 'melao', aliases: ['melao', 'melon', 'melone'], group: 'fruit', allergenCategory: 'specific_food' },
  { canonical: 'cereja', aliases: ['cereja', 'cerejas', 'cherry', 'cherries', 'ciliegia'], group: 'fruit', allergenCategory: 'specific_food' },
  { canonical: 'amora', aliases: ['amora', 'amoras', 'blackberry', 'blackberries', 'mora'], group: 'fruit', allergenCategory: 'specific_food' },
  { canonical: 'mirtilo', aliases: ['mirtilo', 'mirtilos', 'blueberry', 'blueberries', 'mirtilli'], group: 'fruit', allergenCategory: 'specific_food' },
  { canonical: 'framboesa', aliases: ['framboesa', 'framboesas', 'raspberry', 'raspberries', 'lampone'], group: 'fruit', allergenCategory: 'specific_food' },
  { canonical: 'chocolate', aliases: ['chocolate', 'cacau', 'cioccolato', 'cocoa'], group: 'sweetener', allergenCategory: 'specific_food' },
  { canonical: 'chia', aliases: ['chia'], group: 'seed', allergenCategory: 'specific_food' },
  { canonical: 'linhaca', aliases: ['linhaca', 'flaxseed', 'semi di lino'], group: 'seed', allergenCategory: 'specific_food' },
  { canonical: 'quinoa', aliases: ['quinoa'], group: 'seed', allergenCategory: 'specific_food' },
  { canonical: 'sementes', aliases: ['semente de girassol', 'semente de abobora', 'sementes', 'seeds'], group: 'seed', allergenCategory: 'specific_food' },
  { canonical: 'salsa', aliases: ['salsa', 'salsinha', 'cebolinha', 'cheiro verde', 'parsley'], group: 'herb', allergenCategory: 'specific_food' },
  { canonical: 'manjericao', aliases: ['manjericao', 'basil', 'basilico'], group: 'herb', allergenCategory: 'specific_food' },
  { canonical: 'hortela', aliases: ['hortela', 'mint', 'menta'], group: 'herb', allergenCategory: 'specific_food' },
  { canonical: 'gengibre', aliases: ['gengibre', 'ginger', 'zenzero'], group: 'herb', allergenCategory: 'specific_food' },
  { canonical: 'canela', aliases: ['canela', 'cinnamon', 'cannella'], group: 'herb', allergenCategory: 'specific_food' },
  { canonical: 'figado', aliases: ['figado', 'miudos', 'visceras', 'fegato', 'liver'], group: 'meat', allergenCategory: 'meat' },
  { canonical: 'vegano', aliases: ['vegano', 'vegana', 'vegan', '100% vegetal', 'plant based', 'plant-based'], group: 'ethical_vegan', allergenCategory: 'ethical' },
  { canonical: 'vegetariano', aliases: ['vegetariano', 'vegetariana', 'vegetarian', 'sem carne', 'nao como carne'], group: 'ethical_vegetarian', allergenCategory: 'ethical' },
  { canonical: 'pescetariano', aliases: ['pescetariano', 'pescetariana', 'pescatarian'], group: 'ethical_pescatarian', allergenCategory: 'ethical' },
  { canonical: 'halal', aliases: ['halal'], group: 'ethical_halal', allergenCategory: 'ethical' },
  { canonical: 'kosher', aliases: ['kosher'], group: 'ethical_kosher', allergenCategory: 'ethical' },
];

export function normalizeFoodTokenText(text: string): string {
  return normalizeText(text).replace(/[’‘`´]/g, "'");
}

export const ALLERGY_CUE_RE = /\b(alergias?|alergicos?|alergicas?|anafilax|anafilat|allergi[ae]|allergici|allergiche|allergico|allergica|allergies|allergy|allergic|anaphyla)\b/i;

// Severe physical/anaphylactic reaction cues (PT-BR, IT-IT, EN-US):
// MUST ALWAYS fail closed to classification='allergy' with protectiveSafetyHold, NEVER 'preference'!
export const SEVERE_REACTION_CUE_RE =
  /\b(?:fecha(?:r|ndo|u)?\s+(?:a\s+|minha\s+)?garganta|garganta\s+(?:fecha|fechando|fechou|incha|inchando|inchou|tranca|aperta|apertada|coca|arranha)|coceira\s+(?:na|da)\s+(?:garganta|boca|lingua)|formigamento\s+(?:na|nos|da|dos)\s+(?:boca|labios?|lingua|garganta)|falta\s+de\s+ar|fic(?:o|a|ei)\s+sem\s+ar|sem\s+ar|sem\s+folego|perco\s+o\s+folego|folego\s+curto|ar\s+curto|aperto\s+no\s+peito|respiracao\s+(?:curta|pesada|dificil)|dispneia|nao\s+consigo\s+respirar|dificuldade\s+(?:para|pra|de)\s+(?:respirar|engolir)|chiado\s+no\s+peito|sufoc\w*|edema(?:\s+de\s+glote)?|glote|incha(?:co|r|ndo|m|ou|ram)?(?:\s+(?:a\s+|os\s+|o\s+|minha\s+|meus\s+|toda\s+a\s+)?(?:garganta|labios?|boca|rosto|cara|lingua|olhos?|palpebras?))?|(?:labios?|boca|rosto|lingua|garganta|olhos?)\s+inchad\w*|urticaria|placas?\s+vermelhas?|manchas?\s+vermelhas?|empolad\w*|choque(?:\s+anafilatico)?|epipen|epinephrine|adrenalina|pronto[\s-]socorro|hospital|internad\w*|desmai\w*|caiu\s+a\s+pressao|pressao\s+cai|reacao\s+(?:grave|severa|forte|alergica)|crise\s+(?:grave|respiratoria|alergica)|throat\s+(?:closes|closing|closed|swells|swelling|swollen|tightens|tightening|feels\s+tight|itches|itching)|itchy\s+throat|swollen\s+(?:lips|tongue|throat|face|eyes|eyelids)|(?:lips|tongue|throat|face|mouth|eyes)\s+(?:swell|swells|swelling|swelled|tingle|tingling)|tingling\s+(?:lips|mouth|tongue)|can['’]?t\s+breathe|cannot\s+breathe|hard\s+to\s+breathe|struggle\s+to\s+breathe|trouble\s+breathing|difficulty\s+breathing|shortness\s+of\s+breath|short\s+of\s+breath|out\s+of\s+breath|breathless(?:ness)?|lose\s+my\s+breath|gasping\s+for\s+air|tight\s+chest|chest\s+tightness|wheezing|dyspnea|suffocat\w*|hives|welts|rash\s+all\s+over|severe\s+(?:allergic\s+)?reaction|bad\s+allergic\s+reaction|emergency\s+room|went\s+to\s+the\s+er|er\s+visit|hospitalized|ended\s+up\s+in\s+the\s+hospital|passed\s+out|fainted|chiude\s+la\s+gola|mi\s+si\s+chiude\s+la\s+gola|gola\s+(?:gonfia|chiusa|stretta|che\s+si\s+chiude|che\s+gonfia)|(?:mi\s+)?gonfi(?:a|ano|o|ato|ata|ati|ate)\s+(?:la\s+gola|le\s+labbra|la\s+lingua|il\s+viso|la\s+bocca|gli\s+occhi)|(?:labbra|lingua|gola|viso|bocca|occhi)\s+gonfi[aeio]?|gonfiore|prurito\s+alla\s+gola|orticaria|pomfi|macchie\s+rosse|manca\s+il\s+respiro|manca\s+l['’]?aria|manca\s+aria|fiato\s+corto|senza\s+fiato|respiro\s+corto|faccio\s+fatica\s+a\s+respirare|fatico\s+a\s+respirare|non\s+riesco\s+a\s+respirare|difficolta\s+(?:a|di)\s+respirare|respiro\s+affannoso|affanno|dispnea|mi\s+si\s+stringe\s+il\s+petto|soffoc\w*|reazione\s+(?:grave|severa|forte|allergica)|pronto\s+soccorso|ospedale|ricoverat\w*|shock\s+anafilattico|anafilassi|sveniment\w*|svengo|svenuto|svenuta)\b/i;

// Compositional severe physiological reaction axes (tense-agnostic across PT-BR, IT-IT, EN-US):
// Axis 1: Respiratory / airway function + any impairment, inability, loss, or constriction modifier
const RESPIRATORY_CORE_RE =
  /\b(?:breath\w*|respir\w*|folego|fiato|airway|vias?\s+aereas?|vie\s+aeree)\b/i;
const RESPIRATORY_IMPAIRMENT_RE =
  /\b(?:can'?t|cannot|couldn'?t|could\s+not|unable|stop(?:ped|ping)?|fail(?:ed|ing)?|los(?:t|e|ing)|lack(?:ed|ing)?|without|short(?:ness)?|hard|trouble|struggl\w*|difficult\w*|gasp\w*|labor(?:ed|ing)|labour(?:ed|ing)|shallow|wheez\w*|chok\w*|suffocat\w*|tight\w*|constrict\w*|block\w*|obstruct\w*|distress|nao\s+(?:consig\w*|consegui\w*|pod\w*|pud\w*|dava)|sem|falta\w*|perdi|perco|perdeu|perdendo|dificuldad\w*|custa\w*|pesad\w*|curt\w*|trav\w*|prend\w*|sufoc\w*|engasg\w*|ofegant\w*|chiad\w*|non\s+(?:riesc\w*|riusc\w*|pot\w*|potev\w*)|manc\w*|senza|fatic\w*|difficolt\w*|cort\w*|affann\w*|soffoc\w*|strozz\w*|blocc\w*)\b/i;
const AIR_STARVATION_RE =
  /\b(?:falta\w*\s+de\s+ar|fic\w*\s+sem\s+ar|sem\s+ar|ar\s+curto|manc\w*\s+(?:l'\s*)?aria|senza\s+aria|gasp\w*\s+for\s+air|out\s+of\s+air|(?:can'?t|cannot|couldn'?t|could\s+not)\s+(?:get|catch)\s+(?:my\s+)?(?:air|breath)|catch\s+my\s+breath)\b/i;

// Axis 2: Orofacial / airway / mucosal anatomy + swelling, closure, constriction, itching, or tingling
const FOOD_CUT_ANATOMY_EXCLUSION_RE =
  /\b(?:peito\s+de\s+(?:frango|peru)|petto\s+di\s+(?:pollo|tacchino)|(?:chicken|turkey)\s+breast)\b/gi;
const AIRWAY_OROFACIAL_TARGET_RE =
  /\b(?:throat|garganta|gola|glottis|glote|glottide|lips?|labios?|labbra|tongue|lingua|mouth|boca|bocca|palate|ceu\s+da\s+boca|palato|face|rosto|viso|faccia|eyes?|olhos?|occhi|eyelids?|palpebras?|palpebre|chest|peito|petto|neck|pescoco|collo|airway)\b/i;
const SEVERE_MUCOSAL_SYMPTOM_RE =
  /\b(?:clos\w*|shut\w*|swell\w*|swoll\w*|puff\w*|enlarg\w*|tight\w*|constrict\w*|narrow\w*|block\w*|itch\w*|tingl\w*|numb\w*|burn(?:ing|ed|s)?|scratch\w*|lump|fech\w*|tranc\w*|inch\w*|edema\w*|apert\w*|esprem\w*|coceira|cocando|cocou|coca(?:va|m)?|formig\w*|dormen\w*|arranh\w*|ard\w*|queimacao|bolhas?|chiud\w*|chius\w*|gonfi\w*|stret\w*|string\w*|bloc\w*|prurit\w*|pizzic\w*|formicol\w*|intorpid\w*|bruci\w*|nodo)\b/i;

// Axis 3: Cutaneous, systemic, anaphylactic, or emergency-care indicators
const SYSTEMIC_EMERGENCY_RE =
  /\b(?:anaphyla\w*|anafilax\w*|anafilat\w*|epipen|epinephrine|adrenalin\w*|urticari\w*|orticari\w*|hives|welts|pomfi|angioedema|empolad\w*|placas?\s+vermelh\w*|manchas?\s+vermelh\w*|macchie\s+ross\w*|rash\s+(?:all\s+over|spread\w*|body|skin|neck|face|chest)|broke\s+out\s+in\s+(?:hives|rash|welts)|choque(?:\s+anafil\w*)?|shock\s+anafil\w*|pronto[\s-]socorro|pronto\s+soccorso|emergency\s+room|went\s+to\s+(?:the\s+)?er|er\s+visit|hospital\w*|ospedal\w*|internad\w*|ricoverat\w*|ambulanc\w*|desmai\w*|faint\w*|passed\s+out|blacked\s+out|sven\w*|svengo|caiu\s+a\s+pressao|pressao\s+cai\w*|blood\s+pressure\s+drop\w*|calo\s+di\s+pressione|dyspnea|dispnea|dispneia|wheez\w*|stridor|chiado\s+no\s+peito|reacao\s+(?:grave|severa|forte|alergica)|reazione\s+(?:grave|severa|forte|allergica)|severe\s+(?:allergic\s+)?reaction|bad\s+(?:allergic\s+)?reaction|crise\s+(?:grave|respiratoria|alergica)|dificuldad\w*\s+(?:para|pra|de)\s+(?:respirar|engolir)|difficolt\w*\s+(?:a|di)\s+(?:respirare|deglutire)|(?:hard|trouble|difficulty)\s+(?:to\s+)?(?:swallow\w*|breath\w*))\b/i;

/**
 * Compositional, tense-agnostic severe-reaction detector (PT-BR, IT-IT, EN-US).
 * Recognizes airway/breathing impairment, orofacial/mucosal swelling or closure,
 * and systemic/anaphylactic/emergency indicators across verb tenses and apostrophe forms.
 */
export function hasSevereReactionCue(text: string): boolean {
  const norm = normalizeFoodTokenText(text);
  if (!norm) return false;
  if (SEVERE_REACTION_CUE_RE.test(norm)) return true;
  if (AIR_STARVATION_RE.test(norm)) return true;
  if (RESPIRATORY_CORE_RE.test(norm) && RESPIRATORY_IMPAIRMENT_RE.test(norm)) return true;
  if (SYSTEMIC_EMERGENCY_RE.test(norm)) return true;
  const anatomyStripped = norm.replace(FOOD_CUT_ANATOMY_EXCLUSION_RE, ' ');
  if (
    AIRWAY_OROFACIAL_TARGET_RE.test(anatomyStripped) &&
    SEVERE_MUCOSAL_SYMPTOM_RE.test(anatomyStripped)
  ) {
    return true;
  }
  return false;
}

// Strong digestive/intolerance symptom cues (never 'preference'!)
const STRONG_DIGESTIVE_REACTION_CUE_RE =
  /\b(?:pass(?:o|a|ei|ou|ando)\s+(?:muito\s+)?mal|me\s+(?:faz|fez)\s+(?:muito\s+)?mal|(?:faz|fez)\s+muito\s+mal|me\s+(?:da|deu)\s+mal|vomit\w*|diarreia|colica\s+forte|colicas|estomago\s+inflamado|me\s+(?:da|deu)\s+enjoo\s+forte|nausea\s+forte|(?:makes|made)\s+me\s+(?:very\s+|really\s+)?sick|got\s+(?:very\s+|really\s+)?sick|threw\s+up|throw(?:ing)?\s+up|diarrhea|severe\s+stomach\s+pain|stomach\s+cramps|mi\s+(?:fa|ha\s+fatto)\s+stare\s+(?:molto\s+)?male|(?:sto|sono\s+stat[oa])\s+(?:molto\s+)?male|diarrea|crampi\s+(?:forti|allo\s+stomaco))\b/i;

const INTOLERANCE_CUE_RE = /\b(intolerancia|intolerante|intolleranza|intollerante|intolerance|intolerant|celiaco|celiaca|celiac|sem lactose|senza lattosio|lactose[- ]free|sem gluten|senza glutine|gluten[- ]free)\b/i;
const ETHICAL_CUE_RE = /\b(vegano|vegana|vegan|vegetariano|vegetariana|vegetarian|pescetariano|pescatarian|halal|kosher|religiao|etica|etico)\b/i;
const TEMPORARY_CUE_RE = /\b(essa semana|esta semana|hoje|temporariamente|por enquanto|por uns dias|questa settimana|oggi|temporaneamente|this week|today|temporarily|for now)\b/i;
const AMBIGUITY_CUE_RE = /\b(acho que|talvez|nao sei se|suspeito|pode ser que|forse|non so se|penso di|maybe|not sure if|might be|i think i might)\b/i;

// Explicit preference switch verb inside a mixed clause (e.g. "alergia a amendoim, não gosto de brócolis, tomate")
const PREFERENCE_SWITCH_CUE_RE =
  /\b(?:nao\s+como|n\s+como|nao\s+gosto|odeio|detesto|evito|preferencia|non\s+mangio|non\s+mi\s+piace|don['’\s]*t\s+like|don['’\s]*t\s+eat|dislike|hate|avoid)\b/i;

// Conditional / post-ingestion symptom framing (PT-BR, IT-IT, EN-US, present & past tenses):
// MUST NEVER be mistaken for normal/positive consumption or downgraded silently to 'preference'!
const CONDITIONAL_SYMPTOM_FRAME_RE =
  /\b(?:quando\s+(?:eu\s+)?(?:como|comi|consumo|consumi|bebo|bebi|tomo|tomei|mangio|ho\s+mangiato|bevo|ho\s+bevuto)|depois\s+(?:de\s+|que\s+(?:eu\s+)?)?(?:comer|comi|consumir|beber|tomar)|apos\s+(?:comer|consumir|beber|tomar)|ao\s+(?:comer|consumir|beber)|se\s+(?:eu\s+)?(?:como|comi|comer|consumo|bebo|tomo|mangio|ho\s+mangiato|bevo)|toda\s+vez\s+que\s+(?:como|consumo|bebo)|when\s+i\s+(?:eat|ate|drink|drank|have|had)|after\s+(?:eating|drinking|having|i\s+(?:ate|eat|drank|had))|if\s+i\s+(?:eat|ate|drink|have)|every\s+time\s+i\s+(?:eat|drink|have)|eating\s+.{1,40}\s+(?:makes|made)|dopo\s+(?:aver\s+|che\s+ho\s+)?(?:mangiato|bevuto)|ogni\s+volta\s+che\s+(?:mangio|bevo))\b/i;

// Unclassified adverse-effect / physiological narrative cues:
// When present without an explicit severe/allergy/intolerance match, the offline fallback MUST fail closed
// to pending_clarification + protectiveSafetyHold rather than silently classifying as 'preference'.
const UNCERTAIN_ADVERSE_NARRATIVE_RE =
  /\b(?:reacao|reazione|reaction|sintoma\w*|sintom\w*|symptom\w*|mal[\s-]estar|pass(?:o|a|ei|ou)\s+estranh\w*|senti\w*\s+(?:mal|estranh\w*|tont\w*|frac\w*|ruim|dor)|felt\s+(?:sick|ill|terrible|awful|weird|strange|dizzy|lightheaded|weak|bad)|(?:makes|made)\s+me\s+feel|mi\s+(?:sono\s+sentit[oa]|fa\s+sentire|ha\s+fatto\s+sentire)|ho\s+avuto\s+(?:una\s+)?(?:reazione|crisi|brutta|problemi?)|tive\s+(?:uma\s+)?(?:reacao|crise|problemas?)|had\s+a\s+(?:bad\s+)?reaction|gives?\s+me\s+(?:a\s+)?(?:rash|hives|pain|headache|cramps|trouble|issues?)|me\s+(?:da|deu)\s+(?:dor|enjoo|nausea|tontura|coceira|alergia|falta|crise|reacao))\b/i;

// Narrative continuation markers (verb/pronoun fragments after a food in a symptom clause that are NOT food names)
const SYMPTOM_CONTINUATION_FRAGMENT_RE =
  /\b(?:i\s+|my\s+|me\s+|mi\s+|ho\s+|sono\s+|fiquei|tive|senti|felt|had|was|were|got|started|began|couldn'?t|can'?t|non\s+|nao\s+)\b/i;

// Trace / cross-contamination qualifier fragments (e.g. "inclusive a traços", "even traces", "anche tracce")
const TRACE_QUALIFIER_FRAGMENT_RE =
  /\b(?:traco|tracos|trace|traces|tracce|traccia|residuo|residuos|vestigio|vestigios|contaminacao\s+cruzada|cross[\s-]contamination|contaminazione\s+crociata)\b/i;

export function isPureTraceQualifierText(rawText: string): boolean {
  const norm = normalizeFoodTokenText(rawText);
  if (!norm || !TRACE_QUALIFIER_FRAGMENT_RE.test(norm)) return false;
  if (matchKnownFoodTarget(norm) !== null) return false;
  const stripped = norm
    .replace(
      /\b(?:inclusive|mesmo|ate|nem|sem|com|por|para|de|do|da|dos|das|a|o|os|as|e|ou|even|including|with|without|of|to|and|or|anche|compresi|comprese|con|senza|di|del|della|delle|degli|dei|traco|tracos|trace|traces|tracce|traccia|residuo|residuos|vestigio|vestigios|contaminacao|cruzada|cross|contamination|contaminazione|crociata|alergia|allergia|allergy)\b/g,
      ' ',
    )
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
  return stripped.length === 0;
}

function appendTraceQualifierNote(existingNote: string | undefined, traceText: string): string {
  const clean = traceText.trim();
  if (!clean) return existingNote ?? '';
  if (!existingNote) return clean;
  if (normalizeFoodTokenText(existingNote).includes(normalizeFoodTokenText(clean))) {
    return existingNote;
  }
  return `${existingNote}; ${clean}`;
}

// Negated restriction phrases (PT-BR, IT-IT, EN-US): MUST NOT become allergies/restrictions!
export const NEGATED_RESTRICTION_RE =
  /\b(?:(?:nao|n)\s+(?:tenho|possuo|sou|apresento)|nunca\s+tive|sem\s+nenhuma|sem\s+alergias?|nenhuma\s+(?:alergias?|intolerancias?|restricoes|restricao)|zero\s+(?:alergias?|intolerancias?|restricoes|restricao)|non\s+(?:ho|sono|presento)|nessuna\s+(?:allergi[ae]|intolleranz[ae]|restrizion[ei])|senza\s+(?:allergi[ae]|intolleranz[ae])|(?:i\s+)?(?:do\s+not|don['’\s]*t|dont|does\s+not|doesn['’\s]*t)\s+have\s+(?:a\s+|an\s+|any\s+)?|(?:i\s+)?(?:am\s+not|['’]?m\s+not|ain['’\s]*t)\s+(?:allergic|intolerant)|no\s+(?:known\s+)?(?:food\s+|milk\s+|peanut\s+|nut\s+|gluten\s+|lactose\s+)?(?:allergy|allergies|intolerance|intolerances|restriction|restrictions)|not\s+(?:allergic|intolerant)|never\s+had\s+(?:a\s+|an\s+|any\s+)?(?:allergy|intolerance))\b/i;

// Explicit "no restrictions / eats everything" statements (PT-BR, IT-IT, EN-US)
const NO_RESTRICTIONS_RE =
  /^\s*(?:nenhuma|nada|nenhuma restricao|sem restricoes|sem restricao|sem alergias|sem alergia|como de tudo|como tudo|tudo certo|nessuna|niente|nessuna restrizione|senza allergie|senza allergia|mangio di tutto|mangio tutto|none|nothing|no restrictions|eat everything|i eat everything)\s*$/i;

// Negative eating verbs (overrides positive consumption check!)
const NEGATIVE_EATING_RE =
  /\b(?:nao\s+como|n\s+como|nao\s+consumo|nao\s+gosto|nao\s+suporto|nao\s+posso\s+comer|nao\s+tolero|odeio|evito|detesto|nunca\s+como|sem\s+|non\s+mangio|non\s+mi\s+piace|non\s+posso\s+mangiare|non\s+tollero|evito|odio|senza\s+|don['’\s]*t\s+eat|do\s+not\s+eat|dont\s+eat|cannot\s+eat|can['’\s]*t\s+eat|cant\s+eat|never\s+eat|avoid|hate|dislike|without\s+)\b/i;

// Positive/normal consumption phrases (PT-BR, IT-IT, EN-US)
// Strictly excludes bare conditional "when I eat..." / "se mangio..." / "after eating..." symptom reports!
export const POSITIVE_CONSUMPTION_RE =
  /\b(?:(?:mas|porem)\s+como|como\s+.{0,40}\b(?:normalmente|bem|sem\s+problema|todo\s+dia|todos\s+os\s+dias|toda\s+manha|diariamente|no\s+cafe|no\s+almoco|no\s+jantar|sempre|tranquilamente)|posso\s+comer|tolero\s+bem|tolero|consumo\s+.{0,30}\b(?:normalmente|bem|sempre|todo\s+dia|diariamente)|adoro|gosto\s+(?:muito\s+)?de|mangio\s+.{0,40}\b(?:normalmente|bene|senza\s+problemi|tutti\s+i\s+giorni|ogni\s+(?:giorno|mattina|sera)|a\s+(?:colazione|pranzo|cena)|sempre|tranquillamente)|posso\s+mangiare|tollero|mi\s+piace|eat\s+.{0,40}\b(?:normally|fine|regularly|daily|every\s+(?:day|morning|night|evening|week)|for\s+(?:breakfast|lunch|dinner)|all\s+the\s+time|without\s+(?:any\s+)?(?:issue|issues|problem|problems))|i\s+(?:can\s+eat|love|like|tolerate|normally\s+eat|eat\s+.{0,30}\b(?:normally|fine|regularly|daily|every\s+(?:day|morning|night|evening|week)|for\s+(?:breakfast|lunch|dinner)))|normally\s+eat|have\s+no\s+problem\s+with)\b/i;

export function matchKnownFoodTarget(fragmentNorm: string): {
  canonical: string;
  group?: string;
  allergenCategory: FoodAllergenCategory;
} | null {
  // Strip meal-slot phrases so "café da manhã" (breakfast) never falsely triggers "cafeina"
  const withoutMealSlots = fragmentNorm.replace(/\bcafe\s+da\s+manha\b/g, ' ');
  const cleaned = withoutMealSlots
    .replace(
      /\b(tenho|possuo|sou|alergia\s+a|alergia\s+ao|alergia\s+aos|alergia\s+as|alergia\s+de|alergico\s+a|alergica\s+a|intolerancia\s+a|intolerancia\s+ao|intolerancia\s+a|intolerante\s+a|intolerante\s+ao|nao\s+como|nao\s+gosto\s+de|odeio|evito|sem|zero|no|without|senza|ho\s+allergia\s+al|ho\s+allergia\s+alla|ho\s+allergia\s+alle|ho\s+allergia\s+ai|allergia\s+al|allergia\s+alla|allergia\s+alle|allergia\s+ai|allergico\s+al|allergica\s+al|intolleranza\s+al|intolleranza\s+alla|i\s+am\s+allergic\s+to|allergic\s+to|allergy\s+to|intolerant\s+to|mas\s+como|porem\s+como|adoro|gosto\s+de|consumo|como|mangio|eat|normally|normalmente|al|alla|alle|agli|ai|del|della|delle|to|of|a|ao|aos|as|da|do|das|dos)\b/g,
      ' ',
    )
    .replace(/\s+/g, ' ')
    .trim();

  if (!cleaned) return null;

  let best: {
    canonical: string;
    group?: string;
    allergenCategory: FoodAllergenCategory;
    len: number;
  } | null = null;
  for (const entry of KNOWN_FOOD_TARGETS) {
    for (const alias of entry.aliases) {
      const aNorm = normalizeText(alias);
      const regex = new RegExp(`(^|\\s)${aNorm.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(\\s|$)`);
      if (cleaned === aNorm || regex.test(cleaned) || regex.test(withoutMealSlots)) {
        if (!best || aNorm.length > best.len) {
          best = {
            canonical: entry.canonical,
            group: entry.group,
            allergenCategory: entry.allergenCategory,
            len: aNorm.length,
          };
        }
      }
    }
  }
  return best
    ? { canonical: best.canonical, group: best.group, allergenCategory: best.allergenCategory }
    : null;
}

function makeRestrictionId(normalizedTarget: string, idx: number): string {
  const slug = normalizedTarget.replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 28) || 'item';
  return `fr-${slug}-${idx}`;
}

function areTargetsContradictory(
  restrictionTarget: string,
  restrictionGroup: string | undefined,
  positiveCanonical: string,
  positiveGroup: string | undefined,
): boolean {
  if (restrictionTarget === positiveCanonical) return true;
  if (
    restrictionTarget === 'vegano' &&
    (positiveGroup === 'meat' ||
      positiveGroup === 'fish' ||
      positiveGroup === 'seafood' ||
      positiveGroup === 'dairy' ||
      positiveGroup === 'dairy_lactose' ||
      positiveGroup === 'animal_egg')
  ) {
    return true;
  }
  if (
    restrictionTarget === 'vegetariano' &&
    (positiveGroup === 'meat' || positiveGroup === 'fish' || positiveGroup === 'seafood')
  ) {
    return true;
  }
  if (
    (restrictionTarget === 'lactose' || restrictionTarget === 'milk_protein') &&
    (positiveGroup === 'dairy' || positiveGroup === 'dairy_lactose')
  ) {
    return true;
  }
  if (restrictionTarget === 'peixe' && positiveGroup === 'fish') return true;
  if (restrictionTarget === 'oleaginosas' && positiveGroup === 'nuts') return true;
  if (restrictionTarget === 'frutos do mar' && positiveGroup === 'seafood') return true;
  if (restrictionGroup === 'dairy' && positiveGroup === 'dairy') return true;
  return false;
}

/**
 * Deterministic canonical converter from structured semantic declarations (from Gemini structured
 * JSON comprehension OR clause-level parser) into validated `FoodRestrictionItem[]` with:
 * - Strict negation filtering (`negated_restriction` & `eats_normally` NEVER create restrictions)
 * - Strict `milk_protein` vs `lactose` separation
 * - Explicit contradiction detection between active restrictions and `eats_normally` statements
 * - Fail-closed `pending_clarification` for ambiguous/unrecognized entries
 */
export function buildFoodRestrictionsFromSemanticDeclarations(
  declarations: readonly SemanticFoodDeclaration[],
  source: FoodRestrictionItem['source'] = 'calibration',
  nowIso: string = new Date().toISOString(),
): FoodRestrictionItem[] {
  const items: FoodRestrictionItem[] = [];
  const positiveMentions: Array<{ rawText: string; canonical: string; group?: string }> = [];
  const seenTargets = new Set<string>();

  for (let i = 0; i < declarations.length; i += 1) {
    const decl = declarations[i];
    if (!decl) continue;

    if (decl.polarity === 'negated_restriction' || decl.polarity === 'informational_question') {
      continue;
    }

    const rawSpan = decl.rawSpan.trim() || decl.canonicalTarget.trim();
    const targetNorm = normalizeText(decl.canonicalTarget || rawSpan);
    const matched = matchKnownFoodTarget(targetNorm) ?? matchKnownFoodTarget(normalizeText(rawSpan));

    if (decl.polarity === 'eats_normally') {
      if (matched) {
        positiveMentions.push({
          rawText: rawSpan,
          canonical: matched.canonical,
          group: matched.group,
        });
      }
      continue;
    }

    // Resolve canonical target + allergen category cleanly (never collapsing milk_protein into lactose
    // and never collapsing distinct tree nuts/shellfish into a single deduplicated bucket!)
    let canonical = matched?.canonical ?? targetNorm;
    let allergenCategory: FoodAllergenCategory =
      decl.allergenCategory && decl.allergenCategory !== 'unknown'
        ? decl.allergenCategory
        : matched?.allergenCategory ?? 'unknown';

    if (decl.allergenCategory === 'milk_protein') {
      canonical = 'milk_protein';
      allergenCategory = 'milk_protein';
    } else if (decl.allergenCategory === 'lactose' && matched?.canonical !== 'milk_protein') {
      canonical = 'lactose';
      allergenCategory = 'lactose';
    } else if (decl.allergenCategory === 'peanut') {
      canonical = 'amendoim';
      allergenCategory = 'peanut';
    } else if (decl.allergenCategory === 'tree_nut') {
      canonical = matched?.canonical ?? 'oleaginosas';
      allergenCategory = 'tree_nut';
    } else if (decl.allergenCategory === 'shellfish') {
      canonical = matched?.canonical ?? 'frutos do mar';
      allergenCategory = 'shellfish';
    }

    const isAmbiguous =
      decl.polarity === 'ambiguous' ||
      Boolean(decl.needsClarification) ||
      (!matched && allergenCategory === 'unknown');

    if (isAmbiguous) {
      // A pure trace qualifier (e.g. "inclusive a traços") ONLY consolidates automatically when there
      // is an UNEQUIVOCAL single allergen candidate in the same declaration batch (never by list order
      // when 2+ allergens exist!). Without a single unequivocal link, keep protection active and ask
      // only which food it refers to.
      if (!matched && isPureTraceQualifierText(rawSpan)) {
        const activeAllergyCandidates = items.filter(
          (it) => it.status !== 'retracted' && (it.classification === 'allergy' || it.protectiveSafetyHold),
        );
        const singleTarget =
          activeAllergyCandidates.length === 1
            ? activeAllergyCandidates[0]
            : activeAllergyCandidates.length === 0
              ? (() => {
                  const confirmedOnly = items.filter((it) => it.status === 'confirmed');
                  return confirmedOnly.length === 1 ? confirmedOnly[0] : undefined;
                })()
              : undefined;
        if (singleTarget) {
          singleTarget.protectiveSafetyHold = true;
          singleTarget.reportedSymptomNote = appendTraceQualifierNote(singleTarget.reportedSymptomNote, rawSpan);
          continue;
        }
      }

      const unknownTarget = canonical || normalizeText(rawSpan) || `item_${i + 1}`;
      const key = `unknown:${unknownTarget}`;
      if (seenTargets.has(key)) continue;
      seenTargets.add(key);
      const standaloneTrace = !matched && isPureTraceQualifierText(rawSpan);

      items.push({
        id: makeRestrictionId(unknownTarget, i + 1),
        rawText: rawSpan,
        normalizedTarget: unknownTarget,
        allergenCategory,
        classification: decl.classification ?? 'unknown',
        temporality: decl.temporality ?? 'permanent',
        status: 'pending_clarification',
        clinicalUncertainty: decl.clinicalUncertainty,
        protectiveSafetyHold: standaloneTrace ? true : decl.protectiveSafetyHold,
        reportedSymptomNote: standaloneTrace ? rawSpan : decl.reportedSymptomNote,
        divergenceNote: decl.divergenceNote,
        contradictionNote:
          standaloneTrace
            ? `Proteção preventiva ativa para "${rawSpan}" — confirme a qual alimento essa restrição se refere.`
            : decl.clarificationReason?.trim() ||
              `Termo "${rawSpan}" não reconhecido ou ambíguo — precisa esclarecer antes de assumir.`,
        source,
        recordedAt: nowIso,
      });
      continue;
    }

    const classification: FoodRestrictionClassification =
      decl.classification && decl.classification !== 'unknown'
        ? decl.classification
        : allergenCategory === 'ethical'
          ? 'ethical'
          : allergenCategory === 'lactose' || allergenCategory === 'gluten'
            ? 'intolerance'
            : 'preference';

    const dedupKey = `known:${canonical}`;
    if (seenTargets.has(dedupKey)) {
      const prev = items.find((it) => it.normalizedTarget === canonical && it.status !== 'retracted');
      if (prev && classification === 'allergy' && prev.classification !== 'allergy') {
        prev.classification = 'allergy';
        prev.rawText = `${prev.rawText}; ${rawSpan}`;
        prev.protectiveSafetyHold = true;
        if (decl.clinicalUncertainty) prev.clinicalUncertainty = decl.clinicalUncertainty;
        if (decl.reportedSymptomNote) prev.reportedSymptomNote = decl.reportedSymptomNote;
      }
      continue;
    }
    seenTargets.add(dedupKey);

    items.push({
      id: makeRestrictionId(canonical, i + 1),
      rawText: rawSpan,
      normalizedTarget: canonical,
      allergenCategory,
      classification,
      temporality: decl.temporality ?? 'permanent',
      status: 'confirmed',
      clinicalUncertainty:
        decl.clinicalUncertainty ??
        (classification === 'allergy' ? 'self_reported_allergy' : undefined),
      protectiveSafetyHold:
        decl.protectiveSafetyHold ?? (classification === 'allergy' ? true : undefined),
      reportedSymptomNote: decl.reportedSymptomNote,
      divergenceNote: decl.divergenceNote,
      source,
      recordedAt: nowIso,
    });
  }

  // Contradiction detection between confirmed restrictions and positive consumption statements
  for (const pos of positiveMentions) {
    const conflicting = items.find((it) => {
      if (it.status === 'retracted') return false;
      const itMeta = matchKnownFoodTarget(it.normalizedTarget);
      return areTargetsContradictory(
        it.normalizedTarget,
        itMeta?.group,
        pos.canonical,
        pos.group,
      );
    });

    if (conflicting) {
      const contraId = makeRestrictionId(`contra_${pos.canonical}`, items.length + 1);
      conflicting.status = 'pending_clarification';
      conflicting.contradictsId = contraId;
      conflicting.contradictionNote = `Contradição detectada entre "${conflicting.rawText}" e "${pos.rawText}".`;
      items.push({
        id: contraId,
        rawText: pos.rawText,
        normalizedTarget: pos.canonical,
        classification: 'unknown',
        status: 'pending_clarification',
        contradictsId: conflicting.id,
        contradictionNote: `Contradiz "${conflicting.rawText}" — confirmar se deve excluir ou permitir.`,
        source,
        recordedAt: nowIso,
      });
    }
  }

  return items;
}

/**
 * Hardened clause-aware deterministic parser for food restrictions (PT-BR, IT-IT, EN-US).
 * Used as deterministic fallback when offline/no API key and as completeness cross-check for Gemini.
 *
 * Guarantees:
 * 1) Negated restrictions ("Não tenho alergia a leite") and normal consumption ("como amendoim normalmente")
 *    NEVER create false restrictions.
 * 2) Shared allergy/intolerance/severe-reaction qualifiers propagate across ALL items in a coordinated list
 *    (including 20+ items!) until an explicit different qualifier (e.g. "não gosto de ...") switches context.
 * 3) Severe physical/anaphylactic reaction cues ("fecha minha garganta", "falta de ar", "urticária",
 *    "inchaço", "hospital", "hives", "throat swells") ALWAYS fail closed to `classification: 'allergy'`,
 *    NEVER `'preference'`.
 * 4) Distinct foods (e.g. `castanha` vs `nozes`, `coco` vs `pera`) keep distinct canonicals so 20/20 are preserved.
 * 5) Unknown/ambiguous terms fail closed to `pending_clarification`.
 */
export function parseNaoComoRestrictions(
  rawInput: string,
  source: FoodRestrictionItem['source'] = 'calibration',
  nowIso: string = new Date().toISOString(),
): FoodRestrictionItem[] {
  const trimmed = rawInput.trim();
  if (!trimmed) return [];

  const fullNorm = normalizeFoodTokenText(trimmed);
  if (!fullNorm || NO_RESTRICTIONS_RE.test(fullNorm)) return [];

  // 1) Split into semantic clauses FIRST (periods, question marks, semicolons, newlines, contrastive conjunctions)
  const rawClauses = trimmed
    .split(/(?:[\n;]+|(?<=\S)[.](?:\s+|$)|(?<=\?)(?:\s+|$)|(?=\s+\b(?:mas|porem|porém|ma|però|pero|but|however)\b\s+))/i)
    .map((c) => c.replace(/^,\s*/, '').trim())
    .filter((c) => c.length > 0);

  const clauses: string[] = [];
  for (const rc of rawClauses) {
    const rcNorm = normalizeFoodTokenText(rc);
    if (
      rc.includes(',') &&
      (NEGATED_RESTRICTION_RE.test(rcNorm) || POSITIVE_CONSUMPTION_RE.test(rcNorm))
    ) {
      for (const part of rc.split(',').map((p) => p.trim()).filter(Boolean)) {
        clauses.push(part);
      }
    } else {
      clauses.push(rc);
    }
  }

  const declarations: SemanticFoodDeclaration[] = [];
  let lastClauseDeclarationIndices: number[] = [];

  for (const clause of clauses) {
    const clauseNorm = normalizeFoodTokenText(clause);
    if (!clauseNorm || NO_RESTRICTIONS_RE.test(clauseNorm)) continue;

    // Structural interrogative clause without explicit allergy/intolerance/severe-reaction declaration:
    // an ordinary question ("Posso tomar café?") is NOT a food restriction!
    if (
      clause.trim().endsWith('?') &&
      !ALLERGY_CUE_RE.test(clauseNorm) &&
      !INTOLERANCE_CUE_RE.test(clauseNorm) &&
      !hasSevereReactionCue(clauseNorm) &&
      !NEGATIVE_EATING_RE.test(clauseNorm)
    ) {
      lastClauseDeclarationIndices = [];
      continue;
    }

    // A) Negated restriction clause (e.g. "Não tenho alergia a leite", "I don't have a milk allergy")
    if (NEGATED_RESTRICTION_RE.test(clauseNorm) && !hasSevereReactionCue(clauseNorm)) {
      declarations.push({
        rawSpan: clause,
        canonicalTarget: clauseNorm,
        allergenCategory: 'unknown',
        polarity: 'negated_restriction',
        classification: 'unknown',
      });
      lastClauseDeclarationIndices = [];
      continue;
    }

    // B) Positive/normal consumption clause (ONLY when not conditional, not negative, and not a symptom report)
    if (
      POSITIVE_CONSUMPTION_RE.test(clauseNorm) &&
      !CONDITIONAL_SYMPTOM_FRAME_RE.test(clauseNorm) &&
      !NEGATIVE_EATING_RE.test(clauseNorm) &&
      !hasSevereReactionCue(clauseNorm) &&
      !STRONG_DIGESTIVE_REACTION_CUE_RE.test(clauseNorm) &&
      !UNCERTAIN_ADVERSE_NARRATIVE_RE.test(clauseNorm)
    ) {
      const posItems = clause
        .split(/[,/]+|\s+\b(?:e|and|ed)\b\s+/i)
        .map((s) => s.trim())
        .filter(Boolean);
      for (const piece of posItems) {
        const pieceNorm = normalizeFoodTokenText(piece);
        const match = matchKnownFoodTarget(pieceNorm);
        declarations.push({
          rawSpan: piece,
          canonicalTarget: match?.canonical ?? pieceNorm,
          allergenCategory: match?.allergenCategory ?? 'unknown',
          polarity: 'eats_normally',
          classification: 'unknown',
        });
      }
      lastClauseDeclarationIndices = [];
      continue;
    }

    // C) Restriction clause: determine CLAUSE-LEVEL qualifier BEFORE splitting coordinated food items!
    const clauseHasSevereReaction = hasSevereReactionCue(clauseNorm);
    const clauseHasAllergy = ALLERGY_CUE_RE.test(clauseNorm) || clauseHasSevereReaction;
    const clauseHasStrongDigestive = STRONG_DIGESTIVE_REACTION_CUE_RE.test(clauseNorm);
    const clauseHasIntolerance = INTOLERANCE_CUE_RE.test(clauseNorm) || clauseHasStrongDigestive;
    const clauseHasEthical = ETHICAL_CUE_RE.test(clauseNorm);
    const clauseIsTemporary = TEMPORARY_CUE_RE.test(clauseNorm);
    const clauseIsAmbiguous = AMBIGUITY_CUE_RE.test(clauseNorm);
    const clauseHasUncertainNarrative =
      !clauseHasAllergy &&
      !clauseHasIntolerance &&
      !clauseHasEthical &&
      (CONDITIONAL_SYMPTOM_FRAME_RE.test(clauseNorm) ||
        UNCERTAIN_ADVERSE_NARRATIVE_RE.test(clauseNorm));

    // Symptom-only follow-up sentence (e.g. "Não como camarão. Minha garganta fecha e fui pro hospital."):
    // Escalate the immediately preceding food item(s) to protective allergy hold WITHOUT emitting a fake unknown food!
    const clauseContainsAnyKnownFood = matchKnownFoodTarget(clauseNorm) !== null;
    const clauseIsPureTrace = !clauseContainsAnyKnownFood && isPureTraceQualifierText(clauseNorm);
    if (clauseIsPureTrace) {
      const linkedEligibleIndices = lastClauseDeclarationIndices.filter((idx) => {
        const prevDecl = declarations[idx];
        return Boolean(
          prevDecl &&
            prevDecl.polarity !== 'eats_normally' &&
            prevDecl.polarity !== 'negated_restriction',
        );
      });
      if (linkedEligibleIndices.length === 1) {
        const prevDecl = declarations[linkedEligibleIndices[0]];
        prevDecl.protectiveSafetyHold = true;
        prevDecl.reportedSymptomNote = appendTraceQualifierNote(prevDecl.reportedSymptomNote, clause);
        continue;
      }
    }

    const clauseHasExplicitFoodContext =
      clauseHasAllergy ||
      clauseHasIntolerance ||
      clauseHasEthical ||
      clauseHasUncertainNarrative ||
      clauseIsPureTrace ||
      NEGATIVE_EATING_RE.test(clauseNorm);

    // In free-form chat, ignore non-food personal/work/family clauses that contain NO known food
    // and NO food/allergy/intolerance/symptom cue (preserve short 1-2 word standalone tokens like "plango").
    const clauseWords = clauseNorm.split(/\s+/).filter(Boolean);
    if (
      source === 'chat' &&
      !clauseContainsAnyKnownFood &&
      !clauseHasExplicitFoodContext &&
      !(clauses.length === 1 && clauseWords.length <= 2)
    ) {
      lastClauseDeclarationIndices = [];
      continue;
    }

    if (
      !clauseContainsAnyKnownFood &&
      lastClauseDeclarationIndices.length > 0 &&
      (clauseHasSevereReaction || clauseHasStrongDigestive || clauseHasUncertainNarrative)
    ) {
      for (const idx of lastClauseDeclarationIndices) {
        const prevDecl = declarations[idx];
        if (!prevDecl || prevDecl.polarity === 'eats_normally' || prevDecl.polarity === 'negated_restriction') {
          continue;
        }
        if (clauseHasSevereReaction) {
          prevDecl.classification = 'allergy';
          prevDecl.protectiveSafetyHold = true;
          prevDecl.clinicalUncertainty = ALLERGY_CUE_RE.test(clauseNorm)
            ? 'self_reported_allergy'
            : 'reported_severe_reaction_unconfirmed';
          prevDecl.reportedSymptomNote = clause;
        } else if (clauseHasStrongDigestive && prevDecl.classification === 'preference') {
          prevDecl.classification = 'intolerance';
          prevDecl.protectiveSafetyHold = true;
          prevDecl.reportedSymptomNote = clause;
        } else if (clauseHasUncertainNarrative && prevDecl.classification === 'preference') {
          prevDecl.polarity = 'ambiguous';
          prevDecl.classification = 'unknown';
          prevDecl.needsClarification = true;
          prevDecl.protectiveSafetyHold = true;
          prevDecl.reportedSymptomNote = clause;
          prevDecl.clarificationReason = `Relato "${clause}" envolve possível reação e não pôde ser classificado com segurança — mantido sob proteção preventiva até esclarecimento.`;
        }
      }
      continue;
    }

    const thisClauseDeclarationIndices: number[] = [];

    // Split coordinated food items inside this clause (respecting commas, slashes, and/e/ed/ou/or/nem/nor)
    const subItems = clause
      .split(/[,/]+|\s+\b(?:e|and|ed|ou|or|nem|nor)\b\s+/i)
      .map((s) => s.trim())
      .filter((s) => s.length > 0);

    // Rolling clause-level qualifier: propagates across ALL coordinated items (even 20+ items!)
    // unless a later sub-item explicitly switches context (e.g. "não gosto de brócolis" or "intolerância à lactose").
    let rollingClassification: FoodRestrictionClassification | null = clauseHasAllergy
      ? 'allergy'
      : clauseHasIntolerance
        ? 'intolerance'
        : clauseHasEthical
          ? 'ethical'
          : null;

    let matchedFoodsInClause = 0;

    for (const seg of subItems) {
      const segNorm = normalizeFoodTokenText(seg);
      if (!segNorm || NO_RESTRICTIONS_RE.test(segNorm)) continue;

      // Sub-segment negation or positive consumption inside a comma-separated clause
      if (
        NEGATED_RESTRICTION_RE.test(segNorm) ||
        (/^(?:not|nao|n|non)\s+(?:to\s+|a\s+|ao\s+|al\s+|alla\s+)?[a-z]/i.test(segNorm) &&
          !NEGATIVE_EATING_RE.test(segNorm) &&
          !hasSevereReactionCue(segNorm))
      ) {
        continue;
      }
      if (
        POSITIVE_CONSUMPTION_RE.test(segNorm) &&
        !NEGATIVE_EATING_RE.test(segNorm) &&
        !hasSevereReactionCue(segNorm) &&
        !CONDITIONAL_SYMPTOM_FRAME_RE.test(segNorm) &&
        !UNCERTAIN_ADVERSE_NARRATIVE_RE.test(segNorm)
      ) {
        const posMatch = matchKnownFoodTarget(segNorm);
        if (posMatch) {
          declarations.push({
            rawSpan: seg,
            canonicalTarget: posMatch.canonical,
            allergenCategory: posMatch.allergenCategory,
            polarity: 'eats_normally',
            classification: 'unknown',
          });
        }
        continue;
      }

      const segHasSevereReaction = hasSevereReactionCue(segNorm);
      const segHasAllergy = ALLERGY_CUE_RE.test(segNorm) || segHasSevereReaction;
      const segHasStrongDigestive = STRONG_DIGESTIVE_REACTION_CUE_RE.test(segNorm);
      const segHasIntolerance = INTOLERANCE_CUE_RE.test(segNorm) || segHasStrongDigestive;
      const segHasEthical = ETHICAL_CUE_RE.test(segNorm);
      const segSwitchesToPreference =
        PREFERENCE_SWITCH_CUE_RE.test(segNorm) &&
        !segHasAllergy &&
        !segHasIntolerance &&
        !segHasEthical &&
        !clauseHasUncertainNarrative;

      if (segHasAllergy) {
        rollingClassification = 'allergy';
      } else if (segHasIntolerance) {
        rollingClassification = 'intolerance';
      } else if (segHasEthical) {
        rollingClassification = 'ethical';
      } else if (segSwitchesToPreference) {
        rollingClassification = 'preference';
      }

      const matched = matchKnownFoodTarget(segNorm);

      // If this sub-segment is ONLY a symptom/narrative continuation (e.g. "me da falta de ar",
      // "had to sit down", "felt dizzy") after a food was already matched in the same clause,
      // do not emit a fake unknown food item!
      const segWords = segNorm.split(/\s+/).filter(Boolean);
      const segLooksLikeChatPersonalTail =
        source === 'chat' &&
        matchedFoodsInClause > 0 &&
        segWords.length >= 3 &&
        !segHasAllergy &&
        !segHasIntolerance &&
        !segHasEthical &&
        !NEGATIVE_EATING_RE.test(segNorm) &&
        !UNCERTAIN_ADVERSE_NARRATIVE_RE.test(segNorm);

      const segIsPureTrace = !matched && isPureTraceQualifierText(segNorm);
      if (
        !matched &&
        matchedFoodsInClause > 0 &&
        ((segIsPureTrace && thisClauseDeclarationIndices.length === 1) ||
          (!segIsPureTrace &&
            (TRACE_QUALIFIER_FRAGMENT_RE.test(segNorm) ||
              segLooksLikeChatPersonalTail ||
              segHasSevereReaction ||
              segHasStrongDigestive ||
              ((clauseHasSevereReaction || clauseHasStrongDigestive || clauseHasUncertainNarrative) &&
                SYMPTOM_CONTINUATION_FRAGMENT_RE.test(segNorm)))))
      ) {
        if (TRACE_QUALIFIER_FRAGMENT_RE.test(segNorm) && thisClauseDeclarationIndices.length === 1) {
          const prevDecl = declarations[thisClauseDeclarationIndices[0]];
          if (prevDecl) {
            prevDecl.protectiveSafetyHold = true;
            prevDecl.reportedSymptomNote = appendTraceQualifierNote(prevDecl.reportedSymptomNote, seg);
          }
        }
        continue;
      }

      const failClosedUncertainNarrative =
        clauseHasUncertainNarrative &&
        !segHasAllergy &&
        !segHasIntolerance &&
        !segHasEthical &&
        !rollingClassification;

      let itemClassification: FoodRestrictionClassification;
      if (segHasAllergy) {
        itemClassification = 'allergy';
      } else if (segHasIntolerance) {
        itemClassification = 'intolerance';
      } else if (segHasEthical || matched?.group?.startsWith('ethical_')) {
        itemClassification = 'ethical';
      } else if (rollingClassification) {
        itemClassification = rollingClassification;
      } else if (failClosedUncertainNarrative) {
        itemClassification = 'unknown';
      } else if (matched?.canonical === 'lactose' || matched?.canonical === 'gluten') {
        itemClassification = 'intolerance';
      } else {
        itemClassification = 'preference';
      }

      const isSevereSymptomWithoutClinicalDiagnosis =
        (clauseHasSevereReaction || segHasSevereReaction) &&
        !ALLERGY_CUE_RE.test(clauseNorm) &&
        !ALLERGY_CUE_RE.test(segNorm);

      if (!matched) {
        const unknownTarget =
          segNorm
            .replace(
              /\b(tenho|sou|ho|sono|i\s+am|alergia\s+a(?:o|os|s)?|alergico\s+a(?:o|os|s)?|alergica\s+a(?:o|os|s)?|intolerancia\s+a(?:o|os|s)?|intolerante\s+a(?:o|os|s)?|nao\s+como|nao\s+gosto\s+de|nao\s+posso\s+comer|evito|sem|no|without|senza|allergic\s+to|allergy\s+to|intolerant\s+to|don['’\s]*t\s+eat|do\s+not\s+eat|cannot\s+eat|can['’\s]*t\s+eat|avoid|allergia\s+a(?:i|l|lla|lle|gli)?|allergico\s+a(?:i|l|lla|lle|gli)?|allergica\s+a(?:i|l|lla|lle|gli)?|intolleranza\s+a(?:i|l|lla|lle|gli)?|intollerante\s+a(?:i|l|lla|lle|gli)?|non\s+mangio|non\s+posso\s+mangiare|non\s+mi\s+piace)\b/g,
              ' ',
            )
            .replace(/\s+/g, ' ')
            .trim() || segNorm;

        const unknownClassification: FoodRestrictionClassification =
          segHasAllergy || rollingClassification === 'allergy'
            ? 'allergy'
            : segHasIntolerance || rollingClassification === 'intolerance'
              ? 'intolerance'
              : 'unknown';

        declarations.push({
          rawSpan: seg,
          canonicalTarget: unknownTarget,
          allergenCategory: 'unknown',
          polarity: 'ambiguous',
          classification: unknownClassification,
          temporality: clauseIsTemporary ? 'temporary' : 'permanent',
          needsClarification: true,
          protectiveSafetyHold:
            unknownClassification === 'allergy' ||
            unknownClassification === 'intolerance' ||
            failClosedUncertainNarrative,
          clinicalUncertainty: isSevereSymptomWithoutClinicalDiagnosis
            ? 'reported_severe_reaction_unconfirmed'
            : unknownClassification === 'allergy'
              ? 'self_reported_allergy'
              : undefined,
          reportedSymptomNote:
            isSevereSymptomWithoutClinicalDiagnosis || failClosedUncertainNarrative ? clause : undefined,
          clarificationReason: `Termo "${seg}" não reconhecido com segurança — precisa esclarecer antes de assumir.`,
        });
        continue;
      }

      matchedFoodsInClause += 1;

      const needsClarification = clauseIsAmbiguous || failClosedUncertainNarrative;
      const newDeclIdx = declarations.length;
      declarations.push({
        rawSpan: seg,
        canonicalTarget: matched.canonical,
        allergenCategory: matched.allergenCategory,
        polarity: needsClarification ? 'ambiguous' : 'restrict',
        classification: itemClassification,
        temporality: clauseIsTemporary ? 'temporary' : 'permanent',
        needsClarification,
        protectiveSafetyHold:
          itemClassification === 'allergy' ||
          isSevereSymptomWithoutClinicalDiagnosis ||
          clauseHasStrongDigestive ||
          segHasStrongDigestive ||
          failClosedUncertainNarrative ||
          undefined,
        clinicalUncertainty: isSevereSymptomWithoutClinicalDiagnosis
          ? 'reported_severe_reaction_unconfirmed'
          : itemClassification === 'allergy'
            ? 'self_reported_allergy'
            : undefined,
        reportedSymptomNote:
          isSevereSymptomWithoutClinicalDiagnosis ||
          clauseHasStrongDigestive ||
          segHasStrongDigestive ||
          failClosedUncertainNarrative
            ? clause
            : undefined,
        clarificationReason: failClosedUncertainNarrative
          ? `Relato "${clause}" envolve possível reação após consumo e não pôde ser classificado com segurança — mantido sob proteção preventiva até esclarecer se é preferência, intolerância ou reação alérgica/grave.`
          : clauseIsAmbiguous
            ? `Declaração incerta ("${clause}") — confirmar antes de assumir.`
            : undefined,
      });
      thisClauseDeclarationIndices.push(newDeclIdx);
    }

    if (thisClauseDeclarationIndices.length > 0) {
      lastClauseDeclarationIndices = thisClauseDeclarationIndices;
    }
  }

  return buildFoodRestrictionsFromSemanticDeclarations(declarations, source, nowIso);
}

export function mergeStructuredFoodRestrictions(
  existing: readonly FoodRestrictionItem[] | undefined,
  incoming: readonly FoodRestrictionItem[],
  nowIso: string = new Date().toISOString(),
): FoodRestrictionItem[] {
  const base = Array.isArray(existing) ? existing.map((item) => ({ ...item })) : [];
  for (const next of incoming) {
    const idx = base.findIndex(
      (b) => b.status !== 'retracted' && b.normalizedTarget === next.normalizedTarget,
    );
    if (idx >= 0) {
      const prev = base[idx];
      // Never silently downgrade a confirmed allergy / severe-reaction hold to a casual preference
      // or overwrite the original severe report with an ambiguous reformulation.
      const preserveHighSeverity =
        (prev.classification === 'allergy' || prev.protectiveSafetyHold) &&
        next.classification !== 'allergy' &&
        next.status !== 'retracted';
      // DOT-03: item já CONFIRMADO não muda de classificação nem volta a
      // pendente por redeclaração comum — correção tem caminho próprio
      // (resolve_food_restriction ou item de contradição com contradictsId).
      // Sem isto, repetir a lista confirmava nada e reclassificava o item
      // (preferência virava alergia; confirmado voltava a pendente e a dieta
      // ressuspendia).
      const preserveConfirmed =
        prev.status === 'confirmed' && !next.contradictsId && next.status !== 'retracted';
      base[idx] = {
        ...prev,
        rawText: preserveHighSeverity ? prev.rawText : next.rawText,
        allergenCategory: next.allergenCategory ?? prev.allergenCategory,
        classification: preserveHighSeverity || preserveConfirmed ? prev.classification : next.classification,
        temporality: next.temporality ?? prev.temporality,
        status: preserveConfirmed && next.status === 'pending_clarification' ? prev.status : next.status,
        clinicalUncertainty: next.clinicalUncertainty ?? prev.clinicalUncertainty,
        protectiveSafetyHold:
          Boolean(prev.protectiveSafetyHold || next.protectiveSafetyHold) || undefined,
        reportedSymptomNote:
          next.reportedSymptomNote ??
          prev.reportedSymptomNote ??
          (preserveHighSeverity ? prev.rawText : undefined),
        divergenceNote: next.divergenceNote ?? prev.divergenceNote,
        contradictsId: next.contradictsId,
        contradictionNote: next.contradictionNote,
        updatedAt: nowIso,
      };
    } else {
      base.push(next);
    }
  }
  // CONTR-05 (auditoria sobre 7896d20): saneamento de duplicados
  // PRÉ-EXISTENTES. O merge acima reconcilia apenas o PRIMEIRO registro
  // ativo de cada alvo; estados já afetados por duplicações antigas (ex.:
  // ovo como alergia E como preferência, ambos confirmados) mantinham os
  // dois registros vivos para sempre. Aqui, por alvo normalizado, sobra UM
  // registro canônico ativo — o de maior proteção (confirmado > pendente;
  // alergia > intolerância > demais; protectiveSafetyHold conta) — e os
  // demais são retraídos com nota de mescla (o histórico é preservado,
  // nada é apagado). O canônico herda o protectiveSafetyHold de qualquer
  // duplicado.
  const rankRestriction = (item: FoodRestrictionItem): number =>
    (item.status === 'confirmed' ? 4 : item.status === 'pending_clarification' ? 2 : 0) +
    (item.classification === 'allergy' ? 3 : item.classification === 'intolerance' ? 2 : 0) +
    (item.protectiveSafetyHold ? 1 : 0);
  const canonicalIdxByTarget = new Map<string, number>();
  const holdByTarget = new Map<string, boolean>();
  base.forEach((item, i) => {
    if (item.status === 'retracted') return;
    holdByTarget.set(item.normalizedTarget, Boolean(holdByTarget.get(item.normalizedTarget) || item.protectiveSafetyHold));
    const current = canonicalIdxByTarget.get(item.normalizedTarget);
    if (current === undefined || rankRestriction(item) > rankRestriction(base[current])) {
      canonicalIdxByTarget.set(item.normalizedTarget, i);
    }
  });
  return base.map((item, i) => {
    if (item.status === 'retracted') return item;
    const canonicalIdx = canonicalIdxByTarget.get(item.normalizedTarget);
    if (canonicalIdx === i) {
      return holdByTarget.get(item.normalizedTarget) && !item.protectiveSafetyHold
        ? { ...item, protectiveSafetyHold: true, updatedAt: nowIso }
        : item;
    }
    return {
      ...item,
      status: 'retracted' as const,
      divergenceNote:
        item.divergenceNote ?? 'Registro duplicado mesclado ao registro canônico do mesmo alimento (reconciliação CONTR-05).',
      updatedAt: nowIso,
    };
  });
}

export function isProtectedHealthRestriction(
  item: Pick<FoodRestrictionItem, 'classification' | 'protectiveSafetyHold' | 'clinicalUncertainty'>,
): boolean {
  return (
    item.classification === 'allergy' ||
    item.classification === 'intolerance' ||
    Boolean(item.protectiveSafetyHold) ||
    item.clinicalUncertainty === 'reported_severe_reaction_unconfirmed'
  );
}

export function resolveFoodRestrictionClarificationDetailed(params: {
  existing: readonly FoodRestrictionItem[] | undefined;
  restrictionId: string;
  action: 'confirm' | 'retract';
  resolvedTarget?: string;
  classification?: FoodRestrictionClassification;
  /**
   * Required to retract any health/protective restriction (allergy, intolerance, protectiveSafetyHold).
   * Prevents ambiguous model interpretations or unconfirmed calls from silently erasing a safety hold.
   */
  explicitConfirmation?: boolean;
  retractionReason?: string;
  nowIso?: string;
}): {
  ok: boolean;
  items: FoodRestrictionItem[];
  blockedReason?: string;
} {
  const nowIso = params.nowIso ?? new Date().toISOString();
  const base = Array.isArray(params.existing) ? params.existing.map((item) => ({ ...item })) : [];
  const target = base.find((r) => r.id === params.restrictionId);
  if (!target) {
    return { ok: false, items: base, blockedReason: 'Restrição alimentar não encontrada.' };
  }

  if (params.action === 'retract') {
    const protectedHealth = isProtectedHealthRestriction(target);
    const cleanReason = params.retractionReason?.trim() ?? '';
    if (protectedHealth && (!params.explicitConfirmation || cleanReason.length < 3)) {
      // Fail-closed: preserve protective safety hold until the user explicitly confirms retraction!
      target.protectiveSafetyHold = true;
      target.contradictionNote =
        'Retratação de restrição de saúde/proteção preventiva exige confirmação explícita do usuário.';
      target.updatedAt = nowIso;
      return {
        ok: false,
        items: base,
        blockedReason: `A restrição "${target.rawText}" está sob proteção de segurança alimentar (${target.classification}) e não pode ser removida sem confirmação explícita e motivo declarado pelo usuário.`,
      };
    }

    target.status = 'retracted';
    target.retractedAt = nowIso;
    target.protectiveSafetyHold = undefined;
    target.retractionReason = cleanReason || target.retractionReason;
    target.updatedAt = nowIso;
    if (target.contradictsId) {
      const partner = base.find((r) => r.id === target.contradictsId);
      if (partner && partner.status === 'pending_clarification' && partner.classification !== 'unknown') {
        partner.status = 'confirmed';
        partner.contradictsId = undefined;
        partner.contradictionNote = undefined;
        partner.updatedAt = nowIso;
      }
    }
    return { ok: true, items: base };
  }

  const nextTarget = params.resolvedTarget?.trim()
    ? (matchKnownFoodTarget(normalizeText(params.resolvedTarget.trim()))?.canonical ??
      normalizeText(params.resolvedTarget.trim()))
    : target.normalizedTarget;
  target.normalizedTarget = nextTarget;
  const targetMatch = matchKnownFoodTarget(nextTarget);
  if (targetMatch) {
    target.allergenCategory = targetMatch.allergenCategory;
  }
  if (params.classification) {
    // Prevent silent downgrade of a severe-reaction protective hold to casual preference without explicit confirmation
    const isDowngradeFromProtected =
      isProtectedHealthRestriction(target) &&
      params.classification === 'preference' &&
      !params.explicitConfirmation;
    if (!isDowngradeFromProtected) {
      target.classification = params.classification;
    }
  } else if (target.classification === 'unknown') {
    target.classification = 'preference';
  }
  target.status = 'confirmed';
  target.contradictionNote = undefined;
  target.updatedAt = nowIso;

  if (target.contradictsId) {
    const partner = base.find((r) => r.id === target.contradictsId);
    if (partner) {
      partner.status = 'retracted';
      partner.retractedAt = nowIso;
      partner.updatedAt = nowIso;
    }
    target.contradictsId = undefined;
  }

  return { ok: true, items: base };
}

export function resolveFoodRestrictionClarification(params: {
  existing: readonly FoodRestrictionItem[] | undefined;
  restrictionId: string;
  action: 'confirm' | 'retract';
  resolvedTarget?: string;
  classification?: FoodRestrictionClassification;
  explicitConfirmation?: boolean;
  retractionReason?: string;
  nowIso?: string;
}): FoodRestrictionItem[] {
  return resolveFoodRestrictionClarificationDetailed(params).items;
}

export function getConfirmedFoodRestrictions(
  items: readonly FoodRestrictionItem[] | undefined,
): FoodRestrictionItem[] {
  if (!Array.isArray(items)) return [];
  return items.filter((r) => r.status === 'confirmed');
}

export function getPendingFoodClarifications(
  items: readonly FoodRestrictionItem[] | undefined,
): FoodRestrictionItem[] {
  if (!Array.isArray(items)) return [];
  return items.filter((r) => r.status === 'pending_clarification');
}

/**
 * Deterministic complete list of ALL confirmed restrictions (never top-k truncated)
 * plus active FOOD_CONSTRAINT/FOOD_EXCLUSION operational facts & calibration string.
 * Emits clean canonical tokens (preserving exact milk_protein vs lactose separation).
 */
export function collectAllConfirmedFoodExclusions(state: GutoState): string[] {
  const tokens: string[] = [];
  const activeProtectedRestrictions = (state.foodRestrictions ?? []).filter(
    (r) => r.status === 'confirmed' || (r.status === 'pending_clarification' && r.protectiveSafetyHold),
  );
  for (const r of activeProtectedRestrictions) {
    if (r.normalizedTarget) tokens.push(r.normalizedTarget);
    if (
      r.allergenCategory &&
      r.allergenCategory !== 'specific_food' &&
      r.allergenCategory !== 'unknown' &&
      r.allergenCategory !== 'ethical'
    ) {
      tokens.push(r.allergenCategory);
    }
  }
  const fromFacts = getActiveOperationalFacts(state.operationalFacts, state.activeDate)
    .filter((f) => f.factType === 'FOOD_CONSTRAINT' || f.factType === 'FOOD_EXCLUSION')
    .flatMap((f) => {
      const extracted: string[] = [];
      const key = f.canonicalKey
        ?.replace(/^(?:food_excl|food_constraint|food):/i, '')
        .replace(/[_-]+/g, ' ')
        .trim();
      if (key) extracted.push(key);
      if (f.value && typeof f.value.target === 'string' && f.value.target.trim()) {
        extracted.push(f.value.target.trim());
      }
      if (f.value && typeof f.value.food === 'string' && f.value.food.trim()) {
        extracted.push(f.value.food.trim());
      }
      if (f.value && typeof f.value.constraint === 'string' && f.value.constraint.trim()) {
        extracted.push(f.value.constraint.trim());
      }
      if (extracted.length === 0 && f.summary) extracted.push(f.summary);
      return extracted;
    });
  const fromCalibration =
    (!state.foodRestrictions || state.foodRestrictions.length === 0) &&
    !state.activation.calibration.eatsEverything &&
    state.activation.calibration.dietaryRestrictions?.trim()
      ? parseNaoComoRestrictions(state.activation.calibration.dietaryRestrictions, 'calibration')
          .filter((r) => r.status === 'confirmed')
          .map((r) => r.normalizedTarget)
      : [];

  return Array.from(new Set([...tokens, ...fromFacts, ...fromCalibration])).filter(Boolean);
}

/**
 * Identifies legacy or mistakenly extracted non-food personal chatter stored as a
 * `pending_clarification` item from chat. NEVER matches confirmed items, known allergens,
 * health/protective holds, allergy/intolerance/symptom text, or short 1-2 word food typos (e.g. "plango").
 */
export function isNonFoodPersonalPendingItem(item: FoodRestrictionItem): boolean {
  if (item.status !== 'pending_clarification') return false;
  if (item.source !== 'chat') return false;
  if (item.protectiveSafetyHold) return false;
  if (item.classification === 'allergy' || item.classification === 'intolerance') return false;
  if (item.allergenCategory && item.allergenCategory !== 'unknown') return false;
  const normRaw = normalizeFoodTokenText(item.rawText || item.normalizedTarget || '');
  if (!normRaw) return true;
  if (matchKnownFoodTarget(normRaw) !== null) return false;
  if (
    ALLERGY_CUE_RE.test(normRaw) ||
    INTOLERANCE_CUE_RE.test(normRaw) ||
    ETHICAL_CUE_RE.test(normRaw) ||
    hasSevereReactionCue(normRaw) ||
    STRONG_DIGESTIVE_REACTION_CUE_RE.test(normRaw) ||
    NEGATIVE_EATING_RE.test(normRaw) ||
    UNCERTAIN_ADVERSE_NARRATIVE_RE.test(normRaw)
  ) {
    return false;
  }
  const words = normRaw.split(/\s+/).filter(Boolean);
  return words.length >= 3;
}

/**
 * Safely remediates already-affected records by retracting non-food personal chatter
 * mistakenly stored as `pending_clarification` without touching any valid allergy or food restriction.
 */
export function sanitizeNonFoodPendingRestrictions(
  items: readonly FoodRestrictionItem[] | undefined,
  nowIso: string = new Date().toISOString(),
): { items: FoodRestrictionItem[]; remediatedCount: number } {
  if (!Array.isArray(items) || items.length === 0) {
    return { items: [], remediatedCount: 0 };
  }
  let remediatedCount = 0;
  const next: FoodRestrictionItem[] = items.map((item) => ({ ...item }));

  // Consolidate a legacy trace qualifier ONLY when there is an UNEQUIVOCAL 1-to-1 link
  // to the exact source declaration (same exact recordedAt + same source, and strictly ONE
  // matching allergen). Generic same source ('chat'), proximity, or list order NEVER suffice.
  const findUnequivocalLinkedAllergen = (traceItem: FoodRestrictionItem): FoodRestrictionItem | undefined => {
    if (!traceItem.recordedAt) return undefined;
    const exactOriginAllergies = next.filter(
      (it) =>
        it.id !== traceItem.id &&
        it.status === 'confirmed' &&
        (it.classification === 'allergy' || it.protectiveSafetyHold) &&
        it.recordedAt === traceItem.recordedAt &&
        it.source === traceItem.source,
    );
    return exactOriginAllergies.length === 1 ? exactOriginAllergies[0] : undefined;
  };

  for (let i = 0; i < next.length; i += 1) {
    const item = next[i];
    if (isNonFoodPersonalPendingItem(item)) {
      remediatedCount += 1;
      next[i] = {
        ...item,
        status: 'retracted',
        retractedAt: item.retractedAt ?? nowIso,
        retractionReason: 'Removido na sanitização: trecho pessoal não alimentar.',
        updatedAt: nowIso,
      };
      continue;
    }
    // Consolidate legacy duplicate trace-only pending item ONLY when unequivocally linked;
    // without a clear link, preserve all confirmed allergies, keep preventive protection active,
    // and ask only which food it refers to.
    if (
      item.status === 'pending_clarification' &&
      (!item.allergenCategory || item.allergenCategory === 'unknown') &&
      isPureTraceQualifierText(item.rawText || item.normalizedTarget)
    ) {
      const linked = findUnequivocalLinkedAllergen(item);
      if (linked) {
        linked.protectiveSafetyHold = true;
        linked.reportedSymptomNote = appendTraceQualifierNote(
          linked.reportedSymptomNote,
          item.rawText || item.normalizedTarget,
        );
        linked.updatedAt = nowIso;
        remediatedCount += 1;
        next[i] = {
          ...item,
          status: 'retracted',
          retractedAt: item.retractedAt ?? nowIso,
          retractionReason: 'Qualificador de traços consolidado na restrição alimentar principal.',
          updatedAt: nowIso,
        };
      } else {
        const traceLabel = (item.rawText || item.normalizedTarget).trim();
        next[i] = {
          ...item,
          protectiveSafetyHold: true,
          contradictionNote: `Proteção preventiva ativa para "${traceLabel}" — confirme a qual alimento essa restrição se refere.`,
        };
      }
    }
  }
  return { items: next, remediatedCount };
}

export function hasMaterialPendingFoodSafetyBlock(state: GutoState): {
  blocked: boolean;
  pendingItems: FoodRestrictionItem[];
} {
  const sanitized = sanitizeNonFoodPendingRestrictions(state.foodRestrictions).items;
  const pendingItems = getPendingFoodClarifications(sanitized);
  return {
    blocked: pendingItems.length > 0,
    pendingItems,
  };
}

