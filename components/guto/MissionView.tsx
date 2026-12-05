'use client';

import { useEffect, useState } from 'react';
import {
  ArrowLeftRight,
  Calendar,
  Check,
  CheckCircle2,
  ChevronRight,
  Clock,
  Dumbbell,
  Flame,
  MessageCircle,
  Moon,
  Pause,
  Play,
  RotateCcw,
  Shield,
  SlidersHorizontal,
  Target,
  Timer,
  Trophy,
  X,
} from 'lucide-react';
import { calculateWorkoutSummary, getActiveMemories } from '@/lib/guto-engine';
import { getPhase2Copy } from '@/lib/guto-i18n';
import { getActiveOperationalFacts } from '@/lib/guto-memory';
import { findCompatibleExerciseAlternatives } from '@/lib/guto-training-kb';
import type { AppTab, GutoState, WorkoutSession } from '@/lib/guto-types';

interface MissionViewProps {
  state: GutoState;
  onUpdateWorkout: (nextWorkout: WorkoutSession) => void;
  onAdaptMinutes: (minutes: number) => void;
  onSwapExercise: (
    targetExerciseName: string,
    replacementKbId: string,
    suggestedWeightKg?: number,
  ) => void;
  onResetAdaptation: () => void;
  onFinalizeWorkout: () => void;
  onNavigate?: (tab: AppTab) => void;
}

function formatBadgeDate(iso: string, months: readonly string[]): string {
  const [, m, d] = iso.split('-');
  const idx = Math.max(0, Math.min(11, Number(m) - 1));
  return d && m ? `${d} ${months[idx]}` : iso;
}

export default function MissionView({
  state,
  onUpdateWorkout,
  onAdaptMinutes,
  onSwapExercise,
  onResetAdaptation,
  onFinalizeWorkout,
  onNavigate,
}: MissionViewProps) {
  const { workout } = state;
  const lang = state.settings.language;
  const p2 = getPhase2Copy(lang);
  const summary = calculateWorkoutSummary(workout);
  const isAlreadyValidated = state.validatedWorkoutDates.includes(state.activeDate);
  const isRestDay = workout.status === 'descanso' || workout.exercises.length === 0;
  const activeLimitations = Array.from(
    new Set([
      ...getActiveMemories(state, { category: 'limitacao', includeNeedsFollowUp: true }).map(
        (m) => m.content,
      ),
      ...getActiveOperationalFacts(state.operationalFacts, state.activeDate, {
        factType: 'PHYSICAL_CONSTRAINT',
      }).map((f) => f.summary || f.canonicalKey),
    ]),
  );
  const estimatedKcal = Math.max(120, Math.round(workout.durationMin * 6.8));

  const [sessionActive, setSessionActive] = useState(workout.status === 'em_andamento');
  const [focusedExerciseId, setFocusedExerciseId] = useState<string | null>(null);
  const [swapOpen, setSwapOpen] = useState(false);
  const [timeSheetOpen, setTimeSheetOpen] = useState(false);
  const [minutesInput, setMinutesInput] = useState(String(workout.adaptedForMinutes ?? 20));
  const [confirmCompleted, setConfirmCompleted] = useState(isAlreadyValidated);
  const [restSecondsLeft, setRestSecondsLeft] = useState<number>(0);
  const [feedback, setFeedback] = useState<string | null>(null);

  useEffect(() => {
    if (restSecondsLeft <= 0) return;
    const timer = setInterval(() => {
      setRestSecondsLeft((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => clearInterval(timer);
  }, [restSecondsLeft]);

  useEffect(() => {
    if (!feedback) return;
    const t = setTimeout(() => setFeedback(null), 4200);
    return () => clearTimeout(t);
  }, [feedback]);

  const focusedExercise = workout.exercises.find((e) => e.id === focusedExerciseId) ?? null;

  const alternatives =
    focusedExercise && swapOpen
      ? findCompatibleExerciseAlternatives({
          sourceExerciseName: focusedExercise.kbId ?? focusedExercise.name,
          currentWeightKg: focusedExercise.sets[0]?.weightKg,
          objective: workout.objective,
          unavailableEquipment: focusedExercise.equipment ? [focusedExercise.equipment] : [],
          limitationsText: activeLimitations,
        }).alternatives
      : [];

  const handleStartPause = () => {
    const nextActive = !sessionActive;
    setSessionActive(nextActive);
    if (nextActive && workout.status === 'pendente') {
      onUpdateWorkout({ ...workout, status: 'em_andamento' });
    }
  };

  const handleToggleSet = (exerciseId: string, setId: string) => {
    let justCompleted = false;
    let restSec = 0;
    const nextExercises = workout.exercises.map((ex) => {
      if (ex.id !== exerciseId) return ex;
      restSec = ex.restSeconds;
      return {
        ...ex,
        sets: ex.sets.map((s) => {
          if (s.id !== setId) return s;
          const nextCompleted = !s.completed;
          if (nextCompleted) justCompleted = true;
          return { ...s, completed: nextCompleted };
        }),
      };
    });

    onUpdateWorkout({
      ...workout,
      status: workout.status === 'pendente' ? 'em_andamento' : workout.status,
      activeExerciseId: exerciseId,
      exercises: nextExercises,
    });
    if (justCompleted && restSec > 0) {
      setRestSecondsLeft(restSec);
    }
  };

  const handleUpdateSetField = (
    exerciseId: string,
    setId: string,
    field: 'reps' | 'weightKg',
    raw: string,
  ) => {
    const parsed = Number(raw);
    if (!Number.isFinite(parsed) || parsed < 0) return;
    const nextExercises = workout.exercises.map((ex) =>
      ex.id === exerciseId
        ? {
            ...ex,
            sets: ex.sets.map((s) =>
              s.id === setId ? { ...s, [field]: Math.round(parsed) } : s,
            ),
          }
        : ex,
    );
    onUpdateWorkout({ ...workout, activeExerciseId: exerciseId, exercises: nextExercises });
  };

  const handleAdaptSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = Number(minutesInput);
    if (!Number.isFinite(parsed) || parsed < 15 || parsed > 120) {
      setFeedback(
        lang === 'it-IT'
          ? 'Inserisci tra 15 e 120 minuti.'
          : lang === 'en-US'
            ? 'Enter between 15 and 120 minutes.'
            : 'Informe entre 15 e 120 minutos.',
      );
      return;
    }
    onAdaptMinutes(parsed);
    setTimeSheetOpen(false);
    setFeedback(
      lang === 'it-IT'
        ? `Sessione adattata a ${Math.round(parsed)} min (piano base preservato).`
        : lang === 'en-US'
          ? `Session adapted to ${Math.round(parsed)} min (base plan preserved).`
          : `Sessão ajustada para ${Math.round(parsed)} min (base preservada).`,
    );
  };

  const handleFinalize = () => {
    if (!confirmCompleted || isRestDay) return;
    onFinalizeWorkout();
    setFeedback(
      state.xpProtection.active
        ? lang === 'it-IT'
          ? 'Sessione completata (XP protetto).'
          : lang === 'en-US'
            ? 'Workout completed (XP protected).'
            : 'Treino concluído (XP protegido).'
        : isAlreadyValidated
          ? lang === 'it-IT'
            ? 'Sessione di oggi già validata.'
            : lang === 'en-US'
              ? 'Today’s workout already validated.'
              : 'Treino de hoje já validado.'
          : lang === 'it-IT'
            ? 'Sessione validata! +80 XP nella riserva della Coppia.'
            : lang === 'en-US'
              ? 'Workout validated! +80 XP added to Duo reserve.'
              : 'Treino validado! +80 XP na reserva da Dupla.',
    );
  };

  if (isRestDay) {
    return (
      <div className="flex-1 min-h-0 flex flex-col justify-between gap-3 overflow-hidden">
        <div className="shrink-0 guto-card rounded-[20px] p-3 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-10 h-10 rounded-full bg-white/95 dark:bg-slate-900 border-2 border-cyan-300/90 dark:border-cyan-400/50 flex items-center justify-center shrink-0">
              <Moon className="w-5 h-5 text-cyan-500" />
            </div>
            <div className="min-w-0">
              <p className="text-[9.5px] font-extrabold uppercase tracking-[0.14em] text-cyan-600 dark:text-cyan-400">
                {p2.missionRestEyebrow}
              </p>
              <h1 className="font-display text-base font-extrabold tracking-tight text-[#0D2235] dark:text-white leading-none mt-0.5">
                {p2.missionRestTitle}
              </h1>
            </div>
          </div>
          <div className="shrink-0 inline-flex items-center gap-1 rounded-full bg-white/90 dark:bg-slate-800/90 border border-cyan-200/80 dark:border-cyan-500/30 px-2.5 py-1 text-[10px] font-mono font-extrabold text-[#0D2235] dark:text-cyan-100">
            <Calendar className="w-3 h-3 text-cyan-500" />
            <span>{formatBadgeDate(workout.date, p2.monthsUpper)}</span>
          </div>
        </div>

        <div className="flex-1 min-h-0 guto-card rounded-[22px] p-5 flex flex-col items-center justify-center text-center gap-3">
          <div className="w-14 h-14 rounded-full bg-cyan-50/90 dark:bg-cyan-500/15 border-2 border-cyan-200/90 dark:border-cyan-500/35 flex items-center justify-center">
            <Moon className="w-7 h-7 text-cyan-500" />
          </div>
          <h2 className="font-display text-lg font-extrabold text-[#0D2235] dark:text-white">
            {workout.title || p2.missionRestTitle}
          </h2>
          <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300 max-w-xs">
            {p2.missionRestBody}
          </p>
          <p className="text-[11px] font-medium text-cyan-700 dark:text-cyan-300 max-w-xs">
            {p2.missionRestTip}
          </p>
          {activeLimitations.length > 0 && (
            <div className="mt-1 rounded-xl bg-amber-50/90 dark:bg-amber-950/35 border border-amber-200/80 dark:border-amber-500/30 px-3 py-1.5 text-[10.5px] font-semibold text-amber-900 dark:text-amber-200">
              {p2.missionSafetyActive} {activeLimitations[0]}
            </div>
          )}
        </div>

        {onNavigate && (
          <button
            type="button"
            onClick={() => onNavigate('guto')}
            className="shrink-0 w-full guto-cyan-cta rounded-full py-3 px-4 inline-flex items-center justify-center gap-2 text-xs font-extrabold uppercase tracking-[0.12em] cursor-pointer"
          >
            <MessageCircle className="w-4 h-4" />
            {p2.missionRestAskGutoBtn}
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="flex-1 min-h-0 flex flex-col gap-2 overflow-hidden relative">
      {/* Compact Hero Mission Card */}
      <div className="shrink-0 guto-card rounded-[20px] p-3 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-10 h-10 rounded-full bg-white/95 dark:bg-slate-900 border-2 border-cyan-300/90 dark:border-cyan-400/50 shadow-[0_0_16px_rgba(0,216,245,0.3)] flex items-center justify-center shrink-0">
              <Target className="w-5 h-5 text-cyan-500" />
            </div>
            <div className="min-w-0">
              <h1 className="font-display text-base font-extrabold tracking-tight text-[#0D2235] dark:text-white leading-none">
                {p2.missionEyebrow}
              </h1>
              <p className="text-[9.5px] font-bold uppercase tracking-[0.1em] text-slate-500 dark:text-slate-400 truncate mt-1">
                {p2.objectiveLabels[workout.objective].toUpperCase()}
              </p>
            </div>
          </div>

          <div className="shrink-0 inline-flex items-center gap-1 rounded-full bg-white/90 dark:bg-slate-800/90 border border-cyan-200/80 dark:border-cyan-500/30 px-2.5 py-1 text-[10px] font-mono font-extrabold text-[#0D2235] dark:text-cyan-100">
            <Calendar className="w-3 h-3 text-cyan-500" />
            <span>{formatBadgeDate(workout.date, p2.monthsUpper)}</span>
          </div>
        </div>

        {activeLimitations.length > 0 && (
          <div className="rounded-xl bg-amber-50/90 dark:bg-amber-950/35 border border-amber-200/80 dark:border-amber-500/30 px-2.5 py-1 text-[10px] font-semibold text-amber-900 dark:text-amber-200 truncate">
            {p2.missionSafetyActive} {activeLimitations[0]}
          </div>
        )}

        {/* Crisp 3-Metric Strip */}
        <div className="grid grid-cols-3 gap-1.5">
          <div className="rounded-xl bg-white/85 dark:bg-slate-900/65 border border-cyan-200/60 dark:border-cyan-500/20 py-1.5 px-1 flex items-center justify-center gap-1">
            <Clock className="w-3.5 h-3.5 text-cyan-500 shrink-0" />
            <span className="font-mono text-[11px] font-extrabold text-[#0D2235] dark:text-white tabular-nums">
              {workout.durationMin}m
            </span>
          </div>
          <div className="rounded-xl bg-white/85 dark:bg-slate-900/65 border border-cyan-200/60 dark:border-cyan-500/20 py-1.5 px-1 flex items-center justify-center gap-1">
            <Dumbbell className="w-3.5 h-3.5 text-cyan-500 shrink-0" />
            <span className="font-mono text-[11px] font-extrabold text-[#0D2235] dark:text-white tabular-nums">
              {workout.exercises.length} {lang === 'it-IT' ? 'es.' : lang === 'en-US' ? 'ex.' : 'exerc.'}
            </span>
          </div>
          <div className="rounded-xl bg-white/85 dark:bg-slate-900/65 border border-cyan-200/60 dark:border-cyan-500/20 py-1.5 px-1 flex items-center justify-center gap-1">
            <Flame className="w-3.5 h-3.5 text-cyan-500 shrink-0" />
            <span className="font-mono text-[11px] font-extrabold text-[#0D2235] dark:text-white tabular-nums">
              ~{estimatedKcal} kcal
            </span>
          </div>
        </div>

        {/* Primary CTA + Time Adapt Button */}
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={handleStartPause}
            className="flex-1 guto-cyan-cta rounded-full py-2.5 px-3 flex items-center justify-center gap-1.5 text-[11px] font-extrabold uppercase tracking-[0.12em] cursor-pointer"
          >
            {sessionActive ? (
              <>
                <Pause className="w-3.5 h-3.5" />
                {p2.missionFocusActiveBtn}
              </>
            ) : (
              <>
                <Play className="w-3.5 h-3.5 fill-current" />
                {p2.missionStartBtn}
              </>
            )}
          </button>

          <button
            type="button"
            onClick={() => setTimeSheetOpen(true)}
            className="shrink-0 guto-cyan-outline rounded-full py-2.5 px-3 inline-flex items-center gap-1 text-[10.5px] font-extrabold text-[#0D2235] dark:text-cyan-100 cursor-pointer"
          >
            <SlidersHorizontal className="w-3.5 h-3.5 text-cyan-600" />
            {lang === 'it-IT' ? 'Tempo' : lang === 'en-US' ? 'Time' : 'Tempo'}
          </button>

          {restSecondsLeft > 0 && (
            <button
              type="button"
              onClick={() => setRestSecondsLeft(0)}
              title={p2.missionStopTimerBtn}
              className="shrink-0 rounded-full bg-cyan-50 dark:bg-cyan-950/60 border border-cyan-300 px-2.5 py-2 inline-flex items-center gap-1 font-mono text-[10.5px] font-extrabold text-cyan-800 dark:text-cyan-200 tabular-nums cursor-pointer"
            >
              <Timer className="w-3 h-3 text-cyan-500" />
              {Math.floor(restSecondsLeft / 60)}:{String(restSecondsLeft % 60).padStart(2, '0')}
            </button>
          )}
        </div>

        {/* Slim Progress Bar */}
        <div className="space-y-1">
          <div className="flex items-center justify-between text-[9.5px] font-bold uppercase tracking-[0.12em] text-slate-500 dark:text-slate-400">
            <span>
              {workout.adaptedForMinutes
                ? lang === 'it-IT'
                  ? `ADATTATO OGGI (${workout.adaptedForMinutes} MIN)`
                  : lang === 'en-US'
                    ? `ADAPTED TODAY (${workout.adaptedForMinutes} MIN)`
                    : `ADAPTADO SÓ HOJE (${workout.adaptedForMinutes} MIN)`
                : lang === 'it-IT'
                  ? 'AVANZAMENTO SESSIONE'
                  : lang === 'en-US'
                    ? 'SESSION PROGRESS'
                    : 'PROGRESSO DA SESSÃO'}
            </span>
            <span className="font-mono tabular-nums text-cyan-700 dark:text-cyan-300">
              {summary.completedSets}/{summary.totalSets} {p2.missionSetsLabel.toLowerCase()} · {summary.completionPct}%
            </span>
          </div>
          <div className="h-2 w-full rounded-full guto-xp-track overflow-hidden">
            <div
              className="h-full rounded-full guto-xp-fill transition-all duration-300"
              style={{ width: `${Math.max(4, summary.completionPct)}%` }}
            />
          </div>
        </div>
      </div>

      {feedback && (
        <div className="shrink-0 rounded-xl bg-cyan-50/95 dark:bg-cyan-950/60 border border-cyan-200 dark:border-cyan-500/30 px-3 py-1.5 text-[11px] font-semibold text-cyan-900 dark:text-cyan-100">
          {feedback}
        </div>
      )}

      {/* Compact Interactive Exercises List */}
      <div className="flex-1 min-h-0 flex flex-col gap-1.5 overflow-y-auto pr-0.5">
        <div className="flex items-center justify-between px-1 shrink-0">
          <span className="text-[10px] font-extrabold uppercase tracking-[0.14em] text-[#0D2235] dark:text-slate-200">
            {lang === 'it-IT'
              ? `ESERCIZI (${workout.exercises.length})`
              : lang === 'en-US'
                ? `EXERCISES (${workout.exercises.length})`
                : `EXERCÍCIOS (${workout.exercises.length})`}
          </span>
          <span className="text-[10px] font-semibold text-cyan-700 dark:text-cyan-400">
            {lang === 'it-IT'
              ? 'Tocca per serie o cambio'
              : lang === 'en-US'
                ? 'Tap for sets or swap'
                : 'Toque para séries ou trocar'}
          </span>
        </div>

        {workout.exercises.map((exercise, exIndex) => {
          const doneCount = exercise.sets.filter((s) => s.completed).length;
          const allDone = doneCount === exercise.sets.length && exercise.sets.length > 0;
          return (
            <button
              key={exercise.id}
              type="button"
              onClick={() => {
                setFocusedExerciseId(exercise.id);
                setSwapOpen(false);
                onUpdateWorkout({ ...workout, activeExerciseId: exercise.id });
              }}
              className={`w-full guto-card rounded-[18px] px-3 py-2.5 flex items-center justify-between gap-2.5 text-left transition-all cursor-pointer hover:border-cyan-300/90 ${
                allDone ? 'border-cyan-300/80 bg-cyan-50/40 dark:bg-cyan-950/30' : ''
              }`}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="w-7 h-7 rounded-full bg-gradient-to-br from-[#00e2ff] to-[#0095ba] text-white font-mono text-xs font-extrabold flex items-center justify-center shrink-0 shadow-[0_0_10px_rgba(0,216,245,0.4)]">
                  {allDone ? <Check className="w-3.5 h-3.5" /> : exIndex + 1}
                </span>
                <div className="min-w-0">
                  <p className="font-display text-xs sm:text-[13px] font-extrabold text-[#0D2235] dark:text-white truncate">
                    {exercise.name}
                  </p>
                  <p className="text-[10px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                    <span className="font-bold text-cyan-700 dark:text-cyan-400">
                      {exercise.muscleGroup}
                    </span>{' '}
                    · {exercise.sets.length}×{exercise.sets[0]?.reps ?? 10} · {exercise.restSeconds}s
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <span className="font-mono text-[11px] font-extrabold text-cyan-800 dark:text-cyan-300 bg-cyan-50 dark:bg-cyan-500/15 px-2 py-0.5 rounded-full tabular-nums">
                  {doneCount}/{exercise.sets.length}
                </span>
                <ChevronRight className="w-4 h-4 text-cyan-500" />
              </div>
            </button>
          );
        })}
      </div>

      {/* Pinned Compact Finalize Strip */}
      <div className="shrink-0 pt-1 border-t border-slate-200/70 dark:border-slate-800 flex items-center gap-2">
        <label className="flex items-center gap-1.5 cursor-pointer shrink-0">
          <input
            type="checkbox"
            checked={confirmCompleted}
            onChange={(e) => setConfirmCompleted(e.target.checked)}
            className="w-4 h-4 rounded accent-cyan-500 cursor-pointer"
          />
          <span className="text-[11px] font-bold text-[#0D2235] dark:text-slate-200">
            {lang === 'it-IT' ? 'Fatto' : lang === 'en-US' ? 'Done' : 'Concluí'}
          </span>
        </label>

        <button
          type="button"
          disabled={!confirmCompleted}
          onClick={handleFinalize}
          className={`flex-1 rounded-full py-2.5 px-3 flex items-center justify-center gap-1.5 text-[11px] font-extrabold uppercase tracking-[0.12em] transition-all ${
            confirmCompleted
              ? 'guto-cyan-cta cursor-pointer'
              : 'bg-cyan-100/80 dark:bg-slate-800 text-slate-400 dark:text-slate-500 cursor-not-allowed'
          }`}
        >
          {isAlreadyValidated ? (
            <>
              <CheckCircle2 className="w-3.5 h-3.5" />
              {p2.missionFinishedBadge}
            </>
          ) : state.xpProtection.active ? (
            <>
              <Shield className="w-3.5 h-3.5" />
              {lang === 'it-IT'
                ? 'COMPLETA · XP PROTETTO'
                : lang === 'en-US'
                  ? 'FINISH · XP PROTECTED'
                  : 'FINALIZAR · XP PROTEGIDO'}
            </>
          ) : (
            <>
              <Trophy className="w-3.5 h-3.5" />
              {p2.missionFinishBtn}
            </>
          )}
        </button>
      </div>

      {/* In-Chamber Exercise Execution & KB Swap Overlay Sheet */}
      {focusedExercise && (
        <div className="absolute inset-0 z-20 rounded-[20px] bg-[#f4f9fd]/98 dark:bg-[#09172b]/98 backdrop-blur-xl p-3 flex flex-col gap-2.5 overflow-hidden border border-cyan-200/80 dark:border-cyan-500/30">
          <div className="shrink-0 flex items-start justify-between gap-2">
            <div className="min-w-0">
              <p className="text-[9.5px] font-extrabold uppercase tracking-[0.16em] text-cyan-600 dark:text-cyan-400">
                {focusedExercise.muscleGroup} · {focusedExercise.equipment ?? 'free'}
              </p>
              <h2 className="font-display text-base font-extrabold text-[#0D2235] dark:text-white leading-tight truncate">
                {focusedExercise.name}
              </h2>
              {focusedExercise.adaptedFromName && (
                <p className="text-[10px] text-cyan-700 dark:text-cyan-300 mt-0.5">
                  {p2.missionAdaptedFromPrefix} {focusedExercise.adaptedFromName}
                </p>
              )}
            </div>
            <button
              type="button"
              onClick={() => {
                setFocusedExerciseId(null);
                setSwapOpen(false);
              }}
              aria-label={p2.missionCancelSwapBtn}
              className="guto-orb-btn w-8 h-8 rounded-full flex items-center justify-center text-slate-600 dark:text-slate-200 cursor-pointer shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="shrink-0 flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setSwapOpen((prev) => !prev)}
              className={`rounded-full px-3 py-1.5 text-[10.5px] font-extrabold inline-flex items-center gap-1.5 cursor-pointer transition-all ${
                swapOpen
                  ? 'guto-cyan-cta'
                  : 'guto-cyan-outline text-[#0D2235] dark:text-cyan-100'
              }`}
            >
              <ArrowLeftRight className="w-3.5 h-3.5" />
              {swapOpen
                ? lang === 'it-IT'
                  ? 'Vedi serie'
                  : lang === 'en-US'
                    ? 'View sets'
                    : 'Ver séries'
                : lang === 'it-IT'
                  ? 'Cambia esercizio oggi'
                  : lang === 'en-US'
                    ? 'Swap exercise today'
                    : 'Trocar exercício hoje'}
            </button>

            {restSecondsLeft > 0 ? (
              <button
                type="button"
                onClick={() => setRestSecondsLeft(0)}
                className="rounded-full bg-cyan-50 dark:bg-cyan-950/60 border border-cyan-300 px-3 py-1 font-mono text-[11px] font-extrabold text-cyan-800 dark:text-cyan-200 inline-flex items-center gap-1 cursor-pointer"
              >
                <Timer className="w-3.5 h-3.5 text-cyan-500" />
                {Math.floor(restSecondsLeft / 60)}:{String(restSecondsLeft % 60).padStart(2, '0')} ·{' '}
                {p2.missionStopTimerBtn}
              </button>
            ) : (
              <span className="font-mono text-[10.5px] text-slate-500">
                {focusedExercise.restSeconds}
                {p2.missionRestSecondsSuffix}
              </span>
            )}
          </div>

          <div className="flex-1 min-h-0 overflow-y-auto space-y-2 pr-0.5">
            {swapOpen ? (
              <div className="space-y-2">
                <p className="text-[10px] font-extrabold uppercase tracking-[0.14em] text-cyan-700 dark:text-cyan-300">
                  {p2.missionSafeAlternativesTitle}
                </p>
                {alternatives.length === 0 ? (
                  <p className="text-xs text-slate-500">{p2.missionNoAlternatives}</p>
                ) : (
                  alternatives.map((alt) => (
                    <div
                      key={alt.kbId}
                      className="guto-card rounded-2xl p-3 flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-extrabold text-[#0D2235] dark:text-white">
                          {alt.name}
                        </p>
                        <p className="text-[10.5px] text-slate-500 dark:text-slate-400 mt-0.5">
                          {alt.suggestedWeightKg ? `~${alt.suggestedWeightKg} kg · ` : ''}
                          {alt.rationale}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          onSwapExercise(
                            focusedExercise.name,
                            alt.kbId,
                            alt.suggestedWeightKg ?? undefined,
                          );
                          setSwapOpen(false);
                          setFeedback(
                            lang === 'it-IT'
                              ? `Sostituito oggi con "${alt.name}".`
                              : lang === 'en-US'
                                ? `Swapped today to "${alt.name}".`
                                : `Trocado hoje para "${alt.name}".`,
                          );
                        }}
                        className="shrink-0 guto-cyan-cta px-3 py-1.5 rounded-full text-[10px] font-extrabold cursor-pointer"
                      >
                        {lang === 'it-IT' ? 'Usa' : lang === 'en-US' ? 'Use' : 'Usar'}
                      </button>
                    </div>
                  ))
                )}
              </div>
            ) : (
              focusedExercise.sets.map((setItem, idx) => (
                <div
                  key={setItem.id}
                  className={`flex items-center justify-between gap-2 rounded-2xl px-3 py-2.5 border transition-colors ${
                    setItem.completed
                      ? 'bg-cyan-50/80 dark:bg-cyan-950/40 border-cyan-300/80 dark:border-cyan-500/35'
                      : 'guto-card'
                  }`}
                >
                  <span className="font-mono text-xs font-extrabold text-cyan-700 dark:text-cyan-400 w-7">
                    S{idx + 1}
                  </span>

                  <div className="flex items-center gap-2">
                    <label className="inline-flex items-center gap-1 text-[11px] text-slate-500">
                      <input
                        type="number"
                        min={1}
                        value={setItem.reps}
                        onChange={(e) =>
                          handleUpdateSetField(focusedExercise.id, setItem.id, 'reps', e.target.value)
                        }
                        aria-label={`${p2.missionSetPrefix} ${idx + 1} ${p2.missionRepsSuffix}`}
                        className="w-12 rounded-lg bg-white dark:bg-slate-800 border border-cyan-200/80 dark:border-slate-700 px-1.5 py-1 text-center font-mono text-xs font-bold text-[#0D2235] dark:text-white tabular-nums"
                      />
                      {p2.missionRepsSuffix}
                    </label>
                    <label className="inline-flex items-center gap-1 text-[11px] text-slate-500">
                      <input
                        type="number"
                        min={0}
                        value={setItem.weightKg}
                        onChange={(e) =>
                          handleUpdateSetField(
                            focusedExercise.id,
                            setItem.id,
                            'weightKg',
                            e.target.value,
                          )
                        }
                        aria-label={`${p2.missionSetPrefix} ${idx + 1} kg`}
                        className="w-14 rounded-lg bg-white dark:bg-slate-800 border border-cyan-200/80 dark:border-slate-700 px-1.5 py-1 text-center font-mono text-xs font-bold text-[#0D2235] dark:text-white tabular-nums"
                      />
                      kg
                    </label>
                  </div>

                  <button
                    type="button"
                    onClick={() => handleToggleSet(focusedExercise.id, setItem.id)}
                    aria-label={`${p2.missionSetPrefix} ${idx + 1} ${focusedExercise.name}`}
                    className={`w-8 h-8 rounded-full flex items-center justify-center transition-all cursor-pointer ${
                      setItem.completed
                        ? 'bg-cyan-500 text-white shadow-[0_0_12px_rgba(34,211,238,0.6)]'
                        : 'bg-white dark:bg-slate-800 border border-cyan-300 dark:border-cyan-500/40 text-cyan-700 dark:text-cyan-300'
                    }`}
                  >
                    <Check className="w-4 h-4" />
                  </button>
                </div>
              ))
            )}
          </div>

          <button
            type="button"
            onClick={() => {
              setFocusedExerciseId(null);
              setSwapOpen(false);
            }}
            className="shrink-0 w-full guto-cyan-cta rounded-full py-2.5 text-xs font-extrabold uppercase tracking-[0.14em] cursor-pointer"
          >
            {lang === 'it-IT'
              ? 'Torna alla Sessione'
              : lang === 'en-US'
                ? 'Back to Mission'
                : 'Voltar à Missão'}
          </button>
        </div>
      )}

      {/* In-Chamber Time Adaptation Sheet */}
      {timeSheetOpen && (
        <div className="absolute inset-0 z-20 rounded-[20px] bg-[#f4f9fd]/98 dark:bg-[#09172b]/98 backdrop-blur-xl p-4 flex flex-col justify-between border border-cyan-200/80 dark:border-cyan-500/30">
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className="text-[10px] font-extrabold uppercase tracking-[0.16em] text-cyan-600 dark:text-cyan-400">
                {p2.missionAdaptTimeTitle}
              </p>
              <h2 className="font-display text-lg font-extrabold text-[#0D2235] dark:text-white mt-0.5">
                {lang === 'it-IT'
                  ? 'Solo la sessione di oggi'
                  : lang === 'en-US'
                    ? 'Today’s session only'
                    : 'Só a sessão de hoje'}
              </h2>
            </div>
            <button
              type="button"
              onClick={() => setTimeSheetOpen(false)}
              aria-label={p2.missionCancelSwapBtn}
              className="guto-orb-btn w-8 h-8 rounded-full flex items-center justify-center text-slate-600 dark:text-slate-200 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <form onSubmit={handleAdaptSubmit} className="space-y-4 my-auto">
            <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">
              {p2.missionAdaptTimeHint}{' '}
              <strong className="font-mono">({workout.baseDurationMin} min)</strong>
            </p>

            <div className="grid grid-cols-3 gap-2">
              {[20, 30, 45].map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setMinutesInput(String(preset))}
                  className={`rounded-2xl py-2.5 font-mono text-xs font-extrabold cursor-pointer transition-all ${
                    Number(minutesInput) === preset
                      ? 'guto-cyan-cta'
                      : 'guto-card text-[#0D2235] dark:text-white'
                  }`}
                >
                  {preset} min
                </button>
              ))}
            </div>

            <label className="block guto-card rounded-2xl p-3">
              <span className="block text-[10px] font-extrabold uppercase tracking-wider text-cyan-700 dark:text-cyan-400">
                {lang === 'it-IT'
                  ? 'MINUTI DISPONIBILI OGGI'
                  : lang === 'en-US'
                    ? 'MINUTES AVAILABLE TODAY'
                    : 'MINUTOS DISPONÍVEIS HOJE'}
              </span>
              <input
                type="number"
                min={15}
                max={120}
                value={minutesInput}
                onChange={(e) => setMinutesInput(e.target.value)}
                className="mt-1 w-full bg-transparent font-mono text-xl font-extrabold text-[#0D2235] dark:text-white focus:outline-none"
              />
            </label>

            <div className="flex gap-2">
              {workout.adaptedForMinutes && (
                <button
                  type="button"
                  onClick={() => {
                    onResetAdaptation();
                    setTimeSheetOpen(false);
                    setFeedback(
                      lang === 'it-IT'
                        ? 'Piano base ripristinato.'
                        : lang === 'en-US'
                          ? 'Base prescription restored.'
                          : 'Prescrição base restaurada.',
                    );
                  }}
                  className="guto-cyan-outline rounded-full px-4 py-3 text-xs font-extrabold inline-flex items-center gap-1.5 text-[#0D2235] dark:text-cyan-100 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Base
                </button>
              )}
              <button
                type="submit"
                className="flex-1 guto-cyan-cta rounded-full py-3 text-xs font-extrabold uppercase tracking-[0.14em] cursor-pointer"
              >
                {lang === 'it-IT'
                  ? 'ADATTA SOLO OGGI'
                  : lang === 'en-US'
                    ? 'ADAPT TODAY ONLY'
                    : 'AJUSTAR SÓ HOJE'}
              </button>
            </div>
          </form>

          <span />
        </div>
      )}
    </div>
  );
}
