import { NextRequest, NextResponse } from 'next/server';
import { getGeminiServerClient } from '@/lib/gemini-server';
import {
  authorizeStudentAccess,
  isTrustedOrigin,
  resolveRequestSession,
} from '@/lib/guto-auth';
import {
  buildHierarchicalFloorplan,
  captureCognitiveEpisode,
  retractEpisodeAndCascade,
  runCognitiveConsolidationWithGemini,
} from '@/lib/guto-cognitive-map';
import { serverFileGutoRepository } from '@/lib/guto-storage';

export const runtime = 'nodejs';

export async function GET(req: NextRequest) {
  try {
    const userId = req.nextUrl.searchParams.get('userId')?.trim() || 'local-demo-lucas';
    const session = await resolveRequestSession(req);
    const access = authorizeStudentAccess(session, userId);
    if (!access.allowed) {
      return NextResponse.json({ ok: false, error: access.reason }, { status: access.status });
    }
    const state = await serverFileGutoRepository.load(userId);
    if (!state) {
      return NextResponse.json({ ok: false, error: 'Dupla não encontrada.' }, { status: 404 });
    }
    return NextResponse.json({
      ok: true,
      floorplan: buildHierarchicalFloorplan(state),
      cognitiveMap: state.cognitiveMap ?? null,
    });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : 'Erro ao consultar Mapa Cognitivo.' },
      { status: 500 },
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    if (!isTrustedOrigin(req)) {
      return NextResponse.json({ ok: false, error: 'Origem não autorizada.' }, { status: 403 });
    }

    const body = (await req.json()) as {
      action?: 'consolidate' | 'capture_episode' | 'retract_episode';
      userId?: string;
      rawExcerpt?: string;
      date?: string;
      episodeId?: string;
      reason?: string;
      force?: boolean;
    };

    const userId = body.userId?.trim() || 'local-demo-lucas';
    const session = await resolveRequestSession(req);
    const access = authorizeStudentAccess(session, userId);
    if (!access.allowed) {
      return NextResponse.json({ ok: false, error: access.reason }, { status: access.status });
    }

    const state = await serverFileGutoRepository.load(userId);
    if (!state) {
      return NextResponse.json({ ok: false, error: 'Dupla não encontrada.' }, { status: 404 });
    }

    if (body.action === 'capture_episode') {
      const rawExcerpt = typeof body.rawExcerpt === 'string' ? body.rawExcerpt : '';
      const captured = captureCognitiveEpisode(state, {
        rawExcerpt,
        date: body.date ?? state.activeDate,
        source: 'chat',
      });
      const saved = captured.captured
        ? await serverFileGutoRepository.save(userId, captured.nextState)
        : state;
      return NextResponse.json({
        ok: true,
        captured: captured.captured,
        skippedReason: captured.skippedReason,
        state: saved,
      });
    }

    if (body.action === 'retract_episode') {
      const episodeId = typeof body.episodeId === 'string' ? body.episodeId : '';
      const reason = typeof body.reason === 'string' ? body.reason : 'Retratado pelo usuário.';
      const res = retractEpisodeAndCascade(state, episodeId, reason);
      const saved = res.retractedEpisode
        ? await serverFileGutoRepository.save(userId, res.nextState)
        : state;
      return NextResponse.json({
        ok: true,
        retractedEpisode: res.retractedEpisode,
        affectedLearningIds: res.affectedLearningIds,
        cognitiveMap: saved.cognitiveMap ?? null,
      });
    }

    const ai = getGeminiServerClient();
    if (!ai) {
      return NextResponse.json(
        { ok: false, error: 'GEMINI_API_KEY indisponível no servidor.' },
        { status: 503 },
      );
    }

    const result = await runCognitiveConsolidationWithGemini({
      state,
      ai,
      force: Boolean(body.force),
    });
    const saved =
      result.ran && result.episodesProcessed > 0
        ? await serverFileGutoRepository.save(userId, result.nextState)
        : state;

    return NextResponse.json({
      ok: true,
      ran: result.ran,
      reason: result.reason,
      episodesProcessed: result.episodesProcessed,
      modelUsed: result.modelUsed,
      reflectionNote: result.reflectionNote,
      createdLearnings: result.createdLearnings,
      updatedLearnings: result.updatedLearnings,
      retractedLearnings: result.retractedLearnings,
      upsertedRelations: result.upsertedRelations,
      cognitiveMap: saved.cognitiveMap ?? null,
    });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : 'Erro na consolidação cognitiva.' },
      { status: 500 },
    );
  }
}
