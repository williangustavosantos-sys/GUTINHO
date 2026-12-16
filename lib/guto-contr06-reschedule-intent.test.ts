import test from 'node:test';
import assert from 'node:assert/strict';
import { createCleanOnboardingState } from './guto-seed';
import {
  applyInitialCalibration,
  cancelOrRescheduleCommitmentWithCascade,
  commitProposal,
  completeActivationPacto,
} from './guto-engine';
import type { Commitment, GutoState, PendingProposal } from './guto-types';

// CONTR-06 (auditoria sobre 7896d20): remarcar sem novo horário retornava
// sucesso e anunciava "remarcado", preservando tudo com ??. O contrato
// agora distingue PRESERVAR, SUBSTITUIR e REMOVER — e sucesso exige
// mudança real, em todos os caminhos (direto, capacidade e proposta, que
// delegam à mesma cascata).

const COMMITMENT: Commitment = {
  id: 'cmt-aula',
  date: '2026-12-20',
  startTime: '19:00',
  endTime: '20:00',
  title: 'Aula de inglês',
  category: 'estudo',
  priority: 'media',
  status: 'confirmado',
  source: 'manual',
};

function makeState(): GutoState {
  let state = createCleanOnboardingState({ dateIso: '2026-12-14', partnerName: 'Test' });
  state = applyInitialCalibration(
    state,
    { ...state.activation.calibration, country: 'Brasil', city: 'São Paulo', weightKg: 70 },
    'recomposicao',
  );
  state = completeActivationPacto(state);
  return { ...state, commitments: [COMMITMENT] };
}

test('CONTR-06: remarcação sem nenhuma mudança é recusada e nada muda', () => {
  const state = makeState();
  const res = cancelOrRescheduleCommitmentWithCascade(state, {
    commitmentId: COMMITMENT.id,
    action: 'reschedule',
  });
  assert.equal(res.ok, false);
  assert.match(res.message, /Nenhuma alteração aplicada/);
  assert.equal(res.nextState, state, 'o estado é devolvido intacto');
});

test('CONTR-06: remarcação com os MESMOS valores também é no-op recusado', () => {
  const state = makeState();
  const res = cancelOrRescheduleCommitmentWithCascade(state, {
    commitmentId: COMMITMENT.id,
    action: 'reschedule',
    nextDate: '2026-12-20',
    nextStartTime: '19:00',
    nextEndTime: '20:00',
  });
  assert.equal(res.ok, false);
  assert.match(res.message, /Nenhuma alteração aplicada/);
});

test('CONTR-06: remover o horário é intenção distinta, recusada explicitamente', () => {
  const state = makeState();
  const res = cancelOrRescheduleCommitmentWithCascade(state, {
    commitmentId: COMMITMENT.id,
    action: 'reschedule',
    clearTime: true,
  });
  assert.equal(res.ok, false);
  assert.match(res.message, /sem horário válido/);
  assert.equal(res.nextState, state);
});

test('CONTR-06: remarcação real continua funcionando e muda o horário', () => {
  const state = makeState();
  const res = cancelOrRescheduleCommitmentWithCascade(state, {
    commitmentId: COMMITMENT.id,
    action: 'reschedule',
    nextStartTime: '21:00',
    nextEndTime: '22:00',
  });
  assert.equal(res.ok, true, res.message);
  const moved = res.nextState.commitments.find((c) => c.id === COMMITMENT.id);
  assert.equal(moved?.startTime, '21:00');
  assert.equal(moved?.endTime, '22:00');
});

test('CONTR-06: o caminho via proposta obedece ao mesmo contrato', () => {
  const state = makeState();
  const proposal: PendingProposal = {
    id: 'prop-contr06',
    type: 'reschedule_commitment',
    title: 'Remarcar aula',
    summary: 'Remarcar aula de inglês',
    impactDetail: 'Só altera se você confirmar.',
    payload: { commitmentId: COMMITMENT.id },
    originSource: 'chat',
    proposalVersion: 1,
    status: 'pending',
    createdAt: new Date().toISOString(),
  };
  const withProposal: GutoState = { ...state, proposals: [proposal, ...state.proposals] };
  const commit = commitProposal(withProposal, proposal.id);
  assert.equal(commit.ok, false);
  assert.match(commit.message, /Nenhuma alteração aplicada/);
});
