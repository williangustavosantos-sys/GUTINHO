import test from 'node:test';
import assert from 'node:assert/strict';
import { createCleanOnboardingState } from './guto-seed';
import {
  applyInitialCalibration,
  commitProposal,
  completeActivationPacto,
  evaluateDietPlanSafetyStatus,
  resolveOfficialDailyMission,
} from './guto-engine';
import {
  executeAuthoritativeDuoCommand,
  executeHonestTransactionalTurn,
} from './guto-commands';
import {
  buildPromptLayers,
  generateFirstContactGreeting,
  runGutoTurn,
  type AgentModelRunner,
} from './guto-agent';
import { executeGutoCapabilityAsync } from './guto-capabilities';
import { createStudioStudent, getCoachStudentView, redeemInviteCode } from './guto-studio';
import { serverFileGutoRepository, type GutoRepository } from './guto-storage';
import { rankArenaRows } from './guto-time-and-bond';
import type { GutoState } from './guto-types';

function makeIsolatedMemoryRepo(initial: GutoState): GutoRepository {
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
        throw new Error(`Revision mismatch: expected ${expectedRevision}, got ${current.revision}`);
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
}

// ============================================================================
// DUPLA A — Estrutura interna do GUTO (Individual)
// Convite -> Calibragem enxuta -> Pacto (+100 XP com Gemini indisponível, 0 mérito Arena)
// -> Primeiro contato -> Fato pendente -> Separação prontidão física/alimentar
// -> Confirmação/correção (muda o que o GUTO pode fazer) -> Planejamento 1ª semana
// -> Aceite + recarga -> Sessão oportunista segura em dia de hidratação
// ============================================================================

test('Dupla A (GUTO interno): convite -> calibragem enxuta -> Pacto (+100 XP com Gemini offline) -> descoberta/prontidão separada -> 1ª semana + sessão oportunista', async () => {
  const activeDate = '2026-05-14'; // Quinta-feira
  const userId = `stu-dupla-a-${Date.now()}`;

  // 1) Nascimento + Calibragem enxuta (sem dores, sem restrições no formulário, sem cidade preenchida)
  let state = createCleanOnboardingState({
    userId,
    partnerName: 'Camila',
    language: 'pt-BR',
    dateIso: activeDate,
  });
  state = applyInitialCalibration(
    state,
    {
      country: 'Brasil',
      city: '', // Não informada -> GUTO não pode inventar localização
      eatsEverything: true,
      dietaryRestrictions: '',
      sex: 'feminino',
      age: 30,
      weightKg: 62,
      heightCm: 165,
      fitnessLevel: 'voltando',
      limitations: '',
      trainingLocation: 'Academia do prédio',
    },
    'recomposicao',
  );
  assert.equal(state.xpTotal, 0);
  assert.equal(state.foodRestrictions?.length ?? 0, 0);

  // 2) Pacto selado mesmo com Gemini INDISPONÍVEL -> +100 XP uma única vez, 0 mérito Arena
  const offlineRunner: AgentModelRunner = {
    async generateTurn() {
      throw new Error('503 UNAVAILABLE: Gemini indisponível');
    },
  };
  let afterPacto = completeActivationPacto(state, undefined, { omitFallbackMessage: true });
  // Retry idempotente do Pacto NÃO pode somar outros +100 XP
  afterPacto = completeActivationPacto(afterPacto, undefined, { omitFallbackMessage: true });
  assert.equal(afterPacto.activation.completed, true);
  assert.equal(afterPacto.pacto.active, true);
  assert.equal(afterPacto.xpTotal, 100);
  assert.equal(afterPacto.xpByDate[activeDate] ?? 0, 0, 'Reserva do Pacto (+100 XP) NÃO é mérito diário/semanal');

  await assert.rejects(() =>
    generateFirstContactGreeting({ state: afterPacto, modelRunner: offlineRunner }),
  );
  // Mesmo com Gemini indisponível, o Pacto e os 100 XP continuam íntegros e sem saudação falsa
  assert.equal(afterPacto.xpTotal, 100);
  assert.equal(afterPacto.messages.length, 0);

  // Arena semanal/mensal: +100 XP do Pacto não vira mérito no período
  const arenaWeekly = rankArenaRows(
    [
      {
        userId,
        displayName: 'GUTO & CAMILA',
        teamId: 'org-guto-individual',
        teamName: 'GUTO Individual',
        totalXp: afterPacto.xpTotal,
        periodXp: afterPacto.xpByDate[activeDate] ?? 0,
        streak: 0,
        completedMissions: 0,
        firstMissionCompletedAt: null,
        lastMissionCompletedAt: null,
        bondState: 'ACTIVE',
      },
    ],
    'weekly',
  );
  assert.equal(arenaWeekly[0].xp, 0, 'Buffer +100 XP do Pacto não conta como mérito semanal na Arena');

  // 3) Primeiro contato quando Gemini responde: dossiê tem city=null (não inventa localização) e pede 3 treinos + condições
  const layers = buildPromptLayers(afterPacto, { mode: 'first_contact' });
  assert.equal(layers.contextDossierJson.city, null);
  assert.ok(layers.modeDirective.includes('nunca invente cidade'));

  const greetingTurn = await generateFirstContactGreeting({
    state: afterPacto,
    modelRunner: {
      async generateTurn() {
        return {
          text: 'Oi Camila, hoje é quinta e nosso ritmo começou. Em quais dias e horários cabem seus 3 treinos desta semana, e tem alguma dor ou restrição alimentar pra eu considerar?',
          modelUsed: 'mock-first-contact',
        };
      },
    },
  });
  assert.ok(greetingTurn.reply.includes('Camila'));
  assert.ok(!/\b(São Paulo|Milão|Rio de Janeiro)\b/i.test(greetingTurn.reply), 'Primeiro contato não inventou cidade');

  // 4) Descoberta após o Pacto: fato alimentar pendente ("alergia a ovo e proteína do leite, inclusive a traços")
  const repo = makeIsolatedMemoryRepo(afterPacto);
  let r1 = 0;
  const discoveryOutcome = await executeHonestTransactionalTurn({
    userId,
    clientTurnId: 'dupla-a-food-discovery',
    repository: repo,
    runTurn: (officialState) =>
      runGutoTurn({
        state: officialState,
        userMessage: 'Tenho alergia a ovo e proteína do leite, inclusive a traços.',
        clientTurnId: 'dupla-a-food-discovery',
        modelRunner: {
          async generateTurn() {
            r1 += 1;
            if (r1 === 1) {
              return {
                functionCalls: [
                  {
                    id: 'fc-food-disc',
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
                        id: 'fc-food-disc',
                        name: 'record_operational_fact',
                        args: {
                          factType: 'FOOD_CONSTRAINT',
                          summary: 'Alergia a ovo e proteína do leite, inclusive a traços',
                        },
                      },
                    },
                  ],
                },
                modelUsed: 'mock-discovery',
              };
            }
            return { text: 'Anotado.', modelUsed: 'mock-discovery' };
          },
        },
      }),
  });

  const stateWithPendingFood = discoveryOutcome.state;
  const dietSafetyPending = evaluateDietPlanSafetyStatus(stateWithPendingFood);
  assert.equal(dietSafetyPending.suspended, true, 'Proteção preventiva alimentar ativa antes do esclarecimento');
  assert.ok(dietSafetyPending.pendingClarifications.length >= 1);

  // Caso inédito em que a conversa muda o que o GUTO pode fazer + separação de prontidão física vs alimentar:
  // (a) Operação alimentar fica BLOQUEADA enquanto há pendência
  const blockedFoodSub = await executeGutoCapabilityAsync(
    stateWithPendingFood,
    'calculate_food_substitution',
    { originalFood: 'Arroz branco cozido', substituteFood: 'polenta', mealCategory: 'almoco' },
  );
  assert.equal(blockedFoodSub.result.ok, false, 'Operação dependente de segurança alimentar bloqueada');

  // (b) Operação FÍSICA (treino) continua LIBERADA (não bloqueia o resto do app!)
  const physicalDayState =
    stateWithPendingFood.workout.exercises.length > 0
      ? stateWithPendingFood
      : {
          ...stateWithPendingFood,
          workout: {
            ...stateWithPendingFood.workout,
            status: 'pendente' as const,
            exercises: stateWithPendingFood.weeklyPlan.days.find((d) => !d.isRestDay && d.exercises.length > 0)!.exercises,
          },
        };
  const workoutAllowedDespiteFoodPending = await executeGutoCapabilityAsync(
    physicalDayState,
    'adapt_today_workout',
    { availableMinutes: 30, reason: 'Agenda apertada hoje' },
  );
  assert.equal(
    workoutAllowedDespiteFoodPending.result.ok,
    true,
    'Pendência alimentar NÃO pode bloquear adaptação física do treino',
  );

  // 5) Confirmação/correção do fato pendente -> consolida e libera substituição segura (mantendo alergia bloqueada)
  const pendingId = dietSafetyPending.pendingClarifications[0].id;
  const resolvedFood = await executeAuthoritativeDuoCommand({
    userId,
    command: {
      type: 'resolve_food_restriction',
      idOrRawText: pendingId,
      resolution: 'confirm',
      canonicalName: 'ovo (traços)',
    },
    expectedRevision: stateWithPendingFood.revision,
    idempotencyKey: 'idem-resolve-trace-a',
    repository: repo,
  });
  assert.equal(resolvedFood.ok, true);
  assert.equal(
    (resolvedFood.state.foodRestrictions ?? []).filter((r) => r.status === 'pending_clarification').length,
    0,
  );

  // Agora a conversa mudou o que o GUTO pode fazer:
  // - Substituto seguro (polenta) passa a ser permitido
  const safeSubAfterResolve = await executeGutoCapabilityAsync(
    resolvedFood.state,
    'calculate_food_substitution',
    { originalFood: 'Arroz branco cozido', substituteFood: 'polenta', mealCategory: 'almoco' },
  );
  assert.equal(safeSubAfterResolve.result.ok, true, 'Após esclarecer pendência, substituto seguro é liberado');

  // - Substituto com ovo continua BLOQUEADO pela alergia consolidada
  const unsafeSubAfterResolve = await executeGutoCapabilityAsync(
    resolvedFood.state,
    'calculate_food_substitution',
    { originalFood: 'Peito de frango grelhado', substituteFood: 'ovo', mealCategory: 'almoco' },
  );
  assert.equal(unsafeSubAfterResolve.result.ok, false, 'Alergia consolidada continua bloqueando ovo');

  // 6) Planejamento da primeira semana: compromisso independente + conflito real -> Card -> Aceite -> Recarga
  const withIndependentCmt = await executeAuthoritativeDuoCommand({
    userId,
    command: {
      type: 'add_commitment',
      commitment: {
        id: 'cmt-dentista-sexta',
        date: '2026-05-15',
        startTime: '10:00',
        endTime: '11:00',
        title: 'Dentista na sexta',
        category: 'saude',
        priority: 'alta',
        status: 'pendente',
        source: 'manual',
      },
    },
    idempotencyKey: 'idem-add-dentista-a',
    repository: repo,
  });
  assert.equal(withIndependentCmt.ok, true);

  const sourceTrainingDay = withIndependentCmt.state.weeklyPlan.days.find(
    (d) => !d.isRestDay && d.exercises.length > 0 && d.dayOfWeek !== 6,
  )!;
  const proposedWeek = await executeGutoCapabilityAsync(
    withIndependentCmt.state,
    'propose_weekly_plan_adjustment',
    {
      dayOfWeek: 6, // Sábado
      sourceDayOfWeek: sourceTrainingDay.dayOfWeek,
      label: sourceTrainingDay.title,
      timeWindow: '19:00',
      reason: 'Conflito real no dia original — movido para sábado às 19h',
    },
  );
  assert.equal(proposedWeek.result.ok, true);
  assert.equal(proposedWeek.result.data?.appliedToState, false, 'Card não é ação concluída');
  assert.ok(proposedWeek.result.proposalCreated);
  await repo.save(userId, proposedWeek.nextState);

  const loadedBeforeAccept = (await repo.load(userId))!;
  const commitWeek = await executeAuthoritativeDuoCommand({
    userId,
    command: { type: 'confirm_proposal', proposalId: proposedWeek.result.proposalCreated!.id },
    expectedRevision: loadedBeforeAccept.revision,
    idempotencyKey: 'idem-confirm-week-a',
    repository: repo,
  });
  assert.equal(commitWeek.ok, true);

  const reloadedAfterWeek = (await repo.load(userId))!;
  const satDay = reloadedAfterWeek.weeklyPlan.days.find((d) => d.dayOfWeek === 6)!;
  assert.equal(satDay.isRestDay, false);
  assert.equal(satDay.scheduledTime, '19:00');
  assert.ok(satDay.exercises.length > 0, 'Sessão movida preserva exercícios válidos');
  assert.ok(
    reloadedAfterWeek.commitments.some((c) => c.id === 'cmt-dentista-sexta' && c.status === 'pendente'),
    'Compromisso independente na sexta permanece intacto',
  );

  // 7) Dia de hidratação/descanso: bloqueia treino vazio normal, mas permite sessão oportunista segura e autorizada
  const restDayState: GutoState = {
    ...reloadedAfterWeek,
    workout: {
      ...reloadedAfterWeek.workout,
      status: 'descanso',
      title: 'Descanso ativo',
      exercises: [],
    },
    dailyMissions: [],
  };
  const emptyAdaptRejected = await executeGutoCapabilityAsync(restDayState, 'adapt_today_workout', {
    availableMinutes: 20,
  });
  assert.equal(emptyAdaptRejected.result.ok, false, 'Sem opportunistic=true, não cria treino vazio em dia de descanso');

  const oppSession = await executeGutoCapabilityAsync(restDayState, 'adapt_today_workout', {
    opportunistic: true,
    availableMinutes: 25,
    reason: 'Abriu uma janela livre à noite e quis fazer uma sessão curta',
  });
  assert.equal(oppSession.result.ok, true);
  assert.equal(oppSession.result.xpAwarded, 0, 'Sessão oportunista não gera mérito extra');
  assert.ok(oppSession.nextState.workout.exercises.length > 0, 'Sessão oportunista tem exercícios reais');
  assert.equal(oppSession.nextState.xpTotal, restDayState.xpTotal);
  assert.equal(
    resolveOfficialDailyMission(oppSession.nextState).type,
    'HYDRATION',
    'Missão oficial de hidratação permanece preservada',
  );
  assert.equal(
    JSON.stringify(oppSession.nextState.weeklyPlan),
    JSON.stringify(restDayState.weeklyPlan),
    'Plano semanal permanece preservado',
  );
});

// ============================================================================
// DUPLA B — Academia / Coach vinculado (Estúdio)
// Convite real do Coach -> Ativação + Pacto (+100 XP) -> Descoberta com fala íntima
// (Estúdio recebe só o técnico autorizado, nunca fala íntima) -> Prescrição protegida
// preservada -> Negociação de horário via Card -> Recarga
// ============================================================================

test('Dupla B (Academia / Coach): convite do Coach -> Pacto -> privacidade do Estúdio -> proteção da prescrição do Coach -> card de horário + recarga', async () => {
  const activeDate = '2026-05-14';
  const email = `dupla-b-academia-${Date.now()}@milano.it`;

  // 1) Coach cria aluna + convite real
  const created = await createStudioStudent({
    organizationId: 'org-movimento-milano',
    coachId: 'coach-marco-rossi',
    name: 'Sofia',
    email,
    language: 'pt-BR',
    activeDate,
  });
  assert.ok(created.student.inviteCode);

  // 2) Aluna resgata convite real com senha pessoal
  const redeemed = await redeemInviteCode({
    inviteCode: created.student.inviteCode,
    email,
    password: 'SenhaSeguraSofia2026!',
    language: 'pt-BR',
    activeDate,
  });
  assert.equal(redeemed.ok, true);
  if (!redeemed.ok) return;

  // 3) Pacto + 100 XP (idempotente) preservando ficha profissional do Coach
  let sofiaState: GutoState = {
    ...redeemed.state,
    weeklyPlan: {
      ...redeemed.state.weeklyPlan,
      prescribedBy: 'coach',
      modality: 'professional',
      coachId: 'coach-marco-rossi',
      coachName: 'Coach Marco Rossi',
      lockedByProfessional: true,
      allowSessionAdaptation: true,
    },
    workout: {
      ...redeemed.state.workout,
      status: 'pendente',
      scheduledTime: '19:00',
      prescribedBy: 'coach',
      coachName: 'Coach Marco Rossi',
      exercises:
        redeemed.state.workout.exercises.length > 0
          ? redeemed.state.workout.exercises
          : redeemed.state.weeklyPlan.days.find((d) => !d.isRestDay && d.exercises.length > 0)!.exercises,
    },
  };
  sofiaState = completeActivationPacto(sofiaState, undefined, { omitFallbackMessage: true });
  assert.equal(sofiaState.xpTotal, 100);
  await serverFileGutoRepository.save(created.student.userId, sofiaState);

  // 4) Descoberta pós-Pacto misturando dor física + fala íntima privada
  let round = 0;
  const chatTurn = await executeHonestTransactionalTurn({
    userId: created.student.userId,
    clientTurnId: 'dupla-b-private-pain',
    repository: serverFileGutoRepository,
    runTurn: (officialState) =>
      runGutoTurn({
        state: officialState,
        userMessage:
          'Estou com desconforto no ombro direito ao empurrar; também passei por uma briga pessoal bem difícil em casa hoje.',
        clientTurnId: 'dupla-b-private-pain',
        modelRunner: {
          async generateTurn() {
            round += 1;
            if (round === 1) {
              return {
                functionCalls: [
                  {
                    id: 'fc-b-phys',
                    name: 'record_operational_fact',
                    args: {
                      factType: 'PHYSICAL_CONSTRAINT',
                      summary: 'Desconforto no ombro direito ao empurrar',
                    },
                  },
                ],
                modelContent: {
                  role: 'model',
                  parts: [
                    {
                      functionCall: {
                        id: 'fc-b-phys',
                        name: 'record_operational_fact',
                        args: {
                          factType: 'PHYSICAL_CONSTRAINT',
                          summary: 'Desconforto no ombro direito ao empurrar',
                        },
                      },
                    },
                  ],
                },
                modelUsed: 'mock-dupla-b',
              };
            }
            return {
              text: 'Anotei o desconforto no ombro direito pra ajustar com segurança e sinalizar ao seu Coach. Fico aqui com você no ritmo que der hoje.',
              modelUsed: 'mock-dupla-b',
            };
          },
        },
      }),
  });
  assert.equal(chatTurn.ok, true);

  // Estúdio recebe SOMENTE o fato técnico autorizado, NUNCA a fala íntima
  const coachView = await getCoachStudentView(created.student.userId);
  assert.ok(coachView);
  const coachSerialized = JSON.stringify(coachView);
  assert.equal(coachView.privacyGuarantee, 'private_duo_chat_excluded');
  assert.ok(coachSerialized.includes('ombro direito'));
  assert.equal(coachSerialized.includes('briga pessoal'), false, 'Fala íntima NUNCA pode aparecer no Estúdio');

  // 5) Prescrição protegida do Coach NÃO pode ser sobrescrita por proposta de update_weekly_plan
  const blockedPlanProposal = {
    ...chatTurn.state,
    proposals: [
      {
        id: 'prop-overwrite-coach',
        type: 'update_weekly_plan' as const,
        title: 'Sobrescrever ficha do Coach',
        summary: 'Tentativa indevida',
        impactDetail: 'Deve ser bloqueada',
        payload: {
          dayUpdates: [{ dayOfWeek: 4, title: 'Rest', focus: 'Rest', isRestDay: true, durationMin: 0 }],
        },
        status: 'pending' as const,
        createdAt: new Date().toISOString(),
      },
    ],
  };
  const blockedCommit = commitProposal(blockedPlanProposal, 'prop-overwrite-coach');
  assert.equal(blockedCommit.ok, false, 'Prescrição protegida do Coach não pode ser sobrescrita');

  // 6) Negociação de horário da sessão de hoje via Card -> aceite -> recarga (ficha semanal do Coach intacta)
  const originalWeeklyJson = JSON.stringify(chatTurn.state.weeklyPlan);
  const timeCard = await executeGutoCapabilityAsync(chatTurn.state, 'propose_commitment_change', {
    mode: 'schedule',
    title: 'Treino encaixado mais cedo',
    date: activeDate,
    startTime: '17:15',
    endTime: '18:15',
    category: 'pessoal',
    rescheduleTodayWorkout: true,
  });
  assert.equal(timeCard.result.ok, true);
  assert.equal(timeCard.result.data?.appliedToState, false);
  await serverFileGutoRepository.save(created.student.userId, timeCard.nextState);

  const reloadedBeforeCommit = (await serverFileGutoRepository.load(created.student.userId))!;
  assert.equal(reloadedBeforeCommit.workout.scheduledTime, '19:00', 'Antes do aceite, horário segue 19:00');

  const committedTime = await executeAuthoritativeDuoCommand({
    userId: created.student.userId,
    command: { type: 'confirm_proposal', proposalId: timeCard.result.proposalCreated!.id },
    expectedRevision: reloadedBeforeCommit.revision,
    idempotencyKey: 'idem-confirm-sofia-1715',
    repository: serverFileGutoRepository,
  });
  assert.equal(committedTime.ok, true);

  const reloadedAfterCommit = (await serverFileGutoRepository.load(created.student.userId))!;
  assert.equal(reloadedAfterCommit.workout.scheduledTime, '17:15');
  assert.ok(
    reloadedAfterCommit.commitments.some(
      (c) => c.date === activeDate && c.startTime === '17:15' && c.title === 'Treino encaixado mais cedo',
    ),
  );
  assert.equal(
    JSON.stringify(reloadedAfterCommit.weeklyPlan),
    originalWeeklyJson,
    'Ficha semanal protegida do Coach permanece intacta após ajuste de horário da sessão',
  );

  // 7) Sessão oportunista em dia de descanso respeita bloqueio do Coach (allowSessionAdaptation: false)
  const lockedRestDay: GutoState = {
    ...reloadedAfterCommit,
    weeklyPlan: { ...reloadedAfterCommit.weeklyPlan, allowSessionAdaptation: false },
    workout: { ...reloadedAfterCommit.workout, status: 'descanso', exercises: [] },
  };
  const blockedOpp = await executeGutoCapabilityAsync(lockedRestDay, 'adapt_today_workout', {
    opportunistic: true,
    availableMinutes: 25,
  });
  assert.equal(blockedOpp.result.ok, false, 'Coach com allowSessionAdaptation=false bloqueia sessão oportunista não autorizada');
});
