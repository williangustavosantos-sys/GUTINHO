'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Building2,
  Calendar,
  Check,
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
  Zap,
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
  onPactoSealedStart?: () => Promise<{
    ok: boolean;
    persisted: boolean;
    greetingAvailable?: boolean;
    error?: string;
  }> | void;
  onConfirmPacto: () => void;
}

const MAX_DUO_NAME_LENGTH = 12;
const MIN_DUO_NAME_LENGTH = 2;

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
  const bodyPath = isFemale
    ? 'M60 17 C65.8 17 69.5 21.8 69.2 28.4 C68.9 33.4 66.2 37.5 64.2 39.2 L64.5 44.2 C70.5 45.2 77.6 47.4 81.8 52.8 C85.8 58 88.2 73 90.2 91.5 C91.2 99.6 92.2 106.8 89.2 108.4 C86.4 109.8 84.4 104.2 83.2 96.4 L78.8 67.5 L75.2 66.8 C74.4 76.2 71.2 84.5 71.6 91.2 C72.2 98.2 77.8 106.2 78 117.5 C78.2 128 74.6 144.2 73.2 162.5 L71.2 195.8 C70.9 199.8 67.8 201.5 65.2 200.6 C62.8 199.8 62.6 196.2 62.5 190.5 L61.6 135.2 C61.2 132.2 58.8 132.2 58.4 135.2 L57.5 190.5 C57.4 196.2 57.2 199.8 54.8 200.6 C52.2 201.5 49.1 199.8 48.8 195.8 L46.8 162.5 C45.4 144.2 41.8 128 42 117.5 C42.2 106.2 47.8 98.2 48.4 91.2 C48.8 84.5 45.6 76.2 44.8 66.8 L41.2 67.5 L36.8 96.4 C35.6 104.2 33.6 109.8 30.8 108.4 C27.8 106.8 28.8 99.6 29.8 91.5 C31.8 73 34.2 58 38.2 52.8 C42.4 47.4 49.5 45.2 55.5 44.2 L55.8 39.2 C53.8 37.5 51.1 33.4 50.8 28.4 C50.5 21.8 54.2 17 60 17 Z'
    : 'M60 16 C66.2 16 70.4 20.8 70.1 27.8 C69.8 33.2 66.8 37.6 64.8 39.5 L65.2 44.4 C73.2 45.4 82.2 47.6 86.2 53.6 C90.2 59.6 91.8 76.2 93.4 94.6 C94.2 103.2 94.8 109.6 91.2 110.8 C88 111.8 86 106 84.8 97.6 L80.6 67.2 L77.4 67.4 C76.6 78.4 74.6 90.2 74.2 101.2 C75.2 109.2 76.8 119.5 76.2 131.5 L73.6 163.8 L71.8 196.2 C71.5 200.2 68.2 201.8 65.4 200.8 C63 200 62.6 196.2 62.5 190.2 L61.6 131.8 C61.2 128.6 58.8 128.6 58.4 131.8 L57.5 190.2 C57.4 196.2 57 200 54.6 200.8 C51.8 201.8 48.5 200.2 48.2 196.2 L46.4 163.8 L43.8 131.5 C43.2 119.5 44.8 109.2 45.8 101.2 C45.4 90.2 43.4 78.4 42.6 67.4 L39.4 67.2 L35.2 97.6 C34 106 32 111.8 28.8 110.8 C25.2 109.6 25.8 103.2 26.6 94.6 C28.2 76.2 29.8 59.6 33.8 53.6 C37.8 47.6 46.8 45.4 54.8 44.4 L55.2 39.5 C53.2 37.6 50.2 33.2 49.9 27.8 C49.6 20.8 53.8 16 60 16 Z';

  return (
    <div className="relative flex flex-col items-center justify-center select-none py-1">
      {/* Soft biometric volumetric glow behind figure */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-1 inset-y-2 rounded-full blur-2xl opacity-65"
        style={{
          background:
            'radial-gradient(ellipse at 50% 48%, rgba(0, 216, 245, 0.34) 0%, rgba(14, 165, 233, 0.14) 52%, transparent 78%)',
        }}
      />

      <svg
        viewBox="0 0 120 226"
        className="w-[104px] h-[176px] relative z-10 drop-shadow-[0_0_14px_rgba(0,216,245,0.45)]"
        aria-hidden="true"
      >
        <defs>
          <linearGradient id="guto-cyber-shell" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#67e8f9" stopOpacity="0.92" />
            <stop offset="38%" stopColor="#06b6d4" stopOpacity="0.72" />
            <stop offset="78%" stopColor="#0284c7" stopOpacity="0.65" />
            <stop offset="100%" stopColor="#0369a1" stopOpacity="0.32" />
          </linearGradient>
          <linearGradient id="guto-cyber-rim" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#ecfeff" stopOpacity="0.95" />
            <stop offset="50%" stopColor="#22d3ee" stopOpacity="0.9" />
            <stop offset="100%" stopColor="#0ea5e9" stopOpacity="0.75" />
          </linearGradient>
          <linearGradient id="guto-scan-plane" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stopColor="#22d3ee" stopOpacity="0" />
            <stop offset="22%" stopColor="#67e8f9" stopOpacity="0.85" />
            <stop offset="50%" stopColor="#ffffff" stopOpacity="1" />
            <stop offset="78%" stopColor="#67e8f9" stopOpacity="0.85" />
            <stop offset="100%" stopColor="#22d3ee" stopOpacity="0" />
          </linearGradient>
          <linearGradient id="guto-scan-trail" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#22d3ee" stopOpacity="0" />
            <stop offset="100%" stopColor="#22d3ee" stopOpacity="0.28" />
          </linearGradient>
          <pattern id="guto-holo-mesh" width="6" height="6" patternUnits="userSpaceOnUse">
            <path
              d="M 6 0 L 0 0 0 6"
              fill="none"
              stroke="#cffafe"
              strokeWidth="0.45"
              strokeOpacity="0.34"
            />
          </pattern>
          <clipPath id="guto-body-clip">
            <path d={bodyPath} />
          </clipPath>
        </defs>

        {/* Precision side calibration ticks */}
        <g stroke="#06b6d4" strokeWidth="0.9" opacity="0.45">
          {[32, 54, 76, 98, 120, 142, 164, 186].map((tickY, i) => (
            <g key={tickY}>
              <line x1="6" y1={tickY} x2={i % 2 === 0 ? 12 : 9.5} y2={tickY} />
              <line x1={i % 2 === 0 ? 108 : 110.5} y1={tickY} x2="114" y2={tickY} />
            </g>
          ))}
        </g>

        {/* Corner targeting brackets */}
        <g stroke="#22d3ee" strokeWidth="1.2" fill="none" opacity="0.65">
          <path d="M12 22 L12 13 L21 13" />
          <path d="M108 22 L108 13 L99 13" />
          <path d="M12 198 L12 207 L21 207" />
          <path d="M108 198 L108 207 L99 207" />
        </g>

        {/* Holographic emitter base rings */}
        <ellipse cx="60" cy="208" rx="46" ry="9" fill="rgba(6,182,212,0.08)" stroke="#22d3ee" strokeWidth="1.2" strokeDasharray="6 4" opacity="0.7" />
        <ellipse cx="60" cy="208" rx="32" ry="5.5" fill="rgba(103,232,249,0.14)" stroke="#67e8f9" strokeWidth="1.4" opacity="0.88" />
        <ellipse cx="60" cy="208" rx="16" ry="2.6" fill="#a5f3fc" opacity="0.5" />

        {/* Sculpted futuristic biometric body fill + cyber wireframe overlay */}
        <path
          d={bodyPath}
          fill="url(#guto-cyber-shell)"
          stroke="url(#guto-cyber-rim)"
          strokeWidth="1.35"
          strokeLinejoin="round"
        />

        {/* Internal holographic mesh + anatomical telemetry lines clipped cleanly inside silhouette */}
        <g clipPath="url(#guto-body-clip)">
          <rect x="20" y="14" width="80" height="190" fill="url(#guto-holo-mesh)" />
          {/* Central spine axis */}
          <line x1="60" y1="22" x2="60" y2="132" stroke="#ecfeff" strokeWidth="0.9" strokeDasharray="2.5 2.5" opacity="0.72" />
          {/* Clavicle, thoracic, waist & pelvic contour arcs */}
          <path d="M34 54 Q60 61 86 54" fill="none" stroke="#cffafe" strokeWidth="0.9" opacity="0.72" />
          <path d="M40 72 Q60 79 80 72" fill="none" stroke="#a5f3fc" strokeWidth="0.8" opacity="0.6" />
          <path d="M44 92 Q60 97 76 92" fill="none" stroke="#a5f3fc" strokeWidth="0.8" opacity="0.6" />
          <path d="M42 112 Q60 118 78 112" fill="none" stroke="#a5f3fc" strokeWidth="0.8" opacity="0.55" />
          {/* Joint biometric nodes */}
          {[
            [60, 27],
            [44, 53],
            [76, 53],
            [60, 66],
            [52, 114],
            [68, 114],
            [52, 158],
            [68, 158],
          ].map(([cx, cy], idx) => (
            <circle key={idx} cx={cx} cy={cy} r={idx === 3 ? 2.6 : 1.6} fill="#ffffff" opacity={idx === 3 ? 0.95 : 0.72} />
          ))}
        </g>

        {/* Pulsing kinetic core ring at sternum */}
        <motion.circle
          cx="60"
          cy="66"
          r="6.5"
          fill="none"
          stroke="#ecfeff"
          strokeWidth="1.2"
          animate={{ scale: [0.85, 1.45, 0.85], opacity: [0.85, 0.2, 0.85] }}
          transition={{ duration: 2.4, repeat: Infinity, ease: 'easeInOut' }}
          style={{ transformOrigin: '60px 66px' }}
        />

        {/* Volumetric laser scan sweep with soft trail */}
        <motion.g
          animate={{ y: [0, 178, 0] }}
          transition={{ duration: 3.4, repeat: Infinity, ease: 'easeInOut' }}
        >
          <rect x="16" y="10" width="88" height="14" fill="url(#guto-scan-trail)" opacity="0.8" />
          <rect x="14" y="23" width="92" height="2.4" rx="1.2" fill="url(#guto-scan-plane)" />
        </motion.g>
      </svg>
    </div>
  );
}

interface ConfettiPiece {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  height: number;
  rotation: number;
  vRot: number;
  color: string;
  alpha: number;
  drag: number;
}

function PactoConfettiCanvas({ burstKey }: { burstKey: number }) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const piecesRef = useRef<ConfettiPiece[]>([]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (reduced) return;

    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = window.innerWidth * dpr;
      canvas.height = window.innerHeight * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    window.addEventListener('resize', resize);

    const palette = ['#ffffff', '#a5f3fc', '#fde047', '#38bdf8', '#facc15', '#e0f2fe', '#67e8f9'];
    const spawnBurst = (originX: number, originY: number, count: number, spreadSpeed: number) => {
      for (let i = 0; i < count; i += 1) {
        const angle = -Math.PI / 2 + (Math.random() - 0.5) * Math.PI * 1.45;
        const speed = (0.35 + Math.random() * 0.85) * spreadSpeed;
        piecesRef.current.push({
          x: originX + (Math.random() - 0.5) * 40,
          y: originY + (Math.random() - 0.5) * 20,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed - 2.2,
          size: 6 + Math.random() * 6,
          height: 3.5 + Math.random() * 4.5,
          rotation: Math.random() * Math.PI * 2,
          vRot: (Math.random() - 0.5) * 0.24,
          color: palette[Math.floor(Math.random() * palette.length)],
          alpha: 1,
          drag: 0.985 + Math.random() * 0.01,
        });
      }
    };

    const w = window.innerWidth;
    const h = window.innerHeight;
    spawnBurst(w * 0.5, h * 0.46, 95, 13.5);
    spawnBurst(w * 0.18, h * 0.24, 40, 9.5);
    spawnBurst(w * 0.82, h * 0.24, 40, 9.5);

    let rafId = 0;
    const render = () => {
      ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);
      const next: ConfettiPiece[] = [];
      for (const p of piecesRef.current) {
        p.vx *= p.drag;
        p.vy = p.vy * p.drag + 0.22;
        p.x += p.vx;
        p.y += p.vy;
        p.rotation += p.vRot;
        if (p.y > window.innerHeight * 0.86) {
          p.alpha -= 0.025;
        }
        if (p.alpha > 0.02 && p.y < window.innerHeight + 40) {
          ctx.save();
          ctx.globalAlpha = Math.max(0, p.alpha);
          ctx.translate(p.x, p.y);
          ctx.rotate(p.rotation);
          ctx.fillStyle = p.color;
          ctx.fillRect(-p.size / 2, -p.height / 2, p.size, p.height);
          ctx.restore();
          next.push(p);
        }
      }
      piecesRef.current = next;
      if (piecesRef.current.length > 0) {
        rafId = requestAnimationFrame(render);
      }
    };
    rafId = requestAnimationFrame(render);

    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
    };
  }, [burstKey]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-[60] w-full h-full"
    />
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
  onPactoSealedStart,
  onConfirmPacto,
}: ActivationFlowProps) {
  const step = state.activation.currentStep;
  const lang = state.settings.language;
  const copy = getActivationCopy(lang);

  // Step 02: Login / Activation state (real password required; zero hardcoded demo password)
  const [authMode, setAuthMode] = useState<'activate' | 'login'>('activate');
  const [email, setEmail] = useState(state.activation.inviteEmail || '');
  const [password, setPassword] = useState('');
  const [inviteCode, setInviteCode] = useState(state.activation.inviteCode || '');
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

  // Step 06: Pacto Press-and-Hold + Memorable Blue Celebration + Initial 100 XP Reward state
  const [holdProgress, setHoldProgress] = useState(0);
  const [isHolding, setIsHolding] = useState(false);
  const [holdHint, setHoldHint] = useState<string | null>(null);
  const [pactoStage, setPactoStage] = useState<'idle' | 'saving' | 'sealed' | 'reward'>('idle');
  const [pactoChatNotice, setPactoChatNotice] = useState<string | null>(null);
  const [confettiBurstKey, setConfettiBurstKey] = useState(0);
  const [rewardXpDisplay, setRewardXpDisplay] = useState(0);
  const holdRafRef = useRef<number | null>(null);
  const holdStartRef = useRef<number | null>(null);
  const completedHoldRef = useRef(false);
  const ceremonyTimerRef = useRef<number | null>(null);
  const xpRafRef = useRef<number | null>(null);

  const HOLD_DURATION_MS = 1350;

  useEffect(() => {
    return () => {
      if (holdRafRef.current !== null) cancelAnimationFrame(holdRafRef.current);
      if (xpRafRef.current !== null) cancelAnimationFrame(xpRafRef.current);
      if (ceremonyTimerRef.current !== null) window.clearTimeout(ceremonyTimerRef.current);
    };
  }, []);

  const triggerPactoCeremony = async () => {
    // Honestidade operacional: SOMENTE celebra Pacto selado e +100 XP depois que o banco oficial confirmar persistência!
    setPactoStage('saving');
    setHoldHint(null);
    setPactoChatNotice(null);

    try {
      const result = await onPactoSealedStart?.();
      if (result && (!result.ok || !result.persisted)) {
        completedHoldRef.current = false;
        setHoldProgress(0);
        setPactoStage('idle');
        setHoldHint(
          result.error ??
            (lang === 'it-IT'
              ? 'Impossibile salvare il Patto sul server ufficiale. Riprova.'
              : lang === 'en-US'
                ? 'Could not save the Pact on the official server. Please try again.'
                : 'Não foi possível gravar o Pacto no servidor oficial. Tente novamente.'),
        );
        return;
      }
      if (result && result.greetingAvailable === false) {
        setPactoChatNotice(
          lang === 'it-IT'
            ? 'Patto e 100 XP salvati. La conversazione con il modello AI non è ancora disponibile al momento.'
            : lang === 'en-US'
              ? 'Pact and 100 XP saved. Live conversation with the AI model is not available right now.'
              : 'Pacto e 100 XP salvos no banco oficial. A conversa com o modelo de IA ainda não está disponível no momento.',
        );
      }
    } catch {
      completedHoldRef.current = false;
      setHoldProgress(0);
      setPactoStage('idle');
      setHoldHint(
        lang === 'it-IT'
          ? 'Errore di connessione nel salvare il Patto. Riprova.'
          : lang === 'en-US'
            ? 'Connection error while saving the Pact. Please try again.'
            : 'Erro de conexão ao gravar o Pacto. Tente novamente.',
      );
      return;
    }

    setPactoStage('sealed');
    setConfettiBurstKey(1);
    setRewardXpDisplay(0);
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate([30, 45, 75]);
    }

    ceremonyTimerRef.current = window.setTimeout(() => {
      setPactoStage('reward');
      const xpStart = performance.now();
      const xpDuration = 950;
      const animateXp = (now: number) => {
        const t = Math.min(1, (now - xpStart) / xpDuration);
        const eased = 1 - Math.pow(1 - t, 3);
        setRewardXpDisplay(Math.round(eased * 100));
        if (t < 1) {
          xpRafRef.current = requestAnimationFrame(animateXp);
        } else {
          setConfettiBurstKey(2);
          if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
            navigator.vibrate([25, 30, 50]);
          }
        }
      };
      xpRafRef.current = requestAnimationFrame(animateXp);
    }, 1050);
  };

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

  const startHold = (pointerTarget?: HTMLButtonElement, pointerId?: number) => {
    if (completedHoldRef.current || pactoStage !== 'idle') return;
    if (pointerTarget && typeof pointerId === 'number') {
      try {
        pointerTarget.setPointerCapture(pointerId);
      } catch {
        // Ignore capture failure on synthetic events
      }
    }
    setHoldHint(null);
    setIsHolding(true);
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(14);
    }
    holdStartRef.current = performance.now();

    const tick = (now: number) => {
      if (holdStartRef.current === null) return;
      const elapsed = now - holdStartRef.current;
      const pct = Math.min(100, (elapsed / HOLD_DURATION_MS) * 100);
      setHoldProgress(pct);

      if (pct >= 100) {
        completedHoldRef.current = true;
        stopHold(true);
        void triggerPactoCeremony();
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
    const cleanEmail = email.trim().toLowerCase();
    const cleanInvite = inviteCode.trim().toUpperCase();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      setLoginError(copy.loginErrEmail);
      return;
    }
    if (!password.trim() || password.trim().length < 8) {
      setLoginError(
        lang === 'it-IT'
          ? 'Inserisci una password reale di almeno 8 caratteri.'
          : lang === 'en-US'
            ? 'Enter a real password of at least 8 characters.'
            : 'Informe uma senha real com pelo menos 8 caracteres.',
      );
      return;
    }

    if (authMode === 'login') {
      setIsRedeeming(true);
      try {
        const res = await fetch('/api/auth', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'login',
            email: cleanEmail,
            password,
          }),
        });
        const data = (await res.json()) as {
          ok?: boolean;
          user?: { role: string; linkedUserId?: string };
          error?: string;
        };
        if (!res.ok || !data.ok || !data.user) {
          setLoginError(data.error ?? 'E-mail ou senha inválidos.');
          return;
        }
        if (!['aluno', 'individual'].includes(data.user.role) || !data.user.linkedUserId) {
          setLoginError(
            lang === 'it-IT'
              ? 'Questo account è del Portale Studio. Accedi tramite /studio.'
              : lang === 'en-US'
                ? 'This is a Studio staff account. Please sign in via /studio.'
                : 'Esta conta pertence ao Portal do Estúdio. Acesse por /studio.',
          );
          return;
        }
        const stateRes = await fetch(
          `/api/state?userId=${encodeURIComponent(data.user.linkedUserId)}`,
          { cache: 'no-store' },
        );
        const stateData = (await stateRes.json()) as { state?: GutoState | null; error?: string };
        if (!stateRes.ok || !stateData.state) {
          setLoginError(stateData.error ?? 'Não foi possível carregar sua Dupla.');
          return;
        }
        onCompleteLogin(stateData.state);
      } catch {
        setLoginError('Erro de conexão ao autenticar.');
      } finally {
        setIsRedeeming(false);
      }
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
          password,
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

  const handleNameChange = (raw: string) => {
    // Allow letters (with accents), numbers, single spaces, and hyphens; cap at 12 chars so GUTO & NAME never breaks logo layout
    const sanitized = raw.replace(/\s{2,}/g, ' ').slice(0, MAX_DUO_NAME_LENGTH);
    setPartnerName(sanitized);
    if (nameError) setNameError(null);
  };

  const handleNameSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = partnerName.trim().replace(/\s+/g, ' ');
    if (!clean) {
      setNameError(copy.nameErrEmpty);
      return;
    }
    if (clean.length < MIN_DUO_NAME_LENGTH) {
      setNameError(copy.nameErrTooShort);
      return;
    }
    if (clean.length > MAX_DUO_NAME_LENGTH) {
      setNameError(copy.nameErrTooLong);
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
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setAuthMode('activate');
                      setLoginError(null);
                    }}
                    className={`rounded-full py-1.5 px-2 text-[10.5px] font-extrabold uppercase tracking-[0.08em] transition-all cursor-pointer ${
                      authMode === 'activate'
                        ? 'guto-cyan-cta'
                        : 'guto-card text-[#0D2235] dark:text-slate-200'
                    }`}
                  >
                    {lang === 'it-IT'
                      ? 'Attiva invito'
                      : lang === 'en-US'
                        ? 'Activate invite'
                        : 'Ativar convite'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setAuthMode('login');
                      setLoginError(null);
                    }}
                    className={`rounded-full py-1.5 px-2 text-[10.5px] font-extrabold uppercase tracking-[0.08em] transition-all cursor-pointer ${
                      authMode === 'login'
                        ? 'guto-cyan-cta'
                        : 'guto-card text-[#0D2235] dark:text-slate-200'
                    }`}
                  >
                    {lang === 'it-IT'
                      ? 'Ho già un account'
                      : lang === 'en-US'
                        ? 'Already have account'
                        : 'Já tenho conta'}
                  </button>
                </div>

                <label className="guto-card rounded-[18px] px-3.5 py-2 flex items-center gap-2.5">
                  <User className="w-4 h-4 text-cyan-500 shrink-0" />
                  <span className="h-6 w-px bg-slate-200 dark:bg-slate-700" />
                  <span className="flex-1 min-w-0">
                    <span className="block text-[9.5px] font-extrabold uppercase tracking-[0.14em] text-slate-500">
                      {copy.emailLabel}
                    </span>
                    <input
                      type="email"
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
                      {authMode === 'activate'
                        ? lang === 'it-IT'
                          ? 'CREA PASSWORD (MIN. 8)'
                          : lang === 'en-US'
                            ? 'CREATE PASSWORD (MIN. 8)'
                            : 'CRIAR SENHA (MÍN. 8)'
                        : copy.passwordLabel}
                    </span>
                    <input
                      type={showPassword ? 'text' : 'password'}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder={
                        authMode === 'activate'
                          ? lang === 'it-IT'
                            ? 'Scegli una password personale'
                            : lang === 'en-US'
                              ? 'Choose your personal password'
                              : 'Crie sua senha pessoal'
                          : copy.passwordPlaceholder
                      }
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

                {authMode === 'activate' && (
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
                        placeholder="MIL-1234 / GUTO-BETA"
                        className="w-full bg-transparent font-mono text-xs font-bold text-cyan-700 dark:text-cyan-300 focus:outline-none mt-0.5"
                      />
                    </span>
                  </label>
                )}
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
          {/* TELA 04 — NOME DA DUPLA (SEM EXEMPLOS · REGRAS DE LOGO)        */}
          {/* ============================================================== */}
          {step === 4 && (
            <motion.form
              key="step-4"
              onSubmit={handleNameSubmit}
              initial={{ opacity: 0, x: 14 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ duration: 0.18 }}
              className="flex-1 min-h-0 flex flex-col justify-between py-2"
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

              <div className="flex flex-col items-center space-y-4 my-auto">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src="/assets/aistudio/GUTO-logo-HD_317e43bc.png"
                  alt="GUTO"
                  className="h-11 w-auto object-contain"
                />

                <div className="flex items-center justify-center gap-3 w-full">
                  <span className="h-px flex-1 bg-gradient-to-r from-transparent to-cyan-400/80" />
                  <span className="w-9 h-9 rounded-full bg-white/95 dark:bg-slate-900 border-2 border-cyan-400 text-cyan-700 dark:text-cyan-300 font-display text-lg font-extrabold flex items-center justify-center shadow-[0_0_16px_rgba(0,216,245,0.45)]">
                    &amp;
                  </span>
                  <span className="h-px flex-1 bg-gradient-to-l from-transparent to-cyan-400/80" />
                </div>

                <div className="w-full space-y-1.5">
                  <div className="w-full guto-cyan-outline rounded-[24px] pl-4 pr-1.5 py-1.5 flex items-center gap-2">
                    <input
                      type="text"
                      value={partnerName}
                      maxLength={MAX_DUO_NAME_LENGTH}
                      onChange={(e) => handleNameChange(e.target.value)}
                      placeholder={copy.yourNamePlaceholder}
                      aria-label={copy.duoNameEyebrow}
                      className="flex-1 bg-transparent font-display text-base font-extrabold uppercase tracking-wider text-[#0D2235] dark:text-white focus:outline-none min-w-0"
                    />
                    <span
                      className={`font-mono text-[10.5px] font-bold tabular-nums px-1.5 shrink-0 ${
                        partnerName.trim().length >= MAX_DUO_NAME_LENGTH
                          ? 'text-amber-600 dark:text-amber-400'
                          : 'text-slate-400 dark:text-slate-500'
                      }`}
                    >
                      {partnerName.trim().length}/{MAX_DUO_NAME_LENGTH}
                    </span>
                    <button
                      type="submit"
                      aria-label={copy.continueBtn}
                      className="w-9 h-9 rounded-full guto-orb-btn-active flex items-center justify-center text-cyan-700 shrink-0 cursor-pointer"
                    >
                      <Send className="w-4 h-4" />
                    </button>
                  </div>

                  {nameError ? (
                    <p className="text-xs font-semibold text-rose-600 text-center">{nameError}</p>
                  ) : (
                    <p className="text-[11px] leading-snug text-slate-500 dark:text-slate-400 text-center px-2">
                      {copy.nameRuleHint}
                    </p>
                  )}
                </div>

                {/* Live Brand Lockup Preview so the user sees how their name fits the top logo */}
                <div className="w-full guto-card rounded-[20px] px-4 py-3 flex flex-col items-center gap-2">
                  <span className="text-[9.5px] font-extrabold uppercase tracking-[0.16em] text-slate-500 dark:text-slate-400">
                    {copy.nameLogoPreviewLabel}
                  </span>
                  <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-white/95 dark:bg-slate-900/90 border border-cyan-200/80 dark:border-cyan-500/30 shadow-[0_6px_18px_-8px_rgba(0,184,220,0.35)] max-w-full">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src="/assets/aistudio/GUTO-logo-HD_317e43bc.png"
                      alt="GUTO"
                      className="h-5 w-auto object-contain shrink-0"
                    />
                    <span className="w-4 h-4 rounded-full bg-cyan-100/90 dark:bg-cyan-500/20 border border-cyan-300/80 text-cyan-700 dark:text-cyan-300 text-[9px] font-extrabold flex items-center justify-center shrink-0">
                      &amp;
                    </span>
                    <span className="font-display text-xs font-extrabold uppercase tracking-[0.06em] text-cyan-700 dark:text-cyan-300 truncate max-w-[130px]">
                      {partnerName.trim() || copy.yourNamePlaceholder}
                    </span>
                  </div>
                </div>

                <p className="text-[11px] leading-snug text-slate-600 dark:text-slate-300 text-center max-w-xs">
                  {copy.duoNameDesc}
                </p>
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

                  {/* Dietary Restrictions — ALWAYS directly editable; typing automatically disables "Como de tudo" */}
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
                            eatsEverything: true,
                            dietaryRestrictions: '',
                          })
                        }
                        className={`rounded-full px-2.5 py-0.5 text-[9.5px] font-extrabold uppercase tracking-wider cursor-pointer transition-colors inline-flex items-center gap-1 ${
                          cal.eatsEverything
                            ? 'guto-cyan-cta'
                            : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200/80'
                        }`}
                      >
                        {cal.eatsEverything && <Check className="w-2.5 h-2.5" />}
                        {copy.eatEverythingBtn}
                      </button>
                    </div>
                    <input
                      type="text"
                      value={cal.dietaryRestrictions}
                      onChange={(e) => {
                        const nextVal = e.target.value;
                        setCal({
                          ...cal,
                          dietaryRestrictions: nextVal,
                          eatsEverything: nextVal.trim().length === 0,
                        });
                      }}
                      placeholder={
                        cal.eatsEverything
                          ? `${copy.noDietRestrictionsValue} (${copy.dietRestrictionsPlaceholder})`
                          : copy.dietRestrictionsPlaceholder
                      }
                      aria-label={copy.dietRestrictionsLabel}
                      className="w-full rounded-xl bg-white/95 dark:bg-slate-900/80 border border-cyan-200/80 dark:border-slate-700 px-3 py-2 text-xs font-semibold text-[#0D2235] dark:text-white placeholder:text-slate-400 focus:outline-none focus:border-cyan-500 focus:ring-2 focus:ring-cyan-400/25 transition-all"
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
          {/* TELA 06 — PACTO (CARREGAMENTO + TELA AZUL + CONFETES + 100 XP) */}
          {/* ============================================================== */}
          {step === 6 && (
            <motion.div
              key="step-6"
              initial={{ opacity: 0, x: 14 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ duration: 0.18 }}
              className="flex-1 min-h-0 flex flex-col items-center justify-between text-center py-2 relative"
            >
              {/* Rising electric cyan charge wash while pressing the orb */}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute -inset-6 rounded-[28px] transition-opacity duration-150"
                style={{
                  opacity: isHolding ? Math.min(0.5, (holdProgress / 100) * 0.55) : 0,
                  background:
                    'radial-gradient(circle at 50% 56%, rgba(0,216,245,0.75) 0%, rgba(2,132,199,0.45) 55%, rgba(3,105,161,0.18) 100%)',
                }}
              />

              <div className="space-y-2.5 flex flex-col items-center relative z-10">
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
              <div className="flex flex-col items-center space-y-2 relative z-10">
                <button
                  type="button"
                  onPointerDown={(e) => startHold(e.currentTarget, e.pointerId)}
                  onPointerUp={() => stopHold(false)}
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
                  className={`relative w-44 h-44 rounded-full flex items-center justify-center select-none touch-none transition-transform cursor-pointer focus:outline-none ${
                    isHolding ? 'scale-95' : 'hover:scale-[1.03]'
                  }`}
                >
                  {/* Expanding pulse rings while charging */}
                  {isHolding && (
                    <>
                      <motion.span
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-0 rounded-full border-2 border-cyan-400/80"
                        initial={{ scale: 0.92, opacity: 0.9 }}
                        animate={{ scale: 1.55, opacity: 0 }}
                        transition={{ duration: 0.85, repeat: Infinity, ease: 'easeOut' }}
                      />
                      <motion.span
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-0 rounded-full border-2 border-sky-300/70"
                        initial={{ scale: 0.92, opacity: 0.85 }}
                        animate={{ scale: 1.85, opacity: 0 }}
                        transition={{ duration: 0.85, delay: 0.35, repeat: Infinity, ease: 'easeOut' }}
                      />
                    </>
                  )}

                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 rounded-full blur-2xl transition-opacity"
                    style={{
                      opacity: isHolding ? 0.95 : 0.45,
                      background:
                        'radial-gradient(circle, rgba(0,224,255,0.65) 0%, rgba(2,132,199,0.28) 60%, transparent 80%)',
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
                      strokeWidth="8"
                      strokeLinecap="round"
                      strokeDasharray={ringCircumference}
                      strokeDashoffset={ringDashOffset}
                    />
                  </svg>

                  <span className="relative z-10 w-32 h-32 rounded-full bg-gradient-to-b from-white to-cyan-50/90 dark:from-slate-800 dark:to-slate-900 border-2 border-cyan-300/90 shadow-[0_10px_28px_-8px_rgba(0,216,245,0.55)] flex flex-col items-center justify-center gap-1 px-3">
                    {pactoStage === 'saving' ? (
                      <Loader2 className="w-9 h-9 text-cyan-500 animate-spin" />
                    ) : (
                      <Fingerprint
                        className={`w-10 h-10 transition-colors ${
                          isHolding ? 'text-cyan-500' : 'text-cyan-600 dark:text-cyan-400'
                        }`}
                      />
                    )}
                    <span className="font-display text-[10px] font-extrabold uppercase tracking-[0.14em] text-[#0D2235] dark:text-white leading-tight tabular-nums">
                      {pactoStage === 'saving'
                        ? lang === 'it-IT'
                          ? 'Salvataggio...'
                          : lang === 'en-US'
                            ? 'Saving...'
                            : 'Gravando...'
                        : isHolding
                          ? `${Math.round(holdProgress)}%`
                          : copy.holdToActivate}
                    </span>
                  </span>
                </button>

                <p className="text-[11px] font-semibold text-cyan-700 dark:text-cyan-300 h-4">
                  {holdHint ?? copy.holdPrompt}
                </p>
              </div>

              <p className="text-[10.5px] text-slate-500 dark:text-slate-400 max-w-xs relative z-10">
                {copy.pactoCalibratedPrefix}{' '}
                <strong className="font-mono text-cyan-700 dark:text-cyan-300 tabular-nums">
                  {state.settings.dailyCalories.toLocaleString(lang)} kcal
                </strong>{' '}
                ·{' '}
                <strong className="font-mono text-cyan-700 dark:text-cyan-300 tabular-nums">
                  {state.settings.proteinGrams}
                  {copy.pactoProtSuffix}
                </strong>
                .
              </p>
            </motion.div>
          )}
        </section>
      </main>

      {/* =================================================================== */}
      {/* FULL-SCREEN ELECTRIC BLUE PACTO CEREMONY + CONFETTI + 100 XP REWARD */}
      {/* =================================================================== */}
      <AnimatePresence>
        {(pactoStage === 'sealed' || pactoStage === 'reward') && (
          <motion.div
            key="pacto-blue-takeover"
            initial={{ opacity: 0, scale: 0.92 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.36, ease: [0.16, 1, 0.3, 1] }}
            className="fixed inset-0 z-50 flex flex-col items-center justify-center px-6 text-center text-white overflow-hidden"
            style={{
              background:
                'radial-gradient(circle at 50% 35%, #22d3ee 0%, #0284c7 46%, #0369a1 78%, #0c4a6e 100%)',
            }}
          >
            {/* Confetti celebration canvas */}
            <PactoConfettiCanvas burstKey={confettiBurstKey} />

            {/* Atmospheric radiant blue rings */}
            <motion.div
              aria-hidden="true"
              className="pointer-events-none absolute w-[520px] h-[520px] rounded-full border border-white/25"
              initial={{ scale: 0.35, opacity: 0.9 }}
              animate={{ scale: 1.55, opacity: 0 }}
              transition={{ duration: 1.35, ease: 'easeOut' }}
            />
            <motion.div
              aria-hidden="true"
              className="pointer-events-none absolute w-[360px] h-[360px] rounded-full border-2 border-cyan-200/35"
              animate={{ scale: [0.96, 1.06, 0.96], opacity: [0.35, 0.65, 0.35] }}
              transition={{ duration: 3.2, repeat: Infinity, ease: 'easeInOut' }}
            />

            <AnimatePresence mode="wait">
              {pactoStage === 'sealed' ? (
                <motion.div
                  key="pacto-sealed-phase"
                  initial={{ opacity: 0, scale: 0.72 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 1.08, y: -12 }}
                  transition={{ duration: 0.38, ease: [0.16, 1, 0.3, 1] }}
                  className="relative z-10 flex flex-col items-center gap-4 max-w-sm"
                >
                  <div className="w-24 h-24 rounded-full bg-white/18 backdrop-blur-md border-2 border-white/80 shadow-[0_0_50px_rgba(255,255,255,0.55)] flex items-center justify-center">
                    <Handshake className="w-12 h-12 text-white" />
                  </div>

                  <p className="font-mono text-xs font-extrabold uppercase tracking-[0.28em] text-cyan-100">
                    {copy.pactoSealedEyebrow}
                  </p>
                  <h2 className="font-display text-4xl font-extrabold tracking-tight text-white">
                    {copy.pactoSealedTitle}
                  </h2>
                  <p className="font-display text-sm font-extrabold uppercase tracking-[0.2em] text-white/90">
                    GUTO &amp; {state.settings.userName.toUpperCase()}
                  </p>
                </motion.div>
              ) : (
                <motion.div
                  key="pacto-reward-phase"
                  initial={{ opacity: 0, y: 24, scale: 0.92 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
                  className="relative z-10 flex flex-col items-center gap-5 max-w-sm w-full"
                >
                  {/* Celebrating GUTO inside luminous halo */}
                  <div className="relative flex items-center justify-center">
                    <span
                      aria-hidden="true"
                      className="absolute w-32 h-32 rounded-full bg-white/25 blur-xl"
                    />
                    <div className="relative w-28 h-28 rounded-full bg-white/15 backdrop-blur-md border-2 border-white/70 shadow-[0_0_45px_rgba(165,243,252,0.6)] flex items-center justify-center">
                      <GutoAvatar stage="baby" mood="celebrating" size="sm" interactive={false} className="w-22 h-22" />
                    </div>
                  </div>

                  <div className="space-y-1">
                    <p className="font-mono text-[11px] font-extrabold uppercase tracking-[0.24em] text-cyan-100">
                      {copy.pactoRewardEyebrow}
                    </p>
                    <div className="inline-flex items-center justify-center gap-2">
                      <Zap className="w-8 h-8 text-amber-300 fill-amber-300 drop-shadow-[0_0_16px_rgba(253,224,71,0.8)]" />
                      <span className="font-mono text-6xl font-black tracking-tight tabular-nums text-white drop-shadow-[0_6px_24px_rgba(12,74,110,0.45)]">
                        +{rewardXpDisplay}
                      </span>
                      <span className="font-display text-2xl font-extrabold uppercase tracking-wider text-cyan-100 self-end pb-1.5">
                        XP
                      </span>
                    </div>
                    <h2 className="font-display text-xl font-extrabold text-white pt-1">
                      {copy.pactoRewardTitle}
                    </h2>
                  </div>

                  <p className="text-sm leading-relaxed text-cyan-50/95 max-w-xs">
                    {copy.pactoRewardBody}
                  </p>
                  {pactoChatNotice && (
                    <p className="text-xs leading-relaxed text-amber-100 bg-sky-950/45 border border-amber-200/40 rounded-2xl px-3.5 py-2 max-w-xs">
                      {pactoChatNotice}
                    </p>
                  )}

                  <motion.button
                    type="button"
                    initial={{ opacity: 0, y: 12 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: 0.55, duration: 0.3 }}
                    onClick={onConfirmPacto}
                    className="mt-2 w-full max-w-[290px] rounded-full py-4 px-6 bg-white text-[#0369a1] font-display text-xs font-extrabold uppercase tracking-[0.18em] shadow-[0_18px_40px_-10px_rgba(3,45,78,0.55)] hover:bg-cyan-50 active:scale-[0.98] transition-all inline-flex items-center justify-center gap-2 cursor-pointer"
                  >
                    {copy.pactoEnterBtn}
                    <ArrowRight className="w-4 h-4" />
                  </motion.button>
                </motion.div>
              )}
            </AnimatePresence>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
