'use client';

import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import Markdown from 'react-markdown';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Loader2,
  Mic,
  MicOff,
  Send,
  Shield,
  Sparkles,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import GutoAvatar, { type AvatarMood } from './GutoAvatar';
import { calculateEvolutionStage, detectScheduleConflicts } from '@/lib/guto-engine';
import type { GutoState } from '@/lib/guto-types';
import { getPhase2Copy } from '@/lib/guto-i18n';

interface GutoHubViewProps {
  state: GutoState;
  isLoading: boolean;
  isSpeaking: boolean;
  avatarMood: AvatarMood;
  avatarReaction: string | null;
  onAvatarInteract: () => void;
  onToggleVoice: () => void;
  onSendMessage: (message: string) => Promise<void>;
  onConfirmProposal: (proposalId: string) => void;
  onRejectProposal: (proposalId: string) => void;
}

interface BrowserSpeechRecognition {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  start: () => void;
  stop: () => void;
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
}

function getSpeechRecognitionCtor(): (new () => BrowserSpeechRecognition) | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    SpeechRecognition?: new () => BrowserSpeechRecognition;
    webkitSpeechRecognition?: new () => BrowserSpeechRecognition;
  };
  return win.SpeechRecognition ?? win.webkitSpeechRecognition ?? null;
}

const subscribeNoop = () => () => {};

const WRITE_ACTION_TOOLS = new Set([
  'adapt_today_workout',
  'complete_today_workout',
  'evaluate_exercise_progression',
  'record_temporary_context',
  'record_operational_fact',
  'record_relational_memory',
  'log_daily_intake',
  'set_xp_protection',
  'resolve_commitment_status',
  'propose_commitment_change',
  'propose_official_diet_change',
  'propose_weekly_plan_adjustment',
  'propose_permanent_memory_or_setting',
]);

export default function GutoHubView({
  state,
  isLoading,
  isSpeaking,
  avatarMood,
  avatarReaction,
  onAvatarInteract,
  onToggleVoice,
  onSendMessage,
  onConfirmProposal,
  onRejectProposal,
}: GutoHubViewProps) {
  const [draft, setDraft] = useState('');
  const [isListening, setIsListening] = useState(false);
  const [speechError, setSpeechError] = useState<string | null>(null);
  const recognitionRef = useRef<BrowserSpeechRecognition | null>(null);
  const feedRef = useRef<HTMLDivElement | null>(null);
  const hasMountedRef = useRef(false);

  const speechSupported = useSyncExternalStore(
    subscribeNoop,
    () => getSpeechRecognitionCtor() !== null,
    () => false,
  );

  const lang = state.settings.language;
  const p2 = getPhase2Copy(lang);
  const evolution = calculateEvolutionStage(state.xpTotal);
  const conflicts = detectScheduleConflicts(state.commitments, state.activeDate);
  const pendingProposals = state.proposals.filter((p) => p.status === 'pending');

  useEffect(() => {
    if (!hasMountedRef.current) {
      hasMountedRef.current = true;
      return;
    }
    if (feedRef.current) {
      feedRef.current.scrollTop = feedRef.current.scrollHeight;
    }
  }, [state.messages.length, pendingProposals.length, isLoading]);

  const handleSubmit = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const trimmed = draft.trim();
    if (!trimmed || isLoading) return;
    setDraft('');
    setSpeechError(null);
    await onSendMessage(trimmed);
  };

  const handleToggleMic = () => {
    setSpeechError(null);
    if (isListening) {
      recognitionRef.current?.stop();
      setIsListening(false);
      return;
    }
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      setSpeechError(p2.hubVoiceUnsupported);
      return;
    }
    try {
      const rec = new Ctor();
      rec.lang = state.settings.language;
      rec.interimResults = false;
      rec.maxAlternatives = 1;
      rec.onresult = (event) => {
        const transcript = event.results?.[0]?.[0]?.transcript?.trim();
        if (transcript) {
          setDraft((prev) => (prev ? `${prev} ${transcript}` : transcript));
        }
      };
      rec.onerror = () => {
        setSpeechError(
          lang === 'it-IT'
            ? 'Impossibile acquisire audio dal microfono.'
            : lang === 'en-US'
              ? 'Could not capture microphone audio.'
              : 'Não foi possível capturar áudio do microfone.',
        );
        setIsListening(false);
      };
      rec.onend = () => setIsListening(false);
      recognitionRef.current = rec;
      setIsListening(true);
      rec.start();
    } catch {
      setSpeechError(
        lang === 'it-IT'
          ? 'Permesso microfono non disponibile in questo ambiente.'
          : lang === 'en-US'
            ? 'Microphone permission unavailable in this environment.'
            : 'Permissão de microfone indisponível neste ambiente.',
      );
      setIsListening(false);
    }
  };

  const effectiveMood: AvatarMood = isLoading
    ? 'thinking'
    : isSpeaking
      ? 'speaking'
      : conflicts.length > 0
        ? 'alert'
        : avatarMood;

  return (
    <div className="flex-1 min-h-0 flex flex-col gap-2 overflow-hidden">
      {/* Compact Living Partner Header */}
      <div className="shrink-0 guto-card rounded-[20px] px-3 py-2 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="relative shrink-0 rounded-full bg-gradient-to-b from-white to-cyan-50/90 dark:from-slate-800 dark:to-slate-900 p-0.5 border border-cyan-200/70 dark:border-cyan-500/30 shadow-inner">
            <GutoAvatar
              stage={evolution.id}
              mood={effectiveMood}
              xpTotal={state.xpTotal}
              xpProtected={state.xpProtection.active}
              size="xs"
              onInteract={onAvatarInteract}
            />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 flex-wrap">
              <h2 className="font-display text-sm font-extrabold tracking-tight text-[#0D2235] dark:text-white leading-none">
                GUTO
              </h2>
              <span className="font-mono text-[9px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded-full bg-cyan-50 text-cyan-800 border border-cyan-200/80 dark:bg-cyan-500/15 dark:text-cyan-200 dark:border-cyan-500/30">
                {evolution.label}
              </span>
              {state.xpProtection.active && (
                <span className="inline-flex items-center gap-0.5 text-[9px] font-bold uppercase px-1.5 py-0.5 rounded-full bg-sky-100 text-sky-900 dark:bg-sky-500/20 dark:text-sky-200">
                  <Shield className="w-2.5 h-2.5" />
                  XP
                </span>
              )}
            </div>
            <p className="text-[10px] font-semibold text-slate-500 dark:text-slate-400 truncate mt-0.5">
              {lang === 'it-IT'
                ? 'Tocca GUTO · Le decisioni vanno nel Percorso'
                : lang === 'en-US'
                  ? 'Tap GUTO · Decisions are logged in Journey'
                  : 'Toque no GUTO · Decisões vão pro Percurso'}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={onToggleVoice}
          aria-pressed={state.settings.voiceEnabled}
          className={`shrink-0 inline-flex items-center gap-1 rounded-full px-2.5 py-1.5 text-[10px] font-extrabold uppercase tracking-[0.08em] transition-all cursor-pointer ${
            state.settings.voiceEnabled
              ? 'guto-cyan-cta'
              : 'guto-cyan-outline text-[#0D2235] dark:text-cyan-200'
          }`}
        >
          {state.settings.voiceEnabled ? (
            <Volume2 className="w-3 h-3" />
          ) : (
            <VolumeX className="w-3 h-3 text-cyan-600 dark:text-cyan-400" />
          )}
          {lang === 'it-IT'
            ? state.settings.voiceEnabled
              ? 'VOCE ON'
              : 'VOCE OFF'
            : lang === 'en-US'
              ? state.settings.voiceEnabled
                ? 'VOICE ON'
                : 'VOICE OFF'
              : state.settings.voiceEnabled
                ? 'VOZ ON'
                : 'VOZ OFF'}
        </button>
      </div>

      {/* Live Avatar Tap Reaction */}
      {avatarReaction && (
        <div className="shrink-0 rounded-2xl bg-cyan-50/90 dark:bg-cyan-950/55 border border-cyan-200/80 dark:border-cyan-500/30 px-3 py-1.5 text-[11px] font-medium text-[#0B3954] dark:text-cyan-100">
          {avatarReaction}
        </div>
      )}

      {/* Internal Conversation Stream (ONLY this zone scrolls when messages accumulate) */}
      <div
        ref={feedRef}
        className="flex-1 min-h-0 overflow-y-auto py-1 space-y-2.5 pr-0.5"
      >
        {state.messages.map((msg) => {
          const isUser = msg.role === 'user';
          const visibleActions = (msg.actions ?? []).filter((a) => {
            if (!a.ok) return false;
            if (a.outcomeKind) return a.outcomeKind === 'verified_mutation';
            return WRITE_ACTION_TOOLS.has(a.toolName) && !a.toolName.startsWith('propose_');
          });

          return (
            <div
              key={msg.id}
              className={`flex flex-col ${isUser ? 'items-end' : 'items-start'}`}
            >
              <div
                className={`max-w-[90%] rounded-[20px] px-3.5 py-2.5 text-[13px] leading-relaxed ${
                  isUser
                    ? 'bg-gradient-to-br from-cyan-500 to-sky-600 text-white shadow-[0_6px_16px_-6px_rgba(6,182,212,0.5)]'
                    : 'bg-gradient-to-b from-white/95 to-cyan-50/65 dark:from-slate-800/95 dark:to-slate-900/95 text-[#0D2235] dark:text-slate-100 border border-cyan-200/80 dark:border-cyan-500/25 shadow-xs'
                }`}
              >
                {msg.isProactive && (
                  <p className="inline-flex items-center gap-1 text-[9.5px] font-bold uppercase tracking-[0.14em] text-cyan-600 dark:text-cyan-400 mb-1">
                    <Sparkles className="w-3 h-3" />
                    {p2.hubProactivePrefix}
                  </p>
                )}

                {msg.error ? (
                  <div className="flex items-start gap-2 text-amber-800 dark:text-amber-300 text-xs">
                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{msg.error}</span>
                  </div>
                ) : (
                  <div className="prose prose-sm max-w-none dark:prose-invert prose-p:my-1 prose-ul:my-1 prose-li:my-0.5 prose-strong:font-bold text-[13px]">
                    <Markdown>{msg.content}</Markdown>
                  </div>
                )}

                {visibleActions.length > 0 && (
                  <div className="mt-2 pt-1.5 border-t border-cyan-200/60 dark:border-slate-700 space-y-1">
                    {visibleActions.map((action, idx) => (
                      <div
                        key={`${msg.id}-act-${idx}`}
                        className="flex items-start gap-1.5 text-[10.5px] font-medium text-cyan-800 dark:text-cyan-300"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5 shrink-0 mt-0.5 text-cyan-600 dark:text-cyan-400" />
                        <span>{action.summary}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          );
        })}

        {/* Consent Proposal Cards (Code-Enforced Authorization!) */}
        {pendingProposals.map((proposal) => (
          <div
            key={proposal.id}
            className="max-w-[94%] guto-card rounded-[20px] p-3 border-2 border-cyan-300/90 dark:border-cyan-500/50 space-y-2"
          >
            <div>
              <p className="text-[9.5px] font-bold uppercase tracking-[0.16em] text-cyan-700 dark:text-cyan-400">
                {p2.hubPendingProposals}
              </p>
              <h3 className="font-display text-xs font-extrabold text-[#0D2235] dark:text-white mt-0.5">
                {proposal.title}
              </h3>
              <p className="text-[11.5px] font-semibold text-slate-700 dark:text-slate-200 mt-0.5">
                {proposal.summary}
              </p>
              <p className="text-[10.5px] text-slate-500 dark:text-slate-400 mt-0.5">
                {proposal.impactDetail}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => onConfirmProposal(proposal.id)}
                className="flex-1 guto-cyan-cta rounded-full py-1.5 px-3 inline-flex items-center justify-center gap-1 text-[11px] font-extrabold uppercase tracking-[0.08em] cursor-pointer"
              >
                <Check className="w-3.5 h-3.5" />
                {p2.hubConfirmBtn}
              </button>
              <button
                type="button"
                onClick={() => onRejectProposal(proposal.id)}
                className="flex-1 guto-cyan-outline rounded-full py-1.5 px-3 inline-flex items-center justify-center gap-1 text-[11px] font-bold text-slate-600 dark:text-slate-300 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
                {p2.hubRejectBtn}
              </button>
            </div>
          </div>
        ))}

        {isLoading && (
          <div className="flex items-start">
            <div className="rounded-[18px] px-3.5 py-2 bg-white/90 dark:bg-slate-800/90 border border-cyan-200/80 dark:border-cyan-500/25 text-xs font-medium text-cyan-800 dark:text-cyan-200 inline-flex items-center gap-2">
              <Loader2 className="w-3.5 h-3.5 animate-spin text-cyan-600" />
              {p2.hubThinking}
            </div>
          </div>
        )}
      </div>

      {speechError && (
        <p className="shrink-0 text-[10.5px] text-amber-700 dark:text-amber-300 px-1">
          {speechError}
        </p>
      )}

      {/* Pinned Capsule Input (ALWAYS visible above bottom dock!) */}
      <form
        onSubmit={handleSubmit}
        className="shrink-0 guto-cyan-outline rounded-full px-2.5 py-1.5 flex items-center gap-1.5"
      >
        <button
          type="button"
          onClick={handleToggleMic}
          title={speechSupported ? p2.hubVoiceStartAria : p2.hubVoiceUnsupported}
          aria-label={isListening ? p2.hubVoiceStopAria : p2.hubVoiceStartAria}
          className={`w-8 h-8 rounded-full flex items-center justify-center transition-colors cursor-pointer shrink-0 ${
            isListening
              ? 'bg-rose-500 text-white'
              : 'text-cyan-600 dark:text-cyan-400 hover:bg-cyan-50 dark:hover:bg-slate-800'
          }`}
        >
          {isListening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
        </button>

        <input
          type="text"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder={p2.hubComposerPlaceholder}
          disabled={isLoading}
          className="flex-1 bg-transparent text-xs sm:text-sm text-[#0D2235] dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none min-w-0"
        />

        <button
          type="submit"
          disabled={isLoading || !draft.trim()}
          aria-label={p2.hubSendAria}
          className="w-8 h-8 rounded-full flex items-center justify-center text-cyan-600 dark:text-cyan-300 hover:bg-cyan-50 dark:hover:bg-slate-800 disabled:opacity-40 transition-colors cursor-pointer shrink-0"
        >
          {isLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
        </button>
      </form>
    </div>
  );
}
