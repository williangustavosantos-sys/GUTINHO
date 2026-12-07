import test from 'node:test';
import assert from 'node:assert/strict';
import {
  advanceStateToDate,
  commitProposal,
  completeActivationPacto,
  evaluateDietPlanSafetyStatus,
  getActiveMemories,
  normalizeMemoriesForDate,
} from './guto-engine';
import { executeGutoCapability, executeGutoCapabilityAsync } from './guto-capabilities';
import { verifyTurnOfficialOutcome } from './guto-commands';
import {
  foodMealScopes,
  hasUnexecutedMutationClaim,
  interpretFoodDeclaration,
  isDirectDeclaration,
  isDurablePhysicalConstraintDeclaration,
} from './guto-declaration-semantics';
import { buildWorkoutSessionForDate } from './guto-plans';
import { createCleanOnboardingState } from './guto-seed';
import type { GutoState, WeeklyTrainingPlan } from './guto-types';

function buildHeritageDuo(params: {
  userId: string;
  userName: string;
  dateIso: string;
  language?: 'pt-BR' | 'it-IT' | 'en-US';
  physical?: 'pending_confirmation' | 'confirmed';
  food?: 'pending_confirmation' | 'confirmed';
}): GutoState {
  const clean = createCleanOnboardingState({
    dateIso: params.dateIso,
    userId: params.userId,
    language: params.language ?? 'pt-BR',
  });
  const weeklyPlan: WeeklyTrainingPlan = {
    updatedAt: `${params.dateIso}T08:00:00.000Z`,
    planVersion: 1,
    prescribedBy: 'coach',
    modality: 'professional',
    coachId: 'coach-marco-rossi',
    coachName: 'Coach Marco Rossi',
    lockedByProfessional: true,
    allowSessionAdaptation: true,
    sourceLabel: 'Plano Oficial v1',
    days: ([0, 1, 2, 3, 4, 5, 6] as const).map((dow) =>
      dow === 1 || dow === 5
        ? {
            dayOfWeek: dow,
            isRestDay: false,
            title: dow === 1 ? 'Treino A — Segunda' : 'Treino B — Sexta',
            focus: 'Peito e Costas',
            durationMin: 40,
            scheduledTime: '19:00',
            exercises: [
              {
                id: `ex-supino-${dow}`,
                kbId: 'supino-halteres',
                catalogId: 'supino-halteres',
                name: 'Supino reto com halteres',
                muscleGroup: 'peito',
                movementPattern: 'horizontal_push',
                equipment: 'halteres',
                repRangeLow: 8,
                repRangeHigh: 12,
                restSeconds: 75,
                sets: [
                  { id: `s1-${dow}`, reps: 10, weightKg: 28, completed: false },
                  { id: `s2-${dow}`, reps: 10, weightKg: 28, completed: false },
                  { id: `s3-${dow}`, reps: 10, weightKg: 28, completed: false },
                ],
              },
            ],
          }
        : {
            dayOfWeek: dow,
            isRestDay: true,
            title: 'Descanso',
            focus: 'Recuperação',
            durationMin: 0,
            scheduledTime: '19:00',
            exercises: [],
          },
    ),
  };

  return completeActivationPacto(
    {
      ...clean,
      timezone: 'Europe/Rome',
      duoName: `GUTO & ${params.userName}`,
      safetyReadiness: {
        physical: params.physical ?? 'confirmed',
        food: params.food ?? 'pending_confirmation',
      },
      settings: {
        ...clean.settings,
        userName: params.userName,
        objective: 'hipertrofia',
      },
      weeklyPlan,
      workout: buildWorkoutSessionForDate(weeklyPlan, params.dateIso, 'hipertrofia'),
    },
    `Oi ${params.userName}!`,
  );
}

test('Patrimônio GUTO 1: Validação de restrições alimentares por origem e versão + invalidação por versão', async () => {
  const base = buildHeritageDuo({
    userId: 'her-food-ver',
    userName: 'Elena',
    dateIso: '2026-12-07',
    language: 'pt-BR',
    food: 'pending_confirmation',
  });

  // 1) Card de prontidão criado na foodSafetyVersion 0 (com afirmação explícita)
  const cardRes = executeGutoCapability(
    base,
    'propose_safety_readiness_confirmation',
    {
      domain: 'food',
      declarationKind: 'no_restrictions',
      eatsEverything: true,
      summary: 'Sem restrições alimentares',
    },
    { userMessage: 'Não tenho nenhuma alergia nem restrição alimentar.', mode: 'chat' },
  );
  assert.equal(cardRes.result.ok, true);
  const propV0 = cardRes.result.proposalCreated!;
  assert.equal(propV0.originSource, 'chat');
  assert.equal(propV0.basedOnFoodVersion, 0);

  // 2) Nova restrição alimentar eleva foodSafetyVersion para 1 e invalida proposta v0
  const withAllergy = await executeGutoCapabilityAsync(
    cardRes.nextState,
    'record_operational_fact',
    {
      factType: 'FOOD_CONSTRAINT',
      canonicalKey: 'amendoim',
      summary: 'Alergia a amendoim',
    },
    { userMessage: 'Na verdade tenho alergia a amendoim.', mode: 'chat' },
  );
  assert.equal((withAllergy.nextState.foodSafetyVersion ?? 0) > 0, true);
  assert.equal(
    withAllergy.nextState.proposals.find((p) => p.id === propV0.id)?.status,
    'rejected',
  );

  // 3) Mesmo simulando reenvio de card v0 ainda 'pending', o version fencing bloqueia o aceite!
  const staleState: GutoState = {
    ...withAllergy.nextState,
    proposals: withAllergy.nextState.proposals.map((p) =>
      p.id === propV0.id ? { ...p, status: 'pending' as const } : p,
    ),
  };
  const staleCommit = commitProposal(staleState, propV0.id);
  assert.equal(staleCommit.ok, false);
  assert.equal(evaluateDietPlanSafetyStatus(staleCommit.nextState).suspended, true);
});

test('Patrimônio GUTO 2: Distinção UNKNOWN vs preferência vs restrição (ausência de info, hipótese e terceiros nunca viram fato ou no_restrictions)', async () => {
  // Semântica pura recuperada de declaration-semantics.ts
  assert.equal(isDirectDeclaration('Ainda não declarei alergias'), false);
  assert.equal(isDirectDeclaration('Talvez eu tenha alergia a leite'), false);
  assert.equal(isDirectDeclaration('Meu irmão tem alergia a amendoim'), false);
  assert.equal(isDirectDeclaration('Tenho alergia a amendoim'), true);
  assert.equal(interpretFoodDeclaration('Ainda não informei minhas alergias').state, 'UNKNOWN');
  assert.equal(interpretFoodDeclaration('Não tenho alergias nem restrições').state, 'ABSENT');
  assert.equal(interpretFoodDeclaration('Não como peixe').state, 'PRESENT');
  assert.deepEqual(foodMealScopes('Prefiro não comer ovos no café da manhã'), ['breakfast']);
  assert.equal(isDurablePhysicalConstraintDeclaration('Hoje senti um desconforto no ombro'), false);
  assert.equal(isDurablePhysicalConstraintDeclaration('Tenho lesão no manguito e não posso fazer supino'), true);

  const base = buildHeritageDuo({
    userId: 'her-unknown',
    userName: 'Marco',
    dateIso: '2026-12-07',
    food: 'pending_confirmation',
  });

  // 1) "Ainda não declarei alergias" (UNKNOWN) -> BLOQUEIA criação de card no_restrictions!
  const blockedUnknown = executeGutoCapability(
    base,
    'propose_safety_readiness_confirmation',
    {
      domain: 'food',
      declarationKind: 'no_restrictions',
      eatsEverything: true,
      summary: 'Confirmar ausência de restrições',
    },
    { userMessage: 'Ainda não declarei se tenho alergias.', mode: 'chat' },
  );
  assert.equal(blockedUnknown.result.ok, false);
  assert.equal(blockedUnknown.nextState.proposals.length, 0);

  // 2) Hipótese ou relato de terceiro não grava restrição operacional na pessoa
  const thirdParty = await executeGutoCapabilityAsync(
    base,
    'record_operational_fact',
    {
      factType: 'FOOD_CONSTRAINT',
      canonicalKey: 'leite',
      summary: 'Alergia a leite',
    },
    { userMessage: 'Meu irmão tem alergia a leite, mas eu não sei se tenho.', mode: 'chat' },
  );
  assert.equal(thirdParty.result.data?.assertionState, 'UNKNOWN');
  assert.equal((thirdParty.nextState.foodRestrictions ?? []).length, 0);
});

test('Patrimônio GUTO 3: Vinculação de feedback à sessão e à versão da prescrição (planVersion) impede vazamento após nova ficha', () => {
  const mon07 = buildHeritageDuo({
    userId: 'her-feedback-ver',
    userName: 'Lia',
    dateIso: '2026-12-07', // Segunda-feira
    physical: 'confirmed',
    food: 'confirmed',
  });

  // Feedback fácil na v1 (28kg -> recomenda 30kg)
  const prog = executeGutoCapability(mon07, 'evaluate_exercise_progression', {
    exerciseName: 'Supino reto com halteres',
    repRangeLow: 8,
    repRangeHigh: 12,
    difficulty: 'FACIL',
    pain: false,
    isLowerBody: false,
    sets: [
      { loadKg: 28, reps: 12, techniqueType: 'STRAIGHT_SET', completed: true },
      { loadKg: 28, reps: 12, techniqueType: 'STRAIGHT_SET', completed: true },
      { loadKg: 28, reps: 12, techniqueType: 'STRAIGHT_SET', completed: true },
    ],
  });
  const learnedEntry = Object.values(prog.nextState.learnedLoadsByExercise ?? {})[0];
  assert.ok(learnedEntry);
  assert.equal(learnedEntry.sourceSessionId, mon07.workout.id);
  assert.equal(learnedEntry.prescriptionVersion, 1);

  // Coach publica nova versão da prescrição (planVersion = 2) mantendo 28 kg
  const stateV2: GutoState = {
    ...prog.nextState,
    weeklyPlan: {
      ...prog.nextState.weeklyPlan,
      planVersion: 2,
      sourceLabel: 'Plano Oficial v2',
    },
  };

  // Na próxima segunda (14/12), feedback da v1 NÃO pode aplicar 30 kg na prescrição v2!
  const mon14V2 = advanceStateToDate(stateV2, '2026-12-14');
  assert.equal(
    mon14V2.workout.exercises[0].sets[0].weightKg,
    28,
    'Feedback vinculado à prescrição v1 não pode alterar nem reviver sobre a prescrição v2',
  );
});

test('Patrimônio GUTO 4: Portão universal de persistência antes da fala (hasUnexecutedMutationClaim) cobre carga, dieta, hidratação, XP e agenda em PT/IT/EN', () => {
  const duo = buildHeritageDuo({
    userId: 'her-speech-gate',
    userName: 'Rita',
    dateIso: '2026-12-09',
    physical: 'confirmed',
    food: 'confirmed',
  });

  // Contradições inéditas em turno read_only (zero mutações persistidas)
  const falseClaims = [
    'Já aumentei sua carga do supino para 34 kg na ficha.',
    'Registrei 1500 ml de água e adicionei +30 XP na sua reserva.',
    'Atualizei sua dieta para 220g de arroz no almoço.',
    'Ho aggiornato il tuo piano settimanale e salvato la restrizione.',
    "I've logged your hydration and updated your workout plan.",
  ];

  for (const fakeReply of falseClaims) {
    assert.equal(
      hasUnexecutedMutationClaim(fakeReply, false),
      true,
      `hasUnexecutedMutationClaim deve detectar afirmação não persistida: "${fakeReply}"`,
    );
    const verified = verifyTurnOfficialOutcome({
      preState: duo,
      postState: duo,
      attempt: 1,
      committedRevision: duo.revision,
      turnResult: {
        reply: fakeReply,
        userMessage: 'Como está meu plano?',
        nextState: duo,
        actions: [],
        actionExecutions: [],
        createdProposals: [],
        modelsUsed: ['mock'],
        latencyMs: 25,
      },
    });
    assert.equal(
      verified.replyWasGoverned,
      true,
      `verifyTurnOfficialOutcome deve governar afirmação não persistida: "${fakeReply}"`,
    );
  }

  // Negação honesta ("Não alterei sua carga") NÃO dispara falso positivo
  assert.equal(hasUnexecutedMutationClaim('Não alterei sua carga nem salvei nada na agenda.', false), false);
});

test('Patrimônio GUTO 5: Continuidade, correção explícita, expiração no retorno e isolamento entre Duplas (Gate 12)', () => {
  const duoA = buildHeritageDuo({
    userId: 'her-iso-a',
    userName: 'Dupla A',
    dateIso: '2026-12-07',
    physical: 'confirmed',
    food: 'confirmed',
  });
  const duoB = buildHeritageDuo({
    userId: 'her-iso-b',
    userName: 'Dupla B',
    dateIso: '2026-12-07',
    physical: 'confirmed',
    food: 'confirmed',
  });

  // 1) Memória temporária em Duo A expira ao retornar dias depois e não reaparece ativa
  const withTemp = executeGutoCapability(duoA, 'record_relational_memory', {
    category: 'acontecimento',
    content: 'Semana corrida por causa de auditoria interna',
    permanence: 'single_day',
  });
  assert.equal(getActiveMemories(withTemp.nextState).length > 0, true);
  const afterReturn = advanceStateToDate(withTemp.nextState, '2026-12-10');
  const activeAfterReturn = normalizeMemoriesForDate(afterReturn.memories, '2026-12-10').filter(
    (m) => m.status === 'active' && m.content.includes('auditoria interna'),
  );
  assert.equal(activeAfterReturn.length, 0, 'Memória temporária expirada não pode voltar ativa após retorno');

  // 2) Correção explícita substitui memória anterior preservando histórico
  const mem1 = executeGutoCapability(duoA, 'record_relational_memory', {
    category: 'preferencia',
    content: 'Prefere explicações detalhadas quando retoma',
    permanence: 'permanent',
  });
  const mem2 = executeGutoCapability(mem1.nextState, 'record_relational_memory', {
    category: 'preferencia',
    content: 'Prefere uma única orientação breve quando retoma',
    permanence: 'permanent',
    supersedesQuery: 'explicações detalhadas',
  });
  const activePrefs = getActiveMemories(mem2.nextState, { category: 'preferencia' });
  assert.equal(
    activePrefs.some((m) => m.content.includes('explicações detalhadas')),
    false,
    'Memória corrigida não pode reaparecer como ativa',
  );
  assert.equal(
    mem2.nextState.memories.some(
      (m) => m.status === 'superseded' && m.content.includes('explicações detalhadas'),
    ),
    true,
    'Histórico da memória superada deve ser preservado',
  );

  // 3) Isolamento: alterações em Duo A nunca contaminam Duo B
  assert.equal(
    duoB.memories.some((m) => m.content.includes('orientação breve')),
    false,
  );
  assert.notEqual(duoA.access.userId, duoB.access.userId);
});
