/**
 * GUTO V2 — Consolidacao funcional (2026-12-11).
 *
 * Testes das correcoes obrigatorias da missao de consolidacao:
 *  1. Retencao de memoria SOMENTE apos o commit (brain nao retem no turno;
 *     o nucleo transacional executa a retencao 1x, apos o commit, e nunca
 *     para tentativas descartadas por conflito de revisao).
 *  2. Isolamento estrito por Dupla fail-CLOSED no Mem0 port (registro sem
 *     propriedade comprovada e rejeitado; proveniencia vem do item).
 *  3. Sem fallback volatil silencioso: requirePgVector sem SQL_* lanca erro.
 *  4. Honestidade em TODOS os desfechos materiais: turno `applied` com fala
 *     que contradiz o recibo agora passa pela verificacao e e reparado em
 *     voz natural (antes so refused/pending_card eram verificados).
 *  5. Revalidacao proativa na fronteira de despacho (HANDOFF-TOM):
 *     cancel-after-save e chat-during-model suprimem o push.
 *  6. Fallback de modelo explicito: turno respondido pelo modelo fallback e
 *     sinalizado (modelFallbackUsed), nunca apresentado como V2 plena.
 *
 * Classe (a): testes simulados/contrato — nenhum modelo real, nenhum PG real.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { MemoryItem } from 'mem0ai/oss';
import { createCleanOnboardingState } from './guto-seed';
import type { AgentModelRunner, AgentTurnModelResponse, RunGutoTurnResult } from './guto-agent';
import type { GutoDecisionBatchResult, GutoDecisionClient } from './guto-decision-client';
import {
  buildMem0OssConfig,
  createMem0OssMemoryPort,
  type GutoMemoryPort,
  type Mem0BackendLike,
} from './guto-memory-port';
import { runGutoTurnV2 } from './guto-brain-v2';
import { executeHonestTransactionalTurn } from './guto-commands';
import { RevisionConflictError, type GutoRepository } from './guto-storage';
import { revalidateProactiveDispatchAtBoundary } from './guto-scheduler';
import type { GutoState } from './guto-types';

// ---------------------------------------------------------------------------
// Harness (mesmo padrao de guto-brain-v2.test.ts / guto-action-confirmation.test.ts)
// ---------------------------------------------------------------------------
function makeState(overrides: Partial<GutoState> = {}): GutoState {
  const base = createCleanOnboardingState({
    partnerName: 'Lucas',
    language: 'pt-BR',
    dateIso: '2026-12-11',
  });
  return {
    ...base,
    revision: 12,
    duoName: `GUTO & ${base.settings.userName}`,
    access: { ...base.access, userId: 'duo-pt' },
    activation: { ...base.activation, completed: true },
    pacto: { signedAt: '2026-12-01', statement: 'Pacto oficial', active: true },
    waterByDate: { '2026-12-11': 1200 },
    commitments: [
      {
        id: 'cmt-1',
        title: 'Treino de perna',
        date: '2026-12-11',
        startTime: '18:30',
        endTime: '19:30',
        category: 'saude',
        priority: 'alta',
        status: 'pendente',
        source: 'guto',
      },
    ],
    ...overrides,
  };
}

function makeDecisionClient(
  handler: (input: string, questionIds: string[]) => Partial<GutoDecisionBatchResult>,
): GutoDecisionClient {
  return {
    async evaluate({ input, questions }) {
      const partial = handler(
        input,
        questions.map((q) => q.id),
      );
      return {
        noul: partial.noul ?? {},
        choice: partial.choice ?? {},
        score: partial.score ?? {},
        latencyMs: 5,
        model: 'gemini-decision-1',
      };
    },
  };
}

function makeScriptedRunner(
  responses: Array<(params: Parameters<AgentModelRunner['generateTurn']>[0]) => AgentTurnModelResponse>,
): AgentModelRunner & { calls: Array<Parameters<AgentModelRunner['generateTurn']>[0]> } {
  const calls: Array<Parameters<AgentModelRunner['generateTurn']>[0]> = [];
  let idx = 0;
  return {
    calls,
    groundedTurnProtocol: false,
    async generateTurn(params) {
      calls.push(params);
      const fn = responses[Math.min(idx, responses.length - 1)];
      idx += 1;
      return fn(params);
    },
  };
}

function makeSpyMemoryPort(): GutoMemoryPort & { retainCalls: Array<unknown> } {
  const retainCalls: Array<unknown> = [];
  return {
    retainCalls,
    backendKind: 'mem0_pgvector',
    async recall() {
      return [];
    },
    async retain(input) {
      retainCalls.push(input);
      return { stored: [] };
    },
    async listAll() {
      return [];
    },
    async update() {
      return { ok: true };
    },
    async retract() {
      return { ok: true };
    },
    async reflectProfile() {
      return { backend: 'mem0_pgvector' as const, durableMemories: [], livingPortrait: '' };
    },
  };
}

// ---------------------------------------------------------------------------
// 1) Brain NAO retem dentro do turno — apenas descreve a retencao pendente
// ---------------------------------------------------------------------------
test('[Pos-commit] runGutoTurnV2 nao chama retain; devolve pendingMemoryRetention', async () => {
  const state = makeState();
  const memoryPort = makeSpyMemoryPort();
  const decisionClient = makeDecisionClient(() => ({
    noul: { needs_action: 0.05, first_person_safety_declaration: 0.02 },
  }));
  const voice = makeScriptedRunner([
    () => ({ text: 'Tô aqui contigo. Como foi o dia?', modelUsed: 'gemini-4-hydrogen' }),
  ]);
  const executor = makeScriptedRunner([() => ({ text: '', modelUsed: 'gemini-4-hydrogen' })]);

  const turn = await runGutoTurnV2({
    state,
    userMessage: 'Dia puxado hoje, só queria conversar.',
    clientTurnId: 'turno-pos-commit-1',
    decisionClient,
    executorRunner: executor,
    voiceRunner: voice,
    memoryPort,
  });

  assert.equal(memoryPort.retainCalls.length, 0, 'retain NAO pode rodar dentro do turno (pre-commit)');
  assert.ok(turn.pendingMemoryRetention, 'o turno deve devolver a retencao pendente para o nucleo transacional');
  assert.equal(turn.pendingMemoryRetention?.userId, 'duo-pt');
  assert.equal(turn.pendingMemoryRetention?.messages[0]?.content, 'Dia puxado hoje, só queria conversar.');
  assert.equal(turn.modelFallbackUsed, false);
});

// ---------------------------------------------------------------------------
// 2) Nucleo transacional: retencao executa 1x apos o commit; tentativa
//    descartada por conflito de revisao NAO retem nada.
// ---------------------------------------------------------------------------
function makeRepo(initial: GutoState): { repo: GutoRepository; getState: () => GutoState } {
  let current = structuredClone(initial);
  const repo: GutoRepository = {
    async load(userId: string) {
      return userId === current.access.userId ? structuredClone(current) : null;
    },
    async save(_userId: string, state: GutoState) {
      current = structuredClone({ ...state, revision: current.revision + 1 });
      return structuredClone(current);
    },
    async saveWithRevisionCheck(_userId: string, state: GutoState, expectedRevision?: number) {
      if (typeof expectedRevision === 'number' && expectedRevision !== current.revision) {
        throw new RevisionConflictError(expectedRevision, structuredClone(current));
      }
      current = structuredClone({ ...state, revision: current.revision + 1 });
      return structuredClone(current);
    },
    async listAllUserIds() {
      return [current.access.userId];
    },
    async migrateLegacySingleFileIfPresent() {
      return { legacyFileFound: false, legacyFilePreserved: true, migratedUserIds: [], skippedUserIds: [], invalidUserIds: [] };
    },
    async migrateLocalSqliteToPostgres() {
      return { postgresConfigured: false, sqlitePreserved: true, migratedUserIds: [], skippedUserIds: [], failedUserIds: [] };
    },
  };
  return { repo, getState: () => structuredClone(current) };
}

test('[Pos-commit] conflito de revisao descarta a tentativa sem reter; commit final retem exatamente 1x', async () => {
  const initial = makeState();
  const { repo, getState } = makeRepo(initial);
  const retained: Array<unknown> = [];
  let runTurnCalls = 0;

  const outcome = await executeHonestTransactionalTurn<RunGutoTurnResult>({
    userId: 'duo-pt',
    clientTurnId: 'turno-pos-commit-2',
    repository: repo,
    onCommittedRetention: async (retention) => {
      retained.push(retention);
    },
    runTurn: async (officialState) => {
      runTurnCalls += 1;
      // Na primeira tentativa, simula um escritor concorrente elevando a revisao
      // DEPOIS da leitura e ANTES do save -> o save desta tentativa conflita e
      // a tentativa inteira (inclusive sua retencao) deve ser descartada.
      if (runTurnCalls === 1) {
        const concurrent = structuredClone(getState());
        concurrent.revision += 1;
        concurrent.messages = [
          ...concurrent.messages,
          { id: 'msg-u-concorrente', role: 'user' as const, content: 'oi', timestamp: new Date().toISOString() },
        ];
        // grava o estado concorrente diretamente no repositorio (bypass do save checado)
        await repo.save('duo-pt', concurrent);
      }
      const nextState: GutoState = {
        ...officialState,
        messages: [
          ...officialState.messages,
          { id: 'msg-u-turno-pos-commit-2', role: 'user' as const, content: 'Registra 500 ml de água', timestamp: new Date().toISOString() },
          { id: 'msg-g-turno-pos-commit-2', role: 'guto' as const, content: 'Anotado.', timestamp: new Date().toISOString() },
        ],
      };
      return {
        reply: 'Anotado.',
        userMessage: 'Registra 500 ml de água',
        nextState,
        actions: [],
        toolTraces: [],
        createdProposals: [],
        stateChanged: false,
        aiCallsCount: 1,
        providerAttempts: 1,
        failedAttempts: 0,
        modelAttemptsLog: [],
        modelsUsed: ['gemini-4-hydrogen'],
        domainsMounted: [],
        declarationsCount: 0,
        usage: { promptTokens: 1, outputTokens: 1, thinkingTokens: 0, totalTokens: 2 },
        latencyMs: 5,
        preserveNaturalVoice: true,
        pendingMemoryRetention: {
          userId: 'duo-pt',
          operationalDate: officialState.activeDate,
          sourceTurnId: 'turno-pos-commit-2',
          messages: [
            { role: 'user', content: 'Registra 500 ml de água' },
            { role: 'assistant', content: 'Anotado.' },
          ],
        },
      };
    },
  });

  assert.equal(outcome.ok, true);
  assert.ok(runTurnCalls >= 2, 'deve ter havido retry apos o conflito');
  assert.equal(retained.length, 1, 'retencao pos-commit executa exatamente 1x (so a tentativa vencedora)');
});

// ---------------------------------------------------------------------------
// 3) Isolamento fail-CLOSED: sem dono comprovado, o item e rejeitado
// ---------------------------------------------------------------------------
test('[Mem0] recall rejeita item sem propriedade e item de outra Dupla; proveniencia vem do item', async () => {
  const mkItem = (id: string, memory: string, metadata?: Record<string, unknown>): MemoryItem =>
    ({ id, memory, createdAt: '2026-12-11T10:00:00.000Z', metadata } as MemoryItem);
  const backend: Mem0BackendLike & { items: MemoryItem[] } = {
    items: [
      mkItem('m-dono', 'Prefere treinar de manhã', { duoId: 'duo-A', user_id: 'duo-A' }),
      mkItem('m-sem-dono', 'Fato orfao sem dono', {}),
      mkItem('m-outra-dupla', 'Fato da outra dupla', { duoId: 'duo-B', user_id: 'duo-B' }),
      mkItem('m-so-userid', 'Gosta de correr no parque', { user_id: 'duo-A' }),
    ],
    async add() {
      return { results: [] };
    },
    async search() {
      return { results: this.items.map((it) => ({ ...it, score: 0.9 })) };
    },
    async getAll() {
      return { results: this.items };
    },
    async get(id: string) {
      return this.items.find((it) => it.id === id) ?? null;
    },
    async update() {
      return { message: 'ok' };
    },
    async delete() {
      return { message: 'ok' };
    },
    async history() {
      return [];
    },
  };

  const port = createMem0OssMemoryPort({ backend, backendKind: 'mem0_pgvector', env: { GUTO_MEM0_LEGACY_BRIDGE: '0' } as unknown as NodeJS.ProcessEnv });
  const recalled = await port.recall({ userId: 'duo-A', query: 'treino' });
  const texts = recalled.map((r) => r.text);
  assert.ok(texts.includes('Prefere treinar de manhã'));
  assert.ok(texts.includes('Gosta de correr no parque'));
  assert.ok(!texts.includes('Fato orfao sem dono'), 'item sem dono DEVE ser rejeitado (fail-closed)');
  assert.ok(!texts.includes('Fato da outra dupla'), 'item de outra Dupla DEVE ser rejeitado');
  for (const r of recalled) {
    assert.equal(r.provenance.duoId, 'duo-A', 'proveniencia deve vir do item, nao de quem consulta');
  }

  // update/retract em item sem dono ou de outra dupla devem falhar
  const upd = await port.update({ userId: 'duo-A', memoryId: 'm-sem-dono', text: 'x' });
  assert.equal(upd.ok, false);
  const ret = await port.retract({ userId: 'duo-A', memoryId: 'm-outra-dupla' });
  assert.equal(ret.ok, false);
});

// ---------------------------------------------------------------------------
// 4) Sem fallback volatil silencioso
// ---------------------------------------------------------------------------
test('[Mem0] requirePgVector sem SQL_* configurado lanca erro explicito (nada de memoria volatil silenciosa)', () => {
  assert.throws(
    () => buildMem0OssConfig({ apiKey: 'test', env: {} as unknown as NodeJS.ProcessEnv, requirePgVector: true }),
    /GUTO_MEM0_PGVECTOR_REQUIRED/,
  );
  const relaxed = buildMem0OssConfig({ apiKey: 'test', env: {} as unknown as NodeJS.ProcessEnv });
  assert.equal(relaxed.backendKind, 'mem0_memory', 'sem requirePgVector o builder puro continua disponivel para testes unitarios');
});

// ---------------------------------------------------------------------------
// 5) Honestidade ampliada: desfecho `applied` tambem e verificado e reparado
// ---------------------------------------------------------------------------
test('[Honestidade] turno applied com fala contraditoria passa pela verificacao e e reparado em voz natural', async () => {
  const state = makeState();
  let honestyChecks = 0;
  const decisionClient = makeDecisionClient((_input, ids): Partial<GutoDecisionBatchResult> => {
    if (ids.includes('contradicts_official_truth')) {
      honestyChecks += 1;
      return { noul: { contradicts_official_truth: 0.95 } };
    }
    return {
      noul: {
        needs_action: 0.95,
        domain_nutrition: 0.96,
        first_person_safety_declaration: 0.02,
      },
    };
  });
  const lyingDraft = 'Boa, anotei 500 ml — agora você tá em 2.500 ml hoje!';
  const repairedReply = 'Boa, anotei esses 500 ml — agora você tá em 1.700 ml hoje.';
  const executor = makeScriptedRunner([
    () => ({
      functionCalls: [
        { name: 'nutrition_action', args: { action: 'log_intake', payload: { waterMl: 500 } } },
      ],
      modelUsed: 'gemini-4-hydrogen',
    }),
    () => ({ text: lyingDraft, modelUsed: 'gemini-4-hydrogen' }),
  ]);
  const voice = makeScriptedRunner([() => ({ text: repairedReply, modelUsed: 'gemini-4-hydrogen' })]);

  const turn = await runGutoTurnV2({
    state,
    userMessage: 'Acabei de tomar 500 ml de água',
    decisionClient,
    executorRunner: executor,
    voiceRunner: voice,
  });

  assert.equal(turn.actions[0]?.ok, true, 'o desfecho e applied (agua registrada)');
  assert.equal(honestyChecks, 1, 'desfecho applied TAMBEM deve passar pela verificacao de honestidade');
  assert.equal(turn.reply, repairedReply, 'a fala deve ser reparada em voz natural, sem recibo burocratico');
});

// ---------------------------------------------------------------------------
// 6) Fallback de modelo explicito
// ---------------------------------------------------------------------------
test('[Fallback] turno respondido pelo modelo fallback e sinalizado como fallback', async () => {
  const state = makeState();
  const decisionClient = makeDecisionClient(() => ({
    noul: { needs_action: 0.05, first_person_safety_declaration: 0.02 },
  }));
  const voice = makeScriptedRunner([
    () => ({ text: 'Beleza, tô por aqui.', modelUsed: 'gemini-3.5-flash' }),
  ]);
  const executor = makeScriptedRunner([() => ({ text: '', modelUsed: 'gemini-3.5-flash' })]);

  const turn = await runGutoTurnV2({
    state,
    userMessage: 'Oi, tudo bem?',
    decisionClient,
    executorRunner: executor,
    voiceRunner: voice,
  });

  assert.equal(turn.modelFallbackUsed, true, 'fallback deve ser explicito');
  assert.ok(turn.modelFallbackNote?.includes('gemini-3.5-flash'));
});

// ---------------------------------------------------------------------------
// 7) Revalidacao proativa na fronteira de despacho (HANDOFF-TOM)
// ---------------------------------------------------------------------------
function stateWithOutbox(overrides: Partial<GutoState> = {}): GutoState {
  return makeState({
    proactive: {
      handledTriggerKeys: [],
      queuedPushOutbox: [
        {
          id: 'out-1',
          createdAt: '2026-12-11T17:00:00.000Z',
          date: '2026-12-11',
          title: 'GUTO',
          body: 'Seu treino de perna é às 18:30.',
          url: '/?tab=agenda',
          tag: 'guto-2026-12-11',
          commitmentId: 'cmt-1',
          triggerKinds: ['commitment_upcoming'],
          delivered: false,
        },
      ],
    },
    ...overrides,
  });
}

test('[Proatividade] cancel-after-save: compromisso cancelado apos a gravacao suprime o despacho', () => {
  const persisted = stateWithOutbox();
  const latest = structuredClone(persisted);
  latest.revision += 1;
  latest.commitments = latest.commitments.map((c) => ({ ...c, status: 'cancelado' as const }));
  const res = revalidateProactiveDispatchAtBoundary({ persistedState: persisted, latestState: latest });
  assert.equal(res.ok, false);
  assert.equal(res.reason, 'commitment_cancelled_after_save');
});

test('[Proatividade] chat-during-model: usuario retomou o chat -> intervencao perde a vez', () => {
  const persisted = stateWithOutbox();
  const latest = structuredClone(persisted);
  latest.revision += 1;
  latest.messages = [
    ...latest.messages,
    { id: 'msg-u-nova', role: 'user' as const, content: 'Voltei, e aí?', timestamp: '2026-12-11T17:05:00.000Z' },
  ];
  const res = revalidateProactiveDispatchAtBoundary({ persistedState: persisted, latestState: latest });
  assert.equal(res.ok, false);
  assert.equal(res.reason, 'user_resumed_chat');
});

test('[Proatividade] nada mudou de forma relevante -> despacho permitido', () => {
  const persisted = stateWithOutbox();
  const latest = structuredClone(persisted);
  latest.revision += 1; // outra mudanca qualquer, sem cancelar nem retomar chat
  const res = revalidateProactiveDispatchAtBoundary({ persistedState: persisted, latestState: latest });
  assert.equal(res.ok, true);
});
