import { NextRequest, NextResponse } from 'next/server';
import {
  authorizeStudentAccess,
  isTrustedOrigin,
  resolveRequestSession,
} from '@/lib/guto-auth';
import {
  executeAuthoritativeDuoCommand,
  type DuoDomainCommand,
} from '@/lib/guto-commands';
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

/**
 * POST /api/state — Caminho autoritativo único para mutações de domínio da Dupla originadas na UI.
 * Exige comando explícito (`command`), valida ator/permissão, lê a verdade oficial do PostgreSQL,
 * aplica idempotência (`idempotencyKey`), controla concorrência otimista (`expectedRevision`)
 * com releitura e reavaliação em caso de conflito, e só confirma sucesso após gravação real.
 */
export async function POST(req: NextRequest) {
  try {
    if (!isTrustedOrigin(req)) {
      return NextResponse.json(
        { ok: false, persisted: false, error: 'Origem não autorizada.' },
        { status: 403 },
      );
    }

    const body = (await req.json()) as {
      userId?: string;
      command?: DuoDomainCommand;
      expectedRevision?: number;
      rejectInitialStaleRevision?: boolean;
      idempotencyKey?: string;
      operationalDate?: string;
    };

    const session = await resolveRequestSession(req);
    const userId =
      typeof body.userId === 'string' && body.userId.trim()
        ? body.userId.trim()
        : session?.userId ?? '';

    if (!userId) {
      return NextResponse.json(
        { ok: false, persisted: false, error: 'userId obrigatório para comando da Dupla.' },
        { status: 400 },
      );
    }

    const access = authorizeStudentAccess(session, userId);
    if (!access.allowed) {
      return NextResponse.json(
        { ok: false, persisted: false, error: access.reason },
        { status: access.status },
      );
    }

    if (!body.command || typeof body.command !== 'object' || typeof body.command.type !== 'string') {
      return NextResponse.json(
        { ok: false, persisted: false, error: 'Comando de domínio inválido ou ausente.' },
        { status: 400 },
      );
    }

    const outcome = await executeAuthoritativeDuoCommand({
      userId,
      command: body.command,
      expectedRevision:
        typeof body.expectedRevision === 'number' ? body.expectedRevision : undefined,
      rejectInitialStaleRevision:
        typeof body.rejectInitialStaleRevision === 'boolean'
          ? body.rejectInitialStaleRevision
          : undefined,
      idempotencyKey:
        typeof body.idempotencyKey === 'string' ? body.idempotencyKey : undefined,
      operationalDate:
        typeof body.operationalDate === 'string' ? body.operationalDate : undefined,
    });

    return NextResponse.json(
      {
        ok: outcome.ok,
        persisted: outcome.persisted,
        idempotentReplay: Boolean(outcome.idempotentReplay),
        state: outcome.state,
        xpAwarded: outcome.xpAwarded,
        message: outcome.message,
        error: outcome.error,
        attempts: outcome.attempts,
      },
      { status: outcome.ok ? 200 : 422 },
    );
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
    const message = err instanceof Error ? err.message : 'Falha ao executar comando no servidor.';
    return NextResponse.json({ ok: false, persisted: false, error: message }, { status: 500 });
  }
}

/**
 * PUT /api/state — Compatibilidade restrita para preferências de interface / semeadura inicial.
 * NUNCA aceita sobrescrita arbitrária de domínios pertencentes ao servidor (reconcileClientStateWithServer
 * parte estritamente do `serverState` quando a Dupla já existe no PostgreSQL).
 */
export async function PUT(req: NextRequest) {
  try {
    if (!isTrustedOrigin(req)) {
      return NextResponse.json(
        { ok: false, persisted: false, error: 'Origem não autorizada.' },
        { status: 403 },
      );
    }

    const body = (await req.json()) as { state?: unknown };
    const validated = validateGutoStateSnapshot(body.state);
    if (!validated) {
      return NextResponse.json(
        { ok: false, persisted: false, error: 'Estado inválido para persistência.' },
        { status: 400 },
      );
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
          persisted: false,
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
          persisted: false,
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
