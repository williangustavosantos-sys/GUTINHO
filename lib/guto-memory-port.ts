/**
 * GUTO Memory Port — Mem0 OSS (TypeScript) + PostgreSQL pgvector adapter.
 *
 * Architectural contract:
 * 1. Uses the official `mem0ai/oss` library (`Memory` class) rather than a custom clone.
 * 2. Connects to GUTO's existing PostgreSQL + pgvector instance via direct connectionString
 *    when Cloud SQL is configured, and falls back to Mem0's in-memory store in local/test dev.
 * 3. Preserves all existing GUTO knowledge (`state.memories` and `state.cognitiveMap`)
 *    non-destructively with provenance, temporal validity, retractions, and strict Duo isolation.
 * 4. Keeps clinical/operational safety truth (food allergies, physical injuries, Coach
 *    prescription authority, confirmed schedule, XP) strictly in GUTO's deterministic
 *    transactional state — never delegating clinical safety to associative memory.
 * 5. Exposes a clean `GutoMemoryPort` boundary so Hindsight (or another backend) can be
 *    swapped in without changing the agent or transactional core.
 */

import { Memory } from 'mem0ai/oss';
import type { MemoryConfig, MemoryItem, SearchResult } from 'mem0ai/oss';
import { isCloudSqlConfigured } from '@/src/db';
import type { GutoState } from './guto-types';

export const GUTO_MEM0_COLLECTION = 'guto_mem0_memories';
export const GUTO_MEM0_EMBEDDING_MODEL = 'gemini-embedding-2';
export const GUTO_MEM0_EMBEDDING_DIMS = 768;
export const GUTO_MEM0_LLM_MODEL = 'gemini-4-hydrogen';

export type GutoMemoryBackendKind = 'mem0_pgvector' | 'mem0_memory' | 'legacy_only';

export interface GutoMemoryProvenance {
  source: 'mem0_oss' | 'legacy_state_memory' | 'legacy_cognitive_map';
  duoId: string;
  operationalDate?: string;
  sourceTurnId?: string;
  validFrom?: string;
  validUntil?: string;
  retracted?: boolean;
  retractedReason?: string;
  category?: string;
}

export interface GutoRecalledMemory {
  id: string;
  text: string;
  score: number;
  provenance: GutoMemoryProvenance;
  metadata?: Record<string, unknown>;
}

export interface GutoRetainTurnInput {
  userId: string;
  messages: Array<{ role: 'user' | 'assistant'; content: string }>;
  operationalDate: string;
  sourceTurnId?: string;
  metadata?: Record<string, unknown>;
  /** Default true. Legacy migration passes false so historical facts are stored verbatim, without LLM re-inference. */
  infer?: boolean;
}

export interface GutoMemoryProfileSnapshot {
  backend: GutoMemoryBackendKind;
  durableMemories: GutoRecalledMemory[];
  livingPortrait: string;
}

/**
 * Minimal structural subset of `mem0ai/oss` `Memory` used by the adapter.
 * Enables deterministic testing without mocking internal Mem0 logic.
 */
export interface Mem0BackendLike {
  add(
    messages: string | Array<{ role: string; content: string }>,
    config: {
      userId?: string;
      metadata?: Record<string, unknown>;
      infer?: boolean;
      timestamp?: number | string | Date | null;
      expirationDate?: string | null;
    },
  ): Promise<SearchResult>;
  search(
    query: string,
    config: {
      topK?: number;
      filters?: Record<string, unknown>;
      threshold?: number;
      referenceDate?: number | string | Date | null;
      showExpired?: boolean;
    },
  ): Promise<SearchResult>;
  getAll(config: {
    topK?: number;
    filters?: Record<string, unknown>;
    showExpired?: boolean;
  }): Promise<SearchResult>;
  get(memoryId: string): Promise<MemoryItem | null>;
  update(
    memoryId: string,
    config: string | { text?: string; metadata?: Record<string, unknown>; expirationDate?: string | null },
  ): Promise<{ message: string }>;
  delete(memoryId: string): Promise<{ message: string }>;
  history(memoryId: string): Promise<unknown[]>;
}

export interface GutoMemoryPort {
  readonly backendKind: GutoMemoryBackendKind;
  recall(params: {
    userId: string;
    query: string;
    state?: GutoState;
    topK?: number;
    referenceDate?: string;
  }): Promise<GutoRecalledMemory[]>;
  retain(input: GutoRetainTurnInput): Promise<{ stored: GutoRecalledMemory[]; skippedReason?: string }>;
  listAll(params: {
    userId: string;
    state?: GutoState;
    topK?: number;
  }): Promise<GutoRecalledMemory[]>;
  update(params: {
    userId: string;
    memoryId: string;
    text: string;
    operationalDate?: string;
  }): Promise<{ ok: boolean; reason?: string }>;
  retract(params: {
    userId: string;
    memoryId: string;
    reason?: string;
  }): Promise<{ ok: boolean; reason?: string }>;
  reflectProfile(params: {
    userId: string;
    query: string;
    state?: GutoState;
    topK?: number;
  }): Promise<GutoMemoryProfileSnapshot>;
}

export const GUTO_MEM0_CUSTOM_INSTRUCTIONS = [
  'You are extracting relational, personal, routine, preference, motivation, and life-context memories for GUTO (a loyal digital best friend).',
  'ONLY store facts about the user themselves (1st-person). NEVER attribute a third party fact (such as a brother, friend, partner, or coworker allergy, injury, or preference) to the user.',
  'NEVER store hypothetical questions or negated statements as active user constraints.',
  'Keep each memory concise, specific, and in the same language the user used.',
  'Focus on what helps GUTO know the person better over time: routines, emotional triggers, preferred training style, life events, goals, values, work/study rhythms, and what motivates or frustrates them.',
  'When the user updates or corrects an earlier preference or life situation, supersede the outdated memory rather than keeping contradictions.',
].join(' ');

function buildPostgresConnectionString(env: NodeJS.ProcessEnv): string | null {
  const host = env.SQL_HOST?.trim();
  const user = env.SQL_USER?.trim();
  const password = env.SQL_PASSWORD;
  const dbName = env.SQL_DB_NAME?.trim();
  if (!host || !user || !password || !dbName) return null;
  const port = Number(env.SQL_PORT ?? env.PGPORT ?? '5432');
  const safePort = Number.isFinite(port) && port > 0 ? port : 5432;
  const encodedUser = encodeURIComponent(user);
  const encodedPassword = encodeURIComponent(password);
  const encodedDb = encodeURIComponent(dbName);
  return `postgresql://${encodedUser}:${encodedPassword}@${host}:${safePort}/${encodedDb}`;
}

export interface BuildMem0ConfigOptions {
  apiKey: string;
  requirePgVector?: boolean;
  env?: NodeJS.ProcessEnv;
  forcePostgres?: boolean;
  llmModel?: string;
  embeddingModel?: string;
  embeddingDims?: number;
  collectionName?: string;
}

/**
 * Pure config builder for official `mem0ai/oss` `Memory`.
 * Reuses the existing Cloud SQL PostgreSQL + pgvector instance via direct `connectionString`
 * (avoiding `CREATE DATABASE` against Cloud SQL restricted roles) and falls back to Mem0's
 * built-in `memory` store when PostgreSQL env vars are absent.
 */
export function buildMem0OssConfig(options: BuildMem0ConfigOptions): {
  config: Partial<MemoryConfig>;
  backendKind: GutoMemoryBackendKind;
} {
  const env = options.env ?? process.env;
  const embeddingDims = options.embeddingDims ?? GUTO_MEM0_EMBEDDING_DIMS;
  const collectionName = options.collectionName ?? GUTO_MEM0_COLLECTION;
  const connectionString = buildPostgresConnectionString(env);
  if (options.requirePgVector && !connectionString) {
    throw new Error(
      'GUTO_MEM0_PGVECTOR_REQUIRED: SQL_HOST/SQL_USER/SQL_PASSWORD/SQL_DB_NAME are incomplete, so Mem0 OSS cannot use PostgreSQL+pgvector. Refusing the silent volatile in-memory fallback (consolidacao V2 2026-12-11).',
    );
  }
  const usePgVector = Boolean(connectionString) && (options.forcePostgres ?? true);

  const vectorStore: MemoryConfig['vectorStore'] = usePgVector && connectionString
    ? {
        provider: 'pgvector',
        config: {
          connectionString,
          collectionName,
          embeddingModelDims: embeddingDims,
          dimension: embeddingDims,
          hnsw: true,
        },
      }
    : {
        provider: 'memory',
        config: {
          collectionName,
          dimension: embeddingDims,
        },
      };

  return {
    backendKind: usePgVector ? 'mem0_pgvector' : 'mem0_memory',
    config: {
      version: 'v1.1',
      disableHistory: true,
      customInstructions: GUTO_MEM0_CUSTOM_INSTRUCTIONS,
      embedder: {
        provider: 'google',
        config: {
          apiKey: options.apiKey,
          model: options.embeddingModel ?? GUTO_MEM0_EMBEDDING_MODEL,
          embeddingDims,
        },
      },
      llm: {
        provider: 'google',
        config: {
          apiKey: options.apiKey,
          model: options.llmModel ?? GUTO_MEM0_LLM_MODEL,
        },
      },
      vectorStore,
    },
  };
}

function normalizeForDedupe(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function lexicalOverlapScore(query: string, candidate: string): number {
  const qTokens = new Set(normalizeForDedupe(query).split(' ').filter((w) => w.length >= 3));
  if (qTokens.size === 0) return 0.35;
  const cTokens = new Set(normalizeForDedupe(candidate).split(' ').filter((w) => w.length >= 3));
  if (cTokens.size === 0) return 0;
  let hits = 0;
  for (const t of qTokens) {
    if (cTokens.has(t)) hits += 1;
  }
  return hits / qTokens.size;
}

/**
 * Non-destructive read bridge over GUTO's existing confirmed memories & cognitive map.
 * Preserves all historical Duo knowledge so migrating to Mem0 OSS loses zero facts.
 */
export function extractLegacyDuoMemories(
  state: GutoState | undefined,
  userId: string,
  query = '',
  limit = 12,
): GutoRecalledMemory[] {
  if (!state) return [];
  const stateUserId = state.access?.userId?.trim();
  if (stateUserId && stateUserId !== userId) {
    // Strict Duo isolation: never bleed another Duo's state memories.
    return [];
  }

  const out: GutoRecalledMemory[] = [];
  const seen = new Set<string>();

  for (const mem of state.memories ?? []) {
    if (!mem || mem.status !== 'active' || !mem.content?.trim()) continue;
    const norm = normalizeForDedupe(mem.content);
    if (!norm || seen.has(norm)) continue;
    seen.add(norm);
    const baseScore = query ? 0.35 + lexicalOverlapScore(query, mem.content) * 0.55 : 0.6;
    out.push({
      id: `legacy_mem:${mem.id}`,
      text: mem.content.trim(),
      score: Number(Math.min(0.95, baseScore).toFixed(3)),
      provenance: {
        source: 'legacy_state_memory',
        duoId: userId,
        validFrom: mem.createdAt,
        category: mem.category,
      },
    });
  }

  for (const learning of state.cognitiveMap?.learnings ?? []) {
    if (!learning || learning.status !== 'consolidated' || !learning.statement?.trim()) continue;
    const norm = normalizeForDedupe(learning.statement);
    if (!norm || seen.has(norm)) continue;
    seen.add(norm);
    const baseScore = (query ? 0.36 + lexicalOverlapScore(query, learning.statement) * 0.55 : 0.62) + 0.08;
    out.push({
      id: `legacy_cog:${learning.id}`,
      text: learning.statement.trim(),
      score: Number(Math.min(0.96, baseScore).toFixed(3)),
      provenance: {
        source: 'legacy_cognitive_map',
        duoId: userId,
        validFrom: learning.validFrom ?? learning.createdAt,
        validUntil: learning.validUntil,
        category: learning.domain,
      },
    });
  }

  const profileSummary = state.cognitiveMap?.livingProfileSummary?.trim();
  if (profileSummary) {
    const norm = normalizeForDedupe(profileSummary);
    if (norm && !seen.has(norm)) {
      seen.add(norm);
      out.push({
        id: 'legacy_cog:living_profile',
        text: profileSummary,
        score: 0.72,
        provenance: {
          source: 'legacy_cognitive_map',
          duoId: userId,
          category: 'living_profile',
        },
      });
    }
  }

  return out.sort((a, b) => b.score - a.score).slice(0, limit);
}

function assertValidUserId(userId: string): string {
  const clean = userId.trim();
  if (!clean) {
    throw new Error('GutoMemoryPort requires a non-empty userId for strict Duo isolation.');
  }
  return clean;
}

export function extractDuoOwner(item: MemoryItem): string | undefined {
  const meta = (item.metadata ?? {}) as Record<string, unknown>;
  const top = item as unknown as Record<string, unknown>;
  const candidates = [meta.duoId, meta.user_id, meta.userId, top.userId, top.user_id];
  for (const c of candidates) {
    if (typeof c === 'string' && c.trim()) return c.trim();
  }
  return undefined;
}

/**
 * FAIL-CLOSED Duo isolation (consolidacao V2 2026-12-11): an item is only
 * accepted when it carries PROVEN ownership metadata matching the Duo.
 * Items without any owner proof are REJECTED (the AI Studio integration
 * accepted them and stamped provenance with the querying user — both fixed).
 */
function belongsToDuo(item: MemoryItem, userId: string): boolean {
  const meta = (item.metadata ?? {}) as Record<string, unknown>;
  if (meta.retracted === true) return false;
  const owner = extractDuoOwner(item);
  if (!owner) return false;
  if (owner !== userId) return false;
  const metaDuo = typeof meta.duoId === 'string' ? meta.duoId : undefined;
  const metaUser = typeof meta.user_id === 'string' ? meta.user_id : undefined;
  const metaUserCamel = typeof meta.userId === 'string' ? meta.userId : undefined;
  if (metaDuo && metaDuo !== userId) return false;
  if (metaUser && metaUser !== userId) return false;
  if (metaUserCamel && metaUserCamel !== userId) return false;
  return true;
}

function mapMem0Item(item: MemoryItem, userId: string): GutoRecalledMemory {
  const meta = (item.metadata ?? {}) as Record<string, unknown>;
  return {
    id: item.id,
    text: item.memory,
    score: typeof item.score === 'number' ? item.score : 0.75,
    provenance: {
      source: 'mem0_oss',
      duoId: extractDuoOwner(item) ?? userId,
      operationalDate: typeof meta.operationalDate === 'string' ? meta.operationalDate : undefined,
      sourceTurnId: typeof meta.sourceTurnId === 'string' ? meta.sourceTurnId : undefined,
      validFrom: typeof meta.validFrom === 'string' ? meta.validFrom : item.createdAt,
      retracted: meta.retracted === true,
      category: typeof meta.category === 'string' ? meta.category : 'relational',
    },
    metadata: meta,
  };
}

function mergeAndDedupeMemories(
  primary: GutoRecalledMemory[],
  legacy: GutoRecalledMemory[],
  limit: number,
): GutoRecalledMemory[] {
  const merged: GutoRecalledMemory[] = [];
  const seen = new Set<string>();
  for (const item of [...primary, ...legacy]) {
    const key = normalizeForDedupe(item.text);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    merged.push(item);
  }
  return merged.sort((a, b) => b.score - a.score).slice(0, limit);
}

export function buildLivingPortrait(memories: GutoRecalledMemory[]): string {
  if (memories.length === 0) return '';
  return memories
    .slice(0, 8)
    .map((m) => {
      const dateTag = m.provenance.operationalDate ? ` [${m.provenance.operationalDate}]` : '';
      return `- ${m.text}${dateTag}`;
    })
    .join('\n');
}

export interface CreateMem0PortOptions {
  apiKey?: string;
  env?: NodeJS.ProcessEnv;
  backend?: Mem0BackendLike;
  backendKind?: GutoMemoryBackendKind;
}

/**
 * Instantiates the GutoMemoryPort backed by the official `mem0ai/oss` `Memory` class.
 * Never throws during construction if `apiKey` is absent — degrades cleanly to legacy
 * state bridge when credentials are unavailable.
 */
/**
 * Adapter for the REAL mem0ai/oss SDK (consolidacao 2026-12-11): the OSS
 * Memory class rejects parameters the AI Studio integration assumed
 * (add.timestamp, search.referenceDate/showExpired, getAll.showExpired).
 * Simulated backends accepted them silently — one more reason simulated
 * tests do not prove the real integration. This adapter strips exactly
 * those parameters at the real-SDK boundary; the port contract is unchanged.
 */
/**
 * mem0ai 3.3.1 x @google/genai v3 compatibility (rupture mission 2026-12-11):
 * mem0ai's GoogleEmbedder.embedBatch passes the whole text array as a single
 * `contents` to genai v3 embedContent, which returns ONE embedding for the
 * batch — so Mem0 silently skips entity boost ("embedBatch returned 1 vectors
 * for N texts"). genai v1 (mem0ai's declared peer range) returned one embedding
 * per text. The app cannot downgrade genai (Decisions API requires >= 3.2), and
 * mem0ai 3.3.1 is the latest release. This adapter restores the batch contract
 * at the integration boundary using the embedder's OWN working single embed()
 * — no Mem0 internals are reimplemented and nothing is silently disabled:
 * entity boost runs again, proven by the real validation script.
 */
export function patchGoogleEmbedderBatch(real: Mem0BackendLike): boolean {
  const instance = real as unknown as {
    embedder?: {
      embed?: (text: string) => Promise<number[]>;
      embedBatch?: (texts: string[]) => Promise<number[][]>;
      constructor?: { name?: string };
    };
  };
  const emb = instance.embedder;
  if (!emb || typeof emb.embed !== 'function' || typeof emb.embedBatch !== 'function') {
    return false;
  }
  if (emb.constructor?.name !== 'GoogleEmbedder') return false;
  const single = emb.embed.bind(emb);
  emb.embedBatch = async (texts: string[]) => {
    const out: number[][] = [];
    for (const text of texts) {
      out.push(await single(text));
    }
    return out;
  };
  return true;
}

export function adaptRealMem0Backend(real: Mem0BackendLike): Mem0BackendLike {
  patchGoogleEmbedderBatch(real);
  return {
    add: (messages, config) => {
      const { timestamp: _ts, expirationDate: _exp, ...rest } = config ?? ({} as Record<string, unknown>);
      return real.add(messages, rest as typeof config);
    },
    search: (query, config) => {
      const { referenceDate: _rd, showExpired: _se, ...rest } = config ?? ({} as Record<string, unknown>);
      return real.search(query, rest as typeof config);
    },
    getAll: (config) => {
      const { showExpired: _se, ...rest } = config ?? ({} as Record<string, unknown>);
      return real.getAll(rest as typeof config);
    },
    get: (memoryId) => real.get(memoryId),
    update: (memoryId, config) => real.update(memoryId, config),
    delete: (memoryId) => real.delete(memoryId),
    history: (memoryId) => real.history(memoryId),
  };
}

export function createMem0OssMemoryPort(options: CreateMem0PortOptions = {}): GutoMemoryPort {
  const env = options.env ?? process.env;
  const apiKey = options.apiKey ?? env.GEMINI_API_KEY?.trim() ?? '';

  let backend: Mem0BackendLike | null = options.backend ?? null;
  let backendKind: GutoMemoryBackendKind =
    options.backendKind ??
    (backend ? (isCloudSqlConfigured() ? 'mem0_pgvector' : 'mem0_memory') : 'legacy_only');

  if (!backend && apiKey) {
    const requirePgVector =
      env.GUTO_MEM0_REQUIRE_PGVECTOR?.trim() === '1' || env.GUTO_BRAIN_V2?.trim() === '1';
    const built = buildMem0OssConfig({ apiKey, env, requirePgVector });
    backendKind = built.backendKind;
    backend = adaptRealMem0Backend(new Memory(built.config) as unknown as Mem0BackendLike);
  }

  return {
    get backendKind() {
      return backendKind;
    },

    async recall({ userId, query, state, topK = 8, referenceDate }) {
      const duoId = assertValidUserId(userId);
      const legacy = isLegacyMemoryBridgeEnabled(env) ? extractLegacyDuoMemories(state, duoId, query, topK) : [];
      if (!backend || !query.trim()) {
        return legacy.slice(0, topK);
      }
      try {
        const res = await backend.search(query.trim(), {
          topK,
          filters: { user_id: duoId },
          referenceDate: referenceDate ?? undefined,
          showExpired: false,
        });
        const mem0Items = (res?.results ?? [])
          .filter((item) => item?.memory && belongsToDuo(item, duoId))
          .map((item) => mapMem0Item(item, duoId));
        return mergeAndDedupeMemories(mem0Items, legacy, topK);
      } catch {
        // Non-fatal: preserve existing confirmed memories if external vector/LLM call fails.
        return legacy.slice(0, topK);
      }
    },

    async retain(input) {
      const duoId = assertValidUserId(input.userId);
      if (!backend) {
        return { stored: [], skippedReason: 'mem0_backend_unavailable' };
      }
      const cleanMessages = input.messages
        .map((m) => ({ role: m.role, content: m.content.trim() }))
        .filter((m) => m.content.length > 0);
      if (cleanMessages.length === 0) {
        return { stored: [], skippedReason: 'empty_messages' };
      }

      const nowIso = new Date().toISOString();
      const metadata: Record<string, unknown> = {
        ...(input.metadata ?? {}),
        duoId,
        user_id: duoId,
        operationalDate: input.operationalDate,
        sourceTurnId: input.sourceTurnId ?? undefined,
        validFrom: nowIso,
        retracted: false,
        layer: 'relational_mem0',
      };

      const res = await backend.add(cleanMessages, {
        userId: duoId,
        metadata,
        infer: input.infer ?? true,
        // NOTA (consolidacao 2026-12-11): o SDK OSS real rejeita o parametro
        // 'timestamp' em add() ("timestamp parameter is not supported").
        // O instante fica registrado em metadata.validFrom.
      });

      let stored = (res?.results ?? [])
        .filter((item) => item?.memory && belongsToDuo(item, duoId))
        .map((item) => mapMem0Item(item, duoId));

      if (stored.length === 0) {
        // Ruptura cont. P4 (2026-12-12): the REAL Mem0 OSS add() response does
        // not echo ownership metadata, so the fail-closed filter above cannot
        // prove ownership from the response alone and reported stored=[] even
        // though the rows were written (proven in SQL). Verify from the stored
        // payload instead: re-read this Duo's items and pick the ones this
        // call just wrote (same sourceTurnId, or same text). Ownership is
        // still proven from stored metadata — nothing is accepted on faith.
        try {
          const all = await backend.getAll({
            topK: 100,
            filters: { user_id: duoId },
            showExpired: false,
          });
          const wantedTexts = new Set(cleanMessages.map((m) => m.content));
          stored = (all?.results ?? [])
            .filter((item) => item?.memory && belongsToDuo(item, duoId))
            .filter((item) => {
              const meta = (item.metadata ?? {}) as Record<string, unknown>;
              if (input.sourceTurnId && meta.sourceTurnId === input.sourceTurnId) return true;
              return wantedTexts.has(item.memory.trim());
            })
            .map((item) => mapMem0Item(item, duoId));
        } catch {
          // Keep stored as-is: the write happened; only the read-back failed.
        }
      }

      return { stored };
    },

    async listAll({ userId, state, topK = 30 }) {
      const duoId = assertValidUserId(userId);
      const legacy = isLegacyMemoryBridgeEnabled(env) ? extractLegacyDuoMemories(state, duoId, '', topK) : [];
      if (!backend) {
        return legacy.slice(0, topK);
      }
      try {
        const res = await backend.getAll({
          topK,
          filters: { user_id: duoId },
          showExpired: false,
        });
        const mem0Items = (res?.results ?? [])
          .filter((item) => item?.memory && belongsToDuo(item, duoId))
          .map((item) => mapMem0Item(item, duoId));
        return mergeAndDedupeMemories(mem0Items, legacy, topK);
      } catch {
        return legacy.slice(0, topK);
      }
    },

    async update({ userId, memoryId, text, operationalDate }) {
      const duoId = assertValidUserId(userId);
      if (!backend) return { ok: false, reason: 'mem0_backend_unavailable' };
      const existing = await backend.get(memoryId);
      if (!existing || !belongsToDuo(existing, duoId)) {
        return { ok: false, reason: 'memory_not_found_for_duo' };
      }
      await backend.update(memoryId, {
        text: text.trim(),
        metadata: {
          ...(existing.metadata ?? {}),
          duoId,
          user_id: duoId,
          operationalDate: operationalDate ?? existing.metadata?.operationalDate,
          updatedAt: new Date().toISOString(),
        },
      });
      return { ok: true };
    },

    async retract({ userId, memoryId }) {
      const duoId = assertValidUserId(userId);
      if (!backend) return { ok: false, reason: 'mem0_backend_unavailable' };
      const existing = await backend.get(memoryId);
      if (!existing || !belongsToDuo(existing, duoId)) {
        return { ok: false, reason: 'memory_not_found_for_duo' };
      }
      await backend.delete(memoryId);
      return { ok: true };
    },

    async reflectProfile({ userId, query, state, topK = 8 }) {
      const durableMemories = await this.recall({ userId, query, state, topK });
      return {
        backend: backendKind,
        durableMemories,
        livingPortrait: buildLivingPortrait(durableMemories),
      };
    },
  };
}

/**
 * Transitional legacy bridge (consolidacao V2 2026-12-11): while the Mem0
 * cutover is in progress, recall/listAll may merge the legacy state memories
 * (read-only). CUT-OFF: once `migrateLegacyDuoMemoriesToMem0` has imported a
 * Duo's legacy memories and the import is verified, set
 * GUTO_MEM0_LEGACY_BRIDGE=0 — from then on Mem0 is the ONLY official memory
 * and no dual read remains. Never keep two official memories permanently.
 */
export function isLegacyMemoryBridgeEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.GUTO_MEM0_LEGACY_BRIDGE?.trim() !== '0';
}

/**
 * One-shot import of a Duo's legacy state memories into Mem0 OSS with
 * provenance (source=legacy_migration, infer=false). Idempotency is provided
 * by the caller's cut-off flag: run once per Duo, verify via listAll with the
 * bridge OFF, then disable the bridge.
 */
export async function migrateLegacyDuoMemoriesToMem0(
  port: GutoMemoryPort,
  params: { userId: string; state: GutoState; operationalDate: string },
): Promise<{ imported: number }> {
  const legacy = extractLegacyDuoMemories(params.state, params.userId, '', 200);
  let imported = 0;
  for (const item of legacy) {
    const res = await port.retain({
      userId: params.userId,
      operationalDate: params.operationalDate,
      sourceTurnId: `legacy-migration:${item.id}`,
      messages: [{ role: 'user', content: item.text }],
      metadata: { source: 'legacy_migration', legacyId: item.id, category: item.provenance.category ?? 'relational' },
      infer: false,
    });
    imported += res.stored.length;
  }
  return { imported };
}

let cachedPort: GutoMemoryPort | null = null;
let cachedApiKey = '';

/**
 * Shared singleton Mem0 OSS port for server runtime.
 * Reinitializes automatically if `GEMINI_API_KEY` changes at runtime.
 */
export function getGutoMemoryPort(): GutoMemoryPort {
  const key = process.env.GEMINI_API_KEY?.trim() ?? '';
  if (!cachedPort || cachedApiKey !== key) {
    cachedApiKey = key;
    cachedPort = createMem0OssMemoryPort({ apiKey: key });
  }
  return cachedPort;
}
