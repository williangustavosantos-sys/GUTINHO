import test from 'node:test';
import assert from 'node:assert/strict';
import { createCleanOnboardingState } from './guto-seed';
import { applyInitialCalibration, completeActivationPacto, commitProposal } from './guto-engine';
import { executeGutoCapabilityAsync } from './guto-capabilities';
import type { GutoState, PendingProposal } from './guto-types';

// DOT-05 (validação independente do Dot, 2026-12-16): Lia disse só "plantão
// na sexta" e surgiu a proposta "Plantão em 2026-12-18 (08:00–09:00)" — o
// contrato assumia 08:00 sem início dito e +1h sem fim dito, e o card
// apresentava a hipótese como horário do evento. Na confirmação, outro
// default (09:00–10:00) completava a invenção. Correção geral: horário só
// existe se a pessoa o disse — proposta sem horário nasce com timeUnknown
// e o card mostra "horário a definir"; hora parcial preserva o que foi
// dito e marca o resto como desconhecido; confirmar sem horário é
// recusado sem inventar nada; revisar o card pode completar o horário.

function makeState(): GutoState {
  let state = createCleanOnboardingState({ dateIso: '2026-12-14', partnerName: 'Lia', language: 'pt-BR' });
  state = applyInitialCalibration(
    state,
    { ...state.activation.calibration, trainingLocation: 'Casa, sem equipamentos', weightKg: 60 },
    'recomposicao',
  );
  return completeActivationPacto(state);
}

async function propose(state: GutoState, args: Record<string, unknown>): Promise<{ state: GutoState; proposal: PendingProposal }> {
  const out = await executeGutoCapabilityAsync(state, 'propose_commitment_change', args, { userMessage: '' });
  assert.equal(out.result.ok, true, out.result.summary);
  const proposal = out.nextState.proposals.find((p) => p.status === 'pending');
  assert.ok(proposal, 'a proposta pendente deve existir');
  return { state: out.nextState, proposal };
}

test('DOT-05: compromisso sem horário dito não ganha 08:00–09:00', async () => {
  const base = makeState();
  const { state, proposal } = await propose(base, {
    mode: 'schedule', title: 'Plantão', date: '2026-12-18', category: 'trabalho',
  });
  assert.equal(proposal.payload.timeUnknown, true);
  assert.equal(proposal.payload.startTime, undefined, 'nenhum início pode ser fabricado');
  assert.equal(proposal.payload.endTime, undefined, 'nenhum término pode ser fabricado');
  assert.match(proposal.summary, /horário a definir/);
  assert.equal(state.commitments.length, base.commitments.length, 'proposta não é compromisso oficial');
});

test('DOT-05: hora parcial é preservada e o término desconhecido não vira +1h', async () => {
  const base = makeState();
  const { proposal } = await propose(base, {
    mode: 'schedule', title: 'Plantão', date: '2026-12-18', category: 'trabalho', startTime: '19:00',
  });
  assert.equal(proposal.payload.startTime, '19:00');
  assert.equal(proposal.payload.endTime, undefined);
  assert.equal(proposal.payload.endTimeUnknown, true);
  assert.match(proposal.summary, /término a definir/);
});

test('DOT-05: confirmar proposta sem horário é recusado sem inventar 09:00–10:00', async () => {
  const base = makeState();
  const { state, proposal } = await propose(base, {
    mode: 'schedule', title: 'Plantão', date: '2026-12-18', category: 'trabalho',
  });
  const commit = commitProposal(state, proposal.id);
  assert.equal(commit.ok, false);
  assert.match(commit.message, /sem horário definido/);
  assert.equal(commit.nextState.commitments.length, base.commitments.length, 'nenhum compromisso pode nascer de horário inventado');
  const stillPending = commit.nextState.proposals.find((p) => p.id === proposal.id);
  assert.equal(stillPending?.status, 'pending', 'a proposta continua pendente para o horário ser definido');
});

test('DOT-05: revisar o card com o horário dito completa e confirma com os horários reais', async () => {
  const base = makeState();
  const first = await propose(base, {
    mode: 'schedule', title: 'Plantão', date: '2026-12-18', category: 'trabalho',
  });
  const revised = await propose(first.state, {
    mode: 'revise_proposal', title: 'Plantão', date: '2026-12-18', category: 'trabalho',
    targetProposalId: first.proposal.id, startTime: '19:00', endTime: '23:00',
  });
  assert.equal(revised.proposal.payload.startTime, '19:00');
  assert.equal(revised.proposal.payload.endTime, '23:00');
  const commit = commitProposal(revised.state, revised.proposal.id);
  assert.equal(commit.ok, true, commit.message);
  const created = commit.nextState.commitments.find((c) => c.title === 'Plantão');
  assert.ok(created);
  assert.equal(created.startTime, '19:00');
  assert.equal(created.endTime, '23:00');
  assert.equal(created.date, '2026-12-18');
});

test('DOT-05: compromisso com horários ditos confirma normalmente', async () => {
  const base = makeState();
  const { state, proposal } = await propose(base, {
    mode: 'schedule', title: 'Consulta', date: '2026-12-19', category: 'saude', startTime: '10:30', endTime: '11:15',
  });
  assert.equal(proposal.payload.timeUnknown, undefined);
  const commit = commitProposal(state, proposal.id);
  assert.equal(commit.ok, true, commit.message);
  const created = commit.nextState.commitments.find((c) => c.title === 'Consulta');
  assert.equal(created?.startTime, '10:30');
  assert.equal(created?.endTime, '11:15');
});
