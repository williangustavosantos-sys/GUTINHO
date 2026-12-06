import { calculateEvolutionStage } from './guto-engine';
import type { EvolutionStageId, GutoState } from './guto-types';

/**
 * Beta 1 Avatar Presentation Projection (Read-Only):
 * - Reflects ONLY official server-owned Duo state (`xpTotal`, `xpProtection`, `relationshipLifecycle`).
 * - NEVER generates, mutates, or awards XP in the renderer.
 * - NEVER activates irreversible death (`condition` is strictly `'normal' | 'weak'`).
 */
export type Beta1AvatarCondition = 'normal' | 'weak';

export interface AvatarPresentationProjection {
  stage: EvolutionStageId;
  condition: Beta1AvatarCondition;
  opacity: number;
  irreversibleDeathEnabled: false;
  rendererGeneratesXp: false;
}

export const APPROVED_AVATAR_STAGES: readonly EvolutionStageId[] = [
  'baby',
  'teen',
  'adult',
  'supreme',
] as const;

export function projectGutoAvatarPresentation(params: {
  stage?: EvolutionStageId;
  xpTotal?: number;
  weakened?: boolean;
  xpProtected?: boolean;
  relationshipState?: GutoState['relationshipLifecycle'] extends infer R
    ? R extends { state: infer S }
      ? S
      : never
    : never;
}): AvatarPresentationProjection {
  const resolvedStage: EvolutionStageId =
    params.stage && APPROVED_AVATAR_STAGES.includes(params.stage)
      ? params.stage
      : calculateEvolutionStage(params.xpTotal ?? 0).id;

  const isDormant =
    params.relationshipState === 'DORMANT_PENDING_VALIDATION' ||
    params.relationshipState === 'DECAYING';
  const isLowXpUnprotected =
    typeof params.xpTotal === 'number' && params.xpTotal < 80 && !params.xpProtected;
  const isWeak = Boolean(params.weakened || isDormant || isLowXpUnprotected);

  // Beta 1 contract: irreversible death is NOT active — weakened/0 XP renders as 'weak', never 'dead'.
  return {
    stage: resolvedStage,
    condition: isWeak ? 'weak' : 'normal',
    opacity: isWeak ? 0.88 : 1,
    irreversibleDeathEnabled: false,
    rendererGeneratesXp: false,
  };
}
