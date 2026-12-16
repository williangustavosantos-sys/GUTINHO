import test from 'node:test';
import assert from 'node:assert/strict';
import { createCleanOnboardingState } from './guto-seed';
import {
  applyInitialCalibration,
  completeActivationPacto,
  computeOfficialSettingsTargets,
  updateCalibrationProfileAndReevaluate,
  weeklyFrequencyFromPlan,
} from './guto-engine';
import { calculateNutritionTargetV2 } from './guto-highs-nutrition';
import type { GutoState } from './guto-types';

// Missão Beta 1 (Est.2): motor calórico ÚNICO — calibragem inicial e
// atualização de perfil convergem para calculateNutritionTargetV2.

const CAL = {
  country: 'Brasil',
  city: 'São Paulo',
  sex: 'masculino' as const,
  age: 30,
  weightKg: 80,
  heightCm: 178,
  fitnessLevel: 'treinando' as const,
  dietaryRestrictions: '',
  eatsEverything: true,
  limitations: '',
  trainingLocation: 'academia',
};

test('Calibragem inicial usa o envelope V2 (sem fórmula inline paralela)', () => {
  const base = createCleanOnboardingState({ dateIso: '2026-06-01', partnerName: 'Marina', language: 'pt-BR' });
  const state = applyInitialCalibration(base, CAL, 'recomposicao');
  const envelope = calculateNutritionTargetV2({
    sex: 'masculino',
    age: 30,
    weightKg: 80,
    heightCm: 178,
    weeklyFrequency: weeklyFrequencyFromPlan(base.weeklyPlan),
    objective: 'recomposicao',
  });
  assert.equal(state.settings.dailyCalories, envelope.calories.target);
  assert.equal(state.settings.proteinGrams, envelope.proteinGrams.target);
  assert.equal(state.settings.carbsGrams, envelope.carbsGrams.target);
  assert.equal(state.settings.fatGrams, envelope.fatGrams.target);
});

test('Atualizar o peso RECALCULA as metas pelo mesmo motor', () => {
  let state = createCleanOnboardingState({ dateIso: '2026-06-01', partnerName: 'Marina', language: 'pt-BR' });
  state = applyInitialCalibration(state, CAL, 'recomposicao');
  state = completeActivationPacto(state);
  const before = state.settings.dailyCalories;

  const updated = updateCalibrationProfileAndReevaluate(state, { weightKg: 90 }, 'settings');
  const envelope90 = calculateNutritionTargetV2({
    sex: 'masculino',
    age: 30,
    weightKg: 90,
    heightCm: 178,
    weeklyFrequency: weeklyFrequencyFromPlan(state.weeklyPlan),
    objective: 'recomposicao',
  });
  assert.equal(updated.settings.dailyCalories, envelope90.calories.target);
  assert.notEqual(updated.settings.dailyCalories, before, 'meta antiga não pode sobreviver à mudança de peso');
  assert.equal(updated.activation.calibration.weightKg, 90);
});

test('Mudar o objetivo RECALCULA as metas (definição reduz pelo percentual do V2)', () => {
  let state = createCleanOnboardingState({ dateIso: '2026-06-01', partnerName: 'Marina', language: 'pt-BR' });
  state = applyInitialCalibration(state, CAL, 'recomposicao');
  state = completeActivationPacto(state);
  const updated = updateCalibrationProfileAndReevaluate(state, { objective: 'definicao' }, 'settings');
  const envelope = calculateNutritionTargetV2({
    sex: 'masculino',
    age: 30,
    weightKg: 80,
    heightCm: 178,
    weeklyFrequency: weeklyFrequencyFromPlan(state.weeklyPlan),
    objective: 'definicao',
  });
  assert.equal(updated.settings.dailyCalories, envelope.calories.target);
  assert.ok(updated.settings.dailyCalories < state.settings.dailyCalories);
});

test('Piso por sexo do V2 vale no helper oficial (feminino nunca abaixo de 1200)', () => {
  const targets = computeOfficialSettingsTargets({
    calibration: { ...CAL, sex: 'feminino', weightKg: 45, heightCm: 155, age: 40 },
    objective: 'definicao',
    weeklyFrequency: 1,
  });
  assert.ok(targets.dailyCalories >= 1200, `piso feminino violado: ${targets.dailyCalories}`);
});

test('Sem mudança de perfil, as metas NÃO são tocadas', () => {
  let state: GutoState = createCleanOnboardingState({ dateIso: '2026-06-01', partnerName: 'Marina', language: 'pt-BR' });
  state = applyInitialCalibration(state, CAL, 'recomposicao');
  state = completeActivationPacto(state);
  const updated = updateCalibrationProfileAndReevaluate(state, { city: 'Milão', country: 'Itália' }, 'settings');
  assert.equal(updated.settings.dailyCalories, state.settings.dailyCalories);
  assert.equal(updated.settings.proteinGrams, state.settings.proteinGrams);
});
