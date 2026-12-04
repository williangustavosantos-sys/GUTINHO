import { NextRequest, NextResponse } from 'next/server';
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

    return NextResponse.json({
      ok: true,
      state: result.state,
      organizationName: result.organizationName,
      coachName: result.coachName,
      isStudio: result.isStudio,
    });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : 'Erro ao validar convite.' },
      { status: 400 },
    );
  }
}
