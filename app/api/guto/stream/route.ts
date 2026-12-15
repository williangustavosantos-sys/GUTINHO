import { NextRequest } from 'next/server';
import { getGutoIntelligence, isGutoBrainV2Enabled } from '@/lib/guto-intelligence';
import { runGutoTurn } from '@/lib/guto-agent';
import { runGutoTurnV2 } from '@/lib/guto-brain-v2';
import {
  authorizeStudentAccess,
  isTrustedOrigin,
  resolveRequestSession,
} from '@/lib/guto-auth';
import {
  executeHonestTransactionalStreamTurn,
  type TransactionalStreamEvent,
} from '@/lib/guto-commands';
import { fetchLocalWeatherForCity } from '@/lib/guto-weather';
import type { AppTab } from '@/lib/guto-types';

export const runtime = 'nodejs';

export async function POST(req: NextRequest) {
  const encoder = new TextEncoder();

  const stream = new ReadableStream({
    async start(controller) {
      const emit = (event: TransactionalStreamEvent['event'], data: Record<string, unknown>) => {
        controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
      };

      try {
        if (!isTrustedOrigin(req)) {
          emit('error', { status: 403, persisted: false, message: 'Origem não autorizada.' });
          controller.close();
          return;
        }

        const body = (await req.json()) as {
          message?: string;
          clientTurnId?: string;
          userId?: string;
          expectedRevision?: number;
          state?: { access?: { userId?: string }; revision?: number };
          history?: Array<{ role: 'user' | 'guto'; content: string }>;
          activeTab?: AppTab;
          allowWebSearch?: boolean;
        };

        const message = typeof body.message === 'string' ? body.message.trim() : '';
        if (!message) {
          emit('error', { persisted: false, message: 'Mensagem vazia.' });
          controller.close();
          return;
        }

        const session = await resolveRequestSession(req);
        const userId =
          typeof body.userId === 'string' && body.userId.trim()
            ? body.userId.trim()
            : typeof body.state?.access?.userId === 'string' && body.state.access.userId.trim()
              ? body.state.access.userId.trim()
              : session?.userId ?? '';

        if (!userId) {
          emit('error', { persisted: false, message: 'Identificação da Dupla obrigatória.' });
          controller.close();
          return;
        }

        const access = authorizeStudentAccess(session, userId);
        if (!access.allowed) {
          emit('error', {
            status: access.status,
            persisted: false,
            message: access.reason ?? 'Acesso não autorizado.',
          });
          controller.close();
          return;
        }

        const intelligence = getGutoIntelligence();
        if (!intelligence) {
          emit('error', { persisted: false, message: 'Chave Gemini indisponível no servidor.' });
          controller.close();
          return;
        }

        const runner = intelligence.modelRunner;
        const expectedRevision =
          typeof body.expectedRevision === 'number'
            ? body.expectedRevision
            : typeof body.state?.revision === 'number'
              ? body.state.revision
              : undefined;

        const clientTurnId =
          typeof body.clientTurnId === 'string' && body.clientTurnId.trim()
            ? body.clientTurnId.trim().slice(0, 80)
            : undefined;

        await executeHonestTransactionalStreamTurn({
          userId,
          clientTurnId,
          expectedRevision,
          emit,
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
          runTurn: async (officialServerState, callbacks) => {
            const city = officialServerState.activation.calibration.city?.trim() ?? '';
            const resolveLiveWeather = city
              ? () => fetchLocalWeatherForCity(city, officialServerState.activation.calibration.country)
              : undefined;
            if (isGutoBrainV2Enabled()) {
              return runGutoTurnV2({
                state: officialServerState,
                userMessage: message,
                clientTurnId,
                history: body.history,
                decisionClient: intelligence.decisionClient,
                executorRunner: intelligence.v2ExecutorRunner,
                voiceRunner: intelligence.v2VoiceRunner,
                memoryPort: intelligence.memoryPort,
                activeTab: body.activeTab,
                allowWebSearch: Boolean(body.allowWebSearch),
                resolveLiveWeather,
                onToolAction: callbacks.onToolAction,
                onTextDelta: callbacks.onTextDelta,
              });
            }
            return runGutoTurn({
              state: officialServerState,
              userMessage: message,
              clientTurnId,
              history: body.history,
              modelRunner: runner,
              embeddingClient: intelligence.embeddingClient,
              activeTab: body.activeTab,
              allowWebSearch: Boolean(body.allowWebSearch),
              resolveLiveWeather,
              onToolAction: callbacks.onToolAction,
              onTextDelta: callbacks.onTextDelta,
            });
          },
        });
      } catch (err) {
        emit('error', {
          persisted: false,
          message: err instanceof Error ? err.message : 'Erro ao processar turno em streaming.',
        });
      } finally {
        controller.close();
      }
    },
  });

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
    },
  });
}
