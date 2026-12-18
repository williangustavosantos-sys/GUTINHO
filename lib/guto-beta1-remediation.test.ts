import test from 'node:test';
import { isolateTestDataDir } from './guto-test-data-dir';
const TEST_DATA_DIR = isolateTestDataDir('guto-beta1-remediation-');
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  advanceStateToDate,
  applyInitialCalibration,
  authorizeMissionCompletion,
  calculateEvolutionStage,
  completeActivationPacto,
  evaluateDietPlanSafetyStatus,
  resolveOfficialDailyMission,
  updateCalibrationProfileAndReevaluate,
} from './guto-engine';
import { executeAuthoritativeDuoCommand } from './guto-commands';
import { executeGutoCapability } from './guto-capabilities';
import { createCleanOnboardingState, createInitialGutoState } from './guto-seed';
import { interpretFoodDeclarationsSemantically } from './guto-food-safety';
import {
  buildReadyContextDossier,
  collectAllConfirmedFoodExclusions,
  parseNaoComoRestrictions,
} from './guto-memory';
import {
  hasValidPhysicalExerciseMedia,
  isOfficialExercisePrescribable,
  ValidatedExerciseCatalog,
} from './guto-exercise-catalog';
import { KB_TO_CATALOG_ID } from './guto-plans';
import {
  APPROVED_AVATAR_STAGES,
  projectGutoAvatarPresentation,
} from './guto-avatar-presentation';
import {
  updateStudentOfficialDietByProfessional,
} from './guto-studio';
import { serverFileGutoRepository } from './guto-storage';
import { rankArenaRows } from './guto-time-and-bond';

test('2B Mission & XP Authority: blocks partial, third-party, ambiguous, future, and interrogative reports while preserving good-faith PT/IT/EN completion', () => {
  const clean = createCleanOnboardingState({
    userId: 'user-2b-check',
    language: 'pt-BR',
    dateIso: '2026-06-08',
  });
  const calibrated = applyInitialCalibration(
    {
      ...clean,
      safetyReadiness: { physical: 'confirmed', food: 'confirmed' },
    },
    {
      ...clean.activation.calibration,
      fitnessLevel: 'treinando',
      trainingLocation: 'Academia completa',
    },
    'hipertrofia',
  );
  const base = completeActivationPacto(calibrated);
  // Ensure today has a planned workout (Monday = 1)
  assert.notEqual(base.workout.status, 'descanso');
  const startXp = base.xpTotal; // 100 XP Pacto reserve

  const blockedCases: Array<{ label: string; userMessage: string; quote: string }> = [
    {
      label: 'PT partial warmup only',
      userMessage: 'Fiz só o aquecimento',
      quote: 'Fiz só o aquecimento',
    },
    {
      label: 'PT third-party brother finished',
      userMessage: 'Meu irmão terminou o treino',
      quote: 'Meu irmão terminou o treino',
    },
    {
      label: 'PT ambiguous gym presence',
      userMessage: 'Fui na academia hoje',
      quote: 'Fui na academia hoje',
    },
    {
      label: 'PT future intention',
      userMessage: 'Vou terminar o treino mais tarde',
      quote: 'Vou terminar o treino mais tarde',
    },
    {
      label: 'PT interrogative question',
      userMessage: 'Terminei o treino?',
      quote: 'Terminei o treino',
    },
    {
      label: 'PT trailing partial retraction',
      userMessage: 'Treinei hoje, mas parei na metade',
      quote: 'Treinei hoje',
    },
    {
      label: 'EN partial warmup',
      userMessage: 'I only did the warm-up today',
      quote: 'I only did the warm-up today',
    },
    {
      label: 'EN third-party subject',
      userMessage: 'My brother finished the workout',
      quote: 'My brother finished the workout',
    },
    {
      label: 'IT partial half',
      userMessage: 'Ho fatto metà allenamento oggi',
      quote: 'Ho fatto metà allenamento oggi',
    },
    {
      label: 'IT third-party subject',
      userMessage: "Mio fratello ha finito l'allenamento",
      quote: "Mio fratello ha finito l'allenamento",
    },
  ];

  for (const tc of blockedCases) {
    const auth = authorizeMissionCompletion({
      outcome: 'completed',
      authority: {
        kind: 'model_turn',
        mode: 'chat',
        turnUserMessage: tc.userMessage,
        userDeclarationQuote: tc.quote,
        declarationType: 'explicit_completion',
      },
    });
    assert.equal(auth.allowed, false, `Expected BLOCK for: ${tc.label}`);
    assert.equal(auth.requiresExplicitUserConfirmation, true, `Expected UI/clarification flag for: ${tc.label}`);

    const execWorkout = executeGutoCapability(
      base,
      'complete_today_workout',
      {
        outcome: 'completed',
        userDeclarationQuote: tc.quote,
        declarationType: 'explicit_completion',
      },
      { mode: 'chat', userMessage: tc.userMessage },
    );
    assert.equal(execWorkout.result.ok, false, `complete_today_workout must reject: ${tc.label}`);
    assert.equal(execWorkout.nextState.xpTotal, startXp, `XP must not change for: ${tc.label}`);
    assert.notEqual(execWorkout.nextState.workout.status, 'concluido');

    const execMission = executeGutoCapability(
      base,
      'complete_official_mission',
      {
        missionType: 'WORKOUT',
        outcome: 'completed',
        userDeclarationQuote: tc.quote,
        declarationType: 'explicit_completion',
      },
      { mode: 'chat', userMessage: tc.userMessage },
    );
    assert.equal(execMission.result.ok, false, `complete_official_mission must reject: ${tc.label}`);
    assert.equal(execMission.nextState.xpTotal, startXp);
  }

  // Good-faith explicit first-person reports (PT, EN, IT, comitative) MUST pass without photo/GPS/set logging
  const allowedCases = [
    'Terminei o treino de hoje',
    'Treino feito com meu irmão!',
    'Concluí o treino adaptado de 20 min',
    'Bati a meta de água hoje',
    'Finished my workout',
    "Ho finito l'allenamento",
  ];
  for (const msg of allowedCases) {
    const auth = authorizeMissionCompletion({
      outcome: 'completed',
      authority: {
        kind: 'model_turn',
        mode: 'chat',
        turnUserMessage: msg,
        userDeclarationQuote: msg,
        declarationType: 'explicit_completion',
      },
    });
    assert.equal(auth.allowed, true, `Expected ALLOW for good-faith report: "${msg}" (${auth.reason})`);
  }

  // Legitimate completion grants +30 XP strictly ONCE and keeps Mission, Avatar, Arena, and Percurso consistent
  const done1 = executeGutoCapability(
    base,
    'complete_today_workout',
    {
      outcome: 'completed',
      userDeclarationQuote: 'Terminei o treino de hoje',
      declarationType: 'explicit_completion',
    },
    { mode: 'chat', userMessage: 'Terminei o treino de hoje' },
  );
  assert.equal(done1.result.ok, true);
  assert.equal(done1.result.xpAwarded, 30);
  assert.equal(done1.nextState.xpTotal, startXp + 30);

  // Second completion attempt same day -> 0 extra XP
  const done2 = executeGutoCapability(
    done1.nextState,
    'complete_today_workout',
    {
      outcome: 'completed',
      userDeclarationQuote: 'Terminei o treino de hoje',
      declarationType: 'explicit_completion',
    },
    { mode: 'chat', userMessage: 'Terminei o treino de hoje' },
  );
  assert.equal(done2.result.xpAwarded, 0);
  assert.equal(done2.nextState.xpTotal, startXp + 30);

  // Cross-surface coherence: Mission, Avatar, Arena, Percurso
  const mission = resolveOfficialDailyMission(done2.nextState);
  assert.equal(mission.status, 'COMPLETED');
  assert.equal(done2.nextState.workout.status, 'concluido');
  assert.equal(done2.nextState.workoutHistory.some((h) => h.date === '2026-06-08' && h.status === 'concluido'), true);
  const stage = calculateEvolutionStage(done2.nextState.xpTotal);
  const avatarProj = projectGutoAvatarPresentation({
    stage: stage.id,
    xpTotal: done2.nextState.xpTotal,
  });
  assert.equal(avatarProj.stage, 'baby');
  assert.equal(avatarProj.condition, 'normal');
  const periodXp = done2.nextState.xpByDate['2026-06-08'] ?? 0;
  assert.equal(periodXp, 30); // Pacto 100 XP buffer excluded from weekly Arena merit
  const arena = rankArenaRows(
    [
      {
        userId: done2.nextState.access.userId,
        displayName: done2.nextState.duoName ?? 'GUTO & Parceiro',
        teamId: 'team-2b',
        teamName: 'Time 2B',
        totalXp: done2.nextState.xpTotal,
        periodXp,
        streak: 1,
        completedMissions: 1,
        firstMissionCompletedAt: mission.completedAt ?? null,
        lastMissionCompletedAt: mission.completedAt ?? null,
        bondState: done2.nextState.relationshipLifecycle?.state ?? 'ACTIVE',
      },
    ],
    'weekly',
  );
  assert.equal(arena[0].xp, 30);
});

test('2C Food Safety PT/IT/EN offline: shortness of breath after egg never classifies as preference; unified guard protects diet, substitution, chat, and studio', async () => {
  const cases = [
    {
      lang: 'pt-BR' as const,
      text: 'Fico com falta de ar depois de comer ovo',
    },
    {
      lang: 'en-US' as const,
      text: 'I get short of breath after eating eggs',
    },
    {
      lang: 'it-IT' as const,
      text: "Dopo aver mangiato uova mi manca l'aria e ho il fiato corto",
    },
  ];

  for (const c of cases) {
    const res = await interpretFoodDeclarationsSemantically(c.text, {
      language: c.lang,
      disableRemoteLlm: true,
    });
    assert.equal(res.mode, 'deterministic_fallback');
    const eggItem = res.items.find((i) => i.normalizedTarget === 'ovo');
    assert.ok(eggItem, `Egg must be captured for ${c.lang}: ${c.text}`);
    assert.equal(eggItem.classification, 'allergy', `Egg must NEVER be preference in ${c.lang}`);
    assert.equal(eggItem.protectiveSafetyHold, true);
    assert.equal(
      eggItem.clinicalUncertainty,
      'reported_severe_reaction_unconfirmed',
      `Must preserve clinical uncertainty without fabricating diagnosis in ${c.lang}`,
    );
  }

  // Normal consumption in EN/IT/PT never becomes an exclusion
  const normalEn = parseNaoComoRestrictions('I eat oats every morning for breakfast');
  assert.equal(normalEn.length, 0);
  const normalIt = parseNaoComoRestrictions('Mangio avena ogni mattina a colazione');
  assert.equal(normalIt.length, 0);

  // Unified safety decision across diet display, chat query, substitution, and professional Studio edit
  const base = createInitialGutoState('2026-06-10');
  // Seed a professional nutritionist diet containing eggs at breakfast
  const proDietState = {
    ...base,
    dietPlan: {
      ...base.dietPlan,
      prescribedBy: 'nutritionist' as const,
      modality: 'professional' as const,
      authorId: 'nutri-1',
      authorName: 'Dra. Clara',
      lockedByProfessional: true,
      sourceLabel: 'Plano Nutricional Dra. Clara',
      slots: [
        {
          category: 'cafe' as const,
          label: 'Café da manhã',
          targetTime: '08:00',
          items: [
            {
              id: 'slot-egg-1',
              foodKey: 'eggs',
              name: 'Ovos inteiros cozidos/mexidos',
              grams: 120,
              calories: 172,
              proteinGrams: 15,
              carbsGrams: 1,
              fatGrams: 11,
            },
          ],
        },
      ],
    },
  };

  // User reports shortness of breath after egg -> professional diet is suspended WITHOUT erasing authorship
  const withEggHold = updateCalibrationProfileAndReevaluate(
    proDietState,
    { dietaryRestrictions: 'I get short of breath after eating eggs', eatsEverything: false },
    'chat',
  );
  assert.equal(withEggHold.dietPlan.authorName, 'Dra. Clara');
  assert.equal(withEggHold.dietPlan.lockedByProfessional, true);
  assert.equal(withEggHold.dietPlan.safetyBlocked, true);
  assert.equal(withEggHold.dietPlan.needsProfessionalReview, true);

  // 1) DietView single source of truth: suspended
  const dietSafety = evaluateDietPlanSafetyStatus(withEggHold);
  assert.equal(dietSafety.suspended, true);
  assert.equal(dietSafety.requiresProfessionalReview, true);
  assert.ok(dietSafety.violations.some((v) => v.foodName.toLowerCase().includes('ovo')));

  // 2) Chat query hides suspended prescription from officialPlanSlots
  const chatDiet = executeGutoCapability(withEggHold, 'get_nutrition_plan', {});
  assert.equal(chatDiet.result.data?.usableAsRecommendation, false);
  assert.deepEqual(chatDiet.result.data?.officialPlanSlots, []);

  // 3) Substitution blocks both egg as substitute AND substitution over suspended professional prescription
  const subEgg = executeGutoCapability(withEggHold, 'calculate_food_substitution', {
    originalFood: 'Ovos inteiros cozidos/mexidos',
    substituteFood: 'ovo',
  });
  assert.equal(subEgg.result.ok, false);
  const subOverSuspendedPro = executeGutoCapability(withEggHold, 'calculate_food_substitution', {
    originalFood: 'Ovos inteiros cozidos/mexidos',
    substituteFood: 'frango',
  });
  assert.equal(subOverSuspendedPro.result.ok, false);
  assert.equal(subOverSuspendedPro.result.data?.requiresProfessionalReview, true);

  // 4) Non-professional GUTO diet suspended: differentiates safe verifiable alternative from suspended prescription
  const gutoSuspended = {
    ...withEggHold,
    dietPlan: {
      ...withEggHold.dietPlan,
      prescribedBy: 'guto' as const,
      modality: 'guto' as const,
      lockedByProfessional: false,
      safetyBlocked: true,
    },
  };
  const safeAlt = executeGutoCapability(gutoSuspended, 'calculate_food_substitution', {
    originalFood: 'ovos',
    substituteFood: 'tofu',
    offPlanGrams: 120,
  });
  assert.equal(safeAlt.result.ok, true);
  assert.equal(safeAlt.result.data?.recommendationMode, 'safe_verifiable_alternative_only');
  assert.equal(safeAlt.result.data?.verifiedSafeAgainstRestrictions, true);
  assert.equal(safeAlt.result.data?.usableAsActivePrescriptionRecommendation, false);

  // 5) Professional Studio diet publish MUST reject a diet containing egg under the same restriction
  const studioUserId = `user-2c-studio-${Date.now()}`;
  const studioSeed = {
    ...withEggHold,
    access: { ...withEggHold.access, userId: studioUserId },
  };
  await serverFileGutoRepository.save(studioUserId, studioSeed);
  const studioReject = await updateStudentOfficialDietByProfessional({
    userId: studioUserId,
    authorId: 'nutri-1',
    authorName: 'Dra. Clara',
    sourceLabel: 'Plano Revisado com Ovo',
    slots: proDietState.dietPlan.slots,
    actor: {
      role: 'nutritionist',
      actorId: 'nutri-1',
      actorName: 'Dra. Clara',
      canPrescribeDiet: true,
    },
  });
  assert.equal(studioReject.ok, false);
  assert.equal(studioReject.status, 422);

  // 6) Retraction without explicit confirmation is blocked and keeps egg protected
  const retractBlocked = executeGutoCapability(withEggHold, 'resolve_food_restriction', {
    rawOrId: 'ovo',
    resolution: 'remove',
  });
  assert.equal(retractBlocked.result.ok, false);
  assert.ok(collectAllConfirmedFoodExclusions(retractBlocked.nextState).includes('ovo'));
});

test('2D Official Resources: 126 physical MP4 videos reconciled 1-for-1 + Guto Studio Canvas 2D 4 approved stages without renderer XP or irreversible death', () => {
  // 1) All 126 catalog exercises (89 originais + 37 das fontes novas da
  // unificação, 2026-12-18) have valid physical MP4 files and are prescribable
  assert.equal(ValidatedExerciseCatalog.length, 126);
  for (const ex of ValidatedExerciseCatalog) {
    assert.equal(
      hasValidPhysicalExerciseMedia(ex.videoUrl),
      true,
      `Missing physical MP4 for ${ex.id} at ${ex.videoUrl}`,
    );
    assert.equal(
      isOfficialExercisePrescribable(ex),
      true,
      `Exercise ${ex.id} must be prescribable with physical MP4`,
    );
  }
  const serrote = ValidatedExerciseCatalog.find((e) => e.id === 'serrote');
  assert.equal(serrote?.videoUrl, '/exercise/visuals/costas/serrote.mp4');

  // Every KB_TO_CATALOG_ID entry maps to a valid official catalog ID with physical MP4
  for (const [kbId, catalogId] of Object.entries(KB_TO_CATALOG_ID)) {
    const entry = ValidatedExerciseCatalog.find((e) => e.id === catalogId);
    assert.ok(entry, `KB_TO_CATALOG_ID[${kbId}] -> ${catalogId} must exist in catalog`);
    assert.equal(hasValidPhysicalExerciseMedia(entry.videoUrl), true);
  }

  // 2) Avatar manifest & Guto Studio Canvas 2D engine
  const manifestPath = path.join(process.cwd(), 'public/assets/avatar/mascot-manifest.json');
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as {
    ready: boolean;
    source: string;
    irreversibleDeathEnabled: boolean;
    rendererGeneratesXp: boolean;
    stages: Record<string, string>;
  };
  assert.equal(manifest.ready, true);
  assert.equal(manifest.source, 'guto_studio_canvas_2d');
  assert.equal(manifest.irreversibleDeathEnabled, false);
  assert.equal(manifest.rendererGeneratesXp, false);
  for (const stage of APPROVED_AVATAR_STAGES) {
    assert.ok(manifest.stages[stage], `Manifest must declare approved stage ${stage}`);
  }

  const canvasEnginePath = path.join(process.cwd(), 'lib/guto-studio-canvas.js');
  const canvasSource = fs.readFileSync(canvasEnginePath, 'utf8');
  const embeddedAssets = canvasSource.match(/data:image\//g) ?? [];
  assert.equal(embeddedAssets.length, 16, 'Official guto-studio-canvas.js must contain 16 embedded data:image assets');

  // Projection never activates irreversible death even at 0 XP and never generates XP
  const zeroXpProj = projectGutoAvatarPresentation({ xpTotal: 0, xpProtected: false });
  assert.equal(zeroXpProj.stage, 'baby');
  assert.equal(zeroXpProj.condition, 'weak');
  assert.equal(zeroXpProj.irreversibleDeathEnabled, false);
  assert.equal(zeroXpProj.rendererGeneratesXp, false);

  const supremeProj = projectGutoAvatarPresentation({ xpTotal: 4500 });
  assert.equal(supremeProj.stage, 'supreme');
  assert.equal(supremeProj.condition, 'normal');
});

test('2C-Followup Calibration Flow (Gemini disabled): original EN/IT reports & unseen PT/IT/EN paraphrases preserve severe protection across DB save/reload, non-erasure, and next-session cross-surface enforcement', async () => {
  const prevGeminiKey = process.env.GEMINI_API_KEY;
  const prevGoogleKey = process.env.GOOGLE_API_KEY;
  process.env.GEMINI_API_KEY = '';
  process.env.GOOGLE_API_KEY = '';

  const makeProEggDietSeed = (userId: string, language: 'pt-BR' | 'en-US' | 'it-IT') => {
    const base = createInitialGutoState('2026-06-10');
    return {
      ...base,
      settings: { ...base.settings, language },
      access: { ...base.access, userId },
      foodRestrictions: [],
      dietPlan: {
        ...base.dietPlan,
        prescribedBy: 'nutritionist' as const,
        modality: 'professional' as const,
        authorId: 'nutri-clara',
        authorName: 'Dra. Clara',
        lockedByProfessional: true,
        sourceLabel: 'Plano Nutricional Dra. Clara',
        safetyBlocked: false,
        safetyConflictReason: undefined,
        needsProfessionalReview: false,
        slots: [
          {
            category: 'cafe' as const,
            label: 'Café da manhã',
            targetTime: '08:00',
            items: [
              {
                id: 'slot-egg-1',
                foodKey: 'eggs',
                name: 'Ovos inteiros cozidos/mexidos',
                grams: 120,
                calories: 172,
                proteinGrams: 15,
                carbsGrams: 1,
                fatGrams: 11,
              },
            ],
          },
        ],
      },
    };
  };

  try {
    // 1) Original EN & IT reports + unseen PT/IT/EN severe paraphrases via real update_calibration command + DB save/reload
    const severeCases: Array<{
      label: string;
      language: 'pt-BR' | 'en-US' | 'it-IT';
      text: string;
      expectedTarget: string;
    }> = [
      {
        label: 'EN original (curly apostrophe)',
        language: 'en-US',
        text: 'I couldn’t breathe after eating eggs.',
        expectedTarget: 'ovo',
      },
      {
        label: 'IT original (imperfect tense)',
        language: 'it-IT',
        text: 'Dopo aver mangiato uova non riuscivo a respirare.',
        expectedTarget: 'ovo',
      },
      {
        label: 'PT unseen past-tense breathing paraphrase',
        language: 'pt-BR',
        text: 'Fiquei sem conseguir respirar depois de comer ovo.',
        expectedTarget: 'ovo',
      },
      {
        label: 'PT unseen throat tightness paraphrase',
        language: 'pt-BR',
        text: 'Quando comi camarão minha garganta apertou toda.',
        expectedTarget: 'camarao',
      },
      {
        label: 'EN unseen throat tightness paraphrase',
        language: 'en-US',
        text: 'My throat felt tight when I ate shrimp.',
        expectedTarget: 'camarao',
      },
      {
        label: 'EN unseen lip swelling paraphrase',
        language: 'en-US',
        text: 'My lips swelled up after having peanuts.',
        expectedTarget: 'amendoim',
      },
      {
        label: 'IT unseen throat closure paraphrase',
        language: 'it-IT',
        text: 'Mi si è chiusa la gola dopo aver mangiato arachidi.',
        expectedTarget: 'amendoim',
      },
      {
        label: 'IT unseen breathing struggle paraphrase',
        language: 'it-IT',
        text: 'Facevo fatica a respirare dopo le uova.',
        expectedTarget: 'ovo',
      },
    ];

    const runStamp = Date.now();
    for (let i = 0; i < severeCases.length; i += 1) {
      const sc = severeCases[i];
      const uid = `user-food-severe-${runStamp}-${i}`;
      const seed = makeProEggDietSeed(uid, sc.language);
      const savedSeed = await serverFileGutoRepository.save(uid, seed);

      const cmdRes = await executeAuthoritativeDuoCommand({
        userId: uid,
        expectedRevision: savedSeed.revision,
        idempotencyKey: `cal-severe-${runStamp}-${i}`,
        command: {
          type: 'update_calibration',
          naoComoText: sc.text,
          eatsEverything: false,
        },
      });
      assert.equal(cmdRes.ok, true, `update_calibration must succeed for ${sc.label}`);

      // Reload fresh from repository (PostgreSQL when DATABASE_URL is set, SQLite WAL otherwise)
      const reloaded = await serverFileGutoRepository.load(uid);
      assert.ok(reloaded, `State must reload from DB for ${sc.label}`);
      const item = (reloaded.foodRestrictions ?? []).find(
        (r) => r.normalizedTarget === sc.expectedTarget,
      );
      assert.ok(item, `Restriction "${sc.expectedTarget}" must persist after reload for ${sc.label}`);
      assert.equal(
        item.classification,
        'allergy',
        `Must NEVER save as preference for ${sc.label}; got ${item.classification}`,
      );
      assert.equal(item.protectiveSafetyHold, true, `protectiveSafetyHold must persist for ${sc.label}`);
      assert.equal(
        item.clinicalUncertainty,
        'reported_severe_reaction_unconfirmed',
        `Clinical uncertainty must be preserved without inventing diagnosis for ${sc.label}`,
      );
      assert.ok(
        item.reportedSymptomNote && item.reportedSymptomNote.length > 0,
        `Original symptom report must be preserved for ${sc.label}`,
      );
    }

    // 1b) Unseen uncertain adverse narrative that fallback cannot classify safely -> pending_clarification + protectiveSafetyHold (NEVER preference!)
    const uncertainCases = [
      {
        lang: 'en-US' as const,
        text: 'After eating eggs my vision went blurry and I felt super strange.',
      },
      {
        lang: 'it-IT' as const,
        text: 'Dopo aver mangiato uova mi sono sentito malissimo e confuso.',
      },
      {
        lang: 'pt-BR' as const,
        text: 'Depois de comer ovo fiquei com uma sensação estranha no corpo.',
      },
    ];
    for (let i = 0; i < uncertainCases.length; i += 1) {
      const uc = uncertainCases[i];
      const uid = `user-food-uncertain-${runStamp}-${i}`;
      const seed = makeProEggDietSeed(uid, uc.lang);
      const savedSeed = await serverFileGutoRepository.save(uid, seed);
      await executeAuthoritativeDuoCommand({
        userId: uid,
        expectedRevision: savedSeed.revision,
        idempotencyKey: `cal-uncertain-${runStamp}-${i}`,
        command: { type: 'update_calibration', naoComoText: uc.text, eatsEverything: false },
      });
      const reloaded = await serverFileGutoRepository.load(uid);
      assert.ok(reloaded);
      const egg = (reloaded.foodRestrictions ?? []).find((r) => r.normalizedTarget === 'ovo');
      assert.ok(egg, `Uncertain narrative must keep egg protected (${uc.lang})`);
      assert.notEqual(egg.classification, 'preference', `Uncertain narrative must NEVER become preference (${uc.lang})`);
      assert.equal(egg.status, 'pending_clarification');
      assert.equal(egg.protectiveSafetyHold, true);
      assert.ok(egg.reportedSymptomNote);
      assert.ok(collectAllConfirmedFoodExclusions(reloaded).includes('ovo'));
    }

    // 2) Normal consumption, simple preference, and clear negation NEVER become allergy
    const nonAllergyCases = [
      { text: 'Como ovos todos os dias no café da manhã.', expectedCount: 0 },
      { text: 'I eat eggs every morning for breakfast.', expectedCount: 0 },
      { text: 'Mangio uova ogni mattina a colazione.', expectedCount: 0 },
      { text: 'Não tenho alergia a ovo.', expectedCount: 0 },
      { text: "I don't have an egg allergy.", expectedCount: 0 },
      { text: 'Non ho allergia alle uova.', expectedCount: 0 },
    ];
    for (const nc of nonAllergyCases) {
      const parsed = parseNaoComoRestrictions(nc.text);
      assert.equal(
        parsed.length,
        nc.expectedCount,
        `Expected 0 restrictions for "${nc.text}", got ${JSON.stringify(parsed)}`,
      );
    }

    const simplePreferenceCases = [
      'Não gosto de coentro e evito cebola.',
      "I don't like cilantro and I avoid onions.",
      'Non mi piace il coriandolo ed evito la cipolla.',
    ];
    for (const prefText of simplePreferenceCases) {
      const parsed = parseNaoComoRestrictions(prefText);
      assert.equal(parsed.length, 2, `Expected 2 simple preferences for "${prefText}"`);
      for (const p of parsed) {
        assert.equal(p.classification, 'preference');
        assert.equal(p.status, 'confirmed');
        assert.equal(p.protectiveSafetyHold, undefined);
      }
    }

    // 2b) Ambiguous reformulation, softened preference, or generic eatsEverything NEVER erases a previous protection
    const uidKeep = `user-food-nonerasure-${runStamp}`;
    const savedKeepSeed = await serverFileGutoRepository.save(
      uidKeep,
      makeProEggDietSeed(uidKeep, 'en-US'),
    );
    const step1 = await executeAuthoritativeDuoCommand({
      userId: uidKeep,
      expectedRevision: savedKeepSeed.revision,
      idempotencyKey: `cal-keep-1-${runStamp}`,
      command: {
        type: 'update_calibration',
        naoComoText: 'I couldn’t breathe after eating eggs.',
        eatsEverything: false,
      },
    });
    const step2 = await executeAuthoritativeDuoCommand({
      userId: uidKeep,
      expectedRevision: step1.state.revision,
      idempotencyKey: `cal-keep-2-${runStamp}`,
      command: {
        type: 'update_calibration',
        naoComoText: 'maybe eggs? I am not sure if eggs bother me',
        eatsEverything: false,
      },
    });
    const step3 = await executeAuthoritativeDuoCommand({
      userId: uidKeep,
      expectedRevision: step2.state.revision,
      idempotencyKey: `cal-keep-3-${runStamp}`,
      command: {
        type: 'update_calibration',
        naoComoText: "I don't like eggs",
        eatsEverything: false,
      },
    });
    const step4 = await executeAuthoritativeDuoCommand({
      userId: uidKeep,
      expectedRevision: step3.state.revision,
      idempotencyKey: `cal-keep-4-${runStamp}`,
      command: {
        type: 'update_calibration',
        naoComoText: '',
        eatsEverything: true,
      },
    });
    assert.equal(step4.ok, true);
    const reloadedKeep = await serverFileGutoRepository.load(uidKeep);
    assert.ok(reloadedKeep);
    const keptEgg = (reloadedKeep.foodRestrictions ?? []).find((r) => r.normalizedTarget === 'ovo');
    assert.ok(keptEgg);
    assert.equal(keptEgg.classification, 'allergy');
    assert.equal(keptEgg.protectiveSafetyHold, true);
    assert.equal(keptEgg.clinicalUncertainty, 'reported_severe_reaction_unconfirmed');
    assert.ok(keptEgg.reportedSymptomNote?.toLowerCase().includes('breathe'));
    assert.ok(collectAllConfirmedFoodExclusions(reloadedKeep).includes('ovo'));

    // 3) Next session (advanceStateToDate + DB save/reload): chat, diet, substitutions, and Studio all enforce the same restriction without erasing professional authorship
    const nextSessionCases: Array<{ lang: 'en-US' | 'it-IT'; text: string }> = [
      { lang: 'en-US', text: 'I couldn’t breathe after eating eggs.' },
      { lang: 'it-IT', text: 'Dopo aver mangiato uova non riuscivo a respirare.' },
    ];

    for (let i = 0; i < nextSessionCases.length; i += 1) {
      const nc = nextSessionCases[i];
      const uidNext = `user-food-nextsession-${runStamp}-${i}`;
      const savedSeed = await serverFileGutoRepository.save(
        uidNext,
        makeProEggDietSeed(uidNext, nc.lang),
      );
      const updated = await executeAuthoritativeDuoCommand({
        userId: uidNext,
        expectedRevision: savedSeed.revision,
        idempotencyKey: `cal-next-${runStamp}-${i}`,
        command: { type: 'update_calibration', naoComoText: nc.text, eatsEverything: false },
      });
      assert.equal(updated.ok, true);

      // Simulate next day / next session persisted and reloaded from DB
      const nextDayState = advanceStateToDate(updated.state, '2026-06-11');
      await serverFileGutoRepository.save(uidNext, nextDayState);
      const nextSessionReloaded = await serverFileGutoRepository.load(uidNext);
      assert.ok(nextSessionReloaded);

      // Dossier for next chat decision carries severity + clinical uncertainty
      const dossier = await buildReadyContextDossier({
        state: nextSessionReloaded,
        userMessage: 'O que eu como no café da manhã?',
      });
      assert.ok(
        dossier.operationalFacts.nutritionConstraintsAndExclusions.some(
          (line) =>
            line.includes('ALLERGY') &&
            line.includes('ovo') &&
            line.includes('reação grave autorrelatada, sem confirmação clínica'),
        ),
        `Next-session dossier must carry severity and clinical uncertainty for ${nc.lang}`,
      );

      // Diet truth: suspended, requires professional review, professional authorship intact
      const safety = evaluateDietPlanSafetyStatus(nextSessionReloaded);
      assert.equal(safety.suspended, true);
      assert.equal(safety.requiresProfessionalReview, true);
      assert.equal(safety.authorName, 'Dra. Clara');
      assert.equal(nextSessionReloaded.dietPlan.lockedByProfessional, true);
      assert.equal(nextSessionReloaded.dietPlan.modality, 'professional');

      // Chat tool: hides suspended prescription
      const chatPlan = executeGutoCapability(nextSessionReloaded, 'get_nutrition_plan', {});
      assert.equal(chatPlan.result.data?.usableAsRecommendation, false);
      assert.deepEqual(chatPlan.result.data?.officialPlanSlots, []);

      // Substitutions: blocks egg AND blocks substitution over suspended professional diet
      const subEgg = executeGutoCapability(nextSessionReloaded, 'calculate_food_substitution', {
        originalFood: 'Ovos inteiros cozidos/mexidos',
        substituteFood: 'ovo',
      });
      assert.equal(subEgg.result.ok, false);
      const subOverPro = executeGutoCapability(nextSessionReloaded, 'calculate_food_substitution', {
        originalFood: 'Ovos inteiros cozidos/mexidos',
        substituteFood: 'frango',
      });
      assert.equal(subOverPro.result.ok, false);
      assert.equal(subOverPro.result.data?.requiresProfessionalReview, true);

      // Studio: rejects publishing a diet containing egg while preserving professional authorship
      const studioRes = await updateStudentOfficialDietByProfessional({
        userId: uidNext,
        authorId: 'nutri-clara',
        authorName: 'Dra. Clara',
        sourceLabel: 'Plano Revisado com Ovo',
        slots: nextSessionReloaded.dietPlan.slots,
        actor: {
          role: 'nutritionist',
          actorId: 'nutri-clara',
          actorName: 'Dra. Clara',
          canPrescribeDiet: true,
        },
      });
      assert.equal(studioRes.ok, false);
      assert.equal(studioRes.status, 422);
      const afterStudio = await serverFileGutoRepository.load(uidNext);
      assert.equal(afterStudio?.dietPlan.authorName, 'Dra. Clara');
      assert.equal(afterStudio?.dietPlan.lockedByProfessional, true);
    }
  } finally {
    if (prevGeminiKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = prevGeminiKey;
    if (prevGoogleKey === undefined) delete process.env.GOOGLE_API_KEY;
    else process.env.GOOGLE_API_KEY = prevGoogleKey;
  }
});
