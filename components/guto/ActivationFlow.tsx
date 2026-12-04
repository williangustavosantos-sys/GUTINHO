'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { motion } from 'motion/react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Building2,
  Calendar,
  Dumbbell,
  Eye,
  EyeOff,
  Fingerprint,
  Globe,
  Handshake,
  HeartPulse,
  KeyRound,
  Loader2,
  Lock,
  MapPin,
  Pencil,
  Ruler,
  Scale,
  Send,
  Target,
  User,
} from 'lucide-react';
import GutoAvatar from './GutoAvatar';
import { getActivationCopy } from '@/lib/guto-i18n';
import type {
  AppLanguage,
  BiologicalSex,
  BodyCalibration,
  FitnessObjective,
  GutoState,
  OnboardingStep,
} from '@/lib/guto-types';

interface ActivationFlowProps {
  state: GutoState;
  onSelectLanguage: (language: AppLanguage) => void;
  onStepChange: (step: OnboardingStep) => void;
  onCompleteLogin: (redeemedState: GutoState) => void;
  onConfirmConsent: () => void;
  onSetPartnerName: (name: string) => void;
  onSaveCalibration: (calibration: BodyCalibration, objective: FitnessObjective) => void;
  onConfirmPacto: () => void;
}

const LANGUAGES: ReadonlyArray<{
  id: AppLanguage;
  label: string;
  region: string;
  flagType: 'br' | 'us' | 'it';
}> = [
  { id: 'pt-BR', label: 'Português', region: 'BRASIL', flagType: 'br' },
  { id: 'en-US', label: 'English', region: 'UNITED STATES', flagType: 'us' },
  { id: 'it-IT', label: 'Italiano', region: 'ITALIA', flagType: 'it' },
];

const NAME_SUGGESTIONS: Record<AppLanguage, readonly string[]> = {
  'pt-BR': ['ANA', 'MATHEUS', 'ALINE', 'LUCAS', 'MARIA'],
  'it-IT': ['GIULIA', 'MATTEO', 'SOFIA', 'MARCO', 'CHIARA'],
  'en-US': ['ALEX', 'MAYA', 'LIAM', 'CHLOE', 'SAM'],
};

function FlagOrb({ type }: { type: 'br' | 'us' | 'it' }) {
  return (
    <span className="w-10 h-10 rounded-full p-1 bg-white/95 dark:bg-slate-800 border border-cyan-200/80 shadow-[0_0_14px_rgba(0,216,245,0.28)] flex items-center justify-center shrink-0 overflow-hidden">
      {type === 'br' && (
        <span className="w-full h-full rounded-full relative overflow-hidden bg-[#009c3b] flex items-center justify-center">
          <span className="w-5 h-5 bg-[#ffdf00] rotate-45 block" />
          <span className="w-3 h-3 rounded-full bg-[#002776] absolute" />
        </span>
      )}
      {type === 'us' && (
        <span
          className="w-full h-full rounded-full relative overflow-hidden block"
          style={{
            background:
              'repeating-linear-gradient(180deg, #b91c1c 0px, #b91c1c 3px, #ffffff 3px, #ffffff 6px)',
          }}
        >
          <span className="absolute top-0 left-0 w-1/2 h-1/2 bg-[#1e3a8a]" />
        </span>
      )}
      {type === 'it' && (
        <span className="w-full h-full rounded-full overflow-hidden grid grid-cols-3">
          <span className="bg-[#009246]" />
          <span className="bg-white" />
          <span className="bg-[#ce2b37]" />
        </span>
      )}
    </span>
  );
}

function HolographicBodyScan({ sex }: { sex: BiologicalSex }) {
  const isFemale = sex === 'feminino';
  return (
    <div className="relative flex flex-col items-center justify-center select-none">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 rounded-full blur-xl opacity-65"
        style={{
          background:
            'radial-gradient(circle at 50% 45%, rgba(0, 223, 249, 0.42) 0%, rgba(56, 189, 248, 0.14) 55%, transparent 75%)',
        }}
      />

      <svg
        viewBox="0 0 120 220"
        className="w-24 h-40 relative z-10 drop-shadow-[0_0_12px_rgba(0,216,245,0.65)]"
        aria-hidden="true"
      >
        <defs>
          <linearGradient id="guto-holo-body" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#67e8f9" />
            <stop offset="45%" stopColor="#00b8dc" />
            <stop offset="100%" stopColor="#0284c7" />
          </linearGradient>
          <linearGradient id="guto-scan-beam" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stopColor="#22d3ee" stopOpacity="0" />
            <stop offset="50%" stopColor="#a5f3fc" stopOpacity="0.95" />
            <stop offset="100%" stopColor="#22d3ee" stopOpacity="0" />
          </linearGradient>
        </defs>

        <ellipse cx="60" cy="204" rx="44" ry="8" fill="none" stroke="#22d3ee" strokeWidth="1.8" opacity="0.65" />
        <ellipse cx="60" cy="204" rx="28" ry="4.5" fill="none" stroke="#67e8f9" strokeWidth="1.5" opacity="0.85" />

        <g fill="url(#guto-holo-body)" opacity="0.88" stroke="#a5f3fc" strokeWidth="1.1">
          <circle cx="60" cy="24" r="12" />
          <rect x="55" y="35" width="10" height="7" rx="3" />
          {isFemale ? (
            <path d="M 42 44 Q 60 40 78 44 L 74 72 Q 70 84 76 102 L 44 102 Q 50 84 46 72 Z" />
          ) : (
            <path d="M 38 44 Q 60 40 82 44 L 76 98 Q 60 104 44 98 Z" />
          )}
          <path d="M 38 46 Q 28 64 26 98 Q 25 104 31 104 Q 35 104 37 96 L 42 62 Z" />
          <path d="M 82 46 Q 92 64 94 98 Q 95 104 89 104 Q 85 104 83 96 L 78 62 Z" />
          <path d="M 45 100 L 58 100 L 55 196 Q 51 200 46 196 L 43 145 Z" />
          <path d="M 62 100 L 75 100 L 77 145 L 74 196 Q 69 200 65 196 Z" />
        </g>

        <line x1="60" y1="42" x2="60" y2="96" stroke="#e0faff" strokeWidth="1.2" strokeDasharray="3 3" opacity="0.8" />
        <circle cx="60" cy="64" r="5" fill="#e0faff" opacity="0.7" />

        <motion.rect
          x="16"
          width="88"
          height="3"
          rx="1.5"
          fill="url(#guto-scan-beam)"
          animate={{ y: [18, 192, 18] }}
          transition={{ duration: 3.6, repeat: Infinity, ease: 'easeInOut' }}
        />
      </svg>
    </div>
  );
}

export default function ActivationFlow({
  state,
  onSelectLanguage,
  onStepChange,
  onCompleteLogin,
  onConfirmConsent,
  onSetPartnerName,
  onSaveCalibration,
  onConfirmPacto,
}: ActivationFlowProps) {
  const step = state.activation.currentStep;
  const lang = state.settings.language;
  const copy = getActivationCopy(lang);
  const nameSuggestions = NAME_SUGGESTIONS[lang] ?? NAME_SUGGESTIONS['pt-BR'];

  // Step 02: Login state (no hardcoded Lucas identity on clean activation)
  const [email, setEmail] = useState(state.activation.inviteEmail || '');
  const [password, setPassword] = useState('••••••••');
  const [inviteCode, setInviteCode] = useState(state.activation.inviteCode || 'GUTO-BETA');
  const [showPassword, setShowPassword] = useState(false);
  const [loginError, setLoginError] = useState<string | null>(null);
  const [isRedeeming, setIsRedeeming] = useState(false);

  // Step 03: Consent state
  const [healthAccepted, setHealthAccepted] = useState(state.activation.healthDataAccepted);
  const [termsAccepted, setTermsAccepted] = useState(state.activation.termsAccepted);

  // Step 04: Partner Name state (empty unless Studio pre-filled it)
  const [partnerName, setPartnerName] = useState(
    state.access.userId === 'local-demo-lucas' ? '' : state.settings.userName || '',
  );
  const [nameError, setNameError] = useState<string | null>(null);

  // Step 05: Calibration state (2 crisp zero-scroll sub-steps: 1 = Corpo, 2 = Perfil)
  const [cal, setCal] = useState<BodyCalibration>(state.activation.calibration);
  const [calSubStep, setCalSubStep] = useState<1 | 2>(1);
  const [selectedObjectiveKey, setSelectedObjectiveKey] = useState<string>('hip');

  // Sync calibration & partner name when a Studio invite redeems a linked user
  const prevUserIdRef = useRef(state.access.userId);
  useEffect(() => {
    if (prevUserIdRef.current !== state.access.userId) {
      prevUserIdRef.current = state.access.userId;
      setPartnerName(state.settings.userName || '');
      setCal(state.activation.calibration);
    }
  }, [state.access.userId, state.settings.userName, state.activation.calibration]);

  // Step 06: Pacto Press-and-Hold state
  const [holdProgress, setHoldProgress] = useState(0);
  const [isHolding, setIsHolding] = useState(false);
  const [holdHint, setHoldHint] = useState<string | null>(null);
  const holdRafRef = useRef<number | null>(null);
  const holdStartRef = useRef<number | null>(null);
  const completedHoldRef = useRef(false);

  const HOLD_DURATION_MS = 1350;

  useEffect(() => {
    return () => {
      if (holdRafRef.current !== null) {
        cancelAnimationFrame(holdRafRef.current);
      }
    };
  }, []);

  const stopHold = (didComplete: boolean) => {
    if (holdRafRef.current !== null) {
      cancelAnimationFrame(holdRafRef.current);
      holdRafRef.current = null;
    }
    holdStartRef.current = null;
    setIsHolding(false);
    if (!didComplete && !completedHoldRef.current) {
      setHoldProgress(0);
      setHoldHint(copy.holdInterrupted);
    }
  };

  const startHold = () => {
    if (completedHoldRef.current) return;
    setHoldHint(null);
    setIsHolding(true);
    holdStartRef.current = performance.now();

    const tick = (now: number) => {
      if (holdStartRef.current === null) return;
      const elapsed = now - holdStartRef.current;
      const pct = Math.min(100, (elapsed / HOLD_DURATION_MS) * 100);
      setHoldProgress(pct);

      if (pct >= 100) {
        completedHoldRef.current = true;
        stopHold(true);
        onConfirmPacto();
        return;
      }
      holdRafRef.current = requestAnimationFrame(tick);
    };

    holdRafRef.current = requestAnimationFrame(tick);
  };

  const handleBack = () => {
    if (step === 5 && calSubStep === 2) {
      setCalSubStep(1);
      return;
    }
    if (step > 1) {
      onStepChange((step - 1) as OnboardingStep);
    }
  };

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginError(null);
    const cleanEmail = email.trim();
    const cleanInvite = inviteCode.trim().toUpperCase();
    if (!cleanEmail) {
      setLoginError(copy.loginErrEmail);
      return;
    }
    if (!password.trim()) {
      setLoginError(copy.loginErrPassword);
      return;
    }
    if (!cleanInvite) {
      setLoginError(copy.loginErrInvite);
      return;
    }

    setIsRedeeming(true);
    try {
      const res = await fetch('/api/studio/invite/redeem', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          inviteCode: cleanInvite,
          email: cleanEmail,
          language: lang,
          activeDate: state.activeDate,
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        state?: GutoState;
        error?: string;
      };
      if (!res.ok || !data.ok || !data.state) {
        setLoginError(data.error ?? copy.loginErrInvite);
        return;
      }
      onCompleteLogin(data.state);
    } catch {
      setLoginError('Erro de conexão ao validar convite.');
    } finally {
      setIsRedeeming(false);
    }
  };

  const handleNameSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = partnerName.trim();
    if (!clean) {
      setNameError(copy.nameErrEmpty);
      return;
    }
    setNameError(null);
    setCalSubStep(1);
    onSetPartnerName(clean);
  };

  const handleCalibrationSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (calSubStep === 1) {
      setCalSubStep(2);
      return;
    }
    const foundObj =
      copy.objectiveOptions.find((o) => o.key === selectedObjectiveKey)?.value ?? 'hipertrofia';
    onSaveCalibration(cal, foundObj);
  };

  const ringRadius = 68;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const ringDashOffset = ringCircumference * (1 - holdProgress / 100);

  return (
    <div className="h-dvh w-full overflow-hidden flex items-center justify-center md:p-3 relative">
      {/* Subtle architectural light curves */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 overflow-hidden opacity-60 dark:opacity-25"
      >
        <div className="absolute -left-24 top-12 bottom-12 w-52 rounded-full border border-white/90 dark:border-cyan-500/20" />
        <div className="absolute -right-24 top-12 bottom-12 w-52 rounded-full border border-white/90 dark:border-cyan-500/20" />
      </div>

      {/* Single-Viewport Activation Chassis — NO bottom menu in Phase 1 */}
      <main className="relative z-10 w-full h-full md:max-w-[430px] md:h-[min(860px,calc(100dvh-24px))] md:rounded-[36px] flex flex-col overflow-hidden p-2.5 sm:p-3.5">
        <section className="guto-chamber flex-1 min-h-0 rounded-[28px] p-4 sm:p-5 relative overflow-hidden flex flex-col">
          {/* Luminous vertical cyan side rails */}
          <span
            aria-hidden="true"
            className="pointer-events-none absolute left-0.5 top-1/2 -translate-y-1/2 w-1 h-24 rounded-full bg-gradient-to-b from-transparent via-cyan-400/80 to-transparent"
          />
          <span
            aria-hidden="true"
            className="pointer-events-none absolute right-0.5 top-1/2 -translate-y-1/2 w-1 h-24 rounded-full bg-gradient-to-b from-transparent via-cyan-400/80 to-transparent"
          />

          {/* Compact Step Header Bar (Back + 6-Step Progress + Pill) */}
          <div className="shrink-0 flex items-center justify-between gap-2 mb-3">
            {step > 1 ? (
              <button
                type="button"
                onClick={handleBack}
                aria-label={copy.backAria}
                className="guto-orb-btn w-8 h-8 rounded-full flex items-center justify-center text-[#0D2235] dark:text-cyan-100 cursor-pointer"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>
            ) : (
              <span className="w-8 h-8" />
            )}

            <div className="flex items-center gap-1.5" aria-label={`Step ${step} / 6`}>
              {([1, 2, 3, 4, 5, 6] as const).map((idx) => (
                <span
                  key={idx}
                  className={`h-1.5 rounded-full transition-all duration-300 ${
                    idx === step
                      ? 'w-6 bg-cyan-500 shadow-[0_0_10px_rgba(0,216,245,0.85)]'
                      : idx < step
                        ? 'w-2.5 bg-cyan-400/75'
                        : 'w-2 bg-slate-300/80 dark:bg-slate-700'
                  }`}
                />
              ))}
            </div>

            <span className="font-mono text-[10.5px] font-extrabold px-2.5 py-0.5 rounded-full bg-[#0D2235] text-cyan-300">
              0{step}
            </span>
          </div>

          {/* ============================================================== */}
          {/* TELA 01 — SELEÇÃO DE IDIOMA                                    */}
          {/* ============================================================== */}
          {step === 1 && (
            <motion.div
              key="step-1"
              initial={{ opacity: 0, x: 14 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ duration: 0.18 }}
              className="flex-1 min-h-0 flex flex-col justify-between py-2"
            >
              <div className="flex flex-col items-center text-center space-y-3 pt-2">
                <div className="rounded-[24px] bg-white/95 dark:bg-slate-900/85 border border-white shadow-[0_10px_30px_-10px_rgba(0,216,245,0.45)] px-7 py-3.5">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src="/assets/aistudio/GUTO-logo-HD_317e43bc.png"
                    alt="GUTO"
                    className="h-9 w-auto object-contain"
                  />
                </div>
                <p className="font-display text-xs font-extrabold uppercase tracking-[0.22em] text-slate-600 dark:text-cyan-200">
                  {copy.selectLanguage}
                </p>
              </div>

              <div className="space-y-2.5 my-auto">
                {LANGUAGES.map((langOpt) => {
                  const active = state.settings.language === langOpt.id;
                  return (
                    <button
                      key={langOpt.id}
                      type="button"
                      onClick={() => onSelectLanguage(langOpt.id)}
                      className={`w-full rounded-[22px] p-3.5 flex items-center justify-between gap-3 transition-all cursor-pointer ${
                        active
                          ? 'guto-cyan-outline bg-white dark:bg-slate-900/90'
                          : 'guto-card hover:border-cyan-300/80'
                      }`}
                    >
                      <div className="flex items-center gap-3">
                        <FlagOrb type={langOpt.flagType} />
                        <div className="h-6 w-px bg-slate-200 dark:bg-slate-700" />
                        <div className="text-left">
                          <p className="font-display text-sm font-extrabold text-[#0D2235] dark:text-white leading-tight">
                            {langOpt.label}
                          </p>
                          <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-cyan-600 dark:text-cyan-400 mt-0.5">
                            {langOpt.region}
                          </p>
                        </div>
                      </div>

                      <span
                        className={`w-5 h-5 rounded-full border-2 flex items-center justify-center transition-colors ${
                          active
                            ? 'border-cyan-500 shadow-[0_0_10px_rgba(0,216,245,0.65)]'
                            : 'border-slate-300 dark:border-slate-600'
                        }`}
                      >
                        {active && <span className="w-2.5 h-2.5 rounded-full bg-cyan-500" />}
                      </span>
                    </button>
                  );
                })}
              </div>

              <button
                type="button"
                onClick={() => onStepChange(2)}
                className="shrink-0 w-full guto-cyan-cta rounded-full py-3.5 font-display text-xs font-extrabold uppercase tracking-[0.16em] inline-flex items-center justify-center gap-2 cursor-pointer"
              >
                {copy.continueBtn}
                <ArrowRight className="w-4 h-4" />
              </button>
            </motion.div>
          )}

          {/* ============================================================== */}
          {/* TELA 02 — LOGIN (ACESSO RESTRITO POR CONVITE REAL)             */}
          {/* ============================================================== */}
          {step === 2 && (
            <motion.form
              key="step-2"
              onSubmit={(e) => void handleLoginSubmit(e)}
              initial={{ opacity: 0, x: 14 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ duration: 0.18 }}
              className="flex-1 min-h-0 flex flex-col justify-between gap-2"
            >
              <div className="flex flex-col items-center text-center">
                <div className="relative flex flex-col items-center">
                  <GutoAvatar stage="baby" mood="idle" size="sm" interactive={false} className="w-20 h-20" />
                  <div
                    aria-hidden="true"
                    className="w-28 h-2.5 -mt-1.5 rounded-full border-2 border-cyan-400/75 shadow-[0_0_16px_rgba(0,216,245,0.65)]"
                  />
                </div>

                <div className="mt-2 rounded-full bg-white/95 dark:bg-slate-900/85 border border-cyan-200/80 px-5 py-1.5 shadow-[0_6px_20px_-8px_rgba(0,216,245,0.4)]">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src="/assets/aistudio/GUTO-logo-HD_317e43bc.png"
                    alt="GUTO"
                    className="h-5 w-auto object-contain"
                  />
                </div>

                <div className="flex items-center gap-2.5 w-full mt-2">
                  <span className="h-px flex-1 bg-gradient-to-r from-transparent to-cyan-400/70" />
                  <span className="text-[10px] font-extrabold uppercase tracking-[0.2em] text-[#0D2235] dark:text-cyan-200">
                    {copy.restrictedAccess}
                  </span>
                  <span className="h-px flex-1 bg-gradient-to-l from-transparent to-cyan-400/70" />
                </div>
              </div>

              <div className="space-y-2">
                <label className="guto-card rounded-[18px] px-3.5 py-2 flex items-center gap-2.5">
                  <User className="w-4 h-4 text-cyan-500 shrink-0" />
                  <span className="h-6 w-px bg-slate-200 dark:bg-slate-700" />
                  <span className="flex-1 min-w-0">
                    <span className="block text-[9.5px] font-extrabold uppercase tracking-[0.14em] text-slate-500">
                      {copy.emailLabel}
                    </span>
                    <input
                      type="text"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder={copy.emailPlaceholder}
                      className="w-full bg-transparent text-xs font-semibold text-[#0D2235] dark:text-white focus:outline-none mt-0.5"
                    />
                  </span>
                </label>

                <label className="guto-card rounded-[18px] px-3.5 py-2 flex items-center gap-2.5">
                  <Lock className="w-4 h-4 text-cyan-500 shrink-0" />
                  <span className="h-6 w-px bg-slate-200 dark:bg-slate-700" />
                  <span className="flex-1 min-w-0">
                    <span className="block text-[9.5px] font-extrabold uppercase tracking-[0.14em] text-slate-500">
                      {copy.passwordLabel}
                    </span>
                    <input
                      type={showPassword ? 'text' : 'password'}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder={copy.passwordPlaceholder}
                      className="w-full bg-transparent text-xs font-semibold text-[#0D2235] dark:text-white focus:outline-none mt-0.5"
                    />
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    className="text-slate-400 hover:text-cyan-600 cursor-pointer p-1"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </label>

                <label className="guto-card rounded-[18px] px-3.5 py-2 flex items-center gap-2.5">
                  <KeyRound className="w-4 h-4 text-cyan-500 shrink-0" />
                  <span className="h-5 w-px bg-slate-200 dark:bg-slate-700" />
                  <span className="flex-1 min-w-0">
                    <span className="block text-[9.5px] font-extrabold uppercase tracking-[0.14em] text-slate-500">
                      {copy.inviteLabel}
                    </span>
                    <input
                      type="text"
                      value={inviteCode}
                      onChange={(e) => setInviteCode(e.target.value.toUpperCase())}
                      placeholder={copy.invitePlaceholder}
                      className="w-full bg-transparent font-mono text-xs font-bold text-cyan-700 dark:text-cyan-300 focus:outline-none mt-0.5"
                    />
                  </span>
                </label>
              </div>

              {loginError && (
                <p className="text-[11px] font-semibold text-rose-600 text-center">{loginError}</p>
              )}

              <div className="space-y-1.5 shrink-0">
                <button
                  type="submit"
                  disabled={isRedeeming}
                  className="w-full guto-cyan-cta rounded-full py-3 font-display text-xs font-extrabold uppercase tracking-[0.16em] inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
                >
                  {isRedeeming ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      {copy.validatingInvite}
                    </>
                  ) : (
                    <>
                      {copy.enterBtn}
                      <ArrowRight className="w-4 h-4" />
                    </>
                  )}
                </button>

                <div className="guto-card rounded-[14px] px-3 py-1.5 text-center text-[9.5px] font-bold leading-snug text-[#0D2235] dark:text-slate-200">
                  {copy.inviteBannerPrefix}{' '}
                  <span className="inline-block rounded-full bg-cyan-200/80 dark:bg-cyan-500/25 text-[#0D2235] dark:text-cyan-100 px-1.5 py-0.5 mx-0.5">
                    {copy.inviteBannerPill}
                  </span>{' '}
                  {copy.inviteBannerSuffix}
                </div>

                <div className="text-center">
                  <Link
                    href="/studio"
                    className="text-[10.5px] font-bold text-cyan-700 dark:text-cyan-300 underline"
                  >
                    {copy.studioPortalLink}
                  </Link>
                </div>
              </div>
            </motion.form>
          )}

          {/* ============================================================== */}
          {/* TELA 03 — CONSENTIMENTO (ANTES DE COMEÇAR)                     */}
          {/* ============================================================== */}
          {step === 3 && (
            <motion.div
              key="step-3"
              initial={{ opacity: 0, x: 14 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ duration: 0.18 }}
              className="flex-1 min-h-0 flex flex-col justify-between gap-2.5"
            >
              <div className="text-center">
                <div className="flex justify-center mb-1">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src="/assets/aistudio/GUTO-logo-HD_317e43bc.png"
                    alt="GUTO"
                    className="h-5 w-auto object-contain"
                  />
                </div>
                <h1 className="font-display text-lg font-extrabold text-[#0D2235] dark:text-white tracking-tight">
                  {copy.beforeStartTitle}
                </h1>
                <p className="text-[11px] text-slate-600 dark:text-slate-300">
                  {copy.beforeStartSub}
                </p>
              </div>

              <div className="space-y-2">
                <div className="guto-card rounded-[18px] p-2.5 flex items-start gap-2.5">
                  <div className="w-9 h-9 rounded-full bg-cyan-50/90 dark:bg-slate-800 border border-cyan-200/80 flex items-center justify-center shrink-0">
                    <GutoAvatar stage="baby" size="xs" interactive={false} className="w-8 h-8" />
                  </div>
                  <div className="min-w-0">
                    <h2 className="font-display text-[11px] font-extrabold uppercase tracking-[0.06em] text-[#0D2235] dark:text-white">
                      {copy.aiCardTitle}
                    </h2>
                    <p className="text-[11px] leading-snug text-slate-600 dark:text-slate-300 mt-0.5">
                      {copy.aiCardBody}
                    </p>
                  </div>
                </div>

                <div className="guto-card rounded-[18px] p-2.5 flex items-start gap-2.5">
                  <div className="w-9 h-9 rounded-full bg-cyan-50/90 dark:bg-slate-800 border border-cyan-200/80 flex items-center justify-center shrink-0">
                    <Dumbbell className="w-4 h-4 text-cyan-500" />
                  </div>
                  <div className="min-w-0">
                    <h2 className="font-display text-[11px] font-extrabold uppercase tracking-[0.06em] text-[#0D2235] dark:text-white">
                      {copy.healthCardTitle}
                    </h2>
                    <p className="text-[11px] leading-snug text-slate-600 dark:text-slate-300 mt-0.5">
                      {copy.healthCardBody}
                    </p>
                  </div>
                </div>

                <div className="guto-cyan-outline rounded-[18px] p-2.5 flex items-start gap-2.5">
                  <div className="w-9 h-9 rounded-full bg-cyan-50/95 dark:bg-slate-800 border border-cyan-300/80 flex items-center justify-center shrink-0">
                    <AlertTriangle className="w-4 h-4 text-cyan-600" />
                  </div>
                  <div className="min-w-0">
                    <h2 className="font-display text-[11px] font-extrabold uppercase tracking-[0.06em] text-[#0D2235] dark:text-white">
                      {copy.respCardTitle}
                    </h2>
                    <p className="text-[11px] leading-snug text-slate-600 dark:text-slate-300 mt-0.5">
                      {copy.respCardBody}
                    </p>
                  </div>
                </div>
              </div>

              <div className="guto-card rounded-[18px] p-3 space-y-2.5">
                <label className="flex items-start gap-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={healthAccepted}
                    onChange={(e) => setHealthAccepted(e.target.checked)}
                    className="mt-0.5 w-4 h-4 rounded accent-cyan-500 cursor-pointer shrink-0"
                  />
                  <span className="text-[11px] leading-snug text-[#0D2235] dark:text-slate-200 font-medium">
                    {copy.acceptHealth}
                  </span>
                </label>

                <div className="h-px bg-slate-200/80 dark:bg-slate-800" />

                <label className="flex items-start gap-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={termsAccepted}
                    onChange={(e) => setTermsAccepted(e.target.checked)}
                    className="mt-0.5 w-4 h-4 rounded accent-cyan-500 cursor-pointer shrink-0"
                  />
                  <span className="text-[11px] leading-snug text-[#0D2235] dark:text-slate-200 font-medium">
                    {copy.acceptTermsPre} <strong className="underline">{copy.termsOfUse}</strong>{' '}
                    {copy.andWord} <strong className="underline">{copy.privacyPolicy}</strong>.
                  </span>
                </label>
              </div>

              <button
                type="button"
                disabled={!healthAccepted || !termsAccepted}
                onClick={onConfirmConsent}
                className={`shrink-0 w-full rounded-full py-3.5 font-display text-xs font-extrabold uppercase tracking-[0.16em] inline-flex items-center justify-center gap-2 transition-all ${
                  healthAccepted && termsAccepted
                    ? 'guto-cyan-cta cursor-pointer'
                    : 'bg-slate-300/80 dark:bg-slate-800 text-white/80 cursor-not-allowed'
                }`}
              >
                {copy.continueBtn}
                <ArrowRight className="w-4 h-4" />
              </button>
            </motion.div>
          )}

          {/* ============================================================== */}
          {/* TELA 04 — NOME DA DUPLA                                        */}
          {/* ============================================================== */}
          {step === 4 && (
            <motion.form
              key="step-4"
              onSubmit={handleNameSubmit}
              initial={{ opacity: 0, x: 14 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ duration: 0.18 }}
              className="flex-1 min-h-0 flex flex-col justify-between py-1"
            >
              <div className="text-center">
                <p className="text-[10.5px] font-extrabold uppercase tracking-[0.18em] text-cyan-700 dark:text-cyan-400">
                  {copy.duoNameEyebrow}
                </p>
                {state.access.tenantName && (
                  <p className="text-[10px] font-semibold text-slate-500 mt-0.5">
                    {state.access.tenantName}
                    {state.access.linkedProfessionals.find((p) => p.role === 'treinador')?.name
                      ? ` · ${state.access.linkedProfessionals.find((p) => p.role === 'treinador')?.name}`
                      : ''}
                  </p>
                )}
              </div>

              <div className="flex flex-col items-center space-y-3">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src="/assets/aistudio/GUTO-logo-HD_317e43bc.png"
                  alt="GUTO"
                  className="h-10 w-auto object-contain"
                />

                <div className="flex items-center justify-center gap-3 w-full">
                  <span className="h-px flex-1 bg-gradient-to-r from-transparent to-cyan-400/80" />
                  <span className="w-9 h-9 rounded-full bg-white/95 dark:bg-slate-900 border-2 border-cyan-400 text-cyan-700 dark:text-cyan-300 font-display text-lg font-extrabold flex items-center justify-center shadow-[0_0_16px_rgba(0,216,245,0.45)]">
                    &amp;
                  </span>
                  <span className="h-px flex-1 bg-gradient-to-l from-transparent to-cyan-400/80" />
                </div>

                <div className="w-full guto-cyan-outline rounded-[24px] pl-4 pr-1.5 py-1.5 flex items-center gap-2">
                  <input
                    type="text"
                    value={partnerName}
                    onChange={(e) => setPartnerName(e.target.value)}
                    placeholder={copy.yourNamePlaceholder}
                    aria-label={copy.duoNameEyebrow}
                    className="flex-1 bg-transparent font-display text-base font-extrabold uppercase tracking-wider text-[#0D2235] dark:text-white focus:outline-none min-w-0"
                  />
                  <button
                    type="submit"
                    aria-label={copy.continueBtn}
                    className="w-9 h-9 rounded-full guto-orb-btn-active flex items-center justify-center text-cyan-700 shrink-0 cursor-pointer"
                  >
                    <Send className="w-4 h-4" />
                  </button>
                </div>

                {nameError && <p className="text-xs font-semibold text-rose-600">{nameError}</p>}

                <p className="text-[11px] leading-snug text-slate-600 dark:text-slate-300 text-center max-w-xs">
                  {copy.duoNameDesc}
                </p>
              </div>

              <div className="space-y-2">
                <div className="flex items-center gap-2">
                  <span className="h-px flex-1 bg-cyan-300/60" />
                  <span className="text-[9.5px] font-extrabold uppercase tracking-[0.16em] text-slate-500">
                    {copy.suggestionsLabel}
                  </span>
                  <span className="h-px flex-1 bg-cyan-300/60" />
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  {nameSuggestions.map((suggestion) => {
                    const active = partnerName.trim().toUpperCase() === suggestion;
                    return (
                      <button
                        key={suggestion}
                        type="button"
                        onClick={() => setPartnerName(suggestion)}
                        className={`rounded-full py-2 px-2.5 text-[10.5px] font-extrabold uppercase tracking-wider transition-all cursor-pointer ${
                          active
                            ? 'guto-cyan-outline text-[#0D2235] dark:text-cyan-100 bg-cyan-50/90 dark:bg-cyan-500/20'
                            : 'guto-card text-[#0D2235] dark:text-slate-200 hover:border-cyan-300'
                        }`}
                      >
                        GUTO &amp; {suggestion}
                      </button>
                    );
                  })}
                  <button
                    type="button"
                    onClick={() => setPartnerName('')}
                    className="guto-card rounded-full py-2 px-2.5 text-[10.5px] font-extrabold uppercase tracking-wider text-slate-600 dark:text-slate-300 hover:border-cyan-300 cursor-pointer"
                  >
                    {copy.otherNameBtn}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                className="shrink-0 w-full guto-cyan-cta rounded-full py-3.5 font-display text-xs font-extrabold uppercase tracking-[0.16em] inline-flex items-center justify-center gap-2 cursor-pointer"
              >
                {copy.continueBtn}
                <ArrowRight className="w-4 h-4" />
              </button>
            </motion.form>
          )}

          {/* ============================================================== */}
          {/* TELA 05 — CALIBRAGEM INICIAL (2 SUB-ETAPAS ZERO-SCROLL)        */}
          {/* ============================================================== */}
          {step === 5 && (
            <motion.form
              key={`step-5-${calSubStep}`}
              onSubmit={handleCalibrationSubmit}
              initial={{ opacity: 0, x: 14 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ duration: 0.18 }}
              className="flex-1 min-h-0 flex flex-col justify-between gap-2.5"
            >
              {/* Header + 2-part sub-step switcher */}
              <div className="space-y-2 text-center">
                <div>
                  <p className="text-[9.5px] font-extrabold uppercase tracking-[0.2em] text-cyan-700 dark:text-cyan-400">
                    {copy.scanEyebrow} · {calSubStep}/2
                  </p>
                  <h1 className="font-display text-lg font-extrabold text-[#0D2235] dark:text-white tracking-tight">
                    {copy.calibrationTitle}
                  </h1>
                </div>

                <div className="guto-card rounded-full p-1 grid grid-cols-2 gap-1">
                  <button
                    type="button"
                    onClick={() => setCalSubStep(1)}
                    className={`rounded-full py-1.5 text-[10.5px] font-extrabold uppercase tracking-wider transition-all cursor-pointer ${
                      calSubStep === 1
                        ? 'guto-cyan-cta'
                        : 'text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {copy.subStep1}
                  </button>
                  <button
                    type="button"
                    onClick={() => setCalSubStep(2)}
                    className={`rounded-full py-1.5 text-[10.5px] font-extrabold uppercase tracking-wider transition-all cursor-pointer ${
                      calSubStep === 2
                        ? 'guto-cyan-cta'
                        : 'text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {copy.subStep2}
                  </button>
                </div>
              </div>

              {calSubStep === 1 ? (
                <div className="flex-1 min-h-0 flex flex-col justify-evenly gap-2">
                  {/* Country & City */}
                  <div className="grid grid-cols-2 gap-2">
                    <label className="guto-card rounded-[16px] px-3 py-2">
                      <span className="inline-flex items-center gap-1 text-[9.5px] font-extrabold uppercase tracking-wider text-cyan-700 dark:text-cyan-400">
                        <Globe className="w-3 h-3" />
                        {copy.countryLabel}
                      </span>
                      <select
                        value={cal.country}
                        onChange={(e) => setCal({ ...cal, country: e.target.value })}
                        className="mt-0.5 w-full bg-transparent text-xs font-bold text-[#0D2235] dark:text-white focus:outline-none"
                      >
                        <option value="Brasil">Brasil</option>
                        <option value="Italia">Italia</option>
                        <option value="United States">United States</option>
                        <option value="Portugal">Portugal</option>
                      </select>
                    </label>

                    <label className="guto-card rounded-[16px] px-3 py-2">
                      <span className="inline-flex items-center gap-1 text-[9.5px] font-extrabold uppercase tracking-wider text-cyan-700 dark:text-cyan-400">
                        <Building2 className="w-3 h-3" />
                        {copy.cityLabel}
                      </span>
                      <input
                        type="text"
                        value={cal.city}
                        onChange={(e) => setCal({ ...cal, city: e.target.value })}
                        placeholder={copy.cityPlaceholder}
                        className="mt-0.5 w-full bg-transparent text-xs font-bold text-[#0D2235] dark:text-white focus:outline-none"
                      />
                    </label>
                  </div>

                  {/* 3-Column Biometric Centerpiece with Holographic Body Scan */}
                  <div className="grid grid-cols-3 gap-2 items-center">
                    <div className="space-y-2">
                      <div className="guto-card rounded-[16px] p-1.5 space-y-1">
                        {(['feminino', 'masculino'] as const).map((sexOpt) => {
                          const active = cal.sex === sexOpt;
                          return (
                            <button
                              key={sexOpt}
                              type="button"
                              onClick={() => setCal({ ...cal, sex: sexOpt })}
                              className={`w-full rounded-full py-1.5 px-1 text-[9.5px] font-extrabold uppercase tracking-wide cursor-pointer transition-all ${
                                active
                                  ? 'guto-cyan-outline bg-cyan-50/90 text-[#0D2235] dark:bg-cyan-500/20 dark:text-cyan-100'
                                  : 'text-slate-500 dark:text-slate-400'
                              }`}
                            >
                              {sexOpt === 'feminino' ? copy.femaleLabel : copy.maleLabel}
                            </button>
                          );
                        })}
                      </div>

                      <label className="block guto-card rounded-[16px] p-2 text-center">
                        <span className="inline-flex items-center justify-center gap-1 text-[9px] font-extrabold uppercase tracking-wider text-cyan-700 dark:text-cyan-400">
                          <Calendar className="w-3 h-3" />
                          {copy.ageLabel}
                        </span>
                        <input
                          type="number"
                          min={14}
                          max={95}
                          value={cal.age}
                          onChange={(e) => setCal({ ...cal, age: Number(e.target.value) || 24 })}
                          className="mt-0.5 w-full text-center font-mono text-base font-extrabold text-[#0D2235] dark:text-white bg-transparent focus:outline-none"
                        />
                      </label>
                    </div>

                    <HolographicBodyScan sex={cal.sex} />

                    <div className="space-y-2">
                      <label className="block guto-card rounded-[16px] p-2 text-center">
                        <span className="inline-flex items-center justify-center gap-1 text-[9px] font-extrabold uppercase tracking-wider text-cyan-700 dark:text-cyan-400">
                          <Scale className="w-3 h-3" />
                          {copy.weightLabel}
                        </span>
                        <input
                          type="number"
                          step="0.1"
                          min={35}
                          max={240}
                          value={cal.weightKg}
                          onChange={(e) => setCal({ ...cal, weightKg: Number(e.target.value) || 75 })}
                          className="mt-0.5 w-full text-center font-mono text-base font-extrabold text-[#0D2235] dark:text-white bg-transparent focus:outline-none"
                        />
                      </label>

                      <label className="block guto-card rounded-[16px] p-2 text-center">
                        <span className="inline-flex items-center justify-center gap-1 text-[9px] font-extrabold uppercase tracking-wider text-cyan-700 dark:text-cyan-400">
                          <Ruler className="w-3 h-3" />
                          {copy.heightLabel}
                        </span>
                        <input
                          type="number"
                          min={120}
                          max={230}
                          value={cal.heightCm}
                          onChange={(e) =>
                            setCal({ ...cal, heightCm: Number(e.target.value) || 175 })
                          }
                          className="mt-0.5 w-full text-center font-mono text-base font-extrabold text-[#0D2235] dark:text-white bg-transparent focus:outline-none"
                        />
                      </label>
                    </div>
                  </div>

                  {/* Dietary Restrictions */}
                  <div className="guto-card rounded-[16px] p-2.5 space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1 text-[9.5px] font-extrabold uppercase tracking-wider text-cyan-700 dark:text-cyan-400">
                        <Pencil className="w-3 h-3" />
                        {copy.dietRestrictionsLabel}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          setCal({
                            ...cal,
                            eatsEverything: !cal.eatsEverything,
                            dietaryRestrictions: !cal.eatsEverything ? '' : cal.dietaryRestrictions,
                          })
                        }
                        className={`rounded-full px-2.5 py-0.5 text-[9.5px] font-extrabold uppercase tracking-wider cursor-pointer transition-colors ${
                          cal.eatsEverything
                            ? 'guto-cyan-cta'
                            : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        {copy.eatEverythingBtn}
                      </button>
                    </div>
                    <input
                      type="text"
                      disabled={cal.eatsEverything}
                      value={cal.eatsEverything ? copy.noDietRestrictionsValue : cal.dietaryRestrictions}
                      onChange={(e) => setCal({ ...cal, dietaryRestrictions: e.target.value })}
                      placeholder={copy.dietRestrictionsPlaceholder}
                      className="w-full rounded-xl bg-slate-50/90 dark:bg-slate-900/70 border border-cyan-200/70 dark:border-slate-700 px-2.5 py-1.5 text-xs font-semibold text-[#0D2235] dark:text-white disabled:opacity-60"
                    />
                  </div>
                </div>
              ) : (
                <div className="flex-1 min-h-0 flex flex-col justify-evenly gap-2">
                  {/* Estado Atual */}
                  <div className="guto-card rounded-[16px] p-2.5 space-y-1.5">
                    <span className="block text-[9.5px] font-extrabold uppercase tracking-wider text-cyan-700 dark:text-cyan-400">
                      {copy.trainingStatusLabel}
                    </span>
                    <div className="grid grid-cols-4 gap-1">
                      {copy.statusOptions.map((opt) => {
                        const active = cal.fitnessLevel === opt.id;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => setCal({ ...cal, fitnessLevel: opt.id })}
                            className={`rounded-full py-2 px-1 text-[9.5px] font-extrabold uppercase transition-all cursor-pointer ${
                              active
                                ? 'guto-cyan-cta'
                                : 'bg-white/90 dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                            }`}
                          >
                            {opt.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Objetivo */}
                  <div className="guto-card rounded-[16px] p-2.5 space-y-1.5">
                    <span className="inline-flex items-center gap-1 text-[9.5px] font-extrabold uppercase tracking-wider text-cyan-700 dark:text-cyan-400">
                      <Target className="w-3 h-3" />
                      {copy.objectiveLabel}
                    </span>
                    <div className="flex flex-wrap gap-1.5">
                      {copy.objectiveOptions.map((opt) => {
                        const active = selectedObjectiveKey === opt.key;
                        return (
                          <button
                            key={opt.key}
                            type="button"
                            onClick={() => setSelectedObjectiveKey(opt.key)}
                            className={`rounded-full px-3 py-1.5 text-[10px] font-extrabold uppercase tracking-wider transition-all cursor-pointer ${
                              active
                                ? 'guto-cyan-cta'
                                : 'bg-white/90 dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                            }`}
                          >
                            {opt.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Limitação Física */}
                  <label className="guto-card rounded-[16px] p-2.5 block">
                    <span className="inline-flex items-center gap-1 text-[9.5px] font-extrabold uppercase tracking-wider text-cyan-700 dark:text-cyan-400">
                      <HeartPulse className="w-3 h-3" />
                      {copy.limitationsLabel}
                    </span>
                    <input
                      type="text"
                      value={cal.limitations}
                      onChange={(e) => setCal({ ...cal, limitations: e.target.value })}
                      placeholder={copy.limitationsPlaceholder}
                      className="mt-1 w-full rounded-xl bg-slate-50/90 dark:bg-slate-900/70 border border-cyan-200/70 dark:border-slate-700 px-2.5 py-1.5 text-xs font-semibold text-[#0D2235] dark:text-white"
                    />
                  </label>

                  {/* Local de Treino */}
                  <label className="guto-card rounded-[16px] p-2.5 block">
                    <span className="inline-flex items-center gap-1 text-[9.5px] font-extrabold uppercase tracking-wider text-cyan-700 dark:text-cyan-400">
                      <MapPin className="w-3 h-3" />
                      {copy.locationLabel}
                    </span>
                    <input
                      type="text"
                      value={cal.trainingLocation}
                      onChange={(e) => setCal({ ...cal, trainingLocation: e.target.value })}
                      placeholder={copy.locationPlaceholder}
                      className="mt-1 w-full rounded-xl bg-slate-50/90 dark:bg-slate-900/70 border border-cyan-200/70 dark:border-slate-700 px-2.5 py-1.5 text-xs font-semibold text-[#0D2235] dark:text-white"
                    />
                  </label>
                </div>
              )}

              <button
                type="submit"
                className="shrink-0 w-full guto-cyan-cta rounded-full py-3.5 font-display text-xs font-extrabold uppercase tracking-[0.16em] inline-flex items-center justify-center gap-2 cursor-pointer"
              >
                {calSubStep === 1 ? copy.nextProfileBtn : copy.saveToPactoBtn}
                <ArrowRight className="w-4 h-4" />
              </button>
            </motion.form>
          )}

          {/* ============================================================== */}
          {/* TELA 06 — PACTO (PRESSIONE E SEGURE PARA ATIVAR)               */}
          {/* ============================================================== */}
          {step === 6 && (
            <motion.div
              key="step-6"
              initial={{ opacity: 0, x: 14 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ duration: 0.18 }}
              className="flex-1 min-h-0 flex flex-col items-center justify-between text-center py-2"
            >
              <div className="space-y-2.5 flex flex-col items-center">
                <div className="w-14 h-14 rounded-full bg-white/95 dark:bg-slate-900 border-2 border-cyan-400 shadow-[0_0_24px_rgba(0,216,245,0.45)] flex items-center justify-center">
                  <Handshake className="w-7 h-7 text-cyan-500" />
                </div>

                <div>
                  <h1 className="font-display text-2xl font-extrabold text-[#0D2235] dark:text-white tracking-tight">
                    {copy.pactoTitle}
                  </h1>
                  <p className="font-display text-xs font-extrabold uppercase tracking-[0.12em] text-cyan-700 dark:text-cyan-300 mt-1">
                    GUTO &amp; {state.settings.userName.toUpperCase()}
                  </p>
                </div>

                <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300 max-w-xs">
                  {copy.pactoDesc}
                </p>
              </div>

              {/* Interactive Press-and-Hold Fingerprint Orb */}
              <div className="flex flex-col items-center space-y-2">
                <button
                  type="button"
                  onPointerDown={startHold}
                  onPointerUp={() => stopHold(false)}
                  onPointerLeave={() => {
                    if (isHolding) stopHold(false);
                  }}
                  onPointerCancel={() => stopHold(false)}
                  onKeyDown={(e) => {
                    if ((e.key === 'Enter' || e.key === ' ') && !isHolding) {
                      e.preventDefault();
                      startHold();
                    }
                  }}
                  onKeyUp={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      stopHold(false);
                    }
                  }}
                  aria-label={copy.holdToActivate}
                  className={`relative w-40 h-40 rounded-full flex items-center justify-center select-none touch-none transition-transform cursor-pointer focus:outline-none ${
                    isHolding ? 'scale-95' : 'hover:scale-[1.02]'
                  }`}
                >
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 rounded-full blur-xl transition-opacity"
                    style={{
                      opacity: isHolding ? 0.9 : 0.45,
                      background:
                        'radial-gradient(circle, rgba(0,224,255,0.55) 0%, rgba(0,184,220,0.18) 60%, transparent 78%)',
                    }}
                  />

                  <svg className="absolute inset-0 w-full h-full -rotate-90" viewBox="0 0 160 160">
                    <circle
                      cx="80"
                      cy="80"
                      r={ringRadius}
                      fill="none"
                      stroke="rgba(186, 230, 253, 0.55)"
                      strokeWidth="6"
                    />
                    <circle
                      cx="80"
                      cy="80"
                      r={ringRadius}
                      fill="none"
                      stroke="#00d8f5"
                      strokeWidth="7"
                      strokeLinecap="round"
                      strokeDasharray={ringCircumference}
                      strokeDashoffset={ringDashOffset}
                    />
                  </svg>

                  <span className="relative z-10 w-32 h-32 rounded-full bg-gradient-to-b from-white to-cyan-50/90 dark:from-slate-800 dark:to-slate-900 border-2 border-cyan-300/90 shadow-[0_10px_28px_-8px_rgba(0,216,245,0.5)] flex flex-col items-center justify-center gap-1 px-3">
                    <Fingerprint
                      className={`w-10 h-10 transition-colors ${
                        isHolding ? 'text-cyan-500' : 'text-cyan-600 dark:text-cyan-400'
                      }`}
                    />
                    <span className="font-display text-[10px] font-extrabold uppercase tracking-[0.14em] text-[#0D2235] dark:text-white leading-tight">
                      {isHolding ? `${Math.round(holdProgress)}%` : copy.holdToActivate}
                    </span>
                  </span>
                </button>

                <p className="text-[11px] font-semibold text-cyan-700 dark:text-cyan-300 h-4">
                  {holdHint ?? copy.holdPrompt}
                </p>
              </div>

              <p className="text-[10.5px] text-slate-500 dark:text-slate-400 max-w-xs">
                {copy.pactoCalibratedPrefix}{' '}
                <strong className="font-mono text-cyan-700 dark:text-cyan-300">
                  {state.settings.dailyCalories.toLocaleString(lang)} kcal
                </strong>{' '}
                ·{' '}
                <strong className="font-mono text-cyan-700 dark:text-cyan-300">
                  {state.settings.proteinGrams}
                  {copy.pactoProtSuffix}
                </strong>
                .
              </p>
            </motion.div>
          )}
        </section>
      </main>
    </div>
  );
}
