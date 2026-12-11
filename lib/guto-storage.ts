import { promises as fs } from 'node:fs';
import path from 'node:path';
import { validateGutoStateSnapshot } from './guto-engine';
import {
  getCommandIdempotencyRecordInSqlite,
  hasCommandIdempotencyKeyInSqlite,
  listSqliteUserIds,
  loadDuoFromSqlite,
  saveDuoToSqliteTransactional,
} from './guto-sqlite';
import {
  getCommandIdempotencyRecordInPostgres,
  hasCommandIdempotencyKeyInPostgres,
  isCloudSqlConfigured,
  listPostgresUserIds,
  loadDuoFromPostgres,
  migrateSqliteToPostgresNonDestructive,
  saveDuoToPostgresTransactional,
  type IdempotencyLedgerRecord,
  type IdempotencyStoredResult,
  type SqliteToPostgresMigrationReport,
} from '../src/db/guto-pg-repository.ts';
import type {
  CognitiveEpisode,
  CognitiveLearning,
  CognitiveTemporalEdge,
  GutoState,
} from './guto-types';

export type { IdempotencyLedgerRecord, IdempotencyStoredResult };

export class RevisionConflictError extends Error {
  readonly serverState: GutoState;
  readonly expectedRevision: number;

  constructor(expectedRevision: number, serverState: GutoState) {
    super(
      `Conflito de concorrência: revisão esperada ${expectedRevision}, mas o servidor está na revisão ${serverState.revision}.`,
    );
    this.name = 'RevisionConflictError';
    this.expectedRevision = expectedRevision;
    this.serverState = serverState;
  }
}

export class IdempotencyConflictError extends Error {
  readonly idempotencyKey: string;
  readonly existingCommandType: string;
  readonly serverState: GutoState;

  constructor(idempotencyKey: string, existingCommandType: string, serverState: GutoState) {
    super(
      `Conflito de idempotência: a chave "${idempotencyKey}" já foi utilizada para "${existingCommandType}" com parâmetros ou ator diferentes.`,
    );
    this.name = 'IdempotencyConflictError';
    this.idempotencyKey = idempotencyKey;
    this.existingCommandType = existingCommandType;
    this.serverState = serverState;
  }
}

export interface LegacyMigrationReport {
  legacyFileFound: boolean;
  legacyFilePreserved: boolean;
  migratedUserIds: string[];
  skippedUserIds: string[];
  invalidUserIds: string[];
}

/**
 * Abstração de persistência autoritativa da Dupla (Server-Side Repository).
 *
 * - Quando Cloud SQL PostgreSQL (`SQL_HOST`/`SQL_USER`/`SQL_PASSWORD`/`SQL_DB_NAME`) está ativo:
 *   Cloud SQL PostgreSQL via Drizzle ORM é a autoridade única com transações ACID + `FOR UPDATE`.
 * - Fallback local (testes unitários isolados / sem `SQL_*`):
 *   SQLite relacional nativo (`node:sqlite`, WAL + transações ACID + FTS5/BM25) em `.guto-data/guto.sqlite`.
 * - Espelho isolado por Dupla em `.guto-data/duplas/<userId>/` preservado de forma não-destrutiva.
 */
export interface SaveRevisionOptions {
  idempotencyKey?: string;
  actorId?: string;
  commandType?: string;
  requestHash?: string;
  result?: IdempotencyStoredResult;
}

export interface SaveWithRevisionDetailedResult {
  state: GutoState;
  idempotentReplay?: boolean;
  originalResult?: IdempotencyStoredResult | null;
}

export interface GutoRepository {
  load(userId: string): Promise<GutoState | null>;
  save(userId: string, state: GutoState): Promise<GutoState>;
  saveWithRevisionCheck(
    userId: string,
    state: GutoState,
    expectedRevision?: number,
    options?: SaveRevisionOptions,
  ): Promise<GutoState>;
  saveWithRevisionCheckDetailed?(
    userId: string,
    state: GutoState,
    expectedRevision?: number,
    options?: SaveRevisionOptions,
  ): Promise<SaveWithRevisionDetailedResult>;
  hasIdempotencyKey?(userId: string, idempotencyKey: string): Promise<boolean>;
  getIdempotencyRecord?(
    userId: string,
    idempotencyKey: string,
  ): Promise<IdempotencyLedgerRecord | null>;
  listAllUserIds(): Promise<string[]>;
  migrateLegacySingleFileIfPresent(): Promise<LegacyMigrationReport>;
  migrateLocalSqliteToPostgres(): Promise<SqliteToPostgresMigrationReport>;
}

function dataDir(): string {
  return process.env.GUTO_DATA_DIR?.trim() || path.join(process.cwd(), '.guto-data');
}
function duplasDir(): string {
  return path.join(dataDir(), 'duplas');
}
function legacyStoreFile(): string {
  return path.join(dataDir(), 'dupla-store.json');
}

const duoLocks = new Map<string, Promise<void>>();

function withDuoLock<T>(userId: string, fn: () => Promise<T>): Promise<T> {
  const previous = duoLocks.get(userId) ?? Promise.resolve();
  const run = previous.then(fn, fn);
  const tail = run.then(
    () => undefined,
    () => undefined,
  );
  duoLocks.set(userId, tail);
  void tail.finally(() => {
    if (duoLocks.get(userId) === tail) {
      duoLocks.delete(userId);
    }
  });
  return run;
}

function sanitizeUserId(userId: string): string {
  const clean = userId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
  return clean || 'local-demo-lucas';
}

function getDuoDir(key: string): string {
  return path.join(duplasDir(), key);
}

async function atomicWriteJson(filePath: string, payload: unknown): Promise<void> {
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2, 7)}.tmp`;
  await fs.writeFile(tmpPath, JSON.stringify(payload, null, 2), 'utf8');
  await fs.rename(tmpPath, filePath);
}

async function readJsonFileOrNull<T>(filePath: string): Promise<T | null> {
  try {
    const raw = await fs.readFile(filePath, 'utf8');
    return JSON.parse(raw) as T;
  } catch (err: unknown) {
    const code = (err as NodeJS.ErrnoException)?.code;
    if (code === 'ENOENT') return null;
    throw err;
  }
}

async function readLegacyStoreMap(): Promise<Record<string, unknown> | null> {
  try {
    const raw = await fs.readFile(legacyStoreFile(), 'utf8');
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
  } catch (err: unknown) {
    const code = (err as NodeJS.ErrnoException)?.code;
    if (code === 'ENOENT') return null;
    throw err;
  }
}

async function loadIsolatedDuoMirror(key: string): Promise<GutoState | null> {
  const dir = getDuoDir(key);
  const core = await readJsonFileOrNull<GutoState>(path.join(dir, 'core.json'));
  if (!core) return null;

  const [episodes, learnings, relations] = await Promise.all([
    readJsonFileOrNull<CognitiveEpisode[]>(path.join(dir, 'episodes.json')),
    readJsonFileOrNull<CognitiveLearning[]>(path.join(dir, 'learnings.json')),
    readJsonFileOrNull<CognitiveTemporalEdge[]>(path.join(dir, 'relations.json')),
  ]);

  const hydrated: GutoState =
    core.cognitiveMap || episodes || learnings || relations
      ? {
          ...core,
          cognitiveMap: {
            episodes: Array.isArray(episodes) ? episodes : (core.cognitiveMap?.episodes ?? []),
            learnings: Array.isArray(learnings) ? learnings : (core.cognitiveMap?.learnings ?? []),
            relations: Array.isArray(relations) ? relations : (core.cognitiveMap?.relations ?? []),
            livingProfileSummary: core.cognitiveMap?.livingProfileSummary,
            lastConsolidatedAt: core.cognitiveMap?.lastConsolidatedAt,
            lastRemSynthesisAt: core.cognitiveMap?.lastRemSynthesisAt,
            pendingConsolidationCount: core.cognitiveMap?.pendingConsolidationCount ?? 0,
          },
        }
      : core;

  return validateGutoStateSnapshot(hydrated);
}

async function writeIsolatedDuoMirror(key: string, persisted: GutoState): Promise<void> {
  const dir = getDuoDir(key);
  await fs.mkdir(dir, { recursive: true });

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

  await Promise.all([
    atomicWriteJson(path.join(dir, 'episodes.json'), episodes),
    atomicWriteJson(path.join(dir, 'learnings.json'), learnings),
    atomicWriteJson(path.join(dir, 'relations.json'), relations),
  ]);
  await atomicWriteJson(path.join(dir, 'core.json'), compactCore);
}

/**
 * Demo seed opt-in (isolated dev only): when GUTO_ALLOW_DEMO_SEED=true and the
 * demo Dupla `local-demo-lucas` has no record in ANY official store, create it
 * from the server-side seed and persist it through the normal write path.
 * Without this, a fresh official repository leaves the demo Dupla unreachable:
 * every command/turn fails with "Dupla nao encontrada no repositorio oficial"
 * (defect found in the 2026-12-11 interface break-in pass). Default OFF.
 */
async function maybeSeedDemoDupla(key: string): Promise<GutoState | null> {
  if (process.env.GUTO_ALLOW_DEMO_SEED !== 'true') return null;
  if (key !== 'local-demo-lucas') return null;
  const { createInitialGutoState, getLocalIsoDate } = await import('./guto-seed');
  const seed = createInitialGutoState(getLocalIsoDate());
  await serverFileGutoRepository.saveWithRevisionCheck(key, seed, undefined);
  return seed;
}

export const serverFileGutoRepository: GutoRepository = {
  async load(userId: string): Promise<GutoState | null> {
    const key = sanitizeUserId(userId);

    // 1. Exclusive production authority when Cloud SQL PostgreSQL is configured
    //    (zero silent fallback to local SQLite/JSON; SQLite/JSON remain strictly for explicit migration/recovery/tests)
    if (isCloudSqlConfigured()) {
      const fromPg = await loadDuoFromPostgres(key);
      if (fromPg) return fromPg;
      return maybeSeedDemoDupla(key);
    }

    // 2. Local isolated authority (unit tests / offline dev without SQL_*): SQLite WAL
    const fromSql = await loadDuoFromSqlite(key);
    if (fromSql) return fromSql;

    // 3. Non-destructive fallback to per-Duo directory mirror (isolated dev only)
    const fromMirror = await loadIsolatedDuoMirror(key);
    if (fromMirror) return fromMirror;

    // 4. Non-destructive fallback to legacy single-file store (isolated dev only)
    const legacy = await readLegacyStoreMap();
    if (legacy && key in legacy) return validateGutoStateSnapshot(legacy[key]);

    // 5. Demo seed opt-in (isolated dev only, GUTO_ALLOW_DEMO_SEED=true)
    return maybeSeedDemoDupla(key);
  },

  async save(userId: string, state: GutoState): Promise<GutoState> {
    return this.saveWithRevisionCheck(userId, state, undefined);
  },

  async hasIdempotencyKey(userId: string, idempotencyKey: string): Promise<boolean> {
    const key = sanitizeUserId(userId);
    const cleanIdemKey = idempotencyKey.trim().slice(0, 120);
    if (!cleanIdemKey) return false;

    if (isCloudSqlConfigured()) {
      return hasCommandIdempotencyKeyInPostgres(key, cleanIdemKey);
    }
    return hasCommandIdempotencyKeyInSqlite(key, cleanIdemKey);
  },

  async getIdempotencyRecord(
    userId: string,
    idempotencyKey: string,
  ): Promise<IdempotencyLedgerRecord | null> {
    const key = sanitizeUserId(userId);
    const cleanIdemKey = idempotencyKey.trim().slice(0, 120);
    if (!cleanIdemKey) return null;

    if (isCloudSqlConfigured()) {
      return getCommandIdempotencyRecordInPostgres(key, cleanIdemKey);
    }
    return getCommandIdempotencyRecordInSqlite(key, cleanIdemKey);
  },

  async saveWithRevisionCheckDetailed(
    userId: string,
    state: GutoState,
    expectedRevision?: number,
    options?: SaveRevisionOptions,
  ): Promise<SaveWithRevisionDetailedResult> {
    const key = sanitizeUserId(userId);
    const validated = validateGutoStateSnapshot(state);
    if (!validated) {
      throw new Error('Snapshot inválido não pode ser persistido.');
    }

    const idempotencyRecord = options?.idempotencyKey?.trim()
      ? {
          key: options.idempotencyKey.trim().slice(0, 120),
          actorId: options.actorId,
          commandType: options.commandType,
          requestHash: options.requestHash,
          result: options.result,
        }
      : undefined;

    return withDuoLock(key, async () => {
      // Exclusive production write path: Cloud SQL PostgreSQL only (zero dual-write to SQLite/JSON)
      if (isCloudSqlConfigured()) {
        const pgResult = await saveDuoToPostgresTransactional(
          key,
          validated,
          expectedRevision,
          idempotencyRecord,
        );
        if (!pgResult.ok) {
          if ('idempotencyConflict' in pgResult && pgResult.idempotencyConflict) {
            throw new IdempotencyConflictError(
              idempotencyRecord?.key ?? '',
              pgResult.existingCommandType,
              pgResult.serverState,
            );
          }
          throw new RevisionConflictError(expectedRevision ?? 0, pgResult.serverState);
        }
        return {
          state: pgResult.state,
          idempotentReplay: pgResult.idempotentReplay,
          originalResult: pgResult.originalResult,
        };
      }

      // Local SQLite WAL fallback (unit tests / offline dev without SQL_*)
      const existingSql = await loadDuoFromSqlite(key);
      if (!existingSql) {
        const preExisting =
          (await loadIsolatedDuoMirror(key)) ??
          (await readLegacyStoreMap().then((m) =>
            m && key in m ? validateGutoStateSnapshot(m[key]) : null,
          ));
        if (
          preExisting &&
          typeof expectedRevision === 'number' &&
          expectedRevision !== preExisting.revision
        ) {
          throw new RevisionConflictError(expectedRevision, preExisting);
        }
      }

      const txResult = await saveDuoToSqliteTransactional(
        key,
        validated,
        expectedRevision,
        undefined,
        idempotencyRecord,
      );
      if (!txResult.ok) {
        if ('idempotencyConflict' in txResult && txResult.idempotencyConflict) {
          throw new IdempotencyConflictError(
            idempotencyRecord?.key ?? '',
            txResult.existingCommandType,
            txResult.serverState,
          );
        }
        throw new RevisionConflictError(expectedRevision ?? 0, txResult.serverState);
      }

      if (!txResult.idempotentReplay) {
        await writeIsolatedDuoMirror(key, txResult.state);
      }
      return {
        state: txResult.state,
        idempotentReplay: txResult.idempotentReplay,
        originalResult: txResult.originalResult,
      };
    });
  },

  async saveWithRevisionCheck(
    userId: string,
    state: GutoState,
    expectedRevision?: number,
    options?: SaveRevisionOptions,
  ): Promise<GutoState> {
    const detailed = await this.saveWithRevisionCheckDetailed!(
      userId,
      state,
      expectedRevision,
      options,
    );
    return detailed.state;
  },

  async listAllUserIds(): Promise<string[]> {
    // Exclusive production listing when Cloud SQL PostgreSQL is configured
    if (isCloudSqlConfigured()) {
      return listPostgresUserIds();
    }

    const ids = new Set<string>();

    for (const id of await listSqliteUserIds().catch(() => [] as string[])) {
      ids.add(id);
    }

    try {
      const entries = await fs.readdir(duplasDir(), { withFileTypes: true });
      for (const entry of entries) {
        if (entry.isDirectory()) {
          ids.add(entry.name);
        }
      }
    } catch (err: unknown) {
      const code = (err as NodeJS.ErrnoException)?.code;
      if (code !== 'ENOENT') throw err;
    }

    const legacy = await readLegacyStoreMap();
    if (legacy) {
      for (const key of Object.keys(legacy)) {
        ids.add(sanitizeUserId(key));
      }
    }
    return [...ids];
  },

  async migrateLegacySingleFileIfPresent(): Promise<LegacyMigrationReport> {
    const legacy = await readLegacyStoreMap();
    if (!legacy) {
      return {
        legacyFileFound: false,
        legacyFilePreserved: false,
        migratedUserIds: [],
        skippedUserIds: [],
        invalidUserIds: [],
      };
    }

    const migratedUserIds: string[] = [];
    const skippedUserIds: string[] = [];
    const invalidUserIds: string[] = [];

    for (const [rawKey, rawVal] of Object.entries(legacy)) {
      const key = sanitizeUserId(rawKey);
      const existing = isCloudSqlConfigured()
        ? await loadDuoFromPostgres(key)
        : (await loadDuoFromSqlite(key).catch(() => null)) ?? (await loadIsolatedDuoMirror(key));
      if (existing) {
        skippedUserIds.push(key);
        continue;
      }
      const validated = validateGutoStateSnapshot(rawVal);
      if (!validated) {
        invalidUserIds.push(key);
        continue;
      }
      await withDuoLock(key, async () => {
        if (isCloudSqlConfigured()) {
          await saveDuoToPostgresTransactional(key, validated);
          return;
        }
        const res = await saveDuoToSqliteTransactional(key, validated);
        if (res.ok) {
          await writeIsolatedDuoMirror(key, res.state);
        }
      });
      migratedUserIds.push(key);
    }

    return {
      legacyFileFound: true,
      legacyFilePreserved: true,
      migratedUserIds,
      skippedUserIds,
      invalidUserIds,
    };
  },

  async migrateLocalSqliteToPostgres(): Promise<SqliteToPostgresMigrationReport> {
    return migrateSqliteToPostgresNonDestructive();
  },
};
