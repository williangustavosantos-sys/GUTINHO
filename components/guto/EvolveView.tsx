'use client';

import { useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  Handshake,
  HelpCircle,
  Lock,
  Shield,
  ShieldCheck,
  X,
} from 'lucide-react';
import GutoAvatar, { type AvatarMood } from './GutoAvatar';
import {
  EVOLUTION_STAGES,
  calculateEvolutionStage,
  calculateStreakDays,
  calculateWorkoutSummary,
} from '@/lib/guto-engine';
import { getPhase2Copy } from '@/lib/guto-i18n';
import type { AppTab, EvolutionStageId, GutoState } from '@/lib/guto-types';

interface EvolveViewProps {
  state: GutoState;
  avatarMood: AvatarMood;
  avatarReaction: string | null;
  onAvatarInteract: () => void;
  onToggleXpProtection: (active: boolean, reason?: string) => void;
  onNavigate: (tab: AppTab) => void;
}

export default function EvolveView({
  state,
  avatarMood,
  avatarReaction,
  onAvatarInteract,
  onToggleXpProtection,
  onNavigate,
}: EvolveViewProps) {
  const lang = state.settings.language;
  const p2 = getPhase2Copy(lang);
  const currentStage = calculateEvolutionStage(state.xpTotal);
  const streakDays = calculateStreakDays(state.xpByDate, state.activeDate);
  const workoutSummary = calculateWorkoutSummary(state.workout);
  const [selectedStageId, setSelectedStageId] = useState<EvolutionStageId | null>(null);
  const [activeSheet, setActiveSheet] = useState<'pacto' | 'protecao' | null>(null);
  const [protectionReasonInput, setProtectionReasonInput] = useState('');

  const displayStageId = selectedStageId ?? currentStage.id;
  const displayStage =
    EVOLUTION_STAGES.find((s) => s.id === displayStageId) ?? EVOLUTION_STAGES[0];
  const isUnlocked = state.xpTotal >= displayStage.minXp;
  const isCurrent = displayStage.id === currentStage.id;
  const xpProtected = state.xpProtection.active;

  const pactoDateLabel = (() => {
    const [y, m, d] = state.pacto.signedAt.slice(0, 10).split('-');
    return y && m && d ? `${d}/${m}/${y}` : state.pacto.signedAt;
  })();

  const handleActivateProtection = (e: React.FormEvent) => {
    e.preventDefault();
    const reason =
      protectionReasonInput.trim() ||
      (lang === 'it-IT'
        ? 'Pausa consapevole per proteggere la riserva della Coppia.'
        : lang === 'en-US'
          ? 'Mindful pause to protect the Duo reserve.'
          : 'Pausa consciente para preservar a reserva da Dupla.');
    onToggleXpProtection(true, reason);
    setProtectionReasonInput('');
    setActiveSheet(null);
  };

  return (
    <div className="flex-1 min-h-0 flex flex-col justify-between gap-2 overflow-hidden relative">
      {/* Compact Header */}
      <div className="shrink-0 text-center">
        <p className="text-[9.5px] font-extrabold uppercase tracking-[0.2em] text-cyan-600 dark:text-cyan-400">
          {p2.evolveEyebrow}
        </p>
        <h1 className="font-display text-lg font-extrabold tracking-tight text-[#0D2235] dark:text-white leading-tight">
          {p2.evolveTitle.toUpperCase()}
        </h1>
      </div>

      {/* 4-Stage Holographic Pedestal Row */}
      <div className="shrink-0 grid grid-cols-4 gap-1.5">
        {EVOLUTION_STAGES.map((stage) => {
          const unlocked = state.xpTotal >= stage.minXp;
          const selected = displayStage.id === stage.id;
          return (
            <button
              key={stage.id}
              type="button"
              onClick={() => setSelectedStageId(stage.id)}
              className={`rounded-[16px] py-2 px-1 flex flex-col items-center justify-between transition-all cursor-pointer ${
                selected
                  ? 'guto-dock-tile-active'
                  : unlocked
                    ? 'bg-white/90 dark:bg-slate-900/75 border border-cyan-200/80 dark:border-cyan-500/30'
                    : 'bg-slate-50/85 dark:bg-slate-900/50 border border-slate-200/70 dark:border-slate-800'
              }`}
            >
              <div className="h-9 flex items-center justify-center">
                {unlocked ? (
                  <GutoAvatar
                    stage={stage.id}
                    xpProtected={xpProtected && stage.id === currentStage.id}
                    size="xs"
                    interactive={false}
                    className="w-9 h-9"
                  />
                ) : (
                  <div
                    className={`w-7 h-7 rounded-full flex items-center justify-center border ${
                      selected
                        ? 'bg-white/20 border-white/50 text-white'
                        : 'bg-cyan-50/70 dark:bg-slate-800 border-cyan-200/70 text-cyan-600/70'
                    }`}
                  >
                    <HelpCircle className="w-4 h-4" />
                  </div>
                )}
              </div>

              <span
                className={`font-display text-[9.5px] font-extrabold tracking-wider mt-1 ${
                  selected ? 'text-white' : 'text-[#0D2235] dark:text-white'
                }`}
              >
                {stage.label}
              </span>
              <span
                className={`inline-flex items-center gap-0.5 font-mono text-[8.5px] font-bold tabular-nums ${
                  selected
                    ? 'text-cyan-50'
                    : unlocked
                      ? 'text-cyan-700 dark:text-cyan-400'
                      : 'text-slate-400'
                }`}
              >
                {unlocked ? <CheckCircle2 className="w-2.5 h-2.5" /> : <Lock className="w-2.5 h-2.5" />}
                {stage.minXp}
              </span>
            </button>
          );
        })}
      </div>

      {/* Main Interactive Centerpiece Showcase */}
      <div className="flex-1 min-h-0 guto-card rounded-[22px] p-3 relative overflow-hidden flex flex-col justify-between">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 opacity-65"
          style={{
            background:
              'radial-gradient(circle at 50% 45%, rgba(0, 224, 255, 0.2) 0%, rgba(224, 242, 254, 0.06) 55%, transparent 75%)',
          }}
        />

        {/* Selected Stage Header */}
        <div className="relative z-10 flex items-center justify-between gap-2">
          <div>
            <p className="text-[9px] font-extrabold uppercase tracking-[0.16em] text-cyan-600 dark:text-cyan-400">
              {isCurrent
                ? p2.evolveCurrentStage.toUpperCase()
                : isUnlocked
                  ? p2.evolveUnlocked.toUpperCase()
                  : p2.evolveLocked.toUpperCase()}
            </p>
            <h2 className="font-display text-lg font-extrabold tracking-[0.12em] text-[#0D2235] dark:text-white leading-tight">
              {displayStage.label}
            </h2>
          </div>

          <span
            className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[9.5px] font-extrabold uppercase tracking-[0.1em] ${
              isCurrent
                ? 'guto-cyan-cta'
                : isUnlocked
                  ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                  : 'bg-slate-100 text-slate-600 border border-slate-200 dark:bg-slate-800 dark:text-slate-300'
            }`}
          >
            {isCurrent
              ? lang === 'it-IT'
                ? 'ATTIVO'
                : lang === 'en-US'
                  ? 'ACTIVE'
                  : 'ATIVO'
              : isUnlocked
                ? 'OK'
                : `${displayStage.minXp} XP`}
          </span>
        </div>

        {/* Living Interactive Avatar */}
        <div className="relative z-10 flex-1 min-h-0 flex flex-col items-center justify-center">
          <GutoAvatar
            stage={displayStage.id}
            mood={avatarMood}
            xpTotal={state.xpTotal}
            xpProtected={xpProtected}
            size="md"
            onInteract={onAvatarInteract}
            className="w-36 h-40 sm:w-44 sm:h-48"
          />
          <p className="text-[10.5px] font-semibold text-cyan-700 dark:text-cyan-400 -mt-1 text-center line-clamp-1">
            {avatarReaction ?? p2.evolveTapToReact}
          </p>
        </div>

        {/* Glowing XP Life Reserve Bar */}
        <div className="relative z-10 space-y-1">
          <div className="h-3 w-full rounded-full guto-xp-track p-0.5 overflow-hidden">
            <div
              className="h-full rounded-full guto-xp-fill transition-all duration-500"
              style={{ width: `${Math.max(8, currentStage.progressPct)}%` }}
            />
          </div>
          <div className="flex items-center justify-between font-mono text-[10.5px] font-bold text-slate-600 dark:text-slate-300 tabular-nums px-0.5">
            <span>
              {lang === 'it-IT' ? 'Riserva' : lang === 'en-US' ? 'Reserve' : 'Reserva'}:{' '}
              {state.xpTotal} XP
            </span>
            <span>
              {currentStage.nextMinXp !== null
                ? `${p2.evolveProgressPrefix} ${currentStage.xpNeededForNext} XP`
                : p2.evolveMaxReached}
            </span>
          </div>
        </div>
      </div>

      {/* Bottom 2-Button Quick Sheet Triggers */}
      <div className="shrink-0 grid grid-cols-2 gap-1.5">
        <button
          type="button"
          onClick={() => setActiveSheet('pacto')}
          className="guto-card rounded-full py-2.5 px-3 inline-flex items-center justify-center gap-1.5 text-[10.5px] font-extrabold text-[#0D2235] dark:text-white hover:border-cyan-300 cursor-pointer"
        >
          <Handshake className="w-3.5 h-3.5 text-cyan-500 shrink-0" />
          <span>
            {lang === 'it-IT'
              ? 'Patto & Guadagna XP'
              : lang === 'en-US'
                ? 'Pact & Earn XP'
                : 'Pacto & Ganhar XP'}
          </span>
        </button>

        <button
          type="button"
          onClick={() => setActiveSheet('protecao')}
          className={`rounded-full py-2.5 px-3 inline-flex items-center justify-center gap-1.5 text-[10.5px] font-extrabold cursor-pointer transition-all ${
            xpProtected
              ? 'guto-cyan-cta'
              : 'guto-cyan-outline text-[#0D2235] dark:text-cyan-100'
          }`}
        >
          {xpProtected ? (
            <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
          ) : (
            <Shield className="w-3.5 h-3.5 text-cyan-600 shrink-0" />
          )}
          <span>
            {xpProtected
              ? lang === 'it-IT'
                ? 'XP Protetto'
                : lang === 'en-US'
                  ? 'XP Protected'
                  : 'XP Protegido'
              : lang === 'it-IT'
                ? 'Proteggi XP'
                : lang === 'en-US'
                  ? 'Protect XP'
                  : 'Proteger XP'}
          </span>
        </button>
      </div>

      {/* In-Chamber Sheet: Pacto & Real XP Gains */}
      {activeSheet === 'pacto' && (
        <div className="absolute inset-0 z-20 rounded-[20px] bg-[#f4f9fd]/98 dark:bg-[#09172b]/98 backdrop-blur-xl p-4 flex flex-col justify-between gap-3 border border-cyan-200/80 dark:border-cyan-500/30">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-[10px] font-extrabold uppercase tracking-[0.16em] text-cyan-600 dark:text-cyan-400">
                {lang === 'it-IT'
                  ? `PATTO DAL ${pactoDateLabel}`
                  : lang === 'en-US'
                    ? `PACT SINCE ${pactoDateLabel}`
                    : `PACTO DESDE ${pactoDateLabel}`}
              </p>
              <h2 className="font-display text-base font-extrabold text-[#0D2235] dark:text-white">
                GUTO &amp; {state.settings.userName.toUpperCase()}
              </h2>
            </div>
            <button
              type="button"
              onClick={() => setActiveSheet(null)}
              aria-label="Close"
              className="guto-orb-btn w-8 h-8 rounded-full flex items-center justify-center text-slate-600 dark:text-slate-200 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="guto-card rounded-2xl p-3 space-y-1">
            <p className="text-xs font-semibold leading-relaxed text-[#0D2235] dark:text-slate-100">
              &ldquo;{state.pacto.statement}&rdquo;
            </p>
            <p className="text-[10.5px] text-slate-500">
              {streakDays}
              {p2.streakDaysSuffix} · {displayStage.visualUpgrade}
            </p>
          </div>

          <div className="space-y-2">
            <p className="text-[10px] font-extrabold uppercase tracking-[0.14em] text-cyan-700 dark:text-cyan-400">
              {p2.evolveXpGuideTitle}
            </p>
            <button
              type="button"
              onClick={() => {
                setActiveSheet(null);
                onNavigate('missao');
              }}
              className="w-full guto-card rounded-xl px-3 py-2.5 flex items-center justify-between text-xs font-bold text-[#0D2235] dark:text-white cursor-pointer"
            >
              <span>
                {p2.evolveXpWorkout} ({workoutSummary.completionPct}%)
              </span>
              <ArrowRight className="w-4 h-4 text-cyan-500 shrink-0" />
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveSheet(null);
                onNavigate('dieta');
              }}
              className="w-full guto-card rounded-xl px-3 py-2.5 flex items-center justify-between text-xs font-bold text-[#0D2235] dark:text-white cursor-pointer"
            >
              <span>{p2.evolveXpMeal}</span>
              <ArrowRight className="w-4 h-4 text-cyan-500 shrink-0" />
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveSheet(null);
                onNavigate('percurso');
              }}
              className="w-full guto-card rounded-xl px-3 py-2.5 flex items-center justify-between text-xs font-bold text-[#0D2235] dark:text-white cursor-pointer"
            >
              <span>{p2.evolveXpCommitment}</span>
              <ArrowRight className="w-4 h-4 text-cyan-500 shrink-0" />
            </button>
          </div>
        </div>
      )}

      {/* In-Chamber Sheet: XP Protection */}
      {activeSheet === 'protecao' && (
        <div className="absolute inset-0 z-20 rounded-[20px] bg-[#f4f9fd]/98 dark:bg-[#09172b]/98 backdrop-blur-xl p-4 flex flex-col justify-between gap-3 border border-cyan-200/80 dark:border-cyan-500/30">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-[10px] font-extrabold uppercase tracking-[0.16em] text-cyan-600 dark:text-cyan-400">
                {p2.settingsSectionProtection.toUpperCase()}
              </p>
              <h2 className="font-display text-base font-extrabold text-[#0D2235] dark:text-white">
                {p2.settingsProtectionTitle} ({xpProtected ? p2.settingsProtectionActive : p2.settingsProtectionInactive})
              </h2>
            </div>
            <button
              type="button"
              onClick={() => setActiveSheet(null)}
              aria-label="Close"
              className="guto-orb-btn w-8 h-8 rounded-full flex items-center justify-center text-slate-600 dark:text-slate-200 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">
            {xpProtected ? state.xpProtection.reason || p2.settingsProtectionDesc : p2.settingsProtectionDesc}
          </p>

          {xpProtected ? (
            <button
              type="button"
              onClick={() => {
                onToggleXpProtection(false);
                setActiveSheet(null);
              }}
              className="w-full guto-cyan-cta rounded-full py-3 text-xs font-extrabold uppercase tracking-[0.12em] cursor-pointer"
            >
              {lang === 'it-IT'
                ? 'Disattiva protezione XP'
                : lang === 'en-US'
                  ? 'Disable XP protection'
                  : 'Encerrar proteção de XP'}
            </button>
          ) : (
            <form onSubmit={handleActivateProtection} className="space-y-3">
              <input
                type="text"
                value={protectionReasonInput}
                onChange={(e) => setProtectionReasonInput(e.target.value)}
                placeholder={
                  lang === 'it-IT'
                    ? 'Motivo (es: viaggio, recupero, dolore)'
                    : lang === 'en-US'
                      ? 'Reason (e.g. travel, recovery, pain)'
                      : 'Motivo (ex: viagem, recuperação, dor)'
                }
                className="w-full rounded-xl bg-white dark:bg-slate-900 border border-cyan-200 dark:border-slate-700 px-3 py-2.5 text-xs text-[#0D2235] dark:text-white"
              />
              <button
                type="submit"
                className="w-full guto-cyan-cta rounded-full py-3 text-xs font-extrabold uppercase tracking-[0.12em] cursor-pointer"
              >
                {lang === 'it-IT'
                  ? 'Attiva protezione XP'
                  : lang === 'en-US'
                    ? 'Activate XP protection'
                    : 'Ativar proteção de XP'}
              </button>
            </form>
          )}
        </div>
      )}
    </div>
  );
}
