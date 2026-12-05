import { NextRequest, NextResponse } from 'next/server';
import { getSchedulerStatus, runServerProactiveSweep } from '@/lib/guto-scheduler';

export const runtime = 'nodejs';

export async function GET() {
  return NextResponse.json({
    ok: true,
    scheduler: getSchedulerStatus(),
  });
}

/**
 * Dispara a varredura proativa do lado do servidor (mesmo motor executado pelo agendador contínuo em instrumentation.ts).
 * Roda virada operacional das 04:00 no fuso local, atualiza Missão/compromissos/ciclo relacional,
 * avalia gatilhos determinísticos ($0) e só aciona Gemini + Web Push VAPID quando há sinal real inédito.
 */
export async function POST(req: NextRequest) {
  try {
    let enforceQuietHours = false;
    try {
      const body = (await req.json()) as { enforceQuietHours?: boolean };
      if (typeof body?.enforceQuietHours === 'boolean') {
        enforceQuietHours = body.enforceQuietHours;
      }
    } catch {
      // Optional empty body
    }

    const summary = await runServerProactiveSweep({
      triggerSource: 'manual_api',
      enforceQuietHours,
    });

    return NextResponse.json({
      ...summary,
      scheduler: getSchedulerStatus(),
    });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : 'Erro na varredura proativa.' },
      { status: 500 },
    );
  }
}
