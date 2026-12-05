import { promises as fs } from 'node:fs';
import path from 'node:path';
import { validateGutoStateSnapshot } from './guto-engine';
import type {
  CognitiveEpisode,
  CognitiveLearning,
  CognitiveTemporalEdge,
  GutoState,
} from './guto-types';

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
 * Arquitetura isolada por Dupla (espelhando subcoleções do Firestore 1:1):
 *   .guto-data/duplas/<userId>/core.json       (estado operacional compacto + revisão)
 *   .guto-data/duplas/<userId>/episodes.json   (episódios cognitivos ilimitados)
 *   .guto-data/duplas/<userId>/learnings.json  (aprendizados cognitivos contextualizados)
 *   .guto-data/duplas/<userId>/relations.json  (grafo temporal de relações)
 *
 * - Lock independente por `userId` (Duplas simultâneas nunca bloqueiam nem sobrescrevem uma à outra).
 * - Gravação atômica via arquivo temporário + rename.
 * - Controle de revisão otimista (RevisionConflictError).
 * - Migração verificável e não-destrutiva do legado `.guto-data/dupla-store.json` (nunca apaga o legado).
 */
export interface GutoRepository {
  load(userId: string): Promise<GutoState | null>;
  save(userId: string, state: GutoState): Promise<GutoState>;
  saveWithRevisionCheck(
    userId: string,
    state: GutoState,
    expectedRevision?: number,
  ): Promise<GutoState>;
  listAllUserIds(): Promise<string[]>;
  migrateLegacySingleFileIfPresent(): Promise<LegacyMigrationReport>;
}

const DATA_DIR = path.join(process.cwd(), '.guto-data');
const DUPLAS_DIR = path.join(DATA_DIR, 'duplas');
const LEGACY_STORE_FILE = path.join(DATA_DIR, 'dupla-store.json');

// Lock independente por Dupla (userId) para gravações simultâneas sem perda nem contenção cruzada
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
  return path.join(DUPLAS_DIR, key);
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
    const raw = await fs.readFile(LEGACY_STORE_FILE, 'utf8');
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
  } catch (err: unknown) {
    const code = (err as NodeJS.ErrnoException)?.code;
    if (code === 'ENOENT') return null;
    throw err;
  }
}

async function loadIsolatedDuo(key: string): Promise<GutoState | null> {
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

async function writeIsolatedDuo(key: string, persisted: GutoState): Promise<void> {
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

  // Write growing sub-histories first, then commit core snapshot atomically
  await Promise.all([
    atomicWriteJson(path.join(dir, 'episodes.json'), episodes),
    atomicWriteJson(path.join(dir, 'learnings.json'), learnings),
    atomicWriteJson(path.join(dir, 'relations.json'), relations),
  ]);
  await atomicWriteJson(path.join(dir, 'core.json'), compactCore);
}

export const serverFileGutoRepository: GutoRepository = {
  async load(userId: string): Promise<GutoState | null> {
    const key = sanitizeUserId(userId);
    const isolated = await loadIsolatedDuo(key);
    if (isolated) return isolated;

    // Non-destructive read fallback to legacy single-file store if present
    const legacy = await readLegacyStoreMap();
    if (!legacy || !(key in legacy)) return null;
    return validateGutoStateSnapshot(legacy[key]);
  },

  async save(userId: string, state: GutoState): Promise<GutoState> {
    return this.saveWithRevisionCheck(userId, state, undefined);
  },

  async saveWithRevisionCheck(
    userId: string,
    state: GutoState,
    expectedRevision?: number,
  ): Promise<GutoState> {
    const key = sanitizeUserId(userId);
    const validated = validateGutoStateSnapshot(state);
    if (!validated) {
      throw new Error('Snapshot inválido não pode ser persistido.');
    }

    return withDuoLock(key, async () => {
      let existing = await loadIsolatedDuo(key);
      if (!existing) {
        const legacy = await readLegacyStoreMap();
        if (legacy && key in legacy) {
          existing = validateGutoStateSnapshot(legacy[key]);
        }
      }

      if (
        existing &&
        typeof expectedRevision === 'number' &&
        expectedRevision < existing.revision
      ) {
        throw new RevisionConflictError(expectedRevision, existing);
      }

      const nextRevision = existing
        ? Math.max(existing.revision + 1, validated.revision)
        : Math.max(1, validated.revision);

      const persisted: GutoState = {
        ...validated,
        revision: nextRevision,
      };

      await writeIsolatedDuo(key, persisted);
      return persisted;
    });
  },

  async listAllUserIds(): Promise<string[]> {
    const ids = new Set<string>();
    try {
      const entries = await fs.readdir(DUPLAS_DIR, { withFileTypes: true });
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
      const existing = await loadIsolatedDuo(key);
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
        await writeIsolatedDuo(key, validated);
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
};
