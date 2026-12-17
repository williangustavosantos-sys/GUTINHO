import test from 'node:test';
import assert from 'node:assert/strict';
import { createCleanOnboardingState } from './guto-seed';
import { applyInitialCalibration, buildPercursoMaterialEvents, collectActivePhysicalLimitations, completeActivationPacto, commitProposal } from './guto-engine';
import { executeGutoCapability } from './guto-capabilities';
import { executeAuthoritativeDuoCommand, verifyTurnOfficialOutcome } from './guto-commands';
import { RevisionConflictError, type GutoRepository } from './guto-storage';
import type { Commitment, GutoState, MemoryEntry, WorkoutExercise, WorkoutSession } from './guto-types';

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
    safetyReadiness: {
      physical: 'pending_confirmation',
      food: withCard.safetyReadiness?.food ?? 'confirmed',
      physicalConfirmedAt: undefined,
      foodConfirmedAt: withCard.safetyReadiness?.foodConfirmedAt,
    },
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

// ---------- Encerramento (§06.4): card, efeitos compostos e porta irmã ----------

function makeTripState(): GutoState {
  const base = makeState();
  const trip: Commitment = {
    id: 'cmt-trip-close',
    date: '2026-12-10',
    endDate: '2026-12-12',
    startTime: '08:00',
    endTime: '20:00',
    title: 'Viagem a trabalho',
    category: 'viagem',
    priority: 'alta',
    status: 'pendente',
    source: 'guto',
  };
  const memories: MemoryEntry[] = [
    {
      id: 'mem-trip-ctx',
      category: 'ambiente',
      scope: 'temporary',
      status: 'active',
      content: 'Hospedado em hotel durante a viagem a trabalho',
      createdAt: '2026-12-11T09:00:00.000Z',
      pinned: false,
      source: 'manual',
    },
    {
      id: 'mem-trip-lim',
      category: 'limitacao',
      scope: 'temporary',
      status: 'active',
      content: 'Dor no joelho durante a viagem',
      createdAt: '2026-12-11T09:30:00.000Z',
      pinned: true,
      source: 'manual',
    },
    {
      id: 'mem-perm-pref',
      category: 'preferencia',
      scope: 'permanent',
      status: 'active',
      content: 'Prefere treinar no começo da manhã',
      createdAt: '2026-12-11T10:00:00.000Z',
      pinned: false,
      source: 'manual',
    },
  ];
  return { ...base, commitments: [trip], memories };
}

test('FECHAMENTO ENC-1: encerrar pelo chat cria CARD; a confirmação encerra e descarta só o temporário vinculado', () => {
  const state = makeTripState();
  const { nextState, result } = executeGutoCapability(state, 'resolve_commitment_status', {
    commitmentId: 'cmt-trip-close',
    status: 'concluido',
  });
  assert.equal(result.ok, true, result.summary);
  assert.equal(result.data?.proposalCreated, true);
  assert.equal(result.data?.appliedToState, false);
  // Nada encerrado ainda:
  assert.equal(nextState.commitments.find((c) => c.id === 'cmt-trip-close')?.status, 'pendente');
  assert.equal(nextState.memories.find((m) => m.id === 'mem-trip-ctx')?.status, 'active');
  const proposal = nextState.proposals.find((p) => p.type === 'close_commitment' && p.status === 'pending');
  assert.ok(proposal, 'card de encerramento pendente');

  const committed = commitProposal(nextState, proposal!.id);
  assert.equal(committed.ok, true, committed.message);
  assert.equal(committed.nextState.commitments.find((c) => c.id === 'cmt-trip-close')?.status, 'concluido');
  // Temporário vinculado descartado; segurança e permanente preservados:
  assert.equal(committed.nextState.memories.find((m) => m.id === 'mem-trip-ctx')?.status, 'resolved');
  assert.equal(committed.nextState.memories.find((m) => m.id === 'mem-trip-lim')?.status, 'active');
  assert.equal(committed.nextState.memories.find((m) => m.id === 'mem-perm-pref')?.status, 'active');
});

test('FECHAMENTO ENC-2: cancelar por resolve_commitment_status delega à porta do CARD (não cancela direto)', () => {
  const state = makeTripState();
  const { nextState, result } = executeGutoCapability(state, 'resolve_commitment_status', {
    commitmentId: 'cmt-trip-close',
    status: 'cancelado',
  });
  assert.equal(result.ok, true, result.summary);
  assert.equal(nextState.commitments.find((c) => c.id === 'cmt-trip-close')?.status, 'pendente');
  const proposal = nextState.proposals.find((p) => p.type === 'reschedule_commitment' && p.status === 'pending');
  assert.ok(proposal, 'card de cancelamento pendente');
  assert.equal(proposal!.payload.cancel, true);
  const committed = commitProposal(nextState, proposal!.id);
  assert.equal(committed.ok, true, committed.message);
  assert.equal(committed.nextState.commitments.find((c) => c.id === 'cmt-trip-close')?.status, 'cancelado');
});

test('FECHAMENTO ENC-3: card de encerramento obsoleto (compromisso já concluído por outro caminho) é rejeitado sem reaplicar efeitos', () => {
  const state = makeTripState();
  const { nextState } = executeGutoCapability(state, 'resolve_commitment_status', {
    commitmentId: 'cmt-trip-close',
    status: 'concluido',
  });
  const proposal = nextState.proposals.find((p) => p.type === 'close_commitment' && p.status === 'pending');
  assert.ok(proposal);
  // Outro caminho conclui antes (ex.: interface direta):
  const concludedElsewhere: GutoState = {
    ...nextState,
    commitments: nextState.commitments.map((c) => (c.id === 'cmt-trip-close' ? { ...c, status: 'concluido' as const } : c)),
  };
  const committed = commitProposal(concludedElsewhere, proposal!.id);
  assert.equal(committed.ok, false);
  assert.match(committed.message, /obsoleto/);
  // O contexto temporário NÃO foi descartado por um card vencido:
  assert.equal(committed.nextState.memories.find((m) => m.id === 'mem-trip-ctx')?.status, 'active');
});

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

test('FECHAMENTO FACH-1: correção de perfil com campos vira CARD; confirmar aplica a reavaliação', () => {
  const base = makeState();
  const proposed = executeGutoCapability(base, 'update_calibration_profile', { weightKg: 82 });
  assert.equal(proposed.result.ok, true);
  // Nada aplicado antes da confirmação:
  assert.equal(proposed.nextState.activation.calibration.weightKg, base.activation.calibration.weightKg);
  const proposal = proposed.nextState.proposals.find((p) => p.type === 'update_calibration_profile' && p.status === 'pending');
  assert.ok(proposal, 'card de perfil criado');
  const committed = commitProposal(proposed.nextState, proposal!.id);
  assert.equal(committed.ok, true);
  assert.equal(committed.nextState.activation.calibration.weightKg, 82);
});

test('FECHAMENTO FACH-2: confirmar perfil com limitações esvaziadas encadeia o card de prontidão física', () => {
  const trip = makeTripState();
  const base: GutoState = {
    ...trip,
    safetyReadiness: {
      physical: 'pending_confirmation',
      food: trip.safetyReadiness?.food ?? 'confirmed',
      physicalConfirmedAt: undefined,
      foodConfirmedAt: trip.safetyReadiness?.foodConfirmedAt,
    },
  };
  assert.notEqual(base.safetyReadiness?.physical, 'confirmed');
  const proposed = executeGutoCapability(base, 'update_calibration_profile', { limitations: '' });
  const proposal = proposed.nextState.proposals.find((p) => p.type === 'update_calibration_profile' && p.status === 'pending');
  assert.ok(proposal);
  const committed = commitProposal(proposed.nextState, proposal!.id);
  assert.equal(committed.ok, true);
  const readinessCard = committed.nextState.proposals.find(
    (p) => p.type === 'confirm_safety_readiness' && p.status === 'pending' && p.payload.domain === 'physical',
  );
  assert.ok(readinessCard, 'card de prontidão física encadeado na confirmação');
  // A prontidão NÃO foi auto-confirmada pelo card de perfil:
  assert.notEqual(committed.nextState.safetyReadiness?.physical, 'confirmed');
});

test('FECHAMENTO FACH-3: só prontidão (sem campos) NÃO cria card de perfil — fluxo direto de prontidão preservado', () => {
  const trip = makeTripState();
  const base: GutoState = {
    ...trip,
    safetyReadiness: {
      physical: trip.safetyReadiness?.physical ?? 'confirmed',
      food: 'pending_confirmation',
      physicalConfirmedAt: trip.safetyReadiness?.physicalConfirmedAt,
      foodConfirmedAt: undefined,
    },
  };
  const r = executeGutoCapability(base, 'update_calibration_profile', { confirmFoodReadiness: true });
  assert.equal(r.nextState.proposals.some((p) => p.type === 'update_calibration_profile'), false);
  assert.equal(
    r.nextState.proposals.some((p) => p.type === 'confirm_safety_readiness' && p.status === 'pending' && p.payload.domain === 'food'),
    true,
  );
});

test('FECHAMENTO EDIT-1: editar no Percurso remarca pela cascata (invalida o card aberto), renomeia e NÃO cria card', async () => {
  const base = makeTripState();
  // Card de remarcação aberto no chat para o mesmo compromisso:
  const withCard = executeGutoCapability(base, 'cancel_or_reschedule_commitment', {
    commitmentIdOrTitle: 'cmt-trip-close',
    action: 'reschedule',
    newDate: '2026-12-20',
    newStartTime: '10:00',
    newEndTime: '21:00',
  }).nextState;
  assert.equal(withCard.proposals.filter((p) => p.status === 'pending').length, 1);

  const repo = makeInMemoryRepo(withCard);
  const userId = withCard.access.userId;
  await executeAuthoritativeDuoCommand({
    userId,
    command: {
      type: 'edit_commitment',
      commitmentId: 'cmt-trip-close',
      title: 'Viagem a trabalho (SP)',
      date: '2026-12-15',
      startTime: '09:00',
      endTime: '19:00',
    },
    idempotencyKey: 'fech-edit1',
    expectedRevision: withCard.revision,
    repository: repo,
  });
  const after = await repo.load(userId);
  assert.ok(after);
  const cmt = after!.commitments.find((c) => c.id === 'cmt-trip-close');
  assert.equal(cmt?.date, '2026-12-15');
  assert.equal(cmt?.startTime, '09:00');
  assert.equal(cmt?.title, 'Viagem a trabalho (SP)');
  assert.equal(cmt?.status, 'pendente');
  // O card aberto no chat foi invalidado pela edição direta (§11.1):
  assert.equal(after!.proposals.filter((p) => p.status === 'pending').length, 0);
  assert.equal(after!.proposals.filter((p) => p.status === 'rejected').length, 1);
});

test('FECHAMENTO EDIT-2: editar compromisso já concluído é recusado', async () => {
  const base = makeTripState();
  const concluded: GutoState = {
    ...base,
    commitments: base.commitments.map((c) => ({ ...c, status: 'concluido' as const })),
  };
  const repo = makeInMemoryRepo(concluded);
  const userId = concluded.access.userId;
  const execution = await executeAuthoritativeDuoCommand({
    userId,
    command: { type: 'edit_commitment', commitmentId: 'cmt-trip-close', date: '2026-12-15' },
    idempotencyKey: 'fech-edit2',
    expectedRevision: concluded.revision,
    repository: repo,
  });
  assert.equal(execution.ok, false);
  assert.match(execution.error ?? '', /já está concluido/);
  const after = await repo.load(userId);
  assert.equal(after!.commitments.find((c) => c.id === 'cmt-trip-close')?.date, '2026-12-10');
});

test('FECHAMENTO ENC-4: concluir pela INTERFACE (toggle) aplica os mesmos efeitos do encerramento, sem card', async () => {
  const state = makeTripState();
  const repo = makeInMemoryRepo(state);
  const userId = state.access.userId;
  await executeAuthoritativeDuoCommand({
    userId,
    command: { type: 'toggle_commitment', commitmentId: 'cmt-trip-close' },
    idempotencyKey: 'fech-enc4-toggle',
    expectedRevision: state.revision,
    repository: repo,
  });
  const after = await repo.load(userId);
  assert.ok(after);
  assert.equal(after!.commitments.find((c) => c.id === 'cmt-trip-close')?.status, 'concluido');
  assert.equal(after!.memories.find((m) => m.id === 'mem-trip-ctx')?.status, 'resolved');
  assert.equal(after!.memories.find((m) => m.id === 'mem-trip-lim')?.status, 'active');
  assert.equal(after!.proposals.filter((p) => p.status === 'pending').length, 0, 'interface direta não cria card');
});

test('FECHAMENTO PERC-1: história material vem das fontes oficiais — sem decisionLog, sem teto de 15, sem duplicar compromisso cancelado por card', () => {
  const base = makeTripState();
  const state: GutoState = {
    ...base,
    decisionLog: Array.from({ length: 20 }, (_, i) => ({
      timestamp: `2026-12-1${i % 10}T10:00:00.000Z`,
      toolName: 'log_tecnico',
      humanLabel: 'Log técnico',
      summary: `linha técnica ${i}`,
      xpAwarded: 0,
    })) as GutoState['decisionLog'],
    proposals: [
      {
        id: 'prop-adapt-done',
        type: 'adapt_today_workout',
        title: 'Adaptar treino de hoje',
        summary: 'Treino de 60 virou 20 minutos por falta de tempo.',
        payload: {},
        status: 'approved',
        createdAt: '2026-12-11T09:00:00.000Z',
        resolvedAt: '2026-12-11T09:05:00.000Z',
      },
      {
        id: 'prop-cancel-done',
        type: 'reschedule_commitment',
        title: 'Cancelar: Viagem a trabalho',
        summary: 'Compromisso cancelado.',
        payload: { commitmentId: 'cmt-trip-close', cancel: true },
        status: 'approved',
        createdAt: '2026-12-11T10:00:00.000Z',
        resolvedAt: '2026-12-11T10:05:00.000Z',
      },
      {
        id: 'prop-pending',
        type: 'update_official_diet',
        title: 'Dieta nova pendente',
        summary: 'Ainda não confirmada.',
        payload: {},
        status: 'pending',
        createdAt: '2026-12-12T10:00:00.000Z',
      },
    ] as GutoState['proposals'],
    commitments: [
      {
        id: 'cmt-trip-close',
        title: 'Viagem a trabalho',
        date: '2026-12-10',
        endDate: '2026-12-12',
        startTime: '08:00',
        endTime: '20:00',
        category: 'trabalho',
        priority: 'alta',
        status: 'cancelado',
      },
    ] as GutoState['commitments'],
    workoutHistory: [
      {
        id: 'hist-1',
        date: '2026-12-13',
        title: 'Full Body A',
        status: 'concluido',
        durationMin: 45,
        baseDurationMin: 45,
        adapted: false,
        completedSets: 12,
        totalSets: 12,
        tonnageKg: 3000,
        validatedAt: '2026-12-13T19:00:00.000Z',
      },
    ] as GutoState['workoutHistory'],
    dailyMissions: [
      {
        operationalDay: '2026-12-13',
        type: 'WORKOUT',
        status: 'COMPLETED',
        outcome: 'completed',
        validationMode: 'REAL_VALIDATION',
        completedAt: '2026-12-13T19:05:00.000Z',
      },
      {
        operationalDay: '2026-12-13',
        type: 'HYDRATION',
        status: 'COMPLETED',
        outcome: 'completed',
        validationMode: 'SELF_REPORT',
        completedAt: '2026-12-13T20:00:00.000Z',
      },
    ] as GutoState['dailyMissions'],
  };
  const events = buildPercursoMaterialEvents(state);
  const kinds = events.map((e) => e.kind);
  // Adaptação executada e cancelamento executado aparecem:
  assert.ok(kinds.includes('workout_adapted'));
  assert.equal(kinds.filter((k) => k === 'commitment_cancelled').length, 1, 'cancelamento aparece UMA vez (card cobre o compromisso)');
  // Sessão de treino aparece; missão WORKOUT do mesmo dia NÃO duplica; HYDRATION aparece:
  assert.ok(kinds.includes('workout_session'));
  assert.equal(events.filter((e) => e.kind === 'mission_outcome').length, 1);
  assert.equal(events.find((e) => e.kind === 'mission_outcome')?.title, 'HYDRATION');
  // Proposta PENDENTE não é história:
  assert.equal(events.some((e) => e.title.includes('pendente')), false);
  // NADA vem do decisionLog:
  assert.equal(events.some((e) => e.detail.includes('linha técnica')), false);
  // Ordem temporal desc:
  assert.equal(events[0].date, '2026-12-13');
  assert.equal(events[events.length - 1].date, '2026-12-11');
});
