import type { EvolutionStageId } from './guto-types';

export type GutoStudioAvatarCondition = 'normal' | 'weak' | 'dead';

export interface GutoStudioCanvasInspection {
  stage: EvolutionStageId;
  emotion: string;
  condition: string;
  loaded: boolean;
  error: string | null;
  frameCount: number;
  celebrationCount: number;
  cacheEntries: number;
  pendingFrame: boolean;
  disposed: boolean;
}

export interface GutoStudioCanvasEngine {
  setStage: (stage: EvolutionStageId) => Promise<void>;
  setCondition: (condition: GutoStudioAvatarCondition) => void;
  tap: () => boolean;
  celebrate: (rewardId?: string) => boolean;
  setActive: (active: boolean) => void;
  inspect: () => GutoStudioCanvasInspection;
  dispose: () => void;
}

export declare function mountGutoStudio(
  canvas: HTMLCanvasElement,
  initialStage?: EvolutionStageId,
): GutoStudioCanvasEngine;
