import test from 'node:test';
import assert from 'node:assert/strict';
import { createCleanOnboardingState } from './guto-seed';
import { applyInitialCalibration, completeActivationPacto } from './guto-engine';
import {
  deriveEquipmentAvailability,
  enforceEquipmentAvailability,
} from './guto-plans';
import type { GutoState, WorkoutExercise } from './guto-types';

// CONTR-04 (auditoria sobre 7896d20): disponibilidade de equipamentos era um
// booleano de AUSÊNCIA declarada. Quem declara um inventário restritivo
// positivo ("só cadeira e chão", "só uma faixa elástica") não era detectado.
// Agora o ambiente é um inventário: a prescrição só usa o que a pessoa TEM.

test('CONTR-04: o inventário declarado define a disponibilidade', () => {
  assert.deepEqual(deriveEquipmentAvailability('Casa, sem equipamentos'), {
    mode: 'bodyweight_only', reason: 'absence_declared',
  });
  assert.deepEqual(deriveEquipmentAvailability('Só cadeira e chão'), {
    mode: 'bodyweight_only', reason: 'inventory_without_equipment',
  });
  assert.deepEqual(deriveEquipmentAvailability('Só uma faixa elástica leve'), {
    mode: 'bodyweight_only', reason: 'inventory_without_equipment',
  });
  const soHalteres = deriveEquipmentAvailability('Só halteres em casa');
  assert.equal(soHalteres.mode, 'limited');
  if (soHalteres.mode === 'limited') {
    assert.ok(soHalteres.allowed.includes('halteres'));
    assert.ok(soHalteres.allowed.includes('peso_corporal'));
    assert.ok(!soHalteres.allowed.includes('barra'));
  }
  assert.equal(deriveEquipmentAvailability('Academia completa').mode, 'unrestricted');
  assert.equal(deriveEquipmentAvailability('Casa').mode, 'unrestricted');
  assert.equal(deriveEquipmentAvailability('').mode, 'unrestricted');
});

function makeState(trainingLocation: string): GutoState {
  let state = createCleanOnboardingState({ dateIso: '2026-12-14', partnerName: 'Test' });
  state = applyInitialCalibration(
    state,
    { ...state.activation.calibration, country: 'Brasil', city: 'São Paulo', weightKg: 70, trainingLocation },
    'recomposicao',
  );
  return completeActivationPacto(state);
}

test('CONTR-04: plano gerado para "só cadeira e chão" só tem peso corporal', () => {
  const state = makeState('Só cadeira e chão');
  const exercises = state.weeklyPlan.days.flatMap((d) => d.exercises);
  assert.ok(exercises.length > 0);
  for (const ex of exercises) {
    assert.ok(!ex.equipment || ex.equipment === 'peso_corporal', `${ex.name}: ${ex.equipment}`);
  }
});

test('CONTR-04: inventário limitado substitui pelo permitido, nunca pelo ausente', () => {
  const availability = deriveEquipmentAvailability('Só halteres');
  const barraExercise: WorkoutExercise = {
    id: 'x1', kbId: 'supino-reto-barra', name: 'Supino reto com barra', muscleGroup: 'Peitoral',
    movementPattern: 'horizontal_push', equipment: 'barra', restSeconds: 60,
    sets: [{ id: 'x1-s1', reps: 10, weightKg: 40, completed: false }],
  };
  const out = enforceEquipmentAvailability([barraExercise], availability, 'pt-BR');
  assert.equal(out.length, 1);
  assert.notEqual(out[0].equipment, 'barra');
  assert.ok(out[0].equipment === 'halteres' || out[0].equipment === 'peso_corporal', out[0].equipment);
});
