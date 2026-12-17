import test from 'node:test';
import { isolateTestDataDir } from './guto-test-data-dir';
const TEST_DATA_DIR = isolateTestDataDir('guto-first-week-journey-');
import assert from 'node:assert/strict';
import { createCleanOnboardingState } from './guto-seed';
import {
  applyInitialCalibration,
  commitProposal,
  completeActivationPacto,
  evaluateDietPlanSafetyStatus,
  evaluatePhysicalReadinessStatus,
  resolveOfficialDailyMission,
  resolveSafetyReadiness,
} from './guto-engine';
import { applyHighsInitialDietToState } from './guto-first-contact';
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
// 1) Bloqueio pós-Pacto (inclusive com Gemini offline e após recarga)
// 2) Caminho positivo físico ("não tenho dores nem limitações") via card oficial:
//    modelo NÃO confirma sozinho -> aprovação do card libera físico, mantém dieta bloqueada
// 3) Preferência alimentar ("Prefiro não comer tilápia") NÃO libera dieta (0 slots)
// 4) Alergia pendente + resolução de item isolado NÃO auto-confirma alimentação
// 5) Card oficial de confirmação alimentar libera dieta segura (sem ovo/leite/tilápia)
// 6) Planejamento da 1ª semana + sessão oportunista segura preservando HYDRATION e +0 XP
// ============================================================================

test('Dupla A (GUTO interno): bloqueia prescrição pós-Pacto, exige card oficial para confirmar ausência física/alimentar, não libera dieta por preferência ou resolução isolada, e valida 1ª semana + sessão oportunista segura', async () => {
  const activeDate = '2026-05-14'; // Quinta-feira
  const userId = `stu-dupla-a-${Date.now()}`;

  // 1) Nascimento + Calibragem enxuta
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
      city: '',
      eatsEverything: false,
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

  // HiGHS inicial NÃO pode liberar dieta antes da confirmação alimentar
  const highsAttempt = await applyHighsInitialDietToState(state);
  assert.equal(highsAttempt.highsApplied, false);
  assert.equal(highsAttempt.blockedByPendingFoodReadiness, true);
  state = highsAttempt.state;

  // 2) Pacto selado mesmo com Gemini INDISPONÍVEL -> +100 XP uma única vez, 0 mérito Arena
  const offlineRunner: AgentModelRunner = {
    async generateTurn() {
      throw new Error('503 UNAVAILABLE: Gemini indisponível');
    },
  };
  let afterPacto = completeActivationPacto(state, undefined, { omitFallbackMessage: true });
  afterPacto = completeActivationPacto(afterPacto, undefined, { omitFallbackMessage: true });
  assert.equal(afterPacto.activation.completed, true);
  assert.equal(afterPacto.pacto.active, true);
  assert.equal(afterPacto.xpTotal, 100);
  assert.equal(afterPacto.xpByDate[activeDate] ?? 0, 0);

  await assert.rejects(() =>
    generateFirstContactGreeting({ state: afterPacto, modelRunner: offlineRunner }),
  );
  assert.equal(afterPacto.xpTotal, 100);
  assert.equal(afterPacto.messages.length, 0);

  // Persistir e RECARREGAR -> ambos domínios continuam pendentes
  const repo = makeIsolatedMemoryRepo(afterPacto);
  await repo.save(userId, afterPacto);
  const reloadedAfterPacto = (await repo.load(userId))!;

  assert.deepEqual(resolveSafetyReadiness(reloadedAfterPacto), {
    physical: 'pending_confirmation',
    food: 'pending_confirmation',
  });
  assert.equal(evaluatePhysicalReadinessStatus(reloadedAfterPacto).ready, false);
  assert.equal(reloadedAfterPacto.workout.exercises.length, 0);
  assert.equal(evaluateDietPlanSafetyStatus(reloadedAfterPacto).suspended, true);
  assert.equal(evaluateDietPlanSafetyStatus(reloadedAfterPacto).requiresFoodReadinessConfirmation, true);
  assert.equal(reloadedAfterPacto.dietPlan.slots.length, 0);

  // Validação no servidor: comandos de treino bloqueados antes do aceite físico
  const blockedServerAdapt = await executeAuthoritativeDuoCommand({
    userId,
    command: { type: 'adapt_workout_minutes', minutes: 25 },
    expectedRevision: reloadedAfterPacto.revision,
    idempotencyKey: 'idem-blocked-adapt-before-physical',
    repository: repo,
  });
  assert.equal(blockedServerAdapt.ok, false);

  const blockedServerFinalize = await executeAuthoritativeDuoCommand({
    userId,
    command: { type: 'finalize_workout', outcome: 'completed' },
    expectedRevision: reloadedAfterPacto.revision,
    idempotencyKey: 'idem-blocked-finalize-before-physical',
    repository: repo,
  });
  assert.equal(blockedServerFinalize.ok, false);

  // Hidratação continua livre
  const waterAllowed = await executeAuthoritativeDuoCommand({
    userId,
    command: { type: 'add_water', amountMl: 300 },
    expectedRevision: reloadedAfterPacto.revision,
    idempotencyKey: 'idem-water-while-pending-a',
    repository: repo,
  });
  assert.equal(waterAllowed.ok, true);

  // Arena semanal: +100 XP do Pacto não vira mérito
  const arenaWeekly = rankArenaRows(
    [
      {
        userId,
        displayName: 'GUTO & CAMILA',
        teamId: 'org-guto-individual',
        teamName: 'GUTO Individual',
        totalXp: reloadedAfterPacto.xpTotal,
        periodXp: reloadedAfterPacto.xpByDate[activeDate] ?? 0,
        streak: 0,
        completedMissions: 0,
        firstMissionCompletedAt: null,
        lastMissionCompletedAt: null,
        bondState: 'ACTIVE',
      },
    ],
    'weekly',
  );
  assert.equal(arenaWeekly[0].xp, 0);

  // 3) Primeiro contato sem inventar localização
  const layers = buildPromptLayers(waterAllowed.state, { mode: 'first_contact' });
  assert.equal(layers.contextDossierJson.city, null);
  const greetingTurn = await generateFirstContactGreeting({
    state: waterAllowed.state,
    modelRunner: {
      async generateTurn() {
        return {
          text: 'Oi Camila, hoje é quinta e nosso ritmo começou. Tem alguma dor física ou restrição alimentar pra eu considerar?',
          modelUsed: 'mock-first-contact',
        };
      },
    },
  });
  assert.ok(greetingTurn.reply.includes('Camila'));
  assert.ok(!/\b(São Paulo|Milão|Rio de Janeiro)\b/i.test(greetingTurn.reply));

  // 4) CAMINHO POSITIVO FÍSICO: "não tenho dores nem limitações" via update_calibration_profile({ limitations: '' })
  //    -> NÃO confirma sozinho! Encaminha para card oficial `confirm_safety_readiness` (domain='physical')
  const physCardAttempt = await executeGutoCapabilityAsync(
    waterAllowed.state,
    'update_calibration_profile',
    { limitations: '' },
  );
  assert.equal(physCardAttempt.result.ok, true);
  assert.equal(physCardAttempt.result.data?.appliedToState, false, 'Modelo NÃO pode confirmar prontidão física sozinho');
  assert.ok(physCardAttempt.result.proposalCreated, 'update_calibration_profile encaminha para card oficial');
  // FECHAMENTO (§03): a correção com campos cria o CARD DE PERFIL;
  // o card oficial de prontidão física nasce ENCADEADO na confirmação.
  assert.equal(physCardAttempt.result.proposalCreated!.type, 'update_calibration_profile');
  assert.equal(
    resolveSafetyReadiness(physCardAttempt.nextState).physical,
    'pending_confirmation',
    'Antes do aceite do card, físico continua pendente',
  );
  await repo.save(userId, physCardAttempt.nextState);

  const beforeProfileCommit = (await repo.load(userId))!;
  const profileCommitted = await executeAuthoritativeDuoCommand({
    userId,
    command: {
      type: 'confirm_proposal',
      proposalId: physCardAttempt.result.proposalCreated!.id,
    },
    expectedRevision: beforeProfileCommit.revision,
    idempotencyKey: 'idem-confirm-profile-card-a',
    repository: repo,
  });
  assert.equal(profileCommitted.ok, true);
  const chainedReadinessCard = profileCommitted.state.proposals.find(
    (p) => p.type === 'confirm_safety_readiness' && p.status === 'pending' && p.payload.domain === 'physical',
  );
  assert.ok(chainedReadinessCard, 'confirmar o perfil encadeia o card oficial de prontidão física');
  assert.equal(
    resolveSafetyReadiness(profileCommitted.state).physical,
    'pending_confirmation',
    'Confirmar o perfil NÃO confirma a prontidão sozinho',
  );

  // Aprovação explícita do card físico -> libera treino, mantém dieta bloqueada!
  const beforePhysCommit = (await repo.load(userId))!;
  const confirmedPhysical = await executeAuthoritativeDuoCommand({
    userId,
    command: {
      type: 'confirm_proposal',
      proposalId: chainedReadinessCard.id,
    },
    expectedRevision: beforePhysCommit.revision,
    idempotencyKey: 'idem-confirm-physical-card-a',
    repository: repo,
  });
  assert.equal(confirmedPhysical.ok, true);
  // FIN-6: a confirmação oficial grava a origem temporal verificável
  // (physicalConfirmedAt) — o classificador de XP depende dela.
  const readinessAfterConfirm = resolveSafetyReadiness(confirmedPhysical.state);
  assert.equal(readinessAfterConfirm.physical, 'confirmed');
  assert.equal(readinessAfterConfirm.food, 'pending_confirmation');
  assert.equal(typeof readinessAfterConfirm.physicalConfirmedAt, 'string');
  assert.ok(!Number.isNaN(Date.parse(readinessAfterConfirm.physicalConfirmedAt as string)));
  assert.equal(evaluatePhysicalReadinessStatus(confirmedPhysical.state).ready, true);
  assert.equal(evaluateDietPlanSafetyStatus(confirmedPhysical.state).suspended, true);
  assert.equal(confirmedPhysical.state.dietPlan.slots.length, 0);

  // 5) PREFERÊNCIA ALIMENTAR ("Prefiro não comer tilápia") -> registra preferência, MAS NÃO libera dieta!
  const tilapiaPref = await executeGutoCapabilityAsync(
    confirmedPhysical.state,
    'record_operational_fact',
    {
      factType: 'FOOD_EXCLUSION',
      summary: 'Prefiro não comer tilápia',
    },
  );
  assert.equal(tilapiaPref.result.ok, true);
  assert.equal(
    resolveSafetyReadiness(tilapiaPref.nextState).food,
    'pending_confirmation',
    'Preferência alimentar isolada ("Prefiro não comer tilápia") NÃO pode confirmar prontidão alimentar',
  );
  assert.equal(
    tilapiaPref.nextState.dietPlan.slots.length,
    0,
    'Dieta continua sem slots liberados até confirmação alimentar explícita',
  );
  assert.equal(evaluateDietPlanSafetyStatus(tilapiaPref.nextState).suspended, true);
  await repo.save(userId, tilapiaPref.nextState);

  // 6) Descoberta alimentar pendente ("alergia a ovo e proteína do leite, inclusive a traços")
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
  assert.equal(dietSafetyPending.suspended, true);
  assert.ok(dietSafetyPending.pendingClarifications.length >= 1);

  // Enquanto há pendência alimentar, até o card de confirmação alimentar é bloqueado
  const blockedFoodCardWhilePending = await executeGutoCapabilityAsync(
    stateWithPendingFood,
    'propose_safety_readiness_confirmation',
    { domain: 'food', summary: 'Confirmar alimentação' },
  );
  assert.equal(
    blockedFoodCardWhilePending.result.ok,
    false,
    'Não pode propor liberação alimentar enquanto há pendência não esclarecida',
  );

  // Operação física (já confirmada) continua liberada mesmo com pendência alimentar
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
  assert.equal(workoutAllowedDespiteFoodPending.result.ok, true);

  // 7) Resolver 1 item isolado esclarece a pendência, MAS NÃO auto-confirma a prontidão alimentar!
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
  assert.equal(
    resolveSafetyReadiness(resolvedFood.state).food,
    'pending_confirmation',
    'Resolver um item isolado NÃO equivale a completar toda a descoberta alimentar',
  );
  assert.equal(resolvedFood.state.dietPlan.slots.length, 0);

  // 8) Agora sim: card oficial de confirmação alimentar -> aceite explícito -> libera dieta segura!
  const foodCard = await executeGutoCapabilityAsync(
    resolvedFood.state,
    'propose_safety_readiness_confirmation',
    {
      domain: 'food',
      declarationKind: 'restrictions_declared',
      summary: 'Confirmar restrições declaradas (ovo, proteína do leite e preferência sem tilápia)',
    },
  );
  assert.equal(foodCard.result.ok, true);
  assert.ok(foodCard.result.proposalCreated);
  await repo.save(userId, foodCard.nextState);

  const beforeFoodCommit = (await repo.load(userId))!;
  const foodConfirmed = await executeAuthoritativeDuoCommand({
    userId,
    command: {
      type: 'confirm_proposal',
      proposalId: foodCard.result.proposalCreated!.id,
    },
    expectedRevision: beforeFoodCommit.revision,
    idempotencyKey: 'idem-confirm-food-card-a',
    repository: repo,
  });
  assert.equal(foodConfirmed.ok, true);
  assert.equal(resolveSafetyReadiness(foodConfirmed.state).food, 'confirmed');
  assert.equal(evaluateDietPlanSafetyStatus(foodConfirmed.state).suspended, false);
  assert.ok(foodConfirmed.state.dietPlan.slots.length > 0, 'Dieta segura liberada após aceite do card');
  const dietSerialized = JSON.stringify(foodConfirmed.state.dietPlan.slots).toLowerCase();
  assert.equal(/\b(ovo|ovos|whey|leite|tilapia|tilápia)\b/.test(dietSerialized), false);

  // 9) Planejamento da 1ª semana + sessão oportunista segura preservando HYDRATION e +0 XP
  const restDayState: GutoState = {
    ...foodConfirmed.state,
    workout: {
      ...foodConfirmed.state.workout,
      status: 'descanso',
      title: 'Descanso ativo',
      exercises: [],
    },
    dailyMissions: [],
  };
  const oppSession = await executeGutoCapabilityAsync(restDayState, 'adapt_today_workout', {
    opportunistic: true,
    availableMinutes: 25,
    reason: 'Abriu uma janela livre à noite e quis fazer uma sessão curta',
  });
  assert.equal(oppSession.result.ok, true);
  assert.equal(oppSession.result.xpAwarded, 0);
  // FLOORPLAN-CARDS: a sessão oportunista nasce como card; confirmar cria a
  // sessão preservando a missão oficial do dia e o plano semanal.
  const oppCommit = commitProposal(oppSession.nextState, oppSession.result.data?.proposalId as string);
  assert.equal(oppCommit.ok, true, oppCommit.message);
  assert.ok(oppCommit.nextState.workout.exercises.length > 0);
  assert.equal(resolveOfficialDailyMission(oppCommit.nextState).type, 'HYDRATION');
  assert.equal(
    JSON.stringify(oppCommit.nextState.weeklyPlan),
    JSON.stringify(restDayState.weeklyPlan),
  );
});

// ============================================================================
// DUPLA B — Academia / Coach vinculado (Estúdio)
// 1) Relato de dor no ombro ao empurrar SEM aceite -> registra e protege, NÃO libera treino normal!
// 2) Aceite explícito do card físico com ficha contendo Supino reto máquina ->
//    preserva ficha do Coach, PAUSA treino normal por segurança (`paused_for_safety`)!
// 3) Sessão oportunista com dor no ombro: bloqueia Supino reto máquina (mesmo com allowSessionAdaptation=true)
//    e escolhe sessão compatível (legpress_45) preservando HYDRATION, weeklyPlan e +0 XP
// 4) Caminho positivo alimentar de ausência ("não tenho alergias nem restrições") via card oficial
// 5) Privacidade no Estúdio (nunca vaza fala íntima) + proteção da ficha do Coach
// ============================================================================

test('Dupla B (Academia / Coach): relato de dor sem aceite não libera treino, aceite pausa treino normal incompatível preservando ficha do Coach, oportunista bloqueia supino e aceita inferiores, e ausência alimentar passa por card oficial', async () => {
  const activeDate = '2026-05-14';
  const email = `dupla-b-academia-${Date.now()}@milano.it`;

  const created = await createStudioStudent({
    organizationId: 'org-movimento-milano',
    coachId: 'coach-marco-rossi',
    name: 'Sofia',
    email,
    language: 'pt-BR',
    activeDate,
  });
  assert.ok(created.student.inviteCode);

  const redeemed = await redeemInviteCode({
    inviteCode: created.student.inviteCode,
    email,
    password: 'SenhaSeguraSofia2026!',
    language: 'pt-BR',
    activeDate,
  });
  assert.equal(redeemed.ok, true);
  if (!redeemed.ok) return;

  const pushExercise = {
    id: 'ex-coach-supino-maq',
    kbId: 'supino_maquina',
    catalogId: 'supino_reto_maquina',
    name: 'Supino reto máquina',
    muscleGroup: 'peito',
    movementPattern: 'horizontal_push' as const,
    equipment: 'maquina' as const,
    restSeconds: 75,
    sets: [
      { id: 's-sm-1', reps: 12, weightKg: 30, completed: false },
      { id: 's-sm-2', reps: 12, weightKg: 30, completed: false },
    ],
  };
  const safeLegExercise = {
    id: 'ex-coach-leg-press',
    kbId: 'leg_press_45',
    catalogId: 'legpress_45',
    name: 'Leg press 45°',
    muscleGroup: 'pernas',
    movementPattern: 'knee_dominant' as const,
    equipment: 'maquina' as const,
    restSeconds: 90,
    sets: [
      { id: 's-lp-1', reps: 12, weightKg: 80, completed: false },
      { id: 's-lp-2', reps: 12, weightKg: 80, completed: false },
    ],
  };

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
      days: [
        {
          dayOfWeek: 1,
          title: 'Superiores A — Peito e Ombro',
          focus: 'Empurrar',
          isRestDay: false,
          durationMin: 45,
          scheduledTime: '19:00',
          exercises: [pushExercise],
        },
        {
          dayOfWeek: 4,
          title: 'Superiores B — Empurrar',
          focus: 'Peito',
          isRestDay: false,
          durationMin: 45,
          scheduledTime: '19:00',
          exercises: [pushExercise],
        },
      ],
    },
    workout: {
      ...redeemed.state.workout,
      status: 'pendente',
      scheduledTime: '19:00',
      prescribedBy: 'coach',
      coachName: 'Coach Marco Rossi',
      exercises: [],
    },
  };
  sofiaState = completeActivationPacto(sofiaState, undefined, { omitFallbackMessage: true });
  assert.equal(sofiaState.xpTotal, 100);
  await serverFileGutoRepository.save(created.student.userId, sofiaState);

  // 1) RELATO SEM ACEITE: dor no ombro direito ao empurrar + fala íntima
  let round = 0;
  const chatTurn = await executeHonestTransactionalTurn({
    userId: created.student.userId,
    clientTurnId: 'dupla-b-private-pain',
    repository: serverFileGutoRepository,
    runTurn: (officialState) =>
      runGutoTurn({
        state: officialState,
        userMessage:
          'Estou com dor no ombro direito ao empurrar; também passei por uma briga pessoal bem difícil em casa hoje.',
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
                      summary: 'Dor no ombro direito ao empurrar',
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
                          summary: 'Dor no ombro direito ao empurrar',
                        },
                      },
                    },
                  ],
                },
                modelUsed: 'mock-dupla-b',
              };
            }
            return {
              text: 'Anotei a dor no ombro direito ao empurrar e sinalizei ao seu Coach. Antes de liberar qualquer treino, vamos confirmar no card.',
              modelUsed: 'mock-dupla-b',
            };
          },
        },
      }),
  });
  assert.equal(chatTurn.ok, true);
  // Relato SEM aceite NUNCA auto-confirma prontidão física nem libera supino!
  assert.deepEqual(resolveSafetyReadiness(chatTurn.state), {
    physical: 'pending_confirmation',
    food: 'pending_confirmation',
  });
  assert.equal(evaluatePhysicalReadinessStatus(chatTurn.state).ready, false);
  assert.equal(evaluatePhysicalReadinessStatus(chatTurn.state).status, 'pending_confirmation');
  assert.equal(chatTurn.state.workout.exercises.length, 0);

  // Estúdio recebe SOMENTE o fato técnico autorizado, NUNCA a fala íntima
  const coachView = await getCoachStudentView(created.student.userId);
  assert.ok(coachView);
  const coachSerialized = JSON.stringify(coachView);
  assert.equal(coachView.privacyGuarantee, 'private_duo_chat_excluded');
  assert.ok(coachSerialized.includes('ombro direito'));
  assert.equal(coachSerialized.includes('briga pessoal'), false);

  // 2) ACEITE EXPLÍCITO DO CARD FÍSICO com ficha do Coach contendo Supino reto máquina:
  //    preserva ficha do Coach e PAUSA o treino normal por segurança (`paused_for_safety`)!
  const originalWeeklyJson = JSON.stringify(chatTurn.state.weeklyPlan);
  const physCard = await executeGutoCapabilityAsync(
    chatTurn.state,
    'propose_safety_readiness_confirmation',
    {
      domain: 'physical',
      declarationKind: 'restrictions_declared',
      summary: 'Confirmar condição física com limitação no ombro direito ao empurrar',
      limitations: 'Dor no ombro direito ao empurrar',
    },
  );
  assert.equal(physCard.result.ok, true);
  assert.ok(physCard.result.proposalCreated);
  await serverFileGutoRepository.save(created.student.userId, physCard.nextState);

  const loadedBeforePhysAccept = (await serverFileGutoRepository.load(created.student.userId))!;
  const acceptedPhys = await executeAuthoritativeDuoCommand({
    userId: created.student.userId,
    command: {
      type: 'confirm_proposal',
      proposalId: physCard.result.proposalCreated!.id,
    },
    expectedRevision: loadedBeforePhysAccept.revision,
    idempotencyKey: 'idem-accept-phys-sofia',
    repository: serverFileGutoRepository,
  });
  assert.equal(acceptedPhys.ok, true);
  assert.equal(resolveSafetyReadiness(acceptedPhys.state).physical, 'confirmed');
  const postPhysStatus = evaluatePhysicalReadinessStatus(acceptedPhys.state);
  assert.equal(postPhysStatus.ready, false, 'Treino normal com Supino reto máquina NÃO pode liberar com dor no ombro');
  assert.equal(postPhysStatus.status, 'paused_for_safety');
  assert.ok(postPhysStatus.unsafeExercises.some((u) => /supino/i.test(u.name)));
  assert.equal(
    JSON.stringify(acceptedPhys.state.weeklyPlan.days),
    JSON.stringify(chatTurn.state.weeklyPlan.days),
    'Ficha do Coach permanece intacta',
  );
  assert.equal(acceptedPhys.state.weeklyPlan.lockedByProfessional, true);
  assert.equal(acceptedPhys.state.weeklyPlan.needsProfessionalReview, true);

  // Servidor bloqueia finalizar treino normal pausado por segurança
  const blockedFinalizePaused = await executeAuthoritativeDuoCommand({
    userId: created.student.userId,
    command: { type: 'finalize_workout', outcome: 'completed' },
    expectedRevision: acceptedPhys.state.revision,
    idempotencyKey: 'idem-blocked-finalize-paused-sofia',
    repository: serverFileGutoRepository,
  });
  assert.equal(blockedFinalizePaused.ok, false);

  // 3) Sessão oportunista em dia de descanso com dor no ombro:
  //    (a) Só com Supino reto máquina -> BLOQUEADO mesmo com allowSessionAdaptation=true
  const restOnlyPushState: GutoState = {
    ...acceptedPhys.state,
    workout: {
      ...acceptedPhys.state.workout,
      status: 'descanso',
      title: 'Descanso ativo',
      exercises: [],
    },
    dailyMissions: [],
  };
  const blockedByShoulderPain = await executeGutoCapabilityAsync(
    restOnlyPushState,
    'adapt_today_workout',
    { opportunistic: true, availableMinutes: 25 },
  );
  assert.equal(blockedByShoulderPain.result.ok, false);
  assert.equal(blockedByShoulderPain.nextState.workout.exercises.length, 0);

  //    (b) Com dia de inferiores compatível (legpress_45) -> LIBERADO, sem supino, HYDRATION preservada, +0 XP
  const restWithSafeLowerDay: GutoState = {
    ...restOnlyPushState,
    weeklyPlan: {
      ...restOnlyPushState.weeklyPlan,
      days: [
        ...restOnlyPushState.weeklyPlan.days,
        {
          dayOfWeek: 3,
          title: 'Inferiores — Pernas',
          focus: 'Pernas',
          isRestDay: false,
          durationMin: 40,
          scheduledTime: '19:00',
          exercises: [safeLegExercise],
        },
      ],
    },
  };
  const safeOpp = await executeGutoCapabilityAsync(restWithSafeLowerDay, 'adapt_today_workout', {
    opportunistic: true,
    availableMinutes: 25,
    reason: 'Sessão segura sem forçar o ombro',
  });
  assert.equal(safeOpp.result.ok, true);
  assert.equal(safeOpp.result.xpAwarded, 0);
  // FLOORPLAN-CARDS: idem — a sessão segura só existe após confirmar o card.
  const safeOppCommit = commitProposal(safeOpp.nextState, safeOpp.result.data?.proposalId as string);
  assert.equal(safeOppCommit.ok, true, safeOppCommit.message);
  assert.equal(safeOppCommit.nextState.workout.exercises.some((e) => /supino/i.test(e.name)), false);
  assert.equal(safeOppCommit.nextState.workout.exercises[0].catalogId, 'legpress_45');
  assert.equal(resolveOfficialDailyMission(safeOppCommit.nextState).type, 'HYDRATION');
  assert.equal(
    JSON.stringify(safeOppCommit.nextState.weeklyPlan),
    JSON.stringify(restWithSafeLowerDay.weeklyPlan),
  );

  // 4) CAMINHO POSITIVO ALIMENTAR DE AUSÊNCIA ("não tenho alergias nem restrições") -> card oficial + aceite
  const foodAbsenceCard = await executeGutoCapabilityAsync(
    acceptedPhys.state,
    'propose_safety_readiness_confirmation',
    {
      domain: 'food',
      declarationKind: 'no_restrictions',
      eatsEverything: true,
      summary: 'Confirmar que não há alergias ou restrições alimentares',
    },
  );
  assert.equal(foodAbsenceCard.result.ok, true);
  assert.equal(foodAbsenceCard.result.data?.appliedToState, false);
  assert.equal(resolveSafetyReadiness(foodAbsenceCard.nextState).food, 'pending_confirmation');
  await serverFileGutoRepository.save(created.student.userId, foodAbsenceCard.nextState);

  const beforeFoodAbsenceAccept = (await serverFileGutoRepository.load(created.student.userId))!;
  const acceptedFoodAbsence = await executeAuthoritativeDuoCommand({
    userId: created.student.userId,
    command: {
      type: 'confirm_proposal',
      proposalId: foodAbsenceCard.result.proposalCreated!.id,
    },
    expectedRevision: beforeFoodAbsenceAccept.revision,
    idempotencyKey: 'idem-accept-food-absence-sofia',
    repository: serverFileGutoRepository,
  });
  assert.equal(acceptedFoodAbsence.ok, true);
  assert.equal(resolveSafetyReadiness(acceptedFoodAbsence.state).food, 'confirmed');
  assert.equal(evaluateDietPlanSafetyStatus(acceptedFoodAbsence.state).suspended, false);
  assert.ok(acceptedFoodAbsence.state.dietPlan.slots.length > 0);

  // 5) Prescrição protegida do Coach NÃO pode ser sobrescrita
  const blockedPlanProposal = {
    ...acceptedFoodAbsence.state,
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
  assert.equal(commitProposal(blockedPlanProposal, 'prop-overwrite-coach').ok, false);
});
