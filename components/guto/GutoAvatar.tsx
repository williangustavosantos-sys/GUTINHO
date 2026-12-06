'use client';

import { useEffect, useRef, useState } from 'react';
import { projectGutoAvatarPresentation } from '@/lib/guto-avatar-presentation';
import { mountGutoStudio, type GutoStudioCanvasEngine } from '@/lib/guto-studio-canvas';
import type { EvolutionStageId } from '@/lib/guto-types';

export type AvatarMood = 'idle' | 'happy' | 'thinking' | 'speaking' | 'celebrating' | 'alert';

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

/**
 * Renderizador oficial GUTO — Guto Studio Canvas 2D Modular (4 artes aprovadas: Baby, Teen, Adult, Supreme).
 * - Reflete exclusivamente o estado oficial vindo do servidor (nunca gera XP no renderizador).
 * - Morte irreversível NÃO ativada no Beta 1 (condição estritamente 'normal' | 'weak').
 */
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
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const engineRef = useRef<GutoStudioCanvasEngine | null>(null);
  const lastCelebrationRef = useRef<number>(0);
  const [ready, setReady] = useState(false);
  const [available, setAvailable] = useState(true);

  const projection = projectGutoAvatarPresentation({
    stage,
    xpTotal,
    weakened,
    xpProtected,
  });

  const initialStageRef = useRef<EvolutionStageId>(projection.stage);
  const initialConditionRef = useRef(projection.condition);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let disposed = false;

    try {
      const engine = mountGutoStudio(canvas, initialStageRef.current);
      engineRef.current = engine;
      engine.setCondition(initialConditionRef.current);
      engine.setActive(true);

      const syncReady = () => {
        if (disposed) return;
        const inspected = engine.inspect();
        setReady(canvas.dataset.avatarReady === 'true' || inspected.loaded);
        setAvailable(inspected.error === null);
      };
      queueMicrotask(syncReady);

      const observer = new MutationObserver(syncReady);
      observer.observe(canvas, {
        attributes: true,
        attributeFilter: ['data-avatar-ready', 'data-avatar-emotion'],
      });

      return () => {
        disposed = true;
        observer.disconnect();
        engine.dispose();
        if (engineRef.current === engine) {
          engineRef.current = null;
        }
      };
    } catch {
      queueMicrotask(() => {
        if (!disposed) setAvailable(false);
      });
      return undefined;
    }
  }, []);

  useEffect(() => {
    const engine = engineRef.current;
    if (!engine) return;
    if (engine.inspect().stage !== projection.stage) {
      void engine.setStage(projection.stage);
    }
    engine.setCondition(projection.condition);
  }, [projection.stage, projection.condition]);

  useEffect(() => {
    const engine = engineRef.current;
    if (!engine || !ready) return;
    if (mood === 'celebrating' && projection.condition === 'normal') {
      const now = Date.now();
      if (now - lastCelebrationRef.current > 1500) {
        lastCelebrationRef.current = now;
        engine.celebrate(`mood-${now}`);
      }
    }
  }, [mood, ready, projection.condition]);

  const handleClick = () => {
    if (!interactive) return;
    engineRef.current?.tap();
    onInteract?.();
  };

  return (
    <button
      type="button"
      onClick={handleClick}
      disabled={!interactive}
      aria-label={`Avatar GUTO (${projection.stage})`}
      data-testid="guto-avatar-canvas"
      data-engine="guto-studio-canvas-2d"
      data-avatar-stage={projection.stage}
      data-avatar-condition={projection.condition}
      data-irreversible-death="false"
      data-manifest-loaded={ready ? 'true' : 'false'}
      style={{ opacity: projection.opacity }}
      className={`relative inline-flex items-center justify-center select-none bg-transparent border-0 p-0 focus:outline-none ${SIZE_MAP[size]} ${
        interactive ? 'cursor-pointer' : 'cursor-default'
      } ${className}`}
    >
      <canvas
        ref={canvasRef}
        className="block h-full w-full pointer-events-none"
        style={{ touchAction: 'pan-y' }}
      />
      {!available && (
        <span
          role="status"
          className="absolute inset-0 flex items-center justify-center text-center text-[10px] font-semibold text-slate-600 dark:text-slate-300"
        >
          Avatar GUTO ({projection.stage})
        </span>
      )}
    </button>
  );
}
