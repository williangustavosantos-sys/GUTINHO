import test from 'node:test';
import assert from 'node:assert/strict';
import { createCleanOnboardingState } from './guto-seed';
import { buildPersonalizedDietPlan } from './guto-plans';
import type { OfficialDietPlan } from './guto-types';

// FIX-D: o fechamento do plano mira também os macronutrientes — a proteína
// (meta oficial independente) é fechada por escalonamento dos itens densos;
// carboidrato e gordura são medidos e reportados; o que não fecha é
// declarado em limitation, nunca fingido.

function planFor(dailyCalories: number, proteinGrams: number): OfficialDietPlan {
  const state = createCleanOnboardingState({ dateIso: '2026-12-14', partnerName: 'Test' });
  return buildPersonalizedDietPlan({
    calibration: state.activation.calibration,
    settings: {
      dailyCalories,
      proteinGrams,
      carbsGrams: 250,
      fatGrams: 70,
      language: state.settings.language,
    },
  });
}

function realSum(plan: OfficialDietPlan, key: 'calories' | 'proteinGrams' | 'carbsGrams' | 'fatGrams'): number {
  return plan.slots.reduce((acc, slot) => acc + slot.items.reduce((x, i) => x + i[key], 0), 0);
}

test('FIX-D: a proteína fecha contra a meta junto com as calorias', () => {
  const plan = planFor(2218, 160);
  const c = plan.targetClosure;
  assert.ok(c);
  assert.equal(c.achievedProteinGrams, realSum(plan, 'proteinGrams'), 'proteína reportada é a soma real');
  assert.equal(c.achievedKcal, realSum(plan, 'calories'));
  assert.equal(c.macrosClosed, true, `proteína ${c.achievedProteinGrams}/${c.targetProteinGrams} g`);
  assert.equal(c.closed, true, `kcal ${c.achievedKcal}/${c.targetKcal}, proteína ${c.achievedProteinGrams}/${c.targetProteinGrams}`);
  assert.equal(c.limitation, undefined);
});

test('FIX-D: carboidrato e gordura são medidos e reportados contra as metas', () => {
  const plan = planFor(2218, 130);
  const c = plan.targetClosure;
  assert.ok(c);
  assert.equal(c.targetCarbsGrams, 250);
  assert.equal(c.achievedCarbsGrams, realSum(plan, 'carbsGrams'));
  assert.equal(c.targetFatGrams, 70);
  assert.equal(c.achievedFatGrams, realSum(plan, 'fatGrams'));
});

test('FIX-D: meta de proteína inalcançável é limitação explícita, nunca adequação fingida', () => {
  const plan = planFor(1500, 400);
  const c = plan.targetClosure;
  assert.ok(c);
  assert.equal(c.closed, false);
  assert.ok(c.limitation === 'protein' || c.limitation === 'calories+protein', `limitation=${c.limitation}`);
  assert.equal(c.achievedProteinGrams, realSum(plan, 'proteinGrams'), 'o número reportado continua sendo a soma real');
  assert.ok(c.achievedProteinGrams < 400, 'não finge ter atingido os 400 g');
});
