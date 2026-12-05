import { NextRequest, NextResponse } from 'next/server';
import type { PushSubscription } from 'web-push';
import {
  authorizeStudentAccess,
  isTrustedOrigin,
  resolveRequestSession,
} from '@/lib/guto-auth';
import {
  getOrCreateVapidKeys,
  listPushSubscriptionsForUser,
  removePushSubscription,
  savePushSubscription,
} from '@/lib/guto-webpush';

export const runtime = 'nodejs';

export async function GET(req: NextRequest) {
  try {
    const userId = req.nextUrl.searchParams.get('userId')?.trim() || '';
    const vapid = await getOrCreateVapidKeys();
    if (userId) {
      const session = await resolveRequestSession(req);
      const access = authorizeStudentAccess(session, userId);
      if (!access.allowed) {
        return NextResponse.json({ ok: false, error: access.reason }, { status: access.status });
      }
    }
    const subs = userId ? await listPushSubscriptionsForUser(userId) : [];
    return NextResponse.json({
      ok: true,
      vapidPublicKey: vapid.publicKey,
      subscriptionsCount: subs.length,
    });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : 'Erro ao consultar Web Push.' },
      { status: 500 },
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    if (!isTrustedOrigin(req)) {
      return NextResponse.json({ ok: false, error: 'Origem não autorizada.' }, { status: 403 });
    }
    const body = (await req.json()) as {
      userId?: string;
      subscription?: PushSubscription;
    };
    const userId = body.userId?.trim();
    const subscription = body.subscription;

    if (!userId || !subscription?.endpoint || !subscription.keys?.p256dh || !subscription.keys?.auth) {
      return NextResponse.json(
        { ok: false, error: 'userId e subscription Web Push válidos são obrigatórios.' },
        { status: 400 },
      );
    }

    const session = await resolveRequestSession(req);
    const access = authorizeStudentAccess(session, userId);
    if (!access.allowed) {
      return NextResponse.json({ ok: false, error: access.reason }, { status: access.status });
    }

    const saved = await savePushSubscription(userId, subscription);
    return NextResponse.json({ ok: true, ...saved });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : 'Erro ao salvar subscription Web Push.' },
      { status: 500 },
    );
  }
}

export async function DELETE(req: NextRequest) {
  try {
    if (!isTrustedOrigin(req)) {
      return NextResponse.json({ ok: false, error: 'Origem não autorizada.' }, { status: 403 });
    }
    const body = (await req.json()) as { userId?: string; endpoint?: string };
    const userId = body.userId?.trim();
    const endpoint = body.endpoint?.trim();
    if (!userId || !endpoint) {
      return NextResponse.json(
        { ok: false, error: 'userId e endpoint são obrigatórios.' },
        { status: 400 },
      );
    }
    const session = await resolveRequestSession(req);
    const access = authorizeStudentAccess(session, userId);
    if (!access.allowed) {
      return NextResponse.json({ ok: false, error: access.reason }, { status: access.status });
    }

    const result = await removePushSubscription(userId, endpoint);
    return NextResponse.json({ ok: true, ...result });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : 'Erro ao remover subscription.' },
      { status: 500 },
    );
  }
}
