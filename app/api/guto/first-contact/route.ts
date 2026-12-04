import { NextRequest, NextResponse } from 'next/server';
import { getGeminiServerClient } from '@/lib/gemini-server';
import { createGeminiModelRunner, generateFirstContactGreeting } from '@/lib/guto-agent';
import { completeActivationPacto, validateGutoStateSnapshot } from '@/lib/guto-engine';
import { serverFileGutoRepository } from '@/lib/guto-storage';

export const runtime = 'nodejs';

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

    const ai = getGeminiServerClient();
    if (!ai) {
      const fallbackState = completeActivationPacto(validated);
      const persisted = await serverFileGutoRepository.save(
        fallbackState.access.userId,
        fallbackState,
      );
      return NextResponse.json({
        ok: true,
        greeting: fallbackState.messages[0]?.content ?? '',
        usedGemini: false,
        nextState: persisted,
      });
    }

    const runner = createGeminiModelRunner(ai);
    const generated = await generateFirstContactGreeting({
      state: validated,
      modelRunner: runner,
    });
    const finalizedState = completeActivationPacto(validated, generated.reply);
    const persisted = await serverFileGutoRepository.save(
      finalizedState.access.userId,
      finalizedState,
    );

    return NextResponse.json({
      ok: true,
      greeting: generated.reply,
      usedGemini: true,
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
