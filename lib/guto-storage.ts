import { promises as fs } from 'node:fs';
import path from 'node:path';
import { validateGutoStateSnapshot } from './guto-engine';
import type { GutoState } from './guto-types';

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

/**
 * Abstração de persistência autoritativa da Dupla (Server-Side Repository).
 * Implementação atual: arquivo JSON local no servidor (.guto-data/dupla-store.json),
 * isolado por userId, com fila serializada em processo e controle de revisão otimista.
 * Custo operacional zero; substituível por PostgreSQL/Firestore mantendo exatamente esta interface.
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
}

const DATA_DIR = path.join(process.cwd(), '.guto-data');
const STORE_FILE = path.join(DATA_DIR, 'dupla-store.json');

// Fila de escrita em processo para impedir race conditions no arquivo local
let writeChain: Promise<void> = Promise.resolve();

function withStoreLock<T>(fn: () => Promise<T>): Promise<T> {
  const run = writeChain.then(fn, fn);
  writeChain = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

function sanitizeUserId(userId: string): string {
  const clean = userId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
  return clean || 'local-demo-lucas';
}

async function readStoreMap(): Promise<Record<string, unknown>> {
  try {
    const raw = await fs.readFile(STORE_FILE, 'utf8');
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
  } catch (err: unknown) {
    const code = (err as NodeJS.ErrnoException)?.code;
    if (code === 'ENOENT') return {};
    throw err;
  }
}

export const serverFileGutoRepository: GutoRepository = {
  async load(userId: string): Promise<GutoState | null> {
    const key = sanitizeUserId(userId);
    const map = await readStoreMap();
    const raw = map[key];
    return validateGutoStateSnapshot(raw);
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

    return withStoreLock(async () => {
      await fs.mkdir(DATA_DIR, { recursive: true });
      const map = await readStoreMap();
      const existing = validateGutoStateSnapshot(map[key]);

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

      map[key] = persisted;
      const tempPath = `${STORE_FILE}.${Date.now()}.${Math.random().toString(36).slice(2, 6)}.tmp`;
      await fs.writeFile(tempPath, JSON.stringify(map, null, 2), 'utf8');
      await fs.rename(tempPath, STORE_FILE);
      return persisted;
    });
  },

  async listAllUserIds(): Promise<string[]> {
    const map = await readStoreMap();
    return Object.keys(map);
  },
};
