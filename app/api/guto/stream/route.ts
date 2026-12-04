import { NextRequest } from 'next/server';
import { getGeminiServerClient } from '@/lib/gemini-server';
import { createGeminiModelRunner, runGutoTurn } from '@/lib/guto-agent';
import {
  reconcileClientStateWithServer,
  validateGutoStateSnapshot,
} from '@/lib/guto-engine';
import { serverFileGutoRepository } from '@/lib/guto-storage';
import { fetchLocalWeatherForCity } from '@/lib/guto-weather';
import type { AppTab } from '@/lib/guto-types';

export const runtime = 'nodejs';

/**
 * SSE Streaming endpoint for instant responsive chat feedback.
 * Emits structured SSE events: `phase`, `action`, `delta`, `done`, `error`.
 */
export async function POST(req: NextRequest) {
  const encoder = new TextEncoder();

  const stream = new ReadableStream({
    async start(controller) {
      const emit = (event: string, data: Record<string, unknown>) => {
        controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
      };

      try {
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

        const ai = getGeminiServerClient();
        if (!ai) {
          emit('error', { message: 'Chave Gemini indisponível no servidor.' });
          controller.close();
          return;
        }

        emit('phase', { status: 'thinking' });

        const userId = validated.access.userId;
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
        });

        for (const action of result.actions) {
          emit('action', {
            toolName: action.toolName,
            humanLabel: action.humanLabel,
            ok: action.ok,
            summary: action.summary,
          });
        }

        const persistedState = await serverFileGutoRepository.saveWithRevisionCheck(
          userId,
          result.nextState,
          serverState?.revision,
        );

        // Stream reply chunks smoothly so UI displays progressive text immediately
        const words = result.reply.split(/(\s+)/);
        let chunk = '';
        for (let i = 0; i < words.length; i += 1) {
          chunk += words[i];
          if (chunk.length >= 24 || i === words.length - 1) {
            emit('delta', { text: chunk });
            chunk = '';
          }
        }

        emit('done', {
          reply: result.reply,
          nextState: persistedState,
          actions: result.actions,
          createdProposals: result.createdProposals,
          modelsUsed: result.modelsUsed,
          latencyMs: result.latencyMs,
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
