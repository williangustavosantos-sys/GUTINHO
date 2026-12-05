import { NextRequest, NextResponse } from 'next/server';
import {
  buildSessionCookieOptions,
  isTrustedOrigin,
  SESSION_COOKIE_NAME,
} from '@/lib/guto-auth';
import { redeemInviteCode } from '@/lib/guto-studio';
import type { AppLanguage } from '@/lib/guto-types';

export const runtime = 'nodejs';

export async function POST(req: NextRequest) {
  try {
    if (!isTrustedOrigin(req)) {
      return NextResponse.json({ ok: false, error: 'Origem não autorizada.' }, { status: 403 });
    }

    const body = (await req.json()) as Record<string, unknown>;
    const inviteCode = typeof body.inviteCode === 'string' ? body.inviteCode : '';
    const email = typeof body.email === 'string' ? body.email : '';
    const password = typeof body.password === 'string' ? body.password : '';
    const rawLang = typeof body.language === 'string' ? body.language : 'pt-BR';
    const language: AppLanguage =
      rawLang === 'it-IT' || rawLang === 'en-US' ? rawLang : 'pt-BR';
    const activeDate =
      typeof body.activeDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.activeDate)
        ? body.activeDate
        : undefined;

    const result = await redeemInviteCode({
      inviteCode,
      email,
      password,
      language,
      activeDate,
    });
    if (!result.ok) {
      return NextResponse.json({ ok: false, error: result.error }, { status: result.status });
    }

    const res = NextResponse.json({
      ok: true,
      state: result.state,
      organizationName: result.organizationName,
      coachName: result.coachName,
      isStudio: result.isStudio,
    });
    res.cookies.set(SESSION_COOKIE_NAME, result.sessionToken, buildSessionCookieOptions());
    return res;
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : 'Erro ao validar convite.' },
      { status: 400 },
    );
  }
}
