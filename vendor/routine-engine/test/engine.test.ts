import { describe, expect, it } from 'vitest';

import { buildSession, buildWeek, estimatedMinutes, weekFor } from '../src/engine';
import { patternOf } from '../src/patterns';
import { BLOCK_WEEKS, TEMPLATES, WEEK_SHAPE } from '../src/templates';
import type { Goal, Level, Plan } from '../src/types';
import { BODYWEIGHT_ONLY, CATALOGUE, HOME_KIT } from './fixtures';

const plan = (over: Partial<Plan> = {}): Plan => ({
  goal: 'strength',
  daysPerWeek: 4,
  level: 'intermediate',
  allowedEquipment: null,
  seed: 'seed-1',
  ...over,
});

const named = (n: string) => CATALOGUE.find((e) => e.name === n)!;
const namesIn = (p: Plan, week = 0) =>
  buildWeek(CATALOGUE, p, week).flatMap((s) => s.exercises.map((e) => e.name));

describe('patternOf', () => {
  it('separates an overhead press from a rear-delt row by force alone', () => {
    expect(patternOf(named('Barbell Overhead Press'))).toBe('push_vertical');
    expect(patternOf(named('Barbell Rear Delt Row'))).toBe('pull_horizontal');
  });

  it('rejects stretches, which carry mechanic "compound" and a real target', () => {
    expect(patternOf(named('Dynamic Chest Stretch'))).toBeNull();
    expect(patternOf(named('Standing Quad Stretch'))).toBeNull();
  });

  it('rejects a yoga shape the catalogue failed to flag, by name', () => {
    expect(patternOf(named('Seated Wide Angle Pose'))).toBeNull();
  });

  it('rejects sport skills', () => {
    expect(patternOf(named('Left Hook (boxing)'))).toBeNull();
  });

  it('does not treat glute-targeted core work as a hinge', () => {
    expect(patternOf(named('Flutter Kicks'))).toBeNull();
  });

  it('keeps genuine hinges, whether they pull or are named bridges', () => {
    expect(patternOf(named('Barbell Deadlift'))).toBe('hinge');
    expect(patternOf(named('Glute Bridge'))).toBe('hinge');
    expect(patternOf(named('Hip Thrust'))).toBe('hinge');
  });

  it('treats raises as isolation rather than pressing', () => {
    expect(patternOf(named('Lateral Raise'))).toBeNull();
  });
});

describe('selection safety', () => {
  it('never programs an exercise with no form cues', () => {
    for (const level of ['beginner', 'intermediate', 'advanced'] as Level[]) {
      expect(namesIn(plan({ level, allowedEquipment: BODYWEIGHT_ONLY }))).not.toContain(
        'Mystery Press',
      );
    }
  });

  it('never prescribes a beginner something two levels above them', () => {
    // Pull-up and Nordic Curl are the advanced entries in the fixture.
    const names = namesIn(plan({ level: 'beginner', allowedEquipment: BODYWEIGHT_ONLY }));
    expect(names).not.toContain('Pull-up');
    expect(names).not.toContain('Nordic Curl');
  });

  it('allows one level up, so pools do not empty', () => {
    const names = namesIn(plan({ level: 'beginner', allowedEquipment: BODYWEIGHT_ONLY }));
    expect(names.length).toBeGreaterThan(0);
  });

  it('never leads a session with isolation work', () => {
    for (const session of buildWeek(CATALOGUE, plan(), 0)) {
      for (const e of session.exercises.filter((x) => x.role === 'primary')) {
        expect(named(e.name).mechanic).toBe('compound');
      }
    }
  });

  it('respects the equipment allowlist', () => {
    for (const name of namesIn(plan({ allowedEquipment: BODYWEIGHT_ONLY }))) {
      expect(named(name).equipment).toBe('Body Weight');
    }
    for (const name of namesIn(plan({ allowedEquipment: HOME_KIT }))) {
      expect(HOME_KIT).toContain(named(name).equipment);
    }
  });
});

describe('substitution', () => {
  // A bodyweight beginner has neither a vertical press (no bar, no dumbbells,
  // handstand work out of reach) nor a vertical pull (pull-ups are advanced and
  // everything else needs kit). Both get substituted within their own family.
  const FAMILY: Record<string, string> = {
    push_vertical: 'push_horizontal',
    push_horizontal: 'push_vertical',
    pull_vertical: 'pull_horizontal',
    pull_horizontal: 'pull_vertical',
  };

  it('substitutes within the same family rather than skipping the slot', () => {
    const sessions = buildWeek(
      CATALOGUE,
      plan({ daysPerWeek: 3, allowedEquipment: BODYWEIGHT_ONLY, level: 'beginner' }),
      0,
    );
    const subs = sessions.flatMap((s) => s.exercises).filter((e) => e.substituted);
    expect(subs.length).toBeGreaterThan(0);

    for (const s of subs) {
      // The slot still reports the pattern it asked for...
      expect(FAMILY[s.pattern]).toBeDefined();
      // ...and what actually filled it is the paired pattern.
      expect(patternOf(named(s.name))).toBe(FAMILY[s.pattern]);
    }
  });

  it('never substitutes a squat or a hinge', () => {
    const sessions = buildWeek(
      CATALOGUE,
      plan({ daysPerWeek: 3, allowedEquipment: BODYWEIGHT_ONLY, level: 'beginner' }),
      0,
    );
    for (const e of sessions.flatMap((s) => s.exercises)) {
      if (e.pattern === 'squat' || e.pattern === 'hinge') {
        expect(e.substituted).toBe(false);
      }
    }
  });
});

describe('determinism', () => {
  it('is a pure function of its inputs', () => {
    const p = plan();
    expect(buildSession(CATALOGUE, p, 3, 1)).toEqual(buildSession(CATALOGUE, p, 3, 1));
  });

  it('gives different athletes different exercises', () => {
    const a = namesIn(plan({ seed: 'athlete-a' }));
    const b = namesIn(plan({ seed: 'athlete-b' }));
    expect(a).not.toEqual(b);
  });
});

describe('block rotation and progression', () => {
  const p = plan();

  it('holds exercises steady for a whole block, then rotates', () => {
    const inBlock = [0, 1, 2, 3].map(
      (w) => buildSession(CATALOGUE, p, w, 0).exercises[0].exerciseId,
    );
    expect(new Set(inBlock).size).toBe(1);

    const nextBlock = buildSession(CATALOGUE, p, BLOCK_WEEKS, 0).exercises[0].exerciseId;
    expect(nextBlock).not.toBe(inBlock[0]);
  });

  it('adds volume in week 3 and deloads in week 4', () => {
    const sets = [0, 1, 2, 3].map((w) => buildSession(CATALOGUE, p, w, 0).exercises[0].sets);
    expect(sets[0]).toBe(sets[1]);
    expect(sets[2]).toBeGreaterThan(sets[1]);
    expect(sets[3]).toBeLessThan(sets[0]);
    expect(buildSession(CATALOGUE, p, 3, 0).deload).toBe(true);
    expect(buildSession(CATALOGUE, p, 0, 0).deload).toBe(false);
  });

  it('deloads once per block, forever', () => {
    for (let w = 0; w < 24; w++) {
      expect(buildSession(CATALOGUE, p, w, 0).deload).toBe(w % BLOCK_WEEKS === BLOCK_WEEKS - 1);
    }
  });
});

describe('coverage', () => {
  const GOALS: Goal[] = ['strength', 'hypertrophy', 'endurance'];
  const LEVELS: Level[] = ['beginner', 'intermediate', 'advanced'];
  const DAYS = [2, 3, 4, 5, 6] as const;

  it('fills every slot when the catalogue can supply the pattern', () => {
    let checked = 0;
    for (const goal of GOALS)
      for (const daysPerWeek of DAYS)
        for (const allowedEquipment of [null, HOME_KIT])
          for (const level of LEVELS) {
            const p = plan({ goal, daysPerWeek, allowedEquipment, level });
            for (const session of buildWeek(CATALOGUE, p, 0)) {
              checked++;
              expect(session.exercises.length).toBe(TEMPLATES[session.title].length);
            }
          }
    expect(checked).toBe(
      GOALS.length * LEVELS.length * 2 * DAYS.reduce((n, d) => n + WEEK_SHAPE[d].length, 0),
    );
  });

  // Coverage is a property of the catalogue, not of the engine. A bodyweight-only
  // athlete has no biceps isolation available — that movement essentially does not
  // exist without kit — so an upper day legitimately comes back short. The engine
  // drops the slot rather than inventing something or crashing, and everything it
  // does return is still valid.
  it('degrades gracefully when the catalogue cannot supply a pattern', () => {
    for (const daysPerWeek of DAYS)
      for (const level of LEVELS) {
        const p = plan({ daysPerWeek, level, allowedEquipment: BODYWEIGHT_ONLY });
        for (const session of buildWeek(CATALOGUE, p, 0)) {
          const template = TEMPLATES[session.title];
          expect(session.exercises.length).toBeLessThanOrEqual(template.length);

          // Whatever survived is real, unique, and correctly prescribed.
          const ids = session.exercises.map((e) => e.exerciseId);
          expect(new Set(ids).size).toBe(ids.length);
          for (const e of session.exercises) {
            expect(named(e.name).equipment).toBe('Body Weight');
            expect(e.sets).toBeGreaterThan(0);
          }

          // The heavy work is never what gets dropped.
          const wantPrimary = template.filter((s) => s.role === 'primary').length;
          const gotPrimary = session.exercises.filter((e) => e.role === 'primary').length;
          expect(gotPrimary).toBe(wantPrimary);
        }
      }
  });

  it('never repeats an exercise within one session', () => {
    for (const session of buildWeek(CATALOGUE, plan(), 0)) {
      const ids = session.exercises.map((e) => e.exerciseId);
      expect(new Set(ids).size).toBe(ids.length);
    }
  });

  it('returns one session per training day', () => {
    for (const d of [2, 3, 4, 5, 6] as const) {
      expect(buildWeek(CATALOGUE, plan({ daysPerWeek: d }), 0)).toHaveLength(d);
    }
  });
});

describe('helpers', () => {
  it('counts weeks from the start date and never goes negative', () => {
    const day = 86_400_000;
    expect(weekFor(0, 0)).toBe(0);
    expect(weekFor(0, 6 * day)).toBe(0);
    expect(weekFor(0, 7 * day)).toBe(1);
    expect(weekFor(100 * day, 0)).toBe(0);
  });

  it('estimates a plausible session length', () => {
    const mins = estimatedMinutes(buildSession(CATALOGUE, plan(), 0, 0));
    expect(mins).toBeGreaterThan(10);
    expect(mins).toBeLessThan(120);
  });
});
