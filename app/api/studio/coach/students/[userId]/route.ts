import { NextRequest, NextResponse } from 'next/server';
import {
  authorizeStudioRole,
  isTrustedOrigin,
  resolveRequestSession,
} from '@/lib/guto-auth';
import {
  acknowledgeCoachAlert,
  detachStudentToIndividual,
  generateGutoDietForStudent,
  generateGutoWeeklyPlanForStudent,
  getCoachStudentView,
  getStudioDirectory,
  proposeGutoDietCollaborationDraft,
  proposeGutoWorkoutCollaborationDraft,
  publishCollaborationDraft,
  rejectCollaborationDraft,
  resolveCoachRecordForSession,
  updateStudentCalibrationByProfessional,
  updateStudentOfficialDietByProfessional,
  setStudentOfficialDietSuspension,
  updateStudentOfficialWeeklyPlanByCoach,
} from '@/lib/guto-studio';
import type { PrescribedMealSlot, WeeklyPlanDay } from '@/lib/guto-types';

export const runtime = 'nodejs';

function sanitizeUserIdParam(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
}

async function assertStudentOrgAccess(
  session: Awaited<ReturnType<typeof resolveRequestSession>>,
  studentUserId: string,
): Promise<{
  ok: true;
  canPrescribeWorkout: boolean;
  canPrescribeDiet: boolean;
  actorId: string;
  actorName: string;
  actorRole: 'coach' | 'nutritionist' | 'coach_nutritionist' | 'empresa' | 'admin';
} | { ok: false; status: number; reason: string }> {
  if (!session) {
    return { ok: false, status: 401, reason: 'Autenticação obrigatória.' };
  }
  const directory = await getStudioDirectory();
  const student = directory.students.find((s) => s.userId === studentUserId);
  if (!student) {
    return { ok: false, status: 404, reason: 'Aluno não encontrado.' };
  }

  // Admin possui governança de plataforma/organizações, NUNCA atribuição clínica automática de treino ou dieta!
  if (session.role === 'admin') {
    return {
      ok: true,
      canPrescribeWorkout: false,
      canPrescribeDiet: false,
      actorId: session.userId,
      actorName: session.name || 'Admin',
      actorRole: 'admin',
    };
  }
  if (!session.orgId) {
    return { ok: false, status: 403, reason: 'Sessão sem organização vinculada.' };
  }
  if (student.orgId !== session.orgId) {
    return {
      ok: false,
      status: 403,
      reason: 'Isolamento multi-empresa: este aluno pertence a outra organização (ou já foi desvinculado).',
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
    const canDiet = Boolean(
      ownCoach.canPrescribeDiet ||
        ownCoach.professionalRole === 'nutritionist' ||
        ownCoach.professionalRole === 'coach_nutritionist',
    );
    const canWorkout = ownCoach.professionalRole !== 'nutritionist';
    const actorRole =
      ownCoach.professionalRole === 'nutritionist'
        ? 'nutritionist'
        : canDiet
          ? 'coach_nutritionist'
          : 'coach';
    return {
      ok: true,
      canPrescribeWorkout: canWorkout,
      canPrescribeDiet: canDiet,
      actorId: ownCoach.id,
      actorName: ownCoach.name,
      actorRole,
    };
  }
  // Empresa possui gestão organizacional, não competência clínica de prescrição direta de treino ou dieta.
  return {
    ok: true,
    canPrescribeWorkout: false,
    canPrescribeDiet: false,
    actorId: session.userId,
    actorName: session.name || 'Empresa',
    actorRole: 'empresa',
  };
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

    const view = await getCoachStudentView(cleanId, {
      includeNutritionSafety: orgCheck.canPrescribeDiet,
    });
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

    const prescriptionActor = {
      actorId: orgCheck.actorId,
      actorName: orgCheck.actorName,
      role: orgCheck.actorRole,
      canPrescribeWorkout: orgCheck.canPrescribeWorkout,
      canPrescribeDiet: orgCheck.canPrescribeDiet,
    } as const;

    // 1. Dieta Profissional — SOMENTE profissional nutricionista habilitado!
    if (action === 'update_official_diet' || action === 'update_diet' || 'dietPlan' in body) {
      if (!orgCheck.canPrescribeDiet) {
        return NextResponse.json(
          {
            ok: false,
            error:
              'Separação profissional: apenas profissional habilitado em nutrição pode prescrever dieta oficial (Admin, Empresa e Coach sem habilitação nutricional não têm essa permissão).',
          },
          { status: 403 },
        );
      }
      const rawSlots = body.slots;
      if (!Array.isArray(rawSlots) || rawSlots.length === 0) {
        return NextResponse.json(
          { ok: false, error: 'Informe os slots (refeições) da dieta oficial.' },
          { status: 400 },
        );
      }
      const sourceLabel =
        typeof body.sourceLabel === 'string' ? body.sourceLabel : `Dieta Oficial (${orgCheck.actorName})`;
      const res = await updateStudentOfficialDietByProfessional({
        userId: cleanId,
        authorId: orgCheck.actorId,
        authorName: orgCheck.actorName,
        sourceLabel,
        slots: rawSlots as PrescribedMealSlot[],
        modality: 'professional',
        actor: prescriptionActor,
      });
      if (!res.ok) {
        return NextResponse.json(
          { ok: false, error: res.error, violations: res.violations },
          { status: res.status },
        );
      }
      return NextResponse.json({ ok: true, view: res.view });
    }

    if (action === 'set_diet_suspension') {
      if (!orgCheck.canPrescribeDiet) {
        return NextResponse.json(
          { ok: false, error: 'Separação profissional: apenas profissional habilitado em nutrição pode suspender ou reativar a dieta oficial.' },
          { status: 403 },
        );
      }
      const res = await setStudentOfficialDietSuspension({
        userId: cleanId,
        suspended: body.suspended === true,
        reason: typeof body.reason === 'string' ? body.reason : undefined,
        authorId: orgCheck.actorId,
        authorName: orgCheck.actorName,
        actor: prescriptionActor,
      });
      if (!res.ok) {
        return NextResponse.json({ ok: false, error: res.error }, { status: res.status });
      }
      return NextResponse.json({ ok: true, view: res.view });
    }

    // 2. Dieta GUTO (HiGHS LP respeitando restrições confirmadas e proteção profissional)
    if (action === 'generate_diet_guto') {
      const res = await generateGutoDietForStudent({
        userId: cleanId,
        actor: prescriptionActor,
        explicitTransitionAuthorized: body.explicitTransitionAuthorized === true,
        transitionReason: typeof body.transitionReason === 'string' ? body.transitionReason : undefined,
      });
      if (!res.ok) {
        return NextResponse.json({ ok: false, error: res.error }, { status: res.status });
      }
      return NextResponse.json({ ok: true, view: res.view });
    }

    // 3. Colaboração de Dieta (GUTO gera rascunho; nutricionista revisa e publica)
    if (action === 'propose_diet_collaboration') {
      const summary = typeof body.summary === 'string' ? body.summary : undefined;
      const res = await proposeGutoDietCollaborationDraft({ userId: cleanId, summary });
      if (!res.ok) {
        return NextResponse.json({ ok: false, error: res.error }, { status: res.status });
      }
      return NextResponse.json({ ok: true, view: res.view, draft: res.draft });
    }

    // 4. Treino Profissional (somente Coach competente vinculado ao aluno)
    if (action === 'update_weekly_plan') {
      if (!orgCheck.canPrescribeWorkout) {
        return NextResponse.json(
          {
            ok: false,
            error:
              'Separação profissional: apenas o Coach vinculado com competência em treino pode publicar prescrição oficial de treino.',
          },
          { status: 403 },
        );
      }
      const coachName =
        typeof body.coachName === 'string' && body.coachName.trim()
          ? body.coachName
          : orgCheck.actorName;
      const planName = typeof body.planName === 'string' ? body.planName : 'Plano Oficial do Coach';
      const note = typeof body.note === 'string' ? body.note : undefined;
      const rawDays = body.days;
      if (!Array.isArray(rawDays) || rawDays.length !== 7) {
        return NextResponse.json(
          { ok: false, error: 'O plano semanal deve conter exatamente 7 dias (0=Dom a 6=Sáb).' },
          { status: 400 },
        );
      }

      let view;
      try {
        view = await updateStudentOfficialWeeklyPlanByCoach({
          userId: cleanId,
          coachName,
          planName,
          days: rawDays as WeeklyPlanDay[],
          note,
          allowSessionAdaptation:
            typeof body.allowSessionAdaptation === 'boolean' ? body.allowSessionAdaptation : undefined,
          actor: prescriptionActor,
        });
      } catch (err) {
        // Bloqueios de publicação (autorização profissional, mídia inválida)
        // voltam como 422 com a razão — nunca como 500 opaco.
        return NextResponse.json(
          { ok: false, error: err instanceof Error ? err.message : 'Publicação bloqueada.' },
          { status: 422 },
        );
      }
      if (!view) {
        return NextResponse.json({ ok: false, error: 'Aluno não encontrado.' }, { status: 404 });
      }
      return NextResponse.json({ ok: true, view });
    }

    // 5. Treino GUTO (bloqueado se plano protegido por Coach sem transição formal autorizada)
    if (action === 'generate_workout_guto') {
      const res = await generateGutoWeeklyPlanForStudent({
        userId: cleanId,
        actor: prescriptionActor,
        explicitTransitionAuthorized: body.explicitTransitionAuthorized === true,
        transitionReason: typeof body.transitionReason === 'string' ? body.transitionReason : undefined,
      });
      if (!res.ok) {
        return NextResponse.json({ ok: false, error: res.error }, { status: res.status });
      }
      return NextResponse.json({ ok: true, view: res.view });
    }

    // 6. Colaboração de Treino (GUTO propõe rascunho para revisão do Coach)
    if (action === 'propose_workout_collaboration') {
      const summary = typeof body.summary === 'string' ? body.summary : undefined;
      const res = await proposeGutoWorkoutCollaborationDraft({ userId: cleanId, summary });
      if (!res) {
        return NextResponse.json({ ok: false, error: 'Aluno não encontrado.' }, { status: 404 });
      }
      return NextResponse.json({ ok: true, view: res.view, draft: res.draft });
    }

    // 7. Publicação ou recusa de rascunho colaborativo (ficha completa ou recomendação pontual de carga)
    if (action === 'publish_collaboration_draft' || action === 'reject_collaboration_draft') {
      const draftId = typeof body.draftId === 'string' ? body.draftId : '';
      if (!draftId) {
        return NextResponse.json({ ok: false, error: 'draftId obrigatório.' }, { status: 400 });
      }
      const existingView = await getCoachStudentView(cleanId, {
        includeNutritionSafety: orgCheck.canPrescribeDiet,
      });
      const targetDraft = existingView?.collaborationDrafts.find((d) => d.id === draftId);
      if (targetDraft?.domain === 'diet' && !orgCheck.canPrescribeDiet) {
        return NextResponse.json(
          {
            ok: false,
            error: 'Apenas profissional habilitado em nutrição pode decidir sobre rascunho colaborativo de dieta.',
          },
          { status: 403 },
        );
      }
      if (targetDraft?.domain === 'workout' && !orgCheck.canPrescribeWorkout) {
        return NextResponse.json(
          {
            ok: false,
            error: 'Apenas o Coach competente vinculado pode decidir sobre rascunho colaborativo de treino.',
          },
          { status: 403 },
        );
      }
      const isReject = action === 'reject_collaboration_draft' || body.decision === 'reject';
      const res = isReject
        ? await rejectCollaborationDraft({
            userId: cleanId,
            draftId,
            reviewerId: orgCheck.actorId,
            reviewerName: orgCheck.actorName,
            reviewNote: typeof body.reviewNote === 'string' ? body.reviewNote : undefined,
            actor: prescriptionActor,
          })
        : await publishCollaborationDraft({
            userId: cleanId,
            draftId,
            reviewerId: orgCheck.actorId,
            reviewerName: orgCheck.actorName,
            editedDays: Array.isArray(body.days) ? (body.days as WeeklyPlanDay[]) : undefined,
            editedLoadAdjustments: Array.isArray(body.editedLoadAdjustments)
              ? (body.editedLoadAdjustments as Array<{
                  exerciseKey: string;
                  approvedLoadKg: number;
                }>)
              : undefined,
            approvedScope:
              body.approvedScope === 'all_occurrences' || body.approvedScope === 'single_session'
                ? body.approvedScope
                : undefined,
            editedSlots: Array.isArray(body.slots)
              ? (body.slots as PrescribedMealSlot[])
              : undefined,
            sourceLabel: typeof body.sourceLabel === 'string' ? body.sourceLabel : undefined,
            reviewNote: typeof body.reviewNote === 'string' ? body.reviewNote : undefined,
            actor: prescriptionActor,
          });
      if (!res.ok) {
        return NextResponse.json({ ok: false, error: res.error }, { status: res.status });
      }
      return NextResponse.json({ ok: true, view: res.view });
    }

    // 8. Atualização de calibragem pelo painel profissional autorizado
    if (action === 'update_student_calibration') {
      const view = await updateStudentCalibrationByProfessional({
        userId: cleanId,
        age: typeof body.age === 'number' ? body.age : undefined,
        weightKg: typeof body.weightKg === 'number' ? body.weightKg : undefined,
        heightCm: typeof body.heightCm === 'number' ? body.heightCm : undefined,
        limitations: typeof body.limitations === 'string' ? body.limitations : undefined,
        naoComoText: typeof body.naoComoText === 'string' ? body.naoComoText : undefined,
        eatsEverything: typeof body.eatsEverything === 'boolean' ? body.eatsEverything : undefined,
      });
      if (!view) {
        return NextResponse.json({ ok: false, error: 'Aluno não encontrado.' }, { status: 404 });
      }
      return NextResponse.json({ ok: true, view });
    }

    // 9. Continuidade profissional — Saída da academia para GUTO Individual (preserva mesma Dupla e autoria histórica)
    if (action === 'detach_to_individual') {
      const reason = typeof body.reason === 'string' ? body.reason : undefined;
      const res = await detachStudentToIndividual({ userId: cleanId, reason });
      if (!res.ok) {
        return NextResponse.json({ ok: false, error: res.error }, { status: res.status });
      }
      return NextResponse.json({
        ok: true,
        detached: true,
        student: res.student,
        transition: res.transition,
      });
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

    return NextResponse.json(
      {
        ok: false,
        error:
          'Ação inválida. Use update_weekly_plan, generate_workout_guto, propose_workout_collaboration, update_official_diet, generate_diet_guto, propose_diet_collaboration, publish_collaboration_draft, update_student_calibration, detach_to_individual ou acknowledge_alert.',
      },
      { status: 400 },
    );
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : 'Erro ao atualizar plano do aluno.' },
      { status: 400 },
    );
  }
}
