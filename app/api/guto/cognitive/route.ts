import { NextRequest, NextResponse } from 'next/server';
import { getGeminiServerClient } from '@/lib/gemini-server';
import {
  authorizeStudentAccess,
  isTrustedOrigin,
  resolveRequestSession,
} from '@/lib/guto-auth';
import {
  compileDuoMarkdownBrain,
  lintCognitiveMap,
} from '@/lib/guto-cognitive-engines';
import {
  buildHierarchicalFloorplan,
  captureCognitiveEpisode,
  recoverInterruptedAssimilations,
  retractEpisodeAndCascade,
  runCognitiveConsolidationWithGemini,
  syncCognitiveEmbeddingsForState,
} from '@/lib/guto-cognitive-map';
import { getResolvedEmbeddingModel } from '@/lib/guto-memory';
import { serverFileGutoRepository } from '@/lib/guto-storage';
import {
  isCloudSqlConfigured,
  persistCognitiveEmbeddingsInPostgres,
} from '@/src/db/guto-pg-repository';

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
    if (req.nextUrl.searchParams.get('format') === 'markdown') {
      const markdown = compileDuoMarkdownBrain(state);
      return new NextResponse(markdown, {
        status: 200,
        headers: {
          'Content-Type': 'text/markdown; charset=utf-8',
          'Cache-Control': 'no-store',
        },
      });
    }
    return NextResponse.json({
      ok: true,
      floorplan: buildHierarchicalFloorplan(state),
      lint: lintCognitiveMap(state),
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
      action?: 'consolidate' | 'rem_review' | 'capture_episode' | 'retract_episode' | 'recover';
      userId?: string;
      rawExcerpt?: string;
      date?: string;
      episodeId?: string;
      reason?: string;
      force?: boolean;
      mode?: 'incremental' | 'rem_review';
      maxBatchSize?: number;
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

    if (body.action === 'recover') {
      const recovered = recoverInterruptedAssimilations(state, { staleThresholdMs: 0 });
      const saved =
        recovered.recoveredIds.length > 0
          ? await serverFileGutoRepository.save(userId, recovered.nextState)
          : state;
      return NextResponse.json({
        ok: true,
        recoveredEpisodeIds: recovered.recoveredIds,
        cognitiveMap: saved.cognitiveMap ?? null,
      });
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

    const mode = body.action === 'rem_review' || body.mode === 'rem_review' ? 'rem_review' : 'incremental';
    const result = await runCognitiveConsolidationWithGemini({
      state,
      ai,
      force: Boolean(body.force),
      mode,
      maxBatchSize: typeof body.maxBatchSize === 'number' ? body.maxBatchSize : undefined,
      onClaimBatchPersisted: async (claimedState) => {
        await serverFileGutoRepository.save(userId, claimedState);
      },
    });
    const shouldSave =
      result.ran &&
      (result.episodesProcessed > 0 ||
        result.recoveredEpisodeIds.length > 0 ||
        result.createdLearnings.length > 0 ||
        result.updatedLearnings.length > 0 ||
        result.retractedLearnings.length > 0 ||
        result.upsertedRelations.length > 0 ||
        result.livingProfileUpdated);
    const saved = shouldSave
      ? await serverFileGutoRepository.save(userId, result.nextState)
      : state;

    let embeddingsPersisted = { learningsUpdated: 0, relationsUpdated: 0 };
    if (isCloudSqlConfigured() && (shouldSave || Boolean(body.force))) {
      embeddingsPersisted = await syncCognitiveEmbeddingsForState({
        ai,
        userId,
        state: saved,
        persistEmbeddings: persistCognitiveEmbeddingsInPostgres,
      });
    }

    return NextResponse.json({
      ok: true,
      ran: result.ran,
      mode: result.mode,
      reason: result.reason,
      episodesProcessed: result.episodesProcessed,
      refusedEpisodeIds: result.refusedEpisodeIds,
      recoveredEpisodeIds: result.recoveredEpisodeIds,
      remainingOwedCount: result.remainingOwedCount,
      rejectedOperationsCount: result.rejectedOperationsCount,
      livingProfileUpdated: result.livingProfileUpdated,
      modelUsed: result.modelUsed,
      embeddingModelUsed: getResolvedEmbeddingModel(),
      embeddingsPersisted,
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
