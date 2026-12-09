import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveCatalogMediaForSessionExercise } from './guto-exercise-catalog';

test('P1 media: legacy persisted supino resolves to the official verified video', () => {
  const legacy = resolveCatalogMediaForSessionExercise({
    kbId: 'supino_reto_barra',
    name: 'Supino reto com barra',
  });
  assert.ok(legacy);
  assert.equal(legacy.entry.id, 'supino_reto');
  assert.equal(legacy.videoUrl, '/exercise/visuals/peito/supino_reto.mp4');
  assert.equal(legacy.hasPhysicalMedia, true);
});

test('P1 media: catalogId, hyphenated kbId and name-only refs resolve to the same official entry', () => {
  for (const ref of [
    { catalogId: 'supino_reto' },
    { kbId: 'supino-reto-barra' },
    { name: 'Supino reto com barra' },
    { name: 'Supino reto' },
  ]) {
    const resolved = resolveCatalogMediaForSessionExercise(ref);
    assert.ok(resolved, JSON.stringify(ref));
    assert.equal(resolved.entry.id, 'supino_reto', JSON.stringify(ref));
    assert.equal(resolved.hasPhysicalMedia, true, JSON.stringify(ref));
  }
});

test('P1 media: unverified or unknown exercises never resolve to fabricated media', () => {
  const unknown = resolveCatalogMediaForSessionExercise({
    kbId: 'exercicio-inventado-xyz',
    name: 'Exercício Inventado XYZ',
  });
  assert.equal(unknown, null);

  const unverified = resolveCatalogMediaForSessionExercise(
    { catalogId: 'supino_reto' },
    { mediaVerifier: () => false },
  );
  assert.ok(unverified);
  assert.equal(unverified.hasPhysicalMedia, false);
});
