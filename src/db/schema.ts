import { relations, sql } from 'drizzle-orm';
import {
  boolean,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  serial,
  text,
  timestamp,
  uuid,
  vector,
} from 'drizzle-orm/pg-core';

/**
 * Authenticated user identities linked to Firebase Auth UIDs.
 */
export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(),
  email: text('email').notNull(),
  displayName: text('display_name'),
  role: text('role').notNull().default('individual'),
  orgId: text('org_id'),
  linkedUserId: text('linked_user_id'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

/**
 * Authoritative Duo operational state (one isolated row per Duo `user_id`).
 * Rapidly growing cognitive subcollections live in normalized child tables below.
 */
export const duplas = pgTable(
  'duplas',
  {
    userId: text('user_id').primaryKey(),
    revision: integer('revision').notNull().default(1),
    activeDate: text('active_date').notNull(),
    userName: text('user_name').notNull(),
    language: text('language').notNull().default('pt-BR'),
    xpTotal: doublePrecision('xp_total').notNull().default(0),
    tenantId: text('tenant_id'),
    livingProfileSummary: text('living_profile_summary'),
    coreJson: jsonb('core_json').notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index('idx_duplas_tenant').on(table.tenantId)],
);

/**
 * Immutable cognitive episodes (NativeAgent 4-state assimilation: OWED -> MEANT -> LIVED / REFUSED).
 */
export const cognitiveEpisodes = pgTable(
  'cognitive_episodes',
  {
    userId: text('user_id')
      .notNull()
      .references(() => duplas.userId, { onDelete: 'cascade' }),
    id: text('id').notNull(),
    date: text('date').notNull(),
    recordedAt: text('recorded_at').notNull(),
    source: text('source').notNull(),
    domainHint: text('domain_hint').notNull(),
    assimilationState: text('assimilation_state').notNull(),
    surprisalScore: doublePrecision('surprisal_score').notNull().default(0.5),
    retracted: boolean('retracted').notNull().default(false),
    rawExcerpt: text('raw_excerpt').notNull(),
    payloadJson: jsonb('payload_json').notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.id] }),
    index('idx_pg_episodes_state').on(table.userId, table.assimilationState),
    index('idx_pg_episodes_date').on(table.userId, table.date),
    index('idx_pg_episodes_fts').using(
      'gin',
      sql`to_tsvector('simple', coalesce(${table.rawExcerpt}, ''))`,
    ),
  ],
);

/**
 * Evidence-backed cognitive learnings about the person (never mutating GUTO's fixed personality).
 * Stores 768-dim Gemini embeddings in pgvector with HNSW cosine index + FTS/trigram indexes.
 */
export const cognitiveLearnings = pgTable(
  'cognitive_learnings',
  {
    userId: text('user_id')
      .notNull()
      .references(() => duplas.userId, { onDelete: 'cascade' }),
    id: text('id').notNull(),
    domain: text('domain').notNull(),
    status: text('status').notNull(),
    confidence: doublePrecision('confidence').notNull().default(0.5),
    needsRevalidation: boolean('needs_revalidation').notNull().default(false),
    statement: text('statement').notNull(),
    contextCondition: text('context_condition'),
    validFrom: text('valid_from').notNull(),
    validUntil: text('valid_until'),
    updatedAt: text('updated_at').notNull(),
    embedding: vector('embedding', { dimensions: 768 }),
    payloadJson: jsonb('payload_json').notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.id] }),
    index('idx_pg_learnings_status').on(table.userId, table.status),
    index('idx_pg_learnings_domain').on(table.userId, table.domain, table.status),
    index('idx_pg_learnings_fts').using(
      'gin',
      sql`to_tsvector('simple', coalesce(${table.statement}, '') || ' ' || coalesce(${table.contextCondition}, '') || ' ' || coalesce(${table.domain}, ''))`,
    ),
    index('idx_pg_learnings_trgm').using('gin', table.statement.op('gin_trgm_ops')),
    index('idx_pg_learnings_embedding_hnsw').using(
      'hnsw',
      table.embedding.op('vector_cosine_ops'),
    ),
  ],
);

/**
 * Bi-temporal canonical knowledge graph edges (Graphiti pattern).
 * Stores 768-dim Gemini embeddings in pgvector with HNSW cosine index + FTS/trigram indexes.
 */
export const cognitiveRelations = pgTable(
  'cognitive_relations',
  {
    userId: text('user_id')
      .notNull()
      .references(() => duplas.userId, { onDelete: 'cascade' }),
    id: text('id').notNull(),
    subject: text('subject').notNull(),
    subjectCanonical: text('subject_canonical').notNull(),
    relation: text('relation').notNull(),
    object: text('object').notNull(),
    objectCanonical: text('object_canonical').notNull(),
    validFrom: text('valid_from').notNull(),
    validUntil: text('valid_until'),
    recordedAt: text('recorded_at').notNull(),
    embedding: vector('embedding', { dimensions: 768 }),
    payloadJson: jsonb('payload_json').notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.id] }),
    index('idx_pg_relations_subject').on(table.userId, table.subjectCanonical),
    index('idx_pg_relations_object').on(table.userId, table.objectCanonical),
    index('idx_pg_relations_active').on(table.userId, table.validUntil),
    index('idx_pg_relations_fts').using(
      'gin',
      sql`to_tsvector('simple', coalesce(${table.subject}, '') || ' ' || coalesce(${table.relation}, '') || ' ' || coalesce(${table.object}, ''))`,
    ),
    index('idx_pg_relations_embedding_hnsw').using(
      'hnsw',
      table.embedding.op('vector_cosine_ops'),
    ),
  ],
);

/**
 * Durable Studio directory (Admin -> Empresa -> Coach -> Aluno hierarchy).
 */
export const studioDirectorySnapshots = pgTable('studio_directory_snapshots', {
  id: text('id').primaryKey(),
  payloadJson: jsonb('payload_json').notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

/**
 * Durable local auth accounts (scrypt salted hashes for Studio staff & student invite login).
 */
export const authUsers = pgTable('auth_users', {
  id: text('id').primaryKey(),
  email: text('email').notNull().unique(),
  name: text('name').notNull(),
  role: text('role').notNull(),
  orgId: text('org_id'),
  linkedUserId: text('linked_user_id').notNull(),
  passwordSalt: text('password_salt').notNull(),
  passwordHash: text('password_hash').notNull(),
  createdAt: text('created_at').notNull(),
});

/**
 * Distributed lease lock table protecting /api/guto/proactive/sweep across Cloud Run instances
 * against concurrent or overlapping Cloud Scheduler invocations.
 */
export const schedulerLocks = pgTable('scheduler_locks', {
  lockName: text('lock_name').primaryKey(),
  ownerId: text('owner_id').notNull(),
  acquiredAt: timestamp('acquired_at', { withTimezone: true }).notNull(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  lastCompletedAt: timestamp('last_completed_at', { withTimezone: true }),
  lastStatus: text('last_status'),
  lastTriggerSource: text('last_trigger_source'),
});

/**
 * Durable, unbounded per-Duo command idempotency ledger (survives >300 commands and restarts).
 * Stores actorId, canonical requestHash, and original operation resultJson so concurrent
 * duplicate requests are deduplicated atomically, parameter/actor reuse conflicts fail with 409,
 * and replays return the original operation result distinct from current Duo state.
 */
export const commandIdempotencyKeys = pgTable(
  'command_idempotency_keys',
  {
    userId: text('user_id')
      .notNull()
      .references(() => duplas.userId, { onDelete: 'cascade' }),
    idempotencyKey: text('idempotency_key').notNull(),
    actorId: text('actor_id').notNull().default(''),
    commandType: text('command_type').notNull(),
    requestHash: text('request_hash').notNull().default(''),
    resultJson: jsonb('result_json'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.idempotencyKey] }),
    index('idx_pg_idem_user_created').on(table.userId, table.createdAt),
  ],
);

/**
 * Official Mem0 OSS PGVector relational memory table (`guto_mem0_memories`).
 */
export const gutoMem0Memories = pgTable(
  'guto_mem0_memories',
  {
    id: uuid('id').primaryKey(),
    vector: vector('vector', { dimensions: 768 }),
    payload: jsonb('payload'),
  },
  (table) => [
    index('guto_mem0_memories_hnsw_idx').using(
      'hnsw',
      table.vector.op('vector_cosine_ops'),
    ),
  ],
);

/**
 * Official Mem0 OSS PGVector entity-boost vector store table (`guto_mem0_memories_entities`).
 */
export const gutoMem0MemoryEntities = pgTable(
  'guto_mem0_memories_entities',
  {
    id: uuid('id').primaryKey(),
    vector: vector('vector', { dimensions: 768 }),
    payload: jsonb('payload'),
  },
  (table) => [
    index('guto_mem0_memories_entities_hnsw_idx').using(
      'hnsw',
      table.vector.op('vector_cosine_ops'),
    ),
  ],
);

/**
 * Official Mem0 OSS PGVector migrations metadata table (`memory_migrations`).
 */
export const memoryMigrations = pgTable('memory_migrations', {
  id: serial('id').primaryKey(),
  userId: text('user_id').notNull().unique(),
});

export const duplasRelations = relations(duplas, ({ many }) => ({
  episodes: many(cognitiveEpisodes),
  learnings: many(cognitiveLearnings),
  relations: many(cognitiveRelations),
  idempotencyKeys: many(commandIdempotencyKeys),
}));

export const commandIdempotencyKeysRelations = relations(commandIdempotencyKeys, ({ one }) => ({
  dupla: one(duplas, {
    fields: [commandIdempotencyKeys.userId],
    references: [duplas.userId],
  }),
}));

export const cognitiveEpisodesRelations = relations(cognitiveEpisodes, ({ one }) => ({
  dupla: one(duplas, {
    fields: [cognitiveEpisodes.userId],
    references: [duplas.userId],
  }),
}));

export const cognitiveLearningsRelations = relations(cognitiveLearnings, ({ one }) => ({
  dupla: one(duplas, {
    fields: [cognitiveLearnings.userId],
    references: [duplas.userId],
  }),
}));

export const cognitiveRelationsRelations = relations(cognitiveRelations, ({ one }) => ({
  dupla: one(duplas, {
    fields: [cognitiveRelations.userId],
    references: [duplas.userId],
  }),
}));
