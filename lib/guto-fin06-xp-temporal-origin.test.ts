import test from 'node:test';
import assert from 'node:assert/strict';
import { createInitialGutoState } from './guto-seed';
import {
  classifyXpDebits,
  recoverUndueXpDebits,
  stampReadinessConfirmation,
  updateCalibrationProfileAndReevaluate,
} from './guto-engine';
import type { DailyMissionState, GutoState } from './guto-types';

// FIN-6 (vistoria longitudinal sobre 48869ad): os campos temporais do
// classificador de débitos de XP (physicalConfirmedAt/foodConfirmedAt)
// não eram escritos por nenhum código de produção — existiam só no tipo
// e em fixtures. Sem origem oficial verificável, nenhuma janela temporal
// sustenta veredito. Correção: toda escrita oficial de safetyReadiness
// carimba a confirmação; a recuperação preserva o ledger e nunca vira
// mérito (missão protegida, não concluída).

test('FIN-6: carimbo nasce na confirmação oficial, persiste e limpa ao re-pendenciar', () => {
  const t1 = '2026-12-10T09:00:00.000Z';
  const t2 = '2026-12-12T09:00:00.000Z';
  const stamped = stampReadinessConfirmation(
    { physical: 'pending_confirmation', food: 'pending_confirmation' },
    { physical: 'confirmed', food: 'pending_confirmation' },
    t1,
  );
  assert.equal(stamped.physicalConfirmedAt, t1, 'transição para confirmado carimba o instante oficial');
  assert.equal(stamped.foodConfirmedAt, undefined);
  const kept = stampReadinessConfirmation(stamped, { physical: 'confirmed', food: 'pending_confirmation' }, t2);
  assert.equal(kept.physicalConfirmedAt, t1, 'confirmação contínua preserva a origem');
  const repended = stampReadinessConfirmation(kept, { physical: 'pending_confirmation', food: 'pending_confirmation' }, t2);
  assert.equal(repended.physicalConfirmedAt, undefined, 'voltar a pendente limpa a fronteira — sem janela inventada');
  const restamped = stampReadinessConfirmation(repended, { physical: 'confirmed', food: 'pending_confirmation' }, t2);
  assert.equal(restamped.physicalConfirmedAt, t2, 'nova confirmação após pendência carimba o novo instante');
});

test('FIN-6: o fluxo oficial de confirmação grava a origem no estado', () => {
  const before = Date.now();
  const s0 = createInitialGutoState('2026-12-16');
  const pending: GutoState = {
    ...s0,
    safetyReadiness: { physical: 'pending_confirmation', food: 'pending_confirmation' },
  };
  const nextState = updateCalibrationProfileAndReevaluate(pending, { confirmPhysicalReadiness: true }, {});
  assert.equal(nextState.safetyReadiness?.physical, 'confirmed');
  const stamp = nextState.safetyReadiness?.physicalConfirmedAt;
  assert.ok(stamp, 'a confirmação oficial deixa origem verificável no estado');
  const stampMs = Date.parse(stamp as string);
  assert.ok(
    stampMs >= before - 1000 && stampMs <= Date.now() + 1000,
    'o carimbo é o instante oficial da confirmação (relógio do servidor), não um valor inventado',
  );
});

function mission(over: Partial<DailyMissionState>): DailyMissionState {
  return {
    id: 'm-fin06',
    type: 'HYDRATION',
    label: 'Hidratação',
    description: '',
    target: 2000,
    unit: 'ml',
    xpReward: 10,
    status: 'FAILED',
    xpDelta: -15,
    operationalDay: '2026-12-11',
    progress: 0,
    ...over,
  } as DailyMissionState;
}

test('FIN-6: sem carimbo oficial não há veredito temporal; com carimbo, a janela vale', () => {
  const base = createInitialGutoState('2026-12-16');
  const debit = mission({});
  const legacy: GutoState = {
    ...base,
    activeDate: '2026-12-16',
    dailyMissions: [debit],
    recentDailyMissions: [debit],
    waterByDate: {},
    mealsByDate: {},
    // Legado: confirmado sem carimbo — origem não verificável.
    safetyReadiness: { physical: 'confirmed', food: 'confirmed' },
  };
  const [legacyVerdict] = classifyXpDebits(legacy);
  assert.equal(legacyVerdict.verdict, 'indeterminate', 'sem origem oficial, o classificador não condena nem absolve');

  const stampedState: GutoState = {
    ...legacy,
    safetyReadiness: {
      physical: 'confirmed',
      food: 'confirmed',
      physicalConfirmedAt: '2026-12-12T09:00:00.000Z',
      foodConfirmedAt: '2026-12-12T09:05:00.000Z',
    },
  };
  const [stampedVerdict] = classifyXpDebits(stampedState);
  assert.equal(stampedVerdict.verdict, 'provably_undue', 'débito anterior ao carimbo, sem nenhum engajamento: janela oficial comprova');

  // Recuperação preserva o ledger e NÃO cria mérito: protegida, não concluída.
  const { nextState, recovered } = recoverUndueXpDebits(stampedState);
  assert.equal(recovered.length, 1);
  const after = nextState.dailyMissions.find((m) => m.id === 'm-fin06');
  assert.equal(after?.status, 'PROTECTED');
  assert.equal(after?.xpDelta, 0);
  assert.match(after?.protectedReason ?? '', /-15/, 'o valor original fica registrado no histórico');
  assert.equal(
    nextState.dailyMissions.some((m) => m.status === 'COMPLETED'),
    false,
    'restituição nunca vira mérito novo',
  );
  assert.equal(nextState.xpTotal, stampedState.xpTotal + 15, 'o crédito é só a reversão do débito');
});
