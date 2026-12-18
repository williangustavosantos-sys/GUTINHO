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
//
// ENRIQUECIMENTO (fundador, 2026-12-18): o catálogo de 89 foi
// enriquecido com a biblioteca OpenGym (71 correspondências auditadas)
// e o requisito de par KB para prescrever foi ABOLIDO. Os testes FIX-*
// foram migrados registrando o motivo: a rejeição é do PAR (a
// correspondência falsa), não do exercício do catálogo — perdigueiro e
// hip thrust com barra hoje prescrevem COMO ELES MESMOS, com
// identidade e demonstração próprias; o que o fundador flagrou
// (equipamento errado para o ambiente) continua provado impossível.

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
  // Migração registrada (enriquecimento): 'perdigueiro' e
  // 'supino_inclinado_halter' SAÍRAM desta lista — não porque o par
  // falso tenha voltado (FIX-2 prova que não voltou), mas porque os
  // exercícios do catálogo ganharam identidade OpenGym própria:
  // perdigueiro é peso corporal (pode aparecer como core, como ele
  // mesmo) e o supino inclinado É com halteres. O que continua
  // proibido é o que o fundador flagrou: exercício cujo equipamento
  // (o do catálogo) o usuário não tem, ou sem correspondência.
  // Migração (rodada final, 2026-12-18): 'elevacao_lateral_halter_sentado'
  // sai da lista pelo MESMO motivo — o registro é um exercício com
  // halteres e identidade própria, e o programador (Workout Splits) o
  // seleciona COMO ELE MESMO a partir do catálogo unificado; o que
  // segue proibido é ele entrar como o par rejeitado do cabo
  // (elevacao-lateral-cabo), provado impossível em FIX-2.
  const forbiddenCatalogIds = [
    'posterior_maquina',
    'elevacao_quadril_barra_solo',
    'remada_cavalinho',
    'puxada_frente',
    'remada_neutra_maquina',
  ];
  for (const seed of ['user-a', 'user-b', 'user-c', 'atleta-1', 'atleta-2']) {
    const plan = buildPersonalizedWeeklyPlan({
      calibration: dumbbellOnly,
      objective: 'hipertrofia',
      language: 'pt-BR',
      seed,
    });
    // Migração (rodada final, 2026-12-18): quem decide o plano só com
    // halteres agora é o Workout Splits (verificado nas 5 seeds); as
    // proibições abaixo — o contrato do caso do fundador — não mudaram.
    assert.equal(plan.generation?.decidedBy, 'workout-splits');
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

test('FIX-2: pares rejeitados não voltam como PAR em nenhum caminho — exercício do catálogo só resolve como ele mesmo', () => {
  assert.equal(Object.keys(KB_TO_CATALOG_ID).length, 11);
  assert.equal(REJECTED_KB_TO_CATALOG_PAIRS.length, 8);
  for (const rejected of REJECTED_KB_TO_CATALOG_PAIRS) {
    assert.equal(getValidatedKbPair(rejected.kbId), null, `${rejected.kbId} voltou a ser prescritível como par`);
  }
  // Sem correspondência OpenGym auditada, o exercício NÃO resolve para
  // prescrição (posterior_maquina: posição não verificável;
  // remada_cavalinho: a fonte não tem a remada T bilateral do vídeo).
  assert.equal(resolveEnginePick('posterior_maquina'), null, 'posterior máquina voltou a resolver');
  assert.equal(resolveEnginePick('remada_cavalinho'), null, 'remada cavalinho voltou a resolver');
  // Perdigueiro e hip thrust com barra resolvem COMO ELES MESMOS
  // (identidade OpenGym própria), sem o kbId do par rejeitado.
  const birdDog = resolveEnginePick('perdigueiro');
  assert.ok(birdDog, 'perdigueiro é prescritível como ele mesmo');
  assert.equal(birdDog.kbId, undefined, 'perdigueiro NÃO é Pallof press');
  const hipThrust = resolveEnginePick('elevacao_quadril_barra_solo');
  assert.ok(hipThrust, 'hip thrust com barra é prescritível como ele mesmo');
  assert.equal(hipThrust.kbId, undefined, 'hip thrust com barra NÃO é ponte corporal');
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
  assert.equal(entries.length, 68);
  for (const entry of entries) {
    const fromCatalog = catalogEquipmentToGutoType(entry.catalog);
    assert.ok(fromCatalog, `${entry.catalogId} sem tradução de equipamento`);
    assert.equal(entry.gutoEquipment, fromCatalog);
    assert.equal(entry.exercise.equipment, ENGINE_EQUIPMENT_BY_GUTO[fromCatalog as string]);
  }
});

test('FIX-4: sem preenchimento artificial — semana abaixo de 12 é adotada e registrada, sem repetição nem exercício sem demonstração', () => {
  // Academia, 2 dias: na era do RE a semana reprovava na coerência de
  // foco e a organização compunha 10 registros. Migração (rodada
  // final, 2026-12-18): o programador (Workout Splits) decide — 14
  // registros com o foco completo, sem preenchimento artificial. A
  // contraprova do "adotar abaixo de 12 sem preencher" segue viva no
  // caso de casa, logo abaixo.
  const twoDays = buildPersonalizedWeeklyPlan({
    calibration: calibration({ trainingDaysPerWeek: 2 }),
    objective: 'hipertrofia',
  });
  assert.equal(twoDays.generation?.decidedBy, 'workout-splits');
  assert.equal(twoDays.generation?.weekExerciseTotal, 14);
  assert.equal(twoDays.generation?.poolLimited, false);
  assert.equal(twoDays.generation?.focusCoverage?.complete, true);

  // Casa sem equipamentos: 6 registros em 2 dias reais (o dia de
  // superiores colapsa — só a flexão preencheria), todos com
  // demonstração oficial, nenhum repetido dentro da sessão, e a
  // lacuna de costas registrada em focusCoverage em vez de disfarçada.
  const home = buildPersonalizedWeeklyPlan({
    calibration: calibration({ trainingLocation: 'casa, sem equipamentos', trainingDaysPerWeek: 3 }),
    objective: 'recomposicao',
  });
  assert.equal(home.generation?.weekExerciseTotal, 6);
  assert.equal(home.generation?.poolLimited, true);
  assert.equal(home.generation?.focusCoverage?.complete, false);
  for (const day of home.days) {
    if (day.isRestDay) continue;
    const catalogIds = day.exercises.map((e) => e.catalogId);
    assert.equal(new Set(catalogIds).size, catalogIds.length, `${day.title} repete exercício como preenchimento`);
    for (const ex of day.exercises) {
      assert.ok(ex.catalogId, `${ex.name} sem demonstração oficial`);
      assert.equal(ex.equipment, 'peso_corporal');
    }
  }
});
