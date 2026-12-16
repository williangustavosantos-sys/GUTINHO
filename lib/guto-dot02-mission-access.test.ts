import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { createCleanOnboardingState } from './guto-seed';
import {
  advanceStateToDate,
  applyInitialCalibration,
  completeActivationPacto,
  completeOfficialDailyMission,
  evaluateDailyMissionPenaltyEligibility,
  resolveOfficialDailyMission,
} from './guto-engine';
import type { GutoState } from './guto-types';

// DOT-02 (validação independente do Dot, 2026-12-16): a tela de Missão
// devolvia a tela de segurança física para QUALQUER missão quando a
// prontidão física estava pendente — a missão de hidratação do dia ficava
// invisível e inconcluível na interface, mas a virada de dia cobrava
// HYDRATION/FAILED -20 XP (Enzo, Marta, Owen). A regra coerente, já usada
// pela elegibilidade, é por tipo: segurança física bloqueia WORKOUT;
// segurança alimentar bloqueia DIET; HYDRATION não tem portão de segurança.
// Correção: MissionView só substitui a tela quando a missão oficial é
// WORKOUT e a visão de hidratação cobre também os dias cuja missão oficial
// é HYDRATION. Estes testes travam o contrato motor<->vista.

const DAY = '2026-06-08';
const NEXT = '2026-06-09';

function makeState(overrides: Partial<GutoState> = {}): GutoState {
  let state = createCleanOnboardingState({ dateIso: DAY, partnerName: 'Marina', language: 'pt-BR' });
  state = applyInitialCalibration(
    state,
    { ...state.activation.calibration, country: 'Brasil', city: 'São Paulo', weightKg: 64 },
    'recomposicao',
  );
  state = completeActivationPacto(state);
  return { ...state, ...overrides };
}

function withMission(state: GutoState, type: 'WORKOUT' | 'HYDRATION' | 'DIET'): GutoState {
  return {
    ...state,
    dailyMissions: [
      { operationalDay: DAY, type, status: 'OPEN', validationMode: 'SELF_REPORT' },
    ],
  };
}

const PENDING_PHYSICAL = { physical: 'pending_confirmation' as const, food: 'confirmed' as const };

test('DOT-02: concluir HYDRATION com prontidão física pendente funciona e rende +30 XP', () => {
  const state = withMission(makeState({ safetyReadiness: PENDING_PHYSICAL }), 'HYDRATION');
  assert.equal(resolveOfficialDailyMission(state, DAY).type, 'HYDRATION');
  const done = completeOfficialDailyMission(state, { type: 'HYDRATION', outcome: 'completed' });
  assert.equal(done.xpAwarded, 30);
  assert.equal(done.mission.status, 'COMPLETED');
  const after = advanceStateToDate(done.nextState, NEXT);
  const mission = after.dailyMissions?.find((m) => m.operationalDay === DAY);
  assert.equal(mission?.status, 'COMPLETED', 'missão concluída não pode virar FAILED na virada');
});

test('DOT-02: WORKOUT com prontidão pendente segue protegido (sem -20 XP)', () => {
  const state = withMission(makeState({ safetyReadiness: PENDING_PHYSICAL }), 'WORKOUT');
  const elig = evaluateDailyMissionPenaltyEligibility(state, DAY);
  assert.equal(elig.eligible, false);
  assert.equal(elig.blockedBySafetyOrConfirmation, true);
  const xpBefore = state.xpTotal;
  const after = advanceStateToDate(state, NEXT);
  assert.equal(after.xpTotal, xpBefore, 'nenhum XP pode ser descontado');
  assert.equal(
    after.dailyMissions?.find((m) => m.operationalDay === DAY)?.status,
    'PROTECTED',
  );
});

test('DOT-02: HYDRATION acessível e não concluída penaliza (penalização legítima preservada)', () => {
  // Com a vista corrigida, a missão de hidratação está acessível mesmo com a
  // prontidão física pendente — não concluir é falha legítima, como no
  // controle do Dot (Davi/WORKOUT protegido; hidratação concluída +30).
  const state = withMission(makeState({ safetyReadiness: PENDING_PHYSICAL }), 'HYDRATION');
  const elig = evaluateDailyMissionPenaltyEligibility(state, DAY);
  assert.equal(elig.eligible, true);
  assert.equal(elig.blockedBySafetyOrConfirmation, false);
  const xpBefore = state.xpTotal;
  const after = advanceStateToDate(state, NEXT);
  assert.equal(after.xpTotal, xpBefore - 20);
  assert.equal(after.dailyMissions?.find((m) => m.operationalDay === DAY)?.status, 'FAILED');
});

test('DOT-02: a vista só substitui a tela por segurança quando a missão é WORKOUT', () => {
  const source = readFileSync(
    path.join(process.cwd(), 'components/guto/MissionView.tsx'),
    'utf8',
  );
  assert.ok(
    source.includes("!physicalReadiness.ready && officialMission.type === 'WORKOUT'"),
    'o portão físico da MissionView deve ser condicionado ao tipo WORKOUT',
  );
  assert.ok(
    source.includes("isRestDay || officialMission.type === 'HYDRATION'"),
    'a visão de hidratação deve cobrir os dias de missão HYDRATION',
  );
});
