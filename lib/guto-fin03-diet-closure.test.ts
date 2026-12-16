import test from 'node:test';
import assert from 'node:assert/strict';
import { createCleanOnboardingState } from './guto-seed';
import { buildPersonalizedDietPlan } from './guto-plans';
import type { OfficialDietPlan } from './guto-types';

// FIN-3 (defeito da Nora, reproduzido pelo ChatGPT sobre 48869ad): meta de
// 2.218 kcal gerava plano de 1.591 kcal — o gerador escalonava porções
// presumindo um gabarito de ~2.150 kcal e nunca media o resultado. Agora
// o plano é medido contra a meta, fechado por escalonamento iterativo e,
// quando não fecha, reporta os números reais em targetClosure.

function planFor(dailyCalories: number, confirmedExclusions?: string[]): OfficialDietPlan {
  const state = createCleanOnboardingState({ dateIso: '2026-12-14', partnerName: 'Test' });
  return buildPersonalizedDietPlan({
    calibration: state.activation.calibration,
    settings: {
      dailyCalories,
      proteinGrams: 130,
      carbsGrams: 250,
      fatGrams: 70,
      language: state.settings.language,
    },
    confirmedExclusions,
  });
}

function realSum(plan: OfficialDietPlan): number {
  return plan.slots.reduce((acc, slot) => acc + slot.items.reduce((x, i) => x + i.calories, 0), 0);
}

test('FIN-3: a reprodução da Nora fecha — meta 2.218 kcal não vira plano de 1.591', () => {
  const plan = planFor(2218);
  const closure = plan.targetClosure;
  assert.ok(closure, 'o plano carrega o relatório de fechamento');
  assert.equal(closure.targetKcal, 2218);
  assert.equal(closure.achievedKcal, realSum(plan), 'o número reportado é a soma real dos itens');
  assert.ok(
    Math.abs(closure.gapKcal) <= Math.max(60, Math.round(2218 * 0.04)),
    `gap dentro da tolerância (gap=${closure.gapKcal})`,
  );
  assert.equal(closure.closed, true);
});

test('FIN-3: metas baixa e alta também fecham', () => {
  for (const target of [1500, 3000]) {
    const plan = planFor(target);
    const closure = plan.targetClosure;
    assert.ok(closure);
    assert.equal(closure.achievedKcal, realSum(plan));
    assert.equal(closure.closed, true, `meta ${target}: gap=${closure.gapKcal}`);
  }
});

test('FIN-3: com exclusões fortes, o relatório continua honesto (nunca finge a soma)', () => {
  const plan = planFor(2218, ['ovo', 'frango', 'peixe', 'carne', 'leite', 'iogurte', 'queijo', 'soja', 'amendoim', 'gluten']);
  const closure = plan.targetClosure;
  assert.ok(closure);
  assert.equal(closure.achievedKcal, realSum(plan), 'mesmo sem fechar, o achieved é a soma real');
  assert.equal(closure.gapKcal, closure.achievedKcal - 2218);
  if (!closure.closed) {
    assert.ok(Math.abs(closure.gapKcal) > 60, 'gap real fora da tolerância acompanha closed=false');
  }
});
