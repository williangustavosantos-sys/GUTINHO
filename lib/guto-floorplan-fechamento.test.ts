import test from 'node:test';
import assert from 'node:assert/strict';
import { createCleanOnboardingState } from './guto-seed';
import { applyInitialCalibration, collectActivePhysicalLimitations, completeActivationPacto, commitProposal } from './guto-engine';
import { executeGutoCapability } from './guto-capabilities';
import { verifyTurnOfficialOutcome } from './guto-commands';
import type { Commitment, GutoState, WorkoutExercise, WorkoutSession } from './guto-types';

// FECHAMENTO FLOORPLAN (auditoria independente sobre 6024daf + conclusão
// dos contratos pelo fundador, 17/12/2026): (1) a renderização oficial de
// uma consulta histórica de treino usa a sessão DA DATA consultada, nunca a
// de hoje; (2) a confirmação de um card de adaptação revalida a prontidão
// física ATUAL e a segurança da sessão proposta; (3) o Percurso oferece
// edição direta de compromisso; (4) Fachada, encerramento de acontecimentos
// e memória de segurança seguem o Contrato Floor Plan v1.0.

function exercise(id: string, name: string, equipment: WorkoutExercise['equipment']): WorkoutExercise {
  return {
    id,
    name,
    equipment,
    restSeconds: 60,
    sets: [
      { id: `${id}-s1`, reps: 10, weightKg: 0, completed: false },
      { id: `${id}-s2`, reps: 10, weightKg: 0, completed: false },
      { id: `${id}-s3`, reps: 10, weightKg: 0, completed: false },
    ],
  } as WorkoutExercise;
}

const HABITUAL = 'Casa com halteres e barra';

function makeState(): GutoState {
  let state = createCleanOnboardingState({ dateIso: '2026-12-14', partnerName: 'Test' });
  state = applyInitialCalibration(
    state,
    { ...state.activation.calibration, country: 'Brasil', city: 'São Paulo', weightKg: 70, trainingLocation: HABITUAL },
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
      exercise('ex-h1', 'Remada com halteres', 'halteres'),
      exercise('ex-b1', 'Agachamento com barra', 'barra'),
      exercise('ex-pc', 'Flexão de braço', 'peso_corporal'),
    ],
  };
  const trip: Commitment = {
    id: 'cmt-trip-1',
    date: '2026-12-20',
    startTime: '08:00',
    endTime: '18:00',
    title: 'Viagem a trabalho',
    category: 'viagem',
    priority: 'alta',
    status: 'pendente',
    source: 'guto',
  };
  return {
    ...state,
    workout,
    commitments: [trip],
    safetyReadiness: {
      physical: 'confirmed',
      food: 'confirmed',
      physicalConfirmedAt: '2026-12-10T09:00:00.000Z',
      foodConfirmedAt: '2026-12-10T09:05:00.000Z',
    },
  };
}

function createAdaptCard(state: GutoState): { state: GutoState; proposalId: string } {
  const { nextState, result } = executeGutoCapability(state, 'adapt_today_workout', {
    availableMinutes: 20,
    reason: 'só 20 minutos hoje',
  });
  assert.equal(result.ok, true, result.summary);
  const proposalId = result.data?.proposalId as string;
  assert.ok(proposalId, 'card de adaptação criado');
  return { state: nextState, proposalId };
}

// ---------- Lacuna 2: confirmação revalida a prontidão ATUAL ----------

test('FECHAMENTO 2a: prontidão física volta a ficar pendente após a criação do card — a confirmação NÃO executa a adaptação', () => {
  const base = makeState();
  const { state: withCard, proposalId } = createAdaptCard(base);
  const card = withCard.proposals.find((p) => p.id === proposalId);
  assert.ok(card && card.status === 'pending');

  // A prontidão volta a ficar pendente (ex.: nova declaração de segurança
  // reabre a confirmação) DEPOIS que o card foi criado.
  const readinessReverted: GutoState = {
    ...withCard,
    safetyReadiness: { ...withCard.safetyReadiness, physical: 'pending_confirmation', physicalConfirmedAt: undefined },
  };
  const committed = commitProposal(readinessReverted, proposalId);
  assert.equal(committed.ok, false, 'a confirmação deve recusar com a prontidão pendente');
  assert.equal(committed.nextState.workout.durationMin, 40, 'a sessão oficial não foi alterada');
  assert.equal(committed.nextState.workout.exercises.length, 3);
  const after = committed.nextState.proposals.find((p) => p.id === proposalId);
  assert.equal(after?.status, 'rejected', 'o card é invalidado, não fica executável');
});

test('FECHAMENTO 2b: limitação registrada após a criação do card torna a sessão proposta insegura — a confirmação NÃO executa', () => {
  const base = makeState();
  const { state: withCard, proposalId } = createAdaptCard(base);
  const stored = withCard.proposals.find((p) => p.id === proposalId)?.payload.workout as WorkoutSession;
  assert.ok(stored.exercises.some((e) => e.name === 'Flexão de braço'), 'a sessão proposta mantém a flexão');

  // Dor no ombro registrada DEPOIS da criação do card (contexto temporário
  // oficial): empurrar com o ombro conflita com a sessão proposta.
  const { nextState: withPain, result: painResult } = executeGutoCapability(withCard, 'record_temporary_context', {
    category: 'limitacao',
    content: 'Dor no ombro ao empurrar',
    validForDays: 2,
  });
  assert.equal(painResult.ok, true, painResult.summary);

  const committed = commitProposal(withPain, proposalId);
  assert.equal(committed.ok, false, 'a confirmação deve recusar: a sessão proposta ficou insegura');
  assert.equal(committed.nextState.workout.durationMin, 40, 'a sessão oficial não foi alterada');
  const after = committed.nextState.proposals.find((p) => p.id === proposalId);
  assert.equal(after?.status, 'rejected');
});

test('FECHAMENTO 2c: com prontidão confirmada e sessão segura, a confirmação executa normalmente', () => {
  const base = makeState();
  const { state: withCard, proposalId } = createAdaptCard(base);
  const committed = commitProposal(withCard, proposalId);
  assert.equal(committed.ok, true, committed.message);
  assert.equal(committed.nextState.workout.durationMin, 20);
});

// ---------- Lacuna 1: a renderização oficial usa a data consultada ----------

function makeStateWithHistory(): GutoState {
  const base = makeState();
  return {
    ...base,
    workoutHistory: [
      {
        id: 'hist-1213',
        date: '2026-12-13',
        title: 'Costas e bíceps',
        status: 'concluido',
        durationMin: 45,
        baseDurationMin: 45,
        adapted: false,
        completedSets: 9,
        totalSets: 9,
        tonnageKg: 1800,
      },
    ],
    exerciseFeedbackHistory: [
      {
        date: '2026-12-13',
        sourceSessionId: 'hist-1213',
        provenanceStatus: 'verified',
        exerciseId: 'ex-row',
        exerciseName: 'Remada curvada',
        repRangeLow: 8,
        repRangeHigh: 12,
        sets: [{ setNumber: 1, loadKg: 40, reps: 10, techniqueType: 'STRAIGHT_SET', completed: true }],
        difficulty: 'PESADA',
        cause: 'user_state',
        pain: false,
      },
    ],
  };
}

function renderTurn(state: GutoState, exec: { toolName: string; ok: boolean; summary: string; data?: unknown }, reply: string): string {
  const v = verifyTurnOfficialOutcome({
    preState: state,
    postState: state,
    attempt: 1,
    committedRevision: 3,
    turnResult: {
      reply,
      nextState: state,
      actions: [exec],
      actionExecutions: [exec],
      createdProposals: [],
      requestedOfficialReads: ['workout'],
      modelsUsed: ['test'],
      latencyMs: 1,
    } as never,
  });
  return v.governedReply;
}

test('FECHAMENTO 1a: consulta ao treino de 13/12 é renderizada com a sessão DE 13/12, não com o treino de hoje', () => {
  const state = makeStateWithHistory();
  const read = executeGutoCapability(state, 'get_workout_context', { date: '2026-12-13' });
  assert.equal(read.result.ok, true, read.result.summary);
  assert.equal(read.result.data?.found, true);
  const reply = renderTurn(
    state,
    { toolName: 'get_workout_context', ok: true, summary: read.result.summary, data: read.result.data },
    'Foi um treino puxado.',
  );
  assert.match(reply, /Em 2026-12-13: "Costas e bíceps"/);
  assert.match(reply, /Remada curvada/);
  assert.doesNotMatch(reply, /Full Body A/, 'o treino de hoje não pode substituir o passado na resposta');
  assert.doesNotMatch(reply, /Sessão oficial de hoje/);
});

test('FECHAMENTO 1b: data sem registro é renderizada como ausência naquela data', () => {
  const state = makeStateWithHistory();
  const read = executeGutoCapability(state, 'get_workout_context', { date: '2026-12-10' });
  assert.equal(read.result.ok, true, read.result.summary);
  assert.equal(read.result.data?.found, false);
  const reply = renderTurn(
    state,
    { toolName: 'get_workout_context', ok: true, summary: read.result.summary, data: read.result.data },
    'Não encontrei nada.',
  );
  assert.match(reply, /Em 2026-12-10 não há registro de treino\./);
  assert.doesNotMatch(reply, /Full Body A/);
});

test('FECHAMENTO 1c: consulta ao treino de hoje segue renderizando a sessão de hoje', () => {
  const state = makeStateWithHistory();
  const read = executeGutoCapability(state, 'get_workout_context', {});
  assert.equal(read.result.ok, true, read.result.summary);
  const reply = renderTurn(
    state,
    { toolName: 'get_workout_context', ok: true, summary: read.result.summary, data: read.result.data },
    'Hoje tem treino.',
  );
  assert.match(reply, /Full Body A/);
});

// ---------- Memória de segurança (D4): um endereço oficial por natureza ----------

test('FECHAMENTO D4a: memória RELACIONAL permanente de limitação NÃO governa a segurança', () => {
  const base = makeState();
  const withRelationalShadow: GutoState = {
    ...base,
    memories: [
      {
        id: 'mem-shadow-1',
        category: 'limitacao',
        scope: 'permanent',
        status: 'active',
        content: 'Dor no ombro registrada como memória relacional',
        createdAt: '2026-12-01T10:00:00.000Z',
        pinned: true,
        source: 'guto',
      },
    ],
  };
  const limitations = collectActivePhysicalLimitations(withRelationalShadow);
  assert.ok(
    !limitations.some((l) => l.includes('memória relacional')),
    `a sombra relacional não pode entrar no coletor oficial: ${JSON.stringify(limitations)}`,
  );
});

test('FECHAMENTO D4b: contexto TEMPORÁRIO de limitação (endereço do Treino) governa enquanto ativo', () => {
  const base = makeState();
  const { nextState, result } = executeGutoCapability(base, 'record_temporary_context', {
    category: 'limitacao',
    content: 'Dor no punho ao apoiar',
    validForDays: 2,
  });
  assert.equal(result.ok, true, result.summary);
  const limitations = collectActivePhysicalLimitations(nextState);
  assert.ok(limitations.some((l) => l.includes('punho')), JSON.stringify(limitations));
});

test('FECHAMENTO D4c: fato operacional PHYSICAL_CONSTRAINT e calibragem são os endereços permanentes', () => {
  const base = makeState();
  const withFact: GutoState = {
    ...base,
    operationalFacts: [
      {
        id: 'fact-pc-1',
        factType: 'PHYSICAL_CONSTRAINT',
        canonicalKey: 'physical_constraint_lombar',
        summary: 'Hérnia de disco lombar declarada',
        value: {},
        scope: 'profile',
        source: 'user_declared',
        validFrom: '2026-12-01',
        validTo: null,
        recordedAt: '2026-12-01T10:00:00.000Z',
        supersededAt: null,
        supersededBy: null,
      },
    ],
    activation: {
      ...base.activation,
      calibration: { ...base.activation.calibration, limitations: 'Tendinite no punho' },
    },
  };
  const limitations = collectActivePhysicalLimitations(withFact);
  assert.ok(limitations.some((l) => l.includes('lombar')), JSON.stringify(limitations));
  assert.ok(limitations.some((l) => l.includes('Tendinite')), JSON.stringify(limitations));
});
