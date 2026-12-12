'use client';

import { useEffect, useState } from 'react';
import { Building2, Flame, Globe2, Loader2, Shield, Swords, Trophy } from 'lucide-react';
import GutoAvatar from './GutoAvatar';
import {
  calculateEvolutionStage,
  calculateStreakDays,
  resolveOfficialDailyMission,
} from '@/lib/guto-engine';
import { getPhase2Copy } from '@/lib/guto-i18n';
import type { AppTab, GutoState } from '@/lib/guto-types';

type ArenaTab = 'semana' | 'mes' | 'geral';

interface ArenaRankedEntry {
  rank: number;
  userId: string;
  duplaName: string;
  teamId?: string;
  teamName?: string;
  stageLabel: string;
  xp: number;
  totalXp?: number;
  streakDays: number;
  validatedWorkouts: number;
  isCurrentUser?: boolean;
}

interface ArenaViewProps {
  state: GutoState;
  onNavigate: (tab: AppTab) => void;
}

export default function ArenaView({ state, onNavigate }: ArenaViewProps) {
  const [tab, setTab] = useState<ArenaTab>('semana');
  const [entries, setEntries] = useState<ArenaRankedEntry[]>([]);
  const [arenaError, setArenaError] = useState<string | null>(null);
  const [arenaAuthRequired, setArenaAuthRequired] = useState(false);
  const [loadedTab, setLoadedTab] = useState<ArenaTab | null>(null);
  const loadingArena = loadedTab !== tab;

  const lang = state.settings.language;
  const p2 = getPhase2Copy(lang);
  const evolution = calculateEvolutionStage(state.xpTotal);
  const streakDays = calculateStreakDays(state.xpByDate, state.activeDate);
  const todayMission = resolveOfficialDailyMission(state);

  useEffect(() => {
    let cancelled = false;
    const period = tab === 'semana' ? 'weekly' : tab === 'mes' ? 'monthly' : 'total';
    const scope = tab === 'geral' ? 'global' : 'team';
    const orgId = state.access.tenantId || 'org-guto-individual';
    const qs = new URLSearchParams({
      period,
      scope,
      userId: state.access.userId,
      ...(scope === 'team' ? { orgId } : {}),
    });

    fetch(`/api/studio/arena?${qs.toString()}`, { cache: 'no-store' })
      .then(async (res) => ({ status: res.status, data: (await res.json()) as { ok?: boolean; error?: string; entries?: ArenaRankedEntry[] } }))
      .then(({ status, data }) => {
        if (cancelled) return;
        if (status === 401) {
          // A Arena oficial exige sessão autenticada (ranking por empresa/global).
          // Sem sessão (ex.: prévia demonstrativa), isto NÃO é uma falha de
          // carregamento: é o portão de acesso desenhado do produto.
          setEntries([]);
          setArenaError(null);
          setArenaAuthRequired(true);
          return;
        }
        setArenaAuthRequired(false);
        if (data.ok && Array.isArray(data.entries)) {
          setEntries(data.entries);
          setArenaError(null);
        } else {
          // Falha de ranking é erro visível, nunca sinônimo de ranking vazio.
          setEntries([]);
          setArenaError(data.error ?? 'ranking_unavailable');
        }
      })
      .catch(() => {
        if (!cancelled) {
          setEntries([]);
          setArenaError('ranking_unavailable');
        }
      })
      .finally(() => {
        if (!cancelled) setLoadedTab(tab);
      });

    return () => {
      cancelled = true;
    };
  }, [tab, state.access.tenantId, state.access.userId, state.xpTotal]);

  const scopeTabs: ReadonlyArray<{ id: ArenaTab; label: string }> = [
    { id: 'semana', label: lang === 'it-IT' ? 'SETTIMANA' : lang === 'en-US' ? 'WEEK' : 'SEMANA' },
    { id: 'mes', label: lang === 'it-IT' ? 'MESE' : lang === 'en-US' ? 'MONTH' : 'MÊS' },
    { id: 'geral', label: lang === 'it-IT' ? 'GENERALE' : lang === 'en-US' ? 'GLOBAL' : 'GERAL' },
  ];

  const myRow = entries.find((e) => e.isCurrentUser);
  const completedMissionsCount = Math.max(
    Object.values(state.dailyMissions ?? {}).filter((m) => m.status === 'COMPLETED').length,
    state.validatedWorkoutDates.length,
  );

  const headingLabel =
    tab === 'geral'
      ? lang === 'it-IT'
        ? 'Classifica Globale · Tutte le Coppie'
        : lang === 'en-US'
          ? 'Global Ranking · All Active Duos'
          : 'Ranking Global · Todas as Duplas'
      : `${state.access.tenantName ?? 'GUTO Individual'} · ${
          tab === 'semana'
            ? lang === 'it-IT'
              ? 'Merito Settimanale'
              : lang === 'en-US'
                ? 'Weekly Merit'
                : 'Mérito Semanal'
            : lang === 'it-IT'
              ? 'Merito Mensile'
              : lang === 'en-US'
                ? 'Monthly Merit'
                : 'Mérito Mensal'
        }`;

  return (
    <div className="flex-1 min-h-0 flex flex-col gap-2 overflow-hidden">
      {/* Compact Header */}
      <div className="shrink-0 text-center">
        <p className="inline-flex items-center gap-1 text-[9.5px] font-extrabold uppercase tracking-[0.16em] text-cyan-600 dark:text-cyan-400">
          <Trophy className="w-3 h-3" />
          {p2.arenaEyebrow}
        </p>
        <h1 className="font-display text-xl font-extrabold tracking-tight text-[#0D2235] dark:text-white leading-tight">
          ARENA
        </h1>
      </div>

      {/* 3 Canonical Rankings: SEMANA (empresa) | MÊS (empresa) | GERAL (global) */}
      <div className="shrink-0 guto-card rounded-full p-1 grid grid-cols-3 gap-1">
        {scopeTabs.map((item) => {
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`rounded-full py-1.5 text-[10.5px] font-extrabold uppercase tracking-[0.1em] transition-all cursor-pointer ${
                active
                  ? 'guto-cyan-cta'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-cyan-50/60 dark:hover:bg-slate-800/60'
              }`}
            >
              {item.label}
            </button>
          );
        })}
      </div>

      {/* Active Duo Summary Card */}
      <div className="shrink-0 guto-card rounded-[20px] px-3 py-2.5 flex items-center justify-between gap-2 border border-cyan-300/70 dark:border-cyan-400/35">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="rounded-full bg-cyan-50/80 dark:bg-slate-800 p-0.5 border border-cyan-300/80 dark:border-cyan-500/40 shrink-0">
            <GutoAvatar
              stage={evolution.id}
              xpTotal={state.xpTotal}
              xpProtected={state.xpProtection.active}
              size="xs"
              interactive={false}
            />
          </div>
          <div className="min-w-0">
            <p className="font-display text-xs font-extrabold text-[#0D2235] dark:text-white leading-tight truncate">
              GUTO &amp; {state.settings.userName.toUpperCase()}
              {myRow ? ` · #${myRow.rank}` : ''}
            </p>
            <p className="font-mono text-[10px] text-slate-600 dark:text-slate-300 tabular-nums mt-0.5 truncate">
              {evolution.label} · {streakDays}
              {p2.streakDaysSuffix} · {completedMissionsCount}{' '}
              {lang === 'it-IT' ? 'missioni' : lang === 'en-US' ? 'missions' : 'missões'} ·{' '}
              {todayMission.status === 'COMPLETED'
                ? lang === 'it-IT'
                  ? 'Oggi OK'
                  : lang === 'en-US'
                    ? 'Today OK'
                    : 'Hoje OK'
                : '+30 XP'}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => onNavigate('evoluir')}
          className="shrink-0 guto-cyan-cta inline-flex items-center gap-1 rounded-full px-3 py-1.5 font-mono text-[11px] font-extrabold tabular-nums cursor-pointer"
        >
          {state.xpProtection.active && <Shield className="w-3 h-3" />}
          {state.xpTotal} XP
        </button>
      </div>

      {/* Live Ranking Board */}
      <div className="flex-1 min-h-0 guto-card rounded-[22px] p-3 flex flex-col gap-2 overflow-hidden">
        <div className="flex items-center justify-between gap-2 px-1">
          <p className="inline-flex items-center gap-1.5 font-display text-[10px] font-extrabold uppercase tracking-[0.08em] text-cyan-700 dark:text-cyan-300 truncate">
            {tab === 'geral' ? (
              <Globe2 className="w-3.5 h-3.5 shrink-0" />
            ) : (
              <Building2 className="w-3.5 h-3.5 shrink-0" />
            )}
            <span className="truncate">{headingLabel}</span>
          </p>
          <span className="shrink-0 font-mono text-[9.5px] font-bold text-slate-500">
            {tab === 'geral'
              ? lang === 'it-IT'
                ? 'XP totale'
                : lang === 'en-US'
                  ? 'Total XP'
                  : 'XP total'
              : lang === 'it-IT'
                ? 'Solo merito'
                : lang === 'en-US'
                  ? 'Merit only'
                  : 'Só mérito'}
          </span>
        </div>

        {loadingArena ? (
          <div className="flex-1 flex items-center justify-center gap-2 text-xs text-slate-500">
            <Loader2 className="w-4 h-4 animate-spin text-cyan-500" />
            {lang === 'it-IT'
              ? 'Caricamento classifica...'
              : lang === 'en-US'
                ? 'Loading live ranking...'
                : 'Carregando ranking real...'}
          </div>
        ) : entries.length === 0 ? (
          <div className="flex-1 flex flex-col items-center justify-center text-center gap-3 p-3">
            <div className="w-11 h-11 rounded-full bg-cyan-50/90 dark:bg-cyan-500/15 border-2 border-cyan-200/90 dark:border-cyan-500/35 flex items-center justify-center">
              <Swords className="w-5 h-5 text-cyan-500" />
            </div>
            {arenaAuthRequired ? (
              <p className="text-[11.5px] leading-relaxed text-slate-600 dark:text-slate-300 max-w-xs">
                {lang === 'it-IT'
                  ? 'L\'Arena è la classifica ufficiale tra Coppie della stessa azienda (o globale) e appare solo a chi è entrato con il proprio account. Questa anteprima dimostrativa non ha una sessione: accedi con il tuo account per vedere la classifica reale della tua Coppia.'
                  : lang === 'en-US'
                    ? 'The Arena is the official ranking among Duos of the same company (or global), and it only appears to those signed in with their own account. This demo preview has no session: sign in with your account to see your Duo\'s real ranking.'
                    : 'A Arena é o ranking oficial entre Duplas da mesma empresa (ou global) e só aparece para quem entrou com a própria conta. Esta prévia demonstrativa não tem sessão: entre com sua conta para ver o ranking real da sua Dupla.'}
              </p>
            ) : arenaError ? (
              <p className="text-[11.5px] leading-relaxed text-slate-600 dark:text-slate-300 max-w-xs">
                {lang === 'it-IT'
                  ? 'Impossibile caricare la classifica ora. Riapri la vista o riprova più tardi.'
                  : lang === 'en-US'
                    ? 'Could not load the ranking right now. Reopen this view or try again later.'
                    : 'Não foi possível carregar o ranking agora. Reabra esta tela ou tente novamente mais tarde.'}
              </p>
            ) : (
              <p className="text-[11.5px] leading-relaxed text-slate-600 dark:text-slate-300 max-w-xs">
                {lang === 'it-IT'
                  ? 'Nessuna Coppia attiva in questa vista. GUTO non inventa mai concorrenti finti.'
                  : lang === 'en-US'
                    ? 'No active Duos in this board yet. GUTO never invents fake competitors.'
                    : 'Ainda não há Duplas ativas nesta visão. O GUTO nunca inventa competidores fictícios.'}
              </p>
            )}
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
                    <p className="font-mono text-[10px] text-slate-500 dark:text-slate-400 truncate">
                      {tab === 'geral' && row.teamName ? `${row.teamName} · ` : ''}
                      {row.stageLabel} · <Flame className="inline w-2.5 h-2.5 text-cyan-500" />
                      {row.streakDays}
                      {p2.streakDaysSuffix} · {row.validatedWorkouts}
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
    </div>
  );
}
