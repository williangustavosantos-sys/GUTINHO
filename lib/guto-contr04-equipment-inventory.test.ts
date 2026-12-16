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

test('CONTR-04R: inventário restritivo vence o lugar e negação exclui o item', () => {
  // Reprodução 1 da auditoria: academia de hotel com inventário declarado.
  const hotel = deriveEquipmentAvailability('Na academia do hotel só tenho halteres');
  assert.equal(hotel.mode, 'limited', 'inventário restritivo não vira irrestrito por causa da palavra academia');
  if (hotel.mode === 'limited') {
    assert.ok(hotel.allowed.includes('halteres'));
    assert.ok(!hotel.allowed.includes('barra'));
    assert.ok(!hotel.allowed.includes('maquina'));
  }
  // Reprodução 2: equipamento sob negação é indisponível.
  const en = deriveEquipmentAvailability('In hotel I have no bench, only dumbbells');
  assert.equal(en.mode, 'limited');
  if (en.mode === 'limited') {
    assert.ok(en.allowed.includes('halteres'));
    assert.ok(!en.allowed.includes('banco'), 'banco estava sob negação e não entra no inventário');
  }
  // Negações em PT e mistas.
  const pt = deriveEquipmentAvailability('Sem banco, só halteres e barra');
  assert.equal(pt.mode, 'limited');
  if (pt.mode === 'limited') {
    assert.ok(!pt.allowed.includes('banco'));
    assert.ok(pt.allowed.includes('halteres'));
    assert.ok(pt.allowed.includes('barra'));
  }
  assert.deepEqual(deriveEquipmentAvailability('Não tenho halteres, só uma faixa elástica'), {
    mode: 'bodyweight_only',
    reason: 'inventory_without_equipment',
  });
  // Sem inventário restritivo, o lugar continua irrestrito.
  assert.equal(deriveEquipmentAvailability('Academia do hotel').mode, 'unrestricted');
  assert.equal(deriveEquipmentAvailability('Treino na academia').mode, 'unrestricted');
});

test('CONTR-04R: a prescrição validada respeita o inventário do hotel', () => {
  const availability = deriveEquipmentAvailability('Na academia do hotel só tenho halteres');
  const exercises = [
    { id: 'ex1', name: 'Supino com halteres', equipment: 'halteres' },
    { id: 'ex2', name: 'Agachamento com barra', equipment: 'barra' },
    { id: 'ex3', name: 'Supino no banco', equipment: 'banco' },
  ] as unknown as WorkoutExercise[];
  const out = enforceEquipmentAvailability(exercises, availability, 'pt-BR');
  for (const ex of out) {
    assert.ok(
      !ex.equipment || ex.equipment === 'halteres' || ex.equipment === 'peso_corporal',
      `exercício incompatível sobreviveu: ${ex.name} (${ex.equipment})`,
    );
  }
  assert.ok(out.some((e) => e.equipment === 'halteres'), 'o exercício com o equipamento disponível permanece');
});
