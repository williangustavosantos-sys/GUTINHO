import fs from 'node:fs';
import path from 'node:path';
import { NextRequest, NextResponse } from 'next/server';
import {
  authorizeStudioRole,
  isTrustedOrigin,
  resolveRequestSession,
} from '@/lib/guto-auth';
import {
  hasValidPhysicalExerciseMedia,
  isOfficialExercisePrescribable,
  ValidatedExerciseCatalog,
} from '@/lib/guto-exercise-catalog';
import {
  getStudioDirectory,
  resolveCoachRecordForSession,
  reviewCustomExerciseByAdmin,
  submitCustomExerciseByCoach,
} from '@/lib/guto-studio';

export const runtime = 'nodejs';

function checkCustomPublicMediaExists(relativeUrl: string): boolean {
  if (!relativeUrl || !relativeUrl.startsWith('/')) return false;
  if (relativeUrl.startsWith('/exercise/visuals/')) {
    return hasValidPhysicalExerciseMedia(relativeUrl);
  }
  const cleaned = path.normalize(relativeUrl).replace(/^(\.\.(\/|\\|$))+/, '');
  const fullPath = path.join(process.cwd(), 'public', cleaned);
  if (!fullPath.startsWith(path.join(process.cwd(), 'public'))) return false;
  try {
    const stat = fs.statSync(fullPath);
    return stat.isFile() && stat.size > 0;
  } catch {
    return false;
  }
}

/**
 * Banco GUTO de Exercícios:
 * - GET: lista os 89 exercícios oficiais com verificação FÍSICA real da presença do MP4 em `public/`
 *   e marca `prescribable: false` para qualquer exercício sem vídeo MP4 físico válido.
 * - POST:
 *   - `submit_custom` (Coach): envia exercício personalizado (MP4 ≤30s, ≤12MB, ≤720p, sem áudio).
 *   - `review_custom` (Admin): aprova ou rejeita entrada no Banco GUTO.
 */
export async function GET() {
  try {
    const dir = await getStudioDirectory();
    const catalog = ValidatedExerciseCatalog.map((ex) => {
      const hasPhysicalMedia = hasValidPhysicalExerciseMedia(ex.videoUrl);
      const prescribable = isOfficialExercisePrescribable(ex);
      return {
        id: ex.id,
        muscleGroup: ex.muscleGroup,
        name: ex.canonicalNamePt,
        namesByLanguage: ex.namesByLanguage,
        videoUrl: ex.videoUrl,
        hasPhysicalMedia,
        prescribable,
        locations: ex.locations ?? [],
        tags: ex.tags ?? [],
      };
    });
    const physicalMediaPresentCount = catalog.filter((c) => c.hasPhysicalMedia).length;
    const prescribableCount = catalog.filter((c) => c.prescribable).length;
    const customExercises = (dir.customExercises ?? []).map((item) => {
      const hasPhysicalMedia = checkCustomPublicMediaExists(item.videoUrl);
      return {
        ...item,
        hasPhysicalMedia,
        prescribable: item.status === 'approved' && hasPhysicalMedia,
      };
    });

    return NextResponse.json({
      ok: true,
      totalCatalog: catalog.length,
      physicalMediaPresentCount,
      prescribableCount,
      missingMediaCount: catalog.length - physicalMediaPresentCount,
      blockedPendingMediaCount: catalog.length - prescribableCount,
      catalog,
      customExercises,
    });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : 'Erro ao consultar Banco GUTO.' },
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

    if (action === 'submit_custom') {
      const access = authorizeStudioRole(session, ['coach']);
      if (!access.allowed) {
        return NextResponse.json(
          { ok: false, error: 'Apenas um Coach pode submeter exercício personalizado ao Banco GUTO.' },
          { status: access.status },
        );
      }
      const dir = await getStudioDirectory();
      const coach = resolveCoachRecordForSession(dir, session);
      if (!coach) {
        return NextResponse.json(
          { ok: false, error: 'Perfil de Coach não encontrado para submissão.' },
          { status: 403 },
        );
      }
      const res = await submitCustomExerciseByCoach({
        coachId: coach.id,
        coachName: coach.name,
        orgId: coach.orgId,
        name: typeof body.name === 'string' ? body.name : '',
        muscleGroup: typeof body.muscleGroup === 'string' ? body.muscleGroup : '',
        equipment: typeof body.equipment === 'string' ? body.equipment : undefined,
        videoUrl: typeof body.videoUrl === 'string' ? body.videoUrl : '',
        durationSec: Number(body.durationSec ?? 0),
        fileSizeMb: Number(body.fileSizeMb ?? 0),
        resolutionHeight: Number(body.resolutionHeight ?? 0),
        hasAudio: Boolean(body.hasAudio),
        notes: typeof body.notes === 'string' ? body.notes : undefined,
      });
      if (!res.ok) {
        return NextResponse.json({ ok: false, error: res.error }, { status: res.status });
      }
      return NextResponse.json({ ok: true, submission: res.submission }, { status: 201 });
    }

    if (action === 'review_custom') {
      const access = authorizeStudioRole(session, ['admin']);
      if (!access.allowed) {
        return NextResponse.json(
          { ok: false, error: 'Apenas o Admin (Fundador) pode aprovar ou rejeitar exercícios no Banco GUTO.' },
          { status: access.status },
        );
      }
      const submissionId = typeof body.submissionId === 'string' ? body.submissionId : '';
      const decision = body.decision === 'approved' ? 'approved' : body.decision === 'rejected' ? 'rejected' : null;
      if (!submissionId || !decision) {
        return NextResponse.json(
          { ok: false, error: 'Informe submissionId e decision ("approved" ou "rejected").' },
          { status: 400 },
        );
      }
      const res = await reviewCustomExerciseByAdmin({
        submissionId,
        decision,
        reviewerName: session?.name || 'Admin',
        notes: typeof body.notes === 'string' ? body.notes : undefined,
      });
      if (!res.ok) {
        return NextResponse.json({ ok: false, error: res.error }, { status: res.status });
      }
      return NextResponse.json({ ok: true, submission: res.submission });
    }

    return NextResponse.json(
      { ok: false, error: 'Ação inválida. Use submit_custom ou review_custom.' },
      { status: 400 },
    );
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : 'Erro no Banco GUTO de exercícios.' },
      { status: 500 },
    );
  }
}
