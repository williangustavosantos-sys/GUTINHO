import test from 'node:test';
import assert from 'node:assert/strict';
import { isolateTestDataDir } from './guto-test-data-dir';
const TEST_DATA_DIR = isolateTestDataDir('guto-model-provider-');
import { createInitialGutoState } from './guto-seed';
import { runGutoTurn } from './guto-agent';
import { commitProposal } from './guto-engine';
import {
  asAgentModelRunner,
  classifyModelProviderError,
  createGeminiStructuredRunner,
  gutoContentsFromMessages,
  gutoMessagesFromContents,
  GutoModelProviderError,
  type GutoEmbeddingClient,
  type GutoModelRunner,
  type GutoModelTurnRequest,
  type GutoModelTurnResponse,
} from './guto-model-provider';
import { interpretFoodDeclarationsSemantically } from './guto-food-safety';
import { createGeminiEmbeddingClient, embedTextsWithClient } from './guto-memory';

function scriptedNormalizedRunner(
  script: Array<(req: GutoModelTurnRequest) => GutoModelTurnResponse>,
  onCall?: (req: GutoModelTurnRequest) => void,
): GutoModelRunner {
  let step = 0;
  return {
    async generateTurn(req) {
      onCall?.(req);
      const fn = script[step];
      step += 1;
      if (!fn) return { text: 'Encerrado.', modelUsed: 'synthetic' };
      return fn(req);
    },
  };
}

test('M06 conversions preserve text, tool calls and tool results across the normalized boundary', () => {
  const own = gutoMessagesFromContents([
    { role: 'user', parts: [{ text: 'oi' }] },
    {
      role: 'model',
      parts: [
        { text: 'vou checar' },
        { functionCall: { id: 'c1', name: 'adapt_today_workout', args: { availableMinutes: 20 } } },
      ],
    },
    {
      role: 'user',
      parts: [
        { functionResponse: { id: 'c1', name: 'adapt_today_workout', response: { ok: true, summary: 'adaptado' } } },
      ],
    },
  ] as never);
  assert.equal(own[0].text, 'oi');
  assert.deepEqual(own[1].toolCalls, [{ id: 'c1', name: 'adapt_today_workout', args: { availableMinutes: 20 } }]);
  assert.deepEqual(own[2].toolResults, [
    { id: 'c1', name: 'adapt_today_workout', response: { ok: true, summary: 'adaptado' } },
  ]);

  const back = gutoContentsFromMessages(own);
  const flat = JSON.stringify(back);
  assert.ok(flat.includes('adapt_today_workout'));
  assert.ok(flat.includes('adaptado'));
});

test('M06 two synthetic normalized runners drive the same authorized action and readback', async () => {
  const base = createInitialGutoState('2026-05-12');
  const seenByB: GutoModelTurnRequest[] = [];
  const runnerA = scriptedNormalizedRunner([
    () => ({
      toolCalls: [{ id: 'a1', name: 'adapt_today_workout', args: { availableMinutes: 20 } }],
      modelUsed: 'synthetic-a',
      usage: { promptTokens: 10, outputTokens: 5, thinkingTokens: 0, totalTokens: 15 },
    }),
    () => ({ text: 'Sessão adaptada para 20 minutos.', modelUsed: 'synthetic-a' }),
  ]);
  const runnerB = scriptedNormalizedRunner([
    () => ({
      text: 'Perfeito, ajustando.',
      toolCalls: [{ name: 'adapt_today_workout', args: { availableMinutes: 20 } }],
      modelUsed: 'synthetic-b',
    }),
    (req) => {
      seenByB.push(req);
      return { text: 'Pronto.', modelUsed: 'synthetic-b' };
    },
  ]);

  for (const [label, runner] of [['A', runnerA], ['B', runnerB]] as const) {
    const turn = await runGutoTurn({
      state: base,
      userMessage: 'Hoje só tenho 20 minutos para treinar',
      modelRunner: asAgentModelRunner(runner),
    });
    // FLOORPLAN-CARDS: o turno cria o card da adaptação; a sessão oficial
    // muda na confirmação do card.
    const adaptCard = turn.nextState.proposals.find((pp) => pp.status === 'pending' && pp.type === 'adapt_today_workout');
    assert.ok(adaptCard, `runner ${label}: card de adaptação criado`);
    const confirmed = commitProposal(turn.nextState, adaptCard!.id);
    assert.equal(confirmed.ok, true, `runner ${label}: ${confirmed.message}`);
    assert.equal(confirmed.nextState.workout.durationMin, 20, `runner ${label}`);
    assert.equal(confirmed.nextState.workout.baseDurationMin, 55, `runner ${label}`);
    assert.equal(turn.aiCallsCount, 2, `runner ${label}`);
  }

  // Runner B saw the official readback as a normalized tool result.
  const toolResultSeen = seenByB.flatMap((r) => r.messages).flatMap((m) => m.toolResults ?? []);
  assert.ok(toolResultSeen.some((t) => t.name === 'adapt_today_workout' && t.response.ok === true));
});

test('M06 consent stays fail-closed through a normalized runner (proposal does not mutate official commitments)', async () => {
  const base = createInitialGutoState('2026-05-12');
  const runner = scriptedNormalizedRunner([
    () => ({
      toolCalls: [{
        id: 'p1', name: 'propose_commitment_change',
        args: { mode: 'schedule', title: 'Viagem', date: '2026-05-14', startTime: '08:00', endTime: '18:00', category: 'viagem' },
      }],
      modelUsed: 'synthetic-consent',
    }),
    () => ({ text: 'Deixei o card pronto para você confirmar.', modelUsed: 'synthetic-consent' }),
  ]);
  const turn = await runGutoTurn({
    state: base,
    userMessage: 'Tenho viagem quinta-feira',
    modelRunner: asAgentModelRunner(runner),
  });
  assert.equal(turn.createdProposals.length, 1);
  assert.equal(turn.nextState.commitments.some((c) => c.title === 'Viagem'), false);
});

test('M06 provider failure is classified, mutates nothing and never falls back silently', async () => {
  const base = createInitialGutoState('2026-05-12');
  const before = JSON.stringify(base.workout);
  let fallbackCalls = 0;
  const failing = scriptedNormalizedRunner([() => { throw new Error('429 RESOURCE_EXHAUSTED quota'); }]);
  const fallback = scriptedNormalizedRunner([() => ({ text: 'fallback' })], () => { fallbackCalls += 1; });
  void fallback;

  await assert.rejects(
    runGutoTurn({
      state: base,
      userMessage: 'Hoje só tenho 20 minutos',
      modelRunner: asAgentModelRunner(failing),
    }),
    (err: unknown) => {
      assert.ok(err instanceof GutoModelProviderError);
      assert.equal(err.kind, 'quota_exhausted');
      assert.equal(err.retryable, true);
      return true;
    },
  );
  assert.equal(fallbackCalls, 0);
  assert.equal(JSON.stringify(base.workout), before);
  assert.equal(classifyModelProviderError(new Error('503 UNAVAILABLE')).kind, 'unavailable');
  assert.equal(classifyModelProviderError(new Error('MODEL_TIMEOUT')).kind, 'timeout');
});

test('M06 structured generation: synthetic runner interprets food without Google; Gemini adapter parses stub responses', async () => {
  const synthetic = {
    async generateStructured() {
      return {
        value: {
          declarations: [{
            rawSpan: 'não como ovos',
            canonicalTarget: 'ovo',
            allergenCategory: 'egg',
            polarity: 'restrict',
            modality: 'certain',
          }],
        },
        text: JSON.stringify({ declarations: [] }),
        modelUsed: 'synthetic-structured',
        attempts: [{ model: 'synthetic-structured', ok: true, ms: 1 }],
      };
    },
  };
  const interpreted = await interpretFoodDeclarationsSemantically('não como ovos', {
    structuredRunner: synthetic,
    nowIso: '2026-12-09T00:00:00.000Z',
  });
  assert.equal(interpreted.mode, 'gemini_semantic');
  assert.ok(interpreted.items.some((i) => i.normalizedTarget === 'ovo'));

  let geminiCalls = 0;
  const stubAi = {
    models: {
      async generateContent() {
        geminiCalls += 1;
        return { text: JSON.stringify({ declarations: [] }) };
      },
    },
  } as never;
  const adapter = createGeminiStructuredRunner(stubAi);
  const parsed = await adapter.generateStructured({ prompt: 'x', models: ['m1'] });
  assert.deepEqual(parsed.value, { declarations: [] });
  assert.ok(geminiCalls >= 1);
});

test('M06 embeddings: two synthetic clients and the Gemini adapter preserve order and 768 dimensions', async () => {
  const vec = (seed: number) => Array.from({ length: 768 }, (_, i) => (i === seed ? 1 : 0));
  const clientA: GutoEmbeddingClient = { async embed(texts) { return texts.map((_, i) => vec(i + 1)); } };
  const clientB: GutoEmbeddingClient = { async embed(texts) { return texts.map(() => vec(9)); } };

  const fromA = await embedTextsWithClient(clientA, ['um', 'dois']);
  assert.equal(fromA[0]?.length, 768);
  assert.equal(fromA[0]?.[1], 1);
  assert.equal(fromA[1]?.[2], 1);
  const fromB = await embedTextsWithClient(clientB, ['um', 'dois']);
  assert.equal(fromB[0]?.[9], 1);
  assert.equal(fromB[1]?.[9], 1);

  let embedCalls = 0;
  const stubAi = {
    models: {
      async embedContent() {
        embedCalls += 1;
        return { embeddings: [{ values: vec(3) }] };
      },
    },
  } as never;
  const geminiClient = createGeminiEmbeddingClient(stubAi);
  const first = await geminiClient.embed(['cache-probe-texto-m06']);
  assert.equal(first[0].length, 768);
  const callsAfterFirst = embedCalls;
  await geminiClient.embed(['cache-probe-texto-m06']);
  assert.equal(embedCalls, callsAfterFirst, 'second identical embed must come from cache');
  void TEST_DATA_DIR;
});
