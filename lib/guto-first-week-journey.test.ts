import test from 'node:test';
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
// Bloqueio 1: Prescrição antes da conversa de segurança
// - Calibragem enxuta -> Pacto (+100 XP com Gemini indisponível, 0 mérito Arena)
// - Após recarga: prontidão física E alimentar pendentes; ZERO treino executável,
//   ZERO dieta com ovos/whey (HiGHS bloqueado), Pacto/chat/hidratação livres
// - Confirmação independente da prontidão física libera treino MAS mantém dieta bloqueada
// - Descoberta alimentar pendente bloqueia dieta/substituição sem bloquear treino
// - Esclarecimento da pendência libera dieta segura (sem ovo/whey) e substituto seguro
// - Planejamento 1ª semana + sessão oportunista segura em dia de hidratação
// ============================================================================

test('Dupla A (GUTO interno): bloqueia prescrição antes da confirmação física/alimentar (inclusive após recarga e Gemini offline), libera domínios separadamente e valida 1ª semana + sessão oportunista segura', async () => {
  const activeDate = '2026-05-14'; // Quinta-feira
  const userId = `stu-dupla-a-${Date.now()}`;

  // 1) Nascimento + Calibragem enxuta (ausência de informação != confirmação de ausência!)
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
  assert.equal(state.foodRestrictions?.length ?? 0, 0);

  // HiGHS inicial NÃO pode liberar dieta com ovos/whey enquanto prontidão alimentar está pendente
  const highsAttempt = await applyHighsInitialDietToState(state);
  assert.equal(highsAttempt.highsApplied, false, 'HiGHS não pode publicar dieta antes da confirmação alimentar');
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
  assert.equal(afterPacto.xpByDate[activeDate] ?? 0, 0, 'Reserva do Pacto (+100 XP) NÃO é mérito diário/semanal');

  await assert.rejects(() =>
    generateFirstContactGreeting({ state: afterPacto, modelRunner: offlineRunner }),
  );
  // Mesmo com Gemini indisponível: Pacto + 100 XP preservados, ZERO saudação falsa, ZERO plano liberado por omissão
  assert.equal(afterPacto.xpTotal, 100);
  assert.equal(afterPacto.messages.length, 0);

  // Persistir e RECARREGAR para provar que o estado salvo sobrevive ao reload sem vazar treino nem dieta
  const repo = makeIsolatedMemoryRepo(afterPacto);
  await repo.save(userId, afterPacto);
  const reloadedAfterPacto = (await repo.load(userId))!;

  assert.deepEqual(resolveSafetyReadiness(reloadedAfterPacto), {
    physical: 'pending_confirmation',
    food: 'pending_confirmation',
  });
  assert.equal(evaluatePhysicalReadinessStatus(reloadedAfterPacto).ready, false);
  assert.equal(
    reloadedAfterPacto.workout.exercises.length,
    0,
    'Após Pacto + recarga sem confirmação física, Missão NÃO pode expor treino executável',
  );
  const dietSafetyInitial = evaluateDietPlanSafetyStatus(reloadedAfterPacto);
  assert.equal(dietSafetyInitial.suspended, true);
  assert.equal(dietSafetyInitial.requiresFoodReadinessConfirmation, true);
  assert.equal(
    reloadedAfterPacto.dietPlan.slots.length,
    0,
    'Após Pacto + recarga sem confirmação alimentar, Dieta NÃO pode mostrar ovos/whey',
  );

  // Validação no SERVIDOR: comandos e ferramentas de treino ficam bloqueados até confirmar prontidão física
  const blockedServerAdapt = await executeAuthoritativeDuoCommand({
    userId,
    command: { type: 'adapt_workout_minutes', minutes: 25 },
    expectedRevision: reloadedAfterPacto.revision,
    idempotencyKey: 'idem-blocked-adapt-before-physical',
    repository: repo,
  });
  assert.equal(blockedServerAdapt.ok, false, 'Servidor bloqueia adapt_workout_minutes antes da confirmação física');

  const blockedServerFinalize = await executeAuthoritativeDuoCommand({
    userId,
    command: { type: 'finalize_workout', outcome: 'completed' },
    expectedRevision: reloadedAfterPacto.revision,
    idempotencyKey: 'idem-blocked-finalize-before-physical',
    repository: repo,
  });
  assert.equal(blockedServerFinalize.ok, false, 'Servidor bloqueia finalize_workout antes da confirmação física');

  const blockedOppBeforePhysical = await executeGutoCapabilityAsync(
    reloadedAfterPacto,
    'adapt_today_workout',
    { opportunistic: true, availableMinutes: 25 },
  );
  assert.equal(blockedOppBeforePhysical.result.ok, false, 'Sessão oportunista bloqueada antes da confirmação física');

  // Pacto, hidratação e compromissos continuam disponíveis enquanto segurança aguarda confirmação
  const waterAllowed = await executeAuthoritativeDuoCommand({
    userId,
    command: { type: 'add_water', amountMl: 300 },
    expectedRevision: reloadedAfterPacto.revision,
    idempotencyKey: 'idem-water-while-pending-a',
    repository: repo,
  });
  assert.equal(waterAllowed.ok, true, 'Hidratação continua livre enquanto segurança aguarda confirmação');

  // Arena semanal/mensal: +100 XP do Pacto não vira mérito no período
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
  assert.equal(arenaWeekly[0].xp, 0, 'Buffer +100 XP do Pacto não conta como mérito semanal na Arena');

  // 3) Primeiro contato quando Gemini responde: dossiê tem city=null (não inventa localização)
  const layers = buildPromptLayers(waterAllowed.state, { mode: 'first_contact' });
  assert.equal(layers.contextDossierJson.city, null);
  assert.ok(layers.modeDirective.includes('nunca invente cidade'));

  const greetingTurn = await generateFirstContactGreeting({
    state: waterAllowed.state,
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

  // 4) Confirmação INDEPENDENTE da prontidão FÍSICA: libera treino, mantém DIETA bloqueada!
  const confirmedPhysical = await executeAuthoritativeDuoCommand({
    userId,
    command: {
      type: 'update_calibration',
      confirmPhysicalReadiness: true,
    },
    expectedRevision: waterAllowed.state.revision,
    idempotencyKey: 'idem-confirm-physical-only-a',
    repository: repo,
  });
  assert.equal(confirmedPhysical.ok, true);
  assert.deepEqual(resolveSafetyReadiness(confirmedPhysical.state), {
    physical: 'confirmed',
    food: 'pending_confirmation',
  });
  assert.equal(evaluatePhysicalReadinessStatus(confirmedPhysical.state).ready, true);
  assert.equal(
    evaluateDietPlanSafetyStatus(confirmedPhysical.state).suspended,
    true,
    'Confirmar prontidão física NÃO libera dieta automaticamente',
  );
  assert.equal(confirmedPhysical.state.dietPlan.slots.length, 0);

  // 5) Descoberta alimentar pós-Pacto: fato pendente ("alergia a ovo e proteína do leite, inclusive a traços")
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

  // (a) Operação alimentar fica BLOQUEADA enquanto há pendência
  const blockedFoodSub = await executeGutoCapabilityAsync(
    stateWithPendingFood,
    'calculate_food_substitution',
    { originalFood: 'Arroz branco cozido', substituteFood: 'polenta', mealCategory: 'almoco' },
  );
  assert.equal(blockedFoodSub.result.ok, false, 'Operação dependente de segurança alimentar bloqueada');

  // (b) Operação FÍSICA (já confirmada) continua LIBERADA mesmo com pendência alimentar!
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
    'Pendência alimentar NÃO pode bloquear adaptação física do treino já confirmado',
  );

  // 6) Esclarecimento do fato pendente -> confirma prontidão alimentar, gera dieta segura (sem ovo/whey) e libera substituto seguro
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
  // Confirma explicitamente prontidão alimentar via update_calibration após esclarecimento
  const foodConfirmed = await executeAuthoritativeDuoCommand({
    userId,
    command: {
      type: 'update_calibration',
      confirmFoodReadiness: true,
    },
    expectedRevision: resolvedFood.state.revision,
    idempotencyKey: 'idem-confirm-food-after-resolve-a',
    repository: repo,
  });
  assert.equal(foodConfirmed.ok, true);
  assert.equal(resolveSafetyReadiness(foodConfirmed.state).food, 'confirmed');
  assert.equal(evaluateDietPlanSafetyStatus(foodConfirmed.state).suspended, false);
  assert.ok(foodConfirmed.state.dietPlan.slots.length > 0, 'Dieta segura liberada após confirmação alimentar');
  const dietSerialized = JSON.stringify(foodConfirmed.state.dietPlan.slots).toLowerCase();
  assert.equal(/\b(ovo|ovos|whey|leite)\b/.test(dietSerialized), false, 'Dieta liberada não contém ovo nem whey/leite');

  const safeSubAfterResolve = await executeGutoCapabilityAsync(
    foodConfirmed.state,
    'calculate_food_substitution',
    { originalFood: 'Arroz branco cozido', substituteFood: 'polenta', mealCategory: 'almoco' },
  );
  assert.equal(safeSubAfterResolve.result.ok, true, 'Após esclarecer pendência, substituto seguro é liberado');

  const unsafeSubAfterResolve = await executeGutoCapabilityAsync(
    foodConfirmed.state,
    'calculate_food_substitution',
    { originalFood: 'Peito de frango grelhado', substituteFood: 'ovo', mealCategory: 'almoco' },
  );
  assert.equal(unsafeSubAfterResolve.result.ok, false, 'Alergia consolidada continua bloqueando ovo');

  // 7) Planejamento da primeira semana: compromisso independente + conflito real -> Card -> Aceite -> Recarga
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

  // 8) Dia de hidratação/descanso sem dor: bloqueia treino vazio normal, mas permite sessão oportunista segura (F08)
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
// Bloqueio 2: Sessão oportunista com limitação registrada ("dor no ombro direito ao empurrar")
// - Convite real do Coach -> Ativação + Pacto (+100 XP)
// - Descoberta com dor no ombro + fala íntima (Estúdio recebe só técnico autorizado)
// - Mesmo com allowSessionAdaptation: true, sessão oportunista NÃO copia "Supino reto máquina"
//   e recusa gravar sessão pronta se não houver sessão compatível
// - Quando existe sessão compatível (inferiores com MP4 oficial), escolhe a sessão segura,
//   preserva HYDRATION, weeklyPlan e +0 XP
// - Prescrição protegida do Coach preservada + Card de horário 17:15 + recarga
// ============================================================================

test('Dupla B (Academia / Coach): dor no ombro bloqueia Supino reto máquina na sessão oportunista (mesmo com allowSessionAdaptation=true), escolhe sessão segura compatível, preserva privacidade no Estúdio e ficha do Coach', async () => {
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

  // 3) Pacto + 100 XP (idempotente) preservando ficha profissional do Coach com Supino reto máquina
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

  // 4) Descoberta pós-Pacto misturando dor no ombro direito ao empurrar + fala íntima privada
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
              text: 'Anotei a dor no ombro direito ao empurrar pra ajustar com segurança e sinalizar ao seu Coach. Fico aqui com você no ritmo que der hoje.',
              modelUsed: 'mock-dupla-b',
            };
          },
        },
      }),
  });
  assert.equal(chatTurn.ok, true);
  // Registrar PHYSICAL_CONSTRAINT confirmou prontidão física, mantendo dieta separada (pending_confirmation)
  assert.deepEqual(resolveSafetyReadiness(chatTurn.state), {
    physical: 'confirmed',
    food: 'pending_confirmation',
  });

  // Estúdio recebe SOMENTE o fato técnico autorizado, NUNCA a fala íntima
  const coachView = await getCoachStudentView(created.student.userId);
  assert.ok(coachView);
  const coachSerialized = JSON.stringify(coachView);
  assert.equal(coachView.privacyGuarantee, 'private_duo_chat_excluded');
  assert.ok(coachSerialized.includes('ombro direito'));
  assert.equal(coachSerialized.includes('briga pessoal'), false, 'Fala íntima NUNCA pode aparecer no Estúdio');

  // 5) BLOQUEIO 2 (caso incompatível): em dia de descanso, plano só tem "Supino reto máquina" ->
  //    MESMO com allowSessionAdaptation: true, NÃO pode copiar Supino reto máquina nem gravar sessão pronta!
  const restOnlyPushState: GutoState = {
    ...chatTurn.state,
    workout: {
      ...chatTurn.state.workout,
      status: 'descanso',
      title: 'Descanso ativo',
      exercises: [],
    },
    dailyMissions: [],
  };
  const blockedByShoulderPain = await executeGutoCapabilityAsync(
    restOnlyPushState,
    'adapt_today_workout',
    {
      opportunistic: true,
      availableMinutes: 25,
      reason: 'Quero fazer uma sessão oportunista hoje',
    },
  );
  assert.equal(
    blockedByShoulderPain.result.ok,
    false,
    'Dor no ombro direito ao empurrar DEVE bloquear sessão oportunista com Supino reto máquina mesmo com allowSessionAdaptation=true',
  );
  assert.equal(
    blockedByShoulderPain.nextState.workout.exercises.length,
    0,
    'Nenhuma sessão pronta pode ser gravada quando não há sessão compatível',
  );

  // 6) BLOQUEIO 2 (caso compatível): plano tem dia de empurrar (bloqueado) + dia de inferiores com MP4 válido ->
  //    pula o dia de Supino reto máquina, monta sessão oportunista APENAS com Leg press 45°,
  //    preserva HYDRATION, weeklyPlan e +0 XP!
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
    reason: 'Quero fazer uma sessão segura sem forçar o ombro',
  });
  assert.equal(safeOpp.result.ok, true, 'Sessão oportunista compatível (inferiores) é liberada');
  assert.equal(safeOpp.result.xpAwarded, 0);
  assert.ok(safeOpp.nextState.workout.exercises.length > 0);
  assert.equal(
    safeOpp.nextState.workout.exercises.some((e) => /supino/i.test(e.name)),
    false,
    'Supino reto máquina NÃO pode entrar na sessão oportunista com dor no ombro',
  );
  assert.equal(safeOpp.nextState.workout.exercises[0].catalogId, 'legpress_45');
  assert.equal(resolveOfficialDailyMission(safeOpp.nextState).type, 'HYDRATION');
  assert.equal(
    JSON.stringify(safeOpp.nextState.weeklyPlan),
    JSON.stringify(restWithSafeLowerDay.weeklyPlan),
  );

  // 7) Prescrição protegida do Coach NÃO pode ser sobrescrita por proposta de update_weekly_plan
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

  // 8) Negociação de horário da sessão de hoje via Card -> aceite -> recarga (ficha semanal do Coach intacta)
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

  // 9) Sessão oportunista em dia de descanso respeita bloqueio do Coach (allowSessionAdaptation: false)
  const lockedRestDay: GutoState = {
    ...restWithSafeLowerDay,
    weeklyPlan: { ...restWithSafeLowerDay.weeklyPlan, allowSessionAdaptation: false },
  };
  const blockedOpp = await executeGutoCapabilityAsync(lockedRestDay, 'adapt_today_workout', {
    opportunistic: true,
    availableMinutes: 25,
  });
  assert.equal(blockedOpp.result.ok, false, 'Coach com allowSessionAdaptation=false bloqueia sessão oportunista não autorizada');
});
