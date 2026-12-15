import test from 'node:test';
import assert from 'node:assert/strict';

import {
  isCustomExercisePlaceholderVideoUrl,
  validateCustomExerciseSubmission,
} from './guto-custom-exercise-validation';

// Regression guard: the Studio custom-exercise form was born with example
// values (placeholder MP4 path, 18 s, 4.5 MB, 720p) and persisted them as
// real data when the coach did not edit the fields.

const valid = {
  name: 'Supino inclinado com halteres',
  muscleGroup: 'peito',
  videoUrl: '/exercise/visuals/custom/supino-inclinado-halteres.mp4',
  durationSec: 18,
  fileSizeMb: 4.5,
  resolutionHeight: 720,
  hasAudio: false,
};

test('valid real submission passes', () => {
  assert.equal(validateCustomExerciseSubmission(valid), null);
});

test('empty fields are rejected (form starts empty, never with examples)', () => {
  assert.ok(validateCustomExerciseSubmission({ ...valid, videoUrl: '' }));
  // Empty numeric inputs parse to 0 / NaN and must never be persisted.
  assert.ok(validateCustomExerciseSubmission({ ...valid, durationSec: Number('') }));
  assert.ok(validateCustomExerciseSubmission({ ...valid, durationSec: Number('abc') }));
  assert.ok(validateCustomExerciseSubmission({ ...valid, fileSizeMb: 0 }));
  assert.ok(validateCustomExerciseSubmission({ ...valid, resolutionHeight: 0 }));
});

test('placeholder/example video path is rejected', () => {
  assert.equal(isCustomExercisePlaceholderVideoUrl('/exercise/visuals/custom/meu-exercicio.mp4'), true);
  assert.ok(validateCustomExerciseSubmission({ ...valid, videoUrl: '/exercise/visuals/custom/meu-exercicio.mp4' }));
  assert.ok(validateCustomExerciseSubmission({ ...valid, videoUrl: '/exercise/visuals/custom/ex.mp4' }));
});

test('out-of-range numbers and audio are rejected', () => {
  assert.ok(validateCustomExerciseSubmission({ ...valid, durationSec: 31 }));
  assert.ok(validateCustomExerciseSubmission({ ...valid, fileSizeMb: 12.1 }));
  assert.ok(validateCustomExerciseSubmission({ ...valid, resolutionHeight: 1080 }));
  assert.ok(validateCustomExerciseSubmission({ ...valid, videoUrl: '/exercise/visuals/custom/clip.mov' }));
  assert.ok(validateCustomExerciseSubmission({ ...valid, hasAudio: true }));
});
