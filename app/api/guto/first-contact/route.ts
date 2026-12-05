import { NextRequest, NextResponse } from 'next/server';
import { getGeminiServerClient } from '@/lib/gemini-server';
import { createGeminiModelRunner, generateFirstContactGreeting } from '@/lib/guto-agent';
import { SESSION_COOKIE_NAME, signSessionToken } from '@/lib/guto-auth';
import { completeActivationPacto, validateGutoStateSnapshot } from '@/lib/guto-engine';
import {
  calculateNutritionTargetV2,
  generateFullDayPlanWithHighs,
} from '@/lib/guto-highs-nutrition';
import { getActiveOperationalFacts } from '@/lib/guto-memory';
import { serverFileGutoRepository } from '@/lib/guto-storage';
import { getOperationalDateForTimezone } from '@/lib/guto-time-and-bond';
import type { GutoState } from '@/lib/guto-types';

export const runtime = 'nodejs';

async function applyHighsInitialDietToState(state: GutoState): Promise<{
  state: GutoState;
  highsApplied: boolean;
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

  const factRestrictions = getActiveOperationalFacts(state.operationalFacts, state.activeDate)
    .filter((f) => f.factType === 'FOOD_CONSTRAINT' || f.factType === 'FOOD_EXCLUSION')
    .map((f) => f.summary);
  const restrictionsAndExclusions = Array.from(
    new Set([
      ...factRestrictions,
      ...(!cal.eatsEverything && cal.dietaryRestrictions?.trim()
        ? [cal.dietaryRestrictions.trim()]
        : []),
    ]),
  );

  const solved = await generateFullDayPlanWithHighs({
    target,
    restrictionsAndExclusions,
    language: state.settings.language,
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

async function attachStudentSessionCookie(res: NextResponse, state: GutoState): Promise<void> {
  const token = await signSessionToken({
    userId: `sess-${state.access.userId}`,
    email: state.activation.inviteEmail || `${state.access.userId}@guto.local`,
    name: state.settings.userName || 'Parceiro',
    role:
      state.access.tenantId && state.access.tenantId !== 'org-guto-individual'
        ? 'aluno'
        : 'individual',
    orgId: state.access.tenantId,
    linkedUserId: state.access.userId,
    exp: Date.now() + 7 * 24 * 60 * 60 * 1000,
  });
  res.cookies.set(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: 'none',
    secure: true,
    partitioned: true,
    path: '/',
    maxAge: 7 * 24 * 60 * 60,
  });
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as { state?: unknown };
    const validated = validateGutoStateSnapshot(body.state);
    if (!validated) {
      return NextResponse.json(
        { ok: false, error: 'Estado da Dupla inválido para gerar primeiro contato.' },
        { status: 400 },
      );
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
      const res = NextResponse.json({
        ok: true,
        greeting: fallbackState.messages[0]?.content ?? '',
        usedGemini: false,
        highsInitialDietApplied: highsApplied,
        highsInitialDietTotals: highsTotals,
        nextState: persisted,
      });
      await attachStudentSessionCookie(res, persisted);
      return res;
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

    const res = NextResponse.json({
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
    await attachStudentSessionCookie(res, persisted);
    return res;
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
