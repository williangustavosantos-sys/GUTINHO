'use client';

import { useEffect, useState } from 'react';
import {
  ArrowLeftRight,
  Calendar,
  Check,
  CheckCircle2,
  ChevronRight,
  Clock,
  Droplet,
  Dumbbell,
  Film,
  Flame,
  HelpCircle,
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
import {
  authorizePrescriptionChange,
  calculateWorkoutSummary,
  evaluatePhysicalReadinessStatus,
  getActiveMemories,
  resolveOfficialDailyMission,
} from '@/lib/guto-engine';
import { getPhase2Copy } from '@/lib/guto-i18n';
import { getActiveOperationalFacts } from '@/lib/guto-memory';
import { resolveCatalogMediaForSessionExercise } from '@/lib/guto-exercise-catalog';
import { KB_TO_CATALOG_ID } from '@/lib/guto-plans';
import { findCompatibleExerciseAlternatives } from '@/lib/guto-training-kb';
import type {
  AppTab,
  DailyMissionOutcome,
  DailyMissionType,
  GutoState,
  WorkoutSession,
} from '@/lib/guto-types';

interface ExerciseMediaInfo {
  kbId: string;
  name: string;
  videoUrl: string | null;
  hasPhysicalMedia: boolean;
}

let cachedExerciseMediaMap: Record<string, ExerciseMediaInfo> | null = null;
let exerciseMediaPromise: Promise<Record<string, ExerciseMediaInfo>> | null = null;

function loadExerciseMediaMap(): Promise<Record<string, ExerciseMediaInfo>> {
  if (cachedExerciseMediaMap) return Promise.resolve(cachedExerciseMediaMap);
  if (!exerciseMediaPromise) {
    exerciseMediaPromise = fetch('/api/studio/exercises', { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        const map: Record<string, ExerciseMediaInfo> = {};
        const rawList = Array.isArray(data?.catalog)
          ? data.catalog
          : Array.isArray(data?.exercises)
            ? data.exercises
            : [];
        for (const ex of rawList as Array<{
          id?: string;
          name?: string;
          videoUrl?: string | null;
          hasPhysicalMedia?: boolean;
          prescribable?: boolean;
        }>) {
          if (!ex.id) continue;
          map[ex.id] = {
            kbId: ex.id,
            name: ex.name ?? ex.id,
            videoUrl: ex.videoUrl ?? null,
            hasPhysicalMedia: Boolean(ex.hasPhysicalMedia && (ex.prescribable ?? true)),
          };
        }
        cachedExerciseMediaMap = map;
        return map;
      })
      .catch(() => ({}));
  }
  return exerciseMediaPromise;
}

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
  onFinalizeWorkout: (
    outcome?: DailyMissionOutcome,
    feedbackDifficulty?: 'FACIL' | 'BOA' | 'PESADA' | 'DOR',
  ) => Promise<{ ok: boolean; xpAwarded: number; error?: string } | void> | void;
  onCompleteOfficialMission?: (params: {
    type?: DailyMissionType;
    outcome?: DailyMissionOutcome;
    opportunistic?: boolean;
    note?: string;
  }) => Promise<{ ok: boolean; xpAwarded: number; error?: string } | void> | void;
  onAskGuto?: (prompt: string) => void;
  onNavigate?: (tab: AppTab) => void;
}

function formatBadgeDate(iso: string, months: readonly string[]): string {
  const [, m, d] = iso.split('-');
  const idx = Math.max(0, Math.min(11, Number(m) - 1));
  return d && m ? `${d} ${months[idx]}` : iso;
}

function formatModalityBadge(modality?: string): string {
  if (modality === 'professional') return 'Profissional';
  if (modality === 'collaboration') return 'Colaboração';
  return 'GUTO';
}

export default function MissionView({
  state,
  onUpdateWorkout,
  onAdaptMinutes,
  onSwapExercise,
  onResetAdaptation,
  onFinalizeWorkout,
  onCompleteOfficialMission,
  onAskGuto,
  onNavigate,
}: MissionViewProps) {
  const { workout } = state;
  const lang = state.settings.language;
  const p2 = getPhase2Copy(lang);
  const summary = calculateWorkoutSummary(workout);
  const officialMission = resolveOfficialDailyMission(state);
  const physicalReadiness = evaluatePhysicalReadinessStatus(state);
  const sessionAdaptationAuth = authorizePrescriptionChange({
    state,
    domain: 'workout',
    changeKind: 'session_adaptation',
    actor: { role: 'student' },
  });
  const isAlreadyValidated =
    officialMission.status === 'COMPLETED' ||
    state.validatedWorkoutDates.includes(state.activeDate);
  const canAdaptSession =
    sessionAdaptationAuth.allowed && workout.status !== 'concluido' && !isAlreadyValidated;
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
  const [selectedOutcome, setSelectedOutcome] = useState<DailyMissionOutcome>('completed');
  const [feedbackDifficulty, setFeedbackDifficulty] = useState<'FACIL' | 'BOA' | 'PESADA' | 'DOR' | null>(null);
  const [restSecondsLeft, setRestSecondsLeft] = useState<number>(0);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [mediaMap, setMediaMap] = useState<Record<string, ExerciseMediaInfo>>(
    () => cachedExerciseMediaMap ?? {},
  );

  useEffect(() => {
    let active = true;
    loadExerciseMediaMap().then((map) => {
      if (active) setMediaMap(map);
    });
    return () => {
      active = false;
    };
  }, []);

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
  const resolvedFocusedMedia = focusedExercise
    ? resolveCatalogMediaForSessionExercise({
        catalogId: focusedExercise.catalogId ?? KB_TO_CATALOG_ID[focusedExercise.kbId ?? ''],
        kbId: focusedExercise.kbId,
        name: focusedExercise.name,
      })
    : null;
  const focusedMedia: ExerciseMediaInfo | null = resolvedFocusedMedia
    ? (mediaMap[resolvedFocusedMedia.entry.id] ?? {
        kbId: resolvedFocusedMedia.entry.id,
        name: resolvedFocusedMedia.entry.canonicalNamePt,
        videoUrl: resolvedFocusedMedia.videoUrl,
        hasPhysicalMedia: false,
      })
    : null;
  const mediaMapLoaded = Object.keys(mediaMap).length > 0;
  const hasVerifiedMediaFor = (ex: (typeof workout.exercises)[number]) => {
    const resolved = resolveCatalogMediaForSessionExercise({
      catalogId: ex.catalogId ?? KB_TO_CATALOG_ID[ex.kbId ?? ''],
      kbId: ex.kbId,
      name: ex.name,
    });
    return Boolean(resolved && mediaMap[resolved.entry.id]?.hasPhysicalMedia);
  };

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
    if (isAlreadyValidated) return;
    const nextActive = !sessionActive;
    if (nextActive && !mediaMapLoaded) {
      setFeedback(
        lang === 'it-IT'
          ? 'Catalogo delle dimostrazioni non ancora disponibile. Non è possibile iniziare senza verifica.'
          : lang === 'en-US'
            ? 'Demonstration catalog not available yet. Cannot start before verification.'
            : 'Catálogo de demonstrações ainda indisponível. Não é possível iniciar antes da verificação.',
      );
      return;
    }
    if (nextActive && mediaMapLoaded) {
      const unverified = workout.exercises.find((ex) => !hasVerifiedMediaFor(ex));
      if (unverified) {
        setFeedback(
          lang === 'it-IT'
            ? `Dimostrazione ufficiale verificata non disponibile per "${unverified.name}". Non è possibile iniziare senza il video ufficiale.`
            : lang === 'en-US'
              ? `Verified official demonstration unavailable for "${unverified.name}". Cannot start without the official video.`
              : `Demonstração oficial verificada indisponível para "${unverified.name}". Não é possível iniciar sem a mídia oficial.`,
        );
        return;
      }
    }
    setSessionActive(nextActive);
    if (nextActive && workout.status === 'pendente') {
      onUpdateWorkout({ ...workout, status: 'em_andamento' });
    }
  };

  const handleToggleSet = (exerciseId: string, setId: string) => {
    const targetExercise = workout.exercises.find((ex) => ex.id === exerciseId);
    const targetSet = targetExercise?.sets.find((s) => s.id === setId);
    if (targetExercise && targetSet && !targetSet.completed) {
      if (!mediaMapLoaded || !hasVerifiedMediaFor(targetExercise)) {
        setFeedback(
          lang === 'it-IT'
            ? `Dimostrazione ufficiale verificata non disponibile per "${targetExercise.name}".`
            : lang === 'en-US'
              ? `Verified official demonstration unavailable for "${targetExercise.name}".`
              : `Demonstração oficial verificada indisponível para "${targetExercise.name}".`,
        );
        return;
      }
    }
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

    // CONTRATO DE TREINO v1.2 — execucao de metodos:
    // - Exercicio em BLOCO (superserie/circuito): o descanso so ocorre
    //   quando TODOS os exercicios do bloco concluem a volta; antes
    //   disso o foco avanca para o proximo exercicio do bloco, sem
    //   cronometro — e assim que a associacao e executada de verdade.
    // - DROP_SET / REST_PAUSE: as series sao estagios — sem descanso
    //   automatico entre estagios; o descanso vale apos o ultimo.
    let nextActiveId = exerciseId;
    let effectiveRest = restSec;
    if (justCompleted) {
      const target = nextExercises.find((ex) => ex.id === exerciseId);
      const setIndex = target?.sets.findIndex((s) => s.id === setId) ?? -1;
      if (target?.blockId && setIndex >= 0) {
        const members = nextExercises
          .filter((ex) => ex.blockId === target.blockId)
          .sort((a, b) => (a.blockPosition ?? 0) - (b.blockPosition ?? 0));
        const roundDone = members.every((m) => m.sets[setIndex]?.completed);
        if (roundDone) {
          effectiveRest = Math.max(...members.map((m) => m.restSeconds));
        } else {
          effectiveRest = 0;
          const pos = members.findIndex((m) => m.id === exerciseId);
          for (let k = 1; k <= members.length; k++) {
            const cand = members[(pos + k) % members.length];
            if (!cand.sets[setIndex]?.completed) {
              nextActiveId = cand.id;
              break;
            }
          }
        }
      } else if (
        target &&
        (target.techniqueType === 'DROP_SET' || target.techniqueType === 'REST_PAUSE') &&
        setIndex >= 0 &&
        setIndex < target.sets.length - 1
      ) {
        effectiveRest = 0;
      }
    }
    onUpdateWorkout({
      ...workout,
      status: workout.status === 'pendente' ? 'em_andamento' : workout.status,
      activeExerciseId: nextActiveId,
      exercises: nextExercises,
    });
    if (nextActiveId !== exerciseId) setFocusedExerciseId(nextActiveId);
    if (justCompleted && effectiveRest > 0) {
      setRestSecondsLeft(effectiveRest);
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
    if (!canAdaptSession) {
      setTimeSheetOpen(false);
      setFeedback(sessionAdaptationAuth.reason);
      return;
    }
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

  const handleFinalize = async () => {
    if (!confirmCompleted || isRestDay) return;
    const result = await onFinalizeWorkout(selectedOutcome, feedbackDifficulty ?? undefined);
    if (result && !result.ok) {
      setFeedback(
        result.error ??
          (lang === 'it-IT'
            ? 'Impossibile salvare sul server ufficiale. Riprova.'
            : lang === 'en-US'
              ? 'Could not save to the official server. Please try again.'
              : 'Não foi possível salvar no servidor oficial. Nada foi confirmado.'),
      );
      return;
    }
    const awardedXp = result?.xpAwarded ?? 0;
    setFeedback(
      state.xpProtection.active
        ? lang === 'it-IT'
          ? 'Missione completata (XP protetto).'
          : lang === 'en-US'
            ? 'Mission completed (XP protected).'
            : 'Missão concluída (XP protegido).'
        : isAlreadyValidated || awardedXp <= 0
          ? lang === 'it-IT'
            ? 'Missione ufficiale di oggi già registrata.'
            : lang === 'en-US'
              ? 'Today’s official mission is recorded.'
              : 'Missão oficial de hoje registrada.'
          : lang === 'it-IT'
            ? `Missione ufficiale completata! +${awardedXp} XP nella riserva della Coppia.`
            : lang === 'en-US'
              ? `Official mission completed! +${awardedXp} XP added to Duo reserve.`
              : `Missão oficial concluída! +${awardedXp} XP na reserva da Dupla.`,
    );
  };

  const askGutoAboutExercise = (exerciseName: string, muscleGroup: string, setsInfo: string) => {
    const prompt =
      lang === 'it-IT'
        ? `Ho un dubbio sull'esercizio "${exerciseName}" (${muscleGroup}, ${setsInfo}). Puoi spiegarmi esecuzione, postura o un'alternativa sicura per oggi?`
        : lang === 'en-US'
          ? `I have a question about "${exerciseName}" (${muscleGroup}, ${setsInfo}). Can you guide me on form, breathing, or a safe swap for today?`
          : `Tenho uma dúvida sobre o exercício "${exerciseName}" (${muscleGroup}, ${setsInfo}). Pode me orientar na execução ou alternativa segura pra hoje?`;
    if (onAskGuto) {
      onAskGuto(prompt);
    } else if (onNavigate) {
      onNavigate('guto');
    }
  };

  // A tela de segurança física substitui a Missão apenas quando a missão
  // oficial do dia É o treino. Com a prontidão pendente, o resolvedor oficial
  // atribui HYDRATION ao dia — esconder essa missão atrás da tela de segurança
  // a tornava impossível de concluir, mas a virada de dia cobrava -20 XP por
  // ela (DOT-02). Acessibilidade da missão é por tipo, como na elegibilidade.
  if (!physicalReadiness.ready && officialMission.type === 'WORKOUT') {
    const isPausedForSafety = physicalReadiness.status === 'paused_for_safety';
    return (
      <div
        data-testid={
          isPausedForSafety
            ? 'mission-workout-paused-for-safety'
            : 'mission-physical-readiness-pending'
        }
        className="flex-1 min-h-0 flex flex-col justify-between gap-3 overflow-hidden"
      >
        <div className="shrink-0 guto-card rounded-[20px] p-3 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className={`w-10 h-10 rounded-full bg-white/95 dark:bg-slate-900 border-2 flex items-center justify-center shrink-0 ${isPausedForSafety ? 'border-rose-300/90 dark:border-rose-400/50' : 'border-amber-300/90 dark:border-amber-400/50'}`}>
              <Shield className={`w-5 h-5 ${isPausedForSafety ? 'text-rose-500' : 'text-amber-500'}`} />
            </div>
            <div className="min-w-0">
              <p className={`text-[9.5px] font-extrabold uppercase tracking-[0.14em] ${isPausedForSafety ? 'text-rose-600 dark:text-rose-400' : 'text-amber-600 dark:text-amber-400'}`}>
                {isPausedForSafety
                  ? lang === 'en-US'
                    ? 'SAFETY PAUSE · WORKOUT REVIEW'
                    : lang === 'it-IT'
                      ? 'PAUSA DI SICUREZZA · ALLENAMENTO'
                      : 'PAUSA DE SEGURANÇA · TREINO'
                  : lang === 'en-US'
                    ? 'SAFETY CHECK · PHYSICAL READINESS'
                    : lang === 'it-IT'
                      ? 'SICUREZZA · PRONTEZZA FISICA'
                      : 'SEGURANÇA · PRONTIDÃO FÍSICA'}
              </p>
              <h1 className="font-display text-base font-extrabold tracking-tight text-[#0D2235] dark:text-white leading-none mt-0.5">
                {isPausedForSafety
                  ? lang === 'en-US'
                    ? 'Session paused for safety'
                    : lang === 'it-IT'
                      ? 'Sessione in pausa per sicurezza'
                      : 'Treino pausado por segurança'
                  : lang === 'en-US'
                    ? 'Workout awaiting confirmation'
                    : lang === 'it-IT'
                      ? 'Allenamento in attesa di conferma'
                      : 'Treino aguardando confirmação'}
              </h1>
            </div>
          </div>
          <div className="shrink-0 inline-flex items-center gap-1 rounded-full bg-white/90 dark:bg-slate-800/90 border border-amber-200/80 dark:border-amber-500/30 px-2.5 py-1 text-[10px] font-mono font-extrabold text-[#0D2235] dark:text-amber-100">
            <Calendar className="w-3 h-3 text-amber-500" />
            <span>{formatBadgeDate(workout.date, p2.monthsUpper)}</span>
          </div>
        </div>

        <div className="flex-1 min-h-0 guto-card rounded-[22px] p-5 flex flex-col items-center justify-center text-center gap-3 overflow-y-auto">
          <div className={`w-14 h-14 rounded-full border-2 flex items-center justify-center ${isPausedForSafety ? 'bg-rose-50/90 dark:bg-rose-500/15 border-rose-200/90 dark:border-rose-500/35' : 'bg-amber-50/90 dark:bg-amber-500/15 border-amber-200/90 dark:border-amber-500/35'}`}>
            <Shield className={`w-7 h-7 ${isPausedForSafety ? 'text-rose-500' : 'text-amber-500'}`} />
          </div>
          <h2 className="font-display text-lg font-extrabold text-[#0D2235] dark:text-white">
            {isPausedForSafety
              ? lang === 'en-US'
                ? 'Incompatible exercises detected'
                : lang === 'it-IT'
                  ? 'Esercizi incompatibili rilevati'
                  : 'Sessão pausada por limitação ativa'
              : lang === 'en-US'
                ? 'Confirm physical conditions first'
                : lang === 'it-IT'
                  ? 'Conferma prima le tue condizioni fisiche'
                  : 'Confirme suas condições físicas primeiro'}
          </h2>
          <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300 max-w-xs">
            {physicalReadiness.reason}
          </p>
          {isPausedForSafety && physicalReadiness.unsafeExercises.length > 0 && (
            <div className="w-full max-w-xs rounded-xl bg-rose-50/80 dark:bg-rose-950/35 border border-rose-200/80 dark:border-rose-500/30 p-2.5 text-left space-y-1">
              {physicalReadiness.unsafeExercises.map((u) => (
                <p key={u.id} className="text-[11px] font-semibold text-rose-900 dark:text-rose-100">
                  • {u.name}
                </p>
              ))}
            </div>
          )}
          <div className="w-full max-w-xs pt-1">
            <button
              type="button"
              onClick={() => {
                if (onAskGuto) {
                  onAskGuto(
                    isPausedForSafety
                      ? lang === 'en-US'
                        ? 'My workout was paused for safety due to my limitation. Let’s adapt or clarify it.'
                        : lang === 'it-IT'
                          ? 'Il mio allenamento è in pausa per sicurezza a causa della mia limitazione. Adattiamolo o chiariamo.'
                          : 'Meu treino ficou pausado por segurança por causa da minha limitação. Vamos adaptar ou esclarecer.'
                      : lang === 'en-US'
                        ? 'I want to confirm my physical conditions before unlocking my workout.'
                        : lang === 'it-IT'
                          ? 'Voglio confermare le mie condizioni fisiche prima di sbloccare l’allenamento.'
                          : 'Quero confirmar minhas condições físicas antes de liberar o treino.',
                  );
                } else {
                  onNavigate?.('guto');
                }
              }}
              className="w-full guto-cyan-cta rounded-full py-2.5 px-4 text-xs font-extrabold inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              <MessageCircle className="w-4 h-4" />
              {isPausedForSafety
                ? lang === 'en-US'
                  ? 'Adapt in Chat'
                  : lang === 'it-IT'
                    ? 'Adatta in Chat'
                    : 'Esclarecer no Chat'
                : lang === 'en-US'
                  ? 'Confirm in Chat'
                  : lang === 'it-IT'
                    ? 'Conferma in Chat'
                    : 'Confirmar no Chat'}
            </button>
          </div>
        </div>
      </div>
    );
  }

  // Dia de descanso OU missão oficial de hidratação (inclui o dia de treino
  // com prontidão física pendente, em que o resolvedor atribui HYDRATION):
  // a missão de hidratação é sempre exibida e concluível.
  if (isRestDay || officialMission.type === 'HYDRATION') {
    const hydrationDone = officialMission.status === 'COMPLETED';
    return (
      <div className="flex-1 min-h-0 flex flex-col justify-between gap-3 overflow-hidden">
        <div className="shrink-0 guto-card rounded-[20px] p-3 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-10 h-10 rounded-full bg-white/95 dark:bg-slate-900 border-2 border-cyan-300/90 dark:border-cyan-400/50 flex items-center justify-center shrink-0">
              <Droplet className="w-5 h-5 text-cyan-500" />
            </div>
            <div className="min-w-0">
              <p className="text-[9.5px] font-extrabold uppercase tracking-[0.14em] text-cyan-600 dark:text-cyan-400">
                {lang === 'en-US'
                  ? 'OFFICIAL MISSION · HYDRATION'
                  : lang === 'it-IT'
                    ? 'MISSIONE UFFICIALE · IDRATAZIONE'
                    : 'MISSÃO OFICIAL · HIDRATAÇÃO'}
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

        {feedback && (
          <div className="shrink-0 rounded-xl bg-cyan-50/95 dark:bg-cyan-950/60 border border-cyan-200 dark:border-cyan-500/30 px-3 py-1.5 text-[11px] font-semibold text-cyan-900 dark:text-cyan-100">
            {feedback}
          </div>
        )}

        <div className="flex-1 min-h-0 guto-card rounded-[22px] p-4 flex flex-col items-center justify-center text-center gap-3 overflow-y-auto">
          <div className="w-14 h-14 rounded-full bg-cyan-50/90 dark:bg-cyan-500/15 border-2 border-cyan-200/90 dark:border-cyan-500/35 flex items-center justify-center">
            <Moon className="w-7 h-7 text-cyan-500" />
          </div>
          <h2 className="font-display text-lg font-extrabold text-[#0D2235] dark:text-white">
            {workout.title || p2.missionRestTitle}
          </h2>
          <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300 max-w-xs">
            {lang === 'en-US'
              ? `Rest day! Your official mission today is Hydration (${(state.settings.waterMl / 1000).toFixed(1)}L). Confirming in good faith grants +30 XP.`
              : lang === 'it-IT'
                ? `Giorno di riposo! La tua missione ufficiale oggi è Idratazione (${(state.settings.waterMl / 1000).toFixed(1)}L). Confermarla vale +30 XP.`
                : `Dia de descanso! Sua missão oficial de hoje é Hidratação (${(state.settings.waterMl / 1000).toFixed(1)}L). Confirmar de boa-fé vale +30 XP.`}
          </p>

          {onCompleteOfficialMission && (
            <div className="w-full max-w-xs space-y-2 pt-1">
              <button
                type="button"
                disabled={hydrationDone}
                onClick={() => {
                  onCompleteOfficialMission({ type: 'HYDRATION', outcome: 'completed' });
                  setFeedback(
                    state.xpProtection.active
                      ? 'Hidratação oficial registrada (XP protegido).'
                      : 'Missão oficial de Hidratação concluída! +30 XP.',
                  );
                }}
                className={`w-full rounded-full py-2.5 px-4 inline-flex items-center justify-center gap-2 text-xs font-extrabold uppercase tracking-[0.1em] transition-all ${
                  hydrationDone
                    ? 'bg-emerald-50 text-emerald-800 border border-emerald-200 cursor-default'
                    : 'guto-cyan-cta cursor-pointer'
                }`}
              >
                {hydrationDone ? (
                  <>
                    <CheckCircle2 className="w-4 h-4" />
                    {lang === 'en-US'
                      ? 'HYDRATION COMPLETED (+30 XP)'
                      : lang === 'it-IT'
                        ? 'IDRATAZIONE COMPLETATA (+30 XP)'
                        : 'HIDRATAÇÃO CONCLUÍDA (+30 XP)'}
                  </>
                ) : (
                  <>
                    <Droplet className="w-4 h-4" />
                    {lang === 'en-US'
                      ? 'CONFIRM HYDRATION (+30 XP)'
                      : lang === 'it-IT'
                        ? 'CONFERMA IDRATAZIONE (+30 XP)'
                        : 'CONCLUIR HIDRATAÇÃO (+30 XP)'}
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={() => {
                  onCompleteOfficialMission({
                    type: 'WORKOUT',
                    outcome: 'completed',
                    opportunistic: true,
                    note: 'Treino oportunista registrado no dia de descanso',
                  });
                  setFeedback(
                    lang === 'en-US'
                      ? 'Opportunistic workout logged (+0 extra XP · hydration mission preserved).'
                      : 'Treino oportunista registrado (+0 XP extra · missão de hidratação preservada).',
                  );
                }}
                className="w-full guto-cyan-outline rounded-full py-2 px-3 inline-flex items-center justify-center gap-1.5 text-[10.5px] font-extrabold text-[#0D2235] dark:text-cyan-100 cursor-pointer"
              >
                <Dumbbell className="w-3.5 h-3.5 text-cyan-600" />
                {lang === 'en-US'
                  ? 'Log opportunistic workout (+0 extra XP)'
                  : 'Registrar treino oportunista (+0 XP extra)'}
              </button>
            </div>
          )}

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
              <div className="flex items-center gap-1.5 flex-wrap">
                <h1 className="font-display text-base font-extrabold tracking-tight text-[#0D2235] dark:text-white leading-none">
                  {p2.missionEyebrow}
                </h1>
                <span className="rounded-full bg-cyan-50 dark:bg-cyan-500/15 border border-cyan-200/80 dark:border-cyan-500/30 px-2 py-0.5 text-[9px] font-extrabold uppercase tracking-wider text-cyan-700 dark:text-cyan-300">
                  {formatModalityBadge(state.weeklyPlan.modality)}
                </span>
              </div>
              <p className="text-[9.5px] font-bold uppercase tracking-[0.1em] text-slate-500 dark:text-slate-400 truncate mt-1">
                {p2.objectiveLabels[workout.objective].toUpperCase()} · +30 XP OFICIAL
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
          {isAlreadyValidated ? (
            <button
              type="button"
              disabled
              className="flex-1 rounded-full py-2.5 px-3 flex items-center justify-center gap-1.5 text-[11px] font-extrabold uppercase tracking-[0.12em] bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-500/30 text-emerald-800 dark:text-emerald-200 cursor-default"
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              {lang === 'it-IT'
                ? 'ALLENAMENTO COMPLETATO'
                : lang === 'en-US'
                  ? 'WORKOUT COMPLETED'
                  : 'TREINO CONCLUÍDO'}
            </button>
          ) : (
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
          )}

          <button
            type="button"
            disabled={!canAdaptSession}
            title={!canAdaptSession ? sessionAdaptationAuth.reason : undefined}
            onClick={() => {
              if (!canAdaptSession) {
                setFeedback(sessionAdaptationAuth.reason);
                return;
              }
              setTimeSheetOpen(true);
            }}
            className={`shrink-0 rounded-full py-2.5 px-3 inline-flex items-center gap-1 text-[10.5px] font-extrabold ${
              canAdaptSession
                ? 'guto-cyan-outline text-[#0D2235] dark:text-cyan-100 cursor-pointer'
                : 'bg-slate-100 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 text-slate-400 dark:text-slate-500 cursor-not-allowed'
            }`}
          >
            <SlidersHorizontal className={`w-3.5 h-3.5 ${canAdaptSession ? 'text-cyan-600' : 'text-slate-400'}`} />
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
                : isAlreadyValidated
                  ? lang === 'it-IT'
                    ? 'SESSIONE COMPLETATA · REGISTRO FINALE'
                    : lang === 'en-US'
                      ? 'SESSION COMPLETED · FINAL RECORD'
                      : 'SESSÃO CONCLUÍDA · REGISTRO FINAL'
                  : lang === 'it-IT'
                    ? 'AVANZAMENTO SESSIONE'
                    : lang === 'en-US'
                      ? 'SESSION PROGRESS'
                      : 'PROGRESSO DA SESSÃO'}
            </span>
            <span className="font-mono tabular-nums text-cyan-700 dark:text-cyan-300">
              {summary.completedSets}/{summary.totalSets} {p2.missionSetsLabel.toLowerCase()} ·{' '}
              {summary.completionPct}%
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

      {/* Compact Interactive Exercises List with contextual "?" button */}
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
              ? 'Tocca per video/serie o ?'
              : lang === 'en-US'
                ? 'Tap for video/sets or ?'
                : 'Toque para vídeo/séries ou ?'}
          </span>
        </div>

        {workout.exercises.map((exercise, exIndex) => {
          const doneCount = exercise.sets.filter((s) => s.completed).length;
          const allDone = doneCount === exercise.sets.length && exercise.sets.length > 0;
          const setsInfo = `${exercise.sets.length}×${exercise.sets[0]?.reps ?? 10}`;
          const methodLabel = exercise.blockKind
            ? ` · ${
                exercise.blockKind === 'circuit'
                  ? lang === 'it-IT'
                    ? 'Circuito'
                    : 'Circuito'
                  : lang === 'it-IT'
                    ? 'Superserie'
                    : lang === 'en-US'
                      ? 'Superset'
                      : 'Supersérie'
              } ${exercise.blockPosition ?? ''}`
            : exercise.techniqueType === 'DROP_SET'
              ? ' · Drop set'
              : exercise.techniqueType === 'REST_PAUSE'
                ? ' · Rest-pause'
                : '';
          return (
            <div
              key={exercise.id}
              className={`w-full guto-card rounded-[18px] px-2.5 py-2 flex items-center justify-between gap-2 transition-all hover:border-cyan-300/90 ${
                allDone ? 'border-cyan-300/80 bg-cyan-50/40 dark:bg-cyan-950/30' : ''
              }`}
            >
              <button
                type="button"
                onClick={() => {
                  setFocusedExerciseId(exercise.id);
                  setSwapOpen(false);
                  onUpdateWorkout({ ...workout, activeExerciseId: exercise.id });
                }}
                className="flex-1 min-w-0 flex items-center gap-2.5 text-left cursor-pointer"
              >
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
                    · {setsInfo} · {exercise.restSeconds}s{methodLabel}
                  </p>
                </div>
              </button>

              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() =>
                    askGutoAboutExercise(exercise.name, exercise.muscleGroup, setsInfo)
                  }
                  aria-label={`Perguntar ao GUTO sobre ${exercise.name}`}
                  title={`Perguntar ao GUTO sobre ${exercise.name}`}
                  className="w-7 h-7 rounded-full bg-cyan-50 dark:bg-cyan-500/15 border border-cyan-200/80 dark:border-cyan-500/30 flex items-center justify-center text-cyan-700 dark:text-cyan-300 hover:bg-cyan-100 cursor-pointer"
                >
                  <HelpCircle className="w-3.5 h-3.5" />
                </button>
                <span className="font-mono text-[11px] font-extrabold text-cyan-800 dark:text-cyan-300 bg-cyan-50 dark:bg-cyan-500/15 px-2 py-0.5 rounded-full tabular-nums">
                  {doneCount}/{exercise.sets.length}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setFocusedExerciseId(exercise.id);
                    setSwapOpen(false);
                    onUpdateWorkout({ ...workout, activeExerciseId: exercise.id });
                  }}
                  aria-label={`Abrir séries de ${exercise.name}`}
                  className="p-0.5 text-cyan-500 cursor-pointer"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {/* Pinned Compact Finalize Strip with Good-Faith Outcomes */}
      <div className="shrink-0 pt-1 border-t border-slate-200/70 dark:border-slate-800 space-y-1.5">
        {!isAlreadyValidated && (
          <div className="flex items-center justify-between gap-1">
            <span className="text-[9.5px] font-bold uppercase tracking-wider text-slate-500">
              {lang === 'en-US' ? 'Status' : 'Entrega'}:
            </span>
            <div className="flex items-center gap-1">
              {(
                [
                  ['completed', lang === 'en-US' ? 'Full' : 'Completo'],
                  ['partial', lang === 'en-US' ? 'Partial' : 'Parcial'],
                  ['interrupted_adapted', lang === 'en-US' ? 'Adapted' : 'Adaptado'],
                ] as const
              ).map(([val, label]) => (
                <button
                  key={val}
                  type="button"
                  onClick={() => setSelectedOutcome(val)}
                  className={`rounded-full px-2 py-0.5 text-[9.5px] font-extrabold cursor-pointer transition-all ${
                    selectedOutcome === val
                      ? 'bg-cyan-500 text-white'
                      : 'bg-white/80 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-cyan-200/70'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        )}

        {!isAlreadyValidated && (
          <div className="flex items-center justify-between gap-1">
            <span className="text-[9.5px] font-bold uppercase tracking-wider text-slate-500">
              {lang === 'it-IT'
                ? "Com'e andata? (facoltativo)"
                : lang === 'en-US'
                  ? 'How was it? (optional)'
                  : 'Como foi? (opcional)'}
            </span>
            <div className="flex items-center gap-1">
              {(
                [
                  ['FACIL', lang === 'it-IT' ? 'Facile' : lang === 'en-US' ? 'Easy' : 'Fácil'],
                  ['BOA', lang === 'it-IT' ? 'Giusto' : lang === 'en-US' ? 'Just right' : 'Na medida'],
                  ['PESADA', lang === 'it-IT' ? 'Pesante' : lang === 'en-US' ? 'Hard' : 'Pesado'],
                  ['DOR', lang === 'it-IT' ? 'Dolore' : lang === 'en-US' ? 'Pain' : 'Com dor'],
                ] as const
              ).map(([val, label]) => (
                <button
                  key={val}
                  type="button"
                  onClick={() => setFeedbackDifficulty((cur) => (cur === val ? null : val))}
                  className={`rounded-full px-2 py-0.5 text-[9.5px] font-extrabold cursor-pointer transition-all ${
                    feedbackDifficulty === val
                      ? 'bg-cyan-500 text-white'
                      : 'bg-white/80 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-cyan-200/70'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="flex items-center gap-2">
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
            disabled={!confirmCompleted || isAlreadyValidated}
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
      </div>

      {/* In-Chamber Exercise Execution, Video Player & KB Swap Overlay Sheet */}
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
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() =>
                  askGutoAboutExercise(
                    focusedExercise.name,
                    focusedExercise.muscleGroup,
                    `${focusedExercise.sets.length}×${focusedExercise.sets[0]?.reps ?? 10}`,
                  )
                }
                aria-label={`Perguntar ao GUTO sobre ${focusedExercise.name}`}
                className="guto-orb-btn w-8 h-8 rounded-full flex items-center justify-center text-cyan-600 dark:text-cyan-300 cursor-pointer"
              >
                <HelpCircle className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => {
                  setFocusedExerciseId(null);
                  setSwapOpen(false);
                }}
                aria-label={p2.missionCancelSwapBtn}
                className="guto-orb-btn w-8 h-8 rounded-full flex items-center justify-center text-slate-600 dark:text-slate-200 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Original Exercise Video Slot (plays physical MP4 when transferred; honest status when missing) */}
          <div className="shrink-0 rounded-2xl overflow-hidden border border-cyan-200/80 dark:border-cyan-500/30 bg-slate-950/90">
            {focusedMedia?.hasPhysicalMedia && focusedMedia.videoUrl ? (
              <video
                key={focusedMedia.videoUrl}
                src={focusedMedia.videoUrl}
                autoPlay
                loop
                muted
                playsInline
                controls
                className="w-full h-32 object-cover"
              />
            ) : (
              <div className="px-3 py-2.5 flex items-center gap-2.5 text-left bg-slate-900/90 text-slate-200">
                <div className="w-9 h-9 rounded-xl bg-cyan-500/15 border border-cyan-400/30 flex items-center justify-center shrink-0">
                  <Film className="w-4 h-4 text-cyan-400" />
                </div>
                <div className="min-w-0">
                  <p className="text-[10.5px] font-extrabold text-white">
                    {lang === 'en-US'
                      ? 'Original demonstration video awaiting transfer'
                      : 'Vídeo original aguardando transferência'}
                  </p>
                  <p className="text-[9.5px] font-mono text-cyan-300/80 truncate">
                    {focusedMedia?.videoUrl ??
                      (lang === 'en-US'
                        ? 'No verified official demonstration'
                        : lang === 'it-IT'
                          ? 'Nessuna dimostrazione ufficiale verificata'
                          : 'Sem demonstração oficial verificada')}
                  </p>
                </div>
              </div>
            )}
          </div>

          <div className="shrink-0 flex items-center justify-between gap-2">
            <button
              type="button"
              disabled={!canAdaptSession}
              title={!canAdaptSession ? sessionAdaptationAuth.reason : undefined}
              onClick={() => {
                if (!canAdaptSession) {
                  setFeedback(sessionAdaptationAuth.reason);
                  return;
                }
                setSwapOpen((prev) => !prev);
              }}
              className={`rounded-full px-3 py-1.5 text-[10.5px] font-extrabold inline-flex items-center gap-1.5 transition-all ${
                !canAdaptSession
                  ? 'bg-slate-100 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 text-slate-400 dark:text-slate-500 cursor-not-allowed'
                  : swapOpen
                    ? 'guto-cyan-cta cursor-pointer'
                    : 'guto-cyan-outline text-[#0D2235] dark:text-cyan-100 cursor-pointer'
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
                          handleUpdateSetField(
                            focusedExercise.id,
                            setItem.id,
                            'reps',
                            e.target.value,
                          )
                        }
                        aria-label={`${p2.missionSetPrefix} ${idx + 1} ${p2.missionRepsSuffix}`}
                        className="w-12 rounded-lg bg-white dark:bg-slate-800 border border-cyan-200/80 dark:border-slate-700 px-1.5 py-1 text-center font-mono text-xs font-bold text-[#0D2235] dark:text-white tabular-nums"
                      />
                      {p2.missionRepsSuffix}
                    </label>
                    <label className="inline-flex items-center gap-1 text-[11px] text-slate-500">
                      {(() => {
                        const isManualLoadPending =
                          setItem.weightKg === 0 &&
                          focusedExercise.equipment !== 'peso_corporal' &&
                          Boolean(
                            focusedExercise.loadPending ||
                              focusedExercise.adaptedFromName ||
                              (focusedExercise.notes ?? '').includes('Carga não prescrita'),
                          );
                        return (
                          <>
                            <input
                              type="number"
                              min={0}
                              value={isManualLoadPending ? '' : setItem.weightKg}
                              placeholder={
                                isManualLoadPending
                                  ? lang === 'it-IT'
                                    ? 'Regola'
                                    : lang === 'en-US'
                                      ? 'Adjust'
                                      : 'Ajustar'
                                  : undefined
                              }
                              onChange={(e) =>
                                handleUpdateSetField(
                                  focusedExercise.id,
                                  setItem.id,
                                  'weightKg',
                                  e.target.value,
                                )
                              }
                              aria-label={`${p2.missionSetPrefix} ${idx + 1} kg`}
                              className="w-16 rounded-lg bg-white dark:bg-slate-800 border border-cyan-200/80 dark:border-slate-700 px-1.5 py-1 text-center font-mono text-xs font-bold text-[#0D2235] dark:text-white placeholder:text-[10px] placeholder:font-sans placeholder:text-amber-600 dark:placeholder:text-amber-400 tabular-nums"
                            />
                            {isManualLoadPending
                              ? lang === 'it-IT'
                                ? 'kg (manuale)'
                                : lang === 'en-US'
                                  ? 'kg (adjust)'
                                  : 'kg (ajustar)'
                              : 'kg'}
                          </>
                        );
                      })()}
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
