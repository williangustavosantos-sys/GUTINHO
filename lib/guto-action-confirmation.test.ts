import test from 'node:test';
import assert from 'node:assert/strict';
import { createCleanOnboardingState } from './guto-seed';
import {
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
    assert.equal(res.officialOutcome?.kind, 'verified_mutation');
    assert.equal(res.officialOutcome?.verifiedWorkoutSwaps.length, 1);

    const receipt = res.officialOutcome!.verifiedWorkoutSwaps[0];
    assert.equal(receipt.sessionId, initial.workout.id);
    assert.equal(receipt.sessionDate, initial.workout.date);
    assert.equal(receipt.originalExerciseId, 'ex-bench-1');
    assert.equal(receipt.originalExerciseName, originalExName);
    assert.equal(receipt.missionCompleted, false);
    assert.equal(receipt.xpDelta, 0);
    assert.equal(receipt.preservesWeeklyPlan, true);
    assert.equal(receipt.attempt, 1);
    assert.equal(receipt.committedRevision, initial.revision + 1);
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

    // Reloading Missão from repository confirms the exact same truth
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
    assert.equal(persistedMsg.officialOutcome?.kind, 'verified_mutation');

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

  assert.equal(okRes.officialOutcome.kind, 'verified_mutation');
  assert.equal(okRes.officialOutcome.verifiedWorkoutSwaps.length, 1);
  const reloadedOk = await memOk.repo.load(initial.access.userId);
  assert.ok(reloadedOk);
  assert.equal(reloadedOk.workout.exercises[0].name, okRes.officialOutcome.verifiedWorkoutSwaps[0].replacementExerciseName);
  assert.ok(okRes.officialOutcome.verifiedWorkoutSwaps[0].replacementVideoUrl.endsWith('.mp4'));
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

  assert.equal(outcome.officialOutcome.kind, 'unknown');
  assert.equal(outcome.officialOutcome.verifiedWorkoutSwaps.length, 0);
  assert.ok(!outcome.reply.includes('Fatto, ho cambiato'));
  assert.ok(outcome.reply.includes('Nessuna modifica è stata applicata'));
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
  assert.equal(first.officialOutcome.kind, 'verified_mutation');
  assert.equal(first.state.coachAlerts.length, 1);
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
  assert.equal(retry.officialOutcome.kind, 'verified_mutation');
  assert.equal(retry.state.coachAlerts.length, 1, 'Retry MUST NOT duplicate Coach alert');
  assert.equal(retry.state.xpTotal, initial.xpTotal, 'Retry MUST NOT change XP');
  assert.equal(
    retry.state.messages.filter((m) => m.id === 'msg-g-turn-idem-lost-http').length,
    1,
    'Retry MUST NOT duplicate persisted message',
  );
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
  assert.equal(res.officialOutcome?.kind, 'verified_mutation');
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
