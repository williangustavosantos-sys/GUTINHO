import test from 'node:test';
import assert from 'node:assert/strict';
import { createCleanOnboardingState } from './guto-seed';
import { applyInitialCalibration, completeActivationPacto, updateCalibrationProfileAndReevaluate } from './guto-engine';
import type { FoodRestrictionItem, GutoState } from './guto-types';

// FIN-4 (vistoria longitudinal sobre 48869ad): (1) a reconciliação de uma
// atualização alimentar usava como base só o subconjunto de saúde —
// restrições confirmadas que não eram alergia/intolerância (exclusões
// confirmadas) sumiam em silêncio na primeira atualização que não as
// repetisse; (2) a confirmação de prontidão com restrições conhecidas
// retornava sem passar pela reconciliação, e duplicados pré-existentes
// sobreviviam. Proteções e histórico preservados nos dois caminhos.

function item(partial: Partial<FoodRestrictionItem> & { normalizedTarget: string }): FoodRestrictionItem {
  return {
    id: `fr-${partial.normalizedTarget}`,
    rawText: partial.normalizedTarget,
    classification: 'exclusion',
    status: 'confirmed',
    source: 'calibration',
    recordedAt: '2026-12-10T09:00:00.000Z',
    updatedAt: '2026-12-10T09:00:00.000Z',
    ...partial,
  } as FoodRestrictionItem;
}

function baseState(): GutoState {
  let state = createCleanOnboardingState({ dateIso: '2026-12-14', partnerName: 'Test' });
  state = applyInitialCalibration(
    state,
    { ...state.activation.calibration, country: 'Brasil', city: 'São Paulo', weightKg: 70 },
    'recomposicao',
  );
  return completeActivationPacto(state);
}

test('FIN-4: atualização alimentar não apaga exclusão confirmada fora do subconjunto de saúde', () => {
  const base = baseState();
  const state: GutoState = {
    ...base,
    foodRestrictions: [
      item({ normalizedTarget: 'figado', classification: 'exclusion' }),
      item({ normalizedTarget: 'gluten', classification: 'allergy' }),
    ],
    activation: {
      ...base.activation,
      calibration: { ...base.activation.calibration, eatsEverything: false, dietaryRestrictions: 'glúten, fígado' },
    },
  };
  const next = updateCalibrationProfileAndReevaluate(state, { dietaryRestrictions: 'amendoim' }, 'chat');
  const active = (next.foodRestrictions ?? []).filter((r) => r.status !== 'retracted');
  const targets = active.map((r) => r.normalizedTarget);
  assert.ok(targets.includes('figado'), 'a exclusão confirmada de fígado sobrevive à atualização');
  assert.ok(targets.includes('gluten'), 'a alergia confirmada sobrevive');
  assert.ok(targets.includes('amendoim'), 'a nova restrição entra');
  const gluten = active.find((r) => r.normalizedTarget === 'gluten');
  assert.equal(gluten?.classification, 'allergy', 'a classificação de saúde não é rebaixada');
});

test('FIN-4: confirmação de prontidão com restrições conhecidas canonicaliza duplicados', () => {
  const base = baseState();
  const state: GutoState = {
    ...base,
    safetyReadiness: { physical: 'confirmed', food: 'pending_confirmation' },
    foodRestrictions: [
      item({ id: 'fr-ovo-a', normalizedTarget: 'ovo', classification: 'allergy' }),
      item({ id: 'fr-ovo-b', normalizedTarget: 'ovo', classification: 'preference' }),
    ],
    activation: {
      ...base.activation,
      calibration: { ...base.activation.calibration, eatsEverything: false, dietaryRestrictions: 'ovo' },
    },
  };
  const next = updateCalibrationProfileAndReevaluate(state, { confirmFoodReadiness: true }, 'chat');
  const ovo = (next.foodRestrictions ?? []).filter((r) => r.normalizedTarget === 'ovo');
  const activeOvo = ovo.filter((r) => r.status !== 'retracted');
  assert.equal(activeOvo.length, 1, 'sobra um registro canônico ativo para o alvo');
  assert.equal(activeOvo[0].classification, 'allergy', 'o canônico é o de maior proteção');
  assert.equal(ovo.length, 2, 'o duplicado permanece no histórico como retraído, não apagado');
  assert.ok(ovo.some((r) => r.status === 'retracted'));
  assert.equal(next.safetyReadiness?.food, 'confirmed', 'a prontidão é confirmada no mesmo caminho');
});
