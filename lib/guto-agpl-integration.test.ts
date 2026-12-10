import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  UNIFIED_FOOD_CATALOG,
  filterUnifiedCatalogByFacts,
  generateFullDayPlanWithHighs,
  solveNutritionWithHighs,
  validateDietPlanAgainstRestrictions,
  calculateNutritionTargetV2,
} from './guto-highs-nutrition';
import { IMPORTED_FOOD_CATALOG } from './guto-food-catalog-imported';
import {
  loadLocalizedImportedExercises,
  searchImportedExercises,
  listImportedRoutines,
  instantiateImportedRoutine,
  openNutritionSuggestTargets,
  OPENGYM_PROGRESSION_POLICIES,
} from './guto-agpl-modules';
import { createCleanOnboardingState } from './guto-seed';
import { executeGutoCapability } from './guto-capabilities';
import type { GutoState } from './guto-types';

const TARGET = {
  bmr: 1650,
  activityFactor: 1.55,
  tdee: 2550,
  calories: { min: 1840, target: 2000, max: 2160 },
  proteinGrams: { min: 110, target: 120, max: 135 },
  carbsGrams: { min: 195, target: 220, max: 245 },
  fatGrams: { min: 48, target: 60, max: 72 },
  fiberGrams: { min: 22, target: 28 },
};

function makeState(): GutoState {
  const base = createCleanOnboardingState({
    partnerName: 'Teste Integração',
    language: 'pt-BR',
    dateIso: '2026-12-10',
  });
  return {
    ...base,
    revision: 5,
    duoName: 'GUTO & Teste',
    activation: { ...base.activation, completed: true },
    pacto: { signedAt: '2026-12-10', statement: 'Pacto oficial', active: true },
  };
}

test('base alimentar completa do OpenNutrition está no catálogo unificado oficial', () => {
  assert.ok(IMPORTED_FOOD_CATALOG.length >= 300, `importados: ${IMPORTED_FOOD_CATALOG.length}`);
  assert.equal(UNIFIED_FOOD_CATALOG.length, 29 + IMPORTED_FOOD_CATALOG.length);
  const ids = new Set(UNIFIED_FOOD_CATALOG.map((f) => f.id));
  assert.equal(ids.size, UNIFIED_FOOD_CATALOG.length, 'ids únicos');
  for (const f of IMPORTED_FOOD_CATALOG) {
    assert.ok(f.sourceRecordId.length > 0, f.id);
    assert.ok(f.nutritionPer100g.calories > 0, f.id);
  }
});

test('NÃO COMO governa os alimentos importados (amendoim PT/IT/EN, glúten)', () => {
  for (const restriction of ['alergia a amendoim', 'allergia alle arachidi', 'peanut allergy']) {
    const admitted = filterUnifiedCatalogByFacts(UNIFIED_FOOD_CATALOG, [restriction]);
    // FAIL-CLOSED: a base importada não tem dado de alérgeno na fonte;
    // ausência de informação não comprova segurança. Com alergia clínica
    // registrada, importado não é admitido — só o curado verificado.
    assert.ok(
      admitted.every((f) => !f.id.startsWith('usda_')),
      `importado admitido sob alergia: ${restriction}`,
    );
    assert.ok(admitted.length >= 20, 'catálogo curado verificado continua utilizável');
    assert.ok(
      admitted.every(
        (f) =>
          !f.dietaryProperties.containsPeanut &&
          !/peanut|arachidi|amendoim/i.test(f.namesByLanguage['en-US']),
      ),
      restriction,
    );
  }
  // Sem alergia registrada, a base importada segue utilizável: a exclusão
  // nominal de um alimento não bloqueia os demais importados.
  const nominal = filterUnifiedCatalogByFacts(UNIFIED_FOOD_CATALOG, ['chocolate']);
  assert.ok(nominal.length > 200, 'catálogo importado utilizável sem alergia');
  const glutenFree = filterUnifiedCatalogByFacts(UNIFIED_FOOD_CATALOG, ['gluten']);
  assert.ok(glutenFree.every((f) => f.dietaryProperties.strictGlutenFreeEligible));
});

test('motor de dieta gera plano válido sobre a base expandida e resolve só com importados', async () => {
  const solved = await generateFullDayPlanWithHighs({
    target: TARGET,
    restrictionsAndExclusions: ['frango'],
    language: 'pt-BR',
  });
  assert.equal(solved.ok, true);
  assert.ok(solved.slots.length > 0);
  const check = validateDietPlanAgainstRestrictions(solved.slots, ['frango']);
  assert.equal(check.valid, true, JSON.stringify(check.violations));

  const importedOnly = filterUnifiedCatalogByFacts(IMPORTED_FOOD_CATALOG, ['frango']);
  const lp = await solveNutritionWithHighs({
    mode: 'INITIAL',
    foods: importedOnly,
    target: {
      calories: TARGET.calories,
      proteinGrams: TARGET.proteinGrams,
      carbsGrams: TARGET.carbsGrams,
      fatGrams: TARGET.fatGrams,
      fiberGrams: { min: 15 },
    },
  });
  assert.ok(lp.status === 'OPTIMAL' || lp.status === 'FEASIBLE', lp.status);
  assert.ok(lp.foods.length > 0 && lp.foods.every((x) => x.item.id.startsWith('usda_')));
  assert.ok(Math.abs(lp.totals.calories - 2000) <= 200, `kcal=${lp.totals.calories}`);
});

test('módulo de metas do OpenNutrition original executa e é coerente com o do GUTO', () => {
  const on = openNutritionSuggestTargets({
    goal: 'maintain',
    sex: 'male',
    birthYear: 1995,
    heightCm: 178,
    weightKg: 80,
    everyday: 'mixed',
    trainingDays: 3,
  });
  assert.ok(on.energy > 1800 && on.energy < 3400, `ON kcal=${on.energy}`);
  assert.ok(on.protein > 80, `ON protein=${on.protein}`);
  const guto = calculateNutritionTargetV2({
    sex: 'masculino',
    age: 31,
    weightKg: 80,
    heightCm: 178,
    weeklyFrequency: 3,
    objective: 'recomposicao',
  });
  const gutoKcal = guto.calories.target;
  assert.ok(Math.abs(on.energy - gutoKcal) / gutoKcal < 0.3, `ON=${on.energy} GUTO=${gutoKcal}`);
});

test('catálogo OpenGym localizado: variantes resolvidas, pt-BR/it reais', () => {
  const all = loadLocalizedImportedExercises();
  assert.ok(all.length >= 5600, `localizados: ${all.length}`);
  assert.ok(all.every((e) => e.name.length > 0), 'nenhum stub cru sem nome');
  const calf = all.find((e) => e.sourceId === '1000');
  assert.ok(calf, 'exercício 1000 existe');
  assert.ok(/panturrilha/i.test(calf!.namesByLanguage['pt-BR']), calf!.namesByLanguage['pt-BR']);
  assert.ok(calf!.instructionsByLanguage['pt-BR'].length > 0);
  assert.ok(calf!.instructionsByLanguage['it-IT'].length > 0);
  assert.equal(calf!.media, 'none');
  const chest = searchImportedExercises({ muscleGroup: 'chest', limit: 50 });
  assert.ok(chest.length > 0 && chest.every((e) => e.bodyPart === 'chest'));
});

test('Dupla usa o importado de verdade: busca e rotina pelas capacidades oficiais', () => {
  const state = makeState();
  const search = executeGutoCapability(state, 'lookup_exercise_catalog', {
    query: 'panturrilha',
    limit: 5,
  });
  assert.equal(search.result.ok, true);
  const imported = (search.result.data as { importedExercises: Array<{ instructions: string[] }> })
    .importedExercises;
  assert.ok(imported.length > 0, 'busca retornou exercícios importados');
  assert.ok(imported[0].instructions.length > 0, 'com instruções localizadas');

  const list = executeGutoCapability(state, 'get_imported_routine', {});
  assert.equal(list.result.ok, true);
  const routines = (list.result.data as { routines: unknown[] }).routines;
  assert.ok(routines.length >= 13, `rotinas: ${routines.length}`);

  const routine = executeGutoCapability(state, 'get_imported_routine', {
    routineId: 'linear-strength',
  });
  assert.equal(routine.result.ok, true);
  const data = routine.result.data as {
    routine: { sessions: Array<{ exercises: unknown[] }>; unresolvedIds: string[] };
  };
  assert.equal(data.routine.unresolvedIds.length, 0);
  const total = data.routine.sessions.reduce((acc, s) => acc + s.exercises.length, 0);
  assert.equal(total, 6, 'linear-strength resolve 6 exercícios');
});

test('rotinas importadas instanciam direto pelo adaptador e políticas estão registradas', () => {
  const r = instantiateImportedRoutine('ppl-six-days');
  assert.ok(r && r.sessions.length > 0);
  assert.ok(r!.sessions.every((s) => s.exercises.length > 0));
  assert.equal(OPENGYM_PROGRESSION_POLICIES.length, 10);
  assert.ok(OPENGYM_PROGRESSION_POLICIES.includes('double'));
  assert.ok(listImportedRoutines().filter((x) => x.hasSessions).length >= 13);
});

