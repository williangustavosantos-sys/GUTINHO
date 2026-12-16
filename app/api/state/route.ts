import { NextRequest, NextResponse } from 'next/server';
import {
  authorizeStudentAccess,
  isTrustedOrigin,
  resolveRequestSession,
} from '@/lib/guto-auth';
import {
  CommandValidationError,
  executeAuthoritativeDuoCommand,
  parseStrictExpectedRevision,
  type DuoDomainCommand,
} from '@/lib/guto-commands';
import {
  reconcileClientStateWithServer,
  validateGutoStateSnapshot,
} from '@/lib/guto-engine';
import {
  IdempotencyConflictError,
  RevisionConflictError,
  serverFileGutoRepository,
} from '@/lib/guto-storage';
import { advanceStateToDate } from '@/lib/guto-engine';
import { operationalDayKey } from '@/lib/guto-time-and-bond';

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
    // Est.3 — Autoridade única: a virada do dia operacional (corte 04:00 no
    // fuso gravado do usuário) acontece NO SERVIDOR, também na leitura.
    // O cliente nunca mais avança a data por conta própria.
    if (loaded && loaded.activation.completed) {
      try {
        const opDay = operationalDayKey(new Date(), loaded.timezone);
        if (opDay > loaded.activeDate) {
          try {
            const rolled = await serverFileGutoRepository.saveWithRevisionCheck(
              userId,
              advanceStateToDate(loaded, opDay),
              loaded.revision,
            );
            return NextResponse.json({ state: rolled });
          } catch {
            const fresh = await serverFileGutoRepository.load(userId);
            if (fresh && fresh.activeDate >= opDay) {
              return NextResponse.json({ state: fresh });
            }
            if (fresh && fresh.activation.completed && opDay > fresh.activeDate) {
              const rolled = await serverFileGutoRepository.saveWithRevisionCheck(
                userId,
                advanceStateToDate(fresh, opDay),
                fresh.revision,
              );
              return NextResponse.json({ state: rolled });
            }
            return NextResponse.json({ state: fresh ?? loaded });
          }
        }
      } catch {
        // Falha na virada nunca bloqueia a leitura do estado oficial.
      }
    }
    return NextResponse.json({ state: loaded });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Falha ao carregar estado do servidor.';
    return NextResponse.json({ state: null, error: message }, { status: 500 });
  }
}

/**
 * POST /api/state — Caminho autoritativo único para mutações de domínio da Dupla originadas na UI.
 * Exige comando explícito (`command`), valida ator/permissão, lê a verdade oficial do PostgreSQL,
 * exige e aplica idempotência transacional (`idempotencyKey`), impõe política de concorrência do servidor
 * (nunca delegada ao cliente) e só confirma sucesso após gravação real.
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

    const actorId = session?.userId ?? userId;

    const validatedExpectedRevision = parseStrictExpectedRevision(body.expectedRevision);

    const outcome = await executeAuthoritativeDuoCommand({
      userId,
      actorId,
      command: body.command,
      expectedRevision: validatedExpectedRevision,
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
        originalResult: outcome.originalResult,
        state: outcome.state,
        xpAwarded: outcome.xpAwarded,
        message: outcome.message,
        error: outcome.error,
        attempts: outcome.attempts,
      },
      { status: outcome.ok ? 200 : 422 },
    );
  } catch (err: unknown) {
    if (err instanceof CommandValidationError) {
      return NextResponse.json(
        {
          ok: false,
          validationError: true,
          persisted: false,
          error: err.message,
        },
        { status: err.status },
      );
    }
    if (err instanceof IdempotencyConflictError) {
      return NextResponse.json(
        {
          ok: false,
          conflict: true,
          idempotencyConflict: true,
          persisted: false,
          error: err.message,
          serverState: err.serverState,
        },
        { status: 409 },
      );
    }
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
