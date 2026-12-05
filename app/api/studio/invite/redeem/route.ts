import { NextRequest, NextResponse } from 'next/server';
import {
  buildSessionCookieOptions,
  SESSION_COOKIE_NAME,
  signSessionToken,
} from '@/lib/guto-auth';
import { redeemInviteCode } from '@/lib/guto-studio';
import type { AppLanguage } from '@/lib/guto-types';

export const runtime = 'nodejs';

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as Record<string, unknown>;
    const inviteCode = typeof body.inviteCode === 'string' ? body.inviteCode : '';
    const email = typeof body.email === 'string' ? body.email : '';
    const rawLang = typeof body.language === 'string' ? body.language : 'pt-BR';
    const language: AppLanguage =
      rawLang === 'it-IT' || rawLang === 'en-US' ? rawLang : 'pt-BR';
    const activeDate =
      typeof body.activeDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.activeDate)
        ? body.activeDate
        : undefined;

    const result = await redeemInviteCode({ inviteCode, email, language, activeDate });
    if (!result.ok) {
      return NextResponse.json({ ok: false, error: result.error }, { status: 404 });
    }

    const userId = result.state.access.userId;
    const role = result.isStudio ? 'aluno' : 'individual';
    const sessionToken = await signSessionToken({
      userId,
      email: (email || result.state.activation.inviteEmail || `${userId}@guto.local`)
        .trim()
        .toLowerCase(),
      name: result.state.settings.userName || 'Dupla GUTO',
      role,
      orgId: result.state.access.tenantId ?? null,
      linkedUserId: userId,
      exp: Date.now() + 7 * 24 * 60 * 60 * 1000,
    });

    const res = NextResponse.json({
      ok: true,
      state: result.state,
      organizationName: result.organizationName,
      coachName: result.coachName,
      isStudio: result.isStudio,
    });
    res.cookies.set(SESSION_COOKIE_NAME, sessionToken, buildSessionCookieOptions());
    return res;
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : 'Erro ao validar convite.' },
      { status: 400 },
    );
  }
}
