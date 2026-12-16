import test from 'node:test';
import assert from 'node:assert/strict';
import { createCleanOnboardingState } from './guto-seed';
import { applyInitialCalibration, completeActivationPacto, completeOfficialDailyMission } from './guto-engine';
import { getPhase2Copy } from './guto-i18n';
import type { GutoState } from './guto-types';

// CONTR-07 (auditoria sobre 7896d20): a JourneyView decidia o estado do dia
// por validatedWorkoutDates.includes(date) — binário — embora o motor
// registre os desfechos PARTIAL e INTERRUPTED da missão de treino. A tela
// agora lê a missão oficial do dia; este teste fixa o contrato da fonte
// (a missão existe com o status certo e a data NÃO está nos validados) e
// as cópias dos novos estados nas três línguas.

function makeState(): GutoState {
  let state = createCleanOnboardingState({ dateIso: '2026-12-14', partnerName: 'Test' });
  state = applyInitialCalibration(
    state,
    { ...state.activation.calibration, country: 'Brasil', city: 'São Paulo', weightKg: 70 },
    'recomposicao',
  );
  return completeActivationPacto(state);
}

test('CONTR-07: treino parcial gera missão PARTIAL fora dos validados', () => {
  const state = makeState();
  const out = completeOfficialDailyMission(state, { type: 'WORKOUT', outcome: 'partial' });
  const mission = (out.nextState.dailyMissions ?? []).find(
    (m) => m.operationalDay === state.activeDate && m.type === 'WORKOUT',
  );
  assert.equal(mission?.status, 'PARTIAL');
  assert.equal(out.nextState.validatedWorkoutDates.includes(state.activeDate), false);
});

test('CONTR-07: treino interrompido gera missão INTERRUPTED fora dos validados', () => {
  const state = makeState();
  const out = completeOfficialDailyMission(state, { type: 'WORKOUT', outcome: 'interrupted' });
  const mission = (out.nextState.dailyMissions ?? []).find(
    (m) => m.operationalDay === state.activeDate && m.type === 'WORKOUT',
  );
  assert.equal(mission?.status, 'INTERRUPTED');
  assert.equal(out.nextState.validatedWorkoutDates.includes(state.activeDate), false);
});

test('CONTR-07: as cópias de parcial/interrompido existem em PT/IT/EN', () => {
  for (const lang of ['pt-BR', 'it-IT', 'en-US'] as const) {
    const copy = getPhase2Copy(lang);
    assert.ok(copy.journeyDayPartial.length > 0, lang);
    assert.ok(copy.journeyDayInterrupted.length > 0, lang);
    assert.notEqual(copy.journeyDayPartial, copy.journeyDayPending, lang);
    assert.notEqual(copy.journeyDayInterrupted, copy.journeyDayPending, lang);
  }
});
