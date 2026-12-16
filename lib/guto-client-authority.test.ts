import test from 'node:test';
import assert from 'node:assert/strict';
import { operationalDayKey } from './guto-time-and-bond';
import { createCleanOnboardingState } from './guto-seed';

// Est.3 — Autoridade única: sem fuso fixo disfarçado de padrão e sem
// cidade/país inventados no nascimento da Dupla.

test('sem timezone informado, o dia operacional usa UTC (nunca America/Sao_Paulo fixo)', () => {
  // 2026-06-01T05:30Z: em UTC já passou do corte 04:00 → dia 01/06.
  // Em America/Sao_Paulo seriam 02:30 → dia operacional 31/05.
  const instant = new Date('2026-06-01T05:30:00.000Z');
  assert.equal(operationalDayKey(instant, undefined), '2026-06-01');
  assert.equal(operationalDayKey(instant, 'America/Sao_Paulo'), '2026-05-31');
  assert.equal(operationalDayKey(instant, 'Europe/Rome'), '2026-06-01');
  // Timezone inválido também cai no neutro UTC, não num fuso de um país.
  assert.equal(operationalDayKey(instant, 'Fuso/Invalido'), '2026-06-01');
});

test('Dupla nova nasce sem cidade/país presumidos pelo idioma', () => {
  for (const language of ['pt-BR', 'it-IT', 'en-US'] as const) {
    const state = createCleanOnboardingState({ language });
    assert.equal(state.activation.calibration.city, '', `cidade vazia (${language})`);
    assert.equal(state.activation.calibration.country, '', `país vazio (${language})`);
    assert.equal(state.timezone, undefined, 'sem timezone até a calibragem real');
  }
  const informed = createCleanOnboardingState({ city: 'Milano', country: 'Italia' });
  assert.equal(informed.activation.calibration.city, 'Milano');
  assert.equal(informed.activation.calibration.country, 'Italia');
});
