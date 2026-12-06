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
import { applyHighsInitialDietToState } from '@/lib/guto-first-contact';
import { interpretFoodDeclarationsSemantically } from '@/lib/guto-food-safety';
import { createCleanOnboardingState } from '@/lib/guto-seed';
import { RevisionConflictError, serverFileGutoRepository } from '@/lib/guto-storage';
import { getOperationalDateForTimezone } from '@/lib/guto-time-and-bond';
import type { BodyCalibration, FitnessObjective, GutoState } from '@/lib/guto-types';

export const runtime = 'nodejs';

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

    const incomingCalibration = body.calibration ?? validatedOptional?.activation.calibration;
    const incomingObjective = body.objective ?? validatedOptional?.settings.objective;
    const incomingUserName = body.userName ?? validatedOptional?.settings.userName;
    const incomingLanguage = body.language ?? validatedOptional?.settings.language;

    // Garante que a Dupla exista no servidor a partir de um estado limpo gerado pelo SERVIDOR
    // (NUNCA persiste um snapshot arbitrário enviado pelo cliente na primeira gravação!).
    const existingServer = await serverFileGutoRepository.load(userId);
    if (!existingServer) {
      if (!validatedOptional && !incomingCalibration) {
        return NextResponse.json(
          { ok: false, persisted: false, error: 'Estado da Dupla não encontrado no servidor.' },
          { status: 404 },
        );
      }
      const initialCleanState = createCleanOnboardingState({
        userId,
        language: incomingLanguage ?? 'pt-BR',
        partnerName: incomingUserName,
        dateIso: getOperationalDateForTimezone(new Date()),
      });
      await serverFileGutoRepository.saveWithRevisionCheck(userId, initialCleanState, undefined);
    }

    // Interpretação semântica best-effort das declarações alimentares antes do pacto:
    // falha no provedor de IA (401/402/503) NUNCA pode derrubar o Pacto — cai no parser determinístico.
    const rawDietaryText =
      incomingCalibration && !incomingCalibration.eatsEverything
        ? incomingCalibration.dietaryRestrictions?.trim() ?? ''
        : '';
    let semanticFood: Awaited<ReturnType<typeof interpretFoodDeclarationsSemantically>> | null = null;
    if (rawDietaryText.length > 0) {
      try {
        semanticFood = await interpretFoodDeclarationsSemantically(rawDietaryText, {
          language: incomingLanguage ?? existingServer?.settings.language ?? 'pt-BR',
          source: 'calibration',
        });
      } catch {
        semanticFood = null;
      }
    }

    // FASE A (independente do provedor de IA): grava o Pacto + reserva inicial de 100 XP (idempotente)
    // no banco oficial SEM simular saudação falsa.
    const pactoOutcome = await runWithServerRevisionReevaluation<{
      highsApplied: boolean;
      highsTotals?: {
        calories: number;
        proteinGrams: number;
        carbsGrams: number;
        fatGrams: number;
        fiberGrams: number;
      };
    }>({
      userId,
      execute: async (officialServerState) => {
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

        const pactoOnlyState = completeActivationPacto(highsCalibratedState, undefined, {
          omitFallbackMessage: true,
        });
        return {
          nextState: pactoOnlyState,
          shouldPersist: true,
          result: {
            highsApplied,
            highsTotals,
          },
        };
      },
    });

    // FASE B (somente após Pacto + 100 XP gravados no banco): tenta saudação real com Gemini.
    // Se o modelo estiver indisponível (401/402/429/503/sem chave), NÃO simula saudação —
    // mantém o Pacto salvo e informa claramente que a conversa ainda não está disponível.
    let finalState = pactoOutcome.state;
    let greeting = '';
    let usedGemini = false;
    let greetingAvailable = false;
    let providerError: string | undefined;
    let modelsUsed: string[] | undefined;
    let usage: unknown;
    let latencyMs: number | undefined;

    const ai = getGeminiServerClient();
    if (!ai) {
      providerError = 'Modelo de conversa indisponível no momento (chave Gemini não configurada).';
    } else {
      try {
        const runner = createGeminiModelRunner(ai);
        const generated = await generateFirstContactGreeting({
          state: pactoOutcome.state,
          modelRunner: runner,
        });
        if (generated.reply && generated.reply.trim().length > 0) {
          const greetingOutcome = await runWithServerRevisionReevaluation<boolean>({
            userId,
            execute: async (latestAfterPacto) => {
              const withGreeting = completeActivationPacto(latestAfterPacto, generated.reply, {
                omitFallbackMessage: true,
              });
              return {
                nextState: withGreeting,
                shouldPersist: true,
                result: true,
              };
            },
          });
          finalState = greetingOutcome.state;
          greeting = generated.reply.trim();
          usedGemini = true;
          greetingAvailable = true;
          modelsUsed = generated.modelsUsed;
          usage = generated.usage;
          latencyMs = generated.latencyMs;
        }
      } catch (aiErr) {
        providerError =
          aiErr instanceof Error
            ? aiErr.message.slice(0, 220)
            : 'Serviço de conversa do Gemini indisponível no momento.';
      }
    }

    return NextResponse.json({
      ok: true,
      persisted: pactoOutcome.persisted,
      pactoPersisted: pactoOutcome.persisted,
      greetingAvailable,
      greeting,
      usedGemini,
      ...(providerError ? { providerError } : {}),
      highsInitialDietApplied: pactoOutcome.result.highsApplied,
      highsInitialDietTotals: pactoOutcome.result.highsTotals,
      modelsUsed,
      usage,
      latencyMs,
      nextState: finalState,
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
