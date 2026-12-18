import test from 'node:test';
import { isolateTestDataDir } from './guto-test-data-dir';
const TEST_DATA_DIR = isolateTestDataDir('guto-pilot-blockers-');
import assert from 'node:assert/strict';
import {
  advanceStateToDate,
  applyInitialCalibration,
  commitProposal,
  completeActivationPacto,
  evaluateDietPlanSafetyStatus,
  generateDeterministicId,
  validateGutoStateSnapshot,
} from './guto-engine';
import { guardGeminiFoodDeclarations, interpretFoodDeclarationsSemantically } from './guto-food-safety';
import {
  executeGutoCapability,
  executeGutoCapabilityAsync,
} from './guto-capabilities';
import { NextRequest } from 'next/server';
import {
  collectAllConfirmedFoodExclusions,
  buildReadyContextDossier,
} from './guto-memory';
import { executeAuthoritativeDuoCommand } from './guto-commands';
import { createCleanOnboardingState, createInitialGutoState } from './guto-seed';
import { serverFileGutoRepository } from './guto-storage';
import {
  createStudioStudent,
  getCoachStudentView,
  publishCollaborationDraft,
  updateStudentOfficialDietByProfessional,
} from './guto-studio';
import { registerLocalUser, SESSION_COOKIE_NAME } from './guto-auth';
import { POST as firstContactPost } from '../app/api/guto/first-contact/route';
import type { GutoState, PrescribedMealSlot } from './guto-types';

function makeEggBreakfastSlots(): PrescribedMealSlot[] {
  return [
    {
      category: 'cafe',
      label: 'Café da Manhã',
      targetTime: '07:30',
      items: [
        {
          id: 'egg-item-1',
          foodKey: 'ovos_inteiros',
          name: 'Ovos inteiros mexidos',
          grams: 150,
          calories: 215,
          proteinGrams: 19,
          carbsGrams: 2,
          fatGrams: 15,
        },
        {
          id: 'oats-item-1',
          foodKey: 'aveia_flocos',
          name: 'Aveia em flocos',
          grams: 40,
          calories: 156,
          proteinGrams: 5,
          carbsGrams: 27,
          fatGrams: 3,
        },
      ],
    },
  ];
}

function makeProfessionalEggDietState(userId: string): GutoState {
  const base = createInitialGutoState('2026-04-06');
  return {
    ...base,
    access: {
      ...base.access,
      userId,
      tenantId: 'org-movimento-milano',
      tenantName: 'Estúdio Movimento Milano',
    },
    foodRestrictions: [],
    operationalFacts: [],
    activation: {
      ...base.activation,
      completed: true,
      calibration: {
        ...base.activation.calibration,
        eatsEverything: true,
        dietaryRestrictions: '',
      },
    },
    dietPlan: {
      updatedAt: '2026-04-06T08:00:00.000Z',
      prescribedBy: 'nutritionist',
      modality: 'professional',
      authorId: 'nutri-test-1',
      authorName: 'Dra. Elena Nutri',
      lockedByProfessional: true,
      needsProfessionalReview: false,
      safetyBlocked: false,
      sourceLabel: 'Dieta Oficial Dra. Elena Nutri',
      slots: makeEggBreakfastSlots(),
    },
  };
}

test('Blocker 1: Chat egg allergy via record_operational_fact enforces single-authority safety across Diet, Substitutions, reload, and Studio (direct & collaborative)', async () => {
  const prevKey = process.env.GEMINI_API_KEY;
  delete process.env.GEMINI_API_KEY;

  try {
    const email = `pilot-b1-${Date.now()}@example.test`;
    const created = await createStudioStudent({
      organizationId: 'org-movimento-milano',
      coachId: 'coach-marco-rossi',
      name: 'Piloto Ovo',
      email,
      language: 'pt-BR',
      activeDate: '2026-04-06',
    });
    const userId = created.student.userId;

    const seededState = makeProfessionalEggDietState(userId);
    await serverFileGutoRepository.save(userId, seededState);

    // 1. Student declares egg allergy (including traces) in chat -> Gemini calls record_operational_fact
    const chatUtterance = 'Tenho alergia a ovo, inclusive a traços.';
    const capRes = await executeGutoCapabilityAsync(
      seededState,
      'record_operational_fact',
      {
        factType: 'FOOD_CONSTRAINT',
        canonicalKey: 'alergia_ovo',
        summary: 'Alergia a ovo, inclusive traços',
        scope: 'profile',
      },
      { userMessage: chatUtterance, mode: 'chat' },
    );

    assert.equal(capRes.result.ok, true);
    const afterChat = capRes.nextState;

    // Must populate structured foodRestrictions (same authority as calibration)
    const eggRestriction = (afterChat.foodRestrictions ?? []).find(
      (r) => r.status !== 'retracted' && (r.allergenCategory === 'egg' || /ovo|egg/i.test(r.normalizedTarget)),
    );
    assert.ok(eggRestriction, 'Egg restriction must enter state.foodRestrictions');
    assert.equal(eggRestriction.classification, 'allergy');

    // Must suspend conflicting professional diet while preserving professional authorship
    assert.equal(afterChat.dietPlan.safetyBlocked, true);
    assert.equal(afterChat.dietPlan.needsProfessionalReview, true);
    assert.equal(afterChat.dietPlan.prescribedBy, 'nutritionist');
    assert.equal(afterChat.dietPlan.authorName, 'Dra. Elena Nutri');
    assert.equal(afterChat.dietPlan.lockedByProfessional, true);

    const safetyStatus = evaluateDietPlanSafetyStatus(afterChat);
    assert.equal(safetyStatus.suspended, true);
    assert.equal(safetyStatus.requiresProfessionalReview, true);
    assert.ok(safetyStatus.violations.length > 0);

    // Persist and reload from repository (proves durability across sessions)
    await serverFileGutoRepository.save(userId, afterChat);
    const reloaded = await serverFileGutoRepository.load(userId);
    assert.ok(reloaded);
    assert.equal(reloaded.dietPlan.safetyBlocked, true);
    assert.equal(reloaded.dietPlan.authorName, 'Dra. Elena Nutri');
    assert.ok(collectAllConfirmedFoodExclusions(reloaded).some((t) => /ovo|egg/i.test(t)));

    // 2. Diet tool (get_nutrition_plan) must mark diet suspended and return empty active slots
    const dietRead = executeGutoCapability(reloaded, 'get_nutrition_plan', {});
    assert.equal(dietRead.result.ok, true);
    assert.equal(dietRead.result.data?.usableAsRecommendation, false);
    assert.equal(dietRead.result.data?.safetyBlocked, true);
    assert.deepEqual(dietRead.result.data?.officialPlanSlots, []);

    // 3. Substitution tool must reject eggs AND suspended professional prescription
    const subEgg = executeGutoCapability(reloaded, 'calculate_food_substitution', {
      originalFood: 'frango grelhado',
      substituteFood: 'ovo cozido',
      offPlanGrams: 100,
    });
    assert.equal(subEgg.result.ok, false);
    assert.equal(subEgg.result.data?.safetyBlocked, true);

    // 4. Studio direct publish by an enabled nutritionist MUST reject breakfast with eggs (HTTP 422)
    const studioDirect = await updateStudentOfficialDietByProfessional({
      userId,
      authorId: 'nutri-enabled-1',
      authorName: 'Dra. Elena Nutri',
      sourceLabel: 'Novo Café com Ovo',
      slots: makeEggBreakfastSlots(),
      actor: {
        role: 'nutritionist',
        actorId: 'nutri-enabled-1',
        actorName: 'Dra. Elena Nutri',
        canPrescribeDiet: true,
      },
    });
    assert.equal(studioDirect.ok, false);
    assert.equal(studioDirect.status, 422);

    // 5. Studio collaborative publish with eggs MUST also reject (HTTP 422)
    const draftId = generateDeterministicId('collab-d');
    const withDraft: GutoState = {
      ...reloaded,
      collaborationDrafts: [
        {
          id: draftId,
          domain: 'diet',
          status: 'pending_review',
          proposedBy: 'guto',
          proposedAt: new Date().toISOString(),
          rationale: 'Rascunho teste',
          dietSlots: makeEggBreakfastSlots(),
        },
      ],
    };
    await serverFileGutoRepository.save(userId, withDraft);
    const studioCollab = await publishCollaborationDraft({
      userId,
      draftId,
      reviewerId: 'nutri-enabled-1',
      reviewerName: 'Dra. Elena Nutri',
      editedSlots: makeEggBreakfastSlots(),
    });
    assert.equal(studioCollab.ok, false);
    assert.equal(studioCollab.status, 422);

    // 6. Control: simple preference via FOOD_EXCLUSION does NOT become an allergy
    const prefState = makeProfessionalEggDietState(`pref-${userId}`);
    const prefRes = await executeGutoCapabilityAsync(
      prefState,
      'record_operational_fact',
      {
        factType: 'FOOD_EXCLUSION',
        canonicalKey: 'tilapia',
        summary: 'Não gosto de tilápia',
      },
      { userMessage: 'Eu não gosto de tilápia, prefiro outro peixe.', mode: 'chat' },
    );
    const tilapiaItem = (prefRes.nextState.foodRestrictions ?? []).find(
      (r) => r.status !== 'retracted' && /tilap/i.test(r.normalizedTarget),
    );
    assert.ok(tilapiaItem, 'Preference should still be recorded cleanly');
    assert.equal(tilapiaItem.classification, 'preference');
    assert.notEqual(tilapiaItem.classification, 'allergy');

    // 7. Unseen severe reaction in EN/IT preserves clinical uncertainty + provisional safety hold
    const enSevereState = makeProfessionalEggDietState(`en-sev-${userId}`);
    const enSevereRes = await executeGutoCapabilityAsync(
      enSevereState,
      'record_operational_fact',
      {
        factType: 'FOOD_CONSTRAINT',
        canonicalKey: 'shellfish_reaction',
        summary: 'Severe reaction to shellfish',
      },
      { userMessage: 'My throat started closing after eating shellfish.', mode: 'chat' },
    );
    const shellfishItem = (enSevereRes.nextState.foodRestrictions ?? []).find(
      (r) => r.status !== 'retracted',
    );
    assert.ok(shellfishItem);
    assert.equal(shellfishItem.protectiveSafetyHold, true);
    assert.equal(shellfishItem.clinicalUncertainty, 'reported_severe_reaction_unconfirmed');
    assert.equal(shellfishItem.status, 'confirmed');

    // 8. Uncertain/ambiguous food declaration enters pending_clarification and blocks diet/substitutions until clarified
    const uncertainState = makeProfessionalEggDietState(`unc-${userId}`);
    const uncertainRes = await executeGutoCapabilityAsync(
      uncertainState,
      'record_operational_fact',
      {
        factType: 'FOOD_CONSTRAINT',
        canonicalKey: 'plango',
        summary: 'plango',
      },
      { userMessage: 'plango', mode: 'chat' },
    );
    const uncertainItem = (uncertainRes.nextState.foodRestrictions ?? []).find(
      (r) => r.status === 'pending_clarification',
    );
    assert.ok(uncertainItem, 'Unrecognized food token must enter pending_clarification');
    assert.equal(evaluateDietPlanSafetyStatus(uncertainRes.nextState).suspended, true);
  } finally {
    if (prevKey !== undefined) process.env.GEMINI_API_KEY = prevKey;
  }
});

test('Blocker 2 & 3: Proposals never claim applied, multi-card reschedule never overwrites Thursday, one-off event never becomes routine, and cancellation cascades cleanly across PT/IT/EN', async () => {
  const base = createInitialGutoState('2026-04-06'); // Monday
  // Ensure Wednesday (3) has a workout and Thursday (4) is rest initially, in GUTO modality
  const state: GutoState = {
    ...base,
    weeklyPlan: {
      ...base.weeklyPlan,
      prescribedBy: 'guto',
      modality: 'guto',
      lockedByProfessional: false,
      days: base.weeklyPlan.days.map((d) => {
        if (d.dayOfWeek === 3) {
          return {
            ...d,
            isRestDay: false,
            title: 'Treino B — Costas e Bíceps',
            focus: 'Costas e Bíceps',
            durationMin: 50,
            exercises: base.workout.exercises,
          };
        }
        if (d.dayOfWeek === 4) {
          return {
            ...d,
            isRestDay: true,
            title: 'Descanso',
            focus: 'Recuperação',
            durationMin: 0,
            exercises: [],
          };
        }
        return d;
      }),
    },
  };

  // Blocker 2: Proposing commitment + weekly plan adjustments marks appliedToState: false
  const propCommitment = executeGutoCapability(state, 'propose_commitment_change', {
    mode: 'schedule',
    title: 'Aula de italiano',
    date: '2026-04-08',
    startTime: '19:00',
    endTime: '20:30',
    category: 'estudo',
  });
  assert.equal(propCommitment.result.ok, true);
  assert.equal(propCommitment.result.data?.requiresUserConfirmation, true);
  assert.equal(propCommitment.result.data?.appliedToState, false);
  assert.equal(propCommitment.result.data?.executionStatus, 'pending_user_confirmation');
  assert.equal(
    propCommitment.nextState.commitments.some((c) => c.title === 'Aula de italiano'),
    false,
    'Pending commitment proposal must NOT be in commitments before confirmation',
  );

  // Create TWO separate weekly-plan cards in the SAME turn (simulating the exact pilot bug!)
  // Now requires explicit sourceDayOfWeek (3) when moving onto an empty rest day (4)
  const cardThuRes = executeGutoCapability(propCommitment.nextState, 'propose_weekly_plan_adjustment', {
    dayOfWeek: 4,
    sourceDayOfWeek: 3,
    label: 'Treino B — Costas e Bíceps',
    focus: 'Costas e Bíceps',
    isRestDay: false,
    durationMin: 50,
    timeWindow: '19:00',
    reason: 'Mover treino de quarta para quinta às 19h por causa da aula de italiano',
  });
  assert.equal(cardThuRes.result.ok, true);
  assert.equal(cardThuRes.result.data?.appliedToState, false);
  assert.equal(cardThuRes.result.data?.executionStatus, 'pending_user_confirmation');
  assert.match(cardThuRes.result.proposalCreated?.summary ?? '', /19:00/);
  assert.match(cardThuRes.result.proposalCreated?.summary ?? '', /Treino B/);

  const cardWedRes = executeGutoCapability(cardThuRes.nextState, 'propose_weekly_plan_adjustment', {
    dayOfWeek: 3,
    label: 'Descanso',
    isRestDay: true,
    durationMin: 0,
    reason: 'Liberar quarta por causa da aula de italiano',
  });
  assert.equal(cardWedRes.result.ok, true);

  // Confirm Thursday card FIRST, then Wednesday card SECOND -> Thursday MUST NOT be overwritten back to rest!
  const thuProposalId = cardThuRes.result.proposalCreated!.id;
  const wedProposalId = cardWedRes.result.proposalCreated!.id;
  const cmtProposalId = propCommitment.result.proposalCreated!.id;

  const afterThu = commitProposal(cardWedRes.nextState, thuProposalId);
  assert.equal(afterThu.ok, true);
  const afterWed = commitProposal(afterThu.nextState, wedProposalId);
  assert.equal(afterWed.ok, true);
  const afterCmt = commitProposal(afterWed.nextState, cmtProposalId);
  assert.equal(afterCmt.ok, true);

  const thuDay = afterCmt.nextState.weeklyPlan.days.find((d) => d.dayOfWeek === 4);
  const wedDay = afterCmt.nextState.weeklyPlan.days.find((d) => d.dayOfWeek === 3);
  assert.equal(thuDay?.isRestDay, false, 'Thursday workout must survive confirming Wednesday rest card');
  assert.equal(thuDay?.title, 'Treino B — Costas e Bíceps');
  assert.equal(wedDay?.isRestDay, true, 'Wednesday must become rest');

  // Blocker 3a: One-off dated event passed to record_relational_memory as 'rotina'/'permanent' MUST be downgraded
  const oneOffMemRes = executeGutoCapability(
    afterCmt.nextState,
    'record_relational_memory',
    {
      category: 'rotina',
      permanence: 'permanent',
      content: 'Aula de italiano essa quarta às 19h',
    },
    { userMessage: 'Essa quarta às 19h tenho uma aula de italiano.', mode: 'chat' },
  );
  assert.equal(oneOffMemRes.result.ok, true);
  assert.equal(oneOffMemRes.result.data?.scope, 'temporary');
  assert.equal(oneOffMemRes.nextState.memories[0]?.category, 'acontecimento');

  // Also inject a legacy erroneously permanent routine memory + cognitiveMap learning/relation for "Aula de italiano"
  const stateWithLegacyRoutine: GutoState = {
    ...oneOffMemRes.nextState,
    memories: [
      {
        id: 'mem-legacy-italian',
        category: 'rotina',
        scope: 'permanent',
        status: 'active',
        content: 'Tem aula de italiano às quartas às 19h',
        createdAt: new Date().toISOString(),
        pinned: true,
        source: 'guto',
      },
      ...oneOffMemRes.nextState.memories,
    ],
    cognitiveMap: {
      episodes: [],
      learnings: [
        {
          id: 'lrn-italian',
          domain: 'routine',
          statement: 'Faz aula de italiano na quarta à noite',
          status: 'consolidated',
          supportingEpisodeIds: [],
          contradictingEpisodeIds: [],
          validFrom: '2026-04-06',
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
          revisionHistory: [],
        },
      ],
      relations: [
        {
          id: 'rel-italian',
          subject: 'usuario',
          relation: 'frequenta',
          object: 'Aula de italiano',
          evidenceEpisodeIds: [],
          validFrom: '2026-04-06',
          recordedAt: new Date().toISOString(),
        },
      ],
      pendingConsolidationCount: 0,
    },
  };

  // Blocker 3b: Cancel "Aula de italiano" -> invalidates proactive actions, resolves routine memories & cognitiveMap, keeps Thursday workout!
  const cancelRes = executeGutoCapability(stateWithLegacyRoutine, 'cancel_or_reschedule_commitment', {
    commitmentIdOrTitle: 'Aula de italiano',
    action: 'cancel',
    reason: 'Aula de italiano cancelada, mas vou manter o treino na quinta',
  });
  assert.equal(cancelRes.result.ok, true);
  // FLOORPLAN-CARDS: cancelar pelo chat cria o card; a cascata (ações
  // proativas, memórias, cognitiveMap) executa na confirmação do card.
  const cancelCommit = commitProposal(cancelRes.nextState, cancelRes.result.data?.proposalId as string);
  assert.equal(cancelCommit.ok, true, cancelCommit.message);
  const afterCancel = cancelCommit.nextState;

  const cancelledCmt = afterCancel.commitments.find((c) => c.title === 'Aula de italiano');
  assert.equal(cancelledCmt?.status, 'cancelado');

  const plannedForItalian = (afterCancel.proactivePlannedActions ?? []).filter(
    (a) => a.commitmentId === cancelledCmt?.id && a.status === 'planned',
  );
  assert.equal(plannedForItalian.length, 0, 'Dependent proactive actions must be invalidated');

  const activeItalianMemories = afterCancel.memories.filter(
    (m) => (m.status === 'active' || m.status === 'needs_followup') && /italiano/i.test(m.content),
  );
  assert.equal(activeItalianMemories.length, 0, 'Even legacy permanent routine memory must be resolved on cancel');

  const activeItalianLearnings = (afterCancel.cognitiveMap?.learnings ?? []).filter(
    (l) => l.status !== 'retracted' && /italiano/i.test(l.statement),
  );
  assert.equal(activeItalianLearnings.length, 0, 'CognitiveMap learning must be retracted on cancel');

  const activeItalianRelations = (afterCancel.cognitiveMap?.relations ?? []).filter(
    (r) => !r.validUntil && /italiano/i.test(r.object),
  );
  assert.equal(activeItalianRelations.length, 0, 'CognitiveMap relation must be closed on cancel');

  // Thursday workout decision MUST be preserved!
  const thuAfterCancel = afterCancel.weeklyPlan.days.find((d) => d.dayOfWeek === 4);
  assert.equal(thuAfterCancel?.isRestDay, false);
  assert.equal(thuAfterCancel?.title, 'Treino B — Costas e Bíceps');

  // Cross-language dossier consistency (PT / IT / EN)
  for (const lang of ['pt-BR', 'it-IT', 'en-US'] as const) {
    const dossier = await buildReadyContextDossier({
      state: {
        ...afterCancel,
        settings: { ...afterCancel.settings, language: lang },
      },
      userMessage: 'Como está minha semana?',
    });
    const serializedDossier = JSON.stringify({
      relevantMemories: dossier.relevantMemories,
      unresolvedSituations: dossier.unresolvedSituations,
      operationalFacts: dossier.operationalFacts,
    }).toLowerCase();
    assert.equal(
      serializedDossier.includes('aula de italiano'),
      false,
      `Cancelled commitment must not appear in next-session dossier (${lang})`,
    );
  }
});

test('Blocker 4: Chat history persists atomically without duplicating on retry, survives proposal confirmation + reload, and stays private from Studio', async () => {
  const email = `pilot-b4-${Date.now()}@example.test`;
  const created = await createStudioStudent({
    organizationId: 'org-movimento-milano',
    coachId: 'coach-marco-rossi',
    name: 'Piloto Historico',
    email,
    language: 'pt-BR',
    activeDate: '2026-04-06',
  });
  const userId = created.student.userId;

  const base = createInitialGutoState('2026-04-06');
  const turnId = 'turn-atomic-1';
  const userMsg = {
    id: `msg-u-${turnId}`,
    role: 'user' as const,
    content: 'Preciso mover meu treino para quinta às 19h.',
    timestamp: new Date().toISOString(),
  };
  const gutoMsg = {
    id: `msg-g-${turnId}`,
    role: 'guto' as const,
    content: 'Preparei o card de confirmação para mover o treino para quinta às 19h.',
    timestamp: new Date().toISOString(),
  };

  // Create a pending proposal alongside the persisted messages
  const withProp = executeGutoCapability(
    {
      ...base,
      access: {
        ...base.access,
        userId,
        tenantId: 'org-movimento-milano',
        tenantName: 'Estúdio Movimento Milano',
      },
      weeklyPlan: {
        ...base.weeklyPlan,
        prescribedBy: 'guto',
        modality: 'guto',
        lockedByProfessional: false,
      },
      messages: [userMsg, gutoMsg],
    },
    'propose_weekly_plan_adjustment',
    {
      dayOfWeek: 4,
      sourceDayOfWeek: 3,
      label: 'Treino B — Costas e Bíceps',
      timeWindow: '19:00',
    },
  );
  const proposalId = withProp.result.proposalCreated!.id;
  const saved = await serverFileGutoRepository.save(userId, withProp.nextState);

  // Confirm proposal via authoritative server command (same path as clicking Confirmar in UI)
  const confirmCmd = await executeAuthoritativeDuoCommand({
    userId,
    expectedRevision: saved.revision,
    idempotencyKey: `confirm-${proposalId}`,
    command: { type: 'confirm_proposal', proposalId },
  });
  assert.equal(confirmCmd.ok, true);
  assert.equal(confirmCmd.persisted, true);

  // Reload from persistence -> BOTH user and GUTO messages must still be there!
  const reloaded = await serverFileGutoRepository.load(userId);
  assert.ok(reloaded);
  assert.ok(reloaded.messages.some((m) => m.id === userMsg.id && m.role === 'user'));
  assert.ok(reloaded.messages.some((m) => m.id === gutoMsg.id && m.role === 'guto'));

  // Studio view MUST NEVER leak private Duo messages
  const studioView = await getCoachStudentView(userId);
  assert.ok(studioView);
  assert.equal(studioView.privacyGuarantee, 'private_duo_chat_excluded');
  assert.equal('messages' in studioView, false);
});

test('Blocker 5: Pacto + 100 XP persist independently of Gemini availability, never simulate a greeting, and retry never awards another 100 XP', async () => {
  const prevKey = process.env.GEMINI_API_KEY;
  delete process.env.GEMINI_API_KEY;

  try {
    const userId = `pilot-pacto-${Date.now()}`;
    const clean = createCleanOnboardingState({
      dateIso: '2026-04-06',
      userId,
      language: 'pt-BR',
      partnerName: 'Ana Piloto',
      inviteEmail: `${userId}@example.test`,
      inviteCode: 'GUTO-BETA',
    });
    const calibrated = applyInitialCalibration(
      {
        ...clean,
        activation: {
          ...clean.activation,
          healthDataAccepted: true,
          termsAccepted: true,
          currentStep: 6,
        },
      },
      {
        country: 'Brasil',
        city: 'São Paulo',
        sex: 'feminino',
        age: 30,
        weightKg: 62,
        heightCm: 165,
        fitnessLevel: 'treinando',
        dietaryRestrictions: '',
        eatsEverything: true,
        limitations: '',
        trainingLocation: 'Academia',
      },
      'recomposicao',
    );
    await serverFileGutoRepository.save(userId, calibrated);

    // 1. Call real POST /api/guto/first-contact route handler with NO Gemini API key
    const registered = await registerLocalUser({
      email: `${userId}@example.test`,
      password: 'TestPassword!2026',
      name: 'Ana Piloto',
      role: 'individual',
      orgId: 'org-guto-individual',
      linkedUserId: userId,
    });
    const sessionToken = registered.token;
    const makeReq = () =>
      new NextRequest('http://localhost:3000/api/guto/first-contact', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          cookie: `${SESSION_COOKIE_NAME}=${sessionToken}`,
        },
        body: JSON.stringify({
          userId,
          calibration: calibrated.activation.calibration,
          objective: 'recomposicao',
          userName: 'Ana Piloto',
          language: 'pt-BR',
        }),
      });

    const res1 = await firstContactPost(makeReq());
    assert.equal(res1.status, 200);
    const body1 = (await res1.json()) as {
      ok: boolean;
      persisted: boolean;
      pactoPersisted: boolean;
      greetingAvailable: boolean;
      greeting: string;
      usedGemini: boolean;
      nextState: GutoState;
    };
    assert.equal(body1.ok, true);
    assert.equal(body1.persisted, true);
    assert.equal(body1.pactoPersisted, true);
    assert.equal(body1.greetingAvailable, false);
    assert.equal(body1.greeting, '', 'Must NEVER simulate a fake greeting when Gemini is unavailable');
    assert.equal(body1.usedGemini, false);
    assert.equal(body1.nextState.pacto.active, true);
    assert.equal(body1.nextState.activation.completed, true);
    assert.equal(body1.nextState.xpTotal, 100);
    assert.equal(body1.nextState.messages.length, 0, 'No fake greeting message persisted when AI is unavailable');
    assert.equal(
      Object.keys(body1.nextState.xpByDate).length,
      0,
      'Pacto 100 XP buffer must NOT inflate periodic Arena merit (xpByDate)',
    );

    // Verify persisted in repository on reload
    const reloaded = await serverFileGutoRepository.load(userId);
    assert.ok(reloaded);
    assert.equal(reloaded.pacto.active, true);
    assert.equal(reloaded.xpTotal, 100);

    // 2. Retry POST /api/guto/first-contact -> MUST NOT award another 100 XP!
    const res2 = await firstContactPost(makeReq());
    assert.equal(res2.status, 200);
    const body2 = (await res2.json()) as { ok: boolean; persisted: boolean; nextState: GutoState };
    assert.equal(body2.ok, true);
    assert.equal(body2.persisted, true);
    assert.equal(body2.nextState.xpTotal, 100, 'Retry must NEVER grant another 100 XP');

    // 3. Direct unit check of completeActivationPacto idempotency
    const retriedDirect = completeActivationPacto(body2.nextState, undefined, {
      omitFallbackMessage: true,
    });
    assert.equal(retriedDirect.xpTotal, 100);
  } finally {
    if (prevKey !== undefined) process.env.GEMINI_API_KEY = prevKey;
  }
});

test('Nina Audit 1: Mixed allergy + coffee question records ONLY egg (no caffeine invention), never leaks raw speech to calibration/Studio, and ordinary questions create ZERO restrictions', async () => {
  const prevKey = process.env.GEMINI_API_KEY;
  delete process.env.GEMINI_API_KEY;

  try {
    const email = `nina-a1-${Date.now()}@example.test`;
    const created = await createStudioStudent({
      organizationId: 'org-movimento-milano',
      coachId: 'coach-marco-rossi',
      name: 'Nina Auditoria',
      email,
      language: 'pt-BR',
      activeDate: '2026-04-06',
    });
    const userId = created.student.userId;
    const seeded = makeProfessionalEggDietState(userId);
    await serverFileGutoRepository.save(userId, seeded);

    // 1. Mixed message: real egg allergy + ordinary question about coffee at breakfast
    const mixedUtterance = 'Tenho alergia a ovo, inclusive a traços. Aliás, posso tomar café no café da manhã?';
    const mixedRes = await executeGutoCapabilityAsync(
      seeded,
      'record_operational_fact',
      {
        factType: 'FOOD_CONSTRAINT',
        canonicalKey: 'alergia_ovo',
        summary: 'Alergia a ovo, inclusive traços',
        scope: 'profile',
      },
      { userMessage: mixedUtterance, mode: 'chat' },
    );
    assert.equal(mixedRes.result.ok, true);
    const activeRestrictions = (mixedRes.nextState.foodRestrictions ?? []).filter(
      (r) => r.status !== 'retracted',
    );
    assert.equal(
      activeRestrictions.some((r) => /ovo|egg/i.test(r.normalizedTarget) && r.classification === 'allergy'),
      true,
      'Egg allergy must be recorded',
    );
    assert.equal(
      activeRestrictions.some((r) => /cafe|caff/i.test(r.normalizedTarget)),
      false,
      'Caffeine MUST NOT be invented from breakfast or coffee question',
    );
    assert.equal(
      mixedRes.nextState.dietPlan.safetyBlocked,
      true,
      'Conflicting egg diet must be suspended',
    );
    // Calibration dietaryRestrictions must store ONLY structured target, NEVER raw chat speech
    assert.equal(mixedRes.nextState.activation.calibration.dietaryRestrictions, 'ovo');
    assert.equal(
      mixedRes.nextState.activation.calibration.dietaryRestrictions.includes('Aliás'),
      false,
    );

    // Studio view for Coach (non-nutritionist) must NOT leak raw user speech or food chat
    await serverFileGutoRepository.save(userId, mixedRes.nextState);
    const coachView = await getCoachStudentView(userId);
    assert.ok(coachView);
    assert.equal(coachView.profile.calibration.dietaryRestrictions, '');
    assert.equal(JSON.stringify(coachView).includes('Aliás, posso tomar café'), false);

    // Studio view with includeNutritionSafety=true exposes ONLY structured target ('ovo'), never raw speech
    const nutriView = await getCoachStudentView(userId, { includeNutritionSafety: true });
    assert.ok(nutriView);
    assert.equal(nutriView.profile.calibration.dietaryRestrictions, 'ovo');
    assert.equal(nutriView.profile.calibration.dietaryRestrictions.includes('Aliás'), false);

    // 2. Pure informational question creates ZERO food restrictions
    const pureQuestion = 'Posso tomar café antes do treino ou no café da manhã?';
    const semQuestion = await interpretFoodDeclarationsSemantically(pureQuestion, {
      language: 'pt-BR',
      source: 'chat',
    });
    assert.equal(semQuestion.items.length, 0, 'Ordinary coffee question must yield 0 restrictions');

    const qToolRes = await executeGutoCapabilityAsync(
      seeded,
      'record_operational_fact',
      {
        factType: 'FOOD_EXCLUSION',
        summary: 'Café',
      },
      { userMessage: pureQuestion, mode: 'chat' },
    );
    assert.equal(qToolRes.result.ok, true);
    assert.equal(qToolRes.result.data?.ignoredAsNonRestriction, true);
    assert.equal((qToolRes.nextState.foodRestrictions ?? []).length, 0);

    // 3. guardGeminiFoodDeclarations respects informational_question polarity without fabricating caffeine
    const guarded = guardGeminiFoodDeclarations(
      'Posso tomar café no café da manhã?',
      [
        {
          rawSpan: 'posso tomar café',
          canonicalTarget: 'cafeina',
          allergenCategory: 'specific_food',
          polarity: 'informational_question',
          classification: 'preference',
          needsClarification: false,
        },
      ],
    );
    assert.equal(guarded.items.length, 0, 'informational_question must not be turned into a restriction');
  } finally {
    if (prevKey !== undefined) process.env.GEMINI_API_KEY = prevKey;
  }
});

test('Nina Audit 2: Confirmed weekly scheduledTime persists to WorkoutSession, empty non-rest day is rejected, and Thursday cancel preserves Saturday proactive actions', () => {
  const base = createInitialGutoState('2026-04-06'); // Monday
  const state: GutoState = {
    ...base,
    weeklyPlan: {
      ...base.weeklyPlan,
      prescribedBy: 'guto',
      modality: 'guto',
      lockedByProfessional: false,
      days: base.weeklyPlan.days.map((d) => {
        if (d.dayOfWeek === 3) {
          return {
            ...d,
            isRestDay: false,
            title: 'Treino B — Costas e Bíceps',
            focus: 'Costas e Bíceps',
            durationMin: 50,
            scheduledTime: '07:30',
            exercises: base.workout.exercises,
          };
        }
        if (d.dayOfWeek === 5) {
          return {
            ...d,
            isRestDay: true,
            title: 'Descanso',
            focus: 'Recuperação',
            durationMin: 0,
            exercises: [],
          };
        }
        return d;
      }),
    },
  };

  // 1. Proposing a non-rest workout day on Friday (empty rest day) WITHOUT sourceDayOfWeek MUST fail cleanly
  const emptyDayAttempt = executeGutoCapability(state, 'propose_weekly_plan_adjustment', {
    dayOfWeek: 5,
    label: 'Treino Sexta',
    isRestDay: false,
    timeWindow: '19:00',
  });
  assert.equal(emptyDayAttempt.result.ok, false);
  assert.equal(emptyDayAttempt.result.data?.requiresSourceDayOfWeek, true);

  // 2. Moving Wednesday (3) -> Friday (5) at 19:00 propagates scheduledTime='19:00' to WeeklyPlanDay AND WorkoutSession
  const moveRes = executeGutoCapability(state, 'propose_weekly_plan_adjustment', {
    dayOfWeek: 5,
    sourceDayOfWeek: 3,
    label: 'Treino B — Costas e Bíceps',
    isRestDay: false,
    timeWindow: '19:00',
    reason: 'Mover para sexta às 19h',
  });
  assert.equal(moveRes.result.ok, true);
  const committed = commitProposal(moveRes.nextState, moveRes.result.proposalCreated!.id);
  assert.equal(committed.ok, true);

  const fridayPlan = committed.nextState.weeklyPlan.days.find((d) => d.dayOfWeek === 5);
  assert.equal(fridayPlan?.isRestDay, false);
  assert.equal(fridayPlan?.scheduledTime, '19:00');
  assert.ok((fridayPlan?.exercises.length ?? 0) > 0);

  const fridaySession = advanceStateToDate(committed.nextState, '2026-04-10').workout; // Friday
  assert.equal(fridaySession.scheduledTime, '19:00', 'WorkoutSession must honor confirmed 19:00, NOT 07:30');
  assert.ok(fridaySession.exercises.length > 0);

  // 3. Schedule TWO distinct commitments (Thursday + Saturday) and cancel ONLY Thursday -> Saturday proactive actions remain planned!
  const propThu = executeGutoCapability(committed.nextState, 'propose_commitment_change', {
    mode: 'schedule',
    title: 'Reunião importante',
    date: '2026-04-09',
    startTime: '14:00',
    endTime: '16:00',
    category: 'trabalho',
  });
  const afterThuCmt = commitProposal(propThu.nextState, propThu.result.proposalCreated!.id);
  assert.equal(afterThuCmt.ok, true);

  const propSat = executeGutoCapability(afterThuCmt.nextState, 'propose_commitment_change', {
    mode: 'schedule',
    title: 'Compromisso importante de sábado',
    date: '2026-04-11',
    startTime: '10:00',
    endTime: '12:00',
    category: 'pessoal',
  });
  const afterSatCmt = commitProposal(propSat.nextState, propSat.result.proposalCreated!.id);
  assert.equal(afterSatCmt.ok, true);

  const thuCmt = afterSatCmt.nextState.commitments.find((c) => c.date === '2026-04-09');
  const satCmt = afterSatCmt.nextState.commitments.find((c) => c.date === '2026-04-11');
  assert.ok(thuCmt && satCmt);

  const cancelThu = executeGutoCapability(afterSatCmt.nextState, 'cancel_or_reschedule_commitment', {
    commitmentIdOrTitle: thuCmt.id,
    action: 'cancel',
    reason: 'Reunião de quinta cancelada',
  });
  assert.equal(cancelThu.result.ok, true);

  // FLOORPLAN-CARDS: a invalidação das ações de quinta só ocorre quando o
  // card de cancelamento é confirmado; sábado permanece planejado.
  const cancelThuCommit = commitProposal(cancelThu.nextState, cancelThu.result.data?.proposalId as string);
  assert.equal(cancelThuCommit.ok, true, cancelThuCommit.message);
  const thuActionsAfter = (cancelThuCommit.nextState.proactivePlannedActions ?? []).filter(
    (a) => a.commitmentId === thuCmt.id,
  );
  const satActionsAfter = (cancelThuCommit.nextState.proactivePlannedActions ?? []).filter(
    (a) => a.commitmentId === satCmt.id,
  );
  assert.ok(thuActionsAfter.length > 0);
  assert.equal(
    thuActionsAfter.every((a) => a.status === 'invalidated'),
    true,
    'Thursday proactive actions must be invalidated',
  );
  assert.ok(satActionsAfter.length > 0);
  assert.equal(
    satActionsAfter.every((a) => a.status === 'planned'),
    true,
    'Saturday proactive actions MUST remain planned after cancelling Thursday',
  );
});

test('Nina Audit 3: Refuses adapting empty/rest session into 18-min workout, and applies real catalog exercise swap preserving catalogId & Coach weeklyPlan', async () => {
  const base = createInitialGutoState('2026-04-06');
  const restState: GutoState = {
    ...base,
    workout: {
      ...base.workout,
      status: 'descanso',
      durationMin: 0,
      baseDurationMin: 0,
      exercises: [],
    },
  };

  // 1. Attempting to adapt rest/empty session to 18 minutes MUST fail honestly
  const badAdapt = executeGutoCapability(restState, 'adapt_today_workout', {
    availableMinutes: 18,
    reason: 'Só tenho 18 min',
  });
  assert.equal(badAdapt.result.ok, false);
  assert.equal(badAdapt.result.data?.appliedToState, false);
  assert.equal(badAdapt.nextState.workout.durationMin, 0);
  assert.equal(badAdapt.nextState.workout.status, 'descanso');

  // 2. Real exercise swap on an executable session using an official 89-exercise catalog item
  const originalWeeklyFirstExercise = base.weeklyPlan.days
    .find((d) => !d.isRestDay)
    ?.exercises[0]?.name;
  const originalSessionFirstName = base.workout.exercises[0]?.name;
  assert.ok(originalSessionFirstName);

  const swapRes = executeGutoCapability(base, 'adapt_today_workout', {
    replaceExerciseName: originalSessionFirstName,
    replacementKbIdOrName: 'Supino Reto com Halteres',
    reason: 'Banco de supino ocupado',
  });
  assert.equal(swapRes.result.ok, true);
  // FLOORPLAN-CARDS: a troca nasce como card — nada aplicado antes de confirmar.
  assert.equal(swapRes.result.data?.appliedToState, false);
  assert.equal(swapRes.result.data?.requiresUserConfirmation, true);
  assert.equal(swapRes.result.data?.preservesOriginalWeeklyPlan, true);
  assert.ok(swapRes.result.data?.activeReplacementCatalogId, 'Swapped exercise must carry official catalogId for MP4 video');
  const swapCommit = commitProposal(swapRes.nextState, swapRes.result.data?.proposalId as string);
  assert.equal(swapCommit.ok, true, swapCommit.message);

  // MIGRACAO OpenGym Coach (2026-12-18): a sessao seed tem series
  // registradas no primeiro exercicio. Pela semantica ORIGINAL do
  // OpenGym, a troca confirmada no card INSERE o substituto ao lado —
  // o original e as series registradas dele permanecem; o substituto
  // entra com catalogId oficial e series abertas. O contrato deste
  // teste (troca real de catalogo preservando catalogId e o plano
  // semanal do Coach) segue provado sobre o exercicio inserido.
  const updatedFirst = swapCommit.nextState.workout.exercises[0];
  assert.equal(updatedFirst.name, originalSessionFirstName);
  const insertedReplacement = swapCommit.nextState.workout.exercises.find((e) =>
    /halter/i.test(e.name),
  );
  assert.ok(insertedReplacement, 'substituto com halteres nao foi inserido na sessao');
  assert.ok(insertedReplacement.catalogId);

  // Original Coach weeklyPlan must remain completely untouched
  assert.equal(
    swapCommit.nextState.weeklyPlan.days.find((d) => !d.isRestDay)?.exercises[0]?.name,
    originalWeeklyFirstExercise,
  );

  // Persist & reload from repository to confirm swap survives reload
  const testUserId = `nina-swap-${Date.now()}`;
  await serverFileGutoRepository.save(testUserId, swapCommit.nextState);
  const reloaded = await serverFileGutoRepository.load(testUserId);
  assert.ok(reloaded);
  const reloadedReplacement = reloaded.workout.exercises.find((e) => /halter/i.test(e.name));
  assert.equal(reloadedReplacement?.name, insertedReplacement.name);
  assert.equal(reloadedReplacement?.catalogId, insertedReplacement.catalogId);
  assert.equal(reloaded.workout.exercises[0]?.name, originalSessionFirstName);
});

test('Nina Audit 1b: Mixed allergy + personal topic creates ZERO non-food pending items, keeps undefined food private from Studio while holding protection, and heals legacy affected records without erasing valid allergies', async () => {
  const prevKey = process.env.GEMINI_API_KEY;
  delete process.env.GEMINI_API_KEY;

  try {
    const email = `nina-a1b-${Date.now()}@example.test`;
    const created = await createStudioStudent({
      organizationId: 'org-movimento-milano',
      coachId: 'coach-marco-rossi',
      name: 'Nina Privacidade',
      email,
      language: 'pt-BR',
      activeDate: '2026-04-06',
    });
    const userId = created.student.userId;
    const seeded = makeProfessionalEggDietState(userId);
    await serverFileGutoRepository.save(userId, seeded);

    // 1. Mixed message: real egg allergy + fictional personal disclosure
    const personalTopic = 'Hoje briguei feio com meu chefe no escritório e estou pensando em pedir demissão.';
    const mixedPersonalMsg = `Tenho alergia a ovo, inclusive a traços. ${personalTopic}`;
    const res = await executeGutoCapabilityAsync(
      seeded,
      'record_operational_fact',
      {
        factType: 'FOOD_CONSTRAINT',
        canonicalKey: 'alergia_ovo',
        summary: 'Alergia a ovo, inclusive traços',
        scope: 'profile',
      },
      { userMessage: mixedPersonalMsg, mode: 'chat' },
    );
    assert.equal(res.result.ok, true);
    const active = (res.nextState.foodRestrictions ?? []).filter((r) => r.status !== 'retracted');
    assert.equal(active.length, 1, 'Only egg allergy must exist; personal topic must NOT become pending');
    assert.equal(active[0]?.normalizedTarget, 'ovo');
    assert.equal(active[0]?.status, 'confirmed');
    assert.equal(active[0]?.classification, 'allergy');
    assert.equal(res.nextState.activation.calibration.dietaryRestrictions, 'ovo');

    // Studio Nutritionist sees ONLY 'ovo' — NEVER personal text
    await serverFileGutoRepository.save(userId, res.nextState);
    const nutriView = await getCoachStudentView(userId, { includeNutritionSafety: true });
    assert.ok(nutriView);
    assert.equal(nutriView.profile.calibration.dietaryRestrictions, 'ovo');
    assert.deepEqual(nutriView.profile.confirmedFoodRestrictions, ['ovo']);
    assert.equal(nutriView.profile.hasPendingFoodSafetyClarification, false);
    assert.equal(JSON.stringify(nutriView).includes('chefe'), false);
    assert.equal(JSON.stringify(nutriView).includes('demissão'), false);

    // Republishing a SAFE egg-free breakfast MUST succeed (not blocked by bogus non-food pending items!)
    const safeEggFreeSlots: PrescribedMealSlot[] = [
      {
        category: 'cafe',
        label: 'Café da Manhã Seguro',
        targetTime: '07:30',
        items: [
          {
            id: 'oats-safe-1',
            foodKey: 'aveia_flocos',
            name: 'Aveia em flocos',
            grams: 50,
            calories: 195,
            proteinGrams: 7,
            carbsGrams: 33,
            fatGrams: 4,
          },
          {
            id: 'banana-safe-1',
            foodKey: 'banana_prata',
            name: 'Banana prata',
            grams: 100,
            calories: 89,
            proteinGrams: 1,
            carbsGrams: 23,
            fatGrams: 0,
          },
        ],
      },
    ];
    const republishSafe = await updateStudentOfficialDietByProfessional({
      userId,
      authorId: 'nutri-enabled-1',
      authorName: 'Dra. Elena Nutri',
      sourceLabel: 'Café da Manhã Sem Ovo',
      slots: safeEggFreeSlots,
      actor: {
        role: 'nutritionist',
        actorId: 'nutri-enabled-1',
        actorName: 'Dra. Elena Nutri',
        canPrescribeDiet: true,
      },
    });
    assert.equal(republishSafe.ok, true, 'Safe egg-free diet republication must succeed');

    // 2. Genuine undefined food ('plango') stays PRIVATE from Studio while keeping safety protection active
    const pendingRes = await executeGutoCapabilityAsync(
      seeded,
      'record_operational_fact',
      {
        factType: 'FOOD_CONSTRAINT',
        canonicalKey: 'plango',
        summary: 'plango',
      },
      { userMessage: 'plango', mode: 'chat' },
    );
    assert.equal(pendingRes.nextState.activation.calibration.dietaryRestrictions, '', 'Pending undefined food must NOT enter calibration.dietaryRestrictions');
    await serverFileGutoRepository.save(userId, pendingRes.nextState);
    const nutriPendingView = await getCoachStudentView(userId, { includeNutritionSafety: true });
    assert.ok(nutriPendingView);
    assert.equal(nutriPendingView.profile.calibration.dietaryRestrictions, '');
    assert.equal(nutriPendingView.profile.hasPendingFoodSafetyClarification, true);
    assert.equal(JSON.stringify(nutriPendingView).includes('plango'), false, 'Pending undefined food text must stay private from Studio');

    const blockedPublish = await updateStudentOfficialDietByProfessional({
      userId,
      authorId: 'nutri-enabled-1',
      authorName: 'Dra. Elena Nutri',
      sourceLabel: 'Tentativa durante pendência',
      slots: safeEggFreeSlots,
      actor: {
        role: 'nutritionist',
        actorId: 'nutri-enabled-1',
        actorName: 'Dra. Elena Nutri',
        canPrescribeDiet: true,
      },
    });
    assert.equal(blockedPublish.ok, false);
    assert.equal(blockedPublish.status, 422);
    assert.equal(blockedPublish.error.includes('plango'), false, 'Studio 422 error must NOT leak private pending text');

    // 3. Legacy affected record remediation: heals non-food pending item on load WITHOUT erasing valid egg allergy
    const legacyCorrupted: GutoState = {
      ...seeded,
      foodRestrictions: [
        {
          id: 'fr-ovo-valid',
          rawText: 'Alergia a ovo',
          normalizedTarget: 'ovo',
          allergenCategory: 'egg',
          classification: 'allergy',
          status: 'confirmed',
          protectiveSafetyHold: true,
          source: 'chat',
          recordedAt: '2026-04-06T10:00:00.000Z',
        },
        {
          id: 'fr-personal-corrupt',
          rawText: 'Hoje briguei feio com meu chefe no escritório',
          normalizedTarget: 'hoje briguei feio com meu chefe no escritorio',
          allergenCategory: 'unknown',
          classification: 'unknown',
          status: 'pending_clarification',
          source: 'chat',
          recordedAt: '2026-04-06T10:00:00.000Z',
        },
      ],
    };
    const healed = validateGutoStateSnapshot(legacyCorrupted);
    assert.ok(healed);
    const healedOvo = (healed.foodRestrictions ?? []).find((r) => r.id === 'fr-ovo-valid');
    const healedPersonal = (healed.foodRestrictions ?? []).find((r) => r.id === 'fr-personal-corrupt');
    assert.equal(healedOvo?.status, 'confirmed', 'Valid egg allergy MUST be preserved');
    assert.equal(healedOvo?.classification, 'allergy');
    assert.equal(healedPersonal?.status, 'retracted', 'Legacy non-food personal pending item must be cleanly retracted');
  } finally {
    if (prevKey !== undefined) process.env.GEMINI_API_KEY = prevKey;
  }
});

test('Nina Audit 1c: Trace qualifiers ("inclusive a traços") qualify linked egg allergy on origin & legacy records without creating a second pending food, while standalone unlinked trace keeps protective clarification', async () => {
  const prevKey = process.env.GEMINI_API_KEY;
  delete process.env.GEMINI_API_KEY;

  try {
    const email = `nina-a1c-${Date.now()}@example.test`;
    const created = await createStudioStudent({
      organizationId: 'org-movimento-milano',
      coachId: 'coach-marco-rossi',
      name: 'Nina Tracos',
      email,
      language: 'pt-BR',
      activeDate: '2026-04-06',
    });
    const userId = created.student.userId;
    const seeded = makeProfessionalEggDietState(userId);
    await serverFileGutoRepository.save(userId, seeded);

    // 1. Origin — follow-up sentence: "Tenho alergia a ovo. Inclusive a traços."
    const followUpRes = await executeGutoCapabilityAsync(
      seeded,
      'record_operational_fact',
      {
        factType: 'FOOD_CONSTRAINT',
        canonicalKey: 'alergia_ovo',
        summary: 'Alergia a ovo. Inclusive a traços.',
        scope: 'profile',
      },
      { userMessage: 'Tenho alergia a ovo. Inclusive a traços.', mode: 'chat' },
    );
    assert.equal(followUpRes.result.ok, true);
    const activeAfterFollowUp = (followUpRes.nextState.foodRestrictions ?? []).filter(
      (r) => r.status !== 'retracted',
    );
    assert.equal(activeAfterFollowUp.length, 1, 'Trace follow-up must qualify egg, not create a 2nd item');
    assert.equal(activeAfterFollowUp[0]?.normalizedTarget, 'ovo');
    assert.equal(activeAfterFollowUp[0]?.status, 'confirmed');
    assert.equal(activeAfterFollowUp[0]?.protectiveSafetyHold, true);
    assert.match(activeAfterFollowUp[0]?.reportedSymptomNote ?? '', /tra[cç]os/i);

    // 2. Origin — Gemini emitting duplicate trace declaration alongside egg
    const guardedDup = guardGeminiFoodDeclarations(
      'Tenho alergia a ovo, inclusive a traços.',
      [
        {
          rawSpan: 'alergia a ovo',
          canonicalTarget: 'ovo',
          allergenCategory: 'egg',
          polarity: 'restrict',
          classification: 'allergy',
          needsClarification: false,
        },
        {
          rawSpan: 'inclusive a traços',
          canonicalTarget: 'inclusive a tracos',
          allergenCategory: 'unknown',
          polarity: 'ambiguous',
          classification: 'allergy',
          needsClarification: true,
        },
      ],
      'chat',
    );
    assert.equal(guardedDup.items.length, 1, 'Duplicate trace declaration must consolidate onto egg');
    assert.equal(guardedDup.items[0]?.normalizedTarget, 'ovo');
    assert.equal(guardedDup.items[0]?.status, 'confirmed');
    assert.equal(guardedDup.items[0]?.protectiveSafetyHold, true);
    assert.match(guardedDup.items[0]?.reportedSymptomNote ?? '', /tra[cç]os/i);

    // 3. Legacy Nina record: confirmed egg allergy + legacy pending_clarification "inclusive a traços"
    const legacyTraceRecord: GutoState = {
      ...seeded,
      foodRestrictions: [
        {
          id: 'fr-ovo-1',
          rawText: 'Alergia a ovo',
          normalizedTarget: 'ovo',
          allergenCategory: 'egg',
          classification: 'allergy',
          status: 'confirmed',
          protectiveSafetyHold: true,
          source: 'chat',
          recordedAt: '2026-04-06T10:00:00.000Z',
        },
        {
          id: 'fr-inclusive_a_tracos-2',
          rawText: 'inclusive a traços',
          normalizedTarget: 'inclusive a tracos',
          allergenCategory: 'unknown',
          classification: 'allergy',
          status: 'pending_clarification',
          protectiveSafetyHold: true,
          source: 'chat',
          recordedAt: '2026-04-06T10:00:00.000Z',
        },
      ],
    };
    const healed = validateGutoStateSnapshot(legacyTraceRecord);
    assert.ok(healed);
    const healedEgg = (healed.foodRestrictions ?? []).find((r) => r.id === 'fr-ovo-1');
    const healedTraceDup = (healed.foodRestrictions ?? []).find((r) => r.id === 'fr-inclusive_a_tracos-2');
    assert.equal(healedEgg?.status, 'confirmed');
    assert.equal(healedEgg?.protectiveSafetyHold, true);
    assert.match(healedEgg?.reportedSymptomNote ?? '', /tra[cç]os/i, 'Trace protection note preserved on egg');
    assert.equal(healedTraceDup?.status, 'retracted', 'Duplicate pending trace item consolidated cleanly');
    const safetyAfterHeal = evaluateDietPlanSafetyStatus(healed);
    assert.equal(safetyAfterHeal.pendingClarifications.length, 0, 'Diet must no longer ask to clarify "inclusive a traços"');
    assert.equal(safetyAfterHeal.suspended, true, 'Egg diet remains suspended by egg allergy');

    await serverFileGutoRepository.save(userId, healed);
    const nutriView = await getCoachStudentView(userId, { includeNutritionSafety: true });
    assert.ok(nutriView);
    assert.equal(nutriView.profile.calibration.dietaryRestrictions, 'ovo');
    assert.deepEqual(nutriView.profile.confirmedFoodRestrictions, ['ovo']);
    assert.equal(nutriView.profile.hasPendingFoodSafetyClarification, false);

    // 4. Standalone unlinked trace statement (unclear which food) MUST keep protective pending clarification
    const standalone = await interpretFoodDeclarationsSemantically('inclusive a traços', {
      language: 'pt-BR',
      source: 'chat',
    });
    assert.equal(standalone.items.length, 1);
    assert.equal(standalone.items[0]?.status, 'pending_clarification');
    assert.equal(standalone.items[0]?.protectiveSafetyHold, true);
    assert.match(standalone.items[0]?.contradictionNote ?? '', /a qual alimento/i);

    // 5. Two confirmed allergens (ovo + milk_protein) WITHOUT unequivocal link to "inclusive a traços":
    //    Inverting list order MUST produce identical safe behavior — neither allergen receives the note,
    //    both allergies remain confirmed, trace stays pending_clarification with protection asking which food,
    //    and private speech is NEVER sent to Studio.
    const eggItem = {
      id: 'fr-ovo-confirmed',
      rawText: 'Alergia a ovo',
      normalizedTarget: 'ovo',
      allergenCategory: 'egg' as const,
      classification: 'allergy' as const,
      status: 'confirmed' as const,
      protectiveSafetyHold: true,
      source: 'chat' as const,
      recordedAt: '2026-04-06T09:00:00.000Z',
    };
    const milkItem = {
      id: 'fr-milk-confirmed',
      rawText: 'Alergia à proteína do leite',
      normalizedTarget: 'milk_protein',
      allergenCategory: 'milk_protein' as const,
      classification: 'allergy' as const,
      status: 'confirmed' as const,
      protectiveSafetyHold: true,
      source: 'chat' as const,
      recordedAt: '2026-04-06T09:30:00.000Z',
    };
    const unlinkedTraceItem = {
      id: 'fr-tracos-unlinked',
      rawText: 'inclusive a traços',
      normalizedTarget: 'inclusive a tracos',
      allergenCategory: 'unknown' as const,
      classification: 'allergy' as const,
      status: 'pending_clarification' as const,
      protectiveSafetyHold: true,
      source: 'chat' as const,
      recordedAt: '2026-04-06T10:15:00.000Z',
    };

    for (const [label, orderedList] of [
      ['ovo_then_milk', [eggItem, milkItem, unlinkedTraceItem]],
      ['milk_then_ovo', [milkItem, eggItem, unlinkedTraceItem]],
    ] as const) {
      const sanitizedState = validateGutoStateSnapshot({
        ...seeded,
        foodRestrictions: orderedList.map((x) => ({ ...x })),
      });
      assert.ok(sanitizedState, `Sanitized state must be valid (${label})`);
      const eggAfter = (sanitizedState.foodRestrictions ?? []).find((r) => r.id === 'fr-ovo-confirmed');
      const milkAfter = (sanitizedState.foodRestrictions ?? []).find((r) => r.id === 'fr-milk-confirmed');
      const traceAfter = (sanitizedState.foodRestrictions ?? []).find((r) => r.id === 'fr-tracos-unlinked');

      assert.equal(eggAfter?.status, 'confirmed', `Egg allergy preserved (${label})`);
      assert.equal(milkAfter?.status, 'confirmed', `Milk protein allergy preserved (${label})`);
      assert.equal(eggAfter?.reportedSymptomNote, undefined, `Egg MUST NOT absorb unlinked trace note (${label})`);
      assert.equal(milkAfter?.reportedSymptomNote, undefined, `Milk protein MUST NOT absorb unlinked trace note (${label})`);
      assert.equal(traceAfter?.status, 'pending_clarification', `Unlinked trace MUST stay pending_clarification (${label})`);
      assert.equal(traceAfter?.protectiveSafetyHold, true, `Protection MUST remain active (${label})`);
      assert.match(
        traceAfter?.contradictionNote ?? '',
        /a qual alimento/i,
        `Must ask only which food it refers to (${label})`,
      );

      const safety = evaluateDietPlanSafetyStatus(sanitizedState);
      assert.equal(safety.suspended, true, `Diet remains protected (${label})`);
      assert.equal(safety.pendingClarifications.length, 1, `Pending clarification preserved (${label})`);

      await serverFileGutoRepository.save(userId, sanitizedState);
      const studioNutri = await getCoachStudentView(userId, { includeNutritionSafety: true });
      assert.ok(studioNutri);
      assert.equal(studioNutri.profile.hasPendingFoodSafetyClarification, true);
      assert.equal(
        JSON.stringify(studioNutri).includes('inclusive a traços'),
        false,
        `Private/pending speech must NOT leak to Studio (${label})`,
      );
    }

    // 6. Origin input with TWO allergens + unlinked follow-up "Inclusive a traços." in BOTH orders
    for (const msg of [
      'Tenho alergia a ovo e proteína do leite. Inclusive a traços.',
      'Tenho alergia a proteína do leite e ovo. Inclusive a traços.',
    ]) {
      const parsed = await interpretFoodDeclarationsSemantically(msg, {
        language: 'pt-BR',
        source: 'chat',
      });
      const confirmed = parsed.items.filter((i) => i.status === 'confirmed');
      const pending = parsed.items.filter((i) => i.status === 'pending_clarification');
      assert.equal(confirmed.length, 2, `Both allergens must be confirmed for "${msg}"`);
      assert.equal(
        confirmed.every((c) => !/tra[cç]os/i.test(c.reportedSymptomNote ?? '')),
        true,
        `Neither allergen may absorb ambiguous trace note on input for "${msg}"`,
      );
      assert.equal(pending.length, 1, `Ambiguous trace must remain pending on input for "${msg}"`);
      assert.equal(pending[0]?.protectiveSafetyHold, true);
      assert.match(pending[0]?.contradictionNote ?? '', /a qual alimento/i);
    }
  } finally {
    if (prevKey !== undefined) process.env.GEMINI_API_KEY = prevKey;
  }
});
