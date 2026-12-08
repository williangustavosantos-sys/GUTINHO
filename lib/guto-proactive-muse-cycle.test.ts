import test from 'node:test';
import assert from 'node:assert/strict';
import { createCleanOnboardingState } from './guto-seed';
import {
  cancelOrRescheduleCommitmentWithCascade,
  completeActivationPacto,
  resolveOfficialDailyMission,
} from './guto-engine';
import { executeAuthoritativeDuoCommand } from './guto-commands';
import { runServerProactiveSweep } from './guto-scheduler';
import { scanDeterministicProactiveTriggers } from './guto-proactive';
import { RevisionConflictError, type GutoRepository } from './guto-storage';
import type { AgentModelRunner } from './guto-agent';
import type { GutoState } from './guto-types';

function makeCoachDuoForProactiveCycle(dateIso = '2026-04-20'): GutoState {
  const clean = createCleanOnboardingState({
    partnerName: 'Nina',
    language: 'pt-BR',
    dateIso,
  });
  const base = completeActivationPacto(clean, 'Fala Nina, pacto selado.');
  const trainingDay =
    base.weeklyPlan.days.find((d) => !d.isRestDay && d.exercises.length > 0) ??
    base.weeklyPlan.days[1];

  return {
    ...base,
    revision: 5,
    activeDate: dateIso,
    timezone: 'America/Sao_Paulo',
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
      id: 'wk-nina-today',
      date: dateIso,
      title: trainingDay?.title ?? 'Treino A — Superiores',
      scheduledTime: '19:00',
      durationMin: 50,
      baseDurationMin: 50,
      status: 'pendente',
      prescribedBy: 'coach',
      coachName: 'Coach Marcos',
      exercises:
        base.workout.exercises.length > 0
          ? base.workout.exercises
          : trainingDay?.exercises ?? [],
    },
    commitments: [
      {
        id: 'cmt-reuniao-1',
        date: dateIso,
        startTime: '14:00',
        endTime: '15:00',
        title: 'Reunião com cliente',
        category: 'trabalho',
        priority: 'alta',
        status: 'pendente',
        source: 'manual',
      },
    ],
  };
}

function makeMemoryRepo(initial: GutoState): {
  repo: GutoRepository;
  getState: () => GutoState;
  setState: (s: GutoState) => void;
} {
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
    setState: (s) => {
      current = structuredClone(s);
    },
  };
}

test('Proactive Cycle (Nothing Relevant Changed): non-colliding commitment produces zero triggers, zero LLM calls, zero push notifications', async () => {
  const initial = makeCoachDuoForProactiveCycle('2026-04-20');
  const mem = makeMemoryRepo(initial);
  let llmCalls = 0;
  const sentPushes: Array<{ userId: string; title: string; body: string; url?: string; tag?: string }> = [];

  const summary = await runServerProactiveSweep({
    now: new Date('2026-04-20T15:00:00.000Z'), // 12:00 BRT (fora do silêncio noturno)
    enforceQuietHours: true,
    triggerSource: 'cloud_scheduler',
    fetchWeather: false,
    runCognitiveConsolidation: false,
    repository: mem.repo,
    userIds: [initial.access.userId],
    modelRunner: {
      async generateTurn() {
        llmCalls += 1;
        return { text: 'Should never be called' };
      },
    },
    pushDispatcher: async (userId, payload) => {
      sentPushes.push({ userId, ...payload });
      return { attempted: 1, delivered: 1, expiredRemoved: 0, errors: [] };
    },
  });

  assert.equal(summary.contacted, 0);
  assert.equal(summary.silent, 1);
  assert.equal(llmCalls, 0, 'Nothing relevant changed -> zero LLM calls');
  assert.equal(sentPushes.length, 0, 'Nothing relevant changed -> zero Web Push notifications');
  assert.equal(summary.results[0].decision, 'silent');
  assert.equal(summary.results[0].webPushAcceptedByService, 0);
  assert.equal(summary.results[0].deviceDeliveryVerified, false);
});

test('Proactive Cycle (Full End-to-End With App Closed): rescheduled commitment impacts Coach workout -> creates Card -> sends deep-linked Push -> Device B responds -> Device A sees update without duplicate alerts', async () => {
  const initial = makeCoachDuoForProactiveCycle('2026-04-20');
  // 1) Compromisso confirmado no Percurso muda de 14:00–15:00 para 18:30–19:45 (agora colide com o treino de hoje às 19:00!)
  const rescheduled = cancelOrRescheduleCommitmentWithCascade(initial, {
    commitmentId: 'cmt-reuniao-1',
    action: 'reschedule',
    nextDate: '2026-04-20',
    nextStartTime: '18:30',
    nextEndTime: '19:45',
    reason: 'Cliente pediu para remarcar para o fim da tarde',
  });
  assert.equal(rescheduled.ok, true);
  // Remove pre_event_prep scheduled for yesterday so only the real workout collision triggers clearly
  const stateAfterReschedule: GutoState = {
    ...rescheduled.nextState,
    proactivePlannedActions: (rescheduled.nextState.proactivePlannedActions ?? []).map((a) => ({
      ...a,
      scheduledDate: '2026-04-21',
    })),
  };

  const mem = makeMemoryRepo(stateAfterReschedule);
  const originalWeeklyPlan = JSON.stringify(stateAfterReschedule.weeklyPlan);

  // 2) Varredura de fundo com o app fechado (cloud_scheduler):
  // GUTO identifica impacto sobre o treino de hoje, respeita limites do Coach e cria Card de Confirmação pendente
  let round = 0;
  const mockRunner: AgentModelRunner = {
    async generateTurn() {
      round += 1;
      if (round === 1) {
        return {
          functionCalls: [
            {
              id: 'fc-prop-cmt',
              name: 'propose_commitment_change',
              args: {
                mode: 'schedule',
                title: 'Janela alternativa para Treino A — Superiores (antes da reunião)',
                date: '2026-04-20',
                startTime: '17:15',
                endTime: '18:05',
                category: 'saude',
                priority: 'alta',
                rescheduleTodayWorkout: true,
              },
            },
          ],
          modelContent: {
            role: 'model',
            parts: [
              {
                functionCall: {
                  id: 'fc-prop-cmt',
                  name: 'propose_commitment_change',
                  args: {
                    mode: 'schedule',
                    title: 'Janela alternativa para Treino A — Superiores (antes da reunião)',
                    date: '2026-04-20',
                    startTime: '17:15',
                    endTime: '18:05',
                    category: 'saude',
                    priority: 'alta',
                    rescheduleTodayWorkout: true,
                  },
                },
              },
            ],
          },
          modelUsed: 'mock-proactive',
        };
      }
      return {
        text: 'Sua reunião mudou para 18:30–19:45 e bateu com o treino das 19:00. Preparei um card para anteciparmos o treino para 17:15 preservando a prescrição do Coach Marcos — confirma lá no Percurso?',
        modelUsed: 'mock-proactive',
      };
    },
  };

  const dispatchedPushes: Array<{ userId: string; title: string; body: string; url?: string; tag?: string }> = [];
  const sweep1 = await runServerProactiveSweep({
    now: new Date('2026-04-20T16:00:00.000Z'), // 13:00 BRT
    enforceQuietHours: true,
    triggerSource: 'cloud_scheduler',
    fetchWeather: false,
    runCognitiveConsolidation: false,
    repository: mem.repo,
    userIds: [initial.access.userId],
    modelRunner: mockRunner,
    pushDispatcher: async (userId, payload) => {
      dispatchedPushes.push({ userId, ...payload });
      return { attempted: 1, delivered: 1, expiredRemoved: 0, errors: [] };
    },
  });

  assert.equal(sweep1.contacted, 1);
  assert.equal(sweep1.results[0].decision, 'contacted');
  assert.equal(sweep1.results[0].webPushAcceptedByService, 1);
  assert.equal(sweep1.results[0].deviceDeliveryVerified, false, 'Server cannot falsely claim physical device rendering');
  assert.equal(dispatchedPushes.length, 1);

  const pushUrl = dispatchedPushes[0].url ?? '';
  assert.ok(pushUrl.includes('tab=percurso'), `Notification must deep-link to Percurso, got: ${pushUrl}`);
  assert.ok(pushUrl.includes('section=agenda'), `Notification must open Agenda section, got: ${pushUrl}`);
  assert.ok(pushUrl.includes('commitment=cmt-reuniao-1'), `Notification must focus affected commitment, got: ${pushUrl}`);
  assert.ok(pushUrl.includes('proposal='), `Notification must reference pending approval card, got: ${pushUrl}`);

  const afterSweep1 = mem.getState();
  assert.equal(
    JSON.stringify(afterSweep1.weeklyPlan),
    originalWeeklyPlan,
    'Coach weeklyPlan MUST remain untouched before user agreement',
  );
  assert.equal(afterSweep1.workout.scheduledTime, '19:00', 'Official workout time MUST stay 19:00 before user accepts card');
  assert.equal(afterSweep1.workout.status, 'pendente', 'Workout MUST NOT be completed or altered without agreement');
  assert.equal(afterSweep1.commitments.some((c) => c.startTime === '17:15'), false, 'Agenda MUST NOT have 17:15 before user accepts card');
  assert.equal(afterSweep1.xpTotal, initial.xpTotal, 'Proactive alert MUST NOT change XP');
  const pendingProposal = afterSweep1.proposals.find((p) => p.status === 'pending');
  assert.ok(pendingProposal, 'Approval card must exist in pending state');
  assert.equal(pendingProposal.payload.rescheduleTodayWorkout, true);

  // 3) Nova tentativa de varredura NÃO gera alerta duplicado!
  const sweep2 = await runServerProactiveSweep({
    now: new Date('2026-04-20T16:15:00.000Z'),
    enforceQuietHours: true,
    triggerSource: 'cloud_scheduler',
    fetchWeather: false,
    runCognitiveConsolidation: false,
    repository: mem.repo,
    userIds: [initial.access.userId],
    modelRunner: mockRunner,
    pushDispatcher: async (userId, payload) => {
      dispatchedPushes.push({ userId, ...payload });
      return { attempted: 1, delivered: 1, expiredRemoved: 0, errors: [] };
    },
  });
  assert.equal(sweep2.contacted, 0, 'Second sweep MUST NOT generate duplicate alert');
  assert.equal(dispatchedPushes.length, 1, 'No second Web Push may be sent for the same commitment version');

  // 4) Dispositivo B abre o app via servidor e responde ao Card de Confirmação
  const revSeenByBothDevices = afterSweep1.revision;
  const deviceBConfirm = await executeAuthoritativeDuoCommand({
    userId: initial.access.userId,
    repository: mem.repo,
    expectedRevision: revSeenByBothDevices,
    idempotencyKey: 'device-b-confirm-card-1',
    command: { type: 'confirm_proposal', proposalId: pendingProposal.id },
  });
  assert.equal(deviceBConfirm.ok, true);
  assert.equal(deviceBConfirm.persisted, true);
  assert.equal(
    deviceBConfirm.state.proposals.find((p) => p.id === pendingProposal.id)?.status,
    'approved',
  );

  // 4b) Recarregar a mesma Dupla do repositório oficial: 17:15 na Agenda E na sessão oficial!
  const reloadedAfterAccept = await mem.repo.load(initial.access.userId);
  assert.ok(reloadedAfterAccept);
  assert.equal(
    reloadedAfterAccept.commitments.some((c) => c.date === '2026-04-20' && c.startTime === '17:15' && c.status === 'pendente'),
    true,
    '17:15 MUST appear in Agenda after reloading Duo',
  );
  assert.equal(
    reloadedAfterAccept.workout.scheduledTime,
    '17:15',
    'Official workout session MUST be rescheduled to 17:15 after reloading Duo',
  );
  assert.notEqual(reloadedAfterAccept.workout.status, 'concluido', 'Rescheduling MUST NOT complete workout');
  assert.equal(resolveOfficialDailyMission(reloadedAfterAccept).status, 'OPEN', 'Mission MUST stay OPEN');
  assert.equal(reloadedAfterAccept.xpTotal, initial.xpTotal, 'Rescheduling MUST NOT award XP');
  assert.equal(
    JSON.stringify(reloadedAfterAccept.weeklyPlan),
    originalWeeklyPlan,
    'Coach weeklyPlan MUST remain untouched after session reschedule',
  );

  // 5) Dispositivo A (com revisão antiga) tenta confirmar o mesmo Card -> recebe 409 com estado atualizado (reconhece resposta do Dispositivo B!)
  await assert.rejects(
    async () =>
      executeAuthoritativeDuoCommand({
        userId: initial.access.userId,
        repository: mem.repo,
        expectedRevision: revSeenByBothDevices,
        idempotencyKey: 'device-a-stale-confirm-1',
        command: { type: 'confirm_proposal', proposalId: pendingProposal.id },
      }),
    (err: unknown) =>
      err instanceof RevisionConflictError &&
      err.serverState.proposals.find((p) => p.id === pendingProposal.id)?.status === 'approved',
  );

  // 6) Cancelar o compromisso antigo garante que ele nunca dispara depois
  const cancelled = cancelOrRescheduleCommitmentWithCascade(mem.getState(), {
    commitmentId: 'cmt-reuniao-1',
    action: 'cancel',
    reason: 'Reunião cancelada',
  });
  const scanAfterCancel = scanDeterministicProactiveTriggers(cancelled.nextState, {
    now: new Date('2026-04-20T17:00:00.000Z'),
    enforceQuietHours: true,
  });
  assert.equal(
    scanAfterCancel.triggers.some((t) => t.commitmentId === 'cmt-reuniao-1'),
    false,
    'Cancelled commitment MUST NEVER trigger again',
  );
});

test('Proactive Cycle (Silence & Quiet Hours): stay_silent and quiet hours NEVER alter workout, complete mission, award XP, or send push', async () => {
  const initial = makeCoachDuoForProactiveCycle('2026-04-20');
  const colliding: GutoState = {
    ...initial,
    commitments: [
      {
        ...initial.commitments[0],
        startTime: '18:30',
        endTime: '19:45',
      },
    ],
  };
  const mem = makeMemoryRepo(colliding);
  const pushes: unknown[] = [];

  // 1) Silêncio noturno (23:15 BRT = 02:15 UTC do dia seguinte) bloqueia sem chamar IA
  const quietSweep = await runServerProactiveSweep({
    now: new Date('2026-04-21T02:15:00.000Z'),
    enforceQuietHours: true,
    triggerSource: 'cloud_scheduler',
    fetchWeather: false,
    runCognitiveConsolidation: false,
    repository: mem.repo,
    userIds: [colliding.access.userId],
    modelRunner: {
      async generateTurn() {
        throw new Error('Quiet hours must not invoke LLM');
      },
    },
    pushDispatcher: async () => {
      pushes.push(true);
      return { attempted: 1, delivered: 1, expiredRemoved: 0, errors: [] };
    },
  });
  assert.equal(quietSweep.contacted, 0);
  assert.equal(pushes.length, 0);

  // 2) Fora do silêncio noturno, modelo escolhe `stay_silent` -> zero push, zero alteração de treino, zero XP
  const silentSweep = await runServerProactiveSweep({
    now: new Date('2026-04-20T15:30:00.000Z'),
    enforceQuietHours: true,
    triggerSource: 'cloud_scheduler',
    fetchWeather: false,
    runCognitiveConsolidation: false,
    repository: mem.repo,
    userIds: [colliding.access.userId],
    modelRunner: {
      async generateTurn() {
        return {
          functionCalls: [
            {
              id: 'fc-silent',
              name: 'stay_silent',
              args: { reason: 'Não vale interromper agora.' },
            },
          ],
          modelContent: {
            role: 'model',
            parts: [
              {
                functionCall: {
                  id: 'fc-silent',
                  name: 'stay_silent',
                  args: { reason: 'Não vale interromper agora.' },
                },
              },
            ],
          },
          modelUsed: 'mock-silent',
        };
      },
    },
    pushDispatcher: async () => {
      pushes.push(true);
      return { attempted: 1, delivered: 1, expiredRemoved: 0, errors: [] };
    },
  });

  assert.equal(silentSweep.contacted, 0);
  assert.equal(pushes.length, 0);
  const afterSilent = mem.getState();
  assert.equal(afterSilent.workout.status, 'pendente', 'Silence MUST NOT alter or conclude workout');
  assert.equal(afterSilent.xpTotal, initial.xpTotal, 'Silence MUST NOT change XP');
  assert.equal(afterSilent.validatedWorkoutDates.length, 0);
});

test('Proactive Cycle (Session Adaptation Blocked by Coach Permission): card explicitly states suggestion is NOT a rescheduled workout and official session stays at 19:00 after reload', async () => {
  const base = makeCoachDuoForProactiveCycle('2026-04-20');
  const lockedDuo: GutoState = {
    ...base,
    weeklyPlan: {
      ...base.weeklyPlan,
      allowSessionAdaptation: false,
    },
    commitments: [
      {
        ...base.commitments[0],
        startTime: '18:30',
        endTime: '19:45',
      },
    ],
  };
  const originalWeeklyPlan = JSON.stringify(lockedDuo.weeklyPlan);
  const mem = makeMemoryRepo(lockedDuo);

  let round = 0;
  const runner: AgentModelRunner = {
    async generateTurn() {
      round += 1;
      if (round === 1) {
        return {
          functionCalls: [
            {
              id: 'fc-prop-locked',
              name: 'propose_commitment_change',
              args: {
                mode: 'schedule',
                title: 'Sugestão 17:15 para Treino A',
                date: '2026-04-20',
                startTime: '17:15',
                endTime: '18:05',
                category: 'saude',
                priority: 'alta',
                rescheduleTodayWorkout: true,
              },
            },
          ],
          modelContent: {
            role: 'model',
            parts: [
              {
                functionCall: {
                  id: 'fc-prop-locked',
                  name: 'propose_commitment_change',
                  args: {
                    mode: 'schedule',
                    title: 'Sugestão 17:15 para Treino A',
                    date: '2026-04-20',
                    startTime: '17:15',
                    endTime: '18:05',
                    category: 'saude',
                    priority: 'alta',
                    rescheduleTodayWorkout: true,
                  },
                },
              },
            ],
          },
          modelUsed: 'mock-locked',
        };
      }
      return {
        text: 'Sua reunião bateu com o treino das 19:00, mas o Coach bloqueou remarcação automática da sessão. Deixei um card de sugestão de horário na Agenda (não altera o treino oficial).',
        modelUsed: 'mock-locked',
      };
    },
  };

  const sweep = await runServerProactiveSweep({
    now: new Date('2026-04-20T16:00:00.000Z'),
    enforceQuietHours: true,
    triggerSource: 'cloud_scheduler',
    fetchWeather: false,
    runCognitiveConsolidation: false,
    repository: mem.repo,
    userIds: [lockedDuo.access.userId],
    modelRunner: runner,
    pushDispatcher: async () => ({ attempted: 1, delivered: 1, expiredRemoved: 0, errors: [] }),
  });
  assert.equal(sweep.contacted, 1);

  const beforeAccept = mem.getState();
  const card = beforeAccept.proposals.find((p) => p.status === 'pending');
  assert.ok(card, 'Suggestion card must exist');
  assert.equal(card.payload.rescheduleTodayWorkout, false);
  assert.equal(card.payload.sessionAdaptationBlockedByPermission, true);
  assert.ok(
    card.title.includes('Sugestão de horário') && card.impactDetail.includes('não remarca o treino oficial'),
    `Card MUST clearly state it is only a time suggestion and does not reschedule official workout: ${card.title} | ${card.impactDetail}`,
  );
  assert.equal(beforeAccept.workout.scheduledTime, '19:00');

  const confirm = await executeAuthoritativeDuoCommand({
    userId: lockedDuo.access.userId,
    repository: mem.repo,
    expectedRevision: beforeAccept.revision,
    idempotencyKey: 'locked-suggestion-accept-1',
    command: { type: 'confirm_proposal', proposalId: card.id },
  });
  assert.equal(confirm.ok, true);

  const reloaded = await mem.repo.load(lockedDuo.access.userId);
  assert.ok(reloaded);
  assert.equal(reloaded.commitments.some((c) => c.startTime === '17:15'), true, 'Agenda receives the suggestion entry');
  assert.equal(reloaded.workout.scheduledTime, '19:00', 'Official session MUST remain at 19:00 when Coach disabled session adaptation');
  assert.equal(reloaded.workout.status, 'pendente');
  assert.equal(resolveOfficialDailyMission(reloaded).status, 'OPEN');
  assert.equal(reloaded.xpTotal, lockedDuo.xpTotal);
  assert.equal(JSON.stringify(reloaded.weeklyPlan), originalWeeklyPlan);
});

test('Virada mantém a data e missão oficiais quando a avaliação proativa fica indisponível', async () => {
  const initial = makeCoachDuoForProactiveCycle('2026-04-20');
  const mem = makeMemoryRepo({
    ...initial,
    proactivePlannedActions: [{
      id: 'existing-followup',
      commitmentId: initial.commitments[0].id,
      kind: 'post_event_outcome',
      summary: 'Conferir como foi a reunião',
      scheduledDate: '2026-04-21',
      createdAt: '2026-04-20T14:00:00Z',
      status: 'planned',
    }],
  });
  let providerCalls = 0;
  let pushCalls = 0;
  const now = new Date('2026-04-21T14:00:00Z');
  const unavailable: AgentModelRunner = {
    async generateTurn() {
      providerCalls++;
      throw new Error('test: Gemini indisponível, HTTP 503');
    },
  };
  const options = {
    now,
    repository: mem.repo,
    fetchWeather: false,
    runCognitiveConsolidation: false,
    modelRunner: unavailable,
    pushDispatcher: async () => {
      pushCalls++;
      return { delivered: 0, attempted: 0, expiredRemoved: 0, errors: [] };
    },
  };
  const result = await runServerProactiveSweep(options);
  const updated = mem.getState();
  assert.ok(providerCalls > 0);
  assert.equal(result.rolledDaysCount, 1);
  assert.equal(result.results[0].decision, 'skipped');
  assert.match(result.results[0].reason ?? '', /indisponível/);
  assert.equal(updated.activeDate, '2026-04-21');
  assert.equal(updated.proactivePlannedActions?.[0].status, 'planned');
  assert.ok(!updated.proactive.handledTriggerKeys.includes('planned:existing-followup'));
  assert.equal(updated.messages.length, initial.messages.length);
  assert.equal(pushCalls, 0);
  const second = await runServerProactiveSweep(options);
  assert.equal(second.rolledDaysCount, 0);
  assert.equal(mem.getState().revision, updated.revision);
  assert.equal(mem.getState().xpTotal, updated.xpTotal);
});
