import type {
  CognitiveDomain,
  CognitiveEpisode,
  CognitiveLearning,
  CognitiveTemporalEdge,
  GutoState,
} from './guto-types';
import type { SqliteFtsMatch } from './guto-sqlite';

const STOPWORDS = new Set([
  'que', 'com', 'para', 'pra', 'por', 'uma', 'uns', 'umas', 'dos', 'das', 'nos', 'nas', 'meu', 'minha',
  'meus', 'minhas', 'seu', 'sua', 'seus', 'suas', 'isso', 'essa', 'esse', 'aqui', 'ali', 'hoje', 'agora',
  'sobre', 'esta', 'este', 'estou', 'estava', 'muito', 'muita', 'mais', 'menos', 'como', 'quando',
  'onde', 'qual', 'quais', 'faco', 'fazer', 'fez', 'foi', 'ser', 'ter', 'tem', 'tenho', 'novo', 'nova',
  'the', 'and', 'for', 'with', 'how', 'what', 'when', 'where', 'this', 'that', 'have', 'has', 'was',
  'are', 'not', 'but', 'just', 'very', 'from', 'about', 'today', 'now',
  'che', 'con', 'per', 'una', 'uno', 'mio', 'mia', 'miei', 'oggi', 'molto', 'come', 'quando', 'dove',
  'sono', 'stato', 'stata', 'questo', 'questa', 'anche', 'ancora',
]);

export function normalizeForSearch(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function tokenizeForBm25(text: string): string[] {
  const raw = normalizeForSearch(text)
    .split(/\s+/)
    .filter((w) => w.length >= 2);
  const filtered = raw.filter((w) => w.length >= 3 && !STOPWORDS.has(w));
  return filtered.length > 0 ? filtered : raw.filter((w) => !STOPWORDS.has(w));
}

// ============================================================================
// 1. GRAPHITI: Canonical Entity Resolution & Bi-Temporal Point-in-Time Graph
// ============================================================================

export function canonicalizeEntity(raw: string): string {
  return raw
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/^(meu|minha|meus|minhas|o|a|os|as|no|na|do|da|my|the|il|lo|la|i|gli|le)\s+/i, '')
    .replace(/[^a-z0-9\s_-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export interface CanonicalEntityNode {
  canonicalKey: string;
  displayLabel: string;
  aliases: string[];
  outgoingRelationIds: string[];
  incomingRelationIds: string[];
}

/**
 * Resolves entity surface forms (e.g., "Meu joelho direito", "Joelho direito") into
 * canonical graph nodes with adjacency lists for 1-hop typed graph traversal.
 */
export function buildCanonicalEntityIndex(
  relations: readonly CognitiveTemporalEdge[],
): Map<string, CanonicalEntityNode> {
  const index = new Map<string, CanonicalEntityNode>();

  const ensureNode = (rawLabel: string): CanonicalEntityNode => {
    const key = canonicalizeEntity(rawLabel) || rawLabel.trim().toLowerCase();
    let node = index.get(key);
    if (!node) {
      node = {
        canonicalKey: key,
        displayLabel: rawLabel.trim(),
        aliases: [rawLabel.trim()],
        outgoingRelationIds: [],
        incomingRelationIds: [],
      };
      index.set(key, node);
    } else if (!node.aliases.includes(rawLabel.trim())) {
      node.aliases.push(rawLabel.trim());
    }
    return node;
  };

  for (const rel of relations) {
    if (rel.validUntil) continue;
    const subj = ensureNode(rel.subject);
    const obj = ensureNode(rel.object);
    if (!subj.outgoingRelationIds.includes(rel.id)) subj.outgoingRelationIds.push(rel.id);
    if (!obj.incomingRelationIds.includes(rel.id)) obj.incomingRelationIds.push(rel.id);
  }

  return index;
}

/**
 * Bi-temporal point-in-time query (Graphiti):
 * Returns relations that were valid in the real world on `asOfDate` (YYYY-MM-DD).
 */
export function queryRelationsAsOf(
  relations: readonly CognitiveTemporalEdge[],
  asOfDate: string,
): CognitiveTemporalEdge[] {
  return relations.filter((rel) => {
    if (rel.validFrom > asOfDate) return false;
    if (rel.validUntil && rel.validUntil < asOfDate) return false;
    return true;
  });
}

/**
 * 1-hop typed knowledge graph traversal from a query string:
 * Finds canonical entity nodes mentioned in the query (or connected via matched seed entities)
 * and returns connected active relations ranked by entity match specificity.
 */
export function traverseKnowledgeGraph1Hop(params: {
  query: string;
  relations: readonly CognitiveTemporalEdge[];
  seedEntityKeys?: readonly string[];
  asOfDate?: string;
}): Array<{ relation: CognitiveTemporalEdge; score: number; matchedEntity: string }> {
  const activeRels = params.asOfDate
    ? queryRelationsAsOf(params.relations, params.asOfDate)
    : params.relations.filter((r) => !r.validUntil);
  if (activeRels.length === 0) return [];

  const normQuery = normalizeForSearch(params.query);
  const queryTokens = tokenizeForBm25(params.query);
  const entityIndex = buildCanonicalEntityIndex(activeRels);
  const seedSet = new Set((params.seedEntityKeys ?? []).map((k) => canonicalizeEntity(k)));

  const matchedNodes: Array<{ node: CanonicalEntityNode; strength: number }> = [];
  for (const node of entityIndex.values()) {
    if (!node.canonicalKey) continue;
    if (seedSet.has(node.canonicalKey)) {
      matchedNodes.push({ node, strength: 0.9 });
      continue;
    }
    if (node.canonicalKey.length >= 3 && normQuery.includes(node.canonicalKey)) {
      matchedNodes.push({ node, strength: 1.0 });
      continue;
    }
    const nodeTokens = tokenizeForBm25(node.canonicalKey);
    const hits = nodeTokens.filter((nt) =>
      queryTokens.some((qt) => qt === nt || (Math.min(qt.length, nt.length) >= 5 && (qt.startsWith(nt.slice(0, 5)) || nt.startsWith(qt.slice(0, 5))))),
    ).length;
    if (nodeTokens.length > 0 && hits / nodeTokens.length >= 0.5) {
      matchedNodes.push({ node, strength: 0.65 * (hits / nodeTokens.length) });
    }
  }

  if (matchedNodes.length === 0) return [];

  const relById = new Map(activeRels.map((r) => [r.id, r]));
  const scored = new Map<string, { relation: CognitiveTemporalEdge; score: number; matchedEntity: string }>();
  const neighborEntityKeys = new Map<string, number>();

  for (const { node, strength } of matchedNodes) {
    for (const relId of [...node.outgoingRelationIds, ...node.incomingRelationIds]) {
      const rel = relById.get(relId);
      if (!rel) continue;
      const prev = scored.get(relId);
      if (!prev || strength > prev.score) {
        scored.set(relId, { relation: rel, score: strength, matchedEntity: node.canonicalKey });
      }
      const subjKey = canonicalizeEntity(rel.subject);
      const objKey = canonicalizeEntity(rel.object);
      const neighborKey = subjKey === node.canonicalKey ? objKey : subjKey;
      if (neighborKey && neighborKey !== node.canonicalKey) {
        const prevNeighborStrength = neighborEntityKeys.get(neighborKey) ?? 0;
        if (strength > prevNeighborStrength) {
          neighborEntityKeys.set(neighborKey, strength);
        }
      }
    }
  }

  // True 1-hop expansion from adjacent canonical entities with decayed weight
  for (const [neighborKey, parentStrength] of neighborEntityKeys.entries()) {
    const neighborNode = entityIndex.get(neighborKey);
    if (!neighborNode) continue;
    const hopScore = parentStrength * 0.72;
    for (const relId of [...neighborNode.outgoingRelationIds, ...neighborNode.incomingRelationIds]) {
      const rel = relById.get(relId);
      if (!rel) continue;
      const prev = scored.get(relId);
      if (!prev || hopScore > prev.score) {
        scored.set(relId, { relation: rel, score: hopScore, matchedEntity: neighborKey });
      }
    }
  }

  return Array.from(scored.values()).sort((a, b) => b.score - a.score);
}

// ============================================================================
// 2. GBRAIN + KHOJ: Okapi BM25 + Reciprocal Rank Fusion (RRF) Hybrid Retrieval
// ============================================================================

export interface Bm25Document {
  id: string;
  text: string;
  domain?: CognitiveDomain;
}

/**
 * Pure TypeScript Okapi BM25 scorer (k1 = 1.5, b = 0.75) for deterministic
 * lexical ranking when SQLite FTS5 isn't queried or alongside FTS5 hits.
 */
export function scoreBm25Documents(
  query: string,
  documents: readonly Bm25Document[],
): Array<{ id: string; score: number }> {
  const qTerms = Array.from(new Set(tokenizeForBm25(query)));
  if (qTerms.length === 0 || documents.length === 0) return [];

  const tokenizedDocs = documents.map((d) => ({
    id: d.id,
    tokens: tokenizeForBm25(d.text),
  }));

  const N = tokenizedDocs.length;
  const avgDocLen =
    tokenizedDocs.reduce((acc, d) => acc + d.tokens.length, 0) / Math.max(1, N);
  const k1 = 1.5;
  const b = 0.75;

  // Compute document frequency per query term (prefix-stem tolerant for >= 5 chars)
  const termMatchesToken = (q: string, tok: string): boolean => {
    if (q === tok) return true;
    const minLen = Math.min(q.length, tok.length);
    return minLen >= 5 && (q.startsWith(tok.slice(0, minLen)) || tok.startsWith(q.slice(0, minLen)));
  };

  const df = new Map<string, number>();
  for (const q of qTerms) {
    let count = 0;
    for (const doc of tokenizedDocs) {
      if (doc.tokens.some((tok) => termMatchesToken(q, tok))) {
        count += 1;
      }
    }
    df.set(q, count);
  }

  const results: Array<{ id: string; score: number }> = [];
  for (const doc of tokenizedDocs) {
    if (doc.tokens.length === 0) continue;
    let score = 0;
    for (const q of qTerms) {
      const tf = doc.tokens.filter((tok) => termMatchesToken(q, tok)).length;
      if (tf === 0) continue;
      const docFreq = df.get(q) ?? 0;
      const idf = Math.log(1 + (N - docFreq + 0.5) / (docFreq + 0.5));
      const normTf = (tf * (k1 + 1)) / (tf + k1 * (1 - b + (b * doc.tokens.length) / Math.max(1, avgDocLen)));
      score += idf * normTf;
    }
    if (score > 0) {
      results.push({ id: doc.id, score });
    }
  }

  return results.sort((a, b) => b.score - a.score);
}

export interface RrfRankingLeg {
  name: string;
  weight?: number;
  rankedIds: readonly string[];
}

/**
 * Reciprocal Rank Fusion (GBrain pattern):
 * Fuses independent ranked lists (BM25/FTS5, Vector Semantic, Graph Traversal, Domain Scope)
 * using `score(d) = sum(weight_i / (k + rank_i))`, preventing single-signal skew or chunk stuffing.
 */
export function fuseReciprocalRank(
  legs: readonly RrfRankingLeg[],
  k: number = 60,
): Array<{ id: string; rrfScore: number; matchedLegs: string[] }> {
  const scores = new Map<string, { rrfScore: number; matchedLegs: string[] }>();

  for (const leg of legs) {
    const weight = leg.weight ?? 1.0;
    for (let idx = 0; idx < leg.rankedIds.length; idx += 1) {
      const id = leg.rankedIds[idx];
      const contribution = weight / (k + idx + 1);
      const prev = scores.get(id);
      if (prev) {
        prev.rrfScore += contribution;
        if (!prev.matchedLegs.includes(leg.name)) prev.matchedLegs.push(leg.name);
      } else {
        scores.set(id, { rrfScore: contribution, matchedLegs: [leg.name] });
      }
    }
  }

  return Array.from(scores.entries())
    .map(([id, data]) => ({ id, rrfScore: data.rrfScore, matchedLegs: data.matchedLegs }))
    .sort((a, b) => b.rrfScore - a.rrfScore);
}

/**
 * Infers likely relevant cognitive domains from a user message for Khoj-style scoped retrieval
 * (used as a soft boost leg in RRF — NEVER as a hard keyword gate).
 */
export function inferScopedDomainsHint(query: string): CognitiveDomain[] {
  const norm = normalizeForSearch(query);
  const domains: CognitiveDomain[] = [];
  if (/(treino|exercicio|carga|serie|academia|supino|agachamento|corrida|joelho|ombro|lombar|musculacao|allenamento|workout)/.test(norm)) {
    domains.push('training');
  }
  if (/(dieta|caloria|proteina|refeicao|almoco|jantar|cafe|agua|hidratacao|lactose|peixe|comida|nutricao|meal|diet)/.test(norm)) {
    domains.push('nutrition');
  }
  if (/(sono|dormi|cansaco|energia|fadiga|estresse|recuperacao|sleep|energy|stanco)/.test(norm)) {
    domains.push('energy');
  }
  if (/(agenda|reuniao|horario|viagem|trabalho|expediente|rotina|semana|schedule|work|travel)/.test(norm)) {
    domains.push('routine', 'work');
  }
  return Array.from(new Set(domains));
}

/**
 * Merges SQLite FTS5 matches (if provided) with in-memory BM25 rankings cleanly.
 */
export function buildBm25RankedIds(params: {
  query: string;
  documents: readonly Bm25Document[];
  ftsMatches?: readonly SqliteFtsMatch[];
  kind?: 'episode' | 'learning' | 'relation';
}): string[] {
  const validIds = new Set(params.documents.map((d) => d.id));
  const ftsIds = (params.ftsMatches ?? [])
    .filter((m) => (!params.kind || m.kind === params.kind) && validIds.has(m.itemId))
    .map((m) => m.itemId);

  const inMemIds = scoreBm25Documents(params.query, params.documents).map((r) => r.id);

  if (ftsIds.length === 0) return inMemIds;
  const merged: string[] = [];
  for (const id of [...ftsIds, ...inMemIds]) {
    if (!merged.includes(id)) merged.push(id);
  }
  return merged;
}

// ============================================================================
// 3. LLM WIKI + ANTHROPIC PRODUCTIVITY: Cognitive Lint Pass & Stale Triage
// ============================================================================

export type CognitiveLintSeverity = 'info' | 'warning' | 'action_needed';

export interface CognitiveLintIssue {
  code:
    | 'broken_evidence'
    | 'stale_meant_claim'
    | 'duplicate_entity_aliases'
    | 'unresolved_revalidation'
    | 'stale_limitation_triage';
  severity: CognitiveLintSeverity;
  targetIds: string[];
  summary: string;
}

export interface CognitiveLintReport {
  checkedAt: string;
  healthy: boolean;
  totalEpisodes: number;
  totalActiveLearnings: number;
  totalActiveRelations: number;
  canonicalEntitiesCount: number;
  issues: CognitiveLintIssue[];
}

/**
 * Zero-LLM deterministic Cognitive Lint Pass (Karpathy LLM Wiki + Anthropic Productivity):
 * Inspects integrity of evidence anchors, stuck MEANT claims, fragmented entity aliases,
 * pending revalidations, and stale unresolved limitations.
 */
export function lintCognitiveMap(
  state: GutoState,
  options?: { now?: Date; staleMeantMs?: number; staleLimitationDays?: number },
): CognitiveLintReport {
  const now = options?.now ?? new Date();
  const nowMs = now.getTime();
  const staleMeantMs = options?.staleMeantMs ?? 5 * 60 * 1000;
  const staleLimitationDays = options?.staleLimitationDays ?? 14;

  const episodes = state.cognitiveMap?.episodes ?? [];
  const learnings = state.cognitiveMap?.learnings ?? [];
  const relations = state.cognitiveMap?.relations ?? [];

  const activeEpisodeIds = new Set(episodes.filter((e) => !e.retracted).map((e) => e.id));
  const activeLearnings = learnings.filter((l) => l.status !== 'retracted');
  const activeRelations = relations.filter((r) => !r.validUntil);
  const entityIndex = buildCanonicalEntityIndex(activeRelations);

  const issues: CognitiveLintIssue[] = [];

  // 1. Broken evidence anchors (Hindsight / LLM Wiki integrity)
  const brokenLearningIds = activeLearnings
    .filter((l) => {
      const validSupport = l.supportingEpisodeIds.filter((id) => activeEpisodeIds.has(id));
      return validSupport.length === 0;
    })
    .map((l) => l.id);
  if (brokenLearningIds.length > 0) {
    issues.push({
      code: 'broken_evidence',
      severity: 'action_needed',
      targetIds: brokenLearningIds,
      summary: `${brokenLearningIds.length} aprendizado(s) ativo(s) sem episódio de evidência ativo.`,
    });
  }

  // 2. Stale MEANT claims (NativeAgent recovery check)
  const staleMeantIds = episodes
    .filter((ep) => {
      if (ep.retracted) return false;
      const st = ep.assimilationState ?? (ep.consolidated ? 'LIVED' : 'OWED');
      if (st !== 'MEANT') return false;
      const claimedMs = ep.claimedAt ? Date.parse(ep.claimedAt) : 0;
      return !claimedMs || nowMs - claimedMs >= staleMeantMs;
    })
    .map((ep) => ep.id);
  if (staleMeantIds.length > 0) {
    issues.push({
      code: 'stale_meant_claim',
      severity: 'action_needed',
      targetIds: staleMeantIds,
      summary: `${staleMeantIds.length} episódio(s) em MEANT aguardando recuperação para OWED.`,
    });
  }

  // 3. Fragmented entity aliases (Graphiti Entity Resolution hygiene)
  const fragmentedEntities = Array.from(entityIndex.values()).filter(
    (n) => n.aliases.length > 1,
  );
  if (fragmentedEntities.length > 0) {
    issues.push({
      code: 'duplicate_entity_aliases',
      severity: 'info',
      targetIds: fragmentedEntities.map((n) => n.canonicalKey),
      summary: `${fragmentedEntities.length} entidade(s) unificadas automaticamente por resolução canônica (${fragmentedEntities.map((n) => n.canonicalKey).slice(0, 3).join(', ')}).`,
    });
  }

  // 4. Learnings needing revalidation / contested
  const revalIds = activeLearnings
    .filter((l) => l.needsRevalidation || l.status === 'contested')
    .map((l) => l.id);
  if (revalIds.length > 0) {
    issues.push({
      code: 'unresolved_revalidation',
      severity: 'warning',
      targetIds: revalIds,
      summary: `${revalIds.length} aprendizado(s) contestado(s) ou pendente(s) de revalidação.`,
    });
  }

  // 5. Stale limitation triage (Anthropic Productivity stale item check)
  const staleLimitationIds = state.memories
    .filter((m) => {
      if (m.category !== 'limitacao' || m.status !== 'active') return false;
      if (m.followUpAfter && m.followUpAfter <= state.activeDate) return true;
      const createdMs = Date.parse(m.createdAt);
      if (Number.isFinite(createdMs)) {
        return nowMs - createdMs >= staleLimitationDays * 86_400_000;
      }
      return false;
    })
    .map((m) => m.id);
  if (staleLimitationIds.length > 0) {
    issues.push({
      code: 'stale_limitation_triage',
      severity: 'warning',
      targetIds: staleLimitationIds,
      summary: `${staleLimitationIds.length} limitação(ões) física(s)/operacional(is) pendente(s) de checagem de evolução.`,
    });
  }

  return {
    checkedAt: now.toISOString(),
    healthy: issues.every((i) => i.severity !== 'action_needed'),
    totalEpisodes: episodes.filter((e) => !e.retracted).length,
    totalActiveLearnings: activeLearnings.length,
    totalActiveRelations: activeRelations.length,
    canonicalEntitiesCount: entityIndex.size,
    issues,
  };
}

// ============================================================================
// 4. ANTHROPIC PRODUCTIVITY + PI AGENT CORE: Two-Tier Hot/Deep Context Budget
// ============================================================================

export interface PersonalShorthandEntry {
  term: string;
  meaning: string;
  source: 'learning' | 'memory';
}

/**
 * Extracts compact personal shorthand/jargon cues the user naturally uses
 * (e.g., quoted terms or explicit context conditions from learnings/memories).
 */
export function extractPersonalShorthand(state: GutoState): PersonalShorthandEntry[] {
  const entries: PersonalShorthandEntry[] = [];
  const seen = new Set<string>();

  for (const l of state.cognitiveMap?.learnings ?? []) {
    if (l.status === 'retracted' || !l.contextCondition) continue;
    const key = normalizeForSearch(l.contextCondition);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    entries.push({
      term: l.contextCondition.trim().slice(0, 60),
      meaning: l.statement.trim().slice(0, 140),
      source: 'learning',
    });
    if (entries.length >= 6) break;
  }

  return entries;
}

export interface BoundedCognitiveContext {
  hotContextBlock: string;
  deepMemoryBlock: string;
  totalChars: number;
  budgetChars: number;
  truncated: boolean;
}

/**
 * Pi Agent Core + Anthropic Productivity Two-Tier Context Transformer:
 * Separates always-relevant Hot Context (living profile, constraints, shorthand)
 * from Deep Retrieved Memory (RRF learnings + 1-hop graph edges) under a strict char budget.
 */
export function buildBoundedCognitiveContext(params: {
  state: GutoState;
  retrievedLearnings: readonly CognitiveLearning[];
  retrievedRelations: readonly CognitiveTemporalEdge[];
  maxTotalChars?: number;
}): BoundedCognitiveContext {
  const budgetChars = Math.max(400, params.maxTotalChars ?? 1800);
  const hotLines: string[] = [];

  if (params.state.cognitiveMap?.livingProfileSummary) {
    hotLines.push(`PERFIL VIVO: ${params.state.cognitiveMap.livingProfileSummary}`);
  }

  const activePhysicalFacts = (params.state.operationalFacts ?? [])
    .filter((f) => !f.supersededAt && f.factType === 'PHYSICAL_CONSTRAINT')
    .slice(0, 3);
  if (activePhysicalFacts.length > 0) {
    hotLines.push(
      `RESTRIÇÕES ATIVAS: ${activePhysicalFacts.map((f) => f.summary).join(' | ')}`,
    );
  }

  const shorthand = extractPersonalShorthand(params.state).slice(0, 3);
  if (shorthand.length > 0) {
    hotLines.push(
      `CONTEXTOS RECORRENTES: ${shorthand.map((s) => `[${s.term}] -> ${s.meaning}`).join(' ; ')}`,
    );
  }

  const hotContextBlock = hotLines.join('\n').slice(0, Math.floor(budgetChars * 0.45));
  const remainingForDeep = Math.max(200, budgetChars - hotContextBlock.length);

  const deepLines: string[] = [];
  for (const l of params.retrievedLearnings) {
    const cond = l.contextCondition ? ` (quando: ${l.contextCondition})` : '';
    deepLines.push(`- [${l.domain}|${l.status}] ${l.statement}${cond}`);
  }
  for (const r of params.retrievedRelations) {
    deepLines.push(`- [grafo] ${r.subject} —${r.relation}→ ${r.object} (desde ${r.validFrom})`);
  }

  let deepMemoryBlock = '';
  let truncated = false;
  for (const line of deepLines) {
    const candidate = deepMemoryBlock ? `${deepMemoryBlock}\n${line}` : line;
    if (candidate.length > remainingForDeep) {
      truncated = true;
      break;
    }
    deepMemoryBlock = candidate;
  }

  return {
    hotContextBlock,
    deepMemoryBlock,
    totalChars: hotContextBlock.length + deepMemoryBlock.length,
    budgetChars,
    truncated,
  };
}

// ============================================================================
// 5. GBRAIN / KARPATHY LLM WIKI: Portable Markdown Brain Compiler
// ============================================================================

/**
 * Compiles a clean, human-readable, tool-agnostic Markdown Brain export for the Duo
 * (GBrain + Karpathy LLM Wiki pattern). Strictly reflects knowledge about the person.
 */
export function compileDuoMarkdownBrain(state: GutoState): string {
  const lines: string[] = [];
  const name = state.settings.userName || 'Dupla';
  const episodes = (state.cognitiveMap?.episodes ?? []).filter((e) => !e.retracted);
  const learnings = (state.cognitiveMap?.learnings ?? []).filter((l) => l.status !== 'retracted');
  const activeRelations = (state.cognitiveMap?.relations ?? []).filter((r) => !r.validUntil);
  const lint = lintCognitiveMap(state);

  lines.push(`# GUTO & ${name} — Mapa Cognitivo Portátil`);
  lines.push(`- Data operacional: ${state.activeDate}`);
  lines.push(`- Idioma: ${state.settings.language}`);
  lines.push(`- Revisão: ${state.revision}`);
  lines.push('');

  if (state.cognitiveMap?.livingProfileSummary) {
    lines.push('## Perfil Vivo');
    lines.push(state.cognitiveMap.livingProfileSummary);
    lines.push('');
  }

  lines.push('## Aprendizados Ativos');
  if (learnings.length === 0) {
    lines.push('_Nenhum aprendizado consolidado ainda._');
  } else {
    for (const l of learnings) {
      const cond = l.contextCondition ? ` _(${l.contextCondition})_` : '';
      lines.push(
        `- **[${l.domain} · ${l.status}]** ${l.statement}${cond} — evidências: ${l.supportingEpisodeIds.length}, contradições: ${l.contradictingEpisodeIds.length}`,
      );
    }
  }
  lines.push('');

  lines.push('## Grafo Temporal de Relações');
  if (activeRelations.length === 0) {
    lines.push('_Nenhuma relação ativa registrada._');
  } else {
    for (const r of activeRelations) {
      lines.push(`- [[${canonicalizeEntity(r.subject)}]] — **${r.relation}** → [[${canonicalizeEntity(r.object)}]] _(desde ${r.validFrom})_`);
    }
  }
  lines.push('');

  lines.push('## Integridade Cognitiva (Lint)');
  lines.push(`- Episódios preservados: ${episodes.length}`);
  lines.push(`- Entidades canônicas: ${lint.canonicalEntitiesCount}`);
  lines.push(`- Status: ${lint.healthy ? 'Íntegro' : 'Atenção requerida'}`);
  for (const issue of lint.issues) {
    lines.push(`  - [${issue.severity}] ${issue.code}: ${issue.summary}`);
  }

  return lines.join('\n');
}

// ============================================================================
// 6. KATIP: Deterministic Local PII Redaction Boundary
// ============================================================================

/**
 * Masks sensitive personal identifiers (emails, phone numbers, Brazilian CPF, IBANs)
 * before emitting operational summaries or structured server logs outside the private Duo.
 */
export function redactSensitivePii(text: string): string {
  return text
    .replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, '[EMAIL_REDIGIDO]')
    .replace(/\b\d{3}\.?\d{3}\.?\d{3}-?\d{2}\b/g, '[CPF_REDIGIDO]')
    .replace(/\b[A-Z]{2}\d{2}[A-Z0-9]{11,30}\b/g, '[IBAN_REDIGIDO]')
    .replace(/(?:\+?\d{1,3}[\s.-]?)?(?:\(?\d{2,3}\)?[\s.-]?)\d{4,5}[\s.-]?\d{4}\b/g, '[TEL_REDIGIDO]');
}
