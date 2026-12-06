'use client';

import { useEffect, useRef, useState } from 'react';
import type { EvolutionStageId } from '@/lib/guto-types';

export type AvatarMood = 'idle' | 'happy' | 'thinking' | 'speaking' | 'celebrating' | 'alert';

interface MascotManifest {
  version?: string;
  stages?: Partial<Record<EvolutionStageId, string>>;
}

let cachedMascotManifest: MascotManifest | null | undefined = undefined;
let mascotManifestPromise: Promise<MascotManifest | null> | null = null;

function loadMascotManifestOnce(): Promise<MascotManifest | null> {
  if (cachedMascotManifest !== undefined) {
    return Promise.resolve(cachedMascotManifest);
  }
  if (!mascotManifestPromise) {
    mascotManifestPromise = fetch('/assets/avatar/mascot-manifest.json', { cache: 'no-store' })
      .then((res) => (res.ok ? (res.json() as Promise<MascotManifest>) : null))
      .catch(() => null)
      .then((data) => {
        cachedMascotManifest = data;
        return data;
      });
  }
  return mascotManifestPromise;
}

interface GutoAvatarProps {
  stage: EvolutionStageId;
  mood?: AvatarMood;
  xpTotal?: number;
  weakened?: boolean;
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

const STAGE_ORDER: Record<EvolutionStageId, number> = {
  baby: 1,
  teen: 2,
  adult: 3,
  supreme: 4,
};

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

export default function GutoAvatar({
  stage,
  mood = 'idle',
  xpTotal,
  weakened = false,
  xpProtected = false,
  size = 'md',
  interactive = true,
  onInteract,
  className = '',
}: GutoAvatarProps) {
  const containerRef = useRef<HTMLButtonElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const gazeRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const reactUntilRef = useRef<number>(0);
  const tapWaveStartRef = useRef<number>(0);
  const stageArtworkRef = useRef<HTMLImageElement | null>(null);
  const [manifestReady, setManifestReady] = useState(false);

  const isWeakened = Boolean(
    weakened || (typeof xpTotal === 'number' && xpTotal < 80 && !xpProtected),
  );

  // Non-blocking manifest check so dropping mascot-animator.zip + 4 stage artworks into /public/assets/avatar/ activates seamlessly
  useEffect(() => {
    let active = true;
    loadMascotManifestOnce().then((manifest) => {
      if (!active || !manifest?.stages?.[stage]) {
        stageArtworkRef.current = null;
        return;
      }
      const img = new Image();
      img.onload = () => {
        if (active) {
          stageArtworkRef.current = img;
          setManifestReady(true);
        }
      };
      img.onerror = () => {
        if (active) stageArtworkRef.current = null;
      };
      img.src = manifest.stages[stage]!;
    });
    return () => {
      active = false;
    };
  }, [stage]);

  // Store dynamic props in a ref so the Canvas 2D rAF loop never tears down on prop changes
  const stateRef = useRef({
    stage,
    mood,
    isWeakened,
    xpProtected,
  });
  useEffect(() => {
    stateRef.current = { stage, mood, isWeakened, xpProtected };
  }, [stage, mood, isWeakened, xpProtected]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    const startMs = performance.now();

    const renderFrame = (nowMs: number) => {
      const { stage: curStage, mood: curMood, isWeakened: curWeak, xpProtected: curProt } =
        stateRef.current;
      const rank = STAGE_ORDER[curStage];
      const elapsed = (nowMs - startMs) / 1000;
      const isReacting = nowMs < reactUntilRef.current;
      const effectiveMood: AvatarMood = isReacting ? 'happy' : curMood;

      // Sync high-DPI backing buffer
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const cssW = Math.max(48, Math.round(rect.width || 160));
      const cssH = Math.max(48, Math.round(rect.height || 180));
      const targetW = Math.round(cssW * dpr);
      const targetH = Math.round(cssH * dpr);
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }

      ctx.save();
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, cssW, cssH);

      // Virtual coordinate space: 240 x 270
      const scale = Math.min(cssW / 240, cssH / 270);
      const offsetX = (cssW - 240 * scale) / 2;
      const offsetY = (cssH - 270 * scale) / 2;
      ctx.translate(offsetX, offsetY);
      ctx.scale(scale, scale);

      // Palette adapts smoothly for alert / server-owned weakening / XP protection
      const primaryGlow =
        effectiveMood === 'alert' || curWeak
          ? '#F59E0B'
          : curProt
            ? '#38BDF8'
            : effectiveMood === 'celebrating'
              ? '#38D6FB'
              : '#22D3EE';
      const eyeColor =
        effectiveMood === 'alert'
          ? '#FCD34D'
          : curWeak
            ? '#7DD3FC'
            : '#67E8F9';
      const glowAlpha = curWeak ? 0.55 : 0.95;

      // Levitation physics (slower & lower when weakened; lively bounce on tap/celebrate)
      const hoverSpeed = curWeak ? 1.15 : effectiveMood === 'celebrating' ? 3.4 : 2.0;
      const hoverAmp = curWeak ? 3.2 : effectiveMood === 'celebrating' ? 8.5 : 5.5;
      let floatY = Math.sin(elapsed * hoverSpeed) * hoverAmp + (curWeak ? 6 : 0);
      let headTilt = Math.sin(elapsed * 1.2) * (curWeak ? 0.015 : 0.03);
      if (isReacting) {
        const reactProgress = Math.max(0, (reactUntilRef.current - nowMs) / 900);
        floatY -= Math.sin(reactProgress * Math.PI * 2) * 7;
        headTilt += Math.sin(reactProgress * Math.PI * 3) * 0.08;
      } else if (effectiveMood === 'speaking') {
        headTilt += Math.sin(elapsed * 5.2) * 0.045;
      } else if (effectiveMood === 'thinking') {
        headTilt = -0.07 + Math.sin(elapsed * 2.1) * 0.02;
      }

      // 1. Ambient luminous aura behind avatar
      const auraGrad = ctx.createRadialGradient(120, 140, 14, 120, 140, 108);
      if (effectiveMood === 'alert' || curWeak) {
        auraGrad.addColorStop(0, `rgba(245, 158, 11, ${curWeak ? 0.2 : 0.34})`);
        auraGrad.addColorStop(0.6, 'rgba(34, 211, 238, 0.08)');
      } else {
        auraGrad.addColorStop(0, rank >= 3 ? 'rgba(56, 214, 251, 0.36)' : 'rgba(56, 214, 251, 0.24)');
        auraGrad.addColorStop(0.6, 'rgba(125, 211, 252, 0.1)');
      }
      auraGrad.addColorStop(1, 'rgba(56, 214, 251, 0)');
      ctx.fillStyle = auraGrad;
      ctx.beginPath();
      ctx.arc(120, 140, 108, 0, Math.PI * 2);
      ctx.fill();

      // 2. Tap ripple pulse (0 XP — purely tactile companion response)
      if (tapWaveStartRef.current > 0) {
        const waveAge = (nowMs - tapWaveStartRef.current) / 720;
        if (waveAge < 1) {
          ctx.save();
          ctx.strokeStyle = `rgba(103, 232, 249, ${(1 - waveAge) * 0.75})`;
          ctx.lineWidth = 2.6;
          ctx.beginPath();
          ctx.arc(120, 140, 56 + waveAge * 58, 0, Math.PI * 2);
          ctx.stroke();
          ctx.restore();
        }
      }

      // 3. Protective XP shield dome
      if (curProt) {
        ctx.save();
        ctx.strokeStyle = `rgba(56, 189, 248, ${0.55 + Math.sin(elapsed * 2.4) * 0.25})`;
        ctx.fillStyle = 'rgba(186, 230, 253, 0.12)';
        ctx.lineWidth = 2.2;
        ctx.setLineDash([10, 6]);
        ctx.beginPath();
        ctx.arc(120, 138, 106, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }

      // 4. Anti-gravity hover pad shadow
      const padScale = 1 - floatY * 0.012;
      const groundGrad = ctx.createRadialGradient(120, 248, 4, 120, 248, 56 * padScale);
      groundGrad.addColorStop(0, curWeak ? 'rgba(245, 158, 11, 0.35)' : 'rgba(34, 211, 238, 0.52)');
      groundGrad.addColorStop(0.6, 'rgba(56, 189, 248, 0.16)');
      groundGrad.addColorStop(1, 'rgba(56, 189, 248, 0)');
      ctx.save();
      ctx.fillStyle = groundGrad;
      ctx.beginPath();
      ctx.ellipse(120, 248, Math.max(24, 54 * padScale), 10, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      // If official stage artwork from mascot-animator.zip is present, draw it inside the levitating rig
      if (stageArtworkRef.current && stageArtworkRef.current.complete) {
        ctx.save();
        ctx.translate(120, 140 + floatY);
        ctx.rotate(headTilt * 0.5);
        ctx.globalAlpha = curWeak ? 0.8 : 1;
        ctx.drawImage(stageArtworkRef.current, -104, -118, 208, 236);
        ctx.restore();
        ctx.restore();
        rafId = requestAnimationFrame(renderFrame);
        return;
      }

      // Begin modular floating GUTO rig
      ctx.save();
      ctx.translate(0, floatY);

      // Helper gradients
      const shellGrad = ctx.createRadialGradient(98, 72, 12, 120, 130, 118);
      shellGrad.addColorStop(0, '#FFFFFF');
      shellGrad.addColorStop(0.55, '#F0F7FC');
      shellGrad.addColorStop(0.86, '#D5E5F2');
      shellGrad.addColorStop(1, '#B8CEE0');

      const bodyGrad = ctx.createLinearGradient(84, 136, 158, 232);
      bodyGrad.addColorStop(0, '#FFFFFF');
      bodyGrad.addColorStop(0.48, '#EDF5FB');
      bodyGrad.addColorStop(0.88, '#CEE0EE');
      bodyGrad.addColorStop(1, '#B2C9DC');

      // 5. STAGE 4 (SUPREME): Holographic orbital ring + crown arc
      if (rank >= 4) {
        ctx.save();
        ctx.translate(120, 168);
        ctx.rotate(Math.sin(elapsed * 0.8) * 0.12);
        ctx.strokeStyle = primaryGlow;
        ctx.globalAlpha = 0.7 * glowAlpha;
        ctx.lineWidth = 2.4;
        ctx.setLineDash([18, 8, 6, 8]);
        ctx.lineDashOffset = -elapsed * 22;
        ctx.beginPath();
        ctx.ellipse(0, 0, 88, 23, 0, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();

        ctx.save();
        ctx.strokeStyle = primaryGlow;
        ctx.lineWidth = 3.4;
        ctx.lineCap = 'round';
        ctx.shadowColor = primaryGlow;
        ctx.shadowBlur = 10;
        ctx.beginPath();
        ctx.moveTo(86, 30);
        ctx.quadraticCurveTo(120, 8, 154, 30);
        ctx.stroke();
        ctx.fillStyle = '#A5F3FC';
        ctx.beginPath();
        ctx.arc(120, 18, 4, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      // 6. STAGE 3+ (ADULT): Aero-shoulder stabilizer wings + telemetry ring
      if (rank >= 3) {
        ctx.save();
        ctx.translate(120, 170);
        ctx.rotate(-0.24);
        ctx.strokeStyle = primaryGlow;
        ctx.globalAlpha = 0.45 * glowAlpha;
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.ellipse(0, 0, 74, 18, 0, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();

        // Left & right aero fins
        for (const dir of [-1, 1]) {
          ctx.save();
          ctx.fillStyle = shellGrad;
          ctx.strokeStyle = '#93E8FD';
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.moveTo(120 + dir * 44, 138);
          ctx.bezierCurveTo(
            120 + dir * 68,
            126,
            120 + dir * 82,
            106,
            120 + dir * 78,
            88,
          );
          ctx.bezierCurveTo(
            120 + dir * 64,
            98,
            120 + dir * 52,
            112,
            120 + dir * 38,
            128,
          );
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
          ctx.restore();
        }
      }

      // 7. INDEPENDENT MODULAR FLOATING ARMS (Left & Right)
      const armWave =
        isReacting || effectiveMood === 'celebrating'
          ? Math.sin(elapsed * 14) * 0.36
          : effectiveMood === 'speaking'
            ? Math.sin(elapsed * 5.6) * 0.1
            : Math.sin(elapsed * 2.1) * 0.05;
      const armLift =
        isReacting || effectiveMood === 'celebrating'
          ? -6
          : Math.sin(elapsed * 2.1 + 0.5) * 3.2;

      // Left floating arm
      ctx.save();
      ctx.translate(64, 168 + armLift);
      ctx.rotate(-armWave);
      ctx.fillStyle = shellGrad;
      ctx.strokeStyle = '#CBE6F7';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(-4, -24);
      ctx.bezierCurveTo(-18, -22, -28, 0, -26, 22);
      ctx.bezierCurveTo(-24, 37, -14, 44, -6, 38);
      ctx.bezierCurveTo(4, 30, 9, 4, 5, -16);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.strokeStyle = primaryGlow;
      ctx.lineWidth = rank >= 2 ? 3.2 : 2.2;
      ctx.lineCap = 'round';
      ctx.shadowColor = primaryGlow;
      ctx.shadowBlur = curWeak ? 3 : 8;
      ctx.beginPath();
      ctx.moveTo(-16, -10);
      ctx.bezierCurveTo(-21, 2, -21, 18, -17, 30);
      ctx.stroke();
      ctx.restore();

      // Right floating arm
      ctx.save();
      ctx.translate(176, 168 + armLift);
      ctx.rotate(armWave);
      ctx.fillStyle = shellGrad;
      ctx.strokeStyle = '#CBE6F7';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(4, -24);
      ctx.bezierCurveTo(18, -22, 28, 0, 26, 22);
      ctx.bezierCurveTo(24, 37, 14, 44, 6, 38);
      ctx.bezierCurveTo(-4, 30, -9, 4, -5, -16);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.strokeStyle = primaryGlow;
      ctx.lineWidth = rank >= 2 ? 3.2 : 2.2;
      ctx.lineCap = 'round';
      ctx.shadowColor = primaryGlow;
      ctx.shadowBlur = curWeak ? 3 : 8;
      ctx.beginPath();
      ctx.moveTo(16, -10);
      ctx.bezierCurveTo(21, 2, 21, 18, 17, 30);
      ctx.stroke();
      ctx.restore();

      // 8. SCULPTED PORCELAIN TORSO + LUMINOUS NECK RING
      ctx.save();
      ctx.fillStyle = 'rgba(186, 230, 253, 0.85)';
      ctx.beginPath();
      ctx.ellipse(120, 136, 28, 8, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = primaryGlow;
      ctx.lineWidth = 2.6;
      ctx.shadowColor = primaryGlow;
      ctx.shadowBlur = curWeak ? 3 : 9;
      ctx.beginPath();
      ctx.ellipse(120, 137, 23, 6, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.shadowBlur = 0;

      // Torso shell
      ctx.fillStyle = bodyGrad;
      ctx.strokeStyle = '#D1E7F6';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(84, 144);
      ctx.bezierCurveTo(84, 134, 156, 134, 156, 144);
      ctx.bezierCurveTo(160, 176, 144, 218, 128, 231);
      ctx.bezierCurveTo(123, 235, 117, 235, 112, 231);
      ctx.bezierCurveTo(96, 218, 80, 176, 84, 144);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Subtle panel seam energy lines
      ctx.strokeStyle = primaryGlow;
      ctx.globalAlpha = 0.65 * glowAlpha;
      ctx.lineWidth = 1.7;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(87, 156);
      ctx.quadraticCurveTo(103, 164, 109, 175);
      ctx.moveTo(153, 156);
      ctx.quadraticCurveTo(137, 164, 131, 175);
      ctx.moveTo(106, 184);
      ctx.quadraticCurveTo(112, 206, 117, 229);
      ctx.moveTo(134, 184);
      ctx.quadraticCurveTo(128, 206, 123, 229);
      ctx.stroke();
      ctx.globalAlpha = 1;

      // Specular highlight on upper torso
      ctx.strokeStyle = 'rgba(255,255,255,0.85)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(96, 146);
      ctx.quadraticCurveTo(108, 140, 122, 142);
      ctx.stroke();

      // 9. CHEST REACTOR CORE (independent energy pulse — replaces mouth for speaking cadence)
      const corePulseFreq =
        effectiveMood === 'speaking'
          ? 9.5
          : effectiveMood === 'thinking'
            ? 6.2
            : curWeak
              ? 1.2
              : 2.5;
      const corePulse = 1 + Math.sin(elapsed * corePulseFreq) * (effectiveMood === 'speaking' ? 0.14 : 0.06);

      if (rank >= 2) {
        ctx.save();
        ctx.translate(120, 176);
        ctx.rotate(-elapsed * 0.7);
        ctx.strokeStyle = primaryGlow;
        ctx.globalAlpha = 0.72 * glowAlpha;
        ctx.lineWidth = 2;
        ctx.setLineDash(rank >= 4 ? [6, 4] : [12, 6]);
        ctx.beginPath();
        ctx.arc(0, 0, 20, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      ctx.fillStyle = '#E0F7FE';
      ctx.strokeStyle = '#67E8F9';
      ctx.lineWidth = 2.1;
      ctx.beginPath();
      ctx.arc(120, 176, 15.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      const coreGrad = ctx.createRadialGradient(118, 173, 1, 120, 176, 11.5 * corePulse);
      coreGrad.addColorStop(0, effectiveMood === 'alert' || curWeak ? '#FEF3C7' : '#E0FAFF');
      coreGrad.addColorStop(0.5, eyeColor);
      coreGrad.addColorStop(1, primaryGlow);
      ctx.save();
      ctx.shadowColor = primaryGlow;
      ctx.shadowBlur = curWeak ? 4 : 12;
      ctx.fillStyle = coreGrad;
      ctx.beginPath();
      ctx.arc(120, 176, 10.8 * corePulse, 0, Math.PI * 2);
      ctx.fill();
      if (rank >= 4) {
        ctx.fillStyle = 'rgba(255,255,255,0.92)';
        ctx.beginPath();
        ctx.moveTo(120, 166);
        ctx.lineTo(126, 176);
        ctx.lineTo(120, 186);
        ctx.lineTo(114, 176);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
      ctx.restore();

      // 10. INDEPENDENT MODULAR FLOATING HELMET HEAD (pearlescent shell + black visor + luminous eyes, STRICTLY NO MOUTH)
      ctx.save();
      ctx.translate(120, 88);
      ctx.rotate(headTilt);
      ctx.translate(-120, -88);

      // Porcelain helmet shell
      ctx.fillStyle = shellGrad;
      ctx.strokeStyle = '#D6EAF7';
      ctx.lineWidth = 1.6;
      drawRoundedRect(ctx, 66, 42, 108, 92, 46);
      ctx.fill();
      ctx.stroke();

      // Top glossy specular highlight
      ctx.strokeStyle = 'rgba(255,255,255,0.92)';
      ctx.lineWidth = 4.6;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(92, 52);
      ctx.quadraticCurveTo(120, 44, 148, 52);
      ctx.stroke();

      // Stage 2+ forehead cyan trim
      if (rank >= 2) {
        ctx.save();
        ctx.strokeStyle = primaryGlow;
        ctx.lineWidth = 2.5;
        ctx.lineCap = 'round';
        ctx.shadowColor = primaryGlow;
        ctx.shadowBlur = 7;
        ctx.beginPath();
        ctx.moveTo(86, 63);
        ctx.quadraticCurveTo(120, 55, 154, 63);
        ctx.stroke();
        ctx.restore();
      }

      // Stage 3+ forehead crystal diamond
      if (rank >= 3) {
        ctx.save();
        ctx.fillStyle = eyeColor;
        ctx.strokeStyle = '#FFFFFF';
        ctx.lineWidth = 1;
        ctx.shadowColor = primaryGlow;
        ctx.shadowBlur = 8;
        ctx.beginPath();
        ctx.moveTo(120, 46);
        ctx.lineTo(125, 53);
        ctx.lineTo(120, 60);
        ctx.lineTo(115, 53);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }

      // Glossy deep-black visor
      const visorGrad = ctx.createLinearGradient(120, 68, 120, 122);
      visorGrad.addColorStop(0, '#0A1628');
      visorGrad.addColorStop(0.65, '#050B14');
      visorGrad.addColorStop(1, '#0E2036');
      ctx.fillStyle = visorGrad;
      ctx.strokeStyle = '#B6D7EC';
      ctx.lineWidth = 2.4;
      drawRoundedRect(ctx, 77, 68, 86, 54, 27);
      ctx.fill();
      ctx.stroke();

      // Visor glass reflection
      ctx.strokeStyle = 'rgba(255,255,255,0.22)';
      ctx.lineWidth = 2.3;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(93, 74);
      ctx.quadraticCurveTo(120, 69, 147, 74);
      ctx.stroke();

      // Luminous Eyes ONLY (NO MOUTH under any state — speaking expresses via eye luminosity & subtle pulse)
      const blinkCycle = elapsed % 4.3;
      const isBlinking = blinkCycle > 4.14;
      const gx = gazeRef.current.x;
      const gy = gazeRef.current.y;

      ctx.save();
      ctx.translate(gx, gy);
      ctx.shadowColor = eyeColor;
      ctx.shadowBlur = curWeak ? 4 : 11;

      if (effectiveMood === 'happy' || effectiveMood === 'celebrating') {
        ctx.strokeStyle = eyeColor;
        ctx.lineWidth = 5.2;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(93, 98);
        ctx.quadraticCurveTo(103, 84, 113, 98);
        ctx.moveTo(127, 98);
        ctx.quadraticCurveTo(137, 84, 147, 98);
        ctx.stroke();
      } else if (isBlinking) {
        ctx.strokeStyle = eyeColor;
        ctx.lineWidth = 4;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(95, 96);
        ctx.lineTo(111, 96);
        ctx.moveTo(129, 96);
        ctx.lineTo(145, 96);
        ctx.stroke();
      } else {
        const leftScaleY =
          effectiveMood === 'thinking'
            ? 0.72 + Math.sin(elapsed * 7) * 0.22
            : effectiveMood === 'speaking'
              ? 0.94 + Math.sin(elapsed * 10) * 0.14
              : curWeak
                ? 0.78
                : 1;
        const rightScaleY =
          effectiveMood === 'thinking'
            ? 0.72 + Math.cos(elapsed * 7) * 0.22
            : effectiveMood === 'speaking'
              ? 0.94 + Math.cos(elapsed * 10) * 0.14
              : curWeak
                ? 0.78
                : 1;

        const drawEye = (cx: number, cy: number, sy: number) => {
          const h = 22 * sy;
          ctx.fillStyle = eyeColor;
          drawRoundedRect(ctx, cx - 7, cy - h / 2, 14, h, 7);
          ctx.fill();
          ctx.fillStyle = 'rgba(255,255,255,0.95)';
          ctx.beginPath();
          ctx.arc(cx - 2, cy - h * 0.22, 2.4, 0, Math.PI * 2);
          ctx.fill();
        };

        drawEye(103, 95, leftScaleY);
        drawEye(137, 95, rightScaleY);
      }
      ctx.restore();

      ctx.restore(); // end head
      ctx.restore(); // end floating rig
      ctx.restore(); // end frame transform

      rafId = requestAnimationFrame(renderFrame);
    };

    rafId = requestAnimationFrame(renderFrame);
    return () => cancelAnimationFrame(rafId);
  }, []);

  const handlePointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (!interactive || !containerRef.current) return;
    const rect = containerRef.current.getBoundingClientRect();
    const nx = ((e.clientX - rect.left) / rect.width - 0.5) * 2;
    const ny = ((e.clientY - rect.top) / rect.height - 0.5) * 2;
    gazeRef.current = {
      x: Math.max(-5, Math.min(5, nx * 5)),
      y: Math.max(-3.5, Math.min(3.5, ny * 3.5)),
    };
  };

  const handlePointerLeave = () => {
    gazeRef.current = { x: 0, y: 0 };
  };

  const handleTap = () => {
    if (!interactive) return;
    const now = performance.now();
    reactUntilRef.current = now + 900;
    tapWaveStartRef.current = now;
    onInteract?.();
  };

  const wrapperClass = `relative inline-flex items-center justify-center select-none focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400 rounded-full ${
    interactive ? 'cursor-pointer group' : 'cursor-default'
  } ${SIZE_MAP[size]} ${className}`;

  const canvasNode = (
    <canvas
      ref={canvasRef}
      data-testid="guto-avatar-canvas"
      data-stage={stage}
      data-mood={mood}
      data-weakened={isWeakened ? 'true' : 'false'}
      data-manifest-loaded={manifestReady ? 'true' : 'false'}
      className="relative z-10 w-full h-full block"
    />
  );

  if (!interactive) {
    return (
      <span aria-hidden="true" className={wrapperClass}>
        {canvasNode}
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
      {canvasNode}
    </button>
  );
}
