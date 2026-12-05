import { NextRequest, NextResponse } from 'next/server';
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

export async function GET(req: NextRequest) {
  try {
    const userId = req.nextUrl.searchParams.get('userId') ?? 'local-demo-lucas';
    const session = await resolveRequestSession(req);
    const access = authorizeStudentAccess(session, userId);
    if (!access.allowed) {
      return NextResponse.json(
        { state: null, error: access.reason },
        { status: access.status },
      );
    }

    const loaded = await serverFileGutoRepository.load(userId);
    return NextResponse.json({ state: loaded });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Falha ao carregar estado do servidor.';
    return NextResponse.json({ state: null, error: message }, { status: 500 });
  }
}

export async function PUT(req: NextRequest) {
  try {
    if (!isTrustedOrigin(req)) {
      return NextResponse.json({ ok: false, error: 'Origem não autorizada.' }, { status: 403 });
    }

    const body = (await req.json()) as { state?: unknown };
    const validated = validateGutoStateSnapshot(body.state);
    if (!validated) {
      return NextResponse.json({ error: 'Estado inválido para persistência.' }, { status: 400 });
    }

    const userId = validated.access.userId;
    const session = await resolveRequestSession(req);
    const access = authorizeStudentAccess(session, userId);
    if (!access.allowed) {
      return NextResponse.json(
        { ok: false, persisted: false, error: access.reason },
        { status: access.status },
      );
    }

    const serverState = await serverFileGutoRepository.load(userId);
    const reconciled = reconcileClientStateWithServer(serverState, validated);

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

    const saved = await serverFileGutoRepository.saveWithRevisionCheck(
      userId,
      reconciled.authoritativeState,
      serverState?.revision,
    );

    return NextResponse.json({
      ok: true,
      persisted: true,
      state: saved,
      tamperingRejected: Boolean(reconciled.tamperingRejected),
      warning: reconciled.reason,
    });
  } catch (err: unknown) {
    if (err instanceof RevisionConflictError) {
      return NextResponse.json(
        {
          ok: false,
          conflict: true,
          error: err.message,
          serverState: err.serverState,
        },
        { status: 409 },
      );
    }
    const message = err instanceof Error ? err.message : 'Falha ao salvar estado no servidor.';
    return NextResponse.json({ ok: false, persisted: false, error: message }, { status: 500 });
  }
}
