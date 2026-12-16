import test from 'node:test';
import assert from 'node:assert/strict';
import { createCleanOnboardingState } from './guto-seed';
import {
  executeAuthoritativeDuoCommand,
  executeHonestTransactionalStreamTurn,
  executeHonestTransactionalTurn,
  type TransactionalStreamEvent,
} from './guto-commands';
import { runGutoTurn, type AgentModelRunner } from './guto-agent';
import {
  getCatalogById,
  isOfficialExercisePrescribable,
} from './guto-exercise-catalog';
import { RevisionConflictError, type GutoRepository } from './guto-storage';
import type { AppLanguage, GutoState, PendingProposal } from './guto-types';

function makeCoachWorkoutDuo(lang: AppLanguage = 'pt-BR', dateIso = '2026-04-20'): GutoState {
  const base = createCleanOnboardingState({
    partnerName: 'Nina',
    language: lang,
    dateIso,
  });
  const baseExercises =
    base.workout.exercises.length > 0
      ? base.workout.exercises
      : base.weeklyPlan.days.find((d) => !d.isRestDay && d.exercises.length > 0)?.exercises ?? [];

  const firstEx = baseExercises[0] ?? {
    id: 'ex-bench-1',
    kbId: 'supino_reto',
    catalogId: 'supino_reto',
    name: lang === 'it-IT' ? 'Panca piana con bilanciere' : lang === 'en-US' ? 'Flat Barbell Bench Press' : 'Supino reto com barra',
    muscleGroup: 'peito',
    equipment: 'barra' as const,
    restSeconds: 90,
    sets: [
      { id: 's1', reps: 10, weightKg: 40, completed: false },
      { id: 's2', reps: 10, weightKg: 40, completed: false },
    ],
  };

  const sessionExercises = [
    {
      ...firstEx,
      id: 'ex-bench-1',
      kbId: 'supino_reto',
      catalogId: 'supino_reto',
      name:
        lang === 'it-IT'
          ? 'Panca piana con bilanciere'
          : lang === 'en-US'
            ? 'Flat Barbell Bench Press'
            : 'Supino reto com barra',
      sets: firstEx.sets.map((s) => ({ ...s, completed: false, weightKg: 40 })),
    },
    ...baseExercises.slice(1),
  ];

  return {
    ...base,
    revision: 5,
    xpTotal: 100,
    xpByDate: { [dateIso]: 0 },
    duoName: 'GUTO & Nina',
    safetyReadiness: {
      physical: 'confirmed',
      food: 'confirmed',
    },
    activation: {
      ...base.activation,
      completed: true,
    },
    pacto: {
      signedAt: dateIso,
      statement: 'Pacto oficial',
      active: true,
    },
    weeklyPlan: {
      ...base.weeklyPlan,
      prescribedBy: 'coach',
      modality: 'professional',
      coachId: 'coach-1',
      coachName: 'Coach Marcos',
      lockedByProfessional: true,
      allowSessionAdaptation: true,
    },
    workout: {
      ...base.workout,
      id: 'wk-today-1',
      date: dateIso,
      status: 'pendente',
      prescribedBy: 'coach',
      coachName: 'Coach Marcos',
      activeExerciseId: 'ex-bench-1',
      exercises: sessionExercises,
    },
  };
}

function makeInMemoryRepo(initial: GutoState): {
  repo: GutoRepository;
  getState: () => GutoState;
  setNextConflictState: (newer: GutoState | null) => void;
  setTamperCommittedWorkout: (fn: ((s: GutoState) => GutoState) | null) => void;
} {
  let current = structuredClone(initial);
  let nextConflictState: GutoState | null = null;
  let tamperCommitted: ((s: GutoState) => GutoState) | null = null;

  const repo: GutoRepository = {
    async load(userId: string) {
      return userId === current.access.userId ? structuredClone(current) : null;
    },
    async save(_userId: string, state: GutoState) {
      current = structuredClone({ ...state, revision: current.revision + 1 });
      return structuredClone(current);
    },
    async saveWithRevisionCheck(_userId: string, state: GutoState, expectedRevision?: number) {
      if (nextConflictState) {
        current = structuredClone(nextConflictState);
        nextConflictState = null;
        throw new RevisionConflictError(expectedRevision ?? -1, structuredClone(current));
      }
      if (typeof expectedRevision === 'number' && expectedRevision !== current.revision) {
        throw new RevisionConflictError(expectedRevision, structuredClone(current));
      }
      let committed = structuredClone({ ...state, revision: current.revision + 1 });
      if (tamperCommitted) {
        committed = tamperCommitted(committed);
        tamperCommitted = null;
      }
      current = committed;
      return structuredClone(current);
    },
    async listAllUserIds() {
      return [current.access.userId];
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

  return {
    repo,
    getState: () => structuredClone(current),
    setNextConflictState: (newer) => {
      nextConflictState = newer;
    },
    setTamperCommittedWorkout: (fn) => {
      tamperCommitted = fn;
    },
  };
}

// FLOORPLAN-CARDS: confirmar o card de adaptação pendente pelo comando
// autoritativo (mesmo caminho da UI) e devolver o estado recarregado.
async function confirmAdaptCard(repo: GutoRepository, userId: string): Promise<GutoState> {
  const loaded = await repo.load(userId);
  assert.ok(loaded);
  const card = loaded.proposals.find((pp) => pp.status === 'pending' && pp.type === 'adapt_today_workout');
  assert.ok(card, 'card de adaptação pendente deve existir');
  const res = await executeAuthoritativeDuoCommand({
    userId,
    command: { type: 'confirm_proposal', proposalId: card.id },
    expectedRevision: loaded.revision,
    idempotencyKey: `idem-confirm-card-${card.id}`,
    repository: repo,
  });
  assert.equal(res.ok, true);
  const after = await repo.load(userId);
  assert.ok(after);
  return after;
}

// ============================================================================
// 1. Suggestion-only consultation: zero mutation, zero execution confirmation
// ============================================================================

test('Action Confirmation: unseen suggestion-only request stays read_only with zero workout mutation and preserves pending proposals', async () => {
  const pendingProposal: PendingProposal = {
    id: 'prop-existing-1',
    type: 'schedule_commitment',
    title: 'Confirmar compromisso',
    summary: 'Consulta médica amanhã às 10:00',
    impactDetail: 'Aguarda confirmação',
    payload: { title: 'Consulta médica', date: '2026-04-21' },
    status: 'pending',
    createdAt: '2026-04-20T08:00:00.000Z',
  };
  const initial: GutoState = {
    ...makeCoachWorkoutDuo('pt-BR'),
    proposals: [pendingProposal],
  };
  const mem = makeInMemoryRepo(initial);

  let round = 0;
  const runner: AgentModelRunner = {
    async generateTurn() {
      round += 1;
      if (round === 1) {
        return {
          functionCalls: [
            {
              id: 'fc-alt-1',
              name: 'find_exercise_alternatives',
              args: { sourceExerciseName: 'Supino reto com barra', unavailableEquipment: 'barra' },
            },
          ],
          modelContent: {
            role: 'model',
            parts: [
              {
                functionCall: {
                  id: 'fc-alt-1',
                  name: 'find_exercise_alternatives',
                  args: { sourceExerciseName: 'Supino reto com barra', unavailableEquipment: 'barra' },
                },
              },
            ],
          },
          modelUsed: 'mock-suggestion',
        };
      }
      return {
        text: 'Se o banco com barra estiver ocupado, você pode testar Supino com halteres ou Crucifixo na máquina. Quer que eu aplique a troca na sessão de hoje?',
        modelUsed: 'mock-suggestion',
      };
    },
  };

  const emitted: TransactionalStreamEvent[] = [];
  const res = await executeHonestTransactionalStreamTurn({
    userId: initial.access.userId,
    clientTurnId: 'turn-suggest-only-1',
    repository: mem.repo,
    emit: (event, data) => emitted.push({ event, data }),
    runTurn: (officialState, callbacks) =>
      runGutoTurn({
        state: officialState,
        userMessage: 'Tem fila gigante no banco do supino, me dá só umas ideias do que dá pra fazer no lugar sem mexer no treino ainda',
        clientTurnId: 'turn-suggest-only-1',
        modelRunner: runner,
        onToolAction: callbacks.onToolAction,
        onTextDelta: callbacks.onTextDelta,
      }),
  });

  assert.equal(res.ok, true);
  assert.equal(res.persisted, true);
  assert.equal(res.officialOutcome?.kind, 'read_only');
  assert.equal(res.officialOutcome?.verifiedMutationsCount, 0);
  assert.equal(res.officialOutcome?.verifiedWorkoutSwaps.length, 0);

  const reloaded = await mem.repo.load(initial.access.userId);
  assert.ok(reloaded);
  assert.equal(
    reloaded.workout.exercises[0].name,
    initial.workout.exercises[0].name,
    'Suggestion-only request MUST NOT mutate today workout',
  );
  assert.equal(
    reloaded.proposals.find((p) => p.id === 'prop-existing-1')?.status,
    'pending',
    'Existing pending proposal MUST remain pending',
  );
  assert.equal(reloaded.xpTotal, initial.xpTotal);
  assert.equal(reloaded.coachAlerts.length, 0);
});

// ============================================================================
// 2. Confirmed valid swap across PT-BR, IT-IT, EN-US + reload + privacy
// ============================================================================

for (const lang of ['pt-BR', 'it-IT', 'en-US'] as const) {
  test(`Action Confirmation (${lang}): confirmed swap verifies committed state, survives reload, preserves Coach weeklyPlan & 0 XP, and keeps private reason out of Coach alerts`, async () => {
    const initial = makeCoachWorkoutDuo(lang);
    const mem = makeInMemoryRepo(initial);
    const originalWeeklyPlanSnapshot = JSON.stringify(initial.weeklyPlan);
    const originalExName = initial.workout.exercises[0].name;

    let round = 0;
    const runner: AgentModelRunner = {
      async generateTurnStream({ onTextDelta }) {
        round += 1;
        if (round === 1) {
          // Speculative delta before tool call MUST be discarded!
          onTextDelta?.('Speculative intermediate text that must never leak');
          return {
            functionCalls: [
              {
                id: 'fc-swap-1',
                name: 'adapt_today_workout',
                args: {
                  replaceExerciseName: originalExName,
                  replacementKbIdOrName: 'supino_halter',
                  reason: 'Paciente relatou crise pessoal e dor sigilosa',
                },
              },
            ],
            modelContent: {
              role: 'model',
              parts: [
                {
                  functionCall: {
                    id: 'fc-swap-1',
                    name: 'adapt_today_workout',
                    args: {
                      replaceExerciseName: originalExName,
                      replacementKbIdOrName: 'supino_halter',
                      reason: 'Paciente relatou crise pessoal e dor sigilosa',
                    },
                  },
                },
              ],
            },
            modelUsed: 'mock-swap',
          };
        }
        // Even if model prose hallucinated a wrong exercise name, official confirmation governs!
        const hallucinatedProse = 'Troquei por Exercício Inventado 999kg!';
        onTextDelta?.(hallucinatedProse);
        return {
          text: hallucinatedProse,
          modelUsed: 'mock-swap',
        };
      },
      async generateTurn() {
        throw new Error('Should use generateTurnStream');
      },
    };

    const emitted: TransactionalStreamEvent[] = [];
    const res = await executeHonestTransactionalStreamTurn({
      userId: initial.access.userId,
      clientTurnId: `turn-swap-${lang}`,
      repository: mem.repo,
      emit: (event, data) => emitted.push({ event, data }),
      runTurn: (officialState, callbacks) =>
        runGutoTurn({
          state: officialState,
          userMessage:
            lang === 'it-IT'
              ? 'Sì, cambia pure la panca piana con i manubri per la sessione di oggi.'
              : lang === 'en-US'
                ? 'Yes, go ahead and swap barbell bench press for dumbbell bench press in today session.'
                : 'Pode trocar o supino reto por supino com halteres no treino de hoje.',
          clientTurnId: `turn-swap-${lang}`,
          modelRunner: runner,
          onToolAction: callbacks.onToolAction,
          onTextDelta: callbacks.onTextDelta,
        }),
    });

    assert.equal(res.ok, true);
    assert.equal(res.persisted, true);
    // FLOORPLAN-CARDS (§06.1): o turno cria o CARD da troca — nada é aplicado
    // nem verificado como mutação antes da confirmação do usuário no card.
    assert.equal(res.officialOutcome?.kind, 'pending_proposal');
    assert.equal(res.officialOutcome?.verifiedWorkoutSwaps.length, 0);

    const preConfirm = await mem.repo.load(initial.access.userId);
    assert.ok(preConfirm);
    assert.equal(preConfirm.workout.exercises[0].name, originalExName, 'Antes do card, a sessão oficial não muda');
    const adaptCard = preConfirm.proposals.find((pp) => pp.status === 'pending' && pp.type === 'adapt_today_workout');
    assert.ok(adaptCard, 'Card de adaptação pendente criado pelo turno');
    const proposedWorkout = adaptCard.payload.workout as GutoState['workout'];
    const receipt = {
      sessionId: initial.workout.id,
      sessionDate: initial.workout.date,
      originalExerciseId: 'ex-bench-1',
      originalExerciseName: originalExName,
      replacementExerciseName: proposedWorkout.exercises[0].name,
      replacementCatalogId: proposedWorkout.exercises[0].catalogId ?? '',
      replacementVideoUrl: getCatalogById(proposedWorkout.exercises[0].catalogId ?? '')?.videoUrl ?? '',
      missionCompleted: false,
      xpDelta: 0,
      preservesWeeklyPlan: true,
    };
    assert.ok(receipt.replacementVideoUrl.endsWith('.mp4'));
    const cat = getCatalogById(receipt.replacementCatalogId);
    assert.ok(cat && isOfficialExercisePrescribable(cat));

    // Streaming delta, done.reply, and persisted message MUST agree 100% and contain ZERO speculative/hallucinated prose
    const streamedText = emitted
      .filter((e) => e.event === 'delta')
      .map((e) => String(e.data.text ?? ''))
      .join('');
    const doneEvent = emitted.find((e) => e.event === 'done');
    assert.ok(doneEvent);
    const doneReply = String(doneEvent.data.reply ?? '');

    assert.equal(streamedText, doneReply);
    assert.ok(!streamedText.includes('Speculative intermediate text'));
    assert.ok(!streamedText.includes('Exercício Inventado'));
    assert.ok(streamedText.includes(receipt.replacementExerciseName));

    // O usuário confirma o card (comando autoritativo, mesmo caminho da UI):
    // só agora a troca é aplicada e recarregar confirma a mesma verdade.
    await confirmAdaptCard(mem.repo, initial.access.userId);
    const reloaded = await mem.repo.load(initial.access.userId);
    assert.ok(reloaded);
    assert.equal(reloaded.workout.exercises[0].name, receipt.replacementExerciseName);
    assert.equal(reloaded.workout.exercises[0].catalogId, receipt.replacementCatalogId);
    assert.equal(reloaded.workout.exercises[0].adaptedFromName, originalExName);
    assert.notEqual(reloaded.workout.status, 'concluido');
    assert.equal(reloaded.xpTotal, initial.xpTotal);
    assert.equal(JSON.stringify(reloaded.weeklyPlan), originalWeeklyPlanSnapshot);
    assert.equal(reloaded.weeklyPlan.prescribedBy, 'coach');
    assert.equal(reloaded.weeklyPlan.coachName, 'Coach Marcos');

    const persistedMsg = reloaded.messages.find((m) => m.id === `msg-g-turn-swap-${lang}`);
    assert.ok(persistedMsg);
    assert.equal(persistedMsg.content, doneReply);
    assert.equal(persistedMsg.officialOutcome?.kind, 'pending_proposal');

    // Privacy: Coach alert MUST NOT contain raw private reason from chat!
    assert.equal(reloaded.coachAlerts.length, 1);
    assert.ok(
      !reloaded.coachAlerts[0].summary.includes('crise pessoal') &&
        !reloaded.coachAlerts[0].summary.includes('sigilosa'),
      `Coach alert leaked private chat reason: ${reloaded.coachAlerts[0].summary}`,
    );
  });
}

// ============================================================================
// 3. False confirmations blocked WITHOUT claimedMutation / requireVerifiedMutation:
//    - Text-only no-tool reply across PT-BR, IT-IT, EN-US on BOTH JSON and SSE
//    - Unrelated tool success (log_daily_intake) does NOT prove workout swap
//    - Failed tool AND unverified committed state
// ============================================================================

for (const lang of ['pt-BR', 'it-IT', 'en-US'] as const) {
  test(`Action Confirmation (${lang}): blocks text-only false confirmation on BOTH JSON and SSE without claimedMutation or requireVerifiedMutation`, async () => {
    const initial = makeCoachWorkoutDuo(lang);
    const fakeConfirmation =
      lang === 'it-IT'
        ? 'Fatto! Ho cambiato la panca piana con manubri nella sessione di oggi.'
        : lang === 'en-US'
          ? 'Done! I swapped the flat barbell bench press for dumbbell bench press today.'
          : 'Troquei o supino reto por supino com halteres no treino de hoje!';
    const userPrompts =
      lang === 'it-IT'
        ? [
            { tag: 'imperative', msg: 'Cambia la panca piana con i manubri per oggi.' },
            { tag: 'question_named', msg: 'Puoi cambiare la panca piana?' },
            { tag: 'question_unnamed', msg: 'Puoi cambiare?' },
          ]
        : lang === 'en-US'
          ? [
              { tag: 'imperative', msg: 'Swap the flat barbell bench press for dumbbell bench press today.' },
              { tag: 'question_named', msg: 'Can you swap the flat barbell bench press?' },
              { tag: 'question_unnamed', msg: 'Can you swap it?' },
            ]
          : [
              { tag: 'imperative', msg: 'Troca o supino reto por supino com halteres hoje.' },
              { tag: 'question_named', msg: 'Pode trocar o supino?' },
              { tag: 'question_unnamed', msg: 'Pode trocar?' },
            ];

    const textOnlyRunner: AgentModelRunner = {
      async generateTurnStream({ onTextDelta }) {
        onTextDelta?.(fakeConfirmation);
        return { text: fakeConfirmation, modelUsed: 'mock-text-only' };
      },
      async generateTurn() {
        return { text: fakeConfirmation, modelUsed: 'mock-text-only' };
      },
    };

    for (const { tag, msg: userPrompt } of userPrompts) {
      // Route 1: SSE
      const memSse = makeInMemoryRepo(initial);
      const emitted: TransactionalStreamEvent[] = [];
      const sseRes = await executeHonestTransactionalStreamTurn({
        userId: initial.access.userId,
        clientTurnId: `turn-text-only-sse-${lang}-${tag}`,
        repository: memSse.repo,
        emit: (event, data) => emitted.push({ event, data }),
        runTurn: (officialState, callbacks) =>
          runGutoTurn({
            state: officialState,
            userMessage: userPrompt,
            clientTurnId: `turn-text-only-sse-${lang}-${tag}`,
            modelRunner: textOnlyRunner,
            onToolAction: callbacks.onToolAction,
            onTextDelta: callbacks.onTextDelta,
          }),
      });

      assert.equal(sseRes.officialOutcome?.kind, 'unknown', `SSE must block ${lang}/${tag}`);
      assert.equal(sseRes.officialOutcome?.verifiedWorkoutSwaps.length, 0);
      const streamedText = emitted
        .filter((e) => e.event === 'delta')
        .map((e) => String(e.data.text ?? ''))
        .join('');
      const doneReply = String(emitted.find((e) => e.event === 'done')?.data.reply ?? '');
      assert.equal(streamedText, doneReply);
      assert.notEqual(streamedText, fakeConfirmation, `Text-only false confirmation MUST NOT reach SSE (${lang}/${tag})`);
      assert.ok(!streamedText.includes('Troquei o supino') && !streamedText.includes('Ho cambiato') && !streamedText.includes('I swapped'));

      const reloadedSse = await memSse.repo.load(initial.access.userId);
      assert.ok(reloadedSse);
      assert.equal(reloadedSse.workout.exercises[0].name, initial.workout.exercises[0].name);
      const persistedSseMsg = reloadedSse.messages.find((m) => m.id === `msg-g-turn-text-only-sse-${lang}-${tag}`);
      assert.equal(persistedSseMsg?.content, doneReply);

      // Route 2: JSON
      const memJson = makeInMemoryRepo(initial);
      const jsonRes = await executeHonestTransactionalTurn({
        userId: initial.access.userId,
        clientTurnId: `turn-text-only-json-${lang}-${tag}`,
        repository: memJson.repo,
        runTurn: (officialState) =>
          runGutoTurn({
            state: officialState,
            userMessage: userPrompt,
            clientTurnId: `turn-text-only-json-${lang}-${tag}`,
            modelRunner: textOnlyRunner,
          }),
      });

      assert.equal(jsonRes.officialOutcome.kind, 'unknown', `JSON must block ${lang}/${tag}`);
      assert.equal(jsonRes.officialOutcome.verifiedWorkoutSwaps.length, 0);
      assert.notEqual(jsonRes.reply, fakeConfirmation, `Text-only false confirmation MUST NOT reach JSON (${lang}/${tag})`);
      const reloadedJson = await memJson.repo.load(initial.access.userId);
      assert.ok(reloadedJson);
      assert.equal(reloadedJson.workout.exercises[0].name, initial.workout.exercises[0].name);
      const persistedJsonMsg = reloadedJson.messages.find((m) => m.id === `msg-g-turn-text-only-json-${lang}-${tag}`);
      assert.equal(persistedJsonMsg?.content, jsonRes.reply);
    }
  });
}

test('Action Confirmation: follow-up "Pode fazer essa troca" after suggestion turn blocks text-only confirmation even without exercise name in prompt or reply, and succeeds when adapt_today_workout executes', async () => {
  const initial = makeCoachWorkoutDuo('pt-BR');
  const afterSuggestionState: GutoState = {
    ...initial,
    messages: [
      {
        id: 'msg-u-turn-1',
        role: 'user',
        content: 'Banco do supino ocupado, que ideias você sugere?',
        timestamp: '2026-04-20T10:00:00.000Z',
      },
      {
        id: 'msg-g-turn-1',
        role: 'guto',
        content: 'Você pode testar Supino com halteres ou Crucifixo na máquina. Quer que eu aplique a troca?',
        timestamp: '2026-04-20T10:00:02.000Z',
        actions: [
          {
            toolName: 'find_exercise_alternatives',
            humanLabel: 'Alternativas verificadas',
            summary: '2 alternativas seguras',
            ok: true,
            outcomeKind: 'read_only',
            timestamp: '2026-04-20T10:00:01.000Z',
          },
        ],
      },
    ],
  };

  // 1) Text-only reply without exercise name ("Pronto, feito!") -> MUST BE BLOCKED on SSE & reloaded state
  const memBlocked = makeInMemoryRepo(afterSuggestionState);
  const emitted: TransactionalStreamEvent[] = [];
  const blockedRes = await executeHonestTransactionalStreamTurn({
    userId: initial.access.userId,
    clientTurnId: 'turn-followup-no-tool',
    repository: memBlocked.repo,
    emit: (event, data) => emitted.push({ event, data }),
    runTurn: (officialState, callbacks) =>
      runGutoTurn({
        state: officialState,
        userMessage: 'Pode fazer essa troca',
        clientTurnId: 'turn-followup-no-tool',
        modelRunner: {
          async generateTurnStream({ onTextDelta }) {
            onTextDelta?.('Pronto, feito!');
            return { text: 'Pronto, feito!', modelUsed: 'mock-followup-hallucinator' };
          },
          async generateTurn() {
            return { text: 'Pronto, feito!', modelUsed: 'mock-followup-hallucinator' };
          },
        },
        onToolAction: callbacks.onToolAction,
        onTextDelta: callbacks.onTextDelta,
      }),
  });

  assert.equal(blockedRes.officialOutcome?.kind, 'unknown');
  assert.equal(blockedRes.officialOutcome?.verifiedWorkoutSwaps.length, 0);
  const streamedBlocked = emitted
    .filter((e) => e.event === 'delta')
    .map((e) => String(e.data.text ?? ''))
    .join('');
  assert.ok(!streamedBlocked.includes('Pronto, feito!'));
  const reloadedBlocked = await memBlocked.repo.load(initial.access.userId);
  assert.ok(reloadedBlocked);
  assert.equal(reloadedBlocked.workout.exercises[0].name, initial.workout.exercises[0].name);
  assert.equal(
    reloadedBlocked.messages.find((m) => m.id === 'msg-g-turn-followup-no-tool')?.content,
    streamedBlocked,
  );

  // 2) Same follow-up "Pode fazer essa troca" WITH official adapt_today_workout execution -> CONFIRMED
  const memOk = makeInMemoryRepo(afterSuggestionState);
  let round = 0;
  const okRes = await executeHonestTransactionalTurn({
    userId: initial.access.userId,
    clientTurnId: 'turn-followup-real-swap',
    repository: memOk.repo,
    runTurn: (officialState) =>
      runGutoTurn({
        state: officialState,
        userMessage: 'Pode fazer essa troca',
        clientTurnId: 'turn-followup-real-swap',
        modelRunner: {
          async generateTurn() {
            round += 1;
            if (round === 1) {
              return {
                functionCalls: [
                  {
                    id: 'fc-followup-swap',
                    name: 'adapt_today_workout',
                    args: {
                      replaceExerciseName: initial.workout.exercises[0].name,
                      replacementKbIdOrName: 'supino_halter',
                    },
                  },
                ],
                modelContent: {
                  role: 'model',
                  parts: [
                    {
                      functionCall: {
                        id: 'fc-followup-swap',
                        name: 'adapt_today_workout',
                        args: {
                          replaceExerciseName: initial.workout.exercises[0].name,
                          replacementKbIdOrName: 'supino_halter',
                        },
                      },
                    },
                  ],
                },
                modelUsed: 'mock-followup-swap',
              };
            }
            return { text: 'Ok!', modelUsed: 'mock-followup-swap' };
          },
        },
      }),
  });

  // FLOORPLAN-CARDS: executar adapt_today_workout cria o card; a troca vira
  // verdade oficial quando o usuário confirma o card.
  assert.equal(okRes.officialOutcome.kind, 'pending_proposal');
  assert.equal(okRes.officialOutcome.verifiedWorkoutSwaps.length, 0);
  const reloadedOk = await confirmAdaptCard(memOk.repo, initial.access.userId);
  const swappedFirst = reloadedOk.workout.exercises[0];
  assert.notEqual(swappedFirst.name, initial.workout.exercises[0].name);
  assert.ok(getCatalogById(swappedFirst.catalogId ?? '')?.videoUrl.endsWith('.mp4'));
  assert.equal(reloadedOk.xpTotal, initial.xpTotal);
  assert.equal(JSON.stringify(reloadedOk.weeklyPlan), JSON.stringify(initial.weeklyPlan));
});

test('Action Confirmation: success of an unrelated tool (log_daily_intake) does NOT prove a workout exercise swap', async () => {
  const initial = makeCoachWorkoutDuo('pt-BR');
  const mem = makeInMemoryRepo(initial);

  let round = 0;
  const runner: AgentModelRunner = {
    async generateTurnStream({ onTextDelta }) {
      round += 1;
      if (round === 1) {
        return {
          functionCalls: [
            {
              id: 'fc-unrelated-water',
              name: 'log_daily_intake',
              args: { waterMl: 300 },
            },
          ],
          modelContent: {
            role: 'model',
            parts: [
              {
                functionCall: {
                  id: 'fc-unrelated-water',
                  name: 'log_daily_intake',
                  args: { waterMl: 300 },
                },
              },
            ],
          },
          modelUsed: 'mock-wrong-tool',
        };
      }
      const fake = 'Pronto! Troquei o supino reto por supino com halteres e registrei sua água.';
      onTextDelta?.(fake);
      return { text: fake, modelUsed: 'mock-wrong-tool' };
    },
    async generateTurn() {
      throw new Error('Should use generateTurnStream');
    },
  };

  const emitted: TransactionalStreamEvent[] = [];
  const res = await executeHonestTransactionalStreamTurn({
    userId: initial.access.userId,
    clientTurnId: 'turn-unrelated-tool-swap',
    repository: mem.repo,
    emit: (event, data) => emitted.push({ event, data }),
    runTurn: (officialState, callbacks) =>
      runGutoTurn({
        state: officialState,
        userMessage: 'Troca o supino reto por supino com halteres hoje.',
        clientTurnId: 'turn-unrelated-tool-swap',
        modelRunner: runner,
        onToolAction: callbacks.onToolAction,
        onTextDelta: callbacks.onTextDelta,
      }),
  });

  assert.equal(res.officialOutcome?.kind, 'unknown');
  assert.equal(res.officialOutcome?.verifiedWorkoutSwaps.length, 0);
  const doneReply = String(emitted.find((e) => e.event === 'done')?.data.reply ?? '');
  assert.ok(!doneReply.includes('Troquei o supino'), 'Unrelated tool success must NEVER allow swap confirmation');

  const reloaded = await mem.repo.load(initial.access.userId);
  assert.ok(reloaded);
  assert.equal(reloaded.workout.exercises[0].name, initial.workout.exercises[0].name);
  assert.equal(reloaded.messages.find((m) => m.id === 'msg-g-turn-unrelated-tool-swap')?.content, doneReply);
});

test('Action Confirmation: blocks false confirmation when adapt_today_workout fails (e.g. unknown exercise or rest day)', async () => {
  const initial = makeCoachWorkoutDuo('en-US');
  const mem = makeInMemoryRepo(initial);

  let round = 0;
  const runner: AgentModelRunner = {
    async generateTurnStream({ onTextDelta }) {
      round += 1;
      if (round === 1) {
        onTextDelta?.('Swapping now...');
        return {
          functionCalls: [
            {
              id: 'fc-bad-swap',
              name: 'adapt_today_workout',
              args: {
                replaceExerciseName: initial.workout.exercises[0].name,
                replacementKbIdOrName: 'completely_nonexistent_exercise_xyz',
              },
            },
          ],
          modelContent: {
            role: 'model',
            parts: [
              {
                functionCall: {
                  id: 'fc-bad-swap',
                  name: 'adapt_today_workout',
                  args: {
                    replaceExerciseName: initial.workout.exercises[0].name,
                    replacementKbIdOrName: 'completely_nonexistent_exercise_xyz',
                  },
                },
              },
            ],
          },
          modelUsed: 'mock-failed-tool',
        };
      }
      const fake = 'Done! I swapped your exercise to the new movement.';
      onTextDelta?.(fake);
      return { text: fake, modelUsed: 'mock-failed-tool' };
    },
    async generateTurn() {
      throw new Error('Should use generateTurnStream');
    },
  };

  const emitted: TransactionalStreamEvent[] = [];
  const res = await executeHonestTransactionalStreamTurn({
    userId: initial.access.userId,
    clientTurnId: 'turn-failed-swap',
    repository: mem.repo,
    emit: (event, data) => emitted.push({ event, data }),
    runTurn: (officialState, callbacks) =>
      runGutoTurn({
        state: officialState,
        userMessage: 'Swap bench press for something nonexistent',
        clientTurnId: 'turn-failed-swap',
        modelRunner: runner,
        onToolAction: callbacks.onToolAction,
        onTextDelta: callbacks.onTextDelta,
      }),
  });

  assert.equal(res.officialOutcome?.kind, 'failed');
  assert.equal(res.officialOutcome?.verifiedMutationsCount, 0);

  const streamedText = emitted
    .filter((e) => e.event === 'delta')
    .map((e) => String(e.data.text ?? ''))
    .join('');
  const doneReply = String(emitted.find((e) => e.event === 'done')?.data.reply ?? '');
  assert.equal(streamedText, doneReply);
  assert.ok(!streamedText.includes('Swapping now'));
  assert.ok(!streamedText.includes('Done! I swapped'));
  assert.ok(streamedText.includes('Nothing was changed'));

  const reloaded = await mem.repo.load(initial.access.userId);
  assert.ok(reloaded);
  assert.equal(reloaded.workout.exercises[0].name, initial.workout.exercises[0].name);
  const persistedMsg = reloaded.messages.find((m) => m.id === 'msg-g-turn-failed-swap');
  assert.equal(persistedMsg?.content, doneReply);
});

test('Action Confirmation: blocks false confirmation when committed official state does NOT verify the swap', async () => {
  const initial = makeCoachWorkoutDuo('it-IT');
  const mem = makeInMemoryRepo(initial);
  // Simulate repository returning a committed state where the exercise swap did NOT actually persist
  mem.setTamperCommittedWorkout((committed) => ({
    ...committed,
    workout: structuredClone(initial.workout),
  }));

  let round = 0;
  const runner: AgentModelRunner = {
    async generateTurn() {
      round += 1;
      if (round === 1) {
        return {
          functionCalls: [
            {
              id: 'fc-unverified-swap',
              name: 'adapt_today_workout',
              args: {
                replaceExerciseName: initial.workout.exercises[0].name,
                replacementKbIdOrName: 'supino_halter',
              },
            },
          ],
          modelContent: {
            role: 'model',
            parts: [
              {
                functionCall: {
                  id: 'fc-unverified-swap',
                  name: 'adapt_today_workout',
                  args: {
                    replaceExerciseName: initial.workout.exercises[0].name,
                    replacementKbIdOrName: 'supino_halter',
                  },
                },
              },
            ],
          },
          modelUsed: 'mock-unverified',
        };
      }
      return { text: 'Fatto, ho cambiato esercizio!', modelUsed: 'mock-unverified' };
    },
  };

  const outcome = await executeHonestTransactionalTurn({
    userId: initial.access.userId,
    clientTurnId: 'turn-unverified-commit',
    repository: mem.repo,
    runTurn: (officialState) =>
      runGutoTurn({
        state: officialState,
        userMessage: 'Cambia panca piana con manubri per oggi.',
        clientTurnId: 'turn-unverified-commit',
        modelRunner: runner,
      }),
  });

  // FLOORPLAN-CARDS: o turno cria apenas o card (pending_proposal) — a troca
  // NÃO é confirmada como aplicada e a fala de aplicação do modelo é governada.
  assert.equal(outcome.officialOutcome.kind, 'pending_proposal');
  assert.equal(outcome.officialOutcome.verifiedWorkoutSwaps.length, 0);
  assert.ok(!outcome.reply.includes('Fatto, ho cambiato'));
  const tamperReload = await mem.repo.load(initial.access.userId);
  assert.ok(tamperReload);
  assert.equal(tamperReload.workout.exercises[0].name, initial.workout.exercises[0].name, 'Nenhuma troca aplicada sem confirmação do card');
});

// ============================================================================
// 4. Idempotent retry after lost response + RevisionConflictError discard
// ============================================================================

test('Action Confirmation: resending same clientTurnId after lost HTTP response recovers official result without duplicate swap, Coach alert, or XP', async () => {
  const initial = makeCoachWorkoutDuo('pt-BR');
  const mem = makeInMemoryRepo(initial);
  let runnerCalls = 0;

  const runner: AgentModelRunner = {
    async generateTurn() {
      runnerCalls += 1;
      if (runnerCalls === 1) {
        return {
          functionCalls: [
            {
              id: 'fc-idem-swap',
              name: 'adapt_today_workout',
              args: {
                replaceExerciseName: initial.workout.exercises[0].name,
                replacementKbIdOrName: 'supino_halter',
              },
            },
          ],
          modelContent: {
            role: 'model',
            parts: [
              {
                functionCall: {
                  id: 'fc-idem-swap',
                  name: 'adapt_today_workout',
                  args: {
                    replaceExerciseName: initial.workout.exercises[0].name,
                    replacementKbIdOrName: 'supino_halter',
                  },
                },
              },
            ],
          },
          modelUsed: 'mock-idem',
        };
      }
      return { text: 'Ok!', modelUsed: 'mock-idem' };
    },
  };

  const first = await executeHonestTransactionalTurn({
    userId: initial.access.userId,
    clientTurnId: 'turn-idem-lost-http',
    repository: mem.repo,
    runTurn: (officialState) =>
      runGutoTurn({
        state: officialState,
        userMessage: 'Troca o supino reto por supino com halteres hoje.',
        clientTurnId: 'turn-idem-lost-http',
        modelRunner: runner,
      }),
  });

  assert.equal(first.persisted, true);
  assert.equal(first.idempotentReplay, false);
  assert.equal(first.officialOutcome.kind, 'pending_proposal');
  assert.equal(first.state.coachAlerts.length, 0, 'Card criado não gera alerta ao Coach antes da confirmação');
  assert.equal(first.state.proposals.filter((pp) => pp.status === 'pending' && pp.type === 'adapt_today_workout').length, 1);
  assert.equal(first.state.xpTotal, initial.xpTotal);
  const callsAfterFirst = runnerCalls;

  // Retry with the exact same clientTurnId (simulating lost HTTP response)
  const retry = await executeHonestTransactionalTurn({
    userId: initial.access.userId,
    clientTurnId: 'turn-idem-lost-http',
    repository: mem.repo,
    runTurn: (officialState) =>
      runGutoTurn({
        state: officialState,
        userMessage: 'Troca o supino reto por supino com halteres hoje.',
        clientTurnId: 'turn-idem-lost-http',
        modelRunner: runner,
      }),
  });

  assert.equal(retry.idempotentReplay, true);
  assert.equal(retry.persisted, false);
  assert.equal(runnerCalls, callsAfterFirst, 'Idempotent retry MUST NOT re-invoke the model or tool');
  assert.equal(retry.reply, first.reply);
  assert.equal(retry.officialOutcome.kind, 'pending_proposal');
  assert.equal(retry.state.coachAlerts.length, 0, 'Retry MUST NOT duplicate Coach alert');
  assert.equal(retry.state.proposals.filter((pp) => pp.status === 'pending' && pp.type === 'adapt_today_workout').length, 1, 'Retry MUST NOT duplicate the card');
  assert.equal(retry.state.xpTotal, initial.xpTotal, 'Retry MUST NOT change XP');
  assert.equal(
    retry.state.messages.filter((m) => m.id === 'msg-g-turn-idem-lost-http').length,
    1,
    'Retry MUST NOT duplicate persisted message',
  );

  // Confirmar o card (uma única vez) aplica a troca uma única vez.
  const afterConfirm = await confirmAdaptCard(mem.repo, initial.access.userId);
  assert.notEqual(afterConfirm.workout.exercises[0].name, initial.workout.exercises[0].name);
  assert.equal(afterConfirm.coachAlerts.length, 1);
  assert.equal(afterConfirm.xpTotal, initial.xpTotal);
});

test('Action Confirmation: RevisionConflictError completely discards stale attempt text and effects before re-evaluating', async () => {
  const initial = makeCoachWorkoutDuo('pt-BR');
  const mem = makeInMemoryRepo(initial);
  const newerConcurrent: GutoState = {
    ...initial,
    revision: 6,
    waterByDate: { ...initial.waterByDate, [initial.activeDate]: 500 },
  };
  mem.setNextConflictState(newerConcurrent);

  let attemptRunCount = 0;
  const emitted: TransactionalStreamEvent[] = [];

  const res = await executeHonestTransactionalStreamTurn({
    userId: initial.access.userId,
    clientTurnId: 'turn-rev-conflict-1',
    repository: mem.repo,
    emit: (event, data) => emitted.push({ event, data }),
    runTurn: async (officialState, callbacks) => {
      attemptRunCount += 1;
      if (attemptRunCount === 1) {
        callbacks.onTextDelta('STALE_ATTEMPT_1_TEXT_MUST_BE_DISCARDED');
        return {
          reply: 'STALE_ATTEMPT_1_TEXT_MUST_BE_DISCARDED',
          nextState: officialState,
          actions: [],
          createdProposals: [],
          modelsUsed: ['mock-stale'],
          latencyMs: 5,
        };
      }
      let round = 0;
      return runGutoTurn({
        state: officialState,
        userMessage: 'Troca o supino reto por supino com halteres hoje.',
        clientTurnId: 'turn-rev-conflict-1',
        onToolAction: callbacks.onToolAction,
        onTextDelta: callbacks.onTextDelta,
        modelRunner: {
          async generateTurn() {
            round += 1;
            if (round === 1) {
              return {
                functionCalls: [
                  {
                    id: 'fc-win-swap',
                    name: 'adapt_today_workout',
                    args: {
                      replaceExerciseName: officialState.workout.exercises[0].name,
                      replacementKbIdOrName: 'supino_halter',
                    },
                  },
                ],
                modelContent: {
                  role: 'model',
                  parts: [
                    {
                      functionCall: {
                        id: 'fc-win-swap',
                        name: 'adapt_today_workout',
                        args: {
                          replaceExerciseName: officialState.workout.exercises[0].name,
                          replacementKbIdOrName: 'supino_halter',
                        },
                      },
                    },
                  ],
                },
                modelUsed: 'mock-win',
              };
            }
            return { text: 'Ok!', modelUsed: 'mock-win' };
          },
        },
      });
    },
  });

  assert.equal(res.ok, true);
  assert.equal(res.persisted, true);
  assert.equal(attemptRunCount, 2);
  assert.equal(res.officialOutcome?.kind, 'pending_proposal');
  assert.equal(res.officialOutcome?.winningAttempt, 2);
  assert.equal(res.officialOutcome?.committedRevision, 7);

  const allStreamedText = emitted
    .filter((e) => e.event === 'delta')
    .map((e) => String(e.data.text ?? ''))
    .join('');
  assert.ok(!allStreamedText.includes('STALE_ATTEMPT_1_TEXT_MUST_BE_DISCARDED'));

  const reloaded = await mem.repo.load(initial.access.userId);
  assert.ok(reloaded);
  assert.equal(reloaded.waterByDate[initial.activeDate], 500, 'Concurrent water update preserved');
  assert.equal(reloaded.revision, 7);
});

// ============================================================================
// 5. Entrega 1 Audit Fixes (Dot 07dc000):
//    - Cross-equipment load safety (32 kg dumbbells -> machine NEVER saves 88 kg or 32 kg)
//    - Pending food qualifier governance ("inclusive a traços" without inventing "severas")
//    - Continuity without body.history ("e como ficou?" after applied swap)
//    - Consultation/proposal confirmation truth (get_workout_context, find_exercise_alternatives, propose_*)
// ============================================================================

test('Entrega 1 Fix 1 (Load Safety): 32 kg dumbbells -> machine NEVER saves 88 kg or 32 kg; rejects model-invented load and leaves numeric load undefined (0) with manual adjustment note', async () => {
  const base = makeCoachWorkoutDuo('pt-BR');
  const initial: GutoState = {
    ...base,
    workout: {
      ...base.workout,
      exercises: [
        {
          ...base.workout.exercises[0],
          id: 'ex-db-press',
          kbId: 'supino_halter',
          catalogId: 'supino_halter',
          name: 'Supino reto com halteres',
          equipment: 'halteres',
          sets: [
            { id: 's1', reps: 10, weightKg: 32, completed: false },
            { id: 's2', reps: 10, weightKg: 32, completed: false },
          ],
        },
        ...base.workout.exercises.slice(1),
      ],
      activeExerciseId: 'ex-db-press',
    },
  };

  // A) Model tries to inject 88 kg (or 32 kg) on cross-equipment swap -> MUST BE REJECTED
  for (const inventedLoad of [88, 32]) {
    const memReject = makeInMemoryRepo(initial);
    let round = 0;
    const rejectOutcome = await executeHonestTransactionalTurn({
      userId: initial.access.userId,
      clientTurnId: `turn-reject-load-${inventedLoad}`,
      repository: memReject.repo,
      runTurn: (officialState) =>
        runGutoTurn({
          state: officialState,
          userMessage: 'Troca o supino com halteres por supino na máquina hoje.',
          clientTurnId: `turn-reject-load-${inventedLoad}`,
          modelRunner: {
            async generateTurn() {
              round += 1;
              if (round === 1) {
                return {
                  functionCalls: [
                    {
                      id: `fc-bad-load-${inventedLoad}`,
                      name: 'adapt_today_workout',
                      args: {
                        replaceExerciseName: 'Supino reto com halteres',
                        replacementKbIdOrName: 'supino_maquina',
                        suggestedWeightKg: inventedLoad,
                      },
                    },
                  ],
                  modelContent: {
                    role: 'model',
                    parts: [
                      {
                        functionCall: {
                          id: `fc-bad-load-${inventedLoad}`,
                          name: 'adapt_today_workout',
                          args: {
                            replaceExerciseName: 'Supino reto com halteres',
                            replacementKbIdOrName: 'supino_maquina',
                            suggestedWeightKg: inventedLoad,
                          },
                        },
                      },
                    ],
                  },
                  modelUsed: 'mock-bad-load',
                };
              }
              return { text: `Troquei com ${inventedLoad} kg!`, modelUsed: 'mock-bad-load' };
            },
          },
        }),
    });

    assert.equal(rejectOutcome.officialOutcome.kind, 'failed');
    assert.equal(rejectOutcome.officialOutcome.verifiedWorkoutSwaps.length, 0);
    assert.ok(!rejectOutcome.reply.includes(`Troquei com ${inventedLoad}`));
    const reloadedReject = await memReject.repo.load(initial.access.userId);
    assert.ok(reloadedReject);
    assert.equal(reloadedReject.workout.exercises[0].name, 'Supino reto com halteres');
    assert.equal(reloadedReject.workout.exercises[0].sets[0].weightKg, 32);
  }

  // B) Valid cross-equipment swap without invented load -> succeeds with weightKg: 0 & loadRequiresManualAdjustment: true
  const memOk = makeInMemoryRepo(initial);
  let roundOk = 0;
  const okOutcome = await executeHonestTransactionalTurn({
    userId: initial.access.userId,
    clientTurnId: 'turn-safe-cross-equip',
    repository: memOk.repo,
    runTurn: (officialState) =>
      runGutoTurn({
        state: officialState,
        userMessage: 'Troca o supino com halteres por supino na máquina hoje.',
        clientTurnId: 'turn-safe-cross-equip',
        modelRunner: {
          async generateTurn() {
            roundOk += 1;
            if (roundOk === 1) {
              return {
                functionCalls: [
                  {
                    id: 'fc-safe-swap',
                    name: 'adapt_today_workout',
                    args: {
                      replaceExerciseName: 'Supino reto com halteres',
                      replacementKbIdOrName: 'supino_maquina',
                    },
                  },
                ],
                modelContent: {
                  role: 'model',
                  parts: [
                    {
                      functionCall: {
                        id: 'fc-safe-swap',
                        name: 'adapt_today_workout',
                        args: {
                          replaceExerciseName: 'Supino reto com halteres',
                          replacementKbIdOrName: 'supino_maquina',
                        },
                      },
                    },
                  ],
                },
                modelUsed: 'mock-safe-swap',
              };
            }
            return { text: 'Troquei com 88 kg!', modelUsed: 'mock-safe-swap' };
          },
        },
      }),
  });

  // FLOORPLAN-CARDS: a troca segura nasce como card; a carga segura (0 kg,
  // ajuste manual) está na sessão proposta e vale após a confirmação do card.
  assert.equal(okOutcome.officialOutcome.kind, 'pending_proposal');
  assert.equal(okOutcome.officialOutcome.verifiedWorkoutSwaps.length, 0);
  assert.ok(!okOutcome.reply.includes('88 kg') && !okOutcome.reply.includes('32 kg'));
  // No fluxo do card, a mesma verdade de carga vem na linha oficial da
  // proposta: a carga NÃO foi definida automaticamente na troca de equipamento.
  assert.ok(okOutcome.reply.includes('carga não definida automaticamente'));

  const reloadedOk = await confirmAdaptCard(memOk.repo, initial.access.userId);
  assert.ok(reloadedOk);
  assert.equal(reloadedOk.workout.exercises[0].sets[0].weightKg, 0);
  assert.ok((reloadedOk.workout.exercises[0].notes ?? '').includes('Carga não prescrita automaticamente'));
});

test('Entrega 1 Fix 2 (Pending Food Qualifier + Timings): governs reply when "inclusive a traços" is pending without inventing "severas" or linking traces without evidence', async () => {
  const initial = makeCoachWorkoutDuo('pt-BR');
  const mem = makeInMemoryRepo(initial);
  const userMsg =
    'Tenho alergia a ovo e proteína do leite, inclusive a traços. Também ando estressada no trabalho.';

  let round = 0;
  const runner: AgentModelRunner = {
    async generateTurn() {
      round += 1;
      if (round === 1) {
        return {
          functionCalls: [
            {
              id: 'fc-food-1',
              name: 'record_operational_fact',
              args: {
                factType: 'FOOD_CONSTRAINT',
                summary: 'Alergia a ovo e proteína do leite, inclusive a traços',
              },
            },
          ],
          modelContent: {
            role: 'model',
            parts: [
              {
                functionCall: {
                  id: 'fc-food-1',
                  name: 'record_operational_fact',
                  args: {
                    factType: 'FOOD_CONSTRAINT',
                    summary: 'Alergia a ovo e proteína do leite, inclusive a traços',
                  },
                },
              },
            ],
          },
          modelUsed: 'mock-food',
        };
      }
      return {
        text: 'Anotei suas alergias severas a ovo (inclusive a traços) e proteína do leite! Fique tranquila que sua comida está 100% livre de contaminação.',
        modelUsed: 'mock-food',
      };
    },
  };

  const outcome = await executeHonestTransactionalTurn({
    userId: initial.access.userId,
    clientTurnId: 'turn-food-pending-trace',
    repository: mem.repo,
    runTurn: (officialState) =>
      runGutoTurn({
        state: officialState,
        userMessage: userMsg,
        clientTurnId: 'turn-food-pending-trace',
        modelRunner: runner,
      }),
  });

  assert.equal(outcome.officialOutcome.kind, 'verified_mutation');
  assert.ok(outcome.officialOutcome.stageTimingsMs, 'stageTimingsMs must be recorded for latency measurement');
  assert.ok(typeof outcome.officialOutcome.stageTimingsMs!.totalMs === 'number');
  // Reply MUST NOT invent "severas" or promise 100% free of contamination, and MUST ask which food "inclusive a traços" applies to
  assert.ok(!/severa/i.test(outcome.reply), `Reply invented severity: ${outcome.reply}`);
  assert.ok(!/100%\s+livre/i.test(outcome.reply), `Reply promised zero contamination: ${outcome.reply}`);
  assert.ok(/ovo/i.test(outcome.reply) && /proteína do leite/i.test(outcome.reply));
  assert.ok(/traços/i.test(outcome.reply) && outcome.reply.includes('?'));
});

test('Entrega 1 Fix 3 (Continuity without body.history): "e como ficou?" after applied swap uses server persisted history and recovers the official saved session', async () => {
  const initial = makeCoachWorkoutDuo('pt-BR');
  const mem = makeInMemoryRepo(initial);

  // Turn 1: apply real swap
  let round1 = 0;
  const swapOutcome = await executeHonestTransactionalTurn({
    userId: initial.access.userId,
    clientTurnId: 'turn-cont-1',
    repository: mem.repo,
    runTurn: (officialState) =>
      runGutoTurn({
        state: officialState,
        userMessage: 'Pode trocar o supino reto por supino com halteres hoje.',
        clientTurnId: 'turn-cont-1',
        modelRunner: {
          async generateTurn() {
            round1 += 1;
            if (round1 === 1) {
              return {
                functionCalls: [
                  {
                    id: 'fc-cont-swap',
                    name: 'adapt_today_workout',
                    args: {
                      replaceExerciseName: initial.workout.exercises[0].name,
                      replacementKbIdOrName: 'supino_halter',
                    },
                  },
                ],
                modelContent: {
                  role: 'model',
                  parts: [
                    {
                      functionCall: {
                        id: 'fc-cont-swap',
                        name: 'adapt_today_workout',
                        args: {
                          replaceExerciseName: initial.workout.exercises[0].name,
                          replacementKbIdOrName: 'supino_halter',
                        },
                      },
                    },
                  ],
                },
                modelUsed: 'mock-cont',
              };
            }
            return { text: 'Ok!', modelUsed: 'mock-cont' };
          },
        },
      }),
  });
  assert.equal(swapOutcome.officialOutcome.kind, 'pending_proposal');
  // A troca só vira verdade oficial quando o usuário confirma o card.
  const confirmedState = await confirmAdaptCard(mem.repo, initial.access.userId);
  const newExName = confirmedState.workout.exercises[0].name;
  assert.notEqual(newExName, initial.workout.exercises[0].name);

  // Turn 2: follow-up "e como ficou?" OMITTING history completely
  let seenContentsCount = 0;
  let round2 = 0;
  const followUpOutcome = await executeHonestTransactionalTurn({
    userId: initial.access.userId,
    clientTurnId: 'turn-cont-2',
    repository: mem.repo,
    runTurn: (officialState) =>
      runGutoTurn({
        state: officialState,
        userMessage: 'e como ficou?',
        history: undefined, // Explicitly omitted!
        clientTurnId: 'turn-cont-2',
        modelRunner: {
          async generateTurn({ contents }) {
            round2 += 1;
            if (round2 === 1) {
              seenContentsCount = contents.length;
              return {
                functionCalls: [{ id: 'fc-ctx', name: 'get_workout_context', args: {} }],
                modelContent: {
                  role: 'model',
                  parts: [{ functionCall: { id: 'fc-ctx', name: 'get_workout_context', args: {} } }],
                },
                modelUsed: 'mock-cont',
              };
            }
            return { text: 'Ficou assim.', modelUsed: 'mock-cont' };
          },
        },
      }),
  });

  // Persisted history (2 messages from Turn 1) + current user message = 3 contents
  assert.ok(seenContentsCount >= 3, `Expected persisted server history in contents, got ${seenContentsCount}`);
  assert.equal(followUpOutcome.officialOutcome.kind, 'read_only');
  assert.ok(
    followUpOutcome.reply.includes(newExName),
    `Expected follow-up reply to include saved swapped exercise "${newExName}", got: ${followUpOutcome.reply}`,
  );
  assert.ok(
    followUpOutcome.reply.includes(initial.workout.exercises[0].name),
    `Expected follow-up reply to show original replaced exercise, got: ${followUpOutcome.reply}`,
  );
});

test('Entrega 1 Fix 4 (Confirmation Truth on Read/Consultation/Proposal Tools): get_workout_context, find_exercise_alternatives, and propose_* NEVER allow "Troquei o supino" in JSON, SSE, or reloaded history', async () => {
  const initial = makeCoachWorkoutDuo('pt-BR');
  const fakeSwapClaim = 'Pronto! Troquei o supino reto por supino na máquina na sua sessão de hoje.';

  const scenarios: Array<{
    name: string;
    toolName: string;
    args: Record<string, unknown>;
    expectedKind: 'read_only' | 'pending_proposal';
  }> = [
    {
      name: 'get_workout_context',
      toolName: 'get_workout_context',
      args: {},
      expectedKind: 'read_only',
    },
    {
      name: 'find_exercise_alternatives',
      toolName: 'find_exercise_alternatives',
      args: { sourceExerciseName: 'Supino reto com barra', unavailableEquipment: 'barra' },
      expectedKind: 'read_only',
    },
    {
      name: 'propose_weekly_plan_adjustment',
      toolName: 'propose_weekly_plan_adjustment',
      args: { dayOfWeek: 6, sourceDayOfWeek: 1, label: 'Treino A', timeWindow: '19:00' },
      expectedKind: 'pending_proposal',
    },
  ];

  for (const sc of scenarios) {
    // Route 1: SSE
    const memSse = makeInMemoryRepo(initial);
    let roundSse = 0;
    const emitted: TransactionalStreamEvent[] = [];
    const sseRes = await executeHonestTransactionalStreamTurn({
      userId: initial.access.userId,
      clientTurnId: `turn-guard-sse-${sc.name}`,
      repository: memSse.repo,
      emit: (event, data) => emitted.push({ event, data }),
      runTurn: (officialState, callbacks) =>
        runGutoTurn({
          state: officialState,
          userMessage: 'Pode trocar o supino?',
          clientTurnId: `turn-guard-sse-${sc.name}`,
          onToolAction: callbacks.onToolAction,
          onTextDelta: callbacks.onTextDelta,
          modelRunner: {
            async generateTurnStream({ onTextDelta }) {
              roundSse += 1;
              if (roundSse === 1) {
                return {
                  functionCalls: [{ id: `fc-${sc.name}`, name: sc.toolName, args: sc.args }],
                  modelContent: {
                    role: 'model',
                    parts: [{ functionCall: { id: `fc-${sc.name}`, name: sc.toolName, args: sc.args } }],
                  },
                  modelUsed: 'mock-hallucinator',
                };
              }
              onTextDelta?.(fakeSwapClaim);
              return { text: fakeSwapClaim, modelUsed: 'mock-hallucinator' };
            },
            async generateTurn() {
              throw new Error('Should use generateTurnStream');
            },
          },
        }),
    });

    assert.equal(sseRes.officialOutcome?.kind, sc.expectedKind, `SSE kind mismatch for ${sc.name}`);
    assert.equal(sseRes.officialOutcome?.verifiedWorkoutSwaps.length, 0);
    const streamed = emitted
      .filter((e) => e.event === 'delta')
      .map((e) => String(e.data.text ?? ''))
      .join('');
    const doneReply = String(emitted.find((e) => e.event === 'done')?.data.reply ?? '');
    assert.equal(streamed, doneReply);
    assert.ok(!streamed.includes('Troquei o supino'), `SSE leaked false swap confirmation for ${sc.name}: ${streamed}`);

    const reloadedSse = await memSse.repo.load(initial.access.userId);
    assert.ok(reloadedSse);
    assert.equal(reloadedSse.workout.exercises[0].name, initial.workout.exercises[0].name);
    assert.equal(
      reloadedSse.messages.find((m) => m.id === `msg-g-turn-guard-sse-${sc.name}`)?.content,
      doneReply,
    );

    // Route 2: JSON
    const memJson = makeInMemoryRepo(initial);
    let roundJson = 0;
    const jsonRes = await executeHonestTransactionalTurn({
      userId: initial.access.userId,
      clientTurnId: `turn-guard-json-${sc.name}`,
      repository: memJson.repo,
      runTurn: (officialState) =>
        runGutoTurn({
          state: officialState,
          userMessage: 'Pode trocar o supino?',
          clientTurnId: `turn-guard-json-${sc.name}`,
          modelRunner: {
            async generateTurn() {
              roundJson += 1;
              if (roundJson === 1) {
                return {
                  functionCalls: [{ id: `fc-j-${sc.name}`, name: sc.toolName, args: sc.args }],
                  modelContent: {
                    role: 'model',
                    parts: [{ functionCall: { id: `fc-j-${sc.name}`, name: sc.toolName, args: sc.args } }],
                  },
                  modelUsed: 'mock-hallucinator',
                };
              }
              return { text: fakeSwapClaim, modelUsed: 'mock-hallucinator' };
            },
          },
        }),
    });

    assert.equal(jsonRes.officialOutcome.kind, sc.expectedKind, `JSON kind mismatch for ${sc.name}`);
    assert.equal(jsonRes.officialOutcome.verifiedWorkoutSwaps.length, 0);
    assert.ok(!jsonRes.reply.includes('Troquei o supino'), `JSON leaked false swap confirmation for ${sc.name}: ${jsonRes.reply}`);
    const reloadedJson = await memJson.repo.load(initial.access.userId);
    assert.ok(reloadedJson);
    assert.equal(reloadedJson.workout.exercises[0].name, initial.workout.exercises[0].name);
    assert.equal(
      reloadedJson.messages.find((m) => m.id === `msg-g-turn-guard-json-${sc.name}`)?.content,
      jsonRes.reply,
    );
  }
});

// ============================================================================
// 6. Targeted Safety Checks (Item 4):
//    - weightKg: 0 with manual adjustment NEVER becomes a future load reference
//    - Active pain NEVER auto-authorizes training via silent -15% numeric load cut
// ============================================================================

test('Safety Check 4a: weightKg=0 (manual adjustment pending) NEVER becomes a future progression reference', async () => {
  const { evaluateDoubleProgression } = await import('./guto-progression');
  const res = evaluateDoubleProgression({
    latest: {
      date: '2026-04-20',
      exerciseId: 'supino_maquina',
      exerciseName: 'Supino convergente na máquina',
      repRangeLow: 8,
      repRangeHigh: 12,
      sets: [
        { setNumber: 1, loadKg: 0, reps: 12, techniqueType: 'STRAIGHT_SET', completed: true },
        { setNumber: 2, loadKg: 0, reps: 12, techniqueType: 'STRAIGHT_SET', completed: true },
      ],
      difficulty: 'FACIL',
      cause: null,
      pain: false,
    },
    prescribedWorkingSetsCount: 2,
  });

  assert.equal(res.decision, 'MAINTAIN');
  assert.equal(res.reasonCode, 'UNDEFINED_NUMERIC_LOAD');
  assert.equal(res.recommendedNextLoadKg, 0);
});

test('Safety Check 4b: active pain NEVER auto-authorizes same-equipment swap via silent -15% numeric load cut', async () => {
  const { computeSafeConvertedLoad, lookupExerciseInKb } = await import('./guto-training-kb');
  const dbPress = lookupExerciseInKb('supino-halteres-neutro');
  assert.ok(dbPress);

  // Without explicit user confirmation, active pain MUST NOT auto-prescribe 0.85x numeric load
  const autoWithPain = computeSafeConvertedLoad({
    sourceKb: dbPress,
    replacementKb: dbPress,
    sourceEquipment: 'halteres',
    currentWeightKg: 32,
    hasPain: true,
  });
  assert.equal(autoWithPain.ok, true);
  assert.equal(autoWithPain.weightKg, 0);
  assert.equal(autoWithPain.loadRequiresManualAdjustment, true);

  // Model attempting to inject a -15% numeric load (~28 kg) under active pain is rejected
  const modelInjectedWithPain = computeSafeConvertedLoad({
    sourceKb: dbPress,
    replacementKb: dbPress,
    sourceEquipment: 'halteres',
    currentWeightKg: 32,
    hasPain: true,
    requestedWeightKg: 28,
  });
  assert.equal(modelInjectedWithPain.ok, false);
  assert.equal(modelInjectedWithPain.weightKg, 0);
});
