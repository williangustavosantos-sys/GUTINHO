import { NextRequest, NextResponse } from 'next/server';
import { getGutoIntelligence, isGutoBrainV2Enabled } from '@/lib/guto-intelligence';
import { runProactiveCheck } from '@/lib/guto-agent';
import { runProactiveCheckV2 } from '@/lib/guto-brain-v2';
import {
  authorizeStudentAccess,
  isTrustedOrigin,
  resolveRequestSession,
} from '@/lib/guto-auth';
import { runWithServerRevisionReevaluation } from '@/lib/guto-commands';
import { RevisionConflictError } from '@/lib/guto-storage';
import { fetchLocalWeatherForCity } from '@/lib/guto-weather';

export async function POST(req: NextRequest) {
  try {
    if (!isTrustedOrigin(req)) {
      return NextResponse.json({ ok: false, persisted: false, error: 'Origem não autorizada.' }, { status: 403 });
    }

    const body = (await req.json()) as {
      userId?: string;
      expectedRevision?: number;
      state?: { access?: { userId?: string }; revision?: number };
    };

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
      return NextResponse.json({ ok: false, persisted: false, error: access.reason }, { status: access.status });
    }

    const intelligence = getGutoIntelligence();
    const runner = intelligence ? intelligence.modelRunner : null;
    const expectedRevision =
      typeof body.expectedRevision === 'number'
        ? body.expectedRevision
        : typeof body.state?.revision === 'number'
          ? body.state.revision
          : undefined;

    const outcome = await runWithServerRevisionReevaluation<Awaited<ReturnType<typeof runProactiveCheck>>>({
      userId,
      expectedRevision,
      execute: async (officialServerState) => {
        const city = officialServerState.activation.calibration.city?.trim() ?? '';
        const weather = city
          ? await fetchLocalWeatherForCity(city, officialServerState.activation.calibration.country)
          : null;

        const result = isGutoBrainV2Enabled()
          ? await runProactiveCheckV2({
              state: officialServerState,
              decisionClient: intelligence ? intelligence.decisionClient : null,
              voiceRunner: intelligence ? intelligence.v2VoiceRunner : null,
              executorRunner: intelligence ? intelligence.v2ExecutorRunner : null,
              memoryPort: intelligence?.memoryPort,
              weather,
            })
          : await runProactiveCheck({
              state: officialServerState,
              modelRunner: runner,
              weather,
            });

        const shouldPersist = result.contacted || result.triggersEvaluated.length > 0;
        return {
          nextState: result.nextState,
          shouldPersist,
          result,
        };
      },
    });

    return NextResponse.json({
      ...outcome.result,
      decision: outcome.result.contacted ? 'contacted' : 'silent',
      nextState: outcome.state,
      persisted: outcome.persisted,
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
        { ok: false, persisted: false, error: 'Créditos da API do Gemini esgotados no projeto configurado ao avaliar proatividade.' },
        { status: 402 },
      );
    }
    if (raw.includes('429') || raw.includes('RESOURCE_EXHAUSTED')) {
      return NextResponse.json(
        { ok: false, persisted: false, error: 'Limite momentâneo de requisições do Gemini atingido ao avaliar proatividade.' },
        { status: 429 },
      );
    }
    if (raw.includes('503') || raw.includes('UNAVAILABLE')) {
      return NextResponse.json(
        { ok: false, persisted: false, error: 'Gemini momentaneamente indisponível ao avaliar proatividade.' },
        { status: 503 },
      );
    }
    const message = raw || 'Erro ao avaliar proatividade do GUTO.';
    return NextResponse.json({ ok: false, persisted: false, error: message }, { status: 500 });
  }
}
