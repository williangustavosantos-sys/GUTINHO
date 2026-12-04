'use client';

import { useEffect, useState } from 'react';
import { Award, Flame, Gift, Loader2, Shield, Swords, Target, Trophy } from 'lucide-react';
import GutoAvatar from './GutoAvatar';
import {
  calculateEvolutionStage,
  calculateNutritionSummary,
  calculateStreakDays,
  calculateWorkoutSummary,
} from '@/lib/guto-engine';
import type { AppTab, GutoState } from '@/lib/guto-types';

type ArenaScope = 'semana' | 'mes' | 'individual';

interface ArenaRankedEntry {
  rank: number;
  userId: string;
  duplaName: string;
  stageLabel: string;
  xp: number;
  streakDays: number;
  validatedWorkouts: number;
  isCurrentUser?: boolean;
}

interface ArenaViewProps {
  state: GutoState;
  onNavigate: (tab: AppTab) => void;
}

export default function ArenaView({ state, onNavigate }: ArenaViewProps) {
  const [scope, setScope] = useState<ArenaScope>('individual');
  const [entries, setEntries] = useState<ArenaRankedEntry[]>([]);
  const [loadedScope, setLoadedScope] = useState<'semana' | 'mes' | null>(null);
  const loadingArena = scope !== 'individual' && loadedScope !== scope;

  const evolution = calculateEvolutionStage(state.xpTotal);
  const streakDays = calculateStreakDays(state.xpByDate, state.activeDate);
  const nutrition = calculateNutritionSummary(state);
  const workout = calculateWorkoutSummary(state.workout);
  const todayXp = state.xpByDate[state.activeDate] ?? 0;
  const completedCommitments = state.commitments.filter(
    (c) => c.date === state.activeDate && c.status === 'concluido',
  ).length;

  useEffect(() => {
    if (scope === 'individual') return;
    let cancelled = false;
    const period = scope === 'semana' ? 'weekly' : 'monthly';
    const qs = new URLSearchParams({
      period,
      scope: state.access.tenantId ? 'team' : 'global',
      userId: state.access.userId,
      ...(state.access.tenantId ? { orgId: state.access.tenantId } : {}),
    });
    fetch(`/api/studio/arena?${qs.toString()}`)
      .then((res) => res.json())
      .then((data: { ok?: boolean; entries?: ArenaRankedEntry[] }) => {
        if (!cancelled && data.ok && Array.isArray(data.entries)) {
          setEntries(data.entries);
        }
      })
      .catch(() => {
        if (!cancelled) setEntries([]);
      })
      .finally(() => {
        if (!cancelled) setLoadedScope(scope);
      });
    return () => {
      cancelled = true;
    };
  }, [scope, state.access.tenantId, state.access.userId]);

  return (
    <div className="flex-1 min-h-0 flex flex-col gap-2 overflow-hidden">
      {/* Compact Header */}
      <div className="shrink-0 text-center">
        <p className="inline-flex items-center gap-1 text-[9.5px] font-extrabold uppercase tracking-[0.16em] text-cyan-600 dark:text-cyan-400">
          <Trophy className="w-3 h-3" />
          AQUI O GUTO NÃO EVOLUI ESCONDIDO
        </p>
        <h1 className="font-display text-xl font-extrabold tracking-tight text-[#0D2235] dark:text-white leading-tight">
          ARENA
        </h1>
      </div>

      {/* Segmented Switcher */}
      <div className="shrink-0 guto-card rounded-full p-1 grid grid-cols-3 gap-1">
        {(
          [
            { id: 'semana', label: 'SEMANA' },
            { id: 'mes', label: 'MÊS' },
            { id: 'individual', label: 'INDIVIDUAL' },
          ] as const
        ).map((tab) => {
          const active = scope === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setScope(tab.id)}
              className={`rounded-full py-1.5 text-[10.5px] font-extrabold uppercase tracking-[0.1em] transition-all cursor-pointer ${
                active
                  ? 'guto-cyan-cta'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-cyan-50/60 dark:hover:bg-slate-800/60'
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* Compact Weekly Challenge Banner */}
      <div className="shrink-0 guto-card rounded-[18px] px-3 py-2.5 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-9 h-9 rounded-full bg-white/95 dark:bg-slate-900 border-2 border-cyan-300/90 dark:border-cyan-500/40 flex items-center justify-center shrink-0">
            <Target className="w-4 h-4 text-cyan-500" />
          </div>
          <div className="min-w-0">
            <p className="font-display text-[11px] font-extrabold uppercase tracking-[0.06em] text-[#0D2235] dark:text-white leading-none">
              DESAFIO DA SEMANA
            </p>
            <p className="font-mono text-[10px] font-bold text-cyan-700 dark:text-cyan-400 mt-1 tabular-nums truncate">
              {state.validatedWorkoutDates.length}/4 treinos · {nutrition.proteinPct}% proteína
            </p>
          </div>
        </div>
        <span className="shrink-0 inline-flex items-center gap-1 rounded-full px-2.5 py-1 bg-cyan-50 dark:bg-cyan-500/15 border border-cyan-200/90 dark:border-cyan-500/35 font-mono text-[10px] font-extrabold text-cyan-700 dark:text-cyan-300">
          <Gift className="w-3 h-3" />
          +500 XP
        </span>
      </div>

      {/* Main Content Area (100% fits in remaining viewport height!) */}
      {scope !== 'individual' ? (
        <div className="flex-1 min-h-0 guto-card rounded-[22px] p-3 flex flex-col gap-2 overflow-hidden">
          <div className="flex items-center justify-between px-1">
            <p className="font-display text-[10.5px] font-extrabold uppercase tracking-[0.1em] text-cyan-700 dark:text-cyan-300">
              {state.access.tenantName
                ? `Ranking Real · ${state.access.tenantName}`
                : 'Ranking Real de Duplas Ativas'}
            </p>
            <span className="font-mono text-[10px] font-bold text-slate-500">
              {scope === 'semana' ? '7 dias' : '30 dias'}
            </span>
          </div>

          {loadingArena ? (
            <div className="flex-1 flex items-center justify-center gap-2 text-xs text-slate-500">
              <Loader2 className="w-4 h-4 animate-spin text-cyan-500" />
              Carregando ranking real...
            </div>
          ) : entries.length === 0 ? (
            <div className="flex-1 flex flex-col items-center justify-center text-center gap-3 p-3">
              <div className="w-11 h-11 rounded-full bg-cyan-50/90 dark:bg-cyan-500/15 border-2 border-cyan-200/90 dark:border-cyan-500/35 flex items-center justify-center">
                <Swords className="w-5 h-5 text-cyan-500" />
              </div>
              <p className="text-[11.5px] leading-relaxed text-slate-600 dark:text-slate-300 max-w-xs">
                Ainda não há outras Duplas ativadas neste grupo. O GUTO nunca inventa competidores fictícios.
              </p>
              <button
                type="button"
                onClick={() => setScope('individual')}
                className="guto-cyan-cta rounded-full px-5 py-2 text-[11px] font-extrabold uppercase tracking-[0.12em] cursor-pointer"
              >
                VER MINHA DUPLA
              </button>
            </div>
          ) : (
            <div className="flex-1 min-h-0 overflow-y-auto space-y-1.5 pr-0.5">
              {entries.map((row) => (
                <div
                  key={row.userId}
                  className={`rounded-2xl px-3 py-2 flex items-center justify-between gap-2 border ${
                    row.isCurrentUser
                      ? 'bg-cyan-50/90 dark:bg-cyan-950/40 border-cyan-400/80'
                      : 'bg-white/80 dark:bg-slate-900/60 border-slate-200/80 dark:border-slate-800'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="w-6 h-6 rounded-full bg-cyan-100 dark:bg-cyan-900/60 font-mono text-[11px] font-extrabold text-cyan-800 dark:text-cyan-200 flex items-center justify-center shrink-0">
                      #{row.rank}
                    </span>
                    <div className="min-w-0">
                      <p className="font-display text-xs font-extrabold text-[#0D2235] dark:text-white truncate">
                        {row.duplaName}
                      </p>
                      <p className="font-mono text-[10px] text-slate-500 dark:text-slate-400">
                        {row.stageLabel} · {row.streakDays}d seq · {row.validatedWorkouts} treinos
                      </p>
                    </div>
                  </div>
                  <span className="shrink-0 font-mono text-xs font-extrabold text-cyan-700 dark:text-cyan-300 tabular-nums">
                    {row.xp} XP
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      ) : (
        <div className="flex-1 min-h-0 flex flex-col justify-between gap-2">
          {/* Active Dupla Card (Clean layout — NO name truncation!) */}
          <div className="shrink-0 guto-card rounded-[20px] px-3 py-2.5 flex items-center justify-between gap-2 border border-cyan-300/70 dark:border-cyan-400/35">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="rounded-full bg-cyan-50/80 dark:bg-slate-800 p-0.5 border border-cyan-300/80 dark:border-cyan-500/40 shrink-0">
                <GutoAvatar
                  stage={evolution.id}
                  xpProtected={state.xpProtection.active}
                  size="xs"
                  interactive={false}
                />
              </div>
              <div className="min-w-0">
                <p className="font-display text-sm font-extrabold text-[#0D2235] dark:text-white leading-tight truncate">
                  GUTO &amp; {state.settings.userName.toUpperCase()}
                </p>
                <p className="font-mono text-[10px] text-slate-600 dark:text-slate-300 tabular-nums mt-0.5">
                  {evolution.label} · {state.validatedWorkoutDates.length} treinos ·{' '}
                  {nutrition.proteinPct}% dieta
                </p>
              </div>
            </div>
            <span className="shrink-0 guto-cyan-cta inline-flex items-center gap-1 rounded-full px-3 py-1.5 font-mono text-[11px] font-extrabold tabular-nums">
              {state.xpProtection.active && <Shield className="w-3 h-3" />}
              {state.xpTotal} XP
            </span>
          </div>

          {/* 2x2 Real Stats Grid */}
          <div className="flex-1 min-h-0 grid grid-cols-2 grid-rows-2 gap-2">
            <div className="guto-card rounded-[18px] p-3 flex flex-col justify-between">
              <div className="flex items-center gap-1 text-cyan-600 dark:text-cyan-400">
                <Flame className="w-3.5 h-3.5" />
                <span className="text-[9.5px] font-extrabold uppercase tracking-[0.12em]">
                  SEQUÊNCIA
                </span>
              </div>
              <p className="font-mono text-xl font-extrabold text-[#0D2235] dark:text-white tabular-nums">
                {streakDays} {streakDays === 1 ? 'dia' : 'dias'}
              </p>
              <p className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
                {state.xpProtection.active ? 'Proteção ativa' : `+${todayXp} XP hoje`}
              </p>
            </div>

            <div className="guto-card rounded-[18px] p-3 flex flex-col justify-between">
              <div className="flex items-center gap-1 text-cyan-600 dark:text-cyan-400">
                <Award className="w-3.5 h-3.5" />
                <span className="text-[9.5px] font-extrabold uppercase tracking-[0.12em]">
                  TREINOS
                </span>
              </div>
              <p className="font-mono text-xl font-extrabold text-[#0D2235] dark:text-white tabular-nums">
                {state.validatedWorkoutDates.length}
              </p>
              <p className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
                Hoje: {workout.completionPct}% séries
              </p>
            </div>

            <div className="guto-card rounded-[18px] p-3 flex flex-col justify-between">
              <div className="flex items-center gap-1 text-cyan-600 dark:text-cyan-400">
                <Target className="w-3.5 h-3.5" />
                <span className="text-[9.5px] font-extrabold uppercase tracking-[0.12em]">
                  DIETA HOJE
                </span>
              </div>
              <p className="font-mono text-xl font-extrabold text-[#0D2235] dark:text-white tabular-nums">
                {nutrition.proteinPct}%
              </p>
              <p className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
                {nutrition.mealCount} refeições
              </p>
            </div>

            <div className="guto-card rounded-[18px] p-3 flex flex-col justify-between">
              <div className="flex items-center gap-1 text-cyan-600 dark:text-cyan-400">
                <Trophy className="w-3.5 h-3.5" />
                <span className="text-[9.5px] font-extrabold uppercase tracking-[0.12em]">
                  EXECUÇÕES
                </span>
              </div>
              <p className="font-mono text-xl font-extrabold text-[#0D2235] dark:text-white tabular-nums">
                {state.decisionLog.length}
              </p>
              <p className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
                {completedCommitments} agenda ok
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => onNavigate('evoluir')}
            className="shrink-0 w-full guto-cyan-outline rounded-full py-2.5 text-[11px] font-extrabold uppercase tracking-[0.12em] text-[#0D2235] dark:text-cyan-100 cursor-pointer"
          >
            VER EVOLUÇÃO DO GUTO
          </button>
        </div>
      )}
    </div>
  );
}
