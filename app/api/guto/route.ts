import { NextRequest, NextResponse } from 'next/server';
import { getGutoIntelligence, isGutoBrainV2Enabled } from '@/lib/guto-intelligence';
import { runGutoTurn } from '@/lib/guto-agent';
import { runGutoTurnV2 } from '@/lib/guto-brain-v2';
import {
  authorizeStudentAccess,
  isTrustedOrigin,
  resolveRequestSession,
} from '@/lib/guto-auth';
import { executeHonestTransactionalTurn } from '@/lib/guto-commands';
import { RevisionConflictError, serverFileGutoRepository } from '@/lib/guto-storage';
import type { AppTab, GutoState } from '@/lib/guto-types';
import { fetchLocalWeatherForCity } from '@/lib/guto-weather';

export async function POST(req: NextRequest) {
  try {
    if (!isTrustedOrigin(req)) {
      return NextResponse.json({ ok: false, persisted: false, error: 'Origem não autorizada.' }, { status: 403 });
    }

    const body = (await req.json()) as {
      message?: unknown;
      clientTurnId?: unknown;
      userId?: unknown;
      expectedRevision?: unknown;
      state?: { access?: { userId?: string }; revision?: number };
      history?: Array<{ role: 'user' | 'guto'; content: string }>;
      activeTab?: AppTab;
      allowWebSearch?: boolean;
    };

    const userMessage = typeof body.message === 'string' ? body.message.trim() : '';
    if (!userMessage) {
      return NextResponse.json(
        { ok: false, persisted: false, error: 'Escreva uma mensagem para falar com o GUTO.' },
        { status: 400 },
      );
    }

    const session = await resolveRequestSession(req);
    const userId =
      typeof body.userId === 'string' && body.userId.trim()
        ? body.userId.trim()
        : typeof body.state?.access?.userId === 'string' && body.state.access.userId.trim()
          ? body.state.access.userId.trim()
          : session?.userId ?? '';

    if (!userId) {
      return NextResponse.json(
        { ok: false, persisted: false, error: 'Identificação da Dupla obrigatória.' },
        { status: 400 },
      );
    }

    const access = authorizeStudentAccess(session, userId);
    if (!access.allowed) {
      return NextResponse.json(
        { ok: false, persisted: false, error: access.reason },
        { status: access.status },
      );
    }

    const intelligence = getGutoIntelligence();
    if (!intelligence) {
      return NextResponse.json(
        {
          ok: false,
          persisted: false,
          error:
            'A inteligência contextual do GUTO precisa da chave GEMINI_API_KEY configurada em Settings > Secrets. Todas as funções determinísticas do aplicativo continuam funcionando normalmente.',
        },
        { status: 503 },
      );
    }

    const expectedRevision =
      typeof body.expectedRevision === 'number'
        ? body.expectedRevision
        : typeof body.state?.revision === 'number'
          ? body.state.revision
          : undefined;

    // Autoridade operacional única: SEMPRE parte do estado oficial persistido no PostgreSQL
    // (ignora body.state do navegador) e reavalia integralmente em caso de conflito de revisão.
    const clientTurnId =
      typeof body.clientTurnId === 'string' && body.clientTurnId.trim()
        ? body.clientTurnId.trim().slice(0, 80)
        : undefined;

    const outcome = await executeHonestTransactionalTurn<Awaited<ReturnType<typeof runGutoTurn>>>({
      userId,
      clientTurnId,
      expectedRevision,
      onCommittedRetention: async (retention) => {
        // Retencao Mem0 SOMENTE apos o commit oficial confirmado (consolidacao V2).
        const retentionResult = await intelligence.memoryPort.retain(retention);
        return {
          storedCount: retentionResult.stored.length,
          ...(retentionResult.skippedReason
            ? { skippedReason: retentionResult.skippedReason }
            : {}),
        };
      },
      runTurn: async (officialServerState: GutoState) => {
        const city = officialServerState.activation.calibration.city?.trim() ?? '';
        const resolveLiveWeather = city
          ? () => fetchLocalWeatherForCity(city, officialServerState.activation.calibration.country)
          : undefined;
        if (isGutoBrainV2Enabled()) {
          return runGutoTurnV2({
            state: officialServerState,
            userMessage,
            clientTurnId,
            history: body.history,
            activeTab: body.activeTab,
            decisionClient: intelligence.decisionClient,
            executorRunner: intelligence.v2ExecutorRunner,
            voiceRunner: intelligence.v2VoiceRunner,
            memoryPort: intelligence.memoryPort,
            allowWebSearch: Boolean(body.allowWebSearch),
            resolveLiveWeather,
          });
        }
        return runGutoTurn({
          state: officialServerState,
          userMessage,
          clientTurnId,
          history: body.history,
          activeTab: body.activeTab,
          modelRunner: intelligence.modelRunner,
          embeddingClient: intelligence.embeddingClient,
          allowWebSearch: Boolean(body.allowWebSearch),
          resolveLiveWeather,
        });
      },
    });

    // Honestidade operacional: só retorna sucesso e resposta ao cliente DEPOIS do commit e verificação oficial!
    return NextResponse.json({
      ...(outcome.rawResult ?? {}),
      reply: outcome.reply,
      actions: outcome.actions,
      createdProposals: outcome.createdProposals,
      officialOutcome: outcome.officialOutcome,
      idempotentReplay: outcome.idempotentReplay,
      nextState: outcome.state,
      persisted: outcome.persisted || outcome.idempotentReplay,
      attempts: outcome.attempts,
      ...(outcome.memoryRetention ? { memoryRetention: outcome.memoryRetention } : {}),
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
    if (raw.includes('402') || raw.includes('prepayment credits') || raw.includes('billing')) {
      return NextResponse.json(
        {
          ok: false,
          persisted: false,
          error:
            'Créditos da API do Gemini esgotados no projeto configurado. Recarregue ou configure uma chave com saldo em Settings > Secrets.',
          providerStatus: 402,
          providerDetail: raw.slice(0, 300),
        },
        { status: 402 },
      );
    }
    if (raw.includes('429') || raw.includes('RESOURCE_EXHAUSTED')) {
      return NextResponse.json(
        {
          ok: false,
          persisted: false,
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
          ok: false,
          persisted: false,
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
