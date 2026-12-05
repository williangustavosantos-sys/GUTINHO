import { NextRequest, NextResponse } from 'next/server';
import { getGeminiServerClient } from '@/lib/gemini-server';
import { createGeminiModelRunner, runProactiveCheck } from '@/lib/guto-agent';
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
import { fetchLocalWeatherForCity } from '@/lib/guto-weather';

export async function POST(req: NextRequest) {
  try {
    if (!isTrustedOrigin(req)) {
      return NextResponse.json({ error: 'Origem não autorizada.' }, { status: 403 });
    }

    const body = (await req.json()) as { state?: unknown };
    const validatedClientState = validateGutoStateSnapshot(body.state);
    if (!validatedClientState) {
      return NextResponse.json({ error: 'Estado inválido.' }, { status: 400 });
    }

    const userId = validatedClientState.access.userId;
    const session = await resolveRequestSession(req);
    const access = authorizeStudentAccess(session, userId);
    if (!access.allowed) {
      return NextResponse.json({ error: access.reason }, { status: access.status });
    }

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
    const ai = getGeminiServerClient();
    const runner = ai ? createGeminiModelRunner(ai) : null;

    const city = baseState.activation.calibration.city?.trim() ?? '';
    const weather = city
      ? await fetchLocalWeatherForCity(city, baseState.activation.calibration.country)
      : null;

    const result = await runProactiveCheck({
      state: baseState,
      modelRunner: runner,
      weather,
    });

    // Persiste tanto contato quanto silêncio avaliado (deduplicação sobrevive a reinícios!)
    let persistedState = result.nextState;
    let persisted = false;
    if (result.contacted || result.triggersEvaluated.length > 0) {
      persistedState = await serverFileGutoRepository.saveWithRevisionCheck(
        userId,
        result.nextState,
        serverState?.revision,
      );
      persisted = true;
    }

    return NextResponse.json({
      ...result,
      decision: result.contacted ? 'contacted' : 'silent',
      nextState: persistedState,
      persisted,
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
        { error: 'Limite momentâneo de requisições do Gemini atingido ao avaliar proatividade.' },
        { status: 429 },
      );
    }
    if (raw.includes('503') || raw.includes('UNAVAILABLE')) {
      return NextResponse.json(
        { error: 'Gemini momentaneamente indisponível ao avaliar proatividade.' },
        { status: 503 },
      );
    }
    const message = raw || 'Erro ao avaliar proatividade do GUTO.';
    return NextResponse.json({ ok: false, persisted: false, error: message }, { status: 500 });
  }
}
