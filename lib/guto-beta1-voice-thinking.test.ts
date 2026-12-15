import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ThinkingLevel, type GoogleGenAI } from '@google/genai';
import { createGemini4ModelRunner, GUTO_V2_HYDROGEN_MODEL } from './guto-intelligence';

// Regression (Beta 1): gemini-4-hydrogen rejects ThinkingLevel.MINIMAL with
// HTTP 400 "Thinking level MINIMAL is not supported for this model". The V2
// voice runner was configured with MINIMAL, so every voice-routed turn died
// with an unhandled ApiError. The chain must downgrade to LOW and retry the
// same model/key once instead of throwing.

type FakeCall = { thinkingLevel?: string };

function makeThinkingRejectingClient(rejectedLevel: string) {
  const calls: FakeCall[] = [];
  const maybeThrow = (params: {
    config?: { thinkingConfig?: { thinkingLevel?: string } };
  }) => {
    const level = params?.config?.thinkingConfig?.thinkingLevel;
    calls.push({ thinkingLevel: level });
    if (level === rejectedLevel) {
      throw new Error(`Thinking level ${level} is not supported for this model`);
    }
  };
  const okChunk = {
    text: 'resposta ok',
    candidates: [{ content: { role: 'model', parts: [{ text: 'resposta ok' }] } }],
    functionCalls: [],
    usageMetadata: { promptTokenCount: 3, candidatesTokenCount: 2, totalTokenCount: 5 },
  };
  const client = {
    models: {
      async generateContent(params: Parameters<typeof maybeThrow>[0]) {
        maybeThrow(params);
        return okChunk;
      },
      async generateContentStream(params: Parameters<typeof maybeThrow>[0]) {
        maybeThrow(params);
        return (async function* () {
          yield okChunk;
        })();
      },
    },
  };
  return { client: client as unknown as GoogleGenAI, calls };
}

const turnParams = {
  systemInstruction: 'sys',
  contents: [{ role: 'user', parts: [{ text: 'oi' }] }],
  declarations: [],
};

test('generateTurn: MINIMAL rejected -> downgrades to LOW and succeeds on same model', async () => {
  const { client, calls } = makeThinkingRejectingClient('MINIMAL');
  const runner = createGemini4ModelRunner(client, {
    models: [GUTO_V2_HYDROGEN_MODEL],
    thinkingLevel: ThinkingLevel.MINIMAL,
  });
  const res = await runner.generateTurn(turnParams);
  assert.equal(res.text, 'resposta ok');
  assert.equal(res.modelUsed, GUTO_V2_HYDROGEN_MODEL);
  assert.equal(calls.length, 2);
  assert.equal(calls[0].thinkingLevel, 'MINIMAL');
  assert.equal(calls[1].thinkingLevel, 'LOW');
  assert.equal(res.providerAttempts?.length, 2);
  assert.equal(res.providerAttempts?.[0]?.ok, false);
  assert.equal(res.providerAttempts?.[1]?.ok, true);
});

test('generateTurnStream: MINIMAL rejected -> downgrades to LOW and succeeds', async () => {
  const { client, calls } = makeThinkingRejectingClient('MINIMAL');
  const runner = createGemini4ModelRunner(client, {
    models: [GUTO_V2_HYDROGEN_MODEL],
    thinkingLevel: ThinkingLevel.MINIMAL,
  });
  const deltas: string[] = [];
  assert.ok(runner.generateTurnStream);
  const res = await runner.generateTurnStream({
    ...turnParams,
    onTextDelta: (piece: string) => deltas.push(piece),
  });
  assert.equal(res.text, 'resposta ok');
  assert.equal(res.modelUsed, GUTO_V2_HYDROGEN_MODEL);
  assert.deepEqual(deltas, ['resposta ok']);
  assert.equal(calls.length, 2);
  assert.equal(calls[1].thinkingLevel, 'LOW');
});

test('runner already at LOW makes a single attempt (no extra retry)', async () => {
  const { client, calls } = makeThinkingRejectingClient('MINIMAL');
  const runner = createGemini4ModelRunner(client, {
    models: [GUTO_V2_HYDROGEN_MODEL],
    thinkingLevel: ThinkingLevel.LOW,
  });
  const res = await runner.generateTurn(turnParams);
  assert.equal(res.text, 'resposta ok');
  assert.equal(calls.length, 1);
  assert.equal(calls[0].thinkingLevel, 'LOW');
  assert.equal(res.providerAttempts?.length, 1);
});

test('thinking rejection already at LOW follows the normal error flow (throws, no loop)', async () => {
  const { client, calls } = makeThinkingRejectingClient('LOW');
  const runner = createGemini4ModelRunner(client, {
    models: [GUTO_V2_HYDROGEN_MODEL],
    thinkingLevel: ThinkingLevel.LOW,
  });
  await assert.rejects(
    () => runner.generateTurn(turnParams),
    /Thinking level LOW is not supported for this model/,
  );
  assert.equal(calls.length, 1);
});

test('generic INVALID_ARGUMENT 400 still throws (downgrade does not mask other errors)', async () => {
  let callCount = 0;
  const client = {
    models: {
      async generateContent() {
        callCount += 1;
        throw new Error('400 INVALID_ARGUMENT: Request payload size exceeds the limit');
      },
    },
  } as unknown as GoogleGenAI;
  const runner = createGemini4ModelRunner(client, {
    models: [GUTO_V2_HYDROGEN_MODEL],
    thinkingLevel: ThinkingLevel.MINIMAL,
  });
  await assert.rejects(
    () => runner.generateTurn(turnParams),
    /Request payload size exceeds the limit/,
  );
  assert.equal(callCount, 1);
});
