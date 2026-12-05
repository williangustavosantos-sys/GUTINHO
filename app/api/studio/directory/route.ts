import { NextRequest, NextResponse } from 'next/server';
import {
  authorizeStudioRole,
  isTrustedOrigin,
  resolveRequestSession,
} from '@/lib/guto-auth';
import {
  createStudioCoach,
  createStudioOrganization,
  createStudioStudent,
  getStudioDirectory,
} from '@/lib/guto-studio';
import type { AppLanguage } from '@/lib/guto-types';

export const runtime = 'nodejs';

export async function GET(req: NextRequest) {
  try {
    const session = await resolveRequestSession(req);
    const access = authorizeStudioRole(session, ['admin', 'empresa', 'coach']);
    if (!access.allowed) {
      return NextResponse.json({ ok: false, error: access.reason }, { status: access.status });
    }

    const directory = await getStudioDirectory();
    return NextResponse.json({ ok: true, directory });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : 'Erro ao carregar diretório do estúdio.' },
      { status: 500 },
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    if (!isTrustedOrigin(req)) {
      return NextResponse.json({ ok: false, error: 'Origem não autorizada.' }, { status: 403 });
    }

    const session = await resolveRequestSession(req);
    const body = (await req.json()) as Record<string, unknown>;
    const action = typeof body.action === 'string' ? body.action : '';

    if (action === 'create_organization') {
      const access = authorizeStudioRole(session, ['admin']);
      if (!access.allowed) {
        return NextResponse.json({ ok: false, error: access.reason }, { status: access.status });
      }
      const name = typeof body.name === 'string' ? body.name : '';
      const city = typeof body.city === 'string' ? body.city : '';
      const country = typeof body.country === 'string' ? body.country : '';
      const organization = await createStudioOrganization({ name, city, country });
      const directory = await getStudioDirectory();
      return NextResponse.json({ ok: true, organization, directory }, { status: 201 });
    }

    if (action === 'create_coach') {
      const access = authorizeStudioRole(session, ['admin', 'empresa']);
      if (!access.allowed) {
        return NextResponse.json({ ok: false, error: access.reason }, { status: access.status });
      }
      const organizationId = typeof body.organizationId === 'string' ? body.organizationId : '';
      const name = typeof body.name === 'string' ? body.name : '';
      const email = typeof body.email === 'string' ? body.email : '';
      const specialty = typeof body.specialty === 'string' ? body.specialty : undefined;
      const coach = await createStudioCoach({ organizationId, name, email, specialty });
      const directory = await getStudioDirectory();
      return NextResponse.json({ ok: true, coach, directory }, { status: 201 });
    }

    if (action === 'create_student') {
      const access = authorizeStudioRole(session, ['admin', 'empresa', 'coach']);
      if (!access.allowed) {
        return NextResponse.json({ ok: false, error: access.reason }, { status: access.status });
      }
      const organizationId = typeof body.organizationId === 'string' ? body.organizationId : '';
      const coachId = typeof body.coachId === 'string' ? body.coachId : '';
      const name = typeof body.name === 'string' ? body.name : '';
      const email = typeof body.email === 'string' ? body.email : '';
      const rawLang = typeof body.language === 'string' ? body.language : undefined;
      const language: AppLanguage | undefined =
        rawLang === 'pt-BR' || rawLang === 'it-IT' || rawLang === 'en-US' ? rawLang : undefined;
      const activeDate =
        typeof body.activeDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.activeDate)
          ? body.activeDate
          : undefined;

      const created = await createStudioStudent({
        organizationId,
        coachId,
        name,
        email,
        language,
        activeDate,
      });
      const directory = await getStudioDirectory();
      return NextResponse.json(
        {
          ok: true,
          student: created.student,
          inviteCode: created.student.inviteCode,
          userId: created.student.userId,
          directory,
        },
        { status: 201 },
      );
    }

    return NextResponse.json(
      { ok: false, error: 'Ação inválida. Use create_organization, create_coach ou create_student.' },
      { status: 400 },
    );
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : 'Erro ao processar cadastro do estúdio.' },
      { status: 400 },
    );
  }
}
