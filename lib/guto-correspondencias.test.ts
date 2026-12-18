import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildRoutineEngineCatalogue,
  catalogEquipmentToGutoType,
  getValidatedKbPair,
  resolveEnginePick,
  KB_TO_CATALOG_ID,
  REJECTED_KB_TO_CATALOG_PAIRS,
} from './guto-routine-engine-adapter';
import { getCatalogById } from './guto-exercise-catalog';
import { buildPersonalizedWeeklyPlan } from './guto-plans';
import type { BodyCalibration } from './guto-types';

// CORREÇÃO DE CORRESPONDÊNCIAS KB<->CATÁLOGO (fundador, 2026-12-18):
// a auditoria independente aprovou a integração do Routine Engine, mas
// o fundador encontrou pares que NÃO eram o mesmo exercício (stiff com
// halteres <-> posterior máquina; Pallof <-> perdigueiro; ponte
// corporal <-> hip thrust com barra) e um caso real: usuário só com
// halteres recebendo posterior máquina. Estes testes são a
// contraprova permanente: identidade exata, equipamento com fonte
// única no catálogo e nenhum preenchimento artificial de quantidade.

function calibration(overrides: Partial<BodyCalibration> = {}): BodyCalibration {
  return {
    country: 'Brasil',
    city: 'São Paulo',
    sex: 'masculino',
    age: 32,
    weightKg: 78,
    heightCm: 176,
    fitnessLevel: 'treinando',
    dietaryRestrictions: '',
    eatsEverything: true,
    limitations: '',
    trainingLocation: 'academia completa',
    trainingDaysPerWeek: 4,
    sessionDurationMin: 50,
    ...overrides,
  } as BodyCalibration;
}

const ENGINE_EQUIPMENT_BY_GUTO: Record<string, string> = {
  barra: 'Barbell',
  halteres: 'Dumbbell',
  maquina: 'Machine',
  cabo: 'Cable',
  peso_corporal: 'Body Weight',
  banco: 'Bench',
};

test('FIX-1: usuário só com halteres NUNCA recebe posterior máquina nem hip thrust com barra (caso do fundador)', () => {
  const dumbbellOnly = calibration({ trainingLocation: 'em casa, so halteres' });
  const forbiddenCatalogIds = [
    'posterior_maquina',
    'elevacao_quadril_barra_solo',
    'perdigueiro',
    'remada_cavalinho',
    'puxada_frente',
    'remada_neutra_maquina',
    'elevacao_lateral_halter_sentado',
    'supino_inclinado_halter',
  ];
  for (const seed of ['user-a', 'user-b', 'user-c', 'atleta-1', 'atleta-2']) {
    const plan = buildPersonalizedWeeklyPlan({
      calibration: dumbbellOnly,
      objective: 'hipertrofia',
      language: 'pt-BR',
      seed,
    });
    assert.equal(plan.generation?.decidedBy, 'routine-engine');
    for (const day of plan.days) {
      if (day.isRestDay) continue;
      for (const ex of day.exercises) {
        assert.ok(ex.catalogId, `${ex.name} sem demonstração oficial`);
        assert.ok(
          !forbiddenCatalogIds.includes(ex.catalogId as string),
          `${ex.name} (${ex.catalogId}) é exercício de par rejeitado`,
        );
        const catalog = getCatalogById(ex.catalogId as string);
        assert.ok(catalog, `${ex.catalogId} fora do catálogo oficial`);
        // O equipamento do exercício É o do catálogo da demonstração —
        // e está dentro do inventário declarado (halteres/peso corporal).
        const catalogEquipment = catalogEquipmentToGutoType(catalog);
        assert.ok(
          catalogEquipment === 'halteres' || catalogEquipment === 'peso_corporal',
          `${ex.name}: demonstração exige ${catalog?.equipment}, usuário só tem halteres`,
        );
        assert.equal(ex.equipment, catalogEquipment, `${ex.name}: equipamento diverge do catálogo pareado`);
      }
    }
  }
});

test('FIX-2: pares rejeitados não resolvem em NENHUM caminho (motor, adaptador, organização)', () => {
  assert.equal(Object.keys(KB_TO_CATALOG_ID).length, 11);
  assert.equal(REJECTED_KB_TO_CATALOG_PAIRS.length, 8);
  for (const rejected of REJECTED_KB_TO_CATALOG_PAIRS) {
    assert.equal(getValidatedKbPair(rejected.kbId), null, `${rejected.kbId} voltou a ser prescritível`);
    assert.equal(resolveEnginePick(rejected.catalogId), null, `${rejected.catalogId} voltou a resolver`);
  }
  // E os 11 pares válidos resolvem com equipamento do catálogo.
  for (const [kbId, catalogId] of Object.entries(KB_TO_CATALOG_ID)) {
    const pair = getValidatedKbPair(kbId);
    assert.ok(pair, `${kbId} deveria ser par válido`);
    assert.equal(pair.catalogId, catalogId);
    assert.equal(pair.gutoEquipment, catalogEquipmentToGutoType(pair.catalog));
  }
});

test('FIX-3: fonte única — o equipamento que o motor enxerga é o do catálogo pareado, nunca o da KB', () => {
  const { entries } = buildRoutineEngineCatalogue();
  assert.equal(entries.length, 11);
  for (const entry of entries) {
    const fromCatalog = catalogEquipmentToGutoType(entry.catalog);
    assert.ok(fromCatalog, `${entry.catalogId} sem tradução de equipamento`);
    assert.equal(entry.gutoEquipment, fromCatalog);
    assert.equal(entry.exercise.equipment, ENGINE_EQUIPMENT_BY_GUTO[fromCatalog as string]);
  }
});

test('FIX-4: sem preenchimento artificial — semana abaixo de 12 é adotada e registrada, sem repetição nem exercício sem demonstração', () => {
  // Academia, 2 dias: o motor rende 10 registros (< 12). Antes da
  // correção, a semana seria descartada pelo piso e a organização
  // preencheria; agora ela é adotada com poolLimited registrado.
  const twoDays = buildPersonalizedWeeklyPlan({
    calibration: calibration({ trainingDaysPerWeek: 2 }),
    objective: 'hipertrofia',
  });
  assert.equal(twoDays.generation?.decidedBy, 'routine-engine');
  assert.equal(twoDays.generation?.weekExerciseTotal, 10);
  assert.equal(twoDays.generation?.poolLimited, true);

  // Casa sem equipamentos: 8 registros, todos com demonstração
  // oficial, nenhum repetido dentro da sessão.
  const home = buildPersonalizedWeeklyPlan({
    calibration: calibration({ trainingLocation: 'casa, sem equipamentos', trainingDaysPerWeek: 3 }),
    objective: 'recomposicao',
  });
  assert.equal(home.generation?.weekExerciseTotal, 8);
  assert.equal(home.generation?.poolLimited, true);
  for (const day of home.days) {
    if (day.isRestDay) continue;
    const kbIds = day.exercises.map((e) => e.kbId);
    assert.equal(new Set(kbIds).size, kbIds.length, `${day.title} repete exercício como preenchimento`);
    for (const ex of day.exercises) {
      assert.ok(ex.catalogId, `${ex.name} sem demonstração oficial`);
      assert.equal(ex.equipment, 'peso_corporal');
    }
  }
});
