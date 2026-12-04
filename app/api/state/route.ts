import { NextRequest, NextResponse } from 'next/server';
import {
  reconcileClientStateWithServer,
  validateGutoStateSnapshot,
} from '@/lib/guto-engine';
import { RevisionConflictError, serverFileGutoRepository } from '@/lib/guto-storage';

export async function GET(req: NextRequest) {
  try {
    const userId = req.nextUrl.searchParams.get('userId') ?? 'local-demo-lucas';
    const loaded = await serverFileGutoRepository.load(userId);
    return NextResponse.json({ state: loaded });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Falha ao carregar estado do servidor.';
    return NextResponse.json({ state: null, error: message }, { status: 500 });
  }
}

export async function PUT(req: NextRequest) {
  try {
    const body = (await req.json()) as { state?: unknown };
    const validated = validateGutoStateSnapshot(body.state);
    if (!validated) {
      return NextResponse.json({ error: 'Estado inválido para persistência.' }, { status: 400 });
    }

    const userId = validated.access.userId;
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
