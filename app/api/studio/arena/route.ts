import { NextRequest, NextResponse } from 'next/server';
import { calculateEvolutionStage, calculateStreakDays } from '@/lib/guto-engine';
import { shiftIsoDate } from '@/lib/guto-seed';
import { serverFileGutoRepository } from '@/lib/guto-storage';
import { getStudioDirectory } from '@/lib/guto-studio';
import {
  rankArenaRows,
  type ArenaRankableRow,
  type ArenaRankingPeriod,
} from '@/lib/guto-time-and-bond';

export const runtime = 'nodejs';

function sumXpWindow(
  xpByDate: Record<string, number>,
  activeDate: string,
  days: number,
): number {
  let total = 0;
  for (let i = 0; i < days; i += 1) {
    const key = shiftIsoDate(activeDate, -i);
    total += xpByDate[key] ?? 0;
  }
  return Math.max(0, Math.round(total));
}

/**
 * Arena Real: computa ranking semanal, mensal e geral EXCLUSIVAMENTE a partir das Duplas
 * reais persistidas em `.guto-data/dupla-store.json` — ZERO competidores fictícios!
 */
export async function GET(req: NextRequest) {
  try {
    const periodRaw = req.nextUrl.searchParams.get('period') || 'weekly';
    const period: ArenaRankingPeriod =
      periodRaw === 'monthly' || periodRaw === 'total' ? periodRaw : 'weekly';
    const scopeParam = req.nextUrl.searchParams.get('scope') || 'team';
    const orgIdFilter = req.nextUrl.searchParams.get('orgId')?.trim() || '';
    const currentUserId = req.nextUrl.searchParams.get('userId')?.trim() || '';

    const [allUserIds, directory] = await Promise.all([
      serverFileGutoRepository.listAllUserIds(),
      getStudioDirectory(),
    ]);

    const studentById = new Map(directory.students.map((s) => [s.userId, s]));
    const orgById = new Map(directory.organizations.map((o) => [o.id, o]));
    const rows: ArenaRankableRow[] = [];
    const metaByUser = new Map<string, { stageLabel: string; validatedWorkouts: number }>();

    for (const uid of allUserIds) {
      const state = await serverFileGutoRepository.load(uid);
      if (!state || !state.activation.completed) continue;

      const studentRec = studentById.get(uid);
      const effectiveOrgId = studentRec?.orgId ?? state.access.tenantId ?? null;
      if (scopeParam === 'team' && orgIdFilter && effectiveOrgId !== orgIdFilter) {
        continue;
      }

      const stage = calculateEvolutionStage(state.xpTotal);
      const streak = calculateStreakDays(state.xpByDate, state.activeDate);
      const weeklyXp = sumXpWindow(state.xpByDate, state.activeDate, 7);
      const monthlyXp = sumXpWindow(state.xpByDate, state.activeDate, 30);
      const periodXp =
        period === 'monthly'
          ? Math.max(monthlyXp, state.xpTotal)
          : period === 'total'
            ? state.xpTotal
            : weeklyXp > 0
              ? weeklyXp
              : state.xpTotal;

      const org = effectiveOrgId ? orgById.get(effectiveOrgId) : undefined;
      metaByUser.set(uid, {
        stageLabel: stage.label,
        validatedWorkouts: state.validatedWorkoutDates.length,
      });

      rows.push({
        userId: uid,
        displayName: `GUTO & ${(state.settings.userName || studentRec?.name || 'Dupla').toUpperCase()}`,
        teamId: effectiveOrgId ?? 'individual',
        teamName: org?.name ?? state.access.tenantName ?? 'GUTO Individual',
        totalXp: state.xpTotal,
        periodXp,
        streak,
        completedMissions: state.validatedWorkoutDates.length,
        firstMissionCompletedAt: state.validatedWorkoutDates[0] ?? null,
        lastMissionCompletedAt:
          state.validatedWorkoutDates[state.validatedWorkoutDates.length - 1] ?? null,
        bondState: state.relationshipLifecycle?.state ?? 'ACTIVE',
      });
    }

    const ranked = rankArenaRows(rows, period).map((item) => {
      const meta = metaByUser.get(item.userId);
      return {
        rank: item.position,
        userId: item.userId,
        duplaName: item.displayName,
        stageLabel: meta?.stageLabel ?? item.avatarStage.toUpperCase(),
        xp: item.xp,
        streakDays: item.streak,
        validatedWorkouts: meta?.validatedWorkouts ?? item.completedMissions,
        bondState: item.bondState,
        isCurrentUser: item.userId === currentUserId,
      };
    });

    return NextResponse.json({
      ok: true,
      period,
      scope: scopeParam,
      totalParticipants: ranked.length,
      entries: ranked,
    });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : 'Erro ao montar ranking real da Arena.' },
      { status: 500 },
    );
  }
}
