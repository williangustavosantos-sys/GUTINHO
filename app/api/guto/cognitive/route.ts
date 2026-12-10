import { NextRequest, NextResponse } from 'next/server';
import { getGutoIntelligence } from '@/lib/guto-intelligence';
import {
  authorizeStudentAccess,
  isTrustedOrigin,
  resolveRequestSession,
} from '@/lib/guto-auth';
import { runWithServerRevisionReevaluation } from '@/lib/guto-commands';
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
import { RevisionConflictError, serverFileGutoRepository } from '@/lib/guto-storage';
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
      return NextResponse.json({ ok: false, persisted: false, error: 'Origem não autorizada.' }, { status: 403 });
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
      return NextResponse.json({ ok: false, persisted: false, error: access.reason }, { status: access.status });
    }

    const exists = await serverFileGutoRepository.load(userId);
    if (!exists) {
      return NextResponse.json({ ok: false, persisted: false, error: 'Dupla não encontrada.' }, { status: 404 });
    }

    if (body.action === 'recover') {
      const outcome = await runWithServerRevisionReevaluation({
        userId,
        execute: async (state) => {
          const recovered = recoverInterruptedAssimilations(state, { staleThresholdMs: 0 });
          return {
            nextState: recovered.nextState,
            shouldPersist: recovered.recoveredIds.length > 0,
            result: recovered.recoveredIds,
          };
        },
      });
      return NextResponse.json({
        ok: true,
        persisted: outcome.persisted,
        recoveredEpisodeIds: outcome.result,
        cognitiveMap: outcome.state.cognitiveMap ?? null,
      });
    }

    if (body.action === 'capture_episode') {
      const rawExcerpt = typeof body.rawExcerpt === 'string' ? body.rawExcerpt : '';
      const outcome = await runWithServerRevisionReevaluation<{
        captured: ReturnType<typeof captureCognitiveEpisode>['captured'];
        skippedReason?: string;
      }>({
        userId,
        execute: async (state) => {
          const captured = captureCognitiveEpisode(state, {
            rawExcerpt,
            date: body.date ?? state.activeDate,
            source: 'chat',
          });
          return {
            nextState: captured.nextState,
            shouldPersist: Boolean(captured.captured),
            result: { captured: captured.captured, skippedReason: captured.skippedReason },
          };
        },
      });
      return NextResponse.json({
        ok: true,
        persisted: outcome.persisted,
        captured: outcome.result.captured,
        skippedReason: outcome.result.skippedReason,
        state: outcome.state,
      });
    }

    if (body.action === 'retract_episode') {
      const episodeId = typeof body.episodeId === 'string' ? body.episodeId : '';
      const reason = typeof body.reason === 'string' ? body.reason : 'Retratado pelo usuário.';
      const outcome = await runWithServerRevisionReevaluation({
        userId,
        execute: async (state) => {
          const res = retractEpisodeAndCascade(state, episodeId, reason);
          return {
            nextState: res.nextState,
            shouldPersist: Boolean(res.retractedEpisode),
            result: {
              retractedEpisode: res.retractedEpisode,
              affectedLearningIds: res.affectedLearningIds,
            },
          };
        },
      });
      return NextResponse.json({
        ok: true,
        persisted: outcome.persisted,
        retractedEpisode: outcome.result.retractedEpisode,
        affectedLearningIds: outcome.result.affectedLearningIds,
        cognitiveMap: outcome.state.cognitiveMap ?? null,
      });
    }

    const intelligence = getGutoIntelligence();
    if (!intelligence) {
      return NextResponse.json(
        { ok: false, persisted: false, error: 'GEMINI_API_KEY indisponível no servidor.' },
        { status: 503 },
      );
    }

    const mode = body.action === 'rem_review' || body.mode === 'rem_review' ? 'rem_review' : 'incremental';
    const outcome = await runWithServerRevisionReevaluation({
      userId,
      execute: async (state) => {
        let currentRev = state.revision;
        const result = await runCognitiveConsolidationWithGemini({
          state,
          structuredRunner: intelligence.structuredRunner,
          force: Boolean(body.force),
          mode,
          maxBatchSize: typeof body.maxBatchSize === 'number' ? body.maxBatchSize : undefined,
          onClaimBatchPersisted: async (claimedState) => {
            const savedClaim = await serverFileGutoRepository.saveWithRevisionCheck(
              userId,
              claimedState,
              currentRev,
            );
            currentRev = savedClaim.revision;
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
        if (!shouldSave) {
          return { nextState: state, shouldPersist: false, result };
        }
        // Persist directly against the latest claimed revision if claim happened
        if (currentRev !== state.revision) {
          const savedFinal = await serverFileGutoRepository.saveWithRevisionCheck(
            userId,
            result.nextState,
            currentRev,
          );
          return { nextState: savedFinal, shouldPersist: false, result };
        }
        return {
          nextState: result.nextState,
          shouldPersist: true,
          result,
        };
      },
    });

    const latestSaved = (await serverFileGutoRepository.load(userId)) ?? outcome.state;
    const result = outcome.result;
    let embeddingsPersisted = { learningsUpdated: 0, relationsUpdated: 0 };
    if (isCloudSqlConfigured() && (outcome.persisted || result.episodesProcessed > 0 || Boolean(body.force))) {
      embeddingsPersisted = await syncCognitiveEmbeddingsForState({
        embeddingClient: intelligence.embeddingClient,
        userId,
        state: latestSaved,
        persistEmbeddings: persistCognitiveEmbeddingsInPostgres,
      });
    }

    return NextResponse.json({
      ok: true,
      persisted: outcome.persisted || result.episodesProcessed > 0,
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
      cognitiveMap: latestSaved.cognitiveMap ?? null,
    });
  } catch (err) {
    if (err instanceof RevisionConflictError) {
      return NextResponse.json(
        { ok: false, conflict: true, persisted: false, error: err.message, serverState: err.serverState },
        { status: 409 },
      );
    }
    return NextResponse.json(
      { ok: false, persisted: false, error: err instanceof Error ? err.message : 'Erro na consolidação cognitiva.' },
      { status: 500 },
    );
  }
}
