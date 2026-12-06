import type { GoogleGenAI } from '@google/genai';
import { normalizeText } from './guto-training-kb';
import type {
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
    pendingFoodClarifications?: Array<{
      id: string;
      rawText: string;
      classification: string;
      contradictionNote?: string;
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

  const structuredRestrictions = Array.isArray(params.state.foodRestrictions)
    ? params.state.foodRestrictions
    : [];
  const confirmedStructured = getConfirmedFoodRestrictions(structuredRestrictions);
  const pendingClarifications = getPendingFoodClarifications(structuredRestrictions);

  const mergedNutritionConstraints = Array.from(
    new Set([
      ...nutritionConstraintsAndExclusions,
      ...confirmedStructured.map(
        (r) => `[${r.classification.toUpperCase()}] ${r.normalizedTarget} (${r.rawText})`,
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
// =========================================================================

const KNOWN_FOOD_TARGETS: ReadonlyArray<{ canonical: string; aliases: readonly string[]; group?: string }> = [
  { canonical: 'lactose', aliases: ['lactose', 'leite', 'laticinio', 'laticinios', 'latte', 'lattosio', 'dairy', 'milk', 'derivados do leite', 'queijo', 'queijos', 'formaggio', 'cheese', 'manteiga', 'burro', 'butter', 'iogurte', 'yogurt', 'requeijao', 'creme de leite', 'whey'], group: 'dairy' },
  { canonical: 'gluten', aliases: ['gluten', 'trigo', 'farinha de trigo', 'cevada', 'centeio', 'celiaco', 'celiaca', 'celiac', 'glutine', 'wheat'], group: 'gluten' },
  { canonical: 'ovo', aliases: ['ovo', 'ovos', 'uova', 'uovo', 'egg', 'eggs', 'clara', 'gema'], group: 'animal_egg' },
  { canonical: 'soja', aliases: ['soja', 'tofu', 'soia', 'soy', 'edamame', 'shoyu'], group: 'soy' },
  { canonical: 'amendoim', aliases: ['amendoim', 'arachidi', 'peanut', 'peanuts', 'pasta de amendoim', 'peanut butter'], group: 'nuts' },
  { canonical: 'oleaginosas', aliases: ['castanha', 'castanhas', 'nozes', 'amendoa', 'amendoas', 'avela', 'pistache', 'macadamia', 'noci', 'mandorle', 'nuts', 'almond', 'almonds', 'walnut', 'cashew'], group: 'nuts' },
  { canonical: 'frutos do mar', aliases: ['frutos do mar', 'camarao', 'lagosta', 'lula', 'polvo', 'marisco', 'mariscos', 'ostra', 'mexilhao', 'caranguejo', 'siri', 'shellfish', 'shrimp', 'seafood', 'crostacei', 'gamberi'], group: 'seafood' },
  { canonical: 'peixe', aliases: ['peixe', 'peixes', 'pesce', 'fish', 'tilapia', 'salmao', 'salmone', 'salmon', 'atum', 'tonno', 'tuna', 'bacalhau', 'sardinha', 'merluza', 'pescada'], group: 'fish' },
  { canonical: 'tilapia', aliases: ['tilapia'], group: 'fish' },
  { canonical: 'salmao', aliases: ['salmao', 'salmone', 'salmon'], group: 'fish' },
  { canonical: 'atum', aliases: ['atum', 'tonno', 'tuna'], group: 'fish' },
  { canonical: 'frango', aliases: ['frango', 'peito de frango', 'pollo', 'chicken', 'ave', 'aves', 'peru', 'tacchino', 'turkey'], group: 'meat' },
  { canonical: 'carne vermelha', aliases: ['carne vermelha', 'carne bovina', 'boi', 'bovina', 'patinho', 'bife', 'manzo', 'beef', 'red meat', 'carne', 'bresaola', 'cordeiro'], group: 'meat' },
  { canonical: 'porco', aliases: ['porco', 'suino', 'carne de porco', 'bacon', 'presunto', 'linguica', 'maiale', 'pork', 'prosciutto', 'ham'], group: 'meat' },
  { canonical: 'feijao', aliases: ['feijao', 'feijoes', 'fagioli', 'beans', 'feijao preto', 'feijao carioca'], group: 'legume' },
  { canonical: 'lentilha', aliases: ['lentilha', 'lentilhas', 'lenticchie', 'lentils'], group: 'legume' },
  { canonical: 'grao de bico', aliases: ['grao de bico', 'grao-de-bico', 'ceci', 'chickpeas', 'homus', 'hummus'], group: 'legume' },
  { canonical: 'ervilha', aliases: ['ervilha', 'ervilhas', 'piselli', 'peas'], group: 'legume' },
  { canonical: 'arroz', aliases: ['arroz', 'arroz branco', 'arroz integral', 'riso', 'rice'], group: 'grain' },
  { canonical: 'aveia', aliases: ['aveia', 'avena', 'oats', 'oatmeal'], group: 'grain' },
  { canonical: 'pao', aliases: ['pao', 'pao integral', 'pane', 'bread'], group: 'grain' },
  { canonical: 'macarrao', aliases: ['macarrao', 'massa', 'pasta', 'espaguete'], group: 'grain' },
  { canonical: 'batata', aliases: ['batata', 'batata inglesa', 'patate', 'potato', 'potatoes'], group: 'tuber' },
  { canonical: 'batata-doce', aliases: ['batata doce', 'batata-doce', 'patata dolce', 'sweet potato'], group: 'tuber' },
  { canonical: 'mandioca', aliases: ['mandioca', 'aipim', 'macaxeira', 'tapioca', 'cassava'], group: 'tuber' },
  { canonical: 'brocolis', aliases: ['brocolis', 'broccoli'], group: 'veg' },
  { canonical: 'couve-flor', aliases: ['couve flor', 'couve-flor', 'cauliflower', 'cavolfiore'], group: 'veg' },
  { canonical: 'espinafre', aliases: ['espinafre', 'spinaci', 'spinach'], group: 'veg' },
  { canonical: 'tomate', aliases: ['tomate', 'tomates', 'pomodoro', 'pomodori', 'tomato', 'tomatoes'], group: 'veg' },
  { canonical: 'cebola', aliases: ['cebola', 'cipolla', 'onion'], group: 'veg' },
  { canonical: 'alho', aliases: ['alho', 'aglio', 'garlic'], group: 'veg' },
  { canonical: 'pimentao', aliases: ['pimentao', 'peperone', 'bell pepper'], group: 'veg' },
  { canonical: 'berinjela', aliases: ['berinjela', 'melanzana', 'eggplant'], group: 'veg' },
  { canonical: 'abobrinha', aliases: ['abobrinha', 'zucchine', 'zucchini'], group: 'veg' },
  { canonical: 'cenoura', aliases: ['cenoura', 'carota', 'carrot'], group: 'veg' },
  { canonical: 'beterraba', aliases: ['beterraba', 'barbabietola', 'beet'], group: 'veg' },
  { canonical: 'pepino', aliases: ['pepino', 'cetriolo', 'cucumber'], group: 'veg' },
  { canonical: 'cogumelo', aliases: ['cogumelo', 'cogumelos', 'champignon', 'funghi', 'mushroom', 'mushrooms'], group: 'veg' },
  { canonical: 'coentro', aliases: ['coentro', 'coriandolo', 'cilantro'], group: 'herb' },
  { canonical: 'pimenta', aliases: ['pimenta', 'peperoncino', 'pepper', 'spicy', 'apimentado'], group: 'herb' },
  { canonical: 'banana', aliases: ['banana', 'bananas'], group: 'fruit' },
  { canonical: 'maca', aliases: ['maca', 'macas', 'mela', 'apple', 'apples'], group: 'fruit' },
  { canonical: 'abacate', aliases: ['abacate', 'avocado'], group: 'fruit' },
  { canonical: 'mamao', aliases: ['mamao', 'papaya'], group: 'fruit' },
  { canonical: 'morango', aliases: ['morango', 'fragole', 'strawberry'], group: 'fruit' },
  { canonical: 'abacaxi', aliases: ['abacaxi', 'ananas', 'pineapple'], group: 'fruit' },
  { canonical: 'laranja', aliases: ['laranja', 'arancia', 'orange'], group: 'fruit' },
  { canonical: 'melancia', aliases: ['melancia', 'anguria', 'watermelon'], group: 'fruit' },
  { canonical: 'uva', aliases: ['uva', 'uvas', 'grapes'], group: 'fruit' },
  { canonical: 'kiwi', aliases: ['kiwi'], group: 'fruit' },
  { canonical: 'manga', aliases: ['manga', 'mango'], group: 'fruit' },
  { canonical: 'mel', aliases: ['mel', 'miele', 'honey'], group: 'sweetener' },
  { canonical: 'acucar', aliases: ['acucar', 'zucchero', 'sugar', 'doces'], group: 'sweetener' },
  { canonical: 'cafeina', aliases: ['cafe', 'cafeina', 'caffe', 'coffee', 'caffeine'], group: 'beverage' },
  { canonical: 'alcool', aliases: ['alcool', 'alcol', 'alcohol', 'vinho', 'cerveja'], group: 'beverage' },
  { canonical: 'azeite', aliases: ['azeite', 'azeite de oliva', 'olio', 'olive oil', 'azeitona', 'azeitonas'], group: 'fat' },
  { canonical: 'gergelim', aliases: ['gergelim', 'sesamo', 'sesame'], group: 'seed' },
  { canonical: 'mostarda', aliases: ['mostarda', 'senape', 'mustard'], group: 'condiment' },
  { canonical: 'milho', aliases: ['milho', 'mais', 'corn'], group: 'grain' },
  { canonical: 'caju', aliases: ['caju', 'castanha de caju', 'cashew'], group: 'nuts' },
  { canonical: 'nozes', aliases: ['noz', 'nozes', 'noci', 'walnut', 'walnuts', 'castanha', 'castanhas', 'castanha do para', 'amendoa', 'amendoas', 'mandorle', 'almond', 'almonds', 'avela', 'pistache', 'macadamia', 'oleaginosas'], group: 'nuts' },
  { canonical: 'quiabo', aliases: ['quiabo', 'okra'], group: 'veg' },
  { canonical: 'jilo', aliases: ['jilo', 'scarlet eggplant'], group: 'veg' },
  { canonical: 'chuchu', aliases: ['chuchu', 'chayote'], group: 'veg' },
  { canonical: 'abobora', aliases: ['abobora', 'moranga', 'zucca', 'pumpkin', 'squash'], group: 'veg' },
  { canonical: 'repolho', aliases: ['repolho', 'cavolo', 'cabbage'], group: 'veg' },
  { canonical: 'couve', aliases: ['couve', 'couve manteiga', 'kale'], group: 'veg' },
  { canonical: 'alface', aliases: ['alface', 'lattuga', 'lettuce', 'rucula', 'agriao'], group: 'veg' },
  { canonical: 'vagem', aliases: ['vagem', 'fagiolini', 'green beans', 'palmito', 'aspargo', 'aspargos', 'alcachofra', 'rabanete'], group: 'veg' },
  { canonical: 'inhame', aliases: ['inhame', 'cara', 'yam'], group: 'tuber' },
  { canonical: 'figo', aliases: ['figo', 'figos', 'fichi', 'fig', 'figs'], group: 'fruit' },
  { canonical: 'pera', aliases: ['pera', 'peras', 'pear', 'pears', 'pessego', 'ameixa', 'goiaba', 'maracuja', 'caqui', 'limao', 'tangerina', 'mexerica', 'melao', 'coco', 'cereja', 'amora', 'mirtilo', 'framboesa'], group: 'fruit' },
  { canonical: 'chocolate', aliases: ['chocolate', 'cacau', 'cioccolato', 'cocoa'], group: 'sweetener' },
  { canonical: 'sementes', aliases: ['chia', 'linhaca', 'semente de girassol', 'semente de abobora', 'quinoa'], group: 'seed' },
  { canonical: 'salsa', aliases: ['salsa', 'salsinha', 'cebolinha', 'cheiro verde', 'manjericao', 'hortela', 'gengibre', 'canela'], group: 'herb' },
  { canonical: 'figado', aliases: ['figado', 'miudos', 'visceras', 'fegato', 'liver'], group: 'meat' },
  { canonical: 'vegano', aliases: ['vegano', 'vegana', 'vegan', '100% vegetal', 'plant based', 'plant-based'], group: 'ethical_vegan' },
  { canonical: 'vegetariano', aliases: ['vegetariano', 'vegetariana', 'vegetarian', 'sem carne', 'nao como carne'], group: 'ethical_vegetarian' },
  { canonical: 'pescetariano', aliases: ['pescetariano', 'pescetariana', 'pescatarian'], group: 'ethical_pescatarian' },
  { canonical: 'halal', aliases: ['halal'], group: 'ethical_halal' },
  { canonical: 'kosher', aliases: ['kosher'], group: 'ethical_kosher' },
];

const ALLERGY_CUE_RE = /\b(alergia|alergico|alergica|anafilax|allergia|allergico|allergy|allergic)\b/i;
const INTOLERANCE_CUE_RE = /\b(intolerancia|intolerante|intolleranza|intollerante|intolerance|intolerant|celiaco|celiaca|celiac|sem lactose|senza lattosio|lactose[- ]free|sem gluten|senza glutine|gluten[- ]free)\b/i;
const ETHICAL_CUE_RE = /\b(vegano|vegana|vegan|vegetariano|vegetariana|vegetarian|pescetariano|pescatarian|halal|kosher|religiao|etica|etico)\b/i;
const POSITIVE_CONSUMPTION_RE = /\b(mas como|porem como|adoro|gosto muito de|como todo dia|consumo|i eat|i love|mangio)\b/i;

function matchKnownFoodTarget(fragmentNorm: string): { canonical: string; group?: string } | null {
  // Strip leading descriptive qualifiers before matching
  const cleaned = fragmentNorm
    .replace(/\b(alergia a|alergia ao|alergia de|alergico a|alergica a|intolerancia a|intolerancia ao|intolerante a|nao como|nao gosto de|odeio|evito|sem|zero|no|without|senza|allergy to|allergic to|intolerant to|mas como|porem como|adoro|gosto de|consumo)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!cleaned) return null;

  // Prefer longest alias match (exact token or whole-phrase containment)
  let best: { canonical: string; group?: string; len: number } | null = null;
  for (const entry of KNOWN_FOOD_TARGETS) {
    for (const alias of entry.aliases) {
      const aNorm = normalizeText(alias);
      const regex = new RegExp(`(^|\\s)${aNorm.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(\\s|$)`);
      if (cleaned === aNorm || regex.test(cleaned) || regex.test(fragmentNorm)) {
        if (!best || aNorm.length > best.len) {
          best = { canonical: entry.canonical, group: entry.group, len: aNorm.length };
        }
      }
    }
  }
  return best ? { canonical: best.canonical, group: best.group } : null;
}

function makeRestrictionId(normalizedTarget: string, idx: number): string {
  const slug = normalizedTarget.replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 28) || 'item';
  return `fr-${slug}-${idx}`;
}

/**
 * Parses the single visible "NÃO COMO" field (or chat food-restriction text) into
 * structured individual FoodRestrictionItem entries:
 * - Supports 20+ simultaneous items with zero truncation.
 * - Classifies allergy / intolerance / ethical / preference / unknown.
 * - Unknown terms (e.g. "plango") become `pending_clarification` (NEVER guessed as "frango").
 * - Contradictions (e.g. "vegano" + "como frango", or "alergia a leite" + "adoro iogurte")
 *   are flagged explicitly as `pending_clarification` with `contradictsId` & `contradictionNote`.
 */
export function parseNaoComoRestrictions(
  rawInput: string,
  source: FoodRestrictionItem['source'] = 'calibration',
  nowIso: string = new Date().toISOString(),
): FoodRestrictionItem[] {
  const trimmed = rawInput.trim();
  if (!trimmed) return [];

  // Split by comma, semicolon, newline, slash, or Portuguese/English/Italian conjunctions between list items
  const rawSegments = trimmed
    .split(/[\n,;/]+|\s+\be\b\s+|\s+\band\b\s+|\s+\bed\b\s+/i)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);

  const items: FoodRestrictionItem[] = [];
  const positiveMentions: Array<{ rawText: string; canonical: string; group?: string }> = [];
  const seenTargets = new Set<string>();

  for (let i = 0; i < rawSegments.length; i += 1) {
    const seg = rawSegments[i];
    const norm = normalizeText(seg);
    if (!norm) continue;

    // Check if the segment expresses a POSITIVE consumption statement (potential contradiction!)
    if (POSITIVE_CONSUMPTION_RE.test(norm)) {
      const posMatch = matchKnownFoodTarget(norm);
      if (posMatch) {
        positiveMentions.push({ rawText: seg, canonical: posMatch.canonical, group: posMatch.group });
      }
      continue;
    }

    const matched = matchKnownFoodTarget(norm);
    const hasAllergyCue = ALLERGY_CUE_RE.test(norm);
    const hasIntoleranceCue = INTOLERANCE_CUE_RE.test(norm);
    const hasEthicalCue = ETHICAL_CUE_RE.test(norm);

    if (!matched) {
      // Unknown / ambiguous token (e.g. "plango"): NEVER guess a known food!
      const unknownTarget = norm
        .replace(/\b(alergia a|intolerancia a|nao como|nao gosto de|sem|no)\b/g, ' ')
        .replace(/\s+/g, ' ')
        .trim() || norm;
      const key = `unknown:${unknownTarget}`;
      if (seenTargets.has(key)) continue;
      seenTargets.add(key);

      const classification: FoodRestrictionClassification = hasAllergyCue
        ? 'allergy'
        : hasIntoleranceCue
          ? 'intolerance'
          : 'unknown';

      items.push({
        id: makeRestrictionId(unknownTarget, i + 1),
        rawText: seg,
        normalizedTarget: unknownTarget,
        classification,
        status: 'pending_clarification',
        contradictionNote: `Termo "${seg}" não reconhecido com segurança — precisa esclarecer antes de assumir.`,
        source,
        recordedAt: nowIso,
      });
      continue;
    }

    let classification: FoodRestrictionClassification = 'preference';
    if (hasAllergyCue) {
      classification = 'allergy';
    } else if (hasIntoleranceCue || matched.canonical === 'lactose' || matched.canonical === 'gluten') {
      classification = matched.canonical === 'lactose' || matched.canonical === 'gluten' || hasIntoleranceCue
        ? 'intolerance'
        : 'preference';
    } else if (hasEthicalCue || matched.group?.startsWith('ethical_')) {
      classification = 'ethical';
    }

    const dedupKey = `known:${matched.canonical}`;
    if (seenTargets.has(dedupKey)) {
      // Upgrade severity if repeated with stronger cue (e.g. preference -> allergy)
      const prev = items.find((it) => it.normalizedTarget === matched.canonical && it.status !== 'retracted');
      if (prev && classification === 'allergy' && prev.classification !== 'allergy') {
        prev.classification = 'allergy';
        prev.rawText = `${prev.rawText}; ${seg}`;
      }
      continue;
    }
    seenTargets.add(dedupKey);

    items.push({
      id: makeRestrictionId(matched.canonical, i + 1),
      rawText: seg,
      normalizedTarget: matched.canonical,
      classification,
      status: 'confirmed',
      source,
      recordedAt: nowIso,
    });
  }

  // Detect contradictions between negative restrictions and positive consumption statements
  for (const pos of positiveMentions) {
    const conflicting = items.find((it) => {
      if (it.status === 'retracted') return false;
      if (it.normalizedTarget === pos.canonical) return true;
      if (it.normalizedTarget === 'vegano' && (pos.group === 'meat' || pos.group === 'fish' || pos.group === 'seafood' || pos.group === 'dairy' || pos.group === 'animal_egg')) {
        return true;
      }
      if (it.normalizedTarget === 'vegetariano' && (pos.group === 'meat' || pos.group === 'fish' || pos.group === 'seafood')) {
        return true;
      }
      if (it.normalizedTarget === 'lactose' && pos.group === 'dairy') return true;
      if (it.normalizedTarget === 'peixe' && pos.group === 'fish') return true;
      return false;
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
      base[idx] = {
        ...base[idx],
        rawText: next.rawText,
        classification: next.classification,
        status: next.status,
        contradictsId: next.contradictsId,
        contradictionNote: next.contradictionNote,
        updatedAt: nowIso,
      };
    } else {
      base.push(next);
    }
  }
  return base;
}

export function resolveFoodRestrictionClarification(params: {
  existing: readonly FoodRestrictionItem[] | undefined;
  restrictionId: string;
  action: 'confirm' | 'retract';
  resolvedTarget?: string;
  classification?: FoodRestrictionClassification;
  nowIso?: string;
}): FoodRestrictionItem[] {
  const nowIso = params.nowIso ?? new Date().toISOString();
  const base = Array.isArray(params.existing) ? params.existing.map((item) => ({ ...item })) : [];
  const target = base.find((r) => r.id === params.restrictionId);
  if (!target) return base;

  if (params.action === 'retract') {
    target.status = 'retracted';
    target.retractedAt = nowIso;
    target.updatedAt = nowIso;
    // Also clear contradiction marker on partner item if any
    if (target.contradictsId) {
      const partner = base.find((r) => r.id === target.contradictsId);
      if (partner && partner.status === 'pending_clarification' && partner.classification !== 'unknown') {
        partner.status = 'confirmed';
        partner.contradictsId = undefined;
        partner.contradictionNote = undefined;
        partner.updatedAt = nowIso;
      }
    }
    return base;
  }

  const nextTarget = params.resolvedTarget?.trim()
    ? normalizeText(params.resolvedTarget.trim())
    : target.normalizedTarget;
  target.normalizedTarget = nextTarget;
  if (params.classification) {
    target.classification = params.classification;
  } else if (target.classification === 'unknown') {
    target.classification = 'preference';
  }
  target.status = 'confirmed';
  target.contradictionNote = undefined;
  target.updatedAt = nowIso;

  // If this item contradicted a positive-consumption placeholder, retract the placeholder
  if (target.contradictsId) {
    const partner = base.find((r) => r.id === target.contradictsId);
    if (partner) {
      partner.status = 'retracted';
      partner.retractedAt = nowIso;
      partner.updatedAt = nowIso;
    }
    target.contradictsId = undefined;
  }

  return base;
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
 */
export function collectAllConfirmedFoodExclusions(state: GutoState): string[] {
  const fromStructured = getConfirmedFoodRestrictions(state.foodRestrictions).map(
    (r) => `${r.normalizedTarget} ${r.rawText}`.trim(),
  );
  const fromFacts = getActiveOperationalFacts(state.operationalFacts, state.activeDate)
    .filter((f) => f.factType === 'FOOD_CONSTRAINT' || f.factType === 'FOOD_EXCLUSION')
    .map((f) => f.summary);
  const fromCalibration =
    !state.activation.calibration.eatsEverything && state.activation.calibration.dietaryRestrictions?.trim()
      ? parseNaoComoRestrictions(state.activation.calibration.dietaryRestrictions, 'calibration')
          .filter((r) => r.status === 'confirmed')
          .map((r) => r.normalizedTarget)
      : [];

  return Array.from(new Set([...fromStructured, ...fromFacts, ...fromCalibration])).filter(Boolean);
}

export function hasMaterialPendingFoodSafetyBlock(state: GutoState): {
  blocked: boolean;
  pendingItems: FoodRestrictionItem[];
} {
  const pendingItems = getPendingFoodClarifications(state.foodRestrictions);
  return {
    blocked: pendingItems.length > 0,
    pendingItems,
  };
}

