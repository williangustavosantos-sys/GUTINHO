import { NextRequest, NextResponse } from 'next/server';
import { resolveRequestSession } from '@/lib/guto-auth';
import { calculateEvolutionStage, calculateStreakDays } from '@/lib/guto-engine';
import { serverFileGutoRepository } from '@/lib/guto-storage';
import { getStudioDirectory, resolveEffectiveOrganizationId } from '@/lib/guto-studio';
import {
  arenaPeriodStartKey,
  PACTO_INITIAL_XP_RESERVE,
  rankArenaRows,
  type ArenaRankableRow,
  type ArenaRankingPeriod,
} from '@/lib/guto-time-and-bond';
import type { GutoState } from '@/lib/guto-types';

export const runtime = 'nodejs';

/**
 * Soma APENAS mérito real de missões oficiais no período da Arena (semana ISO ou mês calendário).
 * Regra canônica GUTO_TRANSFER.md:
 * - Os +100 XP iniciais do Pacto são reserva/buffer da Dupla e NUNCA inflam o ranking Semanal ou Mensal.
 * - Também protege estados legados onde `pacto:initial_reserve` foi somado em `xpByDate[pactoDate]`.
 */
function computeRealPeriodicMeritXp(
  state: GutoState,
  period: 'weekly' | 'monthly',
): number {
  const startKey = arenaPeriodStartKey(period, state.activeDate);
  if (!startKey) return 0;
  let total = 0;

  for (const [dateKey, rawDelta] of Object.entries(state.xpByDate)) {
    if (dateKey < startKey || dateKey > state.activeDate) continue;
    let delta = Number.isFinite(rawDelta) ? rawDelta : 0;

    // Proteção retroativa para estados legados onde o buffer do Pacto (+100) entrou em xpByDate
    const legacyBufferDate =
      state.pactoBufferDate ??
      (state.duoCreatedAt ? state.duoCreatedAt.slice(0, 10) : state.pacto.signedAt?.slice(0, 10));
    if (
      !state.pactoBufferDate &&
      legacyBufferDate &&
      dateKey === legacyBufferDate &&
      state.xpEventKeys.includes('pacto:initial_reserve') &&
      delta >= PACTO_INITIAL_XP_RESERVE
    ) {
      delta = Math.max(0, delta - PACTO_INITIAL_XP_RESERVE);
    }

    total += Math.max(0, delta);
  }

  return Math.max(0, Math.round(total));
}

function countCompletedOfficialMissions(state: GutoState): number {
  const fromLedger = (state.dailyMissions ?? []).filter(
    (m) => m.status === 'COMPLETED',
  ).length;
  return Math.max(fromLedger, state.validatedWorkoutDates.length);
}

/**
 * Arena Real (PostgreSQL):
 * - Exige sessão autenticada (401 sem sessão válida).
 * - Semanal e Mensal: exclusivamente por empresa do usuário autenticado (nunca por Coach nem vazando outra empresa),
 *   somando mérito real (sem buffer +100 XP do Pacto).
 * - Geral (`period=total`, `scope=global`): ranking global de todas as Duplas ativas com nome da empresa ao lado.
 * - ZERO competidores fictícios.
 */
export async function GET(req: NextRequest) {
  try {
    const session = await resolveRequestSession(req);
    if (!session) {
      return NextResponse.json(
        { ok: false, error: 'Sessão autenticada obrigatória para acessar a Arena.' },
        { status: 401 },
      );
    }

    const periodRaw = req.nextUrl.searchParams.get('period') || 'weekly';
    const period: ArenaRankingPeriod =
      periodRaw === 'monthly' || periodRaw === 'total' ? periodRaw : 'weekly';
    // Regra de produto: Semanal/Mensal são por empresa; Geral é global
    const scopeParam =
      period === 'total'
        ? 'global'
        : req.nextUrl.searchParams.get('scope') || 'team';

    const currentUserId = session.linkedUserId ?? session.userId;
    const requestedOrgId = req.nextUrl.searchParams.get('orgId')?.trim() || '';

    const [allUserIds, directory, currentUserState] = await Promise.all([
      serverFileGutoRepository.listAllUserIds(),
      getStudioDirectory(),
      serverFileGutoRepository.load(currentUserId),
    ]);

    const studentById = new Map(directory.students.map((s) => [s.userId, s]));
    const orgById = new Map(directory.organizations.map((o) => [o.id, o]));
    const currentStudentRec = studentById.get(currentUserId);
    // Autoridade oficial do vínculo: diretório/estado da Dupla migram na
    // desvinculação; a alegação da sessão é apenas cache e nunca prevalece.
    const sessionOrgId = resolveEffectiveOrganizationId({
      sessionOrgId: session.orgId,
      directoryOrgId: currentStudentRec?.orgId ?? null,
      stateTenantId: currentUserState?.access.tenantId ?? null,
    });

    // Apenas Admin pode consultar outra empresa explicitamente; demais papéis ficam restritos à própria empresa.
    if (
      scopeParam === 'team' &&
      requestedOrgId &&
      session.role !== 'admin' &&
      requestedOrgId !== sessionOrgId
    ) {
      return NextResponse.json(
        { ok: false, error: 'Acesso negado ao ranking de outra empresa.' },
        { status: 403 },
      );
    }

    const orgIdFilter =
      scopeParam === 'team'
        ? session.role === 'admin' && requestedOrgId
          ? requestedOrgId
          : sessionOrgId
        : '';

    const rows: ArenaRankableRow[] = [];
    const metaByUser = new Map<
      string,
      { stageLabel: string; validatedWorkouts: number; teamName: string; teamId: string }
    >();

    for (const uid of allUserIds) {
      const state = await serverFileGutoRepository.load(uid);
      if (!state || !state.activation.completed) continue;

      const studentRec = studentById.get(uid);
      const effectiveOrgId = studentRec?.orgId ?? state.access.tenantId ?? 'org-guto-individual';
      if (scopeParam === 'team' && orgIdFilter && effectiveOrgId !== orgIdFilter) {
        continue;
      }

      const stage = calculateEvolutionStage(state.xpTotal);
      const streak = calculateStreakDays(state.xpByDate, state.activeDate);
      const weeklyXp = computeRealPeriodicMeritXp(state, 'weekly');
      const monthlyXp = computeRealPeriodicMeritXp(state, 'monthly');
      const periodXp =
        period === 'monthly'
          ? monthlyXp
          : period === 'total'
            ? state.xpTotal
            : weeklyXp;

      const org = effectiveOrgId ? orgById.get(effectiveOrgId) : undefined;
      const teamName = org?.name ?? state.access.tenantName ?? 'GUTO Individual';
      const completedMissions = countCompletedOfficialMissions(state);

      metaByUser.set(uid, {
        stageLabel: stage.label,
        validatedWorkouts: completedMissions,
        teamName,
        teamId: effectiveOrgId,
      });

      rows.push({
        userId: uid,
        displayName: `GUTO & ${(state.settings.userName || studentRec?.name || 'Dupla').toUpperCase()}`,
        teamId: effectiveOrgId,
        teamName,
        totalXp: state.xpTotal,
        periodXp,
        streak,
        completedMissions,
        firstMissionCompletedAt: state.validatedWorkoutDates[0] ?? null,
        lastMissionCompletedAt:
          state.validatedWorkoutDates[state.validatedWorkoutDates.length - 1] ?? null,
        bondState: state.relationshipLifecycle?.state ?? 'ACTIVE',
      });
    }

    const rowByUser = new Map(rows.map((r) => [r.userId, r]));
    const ranked = rankArenaRows(rows, period).map((item) => {
      const meta = metaByUser.get(item.userId);
      const sourceRow = rowByUser.get(item.userId);
      return {
        rank: item.position,
        userId: item.userId,
        duplaName: item.displayName,
        teamId: meta?.teamId ?? item.teamId,
        teamName: meta?.teamName ?? item.teamName,
        stageLabel: meta?.stageLabel ?? item.avatarStage.toUpperCase(),
        xp: item.xp,
        totalXp: sourceRow?.totalXp ?? item.xp,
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
