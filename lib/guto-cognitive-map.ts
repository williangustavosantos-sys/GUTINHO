import { type GoogleGenAI, ThinkingLevel } from '@google/genai';
import { getActiveMemories, getMemoriesNeedingFollowUp } from './guto-engine';
import {
  cosineSimilarity,
  createGeminiEmbeddingClient,
  embedTextsWithClient,
  getActiveOperationalFacts,
} from './guto-memory';
import type {
  GutoEmbeddingClient,
  GutoStructuredRunner,
} from './guto-model-provider';
import {
  buildBm25RankedIds,
  canonicalizeEntity,
  fuseReciprocalRank,
  inferScopedDomainsHint,
  traverseKnowledgeGraph1Hop,
} from './guto-cognitive-engines';
import type { SqliteFtsMatch } from './guto-sqlite';
import type {
  CognitiveAssimilationState,
  CognitiveDomain,
  CognitiveEpisode,
  CognitiveLearning,
  CognitiveLearningStatus,
  CognitiveMapState,
  CognitiveTemporalEdge,
  GutoState,
} from './guto-types';

const COGNITIVE_MODEL_PRIMARY = 'gemini-3.1-flash-lite';
const COGNITIVE_MODEL_FALLBACK = 'gemini-4-hydrogen';

const DEFAULT_MAX_BATCH_SIZE = 20;
const DEFAULT_STALE_CLAIM_MS = 5 * 60 * 1000;
const SAME_DAY_RAPID_DUP_MS = 5 * 60 * 1000;
const MIN_LEXICAL_RELEVANCE = 0.16;
const MIN_SEMANTIC_RELEVANCE = 0.48;

/**
 * Pure phatic greetings and empty acknowledgements (PT-BR / IT-IT / EN-US).
 * Short substantive messages ("Dormi mal.", "Joelho doeu", "Viajo sexta", "Odeio peixe")
 * are NEVER filtered by length — only genuine zero-content phatics are skipped.
 */
const PHATIC_ONLY_PATTERNS = [
  /^(oi|ola|opa|eai|e ai|fala|salve|bom dia|boa tarde|boa noite|tudo bem|tudo certo|td bem|blz|beleza|ok|okay|valeu|obrigado|obrigada|vlw|show|top|perfeito|combinado|sim|nao|claro|certo|entendi|entendido|ta|ta bom|beleza|haha|hahaha|kkk+|rsrs+|hi|hello|hey|sup|good morning|good afternoon|good evening|thanks|thank you|thx|sure|yes|no|yep|nope|cool|nice|great|got it|ciao|ehi|buongiorno|buonasera|grazie|va bene|perfetto|si|certo|capito)(\s+guto)?$/i,
];

const STOPWORDS = new Set([
  'que', 'com', 'para', 'pra', 'por', 'uma', 'uns', 'umas', 'dos', 'das', 'nos', 'nas', 'meu', 'minha',
  'meus', 'minhas', 'seu', 'sua', 'seus', 'suas', 'isso', 'essa', 'esse', 'aqui', 'ali', 'hoje', 'agora',
  'sobre', 'esta', 'este', 'estou', 'esta', 'estava', 'muito', 'muita', 'mais', 'menos', 'como', 'quando',
  'onde', 'qual', 'quais', 'faco', 'fazer', 'fez', 'foi', 'ser', 'ter', 'tem', 'tenho', 'novo', 'nova',
  'the', 'and', 'for', 'with', 'how', 'what', 'when', 'where', 'this', 'that', 'have', 'has', 'was',
  'are', 'not', 'but', 'just', 'very', 'from', 'about', 'today', 'now',
  'che', 'con', 'per', 'una', 'uno', 'mio', 'mia', 'miei', 'oggi', 'molto', 'come', 'quando', 'dove',
  'sono', 'stato', 'stata', 'questo', 'questa', 'anche', 'ancora',
]);

function normalizeTextBasic(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeTokens(text: string, stripStopwords = true): string[] {
  const raw = normalizeTextBasic(text)
    .split(/\s+/)
    .filter((w) => w.length >= 2);
  if (!stripStopwords) return raw;
  const filtered = raw.filter((w) => w.length >= 3 && !STOPWORDS.has(w));
  return filtered.length > 0 ? filtered : raw.filter((w) => !STOPWORDS.has(w));
}

function tokensLooselyMatch(a: string, b: string): boolean {
  if (a === b) return true;
  const minLen = Math.min(a.length, b.length);
  if (minLen >= 5 && (a.startsWith(b.slice(0, minLen)) || b.startsWith(a.slice(0, minLen)))) {
    return true;
  }
  return false;
}

function jaccardSimilarity(a: string[], b: string[]): number {
  if (a.length === 0 || b.length === 0) return 0;
  const setA = new Set(a);
  const setB = new Set(b);
  let inter = 0;
  for (const tok of setA) {
    if (setB.has(tok)) inter += 1;
  }
  const union = setA.size + setB.size - inter;
  return union === 0 ? 0 : inter / union;
}

/**
 * Stem-aware directional relevance score (0..1) suitable for PT-BR / IT-IT / EN-US.
 * Returns 0 when query and candidate share zero substantive terms.
 */
function directionalLexicalRelevance(queryTokens: string[], candidateTokens: string[]): number {
  if (queryTokens.length === 0 || candidateTokens.length === 0) return 0;
  let qHits = 0;
  for (const q of queryTokens) {
    if (candidateTokens.some((c) => tokensLooselyMatch(q, c))) {
      qHits += 1;
    }
  }
  if (qHits === 0) return 0;
  let cHits = 0;
  for (const c of candidateTokens) {
    if (queryTokens.some((q) => tokensLooselyMatch(q, c))) {
      cHits += 1;
    }
  }
  const queryCoverage = qHits / queryTokens.length;
  const candCoverage = cHits / candidateTokens.length;
  // Blend query coverage (primary) with candidate specificity so short focused messages match cleanly
  return Number((queryCoverage * 0.72 + candCoverage * 0.28).toFixed(4));
}

/**
 * Backwards-compatible assimilation state accessor (NativeAgent OWED -> MEANT -> LIVED / REFUSED).
 */
export function getEpisodeAssimilationState(ep: CognitiveEpisode): CognitiveAssimilationState {
  if (ep.assimilationState) return ep.assimilationState;
  return ep.consolidated ? 'LIVED' : 'OWED';
}

export function countPendingOwedEpisodes(episodes: readonly CognitiveEpisode[]): number {
  return episodes.filter((e) => !e.retracted && getEpisodeAssimilationState(e) === 'OWED').length;
}

export function createEmptyCognitiveMap(): CognitiveMapState {
  return {
    episodes: [],
    learnings: [],
    relations: [],
    pendingConsolidationCount: 0,
  };
}

export function ensureCognitiveMap(state: GutoState): CognitiveMapState {
  if (state.cognitiveMap) return state.cognitiveMap;
  return createEmptyCognitiveMap();
}

/**
 * Rejects ONLY empty strings, punctuation/emoji-only messages, and pure phatic greetings.
 * Short high-signal statements ("Dormi mal.", "Joelho doeu", "Viajo sexta", "Odeio peixe")
 * return FALSE so they are ALWAYS captured as OWED experiences.
 */
export function isCognitiveLowSignalMessage(rawText: string): boolean {
  const norm = normalizeTextBasic(rawText);
  if (norm.length < 3) return true;
  if (!/[a-z]/.test(norm)) return true;
  const withoutDirectAddress = norm.replace(/\bguto\b/g, ' ').replace(/\s+/g, ' ').trim();
  if (withoutDirectAddress.length < 3) return true;
  if (PHATIC_ONLY_PATTERNS.some((re) => re.test(norm) || re.test(withoutDirectAddress))) {
    return true;
  }
  return false;
}

/**
 * Structural novelty estimator without keyword-conditioned contradiction heuristics
 * and without dropping repeated real experiences across different days.
 */
export function computeEpisodeSurprisal(
  rawExcerpt: string,
  map: CognitiveMapState,
  options?: { date?: string; nowMs?: number },
): { surprisalScore: number; noveltyReason: string } {
  const normExcerpt = normalizeTextBasic(rawExcerpt);
  const tokens = normalizeTokens(rawExcerpt);
  if (!normExcerpt || tokens.length === 0) {
    return { surprisalScore: 0, noveltyReason: 'empty_signal' };
  }

  const activeEpisodes = map.episodes.filter((e) => !e.retracted);
  const activeLearnings = map.learnings.filter(
    (l) =>
      l.status === 'emerging_hypothesis' ||
      l.status === 'consolidated' ||
      l.status === 'contested' ||
      l.status === 'revised',
  );

  if (activeEpisodes.length === 0 && activeLearnings.length === 0) {
    return { surprisalScore: 0.88, noveltyReason: 'initial_experience' };
  }

  const targetDate = options?.date;
  const nowMs = options?.nowMs ?? Date.now();

  // Only treat as a duplicate if virtually identical text is submitted on the SAME operational day within 5 minutes
  for (let i = activeEpisodes.length - 1; i >= Math.max(0, activeEpisodes.length - 12); i -= 1) {
    const ep = activeEpisodes[i];
    if (targetDate && ep.date !== targetDate) continue;
    const epNorm = normalizeTextBasic(ep.rawExcerpt);
    const sameExact = epNorm === normExcerpt;
    const sim = sameExact ? 1 : jaccardSimilarity(tokens, normalizeTokens(ep.rawExcerpt));
    if (sameExact || sim >= 0.94) {
      const epTime = Date.parse(ep.recordedAt);
      const elapsedMs = Number.isFinite(epTime) ? Math.abs(nowMs - epTime) : Infinity;
      if (elapsedMs <= SAME_DAY_RAPID_DUP_MS) {
        return { surprisalScore: 0.05, noveltyReason: 'same_day_rapid_duplicate' };
      }
    }
  }

  // Check if a similar phrasing appeared on a DIFFERENT day or earlier session -> valuable recurring evidence!
  let maxCrossDaySim = 0;
  let maxAnySim = 0;
  for (const ep of activeEpisodes.slice(-40)) {
    const sim = jaccardSimilarity(tokens, normalizeTokens(ep.rawExcerpt));
    if (sim > maxAnySim) maxAnySim = sim;
    if (targetDate && ep.date !== targetDate && sim > maxCrossDaySim) {
      maxCrossDaySim = sim;
    }
  }

  let overlapsExistingLearning = false;
  for (const l of activeLearnings) {
    if (
      directionalLexicalRelevance(
        tokens,
        normalizeTokens(`${l.statement} ${l.contextCondition ?? ''}`),
      ) >= 0.16
    ) {
      overlapsExistingLearning = true;
      break;
    }
  }

  if (maxCrossDaySim >= 0.5) {
    return {
      surprisalScore: 0.72,
      noveltyReason: 'recurring_experience_across_days',
    };
  }

  if (overlapsExistingLearning) {
    return {
      surprisalScore: 0.82,
      noveltyReason: 'new_evidence_for_active_learning',
    };
  }

  const novelty = Number(Math.max(0.45, Math.min(0.92, 1 - maxAnySim * 0.45)).toFixed(2));
  const reason = maxAnySim >= 0.2 ? 'recurring_theme_new_context' : 'new_life_experience';
  return { surprisalScore: novelty, noveltyReason: reason };
}

/**
 * Captura um episódio bruto imutável (Nível 5) no estado inicial OWED.
 * Mantém TODO o histórico (sem truncamento silencioso em 120 episódios).
 */
export function captureCognitiveEpisode(
  state: GutoState,
  params: {
    rawExcerpt: string;
    date?: string;
    source?: CognitiveEpisode['source'];
    domainHint?: CognitiveDomain;
    forceCapture?: boolean;
    nowMs?: number;
  },
): { nextState: GutoState; captured: CognitiveEpisode | null; skippedReason?: string } {
  const cleanExcerpt = params.rawExcerpt.trim().replace(/\s+/g, ' ').slice(0, 480);
  if (!params.forceCapture && isCognitiveLowSignalMessage(cleanExcerpt)) {
    return { nextState: state, captured: null, skippedReason: 'low_signal_message' };
  }

  const map = ensureCognitiveMap(state);
  const epDate = params.date ?? state.activeDate;
  const nowMs = params.nowMs ?? Date.now();
  const { surprisalScore, noveltyReason } = computeEpisodeSurprisal(cleanExcerpt, map, {
    date: epDate,
    nowMs,
  });
  if (!params.forceCapture && surprisalScore < 0.15) {
    return { nextState: state, captured: null, skippedReason: noveltyReason };
  }

  const nowIso = new Date(nowMs).toISOString();
  const id = `ep-${nowMs.toString(36)}-${(map.episodes.length + 1).toString(36)}`;
  const episode: CognitiveEpisode = {
    id,
    date: epDate,
    recordedAt: nowIso,
    source: params.source ?? 'chat',
    rawExcerpt: cleanExcerpt,
    domainHint: params.domainHint ?? 'other',
    surprisalScore,
    assimilationState: 'OWED',
    retryCount: 0,
    consolidated: false,
  };

  // Full historical storage — NO .slice(-120) truncation!
  const nextEpisodes = [...map.episodes, episode];
  const nextMap: CognitiveMapState = {
    ...map,
    episodes: nextEpisodes,
    pendingConsolidationCount: countPendingOwedEpisodes(nextEpisodes),
  };

  return {
    nextState: {
      ...state,
      cognitiveMap: nextMap,
    },
    captured: episode,
  };
}

/**
 * Interrupted-run recovery (inspirado em NativeAgent `AdaptiveMemoryPromoter+Recovery.swift`):
 * Recupera episódios presos em estado `MEANT` após falha, timeout ou queda do servidor,
 * devolvendo-os com segurança para `OWED` sem perder experiências nem marcá-las como `LIVED`.
 */
export function recoverInterruptedAssimilations(
  state: GutoState,
  options?: { staleThresholdMs?: number; nowMs?: number },
): { nextState: GutoState; recoveredIds: string[] } {
  const map = ensureCognitiveMap(state);
  const nowMs = options?.nowMs ?? Date.now();
  const thresholdMs = options?.staleThresholdMs ?? DEFAULT_STALE_CLAIM_MS;
  const recoveredIds: string[] = [];

  const nextEpisodes = map.episodes.map((ep) => {
    if (ep.retracted) return ep;
    if (getEpisodeAssimilationState(ep) !== 'MEANT') return ep;
    const claimedAtMs = ep.claimedAt ? Date.parse(ep.claimedAt) : 0;
    const isStale = !Number.isFinite(claimedAtMs) || nowMs - claimedAtMs >= thresholdMs;
    if (!isStale) return ep;
    recoveredIds.push(ep.id);
    return {
      ...ep,
      assimilationState: 'OWED' as CognitiveAssimilationState,
      claimedAt: undefined,
      consolidated: false,
      retryCount: (ep.retryCount ?? 0) + 1,
    };
  });

  if (recoveredIds.length === 0) {
    return { nextState: state, recoveredIds: [] };
  }

  return {
    nextState: {
      ...state,
      cognitiveMap: {
        ...map,
        episodes: nextEpisodes,
        pendingConsolidationCount: countPendingOwedEpisodes(nextEpisodes),
      },
    },
    recoveredIds,
  };
}

/**
 * Retracted Grounding (Hindsight `retractions.py` + Graphiti bi-temporal):
 * Retrata uma evidência bruta sem apagar histórico e propaga imediatamente a revisão
 * para todo aprendizado e relação apoiados por ela.
 */
export function retractEpisodeAndCascade(
  state: GutoState,
  episodeId: string,
  reason: string,
): {
  nextState: GutoState;
  retractedEpisode: boolean;
  affectedLearningIds: string[];
} {
  const map = ensureCognitiveMap(state);
  const target = map.episodes.find((e) => e.id === episodeId);
  if (!target || target.retracted) {
    return { nextState: state, retractedEpisode: false, affectedLearningIds: [] };
  }

  const nowIso = new Date().toISOString();
  const affectedLearningIds: string[] = [];

  const nextEpisodes = map.episodes.map((ep) =>
    ep.id === episodeId
      ? {
          ...ep,
          retracted: true,
          retractedAt: nowIso,
          retractionReason: reason.trim() || 'Evidência retratada pela pessoa.',
        }
      : ep,
  );

  const nextLearnings = map.learnings.map((learning) => {
    if (!learning.supportingEpisodeIds.includes(episodeId)) return learning;
    affectedLearningIds.push(learning.id);
    const remainingSupport = learning.supportingEpisodeIds.filter((id) => id !== episodeId);
    const remainingAnchors = learning.evidenceAnchors?.filter((a) => a.episodeId !== episodeId);
    if (remainingSupport.length === 0) {
      return {
        ...learning,
        supportingEpisodeIds: [],
        evidenceAnchors: remainingAnchors,
        status: 'retracted' as CognitiveLearningStatus,
        validUntil: state.activeDate,
        updatedAt: nowIso,
        needsRevalidation: false,
        revisionHistory: [
          ...learning.revisionHistory,
          {
            at: nowIso,
            previousStatus: learning.status,
            previousStatement: learning.statement,
            reason: `Retracted Grounding: evidência única ${episodeId} foi retratada (${reason}).`,
          },
        ],
      };
    }

    return {
      ...learning,
      supportingEpisodeIds: remainingSupport,
      evidenceAnchors: remainingAnchors,
      status:
        learning.status === 'consolidated'
          ? ('contested' as CognitiveLearningStatus)
          : learning.status,
      updatedAt: nowIso,
      needsRevalidation: true,
      revisionHistory: [
        ...learning.revisionHistory,
        {
          at: nowIso,
          previousStatus: learning.status,
          previousStatement: learning.statement,
          reason: `Evidência ${episodeId} retratada (${reason}); aprendizado marcado para revalidação a partir das evidências sobreviventes.`,
        },
      ],
    };
  });

  const nextRelations = map.relations.map((rel) =>
    rel.evidenceEpisodeIds.includes(episodeId) && !rel.validUntil
      ? { ...rel, validUntil: state.activeDate }
      : rel,
  );

  return {
    nextState: {
      ...state,
      cognitiveMap: {
        ...map,
        episodes: nextEpisodes,
        learnings: nextLearnings,
        relations: nextRelations,
        pendingConsolidationCount: countPendingOwedEpisodes(nextEpisodes),
      },
    },
    retractedEpisode: true,
    affectedLearningIds,
  };
}

/**
 * Visão hierárquica de 6 níveis (Floorplan + TiMEM + NativeAgent assimilation counts).
 * Separa armazenamento histórico completo (L5) da projeção compacta de contexto.
 */
export function buildHierarchicalFloorplan(state: GutoState) {
  const map = ensureCognitiveMap(state);
  const cal = state.activation.calibration;
  const activeFacts = getActiveOperationalFacts(state.operationalFacts, state.activeDate);
  const activeMems = getActiveMemories(state);
  const unresolvedMems = getMemoriesNeedingFollowUp(state);

  const nonRetracted = map.episodes.filter((e) => !e.retracted);
  const assimilationCounts = {
    OWED: 0,
    MEANT: 0,
    LIVED: 0,
    REFUSED: 0,
  };
  for (const ep of nonRetracted) {
    assimilationCounts[getEpisodeAssimilationState(ep)] += 1;
  }

  return {
    level1_identity: {
      dupla: `GUTO & ${state.settings.userName}`,
      userName: state.settings.userName,
      language: state.settings.language,
      timezone: state.timezone ?? 'America/Sao_Paulo',
      duoCreatedAt: state.duoCreatedAt ?? state.activeDate,
      pactoActive: state.pacto.active,
      bondState: state.relationshipLifecycle?.state ?? 'ACTIVE',
    },
    level2_profile: {
      objective: state.settings.objective,
      city: cal.city,
      country: cal.country,
      sex: cal.sex,
      age: cal.age,
      weightKg: cal.weightKg,
      heightCm: cal.heightCm,
      fitnessLevel: cal.fitnessLevel,
      gymEnvironment: state.settings.gymEnvironment,
      livingProfileSummary: map.livingProfileSummary ?? null,
      operationalConstraints: activeFacts
        .filter((f) =>
          ['FOOD_CONSTRAINT', 'FOOD_EXCLUSION', 'PHYSICAL_CONSTRAINT', 'GOAL', 'BODY_WEIGHT'].includes(
            f.factType,
          ),
        )
        .map((f) => ({ type: f.factType, summary: f.summary, scope: f.scope })),
    },
    level3_routine: {
      preferredWorkoutWindow: state.settings.preferredWorkoutWindow,
      trainingDays: state.weeklyPlan.days
        .filter((d) => !d.isRestDay)
        .map((d) => ({ dayOfWeek: d.dayOfWeek, title: d.title, durationMin: d.durationMin })),
      dietTarget: {
        calories: state.settings.dailyCalories,
        proteinGrams: state.settings.proteinGrams,
        carbsGrams: state.settings.carbsGrams,
        fatGrams: state.settings.fatGrams,
      },
      recurringPatternsAndPeople: activeMems
        .filter((m) => m.category === 'rotina' || m.category === 'preferencia')
        .map((m) => ({ category: m.category, content: m.content, scope: m.scope })),
    },
    level4_currentContext: {
      activeDate: state.activeDate,
      todayWorkout: {
        title: state.workout.title,
        status: state.workout.status,
        durationMin: state.workout.durationMin,
      },
      xpProtection: state.xpProtection,
      upcomingCommitments: state.commitments
        .filter((c) => c.status === 'pendente' && c.date >= state.activeDate)
        .slice(0, 6)
        .map((c) => ({ date: c.date, title: c.title, startTime: c.startTime, category: c.category })),
      unresolvedSituations: unresolvedMems.map((m) => ({
        id: m.id,
        category: m.category,
        content: m.content,
      })),
    },
    level5_episodes: {
      totalCount: map.episodes.length,
      activeCount: nonRetracted.length,
      unconsolidatedCount: assimilationCounts.OWED,
      assimilationCounts,
      recent: nonRetracted.slice(-12).map((e) => ({
        id: e.id,
        date: e.date,
        domain: e.domainHint,
        assimilationState: getEpisodeAssimilationState(e),
        surprisal: e.surprisalScore,
        excerpt: e.rawExcerpt,
      })),
    },
    level6_learningsAndRelations: {
      activeLearnings: map.learnings
        .filter((l) => l.status !== 'retracted')
        .map((l) => ({
          id: l.id,
          domain: l.domain,
          status: l.status,
          statement: l.statement,
          contextCondition: l.contextCondition,
          supportingCount: l.supportingEpisodeIds.length,
          contradictingCount: l.contradictingEpisodeIds.length,
          evidenceAnchors: l.evidenceAnchors,
          validFrom: l.validFrom,
          validUntil: l.validUntil,
        })),
      retractedLearningsCount: map.learnings.filter((l) => l.status === 'retracted').length,
      activeRelations: map.relations
        .filter((r) => !r.validUntil)
        .map((r) => ({
          id: r.id,
          subject: r.subject,
          relation: r.relation,
          object: r.object,
          validFrom: r.validFrom,
        })),
      lastConsolidatedAt: map.lastConsolidatedAt ?? null,
      lastRemSynthesisAt: map.lastRemSynthesisAt ?? null,
    },
  };
}

export interface CompactCognitiveContextSlice {
  activeLearnings: Array<{
    id: string;
    domain: CognitiveDomain;
    status: CognitiveLearningStatus;
    statement: string;
    contextCondition?: string;
    evidenceCount: number;
    relevanceScore: number;
  }>;
  activeRelations: Array<{
    subject: string;
    relation: string;
    object: string;
    validFrom: string;
  }>;
  livingProfileSummary?: string;
  retrievalMode: 'semantic_gemini' | 'lexical_fallback';
}

/**
 * Entrega APENAS aprendizados e relações genuinamente relevantes para a mensagem atual
 * (NativeAgent `MemoryRecallScoring` + `NativeKnowledgeGraphContextProjection`):
 * - Exige relevância real mínima (lexical >= 0.16 ou semântica >= 0.48).
 * - Prioridade de status só desempatam itens que JÁ passaram no corte de relevância.
 * - Zero injeção de aprendizados sem relação com o assunto atual.
 */
export function buildCompactCognitiveContext(
  state: GutoState,
  userMessage: string,
  options?: {
    semanticLearningScores?: Map<string, number>;
    semanticRelationScores?: Map<string, number>;
    ftsMatches?: readonly SqliteFtsMatch[];
  },
): CompactCognitiveContextSlice {
  const map = ensureCognitiveMap(state);
  const validLearnings = map.learnings.filter(
    (l) =>
      l.status === 'consolidated' ||
      l.status === 'revised' ||
      l.status === 'emerging_hypothesis' ||
      l.status === 'contested',
  );
  const validRelations = map.relations.filter((r) => !r.validUntil);
  const usedSemantic = Boolean(
    (options?.semanticLearningScores && options.semanticLearningScores.size > 0) ||
      (options?.semanticRelationScores && options.semanticRelationScores.size > 0),
  );

  // On pure greetings or empty queries, leak ZERO extra cognitive observations
  if (isCognitiveLowSignalMessage(userMessage)) {
    return {
      activeLearnings: [],
      activeRelations: [],
      retrievalMode: usedSemantic ? 'semantic_gemini' : 'lexical_fallback',
    };
  }

  const livingProfileSummary = map.livingProfileSummary?.trim()
    ? map.livingProfileSummary.trim().slice(0, 320)
    : undefined;

  if (validLearnings.length === 0 && validRelations.length === 0) {
    return {
      activeLearnings: [],
      activeRelations: [],
      ...(livingProfileSummary ? { livingProfileSummary } : {}),
      retrievalMode: usedSemantic ? 'semantic_gemini' : 'lexical_fallback',
    };
  }

  const queryTokens = normalizeTokens(userMessage);
  const scopedDomains = new Set(inferScopedDomainsHint(userMessage));

  // Relevance-gated candidate filter (blocks unrelated noise even with RRF)
  const learningById = new Map(validLearnings.map((l) => [l.id, l]));
  const eligibleLearnings = validLearnings.filter((l) => {
    const lTokens = normalizeTokens(`${l.statement} ${l.contextCondition ?? ''} ${l.domain}`);
    const lex = directionalLexicalRelevance(queryTokens, lTokens);
    const sem = options?.semanticLearningScores?.get(l.id);
    const hasFts = Boolean(
      options?.ftsMatches?.some((m) => m.kind === 'learning' && m.itemId === l.id),
    );
    return (
      (sem !== undefined && sem >= MIN_SEMANTIC_RELEVANCE) ||
      lex >= MIN_LEXICAL_RELEVANCE ||
      (hasFts && lex >= MIN_LEXICAL_RELEVANCE * 0.65)
    );
  });

  // GBrain Reciprocal Rank Fusion (RRF): BM25/FTS5 + Semantic Cosine + Khoj Domain Scope + Consolidation Stability
  const bm25LearningIds = buildBm25RankedIds({
    query: userMessage,
    documents: eligibleLearnings.map((l) => ({
      id: l.id,
      text: `${l.statement} ${l.contextCondition ?? ''} ${l.domain}`,
      domain: l.domain,
    })),
    ftsMatches: options?.ftsMatches,
    kind: 'learning',
  });
  const semanticLearningIds = eligibleLearnings
    .filter((l) => (options?.semanticLearningScores?.get(l.id) ?? 0) >= MIN_SEMANTIC_RELEVANCE)
    .sort(
      (a, b) =>
        (options?.semanticLearningScores?.get(b.id) ?? 0) -
        (options?.semanticLearningScores?.get(a.id) ?? 0),
    )
    .map((l) => l.id);
  const domainScopedIds =
    scopedDomains.size > 0
      ? eligibleLearnings.filter((l) => scopedDomains.has(l.domain)).map((l) => l.id)
      : [];
  const stabilityIds = eligibleLearnings
    .filter((l) => l.status === 'consolidated' || l.status === 'revised')
    .map((l) => l.id);

  const fusedLearnings = fuseReciprocalRank([
    { name: 'bm25_fts', weight: 1.0, rankedIds: bm25LearningIds },
    { name: 'semantic_vector', weight: 1.25, rankedIds: semanticLearningIds },
    { name: 'domain_scope', weight: 0.45, rankedIds: domainScopedIds },
    { name: 'stability', weight: 0.35, rankedIds: stabilityIds },
  ]);

  const scoredLearnings = fusedLearnings
    .slice(0, 5)
    .map(({ id, rrfScore }) => {
      const learning = learningById.get(id)!;
      const sem = options?.semanticLearningScores?.get(id);
      const lTokens = normalizeTokens(
        `${learning.statement} ${learning.contextCondition ?? ''} ${learning.domain}`,
      );
      const lex = directionalLexicalRelevance(queryTokens, lTokens);
      const relevanceScore = Number(
        Math.min(1, Math.max(sem ?? 0, lex, rrfScore * 15)).toFixed(3),
      );
      return {
        id: learning.id,
        domain: learning.domain,
        status: learning.status,
        statement: learning.statement,
        ...(learning.contextCondition ? { contextCondition: learning.contextCondition } : {}),
        evidenceCount: learning.supportingEpisodeIds.length,
        relevanceScore,
      };
    });

  // Relations: fuse BM25/FTS5 + Semantic Vector + Graphiti 1-Hop Canonical Entity Traversal
  const relationById = new Map(validRelations.map((r) => [r.id, r]));
  const graphHopHits = traverseKnowledgeGraph1Hop({
    query: userMessage,
    relations: validRelations,
  });
  const graphHopIdSet = new Set(graphHopHits.map((h) => h.relation.id));

  const eligibleRelations = validRelations.filter((r) => {
    if (graphHopIdSet.has(r.id)) return true;
    const rTokens = normalizeTokens(`${r.subject} ${r.relation} ${r.object}`);
    const lex = directionalLexicalRelevance(queryTokens, rTokens);
    const sem = options?.semanticRelationScores?.get(r.id);
    return (sem !== undefined && sem >= MIN_SEMANTIC_RELEVANCE - 0.02) || lex >= MIN_LEXICAL_RELEVANCE;
  });

  const bm25RelIds = buildBm25RankedIds({
    query: userMessage,
    documents: eligibleRelations.map((r) => ({
      id: r.id,
      text: `${r.subject} ${r.relation} ${r.object}`,
    })),
    ftsMatches: options?.ftsMatches,
    kind: 'relation',
  });
  const semanticRelIds = eligibleRelations
    .filter((r) => (options?.semanticRelationScores?.get(r.id) ?? 0) >= MIN_SEMANTIC_RELEVANCE - 0.02)
    .sort(
      (a, b) =>
        (options?.semanticRelationScores?.get(b.id) ?? 0) -
        (options?.semanticRelationScores?.get(a.id) ?? 0),
    )
    .map((r) => r.id);

  const fusedRelations = fuseReciprocalRank([
    { name: 'graph_1hop', weight: 1.2, rankedIds: graphHopHits.map((h) => h.relation.id) },
    { name: 'bm25_fts', weight: 1.0, rankedIds: bm25RelIds },
    { name: 'semantic_vector', weight: 1.15, rankedIds: semanticRelIds },
  ]);

  const scoredRelations = fusedRelations
    .slice(0, 5)
    .map(({ id }) => relationById.get(id)!)
    .filter(Boolean)
    .map((relation) => ({
      subject: relation.subject,
      relation: relation.relation,
      object: relation.object,
      validFrom: relation.validFrom,
    }));

  return {
    activeLearnings: scoredLearnings,
    activeRelations: scoredRelations,
    ...(livingProfileSummary ? { livingProfileSummary } : {}),
    retrievalMode: usedSemantic ? 'semantic_gemini' : 'lexical_fallback',
  };
}

export interface HybridCognitiveSearchOutcome {
  ftsMatches: SqliteFtsMatch[];
  semanticLearningScores: Map<string, number>;
  semanticRelationScores: Map<string, number>;
  missingLearningEmbeddingIds: string[];
  missingRelationEmbeddingIds: string[];
  retrievalBackend?: 'postgres_pgvector_fts' | 'postgres_fts_trgm';
}

/**
 * Versão híbrida RRF:
 * - Em produção (Cloud SQL PostgreSQL): executa recuperação seletiva diretamente no SQL
 *   via `pgvector` HNSW cosine + GIN FTS (`ts_rank_cd`) + `pg_trgm`, fazendo backfill incremental
 *   apenas de embeddings ausentes (reduzindo chamadas de embedding para O(1) na query).
 * - Em ambiente local isolado: usa SQLite FTS5 BM25 + `gemini-embedding-2` + grafo 1-hop.
 */
export async function buildSemanticCognitiveContext(params: {
  state: GutoState;
  userMessage: string;
  ai?: GoogleGenAI | null;
  embeddingClient?: GutoEmbeddingClient | null;
  ftsSearch?: (query: { userId: string; query: string; limit?: number }) => Promise<SqliteFtsMatch[]>;
  hybridSearch?: (query: {
    userId: string;
    query: string;
    queryEmbedding?: number[] | null;
    limit?: number;
    domains?: readonly string[];
  }) => Promise<HybridCognitiveSearchOutcome>;
  persistEmbeddings?: (payload: {
    userId: string;
    learningEmbeddings?: ReadonlyMap<string, number[]>;
    relationEmbeddings?: ReadonlyMap<string, number[]>;
  }) => Promise<unknown>;
}): Promise<CompactCognitiveContextSlice> {
  if (isCognitiveLowSignalMessage(params.userMessage)) {
    return buildCompactCognitiveContext(params.state, params.userMessage);
  }

  const map = ensureCognitiveMap(params.state);
  const validLearnings = map.learnings.filter(
    (l) =>
      l.status === 'consolidated' ||
      l.status === 'revised' ||
      l.status === 'emerging_hypothesis' ||
      l.status === 'contested',
  );
  const validRelations = map.relations.filter((r) => !r.validUntil);

  if (validLearnings.length === 0 && validRelations.length === 0) {
    return buildCompactCognitiveContext(params.state, params.userMessage);
  }

  // Eficiência de IA: para mapas cognitivos pequenos (< 4 aprendizados + relações),
  // busca lexical + grafo 1-hop resolve com 0 chamadas de embeddings remotos.
  const resolvedEmbeddingClient =
    params.embeddingClient ?? (params.ai ? createGeminiEmbeddingClient(params.ai) : null);
  const shouldUseRemoteEmbeddings =
    Boolean(resolvedEmbeddingClient) && validLearnings.length + validRelations.length >= 4;
  const effectiveAi = shouldUseRemoteEmbeddings ? resolvedEmbeddingClient : null;

  const userId = params.state.access?.userId;

  // Production path: selective SQL-side PostgreSQL pgvector HNSW + GIN FTS + pg_trgm
  if (params.hybridSearch && userId) {
    let queryVec: number[] | null = null;
    if (effectiveAi) {
      const [embeddedQuery] = await embedTextsWithClient(effectiveAi, [params.userMessage.trim()]);
      queryVec = embeddedQuery ?? null;
    }

    const scopedDomains = inferScopedDomainsHint(params.userMessage);
    const hybrid = await params
      .hybridSearch({
        userId,
        query: params.userMessage,
        queryEmbedding: queryVec,
        limit: 20,
        ...(scopedDomains.length > 0 ? { domains: scopedDomains } : {}),
      })
      .catch(
        (): HybridCognitiveSearchOutcome => ({
          ftsMatches: [],
          semanticLearningScores: new Map<string, number>(),
          semanticRelationScores: new Map<string, number>(),
          missingLearningEmbeddingIds: [],
          missingRelationEmbeddingIds: [],
        }),
      );

    const semanticLearningScores = new Map(hybrid.semanticLearningScores);
    const semanticRelationScores = new Map(hybrid.semanticRelationScores);

    // Incremental backfill ONLY for active items that don't yet have a stored pgvector embedding
    if (
      effectiveAi &&
      queryVec &&
      (hybrid.missingLearningEmbeddingIds.length > 0 ||
        hybrid.missingRelationEmbeddingIds.length > 0)
    ) {
      const missingLearnSet = new Set(hybrid.missingLearningEmbeddingIds);
      const missingRelSet = new Set(hybrid.missingRelationEmbeddingIds);
      const missingLearnings = validLearnings.filter((l) => missingLearnSet.has(l.id));
      const missingRelations = validRelations.filter((r) => missingRelSet.has(r.id));

      if (missingLearnings.length > 0 || missingRelations.length > 0) {
        const missingTexts = [
          ...missingLearnings.map((l) =>
            `[${l.domain}] ${l.statement} ${l.contextCondition ?? ''}`.trim(),
          ),
          ...missingRelations.map((r) => `${r.subject} ${r.relation} ${r.object}`),
        ];
        const vectors = await embedTextsWithClient(effectiveAi, missingTexts);
        const learningEmbeddingsToPersist = new Map<string, number[]>();
        const relationEmbeddingsToPersist = new Map<string, number[]>();

        for (let i = 0; i < missingLearnings.length; i += 1) {
          const vec = vectors[i];
          if (vec && vec.length === 768) {
            semanticLearningScores.set(missingLearnings[i].id, cosineSimilarity(queryVec, vec));
            learningEmbeddingsToPersist.set(missingLearnings[i].id, vec);
          }
        }

        const relOffset = missingLearnings.length;
        for (let j = 0; j < missingRelations.length; j += 1) {
          const vec = vectors[relOffset + j];
          if (vec && vec.length === 768) {
            semanticRelationScores.set(missingRelations[j].id, cosineSimilarity(queryVec, vec));
            relationEmbeddingsToPersist.set(missingRelations[j].id, vec);
          }
        }

        if (
          params.persistEmbeddings &&
          (learningEmbeddingsToPersist.size > 0 || relationEmbeddingsToPersist.size > 0)
        ) {
          await params
            .persistEmbeddings({
              userId,
              learningEmbeddings: learningEmbeddingsToPersist,
              relationEmbeddings: relationEmbeddingsToPersist,
            })
            .catch(() => null);
        }
      }
    }

    return buildCompactCognitiveContext(params.state, params.userMessage, {
      semanticLearningScores,
      semanticRelationScores,
      ftsMatches: hybrid.ftsMatches,
    });
  }

  // Local / test fallback: SQLite FTS5 BM25 + in-memory Gemini cosine similarity
  const ftsPromise =
    params.ftsSearch && userId
      ? params
          .ftsSearch({
            userId,
            query: params.userMessage,
            limit: 20,
          })
          .catch(() => [] as SqliteFtsMatch[])
      : Promise.resolve([] as SqliteFtsMatch[]);

  if (!effectiveAi) {
    const ftsMatches = await ftsPromise;
    return buildCompactCognitiveContext(params.state, params.userMessage, { ftsMatches });
  }

  const textsToEmbed = [
    params.userMessage.trim(),
    ...validLearnings.map((l) => `[${l.domain}] ${l.statement} ${l.contextCondition ?? ''}`.trim()),
    ...validRelations.map((r) => `${r.subject} ${r.relation} ${r.object}`),
  ];

  const [vectors, ftsMatches] = await Promise.all([
    embedTextsWithClient(effectiveAi, textsToEmbed),
    ftsPromise,
  ]);
  const queryVec = vectors[0];
  if (!queryVec) {
    return buildCompactCognitiveContext(params.state, params.userMessage, { ftsMatches });
  }

  const semanticLearningScores = new Map<string, number>();
  for (let i = 0; i < validLearnings.length; i += 1) {
    const vec = vectors[1 + i];
    if (vec) {
      semanticLearningScores.set(validLearnings[i].id, cosineSimilarity(queryVec, vec));
    }
  }

  const semanticRelationScores = new Map<string, number>();
  const relOffset = 1 + validLearnings.length;
  for (let j = 0; j < validRelations.length; j += 1) {
    const vec = vectors[relOffset + j];
    if (vec) {
      semanticRelationScores.set(validRelations[j].id, cosineSimilarity(queryVec, vec));
    }
  }

  return buildCompactCognitiveContext(params.state, params.userMessage, {
    semanticLearningScores,
    semanticRelationScores,
    ftsMatches,
  });
}

/**
 * Gera e persiste embeddings vetoriais (768 dims) para aprendizados e relações ativos
 * imediatamente após a consolidação cognitiva ou revisão REM, garantindo que o pgvector
 * já possua vetores prontos antes mesmo do próximo turno de conversa.
 */
export async function syncCognitiveEmbeddingsForState(params: {
  ai: GoogleGenAI | null | undefined;
  embeddingClient?: GutoEmbeddingClient | null;
  userId: string;
  state: GutoState;
  persistEmbeddings: (payload: {
    userId: string;
    learningEmbeddings?: ReadonlyMap<string, number[]>;
    relationEmbeddings?: ReadonlyMap<string, number[]>;
  }) => Promise<{ learningsUpdated: number; relationsUpdated: number }>;
}): Promise<{ learningsUpdated: number; relationsUpdated: number }> {
  const resolvedEmbeddingClient =
    params.embeddingClient ?? (params.ai ? createGeminiEmbeddingClient(params.ai) : null);
  if (!resolvedEmbeddingClient || !params.userId) {
    return { learningsUpdated: 0, relationsUpdated: 0 };
  }
  const activeLearnings = (params.state.cognitiveMap?.learnings ?? []).filter(
    (l) => l.status !== 'retracted',
  );
  const activeRelations = (params.state.cognitiveMap?.relations ?? []).filter(
    (r) => !r.validUntil,
  );
  if (activeLearnings.length === 0 && activeRelations.length === 0) {
    return { learningsUpdated: 0, relationsUpdated: 0 };
  }

  const texts = [
    ...activeLearnings.map((l) =>
      `[${l.domain}] ${l.statement} ${l.contextCondition ?? ''}`.trim(),
    ),
    ...activeRelations.map((r) => `${r.subject} ${r.relation} ${r.object}`),
  ];

  const vectors = await embedTextsWithClient(resolvedEmbeddingClient, texts);
  const learningEmbeddings = new Map<string, number[]>();
  const relationEmbeddings = new Map<string, number[]>();

  for (let i = 0; i < activeLearnings.length; i += 1) {
    const vec = vectors[i];
    if (vec && vec.length === 768) {
      learningEmbeddings.set(activeLearnings[i].id, vec);
    }
  }

  const relOffset = activeLearnings.length;
  for (let j = 0; j < activeRelations.length; j += 1) {
    const vec = vectors[relOffset + j];
    if (vec && vec.length === 768) {
      relationEmbeddings.set(activeRelations[j].id, vec);
    }
  }

  if (learningEmbeddings.size === 0 && relationEmbeddings.size === 0) {
    return { learningsUpdated: 0, relationsUpdated: 0 };
  }

  return params.persistEmbeddings({
    userId: params.userId,
    learningEmbeddings,
    relationEmbeddings,
  });
}

/**
 * Ferramenta de drill-down sob demanda (`query_cognitive_map`):
 * Consulta qualquer nível ou inspeciona evidências brutas (inclusive episódios antigos > 120).
 */
export function queryCognitiveMap(
  state: GutoState,
  params: {
    level?: 'all' | 'identity' | 'profile' | 'routine' | 'current_context' | 'episodes' | 'learnings';
    query?: string;
    learningId?: string;
  },
) {
  const floorplan = buildHierarchicalFloorplan(state);
  const map = ensureCognitiveMap(state);

  if (params.learningId) {
    const found = map.learnings.find((l) => l.id === params.learningId);
    if (!found) {
      return { found: false, message: `Aprendizado ${params.learningId} não encontrado.` };
    }
    const supporting = map.episodes.filter((e) => found.supportingEpisodeIds.includes(e.id));
    const contradicting = map.episodes.filter((e) => found.contradictingEpisodeIds.includes(e.id));
    return {
      found: true,
      learning: found,
      supportingEpisodes: supporting,
      contradictingEpisodes: contradicting,
    };
  }

  const query = params.query?.trim() ?? '';
  if (query) {
    const qTokens = normalizeTokens(query);
    const matchedLearnings = map.learnings
      .filter((l) => l.status !== 'retracted')
      .map((l) => ({
        learning: l,
        score: directionalLexicalRelevance(
          qTokens,
          normalizeTokens(`${l.statement} ${l.contextCondition ?? ''} ${l.domain}`),
        ),
      }))
      .filter((x) => x.score >= MIN_LEXICAL_RELEVANCE)
      .sort((a, b) => b.score - a.score)
      .slice(0, 6)
      .map((x) => x.learning);

    const matchedEpisodes = map.episodes
      .filter((e) => !e.retracted)
      .map((e) => ({
        episode: e,
        score: directionalLexicalRelevance(qTokens, normalizeTokens(e.rawExcerpt)),
      }))
      .filter((x) => x.score >= MIN_LEXICAL_RELEVANCE)
      .sort((a, b) => b.score - a.score)
      .slice(0, 8)
      .map((x) => x.episode);

    return {
      query,
      matchedLearnings,
      matchedEpisodes,
      activeRelations: floorplan.level6_learningsAndRelations.activeRelations,
    };
  }

  switch (params.level) {
    case 'identity':
      return floorplan.level1_identity;
    case 'profile':
      return floorplan.level2_profile;
    case 'routine':
      return floorplan.level3_routine;
    case 'current_context':
      return floorplan.level4_currentContext;
    case 'episodes':
      return floorplan.level5_episodes;
    case 'learnings':
      return floorplan.level6_learningsAndRelations;
    default:
      return floorplan;
  }
}

interface ConsolidationOperation {
  action:
    | 'create_learning'
    | 'update_learning'
    | 'retract_learning'
    | 'upsert_relation'
    | 'refuse_episode';
  targetLearningId?: string;
  targetEpisodeId?: string;
  domain?: CognitiveDomain;
  status?: CognitiveLearningStatus;
  statement?: string;
  contextCondition?: string;
  supportingEpisodeIds?: string[];
  contradictingEpisodeIds?: string[];
  evidenceQuotes?: string[];
  reason?: string;
  // For relations
  subject?: string;
  relation?: string;
  object?: string;
  evidenceEpisodeIds?: string[];
}

interface ConsolidationModelOutput {
  operations: ConsolidationOperation[];
  reflectionNote?: string;
  livingProfileSummary?: string;
}

export interface CognitiveConsolidationResult {
  ran: boolean;
  mode: 'incremental' | 'rem_review';
  reason: string;
  episodesProcessed: number;
  refusedEpisodeIds: string[];
  recoveredEpisodeIds: string[];
  remainingOwedCount: number;
  rejectedOperationsCount: number;
  createdLearnings: CognitiveLearning[];
  updatedLearnings: CognitiveLearning[];
  retractedLearnings: CognitiveLearning[];
  upsertedRelations: CognitiveTemporalEdge[];
  livingProfileUpdated: boolean;
  modelUsed?: string;
  reflectionNote?: string;
  nextState: GutoState;
}

function parseJsonObjectFromModelText(raw: string): ConsolidationModelOutput | null {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : trimmed;
  const firstBrace = candidate.indexOf('{');
  const lastBrace = candidate.lastIndexOf('}');
  if (firstBrace === -1 || lastBrace === -1 || lastBrace <= firstBrace) return null;
  try {
    const parsed = JSON.parse(candidate.slice(firstBrace, lastBrace + 1)) as unknown;
    if (!parsed || typeof parsed !== 'object') return null;
    const obj = parsed as Record<string, unknown>;
    const ops = Array.isArray(obj.operations) ? (obj.operations as ConsolidationOperation[]) : [];
    return {
      operations: ops,
      reflectionNote: typeof obj.reflectionNote === 'string' ? obj.reflectionNote : undefined,
      livingProfileSummary:
        typeof obj.livingProfileSummary === 'string' && obj.livingProfileSummary.trim()
          ? obj.livingProfileSummary.trim().slice(0, 320)
          : undefined,
    };
  } catch {
    return null;
  }
}

/**
 * Selects only the relevant active learnings for incremental consolidation (avoids blindly dumping all learnings).
 * In `rem_review` mode (periodic REM synthesis), inspects a broader cross-domain window (up to 24).
 */
export function selectScopedLearningsForConsolidation(params: {
  allActiveLearnings: readonly CognitiveLearning[];
  batchEpisodes: readonly CognitiveEpisode[];
  mode: 'incremental' | 'rem_review';
}): CognitiveLearning[] {
  if (params.mode === 'rem_review') {
    return params.allActiveLearnings.slice(0, 24);
  }
  if (params.allActiveLearnings.length === 0) return [];

  const batchDomains = new Set(params.batchEpisodes.map((e) => e.domainHint));
  const batchTokens = params.batchEpisodes.flatMap((e) => normalizeTokens(e.rawExcerpt));

  const scored = params.allActiveLearnings
    .map((l) => {
      const lTokens = normalizeTokens(`${l.statement} ${l.contextCondition ?? ''} ${l.domain}`);
      const lex = directionalLexicalRelevance(batchTokens, lTokens);
      const sameDomain = l.domain !== 'other' && batchDomains.has(l.domain);
      const mustInclude = Boolean(l.needsRevalidation) || lex >= 0.10 || sameDomain;
      return {
        learning: l,
        mustInclude,
        score: (l.needsRevalidation ? 2 : 0) + lex + (sameDomain ? 0.25 : 0),
      };
    })
    .filter((item) => item.mustInclude)
    .sort((a, b) => b.score - a.score)
    .slice(0, 12)
    .map((item) => item.learning);

  return scored;
}

/**
 * Strict Evidence-to-Claim Grounding Validator:
 * 1) Every cited episode ID MUST belong to the exact `presentedEpisodeMap` shown to the model.
 * 2) If `evidenceQuotes` are supplied, at least one quote must actually match a cited episode excerpt
 *    (normalized substring or token containment >= 0.55) — rejecting fabricated quotes.
 * 3) Builds deterministic immutable `evidenceAnchors` directly from the cited episode rawExcerpt.
 */
export function verifyEvidenceGrounding(params: {
  episodeIds: readonly string[];
  presentedEpisodeMap: ReadonlyMap<string, CognitiveEpisode>;
  statementText: string;
  evidenceQuotes?: readonly string[];
}): {
  grounded: boolean;
  verifiedIds: string[];
  evidenceAnchors: Array<{ episodeId: string; excerpt: string }>;
  rejectionReason?: string;
} {
  const verifiedEpisodes: CognitiveEpisode[] = [];
  for (const id of params.episodeIds) {
    const ep = params.presentedEpisodeMap.get(id);
    if (ep && !ep.retracted) {
      verifiedEpisodes.push(ep);
    }
  }

  if (verifiedEpisodes.length === 0) {
    return {
      grounded: false,
      verifiedIds: [],
      evidenceAnchors: [],
      rejectionReason: 'no_presented_episode_ids',
    };
  }

  const combinedNormExcerpts = verifiedEpisodes.map((e) => normalizeTextBasic(e.rawExcerpt));
  const combinedEpisodeTokens = verifiedEpisodes.flatMap((e) => normalizeTokens(e.rawExcerpt, false));

  // If the model supplied explicit evidenceQuotes, verify at least one quote genuinely occurs in the cited episodes
  const cleanQuotes = (params.evidenceQuotes ?? [])
    .filter((q): q is string => typeof q === 'string' && q.trim().length >= 3)
    .map((q) => normalizeTextBasic(q));

  if (cleanQuotes.length > 0) {
    const quoteMatches = cleanQuotes.some((qNorm) => {
      if (combinedNormExcerpts.some((ex) => ex.includes(qNorm) || qNorm.includes(ex))) {
        return true;
      }
      const qToks = normalizeTokens(qNorm, false);
      return qToks.length > 0 && directionalLexicalRelevance(qToks, combinedEpisodeTokens) >= 0.5;
    });
    if (!quoteMatches) {
      return {
        grounded: false,
        verifiedIds: [],
        evidenceAnchors: [],
        rejectionReason: 'fabricated_evidence_quote',
      };
    }
  } else {
    // Without explicit quotes, require at least minimal lexical grounding between statement and cited episodes
    // OR short focused episodes (<= 6 words) where semantic paraphrasing is naturally expected.
    const stmtTokens = normalizeTokens(params.statementText);
    const hasLexAnchor = directionalLexicalRelevance(stmtTokens, combinedEpisodeTokens) >= 0.08;
    const hasShortSource = verifiedEpisodes.some((e) => e.rawExcerpt.split(/\s+/).length <= 8);
    if (!hasLexAnchor && !hasShortSource) {
      return {
        grounded: false,
        verifiedIds: [],
        evidenceAnchors: [],
        rejectionReason: 'ungrounded_statement_mismatch',
      };
    }
  }

  return {
    grounded: true,
    verifiedIds: verifiedEpisodes.map((e) => e.id),
    evidenceAnchors: verifiedEpisodes.map((e) => ({
      episodeId: e.id,
      excerpt: e.rawExcerpt.slice(0, 200),
    })),
  };
}

/**
 * Consolidação cognitiva com máquina de estados NativeAgent (OWED -> MEANT -> LIVED / REFUSED),
 * recuperação automática de execuções interrompidas, escopo controlado de aprendizados,
 * síntese periódica REM (`mode: 'rem_review'`) e validação estrita de evidência-para-afirmação.
 *
 * IMPORTANTE: Aprende EXCLUSIVAMENTE sobre a pessoa. Nunca altera a identidade/personalidade do GUTO.
 */
export async function runCognitiveConsolidationWithGemini(params: {
  state: GutoState;
  ai: GoogleGenAI;
  structuredRunner?: GutoStructuredRunner | null;
  force?: boolean;
  mode?: 'incremental' | 'rem_review';
  maxBatchSize?: number;
  staleClaimThresholdMs?: number;
  /**
   * Optional persistence hook invoked immediately AFTER episodes transition OWED -> MEANT
   * and BEFORE Gemini is called, ensuring interrupted runs are durably recoverable.
   */
  onClaimBatchPersisted?: (claimedState: GutoState) => Promise<void>;
}): Promise<CognitiveConsolidationResult> {
  const mode = params.mode ?? 'incremental';
  const maxBatchSize = Math.max(1, Math.min(40, params.maxBatchSize ?? DEFAULT_MAX_BATCH_SIZE));

  // Step 1: Recover any interrupted MEANT episodes back to OWED
  const recovered = recoverInterruptedAssimilations(params.state, {
    staleThresholdMs: params.staleClaimThresholdMs ?? DEFAULT_STALE_CLAIM_MS,
  });
  const workingState = recovered.nextState;
  const map = ensureCognitiveMap(workingState);

  const allOwed = map.episodes.filter(
    (e) => !e.retracted && getEpisodeAssimilationState(e) === 'OWED',
  );
  const needsReval = map.learnings.filter((l) => l.needsRevalidation && l.status !== 'retracted');
  const allActiveLearnings = map.learnings.filter((l) => l.status !== 'retracted');

  if (
    mode === 'incremental' &&
    !params.force &&
    allOwed.length === 0 &&
    needsReval.length === 0
  ) {
    return {
      ran: false,
      mode,
      reason: 'Nenhum episódio OWED pendente nem aprendizado aguardando revalidação.',
      episodesProcessed: 0,
      refusedEpisodeIds: [],
      recoveredEpisodeIds: recovered.recoveredIds,
      remainingOwedCount: 0,
      rejectedOperationsCount: 0,
      createdLearnings: [],
      updatedLearnings: [],
      retractedLearnings: [],
      upsertedRelations: [],
      livingProfileUpdated: false,
      nextState: workingState,
    };
  }

  if (mode === 'rem_review' && !params.force && allOwed.length === 0 && allActiveLearnings.length === 0) {
    return {
      ran: false,
      mode,
      reason: 'Sem episódios ou aprendizados ativos para revisão periódica REM.',
      episodesProcessed: 0,
      refusedEpisodeIds: [],
      recoveredEpisodeIds: recovered.recoveredIds,
      remainingOwedCount: 0,
      rejectedOperationsCount: 0,
      createdLearnings: [],
      updatedLearnings: [],
      retractedLearnings: [],
      upsertedRelations: [],
      livingProfileUpdated: false,
      nextState: workingState,
    };
  }

  // Step 2: Claim ONLY a bounded FIFO batch (OWED -> MEANT)
  const claimNowIso = new Date().toISOString();
  const batchEpisodes = allOwed.slice(0, maxBatchSize);
  const batchIds = new Set(batchEpisodes.map((e) => e.id));

  const claimedEpisodes = map.episodes.map((ep) =>
    batchIds.has(ep.id)
      ? {
          ...ep,
          assimilationState: 'MEANT' as CognitiveAssimilationState,
          claimedAt: claimNowIso,
          consolidated: false,
        }
      : ep,
  );

  // Persist MEANT reservation BEFORE invoking Gemini so mid-flight crashes leave recoverable MEANT markers
  if (params.onClaimBatchPersisted && (batchIds.size > 0 || recovered.recoveredIds.length > 0)) {
    const claimedState: GutoState = {
      ...workingState,
      cognitiveMap: {
        ...map,
        episodes: claimedEpisodes,
        pendingConsolidationCount: claimedEpisodes.filter(
          (e) => !e.retracted && getEpisodeAssimilationState(e) === 'OWED',
        ).length,
      },
    };
    await params.onClaimBatchPersisted(claimedState);
  }

  // Step 3: Scope existing active learnings so we don't blindly dump everything
  const scopedLearnings = selectScopedLearningsForConsolidation({
    allActiveLearnings,
    batchEpisodes,
    mode,
  });

  // Step 4: Build exact presented episodesWindow (batch MEANT + recent LIVED anchors + raw evidence of scoped learnings)
  const activeEpisodeMap = new Map(
    claimedEpisodes.filter((e) => !e.retracted).map((e) => [e.id, e]),
  );
  const presentedMap = new Map<string, CognitiveEpisode>();

  for (const ep of batchEpisodes) {
    const claimed = activeEpisodeMap.get(ep.id) ?? ep;
    presentedMap.set(claimed.id, claimed);
  }
  const recentLivedAnchors = claimedEpisodes
    .filter((e) => !e.retracted && getEpisodeAssimilationState(e) === 'LIVED')
    .slice(-12);
  for (const ep of recentLivedAnchors) {
    presentedMap.set(ep.id, ep);
  }
  for (const l of scopedLearnings) {
    for (const id of [...l.supportingEpisodeIds, ...l.contradictingEpisodeIds]) {
      const ep = activeEpisodeMap.get(id);
      if (ep) presentedMap.set(ep.id, ep);
    }
  }

  const presentedEpisodesList = Array.from(presentedMap.values()).sort((a, b) =>
    `${a.date}T${a.recordedAt}`.localeCompare(`${b.date}T${b.recordedAt}`),
  );

  const contextEpisodes = presentedEpisodesList.map((e) => ({
    id: e.id,
    date: e.date,
    source: e.source,
    assimilationState: getEpisodeAssimilationState(e),
    isNewInBatch: batchIds.has(e.id),
    rawExcerpt: e.rawExcerpt,
  }));

  const currentLearningsPayload = scopedLearnings.map((l) => ({
    id: l.id,
    domain: l.domain,
    status: l.status,
    statement: l.statement,
    contextCondition: l.contextCondition ?? null,
    needsRevalidation: Boolean(l.needsRevalidation),
    supportingEvidence: l.supportingEpisodeIds
      .map((id) => presentedMap.get(id))
      .filter((e): e is CognitiveEpisode => Boolean(e))
      .map((e) => ({ id: e.id, date: e.date, rawExcerpt: e.rawExcerpt })),
    contradictingEvidence: l.contradictingEpisodeIds
      .map((id) => presentedMap.get(id))
      .filter((e): e is CognitiveEpisode => Boolean(e))
      .map((e) => ({ id: e.id, date: e.date, rawExcerpt: e.rawExcerpt })),
  }));

  const systemInstruction = [
    'Você é o motor de consolidação cognitiva do GUTO (Mapa Cognitivo da Dupla).',
    mode === 'rem_review'
      ? 'MODO REM (REVISÃO PERIÓDICA): Revise aprendizados existentes, consolide padrões recorrentes consistentes entre episódios distintos, detecte contradições acumuladas e atualize o resumo vivo sobre a pessoa.'
      : 'MODO INCREMENTAL: Assimile os novos episódios do lote (`isNewInBatch: true`) conectando-os às evidências já vividas e aos aprendizados em escopo.',
    'PRINCÍPIOS RÍGIDOS:',
    '1. APRENDA APENAS SOBRE A PESSOA: Nunca altere, evolua ou proponha mudanças na personalidade ou identidade do GUTO.',
    '2. ANCORAGEM ESTRITA DE EVIDÊNCIA: Todo `create_learning`, `update_learning` ou `upsert_relation` DEVE citar IDs reais presentes em `episodesWindow` e incluir `evidenceQuotes` com trechos curtos literais dos episódios citados.',
    '3. NUNCA generalize um evento isolado como `consolidated`: um evento único relevante entra no máximo como `emerging_hypothesis`. Só promova para `consolidated` quando houver recorrência real em múltiplos episódios distintos.',
    '4. RECONHECIMENTO DE CONTRADIÇÃO E REVISÃO: Se novos episódios contradizerem ou mostrarem mudança em um aprendizado anterior, atualize para `contested`, `revised` (com `statement` mais preciso) ou `retracted`, citando `contradictingEpisodeIds` e explicando em `reason`.',
    '5. RECUSA (`refuse_episode`): Se um episódio do lote atual (`isNewInBatch: true`) for ruído sem valor cognitivo, você pode emitir `refuse_episode` com `targetEpisodeId` e `reason`.',
    '6. `livingProfileSummary` (opcional, máx 280 chars): síntese factual curta e humana do que hoje se sabe com estabilidade sobre a pessoa (rotina, preferências, contexto de vida) — apenas quando houver melhora real. Nunca descreva o GUTO.',
    '7. Nunca sobrescreva prescrições oficiais de treino/dieta nem fabrique números nutricionais.',
    'Responda EXCLUSIVAMENTE com JSON válido:',
    '{',
    '  "reflectionNote": "resumo curto do que mudou ou por que nada mudou",',
    '  "livingProfileSummary": "opcional — síntese factual curta sobre a pessoa",',
    '  "operations": [',
    '    {',
    '      "action": "create_learning" | "update_learning" | "retract_learning" | "upsert_relation" | "refuse_episode",',
    '      "targetLearningId": "obrigatório em update_learning/retract_learning",',
    '      "targetEpisodeId": "obrigatório em refuse_episode",',
    '      "domain": "training" | "nutrition" | "routine" | "work" | "energy" | "social" | "personal" | "other",',
    '      "status": "emerging_hypothesis" | "consolidated" | "contested" | "revised" | "retracted",',
    '      "statement": "observação clara, humana e específica sobre a pessoa",',
    '      "contextCondition": "quando/em qual contexto isso tende a valer",',
    '      "supportingEpisodeIds": ["ep-..."],',
    '      "contradictingEpisodeIds": ["ep-..."],',
    '      "evidenceQuotes": ["trecho literal curto do episódio citado"],',
    '      "reason": "justificativa baseada nas evidências",',
    '      "subject": "opcional para upsert_relation",',
    '      "relation": "opcional para upsert_relation",',
    '      "object": "opcional para upsert_relation",',
    '      "evidenceEpisodeIds": ["ep-..."]',
    '    }',
    '  ]',
    '}',
  ].join('\n');

  const prompt = JSON.stringify(
    {
      mode,
      activeDate: workingState.activeDate,
      userName: workingState.settings.userName,
      language: workingState.settings.language,
      currentLivingProfileSummary: map.livingProfileSummary ?? null,
      episodesWindow: contextEpisodes,
      existingActiveLearnings: currentLearningsPayload,
    },
    null,
    2,
  );

  // Helper to roll back MEANT -> OWED on any model/parse failure so zero experiences are lost or falsely marked LIVED
  const rollbackClaimedToOwed = (): GutoState => {
    const rolledEpisodes = claimedEpisodes.map((ep) =>
      batchIds.has(ep.id)
        ? {
            ...ep,
            assimilationState: 'OWED' as CognitiveAssimilationState,
            claimedAt: undefined,
            consolidated: false,
            retryCount: (ep.retryCount ?? 0) + 1,
          }
        : ep,
    );
    return {
      ...workingState,
      cognitiveMap: {
        ...map,
        episodes: rolledEpisodes,
        pendingConsolidationCount: countPendingOwedEpisodes(rolledEpisodes),
      },
    };
  };

  let rawText = '';
  let modelUsed = COGNITIVE_MODEL_PRIMARY;
  const structuredRunner = params.structuredRunner ?? null;
  try {
    if (structuredRunner) {
      const structured = await structuredRunner.generateStructured({
        systemInstruction,
        prompt,
        models: [COGNITIVE_MODEL_PRIMARY, COGNITIVE_MODEL_FALLBACK],
        thinkingLevel: 'LOW',
      });
      rawText = structured.text;
      modelUsed = structured.modelUsed;
    } else {
      const res = await params.ai.models.generateContent({
        model: COGNITIVE_MODEL_PRIMARY,
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        config: {
          systemInstruction,
          responseMimeType: 'application/json',
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        },
      });
      rawText = res.text ?? '';
    }
  } catch {
    try {
      if (structuredRunner) throw new Error('structured runner exhausted');
      modelUsed = COGNITIVE_MODEL_FALLBACK;
      const res = await params.ai.models.generateContent({
        model: COGNITIVE_MODEL_FALLBACK,
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        config: {
          systemInstruction,
          responseMimeType: 'application/json',
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        },
      });
      rawText = res.text ?? '';
    } catch {
      const rolledState = rollbackClaimedToOwed();
      return {
        ran: true,
        mode,
        reason: 'Falha temporária na chamada do modelo; lote devolvido de MEANT para OWED para tentativa futura.',
        episodesProcessed: 0,
        refusedEpisodeIds: [],
        recoveredEpisodeIds: recovered.recoveredIds,
        remainingOwedCount: countPendingOwedEpisodes(rolledState.cognitiveMap?.episodes ?? []),
        rejectedOperationsCount: 0,
        createdLearnings: [],
        updatedLearnings: [],
        retractedLearnings: [],
        upsertedRelations: [],
        livingProfileUpdated: false,
        modelUsed,
        nextState: rolledState,
      };
    }
  }

  const parsed = parseJsonObjectFromModelText(rawText);
  if (!parsed) {
    const rolledState = rollbackClaimedToOwed();
    return {
      ran: true,
      mode,
      reason: 'Modelo não retornou JSON estruturado válido; lote devolvido de MEANT para OWED.',
      episodesProcessed: 0,
      refusedEpisodeIds: [],
      recoveredEpisodeIds: recovered.recoveredIds,
      remainingOwedCount: countPendingOwedEpisodes(rolledState.cognitiveMap?.episodes ?? []),
      rejectedOperationsCount: 0,
      createdLearnings: [],
      updatedLearnings: [],
      retractedLearnings: [],
      upsertedRelations: [],
      livingProfileUpdated: false,
      modelUsed,
      nextState: rolledState,
    };
  }

  const nowIso = new Date().toISOString();
  // STRICT: only IDs actually presented in episodesWindow are valid!
  const sanitizePresentedIds = (ids?: string[]) =>
    Array.from(
      new Set(
        (ids ?? []).filter((id) => typeof id === 'string' && presentedMap.has(id)),
      ),
    );

  const nextLearnings = [...map.learnings];
  const nextRelations = [...map.relations];
  const createdLearnings: CognitiveLearning[] = [];
  const updatedLearnings: CognitiveLearning[] = [];
  const retractedLearnings: CognitiveLearning[] = [];
  const upsertedRelations: CognitiveTemporalEdge[] = [];
  const refusedMap = new Map<string, string>();
  let rejectedOperationsCount = 0;

  const validDomains = new Set<CognitiveDomain>([
    'training',
    'nutrition',
    'routine',
    'work',
    'energy',
    'social',
    'personal',
    'other',
  ]);
  const validStatuses = new Set<CognitiveLearningStatus>([
    'emerging_hypothesis',
    'consolidated',
    'contested',
    'revised',
    'retracted',
  ]);

  for (const op of parsed.operations) {
    if (!op || typeof op !== 'object') continue;

    if (op.action === 'refuse_episode' && typeof op.targetEpisodeId === 'string') {
      if (batchIds.has(op.targetEpisodeId)) {
        refusedMap.set(op.targetEpisodeId, op.reason?.trim() || 'Sem sinal cognitivo relevante.');
      } else {
        rejectedOperationsCount += 1;
      }
      continue;
    }

    if (op.action === 'create_learning' && typeof op.statement === 'string' && op.statement.trim()) {
      const candidateSupportIds = sanitizePresentedIds(op.supportingEpisodeIds);
      const grounding = verifyEvidenceGrounding({
        episodeIds: candidateSupportIds,
        presentedEpisodeMap: presentedMap,
        statementText: `${op.statement} ${op.contextCondition ?? ''}`,
        evidenceQuotes: op.evidenceQuotes,
      });
      if (!grounding.grounded) {
        rejectedOperationsCount += 1;
        continue;
      }

      let status: CognitiveLearningStatus =
        op.status && validStatuses.has(op.status) && op.status !== 'retracted'
          ? op.status
          : 'emerging_hypothesis';
      // Guardrail: single isolated episode cannot jump directly to `consolidated`
      if (status === 'consolidated' && grounding.verifiedIds.length < 2) {
        status = 'emerging_hypothesis';
      }

      const domain: CognitiveDomain =
        op.domain && validDomains.has(op.domain) ? op.domain : 'other';

      const newLearning: CognitiveLearning = {
        id: `lrn-${Date.now().toString(36)}-${(nextLearnings.length + 1).toString(36)}`,
        domain,
        statement: op.statement.trim(),
        contextCondition: op.contextCondition?.trim() || undefined,
        status,
        supportingEpisodeIds: grounding.verifiedIds,
        contradictingEpisodeIds: sanitizePresentedIds(op.contradictingEpisodeIds),
        evidenceAnchors: grounding.evidenceAnchors,
        validFrom: workingState.activeDate,
        createdAt: nowIso,
        updatedAt: nowIso,
        revisionHistory: [],
        needsRevalidation: false,
      };
      nextLearnings.push(newLearning);
      createdLearnings.push(newLearning);
      continue;
    }

    if (op.action === 'update_learning' && op.targetLearningId) {
      const idx = nextLearnings.findIndex((l) => l.id === op.targetLearningId);
      if (idx === -1) {
        rejectedOperationsCount += 1;
        continue;
      }
      const existing = nextLearnings[idx];
      const newSupportIds = sanitizePresentedIds(op.supportingEpisodeIds);
      const newContraIds = sanitizePresentedIds(op.contradictingEpisodeIds);
      const citedForUpdate = Array.from(new Set([...newSupportIds, ...newContraIds]));

      // Validate grounding when new episodes are cited
      let nextAnchors = existing.evidenceAnchors ?? [];
      if (citedForUpdate.length > 0) {
        const grounding = verifyEvidenceGrounding({
          episodeIds: citedForUpdate,
          presentedEpisodeMap: presentedMap,
          statementText: `${op.statement ?? existing.statement} ${op.contextCondition ?? existing.contextCondition ?? ''} ${op.reason ?? ''}`,
          evidenceQuotes: op.evidenceQuotes,
        });
        if (!grounding.grounded) {
          rejectedOperationsCount += 1;
          continue;
        }
        const anchorMap = new Map(nextAnchors.map((a) => [a.episodeId, a]));
        for (const a of grounding.evidenceAnchors) {
          anchorMap.set(a.episodeId, a);
        }
        nextAnchors = Array.from(anchorMap.values());
      } else if (!existing.needsRevalidation && mode !== 'rem_review') {
        rejectedOperationsCount += 1;
        continue;
      }

      const mergedSupport = Array.from(new Set([...existing.supportingEpisodeIds, ...newSupportIds]));
      const mergedContra = Array.from(new Set([...existing.contradictingEpisodeIds, ...newContraIds]));
      let nextStatus: CognitiveLearningStatus =
        op.status && validStatuses.has(op.status) ? op.status : existing.status;
      if (nextStatus === 'consolidated' && mergedSupport.length < 2) {
        nextStatus = 'emerging_hypothesis';
      }
      const nextStatement =
        typeof op.statement === 'string' && op.statement.trim()
          ? op.statement.trim()
          : existing.statement;

      const updated: CognitiveLearning = {
        ...existing,
        domain: op.domain && validDomains.has(op.domain) ? op.domain : existing.domain,
        statement: nextStatement,
        contextCondition:
          typeof op.contextCondition === 'string' && op.contextCondition.trim()
            ? op.contextCondition.trim()
            : existing.contextCondition,
        status: nextStatus,
        supportingEpisodeIds: mergedSupport,
        contradictingEpisodeIds: mergedContra,
        evidenceAnchors: nextAnchors,
        validUntil: nextStatus === 'retracted' ? workingState.activeDate : existing.validUntil,
        updatedAt: nowIso,
        needsRevalidation: false,
        revisionHistory: [
          ...existing.revisionHistory,
          {
            at: nowIso,
            previousStatus: existing.status,
            previousStatement: existing.statement,
            reason: op.reason?.trim() || 'Atualizado por nova evidência real.',
          },
        ],
      };
      nextLearnings[idx] = updated;
      if (nextStatus === 'retracted') {
        retractedLearnings.push(updated);
      } else {
        updatedLearnings.push(updated);
      }
      continue;
    }

    if (op.action === 'retract_learning' && op.targetLearningId) {
      const idx = nextLearnings.findIndex((l) => l.id === op.targetLearningId);
      if (idx === -1) {
        rejectedOperationsCount += 1;
        continue;
      }
      const existing = nextLearnings[idx];
      const newContraIds = sanitizePresentedIds(op.contradictingEpisodeIds);
      const mergedContra = Array.from(new Set([...existing.contradictingEpisodeIds, ...newContraIds]));
      const retracted: CognitiveLearning = {
        ...existing,
        status: 'retracted',
        contradictingEpisodeIds: mergedContra,
        validUntil: workingState.activeDate,
        updatedAt: nowIso,
        needsRevalidation: false,
        revisionHistory: [
          ...existing.revisionHistory,
          {
            at: nowIso,
            previousStatus: existing.status,
            previousStatement: existing.statement,
            reason: op.reason?.trim() || 'Retratado após evidências contrárias.',
          },
        ],
      };
      nextLearnings[idx] = retracted;
      retractedLearnings.push(retracted);
      continue;
    }

    if (
      op.action === 'upsert_relation' &&
      typeof op.subject === 'string' &&
      typeof op.relation === 'string' &&
      typeof op.object === 'string' &&
      op.subject.trim() &&
      op.relation.trim() &&
      op.object.trim()
    ) {
      const candidateEvIds = sanitizePresentedIds(op.evidenceEpisodeIds ?? op.supportingEpisodeIds);
      const grounding = verifyEvidenceGrounding({
        episodeIds: candidateEvIds,
        presentedEpisodeMap: presentedMap,
        statementText: `${op.subject} ${op.relation} ${op.object}`,
        evidenceQuotes: op.evidenceQuotes,
      });
      if (!grounding.grounded) {
        rejectedOperationsCount += 1;
        continue;
      }
      const edge: CognitiveTemporalEdge = {
        id: `rel-${Date.now().toString(36)}-${(nextRelations.length + 1).toString(36)}`,
        subject: op.subject.trim(),
        relation: op.relation.trim(),
        object: op.object.trim(),
        evidenceEpisodeIds: grounding.verifiedIds,
        validFrom: workingState.activeDate,
        recordedAt: nowIso,
      };
      // Graphiti Entity Resolution + Bi-temporal deduplication/invalidation
      const edgeSubjCanon = canonicalizeEntity(edge.subject);
      const edgeRelCanon = canonicalizeEntity(edge.relation);
      const edgeObjCanon = canonicalizeEntity(edge.object);
      let mergedIntoExisting = false;

      for (let i = 0; i < nextRelations.length; i += 1) {
        const prev = nextRelations[i];
        if (prev.validUntil) continue;
        const prevSubjCanon = canonicalizeEntity(prev.subject);
        const prevRelCanon = canonicalizeEntity(prev.relation);
        const prevObjCanon = canonicalizeEntity(prev.object);

        if (prevSubjCanon === edgeSubjCanon && prevRelCanon === edgeRelCanon) {
          if (prevObjCanon === edgeObjCanon) {
            nextRelations[i] = {
              ...prev,
              evidenceEpisodeIds: Array.from(
                new Set([...prev.evidenceEpisodeIds, ...edge.evidenceEpisodeIds]),
              ),
            };
            upsertedRelations.push(nextRelations[i]);
            mergedIntoExisting = true;
            break;
          }
          nextRelations[i] = {
            ...prev,
            validUntil: workingState.activeDate,
            supersededById: edge.id,
          };
        }
      }
      if (!mergedIntoExisting) {
        nextRelations.push(edge);
        upsertedRelations.push(edge);
      }
    }
  }

  // Step 5: Transition ONLY the exact presented batchIds (MEANT -> LIVED or REFUSED).
  // Any OWED episodes beyond maxBatchSize remain untouched as OWED!
  const nextEpisodes = claimedEpisodes.map((ep) => {
    if (!batchIds.has(ep.id)) return ep;
    const refusalReason = refusedMap.get(ep.id);
    if (refusalReason) {
      return {
        ...ep,
        assimilationState: 'REFUSED' as CognitiveAssimilationState,
        claimedAt: undefined,
        assimilatedAt: nowIso,
        refusalReason,
        consolidated: false,
      };
    }
    return {
      ...ep,
      assimilationState: 'LIVED' as CognitiveAssimilationState,
      claimedAt: undefined,
      assimilatedAt: nowIso,
      consolidated: true,
    };
  });

  const remainingOwedCount = countPendingOwedEpisodes(nextEpisodes);
  const nextLivingSummary = parsed.livingProfileSummary ?? map.livingProfileSummary;
  const livingProfileUpdated =
    Boolean(parsed.livingProfileSummary) && parsed.livingProfileSummary !== map.livingProfileSummary;

  const nextState: GutoState = {
    ...workingState,
    cognitiveMap: {
      episodes: nextEpisodes,
      learnings: nextLearnings,
      relations: nextRelations,
      livingProfileSummary: nextLivingSummary,
      lastConsolidatedAt: nowIso,
      lastRemSynthesisAt: mode === 'rem_review' ? nowIso : map.lastRemSynthesisAt,
      pendingConsolidationCount: remainingOwedCount,
    },
  };

  return {
    ran: true,
    mode,
    reason: parsed.reflectionNote || 'Consolidação concluída com ancoragem estrita nas evidências apresentadas.',
    episodesProcessed: batchEpisodes.length,
    refusedEpisodeIds: Array.from(refusedMap.keys()),
    recoveredEpisodeIds: recovered.recoveredIds,
    remainingOwedCount,
    rejectedOperationsCount,
    createdLearnings,
    updatedLearnings,
    retractedLearnings,
    upsertedRelations,
    livingProfileUpdated,
    modelUsed,
    reflectionNote: parsed.reflectionNote,
    nextState,
  };
}
