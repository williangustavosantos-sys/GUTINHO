import test from 'node:test';
import assert from 'node:assert/strict';
import type { Content, FunctionDeclaration } from '@google/genai';
import { createCleanOnboardingState, createInitialGutoState } from './guto-seed';
import {
  advanceStateToDate,
  applyInitialCalibration,
  buildPercursoMaterialEvents,
  completeActivationPacto,
  completeOfficialDailyMission,
} from './guto-engine';
import {
  buildOfficialHistoricalWorkoutReply,
  executeAuthoritativeDuoCommand,
  type HistoricalWorkoutReadData,
} from './guto-commands';
import { executeGutoCapability } from './guto-capabilities';
import { runProactiveCheck, type AgentModelRunner, type AgentTurnModelResponse } from './guto-agent';
import { RevisionConflictError, type GutoRepository } from './guto-storage';
import type { GutoState, WorkoutExercise, WorkoutSession } from './guto-types';

// JORNADAS JRN-01..03 (Dot sobre cf022bb + auditoria do ChatGPT, fundador
// 17/12/2026): proatividade que só executa o que comunica; feedback de
// treino parcial/interrompido preservado sem virar conclusão; leitura da
// história oficial conjunta (sessão + missão + feedback).

function exercise(
  id: string,
  name: string,
  muscleGroup: string,
  repRangeLow: number,
  repRangeHigh: number,
  weightKg: number,
  reps: number,
  completed: boolean,
): WorkoutExercise {
  return {
    id,
    name,
    muscleGroup,
    equipment: 'halteres',
    restSeconds: 60,
    repRangeLow,
    repRangeHigh,
    sets: [1, 2, 3].map((n) => ({
      id: `${id}-s${n}`,
      reps,
      weightKg,
      completed,
    })),
  } as WorkoutExercise;
}

function makeState(activeDate = '2026-12-14'): GutoState {
  let state = createCleanOnboardingState({ dateIso: activeDate, partnerName: 'Test' });
  state = applyInitialCalibration(
    state,
    { ...state.activation.calibration, country: 'Brasil', city: 'São Paulo', weightKg: 70 },
    'recomposicao',
  );
  state = completeActivationPacto(state);
  const workout: WorkoutSession = {
    ...state.workout,
    title: 'Full Body A',
    durationMin: 40,
    baseDurationMin: 40,
    status: 'pendente',
    prescribedBy: 'guto',
    exercises: [
      exercise('ex-sup', 'Supino com halteres', 'Peito', 8, 12, 20, 12, true),
      exercise('ex-agach', 'Agachamento com barra', 'Pernas', 6, 10, 60, 10, true),
      exercise('ex-rem', 'Remada curvada', 'Costas', 8, 12, 30, 0, false),
    ],
  };
  return {
    ...state,
    workout,
    safetyReadiness: {
      physical: 'confirmed',
      food: 'confirmed',
      physicalConfirmedAt: '2026-12-10T09:00:00.000Z',
      foodConfirmedAt: '2026-12-10T09:05:00.000Z',
    },
  };
}

function historyEntry(id: string, date: string) {
  return {
    id,
    date,
    title: 'Full Body A',
    status: 'concluido' as const,
    durationMin: 40,
    baseDurationMin: 40,
    adapted: false,
    completedSets: 6,
    totalSets: 9,
    tonnageKg: 2400,
    validatedAt: `${date}T18:00:00.000Z`,
  };
}

function supinoFeedback(date: string, sessionId: string, overrides: Record<string, unknown> = {}) {
  return {
    date,
    sourceSessionId: sessionId,
    provenanceStatus: 'verified' as const,
    prescriptionVersion: 1,
    exerciseId: 'supino_com_halteres',
    exerciseName: 'Supino com halteres',
    repRangeLow: 8,
    repRangeHigh: 12,
    sets: [1, 2, 3].map((n) => ({
      setNumber: n,
      loadKg: 10,
      reps: 12,
      techniqueType: 'STRAIGHT_SET' as const,
      completed: true,
    })),
    difficulty: 'FACIL' as const,
    cause: null,
    pain: false,
    ...overrides,
  };
}

function makeInMemoryRepo(initial: GutoState): GutoRepository {
  let current = structuredClone(initial);
  return {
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
  } as GutoRepository;
}

async function finalize(
  state: GutoState,
  command: Record<string, unknown>,
  key: string,
): Promise<GutoState> {
  const repo = makeInMemoryRepo(state);
  const res = await executeAuthoritativeDuoCommand({
    userId: state.access.userId,
    command: command as never,
    expectedRevision: state.revision,
    idempotencyKey: key,
    repository: repo,
  });
  assert.equal(res.ok, true, JSON.stringify(res));
  return (await repo.load(state.access.userId))!;
}

// ============================================================================
// JRN-02 — feedback de treino parcial/interrompido preservado
// ============================================================================

test('JRN02-1: parcial + PESADA preserva a percepção (unverified), sem XP, sem promover a concluído', async () => {
  const state = makeState();
  const after = await finalize(
    state,
    { type: 'finalize_workout', outcome: 'partial', feedbackDifficulty: 'PESADA' },
    'jrn02-1',
  );
  const feedback = after.exerciseFeedbackHistory ?? [];
  assert.equal(feedback.length, 2, 'só exercícios com séries concluídas geram feedback');
  for (const f of feedback) {
    assert.equal(f.difficulty, 'PESADA');
    assert.equal(f.pain, false);
    assert.equal(f.provenanceStatus, 'unverified');
    assert.equal(f.sourceSessionId, state.workout.id);
    assert.equal(f.date, '2026-12-14');
  }
  assert.ok(feedback.some((f) => f.exerciseName === 'Supino com halteres'));
  assert.ok(!feedback.some((f) => f.exerciseName === 'Remada curvada'));
  const mission = (after.dailyMissions ?? []).find((m) => m.operationalDay === '2026-12-14');
  assert.equal(mission?.status, 'PARTIAL');
  assert.equal(mission?.xpDelta ?? 0, 0);
  assert.equal(
    (after.workoutHistory ?? []).filter((h) => h.date === '2026-12-14').length,
    0,
    'treino parcial NÃO vira sessão concluída no histórico',
  );
});

test('JRN02-2: interrompido + BOA preserva a percepção; missão INTERRUPTED', async () => {
  const state = makeState();
  const after = await finalize(
    state,
    { type: 'finalize_workout', outcome: 'interrupted', feedbackDifficulty: 'BOA' },
    'jrn02-2',
  );
  const feedback = after.exerciseFeedbackHistory ?? [];
  assert.equal(feedback.length, 2);
  assert.ok(feedback.every((f) => f.difficulty === 'BOA' && f.provenanceStatus === 'unverified'));
  const mission = (after.dailyMissions ?? []).find((m) => m.operationalDay === '2026-12-14');
  assert.equal(mission?.status, 'INTERRUPTED');
});

test('JRN02-3: parcial sem nenhuma série concluída não inventa feedback; a missão parcial é registrada', async () => {
  const base = makeState();
  const noSets: GutoState = {
    ...base,
    workout: {
      ...base.workout,
      exercises: base.workout.exercises.map((ex) => ({
        ...ex,
        sets: ex.sets.map((s) => ({ ...s, reps: 0, completed: false })),
      })),
    },
  };
  const after = await finalize(
    noSets,
    { type: 'finalize_workout', outcome: 'partial', feedbackDifficulty: 'PESADA' },
    'jrn02-3',
  );
  assert.equal((after.exerciseFeedbackHistory ?? []).length, 0);
  const mission = (after.dailyMissions ?? []).find((m) => m.operationalDay === '2026-12-14');
  assert.equal(mission?.status, 'PARTIAL');
});

test('JRN02-4: feedback parcial (unverified) NÃO alimenta progressão no fechamento semanal', async () => {
  const state = makeState();
  const after = await finalize(
    state,
    { type: 'finalize_workout', outcome: 'partial', feedbackDifficulty: 'FACIL' },
    'jrn02-4',
  );
  assert.ok((after.exerciseFeedbackHistory ?? []).length >= 1, 'a percepção foi preservada');
  const nextWeek = advanceStateToDate(after, '2026-12-21');
  assert.equal(nextWeek.learnedLoadsByExercise?.['supino_com_halteres'], undefined);
  assert.equal(
    (nextWeek.proactivePlannedActions ?? []).filter((a) => a.kind === 'weekly_opening').length,
    0,
  );
  assert.equal((nextWeek.weeklyCycleReports ?? []).length, 0);
});

test('JRN02-5: concluído + PESADA segue verified (caminho estrito preservado)', async () => {
  const state = makeState();
  const after = await finalize(
    state,
    { type: 'finalize_workout', outcome: 'completed', feedbackDifficulty: 'PESADA' },
    'jrn02-5',
  );
  const feedback = after.exerciseFeedbackHistory ?? [];
  assert.equal(feedback.length, 2);
  assert.ok(
    feedback.every((f) => f.difficulty === 'PESADA' && f.provenanceStatus === 'verified'),
  );
});

// ============================================================================
// JRN-03 — leitura conjunta da história oficial
// ============================================================================

function readHistorical(state: GutoState, date: string): HistoricalWorkoutReadData {
  const res = executeGutoCapability(state, 'get_workout_context', { date });
  assert.equal(res.result.ok, true);
  return res.result.data as unknown as HistoricalWorkoutReadData;
}

test('JRN03-1: circuito completo — parcial+PESADA pelo app é lido no dia seguinte como história (missão + feedback), e está no Percurso', async () => {
  const state = makeState('2026-01-12');
  const after = await finalize(
    state,
    { type: 'finalize_workout', outcome: 'partial', feedbackDifficulty: 'PESADA' },
    'jrn03-1',
  );
  const nextDay = advanceStateToDate(after, '2026-01-13');
  const data = readHistorical(nextDay, '2026-01-12');
  assert.equal(data.found, true);
  // A virada de dia arquiva a sessao do dia como 'em_andamento' — a
  // leitura conjunta representa sessao + desfecho + feedback.
  assert.equal(data.mission?.status, 'PARTIAL');
  const reply = buildOfficialHistoricalWorkoutReply('pt-BR', data);
  assert.ok(!reply.includes('não há registro de treino'), reply);
  assert.ok(reply.includes('parcial'), reply);
  assert.ok(reply.includes('Supino com halteres'), reply);
  assert.ok(reply.includes('PESADA'), reply);
  const events = buildPercursoMaterialEvents(nextDay);
  assert.ok(
    events.some((e) => e.date === '2026-01-12'),
    'o desfecho do dia aparece na história material do Percurso',
  );
});

test('JRN03-2: feedback DOR sem sessão arquivada é representado — nunca "sem registro"', () => {
  const base = makeState('2026-01-13');
  const state: GutoState = {
    ...base,
    exerciseFeedbackHistory: [
      supinoFeedback('2026-01-12', 'wk-2026-01-12-d1', { difficulty: 'DOR', pain: true }),
    ],
  };
  const data = readHistorical(state, '2026-01-12');
  assert.equal(data.found, true);
  assert.equal(data.session, null);
  const reply = buildOfficialHistoricalWorkoutReply('pt-BR', data);
  assert.ok(!reply.includes('não há registro de treino'), reply);
  assert.ok(reply.includes('Supino com halteres'), reply);
  assert.ok(reply.includes('DOR'), reply);
});

test('JRN03-3: só a missão PARTIAL (sem sessão, sem feedback) já é história oficial', () => {
  const dayState = makeState('2026-01-12');
  const { mission } = completeOfficialDailyMission(dayState, {
    type: 'WORKOUT',
    outcome: 'partial',
    operationalDate: '2026-01-12',
  });
  assert.equal(mission.status, 'PARTIAL');
  const state: GutoState = { ...makeState('2026-01-13'), dailyMissions: [mission] };
  const data = readHistorical(state, '2026-01-12');
  assert.equal(data.found, true);
  assert.equal(data.mission?.status, 'PARTIAL');
  const reply = buildOfficialHistoricalWorkoutReply('pt-BR', data);
  assert.ok(!reply.includes('não há registro de treino'), reply);
  assert.ok(reply.includes('parcial'), reply);
  assert.ok(reply.includes('0 XP'), reply);
});

test('JRN03-4: ausência verdadeira continua declarada como ausência', () => {
  const state = makeState('2026-01-13');
  const data = readHistorical(state, '2026-01-12');
  assert.equal(data.found, false);
  const reply = buildOfficialHistoricalWorkoutReply('pt-BR', data);
  assert.equal(reply, 'Em 2026-01-12 não há registro de treino.');
});

test('JRN03-5: sessão arquivada + feedback seguem renderizados como antes (regressão)', () => {
  const base = makeState('2026-01-13');
  const state: GutoState = {
    ...base,
    workoutHistory: [historyEntry('wh-9', '2026-01-12')],
    exerciseFeedbackHistory: [supinoFeedback('2026-01-12', 'wh-9', { difficulty: 'BOA' })],
  };
  const data = readHistorical(state, '2026-01-12');
  assert.equal(data.found, true);
  const reply = buildOfficialHistoricalWorkoutReply('pt-BR', data);
  assert.ok(reply.includes('"Full Body A"'), reply);
  assert.ok(reply.includes('Supino com halteres'), reply);
  assert.ok(reply.includes('BOA'), reply);
});

// ============================================================================
// JRN-01 — proatividade: executed só do acontecimento comunicado
// ============================================================================

function createScriptedRunner(
  script: Array<
    (params: { contents: Content[]; declarations: FunctionDeclaration[] }) => AgentTurnModelResponse
  >,
): AgentModelRunner {
  let step = 0;
  return {
    async generateTurn({ contents, declarations }) {
      const fn = script[step];
      step += 1;
      if (!fn) return { text: 'Encerrado.' };
      return fn({ contents, declarations });
    },
  };
}

const PLANNED_A1 = {
  id: 'act-weekly-1',
  kind: 'weekly_opening' as const,
  scheduledDate: '2026-05-12',
  summary: 'Evolução da semana aplicada: Supino com halteres 10kg → 11kg.',
  status: 'planned' as const,
  createdAt: '2026-05-11T10:00:00.000Z',
};
const PLANNED_A2 = {
  id: 'act-prep-2',
  kind: 'pre_event_prep' as const,
  scheduledDate: '2026-05-12',
  summary: 'Preparo combinado: véspera da viagem.',
  status: 'planned' as const,
  createdAt: '2026-05-11T11:00:00.000Z',
};

function proactiveState(): GutoState {
  const base = createInitialGutoState('2026-05-12');
  return {
    ...base,
    commitments: [
      ...base.commitments,
      {
        id: 'cmt-trip-jrn',
        date: '2026-05-13',
        startTime: '08:00',
        endTime: '18:00',
        title: 'Viagem para Florianópolis',
        category: 'viagem' as const,
        priority: 'alta' as const,
        status: 'pendente' as const,
        source: 'guto' as const,
      },
    ],
    proactivePlannedActions: [PLANNED_A1, PLANNED_A2],
  };
}

const PROACTIVE_NOW = new Date('2026-05-12T15:00:00.000Z');

test('JRN01-1: com 2 ações vencidas + gatilho genérico, a comunicação se dedica a UMA ação; a outra permanece planned e não é consumida', async () => {
  const state = proactiveState();
  let promptSeen = '';
  const res = await runProactiveCheck({
    state,
    now: PROACTIVE_NOW,
    enforceQuietHours: false,
    modelRunner: createScriptedRunner([
      ({ contents }) => {
        promptSeen = JSON.stringify(contents);
        return { text: 'Semana nova com evolução: seu supino subiu para 11 kg. Vamos juntos nessa!' };
      },
    ]),
  });
  assert.equal(res.contacted, true);
  assert.ok(promptSeen.includes('Abertura da semana'), 'o turno foi dedicado à abertura da semana');
  assert.ok(!promptSeen.includes('Preparo combinado'), 'o segundo acontecimento NÃO entrou no turno');
  const actions = res.nextState.proactivePlannedActions ?? [];
  assert.equal(actions.find((a) => a.id === PLANNED_A1.id)?.status, 'executed');
  assert.equal(actions.find((a) => a.id === PLANNED_A2.id)?.status, 'planned');
  const handled = res.nextState.proactive.handledTriggerKeys;
  assert.ok(handled.includes(`planned:${PLANNED_A1.id}`));
  assert.ok(!handled.includes(`planned:${PLANNED_A2.id}`), 'a chave da ação não tratada não é consumida');

  // Próxima varredura: a segunda ação é o foco e é executada pela própria comunicação.
  const res2 = await runProactiveCheck({
    state: res.nextState,
    now: PROACTIVE_NOW,
    enforceQuietHours: false,
    modelRunner: createScriptedRunner([
      ({ contents }) => {
        assert.ok(JSON.stringify(contents).includes('Preparo combinado'));
        return { text: 'Amanhã você viaja — já deixei o preparo do treino encaminhado.' };
      },
    ]),
  });
  assert.equal(res2.contacted, true);
  const actions2 = res2.nextState.proactivePlannedActions ?? [];
  assert.equal(actions2.find((a) => a.id === PLANNED_A2.id)?.status, 'executed');
  assert.equal(actions2.find((a) => a.id === PLANNED_A1.id)?.status, 'executed');
});

test('JRN01-2: silêncio proativo não executa nem consome ação planejada', async () => {
  const state = proactiveState();
  const res = await runProactiveCheck({
    state,
    now: PROACTIVE_NOW,
    enforceQuietHours: false,
    modelRunner: createScriptedRunner([
      () => ({
        functionCalls: [
          { id: 'ss1', name: 'stay_silent', args: { reason: 'Agora não é um bom momento.' } },
        ],
        modelContent: {
          role: 'model',
          parts: [
            {
              functionCall: {
                id: 'ss1',
                name: 'stay_silent',
                args: { reason: 'Agora não é um bom momento.' },
              },
            },
          ],
        },
      }),
    ]),
  });
  assert.equal(res.contacted, false);
  const actions = res.nextState.proactivePlannedActions ?? [];
  assert.ok(actions.every((a) => a.status === 'planned'));
  assert.ok(
    !res.nextState.proactive.handledTriggerKeys.some((k) => k.startsWith('planned:')),
    'nenhuma chave planned:* é consumida no silêncio',
  );
});

test('JRN01-3: indisponibilidade do provedor não é comunicação concluída', async () => {
  const state = proactiveState();
  await assert.rejects(
    runProactiveCheck({
      state,
      now: PROACTIVE_NOW,
      enforceQuietHours: false,
      modelRunner: {
        async generateTurn() {
          throw new Error('503 UNAVAILABLE');
        },
      },
    }),
  );
  assert.ok((state.proactivePlannedActions ?? []).every((a) => a.status === 'planned'));

  const noRunner = await runProactiveCheck({
    state,
    now: PROACTIVE_NOW,
    enforceQuietHours: false,
    modelRunner: null,
  });
  assert.equal(noRunner.contacted, false);
  assert.ok(
    (noRunner.nextState.proactivePlannedActions ?? []).every((a) => a.status === 'planned'),
  );
});

test('JRN01-4: concorrência — duas varreduras sobre a mesma revisão executam no máximo a ação em foco; o conflito de revisão força recarregar e a segunda ação só executa na própria comunicação', async () => {
  const base = proactiveState();
  const repo = makeInMemoryRepo(base);
  const userId = base.access.userId;
  const loaded = (await repo.load(userId))!;

  const speaking = () =>
    createScriptedRunner([() => ({ text: 'Mensagem proativa sobre o acontecimento em foco.' })]);

  // Duas varreduras "simultâneas" partem da MESMA revisão.
  const checkA = await runProactiveCheck({
    state: loaded,
    now: PROACTIVE_NOW,
    enforceQuietHours: false,
    modelRunner: speaking(),
  });
  const checkB = await runProactiveCheck({
    state: loaded,
    now: PROACTIVE_NOW,
    enforceQuietHours: false,
    modelRunner: speaking(),
  });
  // Mesmo na visão desatualizada, nenhuma varredura executa as duas ações.
  for (const check of [checkA, checkB]) {
    const acts = check.nextState.proactivePlannedActions ?? [];
    assert.equal(acts.filter((a) => a.status === 'executed').length, 1);
    assert.equal(acts.find((a) => a.id === PLANNED_A1.id)?.status, 'executed');
    assert.equal(acts.find((a) => a.id === PLANNED_A2.id)?.status, 'planned');
  }

  // A primeira persiste; a segunda conflita e NÃO sobrescreve.
  const persisted = await repo.saveWithRevisionCheck(userId, checkA.nextState, loaded.revision);
  assert.equal(
    (persisted.proactivePlannedActions ?? []).find((a) => a.id === PLANNED_A2.id)?.status,
    'planned',
  );
  await assert.rejects(
    repo.saveWithRevisionCheck(userId, checkB.nextState, loaded.revision),
    RevisionConflictError,
  );

  // Retry do scheduler sobre o estado fresco: a segunda ação executa só agora,
  // com a comunicação dela.
  const fresh = (await repo.load(userId))!;
  const retry = await runProactiveCheck({
    state: fresh,
    now: PROACTIVE_NOW,
    enforceQuietHours: false,
    modelRunner: createScriptedRunner([
      ({ contents }) => {
        assert.ok(JSON.stringify(contents).includes('Preparo combinado'));
        return { text: 'Amanhã você viaja — preparo encaminhado.' };
      },
    ]),
  });
  const finalActs = retry.nextState.proactivePlannedActions ?? [];
  assert.equal(finalActs.find((a) => a.id === PLANNED_A1.id)?.status, 'executed');
  assert.equal(finalActs.find((a) => a.id === PLANNED_A2.id)?.status, 'executed');
});

test('JRN01-5 (CONTRAPROVA LITERAL do auditor): weekly_opening 10->11kg com resposta generica do modelo — a evolucao E comunicada, composta do resultado oficial, e a voz relacional e preservada', async () => {
  const state = { ...proactiveState(), proactivePlannedActions: [PLANNED_A1] };
  const res = await runProactiveCheck({
    state,
    now: PROACTIVE_NOW,
    enforceQuietHours: false,
    modelRunner: createScriptedRunner([
      () => ({ text: 'Faz tempo que não conversamos. Como você está?' }),
    ]),
  });
  assert.equal(res.contacted, true);
  const actions = res.nextState.proactivePlannedActions ?? [];
  assert.equal(actions.find((a) => a.id === PLANNED_A1.id)?.status, 'executed');
  assert.ok(res.nextState.proactive.handledTriggerKeys.includes(`planned:${PLANNED_A1.id}`));
  const content = res.proactiveMessage?.content ?? '';
  // A comunicacao da evolucao e COMPOSTA do resultado oficial do motor...
  assert.ok(
    content.startsWith('Lucas, fechei a semana passada e já evoluí seu treino: Supino com halteres de 10kg para 11kg.'),
    `a mensagem entregue comunica a evolucao oficial composta; recebido: ${content}`,
  );
  // ...e a dimensao relacional do modelo (sem fatos) e preservada.
  assert.ok(content.includes('Faz tempo que não conversamos. Como você está?'));
  // A push carrega o mesmo conteudo oficial.
  const push = res.nextState.proactive.queuedPushOutbox?.[0];
  assert.ok((push?.body ?? '').includes('11kg'));
});

test('JRN01-6: quando o modelo FALA dos fatos, o texto dele nao substitui o resultado — a comunicacao entregue e a oficial composta', async () => {
  const state = { ...proactiveState(), proactivePlannedActions: [PLANNED_A1] };
  const modelText = 'Vi que o supino ficou fácil na semana passada — evoluí sua carga de 10kg pra 11kg. Bora!';
  const res = await runProactiveCheck({
    state,
    now: PROACTIVE_NOW,
    enforceQuietHours: false,
    modelRunner: createScriptedRunner([() => ({ text: modelText })]),
  });
  assert.equal(res.contacted, true);
  const content = res.proactiveMessage?.content ?? '';
  assert.ok(
    content.startsWith('Lucas, fechei a semana passada e já evoluí seu treino: Supino com halteres de 10kg para 11kg.'),
    `a comunicacao e a oficial composta; recebido: ${content}`,
  );
  assert.ok(!content.includes('ficou fácil'), 'o texto do modelo sobre os fatos fica fora da mensagem');
  const actions = res.nextState.proactivePlannedActions ?? [];
  assert.equal(actions.find((a) => a.id === PLANNED_A1.id)?.status, 'executed');
});

test('JRN01-7: summary sem seta ("de 10 para 11 kg") — generica recebe a linha oficial; quem comunica o resultado nao duplica', async () => {
  const action = {
    ...PLANNED_A1,
    id: 'act-weekly-noseta',
    summary: 'Evolução do supino de 10 para 11 kg.',
  };
  const base = { ...proactiveState(), proactivePlannedActions: [action] };
  const generic = await runProactiveCheck({
    state: base,
    now: PROACTIVE_NOW,
    enforceQuietHours: false,
    modelRunner: createScriptedRunner([
      () => ({ text: 'Faz tempo que não conversamos. Como você está?' }),
    ]),
  });
  assert.ok(
    (generic.proactiveMessage?.content ?? '').startsWith('Abertura da semana: Evolução do supino de 10 para 11 kg.'),
  );
  const speaking = await runProactiveCheck({
    state: base,
    now: PROACTIVE_NOW,
    enforceQuietHours: false,
    modelRunner: createScriptedRunner([
      () => ({ text: 'Seu supino subiu pra 11 kg essa semana!' }),
    ]),
  });
  assert.equal(speaking.proactiveMessage?.content, 'Seu supino subiu pra 11 kg essa semana!');
});

test('JRN01-8 (CONTRAPROVA LITERAL 1 do auditor): "A remada esta com 11 kg" — exercicio errado NAO encerra a evolucao do supino', async () => {
  const state = { ...proactiveState(), proactivePlannedActions: [PLANNED_A1] };
  const res = await runProactiveCheck({
    state,
    now: PROACTIVE_NOW,
    enforceQuietHours: false,
    modelRunner: createScriptedRunner([() => ({ text: 'A remada está com 11 kg.' })]),
  });
  assert.equal(res.contacted, true);
  const content = res.proactiveMessage?.content ?? '';
  assert.ok(
    content.startsWith('Lucas, fechei a semana passada e já evoluí seu treino: Supino com halteres de 10kg para 11kg.'),
    `a comunicacao entregue e a evolucao oficial do supino; recebido: ${content}`,
  );
  assert.ok(!content.toLowerCase().includes('remada'), 'a afirmacao sobre outro exercicio fica fora');
  const actions = res.nextState.proactivePlannedActions ?? [];
  assert.equal(actions.find((a) => a.id === PLANNED_A1.id)?.status, 'executed');
});

test('JRN01-9 (CONTRAPROVA LITERAL 2 do auditor): "Seu supino ainda nao subiu para 11 kg" — a negacao NAO encerra a evolucao', async () => {
  const state = { ...proactiveState(), proactivePlannedActions: [PLANNED_A1] };
  const res = await runProactiveCheck({
    state,
    now: PROACTIVE_NOW,
    enforceQuietHours: false,
    modelRunner: createScriptedRunner([() => ({ text: 'Seu supino ainda não subiu para 11 kg.' })]),
  });
  assert.equal(res.contacted, true);
  const content = res.proactiveMessage?.content ?? '';
  assert.ok(
    content.startsWith('Lucas, fechei a semana passada e já evoluí seu treino: Supino com halteres de 10kg para 11kg.'),
    `a comunicacao entregue e a evolucao oficial; recebido: ${content}`,
  );
  assert.ok(!content.includes('ainda não subiu'), 'a negacao do modelo fica fora da mensagem');
  const actions = res.nextState.proactivePlannedActions ?? [];
  assert.equal(actions.find((a) => a.id === PLANNED_A1.id)?.status, 'executed');
});

test('JRN01-10 (v1.2): ponta a ponta — o fechamento gera a ação e a comunicação sai do resultado ESTRUTURAL oficial, não do modelo', async () => {
  const base = makeState();
  // Plano controlado de 3 dias (seg/qua/sex) sem catalogId: a alavanca de
  // evolução determinística é o volume (+1 série nos exercícios Fáceis).
  const days = [0, 1, 2, 3, 4, 5, 6].map((dow) => {
    const training = dow === 1 || dow === 3 || dow === 5;
    return {
      dayOfWeek: dow as 0 | 1 | 2 | 3 | 4 | 5 | 6,
      isRestDay: !training,
      title: training ? 'Treino' : 'Descanso',
      focus: training ? 'Corpo inteiro' : 'Descanso',
      durationMin: training ? 50 : 0,
      scheduledTime: '07:30',
      exercises: training
        ? [
            exercise('ex-sup', 'Supino com halteres', 'Peito', 8, 12, 0, 10, false),
            exercise('ex-agach', 'Agachamento com barra', 'Pernas', 6, 10, 0, 10, false),
          ]
        : [],
    };
  });
  const state: GutoState = {
    ...base,
    weeklyPlan: { ...base.weeklyPlan, planVersion: 1, prescribedBy: 'guto_initial', days },
    workoutHistory: [
      historyEntry('wh-1', '2026-12-14'),
      historyEntry('wh-2', '2026-12-16'),
      historyEntry('wh-3', '2026-12-18'),
    ],
    exerciseFeedbackHistory: [
      supinoFeedback('2026-12-14', 'wh-1'),
      supinoFeedback('2026-12-16', 'wh-2', {
        exerciseId: 'agachamento_com_barra',
        exerciseName: 'Agachamento com barra',
      }),
    ],
  };
  const advanced = advanceStateToDate(state, '2026-12-21');
  const opening = (advanced.proactivePlannedActions ?? []).find((a) => a.kind === 'weekly_opening');
  assert.ok(opening, 'o fechamento gerou a abertura da semana');
  assert.equal((advanced.weeklyCycleReports ?? []).length, 1);
  assert.equal(advanced.weeklyCycleReports?.[0]?.outcome, 'EVOLVE');
  const res = await runProactiveCheck({
    state: advanced,
    now: new Date('2026-12-21T15:00:00.000Z'),
    enforceQuietHours: false,
    modelRunner: createScriptedRunner([() => ({ text: 'Seu supino ainda não subiu para 11 kg.' })]),
  });
  assert.equal(res.contacted, true);
  const content = res.proactiveMessage?.content ?? '';
  assert.ok(
    content.includes('Séries de Supino com halteres: 3 → 4'),
    `a comunicacao vem da mudanca estrutural oficial; recebido: ${content}`,
  );
  assert.ok(content.includes('já evoluí seu treino'));
  assert.ok(!content.includes('ainda não subiu'), 'a negação de carga do modelo fica fora');
  assert.ok(!content.includes('11 kg'));
  const actions = res.nextState.proactivePlannedActions ?? [];
  assert.equal(actions.find((a) => a.id === opening.id)?.status, 'executed');
});
