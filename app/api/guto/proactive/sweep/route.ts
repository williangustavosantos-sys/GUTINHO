import { NextRequest, NextResponse } from 'next/server';
import { resolveRequestSession } from '@/lib/guto-auth';
import { getSchedulerStatus, runServerProactiveSweep } from '@/lib/guto-scheduler';
import { evaluateProactiveSweepAuthorization } from '@/lib/guto-scheduler-auth';

export const runtime = 'nodejs';

async function authorizeRequest(req: NextRequest) {
  const session = await resolveRequestSession(req).catch(() => null);
  return evaluateProactiveSweepAuthorization({
    headers: {
      schedulerSecretHeader: req.headers.get('x-guto-scheduler-secret'),
      authorizationHeader: req.headers.get('authorization'),
      cloudSchedulerHeader: req.headers.get('x-cloudscheduler'),
    },
    session,
  });
}

export async function GET(req: NextRequest) {
  const auth = await authorizeRequest(req);
  if (!auth.authorized) {
    return NextResponse.json(
      { ok: false, error: auth.reason ?? 'Não autorizado.' },
      { status: auth.status },
    );
  }

  return NextResponse.json({
    ok: true,
    authMode: auth.mode,
    scheduler: await getSchedulerStatus(),
  });
}

/**
 * Endpoint autenticado de varredura proativa, consolidação cognitiva e revisão REM.
 * Aceita exclusivamente:
 * - Cloud Scheduler autenticado (`X-Guto-Scheduler-Secret` / `Bearer <GUTO_SCHEDULER_SECRET>` ou OIDC SA)
 * - Sessão autenticada de Admin
 *
 * Garantias operacionais:
 * - Silêncio noturno ativado por padrão em execuções agendadas (override manual apenas para Admin)
 * - Deduplicação persistente (`handledTriggerKeys`)
 * - Reserva persistente `MEANT` antes de chamar Gemini
 * - Proteção contra concorrência via trava distribuída no PostgreSQL (`scheduler_locks`)
 */
export async function POST(req: NextRequest) {
  try {
    const auth = await authorizeRequest(req);
    if (!auth.authorized) {
      return NextResponse.json(
        { ok: false, error: auth.reason ?? 'Não autorizado.' },
        { status: auth.status },
      );
    }

    let enforceQuietHours = true;
    let fetchWeather = true;
    let runCognitiveConsolidation = true;
    try {
      const body = (await req.json()) as {
        enforceQuietHours?: boolean;
        fetchWeather?: boolean;
        runCognitiveConsolidation?: boolean;
      };
      // Cloud Scheduler ALWAYS enforces quiet hours; only authenticated Admin may explicitly override
      if (auth.mode === 'admin_session' && typeof body?.enforceQuietHours === 'boolean') {
        enforceQuietHours = body.enforceQuietHours;
      }
      if (typeof body?.fetchWeather === 'boolean') {
        fetchWeather = body.fetchWeather;
      }
      if (typeof body?.runCognitiveConsolidation === 'boolean') {
        runCognitiveConsolidation = body.runCognitiveConsolidation;
      }
    } catch {
      // Optional empty body (standard Cloud Scheduler POST)
    }

    const summary = await runServerProactiveSweep({
      triggerSource: auth.triggerSource ?? 'cloud_scheduler',
      enforceQuietHours,
      fetchWeather,
      runCognitiveConsolidation,
    });

    return NextResponse.json(
      {
        ...summary,
        authMode: auth.mode,
        scheduler: await getSchedulerStatus(),
      },
      { status: summary.skipped ? 202 : 200 },
    );
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : 'Erro na varredura proativa.' },
      { status: 500 },
    );
  }
}
