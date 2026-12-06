import { NextRequest, NextResponse } from 'next/server';
import {
  authorizeStudioRole,
  isTrustedOrigin,
  resolveRequestSession,
  type AuthSessionPayload,
} from '@/lib/guto-auth';
import {
  createStudioCoach,
  createStudioOrganization,
  createStudioStudent,
  getStudioDirectory,
  resolveCoachRecordForSession,
} from '@/lib/guto-studio';
import type { AppLanguage, StudioDirectoryState } from '@/lib/guto-types';

export const runtime = 'nodejs';

function scopeDirectoryForSession(
  directory: StudioDirectoryState,
  session: AuthSessionPayload | null,
): StudioDirectoryState {
  if (!session || session.role === 'admin' || !session.orgId) {
    return directory;
  }
  const orgId = session.orgId;
  if (session.role === 'coach') {
    const ownCoach = resolveCoachRecordForSession(directory, session);
    return {
      ...directory,
      organizations: directory.organizations.filter((o) => o.id === orgId),
      coaches: ownCoach ? [ownCoach] : [],
      students: ownCoach
        ? directory.students.filter((s) => s.orgId === orgId && s.coachId === ownCoach.id)
        : [],
    };
  }
  return {
    ...directory,
    organizations: directory.organizations.filter((o) => o.id === orgId),
    coaches: directory.coaches.filter((c) => c.orgId === orgId),
    students: directory.students.filter((s) => s.orgId === orgId),
  };
}

export async function GET(req: NextRequest) {
  try {
    const session = await resolveRequestSession(req);
    const access = authorizeStudioRole(session, ['admin', 'empresa', 'coach']);
    if (!access.allowed) {
      return NextResponse.json({ ok: false, error: access.reason }, { status: access.status });
    }

    const fullDirectory = await getStudioDirectory();
    const directory = scopeDirectoryForSession(fullDirectory, session);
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
      const directory = scopeDirectoryForSession(await getStudioDirectory(), session);
      return NextResponse.json({ ok: true, organization, directory }, { status: 201 });
    }

    if (action === 'create_coach') {
      const access = authorizeStudioRole(session, ['admin', 'empresa']);
      if (!access.allowed) {
        return NextResponse.json({ ok: false, error: access.reason }, { status: access.status });
      }
      const requestedOrgId = typeof body.organizationId === 'string' ? body.organizationId : '';
      if (session?.role === 'empresa' && session.orgId && requestedOrgId && requestedOrgId !== session.orgId) {
        return NextResponse.json(
          { ok: false, error: 'Isolamento multi-empresa: você só pode cadastrar Coaches na sua organização.' },
          { status: 403 },
        );
      }
      const organizationId = session?.role === 'empresa' && session.orgId ? session.orgId : requestedOrgId;
      const name = typeof body.name === 'string' ? body.name : '';
      const email = typeof body.email === 'string' ? body.email : '';
      const specialty = typeof body.specialty === 'string' ? body.specialty : undefined;
      const rawProfRole = typeof body.professionalRole === 'string' ? body.professionalRole : undefined;
      const professionalRole =
        rawProfRole === 'nutritionist' || rawProfRole === 'coach_nutritionist' ? rawProfRole : 'coach';
      const canPrescribeDiet =
        typeof body.canPrescribeDiet === 'boolean'
          ? body.canPrescribeDiet
          : professionalRole === 'nutritionist' || professionalRole === 'coach_nutritionist';
      const coach = await createStudioCoach({
        organizationId,
        name,
        email,
        specialty,
        professionalRole,
        canPrescribeDiet,
      });
      const directory = scopeDirectoryForSession(await getStudioDirectory(), session);
      return NextResponse.json({ ok: true, coach, directory }, { status: 201 });
    }

    if (action === 'create_student') {
      // Regra canônica de produto: Admin -> Empresa -> Coach -> Aluno.
      // SOMENTE um Coach cria o acesso/convite do aluno.
      const access = authorizeStudioRole(session, ['coach']);
      if (!access.allowed) {
        return NextResponse.json(
          {
            ok: false,
            error:
              session?.role === 'admin' || session?.role === 'empresa'
                ? 'Hierarquia do produto: apenas um Coach pode criar o acesso do aluno. Admin cria Empresa; Empresa cria Coach; Coach cria Aluno.'
                : access.reason,
          },
          { status: access.status },
        );
      }
      const requestedOrgId = typeof body.organizationId === 'string' ? body.organizationId : '';
      if (session?.orgId && requestedOrgId && requestedOrgId !== session.orgId) {
        return NextResponse.json(
          { ok: false, error: 'Isolamento multi-empresa: você só pode convidar alunos na sua organização.' },
          { status: 403 },
        );
      }
      const organizationId = session?.orgId ?? requestedOrgId;
      const requestedCoachId = typeof body.coachId === 'string' ? body.coachId : '';
      const currentDir = await getStudioDirectory();
      const ownCoach = resolveCoachRecordForSession(currentDir, session);
      if (!ownCoach) {
        return NextResponse.json(
          { ok: false, error: 'Conta de Coach não vinculada a um Coach ativo nesta empresa.' },
          { status: 403 },
        );
      }
      if (requestedCoachId && requestedCoachId !== ownCoach.id) {
        return NextResponse.json(
          { ok: false, error: 'Isolamento de Coach: você só pode criar alunos vinculados a você.' },
          { status: 403 },
        );
      }
      const coachId = ownCoach.id;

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
      const directory = scopeDirectoryForSession(await getStudioDirectory(), session);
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
