import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import { promises as fs } from 'node:fs';
import { createCleanOnboardingState } from './guto-seed';
import {
  closeGutoSqliteDb,
  getSqlitePersistenceStats,
  listSqliteUserIds,
  loadDuoFromSqlite,
  saveDuoToSqliteTransactional,
  searchCognitiveFtsBm25,
} from './guto-sqlite';
import {
  buildBoundedCognitiveContext,
  buildCanonicalEntityIndex,
  canonicalizeEntity,
  compileDuoMarkdownBrain,
  extractPersonalShorthand,
  fuseReciprocalRank,
  inferScopedDomainsHint,
  lintCognitiveMap,
  queryRelationsAsOf,
  redactSensitivePii,
  scoreBm25Documents,
  traverseKnowledgeGraph1Hop,
} from './guto-cognitive-engines';
import {
  buildCompactCognitiveContext,
  captureCognitiveEpisode,
  ensureCognitiveMap,
  runCognitiveConsolidationWithGemini,
} from './guto-cognitive-map';
import type { GoogleGenAI } from '@google/genai';
import type { CognitiveLearning, CognitiveTemporalEdge, GutoState } from './guto-types';

function makeTestState(userId: string, name: string, activeDate = '2026-05-15'): GutoState {
  const base = createCleanOnboardingState({
    userId,
    language: 'pt-BR',
    dateIso: activeDate,
  });
  const baseMap = ensureCognitiveMap(base);
  return {
    ...base,
    settings: {
      ...base.settings,
      userName: name,
    },
    activation: {
      ...base.activation,
      completed: true,
    },
    cognitiveMap: {
      ...baseMap,
      livingProfileSummary: `${name} treina pela manhã antes do escritório e prefere treinos objetivos.`,
    },
  };
}

test('SQLite WAL ACID persistence survives DB close/reopen, isolates 2 Duos, enforces optimistic revision, and runs user-scoped FTS5 BM25', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'guto-sqlite-test-'));
  const dbPath = path.join(tmpDir, 'guto-test.sqlite');

  try {
    let duoA = makeTestState('user-duo-alpha', 'Carlos');
    let duoB = makeTestState('user-duo-beta', 'Marina');

    duoA = captureCognitiveEpisode(duoA, {
      rawExcerpt: 'Senti pontada no joelho direito ao fazer agachamento profundo hoje.',
      source: 'chat',
      forceCapture: true,
    }).nextState;
    const duoAMap = ensureCognitiveMap(duoA);
    duoA = {
      ...duoA,
      cognitiveMap: {
        ...duoAMap,
        learnings: [
          {
            id: 'lrn-alpha-1',
            domain: 'training',
            statement: 'Evitar agachamento profundo enquanto houver desconforto no joelho direito.',
            contextCondition: 'dia de pernas',
            status: 'consolidated',
            supportingEpisodeIds: [duoAMap.episodes[0].id],
            contradictingEpisodeIds: [],
            validFrom: '2026-05-15',
            createdAt: '2026-05-15T09:00:00.000Z',
            updatedAt: '2026-05-15T09:00:00.000Z',
            revisionHistory: [],
          },
        ],
        relations: [
          {
            id: 'rel-alpha-1',
            subject: 'Meu joelho direito',
            relation: 'limita',
            object: 'agachamento profundo',
            evidenceEpisodeIds: [duoAMap.episodes[0].id],
            validFrom: '2026-05-15',
            recordedAt: '2026-05-15T09:00:00.000Z',
          },
        ],
      },
    };

    duoB = captureCognitiveEpisode(duoB, {
      rawExcerpt: 'Prefiro jantar leve com peixe grelhado quando chego tarde do plantão.',
      source: 'chat',
      forceCapture: true,
    }).nextState;

    // Concurrent writes for two separate Duos (initial creation uses expectedRevision undefined)
    const [resA, resB] = await Promise.all([
      saveDuoToSqliteTransactional('user-duo-alpha', duoA, undefined, dbPath),
      saveDuoToSqliteTransactional('user-duo-beta', duoB, undefined, dbPath),
    ]);

    assert.equal(resA.ok, true);
    assert.equal(resB.ok, true);
    if (resA.ok) assert.equal(resA.state.revision, 1);
    if (resB.ok) assert.equal(resB.state.revision, 1);

    // Invalid revision 0 must still be rejected by optimistic concurrency validator
    await assert.rejects(
      () => saveDuoToSqliteTransactional('user-duo-alpha', duoA, 0, dbPath),
      /Revisão esperada \(expectedRevision\) inválida/,
    );

    // Advance duoA to revision 2, then verify stale expectedRevision=1 produces conflict
    const resA2 = await saveDuoToSqliteTransactional('user-duo-alpha', duoA, 1, dbPath);
    assert.equal(resA2.ok, true);
    if (resA2.ok) assert.equal(resA2.state.revision, 2);

    const staleConflict = await saveDuoToSqliteTransactional('user-duo-alpha', duoA, 1, dbPath);
    assert.equal(staleConflict.ok, false);
    if (!staleConflict.ok) {
      assert.equal('conflict' in staleConflict && staleConflict.conflict, true);
      assert.equal(staleConflict.serverState.revision, 2);
    }

    // Simulate process restart by closing DB handle and reopening fresh
    closeGutoSqliteDb();

    const loadedA = await loadDuoFromSqlite('user-duo-alpha', dbPath);
    const loadedB = await loadDuoFromSqlite('user-duo-beta', dbPath);
    assert.ok(loadedA);
    assert.ok(loadedB);
    assert.equal(loadedA.settings.userName, 'Carlos');
    assert.equal(loadedB.settings.userName, 'Marina');
    assert.ok(loadedA.cognitiveMap);
    assert.equal(loadedA.cognitiveMap.learnings.length, 1);
    assert.equal(loadedA.cognitiveMap.relations.length, 1);

    const userIds = await listSqliteUserIds(dbPath);
    assert.deepEqual(userIds.sort(), ['user-duo-alpha', 'user-duo-beta']);

    // FTS5 BM25 search strictly scoped to userId (zero cross-Duo leakage!)
    const ftsAlpha = await searchCognitiveFtsBm25({
      userId: 'user-duo-alpha',
      query: 'joelho agachamento',
      dbFilePath: dbPath,
    });
    assert.ok(ftsAlpha.length >= 1);
    assert.ok(ftsAlpha.some((m) => m.itemId === 'lrn-alpha-1'));

    const ftsBetaCrossLeakCheck = await searchCognitiveFtsBm25({
      userId: 'user-duo-beta',
      query: 'joelho agachamento',
      dbFilePath: dbPath,
    });
    assert.equal(ftsBetaCrossLeakCheck.length, 0);

    const stats = await getSqlitePersistenceStats(dbPath);
    assert.equal(stats.duplasCount, 2);
    assert.equal(stats.learningsCount, 1);
    assert.equal(stats.relationsCount, 1);
    assert.ok(stats.episodesCount >= 2);
  } finally {
    closeGutoSqliteDb();
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

test('Graphiti canonical entity resolution, 1-hop graph traversal, and bi-temporal point-in-time queries', () => {
  assert.equal(canonicalizeEntity('Meu joelho direito'), 'joelho direito');
  assert.equal(canonicalizeEntity('o Joelho Direito!'), 'joelho direito');

  const relations: CognitiveTemporalEdge[] = [
    {
      id: 'r1',
      subject: 'Meu joelho direito',
      relation: 'limita',
      object: 'agachamento profundo',
      evidenceEpisodeIds: ['ep-1'],
      validFrom: '2026-03-01',
      validUntil: '2026-04-10',
      supersededById: 'r2',
      recordedAt: '2026-03-01T10:00:00.000Z',
    },
    {
      id: 'r2',
      subject: 'joelho direito',
      relation: 'permite',
      object: 'agachamento caixa controlado',
      evidenceEpisodeIds: ['ep-2'],
      validFrom: '2026-04-10',
      recordedAt: '2026-04-10T10:00:00.000Z',
    },
    {
      id: 'r3',
      subject: 'agachamento caixa controlado',
      relation: 'combina_com',
      object: 'aquecimento de mobilidade',
      evidenceEpisodeIds: ['ep-3'],
      validFrom: '2026-04-12',
      recordedAt: '2026-04-12T10:00:00.000Z',
    },
  ];

  // Point-in-time query in March returns only r1 (not r2/r3)
  const marchEdges = queryRelationsAsOf(relations, '2026-03-20');
  assert.deepEqual(
    marchEdges.map((r) => r.id),
    ['r1'],
  );

  // Point-in-time query in May returns active r2 and r3 (not superseded r1)
  const mayEdges = queryRelationsAsOf(relations, '2026-05-01');
  assert.deepEqual(
    mayEdges.map((r) => r.id),
    ['r2', 'r3'],
  );

  // Canonical index + 1-hop traversal starting from "joelho direito" finds r2 AND its 1-hop neighbor r3
  const index = buildCanonicalEntityIndex(relations);
  assert.ok(index.has('joelho direito'));
  const traversed = traverseKnowledgeGraph1Hop({
    relations,
    query: 'como está o meu joelho direito hoje?',
  });
  assert.ok(traversed.some((e) => e.relation.id === 'r2'));
  assert.ok(traversed.some((e) => e.relation.id === 'r3'));
  assert.ok(!traversed.some((e) => e.relation.id === 'r1'));
});

test('GBrain RRF hybrid fusion, Khoj domain scoping, and adversarial stale-fact trap', () => {
  const docs = [
    { id: 'd1', text: 'treino de peito pesado na segunda pela manhã' },
    { id: 'd2', text: 'jantar com salmão e salada verde após plantão' },
    { id: 'd3', text: 'joelho direito sensível em agachamento profundo' },
  ];
  const bm25 = scoreBm25Documents('joelho agachamento', docs);
  assert.equal(bm25[0].id, 'd3');

  const fused = fuseReciprocalRank([
    { name: 'bm25', weight: 1.0, rankedIds: ['d3', 'd1'] },
    { name: 'semantic', weight: 1.2, rankedIds: ['d3', 'd2'] },
    { name: 'graph', weight: 0.9, rankedIds: ['d3'] },
  ]);
  assert.equal(fused[0].id, 'd3');
  assert.deepEqual(fused[0].matchedLegs.sort(), ['bm25', 'graph', 'semantic']);

  const domains = inferScopedDomainsHint('quero jantar uma refeição rica em proteína hoje');
  assert.ok(domains.includes('nutrition'));

  // Adversarial stale-fact trap: retracted learnings and invalidated relations MUST NOT appear in context
  const state = makeTestState('user-rrf', 'Lucas');
  const ep = captureCognitiveEpisode(state, {
    rawExcerpt: 'Parei de tomar leite integral, hoje prefiro bebida de aveia.',
    source: 'chat',
    forceCapture: true,
  }).nextState;

  const epMap = ensureCognitiveMap(ep);
  const epId = epMap.episodes[0].id;
  const activeLearning: CognitiveLearning = {
    id: 'lrn-active',
    domain: 'nutrition',
    statement: 'Prefere bebida de aveia no café da manhã em vez de leite integral.',
    status: 'consolidated',
    supportingEpisodeIds: [epId],
    contradictingEpisodeIds: [],
    validFrom: '2026-05-15',
    createdAt: '2026-05-15T08:00:00.000Z',
    updatedAt: '2026-05-15T08:00:00.000Z',
    revisionHistory: [],
  };
  const retractedLearning: CognitiveLearning = {
    id: 'lrn-stale-retracted',
    domain: 'nutrition',
    statement: 'Ama tomar leite integral todo dia no café.',
    status: 'retracted',
    supportingEpisodeIds: [epId],
    contradictingEpisodeIds: [epId],
    validFrom: '2026-01-01',
    validUntil: '2026-05-15',
    createdAt: '2026-01-01T08:00:00.000Z',
    updatedAt: '2026-05-15T08:00:00.000Z',
    revisionHistory: [],
  };

  const withCognitive: GutoState = {
    ...ep,
    cognitiveMap: {
      ...epMap,
      learnings: [activeLearning, retractedLearning],
      relations: [
        {
          id: 'rel-stale',
          subject: 'Lucas',
          relation: 'consome',
          object: 'leite integral',
          evidenceEpisodeIds: [epId],
          validFrom: '2026-01-01',
          validUntil: '2026-05-15',
          recordedAt: '2026-01-01T08:00:00.000Z',
        },
        {
          id: 'rel-current',
          subject: 'Lucas',
          relation: 'prefere',
          object: 'bebida de aveia',
          evidenceEpisodeIds: [epId],
          validFrom: '2026-05-15',
          recordedAt: '2026-05-15T08:00:00.000Z',
        },
      ],
    },
  };

  const slice = buildCompactCognitiveContext(withCognitive, 'o que eu tomo no café com aveia ou leite?');
  assert.ok(slice.activeLearnings.some((l) => l.id === 'lrn-active'));
  assert.ok(!slice.activeLearnings.some((l) => l.id === 'lrn-stale-retracted'));
  assert.ok(slice.activeRelations.some((r) => r.object === 'bebida de aveia'));
  assert.ok(!slice.activeRelations.some((r) => r.object === 'leite integral'));
});

test('Consolidate relation upsert uses canonical entity deduplication without duplicate entries', async () => {
  const base = makeTestState('user-canon-upsert', 'Ana');
  const captured = captureCognitiveEpisode(base, {
    rawExcerpt: 'O meu ombro esquerdo incomoda no supino reto.',
    source: 'chat',
    forceCapture: true,
  }).nextState;
  const epId = ensureCognitiveMap(captured).episodes[0].id;

  const mockAi = {
    models: {
      async generateContent() {
        return {
          text: JSON.stringify({
            operations: [
              {
                action: 'upsert_relation',
                subject: 'Meu ombro esquerdo',
                relation: 'limita',
                object: 'supino reto',
                evidenceEpisodeIds: [epId],
                evidenceQuotes: ['ombro esquerdo incomoda no supino reto'],
              },
              {
                action: 'upsert_relation',
                subject: 'o ombro esquerdo',
                relation: 'limita',
                object: 'supino reto',
                evidenceEpisodeIds: [epId],
                evidenceQuotes: ['ombro esquerdo incomoda no supino reto'],
              },
            ],
            livingProfileSummary: 'Ana tem sensibilidade no ombro esquerdo ao fazer supino reto.',
          }),
        };
      },
    },
  } as unknown as GoogleGenAI;

  const res = await runCognitiveConsolidationWithGemini({
    state: captured,
    ai: mockAi,
    force: true,
  });

  assert.equal(res.ran, true);
  assert.ok(res.nextState.cognitiveMap);
  assert.equal(res.nextState.cognitiveMap.relations.length, 1);
  assert.equal(res.upsertedRelations.length, 2); // first insert + second canonical merge (NOT duplicated twice per op)
});

test('LLM Wiki cognitive lint catches integrity issues and compiles portable Markdown Brain', () => {
  const base = makeTestState('user-lint', 'Rafael', '2026-05-15');
  const staleState: GutoState = {
    ...base,
    memories: [
      {
        id: 'mem-stale-lim',
        category: 'limitacao',
        scope: 'temporary',
        status: 'active',
        content: 'Desconforto lombar leve',
        createdAt: '2026-04-01T10:00:00.000Z',
        followUpAfter: '2026-05-01',
        pinned: false,
        source: 'guto',
      },
    ],
    cognitiveMap: {
      ...ensureCognitiveMap(base),
      episodes: [
        {
          id: 'ep-stuck-meant',
          date: '2026-05-15',
          recordedAt: '2026-05-15T08:00:00.000Z',
          source: 'chat',
          rawExcerpt: 'Dormi mal por causa da viagem.',
          domainHint: 'energy',
          surprisalScore: 0.7,
          assimilationState: 'MEANT',
          claimedAt: '2026-05-15T08:05:00.000Z',
          consolidated: false,
        },
      ],
      learnings: [
        {
          id: 'lrn-broken',
          domain: 'energy',
          statement: 'Fica sem energia após viagens longas.',
          status: 'contested',
          supportingEpisodeIds: ['ep-non-existent'],
          contradictingEpisodeIds: [],
          needsRevalidation: true,
          validFrom: '2026-05-01',
          createdAt: '2026-05-01T10:00:00.000Z',
          updatedAt: '2026-05-10T10:00:00.000Z',
          revisionHistory: [],
        },
      ],
      relations: [
        {
          id: 'rel-a',
          subject: 'Meu joelho',
          relation: 'limita',
          object: 'corrida',
          evidenceEpisodeIds: ['ep-stuck-meant'],
          validFrom: '2026-05-01',
          recordedAt: '2026-05-01T10:00:00.000Z',
        },
        {
          id: 'rel-b',
          subject: 'joelho',
          relation: 'tolera',
          object: 'bicicleta',
          evidenceEpisodeIds: ['ep-stuck-meant'],
          validFrom: '2026-05-02',
          recordedAt: '2026-05-02T10:00:00.000Z',
        },
      ],
    },
  };

  const report = lintCognitiveMap(staleState, {
    now: new Date('2026-05-15T12:00:00.000Z'),
  });
  assert.equal(report.healthy, false);
  const codes = report.issues.map((i) => i.code);
  assert.ok(codes.includes('broken_evidence'));
  assert.ok(codes.includes('stale_meant_claim'));
  assert.ok(codes.includes('duplicate_entity_aliases'));
  assert.ok(codes.includes('unresolved_revalidation'));
  assert.ok(codes.includes('stale_limitation_triage'));

  const markdown = compileDuoMarkdownBrain(staleState);
  assert.ok(markdown.includes('# GUTO & Rafael — Mapa Cognitivo Portátil'));
  assert.ok(markdown.includes('[[joelho]]'));
  assert.ok(markdown.includes('broken_evidence'));
});

test('Pi Agent Core / Anthropic Productivity bounded Hot/Deep context & Katip PII redaction', () => {
  const state = makeTestState('user-budget', 'Beatriz');
  const learnings: CognitiveLearning[] = Array.from({ length: 12 }, (_, idx) => ({
    id: `lrn-${idx}`,
    domain: 'routine',
    statement: `Aprendizado detalhado número ${idx} sobre organização de treino, sono e alimentação durante semanas corridas de trabalho.`,
    contextCondition: idx === 0 ? 'semana de fechamento' : undefined,
    status: 'consolidated',
    supportingEpisodeIds: ['ep-1'],
    contradictingEpisodeIds: [],
    validFrom: '2026-05-01',
    createdAt: '2026-05-01T08:00:00.000Z',
    updatedAt: '2026-05-01T08:00:00.000Z',
    revisionHistory: [],
  }));

  const stateWithLearnings: GutoState = {
    ...state,
    cognitiveMap: {
      ...ensureCognitiveMap(state),
      learnings,
    },
  };

  const shorthand = extractPersonalShorthand(stateWithLearnings);
  assert.equal(shorthand.length, 1);
  assert.equal(shorthand[0].term, 'semana de fechamento');

  const bounded = buildBoundedCognitiveContext({
    state: stateWithLearnings,
    retrievedLearnings: learnings,
    retrievedRelations: [],
    maxTotalChars: 650,
  });
  assert.ok(bounded.hotContextBlock.includes('PERFIL VIVO:'));
  assert.ok(bounded.hotContextBlock.includes('semana de fechamento'));
  assert.ok(bounded.totalChars <= 650);
  assert.equal(bounded.truncated, true);

  // Katip PII redaction preserves clinical/training meaning while masking identifiers
  const raw =
    'Joelho direito sensível; contato do fisio maria.silva@clinica.com.br tel +55 (11) 98765-4321 CPF 123.456.789-00 IBAN DE89370400440532013000.';
  const safe = redactSensitivePii(raw);
  assert.ok(safe.includes('Joelho direito sensível'));
  assert.ok(safe.includes('[EMAIL_REDIGIDO]'));
  assert.ok(safe.includes('[CPF_REDIGIDO]'));
  assert.ok(safe.includes('[IBAN_REDIGIDO]'));
  assert.ok(safe.includes('[TEL_REDIGIDO]'));
  assert.ok(!safe.includes('maria.silva@clinica.com.br'));
  assert.ok(!safe.includes('123.456.789-00'));
  assert.ok(!safe.includes('98765-4321'));
});
