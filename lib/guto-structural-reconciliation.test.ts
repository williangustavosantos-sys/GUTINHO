import test from 'node:test';
import { isolateTestDataDir } from './guto-test-data-dir';
const TEST_DATA_DIR = isolateTestDataDir('guto-structural-reconciliation-');
import assert from 'node:assert/strict';
import type { GoogleGenAI } from '@google/genai';
import {
  cancelOrRescheduleCommitmentWithCascade,
  completeActivationPacto,
  rejectProposal,
} from './guto-engine';
import {
  executeGutoCapability,
  executeGutoCapabilityAsync,
} from './guto-capabilities';
import {
  executeAuthoritativeDuoCommand,
  verifyTurnOfficialOutcome,
} from './guto-commands';
import { buildPromptLayers } from './guto-agent';
import { retrieveRelevantMemories } from './guto-memory';
import { buildSemanticCognitiveContext } from './guto-cognitive-map';
import { buildWorkoutSessionForDate } from './guto-plans';
import { createCleanOnboardingState } from './guto-seed';
import type { GutoRepository } from './guto-storage';
import type { GutoState, WeeklyTrainingPlan } from './guto-types';

function buildReconciliationDuo(params?: {
  userId?: string;
  userName?: string;
  dateIso?: string;
  language?: 'pt-BR' | 'it-IT' | 'en-US';
  physical?: 'pending_confirmation' | 'confirmed';
  food?: 'pending_confirmation' | 'confirmed';
  allowSessionAdaptation?: boolean;
}): GutoState {
  const dateIso = params?.dateIso ?? '2026-12-07'; // Segunda-feira (dayOfWeek = 1)
  const userId = params?.userId ?? 'reconcil-duo-test';
  const clean = createCleanOnboardingState({
    dateIso,
    userId,
    language: params?.language ?? 'pt-BR',
  });
  const weeklyPlan: WeeklyTrainingPlan = {
    updatedAt: `${dateIso}T08:00:00.000Z`,
    planVersion: 2,
    prescribedBy: 'coach',
    coachName: 'Coach Marina',
    lockedByProfessional: true,
    allowSessionAdaptation: params?.allowSessionAdaptation ?? true,
    sourceLabel: 'Plano Coach Marina',
    days: [
      { dayOfWeek: 0, title: 'Descanso', focus: 'Recuperação', durationMin: 0, isRestDay: true, scheduledTime: '08:00', exercises: [] },
      {
        dayOfWeek: 1,
        title: 'Peito e Tríceps',
        focus: 'Peito',
        durationMin: 45,
        isRestDay: false,
        scheduledTime: '18:00',
        exercises: [
          {
            id: 'ex-supino',
            catalogId: 'ex_supino_reto_barra',
            kbId: 'supino_reto_barra',
            name: 'Supino reto com barra',
            muscleGroup: 'peito',
            equipment: 'barra',
            restSeconds: 90,
            sets: [
              { id: 's1', reps: 10, weightKg: 40, completed: false },
              { id: 's2', reps: 10, weightKg: 40, completed: false },
              { id: 's3', reps: 10, weightKg: 40, completed: false },
            ],
          },
        ],
      },
      { dayOfWeek: 2, title: 'Descanso', focus: 'Recuperação', durationMin: 0, isRestDay: true, scheduledTime: '08:00', exercises: [] },
      {
        dayOfWeek: 3,
        title: 'Costas e Bíceps',
        focus: 'Costas',
        durationMin: 45,
        isRestDay: false,
        scheduledTime: '18:00',
        exercises: [
          {
            id: 'ex-remada',
            catalogId: 'ex_remada_curvada',
            kbId: 'remada_curvada',
            name: 'Remada curvada',
            muscleGroup: 'costas',
            equipment: 'barra',
            restSeconds: 90,
            sets: [
              { id: 'r1', reps: 10, weightKg: 36, completed: false },
              { id: 'r2', reps: 10, weightKg: 36, completed: false },
            ],
          },
        ],
      },
      { dayOfWeek: 4, title: 'Descanso', focus: 'Recuperação', durationMin: 0, isRestDay: true, scheduledTime: '08:00', exercises: [] },
      { dayOfWeek: 5, title: 'Descanso', focus: 'Recuperação', durationMin: 0, isRestDay: true, scheduledTime: '08:00', exercises: [] },
      { dayOfWeek: 6, title: 'Descanso', focus: 'Recuperação', durationMin: 0, isRestDay: true, scheduledTime: '08:00', exercises: [] },
    ],
  };

  let state: GutoState = {
    ...clean,
    revision: 1,
    activeDate: dateIso,
    settings: {
      ...clean.settings,
      userName: params?.userName ?? 'Bianca',
      language: params?.language ?? 'pt-BR',
    },
    weeklyPlan,
    workout: buildWorkoutSessionForDate(weeklyPlan, dateIso, clean.settings.objective),
    safetyReadiness: {
      physical: params?.physical ?? 'confirmed',
      food: params?.food ?? 'confirmed',
    },
    foodSafetyVersion: 1,
    physicalSafetyVersion: 1,
  };
  state = completeActivationPacto(state, state.settings.userName);
  return {
    ...state,
    revision: 1,
    safetyReadiness: {
      physical: params?.physical ?? 'confirmed',
      food: params?.food ?? 'confirmed',
    },
  };
}

function createInMemoryRepository(initial: GutoState): GutoRepository {
  const store = new Map<string, GutoState>([[initial.access.userId, structuredClone(initial)]]);
  return {
    async load(userId) {
      const found = store.get(userId);
      return found ? structuredClone(found) : null;
    },
    async save(userId, state) {
      const next = structuredClone({ ...state, revision: (state.revision ?? 0) + 1 });
      store.set(userId, next);
      return structuredClone(next);
    },
    async saveWithRevisionCheck(userId, state) {
      const next = structuredClone({ ...state, revision: (state.revision ?? 0) + 1 });
      store.set(userId, next);
      return structuredClone(next);
    },
    async listAllUserIds() {
      return Array.from(store.keys());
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
}

// =========================================================================
// 1. VERACIDADE OPERACIONAL: recibos estruturados, state diff, execução parcial
// =========================================================================

test('1A. Multi-action partial execution emits structured receipts, versions, and governs reply without hiding failures or pending cards', () => {
  const preState = buildReconciliationDuo({ allowSessionAdaptation: false });

  // Action 1: real mutation (log water)
  const step1 = executeGutoCapability(preState, 'log_daily_intake', { waterMl: 500 });
  assert.equal(step1.result.ok, true);

  // Action 2: failed mutation (blocked by Coach authority)
  const step2 = executeGutoCapability(step1.nextState, 'adapt_today_workout', {
    availableMinutes: 20,
    reason: 'Pouco tempo hoje',
  });
  assert.equal(step2.result.ok, false);

  // Action 3: pending proposal (weekly plan adjustment)
  const step3 = executeGutoCapability(step2.nextState, 'propose_weekly_plan_adjustment', {
    sourceDayOfWeek: 3,
    dayOfWeek: 4,
    label: 'Costas e Bíceps',
    reason: 'Mover quarta para quinta',
  });
  assert.equal(step3.result.ok, true);
  const createdPropId = step3.result.proposalCreated?.id;
  assert.ok(createdPropId);

  const nowIso = new Date().toISOString();
  const verification = verifyTurnOfficialOutcome({
    preState,
    postState: step3.nextState,
    attempt: 1,
    committedRevision: 2,
    turnResult: {
      reply: 'Tudo certo! Registrei sua água, já encurtei o treino de hoje e movi o plano semanal.',
      nextState: step3.nextState,
      modelsUsed: ['gemini-test'],
      latencyMs: 12,
      actions: [
        {
          toolName: 'log_daily_intake',
          humanLabel: step1.result.humanLabel ?? 'Consumo registrado',
          summary: step1.result.summary,
          ok: true,
          timestamp: nowIso,
        },
        {
          toolName: 'adapt_today_workout',
          humanLabel: step2.result.humanLabel ?? 'Bloqueado',
          summary: step2.result.summary,
          ok: false,
          timestamp: nowIso,
        },
        {
          toolName: 'propose_weekly_plan_adjustment',
          humanLabel: step3.result.humanLabel ?? 'Proposta',
          summary: step3.result.summary,
          ok: true,
          timestamp: nowIso,
        },
      ],
      actionExecutions: [
        {
          toolName: 'log_daily_intake',
          ok: step1.result.ok,
          summary: step1.result.summary,
          data: step1.result.data,
        },
        {
          toolName: 'adapt_today_workout',
          ok: step2.result.ok,
          summary: step2.result.summary,
          error: step2.result.error,
          data: step2.result.data,
        },
        {
          toolName: 'propose_weekly_plan_adjustment',
          ok: step3.result.ok,
          summary: step3.result.summary,
          data: step3.result.data,
        },
      ],
      createdProposals: step3.result.proposalCreated ? [step3.result.proposalCreated] : [],
    },
  });

  assert.equal(verification.officialOutcome.partialExecution, true);
  assert.equal(verification.officialOutcome.verifiedMutationsCount, 1);
  assert.equal(verification.officialOutcome.failedActionsCount, 1);
  assert.equal(verification.officialOutcome.pendingProposalsCount, 1);
  assert.equal(verification.officialOutcome.actionReceipts?.length, 3);
  assert.equal(verification.officialOutcome.actionReceipts?.[0].toolName, 'log_daily_intake');
  assert.equal(verification.officialOutcome.actionReceipts?.[0].outcomeKind, 'verified_mutation');
  assert.equal(verification.officialOutcome.actionReceipts?.[0].appliedToState, true);
  assert.equal(verification.officialOutcome.actionReceipts?.[1].outcomeKind, 'failed');
  assert.equal(verification.officialOutcome.actionReceipts?.[2].outcomeKind, 'pending_proposal');
  assert.equal(verification.officialOutcome.failedActionReceipts?.length, 1);
  assert.equal(verification.officialOutcome.failedActionReceipts?.[0].toolName, 'adapt_today_workout');
  assert.equal(verification.officialOutcome.pendingProposalReceipts?.length, 1);
  assert.equal(verification.officialOutcome.pendingProposalReceipts?.[0].id, createdPropId);
  assert.deepEqual(verification.officialOutcome.stateVersions, {
    planVersion: 2,
    foodSafetyVersion: 1,
    physicalSafetyVersion: 1,
  });
  assert.equal(verification.replyWasGoverned, true);
  // Contrato EGM-B3: a fala afirmava como feito o que falhou (treino
  // encurtado) e o que só virou proposta (plano movido) — a governança
  // substitui a fala por UMA linha factual do card pendente, sem despejar
  // recibos nem razões internas no chat (os recibos vivem em officialOutcome).
  assert.match(verification.governedReply, /aguardando sua confirmação no card/i);
  assert.doesNotMatch(verification.governedReply, /encurtei o treino/i);
  assert.doesNotMatch(verification.governedReply, /Aplicado no estado oficial/i);
  assert.doesNotMatch(verification.governedReply, /Não aplicado:/i);
});

test('1B. State-diff verifier rejects phantom write claim when postState did not actually change', () => {
  const preState = buildReconciliationDuo();
  const nowIso = new Date().toISOString();
  const verification = verifyTurnOfficialOutcome({
    preState,
    postState: preState, // identical state: no actual mutation persisted!
    attempt: 1,
    committedRevision: 1,
    turnResult: {
      reply: 'Pronto, registrei 500 ml de água agora.',
      nextState: preState,
      modelsUsed: ['gemini-test'],
      latencyMs: 12,
      actions: [
        {
          toolName: 'log_daily_intake',
          humanLabel: 'Consumo registrado',
          summary: 'Suposto registro de água',
          ok: true,
          timestamp: nowIso,
        },
      ],
      actionExecutions: [
        {
          toolName: 'log_daily_intake',
          ok: true,
          summary: 'Suposto registro de água',
        },
      ],
      createdProposals: [],
    },
  });

  assert.equal(verification.officialOutcome.verifiedMutationsCount, 0);
  assert.equal(verification.officialOutcome.kind, 'unknown');
  assert.equal(verification.replyWasGoverned, true);
});

// =========================================================================
// 2. AQUISIÇÃO E CIRCULAÇÃO DO CONHECIMENTO (sem contaminação multi-assunto)
// =========================================================================

test('2A. Multi-topic message mentioning cards and shoulder pain does NOT contaminate food restrictions', async () => {
  const state = buildReconciliationDuo({ physical: 'pending_confirmation', food: 'pending_confirmation' });

  const res = await executeGutoCapabilityAsync(
    state,
    'record_operational_fact',
    {
      factType: 'FOOD_CONSTRAINT',
      canonicalKey: 'amendoim',
      summary: 'Alergia a amendoim',
    },
    {
      userMessage:
        'Me mostra os dois cards de confirmação; tenho dor no ombro direito ao empurrar e tenho alergia a amendoim.',
    },
  );

  assert.equal(res.result.ok, true);
  const activeFood = (res.nextState.foodRestrictions ?? []).filter((r) => r.status !== 'retracted');
  assert.equal(activeFood.length, 1);
  assert.equal(activeFood[0].normalizedTarget, 'amendoim');
  assert.equal(activeFood[0].classification, 'allergy');
  assert.equal(
    activeFood.some((r) => /ombro|card|empurrar/i.test(`${r.rawText} ${r.normalizedTarget}`)),
    false,
    'Fala sobre ombro ou cards jamais pode virar restrição alimentar',
  );

  // Now test querying/re-declaring an already-confirmed food restriction -> read_only, 0 LLM calls
  const repeated = await executeGutoCapabilityAsync(
    res.nextState,
    'record_operational_fact',
    {
      factType: 'FOOD_CONSTRAINT',
      canonicalKey: 'amendoim',
      summary: 'amendoim',
    },
    { userMessage: 'Lembrando que tenho alergia a amendoim.' },
  );
  assert.equal(repeated.result.ok, true);
  assert.equal(repeated.result.data?.alreadyConfirmed, true);
  assert.equal(repeated.result.data?.appliedToState, false);
  assert.equal(repeated.nextState, res.nextState);
});

test('2B. Card-presentation-only request does NOT create a new food restriction', async () => {
  const state = buildReconciliationDuo({ physical: 'pending_confirmation', food: 'pending_confirmation' });

  const res = await executeGutoCapabilityAsync(
    state,
    'record_operational_fact',
    {
      factType: 'FOOD_CONSTRAINT',
      summary: 'mostrar os dois cards',
    },
    {
      userMessage: 'Pode me mostrar os dois cards de confirmação agora?',
    },
  );

  assert.equal(res.result.ok, true);
  assert.equal(res.result.data?.outcomeKind, 'read_only');
  assert.equal(res.result.data?.appliedToState, false);
  assert.equal((res.nextState.foodRestrictions ?? []).length, 0);
});

// =========================================================================
// 3. PERSISTÊNCIA DAS INVALIDAÇÕES EM confirm_proposal (!res.ok)
// =========================================================================

test('3. Obsolete safety confirmation card invalidated during confirm_proposal persists as rejected after repository reload', async () => {
  const base = buildReconciliationDuo({ physical: 'pending_confirmation', food: 'pending_confirmation' });

  // Step 1: Create a "no_restrictions" food readiness card while foodSafetyVersion = 1
  const propRes = executeGutoCapability(
    base,
    'propose_safety_readiness_confirmation',
    {
      domain: 'food',
      declarationKind: 'no_restrictions',
      eatsEverything: true,
      summary: 'Confirmar ausência de restrições alimentares',
    },
    { userMessage: 'Não tenho nenhuma alergia nem restrição alimentar.' },
  );
  assert.equal(propRes.result.ok, true);
  const obsoleteProposalId = propRes.result.proposalCreated!.id;

  // Step 2: Simulate state moving forward with a new confirmed allergy (contradicting the old card)
  // while the old card still sits in state.proposals as 'pending' (e.g., stale client/snapshot race)
  const stalePendingState: GutoState = {
    ...propRes.nextState,
    foodSafetyVersion: (propRes.nextState.foodSafetyVersion ?? 0) + 1,
    foodRestrictions: [
      {
        id: 'fr-camarao',
        rawText: 'alergia a camarão',
        normalizedTarget: 'camarao',
        classification: 'allergy',
        status: 'confirmed',
        source: 'chat',
        recordedAt: '2026-12-07T09:00:00.000Z',
        updatedAt: '2026-12-07T09:00:00.000Z',
      },
    ],
  };

  const repo = createInMemoryRepository(stalePendingState);

  // Step 3: User clicks Confirm on the obsolete card via authoritative command
  const cmdRes = await executeAuthoritativeDuoCommand({
    userId: stalePendingState.access.userId,
    command: { type: 'confirm_proposal', proposalId: obsoleteProposalId },
    expectedRevision: stalePendingState.revision,
    idempotencyKey: 'idem-obsolete-card-01',
    operationalDate: stalePendingState.activeDate,
    repository: repo,
  });

  // Must fail cleanly AND persist the rejection to repository!
  assert.equal(cmdRes.ok, false);

  // Step 4: Reload from repository and verify card is NO LONGER pending!
  const reloaded = await repo.load(stalePendingState.access.userId);
  assert.ok(reloaded);
  const reloadedCard = reloaded.proposals.find((p) => p.id === obsoleteProposalId);
  assert.ok(reloadedCard);
  assert.equal(reloadedCard.status, 'rejected', 'Card obsoleto precisa persistir como rejected após reload');
  assert.ok(reloadedCard.invalidationReason);
  assert.equal(reloaded.safetyReadiness?.food, 'pending_confirmation');
});

// =========================================================================
// 4. DEPENDÊNCIAS CAUSAIS ENTRE COMPROMISSOS E PROPOSTAS
// =========================================================================

test('4A. Cancelling a confirmed commitment invalidates dependent pending weekly-plan proposal while preserving independent items', () => {
  const base = buildReconciliationDuo();
  const stateWithCommitments: GutoState = {
    ...base,
    commitments: [
      {
        id: 'comm-viagem-roma',
        date: '2026-12-09',
        startTime: '08:00',
        endTime: '20:00',
        title: 'Viagem para Roma',
        category: 'viagem',
        priority: 'alta',
        status: 'pendente',
        source: 'manual',
      },
      {
        id: 'comm-dentista',
        date: '2026-12-10',
        startTime: '14:00',
        endTime: '15:00',
        title: 'Consulta Dentista',
        category: 'saude',
        priority: 'media',
        status: 'pendente',
        source: 'manual',
      },
    ],
  };

  // Dependência explícita da viagem confirmada
  const depRes = executeGutoCapability(stateWithCommitments, 'propose_weekly_plan_adjustment', {
    sourceDayOfWeek: 3,
    dayOfWeek: 4,
    label: 'Costas e Bíceps',
    reason: 'Mover treino por causa da Viagem para Roma na quarta',
    dependsOnCommitmentId: 'comm-viagem-roma',
  });
  assert.equal(depRes.result.ok, true);
  const depProposal = depRes.result.proposalCreated!;
  assert.equal(depProposal.dependsOnCommitmentId, 'comm-viagem-roma');

  // Independent proposal (unrelated to Roma trip)
  const indepRes = executeGutoCapability(depRes.nextState, 'propose_commitment_change', {
    mode: 'schedule',
    title: 'Jantar com amigos',
    date: '2026-12-11',
    startTime: '20:00',
    endTime: '22:00',
    category: 'pessoal',
  });
  assert.equal(indepRes.result.ok, true);
  const indepProposal = indepRes.result.proposalCreated!;

  // Cancel "Viagem para Roma" -> must invalidate depProposal, preserve comm-dentista & indepProposal
  const cancelled = cancelOrRescheduleCommitmentWithCascade(indepRes.nextState, {
    commitmentId: 'comm-viagem-roma',
    action: 'cancel',
    reason: 'Viagem cancelada',
  });
  assert.equal(cancelled.ok, true);
  assert.equal(cancelled.invalidatedProposalsCount, 1);

  const afterDep = cancelled.nextState.proposals.find((p) => p.id === depProposal.id);
  const afterIndep = cancelled.nextState.proposals.find((p) => p.id === indepProposal.id);
  const afterDentist = cancelled.nextState.commitments.find((c) => c.id === 'comm-dentista');

  assert.equal(afterDep?.status, 'rejected');
  assert.equal(afterDep?.resolutionAction, 'cancelled');
  assert.equal(afterIndep?.status, 'pending', 'Proposta independente deve ser preservada');
  assert.equal(afterDentist?.status, 'pendente', 'Compromisso independente deve ser preservado');
});

test('4B. Rejecting/cancelling a pending commitment proposal cascades to dependent weekly-plan proposal while preserving independent proposals', () => {
  const base = buildReconciliationDuo();

  // Pending commitment proposal
  const commPropRes = executeGutoCapability(base, 'propose_commitment_change', {
    mode: 'schedule',
    title: 'Congresso em Milão',
    date: '2026-12-09',
    startTime: '09:00',
    endTime: '18:00',
    category: 'trabalho',
  });
  const commProp = commPropRes.result.proposalCreated!;

  // Dependent weekly-plan proposal referencing "Congresso em Milão"
  const depPlanRes = executeGutoCapability(commPropRes.nextState, 'propose_weekly_plan_adjustment', {
    sourceDayOfWeek: 3,
    dayOfWeek: 4,
    label: 'Costas e Bíceps',
    reason: 'Ajustar treino de quarta devido ao Congresso em Milão',
    dependsOnProposalId: commProp.id,
  });
  const depPlanProp = depPlanRes.result.proposalCreated!;
  assert.equal(depPlanProp.dependsOnProposalId, commProp.id);

  // Independent proposal
  const indepPropRes = executeGutoCapability(depPlanRes.nextState, 'propose_permanent_memory_or_setting', {
    kind: 'settings',
    title: 'Ajustar meta de água',
    summary: 'Subir meta de água para 3000 ml',
    waterMl: 3000,
  });
  const indepProp = indepPropRes.result.proposalCreated!;

  // Reject the pending commitment proposal
  const afterReject = rejectProposal(
    indepPropRes.nextState,
    commProp.id,
    'Usuário decidiu não ir ao congresso',
    undefined,
    'cancelled',
  );

  assert.equal(afterReject.proposals.find((p) => p.id === commProp.id)?.status, 'rejected');
  assert.equal(afterReject.proposals.find((p) => p.id === depPlanProp.id)?.status, 'rejected');
  assert.equal(afterReject.proposals.find((p) => p.id === depPlanProp.id)?.resolutionAction, 'cancelled');
  assert.equal(
    afterReject.proposals.find((p) => p.id === indepProp.id)?.status,
    'pending',
    'Proposta independente deve permanecer pendente',
  );
});

// =========================================================================
// 5. EFICIÊNCIA DA IA: conhecimento estruturado no dossiê + 0 embeddings redundantes
// =========================================================================

test('5A. buildPromptLayers injects app-owned structured knowledge directly into compactPulse', () => {
  const base = buildReconciliationDuo();
  const state: GutoState = {
    ...base,
    foodRestrictions: [
      {
        id: 'fr-1',
        rawText: 'alergia a nozes',
        normalizedTarget: 'nozes',
        classification: 'allergy',
        status: 'confirmed',
        source: 'chat',
        recordedAt: '2026-12-07T08:00:00.000Z',
        updatedAt: '2026-12-07T08:00:00.000Z',
      },
    ],
    commitments: [
      {
        id: 'c-1',
        date: '2026-12-08',
        startTime: '10:00',
        endTime: '11:00',
        title: 'Reunião Trimestral',
        category: 'trabalho',
        priority: 'alta',
        status: 'pendente',
        source: 'manual',
      },
    ],
  };

  const layers = buildPromptLayers(state, { userMessage: 'Como está meu treino e minha dieta hoje?' });
  const pulse = layers.contextDossierJson as Record<string, unknown>;

  assert.deepEqual(pulse.safetyReadiness, { physical: 'confirmed', food: 'confirmed' });
  assert.deepEqual(pulse.stateVersions, { plan: 2, food: 1, physical: 1 });
  assert.ok(pulse.workoutAuth);
  assert.ok(Array.isArray(pulse.todayWorkoutExercises));
  assert.equal((pulse.todayWorkoutExercises as string[]).length, 1);
  assert.match((pulse.todayWorkoutExercises as string[])[0], /40kg/);
  assert.ok(pulse.nutritionToday);
  assert.ok(Array.isArray(pulse.upcomingCommitments));
  assert.equal((pulse.upcomingCommitments as Array<{ id: string }>)[0].id, 'c-1');
  assert.ok(Array.isArray(pulse.confirmedFoodRestrictions));
  assert.equal((pulse.confirmedFoodRestrictions as string[])[0], 'nozes');
});

test('5B. Small memory sets and small cognitive maps make ZERO remote embedContent calls', async () => {
  let embedCalls = 0;
  const mockAi = {
    models: {
      embedContent: async () => {
        embedCalls += 1;
        return { embeddings: [{ values: new Array(768).fill(0.1) }] };
      },
    },
  } as unknown as GoogleGenAI;

  const base = buildReconciliationDuo();
  const state: GutoState = {
    ...base,
    memories: [
      {
        id: 'm1',
        category: 'rotina',
        scope: 'permanent',
        status: 'active',
        content: 'Treina às 18h depois do trabalho',
        createdAt: '2026-12-01T10:00:00.000Z',
        pinned: true,
        source: 'guto',
      },
      {
        id: 'm2',
        category: 'preferencia',
        scope: 'permanent',
        status: 'active',
        content: 'Prefere treinos curtos na quarta',
        createdAt: '2026-12-02T10:00:00.000Z',
        pinned: true,
        source: 'guto',
      },
    ],
    cognitiveMap: {
      episodes: [],
      learnings: [
        {
          id: 'lrn-1',
          domain: 'routine',
          statement: 'Prefere treinar às 18h após expediente',
          status: 'consolidated',
          supportingEpisodeIds: ['ep-1', 'ep-2'],
          contradictingEpisodeIds: [],
          validFrom: '2026-12-01',
          createdAt: '2026-12-01T10:00:00.000Z',
          updatedAt: '2026-12-02T10:00:00.000Z',
          revisionHistory: [],
        },
      ],
      relations: [],
      pendingConsolidationCount: 0,
    },
  };

  const memResult = await retrieveRelevantMemories({
    memories: state.memories,
    queryText: 'Qual horário prefiro treinar?',
    activeDate: state.activeDate,
    ai: mockAi,
  });
  assert.equal(memResult.mode, 'lexical_fallback');
  assert.equal(embedCalls, 0, 'Conjunto pequeno de memórias (<= 6) não deve chamar embedContent');

  const cogResult = await buildSemanticCognitiveContext({
    state,
    userMessage: 'Qual horário prefiro treinar?',
    ai: mockAi,
  });
  assert.equal(cogResult.retrievalMode, 'lexical_fallback');
  assert.equal(cogResult.activeLearnings.length, 1);
  assert.equal(embedCalls, 0, 'Mapa cognitivo pequeno (< 4 itens) não deve chamar embedContent');
});

test('Readback: two water receipts form a chronological chain or do not both verify', async () => {
  const { captureOfficialActionChanges } = await import('./guto-action-readback');
  const pre = buildReconciliationDuo();
  const first = executeGutoCapability(pre, 'log_daily_intake', { waterMl: 180 });
  const second = executeGutoCapability(first.nextState, 'log_daily_intake', { waterMl: 320 });
  const act = (a: GutoState, z: GutoState) => ({
    toolName: 'log_daily_intake', ok: true, summary: 'Água',
    changes: captureOfficialActionChanges('log_daily_intake', a, z),
  });
  const verify = (post: GutoState, actions: ReturnType<typeof act>[]) => verifyTurnOfficialOutcome({
    preState: pre, postState: post, attempt: 1, committedRevision: 7,
    turnResult: { reply: 'Mudei sua ficha para 90 minutos.', actions, actionExecutions: actions,
      nextState: post, createdProposals: [], modelsUsed: ['mock'], latencyMs: 1 },
  });
  const correct = verify(second.nextState, [act(pre, first.nextState), act(first.nextState, second.nextState)]);
  assert.equal(correct.officialOutcome.verifiedMutationsCount, 2);
  assert.deepEqual(correct.officialOutcome.actionReceipts?.map((a) => [a.committedRevision, a.changes?.[0]?.before, a.changes?.[0]?.after]), [[7, 0, 180], [7, 180, 500]]);
  assert.doesNotMatch(correct.governedReply, /90 minutos/);
  const duplicate = verify(first.nextState, [act(pre, first.nextState), act(pre, first.nextState)]);
  assert.equal(duplicate.officialOutcome.verifiedMutationsCount, 0);
});

test('Official readback: French-style water amount and rested claim cannot replace Italian official values', () => {
  const pre = buildReconciliationDuo({ language: 'it-IT', physical: 'pending_confirmation' });
  const s = { ...pre, waterByDate: { ...pre.waterByDate, [pre.activeDate]: 385 }, workout: { ...pre.workout, exercises: [] } };
  const ops = [{ toolName: 'get_workout_context', ok: true }, { toolName: 'get_nutrition_plan', ok: true, data: { view: 'hydration' } }];
  const x = verifyTurnOfficialOutcome({
    preState: s, postState: s, attempt: 1, committedRevision: s.revision,
    turnResult: { reply: "Oggi riposi. Hai bevuto 900 ml.", actions: ops, actionExecutions: ops,
      nextState: s, createdProposals: [], modelsUsed: ['mock'], latencyMs: 1 },
  });
  assert.match(x.governedReply, /385 ml/);
  assert.match(x.governedReply, /non eseguibile ora/);
  assert.match(x.governedReply, /18:00/);
  assert.doesNotMatch(x.governedReply, /900|riposi/);
});

test('A proposal rejection closes grandchildren by ID and leaves same-title independent cards intact', async () => {
  const { rejectProposal } = await import('./guto-engine');
  const base = buildReconciliationDuo();
  const parent = executeGutoCapability(base, 'propose_commitment_change', {
    mode: 'schedule', title: 'Ensaio Cedro', date: '2026-12-09', startTime: '16:20', endTime: '17:00', category: 'pessoal',
  }).result.proposalCreated!;
  const child = { ...parent, id: 'child', dependsOnProposalId: parent.id };
  const grandchild = { ...parent, id: 'grandchild', dependsOnProposalId: child.id };
  const independent = { ...parent, id: 'independent' };
  const before = { ...base, proposals: [parent, child, grandchild, independent] };
  const s = rejectProposal(before, parent.id, 'desistência', undefined, 'cancelled');
  assert.deepEqual(s.proposals.map((p) => p.status), ['rejected', 'rejected', 'rejected', 'pending']);
  assert.equal(rejectProposal(s, parent.id), s);
  const wrongEntity = verifyTurnOfficialOutcome({
    preState: before, postState: s, attempt: 1, committedRevision: 4,
    turnResult: { reply: 'Encerrei o outro.', actions: [{ toolName: 'resolve_pending_proposal', ok: true }],
      actionExecutions: [{ toolName: 'resolve_pending_proposal', ok: true, data: { resolvedPendingProposalId: independent.id } }],
      nextState: s, createdProposals: [], modelsUsed: ['mock'], latencyMs: 0 },
  });
  assert.equal(wrongEntity.officialOutcome.verifiedMutationsCount, 0);
});

test('PostgreSQL: a fresh safety card survives reload and only truly stale versions are rejected', {
  skip: !(process.env.SQL_HOST && process.env.SQL_DB_NAME),
}, async () => {
  const { serverFileGutoRepository: pg } = await import('./guto-storage');
  const { randomUUID } = await import('node:crypto');
  const id = 'receipt-version-' + randomUUID();
  const base = { ...buildReconciliationDuo({ userId: id, food: 'pending_confirmation' }), foodSafetyVersion: 4, physicalSafetyVersion: 6 };
  const runtime = { userMessage: 'Não tenho alergias ou restrições alimentares.' };
  const makeCard = (state: GutoState) => executeGutoCapability(state, 'propose_safety_readiness_confirmation',
    { domain: 'food', declarationKind: 'no_restrictions', eatsEverything: true }, runtime);
  const fresh = makeCard(base);
  assert.equal(fresh.result.ok, true);
  await pg.save(id, fresh.nextState);
  const reloaded = (await pg.load(id))!;
  assert.equal(reloaded.foodSafetyVersion, 4);
  assert.equal(reloaded.physicalSafetyVersion, 6);
  assert.equal(reloaded.proposals[0].basedOnFoodVersion, 4);
  const accepted = await executeAuthoritativeDuoCommand({ userId: id, command: { type: 'confirm_proposal', proposalId: reloaded.proposals[0].id },
    expectedRevision: reloaded.revision, idempotencyKey: randomUUID(), operationalDate: reloaded.activeDate, repository: pg });
  assert.equal(accepted.ok, true, accepted.error ?? accepted.message);
  assert.equal((await pg.load(id))!.proposals[0].status, 'approved');
  const latest = (await pg.load(id))!;
  const stale = makeCard(latest);
  assert.ok(stale.result.proposalCreated);
  await pg.save(id, { ...stale.nextState, foodSafetyVersion: (latest.foodSafetyVersion ?? 0) + 1 });
  const moved = (await pg.load(id))!;
  const rejected = await executeAuthoritativeDuoCommand({ userId: id, command: { type: 'confirm_proposal', proposalId: stale.result.proposalCreated!.id },
    expectedRevision: moved.revision, idempotencyKey: randomUUID(), operationalDate: moved.activeDate, repository: pg });
  assert.equal(rejected.ok, false);
  assert.equal((await pg.load(id))!.proposals.find((p) => p.id === stale.result.proposalCreated!.id)?.status, 'rejected');
});

test('Physical constraint guard: transient reports stay session-scoped and preference-only reports never become profile conditions', () => {
  const base = buildReconciliationDuo({ physical: 'pending_confirmation', food: 'pending_confirmation' });
  const record = (userMessage: string, canonicalKey: string) =>
    executeGutoCapability(base, 'record_operational_fact', {
      factType: 'PHYSICAL_CONSTRAINT', canonicalKey, summary: userMessage,
    }, { userMessage });

  // Durable declaration (lesion + avoid) keeps profile scope.
  const durable = record('Tenho uma lesão no ombro e devo evitar empurrar.', 'ombro');
  assert.equal(durable.result.ok, true, durable.result.error);
  assert.equal((durable.nextState.operationalFacts ?? []).find((f) => f.factType === 'PHYSICAL_CONSTRAINT')?.scope, 'profile');

  // Transient pain report is recorded only for the session, never as a permanent profile condition.
  const transient = record('Sinto dor no ombro direito ao empurrar hoje.', 'ombro_direito');
  assert.equal(transient.result.ok, true, transient.result.error);
  assert.equal((transient.nextState.operationalFacts ?? []).find((f) => f.canonicalKey === 'ombro_direito')?.scope, 'session');

  // Preference-only report mentioning a body part is not a physical condition at all:
  // it must generate no PHYSICAL_CONSTRAINT in any scope.
  const preference = record('Prefiro treinar ombro na máquina.', 'ombro_maquina');
  assert.equal(preference.result.ok, false);
  assert.equal(preference.nextState, base);

  // A report with no applicable physical evidence at all is refused without mutation.
  const noEvidence = record('Prefiro treinar em casa.', 'casa');
  assert.equal(noEvidence.result.ok, false);
  assert.equal(noEvidence.nextState, base);
});

test('Physical preference vs symptom vs durable declaration (PT/IT/EN unseen examples)', () => {
  const base = buildReconciliationDuo({ physical: 'pending_confirmation', food: 'pending_confirmation' });
  const record = (userMessage: string, canonicalKey: string) =>
    executeGutoCapability(base, 'record_operational_fact', {
      factType: 'PHYSICAL_CONSTRAINT', canonicalKey, summary: userMessage,
    }, { userMessage });
  const scopeOf = (r: ReturnType<typeof record>, key: string) =>
    (r.nextState.operationalFacts ?? []).find((f) => f.canonicalKey === key)?.scope;

  // Preferences stay preferences: refused as PHYSICAL_CONSTRAINT in every language.
  for (const [msg, key] of [
    ['Gosto mais de treinar ombro na máquina.', 'pref_pt'],
    ['Preferisco allenare la spalla alla macchina.', 'pref_it'],
    ['I prefer shoulder training on the machine.', 'pref_en'],
  ] as const) {
    const r = record(msg, key);
    assert.equal(r.result.ok, false, msg);
    assert.equal(r.nextState, base, msg);
  }

  // Transient symptom reports keep session protection in every language.
  for (const [msg, key] of [
    ['Sinto dor no joelho quando corro.', 'dor_pt'],
    ['Mi fa male la schiena quando mi alleno.', 'dor_it'],
    ['My lower back hurts when I train.', 'dor_en'],
  ] as const) {
    const r = record(msg, key);
    assert.equal(r.result.ok, true, `${msg}: ${r.result.error}`);
    assert.equal(scopeOf(r, key), 'session', msg);
  }

  // Durable limitation declarations keep profile scope in every language.
  for (const [msg, key] of [
    ['Tenho uma lesão no ombro e devo evitar empurrar.', 'dur_pt'],
    ['Ho una lesione alla spalla e devo evitare di spingere.', 'dur_it'],
    ['I have a shoulder injury and cannot push.', 'dur_en'],
  ] as const) {
    const r = record(msg, key);
    assert.equal(r.result.ok, true, `${msg}: ${r.result.error}`);
    assert.equal(scopeOf(r, key), 'profile', msg);
  }
});

test('M05 media gate: session start and newly completed sets require verified demonstration (server authority)', async () => {
  const exercise = (patch: Record<string, unknown>) => ({
    id: 'ex-media-test',
    name: 'Supino reto com barra',
    kbId: 'supino_reto_barra',
    catalogId: undefined,
    muscleGroup: 'Peitoral',
    movementPattern: 'horizontal_push',
    equipment: 'barra',
    restSeconds: 120,
    sets: [{ id: 'set-media-1', reps: 10, weightKg: 24, completed: false }],
    ...patch,
  });
  const withWorkout = (patch: Record<string, unknown>) => {
    const base = buildReconciliationDuo();
    return {
      ...base,
      workout: { ...base.workout, status: 'pendente' as const, exercises: [exercise(patch)] },
    } as GutoState;
  };
  const sendUpdate = async (state: GutoState, workout: GutoState['workout'], key: string) =>
    executeAuthoritativeDuoCommand({
      userId: state.access.userId,
      command: { type: 'update_workout_session', workout },
      expectedRevision: state.revision,
      idempotencyKey: key,
      operationalDate: state.activeDate,
      repository: createInMemoryRepository(state),
    });

  // Unknown exercise: start is refused server-side, distinct from physical restriction.
  const unknownState = withWorkout({ kbId: 'exercicio-inventado-xyz', catalogId: undefined, name: 'Exercício Inventado XYZ' });
  const blockedStart = await sendUpdate(unknownState, { ...unknownState.workout, status: 'em_andamento' }, 'm05-unknown-start');
  assert.equal(blockedStart.ok, false);
  assert.match(blockedStart.error ?? '', /demonstração|mídia/i);
  assert.doesNotMatch(blockedStart.error ?? '', /dor|limitaç|readiness/i);

  // Legacy resolved exercise (official physical MP4 exists): start allowed.
  const legacyState = withWorkout({});
  const allowedStart = await sendUpdate(legacyState, { ...legacyState.workout, status: 'em_andamento' }, 'm05-legacy-start');
  assert.equal(allowedStart.ok, true, allowedStart.error);

  // Newly completing a set on an unverified exercise is refused; uncompleting stays allowed.
  const runningUnknown = {
    ...unknownState,
    workout: { ...unknownState.workout, status: 'em_andamento' as const },
  } as GutoState;
  const completeSet = await sendUpdate(runningUnknown, {
    ...runningUnknown.workout,
    exercises: [{ ...runningUnknown.workout.exercises[0], sets: [{ ...runningUnknown.workout.exercises[0].sets[0], completed: true }] }],
  }, 'm05-unknown-set');
  assert.equal(completeSet.ok, false);
  assert.match(completeSet.error ?? '', /demonstração|mídia/i);

  const doneUnknown = {
    ...runningUnknown,
    workout: {
      ...runningUnknown.workout,
      exercises: [{ ...runningUnknown.workout.exercises[0], sets: [{ ...runningUnknown.workout.exercises[0].sets[0], completed: true }] }],
    },
  } as GutoState;
  const uncomplete = await sendUpdate(doneUnknown, {
    ...doneUnknown.workout,
    exercises: [{ ...doneUnknown.workout.exercises[0], sets: [{ ...doneUnknown.workout.exercises[0].sets[0], completed: false }] }],
  }, 'm05-unknown-unset');
  assert.equal(uncomplete.ok, true, uncomplete.error);

  // Concluded sessions stay immutable through the update path as well.
  const concluded = {
    ...legacyState,
    validatedWorkoutDates: [legacyState.activeDate],
    workout: {
      ...legacyState.workout,
      status: 'concluido' as const,
      exercises: [{ ...legacyState.workout.exercises[0], sets: [{ ...legacyState.workout.exercises[0].sets[0], completed: true }] }],
    },
  } as GutoState;
  const mutateConcluded = await sendUpdate(concluded, {
    ...concluded.workout,
    exercises: [{ ...concluded.workout.exercises[0], sets: [{ ...concluded.workout.exercises[0].sets[0], completed: false }] }],
  }, 'm05-concluded-mutate');
  assert.equal(mutateConcluded.ok, false);
});
