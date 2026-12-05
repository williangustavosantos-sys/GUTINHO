import { type GoogleGenAI, ThinkingLevel } from '@google/genai';
import { getActiveMemories, getMemoriesNeedingFollowUp } from './guto-engine';
import { getActiveOperationalFacts } from './guto-memory';
import type {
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

const GREETING_NOISE_PATTERNS = [
  /^(oi|ola|olá|opa|eai|e aí|fala|salve|bom dia|boa tarde|boa noite|tudo bem|td bem|blz|beleza|ok|okay|valeu|obrigado|obrigada|vlw|show|top|perfeito|combinado|hi|hello|hey|good morning|good evening|thanks|thank you|ciao|buongiorno|buonasera|grazie|va bene|perfetto)[!.,?\s]*$/i,
];

function normalizeTokens(text: string): string[] {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 3);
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

export function isCognitiveLowSignalMessage(rawText: string): boolean {
  const trimmed = rawText.trim();
  if (trimmed.length < 14) return true;
  if (GREETING_NOISE_PATTERNS.some((re) => re.test(trimmed))) return true;
  const tokens = normalizeTokens(trimmed);
  return tokens.length < 3;
}

/**
 * Geometric/lexical surprisal estimator (inspired by Honcho surprisal gating):
 * Returns 0..1 indicating how novel or tension-bearing an episode is relative to existing episodes and learnings.
 */
export function computeEpisodeSurprisal(
  rawExcerpt: string,
  map: CognitiveMapState,
): { surprisalScore: number; noveltyReason: string } {
  const tokens = normalizeTokens(rawExcerpt);
  if (tokens.length === 0) {
    return { surprisalScore: 0, noveltyReason: 'empty_signal' };
  }

  const activeEpisodes = map.episodes.filter((e) => !e.retracted);
  const activeLearnings = map.learnings.filter(
    (l) => l.status === 'emerging_hypothesis' || l.status === 'consolidated' || l.status === 'contested',
  );

  if (activeEpisodes.length === 0 && activeLearnings.length === 0) {
    return { surprisalScore: 0.85, noveltyReason: 'initial_experience' };
  }

  let maxEpisodeSim = 0;
  for (const ep of activeEpisodes.slice(-25)) {
    const sim = jaccardSimilarity(tokens, normalizeTokens(ep.rawExcerpt));
    if (sim > maxEpisodeSim) maxEpisodeSim = sim;
  }

  // Detect natural polarity shift markers (contradiction / change over time) without domain hardcoding
  const norm = rawExcerpt
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
  const hasShiftCue =
    /\b(nao mais|nao esta mais|parou de|mudou|na verdade|diferente|piorou|nao ajudou|nao resolveu|no longer|stopped helping|changed|actually|non aiuta piu|cambiato)\b/.test(
      norm,
    );

  let overlapsExistingLearning = false;
  for (const l of activeLearnings) {
    if (jaccardSimilarity(tokens, normalizeTokens(`${l.statement} ${l.contextCondition ?? ''}`)) >= 0.14) {
      overlapsExistingLearning = true;
      break;
    }
  }

  if (hasShiftCue && overlapsExistingLearning) {
    return { surprisalScore: 0.96, noveltyReason: 'potential_contradiction_or_shift' };
  }

  // Exact near-duplicate of an already captured episode has low surprisal
  if (maxEpisodeSim >= 0.78) {
    return { surprisalScore: 0.12, noveltyReason: 'redundant_repetition' };
  }

  // Recurring theme in a new situation (moderate similarity) OR totally new life dimension
  const novelty = Number(Math.max(0.25, Math.min(0.92, 1 - maxEpisodeSim * 0.65)).toFixed(2));
  const reason = overlapsExistingLearning
    ? 'new_evidence_for_active_learning'
    : maxEpisodeSim >= 0.2
      ? 'recurring_cross_episode_signal'
      : 'new_life_experience';
  return { surprisalScore: novelty, noveltyReason: reason };
}

/**
 * Captura um episódio bruto imutável (Nível 5) a partir de conversa ou evento real do aplicativo.
 * Não rotula padrões manualmente nem cria regras rígidas — apenas preserva evidência crua datada.
 */
export function captureCognitiveEpisode(
  state: GutoState,
  params: {
    rawExcerpt: string;
    date?: string;
    source?: CognitiveEpisode['source'];
    domainHint?: CognitiveDomain;
    forceCapture?: boolean;
  },
): { nextState: GutoState; captured: CognitiveEpisode | null; skippedReason?: string } {
  const cleanExcerpt = params.rawExcerpt.trim().replace(/\s+/g, ' ').slice(0, 480);
  if (!params.forceCapture && isCognitiveLowSignalMessage(cleanExcerpt)) {
    return { nextState: state, captured: null, skippedReason: 'low_signal_message' };
  }

  const map = ensureCognitiveMap(state);
  const { surprisalScore, noveltyReason } = computeEpisodeSurprisal(cleanExcerpt, map);
  if (!params.forceCapture && surprisalScore < 0.18) {
    return { nextState: state, captured: null, skippedReason: noveltyReason };
  }

  const nowIso = new Date().toISOString();
  const id = `ep-${Date.now().toString(36)}-${(map.episodes.length + 1).toString(36)}`;
  const episode: CognitiveEpisode = {
    id,
    date: params.date ?? state.activeDate,
    recordedAt: nowIso,
    source: params.source ?? 'chat',
    rawExcerpt: cleanExcerpt,
    domainHint: params.domainHint ?? 'other',
    surprisalScore,
    consolidated: false,
  };

  const nextMap: CognitiveMapState = {
    ...map,
    episodes: [...map.episodes, episode].slice(-120),
    pendingConsolidationCount: map.pendingConsolidationCount + 1,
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
 * Retracted Grounding (inspirado em Hindsight `retractions.py` + Graphiti bi-temporal):
 * Retrata uma evidência bruta sem apagar histórico e propaga imediatamente a revisão
 * para todo aprendizado apoiado por ela.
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
    if (remainingSupport.length === 0) {
      return {
        ...learning,
        supportingEpisodeIds: [],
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
        pendingConsolidationCount: map.pendingConsolidationCount + (affectedLearningIds.length > 0 ? 1 : 0),
      },
    },
    retractedEpisode: true,
    affectedLearningIds,
  };
}

/**
 * Constrói a visão hierárquica de 6 níveis (Floorplan + TiMEM) SEM duplicar o estado oficial:
 * Níveis 1 a 4 são projeções ao vivo do GutoState oficial; Níveis 5 e 6 vivem no CognitiveMap.
 */
export function buildHierarchicalFloorplan(state: GutoState) {
  const map = ensureCognitiveMap(state);
  const cal = state.activation.calibration;
  const activeFacts = getActiveOperationalFacts(state.operationalFacts, state.activeDate);
  const activeMems = getActiveMemories(state);
  const unresolvedMems = getMemoriesNeedingFollowUp(state);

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
      activeCount: map.episodes.filter((e) => !e.retracted).length,
      unconsolidatedCount: map.episodes.filter((e) => !e.retracted && !e.consolidated).length,
      recent: map.episodes
        .filter((e) => !e.retracted)
        .slice(-12)
        .map((e) => ({
          id: e.id,
          date: e.date,
          domain: e.domainHint,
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
    },
  };
}

/**
 * Entrega uma fatia ultracompacta do Mapa Cognitivo (Nível 6) pronta para o prompt do GUTO,
 * evitando despejar histórico bruto. Para detalhes, a IA usa a ferramenta `query_cognitive_map`.
 */
export function buildCompactCognitiveContext(
  state: GutoState,
  userMessage: string,
): {
  activeLearnings: Array<{
    id: string;
    domain: CognitiveDomain;
    status: CognitiveLearningStatus;
    statement: string;
    contextCondition?: string;
    evidenceCount: number;
  }>;
  activeRelations: Array<{
    subject: string;
    relation: string;
    object: string;
    validFrom: string;
  }>;
} {
  const map = ensureCognitiveMap(state);
  const validLearnings = map.learnings.filter(
    (l) =>
      l.status === 'consolidated' ||
      l.status === 'revised' ||
      l.status === 'emerging_hypothesis' ||
      l.status === 'contested',
  );
  const validRelations = map.relations.filter((r) => !r.validUntil);

  if (validLearnings.length === 0 && validRelations.length === 0) {
    return { activeLearnings: [], activeRelations: [] };
  }

  // On pure greetings, still keep at most 0 extra context so we never leak irrelevant observations
  if (isCognitiveLowSignalMessage(userMessage)) {
    return { activeLearnings: [], activeRelations: [] };
  }

  const queryTokens = normalizeTokens(userMessage);
  const scoredLearnings = validLearnings
    .map((l) => {
      const lTokens = normalizeTokens(`${l.statement} ${l.contextCondition ?? ''} ${l.domain}`);
      const lex = jaccardSimilarity(queryTokens, lTokens);
      const priority =
        l.status === 'consolidated' || l.status === 'revised'
          ? 0.25
          : l.status === 'contested'
            ? 0.18
            : 0.1;
      return { learning: l, score: lex + priority };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, 6)
    .map(({ learning }) => ({
      id: learning.id,
      domain: learning.domain,
      status: learning.status,
      statement: learning.statement,
      ...(learning.contextCondition ? { contextCondition: learning.contextCondition } : {}),
      evidenceCount: learning.supportingEpisodeIds.length,
    }));

  const activeRelations = validRelations.slice(-6).map((r) => ({
    subject: r.subject,
    relation: r.relation,
    object: r.object,
    validFrom: r.validFrom,
  }));

  return { activeLearnings: scoredLearnings, activeRelations };
}

/**
 * Ferramenta de drill-down sob demanda (`query_cognitive_map`):
 * Permite à inteligência consultar detalhes de qualquer nível do Mapa Cognitivo ou inspecionar
 * as evidências brutas (Nível 5) que sustentam ou contestam um aprendizado (Nível 6).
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
        score: jaccardSimilarity(qTokens, normalizeTokens(`${l.statement} ${l.contextCondition ?? ''}`)),
      }))
      .filter((x) => x.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, 6)
      .map((x) => x.learning);

    const matchedEpisodes = map.episodes
      .filter((e) => !e.retracted)
      .map((e) => ({
        episode: e,
        score: jaccardSimilarity(qTokens, normalizeTokens(e.rawExcerpt)),
      }))
      .filter((x) => x.score > 0)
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
  action: 'create_learning' | 'update_learning' | 'retract_learning' | 'upsert_relation';
  targetLearningId?: string;
  domain?: CognitiveDomain;
  status?: CognitiveLearningStatus;
  statement?: string;
  contextCondition?: string;
  supportingEpisodeIds?: string[];
  contradictingEpisodeIds?: string[];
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
}

export interface CognitiveConsolidationResult {
  ran: boolean;
  reason: string;
  episodesProcessed: number;
  createdLearnings: CognitiveLearning[];
  updatedLearnings: CognitiveLearning[];
  retractedLearnings: CognitiveLearning[];
  upsertedRelations: CognitiveTemporalEdge[];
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
    };
  } catch {
    return null;
  }
}

/**
 * Consolidação cognitiva incremental e anti-deriva (inspirada em Hindsight Consolidator + Honcho Dreamer + AutoMem):
 * - Roda APENAS quando existem episódios novos não consolidados ou aprendizados aguardando revalidação.
 * - Entrega à Gemini os episódios brutos originais (nunca resumo de resumo!) para evitar alucinação acumulada.
 * - NÃO usa regras arbitrárias fixas ("3 vezes = aprendido", "55% confiança", "expira em 60 dias").
 * - Descobre padrões em QUALQUER domínio da vida da pessoa (treino, trabalho, foco, família, sono, humor, alimentação),
 *   formula hipóteses contextualizadas, consolida quando há evidência consistente e revisa/retrata quando a realidade muda.
 */
export async function runCognitiveConsolidationWithGemini(params: {
  state: GutoState;
  ai: GoogleGenAI;
  force?: boolean;
}): Promise<CognitiveConsolidationResult> {
  const map = ensureCognitiveMap(params.state);
  const unconsolidated = map.episodes.filter((e) => !e.retracted && !e.consolidated);
  const needsReval = map.learnings.filter((l) => l.needsRevalidation && l.status !== 'retracted');

  if (!params.force && unconsolidated.length === 0 && needsReval.length === 0) {
    return {
      ran: false,
      reason: 'Nenhum episódio novo com novidade relevante nem aprendizado aguardando revalidação.',
      episodesProcessed: 0,
      createdLearnings: [],
      updatedLearnings: [],
      retractedLearnings: [],
      upsertedRelations: [],
      nextState: params.state,
    };
  }

  // Provide raw evidence for all active learnings (AutoMem anti-drift regeneration) + unconsolidated episodes
  const activeLearnings = map.learnings.filter((l) => l.status !== 'retracted');
  const referencedIds = new Set<string>();
  for (const l of activeLearnings) {
    for (const id of l.supportingEpisodeIds) referencedIds.add(id);
    for (const id of l.contradictingEpisodeIds) referencedIds.add(id);
  }
  const activeEpisodeMap = new Map(
    map.episodes.filter((e) => !e.retracted).map((e) => [e.id, e]),
  );

  // Include recent context window of episodes so Gemini can connect episodes across days/weeks
  const contextEpisodes = map.episodes
    .filter((e) => !e.retracted)
    .slice(-30)
    .map((e) => ({
      id: e.id,
      date: e.date,
      source: e.source,
      isNew: !e.consolidated,
      rawExcerpt: e.rawExcerpt,
    }));

  const currentLearningsPayload = activeLearnings.map((l) => ({
    id: l.id,
    domain: l.domain,
    status: l.status,
    statement: l.statement,
    contextCondition: l.contextCondition ?? null,
    needsRevalidation: Boolean(l.needsRevalidation),
    supportingEvidence: l.supportingEpisodeIds
      .map((id) => activeEpisodeMap.get(id))
      .filter((e): e is CognitiveEpisode => Boolean(e))
      .map((e) => ({ id: e.id, date: e.date, rawExcerpt: e.rawExcerpt })),
    contradictingEvidence: l.contradictingEpisodeIds
      .map((id) => activeEpisodeMap.get(id))
      .filter((e): e is CognitiveEpisode => Boolean(e))
      .map((e) => ({ id: e.id, date: e.date, rawExcerpt: e.rawExcerpt })),
  }));

  const systemInstruction = [
    'Você é o motor de consolidação cognitiva do GUTO (Mapa Cognitivo da Dupla).',
    'Sua função é analisar APENAS evidências brutas reais vividas pela pessoa ao longo do tempo e atualizar o Nível 6 (aprendizados contextualizados e relações temporais).',
    'PRINCÍPIOS RÍGIDOS:',
    '1. NUNCA invente padrões que não estejam claramente apoiados nos episódios fornecidos.',
    '2. NUNCA generalize um evento isolado como certeza definitiva: se algo apareceu só uma vez e parece significativo, crie no máximo como `emerging_hypothesis` ou aguarde mais evidências.',
    '3. Quando múltiplos episódios distintos mostrarem uma recorrência real e coerente em qualquer domínio da vida (trabalho, foco, rotina, família, sono, energia, treino, alimentação, humor), promova para `consolidated`, sempre descrevendo a condição de contexto (`contextCondition`) em linguagem humana clara.',
    '4. RECONHECIMENTO DE CONTRADIÇÃO E REVISÃO: Se novos episódios contradizerem ou mostrarem que um aprendizado anterior deixou de valer, NÃO ignore e NÃO apague a história silenciosamente — atualize o aprendizado existente para `contested`, `revised` (com novo `statement` mais preciso e contextual) ou `retracted` (se deixou de ser verdade), citando os `contradictingEpisodeIds` e explicando no `reason`.',
    '5. Todo aprendizado DEVE citar `supportingEpisodeIds` reais da lista de episódios fornecida.',
    '6. Nunca sobrescreva prescrições oficiais de treino/dieta nem fabrique números nutricionais.',
    'Responda EXCLUSIVAMENTE com JSON válido no formato:',
    '{',
    '  "reflectionNote": "resumo curto do que mudou ou por que nada mudou",',
    '  "operations": [',
    '    {',
    '      "action": "create_learning" | "update_learning" | "retract_learning" | "upsert_relation",',
    '      "targetLearningId": "obrigatório em update_learning/retract_learning",',
    '      "domain": "training" | "nutrition" | "routine" | "work" | "energy" | "social" | "personal" | "other",',
    '      "status": "emerging_hypothesis" | "consolidated" | "contested" | "revised" | "retracted",',
    '      "statement": "observação clara, humana e específica",',
    '      "contextCondition": "quando/em qual contexto isso tende a valer",',
    '      "supportingEpisodeIds": ["ep-..."],',
    '      "contradictingEpisodeIds": ["ep-..."],',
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
      activeDate: params.state.activeDate,
      userName: params.state.settings.userName,
      language: params.state.settings.language,
      episodesWindow: contextEpisodes,
      existingActiveLearnings: currentLearningsPayload,
    },
    null,
    2,
  );

  let rawText = '';
  let modelUsed = COGNITIVE_MODEL_PRIMARY;
  try {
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
  } catch {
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
  }

  const parsed = parseJsonObjectFromModelText(rawText);
  if (!parsed) {
    return {
      ran: true,
      reason: 'Modelo não retornou JSON estruturado válido; nenhuma alteração aplicada.',
      episodesProcessed: 0,
      createdLearnings: [],
      updatedLearnings: [],
      retractedLearnings: [],
      upsertedRelations: [],
      modelUsed,
      nextState: params.state,
    };
  }

  const nowIso = new Date().toISOString();
  const validEpisodeIds = new Set(map.episodes.filter((e) => !e.retracted).map((e) => e.id));
  const sanitizeIds = (ids?: string[]) =>
    Array.from(new Set((ids ?? []).filter((id) => typeof id === 'string' && validEpisodeIds.has(id))));

  const nextLearnings = [...map.learnings];
  const nextRelations = [...map.relations];
  const createdLearnings: CognitiveLearning[] = [];
  const updatedLearnings: CognitiveLearning[] = [];
  const retractedLearnings: CognitiveLearning[] = [];
  const upsertedRelations: CognitiveTemporalEdge[] = [];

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

    if (op.action === 'create_learning' && typeof op.statement === 'string' && op.statement.trim()) {
      const supportIds = sanitizeIds(op.supportingEpisodeIds);
      if (supportIds.length === 0) continue; // Strict evidence grounding: never create ungrounded learnings!
      const status: CognitiveLearningStatus =
        op.status && validStatuses.has(op.status) && op.status !== 'retracted'
          ? op.status
          : 'emerging_hypothesis';
      const domain: CognitiveDomain =
        op.domain && validDomains.has(op.domain) ? op.domain : 'other';

      const newLearning: CognitiveLearning = {
        id: `lrn-${Date.now().toString(36)}-${(nextLearnings.length + 1).toString(36)}`,
        domain,
        statement: op.statement.trim(),
        contextCondition: op.contextCondition?.trim() || undefined,
        status,
        supportingEpisodeIds: supportIds,
        contradictingEpisodeIds: sanitizeIds(op.contradictingEpisodeIds),
        validFrom: params.state.activeDate,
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
      if (idx === -1) continue;
      const existing = nextLearnings[idx];
      const mergedSupport = Array.from(
        new Set([...existing.supportingEpisodeIds, ...sanitizeIds(op.supportingEpisodeIds)]),
      );
      const mergedContra = Array.from(
        new Set([...existing.contradictingEpisodeIds, ...sanitizeIds(op.contradictingEpisodeIds)]),
      );
      const nextStatus: CognitiveLearningStatus =
        op.status && validStatuses.has(op.status) ? op.status : existing.status;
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
        validUntil: nextStatus === 'retracted' ? params.state.activeDate : existing.validUntil,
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
      if (idx === -1) continue;
      const existing = nextLearnings[idx];
      const mergedContra = Array.from(
        new Set([...existing.contradictingEpisodeIds, ...sanitizeIds(op.contradictingEpisodeIds)]),
      );
      const retracted: CognitiveLearning = {
        ...existing,
        status: 'retracted',
        contradictingEpisodeIds: mergedContra,
        validUntil: params.state.activeDate,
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
      const evIds = sanitizeIds(op.evidenceEpisodeIds ?? op.supportingEpisodeIds);
      if (evIds.length === 0) continue;
      const edge: CognitiveTemporalEdge = {
        id: `rel-${Date.now().toString(36)}-${(nextRelations.length + 1).toString(36)}`,
        subject: op.subject.trim(),
        relation: op.relation.trim(),
        object: op.object.trim(),
        evidenceEpisodeIds: evIds,
        validFrom: params.state.activeDate,
        recordedAt: nowIso,
      };
      // Bi-temporal supersede: close any previous open relation with same subject + relation and different object
      for (let i = 0; i < nextRelations.length; i += 1) {
        const prev = nextRelations[i];
        if (
          !prev.validUntil &&
          prev.subject.toLowerCase() === edge.subject.toLowerCase() &&
          prev.relation.toLowerCase() === edge.relation.toLowerCase() &&
          prev.object.toLowerCase() !== edge.object.toLowerCase()
        ) {
          nextRelations[i] = {
            ...prev,
            validUntil: params.state.activeDate,
            supersededById: edge.id,
          };
        }
      }
      nextRelations.push(edge);
      upsertedRelations.push(edge);
    }
  }

  // Mark processed episodes as consolidated
  const unconsolidatedSet = new Set(unconsolidated.map((e) => e.id));
  const nextEpisodes = map.episodes.map((ep) =>
    unconsolidatedSet.has(ep.id) ? { ...ep, consolidated: true } : ep,
  );

  const nextState: GutoState = {
    ...params.state,
    cognitiveMap: {
      episodes: nextEpisodes,
      learnings: nextLearnings,
      relations: nextRelations,
      lastConsolidatedAt: nowIso,
      pendingConsolidationCount: 0,
    },
  };

  return {
    ran: true,
    reason: parsed.reflectionNote || 'Consolidação concluída com base nas evidências reais.',
    episodesProcessed: unconsolidated.length,
    createdLearnings,
    updatedLearnings,
    retractedLearnings,
    upsertedRelations,
    modelUsed,
    reflectionNote: parsed.reflectionNote,
    nextState,
  };
}
