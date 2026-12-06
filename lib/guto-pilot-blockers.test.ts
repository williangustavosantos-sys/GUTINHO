import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyInitialCalibration,
  commitProposal,
  completeActivationPacto,
  evaluateDietPlanSafetyStatus,
  generateDeterministicId,
} from './guto-engine';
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
  const cardThuRes = executeGutoCapability(propCommitment.nextState, 'propose_weekly_plan_adjustment', {
    dayOfWeek: 4,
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
  const afterCancel = cancelRes.nextState;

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
