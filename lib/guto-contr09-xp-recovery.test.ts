import test from 'node:test';
import assert from 'node:assert/strict';
import { createCleanOnboardingState } from './guto-seed';
import {
  applyInitialCalibration,
  completeActivationPacto,
  classifyXpDebits,
  detectUndueXpDebits,
  recoverUndueXpDebits,
} from './guto-engine';
import type { GutoState } from './guto-types';

// CONTR-09 (item 9 do fundador): débitos de XP cobrados por missões
// inacessíveis atrás do portão de segurança (superfície de missões
// substituída pela tela, antes da correção DOT-02) são detectáveis pela
// assinatura no estado oficial e recuperáveis preservando o ledger e as
// penalizações legítimas. A APLICAÇÃO sobre Duplas reais depende da regra
// aprovada pelo fundador — aqui só estados sintéticos.

type Mission = NonNullable<GutoState['dailyMissions']>[number];

function mission(partial: Partial<Mission> & { operationalDay: string; type: Mission['type'] }): Mission {
  return {
    status: 'FAILED',
    validationMode: 'REAL_VALIDATION',
    xpDelta: -20,
    ...partial,
  } as Mission;
}

function makeState(): GutoState {
  let state = createCleanOnboardingState({ dateIso: '2026-12-14', partnerName: 'Test' });
  state = applyInitialCalibration(
    state,
    { ...state.activation.calibration, country: 'Brasil', city: 'São Paulo', weightKg: 70 },
    'recomposicao',
  );
  state = completeActivationPacto(state);
  return {
    ...state,
    xpTotal: 60,
    xpByDate: { '2026-12-10': -20, '2026-12-11': -20, '2026-12-13': -20 },
    safetyReadiness: {
      physical: 'confirmed',
      food: 'confirmed',
      physicalConfirmedAt: '2026-12-12T09:00:00.000Z',
      foodConfirmedAt: '2026-12-12T09:05:00.000Z',
    },
    dailyMissions: [
      // Indevido: hidratação cobrada atrás do portão físico (10/12 < 12/12).
      mission({ operationalDay: '2026-12-10', type: 'HYDRATION' }),
      // Indevido: dieta cobrada atrás do portão alimentar (11/12 < 12/12).
      mission({ operationalDay: '2026-12-11', type: 'DIET' }),
      // Legítimo: treino cobrado DEPOIS das confirmações (13/12 > 12/12).
      mission({ operationalDay: '2026-12-13', type: 'WORKOUT' }),
      // Legítimo: missão cumprida não é débito.
      mission({ operationalDay: '2026-12-13', type: 'WORKOUT', status: 'COMPLETED', xpDelta: 30 }),
    ],
  };
}

test('CONTR-09: detecção separa débitos indevidos de penalizações legítimas', () => {
  const state = makeState();
  const undue = detectUndueXpDebits(state);
  assert.equal(undue.length, 2);
  assert.deepEqual(
    undue.map((u) => `${u.operationalDay}:${u.missionType}:${u.gate}`).sort(),
    ['2026-12-10:HYDRATION:physical', '2026-12-11:DIET:food'],
  );
});

test('CONTR-09: recuperação credita no próprio dia, protege a entrada e preserva o legítimo', () => {
  const state = makeState();
  const { nextState, recovered } = recoverUndueXpDebits(state);
  assert.equal(recovered.length, 2);
  assert.equal(nextState.xpTotal, 100, '60 + 20 + 20: só os indevidos voltam');
  assert.equal(nextState.xpByDate['2026-12-10'], 0);
  assert.equal(nextState.xpByDate['2026-12-11'], 0);
  assert.equal(nextState.xpByDate['2026-12-13'], -20, 'a penalização legítima permanece');
  const missions = nextState.dailyMissions ?? [];
  const hydration = missions.find((m) => m.operationalDay === '2026-12-10' && m.type === 'HYDRATION');
  assert.equal(hydration?.status, 'PROTECTED');
  assert.equal(hydration?.xpDelta, 0);
  assert.match(hydration?.protectedReason ?? '', /Valor original: -20 XP/);
  const legit = missions.find((m) => m.operationalDay === '2026-12-13');
  assert.equal(legit?.status, 'FAILED');
  assert.equal(legit?.xpDelta, -20);
  assert.ok(
    nextState.decisionLog.some((d) => d.toolName === 'recover_undue_xp_debit'),
    'a reversão fica registrada no log de auditoria',
  );
  // Idempotente: nada mais a recuperar.
  assert.equal(detectUndueXpDebits(nextState).length, 0);
  assert.equal(recoverUndueXpDebits(nextState).recovered.length, 0);
});

test('CONTR-09R: classificação expõe veredito e evidência de cada débito', () => {
  const classified = classifyXpDebits(makeState());
  const byKey = new Map(classified.map((c) => [`${c.operationalDay}:${c.missionType}`, c]));
  assert.equal(byKey.get('2026-12-10:HYDRATION')?.verdict, 'provably_undue');
  assert.match(byKey.get('2026-12-10:HYDRATION')?.evidence ?? '', /sem nenhum engajamento/);
  assert.equal(byKey.get('2026-12-11:DIET')?.verdict, 'provably_undue');
  assert.equal(byKey.get('2026-12-13:WORKOUT')?.verdict, 'legitimate');
});

test('CONTR-09R: hidratação cobrada com prontidão física pendente NÃO é indevida por si só', () => {
  // Reprodução da auditoria: penalização de hidratação posterior ao DOT-02
  // com a prontidão física ainda pendente. Pelo desenho por domínio, essa
  // pendência nunca protegeu hidratação — sem prova de bloqueio, o débito
  // não entra na recuperação.
  const base = makeState();
  const state: GutoState = {
    ...base,
    safetyReadiness: { physical: 'pending_confirmation', food: 'confirmed', foodConfirmedAt: '2026-12-09T09:05:00.000Z' },
    dailyMissions: [
      mission({ operationalDay: '2026-12-08', type: 'WORKOUT', status: 'COMPLETED', xpDelta: 30 }),
      mission({ operationalDay: '2026-12-13', type: 'HYDRATION' }),
    ],
  };
  assert.equal(detectUndueXpDebits(state).length, 0);
  const classified = classifyXpDebits(state);
  assert.equal(classified.length, 1);
  assert.equal(classified[0].verdict, 'indeterminate');
});

test('CONTR-09R: hidratação atrás do portão COM engajamento prévio é legítima; treino atrás do portão é indevido', () => {
  const base = makeState();
  const withEngagement: GutoState = {
    ...base,
    dailyMissions: [
      mission({ operationalDay: '2026-12-09', type: 'HYDRATION', status: 'COMPLETED', xpDelta: 20 }),
      mission({ operationalDay: '2026-12-10', type: 'HYDRATION' }),
    ],
  };
  const classified = classifyXpDebits(withEngagement);
  assert.equal(classified.find((c) => c.operationalDay === '2026-12-10')?.verdict, 'legitimate');
  assert.equal(detectUndueXpDebits(withEngagement).length, 0);
  const workoutBehindGate: GutoState = {
    ...base,
    safetyReadiness: { physical: 'pending_confirmation', food: 'confirmed', foodConfirmedAt: '2026-12-09T09:05:00.000Z' },
    dailyMissions: [mission({ operationalDay: '2026-12-13', type: 'WORKOUT' })],
  };
  const undue = detectUndueXpDebits(workoutBehindGate);
  assert.equal(undue.length, 1);
  assert.equal(undue[0].missionType, 'WORKOUT');
});
