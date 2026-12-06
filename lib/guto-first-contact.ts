import { isProfessionalProtectedDietPlan } from './guto-engine';
import {
  calculateNutritionTargetV2,
  generateFullDayPlanWithHighs,
} from './guto-highs-nutrition';
import {
  collectAllConfirmedFoodExclusions,
  getActiveOperationalFacts,
  hasMaterialPendingFoodSafetyBlock,
} from './guto-memory';
import type { GutoState } from './guto-types';

/**
 * Generates an initial HiGHS-optimized diet plan during first-contact / onboarding.
 * STRICT PROFESSIONAL AUTHORITY GUARD:
 * If the student's dietPlan is protected/prescribed by a professional (`lockedByProfessional`,
 * `modality === 'professional'`, or `prescribedBy === 'nutritionist'`), NEVER overwrites it —
 * preserves every prescribed slot intact and flags `needsProfessionalReview: true`.
 */
export async function applyHighsInitialDietToState(state: GutoState): Promise<{
  state: GutoState;
  highsApplied: boolean;
  preservedProfessionalDiet?: boolean;
  blockedByPendingFoodClarification?: boolean;
  highsTotals?: {
    calories: number;
    proteinGrams: number;
    carbsGrams: number;
    fatGrams: number;
    fiberGrams: number;
  };
}> {
  const cal = state.activation.calibration;
  const activeTrainingDays = state.weeklyPlan.days.filter((d) => !d.isRestDay).length || 3;
  const target = calculateNutritionTargetV2({
    sex: cal.sex,
    age: cal.age,
    weightKg: cal.weightKg,
    heightCm: cal.heightCm,
    weeklyFrequency: activeTrainingDays,
    objective: state.settings.objective,
  });

  // Autoridade profissional: NUNCA sobrescreve uma dieta protegida/prescrita por nutricionista/profissional!
  if (isProfessionalProtectedDietPlan(state.dietPlan)) {
    return {
      state: {
        ...state,
        dietPlan: {
          ...state.dietPlan,
          needsProfessionalReview: true,
          reviewReason:
            state.dietPlan.reviewReason ??
            'Dieta prescrita por profissional preservada automaticamente durante a geração inicial.',
        },
      },
      highsApplied: false,
      preservedProfessionalDiet: true,
    };
  }

  // Se houver termo alimentar desconhecido (ex: "plango") ou contradição pendente na calibragem,
  // NÃO inventamos dieta insegura nem chutamos o alimento — preservamos as metas e aguardamos esclarecimento no chat.
  const safetyBlock = hasMaterialPendingFoodSafetyBlock(state);
  if (safetyBlock.blocked) {
    return {
      state: {
        ...state,
        settings: {
          ...state.settings,
          dailyCalories: target.calories.target,
          proteinGrams: target.proteinGrams.target,
          carbsGrams: target.carbsGrams.target,
          fatGrams: target.fatGrams.target,
        },
      },
      highsApplied: false,
      blockedByPendingFoodClarification: true,
    };
  }

  const restrictionsAndExclusions = collectAllConfirmedFoodExclusions(state);

  const routineNotes = [
    ...getActiveOperationalFacts(state.operationalFacts, state.activeDate)
      .filter((f) => f.factType === 'BEHAVIORAL_PREFERENCE' || f.factType === 'LOCATION')
      .map((f) => f.summary),
    ...(state.cognitiveMap?.learnings ?? [])
      .filter((l) => l.status !== 'retracted' && (l.domain === 'nutrition' || l.domain === 'routine'))
      .map((l) => l.statement),
  ];

  const solved = await generateFullDayPlanWithHighs({
    target,
    restrictionsAndExclusions,
    language: state.settings.language,
    mealPlanOptions: {
      routineNotes,
      preferredFoodHints: routineNotes,
    },
  });

  if (!solved.ok || solved.slots.length === 0) {
    return { state, highsApplied: false };
  }

  return {
    highsApplied: true,
    highsTotals: solved.totals,
    state: {
      ...state,
      settings: {
        ...state.settings,
        dailyCalories: target.calories.target,
        proteinGrams: target.proteinGrams.target,
        carbsGrams: target.carbsGrams.target,
        fatGrams: target.fatGrams.target,
      },
      dietPlan: {
        updatedAt: new Date().toISOString(),
        prescribedBy: 'guto',
        modality: 'guto',
        sourceLabel:
          state.settings.language === 'it-IT'
            ? 'Piano iniziale ottimizzato matematicamente via HiGHS (USDA/TACO · porzioni 5g)'
            : state.settings.language === 'en-US'
              ? 'Initial plan mathematically optimized via HiGHS (USDA/TACO · 5g steps)'
              : 'Plano inicial otimizado matematicamente via HiGHS (USDA/TACO · porções de 5g)',
        slots: solved.slots,
      },
    },
  };
}
