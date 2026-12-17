import type { Exercise, Pattern } from './types';

/**
 * Map a catalogue exercise onto a movement pattern.
 *
 * The vendor gives us `target` (the muscle) and `force` (push/pull/static), but
 * never the pattern — and the pattern is what programming needs. Every rule below
 * was derived by reading the actual catalogue, not from what the fields sound
 * like they mean. Three traps in this data, all of which produced nonsense
 * sessions before they were handled:
 *
 *  1. Stretches carry `mechanic: "compound"` and a real muscle target, so
 *     "Dynamic Chest Stretch" scores like a bench press. `category` is the only
 *     thing that separates them.
 *  2. `target: "Delts"` covers both overhead presses and rear-delt ROWS. Only
 *     `force` tells them apart.
 *  3. Bodyweight vertical pressing is filed under Triceps or General, so the
 *     pattern has to be recognised by name or it does not exist for home users.
 *
 * Returns null for anything that should never be programmed into a strength
 * session. Those exercises stay fully browsable; they just never get prescribed.
 */

/** Named movements whose pattern is unambiguous regardless of muscle target. */
const OVERHEAD_PRESS = /\b(overhead|military|shoulder)\s+press|pike\s+push|handstand\s+push/i;

/** Hip-dominant movements the vendor files under a pushing force. */
const HINGE_NAMED = /bridge|thrust|deadlift|good\s+morning|swing|pull.?through|hip\s+lift/i;

/**
 * Sport skills and yoga shapes mis-filed as strength work. Programming a boxing
 * hook as a shoulder press is how the vertical-press slot filled on bodyweight
 * plans; the two yoga entries are stretches the vendor forgot to mark
 * `flexibility`, so only the name gives them away.
 */
const NOT_RESISTANCE = /boxing|uppercut|\bjab\b|\bhook\b|\bpose\b|sequence/i;

export function patternOf(ex: Exercise): Pattern | null {
  const name = ex.name;

  // Stretches and mobility work belong in a warm-up, not a working set.
  if (ex.category === 'flexibility') return null;
  if (NOT_RESISTANCE.test(name)) return null;

  if (ex.category === 'cardio' || ex.target === 'Cardiovascular System') return 'cardio';

  // Name-based overrides run first: they are more reliable than the muscle
  // target for movements the vendor filed oddly.
  if (OVERHEAD_PRESS.test(name)) return 'push_vertical';

  switch (ex.target) {
    case 'Pectorals':
      return ex.force === 'push' ? 'push_horizontal' : null;

    case 'Delts':
      // Raises and flyes are isolation, not a press. Rear-delt rows are a pull.
      if (/raise|fly|flye/i.test(name)) return null;
      if (ex.force === 'pull') return 'pull_horizontal';
      return ex.force === 'push' ? 'push_vertical' : null;

    case 'Lats':
      return ex.force === 'pull' ? 'pull_vertical' : null;

    case 'Upper Back':
    case 'Traps':
      return ex.force === 'pull' ? 'pull_horizontal' : null;

    case 'Quads':
      return ex.force === 'push' ? 'squat' : null;

    case 'Hamstrings':
    case 'Glutes':
      // A hinge either pulls, or is one of the named bridge/thrust movements.
      // Without this, glute-targeted core work ("Flutter Kicks") lands in the
      // heaviest slot of the session.
      return ex.force === 'pull' || HINGE_NAMED.test(name) ? 'hinge' : null;

    case 'Abs':
    case 'Spine':
      return 'core';

    case 'Calves':
      return 'calves';

    case 'Biceps':
      return 'biceps';

    case 'Triceps':
      return 'triceps';

    default:
      // Forearms, Adductors, Abductors, Serratus, Levator Scapulae and the home
      // set's "General" are deliberately unprogrammed: too small to build a
      // session around, or too vague to place safely.
      return null;
  }
}

/**
 * Rest between sets, by how heavy the slot is meant to be.
 * Primary compounds need real recovery or the later sets stop being productive.
 */
export const REST_SECONDS: Record<'primary' | 'secondary' | 'accessory', number> = {
  primary: 150,
  secondary: 90,
  accessory: 60,
};
