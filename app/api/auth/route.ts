import { NextRequest, NextResponse } from 'next/server';
import {
  authenticateLocalUser,
  bootstrapFirstAdmin,
  buildSessionCookieOptions,
  hasAnyRegisteredUsers,
  isTrustedOrigin,
  registerLocalUser,
  resolveRequestSession,
  SESSION_COOKIE_NAME,
  type LocalAuthRole,
} from '@/lib/guto-auth';

export const runtime = 'nodejs';

export async function GET(req: NextRequest) {
  const [session, hasUsers] = await Promise.all([
    resolveRequestSession(req),
    hasAnyRegisteredUsers(),
  ]);
  if (!session) {
    return NextResponse.json({
      authenticated: false,
      session: null,
      needsBootstrap: !hasUsers,
    });
  }
  return NextResponse.json({
    authenticated: true,
    session,
    needsBootstrap: !hasUsers,
  });
}

export async function POST(req: NextRequest) {
  try {
    if (!isTrustedOrigin(req)) {
      return NextResponse.json({ ok: false, error: 'Origem não autorizada.' }, { status: 403 });
    }

    const body = (await req.json()) as {
      action?: 'login' | 'register' | 'bootstrap_admin' | 'provision_staff';
      email?: string;
      password?: string;
      name?: string;
      role?: LocalAuthRole;
      orgId?: string | null;
      linkedUserId?: string;
    };

    const email = typeof body.email === 'string' ? body.email.trim() : '';
    const password = typeof body.password === 'string' ? body.password : '';

    if (body.action === 'bootstrap_admin') {
      const created = await bootstrapFirstAdmin({
        email,
        password,
        name: typeof body.name === 'string' ? body.name : 'Admin GUTO',
      });
      const res = NextResponse.json({ ok: true, user: created.user, token: created.token });
      res.cookies.set(SESSION_COOKIE_NAME, created.token, buildSessionCookieOptions());
      return res;
    }

    if (body.action === 'provision_staff') {
      const session = await resolveRequestSession(req);
      if (!session || (session.role !== 'admin' && session.role !== 'empresa')) {
        return NextResponse.json(
          { ok: false, error: 'Apenas Admin ou Empresa podem provisionar contas de equipe.' },
          { status: 403 },
        );
      }
      const requestedRole: LocalAuthRole =
        body.role === 'empresa' || body.role === 'coach' || body.role === 'admin'
          ? body.role
          : 'coach';
      if (session.role === 'empresa' && requestedRole !== 'coach') {
        return NextResponse.json(
          { ok: false, error: 'Perfil Empresa pode provisionar apenas contas de Coach da sua organização.' },
          { status: 403 },
        );
      }
      const orgId =
        session.role === 'empresa' ? session.orgId : (body.orgId ?? null);
      const created = await registerLocalUser({
        email,
        password,
        name: typeof body.name === 'string' ? body.name : email.split('@')[0] || 'Equipe',
        role: requestedRole,
        orgId,
        linkedUserId: body.linkedUserId,
      });
      // Do NOT overwrite the caller's session cookie when provisioning another staff account
      return NextResponse.json({ ok: true, user: created.user });
    }

    if (body.action === 'register') {
      // Self-registration only creates individual/aluno accounts (never escalates to admin/empresa/coach)
      const safeRole: LocalAuthRole = body.role === 'aluno' ? 'aluno' : 'individual';
      const created = await registerLocalUser({
        email,
        password,
        name: typeof body.name === 'string' ? body.name : email.split('@')[0] || 'Usuário',
        role: safeRole,
        orgId: safeRole === 'aluno' ? (body.orgId ?? null) : null,
        linkedUserId: body.linkedUserId,
      });

      const res = NextResponse.json({ ok: true, user: created.user, token: created.token });
      res.cookies.set(SESSION_COOKIE_NAME, created.token, buildSessionCookieOptions());
      return res;
    }

    const auth = await authenticateLocalUser(email, password);
    if (!auth) {
      return NextResponse.json(
        { ok: false, error: 'E-mail ou senha inválidos.' },
        { status: 401 },
      );
    }

    const res = NextResponse.json({ ok: true, user: auth.user, token: auth.token });
    res.cookies.set(SESSION_COOKIE_NAME, auth.token, buildSessionCookieOptions());
    return res;
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : 'Erro na autenticação.' },
      { status: 400 },
    );
  }
}

export async function DELETE(req: NextRequest) {
  if (!isTrustedOrigin(req)) {
    return NextResponse.json({ ok: false, error: 'Origem não autorizada.' }, { status: 403 });
  }
  const res = NextResponse.json({ ok: true });
  res.cookies.set(SESSION_COOKIE_NAME, '', buildSessionCookieOptions(0));
  return res;
}
