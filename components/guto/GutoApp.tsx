'use client';

import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Dumbbell,
  MapPin,
  MessageCircle,
  Settings,
  Shield,
  Swords,
  TrendingUp,
  UtensilsCrossed,
  Volume2,
  VolumeX,
} from 'lucide-react';
import ActivationFlow from './ActivationFlow';
import type { AvatarMood } from './GutoAvatar';
import GutoHubView from './GutoHubView';
import MissionView from './MissionView';
import DietView from './DietView';
import ArenaView from './ArenaView';
import EvolveView from './EvolveView';
import JourneyView from './JourneyView';
import SettingsModal from './SettingsModal';
import { createInitialGutoState, getLocalIsoDate } from '@/lib/guto-seed';
import {
  getNavLabels,
  getPhase2Copy,
  getProposalConfirmationLine,
  getProposalRejectionLine,
} from '@/lib/guto-i18n';
import {
  getActiveOperationalFacts,
  resolveFoodRestrictionClarification,
} from '@/lib/guto-memory';
import { buildWorkoutSessionForDate } from '@/lib/guto-plans';
import {
  adaptWorkoutForMinutes,
  advanceStateToDate,
  appendDecisionAudit,
  applyInitialCalibration,
  calculateEvolutionStage,
  calculateNutritionSummary,
  calculateStreakDays,
  calculateWorkoutSummary,
  cancelOrRescheduleCommitmentWithCascade,
  commitProposal,
  completeActivationPacto,
  completeOfficialDailyMission,
  detectScheduleConflicts,
  finalizeWorkoutSession,
  generateDeterministicId,
  getActiveMemories,
  rejectProposal,
  sortCommitmentsChronologically,
  swapWorkoutExercise,
  updateCalibrationProfileAndReevaluate,
  validateGutoStateSnapshot,
} from '@/lib/guto-engine';
import type {
  AppLanguage,
  AppTab,
  BodyCalibration,
  Commitment,
  DailyMissionOutcome,
  DailyMissionType,
  DuplaMessage,
  ExecutedToolAudit,
  FitnessObjective,
  GoalSettings,
  GutoState,
  MealEntry,
  MemoryEntry,
  OnboardingStep,
  PendingProposal,
  WorkoutSession,
} from '@/lib/guto-types';

const STORAGE_KEY_V2 = 'guto_os_state_v2';
const STORAGE_KEY_V1 = 'guto_os_state_v1';

const NAV_ITEMS: ReadonlyArray<{
  id: AppTab;
  label: string;
  icon: typeof MessageCircle;
}> = [
  { id: 'guto', label: 'GUTO', icon: MessageCircle },
  { id: 'missao', label: 'MISSÃO', icon: Dumbbell },
  { id: 'dieta', label: 'DIETA', icon: UtensilsCrossed },
  { id: 'arena', label: 'ARENA', icon: Swords },
  { id: 'evoluir', label: 'EVOLUIR', icon: TrendingUp },
  { id: 'percurso', label: 'PERCURSO', icon: MapPin },
];

interface GutoAppProps {
  initialState: GutoState;
  loadedFromServer?: boolean;
  autoStart?: boolean;
}

function readLocalBackupState(): GutoState | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw =
      window.localStorage.getItem(STORAGE_KEY_V2) ??
      window.localStorage.getItem(STORAGE_KEY_V1);
    if (raw) {
      const parsed = JSON.parse(raw) as unknown;
      return validateGutoStateSnapshot(parsed);
    }
  } catch {
    // Ignore unavailable storage gracefully
  }
  return null;
}

export default function GutoApp({
  initialState,
  loadedFromServer = false,
  autoStart = false,
}: GutoAppProps) {
  const [state, setState] = useState<GutoState>(initialState);
  const [activeTab, setActiveTab] = useState<AppTab>('guto');
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [isAiLoading, setIsAiLoading] = useState(false);
  const [isEvaluatingProactive, setIsEvaluatingProactive] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [avatarMood, setAvatarMood] = useState<AvatarMood>('idle');
  const [avatarReaction, setAvatarReaction] = useState<string | null>(null);
  const [evolutionBanner, setEvolutionBanner] = useState<string | null>(null);
  const [hasHydratedServer, setHasHydratedServer] = useState(loadedFromServer);
  const proactiveCheckedRef = useRef(false);
  const skipNextServerSyncRef = useRef(false);
  const latestStateRef = useRef<GutoState>(state);
  const serverRevisionByUserRef = useRef<Map<string, number>>(
    new Map([[initialState.access.userId, initialState.revision]]),
  );
  const syncInFlightRef = useRef(false);
  const syncPendingRef = useRef(false);
  const syncTimerRef = useRef<number | null>(null);
  const isPhase2Active = state.activation.completed || autoStart;

  useEffect(() => {
    latestStateRef.current = state;
    const uid = state.access.userId;
    const known = serverRevisionByUserRef.current.get(uid) ?? 0;
    if (state.revision > known) {
      serverRevisionByUserRef.current.set(uid, state.revision);
    }
  }, [state]);

  useEffect(() => {
    void import('@/lib/firebase-client').then((m) => m.testFirestoreConnection());
  }, []);

  // Post-hydration reconciliation: restore returning Duo from server (catching Coach updates + date rollover)
  useEffect(() => {
    let cancelled = false;
    const initialUserId = latestStateRef.current.access.userId;

    async function reconcilePersistence() {
      try {
        if (loadedFromServer) {
          const today = getLocalIsoDate(new Date(), latestStateRef.current.timezone);
          if (latestStateRef.current.activation.completed && today > latestStateRef.current.activeDate) {
            setState((prev) => advanceStateToDate(prev, today));
          }
          return;
        }

        const localBackup = readLocalBackupState();
        const targetUserId =
          localBackup && localBackup.access.userId !== 'pending-onboarding'
            ? localBackup.access.userId
            : initialUserId !== 'pending-onboarding'
              ? initialUserId
              : null;

        if (!targetUserId) {
          return;
        }

        const res = await fetch(`/api/state?userId=${encodeURIComponent(targetUserId)}`, {
          cache: 'no-store',
        });
        if (res.ok && !cancelled) {
          const data = (await res.json()) as { state: GutoState | null };
          if (data.state) {
            const validated = validateGutoStateSnapshot(data.state);
            if (validated) {
              const today = getLocalIsoDate(new Date(), validated.timezone);
              const rolled =
                validated.activation.completed && today > validated.activeDate
                  ? advanceStateToDate(validated, today)
                  : validated;
              setState(rolled);
              return;
            }
          }
        }

        if (!cancelled && localBackup && localBackup.access.userId !== 'pending-onboarding') {
          const today = getLocalIsoDate(new Date(), localBackup.timezone);
          const rolled =
            localBackup.activation.completed && today > localBackup.activeDate
              ? advanceStateToDate(localBackup, today)
              : localBackup;
          setState(rolled);
        }
      } catch {
        if (!cancelled && !loadedFromServer) {
          const localBackup = readLocalBackupState();
          if (localBackup && localBackup.access.userId !== 'pending-onboarding') {
            setState(localBackup);
          }
        }
      } finally {
        if (!cancelled) {
          setHasHydratedServer(true);
        }
      }
    }

    void reconcilePersistence();
    return () => {
      cancelled = true;
    };
  }, [loadedFromServer]);

  // Persist unified operational reality to localStorage and race-free serialized server sync
  useEffect(() => {
    if (!hasHydratedServer) return;
    if (state.access.userId === 'pending-onboarding') return;
    try {
      window.localStorage.setItem(STORAGE_KEY_V2, JSON.stringify(state));
    } catch {
      // Ignore quota errors gracefully
    }

    if (skipNextServerSyncRef.current) {
      skipNextServerSyncRef.current = false;
      return;
    }

    const flushServerSync = () => {
      if (syncInFlightRef.current) {
        syncPendingRef.current = true;
        return;
      }
      const snapshot = latestStateRef.current;
      const uid = snapshot.access.userId;
      if (!uid || uid === 'pending-onboarding') return;

      const effectiveRevision = Math.max(
        snapshot.revision,
        serverRevisionByUserRef.current.get(uid) ?? 0,
      );
      const payloadState: GutoState =
        effectiveRevision !== snapshot.revision
          ? { ...snapshot, revision: effectiveRevision }
          : snapshot;

      syncInFlightRef.current = true;
      syncPendingRef.current = false;

      void fetch('/api/state', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ state: payloadState }),
      })
        .then(async (res) => {
          const payload = (await res.json()) as {
            ok?: boolean;
            conflict?: boolean;
            state?: GutoState;
            serverState?: GutoState;
          };
          if (res.status === 409 && payload.serverState) {
            const validated = validateGutoStateSnapshot(payload.serverState);
            if (validated) {
              serverRevisionByUserRef.current.set(validated.access.userId, validated.revision);
              // Only replace local state if user is not mid-onboarding step progression
              if (latestStateRef.current.activation.completed || !validated.activation.completed) {
                skipNextServerSyncRef.current = true;
                setState(validated);
              }
            }
            return;
          }
          if (res.ok && payload.state) {
            serverRevisionByUserRef.current.set(
              payload.state.access.userId,
              payload.state.revision,
            );
            const cur = latestStateRef.current;
            if (
              cur.access.userId === payload.state.access.userId &&
              (payload.state.revision !== cur.revision ||
                payload.state.xpTotal !== cur.xpTotal)
            ) {
              skipNextServerSyncRef.current = true;
              setState((prev) => ({
                ...prev,
                revision: Math.max(prev.revision, payload.state!.revision),
                xpTotal: payload.state!.xpTotal,
                xpByDate: payload.state!.xpByDate,
                xpEventKeys: payload.state!.xpEventKeys,
                validatedWorkoutDates: payload.state!.validatedWorkoutDates,
              }));
            }
          }
        })
        .catch(() => {
          // Local persistence still preserves continuity
        })
        .finally(() => {
          syncInFlightRef.current = false;
          if (syncPendingRef.current) {
            syncPendingRef.current = false;
            flushServerSync();
          }
        });
    };

    if (syncTimerRef.current !== null) {
      window.clearTimeout(syncTimerRef.current);
    }
    syncTimerRef.current = window.setTimeout(() => {
      syncTimerRef.current = null;
      flushServerSync();
    }, 450);

    return () => {
      if (syncTimerRef.current !== null) {
        window.clearTimeout(syncTimerRef.current);
        syncTimerRef.current = null;
      }
    };
  }, [state, hasHydratedServer]);

  // Event-driven proactive check once Phase 2 is active (0 LLM calls if no trigger!)
  useEffect(() => {
    if (!hasHydratedServer || !isPhase2Active || proactiveCheckedRef.current) return;
    proactiveCheckedRef.current = true;

    let cancelled = false;
    async function runInitialProactiveCheck() {
      try {
        const res = await fetch('/api/guto/proactive', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ state: latestStateRef.current }),
        });
        if (!res.ok || cancelled) return;
        const data = (await res.json()) as {
          decision?: 'contacted' | 'silent';
          nextState?: GutoState;
        };
        if (!cancelled && data.nextState) {
          const validated = validateGutoStateSnapshot(data.nextState);
          if (validated) {
            skipNextServerSyncRef.current = true;
            setState(validated);
          }
        }
      } catch {
        // Silent fallback
      }
    }
    void runInitialProactiveCheck();
    return () => {
      cancelled = true;
    };
  }, [hasHydratedServer, isPhase2Active]);

  // Sync light/dark theme class on <html>
  useEffect(() => {
    const root = document.documentElement;
    if (state.settings.theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }, [state.settings.theme]);

  // Scroll to top when switching views
  useEffect(() => {
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'instant' });
    }
  }, [activeTab]);

  const speakIfEnabled = (text: string, enabled: boolean, lang: string) => {
    if (!enabled || typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    try {
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.lang = lang;
      utterance.rate = 1.04;
      utterance.onstart = () => setIsSpeaking(true);
      utterance.onend = () => setIsSpeaking(false);
      utterance.onerror = () => setIsSpeaking(false);
      window.speechSynthesis.speak(utterance);
    } catch {
      setIsSpeaking(false);
    }
  };

  const applyStateWithEvolutionCheck = (updater: (prev: GutoState) => GutoState) => {
    setState((prev) => {
      const prevStage = calculateEvolutionStage(prev.xpTotal);
      const next = updater(prev);
      const nextStage = calculateEvolutionStage(next.xpTotal);
      if (nextStage.level > prevStage.level) {
        const lang = next.settings.language;
        setAvatarMood('celebrating');
        setEvolutionBanner(
          lang === 'it-IT'
            ? `GUTO è salito allo stadio ${nextStage.label} (${next.xpTotal} XP nella riserva)!`
            : lang === 'en-US'
              ? `GUTO evolved to stage ${nextStage.label} (${next.xpTotal} XP in reserve)!`
              : `GUTO evoluiu para o estágio ${nextStage.label} (${next.xpTotal} XP na reserva)!`,
        );
        setTimeout(() => setAvatarMood('idle'), 3200);
      }
      return next;
    });
  };

  const handleAvatarInteract = () => {
    const lang = state.settings.language;
    const nutrition = calculateNutritionSummary(state);
    const workout = calculateWorkoutSummary(state.workout);
    const conflicts = detectScheduleConflicts(state.commitments, state.activeDate);
    const stage = calculateEvolutionStage(state.xpTotal);
    const pendingCount = state.proposals.filter((p) => p.status === 'pending').length;
    const streak = calculateStreakDays(state.xpByDate, state.activeDate);
    const remainingSets = Math.max(0, workout.totalSets - workout.completedSets);

    let line: string;
    if (lang === 'it-IT') {
      if (pendingCount > 0) {
        line = `Ho ${pendingCount} ${pendingCount === 1 ? 'proposta in attesa' : 'proposte in attesa'} della tua conferma in chat.`;
      } else if (state.xpProtection.active) {
        line = `Riserva XP protetta (${state.xpTotal} XP congelati, nessun guadagno o perdita).`;
      } else if (conflicts.length > 0) {
        line = `Attenzione in agenda: conflitto tra ${conflicts[0].overlapStart} e ${conflicts[0].overlapEnd}.`;
      } else if (state.workout.status === 'descanso' || state.workout.exercises.length === 0) {
        line = `Oggi è giorno di recupero programmato. Stadio ${stage.label} (${state.xpTotal} XP).`;
      } else if (!state.validatedWorkoutDates.includes(state.activeDate)) {
        line = `Mancano ${remainingSets} serie nella sessione di oggi.`;
      } else if (nutrition.remainingProtein > 20) {
        line = `Sessione validata. Mancano ancora ${nutrition.remainingProtein} g di proteine oggi.`;
      } else {
        line = `Coppia in carreggiata: sessione validata, dieta seguita e ${streak} giorni di serie.`;
      }
    } else if (lang === 'en-US') {
      if (pendingCount > 0) {
        line = `I have ${pendingCount} pending ${pendingCount === 1 ? 'proposal' : 'proposals'} waiting for your confirmation in chat.`;
      } else if (state.xpProtection.active) {
        line = `XP reserve protected (${state.xpTotal} XP frozen, no gain or loss).`;
      } else if (conflicts.length > 0) {
        line = `Schedule alert: conflict between ${conflicts[0].overlapStart} and ${conflicts[0].overlapEnd}.`;
      } else if (state.workout.status === 'descanso' || state.workout.exercises.length === 0) {
        line = `Scheduled rest day today. Stage ${stage.label} (${state.xpTotal} XP).`;
      } else if (!state.validatedWorkoutDates.includes(state.activeDate)) {
        line = `${remainingSets} sets left in today's mission.`;
      } else if (nutrition.remainingProtein > 20) {
        line = `Workout validated. ${nutrition.remainingProtein}g of protein left today.`;
      } else {
        line = `Duo on track: workout validated, diet logged, and ${streak}-day streak.`;
      }
    } else {
      if (pendingCount > 0) {
        line = `Tenho ${pendingCount} ${pendingCount === 1 ? 'proposta aguardando' : 'propostas aguardando'} seu aval na conversa.`;
      } else if (state.xpProtection.active) {
        line = `Reserva de XP protegida agora (${state.xpTotal} XP congelados, sem ganho nem perda).`;
      } else if (conflicts.length > 0) {
        line = `Atenção na agenda: conflito entre ${conflicts[0].overlapStart} e ${conflicts[0].overlapEnd}.`;
      } else if (state.workout.status === 'descanso' || state.workout.exercises.length === 0) {
        line = `Hoje é dia de descanso programado. Estágio ${stage.label} (${state.xpTotal} XP).`;
      } else if (!state.validatedWorkoutDates.includes(state.activeDate)) {
        line = `Faltam ${remainingSets} séries na Missão de hoje.`;
      } else if (nutrition.remainingProtein > 20) {
        line = `Treino validado. Ainda faltam ${nutrition.remainingProtein} g de proteína hoje.`;
      } else {
        line = `Dupla no trilho: treino validado, dieta acompanhada e ${streak} dias de sequência.`;
      }
    }

    setAvatarReaction(line);
    setTimeout(() => {
      setAvatarReaction((curr) => (curr === line ? null : curr));
    }, 5000);
  };

  const handleToggleVoice = () => {
    setState((prev) => {
      const nextVoice = !prev.settings.voiceEnabled;
      if (!nextVoice && typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
        setIsSpeaking(false);
      }
      return {
        ...prev,
        settings: { ...prev.settings, voiceEnabled: nextVoice },
      };
    });
  };

  const handleSendMessage = async (message: string) => {
    const userMsg: DuplaMessage = {
      id: generateDeterministicId('msg-u'),
      role: 'user',
      content: message,
      timestamp: new Date().toISOString(),
    };
    const streamingMsgId = generateDeterministicId('msg-g');

    const historyForApi = state.messages
      .filter((m) => !m.error)
      .slice(-6)
      .map((m) => ({ role: m.role, content: m.content }));

    const snapshotWithUserMsg: GutoState = {
      ...state,
      messages: [...state.messages, userMsg],
    };

    setState(snapshotWithUserMsg);
    setIsAiLoading(true);
    setAvatarMood('thinking');

    try {
      const streamRes = await fetch('/api/guto/stream', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message,
          state: snapshotWithUserMsg,
          history: historyForApi,
          activeTab,
        }),
      });

      if (streamRes.ok && streamRes.body) {
        const reader = streamRes.body.getReader();
        const decoder = new TextDecoder();
        let sseBuffer = '';
        let accumulatedReply = '';
        let streamedActions: ExecutedToolAudit[] = [];
        let streamDonePayload: {
          reply?: string;
          nextState?: GutoState;
          actions?: ExecutedToolAudit[];
          createdProposals?: PendingProposal[];
        } | null = null;
        let streamError: string | null = null;

        const upsertStreamingMessage = (text: string, actions?: ExecutedToolAudit[]) => {
          setState((prev) => {
            const exists = prev.messages.some((m) => m.id === streamingMsgId);
            const updatedMsg: DuplaMessage = {
              id: streamingMsgId,
              role: 'guto',
              content: text,
              actions: actions && actions.length > 0 ? actions : undefined,
              timestamp: new Date().toISOString(),
            };
            return {
              ...prev,
              messages: exists
                ? prev.messages.map((m) => (m.id === streamingMsgId ? updatedMsg : m))
                : [...prev.messages, updatedMsg],
            };
          });
        };

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          sseBuffer += decoder.decode(value, { stream: true });
          const frames = sseBuffer.split('\n\n');
          sseBuffer = frames.pop() ?? '';

          for (const frame of frames) {
            const lines = frame.split('\n');
            let eventName = 'message';
            let dataLine = '';
            for (const line of lines) {
              if (line.startsWith('event:')) eventName = line.slice(6).trim();
              if (line.startsWith('data:')) dataLine += line.slice(5).trim();
            }
            if (!dataLine) continue;
            try {
              const parsed = JSON.parse(dataLine) as Record<string, unknown>;
              if (eventName === 'delta' && typeof parsed.text === 'string') {
                accumulatedReply += parsed.text;
                upsertStreamingMessage(accumulatedReply, streamedActions);
              } else if (eventName === 'action') {
                streamedActions = [
                  ...streamedActions,
                  {
                    toolName: String(parsed.toolName ?? 'tool'),
                    humanLabel: String(parsed.humanLabel ?? 'Operação'),
                    summary: String(parsed.summary ?? ''),
                    ok: Boolean(parsed.ok),
                    timestamp: new Date().toISOString(),
                  },
                ];
                if (accumulatedReply) {
                  upsertStreamingMessage(accumulatedReply, streamedActions);
                }
              } else if (eventName === 'done') {
                streamDonePayload = parsed as {
                  reply?: string;
                  nextState?: GutoState;
                  actions?: ExecutedToolAudit[];
                  createdProposals?: PendingProposal[];
                };
              } else if (eventName === 'error') {
                streamError =
                  typeof parsed.message === 'string'
                    ? parsed.message
                    : 'Erro durante o streaming da resposta.';
              }
            } catch {
              // Ignore malformed SSE frame
            }
          }
        }

        if (streamDonePayload && (streamDonePayload.reply || accumulatedReply)) {
          const finalText = streamDonePayload.reply || accumulatedReply;
          const finalMsg: DuplaMessage = {
            id: streamingMsgId,
            role: 'guto',
            content: finalText,
            actions: streamDonePayload.actions ?? streamedActions,
            proposalIds: streamDonePayload.createdProposals?.map((p) => p.id),
            timestamp: new Date().toISOString(),
          };
          skipNextServerSyncRef.current = true;
          applyStateWithEvolutionCheck((prev) => {
            const mergedBase = streamDonePayload?.nextState ?? prev;
            const filtered = prev.messages.filter((m) => m.id !== streamingMsgId);
            return {
              ...mergedBase,
              messages: [...filtered, finalMsg],
            };
          });
          setAvatarMood(
            (streamDonePayload.actions ?? streamedActions).some((a) => a.ok)
              ? 'celebrating'
              : 'happy',
          );
          speakIfEnabled(finalText, state.settings.voiceEnabled, state.settings.language);
          setTimeout(() => setAvatarMood('idle'), 2400);
          return;
        }

        if (streamError) {
          const errMsg: DuplaMessage = {
            id: generateDeterministicId('msg-e'),
            role: 'guto',
            content: '',
            error: streamError,
            timestamp: new Date().toISOString(),
          };
          setState((prev) => ({
            ...prev,
            messages: [...prev.messages.filter((m) => m.id !== streamingMsgId), errMsg],
          }));
          setAvatarMood('alert');
          return;
        }
      }

      // Fallback to non-streaming endpoint if SSE failed before starting
      const res = await fetch('/api/guto', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message,
          state: snapshotWithUserMsg,
          history: historyForApi,
          activeTab,
        }),
      });

      const data = (await res.json()) as {
        reply?: string;
        nextState?: GutoState;
        actions?: ExecutedToolAudit[];
        createdProposals?: PendingProposal[];
        error?: string;
      };

      if (!res.ok || !data.reply) {
        const errorText =
          data.error ?? 'Não foi possível concluir a solicitação com a inteligência do GUTO.';
        const errMsg: DuplaMessage = {
          id: generateDeterministicId('msg-e'),
          role: 'guto',
          content: '',
          error: errorText,
          timestamp: new Date().toISOString(),
        };
        setState((prev) => ({ ...prev, messages: [...prev.messages, errMsg] }));
        setAvatarMood('alert');
        return;
      }

      const gutoMsg: DuplaMessage = {
        id: streamingMsgId,
        role: 'guto',
        content: data.reply,
        actions: data.actions,
        proposalIds: data.createdProposals?.map((p) => p.id),
        timestamp: new Date().toISOString(),
      };

      skipNextServerSyncRef.current = true;
      applyStateWithEvolutionCheck((prev) => {
        const mergedBase = data.nextState ?? prev;
        return {
          ...mergedBase,
          messages: [...prev.messages, gutoMsg],
        };
      });

      setAvatarMood(data.actions?.some((a) => a.ok) ? 'celebrating' : 'happy');
      speakIfEnabled(data.reply, state.settings.voiceEnabled, state.settings.language);
      setTimeout(() => setAvatarMood('idle'), 2400);
    } catch {
      const errMsg: DuplaMessage = {
        id: generateDeterministicId('msg-e'),
        role: 'guto',
        content: '',
        error: 'Falha de rede ao consultar o GUTO. As funções locais continuam operando.',
        timestamp: new Date().toISOString(),
      };
      setState((prev) => ({
        ...prev,
        messages: [...prev.messages.filter((m) => m.id !== streamingMsgId), errMsg],
      }));
      setAvatarMood('alert');
    } finally {
      setIsAiLoading(false);
    }
  };

  const handleTriggerProactiveCheck = async () => {
    setIsEvaluatingProactive(true);
    try {
      const res = await fetch('/api/guto/proactive', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ state: latestStateRef.current }),
      });
      if (!res.ok) return;
      const data = (await res.json()) as {
        contacted?: boolean;
        decision?: 'contacted' | 'silent';
        nextState?: GutoState;
      };
      if (data.nextState) {
        const validated = validateGutoStateSnapshot(data.nextState);
        if (validated) {
          skipNextServerSyncRef.current = true;
          setState(validated);
        }
      }
      if (data.contacted || data.decision === 'contacted') {
        setSettingsOpen(false);
        setActiveTab('guto');
      }
    } finally {
      setIsEvaluatingProactive(false);
    }
  };

  // Explicit user authorization handlers for Tier 3 Consent Proposals
  const handleConfirmProposal = (proposalId: string) => {
    applyStateWithEvolutionCheck((prev) => {
      const result = commitProposal(prev, proposalId);
      if (!result.ok) {
        const errMsg: DuplaMessage = {
          id: generateDeterministicId('msg-p'),
          role: 'guto',
          content: result.message,
          timestamp: new Date().toISOString(),
        };
        return { ...prev, messages: [...prev.messages, errMsg] };
      }
      const confirmMsg: DuplaMessage = {
        id: generateDeterministicId('msg-p'),
        role: 'guto',
        content: getProposalConfirmationLine(prev.settings.language, result.message),
        timestamp: new Date().toISOString(),
      };
      return {
        ...result.nextState,
        messages: [...result.nextState.messages, confirmMsg],
      };
    });
    setAvatarMood('celebrating');
    setTimeout(() => setAvatarMood('idle'), 2000);
  };

  const handleRejectProposal = (proposalId: string) => {
    setState((prev) => {
      const target = prev.proposals.find((p) => p.id === proposalId);
      const next = rejectProposal(prev, proposalId);
      if (!target) return next;
      const replyMsg: DuplaMessage = {
        id: generateDeterministicId('msg-r'),
        role: 'guto',
        content: getProposalRejectionLine(prev.settings.language, target.title),
        timestamp: new Date().toISOString(),
      };
      return {
        ...next,
        messages: [...next.messages, replyMsg],
      };
    });
  };

  // Deterministic mutation handlers (100% aligned with server-authoritative idempotent XP)
  const handleUpdateWorkout = (nextWorkout: WorkoutSession) => {
    setState((prev) => ({ ...prev, workout: nextWorkout }));
  };

  const handleAdaptWorkoutMinutes = (minutes: number) => {
    setState((prev) => {
      const adapted = adaptWorkoutForMinutes(prev.workout, minutes);
      return appendDecisionAudit(
        { ...prev, workout: adapted },
        {
          toolName: 'adapt_today_workout',
          humanLabel: 'Treino adaptado',
          summary: `Sessão de hoje ajustada para ${adapted.durationMin} min (base ${adapted.baseDurationMin} min preservada).`,
          ok: true,
          timestamp: new Date().toISOString(),
        },
      );
    });
  };

  const handleSwapExercise = (
    targetExerciseName: string,
    replacementKbId: string,
    suggestedWeightKg?: number,
  ) => {
    setState((prev) => {
      const hasPain =
        getActiveMemories(prev, { category: 'limitacao', includeNeedsFollowUp: true }).length > 0 ||
        getActiveOperationalFacts(prev.operationalFacts, prev.activeDate, {
          factType: 'PHYSICAL_CONSTRAINT',
        }).length > 0;
      const swapped = swapWorkoutExercise(prev.workout, {
        targetExerciseQuery: targetExerciseName,
        replacementKbIdOrName: replacementKbId,
        suggestedWeightKg,
        hasPain,
      });
      if (!swapped.ok) return prev;
      return appendDecisionAudit(
        { ...prev, workout: swapped.nextWorkout },
        {
          toolName: 'adapt_today_workout',
          humanLabel: 'Exercício adaptado',
          summary: `"${swapped.replacedName}" trocado por "${swapped.replacementName}" na sessão de hoje.`,
          ok: true,
          timestamp: new Date().toISOString(),
        },
      );
    });
  };

  const handleResetWorkoutAdaptation = () => {
    setState((prev) => {
      const fresh = buildWorkoutSessionForDate(
        prev.weeklyPlan,
        prev.activeDate,
        prev.settings.objective,
      );
      return {
        ...prev,
        workout: {
          ...fresh,
          status: prev.workout.status === 'concluido' ? 'concluido' : fresh.status,
        },
      };
    });
  };

  const handleFinalizeWorkout = (outcome: DailyMissionOutcome = 'completed') => {
    let awarded = 0;
    applyStateWithEvolutionCheck((prev) => {
      if (prev.workout.status === 'descanso' || prev.workout.exercises.length === 0) {
        return prev;
      }
      if (outcome !== 'completed') {
        const res = completeOfficialDailyMission(prev, {
          type: 'WORKOUT',
          outcome,
        });
        awarded = res.xpAwarded;
        return res.nextState;
      }
      const { nextState, xpAwarded } = finalizeWorkoutSession(prev);
      awarded = xpAwarded;
      return nextState;
    });
    if (awarded > 0) {
      setAvatarMood('celebrating');
      setTimeout(() => setAvatarMood('idle'), 2600);
    }
  };

  const handleCompleteOfficialMission = (params: {
    type?: DailyMissionType;
    outcome?: DailyMissionOutcome;
    opportunistic?: boolean;
    note?: string;
  }) => {
    let awarded = 0;
    applyStateWithEvolutionCheck((prev) => {
      const res = completeOfficialDailyMission(prev, {
        type: params.type,
        outcome: params.outcome,
        opportunisticLabel: params.opportunistic
          ? (params.note ?? 'Treino oportunista')
          : undefined,
        note: params.note,
      });
      awarded = res.xpAwarded;
      return appendDecisionAudit(res.nextState, {
        toolName: 'complete_official_mission',
        humanLabel: params.opportunistic ? 'Treino oportunista' : 'Missão oficial',
        summary: params.opportunistic
          ? 'Treino oportunista registrado preservando a missão oficial de hoje (+0 XP extra).'
          : `Missão oficial (${res.mission.type}) concluída em boa-fé${res.xpAwarded > 0 ? ` (+${res.xpAwarded} XP)` : ''}.`,
        ok: true,
        timestamp: new Date().toISOString(),
        xpAwarded: res.xpAwarded,
      });
    });
    if (awarded > 0) {
      setAvatarMood('celebrating');
      setTimeout(() => setAvatarMood('idle'), 2400);
    }
  };

  const handleAddMeal = (meal: MealEntry) => {
    setState((prev) =>
      appendDecisionAudit(
        { ...prev, meals: [...prev.meals, meal] },
        {
          toolName: 'log_daily_intake',
          humanLabel: 'Refeição registrada',
          summary: `${meal.name} (${meal.calories} kcal · ${meal.proteinGrams}g P)`,
          ok: true,
          timestamp: new Date().toISOString(),
          xpAwarded: 0,
        },
      ),
    );
  };

  const handleDeleteMeal = (mealId: string) => {
    setState((prev) => ({
      ...prev,
      meals: prev.meals.filter((m) => m.id !== mealId),
    }));
  };

  const handleAddWater = (amountMl: number) => {
    setState((prev) => {
      const current = prev.waterByDate[prev.activeDate] ?? 0;
      return {
        ...prev,
        waterByDate: { ...prev.waterByDate, [prev.activeDate]: current + amountMl },
      };
    });
  };

  const handleAddCommitment = (commitment: Commitment) => {
    setState((prev) => {
      const withCmt: GutoState = {
        ...prev,
        commitments: sortCommitmentsChronologically([...prev.commitments, commitment]),
      };
      return appendDecisionAudit(withCmt, {
        toolName: 'schedule_commitment',
        humanLabel: 'Agenda atualizada',
        summary: `${commitment.title} (${commitment.date} · ${commitment.startTime}–${commitment.endTime})`,
        ok: true,
        timestamp: new Date().toISOString(),
      });
    });
  };

  const handleToggleCommitment = (commitmentId: string) => {
    setState((prev) => {
      const target = prev.commitments.find((c) => c.id === commitmentId);
      if (!target) return prev;
      const nextStatus = target.status === 'concluido' ? 'pendente' : 'concluido';
      const next: GutoState = {
        ...prev,
        commitments: prev.commitments.map((c) =>
          c.id === commitmentId ? { ...c, status: nextStatus } : c,
        ),
      };
      if (nextStatus === 'concluido') {
        return appendDecisionAudit(next, {
          toolName: 'update_commitment_status',
          humanLabel: 'Compromisso concluído',
          summary: target.title,
          ok: true,
          timestamp: new Date().toISOString(),
          xpAwarded: 0,
        });
      }
      return next;
    });
  };

  const handleDeleteCommitment = (commitmentId: string) => {
    setState((prev) => {
      const cascaded = cancelOrRescheduleCommitmentWithCascade(prev, {
        commitmentId,
        action: 'cancel',
        reason: 'Removido pelo usuário no Percurso',
      });
      if (cascaded.ok) {
        return {
          ...cascaded.nextState,
          commitments: cascaded.nextState.commitments.filter((c) => c.id !== commitmentId),
        };
      }
      return {
        ...prev,
        commitments: prev.commitments.filter((c) => c.id !== commitmentId),
      };
    });
  };

  const handleUpdateCalibration = (patch: {
    age?: number;
    weightKg?: number;
    heightCm?: number;
    limitations?: string;
    naoComoText?: string;
    eatsEverything?: boolean;
  }) => {
    setState((prev) =>
      updateCalibrationProfileAndReevaluate(
        prev,
        {
          age: patch.age,
          weightKg: patch.weightKg,
          heightCm: patch.heightCm,
          limitations: patch.limitations,
          dietaryRestrictions: patch.naoComoText,
          eatsEverything: patch.eatsEverything,
        },
        'settings',
      ),
    );
  };

  const handleResolveFoodRestriction = (
    idOrRawText: string,
    resolution: 'confirm' | 'remove',
    canonicalName?: string,
  ) => {
    setState((prev) => {
      const list = prev.foodRestrictions ?? [];
      const normNeedle = idOrRawText.toLowerCase().trim();
      const matched = list.find(
        (i) =>
          i.id === idOrRawText ||
          i.normalizedTarget.toLowerCase() === normNeedle ||
          i.rawText.toLowerCase().trim() === normNeedle,
      );
      if (!matched) return prev;

      const nextList = resolveFoodRestrictionClarification({
        existing: list,
        restrictionId: matched.id,
        action: resolution === 'remove' ? 'retract' : 'confirm',
        resolvedTarget: canonicalName,
      });
      const confirmedText = nextList
        .filter((i) => i.status === 'confirmed')
        .map((i) => i.normalizedTarget)
        .join(', ');
      return {
        ...prev,
        foodRestrictions: nextList,
        activation: {
          ...prev.activation,
          calibration: {
            ...prev.activation.calibration,
            eatsEverything: confirmedText.length === 0,
            dietaryRestrictions: confirmedText || '',
          },
        },
      };
    });
  };

  const handleAskGutoFromContext = (prompt: string) => {
    setActiveTab('guto');
    void handleSendMessage(prompt);
  };

  const handleAddMemory = (memory: MemoryEntry) => {
    setState((prev) => {
      const withMem: GutoState = { ...prev, memories: [memory, ...prev.memories] };
      return appendDecisionAudit(withMem, {
        toolName: 'save_memory',
        humanLabel: memory.scope === 'temporary' ? 'Contexto temporário' : 'Memória salva',
        summary: memory.content,
        ok: true,
        timestamp: new Date().toISOString(),
      });
    });
  };

  const handleTogglePinMemory = (memoryId: string) => {
    setState((prev) => ({
      ...prev,
      memories: prev.memories.map((m) => (m.id === memoryId ? { ...m, pinned: !m.pinned } : m)),
    }));
  };

  const handleDeleteMemory = (memoryId: string) => {
    setState((prev) => ({
      ...prev,
      memories: prev.memories.filter((m) => m.id !== memoryId),
    }));
  };

  const handleToggleXpProtection = (active: boolean, reason?: string) => {
    setState((prev) => {
      const nowIso = new Date().toISOString();
      const next: GutoState = {
        ...prev,
        xpProtection: active
          ? {
              active: true,
              reason: reason || 'Proteção ativada manualmente na Casa do GUTO.',
              activatedAt: nowIso,
              activatedBy: 'user',
            }
          : { active: false },
      };
      return appendDecisionAudit(next, {
        toolName: 'set_xp_protection',
        humanLabel: 'Proteção de XP',
        summary: active
          ? `Reserva protegida (${reason || 'sem ganho nem perda de XP'}).`
          : 'Proteção de XP encerrada.',
        ok: true,
        timestamp: nowIso,
      });
    });
  };

  const handleUpdateSettings = (nextSettings: GoalSettings) => {
    setState((prev) => ({ ...prev, settings: nextSettings }));
  };

  // Phase 1 Activation Flow handlers (Telas 01–06)
  const handleSelectLanguage = (language: AppLanguage) => {
    setState((prev) => ({
      ...prev,
      settings: { ...prev.settings, language },
    }));
  };

  const handleStepChange = (step: OnboardingStep) => {
    setState((prev) => ({
      ...prev,
      activation: { ...prev.activation, currentStep: step },
    }));
  };

  const handleCompleteLogin = (redeemedState: GutoState) => {
    skipNextServerSyncRef.current = true;
    setState(redeemedState);
  };

  const handleConfirmConsent = () => {
    setState((prev) => ({
      ...prev,
      activation: {
        ...prev.activation,
        healthDataAccepted: true,
        termsAccepted: true,
        consentAcceptedAt: new Date().toISOString(),
        currentStep: 4,
      },
    }));
  };

  const handleSetPartnerName = (name: string) => {
    setState((prev) => ({
      ...prev,
      settings: { ...prev.settings, userName: name },
      activation: { ...prev.activation, currentStep: 5 },
    }));
  };

  const handleSaveCalibration = (calibration: BodyCalibration, objective: FitnessObjective) => {
    setState((prev) => {
      const calibrated = applyInitialCalibration(prev, calibration, objective);
      return {
        ...calibrated,
        activation: { ...calibrated.activation, currentStep: 6 },
      };
    });
  };

  const prefetchedPactoStateRef = useRef<GutoState | null>(null);
  const pactoFetchInFlightRef = useRef<boolean>(false);

  const startFirstContactPrefetch = () => {
    if (pactoFetchInFlightRef.current) return;
    pactoFetchInFlightRef.current = true;
    prefetchedPactoStateRef.current = null;
    const snapshotBeforePacto = latestStateRef.current;

    void fetch('/api/guto/first-contact', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ state: snapshotBeforePacto }),
    })
      .then(async (res) => {
        if (!res.ok) return;
        const data = (await res.json()) as { ok?: boolean; nextState?: GutoState };
        if (data.ok && data.nextState) {
          const validated = validateGutoStateSnapshot(data.nextState);
          if (validated) {
            prefetchedPactoStateRef.current = validated;
            // If user already tapped "Começar Jornada" and entered Phase 2, apply seamlessly now
            if (latestStateRef.current.activation.completed) {
              skipNextServerSyncRef.current = true;
              setState((curr) => {
                const userHasSpoken = curr.messages.some((m) => m.role === 'user');
                if (userHasSpoken) return curr;
                return validated;
              });
            }
          }
        }
      })
      .catch(() => {
        // Localized deterministic birth message already displayed
      })
      .finally(() => {
        pactoFetchInFlightRef.current = false;
      });
  };

  const handleConfirmPacto = () => {
    const readyState = prefetchedPactoStateRef.current;
    if (readyState) {
      skipNextServerSyncRef.current = true;
      setState(readyState);
      prefetchedPactoStateRef.current = null;
    } else {
      setState((prev) => completeActivationPacto(prev));
      startFirstContactPrefetch();
    }
    setActiveTab('guto');
    setAvatarMood('celebrating');
    setTimeout(() => setAvatarMood('idle'), 2600);
  };

  const handleReplayActivation = () => {
    setSettingsOpen(false);
    prefetchedPactoStateRef.current = null;
    pactoFetchInFlightRef.current = false;
    setState((prev) => ({
      ...prev,
      activation: {
        ...prev.activation,
        completed: false,
        currentStep: 1,
      },
    }));
  };

  // Phase 1 Gate: Telas 01–06 NEVER render the main Phase 2 top bar or 6-item bottom menu!
  if (!isPhase2Active) {
    return (
      <ActivationFlow
        state={state}
        onSelectLanguage={handleSelectLanguage}
        onStepChange={handleStepChange}
        onCompleteLogin={handleCompleteLogin}
        onConfirmConsent={handleConfirmConsent}
        onSetPartnerName={handleSetPartnerName}
        onSaveCalibration={handleSaveCalibration}
        onPactoSealedStart={startFirstContactPrefetch}
        onConfirmPacto={handleConfirmPacto}
      />
    );
  }

  const evolution = calculateEvolutionStage(state.xpTotal);
  const pendingProposalsCount = state.proposals.filter((p) => p.status === 'pending').length;
  const lang = state.settings.language;
  const p2 = getPhase2Copy(lang);

  return (
    <div className="h-dvh w-full overflow-hidden flex items-center justify-center md:p-3 relative">
      {/* Subtle ambient architectural light arcs on wide screens */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 overflow-hidden opacity-55 dark:opacity-25"
      >
        <div className="absolute -left-24 top-12 bottom-12 w-48 rounded-full border border-white/80 dark:border-cyan-500/15" />
        <div className="absolute -right-24 top-12 bottom-12 w-48 rounded-full border border-white/80 dark:border-cyan-500/15" />
      </div>

      {/* Native Mobile-First Single-Viewport App Chassis (100dvh, zero outer scroll) */}
      <div className="relative z-10 w-full h-full md:max-w-[430px] md:h-[min(860px,calc(100dvh-24px))] md:rounded-[36px] md:border md:border-white/90 dark:md:border-cyan-500/20 md:shadow-[0_24px_70px_-16px_rgba(13,34,53,0.22)] flex flex-col overflow-hidden bg-[#ebf4fb]/90 dark:bg-[#071221]/95">
        {/* Compact Futuristic Top Bar (48px) */}
        <header className="shrink-0 h-12 px-3 flex items-center justify-between gap-2 backdrop-blur-xl bg-white/65 dark:bg-[#09172b]/85 border-b border-white/85 dark:border-cyan-500/15">
          {/* Official GUTO HD Logo + Partner Name */}
          <button
            type="button"
            onClick={() => setActiveTab('guto')}
            className="flex items-center gap-2 min-w-0 cursor-pointer focus:outline-none"
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/assets/aistudio/GUTO-logo-HD_317e43bc.png"
              alt="GUTO"
              className="h-6 w-auto object-contain shrink-0"
            />
            <span className="inline-flex items-center gap-1 min-w-0">
              <span className="w-4 h-4 rounded-full bg-cyan-100/90 dark:bg-cyan-500/20 border border-cyan-300/80 dark:border-cyan-400/40 text-cyan-700 dark:text-cyan-300 text-[9px] font-extrabold flex items-center justify-center shrink-0">
                &amp;
              </span>
              <span className="font-display text-xs font-extrabold uppercase tracking-[0.06em] text-cyan-700 dark:text-cyan-300 truncate max-w-[110px]">
                {state.settings.userName}
              </span>
            </span>
          </button>

          {/* Compact Right Action Orbs */}
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setActiveTab('evoluir')}
              title={`${p2.hubStagePrefix} ${evolution.label} · ${state.xpTotal} XP`}
              className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 bg-white/90 dark:bg-slate-900/85 border border-cyan-200/80 dark:border-cyan-500/30 text-[10.5px] font-mono font-extrabold text-[#0D2235] dark:text-cyan-100 cursor-pointer hover:border-cyan-400 transition-colors tabular-nums"
            >
              {state.xpProtection.active && <Shield className="w-3 h-3 text-cyan-600" />}
              <span className="text-cyan-700 dark:text-cyan-400">{evolution.label}</span>
              <span className="text-slate-300 dark:text-slate-600">·</span>
              <span>{state.xpTotal}</span>
            </button>

            <button
              type="button"
              onClick={handleToggleVoice}
              aria-label={
                state.settings.voiceEnabled
                  ? lang === 'it-IT'
                    ? 'Disattiva voce'
                    : lang === 'en-US'
                      ? 'Disable voice'
                      : 'Desativar voz'
                  : lang === 'it-IT'
                    ? 'Attiva voce'
                    : lang === 'en-US'
                      ? 'Enable voice'
                      : 'Ativar voz'
              }
              title={
                state.settings.voiceEnabled
                  ? lang === 'it-IT'
                    ? 'Voce attiva'
                    : lang === 'en-US'
                      ? 'Voice active'
                      : 'Voz ativa'
                  : lang === 'it-IT'
                    ? 'Attiva lettura vocale'
                    : lang === 'en-US'
                      ? 'Enable voice playback'
                      : 'Ativar leitura por voz'
              }
              className={`w-8 h-8 rounded-full flex items-center justify-center transition-all cursor-pointer ${
                state.settings.voiceEnabled
                  ? 'guto-orb-btn-active text-cyan-800'
                  : 'guto-orb-btn text-cyan-600 dark:text-cyan-400'
              }`}
            >
              {state.settings.voiceEnabled ? (
                <Volume2 className="w-3.5 h-3.5" />
              ) : (
                <VolumeX className="w-3.5 h-3.5" />
              )}
            </button>

            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              aria-label={p2.settingsAria}
              className="guto-orb-btn w-8 h-8 rounded-full flex items-center justify-center text-slate-600 dark:text-slate-200 hover:text-cyan-700 dark:hover:text-cyan-300 transition-colors cursor-pointer"
            >
              <Settings className="w-3.5 h-3.5" />
            </button>
          </div>
        </header>

        {/* Evolution Unlock Toast (overlay, never pushes layout down) */}
        <AnimatePresence>
          {evolutionBanner && (
            <motion.div
              initial={{ opacity: 0, y: -12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -12 }}
              className="absolute top-14 inset-x-3 z-40"
            >
              <div className="guto-cyan-cta rounded-2xl px-3.5 py-2.5 flex items-center justify-between gap-2 text-[11px] font-extrabold shadow-lg">
                <span>{evolutionBanner}</span>
                <button
                  type="button"
                  onClick={() => {
                    setEvolutionBanner(null);
                    setActiveTab('evoluir');
                  }}
                  className="underline cursor-pointer shrink-0"
                >
                  {lang === 'it-IT' ? 'Vedi' : lang === 'en-US' ? 'View' : 'Ver'}
                </button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Single-Viewport Porcelain Chamber (flex-1 min-h-0, NEVER overlaps bottom dock) */}
        <main className="flex-1 min-h-0 flex flex-col overflow-hidden px-2 py-1.5">
          <section className="guto-chamber flex-1 min-h-0 flex flex-col overflow-hidden rounded-[24px] p-2.5 sm:p-3 relative">
            <motion.div
              key={activeTab}
              initial={{ opacity: 0, y: 3 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.12 }}
              className="flex-1 min-h-0 flex flex-col overflow-hidden relative"
            >
              {activeTab === 'guto' && (
                <GutoHubView
                  state={state}
                  isLoading={isAiLoading}
                  isSpeaking={isSpeaking}
                  avatarMood={avatarMood}
                  avatarReaction={avatarReaction}
                  onAvatarInteract={handleAvatarInteract}
                  onToggleVoice={handleToggleVoice}
                  onSendMessage={handleSendMessage}
                  onConfirmProposal={handleConfirmProposal}
                  onRejectProposal={handleRejectProposal}
                />
              )}
              {activeTab === 'missao' && (
                <MissionView
                  state={state}
                  onUpdateWorkout={handleUpdateWorkout}
                  onAdaptMinutes={handleAdaptWorkoutMinutes}
                  onSwapExercise={handleSwapExercise}
                  onResetAdaptation={handleResetWorkoutAdaptation}
                  onFinalizeWorkout={handleFinalizeWorkout}
                  onCompleteOfficialMission={handleCompleteOfficialMission}
                  onAskGuto={handleAskGutoFromContext}
                  onNavigate={setActiveTab}
                />
              )}
              {activeTab === 'dieta' && (
                <DietView
                  state={state}
                  onAddMeal={handleAddMeal}
                  onDeleteMeal={handleDeleteMeal}
                  onAddWater={handleAddWater}
                  onAskGuto={handleAskGutoFromContext}
                />
              )}
              {activeTab === 'arena' && (
                <ArenaView state={state} onNavigate={setActiveTab} />
              )}
              {activeTab === 'evoluir' && (
                <EvolveView
                  state={state}
                  avatarMood={avatarMood}
                  avatarReaction={avatarReaction}
                  onAvatarInteract={handleAvatarInteract}
                  onToggleXpProtection={handleToggleXpProtection}
                  onNavigate={setActiveTab}
                />
              )}
              {activeTab === 'percurso' && (
                <JourneyView
                  state={state}
                  onAddCommitment={handleAddCommitment}
                  onToggleCommitment={handleToggleCommitment}
                  onDeleteCommitment={handleDeleteCommitment}
                  onAddMemory={handleAddMemory}
                  onTogglePinMemory={handleTogglePinMemory}
                  onDeleteMemory={handleDeleteMemory}
                />
              )}
            </motion.div>
          </section>
        </main>

        {/* Permanent 6-Tile Glass Bottom Dock (normal flex child — ZERO clipping!) */}
        <nav
          aria-label="Navegação principal do GUTO"
          className="shrink-0 px-2 pt-1 pb-2 bg-[#ebf4fb]/90 dark:bg-[#071221]/95"
        >
          <div className="grid grid-cols-6 gap-1">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.id;
              const showDot = item.id === 'guto' && pendingProposalsCount > 0 && !active;
              const localizedNav = getNavLabels(state.settings.language);
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`relative rounded-[14px] py-2 px-0.5 flex flex-col items-center justify-center gap-0.5 transition-all cursor-pointer ${
                    active ? 'guto-dock-tile-active' : 'guto-dock-tile'
                  }`}
                >
                  <Icon
                    className={`w-4 h-4 ${
                      active ? 'text-white' : 'text-cyan-600/85 dark:text-cyan-400/80'
                    }`}
                  />
                  <span
                    className={`text-[8.5px] font-extrabold tracking-tight leading-none whitespace-nowrap ${
                      active ? 'text-white' : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    {localizedNav[item.id]}
                  </span>
                  {showDot && (
                    <span className="absolute top-1 right-1.5 w-2 h-2 rounded-full bg-cyan-500 shadow-[0_0_8px_rgba(6,182,212,0.9)]" />
                  )}
                </button>
              );
            })}
          </div>
        </nav>
      </div>

      {/* Settings & Operational Transparency Modal (Tela 13 — accessed only via gear icon) */}
      <SettingsModal
        open={settingsOpen}
        state={state}
        isEvaluatingProactive={isEvaluatingProactive}
        onClose={() => setSettingsOpen(false)}
        onUpdateSettings={handleUpdateSettings}
        onUpdateCalibration={handleUpdateCalibration}
        onResolveFoodRestriction={handleResolveFoodRestriction}
        onTriggerProactiveCheck={handleTriggerProactiveCheck}
        onImportState={(imported) => setState(imported)}
        onReplayActivation={handleReplayActivation}
        onResetState={() => {
          setState(createInitialGutoState());
          setSettingsOpen(false);
        }}
      />
    </div>
  );
}
