import { NextResponse } from 'next/server';
import { getGeminiServerClient } from '@/lib/gemini-server';
import { createGeminiModelRunner, runProactiveCheck } from '@/lib/guto-agent';
import { serverFileGutoRepository } from '@/lib/guto-storage';
import { sendWebPushToUser } from '@/lib/guto-webpush';

export const runtime = 'nodejs';

/**
 * Varredura proativa do lado do servidor (pronta para ser disparada por cron externo/Cloud Scheduler).
 * Estágio 1 determinístico custa $0 por Dupla sem gatilho novo; Gemini só entra quando há sinal real inédito.
 * Quando GUTO decide falar, grava no outbox persistido E tenta entrega real via Web Push VAPID.
 */
export async function POST() {
  try {
    const userIds = await serverFileGutoRepository.listAllUserIds();
    const ai = getGeminiServerClient();
    const runner = ai ? createGeminiModelRunner(ai) : null;

    const results: Array<{
      userId: string;
      decision: 'contacted' | 'silent' | 'skipped';
      triggersCount: number;
      llmCalled: boolean;
      messagePreview?: string;
      webPushDelivered: number;
      webPushAttempted: number;
      reason?: string;
    }> = [];

    let contacted = 0;
    let silent = 0;
    let queuedPushCount = 0;
    let totalPushDelivered = 0;

    for (const userId of userIds) {
      const state = await serverFileGutoRepository.load(userId);
      if (!state || !state.activation.completed) {
        results.push({
          userId,
          decision: 'skipped',
          triggersCount: 0,
          llmCalled: false,
          webPushDelivered: 0,
          webPushAttempted: 0,
          reason: 'Ativação ainda não concluída.',
        });
        continue;
      }

      const check = await runProactiveCheck({
        state,
        modelRunner: runner,
      });

      let webPushDelivered = 0;
      let webPushAttempted = 0;

      if (check.contacted && check.proactiveMessage) {
        const pushRes = await sendWebPushToUser(userId, {
          title: `GUTO & ${state.settings.userName}`,
          body: check.proactiveMessage.content.slice(0, 180),
          url: '/',
          tag: `guto-${state.activeDate}`,
        });
        webPushDelivered = pushRes.delivered;
        webPushAttempted = pushRes.attempted;
        totalPushDelivered += pushRes.delivered;

        if (pushRes.delivered > 0 && check.nextState.proactive.queuedPushOutbox?.length) {
          check.nextState.proactive.queuedPushOutbox[0].delivered = true;
        }
      }

      if (check.contacted || check.triggersEvaluated.length > 0) {
        await serverFileGutoRepository.save(userId, check.nextState);
      }
      if (check.contacted) {
        contacted += 1;
      } else {
        silent += 1;
      }
      queuedPushCount += check.nextState.proactive.queuedPushOutbox?.length ?? 0;

      results.push({
        userId,
        decision: check.contacted ? 'contacted' : 'silent',
        triggersCount: check.triggersEvaluated.length,
        llmCalled: check.aiCallsCount > 0,
        messagePreview: check.proactiveMessage?.content.slice(0, 140),
        webPushDelivered,
        webPushAttempted,
        reason: check.silenceReason,
      });
    }

    return NextResponse.json({
      ok: true,
      evaluated: results.length,
      contacted,
      silent,
      queuedPushCount,
      totalPushDelivered,
      pushDeliveryMode: 'web_push_vapid_and_persisted_outbox',
      results,
    });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : 'Erro na varredura proativa.' },
      { status: 500 },
    );
  }
}

