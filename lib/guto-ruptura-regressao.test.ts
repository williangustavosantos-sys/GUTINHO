import test from 'node:test';
import { isolateTestDataDir } from './guto-test-data-dir';
isolateTestDataDir('guto-ruptura-regressao-');
import assert from 'node:assert/strict';
import { createInitialGutoState } from './guto-seed';
import { serverFileGutoRepository } from './guto-storage';
import {
  evaluateTurnAttention,
  selectCanonicalDeclarationsForAttention,
} from './guto-brain-v2';
import type { GutoDecisionClient } from './guto-decision-client';
import { patchGoogleEmbedderBatch } from './guto-memory-port';
import type { Mem0BackendLike } from './guto-memory-port';

function decisionClientWith(noul: Record<string, number>): GutoDecisionClient {
  return {
    async evaluate() {
      return { noul, choice: {}, score: {}, latencyMs: 1, model: 'gemini-decision-1' };
    },
  };
}

test('ruptura D1: estado concluido declarado (agua) forca needsAction mesmo com needs_action baixo', async () => {
  const state = createInitialGutoState('2026-12-11');
  const attention = await evaluateTurnAttention({
    state,
    userMessage: 'Bebi 500 ml de agua agora. Hoje ta um dia pesado, to exausta.',
    decisionClient: decisionClientWith({
      needs_action: 0.1,
      explicit_completed_log: 0.95,
      domain_nutrition: 0.9,
    }),
  });
  assert.equal(attention.explicitCompletedLog, true);
  assert.equal(attention.needsAction, true);
  const declarations = selectCanonicalDeclarationsForAttention(attention);
  assert.ok(declarations.length > 0, 'declaracoes operacionais devem ser montadas');
});

test('ruptura D1 (controle): conversa pura sem evento concluido nao forca acao', async () => {
  const state = createInitialGutoState('2026-12-11');
  const attention = await evaluateTurnAttention({
    state,
    userMessage: 'Hoje ta um dia pesado, to exausta e desanimada.',
    decisionClient: decisionClientWith({
      needs_action: 0.1,
      explicit_completed_log: 0.05,
    }),
  });
  assert.equal(attention.explicitCompletedLog, false);
  assert.equal(attention.needsAction, false);
  assert.equal(selectCanonicalDeclarationsForAttention(attention).length, 0);
});

test('ruptura interface D1/D3: demo seed opt-in cria a Dupla demo no repositorio oficial', async () => {
  delete process.env.GUTO_ALLOW_DEMO_SEED;
  const semFlag = await serverFileGutoRepository.load('local-demo-lucas');
  assert.equal(semFlag, null, 'sem a flag, nenhuma Dupla demo pode ser criada');

  process.env.GUTO_ALLOW_DEMO_SEED = 'true';
  try {
    const seeded = await serverFileGutoRepository.load('local-demo-lucas');
    assert.ok(seeded, 'com a flag, a Dupla demo deve ser criada sob demanda');
    assert.equal(seeded.access.userId, 'local-demo-lucas');
    const reloaded = await serverFileGutoRepository.load('local-demo-lucas');
    assert.ok(reloaded);
    assert.equal(reloaded.revision, seeded.revision, 'segunda leitura vem do registro persistido, nao de nova semente');
    const outra = await serverFileGutoRepository.load('usuario-qualquer-ruptura');
    assert.equal(outra, null, 'a semente demo nunca se aplica a outro usuario');
  } finally {
    delete process.env.GUTO_ALLOW_DEMO_SEED;
  }
});

class GoogleEmbedder {
  async embed(text: string): Promise<number[]> {
    return [text.length];
  }
  async embedBatch(texts: string[]): Promise<number[][]> {
    // Reproduz o comportamento genai v3: um unico embedding para o lote.
    void texts;
    return [[999]];
  }
}

test('ruptura dependencia: embedBatch do GoogleEmbedder volta a retornar um vetor por texto', async () => {
  const backend = { embedder: new GoogleEmbedder() } as unknown as Mem0BackendLike & {
    embedder: GoogleEmbedder;
  };
  const patched = patchGoogleEmbedderBatch(backend);
  assert.equal(patched, true);
  const out = await backend.embedder.embedBatch(['a', 'bb', 'ccc']);
  assert.deepEqual(out, [[1], [2], [3]]);
});
