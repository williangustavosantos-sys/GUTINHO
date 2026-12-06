import { and, asc, cosineDistance, eq, inArray, isNotNull, isNull, ne, sql } from 'drizzle-orm';
import { db, isCloudSqlConfigured } from './index.ts';
import {
  authUsers,
  cognitiveEpisodes,
  cognitiveLearnings,
  cognitiveRelations,
  commandIdempotencyKeys,
  duplas,
  schedulerLocks,
  studioDirectorySnapshots,
  users,
} from './schema.ts';
import { validateGutoStateSnapshot } from '../../lib/guto-engine';
import { canonicalizeEntity } from '../../lib/guto-cognitive-engines';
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

export interface IncrementalSyncStats {
  episodesUpserted: number;
  episodesDeleted: number;
  episodesUnchanged: number;
  learningsUpserted: number;
  learningsDeleted: number;
  learningsUnchanged: number;
  relationsUpserted: number;
  relationsDeleted: number;
  relationsUnchanged: number;
}

export interface PostgresHybridRetrievalResult {
  ftsMatches: SqliteFtsMatch[];
  semanticLearningScores: Map<string, number>;
  semanticRelationScores: Map<string, number>;
  missingLearningEmbeddingIds: string[];
  missingRelationEmbeddingIds: string[];
  retrievalBackend: 'postgres_pgvector_fts' | 'postgres_fts_trgm';
}

export interface SchedulerLeaseAcquireResult {
  acquired: boolean;
  lockName: string;
  ownerId: string;
  heldBy?: string;
  expiresAt?: string;
}

export interface PostgresDuoIntegrityReport {
  userId: string;
  exists: boolean;
  revision: number | null;
  episodesCount: number;
  learningsCount: number;
  learningsWithEmbeddingCount: number;
  relationsCount: number;
  relationsWithEmbeddingCount: number;
  orphanSupportingEpisodeRefs: Array<{ learningId: string; missingEpisodeId: string }>;
  evidenceIntegrityOk: boolean;
}

/**
 * Pure deterministic incremental diff calculator for child collections.
 * Avoids destructive full-table DELETE + INSERT by computing exact changed/new rows vs removed IDs.
 */
export function computeIncrementalDiff<T extends { id: string }>(
  existingSerializedById: Map<string, string>,
  incoming: readonly T[],
): {
  toUpsert: T[];
  toDeleteIds: string[];
  unchangedCount: number;
} {
  const incomingIds = new Set<string>();
  const toUpsert: T[] = [];
  let unchangedCount = 0;

  for (const item of incoming) {
    incomingIds.add(item.id);
    const nextSerialized = JSON.stringify(item);
    const prevSerialized = existingSerializedById.get(item.id);
    if (prevSerialized === nextSerialized) {
      unchangedCount += 1;
    } else {
      toUpsert.push(item);
    }
  }

  const toDeleteIds: string[] = [];
  for (const existingId of existingSerializedById.keys()) {
    if (!incomingIds.has(existingId)) {
      toDeleteIds.push(existingId);
    }
  }

  return { toUpsert, toDeleteIds, unchangedCount };
}

function computeLearningConfidence(l: CognitiveLearning): number {
  if (l.status === 'consolidated') {
    return Math.min(0.98, 0.75 + l.supportingEpisodeIds.length * 0.05);
  }
  if (l.status === 'revised') return 0.8;
  if (l.status === 'contested') return 0.45;
  if (l.status === 'retracted') return 0.1;
  return 0.6;
}

function buildLearningTextFingerprint(l: {
  domain: string;
  statement: string;
  contextCondition?: string | null;
}): string {
  return `${l.domain}::${l.statement}::${l.contextCondition ?? ''}`;
}

function buildRelationTextFingerprint(r: {
  subject: string;
  relation: string;
  object: string;
}): string {
  return `${r.subject}::${r.relation}::${r.object}`;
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
 * INCREMENTAL persistence: computes exact diffs on episodes, learnings, and relations —
 * upserting ONLY new/changed rows, deleting ONLY genuinely removed IDs, and preserving
 * existing pgvector embeddings whenever a learning/relation's text did not change.
 */
export interface IdempotencyStoredResult {
  ok: boolean;
  xpAwarded: number;
  message?: string;
  error?: string;
  operationalDate?: string;
  committedRevision?: number;
}

export interface IdempotencyLedgerRecord {
  userId: string;
  idempotencyKey: string;
  actorId: string;
  commandType: string;
  requestHash: string;
  result: IdempotencyStoredResult | null;
  createdAt: string;
}

export interface IdempotencyWriteInput {
  key: string;
  actorId?: string;
  commandType?: string;
  requestHash?: string;
  result?: IdempotencyStoredResult;
}

export async function getCommandIdempotencyRecordInPostgres(
  userId: string,
  idempotencyKey: string,
): Promise<IdempotencyLedgerRecord | null> {
  const cleanKey = idempotencyKey.trim().slice(0, 120);
  if (!cleanKey) return null;
  try {
    const rows = await db
      .select({
        userId: commandIdempotencyKeys.userId,
        idempotencyKey: commandIdempotencyKeys.idempotencyKey,
        actorId: commandIdempotencyKeys.actorId,
        commandType: commandIdempotencyKeys.commandType,
        requestHash: commandIdempotencyKeys.requestHash,
        resultJson: commandIdempotencyKeys.resultJson,
        createdAt: commandIdempotencyKeys.createdAt,
      })
      .from(commandIdempotencyKeys)
      .where(
        and(
          eq(commandIdempotencyKeys.userId, userId),
          eq(commandIdempotencyKeys.idempotencyKey, cleanKey),
        ),
      )
      .limit(1);
    const row = rows[0];
    if (!row) return null;
    return {
      userId: row.userId,
      idempotencyKey: row.idempotencyKey,
      actorId: row.actorId ?? '',
      commandType: row.commandType,
      requestHash: row.requestHash ?? '',
      result: (row.resultJson as IdempotencyStoredResult | null) ?? null,
      createdAt:
        row.createdAt instanceof Date ? row.createdAt.toISOString() : String(row.createdAt),
    };
  } catch (error) {
    console.error('Cloud SQL getCommandIdempotencyRecordInPostgres failed:', error);
    throw new Error('Falha ao consultar registro de idempotência no PostgreSQL.', { cause: error });
  }
}

export async function hasCommandIdempotencyKeyInPostgres(
  userId: string,
  idempotencyKey: string,
): Promise<boolean> {
  const rec = await getCommandIdempotencyRecordInPostgres(userId, idempotencyKey);
  return rec !== null;
}

export async function saveDuoToPostgresTransactional(
  userId: string,
  state: GutoState,
  expectedRevision?: number,
  idempotencyRecord?: IdempotencyWriteInput,
): Promise<
  | {
      ok: true;
      state: GutoState;
      syncStats?: IncrementalSyncStats;
      idempotentReplay?: boolean;
      originalResult?: IdempotencyStoredResult | null;
    }
  | { ok: false; conflict: true; serverState: GutoState }
  | {
      ok: false;
      idempotencyConflict: true;
      existingCommandType: string;
      serverState: GutoState;
    }
> {
  try {
    const cleanIdemKey = idempotencyRecord?.key?.trim().slice(0, 120) || undefined;
    const incomingActor = idempotencyRecord?.actorId?.trim() ?? '';
    const incomingType = idempotencyRecord?.commandType?.trim() || 'command';
    const incomingHash = idempotencyRecord?.requestHash?.trim() ?? '';

    const txOutcome = await db.transaction(async (tx) => {
      const existingRows = await tx
        .select({ revision: duplas.revision })
        .from(duplas)
        .where(eq(duplas.userId, userId))
        .for('update');

      const existing = existingRows[0];

      // 1) Transactional idempotency barrier INSIDE the FOR UPDATE lock:
      //    Prevents simultaneous duplicate execution and catches same-key parameter/actor reuse.
      if (cleanIdemKey) {
        const existingIdemRows = await tx
          .select({
            actorId: commandIdempotencyKeys.actorId,
            commandType: commandIdempotencyKeys.commandType,
            requestHash: commandIdempotencyKeys.requestHash,
            resultJson: commandIdempotencyKeys.resultJson,
          })
          .from(commandIdempotencyKeys)
          .where(
            and(
              eq(commandIdempotencyKeys.userId, userId),
              eq(commandIdempotencyKeys.idempotencyKey, cleanIdemKey),
            ),
          )
          .limit(1);

        const existingIdem = existingIdemRows[0];
        if (existingIdem) {
          const actorMatches =
            existingIdem.actorId === '' || existingIdem.actorId === incomingActor;
          const typeMatches = existingIdem.commandType === incomingType;
          const hashMatches =
            existingIdem.requestHash === '' || existingIdem.requestHash === incomingHash;

          if (!actorMatches || !typeMatches || !hashMatches) {
            return {
              kind: 'idempotency_conflict' as const,
              existingCommandType: existingIdem.commandType,
            };
          }
          return {
            kind: 'idempotent_replay' as const,
            originalResult: (existingIdem.resultJson as IdempotencyStoredResult | null) ?? null,
          };
        }
      }

      if (
        expectedRevision !== undefined &&
        (typeof expectedRevision !== 'number' ||
          !Number.isSafeInteger(expectedRevision) ||
          expectedRevision < 1)
      ) {
        throw new Error(
          `Revisão esperada (expectedRevision) inválida: "${String(expectedRevision)}".`,
        );
      }

      if (
        existing &&
        typeof expectedRevision === 'number' &&
        expectedRevision !== existing.revision
      ) {
        return { kind: 'revision_conflict' as const };
      }

      const nextRevision = existing ? existing.revision + 1 : 1;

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

      // Read current child rows sequentially inside the transaction client to compute exact incremental diffs
      const existingEpRows = await tx
        .select({ id: cognitiveEpisodes.id, payloadJson: cognitiveEpisodes.payloadJson })
        .from(cognitiveEpisodes)
        .where(eq(cognitiveEpisodes.userId, userId));
      const existingLearnRows = await tx
        .select({
          id: cognitiveLearnings.id,
          domain: cognitiveLearnings.domain,
          statement: cognitiveLearnings.statement,
          contextCondition: cognitiveLearnings.contextCondition,
          payloadJson: cognitiveLearnings.payloadJson,
        })
        .from(cognitiveLearnings)
        .where(eq(cognitiveLearnings.userId, userId));
      const existingRelRows = await tx
        .select({
          id: cognitiveRelations.id,
          subject: cognitiveRelations.subject,
          relation: cognitiveRelations.relation,
          object: cognitiveRelations.object,
          payloadJson: cognitiveRelations.payloadJson,
        })
        .from(cognitiveRelations)
        .where(eq(cognitiveRelations.userId, userId));

      // 1) Incremental episodes sync (preserve immutable unchanged episodes; upsert only new/transitioned)
      const existingEpMap = new Map<string, string>(
        existingEpRows.map((r) => [r.id, JSON.stringify(r.payloadJson)]),
      );
      const epDiff = computeIncrementalDiff(existingEpMap, episodes);

      for (const ep of epDiff.toUpsert) {
        const assimilationState = ep.assimilationState ?? (ep.consolidated ? 'LIVED' : 'OWED');
        await tx
          .insert(cognitiveEpisodes)
          .values({
            userId,
            id: ep.id,
            date: ep.date,
            recordedAt: ep.recordedAt,
            source: ep.source,
            domainHint: ep.domainHint,
            assimilationState,
            surprisalScore: ep.surprisalScore ?? 0.5,
            retracted: Boolean(ep.retracted),
            rawExcerpt: ep.rawExcerpt,
            payloadJson: ep,
          })
          .onConflictDoUpdate({
            target: [cognitiveEpisodes.userId, cognitiveEpisodes.id],
            set: {
              date: ep.date,
              recordedAt: ep.recordedAt,
              source: ep.source,
              domainHint: ep.domainHint,
              assimilationState,
              surprisalScore: ep.surprisalScore ?? 0.5,
              retracted: Boolean(ep.retracted),
              rawExcerpt: ep.rawExcerpt,
              payloadJson: ep,
            },
          });
      }
      if (epDiff.toDeleteIds.length > 0) {
        await tx
          .delete(cognitiveEpisodes)
          .where(
            and(
              eq(cognitiveEpisodes.userId, userId),
              inArray(cognitiveEpisodes.id, epDiff.toDeleteIds),
            ),
          );
      }

      // 2) Incremental learnings sync (preserves existing pgvector embedding when statement/context unchanged)
      const existingLearnMap = new Map<string, string>(
        existingLearnRows.map((r) => [r.id, JSON.stringify(r.payloadJson)]),
      );
      const existingLearnFingerprints = new Map<string, string>(
        existingLearnRows.map((r) => [r.id, buildLearningTextFingerprint(r)]),
      );
      const learnDiff = computeIncrementalDiff(existingLearnMap, learnings);

      for (const l of learnDiff.toUpsert) {
        const confidence = computeLearningConfidence(l);
        const prevFp = existingLearnFingerprints.get(l.id);
        const nextFp = buildLearningTextFingerprint(l);
        const textChanged = prevFp !== undefined && prevFp !== nextFp;

        await tx
          .insert(cognitiveLearnings)
          .values({
            userId,
            id: l.id,
            domain: l.domain,
            status: l.status,
            confidence,
            needsRevalidation: Boolean(l.needsRevalidation),
            statement: l.statement,
            contextCondition: l.contextCondition ?? null,
            validFrom: l.validFrom,
            validUntil: l.validUntil ?? null,
            updatedAt: l.updatedAt,
            payloadJson: l,
          })
          .onConflictDoUpdate({
            target: [cognitiveLearnings.userId, cognitiveLearnings.id],
            set: {
              domain: l.domain,
              status: l.status,
              confidence,
              needsRevalidation: Boolean(l.needsRevalidation),
              statement: l.statement,
              contextCondition: l.contextCondition ?? null,
              validFrom: l.validFrom,
              validUntil: l.validUntil ?? null,
              updatedAt: l.updatedAt,
              payloadJson: l,
              ...(textChanged ? { embedding: null } : {}),
            },
          });
      }
      if (learnDiff.toDeleteIds.length > 0) {
        await tx
          .delete(cognitiveLearnings)
          .where(
            and(
              eq(cognitiveLearnings.userId, userId),
              inArray(cognitiveLearnings.id, learnDiff.toDeleteIds),
            ),
          );
      }

      // 3) Incremental relations sync (preserves existing pgvector embedding when triple text unchanged)
      const existingRelMap = new Map<string, string>(
        existingRelRows.map((r) => [r.id, JSON.stringify(r.payloadJson)]),
      );
      const existingRelFingerprints = new Map<string, string>(
        existingRelRows.map((r) => [r.id, buildRelationTextFingerprint(r)]),
      );
      const relDiff = computeIncrementalDiff(existingRelMap, relations);

      for (const rel of relDiff.toUpsert) {
        const prevFp = existingRelFingerprints.get(rel.id);
        const nextFp = buildRelationTextFingerprint(rel);
        const textChanged = prevFp !== undefined && prevFp !== nextFp;

        await tx
          .insert(cognitiveRelations)
          .values({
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
          })
          .onConflictDoUpdate({
            target: [cognitiveRelations.userId, cognitiveRelations.id],
            set: {
              subject: rel.subject,
              subjectCanonical: canonicalizeEntity(rel.subject),
              relation: rel.relation,
              object: rel.object,
              objectCanonical: canonicalizeEntity(rel.object),
              validFrom: rel.validFrom,
              validUntil: rel.validUntil ?? null,
              recordedAt: rel.recordedAt,
              payloadJson: rel,
              ...(textChanged ? { embedding: null } : {}),
            },
          });
      }
      if (relDiff.toDeleteIds.length > 0) {
        await tx
          .delete(cognitiveRelations)
          .where(
            and(
              eq(cognitiveRelations.userId, userId),
              inArray(cognitiveRelations.id, relDiff.toDeleteIds),
            ),
          );
      }

      if (cleanIdemKey) {
        const storedResult: IdempotencyStoredResult | null = idempotencyRecord?.result
          ? { ...idempotencyRecord.result, committedRevision: persisted.revision }
          : null;
        await tx
          .insert(commandIdempotencyKeys)
          .values({
            userId,
            idempotencyKey: cleanIdemKey,
            actorId: incomingActor,
            commandType: incomingType,
            requestHash: incomingHash,
            resultJson: storedResult,
            createdAt: now,
          });
      }

      const syncStats: IncrementalSyncStats = {
        episodesUpserted: epDiff.toUpsert.length,
        episodesDeleted: epDiff.toDeleteIds.length,
        episodesUnchanged: epDiff.unchangedCount,
        learningsUpserted: learnDiff.toUpsert.length,
        learningsDeleted: learnDiff.toDeleteIds.length,
        learningsUnchanged: learnDiff.unchangedCount,
        relationsUpserted: relDiff.toUpsert.length,
        relationsDeleted: relDiff.toDeleteIds.length,
        relationsUnchanged: relDiff.unchangedCount,
      };

      return { kind: 'committed' as const, persisted, syncStats };
    });

    if (txOutcome.kind === 'revision_conflict') {
      const serverState = await loadDuoFromPostgres(userId);
      if (serverState) {
        return { ok: false, conflict: true, serverState };
      }
      throw new Error(`Conflito de revisão para ${userId}.`);
    }

    if (txOutcome.kind === 'idempotency_conflict') {
      const serverState = await loadDuoFromPostgres(userId);
      if (serverState) {
        return {
          ok: false,
          idempotencyConflict: true,
          existingCommandType: txOutcome.existingCommandType,
          serverState,
        };
      }
      throw new Error(`Conflito de chave de idempotência para ${userId}.`);
    }

    if (txOutcome.kind === 'idempotent_replay') {
      const serverState = await loadDuoFromPostgres(userId);
      if (serverState) {
        return {
          ok: true,
          state: serverState,
          idempotentReplay: true,
          originalResult: txOutcome.originalResult,
        };
      }
      throw new Error(`Estado não encontrado durante replay idempotente de ${userId}.`);
    }

    return { ok: true, state: txOutcome.persisted, syncStats: txOutcome.syncStats };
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
 * Persists 768-dim Gemini embeddings incrementally into PostgreSQL pgvector columns
 * so future turns retrieve semantically directly inside PostgreSQL via HNSW cosine indexes.
 */
export async function persistCognitiveEmbeddingsInPostgres(params: {
  userId: string;
  learningEmbeddings?: ReadonlyMap<string, number[]>;
  relationEmbeddings?: ReadonlyMap<string, number[]>;
}): Promise<{ learningsUpdated: number; relationsUpdated: number }> {
  if (!isCloudSqlConfigured()) {
    return { learningsUpdated: 0, relationsUpdated: 0 };
  }
  let learningsUpdated = 0;
  let relationsUpdated = 0;

  try {
    await db.transaction(async (tx) => {
      if (params.learningEmbeddings && params.learningEmbeddings.size > 0) {
        for (const [id, vec] of params.learningEmbeddings.entries()) {
          if (!Array.isArray(vec) || vec.length !== 768) continue;
          await tx
            .update(cognitiveLearnings)
            .set({ embedding: vec })
            .where(and(eq(cognitiveLearnings.userId, params.userId), eq(cognitiveLearnings.id, id)));
          learningsUpdated += 1;
        }
      }

      if (params.relationEmbeddings && params.relationEmbeddings.size > 0) {
        for (const [id, vec] of params.relationEmbeddings.entries()) {
          if (!Array.isArray(vec) || vec.length !== 768) continue;
          await tx
            .update(cognitiveRelations)
            .set({ embedding: vec })
            .where(and(eq(cognitiveRelations.userId, params.userId), eq(cognitiveRelations.id, id)));
          relationsUpdated += 1;
        }
      }
    });
  } catch (error) {
    console.error('Cloud SQL persistCognitiveEmbeddingsInPostgres failed:', error);
  }

  return { learningsUpdated, relationsUpdated };
}

/**
 * Selective SQL-side hybrid retrieval directly inside Cloud SQL PostgreSQL:
 * - Lexical leg: PostgreSQL GIN FTS (`to_tsvector`/`plainto_tsquery` + `ts_rank_cd`) + `pg_trgm` `similarity`
 *   filtered by `user_id`, active status, and optional Khoj domains, with SQL `LIMIT`.
 * - Vector leg (when `queryEmbedding` provided): PostgreSQL `pgvector` HNSW cosine similarity
 *   (`1 - cosineDistance(embedding, queryEmbedding)`) directly in SQL with `LIMIT`.
 * Zero full-table scans into Node memory and strict per-Duo isolation (`user_id = $1`).
 */
export async function searchCognitivePostgresHybrid(params: {
  userId: string;
  query: string;
  queryEmbedding?: number[] | null;
  limit?: number;
  domains?: readonly string[];
}): Promise<PostgresHybridRetrievalResult> {
  const maxRows = Math.max(1, Math.min(40, params.limit ?? 20));
  const cleanQuery = params.query.trim().slice(0, 300);
  const ftsMatches: SqliteFtsMatch[] = [];
  const semanticLearningScores = new Map<string, number>();
  const semanticRelationScores = new Map<string, number>();
  const missingLearningEmbeddingIds: string[] = [];
  const missingRelationEmbeddingIds: string[] = [];

  if (!cleanQuery) {
    return {
      ftsMatches,
      semanticLearningScores,
      semanticRelationScores,
      missingLearningEmbeddingIds,
      missingRelationEmbeddingIds,
      retrievalBackend: 'postgres_fts_trgm',
    };
  }

  const domainFilter =
    params.domains && params.domains.length > 0 ? [...params.domains] : null;
  const hasValidQueryEmbedding =
    Array.isArray(params.queryEmbedding) && params.queryEmbedding.length === 768;

  try {
    // 1) Selective PostgreSQL FTS + pg_trgm lexical leg on learnings
    const learningTextExpr = sql`coalesce(${cognitiveLearnings.statement}, '') || ' ' || coalesce(${cognitiveLearnings.contextCondition}, '') || ' ' || coalesce(${cognitiveLearnings.domain}, '')`;
    const learningFtsScore = sql<number>`(
      ts_rank_cd(to_tsvector('simple', ${learningTextExpr}), plainto_tsquery('simple', ${cleanQuery})) * 2.0
      + greatest(similarity(${cognitiveLearnings.statement}, ${cleanQuery}), similarity(coalesce(${cognitiveLearnings.contextCondition}, ''), ${cleanQuery}))
    )`;

    const learningWhere = domainFilter
      ? and(
          eq(cognitiveLearnings.userId, params.userId),
          ne(cognitiveLearnings.status, 'retracted'),
          inArray(cognitiveLearnings.domain, domainFilter),
          sql`(
            to_tsvector('simple', ${learningTextExpr}) @@ plainto_tsquery('simple', ${cleanQuery})
            OR similarity(${cognitiveLearnings.statement}, ${cleanQuery}) >= 0.08
          )`,
        )
      : and(
          eq(cognitiveLearnings.userId, params.userId),
          ne(cognitiveLearnings.status, 'retracted'),
          sql`(
            to_tsvector('simple', ${learningTextExpr}) @@ plainto_tsquery('simple', ${cleanQuery})
            OR similarity(${cognitiveLearnings.statement}, ${cleanQuery}) >= 0.08
          )`,
        );

    // 2) Selective PostgreSQL FTS + pg_trgm lexical leg on active relations
    const relTextExpr = sql`coalesce(${cognitiveRelations.subject}, '') || ' ' || coalesce(${cognitiveRelations.relation}, '') || ' ' || coalesce(${cognitiveRelations.object}, '')`;
    const relFtsScore = sql<number>`(
      ts_rank_cd(to_tsvector('simple', ${relTextExpr}), plainto_tsquery('simple', ${cleanQuery})) * 2.0
      + similarity(${relTextExpr}, ${cleanQuery})
    )`;

    const relWhere = and(
      eq(cognitiveRelations.userId, params.userId),
      isNull(cognitiveRelations.validUntil),
      sql`(
        to_tsvector('simple', ${relTextExpr}) @@ plainto_tsquery('simple', ${cleanQuery})
        OR similarity(${relTextExpr}, ${cleanQuery}) >= 0.08
      )`,
    );

    const lexicalLearningPromise = db
      .select({
        id: cognitiveLearnings.id,
        domain: cognitiveLearnings.domain,
        score: learningFtsScore,
      })
      .from(cognitiveLearnings)
      .where(learningWhere)
      .orderBy(sql`${learningFtsScore} DESC`)
      .limit(maxRows);

    const lexicalRelationPromise = db
      .select({
        id: cognitiveRelations.id,
        score: relFtsScore,
      })
      .from(cognitiveRelations)
      .where(relWhere)
      .orderBy(sql`${relFtsScore} DESC`)
      .limit(maxRows);

    // 3) Selective PostgreSQL pgvector HNSW cosine leg (when queryEmbedding is available)
    // Never hard-filter pgvector by inferred domain hint so cross-domain paraphrases always match semantically;
    // Khoj domain scope continues to apply as an RRF boost in Node.
    const vectorLearningPromise = hasValidQueryEmbedding
      ? (() => {
          const distanceExpr = cosineDistance(
            cognitiveLearnings.embedding,
            params.queryEmbedding!,
          );
          const similarityExpr = sql<number>`1 - (${distanceExpr})`;
          const vecWhere = and(
            eq(cognitiveLearnings.userId, params.userId),
            ne(cognitiveLearnings.status, 'retracted'),
            isNotNull(cognitiveLearnings.embedding),
          );
          return db
            .select({
              id: cognitiveLearnings.id,
              similarity: similarityExpr,
            })
            .from(cognitiveLearnings)
            .where(vecWhere)
            .orderBy(asc(distanceExpr))
            .limit(maxRows);
        })()
      : Promise.resolve([] as Array<{ id: string; similarity: number }>);

    const vectorRelationPromise = hasValidQueryEmbedding
      ? (() => {
          const distanceExpr = cosineDistance(
            cognitiveRelations.embedding,
            params.queryEmbedding!,
          );
          const similarityExpr = sql<number>`1 - (${distanceExpr})`;
          return db
            .select({
              id: cognitiveRelations.id,
              similarity: similarityExpr,
            })
            .from(cognitiveRelations)
            .where(
              and(
                eq(cognitiveRelations.userId, params.userId),
                isNull(cognitiveRelations.validUntil),
                isNotNull(cognitiveRelations.embedding),
              ),
            )
            .orderBy(asc(distanceExpr))
            .limit(maxRows);
        })()
      : Promise.resolve([] as Array<{ id: string; similarity: number }>);

    // Identify any active learnings/relations missing a persisted pgvector embedding (bounded batch for backfill)
    const missingLearnPromise = hasValidQueryEmbedding
      ? db
          .select({ id: cognitiveLearnings.id })
          .from(cognitiveLearnings)
          .where(
            and(
              eq(cognitiveLearnings.userId, params.userId),
              ne(cognitiveLearnings.status, 'retracted'),
              isNull(cognitiveLearnings.embedding),
            ),
          )
          .limit(32)
      : Promise.resolve([] as Array<{ id: string }>);

    const missingRelPromise = hasValidQueryEmbedding
      ? db
          .select({ id: cognitiveRelations.id })
          .from(cognitiveRelations)
          .where(
            and(
              eq(cognitiveRelations.userId, params.userId),
              isNull(cognitiveRelations.validUntil),
              isNull(cognitiveRelations.embedding),
            ),
          )
          .limit(32)
      : Promise.resolve([] as Array<{ id: string }>);

    const [lexLearnRows, lexRelRows, vecLearnRows, vecRelRows, missingLearnRows, missingRelRows] =
      await Promise.all([
        lexicalLearningPromise,
        lexicalRelationPromise,
        vectorLearningPromise,
        vectorRelationPromise,
        missingLearnPromise,
        missingRelPromise,
      ]);

    for (const row of lexLearnRows) {
      const numeric = Number(row.score ?? 0);
      if (numeric <= 0) continue;
      ftsMatches.push({
        itemId: row.id,
        kind: 'learning',
        domain: row.domain,
        bm25Score: -numeric,
        normalizedScore: numeric / (1 + numeric),
      });
    }

    for (const row of lexRelRows) {
      const numeric = Number(row.score ?? 0);
      if (numeric <= 0) continue;
      ftsMatches.push({
        itemId: row.id,
        kind: 'relation',
        domain: 'graph',
        bm25Score: -numeric,
        normalizedScore: numeric / (1 + numeric),
      });
    }

    ftsMatches.sort((a, b) => b.normalizedScore - a.normalizedScore);

    for (const row of vecLearnRows) {
      const sim = Number(row.similarity ?? 0);
      if (Number.isFinite(sim)) {
        semanticLearningScores.set(row.id, sim);
      }
    }

    for (const row of vecRelRows) {
      const sim = Number(row.similarity ?? 0);
      if (Number.isFinite(sim)) {
        semanticRelationScores.set(row.id, sim);
      }
    }

    for (const row of missingLearnRows) missingLearningEmbeddingIds.push(row.id);
    for (const row of missingRelRows) missingRelationEmbeddingIds.push(row.id);

    const usedPgVector =
      hasValidQueryEmbedding && (semanticLearningScores.size > 0 || semanticRelationScores.size > 0);

    return {
      ftsMatches: ftsMatches.slice(0, maxRows),
      semanticLearningScores,
      semanticRelationScores,
      missingLearningEmbeddingIds,
      missingRelationEmbeddingIds,
      retrievalBackend: usedPgVector ? 'postgres_pgvector_fts' : 'postgres_fts_trgm',
    };
  } catch (error) {
    console.error('Cloud SQL searchCognitivePostgresHybrid failed:', error);
    return {
      ftsMatches: [],
      semanticLearningScores,
      semanticRelationScores,
      missingLearningEmbeddingIds,
      missingRelationEmbeddingIds,
      retrievalBackend: 'postgres_fts_trgm',
    };
  }
}

/**
 * Selective SQL-side lexical retrieval (FTS + pg_trgm) directly on Cloud SQL PostgreSQL.
 */
export async function searchCognitivePostgresLexical(params: {
  userId: string;
  query: string;
  limit?: number;
  domains?: readonly string[];
}): Promise<SqliteFtsMatch[]> {
  const res = await searchCognitivePostgresHybrid({
    userId: params.userId,
    query: params.query,
    limit: params.limit,
    domains: params.domains,
  });
  return res.ftsMatches;
}

/**
 * Atomic distributed PostgreSQL lease lock protecting /api/guto/proactive/sweep
 * against concurrent Cloud Scheduler / Cloud Run executions, with automatic TTL recovery.
 */
export async function acquireSchedulerLease(params: {
  lockName: string;
  ownerId: string;
  leaseTtlMs?: number;
  triggerSource?: string;
}): Promise<SchedulerLeaseAcquireResult> {
  const ttlMs = Math.max(15_000, Math.min(30 * 60_000, params.leaseTtlMs ?? 5 * 60_000));
  const now = new Date();
  const expiresAt = new Date(now.getTime() + ttlMs);

  const acquiredRows = await db
    .insert(schedulerLocks)
    .values({
      lockName: params.lockName,
      ownerId: params.ownerId,
      acquiredAt: now,
      expiresAt,
      lastStatus: 'running',
      lastTriggerSource: params.triggerSource ?? null,
    })
    .onConflictDoUpdate({
      target: schedulerLocks.lockName,
      set: {
        ownerId: params.ownerId,
        acquiredAt: now,
        expiresAt,
        lastStatus: 'running',
        lastTriggerSource: params.triggerSource ?? null,
      },
      where: sql`${schedulerLocks.expiresAt} <= ${now} OR ${schedulerLocks.ownerId} = ${params.ownerId}`,
    })
    .returning();

  if (acquiredRows.length > 0) {
    return {
      acquired: true,
      lockName: params.lockName,
      ownerId: params.ownerId,
      expiresAt: expiresAt.toISOString(),
    };
  }

  const current = await db
    .select()
    .from(schedulerLocks)
    .where(eq(schedulerLocks.lockName, params.lockName))
    .limit(1);

  return {
    acquired: false,
    lockName: params.lockName,
    ownerId: params.ownerId,
    heldBy: current[0]?.ownerId,
    expiresAt: current[0]?.expiresAt?.toISOString(),
  };
}

export async function releaseSchedulerLease(params: {
  lockName: string;
  ownerId: string;
  status: 'completed' | 'failed';
  triggerSource?: string;
}): Promise<void> {
  const now = new Date();
  await db
    .update(schedulerLocks)
    .set({
      expiresAt: now,
      lastCompletedAt: now,
      lastStatus: params.status,
      ...(params.triggerSource ? { lastTriggerSource: params.triggerSource } : {}),
    })
    .where(
      and(
        eq(schedulerLocks.lockName, params.lockName),
        eq(schedulerLocks.ownerId, params.ownerId),
      ),
    );
}

export async function getSchedulerLeaseStatus(lockName: string) {
  if (!isCloudSqlConfigured()) return null;
  try {
    const rows = await db
      .select()
      .from(schedulerLocks)
      .where(eq(schedulerLocks.lockName, lockName))
      .limit(1);
    const row = rows[0];
    if (!row) return null;
    const nowMs = Date.now();
    return {
      lockName: row.lockName,
      ownerId: row.ownerId,
      active: row.expiresAt.getTime() > nowMs,
      acquiredAt: row.acquiredAt.toISOString(),
      expiresAt: row.expiresAt.toISOString(),
      lastCompletedAt: row.lastCompletedAt?.toISOString() ?? null,
      lastStatus: row.lastStatus,
      lastTriggerSource: row.lastTriggerSource,
    };
  } catch {
    return null;
  }
}

/**
 * Real PostgreSQL integrity & evidence verification audit for a single Duo.
 */
export async function auditDuoPostgresIntegrity(
  userId: string,
): Promise<PostgresDuoIntegrityReport> {
  const duoRows = await db
    .select({ revision: duplas.revision })
    .from(duplas)
    .where(eq(duplas.userId, userId))
    .limit(1);

  if (duoRows.length === 0) {
    return {
      userId,
      exists: false,
      revision: null,
      episodesCount: 0,
      learningsCount: 0,
      learningsWithEmbeddingCount: 0,
      relationsCount: 0,
      relationsWithEmbeddingCount: 0,
      orphanSupportingEpisodeRefs: [],
      evidenceIntegrityOk: true,
    };
  }

  const [epRows, learnRows, relRows] = await Promise.all([
    db
      .select({ id: cognitiveEpisodes.id })
      .from(cognitiveEpisodes)
      .where(eq(cognitiveEpisodes.userId, userId)),
    db
      .select({
        id: cognitiveLearnings.id,
        payloadJson: cognitiveLearnings.payloadJson,
        hasEmbedding: sql<boolean>`${cognitiveLearnings.embedding} IS NOT NULL`,
      })
      .from(cognitiveLearnings)
      .where(eq(cognitiveLearnings.userId, userId)),
    db
      .select({
        id: cognitiveRelations.id,
        hasEmbedding: sql<boolean>`${cognitiveRelations.embedding} IS NOT NULL`,
      })
      .from(cognitiveRelations)
      .where(eq(cognitiveRelations.userId, userId)),
  ]);

  const episodeIdSet = new Set(epRows.map((e) => e.id));
  const orphanRefs: Array<{ learningId: string; missingEpisodeId: string }> = [];

  for (const row of learnRows) {
    const learning = row.payloadJson as CognitiveLearning;
    for (const epId of learning.supportingEpisodeIds ?? []) {
      if (!episodeIdSet.has(epId)) {
        orphanRefs.push({ learningId: row.id, missingEpisodeId: epId });
      }
    }
  }

  return {
    userId,
    exists: true,
    revision: duoRows[0].revision,
    episodesCount: epRows.length,
    learningsCount: learnRows.length,
    learningsWithEmbeddingCount: learnRows.filter((r) => Boolean(r.hasEmbedding)).length,
    relationsCount: relRows.length,
    relationsWithEmbeddingCount: relRows.filter((r) => Boolean(r.hasEmbedding)).length,
    orphanSupportingEpisodeRefs: orphanRefs,
    evidenceIntegrityOk: orphanRefs.length === 0,
  };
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
 * Durable local auth accounts persistence in Cloud SQL PostgreSQL (incremental transactional upsert).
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
      const existing = await tx.select().from(authUsers);
      const existingMap = new Map<string, string>(
        existing.map((r) => [
          r.id,
          JSON.stringify({
            id: r.id,
            email: r.email,
            name: r.name,
            role: r.role,
            orgId: r.orgId,
            linkedUserId: r.linkedUserId,
            passwordSalt: r.passwordSalt,
            passwordHash: r.passwordHash,
            createdAt: r.createdAt,
          }),
        ]),
      );

      const diff = computeIncrementalDiff(existingMap, records);

      if (diff.toDeleteIds.length > 0) {
        await tx.delete(authUsers).where(inArray(authUsers.id, diff.toDeleteIds));
      }

      for (const r of diff.toUpsert) {
        await tx
          .insert(authUsers)
          .values({
            id: r.id,
            email: r.email,
            name: r.name,
            role: r.role,
            orgId: r.orgId,
            linkedUserId: r.linkedUserId,
            passwordSalt: r.passwordSalt,
            passwordHash: r.passwordHash,
            createdAt: r.createdAt,
          })
          .onConflictDoUpdate({
            target: authUsers.id,
            set: {
              email: r.email,
              name: r.name,
              role: r.role,
              orgId: r.orgId,
              linkedUserId: r.linkedUserId,
              passwordSalt: r.passwordSalt,
              passwordHash: r.passwordHash,
              createdAt: r.createdAt,
            },
          });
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

/**
 * Deletes an isolated Duo (and cascades child cognitive rows) from PostgreSQL.
 * Used for clean automated test teardown and explicit account deletion.
 */
export async function deleteDuoFromPostgres(userId: string): Promise<void> {
  if (!isCloudSqlConfigured() || !userId) return;
  await db.delete(duplas).where(eq(duplas.userId, userId));
}

