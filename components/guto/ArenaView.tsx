'use client';

import { useState } from 'react';
import { Award, Flame, Gift, Shield, Swords, Target, Trophy } from 'lucide-react';
import GutoAvatar from './GutoAvatar';
import {
  calculateEvolutionStage,
  calculateNutritionSummary,
  calculateStreakDays,
  calculateWorkoutSummary,
} from '@/lib/guto-engine';
import type { AppTab, GutoState } from '@/lib/guto-types';

type ArenaScope = 'semana' | 'mes' | 'individual';

interface ArenaViewProps {
  state: GutoState;
  onNavigate: (tab: AppTab) => void;
}

export default function ArenaView({ state, onNavigate }: ArenaViewProps) {
  const [scope, setScope] = useState<ArenaScope>('individual');

  const evolution = calculateEvolutionStage(state.xpTotal);
  const streakDays = calculateStreakDays(state.xpByDate, state.activeDate);
  const nutrition = calculateNutritionSummary(state);
  const workout = calculateWorkoutSummary(state.workout);
  const todayXp = state.xpByDate[state.activeDate] ?? 0;
  const completedCommitments = state.commitments.filter(
    (c) => c.date === state.activeDate && c.status === 'concluido',
  ).length;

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
        <div className="flex-1 min-h-0 guto-card rounded-[22px] p-5 flex flex-col items-center justify-center text-center gap-3">
          <div className="w-12 h-12 rounded-full bg-cyan-50/90 dark:bg-cyan-500/15 border-2 border-cyan-200/90 dark:border-cyan-500/35 flex items-center justify-center">
            <Swords className="w-6 h-6 text-cyan-500" />
          </div>
          <div className="space-y-1 max-w-xs">
            <p className="font-display text-xs font-extrabold uppercase tracking-[0.08em] text-[#0D2235] dark:text-white">
              Ranking de equipe ({scope === 'semana' ? 'Semana' : 'Mês'}) não vinculado
            </p>
            <p className="text-[11.5px] leading-relaxed text-slate-600 dark:text-slate-300">
              O GUTO não inventa competidores fictícios. Ao vincular sua academia ou grupo real, o
              ranking semanal aparecerá aqui.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setScope('individual')}
            className="guto-cyan-cta rounded-full px-5 py-2.5 text-[11px] font-extrabold uppercase tracking-[0.12em] cursor-pointer"
          >
            VER MINHA DUPLA
          </button>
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
