import { promises as fs } from 'node:fs';
import path from 'node:path';
import { validateGutoStateSnapshot } from './guto-engine';
import type {
  CognitiveEpisode,
  CognitiveLearning,
  CognitiveTemporalEdge,
  GutoState,
} from './guto-types';

function defaultDbFile(): string {
  const dir = process.env.GUTO_DATA_DIR?.trim() || path.join(process.cwd(), '.guto-data');
  return path.join(dir, 'guto.sqlite');
}

export interface SqliteFtsMatch {
  itemId: string;
  kind: 'episode' | 'learning' | 'relation';
  domain: string;
  bm25Score: number; // Lower (more negative) in SQLite FTS5 = better; normalized to positive relevance 0..1 below
  normalizedScore: number;
}

interface NodeStatementSync {
  run(...params: Array<string | number | null | Uint8Array>): unknown;
  get(...params: Array<string | number | null | Uint8Array>): unknown;
  all(...params: Array<string | number | null | Uint8Array>): unknown[];
}

interface NodeDatabaseSync {
  exec(sql: string): void;
  prepare(sql: string): NodeStatementSync;
  close(): void;
}

interface SqliteModule {
  DatabaseSync: new (location: string) => NodeDatabaseSync;
}

let cachedSqliteModule: SqliteModule | null = null;
const dbInstances = new Map<string, NodeDatabaseSync>();

async function loadNodeSqlite(): Promise<SqliteModule> {
  if (cachedSqliteModule) return cachedSqliteModule;
  // Indirect specifier prevents Next.js webpack static bundling of Node built-in `node:sqlite`
  const modName = ['node', 'sqlite'].join(':');
  cachedSqliteModule = (await import(/* webpackIgnore: true */ modName)) as SqliteModule;
  return cachedSqliteModule;
}

function initializeSchema(db: NodeDatabaseSync): void {
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = NORMAL;
    PRAGMA foreign_keys = ON;
    PRAGMA busy_timeout = 5000;

    CREATE TABLE IF NOT EXISTS duplas (
      user_id TEXT PRIMARY KEY,
      revision INTEGER NOT NULL,
      active_date TEXT NOT NULL,
      user_name TEXT NOT NULL,
      language TEXT NOT NULL,
      xp_total REAL NOT NULL DEFAULT 0,
      tenant_id TEXT,
      living_profile_summary TEXT,
      core_json TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS cognitive_episodes (
      user_id TEXT NOT NULL,
      id TEXT NOT NULL,
      date TEXT NOT NULL,
      recorded_at TEXT NOT NULL,
      source TEXT NOT NULL,
      raw_excerpt TEXT NOT NULL,
      domain_hint TEXT NOT NULL,
      assimilation_state TEXT NOT NULL,
      surprisal_score REAL NOT NULL DEFAULT 0.5,
      retracted INTEGER NOT NULL DEFAULT 0,
      retry_count INTEGER NOT NULL DEFAULT 0,
      payload_json TEXT NOT NULL,
      PRIMARY KEY (user_id, id),
      FOREIGN KEY (user_id) REFERENCES duplas(user_id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_episodes_user_state
      ON cognitive_episodes(user_id, assimilation_state, retracted);
    CREATE INDEX IF NOT EXISTS idx_episodes_user_date
      ON cognitive_episodes(user_id, date);

    CREATE TABLE IF NOT EXISTS cognitive_learnings (
      user_id TEXT NOT NULL,
      id TEXT NOT NULL,
      domain TEXT NOT NULL,
      statement TEXT NOT NULL,
      context_condition TEXT,
      status TEXT NOT NULL,
      valid_from TEXT NOT NULL,
      valid_until TEXT,
      needs_revalidation INTEGER NOT NULL DEFAULT 0,
      payload_json TEXT NOT NULL,
      PRIMARY KEY (user_id, id),
      FOREIGN KEY (user_id) REFERENCES duplas(user_id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_learnings_user_status
      ON cognitive_learnings(user_id, status, domain);

    CREATE TABLE IF NOT EXISTS cognitive_relations (
      user_id TEXT NOT NULL,
      id TEXT NOT NULL,
      subject_canonical TEXT NOT NULL,
      relation TEXT NOT NULL,
      object_canonical TEXT NOT NULL,
      valid_from TEXT NOT NULL,
      valid_until TEXT,
      recorded_at TEXT NOT NULL,
      invalidated_at TEXT,
      payload_json TEXT NOT NULL,
      PRIMARY KEY (user_id, id),
      FOREIGN KEY (user_id) REFERENCES duplas(user_id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_relations_user_entities
      ON cognitive_relations(user_id, subject_canonical, object_canonical);

    CREATE VIRTUAL TABLE IF NOT EXISTS cognitive_fts USING fts5(
      user_id UNINDEXED,
      kind UNINDEXED,
      item_id UNINDEXED,
      domain UNINDEXED,
      text_content,
      tokenize = 'unicode61 remove_diacritics 2'
    );

    CREATE TABLE IF NOT EXISTS command_idempotency_keys (
      user_id TEXT NOT NULL,
      idempotency_key TEXT NOT NULL,
      actor_id TEXT NOT NULL DEFAULT '',
      command_type TEXT NOT NULL,
      request_hash TEXT NOT NULL DEFAULT '',
      result_json TEXT,
      created_at TEXT NOT NULL,
      PRIMARY KEY (user_id, idempotency_key),
      FOREIGN KEY (user_id) REFERENCES duplas(user_id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_sqlite_idem_user_created
      ON command_idempotency_keys(user_id, created_at);
  `);

  // Safe non-destructive column migration for pre-existing local SQLite files
  const idemCols = db
    .prepare('PRAGMA table_info(command_idempotency_keys)')
    .all() as Array<{ name: string }>;
  const existingColNames = new Set(idemCols.map((c) => c.name));
  if (!existingColNames.has('actor_id')) {
    db.exec("ALTER TABLE command_idempotency_keys ADD COLUMN actor_id TEXT NOT NULL DEFAULT ''");
  }
  if (!existingColNames.has('request_hash')) {
    db.exec("ALTER TABLE command_idempotency_keys ADD COLUMN request_hash TEXT NOT NULL DEFAULT ''");
  }
  if (!existingColNames.has('result_json')) {
    db.exec('ALTER TABLE command_idempotency_keys ADD COLUMN result_json TEXT');
  }
}

export async function getGutoSqliteDb(dbFilePath: string = defaultDbFile()): Promise<NodeDatabaseSync> {
  const existing = dbInstances.get(dbFilePath);
  if (existing) return existing;

  await fs.mkdir(path.dirname(dbFilePath), { recursive: true });
  const { DatabaseSync } = await loadNodeSqlite();
  const db = new DatabaseSync(dbFilePath);
  initializeSchema(db);
  dbInstances.set(dbFilePath, db);
  return db;
}

export function closeGutoSqliteDb(dbFilePath: string = defaultDbFile()): void {
  const existing = dbInstances.get(dbFilePath);
  if (existing) {
    try {
      existing.close();
    } catch {
      // ignore already closed
    }
    dbInstances.delete(dbFilePath);
  }
}

export function normalizeCanonicalEntity(raw: string): string {
  return raw
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/^(meu|minha|meus|minhas|o|a|os|as|my|the|il|lo|la|i|gli|le)\s+/i, '')
    .replace(/[^a-z0-9\s_-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function sanitizeFtsQuery(rawQuery: string): string {
  const tokens = rawQuery
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length >= 2)
    .slice(0, 12);
  if (tokens.length === 0) return '';
  return tokens.map((t) => `"${t}"*`).join(' OR ');
}

export async function loadDuoFromSqlite(
  userId: string,
  dbFilePath: string = defaultDbFile(),
): Promise<GutoState | null> {
  const db = await getGutoSqliteDb(dbFilePath);
  const row = db
    .prepare('SELECT core_json, revision FROM duplas WHERE user_id = ?')
    .get(userId) as { core_json: string; revision: number } | undefined;

  if (!row) return null;

  const core = JSON.parse(row.core_json) as GutoState;
  const epRows = db
    .prepare('SELECT payload_json FROM cognitive_episodes WHERE user_id = ? ORDER BY date ASC, recorded_at ASC')
    .all(userId) as Array<{ payload_json: string }>;
  const learnRows = db
    .prepare('SELECT payload_json FROM cognitive_learnings WHERE user_id = ?')
    .all(userId) as Array<{ payload_json: string }>;
  const relRows = db
    .prepare('SELECT payload_json FROM cognitive_relations WHERE user_id = ? ORDER BY recorded_at ASC')
    .all(userId) as Array<{ payload_json: string }>;

  const episodes: CognitiveEpisode[] = epRows.map((r) => JSON.parse(r.payload_json) as CognitiveEpisode);
  const learnings: CognitiveLearning[] = learnRows.map((r) => JSON.parse(r.payload_json) as CognitiveLearning);
  const relations: CognitiveTemporalEdge[] = relRows.map((r) => JSON.parse(r.payload_json) as CognitiveTemporalEdge);

  const hydrated: GutoState =
    core.cognitiveMap || episodes.length > 0 || learnings.length > 0 || relations.length > 0
      ? {
          ...core,
          revision: row.revision,
          cognitiveMap: {
            episodes,
            learnings,
            relations,
            livingProfileSummary: core.cognitiveMap?.livingProfileSummary,
            lastConsolidatedAt: core.cognitiveMap?.lastConsolidatedAt,
            lastRemSynthesisAt: core.cognitiveMap?.lastRemSynthesisAt,
            pendingConsolidationCount: core.cognitiveMap?.pendingConsolidationCount ?? 0,
          },
        }
      : { ...core, revision: row.revision };

  return validateGutoStateSnapshot(hydrated);
}

/**
 * Atomic ACID SQL transaction saving a Duo core snapshot, all cognitive tables,
 * and updating the FTS5 BM25 search index in a single `BEGIN IMMEDIATE ... COMMIT`.
 */
export interface SqliteIdempotencyStoredResult {
  ok: boolean;
  xpAwarded: number;
  message?: string;
  error?: string;
  operationalDate?: string;
  committedRevision?: number;
}

export interface SqliteIdempotencyRecord {
  userId: string;
  idempotencyKey: string;
  actorId: string;
  commandType: string;
  requestHash: string;
  result: SqliteIdempotencyStoredResult | null;
  createdAt: string;
}

export interface SqliteIdempotencyWriteInput {
  key: string;
  actorId?: string;
  commandType?: string;
  requestHash?: string;
  result?: SqliteIdempotencyStoredResult;
}

export async function getCommandIdempotencyRecordInSqlite(
  userId: string,
  idempotencyKey: string,
  dbFilePath: string = defaultDbFile(),
): Promise<SqliteIdempotencyRecord | null> {
  const cleanKey = idempotencyKey.trim().slice(0, 120);
  if (!cleanKey) return null;
  const db = await getGutoSqliteDb(dbFilePath);
  const row = db
    .prepare(
      `SELECT user_id, idempotency_key, actor_id, command_type, request_hash, result_json, created_at
       FROM command_idempotency_keys
       WHERE user_id = ? AND idempotency_key = ?
       LIMIT 1`,
    )
    .get(userId, cleanKey) as
    | {
        user_id: string;
        idempotency_key: string;
        actor_id: string;
        command_type: string;
        request_hash: string;
        result_json: string | null;
        created_at: string;
      }
    | undefined;
  if (!row) return null;
  let parsedResult: SqliteIdempotencyStoredResult | null = null;
  if (row.result_json) {
    try {
      parsedResult = JSON.parse(row.result_json) as SqliteIdempotencyStoredResult;
    } catch {
      parsedResult = null;
    }
  }
  return {
    userId: row.user_id,
    idempotencyKey: row.idempotency_key,
    actorId: row.actor_id ?? '',
    commandType: row.command_type,
    requestHash: row.request_hash ?? '',
    result: parsedResult,
    createdAt: row.created_at,
  };
}

export async function hasCommandIdempotencyKeyInSqlite(
  userId: string,
  idempotencyKey: string,
  dbFilePath: string = defaultDbFile(),
): Promise<boolean> {
  const rec = await getCommandIdempotencyRecordInSqlite(userId, idempotencyKey, dbFilePath);
  return rec !== null;
}

export async function saveDuoToSqliteTransactional(
  userId: string,
  state: GutoState,
  expectedRevision?: number,
  dbFilePath: string = defaultDbFile(),
  idempotencyRecord?: SqliteIdempotencyWriteInput,
): Promise<
  | {
      ok: true;
      state: GutoState;
      idempotentReplay?: boolean;
      originalResult?: SqliteIdempotencyStoredResult | null;
    }
  | { ok: false; conflict: true; serverState: GutoState }
  | {
      ok: false;
      idempotencyConflict: true;
      existingCommandType: string;
      serverState: GutoState;
    }
> {
  const db = await getGutoSqliteDb(dbFilePath);
  const nowIso = new Date().toISOString();
  const cleanIdemKey = idempotencyRecord?.key?.trim().slice(0, 120) || undefined;
  const incomingActor = idempotencyRecord?.actorId?.trim() ?? '';
  const incomingType = idempotencyRecord?.commandType?.trim() || 'command';
  const incomingHash = idempotencyRecord?.requestHash?.trim() ?? '';

  db.exec('BEGIN IMMEDIATE');
  try {
    const existingRow = db
      .prepare('SELECT revision FROM duplas WHERE user_id = ?')
      .get(userId) as { revision: number } | undefined;

    if (cleanIdemKey) {
      const existingIdem = db
        .prepare(
          `SELECT actor_id, command_type, request_hash, result_json
           FROM command_idempotency_keys
           WHERE user_id = ? AND idempotency_key = ?
           LIMIT 1`,
        )
        .get(userId, cleanIdemKey) as
        | {
            actor_id: string;
            command_type: string;
            request_hash: string;
            result_json: string | null;
          }
        | undefined;

      if (existingIdem) {
        db.exec('ROLLBACK');
        const serverState = await loadDuoFromSqlite(userId, dbFilePath);
        const actorMatches =
          existingIdem.actor_id === '' || existingIdem.actor_id === incomingActor;
        const typeMatches = existingIdem.command_type === incomingType;
        const hashMatches =
          existingIdem.request_hash === '' || existingIdem.request_hash === incomingHash;

        if (!actorMatches || !typeMatches || !hashMatches) {
          if (serverState) {
            return {
              ok: false,
              idempotencyConflict: true,
              existingCommandType: existingIdem.command_type,
              serverState,
            };
          }
          throw new Error(`Conflito de chave de idempotência para ${userId}.`);
        }

        let parsedOriginal: SqliteIdempotencyStoredResult | null = null;
        if (existingIdem.result_json) {
          try {
            parsedOriginal = JSON.parse(existingIdem.result_json) as SqliteIdempotencyStoredResult;
          } catch {
            parsedOriginal = null;
          }
        }
        if (serverState) {
          return {
            ok: true,
            state: serverState,
            idempotentReplay: true,
            originalResult: parsedOriginal,
          };
        }
        throw new Error(`Estado não encontrado durante replay idempotente de ${userId}.`);
      }
    }

    if (
      expectedRevision !== undefined &&
      (typeof expectedRevision !== 'number' ||
        !Number.isSafeInteger(expectedRevision) ||
        expectedRevision < 1)
    ) {
      db.exec('ROLLBACK');
      throw new Error(
        `Revisão esperada (expectedRevision) inválida: "${String(expectedRevision)}".`,
      );
    }

    if (
      existingRow &&
      typeof expectedRevision === 'number' &&
      expectedRevision !== existingRow.revision
    ) {
      db.exec('ROLLBACK');
      const serverState = await loadDuoFromSqlite(userId, dbFilePath);
      if (serverState) {
        return { ok: false, conflict: true, serverState };
      }
      throw new Error(`Conflito de revisão para ${userId}.`);
    }

    const nextRevision = existingRow ? existingRow.revision + 1 : 1;

    const persisted: GutoState = {
      ...state,
      revision: nextRevision,
    };

    const episodes = persisted.cognitiveMap?.episodes ?? [];
    const learnings = persisted.cognitiveMap?.learnings ?? [];
    const relations = persisted.cognitiveMap?.relations ?? [];

    const compactCore: GutoState = persisted.cognitiveMap
      ? {
          ...persisted,
          cognitiveMap: {
            ...persisted.cognitiveMap,
            episodes: [],
            learnings: [],
            relations: [],
          },
        }
      : persisted;

    db.prepare(
      `INSERT INTO duplas (
         user_id, revision, active_date, user_name, language, xp_total,
         tenant_id, living_profile_summary, core_json, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(user_id) DO UPDATE SET
         revision = excluded.revision,
         active_date = excluded.active_date,
         user_name = excluded.user_name,
         language = excluded.language,
         xp_total = excluded.xp_total,
         tenant_id = excluded.tenant_id,
         living_profile_summary = excluded.living_profile_summary,
         core_json = excluded.core_json,
         updated_at = excluded.updated_at`,
    ).run(
      userId,
      persisted.revision,
      persisted.activeDate,
      persisted.settings.userName || 'DUPLA',
      persisted.settings.language,
      Number(persisted.xpTotal || 0),
      persisted.access.tenantId ?? null,
      persisted.cognitiveMap?.livingProfileSummary ?? null,
      JSON.stringify(compactCore),
      nowIso,
    );

    // Replace user's cognitive rows & FTS index atomically inside the transaction
    db.prepare('DELETE FROM cognitive_episodes WHERE user_id = ?').run(userId);
    db.prepare('DELETE FROM cognitive_learnings WHERE user_id = ?').run(userId);
    db.prepare('DELETE FROM cognitive_relations WHERE user_id = ?').run(userId);
    db.prepare('DELETE FROM cognitive_fts WHERE user_id = ?').run(userId);

    const insEpisode = db.prepare(
      `INSERT INTO cognitive_episodes (
        user_id, id, date, recorded_at, source, raw_excerpt, domain_hint,
        assimilation_state, surprisal_score, retracted, retry_count, payload_json
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    const insLearning = db.prepare(
      `INSERT INTO cognitive_learnings (
        user_id, id, domain, statement, context_condition, status,
        valid_from, valid_until, needs_revalidation, payload_json
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    const insRelation = db.prepare(
      `INSERT INTO cognitive_relations (
        user_id, id, subject_canonical, relation, object_canonical,
        valid_from, valid_until, recorded_at, invalidated_at, payload_json
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    const insFts = db.prepare(
      `INSERT INTO cognitive_fts (user_id, kind, item_id, domain, text_content)
       VALUES (?, ?, ?, ?, ?)`,
    );

    for (const ep of episodes) {
      const stateLabel = ep.assimilationState ?? (ep.consolidated ? 'LIVED' : 'OWED');
      insEpisode.run(
        userId,
        ep.id,
        ep.date,
        ep.recordedAt,
        ep.source,
        ep.rawExcerpt,
        ep.domainHint,
        stateLabel,
        Number(ep.surprisalScore ?? 0.5),
        ep.retracted ? 1 : 0,
        Number(ep.retryCount ?? 0),
        JSON.stringify(ep),
      );
      if (!ep.retracted) {
        insFts.run(userId, 'episode', ep.id, ep.domainHint, ep.rawExcerpt);
      }
    }

    for (const l of learnings) {
      insLearning.run(
        userId,
        l.id,
        l.domain,
        l.statement,
        l.contextCondition ?? null,
        l.status,
        l.validFrom,
        l.validUntil ?? null,
        l.needsRevalidation ? 1 : 0,
        JSON.stringify(l),
      );
      if (l.status !== 'retracted') {
        insFts.run(
          userId,
          'learning',
          l.id,
          l.domain,
          `${l.statement} ${l.contextCondition ?? ''}`.trim(),
        );
      }
    }

    for (const rel of relations) {
      const subjCanon = normalizeCanonicalEntity(rel.subject);
      const objCanon = normalizeCanonicalEntity(rel.object);
      const invalidatedAt = rel.validUntil ? nowIso : null;
      insRelation.run(
        userId,
        rel.id,
        subjCanon,
        rel.relation,
        objCanon,
        rel.validFrom,
        rel.validUntil ?? null,
        rel.recordedAt,
        invalidatedAt,
        JSON.stringify(rel),
      );
      if (!rel.validUntil) {
        insFts.run(
          userId,
          'relation',
          rel.id,
          'graph',
          `${rel.subject} ${rel.relation} ${rel.object}`,
        );
      }
    }

    if (cleanIdemKey) {
      const storedResult: SqliteIdempotencyStoredResult | null = idempotencyRecord?.result
        ? { ...idempotencyRecord.result, committedRevision: persisted.revision }
        : null;
      db.prepare(
        `INSERT INTO command_idempotency_keys (
          user_id, idempotency_key, actor_id, command_type, request_hash, result_json, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        userId,
        cleanIdemKey,
        incomingActor,
        incomingType,
        incomingHash,
        storedResult ? JSON.stringify(storedResult) : null,
        nowIso,
      );
    }

    db.exec('COMMIT');
    return { ok: true, state: persisted };
  } catch (err) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // already rolled back
    }
    throw err;
  }
}

export async function listSqliteUserIds(
  dbFilePath: string = defaultDbFile(),
): Promise<string[]> {
  const db = await getGutoSqliteDb(dbFilePath);
  const rows = db.prepare('SELECT user_id FROM duplas ORDER BY user_id ASC').all() as Array<{
    user_id: string;
  }>;
  return rows.map((r) => r.user_id);
}

/**
 * Real SQLite FTS5 BM25 search scoped strictly to a single Duo (`user_id`),
 * optionally filtered by domain (Khoj / GBrain hybrid retrieval leg).
 */
export async function searchCognitiveFtsBm25(params: {
  userId: string;
  query: string;
  limit?: number;
  domains?: readonly string[];
  dbFilePath?: string;
}): Promise<SqliteFtsMatch[]> {
  const matchExpr = sanitizeFtsQuery(params.query);
  if (!matchExpr) return [];

  const db = await getGutoSqliteDb(params.dbFilePath ?? defaultDbFile());
  const maxRows = Math.max(1, Math.min(50, params.limit ?? 20));
  const rawRows = db
    .prepare(
      `SELECT item_id, kind, domain, bm25(cognitive_fts) AS score
       FROM cognitive_fts
       WHERE user_id = ? AND cognitive_fts MATCH ?
       ORDER BY score ASC
       LIMIT ?`,
    )
    .all(params.userId, matchExpr, maxRows * 2) as Array<{
    item_id: string;
    kind: 'episode' | 'learning' | 'relation';
    domain: string;
    score: number;
  }>;

  const domainFilter =
    params.domains && params.domains.length > 0 ? new Set(params.domains) : null;

  const filtered = domainFilter
    ? rawRows.filter((r) => r.kind === 'relation' || domainFilter.has(r.domain))
    : rawRows;

  return filtered.slice(0, maxRows).map((r) => {
    const absScore = Math.abs(Number(r.score || 0));
    const normalizedScore = absScore / (1 + absScore);
    return {
      itemId: r.item_id,
      kind: r.kind,
      domain: r.domain,
      bm25Score: Number(r.score || 0),
      normalizedScore,
    };
  });
}

export async function getSqlitePersistenceStats(
  dbFilePath: string = defaultDbFile(),
): Promise<{
  duplasCount: number;
  episodesCount: number;
  learningsCount: number;
  relationsCount: number;
  ftsEntriesCount: number;
}> {
  const db = await getGutoSqliteDb(dbFilePath);
  const countOf = (table: string): number => {
    const r = db.prepare(`SELECT COUNT(*) AS c FROM ${table}`).get() as { c: number };
    return Number(r?.c ?? 0);
  };
  return {
    duplasCount: countOf('duplas'),
    episodesCount: countOf('cognitive_episodes'),
    learningsCount: countOf('cognitive_learnings'),
    relationsCount: countOf('cognitive_relations'),
    ftsEntriesCount: countOf('cognitive_fts'),
  };
}
