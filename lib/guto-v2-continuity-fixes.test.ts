import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { MemoryItem } from 'mem0ai/oss';
import { createCleanOnboardingState } from './guto-seed';
import type { AgentModelRunner, AgentTurnModelResponse } from './guto-agent';
import {
  createGeminiDecisionClient,
  type GutoDecisionBatchResult,
  type GutoDecisionClient,
} from './guto-decision-client';
import {
  buildMem0OssConfig,
  createMem0OssMemoryPort,
  type Mem0BackendLike,
} from './guto-memory-port';
import { runGutoTurnV2, runProactiveCheckV2 } from './guto-brain-v2';
import { executeHonestTransactionalTurn } from './guto-commands';
import { revalidateProactiveDispatchAtBoundary } from './guto-scheduler';
import { RevisionConflictError, type GutoRepository } from './guto-storage';
import type { AppLanguage, GutoState } from './guto-types';

function makeActiveDuoState(lang: AppLanguage = 'pt-BR', overrides: Partial<GutoState> = {}): GutoState {
  const base = createCleanOnboardingState({
    partnerName: lang === 'it-IT' ? 'Marco' : lang === 'en-US' ? 'Alex' : 'Lucas',
    language: lang,
    dateIso: '2026-12-12',
  });
  return {
    ...base,
    revision: 5,
    duoName: `GUTO & ${base.settings.userName}`,
    access: {
      ...base.access,
      userId: 'duo-continuity-test',
    },
    activation: {
      ...base.activation,
      completed: true,
      calibration: {
        ...base.activation.calibration,
        weightKg: 80,
      },
    },
    pacto: { signedAt: '2026-12-01', statement: 'Pacto oficial', active: true },
    waterByDate: { '2026-12-12': 900 },
    messages: [
      {
        id: 'msg-g-seed-1',
        role: 'guto',
        content: 'Bom dia! Como estamos hoje?',
        timestamp: '2026-12-12T08:00:00.000Z',
      },
    ],
    commitments: [
      {
        id: 'cmt-reuniao-1',
        title: 'Reunião de produto',
        date: '2026-12-12',
        startTime: '18:00',
        endTime: '19:30',
        category: 'trabalho',
        priority: 'alta',
        status: 'pendente',
        source: 'manual',
      },
    ],
    ...overrides,
  };
}

function makeInMemoryRepo(initial: GutoState): GutoRepository & { current: GutoState } {
  const repo: GutoRepository & { current: GutoState } = {
    current: structuredClone(initial),
    async load(userId: string) {
      return userId === repo.current.access.userId ? structuredClone(repo.current) : null;
    },
    async save(_userId: string, state: GutoState): Promise<GutoState> {
      const next = structuredClone({ ...state, revision: repo.current.revision + 1 });
      repo.current = next;
      return structuredClone(next);
    },
    async saveWithRevisionCheck(
      userId: string,
      state: GutoState,
      expectedRevision?: number,
    ): Promise<GutoState> {
      const expected = expectedRevision ?? state.revision;
      if (userId !== repo.current.access.userId || expected !== repo.current.revision) {
        throw new RevisionConflictError(expected, structuredClone(repo.current));
      }
      const next = structuredClone({ ...state, revision: repo.current.revision + 1 });
      repo.current = next;
      return structuredClone(next);
    },
    async listAllUserIds() {
      return [repo.current.access.userId];
    },
    async migrateLegacySingleFileIfPresent() {
      return {
        legacyFileFound: false,
        legacyFilePreserved: true,
        migratedUserIds: [],
        skippedUserIds: [],
        invalidUserIds: [],
      };
    },
    async migrateLocalSqliteToPostgres() {
      return {
        postgresConfigured: false,
        sqlitePreserved: true,
        migratedUserIds: [],
        skippedUserIds: [],
        failedUserIds: [],
      };
    },
  };
  return repo;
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
        latencyMs: 9,
        model: 'gemini-decision-1',
      };
    },
  };
}

function makeScriptedRunner(
  responses: Array<
    (params: Parameters<AgentModelRunner['generateTurn']>[0]) => AgentTurnModelResponse
  >,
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

function createInMemoryMem0Backend(): Mem0BackendLike & { items: Map<string, MemoryItem> } {
  const items = new Map<string, MemoryItem>();
  let seq = 0;
  return {
    items,
    async add(messages, config) {
      const text =
        typeof messages === 'string'
          ? messages
          : messages
              .filter((m) => m.role === 'user')
              .map((m) => m.content)
              .join(' ');
      const id = `m0-${++seq}`;
      const item: MemoryItem = {
        id,
        memory: text,
        createdAt: new Date().toISOString(),
        metadata: {
          ...(config.metadata ?? {}),
          user_id: config.userId,
          duoId: config.userId,
        },
      };
      items.set(id, item);
      return { results: [item] };
    },
    async search(query, config) {
      const targetUser = config.filters?.user_id;
      const q = query.toLowerCase();
      const results = Array.from(items.values())
        .filter((it) => (!targetUser || it.metadata?.user_id === targetUser) && it.memory.toLowerCase().includes(q))
        .map((it) => ({ ...it, score: 0.92 }));
      return { results };
    },
    async getAll(config) {
      const targetUser = config.filters?.user_id;
      const results = Array.from(items.values()).filter(
        (it) => !targetUser || it.metadata?.user_id === targetUser,
      );
      return { results };
    },
    async get(memoryId) {
      return items.get(memoryId) ?? null;
    },
    async update(memoryId, config) {
      const prev = items.get(memoryId);
      if (prev) {
        const nextText = typeof config === 'string' ? config : config.text ?? prev.memory;
        const nextMeta = typeof config === 'string' ? prev.metadata : config.metadata ?? prev.metadata;
        items.set(memoryId, { ...prev, memory: nextText, metadata: nextMeta });
      }
      return { message: 'updated' };
    },
    async delete(memoryId) {
      items.delete(memoryId);
      return { message: 'deleted' };
    },
    async history() {
      return [];
    },
  };
}

// ============================================================================
// 1. PERSISTÊNCIA DE CHAT + RELOAD + IDEMPOTÊNCIA + CHAT-DURING-MODEL
// ============================================================================
test('[Fix 1] runGutoTurnV2 persiste msg-u/msg-g sem sobrescrever histórico, garante replay idempotente e dispara user_resumed_chat', async () => {
  const initial = makeActiveDuoState('pt-BR');
  const repo = makeInMemoryRepo(initial);
  const decisionClient = makeDecisionClient(() => ({
    noul: {
      needs_action: 0.95,
      domain_nutrition: 0.96,
      first_person_safety_declaration: 0.02,
    },
  }));

  let modelInvocations = 0;
  const executor = makeScriptedRunner([
    () => {
      modelInvocations += 1;
      return {
        functionCalls: [
          {
            name: 'nutrition_action',
            args: { action: 'log_intake', payload: { waterMl: 350 } },
          },
        ],
        modelUsed: 'gemini-4-hydrogen',
      };
    },
    () => {
      modelInvocations += 1;
      return {
        text: 'Boa, fechei esses 350 ml — já tá em 1.250 ml hoje.',
        modelUsed: 'gemini-4-hydrogen',
      };
    },
  ]);
  const voice = makeScriptedRunner([() => ({ text: 'unused', modelUsed: 'gemini-4-hydrogen' })]);

  // First turn with clientTurnId
  const first = await executeHonestTransactionalTurn({
    userId: initial.access.userId,
    clientTurnId: 'turn-abc-001',
    repository: repo,
    runTurn: (officialState, cbs) =>
      runGutoTurnV2({
        state: officialState,
        userMessage: 'Tomei 350 ml de água agora',
        clientTurnId: 'turn-abc-001',
        decisionClient,
        executorRunner: executor,
        voiceRunner: voice,
        onToolAction: cbs.onToolAction,
        onTextDelta: cbs.onTextDelta,
      }),
  });

  assert.equal(first.ok, true);
  assert.equal(first.persisted, true);
  assert.equal(first.idempotentReplay, false);

  // Reload from repository: seed message must remain intact AND both new messages must be persisted!
  const reloaded = await repo.load(initial.access.userId);
  assert.ok(reloaded);
  assert.equal(reloaded.messages.length, 3, 'Seed message + user turn + GUTO reply must all persist');
  assert.equal(reloaded.messages[0].id, 'msg-g-seed-1');
  assert.equal(reloaded.messages[0].content, 'Bom dia! Como estamos hoje?', 'Previous GUTO message must NEVER be overwritten');
  assert.equal(reloaded.messages[1].id, 'msg-u-turn-abc-001');
  assert.equal(reloaded.messages[1].role, 'user');
  assert.equal(reloaded.messages[1].content, 'Tomei 350 ml de água agora');
  assert.equal(reloaded.messages[2].id, 'msg-g-turn-abc-001');
  assert.equal(reloaded.messages[2].role, 'guto');
  assert.equal(reloaded.messages[2].content, 'Boa, fechei esses 350 ml — já tá em 1.250 ml hoje.');
  assert.equal(reloaded.waterByDate['2026-12-12'], 1250);

  // Proactive boundary guard MUST now detect user_resumed_chat between pre-turn state and reloaded state!
  const revalidation = revalidateProactiveDispatchAtBoundary({
    persistedState: initial,
    latestState: reloaded,
  });
  assert.equal(revalidation.ok, false);
  assert.equal(revalidation.reason, 'user_resumed_chat');

  // Idempotent replay with the same clientTurnId must return exact reply WITHOUT invoking model again or double-logging water!
  const callsBeforeReplay = modelInvocations;
  const replay = await executeHonestTransactionalTurn({
    userId: initial.access.userId,
    clientTurnId: 'turn-abc-001',
    repository: repo,
    runTurn: () => {
      throw new Error('runTurn must NEVER run on idempotent replay');
    },
  });

  assert.equal(replay.idempotentReplay, true);
  assert.equal(replay.reply, 'Boa, fechei esses 350 ml — já tá em 1.250 ml hoje.');
  assert.equal(modelInvocations, callsBeforeReplay);
  assert.equal((await repo.load(initial.access.userId))?.waterByDate['2026-12-12'], 1250);
});

// ============================================================================
// 2. SERVER-SIDE HISTORY FALLBACK + AMBIENT PULSE + TYPED PAYLOAD CONTRACTS
// ============================================================================
test('[Fix 2] Histórico server-side, pulso diário ambiente e contratos tipados com enums são entregues ao modelo', async () => {
  const state = makeActiveDuoState('pt-BR', {
    messages: [
      {
        id: 'msg-u-prev',
        role: 'user',
        content: 'Tô tentando beber mais água essa semana.',
        timestamp: '2026-12-12T09:00:00.000Z',
      },
      {
        id: 'msg-g-prev',
        role: 'guto',
        content: 'Bora nessa, tô acompanhando contigo!',
        timestamp: '2026-12-12T09:00:05.000Z',
      },
    ],
  });

  const decisionClient = makeDecisionClient(() => ({
    noul: {
      needs_action: 0.94,
      domain_workout: 0.95,
      first_person_safety_declaration: 0.02,
    },
  }));

  const executor = makeScriptedRunner([
    ({ systemInstruction, contents, declarations }) => {
      // 1) Server-side history fallback preserved when params.history is omitted
      const joinedContents = JSON.stringify(contents);
      assert.ok(joinedContents.includes('Tô tentando beber mais água essa semana.'));
      assert.ok(joinedContents.includes('Bora nessa, tô acompanhando contigo!'));

      // 2) Ambient day pulse contains live hydration, workout status, and today commitment id/title
      assert.ok(systemInstruction.includes('TODAY AMBIENT PULSE:'));
      assert.ok(systemInstruction.includes('hydration=900/'));
      assert.ok(systemInstruction.includes('cmt-reuniao-1'));
      assert.ok(systemInstruction.includes('Reunião de produto'));

      // 3) Typed payload contracts with enum values are injected into canonical payload descriptions
      const workoutDecl = declarations.find((d) => d.name === 'workout_action');
      const payloadDesc = (
        workoutDecl?.parameters as
          | { properties?: { payload?: { description?: string } } }
          | undefined
      )?.properties?.payload?.description;
      assert.ok(payloadDesc);
      assert.ok(
        payloadDesc.includes('<string>') && payloadDesc.includes('complete_today: payload {'),
        'workout_action payload description must expose typed contract fields',
      );
      const scheduleDecl = declarations.find((d) => d.name === 'schedule_action');
      const schedulePayloadDesc = (
        scheduleDecl?.parameters as
          | { properties?: { payload?: { description?: string } } }
          | undefined
      )?.properties?.payload?.description;
      assert.ok(
        !scheduleDecl || (schedulePayloadDesc ?? '').includes('['),
        'schedule_action payload contract includes enum values when mounted',
      );
      return { text: 'Beleza, vamos ajustar o ritmo de hoje.', modelUsed: 'gemini-4-hydrogen' };
    },
  ]);

  const voice = makeScriptedRunner([() => ({ text: 'fallback', modelUsed: 'gemini-4-hydrogen' })]);

  const turn = await runGutoTurnV2({
    state,
    userMessage: 'Como tá meu treino hoje?',
    // Deliberately omit history to verify server-side persisted messages fallback!
    decisionClient,
    executorRunner: executor,
    voiceRunner: voice,
  });

  assert.equal(turn.reply, 'Beleza, vamos ajustar o ritmo de hoje.');
  assert.equal(executor.calls.length, 1);
});

// ============================================================================
// 3. DECISIONS API TIMEOUT + DEGRADED FALLBACK (EXPLICITLY FLAGGED, SAFETY LOCKED)
// ============================================================================
test('[Fix 3a] createGeminiDecisionClient dispara DECISION_TIMEOUT via AbortController quando a API trava', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = ((_input: unknown, init?: RequestInit) =>
    new Promise((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () => {
        const err = new Error('The operation was aborted.');
        err.name = 'AbortError';
        reject(err);
      });
    })) as typeof fetch;

  try {
    const client = createGeminiDecisionClient('fake-key', { timeoutMs: 35 });
    await assert.rejects(
      () =>
        client.evaluate({
          input: 'teste',
          questions: [{ id: 'needs_action', kind: 'noul', question: 'Needs action?' }],
        }),
      /DECISION_TIMEOUT \(35ms\)/,
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('[Fix 3b] Timeout transitório na Decisions API degrada com fallback explícito e mantém safety 1ª pessoa FAIL-CLOSED', async () => {
  const state = makeActiveDuoState('pt-BR');
  const timingOutDecisions: GutoDecisionClient = {
    async evaluate() {
      throw new Error('DECISION_TIMEOUT (12000ms) on gemini-decision-1');
    },
  };

  const executor = makeScriptedRunner([
    ({ declarations }) => {
      // Broad operational domains mounted on fallback, EXCEPT safety_action stays fail-closed!
      assert.ok(declarations.some((d) => d.name === 'nutrition_action'));
      assert.ok(declarations.some((d) => d.name === 'schedule_action'));
      assert.ok(
        !declarations.some((d) => d.name === 'safety_action'),
        'safety_action MUST remain locked when Decisions API timed out',
      );
      return {
        functionCalls: [
          {
            name: 'nutrition_action',
            args: { action: 'log_intake', payload: { waterMl: 250 } },
          },
        ],
        modelUsed: 'gemini-4-hydrogen',
      };
    },
    () => ({
      text: 'Anotado esses 250 ml!',
      modelUsed: 'gemini-4-hydrogen',
    }),
  ]);
  const voice = makeScriptedRunner([() => ({ text: 'unused', modelUsed: 'gemini-4-hydrogen' })]);

  const turn = await runGutoTurnV2({
    state,
    userMessage: 'Tomei 250 ml de água',
    decisionClient: timingOutDecisions,
    executorRunner: executor,
    voiceRunner: voice,
  });

  assert.equal(turn.nextState.waterByDate['2026-12-12'], 1150);
  assert.equal(turn.modelFallbackUsed, true, 'Degraded Decisions fallback MUST be explicitly flagged');
  assert.ok(turn.modelFallbackNote?.includes('Decisions API attention degraded'));
});

test('[Fix 3c] Erro não transitório da Decisions API (HTTP 402/401/400) continua falhando explicitamente sem mascarar', async () => {
  const state = makeActiveDuoState('pt-BR');
  const failingDecisions: GutoDecisionClient = {
    async evaluate() {
      throw new Error('Gemini Decisions API HTTP 402: Your prepayment credits are depleted');
    },
  };
  const executor = makeScriptedRunner([() => ({ text: 'unused', modelUsed: 'gemini-4-hydrogen' })]);
  const voice = makeScriptedRunner([() => ({ text: 'unused', modelUsed: 'gemini-4-hydrogen' })]);

  await assert.rejects(
    () =>
      runGutoTurnV2({
        state,
        userMessage: 'Oi Guto',
        decisionClient: failingDecisions,
        executorRunner: executor,
        voiceRunner: voice,
      }),
    /HTTP 402/,
  );
});

// ============================================================================
// 4. PROATIVIDADE V2: HORÁRIO DE SILÊNCIO + PROPOSTA REAL COM CARD NO MODO PROATIVO
// ============================================================================
test('[Fix 4a] runProactiveCheckV2 respeita enforceQuietHours (22:30-07:00) com 0 chamadas de IA', async () => {
  const state = makeActiveDuoState('pt-BR', {
    proactivePlannedActions: [
      {
        id: 'plan-late',
        kind: 'opportunity_check',
        scheduledDate: '2026-12-12',
        summary: 'Check-in leve',
        status: 'planned',
        createdAt: '2026-12-12T10:00:00.000Z',
      },
    ],
  });

  let decisionCalls = 0;
  const decisionClient: GutoDecisionClient = {
    async evaluate() {
      decisionCalls += 1;
      return { noul: { should_contact: 0.99 }, choice: {}, score: {}, latencyMs: 1, model: 'gemini-decision-1' };
    },
  };
  const voice = makeScriptedRunner([() => {
    throw new Error('Voice must NEVER run during quiet hours');
  }]);

  // 2026-12-12T02:00:00.000Z = 23:00 BRT (inside quiet hours 22:30-07:00 for America/Sao_Paulo)
  const res = await runProactiveCheckV2({
    state,
    decisionClient,
    voiceRunner: voice,
    now: new Date('2026-12-12T02:00:00.000Z'),
    enforceQuietHours: true,
  });

  assert.equal(res.contacted, false);
  assert.equal(decisionCalls, 0);
  assert.equal(res.aiCallsCount, 0);
  assert.equal(res.nextState.proactivePlannedActions?.[0].status, 'planned');
});

test('[Fix 4b] runProactiveCheckV2 cria proposta real em gatilho acionável e bloqueia ação não permitida em modo proativo', async () => {
  const base = makeActiveDuoState('pt-BR');
  const state = makeActiveDuoState('pt-BR', {
    workout: {
      ...base.workout,
      scheduledTime: '18:30',
      durationMin: 45,
      status: 'pendente',
      exercises: [
        {
          id: 'ex-1',
          name: 'Agachamento livre',
          muscleGroup: 'Quadríceps',
          restSeconds: 90,
          sets: [{ id: 's-1', reps: 10, weightKg: 60, completed: false }],
        },
      ],
    },
    commitments: [
      {
        id: 'cmt-conflict',
        title: 'Reunião com diretoria',
        date: '2026-12-12',
        startTime: '18:00',
        endTime: '19:30',
        category: 'trabalho',
        priority: 'alta',
        status: 'pendente',
        source: 'manual',
      },
    ],
  });

  const decisionClient = makeDecisionClient(() => ({
    noul: { should_contact: 0.92 },
    score: { helpfulness: { score: 4, confidence: 0.91, probabilities: [0, 0, 0.02, 0.07, 0.91] } },
  }));

  const executor = makeScriptedRunner([
    ({ declarations }) => {
      assert.ok(declarations.some((d) => d.name === 'schedule_action'));
      return {
        functionCalls: [
          {
            name: 'schedule_action',
            args: {
              action: 'propose_commitment',
              payload: {
                mode: 'schedule',
                title: 'Treino realocado',
                date: '2026-12-12',
                startTime: '20:00',
                category: 'saude',
              },
            },
          },
          {
            // Disallowed in automatic proactive mode — must be rejected without touching state!
            name: 'workout_action',
            args: { action: 'complete_today', payload: { completionMode: 'full' } },
          },
        ],
        modelUsed: 'gemini-4-hydrogen',
      };
    },
  ]);

  const voice = makeScriptedRunner([
    () => ({
      text: 'Vi que sua reunião bate com o treino das 18h30 — deixei um card pra puxar pras 20h se fizer sentido pra você.',
      modelUsed: 'gemini-4-hydrogen',
    }),
  ]);

  // 15:00Z = 12:00 BRT (outside quiet hours)
  const res = await runProactiveCheckV2({
    state,
    decisionClient,
    executorRunner: executor,
    voiceRunner: voice,
    now: new Date('2026-12-12T15:00:00.000Z'),
    enforceQuietHours: true,
  });

  assert.equal(res.contacted, true);
  assert.equal(res.createdProposals.length, 1);
  assert.equal(res.proactiveMessage?.proposalIds?.length, 1);
  assert.equal(res.nextState.workout.status, 'pendente', 'Disallowed proactive workout completion must remain blocked');
  assert.ok(res.nextState.proposals.some((p) => p.id === res.createdProposals[0].id));
});

// ============================================================================
// 5. CLOUD SQL UNIX SOCKET URL + MEM0 REFLECTPROFILE (RECALL + GETALL)
// ============================================================================
test('[Fix 5] buildMem0OssConfig gera connectionString válida para Cloud SQL Unix socket e reflectProfile combina recall + getAll', async () => {
  const socketBuilt = buildMem0OssConfig({
    apiKey: 'test-key',
    requirePgVector: true,
    env: {
      NODE_ENV: 'production',
      SQL_HOST: '/app/cloudsql/my-proj:europe-west1:my-inst',
      SQL_USER: 'ai_studio_app_user',
      SQL_PASSWORD: 'p@ss/word',
      SQL_DB_NAME: 'cloud_sql_development_database',
    },
  });

  assert.equal(socketBuilt.backendKind, 'mem0_pgvector');
  assert.equal(
    socketBuilt.config.vectorStore?.config.connectionString,
    'postgresql://ai_studio_app_user:p%40ss%2Fword@localhost/cloud_sql_development_database?host=%2Fapp%2Fcloudsql%2Fmy-proj%3Aeurope-west1%3Amy-inst',
  );

  // reflectProfile on a short emotional message ("oi, tô cansado") must STILL surface durable core facts via getAll!
  const backend = createInMemoryMem0Backend();
  const port = createMem0OssMemoryPort({
    backend,
    backendKind: 'mem0_memory',
    env: { NODE_ENV: 'test', GUTO_MEM0_LEGACY_BRIDGE: '0' },
  });

  await port.retain({
    userId: 'duo-1',
    operationalDate: '2026-12-10',
    sourceTurnId: 't-1',
    messages: [{ role: 'user', content: 'Trabalha em turnos noturnos e prefere treinar em casa com halteres' }],
  });

  const reflected = await port.reflectProfile({
    userId: 'duo-1',
    query: 'tô exausto hoje',
    topK: 6,
  });

  assert.equal(reflected.durableMemories.length, 1);
  assert.ok(reflected.livingPortrait.includes('halteres'));
});

// ============================================================================
// 6. LIBERAÇÃO DE PRONTIDÃO FÍSICA ("NÃO TENHO DOR") + PRELOAD DE AGENDA FUTURA + STREAM FALLBACK
// ============================================================================
test('[Fix 6] Confirmação de ausência de dor desbloqueia propose_safety_readiness mesmo com first_person_safety_declaration=false', async () => {
  const state = makeActiveDuoState('pt-BR', {
    safetyReadiness: {
      physical: 'pending_confirmation',
      food: 'confirmed',
    },
  });

  const decisionClient = makeDecisionClient(() => ({
    noul: {
      needs_action: 0.9,
      domain_workout: 0.88,
      domain_status_safety: 0.35,
      first_person_safety_declaration: 0.04,
    },
  }));

  const executor = makeScriptedRunner([
    ({ declarations }) => {
      assert.ok(
        declarations.some((d) => d.name === 'duo_profile_action'),
        'duo_profile_action must be mounted when physical safety readiness is pending on workout turns',
      );
      return {
        functionCalls: [
          {
            name: 'duo_profile_action',
            args: {
              action: 'propose_safety_readiness',
              payload: {
                domain: 'physical',
                declarationKind: 'no_restrictions',
                summary: 'Sem dor ou lesão hoje',
              },
            },
          },
        ],
        modelUsed: 'gemini-4-hydrogen',
      };
    },
    () => ({
      text: 'Show, deixei o card de confirmação de prontidão física pronto pra você dar o ok.',
      modelUsed: 'gemini-4-hydrogen',
    }),
  ]);
  const voice = makeScriptedRunner([() => ({ text: 'unused', modelUsed: 'gemini-4-hydrogen' })]);

  const turn = await runGutoTurnV2({
    state,
    userMessage: 'Não tenho nenhuma dor nem lesão hoje, tô 100% liberado.',
    decisionClient,
    executorRunner: executor,
    voiceRunner: voice,
  });

  assert.equal(turn.actions[0]?.ok, true);
  assert.equal(turn.createdProposals.length, 1);
});

test('[Fix 7] Turno de ação de agenda pré-carrega compromissos futuros (ex: amanhã) mesmo com read_agenda baixo', async () => {
  const state = makeActiveDuoState('pt-BR', {
    commitments: [
      {
        id: 'cmt-tomorrow-dentist',
        title: 'Dentista de revisão',
        date: '2026-12-13',
        startTime: '14:00',
        endTime: '15:00',
        category: 'saude',
        priority: 'alta',
        status: 'pendente',
        source: 'manual',
      },
    ],
  });

  const decisionClient = makeDecisionClient(() => ({
    noul: {
      needs_action: 0.95,
      domain_schedule: 0.96,
      read_agenda: 0.12,
    },
  }));

  const executor = makeScriptedRunner([
    ({ systemInstruction }) => {
      assert.ok(
        systemInstruction.includes('cmt-tomorrow-dentist') &&
          systemInstruction.includes('Dentista de revisão'),
        'Future commitment ID and title must be auto-preloaded when domain_schedule is active',
      );
      return {
        text: 'Pode deixar, vou cuidar disso.',
        modelUsed: 'gemini-4-hydrogen',
      };
    },
  ]);
  const voice = makeScriptedRunner([() => ({ text: 'unused', modelUsed: 'gemini-4-hydrogen' })]);

  await runGutoTurnV2({
    state,
    userMessage: 'Cancela meu dentista de amanhã',
    decisionClient,
    executorRunner: executor,
    voiceRunner: voice,
  });

  assert.equal(executor.calls.length, 1);
});

test('[Fix 8] executeHonestTransactionalStreamTurn propaga modelFallbackUsed e modelFallbackNote no evento SSE done', async () => {
  const { executeHonestTransactionalStreamTurn } = await import('./guto-commands');
  const initial = makeActiveDuoState('pt-BR');
  const repo = makeInMemoryRepo(initial);
  const events: Array<{ event: string; data: Record<string, unknown> }> = [];

  await executeHonestTransactionalStreamTurn({
    userId: initial.access.userId,
    clientTurnId: 'stream-fb-1',
    repository: repo,
    emit: (event, data) => events.push({ event, data }),
    runTurn: (officialState, cbs) =>
      runGutoTurnV2({
        state: officialState,
        userMessage: 'Oi Guto',
        clientTurnId: 'stream-fb-1',
        decisionClient: {
          async evaluate() {
            throw new Error('DECISION_TIMEOUT (12000ms) on gemini-decision-1');
          },
        },
        executorRunner: makeScriptedRunner([
          () => ({ text: 'Fala comigo!', modelUsed: 'gemini-3.5-flash' }),
        ]),
        voiceRunner: makeScriptedRunner([
          () => ({ text: 'Fala comigo!', modelUsed: 'gemini-3.5-flash' }),
        ]),
        onToolAction: cbs.onToolAction,
        onTextDelta: cbs.onTextDelta,
      }),
  });

  const doneEvt = events.find((e) => e.event === 'done');
  assert.ok(doneEvt, 'SSE done event must be emitted');
  assert.equal(doneEvt.data.modelFallbackUsed, true);
  assert.equal(typeof doneEvt.data.modelFallbackNote, 'string');
});

// ============================================================================
// 7. REGRESSÃO DAS JORNADAS ADVERSARIAIS REAIS (FAILOVER, MEM0 DDL, MULTI-INTENT, I18N)
// ============================================================================
test('[Fix 9] Multi-project Gemini API key failover exclui proxy __AIST quando há backups e distribui em round-robin', async () => {
  const {
    listConfiguredGeminiApiKeys,
    listHealthyGeminiApiKeys,
    listRotatedHealthyGeminiApiKeys,
    markGeminiApiKeyDepleted,
  } = await import('./gemini-server');

  const env = {
    GEMINI_API_KEY: '__AIST_managed_proxy_depleted__',
    GEMINI_API_KEY_BACKUP_1: 'AIzaTestProjectOneKey',
    GEMINI_API_KEY_BACKUP_2: 'AIzaTestProjectTwoKey',
  } as unknown as NodeJS.ProcessEnv;

  const configured = listConfiguredGeminiApiKeys(env);
  assert.deepEqual(configured, ['AIzaTestProjectOneKey', 'AIzaTestProjectTwoKey']);

  const first = listRotatedHealthyGeminiApiKeys(env);
  const second = listRotatedHealthyGeminiApiKeys(env);
  assert.notEqual(first[0], second[0], 'Round-robin must alternate starting project key across calls');
  assert.equal(first.length, 2);

  markGeminiApiKeyDepleted('AIzaTestProjectOneKey', 'billing_402');
  const afterDepleted = listHealthyGeminiApiKeys(env);
  assert.deepEqual(afterDepleted, ['AIzaTestProjectTwoKey']);
});

test('[Fix 10] patchPgVectorReadOnlyDdl pula DDL quando tabelas já existem em vectorStore, _ensureInitialized e getEntityStore', async () => {
  const { patchPgVectorReadOnlyDdl } = await import('./guto-memory-port');

  let ddlCalls = 0;
  const makeFakePgStore = (collectionName: string) => {
    const store = {
      constructor: { name: 'PGVector' },
      collectionName,
      config: { connectionString: 'postgres://readonly@localhost/guto' },
      client: {
        query: async (sql: string) => {
          if (sql.includes('to_regclass')) {
            return { rows: [{ mig: 'memory_migrations', col: collectionName }] };
          }
          return { rows: [] };
        },
      },
      initialize: async () => store._doInitialize(),
      _doInitialize: async () => {
        ddlCalls += 1;
        throw new Error('42501 permission denied for schema public');
      },
    };
    return store;
  };

  const mainStore = makeFakePgStore('guto_mem0_memories');
  const entityStore = makeFakePgStore('guto_mem0_memories_entities');

  const fakeMem0 = {
    vectorStore: mainStore,
    _entityStore: entityStore,
    _ensureInitialized: async () => {
      await mainStore._doInitialize();
    },
    getEntityStore: async () => {
      await entityStore._doInitialize();
      return entityStore;
    },
    add: async () => ({ results: [] }),
    search: async () => ({ results: [] }),
    getAll: async () => ({ results: [] }),
    get: async () => null,
    update: async () => ({ message: 'ok' }),
    delete: async () => ({ message: 'ok' }),
    history: async () => [],
  };

  assert.equal(patchPgVectorReadOnlyDdl(fakeMem0 as never), true);
  await fakeMem0.vectorStore._doInitialize();
  await fakeMem0._ensureInitialized();
  const resolvedEntityStore = await fakeMem0.getEntityStore();
  await resolvedEntityStore._doInitialize();

  assert.equal(ddlCalls, 0, 'Original DDL initializer must be bypassed when tables already exist');
});

test('[Fix 11] Multi-intent com registro concluído (água + desabafo + agenda) monta nutrition_action e executa ambas ações em paralelo', async () => {
  const state = makeActiveDuoState('pt-BR');
  const decisionClient = makeDecisionClient(() => ({
    noul: {
      needs_action: 0.92,
      domain_schedule: 0.95,
      domain_nutrition: 0.34, // Below standard 0.50, above explicitCompletedLog 0.25!
      explicit_completed_log: 0.88,
      first_person_safety_declaration: 0.05,
    },
  }));

  const executor = makeScriptedRunner([
    ({ declarations }) => {
      assert.ok(
        declarations.some((d) => d.name === 'nutrition_action'),
        'nutrition_action must be mounted when explicit_completed_log is true alongside schedule intent',
      );
      assert.ok(
        declarations.some((d) => d.name === 'schedule_action'),
        'schedule_action must also be mounted',
      );
      return {
        functionCalls: [
          {
            name: 'nutrition_action',
            args: { action: 'log_intake', payload: { waterMl: 600 } },
          },
          {
            name: 'schedule_action',
            args: {
              action: 'propose_commitment',
              payload: {
                operation: 'add',
                title: 'Reunião de família',
                date: '2026-12-12',
                startTime: '19:30',
                endTime: '20:30',
              },
            },
          },
        ],
        modelUsed: 'gemini-4-hydrogen',
      };
    },
    () => ({
      text: 'Anotei seus 600ml de água e deixei o card da reunião de família às 19h30 esperando seu toque para confirmar.',
      modelUsed: 'gemini-4-hydrogen',
    }),
  ]);
  const voice = makeScriptedRunner([() => ({ text: 'unused', modelUsed: 'gemini-4-hydrogen' })]);

  const turn = await runGutoTurnV2({
    state,
    userMessage: 'Tô exausta do plantão! Já tomei 600ml de água e marca reunião de família hoje às 19h30.',
    decisionClient,
    executorRunner: executor,
    voiceRunner: voice,
  });

  const prevWater = state.waterByDate['2026-12-12'] ?? 0;
  assert.equal(turn.nextState.waterByDate['2026-12-12'], prevWater + 600);
  assert.equal(turn.createdProposals.length, 1);
  assert.equal(turn.createdProposals[0].type, 'schedule_commitment');
});

test('[Fix 12] Card confirm_safety_readiness respeita idioma da Dupla (it-IT, en-US, pt-BR)', async () => {
  const { executeGutoCapability } = await import('./guto-capabilities');

  const itState = makeActiveDuoState('it-IT', {
    safetyReadiness: { physical: 'pending_confirmation', food: 'confirmed' },
  });
  const itRes = executeGutoCapability(itState, 'propose_safety_readiness_confirmation', {
    domain: 'physical',
    declarationKind: 'restrictions_declared',
    limitations: 'Fastidio alla spalla destra',
  });
  assert.equal(itRes.result.ok, true);
  assert.equal(itRes.result.proposalCreated?.title, 'Conferma prontezza fisica');
  assert.ok(itRes.result.proposalCreated?.impactDetail.includes('Confermando, GUTO registra'));

  const enState = makeActiveDuoState('en-US', {
    safetyReadiness: { physical: 'pending_confirmation', food: 'confirmed' },
  });
  const enRes = executeGutoCapability(enState, 'propose_safety_readiness_confirmation', {
    domain: 'physical',
    declarationKind: 'restrictions_declared',
    limitations: 'Right shoulder soreness',
  });
  assert.equal(enRes.result.ok, true);
  assert.equal(enRes.result.proposalCreated?.title, 'Confirm physical readiness');
});

test('[Fix 13] hasPhysicalSymptomDeclaration reconhece desconforto físico em IT/PT/EN e rejeita preferência pura', async () => {
  const { hasPhysicalSymptomDeclaration } = await import('./guto-declaration-semantics');

  assert.equal(
    hasPhysicalSymptomDeclaration('Oggi ho un fastidio alla spalla destra quando alzo il braccio'),
    true,
    'Italian "fastidio" must be recognized as a physical symptom',
  );
  assert.equal(
    hasPhysicalSymptomDeclaration('Senti uma fisgada no ombro direito hoje'),
    true,
    'Portuguese "fisgada" must be recognized as a physical symptom',
  );
  assert.equal(
    hasPhysicalSymptomDeclaration('I have right shoulder discomfort when pressing overhead'),
    true,
    'English "discomfort" must be recognized as a physical symptom',
  );
  assert.equal(
    hasPhysicalSymptomDeclaration('Prefiro treinar pernas à tarde em casa'),
    false,
    'Pure preference without pain/symptom must remain false',
  );
});
