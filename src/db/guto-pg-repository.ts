import { and, asc, eq, isNull } from 'drizzle-orm';
import { db, isCloudSqlConfigured } from './index.ts';
import {
  authUsers,
  cognitiveEpisodes,
  cognitiveLearnings,
  cognitiveRelations,
  duplas,
  studioDirectorySnapshots,
  users,
} from './schema.ts';
import { validateGutoStateSnapshot } from '../../lib/guto-engine';
import {
  canonicalizeEntity,
  scoreBm25Documents,
  type Bm25Document,
} from '../../lib/guto-cognitive-engines';
import {
  listSqliteUserIds,
  loadDuoFromSqlite,
  type SqliteFtsMatch,
} from '../../lib/guto-sqlite';
import type {
  CognitiveEpisode,
  CognitiveLearning,
  CognitiveTemporalEdge,
  GutoState,
  StudioDirectoryState,
} from '../../lib/guto-types';

export { isCloudSqlConfigured };

export interface PostgresAuthUserRow {
  id: string;
  email: string;
  name: string;
  role: string;
  orgId: string | null;
  linkedUserId: string;
  passwordSalt: string;
  passwordHash: string;
  createdAt: string;
}

export interface SqliteToPostgresMigrationReport {
  postgresConfigured: boolean;
  sqlitePreserved: boolean;
  migratedUserIds: string[];
  skippedUserIds: string[];
  failedUserIds: Array<{ userId: string; error: string }>;
}

/**
 * Upserts a Firebase Auth user safely under concurrent requests (Drizzle onConflictDoUpdate).
 */
export async function getOrCreateFirebaseUser(params: {
  uid: string;
  email: string;
  displayName?: string | null;
  role?: string;
  orgId?: string | null;
  linkedUserId?: string | null;
}) {
  try {
    const now = new Date();
    const result = await db
      .insert(users)
      .values({
        uid: params.uid,
        email: params.email.trim().toLowerCase(),
        displayName: params.displayName ?? null,
        role: params.role ?? 'individual',
        orgId: params.orgId ?? null,
        linkedUserId: params.linkedUserId ?? params.uid,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: users.uid,
        set: {
          email: params.email.trim().toLowerCase(),
          ...(params.displayName !== undefined ? { displayName: params.displayName } : {}),
          updatedAt: now,
        },
      })
      .returning();

    return result[0];
  } catch (error) {
    console.error('Cloud SQL user upsert failed:', error);
    throw new Error('Falha ao sincronizar usuário no banco de dados.', { cause: error });
  }
}

/**
 * Loads a single isolated Duo and its normalized cognitive subcollections from Cloud SQL PostgreSQL.
 */
export async function loadDuoFromPostgres(userId: string): Promise<GutoState | null> {
  try {
    const rows = await db
      .select()
      .from(duplas)
      .where(eq(duplas.userId, userId))
      .limit(1);

    const row = rows[0];
    if (!row) return null;

    const [epRows, learnRows, relRows] = await Promise.all([
      db
        .select({ payloadJson: cognitiveEpisodes.payloadJson })
        .from(cognitiveEpisodes)
        .where(eq(cognitiveEpisodes.userId, userId))
        .orderBy(asc(cognitiveEpisodes.date), asc(cognitiveEpisodes.recordedAt)),
      db
        .select({ payloadJson: cognitiveLearnings.payloadJson })
        .from(cognitiveLearnings)
        .where(eq(cognitiveLearnings.userId, userId)),
      db
        .select({ payloadJson: cognitiveRelations.payloadJson })
        .from(cognitiveRelations)
        .where(eq(cognitiveRelations.userId, userId))
        .orderBy(asc(cognitiveRelations.recordedAt)),
    ]);

    const core = row.coreJson as GutoState;
    const episodes = epRows.map((r) => r.payloadJson as CognitiveEpisode);
    const learnings = learnRows.map((r) => r.payloadJson as CognitiveLearning);
    const relations = relRows.map((r) => r.payloadJson as CognitiveTemporalEdge);

    const hydrated: GutoState =
      core.cognitiveMap || episodes.length > 0 || learnings.length > 0 || relations.length > 0
        ? {
            ...core,
            revision: row.revision,
            cognitiveMap: {
              episodes,
              learnings,
              relations,
              livingProfileSummary:
                row.livingProfileSummary ?? core.cognitiveMap?.livingProfileSummary,
              lastConsolidatedAt: core.cognitiveMap?.lastConsolidatedAt,
              lastRemSynthesisAt: core.cognitiveMap?.lastRemSynthesisAt,
              pendingConsolidationCount: core.cognitiveMap?.pendingConsolidationCount ?? 0,
            },
          }
        : { ...core, revision: row.revision };

    return validateGutoStateSnapshot(hydrated);
  } catch (error) {
    console.error('Cloud SQL loadDuoFromPostgres failed:', error);
    throw new Error('Falha ao carregar estado da Dupla no PostgreSQL.', { cause: error });
  }
}

/**
 * Atomic ACID PostgreSQL transaction with row-level `FOR UPDATE` lock + optimistic revision check.
 * Persists core Duo snapshot plus all normalized cognitive episodes, learnings, and relations.
 */
export async function saveDuoToPostgresTransactional(
  userId: string,
  state: GutoState,
  expectedRevision?: number,
): Promise<
  | { ok: true; state: GutoState }
  | { ok: false; conflict: true; serverState: GutoState }
> {
  try {
    const txOutcome = await db.transaction(async (tx) => {
      const existingRows = await tx
        .select({ revision: duplas.revision })
        .from(duplas)
        .where(eq(duplas.userId, userId))
        .for('update');

      const existing = existingRows[0];

      if (
        existing &&
        typeof expectedRevision === 'number' &&
        expectedRevision < existing.revision
      ) {
        return { conflict: true as const };
      }

      const nextRevision = existing
        ? Math.max(existing.revision + 1, state.revision)
        : Math.max(1, state.revision);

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

      const now = new Date();

      await tx
        .insert(duplas)
        .values({
          userId,
          revision: nextRevision,
          activeDate: persisted.activeDate,
          userName: persisted.settings.userName || 'Dupla',
          language: persisted.settings.language,
          xpTotal: persisted.xpTotal,
          tenantId: persisted.access?.tenantId ?? null,
          livingProfileSummary: persisted.cognitiveMap?.livingProfileSummary ?? null,
          coreJson: compactCore,
          updatedAt: now,
        })
        .onConflictDoUpdate({
          target: duplas.userId,
          set: {
            revision: nextRevision,
            activeDate: persisted.activeDate,
            userName: persisted.settings.userName || 'Dupla',
            language: persisted.settings.language,
            xpTotal: persisted.xpTotal,
            tenantId: persisted.access?.tenantId ?? null,
            livingProfileSummary: persisted.cognitiveMap?.livingProfileSummary ?? null,
            coreJson: compactCore,
            updatedAt: now,
          },
        });

      await tx.delete(cognitiveEpisodes).where(eq(cognitiveEpisodes.userId, userId));
      if (episodes.length > 0) {
        await tx.insert(cognitiveEpisodes).values(
          episodes.map((ep) => ({
            userId,
            id: ep.id,
            date: ep.date,
            recordedAt: ep.recordedAt,
            source: ep.source,
            domainHint: ep.domainHint,
            assimilationState: ep.assimilationState ?? (ep.consolidated ? 'LIVED' : 'OWED'),
            surprisalScore: ep.surprisalScore ?? 0.5,
            retracted: Boolean(ep.retracted),
            rawExcerpt: ep.rawExcerpt,
            payloadJson: ep,
          })),
        );
      }

      await tx.delete(cognitiveLearnings).where(eq(cognitiveLearnings.userId, userId));
      if (learnings.length > 0) {
        await tx.insert(cognitiveLearnings).values(
          learnings.map((l) => ({
            userId,
            id: l.id,
            domain: l.domain,
            status: l.status,
            confidence:
              l.status === 'consolidated'
                ? Math.min(0.98, 0.75 + l.supportingEpisodeIds.length * 0.05)
                : l.status === 'revised'
                  ? 0.8
                  : l.status === 'contested'
                    ? 0.45
                    : l.status === 'retracted'
                      ? 0.1
                      : 0.6,
            needsRevalidation: Boolean(l.needsRevalidation),
            statement: l.statement,
            contextCondition: l.contextCondition ?? null,
            validFrom: l.validFrom,
            validUntil: l.validUntil ?? null,
            updatedAt: l.updatedAt,
            payloadJson: l,
          })),
        );
      }

      await tx.delete(cognitiveRelations).where(eq(cognitiveRelations.userId, userId));
      if (relations.length > 0) {
        await tx.insert(cognitiveRelations).values(
          relations.map((rel) => ({
            userId,
            id: rel.id,
            subject: rel.subject,
            subjectCanonical: canonicalizeEntity(rel.subject),
            relation: rel.relation,
            object: rel.object,
            objectCanonical: canonicalizeEntity(rel.object),
            validFrom: rel.validFrom,
            validUntil: rel.validUntil ?? null,
            recordedAt: rel.recordedAt,
            payloadJson: rel,
          })),
        );
      }

      return { conflict: false as const, persisted };
    });

    if (txOutcome.conflict) {
      const serverState = await loadDuoFromPostgres(userId);
      if (serverState) {
        return { ok: false, conflict: true, serverState };
      }
      throw new Error(`Conflito de revisão para ${userId}.`);
    }

    return { ok: true, state: txOutcome.persisted };
  } catch (error) {
    console.error('Cloud SQL saveDuoToPostgresTransactional failed:', error);
    throw new Error('Falha ao salvar estado da Dupla no PostgreSQL.', { cause: error });
  }
}

export async function listPostgresUserIds(): Promise<string[]> {
  try {
    const rows = await db
      .select({ userId: duplas.userId })
      .from(duplas)
      .orderBy(asc(duplas.userId));
    return rows.map((r) => r.userId);
  } catch (error) {
    console.error('Cloud SQL listPostgresUserIds failed:', error);
    throw new Error('Falha ao listar Duplas no PostgreSQL.', { cause: error });
  }
}

/**
 * User-scoped lexical BM25 retrieval over Cloud SQL PostgreSQL normalized cognitive tables
 * for the GBrain RRF hybrid retrieval leg (zero cross-Duo leakage).
 */
export async function searchCognitivePostgresLexical(params: {
  userId: string;
  query: string;
  limit?: number;
  domains?: readonly string[];
}): Promise<SqliteFtsMatch[]> {
  try {
    const [learnRows, relRows] = await Promise.all([
      db
        .select({
          id: cognitiveLearnings.id,
          domain: cognitiveLearnings.domain,
          status: cognitiveLearnings.status,
          statement: cognitiveLearnings.statement,
          contextCondition: cognitiveLearnings.contextCondition,
        })
        .from(cognitiveLearnings)
        .where(eq(cognitiveLearnings.userId, params.userId)),
      db
        .select({
          id: cognitiveRelations.id,
          subject: cognitiveRelations.subject,
          relation: cognitiveRelations.relation,
          object: cognitiveRelations.object,
        })
        .from(cognitiveRelations)
        .where(
          and(
            eq(cognitiveRelations.userId, params.userId),
            isNull(cognitiveRelations.validUntil),
          ),
        ),
    ]);

    const domainFilter =
      params.domains && params.domains.length > 0 ? new Set(params.domains) : null;

    const docs: Array<Bm25Document & { kind: 'learning' | 'relation'; domainLabel: string }> = [];

    for (const l of learnRows) {
      if (l.status === 'retracted') continue;
      if (domainFilter && !domainFilter.has(l.domain)) continue;
      docs.push({
        id: `learning::${l.id}`,
        text: `${l.statement} ${l.contextCondition ?? ''}`,
        kind: 'learning',
        domainLabel: l.domain,
      });
    }

    for (const r of relRows) {
      docs.push({
        id: `relation::${r.id}`,
        text: `${r.subject} ${r.relation} ${r.object}`,
        kind: 'relation',
        domainLabel: 'graph',
      });
    }

    const docMeta = new Map(docs.map((d) => [d.id, d]));
    const maxRows = Math.max(1, Math.min(50, params.limit ?? 20));
    const scored = scoreBm25Documents(params.query, docs).slice(0, maxRows);

    return scored.map((hit) => {
      const meta = docMeta.get(hit.id)!;
      const itemId = hit.id.slice(meta.kind.length + 2);
      return {
        itemId,
        kind: meta.kind,
        domain: meta.domainLabel,
        bm25Score: -hit.score,
        normalizedScore: hit.score / (1 + hit.score),
      };
    });
  } catch (error) {
    console.error('Cloud SQL searchCognitivePostgresLexical failed:', error);
    return [];
  }
}

/**
 * Durable Studio directory persistence in Cloud SQL PostgreSQL.
 */
export async function loadStudioDirectoryFromPostgres(): Promise<StudioDirectoryState | null> {
  try {
    const rows = await db
      .select({ payloadJson: studioDirectorySnapshots.payloadJson })
      .from(studioDirectorySnapshots)
      .where(eq(studioDirectorySnapshots.id, 'primary'))
      .limit(1);
    const row = rows[0];
    if (!row) return null;
    return row.payloadJson as StudioDirectoryState;
  } catch (error) {
    console.error('Cloud SQL loadStudioDirectoryFromPostgres failed:', error);
    throw new Error('Falha ao carregar diretório do Estúdio no PostgreSQL.', { cause: error });
  }
}

export async function saveStudioDirectoryToPostgres(
  directory: StudioDirectoryState,
): Promise<void> {
  try {
    const now = new Date();
    await db
      .insert(studioDirectorySnapshots)
      .values({
        id: 'primary',
        payloadJson: directory,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: studioDirectorySnapshots.id,
        set: {
          payloadJson: directory,
          updatedAt: now,
        },
      });
  } catch (error) {
    console.error('Cloud SQL saveStudioDirectoryToPostgres failed:', error);
    throw new Error('Falha ao salvar diretório do Estúdio no PostgreSQL.', { cause: error });
  }
}

/**
 * Durable local auth accounts persistence in Cloud SQL PostgreSQL.
 */
export async function loadAuthUsersFromPostgres(): Promise<PostgresAuthUserRow[]> {
  try {
    const rows = await db
      .select()
      .from(authUsers)
      .orderBy(asc(authUsers.createdAt));
    return rows.map((r) => ({
      id: r.id,
      email: r.email,
      name: r.name,
      role: r.role,
      orgId: r.orgId,
      linkedUserId: r.linkedUserId,
      passwordSalt: r.passwordSalt,
      passwordHash: r.passwordHash,
      createdAt: r.createdAt,
    }));
  } catch (error) {
    console.error('Cloud SQL loadAuthUsersFromPostgres failed:', error);
    throw new Error('Falha ao carregar contas de acesso no PostgreSQL.', { cause: error });
  }
}

export async function saveAuthUsersToPostgres(records: PostgresAuthUserRow[]): Promise<void> {
  try {
    await db.transaction(async (tx) => {
      await tx.delete(authUsers);
      if (records.length > 0) {
        await tx.insert(authUsers).values(
          records.map((r) => ({
            id: r.id,
            email: r.email,
            name: r.name,
            role: r.role,
            orgId: r.orgId,
            linkedUserId: r.linkedUserId,
            passwordSalt: r.passwordSalt,
            passwordHash: r.passwordHash,
            createdAt: r.createdAt,
          })),
        );
      }
    });
  } catch (error) {
    console.error('Cloud SQL saveAuthUsersToPostgres failed:', error);
    throw new Error('Falha ao salvar contas de acesso no PostgreSQL.', { cause: error });
  }
}

/**
 * Verifiable, non-destructive migration from local SQLite WAL (`.guto-data/guto.sqlite`)
 * into Cloud SQL PostgreSQL. Never deletes or mutates the SQLite file.
 */
export async function migrateSqliteToPostgresNonDestructive(
  sqliteDbPath?: string,
): Promise<SqliteToPostgresMigrationReport> {
  if (!isCloudSqlConfigured()) {
    return {
      postgresConfigured: false,
      sqlitePreserved: true,
      migratedUserIds: [],
      skippedUserIds: [],
      failedUserIds: [],
    };
  }

  const sqliteIds = await listSqliteUserIds(sqliteDbPath).catch(() => [] as string[]);
  const migratedUserIds: string[] = [];
  const skippedUserIds: string[] = [];
  const failedUserIds: Array<{ userId: string; error: string }> = [];

  for (const userId of sqliteIds) {
    try {
      const sqliteState = await loadDuoFromSqlite(userId, sqliteDbPath);
      if (!sqliteState) {
        skippedUserIds.push(userId);
        continue;
      }

      const pgExisting = await loadDuoFromPostgres(userId);
      if (pgExisting && pgExisting.revision >= sqliteState.revision) {
        skippedUserIds.push(userId);
        continue;
      }

      const saved = await saveDuoToPostgresTransactional(userId, sqliteState);
      if (saved.ok) {
        migratedUserIds.push(userId);
      } else {
        skippedUserIds.push(userId);
      }
    } catch (err) {
      failedUserIds.push({
        userId,
        error: err instanceof Error ? err.message : 'Erro desconhecido na migração.',
      });
    }
  }

  return {
    postgresConfigured: true,
    sqlitePreserved: true,
    migratedUserIds,
    skippedUserIds,
    failedUserIds,
  };
}
