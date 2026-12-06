import { NextRequest, NextResponse } from 'next/server';
import { getGeminiServerClient } from '@/lib/gemini-server';
import { createGeminiModelRunner, generateFirstContactGreeting } from '@/lib/guto-agent';
import {
  authorizeStudentAccess,
  isTrustedOrigin,
  resolveRequestSession,
} from '@/lib/guto-auth';
import { completeActivationPacto, validateGutoStateSnapshot } from '@/lib/guto-engine';
import {
  calculateNutritionTargetV2,
  generateFullDayPlanWithHighs,
} from '@/lib/guto-highs-nutrition';
import {
  collectAllConfirmedFoodExclusions,
  getActiveOperationalFacts,
  hasMaterialPendingFoodSafetyBlock,
} from '@/lib/guto-memory';
import { serverFileGutoRepository } from '@/lib/guto-storage';
import { getOperationalDateForTimezone } from '@/lib/guto-time-and-bond';
import type { GutoState } from '@/lib/guto-types';

export const runtime = 'nodejs';

async function applyHighsInitialDietToState(state: GutoState): Promise<{
  state: GutoState;
  highsApplied: boolean;
  blockedByPendingFoodClarification?: boolean;
  highsTotals?: { calories: number; proteinGrams: number; carbsGrams: number; fatGrams: number; fiberGrams: number };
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

export async function POST(req: NextRequest) {
  try {
    if (!isTrustedOrigin(req)) {
      return NextResponse.json({ ok: false, error: 'Origem não autorizada.' }, { status: 403 });
    }

    const body = (await req.json()) as { state?: unknown };
    const validated = validateGutoStateSnapshot(body.state);
    if (!validated) {
      return NextResponse.json(
        { ok: false, error: 'Estado da Dupla inválido para gerar primeiro contato.' },
        { status: 400 },
      );
    }

    const session = await resolveRequestSession(req);
    const access = authorizeStudentAccess(session, validated.access.userId);
    if (!access.allowed) {
      return NextResponse.json({ ok: false, error: access.reason }, { status: access.status });
    }

    // Anchor Duo birth to the canonical 04:00 operational day for the user's timezone
    const opDate = getOperationalDateForTimezone(new Date(), validated.timezone);
    const anchoredState: GutoState = {
      ...validated,
      activeDate: opDate,
      duoCreatedAt: validated.duoCreatedAt ?? opDate,
    };

    // Solve mathematically consistent initial diet plan via HiGHS LP at Duo birth
    const { state: highsCalibratedState, highsApplied, highsTotals } =
      await applyHighsInitialDietToState(anchoredState);

    const ai = getGeminiServerClient();
    if (!ai) {
      const fallbackState = completeActivationPacto(highsCalibratedState);
      const persisted = await serverFileGutoRepository.save(
        fallbackState.access.userId,
        fallbackState,
      );
      return NextResponse.json({
        ok: true,
        greeting: fallbackState.messages[0]?.content ?? '',
        usedGemini: false,
        highsInitialDietApplied: highsApplied,
        highsInitialDietTotals: highsTotals,
        nextState: persisted,
      });
    }

    const runner = createGeminiModelRunner(ai);
    const generated = await generateFirstContactGreeting({
      state: highsCalibratedState,
      modelRunner: runner,
    });
    const finalizedState = completeActivationPacto(highsCalibratedState, generated.reply);
    const persisted = await serverFileGutoRepository.save(
      finalizedState.access.userId,
      finalizedState,
    );

    return NextResponse.json({
      ok: true,
      greeting: generated.reply,
      usedGemini: true,
      highsInitialDietApplied: highsApplied,
      highsInitialDietTotals: highsTotals,
      modelsUsed: generated.modelsUsed,
      usage: generated.usage,
      latencyMs: generated.latencyMs,
      nextState: persisted,
    });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error:
          err instanceof Error
            ? err.message
            : 'Falha ao gerar primeiro contato real com o GUTO.',
      },
      { status: 500 },
    );
  }
}
