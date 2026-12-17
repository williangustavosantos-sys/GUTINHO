import type { Exercise } from '../src/types';

/**
 * A small synthetic catalogue for tests and examples.
 *
 * Written from scratch — exercise names are generic, and the cue text is
 * placeholder rather than instructional. It exists to exercise the engine's
 * branches, not to coach anybody. Bring your own catalogue for real use.
 *
 * Includes the shapes that break naive selection, because those are the cases
 * worth testing: stretches flagged `compound`, a rear-delt row filed under the
 * same muscle as an overhead press, a glute-targeted core movement, and a
 * pattern (bodyweight vertical press) with nothing legitimate in it at all.
 */

let n = 0;
const ex = (
  name: string,
  target: string,
  equipment: string,
  force: Exercise['force'],
  mechanic: Exercise['mechanic'],
  difficulty: Exercise['difficulty'],
  category = 'strength',
  instructions: string[] = ['Set up.', 'Perform the movement.', 'Return to the start.'],
): Exercise => ({
  id: String(++n).padStart(4, '0'),
  name,
  target,
  equipment,
  force,
  mechanic,
  category,
  difficulty,
  instructions,
  popularityRank: 5,
});

export const CATALOGUE: Exercise[] = [
  // ---- horizontal push
  ex('Barbell Bench Press', 'Pectorals', 'Barbell', 'push', 'compound', 'intermediate'),
  ex('Dumbbell Bench Press', 'Pectorals', 'Dumbbell', 'push', 'compound', 'beginner'),
  ex('Push-up', 'Pectorals', 'Body Weight', 'push', 'compound', 'beginner'),
  ex('Decline Push-up', 'Pectorals', 'Body Weight', 'push', 'compound', 'intermediate'),
  ex('Cable Chest Fly', 'Pectorals', 'Cable', 'push', 'isolation', 'beginner'),

  // ---- vertical push. Note there is NO legitimate bodyweight option here:
  // that gap is intentional and drives the substitution test.
  ex('Barbell Overhead Press', 'Delts', 'Barbell', 'push', 'compound', 'intermediate'),
  ex('Dumbbell Shoulder Press', 'Delts', 'Dumbbell', 'push', 'compound', 'beginner'),
  ex('Lateral Raise', 'Delts', 'Dumbbell', 'push', 'isolation', 'beginner'),

  // A ROW filed under Delts. Only `force` separates it from a press.
  ex('Barbell Rear Delt Row', 'Delts', 'Barbell', 'pull', 'compound', 'intermediate'),

  // ---- vertical pull
  ex('Pull-up', 'Lats', 'Body Weight', 'pull', 'compound', 'advanced'),
  ex('Assisted Pull-up', 'Lats', 'Assisted', 'pull', 'compound', 'beginner'),
  ex('Lat Pulldown', 'Lats', 'Cable', 'pull', 'compound', 'beginner'),
  ex('Band Pulldown', 'Lats', 'Band', 'pull', 'compound', 'beginner'),

  // ---- horizontal pull
  ex('Barbell Bent Over Row', 'Upper Back', 'Barbell', 'pull', 'compound', 'intermediate'),
  ex('Inverted Row', 'Upper Back', 'Body Weight', 'pull', 'compound', 'beginner'),
  ex('Seated Cable Row', 'Upper Back', 'Cable', 'pull', 'compound', 'beginner'),
  ex('Barbell Shrug', 'Traps', 'Barbell', 'pull', 'isolation', 'beginner'),

  // ---- squat
  ex('Barbell Back Squat', 'Quads', 'Barbell', 'push', 'compound', 'intermediate'),
  ex('Goblet Squat', 'Quads', 'Dumbbell', 'push', 'compound', 'beginner'),
  ex('Bodyweight Squat', 'Quads', 'Body Weight', 'push', 'compound', 'beginner'),
  ex('Split Squat', 'Quads', 'Body Weight', 'push', 'compound', 'beginner'),
  ex('Leg Extension', 'Quads', 'Leverage Machine', 'push', 'isolation', 'beginner'),

  // ---- hinge
  ex('Barbell Deadlift', 'Hamstrings', 'Barbell', 'pull', 'compound', 'intermediate'),
  ex('Romanian Deadlift', 'Hamstrings', 'Barbell', 'pull', 'compound', 'intermediate'),
  ex('Glute Bridge', 'Glutes', 'Body Weight', 'push', 'compound', 'beginner'),
  ex('Hip Thrust', 'Glutes', 'Barbell', 'push', 'compound', 'beginner'),
  ex('Nordic Curl', 'Hamstrings', 'Body Weight', 'pull', 'compound', 'advanced'),

  // A glute-targeted CORE movement. Pushes, and is not a hinge.
  ex('Flutter Kicks', 'Glutes', 'Body Weight', 'push', 'compound', 'beginner'),

  // ---- core / calves / arms
  ex('Plank', 'Abs', 'Body Weight', 'static', 'isolation', 'beginner'),
  ex('Hanging Leg Raise', 'Abs', 'Body Weight', 'pull', 'isolation', 'intermediate'),
  ex('Cable Crunch', 'Abs', 'Cable', 'pull', 'isolation', 'beginner'),
  ex('Standing Calf Raise', 'Calves', 'Body Weight', 'push', 'isolation', 'beginner'),
  ex('Seated Calf Raise', 'Calves', 'Leverage Machine', 'push', 'isolation', 'beginner'),
  ex('Barbell Curl', 'Biceps', 'Barbell', 'pull', 'isolation', 'beginner'),
  ex('Dumbbell Curl', 'Biceps', 'Dumbbell', 'pull', 'isolation', 'beginner'),
  ex('Triceps Pushdown', 'Triceps', 'Cable', 'push', 'isolation', 'beginner'),
  ex('Diamond Push-up', 'Triceps', 'Body Weight', 'push', 'compound', 'intermediate'),

  // ---- traps that break naive selection
  // Stretches carry mechanic "compound" and a real muscle target, so they
  // outscore actual lifts unless `category` is checked.
  ex('Dynamic Chest Stretch', 'Pectorals', 'Body Weight', 'push', 'compound', 'beginner', 'flexibility'),
  ex('Standing Quad Stretch', 'Quads', 'Body Weight', 'push', 'compound', 'beginner', 'flexibility'),

  // A yoga shape the catalogue forgot to mark flexible — caught by name.
  ex('Seated Wide Angle Pose', 'Hamstrings', 'Body Weight', 'pull', 'compound', 'beginner'),

  // A sport skill, not resistance training.
  ex('Left Hook (boxing)', 'Delts', 'Body Weight', 'push', 'compound', 'beginner'),

  // Undocumented movement: has a pattern, but no cues. Must never be programmed.
  ex('Mystery Press', 'Delts', 'Body Weight', 'push', 'compound', 'beginner', 'strength', []),

  // ---- cardio
  ex('Rowing Machine', 'Cardiovascular System', 'Leverage Machine', 'pull', 'compound', 'beginner', 'cardio'),
];

export const BODYWEIGHT_ONLY = ['Body Weight'];
export const HOME_KIT = ['Body Weight', 'Dumbbell', 'Band'];
