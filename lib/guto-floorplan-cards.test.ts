import test from 'node:test';
import assert from 'node:assert/strict';
import { createCleanOnboardingState } from './guto-seed';
import { applyInitialCalibration, completeActivationPacto, commitProposal, rejectProposal } from './guto-engine';
import { executeGutoCapability } from './guto-capabilities';
import type { Commitment, GutoState, WorkoutExercise, WorkoutSession } from './guto-types';

// FLOORPLAN-CARDS (decisão do fundador, 16/12/2026, sobre o Contrato
// Operacional do Floor Plan): alteração material originada no chat vira
// CARD — remarcar/cancelar compromisso oficial e adaptar o treino de hoje
// só viram verdade oficial após a confirmação (commitProposal). E a
// consulta de treino passa a ser endereçada por data (D2).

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

// ---------- D1: compromisso oficial ----------

test('D1: remarcar compromisso oficial pelo chat cria CARD e não muda a agenda', () => {
  const state = makeState();
  const { nextState, result } = executeGutoCapability(state, 'cancel_or_reschedule_commitment', {
    commitmentIdOrTitle: 'Viagem',
    action: 'reschedule',
    newDate: '2026-12-21',
    newStartTime: '09:00',
    newEndTime: '19:00',
  });
  assert.equal(result.ok, true);
  assert.equal(result.data?.requiresUserConfirmation, true);
  assert.equal(result.data?.appliedToState, false);
  const cmt = nextState.commitments.find((c) => c.id === 'cmt-trip-1');
  assert.equal(cmt?.date, '2026-12-20', 'compromisso segue na data original até a confirmação');
  const proposal = nextState.proposals.find((p) => p.id === result.data?.proposalId);
  assert.equal(proposal?.type, 'reschedule_commitment');
  assert.equal(proposal?.status, 'pending');
  assert.equal(proposal?.payload.date, '2026-12-21');

  const committed = commitProposal(nextState, proposal!.id);
  assert.equal(committed.ok, true);
  const after = committed.nextState.commitments.find((c) => c.id === 'cmt-trip-1');
  assert.equal(after?.date, '2026-12-21', 'após confirmar o card, a remarcação é oficial');
  assert.equal(after?.startTime, '09:00');
});

test('D1: cancelar compromisso oficial pelo chat cria CARD; confirmar cancela com cascata', () => {
  const state = makeState();
  const { nextState, result } = executeGutoCapability(state, 'cancel_or_reschedule_commitment', {
    commitmentIdOrTitle: 'Viagem',
    action: 'cancel',
    reason: 'Viagem desmarcada pela empresa.',
  });
  assert.equal(result.ok, true);
  const proposal = nextState.proposals.find((p) => p.id === result.data?.proposalId);
  assert.equal(proposal?.payload.cancel, true);
  assert.equal(nextState.commitments.find((c) => c.id === 'cmt-trip-1')?.status, 'pendente');

  const committed = commitProposal(nextState, proposal!.id);
  assert.equal(committed.ok, true);
  assert.equal(committed.nextState.commitments.find((c) => c.id === 'cmt-trip-1')?.status, 'cancelado');
});

test('D1: recusar o card mantém o compromisso intacto', () => {
  const state = makeState();
  const { nextState, result } = executeGutoCapability(state, 'cancel_or_reschedule_commitment', {
    commitmentIdOrTitle: 'Viagem',
    action: 'cancel',
  });
  const proposalId = result.data?.proposalId as string;
  const rejected = rejectProposal(nextState, proposalId, 'Usuário recusou o card.');
  assert.equal(rejected.commitments.find((c) => c.id === 'cmt-trip-1')?.status, 'pendente');
  assert.equal(rejected.commitments.find((c) => c.id === 'cmt-trip-1')?.date, '2026-12-20');
});

test('D1/FECHAMENTO §06.4: registrar desfecho (complete) vira CARD de encerramento; confirmar conclui', () => {
  // O FECHAMENTO (fundador, 17/12/2026) supersede o desenho original da
  // D1: 'complete' é o encerramento composto do §06.4 — alteração
  // material pelo chat, logo passa pelo card como cancelar/remarcar.
  const state = makeState();
  const { nextState, result } = executeGutoCapability(state, 'cancel_or_reschedule_commitment', {
    commitmentIdOrTitle: 'Viagem',
    action: 'complete',
  });
  assert.equal(result.ok, true);
  assert.equal(nextState.commitments.find((c) => c.id === 'cmt-trip-1')?.status, 'pendente');
  const proposal = nextState.proposals.find((p) => p.type === 'close_commitment' && p.status === 'pending');
  assert.ok(proposal, 'card de encerramento pendente');
  const committed = commitProposal(nextState, proposal!.id);
  assert.equal(committed.ok, true, committed.message);
  assert.equal(committed.nextState.commitments.find((c) => c.id === 'cmt-trip-1')?.status, 'concluido');
});

// ---------- D3: adaptação do treino de hoje ----------

test('D3: adaptar o treino de hoje cria CARD e não muda a sessão', () => {
  const state = makeState();
  const { nextState, result } = executeGutoCapability(state, 'adapt_today_workout', {
    availableMinutes: 20,
    reason: 'Só 20 min hoje.',
  });
  assert.equal(result.ok, true);
  assert.equal(result.data?.requiresUserConfirmation, true);
  assert.equal(result.data?.appliedToState, false);
  assert.equal(nextState.workout.durationMin, 40, 'sessão oficial intacta até a confirmação');
  const proposal = nextState.proposals.find((p) => p.id === result.data?.proposalId);
  assert.equal(proposal?.type, 'adapt_today_workout');
  assert.equal(proposal?.status, 'pending');

  const committed = commitProposal(nextState, proposal!.id);
  assert.equal(committed.ok, true);
  assert.equal(committed.nextState.workout.durationMin, 20, 'após confirmar, a sessão adaptada é oficial');
  assert.equal(committed.nextState.weeklyPlan.planVersion, state.weeklyPlan.planVersion, 'ficha semanal intocada');
});

test('D3: recusar o card mantém a sessão original', () => {
  const state = makeState();
  const { nextState, result } = executeGutoCapability(state, 'adapt_today_workout', {
    availableMinutes: 20,
  });
  const rejected = rejectProposal(nextState, result.data?.proposalId as string, 'Usuário recusou.');
  assert.equal(rejected.workout.durationMin, 40);
});

test('D3: card de adaptação de ontem é obsoleto e não se aplica hoje', () => {
  const state = makeState();
  const { nextState, result } = executeGutoCapability(state, 'adapt_today_workout', {
    availableMinutes: 20,
  });
  const proposalId = result.data?.proposalId as string;
  const nextDay: GutoState = {
    ...nextState,
    activeDate: '2026-12-15',
    workout: { ...nextState.workout, date: '2026-12-15' },
  };
  const committed = commitProposal(nextDay, proposalId);
  assert.equal(committed.ok, false, 'card vencido não aplica');
  assert.equal(committed.nextState.workout.durationMin, 40);
  assert.equal(committed.nextState.proposals.find((p) => p.id === proposalId)?.status, 'rejected');
});

test('D3: sessão oportunista também vira CARD e preserva a missão na confirmação', () => {
  let state = makeState();
  state = {
    ...state,
    workout: { ...state.workout, status: 'descanso', exercises: [] },
    dailyMissions: [
      { operationalDay: '2026-12-14', type: 'HYDRATION', status: 'OPEN', validationMode: 'SELF_REPORT' },
    ],
  };
  // Dia-fonte = um dia de treino real do plano calibrado (exercícios do
  // catálogo oficial, com mídia verificada).
  const sourceDow = state.weeklyPlan.days.find((d) => !d.isRestDay && d.exercises.length > 0)?.dayOfWeek;
  assert.ok(sourceDow !== undefined, 'plano calibrado precisa de um dia de treino');
  const { nextState, result } = executeGutoCapability(state, 'adapt_today_workout', {
    opportunistic: true,
    sourceDayOfWeek: sourceDow,
  });
  assert.equal(result.ok, true);
  assert.equal(result.data?.requiresUserConfirmation, true);
  assert.equal(nextState.workout.status, 'descanso', 'nada é criado antes da confirmação');
  const proposal = nextState.proposals.find((p) => p.id === result.data?.proposalId);
  assert.equal(proposal?.type, 'adapt_today_workout');
  assert.equal(proposal?.payload.opportunistic, true);

  const committed = commitProposal(nextState, proposal!.id);
  assert.equal(committed.ok, true);
  assert.ok(committed.nextState.workout.exercises.length > 0, 'sessão oportunista criada após confirmar');
  const mission = (committed.nextState.dailyMissions ?? []).find((m) => m.operationalDay === '2026-12-14');
  assert.equal(mission?.type, 'HYDRATION', 'missão oficial preservada');
  assert.ok((mission?.opportunisticActivities ?? []).length > 0, 'atividade oportunista registrada na missão');
});

// ---------- D2: consulta endereçada por data ----------

function makeHistoryState(): GutoState {
  const state = makeState();
  return {
    ...state,
    workoutHistory: [
      {
        id: 'hist-1',
        date: '2026-12-13',
        title: 'Costas e bíceps',
        status: 'concluido',
        durationMin: 45,
        baseDurationMin: 45,
        adapted: false,
        completedSets: 12,
        totalSets: 12,
        tonnageKg: 3200,
      },
    ],
    exerciseFeedbackHistory: [
      {
        date: '2026-12-13',
        sourceSessionId: 'hist-1',
        provenanceStatus: 'verified',
        exerciseId: 'ex-r1',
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

test('D2: consulta por data passada devolve a sessão e o feedback daquela data', () => {
  const state = makeHistoryState();
  const { result } = executeGutoCapability(state, 'get_workout_context', { date: '2026-12-13' });
  assert.equal(result.ok, true);
  assert.equal(result.data?.found, true);
  const session = result.data?.session as { title: string } | null;
  const feedback = result.data?.feedback as Array<{ exerciseName: string; difficulty: string }> | undefined;
  assert.equal(session?.title, 'Costas e bíceps');
  assert.equal(feedback?.[0]?.exerciseName, 'Remada curvada');
  assert.equal(feedback?.[0]?.difficulty, 'PESADA');
});

test('D2: data sem registro devolve ausência explícita, nunca os dados de hoje', () => {
  const state = makeHistoryState();
  const { result } = executeGutoCapability(state, 'get_workout_context', { date: '2026-12-11' });
  assert.equal(result.ok, true);
  assert.equal(result.data?.found, false);
  assert.equal(result.data?.session, null);
  assert.ok(String(result.summary).includes('2026-12-11'));
  assert.ok(!String(result.summary).includes('Full Body A'), 'não vaza a sessão de hoje');
});

test('D2: data em formato inválido é recusada', () => {
  const state = makeHistoryState();
  const { result } = executeGutoCapability(state, 'get_workout_context', { date: '16/12/2026' });
  assert.equal(result.ok, false);
});
