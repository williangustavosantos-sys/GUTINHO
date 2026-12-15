/**
 * GUTO Beta 1 — Regressao P5: fato pessoal pedido explicitamente NAO era gravado.
 *
 * Causa raiz: record_relational_memory existia como capacidade, mas nao constava
 * de nenhum mapa canonico V2 (DUO_PROFILE_ACTION_MAP), a atencao nao contemplava
 * "usuario pede para guardar fato pessoal" e o diagnostico de retencao Mem0
 * pos-commit descartava o retorno de retain() (stored:[] era invisivel).
 *
 * Estes testes usam runners falsos deterministicos (mesmo harness de
 * guto-v2-consolidacao.test.ts / guto-v2-continuity-fixes.test.ts):
 *  (a) pedido explicito de guardar fato pessoal alcanca record_relational_memory
 *      via duo_profile_action e o fato aparece em state.memories commitado;
 *  (b) memoryRetention carrega storedCount/skippedReason do retain espião,
 *      inclusive stored:[] com skippedReason (nao pode ser invisivel);
 *  (c) fato operacional comum (alergia em 1a pessoa) segue pelo caminho existente.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createCleanOnboardingState } from './guto-seed';
import type { AgentModelRunner, AgentTurnModelResponse, RunGutoTurnResult } from './guto-agent';
import type { GutoDecisionBatchResult, GutoDecisionClient } from './guto-decision-client';
import type { GutoMemoryPort } from './guto-memory-port';
import {
  dispatchCanonicalV2Action,
  runGutoTurnV2,
  selectCanonicalDeclarationsForAttention,
  type TurnAttentionDecision,
} from './guto-brain-v2';
import { executeHonestTransactionalTurn } from './guto-commands';
import { RevisionConflictError, type GutoRepository } from './guto-storage';
import type { GutoState } from './guto-types';

// ---------------------------------------------------------------------------
// Harness
// ---------------------------------------------------------------------------
function makeState(overrides: Partial<GutoState> = {}): GutoState {
  const base = createCleanOnboardingState({
    partnerName: 'Lucas',
    language: 'pt-BR',
    dateIso: '2026-12-14',
  });
  return {
    ...base,
    revision: 7,
    duoName: `GUTO & ${base.settings.userName}`,
    access: { ...base.access, userId: 'duo-beta1' },
    activation: { ...base.activation, completed: true },
    pacto: { signedAt: '2026-12-01', statement: 'Pacto oficial', active: true },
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

function makeSpyMemoryPort(
  retainResult: { stored: Array<never>; skippedReason?: string } = { stored: [] },
): GutoMemoryPort & { retainCalls: Array<unknown> } {
  const retainCalls: Array<unknown> = [];
  return {
    retainCalls,
    backendKind: 'mem0_pgvector',
    async recall() {
      return [];
    },
    async retain(input) {
      retainCalls.push(input);
      return retainResult as never;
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
// (a) Pedido explicito de guardar fato pessoal -> record_relational_memory
// ---------------------------------------------------------------------------
test('[Beta1-P5] atencao de memoria explicita monta duo_profile_action e o dispatch grava em state.memories', async () => {
  const state = makeState();
  const attention: TurnAttentionDecision = {
    needsAction: true,
    domains: { workout: false, nutrition: false, schedule: false, statusSafety: false },
    readViews: [],
    firstPersonSafetyDeclaration: false,
    explicitCompletedLog: false,
    explicitMemoryRequest: true,
    rawProbabilities: { needs_action: 0.95, explicit_memory_request: 0.97 },
    latencyMs: 5,
  };

  const declarations = selectCanonicalDeclarationsForAttention(attention);
  assert.ok(
    declarations.some((d) => d.name === 'duo_profile_action'),
    'duo_profile_action deve ser montada quando a atencao indica pedido explicito de memoria',
  );

  const outcome = await dispatchCanonicalV2Action({
    state,
    toolName: 'duo_profile_action',
    args: {
      action: 'record_relational_memory',
      payload: {
        category: 'preferencia',
        content: 'Codinome do usuário: Falcão Azul',
        permanence: 'permanent',
      },
    },
    attention,
    userId: 'duo-beta1',
    userMessage: 'Meu codinome é Falcão Azul. Guarda isso na sua memória.',
    mode: 'chat',
  });

  assert.equal(outcome.ok, true);
  assert.equal(outcome.underlyingToolName, 'record_relational_memory');
  assert.ok(
    outcome.nextState.memories.some((m) => m.content.includes('Falcão Azul')),
    'o fato deve estar em state.memories apos o dispatch canonico',
  );
});

test('[Beta1-P5] turno V2 completo com pedido explicito commita o fato em state.memories', async () => {
  const initial = makeState();
  const { repo, getState } = makeRepo(initial);

  let sawMemoryQuestion = false;
  const decisionClient = makeDecisionClient((_input, questionIds) => {
    if (questionIds.includes('explicit_memory_request')) sawMemoryQuestion = true;
    return {
      noul: {
        needs_action: 0.95,
        explicit_memory_request: 0.97,
        domain_status_safety: 0.9,
        first_person_safety_declaration: 0.02,
      },
    };
  });

  const executor = makeScriptedRunner([
    ({ declarations }) => {
      assert.ok(
        declarations.some((d) => d.name === 'duo_profile_action'),
        'duo_profile_action deve estar entre as declaracoes do executor',
      );
      return {
        functionCalls: [
          {
            name: 'duo_profile_action',
            args: {
              action: 'record_relational_memory',
              payload: {
                category: 'preferencia',
                content: 'Codinome do usuário: Falcão Azul',
                permanence: 'permanent',
              },
            },
          },
        ],
        modelUsed: 'gemini-4-hydrogen',
      };
    },
    () => ({
      text: 'Guardei, Falcão Azul. Não esqueço.',
      modelUsed: 'gemini-4-hydrogen',
    }),
  ]);
  const voice = makeScriptedRunner([() => ({ text: 'unused', modelUsed: 'gemini-4-hydrogen' })]);

  const outcome = await executeHonestTransactionalTurn({
    userId: 'duo-beta1',
    clientTurnId: 'turno-beta1-falcao',
    repository: repo,
    runTurn: (officialState, cbs) =>
      runGutoTurnV2({
        state: officialState,
        userMessage: 'Meu codinome é Falcão Azul. Guarda isso na sua memória.',
        clientTurnId: 'turno-beta1-falcao',
        decisionClient,
        executorRunner: executor,
        voiceRunner: voice,
        memoryPort: makeSpyMemoryPort(),
        onToolAction: cbs.onToolAction,
        onTextDelta: cbs.onTextDelta,
      }),
  });

  assert.equal(outcome.ok, true);
  assert.equal(outcome.persisted, true);
  assert.ok(sawMemoryQuestion, 'a pergunta explicit_memory_request deve ser feita a atencao');
  assert.ok(
    outcome.state.memories.some((m) => m.content.includes('Falcão Azul')),
    'o fato deve aparecer em state.memories no estado retornado',
  );
  assert.ok(
    getState().memories.some((m) => m.content.includes('Falcão Azul')),
    'o fato deve aparecer em state.memories no estado COMMITADO do repositorio',
  );
});

// ---------------------------------------------------------------------------
// (b) Diagnostico honesto de retencao pos-commit
// ---------------------------------------------------------------------------
function makeMinimalTurnResult(state: GutoState): RunGutoTurnResult {
  const nextState: GutoState = {
    ...state,
    messages: [
      ...state.messages,
      { id: 'msg-u-diag', role: 'user' as const, content: 'Meu codinome é Falcão Azul. Guarda isso.', timestamp: new Date().toISOString() },
      { id: 'msg-g-diag', role: 'guto' as const, content: 'Guardei.', timestamp: new Date().toISOString() },
    ],
  };
  return {
    reply: 'Guardei.',
    userMessage: 'Meu codinome é Falcão Azul. Guarda isso.',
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
      userId: 'duo-beta1',
      operationalDate: state.activeDate,
      sourceTurnId: 'turno-diag',
      messages: [
        { role: 'user', content: 'Meu codinome é Falcão Azul. Guarda isso.' },
        { role: 'assistant', content: 'Guardei.' },
      ],
    },
  } as RunGutoTurnResult;
}

test('[Beta1-P5] memoryRetention expoe stored:[] com skippedReason (nada de sucesso silencioso)', async () => {
  const initial = makeState();
  const { repo } = makeRepo(initial);

  const outcome = await executeHonestTransactionalTurn<RunGutoTurnResult>({
    userId: 'duo-beta1',
    clientTurnId: 'turno-diag-vazio',
    repository: repo,
    onCommittedRetention: async () => ({
      stored: [],
      skippedReason: 'no_durable_fact_extracted',
    }),
    runTurn: async (officialState) => makeMinimalTurnResult(officialState),
  });

  assert.equal(outcome.ok, true);
  assert.equal(outcome.memoryRetention?.attempted, true);
  assert.equal(outcome.memoryRetention?.ok, true, 'ok segue significando apenas "sem excecao"');
  assert.equal(outcome.memoryRetention?.storedCount, 0);
  assert.equal(outcome.memoryRetention?.skippedReason, 'no_durable_fact_extracted');
});

test('[Beta1-P5] memoryRetention expoe storedCount quando a retencao grava de fato', async () => {
  const initial = makeState();
  const { repo } = makeRepo(initial);

  const outcome = await executeHonestTransactionalTurn<RunGutoTurnResult>({
    userId: 'duo-beta1',
    clientTurnId: 'turno-diag-gravou',
    repository: repo,
    onCommittedRetention: async () => ({
      stored: [{ id: 'm-1' }, { id: 'm-2' }] as never[],
    }),
    runTurn: async (officialState) => makeMinimalTurnResult(officialState),
  });

  assert.equal(outcome.memoryRetention?.storedCount, 2);
  assert.equal(outcome.memoryRetention?.skippedReason, undefined);
});

// ---------------------------------------------------------------------------
// (c) Nao-regressao: alergia em 1a pessoa pelo caminho existente
// ---------------------------------------------------------------------------
test('[Beta1-P5] alergia em 1a pessoa continua pelo safety_action existente', async () => {
  const state = makeState();
  const decisionClient = makeDecisionClient(() => ({
    noul: {
      needs_action: 0.95,
      domain_nutrition: 0.95,
      domain_status_safety: 0.9,
      first_person_safety_declaration: 0.97,
    },
  }));

  const executor = makeScriptedRunner([
    ({ declarations }) => {
      assert.ok(
        declarations.some((d) => d.name === 'safety_action'),
        'safety_action deve estar montada para declaracao de seguranca em 1a pessoa',
      );
      return {
        functionCalls: [
          {
            name: 'safety_action',
            args: {
              action: 'record_food_restriction',
              payload: {
                factType: 'FOOD_CONSTRAINT',
                canonicalKey: 'amendoim',
                summary: 'Alergia a amendoim',
              },
            },
          },
        ],
        modelUsed: 'gemini-4-hydrogen',
      };
    },
    () => ({
      text: 'Anotado: alergia a amendoim registrada e dieta protegida.',
      modelUsed: 'gemini-4-hydrogen',
    }),
  ]);
  const voice = makeScriptedRunner([() => ({ text: 'unused', modelUsed: 'gemini-4-hydrogen' })]);

  const turn = await runGutoTurnV2({
    state,
    userMessage: 'Tenho alergia a amendoim.',
    decisionClient,
    executorRunner: executor,
    voiceRunner: voice,
    memoryPort: makeSpyMemoryPort(),
  });

  assert.ok(
    turn.actions.some((a) => a.ok),
    'a acao de seguranca existente deve executar com sucesso',
  );
  assert.ok(
    JSON.stringify(turn.nextState).includes('amendoim'),
    'a restricao deve constar no estado oficial apos o turno',
  );
});
