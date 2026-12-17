/**
 * The engine's input contract.
 *
 * Deliberately the shape of a generic exercise catalogue rather than any
 * particular vendor's. Supply your own data and the engine programs against it;
 * nothing here is coupled to a specific dataset.
 */
export interface Exercise {
  id: string;
  name: string;
  /** Primary muscle. e.g. "Pectorals", "Lats", "Quads". */
  target: string;
  /** e.g. "Body Weight", "Barbell", "Dumbbell". Compound values may be comma-separated. */
  equipment: string;
  force: 'push' | 'pull' | 'static' | 'carry' | string;
  mechanic: 'compound' | 'isolation' | string;
  /** "strength" | "cardio" | "flexibility" | "balance" | "plyometric" | … */
  category: string;
  difficulty: Level;
  /**
   * Ordered form cues. An exercise with none is never programmed — see the
   * README. Keep it empty rather than inventing text.
   */
  instructions: string[];
  /** Optional recognisability signal, higher is better known. Defaults to 0. */
  popularityRank?: number;
}

export type Level = 'beginner' | 'intermediate' | 'advanced';

/**
 * Movement patterns a session is built from.
 *
 * Programming happens in patterns, not muscles and not exercise names. A slot
 * asks for "a horizontal push" and gets filled from whatever the athlete's
 * equipment allows, which is why one plan serves a full gym and a bare floor.
 */
export type Pattern =
  | 'squat'
  | 'hinge'
  | 'push_horizontal'
  | 'push_vertical'
  | 'pull_horizontal'
  | 'pull_vertical'
  | 'core'
  | 'calves'
  | 'biceps'
  | 'triceps'
  | 'cardio';

export type Goal = 'strength' | 'hypertrophy' | 'endurance';

export type SlotRole = 'primary' | 'secondary' | 'accessory';

export interface Slot {
  pattern: Pattern;
  role: SlotRole;
}

export interface Plan {
  goal: Goal;
  daysPerWeek: 2 | 3 | 4 | 5 | 6;
  level: Level;
  /**
   * Equipment the athlete can use. `null` means no restriction.
   * Matching is exact against the catalogue's own equipment strings, and a
   * comma-separated compound value must have every part allowed.
   */
  allowedEquipment: string[] | null;
  /**
   * Stable per-athlete seed. Two athletes with identical settings get different
   * exercises; the same athlete regenerating gets the same session.
   */
  seed: string;
}

export interface SessionExercise {
  exerciseId: string;
  name: string;
  pattern: Pattern;
  role: SlotRole;
  sets: number;
  reps: string;
  restSeconds: number;
  /** True when this slot was filled from a substitute pattern. */
  substituted: boolean;
}

export type SessionTitle =
  | 'full_body_a'
  | 'full_body_b'
  | 'full_body_c'
  | 'upper'
  | 'lower'
  | 'push'
  | 'pull'
  | 'legs';

export interface Session {
  /** 0-based week since the plan started. */
  week: number;
  /** 0-based index into that week's training days. */
  dayIndex: number;
  /** 0-based block. Exercises hold for a block, then rotate. */
  block: number;
  title: SessionTitle;
  /** Last week of a block: reduced volume, deliberately. */
  deload: boolean;
  exercises: SessionExercise[];
}
