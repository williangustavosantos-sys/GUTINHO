import { NextRequest } from 'next/server';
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
import { serverFileGutoRepository } from '@/lib/guto-storage';
import { fetchLocalWeatherForCity } from '@/lib/guto-weather';
import type { AppTab } from '@/lib/guto-types';

export const runtime = 'nodejs';

/**
 * Real SSE Streaming endpoint powered by Gemini `generateContentStream()`.
 * Emits genuine token deltas as Gemini generates them (zero artificial post-split chunking).
 * Events: `phase`, `action`, `delta`, `done`, `error`.
 */
export async function POST(req: NextRequest) {
  const encoder = new TextEncoder();

  const stream = new ReadableStream({
    async start(controller) {
      const emit = (event: string, data: Record<string, unknown>) => {
        controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
      };

      try {
        if (!isTrustedOrigin(req)) {
          emit('error', { status: 403, message: 'Origem não autorizada.' });
          controller.close();
          return;
        }

        const body = (await req.json()) as {
          message?: string;
          state?: unknown;
          history?: Array<{ role: 'user' | 'guto'; content: string }>;
          activeTab?: AppTab;
          allowWebSearch?: boolean;
        };

        const message = typeof body.message === 'string' ? body.message.trim() : '';
        if (!message) {
          emit('error', { message: 'Mensagem vazia.' });
          controller.close();
          return;
        }

        const validated = validateGutoStateSnapshot(body.state);
        if (!validated) {
          emit('error', { message: 'Estado da Dupla inválido.' });
          controller.close();
          return;
        }

        const userId = validated.access.userId;
        const session = await resolveRequestSession(req);
        const access = authorizeStudentAccess(session, userId);
        if (!access.allowed) {
          emit('error', { status: access.status, message: access.reason ?? 'Acesso não autorizado.' });
          controller.close();
          return;
        }

        const ai = getGeminiServerClient();
        if (!ai) {
          emit('error', { message: 'Chave Gemini indisponível no servidor.' });
          controller.close();
          return;
        }

        emit('phase', { status: 'thinking', startedAt: Date.now() });

        const serverState = await serverFileGutoRepository.load(userId);
        const reconciled = reconcileClientStateWithServer(serverState, validated);
        if (reconciled.conflict) {
          emit('error', { conflict: true, message: reconciled.reason });
          controller.close();
          return;
        }

        const baseState = reconciled.authoritativeState;
        const city = baseState.activation.calibration.city?.trim() ?? '';
        const runner = createGeminiModelRunner(ai);
        const streamStartedAt = Date.now();
        let firstDeltaAt: number | null = null;
        let streamedChunks = 0;

        const result = await runGutoTurn({
          state: baseState,
          userMessage: message,
          history: body.history,
          modelRunner: runner,
          embeddingClient: ai,
          activeTab: body.activeTab,
          allowWebSearch: Boolean(body.allowWebSearch),
          resolveLiveWeather: city
            ? () => fetchLocalWeatherForCity(city, baseState.activation.calibration.country)
            : undefined,
          onToolAction: (action) => {
            emit('action', {
              toolName: action.toolName,
              humanLabel: action.humanLabel,
              ok: action.ok,
              summary: action.summary,
            });
          },
          onTextDelta: (delta) => {
            if (!delta) return;
            if (firstDeltaAt === null) {
              firstDeltaAt = Date.now();
              emit('phase', {
                status: 'streaming',
                ttftMs: firstDeltaAt - streamStartedAt,
              });
            }
            streamedChunks += 1;
            emit('delta', { text: delta, chunkIndex: streamedChunks, ts: Date.now() });
          },
        });

        const persistedState = await serverFileGutoRepository.saveWithRevisionCheck(
          userId,
          result.nextState,
          serverState?.revision,
        );

        // If the model produced a final fallback summary without streaming text deltas (e.g., pure tool summary)
        if (streamedChunks === 0 && result.reply) {
          emit('delta', { text: result.reply, chunkIndex: 1, ts: Date.now() });
          streamedChunks = 1;
        }

        emit('done', {
          reply: result.reply,
          nextState: persistedState,
          actions: result.actions,
          createdProposals: result.createdProposals,
          modelsUsed: result.modelsUsed,
          latencyMs: result.latencyMs,
          ttftMs: firstDeltaAt !== null ? firstDeltaAt - streamStartedAt : result.latencyMs,
          streamedChunks,
          trueTokenStreaming: true,
          persisted: true,
        });
      } catch (err) {
        emit('error', {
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
