import { NextRequest, NextResponse } from 'next/server';
import { getGeminiServerClient } from '@/lib/gemini-server';
import { createGeminiModelRunner, runGutoTurn } from '@/lib/guto-agent';
import {
  authorizeStudentAccess,
  isTrustedOrigin,
  resolveRequestSession,
} from '@/lib/guto-auth';
import {
  reconcileClientStateWithServer,
  validateGutoStateSnapshot,
} from '@/lib/guto-engine';
import { RevisionConflictError, serverFileGutoRepository } from '@/lib/guto-storage';
import type { AppTab } from '@/lib/guto-types';
import { fetchLocalWeatherForCity } from '@/lib/guto-weather';

export async function POST(req: NextRequest) {
  try {
    if (!isTrustedOrigin(req)) {
      return NextResponse.json({ error: 'Origem não autorizada.' }, { status: 403 });
    }

    const body = (await req.json()) as {
      message?: unknown;
      state?: unknown;
      history?: Array<{ role: 'user' | 'guto'; content: string }>;
      activeTab?: AppTab;
      allowWebSearch?: boolean;
    };

    const userMessage = typeof body.message === 'string' ? body.message.trim() : '';
    if (!userMessage) {
      return NextResponse.json(
        { error: 'Escreva uma mensagem para falar com o GUTO.' },
        { status: 400 },
      );
    }

    const validatedClientState = validateGutoStateSnapshot(body.state);
    if (!validatedClientState) {
      return NextResponse.json(
        { error: 'Estado da Dupla inválido nesta requisição.' },
        { status: 400 },
      );
    }

    const userId = validatedClientState.access.userId;
    const session = await resolveRequestSession(req);
    const access = authorizeStudentAccess(session, userId);
    if (!access.allowed) {
      return NextResponse.json({ error: access.reason }, { status: access.status });
    }

    const ai = getGeminiServerClient();
    if (!ai) {
      return NextResponse.json(
        {
          error:
            'A inteligência contextual do GUTO precisa da chave GEMINI_API_KEY configurada em Settings > Secrets. Todas as funções determinísticas do aplicativo continuam funcionando normalmente.',
        },
        { status: 503 },
      );
    }

    // Autoridade única no servidor: reconcilia contra o estado persistido antes de acionar a IA
    const serverState = await serverFileGutoRepository.load(userId);
    const reconciled = reconcileClientStateWithServer(serverState, validatedClientState);
    if (reconciled.conflict) {
      return NextResponse.json(
        {
          ok: false,
          conflict: true,
          error: reconciled.reason,
          serverState: reconciled.authoritativeState,
        },
        { status: 409 },
      );
    }

    const baseState = reconciled.authoritativeState;
    const city = baseState.activation.calibration.city?.trim() ?? '';

    const result = await runGutoTurn({
      state: baseState,
      userMessage,
      history: body.history,
      activeTab: body.activeTab,
      modelRunner: createGeminiModelRunner(ai),
      embeddingClient: ai,
      allowWebSearch: Boolean(body.allowWebSearch),
      resolveLiveWeather: city
        ? () => fetchLocalWeatherForCity(city, baseState.activation.calibration.country)
        : undefined,
    });

    // Persistência honesta: NUNCA engole erro de gravação fingindo que salvou!
    const persistedState = await serverFileGutoRepository.saveWithRevisionCheck(
      userId,
      result.nextState,
      serverState?.revision,
    );

    return NextResponse.json({
      ...result,
      nextState: persistedState,
      persisted: true,
      tamperingRejected: Boolean(reconciled.tamperingRejected),
    });
  } catch (err: unknown) {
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
    const raw = err instanceof Error ? err.message : '';
    if (raw.includes('429') || raw.includes('RESOURCE_EXHAUSTED')) {
      return NextResponse.json(
        {
          error:
            'Limite momentâneo de requisições da API do Gemini atingido. Aguarde alguns segundos e tente novamente.',
          providerStatus: 429,
          providerDetail: raw.slice(0, 300),
        },
        { status: 429 },
      );
    }
    if (raw.includes('503') || raw.includes('UNAVAILABLE')) {
      return NextResponse.json(
        {
          error:
            'O serviço do Gemini está momentaneamente sobrecarregado. Nenhuma alteração foi forjada — tente novamente em instantes.',
        },
        { status: 503 },
      );
    }
    const message = raw || 'Erro inesperado ao falar com o GUTO.';
    return NextResponse.json({ ok: false, persisted: false, error: message }, { status: 500 });
  }
}
