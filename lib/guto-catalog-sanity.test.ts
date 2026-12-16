import test from 'node:test';
import assert from 'node:assert/strict';
import { IMPORTED_FOOD_CATALOG } from './guto-food-catalog-imported';

// Missão Beta 1 (Est.2): o catálogo importado do USDA (CC0) não pode voltar a
// carregar kJ como kcal nem glúten universalmente falso.

test('Nenhum item importado passa de 900 kcal/100g (teto físico de alimento)', () => {
  const worst = IMPORTED_FOOD_CATALOG.reduce(
    (acc, f) => Math.max(acc, f.nutritionPer100g.calories),
    0,
  );
  assert.ok(worst <= 900, `item com ${worst} kcal/100g — corrupção de unidade (kJ como kcal)`);
  assert.ok(IMPORTED_FOOD_CATALOG.length >= 300, 'catálogo importado não pode encolher drasticamente');
});

test('Hummus comercial tem energia de kcal real (229), não o valor em kJ (960)', () => {
  const hummus = IMPORTED_FOOD_CATALOG.find((f) => f.id === 'usda_hummus_commercial');
  assert.ok(hummus, 'hummus deve existir no catálogo');
  assert.equal(hummus.nutritionPer100g.calories, 229);
});

test('containsGluten é inferido: itens de trigo/pão/massa marcados, não tudo falso', () => {
  const withGluten = IMPORTED_FOOD_CATALOG.filter((f) => f.dietaryProperties.containsGluten);
  assert.ok(withGluten.length >= 10, `só ${withGluten.length} itens com glúten — inferência quebrada`);
  const flour = IMPORTED_FOOD_CATALOG.find((f) => /flour|wheat/i.test(f.id));
  if (flour) assert.equal(flour.dietaryProperties.containsGluten, true);
});
