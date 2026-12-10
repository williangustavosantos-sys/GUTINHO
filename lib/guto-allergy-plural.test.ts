import test from 'node:test';
import assert from 'node:assert/strict';
import { parseNaoComoRestrictions } from './guto-memory';

test('plural allergy declarations keep allergy classification and safety hold PT/IT/EN', () => {
  for (const input of ['Alergias: ovo, leite', 'Allergie: uova, latte', 'Allergies: eggs, milk', 'somos alérgicos a ovo']) {
    const items = parseNaoComoRestrictions(input);
    assert.ok(items.length > 0, input);
    for (const item of items) {
      assert.equal(item.classification, 'allergy', input);
      assert.equal(item.protectiveSafetyHold, true, input);
    }
  }
});

test('no-allergy statements in plural produce no restrictions PT/IT/EN', () => {
  for (const input of ['sem alergias', 'senza allergie', 'no allergies']) {
    assert.deepEqual(parseNaoComoRestrictions(input), [], input);
  }
});
