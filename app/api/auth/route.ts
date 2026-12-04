import { NextRequest, NextResponse } from 'next/server';
import {
  authenticateLocalUser,
  registerLocalUser,
  SESSION_COOKIE_NAME,
  verifySessionToken,
  type LocalAuthRole,
} from '@/lib/guto-auth';

export const runtime = 'nodejs';

export async function GET(req: NextRequest) {
  const token = req.cookies.get(SESSION_COOKIE_NAME)?.value;
  const session = await verifySessionToken(token);
  if (!session) {
    return NextResponse.json({ authenticated: false, session: null });
  }
  return NextResponse.json({ authenticated: true, session });
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      action?: 'login' | 'register';
      email?: string;
      password?: string;
      name?: string;
      role?: LocalAuthRole;
      orgId?: string | null;
      linkedUserId?: string;
    };

    const email = typeof body.email === 'string' ? body.email.trim() : '';
    const password = typeof body.password === 'string' ? body.password : '';

    if (body.action === 'register') {
      const created = await registerLocalUser({
        email,
        password,
        name: typeof body.name === 'string' ? body.name : email.split('@')[0] || 'Usuário',
        role: body.role ?? 'individual',
        orgId: body.orgId ?? null,
        linkedUserId: body.linkedUserId,
      });

      const res = NextResponse.json({ ok: true, user: created.user });
      res.cookies.set(SESSION_COOKIE_NAME, created.token, {
        httpOnly: true,
        sameSite: 'lax',
        path: '/',
        maxAge: 7 * 24 * 60 * 60,
      });
      return res;
    }

    const auth = await authenticateLocalUser(email, password);
    if (!auth) {
      return NextResponse.json(
        { ok: false, error: 'E-mail ou senha inválidos.' },
        { status: 401 },
      );
    }

    const res = NextResponse.json({ ok: true, user: auth.user });
    res.cookies.set(SESSION_COOKIE_NAME, auth.token, {
      httpOnly: true,
      sameSite: 'lax',
      path: '/',
      maxAge: 7 * 24 * 60 * 60,
    });
    return res;
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : 'Erro na autenticação.' },
      { status: 400 },
    );
  }
}

export async function DELETE() {
  const res = NextResponse.json({ ok: true });
  res.cookies.set(SESSION_COOKIE_NAME, '', {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    maxAge: 0,
  });
  return res;
}
