import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { GoogleGenAI } from '@google/genai';
import {
  createRotatingGeminiModelRunner,
  createRotatingGeminiStructuredRunner,
} from './guto-key-rotation';
import { isGeminiApiKeyDepleted } from './gemini-server';
import type { AgentModelRunner } from './guto-agent';
import type { GutoStructuredRunner } from './guto-model-provider';

const fakeClient = (tag: string) => ({ tag }) as unknown as GoogleGenAI;

function okRunner(text: string): AgentModelRunner {
  return {
    groundedTurnProtocol: true,
    async generateTurn() {
      return {
        text,
        functionCalls: undefined,
        usage: { promptTokens: 1, outputTokens: 1, thinkingTokens: 0, totalTokens: 2 },
        modelUsed: 'm',
        providerAttempts: [],
      } as never;
    },
  };
}

function failingRunner(message: string): AgentModelRunner {
  return {
    groundedTurnProtocol: true,
    async generateTurn() {
      throw new Error(message);
    },
  };
}

test('runner principal rotaciona para a proxima chave em 402 e marca a esgotada', async () => {
  const dead = fakeClient('dead');
  const alive = fakeClient('alive');
  const byClient = new Map<GoogleGenAI, AgentModelRunner>([
    [dead, failingRunner('402 Your prepayment credits are depleted')],
    [alive, okRunner('ok')],
  ]);
  const runner = createRotatingGeminiModelRunner(fakeClient('default'), {
    resolveApiKeys: () => ['rot-dead-1', 'rot-alive-1'],
    createClientForKey: (key) => (key === 'rot-dead-1' ? dead : alive),
    createRunner: (client) => byClient.get(client)!,
  });
  const res = await runner.generateTurn({
    systemInstruction: 'x',
    contents: [],
    declarations: [],
  });
  assert.equal(res.text, 'ok');
  assert.equal(isGeminiApiKeyDepleted('rot-dead-1'), true);
  assert.equal(isGeminiApiKeyDepleted('rot-alive-1'), false);
});

test('erro nao classificavel (400) nao rotaciona nem marca a chave', async () => {
  const dead = fakeClient('dead');
  const alive = fakeClient('alive');
  let aliveCalls = 0;
  const aliveRunner = okRunner('ok');
  const origGenerate = aliveRunner.generateTurn.bind(aliveRunner);
  aliveRunner.generateTurn = async (req) => {
    aliveCalls += 1;
    return origGenerate(req);
  };
  const byClient = new Map<GoogleGenAI, AgentModelRunner>([
    [dead, failingRunner('400 invalid request')],
    [alive, aliveRunner],
  ]);
  const runner = createRotatingGeminiModelRunner(fakeClient('default'), {
    resolveApiKeys: () => ['rot-dead-2', 'rot-alive-2'],
    createClientForKey: (key) => (key === 'rot-dead-2' ? dead : alive),
    createRunner: (client) => byClient.get(client)!,
  });
  await assert.rejects(
    runner.generateTurn({ systemInstruction: 'x', contents: [], declarations: [] }),
    /400/,
  );
  assert.equal(aliveCalls, 0);
  assert.equal(isGeminiApiKeyDepleted('rot-dead-2'), false);
});

test('stream nao rotaciona depois de emitir texto', async () => {
  const dead = fakeClient('dead');
  const alive = fakeClient('alive');
  let aliveCalls = 0;
  const streamingDead: AgentModelRunner = {
    groundedTurnProtocol: true,
    async generateTurn() {
      throw new Error('unused');
    },
    async generateTurnStream(req) {
      req.onTextDelta?.('parcial');
      throw new Error('402 Your prepayment credits are depleted');
    },
  };
  const streamingAlive: AgentModelRunner = {
    groundedTurnProtocol: true,
    async generateTurn() {
      throw new Error('unused');
    },
    async generateTurnStream() {
      aliveCalls += 1;
      return okRunner('ok').generateTurn({
        systemInstruction: 'x',
        contents: [],
        declarations: [],
      });
    },
  };
  const byClient = new Map<GoogleGenAI, AgentModelRunner>([
    [dead, streamingDead],
    [alive, streamingAlive],
  ]);
  const runner = createRotatingGeminiModelRunner(fakeClient('default'), {
    resolveApiKeys: () => ['rot-dead-3', 'rot-alive-3'],
    createClientForKey: (key) => (key === 'rot-dead-3' ? dead : alive),
    createRunner: (client) => byClient.get(client)!,
  });
  await assert.rejects(
    runner.generateTurnStream!({
      systemInstruction: 'x',
      contents: [],
      declarations: [],
      onTextDelta: () => {},
    }),
    /402/,
  );
  assert.equal(aliveCalls, 0);
});

test('runner estruturado rotaciona em 429', async () => {
  const dead = fakeClient('dead');
  const alive = fakeClient('alive');
  const deadStructured: GutoStructuredRunner = {
    async generateStructured() {
      throw new Error('429 RESOURCE_EXHAUSTED');
    },
  };
  const aliveStructured: GutoStructuredRunner = {
    async generateStructured() {
      return { value: { ok: true }, text: '{"ok":true}', modelUsed: 'm', attempts: [] };
    },
  };
  const byClient = new Map<GoogleGenAI, GutoStructuredRunner>([
    [dead, deadStructured],
    [alive, aliveStructured],
  ]);
  const runner = createRotatingGeminiStructuredRunner(fakeClient('default'), {
    resolveApiKeys: () => ['rot-dead-4', 'rot-alive-4'],
    createClientForKey: (key) => (key === 'rot-dead-4' ? dead : alive),
    createRunner: (client) => byClient.get(client)!,
  });
  const res = await runner.generateStructured({ prompt: 'x', models: ['m1'] } as never);
  assert.deepEqual(res.value, { ok: true });
  assert.equal(isGeminiApiKeyDepleted('rot-dead-4'), true);
});
