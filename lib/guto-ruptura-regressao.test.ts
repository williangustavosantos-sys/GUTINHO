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

// ============================================================================
// CONTINUACAO DA RUPTURA (2026-12-12) — P1: tentativas de acao invalidas
// evitaveis (bateria real: argumento obrigatorio omitido + portao de prontidao
// de seguranca descoberto so na recusa). Regressoes estruturais, sem filtro de
// palavras e sem decorar cenario.
// ============================================================================
import { runGutoTurnV2 } from './guto-brain-v2';
import { createCleanOnboardingState } from './guto-seed';
import type { AgentModelRunner } from './guto-agent';
import type { GutoState } from './guto-types';

test('ruptura cont. P1: declaracoes canonicas carregam o contrato de payload gerado das capacidades reais', async () => {
  const state = createInitialGutoState('2026-12-11');
  const attention = await evaluateTurnAttention({
    state,
    userMessage: 'Quero ajustar meu treino e minha dieta de hoje.',
    decisionClient: decisionClientWith({
      needs_action: 0.95,
      domain_workout: 0.95,
      domain_nutrition: 0.95,
      domain_schedule: 0.95,
    }),
  });
  const declarations = selectCanonicalDeclarationsForAttention(attention);
  const byName = new Map(declarations.map((d) => [d.name, d]));
  const payloadDescription = (name: string): string => {
    const decl = byName.get(name);
    assert.ok(decl, `declaracao ${name} deve estar montada`);
    const params = decl.parameters as unknown as {
      properties?: Record<string, { description?: string }>;
    };
    return params.properties?.payload?.description ?? '';
  };

  const workout = payloadDescription('workout_action');
  assert.ok(workout.includes('PAYLOAD CONTRACT PER ACTION'));
  assert.ok(workout.includes('complete_mission'));
  assert.ok(workout.includes('outcome (REQUIRED)'));
  assert.ok(workout.includes('evaluate_progression'));
  assert.ok(workout.includes('exerciseName (REQUIRED)'));
  assert.ok(workout.includes('propose_weekly_change'));
  assert.ok(workout.includes('dayOfWeek (REQUIRED)'));

  const nutrition = payloadDescription('nutrition_action');
  assert.ok(nutrition.includes('substitute_food'));
  assert.ok(nutrition.includes('originalFood (REQUIRED)'));
  assert.ok(nutrition.includes('substituteFood (REQUIRED)'));

  const schedule = payloadDescription('schedule_action');
  assert.ok(schedule.includes('cancel_or_reschedule'));
});

function makeCapturingRunner(captured: { systemInstruction?: string }): AgentModelRunner {
  return {
    groundedTurnProtocol: false,
    async generateTurn(params) {
      captured.systemInstruction = params.systemInstruction;
      return { text: 'Beleza, anotado por aqui.', modelUsed: 'gemini-4-hydrogen' };
    },
  };
}

function makeP1State(physical: 'pending_confirmation' | 'confirmed'): GutoState {
  const base = createCleanOnboardingState({
    partnerName: 'Rafael',
    language: 'pt-BR',
    dateIso: '2026-12-11',
  });
  return {
    ...base,
    revision: 3,
    duoName: `GUTO & ${base.settings.userName}`,
    access: { ...base.access, userId: 'duo-p1-regressao' },
    activation: { ...base.activation, completed: true },
    pacto: { signedAt: '2026-12-01', statement: 'Pacto oficial', active: true },
    safetyReadiness: { physical, food: 'confirmed' },
  };
}

test('ruptura cont. P1: brief do executor expoe prontidao fisica pendente ANTES da chamada (sem queimar tentativa no portao)', async () => {
  const captured: { systemInstruction?: string } = {};
  const runner = makeCapturingRunner(captured);
  await runGutoTurnV2({
    state: makeP1State('pending_confirmation'),
    userMessage: 'Terminei o treino de hoje, fiz tudo.',
    decisionClient: decisionClientWith({
      needs_action: 0.95,
      domain_workout: 0.95,
      explicit_completed_log: 0.9,
    }),
    executorRunner: runner,
    voiceRunner: runner,
  });
  assert.ok(
    (captured.systemInstruction ?? '').includes('PHYSICAL SAFETY READINESS: NOT CONFIRMED'),
    'o executor deve saber do portao de prontidao antes de chamar workout_action',
  );
});

test('ruptura cont. P1 (controle): prontidao fisica confirmada nao injeta o aviso do portao', async () => {
  const captured: { systemInstruction?: string } = {};
  const runner = makeCapturingRunner(captured);
  await runGutoTurnV2({
    state: makeP1State('confirmed'),
    userMessage: 'Terminei o treino de hoje, fiz tudo.',
    decisionClient: decisionClientWith({
      needs_action: 0.95,
      domain_workout: 0.95,
      explicit_completed_log: 0.9,
    }),
    executorRunner: runner,
    voiceRunner: runner,
  });
  assert.ok(
    !(captured.systemInstruction ?? '').includes('PHYSICAL SAFETY READINESS: NOT CONFIRMED'),
    'com prontidao confirmada, nenhum aviso de portao deve aparecer',
  );
});

// ============================================================================
// CONTINUACAO DA RUPTURA (2026-12-12) — P4: o add() real do Mem0 OSS nao
// devolve metadata de posse na resposta; o retain reportava stored=[] mesmo
// com as linhas gravadas (provado em SQL). A confirmacao passa a ser feita
// pela leitura do payload armazenado, mantendo o isolamento fail-closed.
// ============================================================================
import { createMem0OssMemoryPort } from './guto-memory-port';

test('ruptura cont. P4: retain confirma a gravacao pelo payload armazenado quando o add() nao devolve metadata', async () => {
  const items: Array<{
    id: string;
    memory: string;
    metadata: Record<string, unknown>;
    createdAt: string;
  }> = [];
  let seq = 0;
  const backend = {
    async add(
      messages: string | Array<{ role: string; content: string }>,
      config: { userId?: string; metadata?: Record<string, unknown> },
    ) {
      const text =
        typeof messages === 'string'
          ? messages
          : messages.map((m) => m.content).join(' ');
      const id = `real-sdk-${++seq}`;
      items.push({
        id,
        memory: text,
        metadata: { ...(config.metadata ?? {}), user_id: config.userId },
        createdAt: new Date().toISOString(),
      });
      // O SDK OSS real devolve os itens do add() SEM metadata de posse:
      return { results: [{ id, memory: text }] };
    },
    async search() {
      return { results: [] };
    },
    async getAll() {
      return { results: items };
    },
    async get(id: string) {
      return items.find((i) => i.id === id) ?? null;
    },
    async update() {
      return { message: 'ok' };
    },
    async delete(id: string) {
      const ix = items.findIndex((i) => i.id === id);
      if (ix >= 0) items.splice(ix, 1);
      return { message: 'ok' };
    },
    async history() {
      return [];
    },
  } as unknown as Mem0BackendLike;

  const port = createMem0OssMemoryPort({
    backend,
    backendKind: 'mem0_pgvector',
    env: { GUTO_MEM0_LEGACY_BRIDGE: '0' } as unknown as NodeJS.ProcessEnv,
  });
  const res = await port.retain({
    userId: 'duo-p4-regressao',
    operationalDate: '2026-12-12',
    sourceTurnId: 'legacy-migration:leg-1',
    messages: [{ role: 'user', content: 'Fato migrado de teste.' }],
    infer: false,
  });
  assert.equal(res.stored.length, 1);
  assert.equal(res.stored[0].text, 'Fato migrado de teste.');
});

// ============================================================================
// CONTINUACAO DA RUPTURA (2026-12-12) — P2: o cliente da Decisions API
// serializava o criteria de perguntas score como mapa-objeto; a API real o
// rejeita (HTTP 400) e TODA avaliacao proativa V2 morria em silencio no
// scheduler. Regressao com fetch stubado: o corpo enviado deve carregar o
// array puro de niveis, e a resposta score deve ser interpretada.
// ============================================================================
import { createGeminiDecisionClient } from './guto-decision-client';

test('ruptura cont. P2: criteria de score vai como array de niveis (formato real da Decisions API)', async () => {
  const originalFetch = globalThis.fetch;
  const captured: {
    body: { questions?: Record<string, { type?: string; criteria?: unknown }> } | null;
  } = { body: null };
  globalThis.fetch = (async (_url: unknown, init: { body: string }) => {
    captured.body = JSON.parse(init.body);
    return {
      ok: true,
      status: 200,
      json: async () => ({
        answers: {
          helpfulness: {
            score: 3.4,
            confidence: 0.8,
            probabilities: { '0': 0.05, '1': 0.1, '2': 0.15, '3': 0.4, '4': 0.3 },
          },
        },
      }),
      text: async () => '',
    } as Response;
  }) as typeof fetch;
  try {
    const client = createGeminiDecisionClient('test-key');
    const rubric = ['0: ruim', '1: fraco', '2: medio', '3: bom', '4: excelente'];
    const res = await client.evaluate({
      input: 'teste',
      questions: [{ id: 'helpfulness', kind: 'score', question: 'Quao util seria?', criteria: rubric }],
    });
    assert.deepEqual(captured.body?.questions?.helpfulness?.criteria, rubric);
    assert.equal(captured.body?.questions?.helpfulness?.type, 'score');
    assert.equal(res.score.helpfulness?.score, 3.4);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
