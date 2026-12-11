/**
 * Validacao CLASSE (b) — armazenamento real: Mem0 OSS REAL + PostgreSQL/pgvector REAL.
 * Rodar a partir do worktree: node --import tsx /tmp/guto-mem0-real-test.ts
 *
 * O embedder e um servidor local deterministico (porta 5599) porque o embedder
 * Google do produto depende da credencial Gemini (classe c, bloqueada por 402).
 * TODO o resto e real: classe Memory oficial do mem0ai/oss, provider pgvector,
 * PostgreSQL 16 local (55433, db guto_v2_test), sem backend simulado.
 */
import http from 'node:http';
import crypto from 'node:crypto';
import { Memory } from 'mem0ai/oss';
import { Client } from 'pg';
import { adaptRealMem0Backend, createMem0OssMemoryPort, type Mem0BackendLike } from '../lib/guto-memory-port';

const DIMS = 768;
function fakeVector(text: string): number[] {
  const out: number[] = [];
  let seed = crypto.createHash('sha256').update(text).digest();
  let i = 0;
  while (out.length < DIMS) {
    if (i >= seed.length) {
      seed = crypto.createHash('sha256').update(seed).digest();
      i = 0;
    }
    out.push(seed[i] / 255 - 0.5);
    i += 1;
  }
  return out;
}

const server = http.createServer((req, res) => {
  let body = '';
  req.on('data', (c) => (body += c));
  req.on('end', () => {
    if (req.url?.includes('/embeddings')) {
      const parsed = JSON.parse(body || '{}');
      const inputs: string[] = Array.isArray(parsed.input) ? parsed.input : [parsed.input ?? ''];
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          data: inputs.map((t, idx) => ({ embedding: fakeVector(String(t)), index: idx })),
          model: 'fake-emb',
          usage: { prompt_tokens: 1, total_tokens: 1 },
        }),
      );
    } else {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ choices: [{ message: { role: 'assistant', content: '{"facts": []}' } }] }));
    }
  });
});

function buildBackend(): Mem0BackendLike {
  const memory = new Memory({
    version: 'v1.1',
    disableHistory: true,
    embedder: {
      provider: 'openai',
      config: { apiKey: 'local-test', model: 'fake-emb', baseURL: 'http://127.0.0.1:5599/v1', embeddingDims: DIMS },
    },
    llm: {
      provider: 'openai',
      config: { apiKey: 'local-test', model: 'fake-llm', baseURL: 'http://127.0.0.1:5599/v1' },
    },
    vectorStore: {
      provider: 'pgvector',
      config: {
        connectionString: 'postgresql://guto_v2@127.0.0.1:55433/guto_v2_test',
        collectionName: 'guto_mem0_test_real',
        embeddingModelDims: DIMS,
        dimension: DIMS,
        hnsw: false,
      },
    },
  } as never);
  return memory as unknown as Mem0BackendLike;
}

async function main() {
  await new Promise<void>((r) => server.listen(5599, '127.0.0.1', r));
  const results: Record<string, unknown> = {};

  const port = createMem0OssMemoryPort({
    backend: adaptRealMem0Backend(buildBackend()),
    backendKind: 'mem0_pgvector',
    env: { GUTO_MEM0_LEGACY_BRIDGE: '0' } as unknown as NodeJS.ProcessEnv,
  });

  const rA = await port.retain({
    userId: 'duo-A',
    operationalDate: '2026-12-11',
    messages: [{ role: 'user', content: 'Prefere treinar de manha cedo antes do trabalho' }],
    infer: false,
  });
  const rB = await port.retain({
    userId: 'duo-B',
    operationalDate: '2026-12-11',
    messages: [{ role: 'user', content: 'Prefere treinar a noite depois do jantar' }],
    infer: false,
  });
  results.retainA = rA.stored.length;
  results.retainB = rB.stored.length;

  const recallA = await port.recall({ userId: 'duo-A', query: 'Prefere treinar de manha cedo antes do trabalho', topK: 10 });
  const textsA = recallA.map((m) => m.text);
  results.recallA_texts = textsA;
  results.isolation_ok = textsA.some((t) => t.includes('manha')) && !textsA.some((t) => t.includes('noite'));

  // Correcao: update do fato de A
  const idA = recallA[0]?.id;
  if (idA) {
    const upd = await port.update({ userId: 'duo-A', memoryId: idA, text: 'Prefere treinar de manha cedo, as 6h, antes do trabalho' });
    results.update_ok = upd.ok;
  }

  // Item orfao DIRETO no pgvector (sem dono no payload): recall NAO pode devolve-lo
  const pg = new Client({ connectionString: 'postgresql://guto_v2@127.0.0.1:55433/guto_v2_test' });
  await pg.connect();
  const cols = await pg.query(
    `select column_name from information_schema.columns where table_name='guto_mem0_test_real' order by ordinal_position`,
  );
  results.table_columns = cols.rows.map((r) => r.column_name);
  const rowRes = await pg.query(`select * from guto_mem0_test_real limit 1`);
  const row = rowRes.rows[0] as Record<string, unknown>;
  const payloadCol = cols.rows.map((r) => r.column_name).find((c) => /payload|metadata|data/.test(c));
  if (row && payloadCol) {
    const payload = typeof row[payloadCol] === 'string' ? JSON.parse(row[payloadCol] as string) : { ...(row[payloadCol] as object) };
    const orphanPayload = { ...payload, data: 'FATO ORFAO REAL SEM DONO', memory: 'FATO ORFAO REAL SEM DONO', text: 'FATO ORFAO REAL SEM DONO' };
    delete (orphanPayload as Record<string, unknown>).user_id;
    delete (orphanPayload as Record<string, unknown>).duoId;
    delete (orphanPayload as Record<string, unknown>).userId;
    const idCol = cols.rows.map((r) => r.column_name).find((c) => c === 'id') ?? 'id';
    const vecCol = cols.rows.map((r) => r.column_name).find((c) => /vector|embedding/.test(c));
    if (vecCol) {
      await pg.query(
        `insert into guto_mem0_test_real (${idCol}, ${vecCol}, ${payloadCol}) values ($1, $2, $3)`,
        [crypto.randomUUID(), row[vecCol], JSON.stringify(orphanPayload)],
      );
      results.orphan_inserted = true;
    }
  }
  const recallAfterOrphan = await port.recall({ userId: 'duo-A', query: 'FATO ORFAO REAL SEM DONO', topK: 10 });
  results.orphan_rejected = !recallAfterOrphan.some((m) => m.text.includes('FATO ORFAO REAL'));

  // Retracao: B apaga o proprio fato; A nao consegue apagar o de B
  const allB = await port.listAll({ userId: 'duo-B', topK: 10 });
  const idB = allB[0]?.id;
  if (idB) {
    const crossRetract = await port.retract({ userId: 'duo-A', memoryId: idB });
    results.cross_duo_retract_blocked = crossRetract.ok === false;
    const ownRetract = await port.retract({ userId: 'duo-B', memoryId: idB });
    results.own_retract_ok = ownRetract.ok;
  }

  // Persistencia apos reinicio: NOVO backend Memory sobre o mesmo PG
  const port2 = createMem0OssMemoryPort({
    backend: adaptRealMem0Backend(buildBackend()),
    backendKind: 'mem0_pgvector',
    env: { GUTO_MEM0_LEGACY_BRIDGE: '0' } as unknown as NodeJS.ProcessEnv,
  });
  const recallRestart = await port2.recall({ userId: 'duo-A', query: 'Prefere treinar de manha cedo, as 6h, antes do trabalho', topK: 10 });
  results.persistence_after_restart = recallRestart.some((m) => m.text.includes('6h'));
  results.recall_restart_texts = recallRestart.map((m) => m.text);

  await pg.end();
  server.close();
  console.log(JSON.stringify(results, null, 1));
}

main().catch((err) => {
  console.error('MEM0_REAL_TEST_FAILED', err instanceof Error ? err.message : err);
  process.exit(1);
});
