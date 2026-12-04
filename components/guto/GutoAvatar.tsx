'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { motion } from 'motion/react';
import type { EvolutionStageId } from '@/lib/guto-types';

export type AvatarMood = 'idle' | 'happy' | 'thinking' | 'speaking' | 'celebrating' | 'alert';

interface GutoAvatarProps {
  stage: EvolutionStageId;
  mood?: AvatarMood;
  xpProtected?: boolean;
  size?: 'xs' | 'sm' | 'md' | 'lg';
  interactive?: boolean;
  onInteract?: () => void;
  className?: string;
}

const SIZE_MAP: Record<NonNullable<GutoAvatarProps['size']>, string> = {
  xs: 'w-12 h-12',
  sm: 'w-16 h-16',
  md: 'w-32 h-36',
  lg: 'w-56 h-64 sm:w-64 sm:h-72',
};

export default function GutoAvatar({
  stage,
  mood = 'idle',
  xpProtected = false,
  size = 'md',
  interactive = true,
  onInteract,
  className = '',
}: GutoAvatarProps) {
  const uid = useId().replace(/:/g, '');
  const containerRef = useRef<HTMLButtonElement | null>(null);
  const [isBlinking, setIsBlinking] = useState(false);
  const [tapPulse, setTapPulse] = useState(0);
  const [isReacting, setIsReacting] = useState(false);
  const [gaze, setGaze] = useState<{ x: number; y: number }>({ x: 0, y: 0 });

  useEffect(() => {
    let blinkTimeout: ReturnType<typeof setTimeout> | null = null;
    const interval = setInterval(() => {
      setIsBlinking(true);
      blinkTimeout = setTimeout(() => setIsBlinking(false), 140);
    }, 4200);
    return () => {
      clearInterval(interval);
      if (blinkTimeout) clearTimeout(blinkTimeout);
    };
  }, []);

  const handlePointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (!interactive || !containerRef.current) return;
    const rect = containerRef.current.getBoundingClientRect();
    const nx = ((e.clientX - rect.left) / rect.width - 0.5) * 2;
    const ny = ((e.clientY - rect.top) / rect.height - 0.5) * 2;
    setGaze({
      x: Math.max(-5, Math.min(5, nx * 5)),
      y: Math.max(-3.5, Math.min(3.5, ny * 3.5)),
    });
  };

  const handlePointerLeave = () => {
    setGaze({ x: 0, y: 0 });
  };

  const handleTap = () => {
    if (!interactive) return;
    setTapPulse((prev) => prev + 1);
    setIsReacting(true);
    onInteract?.();
    setTimeout(() => setIsReacting(false), 950);
  };

  const effectiveMood: AvatarMood = isReacting ? 'happy' : mood;
  const isStageAtLeast = (target: EvolutionStageId) => {
    const order: Record<EvolutionStageId, number> = {
      baby: 1,
      teen: 2,
      adult: 3,
      supreme: 4,
    };
    return order[stage] >= order[target];
  };

  const primaryGlow =
    effectiveMood === 'alert'
      ? '#F59E0B'
      : xpProtected
        ? '#38BDF8'
        : effectiveMood === 'celebrating'
          ? '#38BDF8'
          : '#22D3EE';

  const coreBright = effectiveMood === 'alert' ? '#FEF3C7' : '#E0FAFF';

  const wrapperClass = `relative inline-flex items-center justify-center select-none focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400 rounded-full ${
    interactive ? 'cursor-pointer group' : 'cursor-default'
  } ${SIZE_MAP[size]} ${className}`;

  const avatarVisual = (
    <>
      {/* Ambient aura behind avatar */}
      <motion.div
        aria-hidden="true"
        animate={{
          scale: effectiveMood === 'celebrating' || isReacting ? [1, 1.16, 1] : [0.96, 1.04, 0.96],
          opacity: isStageAtLeast('adult') ? [0.42, 0.68, 0.42] : [0.24, 0.42, 0.24],
        }}
        transition={{ duration: 3.4, repeat: Infinity, ease: 'easeInOut' }}
        className="pointer-events-none absolute inset-2 rounded-full blur-2xl"
        style={{
          background:
            effectiveMood === 'alert'
              ? 'radial-gradient(circle, rgba(245,158,11,0.34) 0%, rgba(34,211,238,0.12) 55%, transparent 75%)'
              : 'radial-gradient(circle, rgba(56,214,251,0.42) 0%, rgba(125,211,252,0.18) 55%, transparent 75%)',
        }}
      />

      {/* Interactive pulse wave on tap */}
      {tapPulse > 0 && (
        <motion.span
          key={tapPulse}
          aria-hidden="true"
          initial={{ scale: 0.55, opacity: 0.7 }}
          animate={{ scale: 1.32, opacity: 0 }}
          transition={{ duration: 0.72, ease: 'easeOut' }}
          className="pointer-events-none absolute inset-3 rounded-full border-2 border-cyan-300/80"
        />
      )}

      {/* Main levitating futuristic GUTO robot SVG */}
      <motion.svg
        viewBox="0 0 240 270"
        className="relative z-10 w-full h-full overflow-visible drop-shadow-[0_14px_24px_rgba(6,182,212,0.18)]"
        animate={{
          y: effectiveMood === 'celebrating' || isReacting ? [0, -11, -3, -8, 0] : [0, -7, 0],
          rotate: isReacting ? [0, -4, 4, 0] : 0,
        }}
        transition={{
          y: {
            duration: isReacting ? 0.85 : 3.2,
            repeat: isReacting ? 0 : Infinity,
            ease: 'easeInOut',
          },
          rotate: { duration: 0.7, ease: 'easeInOut' },
        }}
      >
        <defs>
          <radialGradient id={`${uid}-shell`} cx="35%" cy="22%" r="72%">
            <stop offset="0%" stopColor="#FFFFFF" />
            <stop offset="56%" stopColor="#F1F7FC" />
            <stop offset="86%" stopColor="#D7E6F2" />
            <stop offset="100%" stopColor="#BACFE0" />
          </radialGradient>

          <linearGradient id={`${uid}-body`} x1="15%" y1="0%" x2="85%" y2="100%">
            <stop offset="0%" stopColor="#FFFFFF" />
            <stop offset="48%" stopColor="#EDF5FB" />
            <stop offset="88%" stopColor="#CFE0EE" />
            <stop offset="100%" stopColor="#B2C9DC" />
          </linearGradient>

          <linearGradient id={`${uid}-visor`} x1="50%" y1="0%" x2="50%" y2="100%">
            <stop offset="0%" stopColor="#0A1628" />
            <stop offset="65%" stopColor="#050B14" />
            <stop offset="100%" stopColor="#0E2036" />
          </linearGradient>

          <radialGradient id={`${uid}-core`} cx="45%" cy="40%" r="60%">
            <stop offset="0%" stopColor={coreBright} />
            <stop offset="45%" stopColor="#67E8F9" />
            <stop offset="85%" stopColor={primaryGlow} />
            <stop offset="100%" stopColor="#0284C7" />
          </radialGradient>

          <linearGradient id={`${uid}-cyan-ring`} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#A5F3FC" />
            <stop offset="50%" stopColor={primaryGlow} />
            <stop offset="100%" stopColor="#0284C7" />
          </linearGradient>

          <radialGradient id={`${uid}-ground`} cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="rgba(34, 211, 238, 0.55)" />
            <stop offset="55%" stopColor="rgba(56, 189, 248, 0.2)" />
            <stop offset="100%" stopColor="rgba(56, 189, 248, 0)" />
          </radialGradient>

          <filter id={`${uid}-eye-glow`} x="-60%" y="-60%" width="220%" height="220%">
            <feGaussianBlur stdDeviation="3.2" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>

        {/* Protective XP Life Reserve Shield Dome when XP Protection is active */}
        {xpProtected && (
          <motion.circle
            cx="120"
            cy="138"
            r="108"
            fill="rgba(186, 230, 253, 0.14)"
            stroke="#38BDF8"
            strokeWidth="2.2"
            strokeDasharray="10 6"
            animate={{ opacity: [0.55, 0.9, 0.55] }}
            transition={{ duration: 2.8, repeat: Infinity, ease: 'easeInOut' }}
          />
        )}

        {/* Anti-gravity hover glow pad */}
        <motion.ellipse
          cx="120"
          cy="248"
          rx="54"
          ry="11"
          fill={`url(#${uid}-ground)`}
          animate={{ scaleX: [0.92, 1.08, 0.92], opacity: [0.65, 0.95, 0.65] }}
          transition={{ duration: 3.2, repeat: Infinity, ease: 'easeInOut' }}
          style={{ transformOrigin: '120px 248px' }}
        />

        {/* STAGE 4 (SUPREME): Dual holographic orbital rings + crown arc */}
        {isStageAtLeast('supreme') && (
          <g>
            <motion.ellipse
              cx="120"
              cy="168"
              rx="88"
              ry="24"
              fill="none"
              stroke={`url(#${uid}-cyan-ring)`}
              strokeWidth="2.4"
              strokeDasharray="18 8 6 8"
              opacity="0.72"
              animate={{ rotate: [0, 360] }}
              transition={{ duration: 16, repeat: Infinity, ease: 'linear' }}
              style={{ transformOrigin: '120px 168px' }}
            />
            <motion.path
              d="M 86 30 Q 120 8 154 30"
              fill="none"
              stroke={`url(#${uid}-cyan-ring)`}
              strokeWidth="3.5"
              strokeLinecap="round"
              filter={`url(#${uid}-eye-glow)`}
              animate={{ opacity: [0.65, 1, 0.65], y: [0, -2, 0] }}
              transition={{ duration: 2.2, repeat: Infinity, ease: 'easeInOut' }}
            />
            <circle cx="120" cy="18" r="4" fill="#A5F3FC" filter={`url(#${uid}-eye-glow)`} />
          </g>
        )}

        {/* STAGE 3+ (ADULT): Back aero-shoulder stabilizer wings + telemetry ring */}
        {isStageAtLeast('adult') && (
          <g>
            <motion.ellipse
              cx="120"
              cy="170"
              rx="74"
              ry="19"
              fill="none"
              stroke="#38D6FB"
              strokeWidth="1.8"
              opacity="0.52"
              transform="rotate(-14 120 170)"
            />
            <path
              d="M 76 138 C 52 126 38 106 42 88 C 56 98 68 112 82 128 Z"
              fill={`url(#${uid}-shell)`}
              stroke="#93E8FD"
              strokeWidth="1.5"
            />
            <path
              d="M 164 138 C 188 126 202 106 198 88 C 184 98 172 112 158 128 Z"
              fill={`url(#${uid}-shell)`}
              stroke="#93E8FD"
              strokeWidth="1.5"
            />
          </g>
        )}

        {/* FLOATING LEFT ARM */}
        <motion.g
          animate={
            isReacting || effectiveMood === 'celebrating'
              ? { rotate: [0, -26, 8, -22, 0], y: [0, -6, 0] }
              : { y: [0, 4, 0], rotate: [0, -3, 0] }
          }
          transition={{
            duration: isReacting ? 0.8 : 3.4,
            repeat: isReacting ? 0 : Infinity,
            ease: 'easeInOut',
          }}
          style={{ transformOrigin: '64px 168px' }}
        >
          <path
            d="M 60 144 C 46 146 36 168 38 190 C 40 205 50 212 58 206 C 68 198 73 172 69 152 C 67 146 64 144 60 144 Z"
            fill={`url(#${uid}-shell)`}
            stroke="#CBE6F7"
            strokeWidth="1.4"
          />
          <path
            d="M 48 158 C 43 170 43 186 47 198"
            fill="none"
            stroke={isStageAtLeast('teen') ? '#22D3EE' : '#67E8F9'}
            strokeWidth={isStageAtLeast('teen') ? '3.4' : '2.4'}
            strokeLinecap="round"
            filter={`url(#${uid}-eye-glow)`}
          />
        </motion.g>

        {/* FLOATING RIGHT ARM */}
        <motion.g
          animate={
            isReacting || effectiveMood === 'celebrating'
              ? { rotate: [0, 28, -8, 24, 0], y: [0, -8, 0] }
              : { y: [0, 4, 0], rotate: [0, 3, 0] }
          }
          transition={{
            duration: isReacting ? 0.8 : 3.4,
            repeat: isReacting ? 0 : Infinity,
            ease: 'easeInOut',
            delay: 0.15,
          }}
          style={{ transformOrigin: '176px 168px' }}
        >
          <path
            d="M 180 144 C 194 146 204 168 202 190 C 200 205 190 212 182 206 C 172 198 167 172 171 152 C 173 146 176 144 180 144 Z"
            fill={`url(#${uid}-shell)`}
            stroke="#CBE6F7"
            strokeWidth="1.4"
          />
          <path
            d="M 192 158 C 197 170 197 186 193 198"
            fill="none"
            stroke={isStageAtLeast('teen') ? '#22D3EE' : '#67E8F9'}
            strokeWidth={isStageAtLeast('teen') ? '3.4' : '2.4'}
            strokeLinecap="round"
            filter={`url(#${uid}-eye-glow)`}
          />
        </motion.g>

        {/* SCULPTED PORCELAIN TORSO */}
        <g>
          <ellipse cx="120" cy="136" rx="28" ry="8" fill="#BAE6FD" opacity="0.85" />
          <ellipse
            cx="120"
            cy="137"
            rx="23"
            ry="6"
            fill="none"
            stroke="#22D3EE"
            strokeWidth="2.8"
            filter={`url(#${uid}-eye-glow)`}
          />
          <path
            d="M 84 144 C 84 134 156 134 156 144 C 160 176 144 218 128 231 C 123 235 117 235 112 231 C 96 218 80 176 84 144 Z"
            fill={`url(#${uid}-body)`}
            stroke="#D1E7F6"
            strokeWidth="1.5"
          />
          <path
            d="M 87 156 Q 103 164 109 175 M 153 156 Q 137 164 131 175 M 106 184 Q 112 206 117 229 M 134 184 Q 128 206 123 229"
            fill="none"
            stroke="#38D6FB"
            strokeWidth="1.8"
            strokeLinecap="round"
            opacity="0.78"
          />
          <path
            d="M 96 146 Q 108 140 122 142"
            fill="none"
            stroke="#FFFFFF"
            strokeWidth="3"
            strokeLinecap="round"
            opacity="0.85"
          />

          {/* CHEST REACTOR CORE */}
          <g>
            {isStageAtLeast('teen') && (
              <motion.circle
                cx="120"
                cy="176"
                r="20"
                fill="none"
                stroke="#22D3EE"
                strokeWidth="2"
                strokeDasharray={isStageAtLeast('supreme') ? '6 4' : '12 6'}
                opacity="0.72"
                animate={{ rotate: [0, -360] }}
                transition={{ duration: 10, repeat: Infinity, ease: 'linear' }}
                style={{ transformOrigin: '120px 176px' }}
              />
            )}
            <circle cx="120" cy="176" r="15.5" fill="#E0F7FE" stroke="#67E8F9" strokeWidth="2.2" />
            <motion.circle
              cx="120"
              cy="176"
              r="11"
              fill={`url(#${uid}-core)`}
              filter={`url(#${uid}-eye-glow)`}
              animate={{
                scale:
                  effectiveMood === 'thinking' || effectiveMood === 'speaking'
                    ? [0.9, 1.12, 0.9]
                    : [0.96, 1.05, 0.96],
              }}
              transition={{
                duration: effectiveMood === 'thinking' ? 0.9 : 2.4,
                repeat: Infinity,
                ease: 'easeInOut',
              }}
              style={{ transformOrigin: '120px 176px' }}
            />
            {isStageAtLeast('supreme') && (
              <path d="M 120 166 L 126 176 L 120 186 L 114 176 Z" fill="#FFFFFF" opacity="0.92" />
            )}
          </g>
        </g>

        {/* GLOSSY PORCELAIN HELMET HEAD */}
        <g>
          <rect
            x="66"
            y="42"
            width="108"
            height="92"
            rx="46"
            fill={`url(#${uid}-shell)`}
            stroke="#D6EAF7"
            strokeWidth="1.6"
          />
          <path
            d="M 92 52 Q 120 44 148 52"
            fill="none"
            stroke="#FFFFFF"
            strokeWidth="5"
            strokeLinecap="round"
            opacity="0.92"
          />

          {isStageAtLeast('teen') && (
            <path
              d="M 86 64 Q 120 55 154 64"
              fill="none"
              stroke={`url(#${uid}-cyan-ring)`}
              strokeWidth="2.6"
              strokeLinecap="round"
              filter={`url(#${uid}-eye-glow)`}
              opacity="0.85"
            />
          )}

          {isStageAtLeast('adult') && (
            <path
              d="M 120 46 L 125 53 L 120 60 L 115 53 Z"
              fill="#67E8F9"
              stroke="#FFFFFF"
              strokeWidth="1"
              filter={`url(#${uid}-eye-glow)`}
            />
          )}

          <rect
            x="77"
            y="68"
            width="86"
            height="54"
            rx="27"
            fill={`url(#${uid}-visor)`}
            stroke="#B6D7EC"
            strokeWidth="2.4"
          />
          <path
            d="M 93 74 Q 120 69 147 74"
            fill="none"
            stroke="rgba(255,255,255,0.22)"
            strokeWidth="2.4"
            strokeLinecap="round"
          />

          <g transform={`translate(${gaze.x}, ${gaze.y})`}>
            {effectiveMood === 'happy' || effectiveMood === 'celebrating' ? (
              <>
                <path
                  d="M 93 98 Q 103 84 113 98"
                  fill="none"
                  stroke="#67E8F9"
                  strokeWidth="5.5"
                  strokeLinecap="round"
                  filter={`url(#${uid}-eye-glow)`}
                />
                <path
                  d="M 127 98 Q 137 84 147 98"
                  fill="none"
                  stroke="#67E8F9"
                  strokeWidth="5.5"
                  strokeLinecap="round"
                  filter={`url(#${uid}-eye-glow)`}
                />
              </>
            ) : isBlinking ? (
              <>
                <line
                  x1="95"
                  y1="96"
                  x2="111"
                  y2="96"
                  stroke="#67E8F9"
                  strokeWidth="4"
                  strokeLinecap="round"
                  filter={`url(#${uid}-eye-glow)`}
                />
                <line
                  x1="129"
                  y1="96"
                  x2="145"
                  y2="96"
                  stroke="#67E8F9"
                  strokeWidth="4"
                  strokeLinecap="round"
                  filter={`url(#${uid}-eye-glow)`}
                />
              </>
            ) : (
              <>
                <motion.rect
                  x="96"
                  y="84"
                  width="14"
                  height="22"
                  rx="7"
                  fill={effectiveMood === 'alert' ? '#FCD34D' : '#67E8F9'}
                  filter={`url(#${uid}-eye-glow)`}
                  animate={
                    effectiveMood === 'thinking'
                      ? { scaleY: [1, 0.55, 1] }
                      : effectiveMood === 'speaking'
                        ? { scaleY: [1, 1.12, 0.88, 1] }
                        : { opacity: [0.92, 1, 0.92] }
                  }
                  transition={{ duration: effectiveMood === 'thinking' ? 0.75 : 2.2, repeat: Infinity }}
                  style={{ transformOrigin: '103px 95px' }}
                />
                <circle cx="101" cy="90" r="2.6" fill="#FFFFFF" opacity="0.95" />

                <motion.rect
                  x="130"
                  y="84"
                  width="14"
                  height="22"
                  rx="7"
                  fill={effectiveMood === 'alert' ? '#FCD34D' : '#67E8F9'}
                  filter={`url(#${uid}-eye-glow)`}
                  animate={
                    effectiveMood === 'thinking'
                      ? { scaleY: [0.55, 1, 0.55] }
                      : effectiveMood === 'speaking'
                        ? { scaleY: [0.9, 1.12, 1, 0.9] }
                        : { opacity: [0.92, 1, 0.92] }
                  }
                  transition={{ duration: effectiveMood === 'thinking' ? 0.75 : 2.2, repeat: Infinity }}
                  style={{ transformOrigin: '137px 95px' }}
                />
                <circle cx="135" cy="90" r="2.6" fill="#FFFFFF" opacity="0.95" />
              </>
            )}

            {effectiveMood === 'speaking' && (
              <motion.rect
                x="112"
                y="111"
                width="16"
                height="3.5"
                rx="1.75"
                fill="#67E8F9"
                animate={{ scaleX: [0.5, 1.3, 0.7, 1.1, 0.5] }}
                transition={{ duration: 0.65, repeat: Infinity }}
                style={{ transformOrigin: '120px 112.75px' }}
              />
            )}
          </g>
        </g>
      </motion.svg>
    </>
  );

  if (!interactive) {
    return (
      <span
        aria-hidden="true"
        className={wrapperClass}
      >
        {avatarVisual}
      </span>
    );
  }

  return (
    <button
      ref={containerRef}
      type="button"
      onClick={handleTap}
      onPointerMove={handlePointerMove}
      onPointerLeave={handlePointerLeave}
      aria-label={`Avatar interativo do GUTO no estágio ${stage.toUpperCase()}`}
      className={wrapperClass}
    >
      {avatarVisual}
    </button>
  );
}
