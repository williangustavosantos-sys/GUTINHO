import test from 'node:test';
import assert from 'node:assert/strict';

import {
  quickLogInitialMacroFields,
  suggestQuickLogMacros,
} from './guto-diet-quick-log';

// Regression guard for the P5 defect: the quick-log form was born with
// fixed example macros (520/42/54/14) and every unedited log inherited
// them (an apple was recorded as 520 kcal / 42 g protein).

test('quick-log initial macro fields are empty, never the old example values', () => {
  const fields = quickLogInitialMacroFields();
  assert.deepEqual(fields, { calories: '', protein: '', carbs: '', fat: '' });
  assert.notEqual(fields.calories, '520');
  assert.notEqual(fields.protein, '42');
  assert.notEqual(fields.carbs, '54');
  assert.notEqual(fields.fat, '14');
});

test('suggestion for "maçã" comes from the catalog x typical portion (140 g)', () => {
  const suggestion = suggestQuickLogMacros('maçã');
  assert.ok(suggestion);
  // Catalog: apple 52 kcal / 0.3 g protein per 100 g, typicalGrams 140.
  assert.equal(suggestion.foodId, 'apple');
  assert.equal(suggestion.grams, 140);
  assert.ok(Math.abs(suggestion.calories - 73) <= 1);
  assert.ok(suggestion.proteinGrams < 1);
  assert.equal(suggestion.fields.calories, String(suggestion.calories));
});

test('suggestion for "1 maçã" is one unit x typical portion', () => {
  const bare = suggestQuickLogMacros('maçã');
  const oneUnit = suggestQuickLogMacros('1 maçã');
  assert.ok(bare);
  assert.ok(oneUnit);
  assert.equal(oneUnit.grams, bare.grams);
  assert.ok(Math.abs(oneUnit.calories - 73) <= 1);
  assert.ok(oneUnit.proteinGrams < 1);
});

test('unknown food returns null — no invented macros', () => {
  assert.equal(suggestQuickLogMacros('alimento inexistente xyz'), null);
  assert.equal(suggestQuickLogMacros(''), null);
});

test('explicit grams in the text are respected (200 g = 2 x 100 g)', () => {
  const hundred = suggestQuickLogMacros('100g de frango');
  const twoHundred = suggestQuickLogMacros('200g de frango');
  assert.ok(hundred);
  assert.ok(twoHundred);
  assert.equal(hundred.foodId, 'chicken_breast');
  assert.equal(twoHundred.foodId, 'chicken_breast');
  assert.equal(hundred.grams, 100);
  assert.equal(twoHundred.grams, 200);
  assert.equal(twoHundred.calories, hundred.calories * 2);
  assert.equal(twoHundred.proteinGrams, hundred.proteinGrams * 2);
});
