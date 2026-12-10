import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import {
  AGPL_MODULES,
  admitImportedFoods,
  loadImportedExerciseCatalogue,
} from './guto-agpl-modules';
import { UNIFIED_FOOD_CATALOG } from './guto-highs-nutrition';

test('módulos AGPL vendorizados com licença e atribuição presentes', () => {
  for (const m of AGPL_MODULES) {
    assert.ok(existsSync(`${m.path}/LICENSE`), `${m.id} LICENSE`);
    assert.ok(existsSync(`${m.path}/NOTICE.md`), `${m.id} NOTICE`);
  }
  assert.ok(existsSync('LICENSE'));
  assert.ok(existsSync('NOTICE.md'));
});

test('catálogo de exercícios importado carrega texto sem mídia restrita', () => {
  const catalogue = loadImportedExerciseCatalogue();
  assert.ok(catalogue.length > 1000, `catálogo: ${catalogue.length}`);
  assert.ok(catalogue[0].name.length > 0);
});

test('NÃO COMO exclui alimento importado com alergia nos três idiomas', () => {
  for (const restriction of ['alergia a amendoim', 'allergia alle arachidi', 'peanut allergy']) {
    const admitted = admitImportedFoods(UNIFIED_FOOD_CATALOG, [restriction]);
    assert.ok(
      admitted.every((f) => !f.dietaryProperties.containsPeanut),
      restriction,
    );
  }
});
