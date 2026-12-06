import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  applyInitialCalibration,
  authorizeMissionCompletion,
  calculateEvolutionStage,
  completeActivationPacto,
  evaluateDietPlanSafetyStatus,
  resolveOfficialDailyMission,
  updateCalibrationProfileAndReevaluate,
} from './guto-engine';
import { executeGutoCapability } from './guto-capabilities';
import { createCleanOnboardingState, createInitialGutoState } from './guto-seed';
import { interpretFoodDeclarationsSemantically } from './guto-food-safety';
import {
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
    clean,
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

test('2D Official Resources: 89 physical MP4 videos reconciled 1-for-1 + Guto Studio Canvas 2D 4 approved stages without renderer XP or irreversible death', () => {
  // 1) All 89 official exercises have valid physical MP4 files and are prescribable
  assert.equal(ValidatedExerciseCatalog.length, 89);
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
  assert.equal(serrote?.videoUrl, '/exercise/visuals/ombro/serrote.mp4');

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
