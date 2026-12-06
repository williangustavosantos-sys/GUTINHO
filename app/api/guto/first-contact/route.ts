import { NextRequest, NextResponse } from 'next/server';
import { getGeminiServerClient } from '@/lib/gemini-server';
import { createGeminiModelRunner, generateFirstContactGreeting } from '@/lib/guto-agent';
import {
  authorizeStudentAccess,
  isTrustedOrigin,
  resolveRequestSession,
} from '@/lib/guto-auth';
import { runWithServerRevisionReevaluation } from '@/lib/guto-commands';
import {
  applyInitialCalibration,
  completeActivationPacto,
  updateCalibrationProfileAndReevaluate,
  validateGutoStateSnapshot,
} from '@/lib/guto-engine';
import { interpretFoodDeclarationsSemantically } from '@/lib/guto-food-safety';
import {
  calculateNutritionTargetV2,
  generateFullDayPlanWithHighs,
} from '@/lib/guto-highs-nutrition';
import {
  collectAllConfirmedFoodExclusions,
  getActiveOperationalFacts,
  hasMaterialPendingFoodSafetyBlock,
} from '@/lib/guto-memory';
import { RevisionConflictError, serverFileGutoRepository } from '@/lib/guto-storage';
import { getOperationalDateForTimezone } from '@/lib/guto-time-and-bond';
import type { BodyCalibration, FitnessObjective, GutoState } from '@/lib/guto-types';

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
      return NextResponse.json({ ok: false, persisted: false, error: 'Origem não autorizada.' }, { status: 403 });
    }

    const body = (await req.json()) as {
      userId?: string;
      calibration?: BodyCalibration;
      objective?: FitnessObjective;
      userName?: string;
      language?: GutoState['settings']['language'];
      state?: unknown;
    };

    const session = await resolveRequestSession(req);
    const validatedOptional = body.state ? validateGutoStateSnapshot(body.state) : null;
    const userId =
      typeof body.userId === 'string' && body.userId.trim()
        ? body.userId.trim()
        : validatedOptional?.access.userId ?? session?.userId ?? '';

    if (!userId) {
      return NextResponse.json(
        { ok: false, persisted: false, error: 'Identificação da Dupla obrigatória para primeiro contato.' },
        { status: 400 },
      );
    }

    const access = authorizeStudentAccess(session, userId);
    if (!access.allowed) {
      return NextResponse.json({ ok: false, persisted: false, error: access.reason }, { status: access.status });
    }

    // Garante que a Dupla exista no servidor (ou semeia de forma segura somente se ainda inexistente)
    const existingServer = await serverFileGutoRepository.load(userId);
    if (!existingServer) {
      if (!validatedOptional) {
        return NextResponse.json(
          { ok: false, persisted: false, error: 'Estado da Dupla não encontrado no servidor.' },
          { status: 404 },
        );
      }
      await serverFileGutoRepository.saveWithRevisionCheck(userId, validatedOptional, undefined);
    }

    const incomingCalibration = body.calibration ?? validatedOptional?.activation.calibration;
    const incomingObjective = body.objective ?? validatedOptional?.settings.objective;
    const incomingUserName = body.userName ?? validatedOptional?.settings.userName;
    const incomingLanguage = body.language ?? validatedOptional?.settings.language;

    // Interpretação semântica via Gemini das declarações alimentares antes do pacto
    const rawDietaryText =
      incomingCalibration && !incomingCalibration.eatsEverything
        ? incomingCalibration.dietaryRestrictions?.trim() ?? ''
        : '';
    const semanticFood =
      rawDietaryText.length > 0
        ? await interpretFoodDeclarationsSemantically(rawDietaryText, {
            language: incomingLanguage ?? existingServer?.settings.language ?? 'pt-BR',
            source: 'calibration',
          })
        : null;

    const ai = getGeminiServerClient();

    const outcome = await runWithServerRevisionReevaluation<{
      greeting: string;
      usedGemini: boolean;
      highsApplied: boolean;
      highsTotals?: { calories: number; proteinGrams: number; carbsGrams: number; fatGrams: number; fiberGrams: number };
      modelsUsed?: string[];
      usage?: unknown;
      latencyMs?: number;
    }>({
      userId,
      execute: async (officialServerState) => {
        // Parte ESTRITAMENTE do estado oficial no servidor; aplica calibragem declarada de onboarding se fornecida
        let baseState: GutoState = officialServerState;
        if (incomingLanguage) {
          baseState = { ...baseState, settings: { ...baseState.settings, language: incomingLanguage } };
        }
        if (incomingUserName && incomingUserName.trim()) {
          baseState = {
            ...baseState,
            settings: { ...baseState.settings, userName: incomingUserName.trim().slice(0, 60) },
          };
        }
        if (incomingCalibration && incomingObjective) {
          baseState = applyInitialCalibration(baseState, incomingCalibration, incomingObjective);
          if (semanticFood && semanticFood.items.length > 0) {
            baseState = updateCalibrationProfileAndReevaluate(
              baseState,
              {
                dietaryRestrictions: incomingCalibration.dietaryRestrictions,
                eatsEverything: incomingCalibration.eatsEverything,
                interpretedFoodRestrictions: semanticFood.items,
              },
              'calibration',
            );
          }
        }

        const opDate = getOperationalDateForTimezone(new Date(), baseState.timezone);
        const anchoredState: GutoState = {
          ...baseState,
          activeDate: opDate,
          duoCreatedAt: baseState.duoCreatedAt ?? opDate,
        };

        const { state: highsCalibratedState, highsApplied, highsTotals } =
          await applyHighsInitialDietToState(anchoredState);

        if (!ai) {
          const fallbackState = completeActivationPacto(highsCalibratedState);
          return {
            nextState: fallbackState,
            shouldPersist: true,
            result: {
              greeting: fallbackState.messages[0]?.content ?? '',
              usedGemini: false,
              highsApplied,
              highsTotals,
            },
          };
        }

        const runner = createGeminiModelRunner(ai);
        const generated = await generateFirstContactGreeting({
          state: highsCalibratedState,
          modelRunner: runner,
        });
        const finalizedState = completeActivationPacto(highsCalibratedState, generated.reply);
        return {
          nextState: finalizedState,
          shouldPersist: true,
          result: {
            greeting: generated.reply,
            usedGemini: true,
            highsApplied,
            highsTotals,
            modelsUsed: generated.modelsUsed,
            usage: generated.usage,
            latencyMs: generated.latencyMs,
          },
        };
      },
    });

    return NextResponse.json({
      ok: true,
      persisted: outcome.persisted,
      greeting: outcome.result.greeting,
      usedGemini: outcome.result.usedGemini,
      highsInitialDietApplied: outcome.result.highsApplied,
      highsInitialDietTotals: outcome.result.highsTotals,
      modelsUsed: outcome.result.modelsUsed,
      usage: outcome.result.usage,
      latencyMs: outcome.result.latencyMs,
      nextState: outcome.state,
    });
  } catch (err) {
    if (err instanceof RevisionConflictError) {
      return NextResponse.json(
        {
          ok: false,
          conflict: true,
          persisted: false,
          error: err.message,
          serverState: err.serverState,
        },
        { status: 409 },
      );
    }
    return NextResponse.json(
      {
        ok: false,
        persisted: false,
        error:
          err instanceof Error
            ? err.message
            : 'Falha ao gerar primeiro contato real com o GUTO.',
      },
      { status: 500 },
    );
  }
}
