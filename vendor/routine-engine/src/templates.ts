import type { Goal, SessionTitle, Slot } from './types';

/**
 * Session templates — the skeleton of a training week.
 *
 * The split is chosen by how many days someone can actually train, not by what
 * looks impressive. Two or three days means full body every session, because a
 * body part trained once a week at that frequency is barely trained at all.
 * Splits only start paying off at four days and up.
 */
const FULL_BODY_A: Slot[] = [
  { pattern: 'squat', role: 'primary' },
  { pattern: 'push_horizontal', role: 'primary' },
  { pattern: 'pull_horizontal', role: 'secondary' },
  { pattern: 'hinge', role: 'secondary' },
  { pattern: 'core', role: 'accessory' },
];

const FULL_BODY_B: Slot[] = [
  { pattern: 'hinge', role: 'primary' },
  { pattern: 'pull_vertical', role: 'primary' },
  { pattern: 'push_vertical', role: 'secondary' },
  { pattern: 'squat', role: 'secondary' },
  { pattern: 'core', role: 'accessory' },
];

const FULL_BODY_C: Slot[] = [
  { pattern: 'squat', role: 'primary' },
  { pattern: 'push_vertical', role: 'primary' },
  { pattern: 'pull_horizontal', role: 'secondary' },
  { pattern: 'hinge', role: 'secondary' },
  { pattern: 'calves', role: 'accessory' },
];

const UPPER: Slot[] = [
  { pattern: 'push_horizontal', role: 'primary' },
  { pattern: 'pull_vertical', role: 'primary' },
  { pattern: 'push_vertical', role: 'secondary' },
  { pattern: 'pull_horizontal', role: 'secondary' },
  { pattern: 'triceps', role: 'accessory' },
  { pattern: 'biceps', role: 'accessory' },
];

const LOWER: Slot[] = [
  { pattern: 'squat', role: 'primary' },
  { pattern: 'hinge', role: 'primary' },
  { pattern: 'calves', role: 'accessory' },
  { pattern: 'core', role: 'accessory' },
];

const PUSH: Slot[] = [
  { pattern: 'push_horizontal', role: 'primary' },
  { pattern: 'push_vertical', role: 'secondary' },
  { pattern: 'triceps', role: 'accessory' },
  { pattern: 'core', role: 'accessory' },
];

const PULL: Slot[] = [
  { pattern: 'pull_vertical', role: 'primary' },
  { pattern: 'pull_horizontal', role: 'secondary' },
  { pattern: 'biceps', role: 'accessory' },
];

const LEGS: Slot[] = [
  { pattern: 'squat', role: 'primary' },
  { pattern: 'hinge', role: 'primary' },
  { pattern: 'calves', role: 'accessory' },
  { pattern: 'core', role: 'accessory' },
];

export const TEMPLATES: Record<SessionTitle, Slot[]> = {
  full_body_a: FULL_BODY_A,
  full_body_b: FULL_BODY_B,
  full_body_c: FULL_BODY_C,
  upper: UPPER,
  lower: LOWER,
  push: PUSH,
  pull: PULL,
  legs: LEGS,
};

/** Which sessions make up a week, in order, for a given training frequency. */
export const WEEK_SHAPE: Record<number, SessionTitle[]> = {
  2: ['full_body_a', 'full_body_b'],
  3: ['full_body_a', 'full_body_b', 'full_body_c'],
  4: ['upper', 'lower', 'upper', 'lower'],
  5: ['push', 'pull', 'legs', 'upper', 'lower'],
  6: ['push', 'pull', 'legs', 'push', 'pull', 'legs'],
};

/**
 * Sets and rep range per slot role, by goal.
 *
 * Strength trains heavier for fewer reps, endurance the reverse, lean sits
 * between them with shorter rests. These are conventional ranges, deliberately
 * unexciting — the value is in showing up, not in an exotic scheme.
 */
export const PRESCRIPTION: Record<Goal, Record<Slot['role'], { sets: number; reps: string }>> = {
  strength: {
    primary: { sets: 4, reps: '4-6' },
    secondary: { sets: 3, reps: '6-8' },
    accessory: { sets: 3, reps: '8-12' },
  },
  hypertrophy: {
    primary: { sets: 4, reps: '8-10' },
    secondary: { sets: 3, reps: '10-12' },
    accessory: { sets: 3, reps: '12-15' },
  },
  endurance: {
    primary: { sets: 3, reps: '12-15' },
    secondary: { sets: 3, reps: '15-20' },
    accessory: { sets: 2, reps: '15-20' },
  },
};

/** Weeks in a training block. Exercises hold steady inside one, then rotate. */
export const BLOCK_WEEKS = 4;
