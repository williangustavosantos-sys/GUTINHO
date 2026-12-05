import { NextRequest, NextResponse } from 'next/server';
import {
  authorizeStudioRole,
  isTrustedOrigin,
  resolveRequestSession,
} from '@/lib/guto-auth';
import {
  acknowledgeCoachAlert,
  getCoachStudentView,
  getStudioDirectory,
  resolveCoachRecordForSession,
  updateStudentOfficialWeeklyPlanByCoach,
} from '@/lib/guto-studio';
import type { WeeklyPlanDay } from '@/lib/guto-types';

export const runtime = 'nodejs';

function sanitizeUserIdParam(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
}

async function assertStudentOrgAccess(
  session: Awaited<ReturnType<typeof resolveRequestSession>>,
  studentUserId: string,
): Promise<{ ok: true } | { ok: false; status: number; reason: string }> {
  if (!session) {
    return { ok: false, status: 401, reason: 'Autenticação obrigatória.' };
  }
  if (session.role === 'admin') {
    return { ok: true };
  }
  if (!session.orgId) {
    return { ok: false, status: 403, reason: 'Sessão sem organização vinculada.' };
  }
  const directory = await getStudioDirectory();
  const student = directory.students.find((s) => s.userId === studentUserId);
  if (!student) {
    return { ok: false, status: 404, reason: 'Aluno não encontrado.' };
  }
  if (student.orgId !== session.orgId) {
    return {
      ok: false,
      status: 403,
      reason: 'Isolamento multi-empresa: este aluno pertence a outra organização.',
    };
  }
  if (session.role === 'coach') {
    const ownCoach = resolveCoachRecordForSession(directory, session);
    if (!ownCoach || student.coachId !== ownCoach.id) {
      return {
        ok: false,
        status: 403,
        reason: 'Isolamento de Coach: você só pode acessar alunos vinculados a você.',
      };
    }
  }
  return { ok: true };
}

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ userId: string }> },
) {
  try {
    const session = await resolveRequestSession(req);
    const access = authorizeStudioRole(session, ['coach', 'empresa', 'admin']);
    if (!access.allowed) {
      return NextResponse.json({ ok: false, error: access.reason }, { status: access.status });
    }

    const { userId } = await context.params;
    const cleanId = sanitizeUserIdParam(userId);
    const orgCheck = await assertStudentOrgAccess(session, cleanId);
    if (!orgCheck.ok) {
      return NextResponse.json({ ok: false, error: orgCheck.reason }, { status: orgCheck.status });
    }

    const view = await getCoachStudentView(cleanId);
    if (!view) {
      return NextResponse.json({ ok: false, error: 'Aluno não encontrado.' }, { status: 404 });
    }
    return NextResponse.json({ ok: true, view });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : 'Erro ao consultar visão do Coach.' },
      { status: 500 },
    );
  }
}

export async function PUT(
  req: NextRequest,
  context: { params: Promise<{ userId: string }> },
) {
  try {
    if (!isTrustedOrigin(req)) {
      return NextResponse.json({ ok: false, error: 'Origem não autorizada.' }, { status: 403 });
    }

    const session = await resolveRequestSession(req);
    const access = authorizeStudioRole(session, ['coach', 'empresa', 'admin']);
    if (!access.allowed) {
      return NextResponse.json({ ok: false, error: access.reason }, { status: access.status });
    }

    const { userId } = await context.params;
    const cleanId = sanitizeUserIdParam(userId);
    const orgCheck = await assertStudentOrgAccess(session, cleanId);
    if (!orgCheck.ok) {
      return NextResponse.json({ ok: false, error: orgCheck.reason }, { status: orgCheck.status });
    }

    const body = (await req.json()) as Record<string, unknown>;
    const action = typeof body.action === 'string' ? body.action : '';

    // Limite profissional explícito: Coach de treino NÃO prescreve dieta clínica!
    if (action === 'update_diet' || 'dietPlan' in body) {
      return NextResponse.json(
        {
          ok: false,
          error:
            'Separação profissional: o Coach gerencia a prescrição de treino. Prescrição nutricional clínica exige profissional habilitado (nutricionista).',
        },
        { status: 403 },
      );
    }

    if (action === 'acknowledge_alert') {
      const alertId = typeof body.alertId === 'string' ? body.alertId : '';
      if (!alertId) {
        return NextResponse.json({ ok: false, error: 'alertId obrigatório.' }, { status: 400 });
      }
      const view = await acknowledgeCoachAlert(cleanId, alertId);
      if (!view) {
        return NextResponse.json({ ok: false, error: 'Aluno não encontrado.' }, { status: 404 });
      }
      return NextResponse.json({ ok: true, view });
    }

    if (action === 'update_weekly_plan') {
      const coachName =
        typeof body.coachName === 'string' && body.coachName.trim()
          ? body.coachName
          : session?.name || 'Coach';
      const planName = typeof body.planName === 'string' ? body.planName : 'Plano Oficial do Coach';
      const note = typeof body.note === 'string' ? body.note : undefined;
      const rawDays = body.days;
      if (!Array.isArray(rawDays) || rawDays.length !== 7) {
        return NextResponse.json(
          { ok: false, error: 'O plano semanal deve conter exatamente 7 dias (0=Dom a 6=Sáb).' },
          { status: 400 },
        );
      }

      const view = await updateStudentOfficialWeeklyPlanByCoach({
        userId: cleanId,
        coachName,
        planName,
        days: rawDays as WeeklyPlanDay[],
        note,
      });
      if (!view) {
        return NextResponse.json({ ok: false, error: 'Aluno não encontrado.' }, { status: 404 });
      }
      return NextResponse.json({ ok: true, view });
    }

    return NextResponse.json(
      { ok: false, error: 'Ação inválida. Use update_weekly_plan ou acknowledge_alert.' },
      { status: 400 },
    );
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : 'Erro ao atualizar plano do aluno.' },
      { status: 400 },
    );
  }
}
