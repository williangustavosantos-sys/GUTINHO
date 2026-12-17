import { patternOf, REST_SECONDS } from './patterns';
import { BLOCK_WEEKS, PRESCRIPTION, TEMPLATES, WEEK_SHAPE } from './templates';
import type {
  Exercise,
  Level,
  Pattern,
  Plan,
  Session,
  SessionExercise,
  Slot,
} from './types';

/* ------------------------------------------------------------------ *
 * Deterministic randomness
 *
 * Every pick is a pure function of (seed, block, day, slot). Nothing is stored
 * and nothing drifts: the same plan renders the same session on any device, on
 * any run, offline. That is what makes a program reviewable — an athlete can
 * look at next week, and it will still be that when next week arrives.
 * ------------------------------------------------------------------ */

function hash(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** mulberry32 — small, fast, and entirely sufficient for choosing exercises. */
function rngFrom(key: string): () => number {
  let a = hash(key);
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/* ------------------------------------------------------------------ *
 * Selection
 * ------------------------------------------------------------------ */

const LEVEL_RANK: Record<Level, number> = {
  beginner: 0,
  intermediate: 1,
  advanced: 2,
};

/**
 * Fallback pattern when a slot cannot be filled from the athlete's equipment.
 * Only genuinely interchangeable pairs — a press can stand in for a press, a
 * pull for a pull. Nothing substitutes for a squat or a hinge.
 */
const SUBSTITUTES: Partial<Record<Pattern, Pattern>> = {
  push_vertical: 'push_horizontal',
  push_horizontal: 'push_vertical',
  pull_vertical: 'pull_horizontal',
  pull_horizontal: 'pull_vertical',
};

function equipmentAllowed(ex: Exercise, plan: Plan): boolean {
  if (plan.allowedEquipment === null) return true;
  const allowed = plan.allowedEquipment;
  // Compound values ("Dumbbell, Exercise Ball") need every part available.
  return ex.equipment
    .split(',')
    .map((p) => p.trim())
    .every((p) => allowed.includes(p));
}

/**
 * How well an exercise fits a slot. Higher is better; the engine picks from the
 * strongest few so a plan varies without ever serving something absurd.
 */
function score(ex: Exercise, slot: Slot, plan: Plan): number {
  let s = (ex.popularityRank ?? 0) / 100;

  if (slot.role === 'primary') s += ex.mechanic === 'compound' ? 2 : -3;
  if (slot.role === 'secondary') s += ex.mechanic === 'compound' ? 1 : 0;
  if (slot.role === 'accessory' && ex.mechanic === 'isolation') s += 0.5;

  const gap = LEVEL_RANK[ex.difficulty] - LEVEL_RANK[plan.level];
  if (gap > 0) s -= gap * 2;

  return s;
}

function candidatesFor(all: Exercise[], slot: Slot, plan: Plan): Exercise[] {
  const pool = all.filter((ex) => {
    if (patternOf(ex) !== slot.pattern) return false;
    if (!equipmentAllowed(ex, plan)) return false;

    // Never prescribe a movement the catalogue cannot explain.
    if (ex.instructions.length === 0) return false;

    // Hard ceiling on difficulty, at most one step above the athlete.
    //
    // This has to be a filter and not a scoring penalty. Whole patterns can be
    // uniformly advanced — bodyweight vertical pulling, for instance — and a
    // penalty only reorders a list, it cannot stop the least-bad option winning.
    // Without this a beginner gets prescribed sets of one-arm chin-ups, which is
    // not a hard workout but an impossible one.
    if (LEVEL_RANK[ex.difficulty] > LEVEL_RANK[plan.level] + 1) return false;

    // Primary slots are hard-filtered, not merely scored down. Scoring alone
    // lets isolation work lead a session whenever the pool is thin.
    if (slot.role === 'primary' && ex.mechanic !== 'compound') return false;

    return true;
  });

  return pool.sort((a, b) => score(b, slot, plan) - score(a, slot, plan));
}

/* ------------------------------------------------------------------ *
 * Progression
 * ------------------------------------------------------------------ */

/**
 * Volume across a block: hold, hold, push, then back off.
 *
 * The last week of every block is a deload — less work, on purpose. It is the
 * part people skip and the reason they stall, so the engine schedules it rather
 * than leaving it to willpower.
 */
function setsFor(baseSets: number, weekInBlock: number): { sets: number; deload: boolean } {
  if (weekInBlock === BLOCK_WEEKS - 1) {
    return { sets: Math.max(2, baseSets - 1), deload: true };
  }
  if (weekInBlock === BLOCK_WEEKS - 2) return { sets: baseSets + 1, deload: false };
  return { sets: baseSets, deload: false };
}

/* ------------------------------------------------------------------ *
 * The engine
 * ------------------------------------------------------------------ */

/**
 * Build the session for a given week and training day.
 *
 * Exercise choice is keyed on the *block*, not the week — the same lifts run for
 * four weeks so there is something to progress against, then rotate. Changing
 * exercises weekly feels varied and makes progressive overload impossible to
 * see, which is the most common way a good-looking program does nothing.
 */
export function buildSession(
  catalogue: Exercise[],
  plan: Plan,
  week: number,
  dayIndex: number,
): Session {
  const shape = WEEK_SHAPE[plan.daysPerWeek];
  const title = shape[dayIndex % shape.length];
  const slots = TEMPLATES[title];
  const block = Math.floor(week / BLOCK_WEEKS);
  const weekInBlock = week % BLOCK_WEEKS;

  const used = new Set<string>();
  const exercises: SessionExercise[] = [];

  slots.forEach((slot, slotIndex) => {
    let ranked = candidatesFor(catalogue, slot, plan).filter((ex) => !used.has(ex.id));
    let substituted = false;

    // Nearest usable pattern when the requested one has nothing available. A
    // bodyweight beginner has no vertical press at all — no bar, no dumbbells,
    // handstand work out of reach — so a coach would give them another press
    // rather than skip pressing for the day.
    if (ranked.length === 0) {
      const alt = SUBSTITUTES[slot.pattern];
      if (alt) {
        ranked = candidatesFor(catalogue, { ...slot, pattern: alt }, plan).filter(
          (ex) => !used.has(ex.id),
        );
        substituted = ranked.length > 0;
      }
    }
    if (ranked.length === 0) return; // genuinely nothing fits — drop the slot

    const spread = Math.min(6, ranked.length);
    const rng = rngFrom(`${plan.seed}|${block}|${title}|${slotIndex}`);
    const chosen = ranked[Math.floor(rng() * spread)];
    used.add(chosen.id);

    const base = PRESCRIPTION[plan.goal][slot.role];
    const { sets } = setsFor(base.sets, weekInBlock);

    exercises.push({
      exerciseId: chosen.id,
      name: chosen.name,
      pattern: slot.pattern,
      role: slot.role,
      sets,
      reps: base.reps,
      restSeconds: REST_SECONDS[slot.role],
      substituted,
    });
  });

  return {
    week,
    dayIndex,
    block,
    title,
    deload: setsFor(1, weekInBlock).deload,
    exercises,
  };
}

/**
 * A whole training week.
 *
 * Rest days are the gaps: a 3-day plan returns 3 sessions, and the engine is
 * deliberately silent about which calendar days they land on. Prescribing
 * "Monday" to someone whose week does not work that way is how plans get
 * abandoned in the first fortnight.
 */
export function buildWeek(catalogue: Exercise[], plan: Plan, week: number): Session[] {
  return WEEK_SHAPE[plan.daysPerWeek].map((_, dayIndex) =>
    buildSession(catalogue, plan, week, dayIndex),
  );
}

const DAY_MS = 86_400_000;

/** Which week of a plan a date falls in, given when the plan started. */
export function weekFor(startedAt: number, now: number = Date.now()): number {
  return Math.max(0, Math.floor((now - startedAt) / (7 * DAY_MS)));
}

/** Rough session length in minutes, assuming ~45s of work per set. */
export function estimatedMinutes(session: Session): number {
  const seconds = session.exercises.reduce(
    (sum, ex) => sum + ex.sets * (45 + ex.restSeconds),
    0,
  );
  return Math.round(seconds / 60);
}
