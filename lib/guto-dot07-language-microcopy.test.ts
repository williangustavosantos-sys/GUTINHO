import test from 'node:test';
import assert from 'node:assert/strict';
import { createCleanOnboardingState } from './guto-seed';
import { applyInitialCalibration, completeActivationPacto, commitProposal } from './guto-engine';
import { executeGutoCapabilityAsync } from './guto-capabilities';
import { getActivationCopy } from './guto-i18n';
import type { AppLanguage, GutoState, PendingProposal } from './guto-types';

// DOT-07 (validação independente do Dot, 2026-12-16): (a) mensagens
// operacionais em PT dentro de conversas IT/EN — o card de compromisso é
// superfície do usuário e agora sai no idioma da conversa; (b) a tela do
// Pacto anunciava segurar 1,3 s, mas o controlador usa 2.000 ms — o texto
// foi corrigido para 2 s nos três idiomas; (c) preferência registrada
// (poucos contatos) não pode ser narrada como aplicada — regra de
// honestidade adicionada às regras operacionais do agente.

function makeState(language: AppLanguage): GutoState {
  let state = createCleanOnboardingState({ dateIso: '2026-12-14', partnerName: 'Test', language });
  state = applyInitialCalibration(
    state,
    { ...state.activation.calibration, country: 'Italy', city: 'Milan', weightKg: 70 },
    'recomposicao',
  );
  return completeActivationPacto(state);
}

async function propose(state: GutoState, args: Record<string, unknown>): Promise<{ state: GutoState; proposal: PendingProposal }> {
  const out = await executeGutoCapabilityAsync(state, 'propose_commitment_change', args, { userMessage: '' });
  assert.equal(out.result.ok, true, out.result.summary);
  const proposal = out.nextState.proposals.find((p) => p.status === 'pending');
  assert.ok(proposal);
  return { state: out.nextState, proposal };
}

test('DOT-07: microtexto do Pacto anuncia 2 segundos (o gesto real) nos três idiomas', () => {
  for (const language of ['pt-BR', 'it-IT', 'en-US'] as AppLanguage[]) {
    const prompt = getActivationCopy(language).holdPrompt;
    assert.match(prompt, /2\s*(segundos|secondi|seconds)/, `${language}: ${prompt}`);
    assert.doesNotMatch(prompt, /1[.,]3/);
  }
});

test('DOT-07: card de compromisso sai em italiano numa conversa em italiano', async () => {
  const { proposal } = await propose(makeState('it-IT'), {
    mode: 'schedule', title: 'Turno di lavoro', date: '2026-12-18', category: 'trabalho',
  });
  assert.ok(proposal.title.startsWith('Conferma nel Percorso:'), proposal.title);
  assert.match(proposal.summary, /orario da definire/);
  assert.match(proposal.impactDetail, /solo dopo la tua conferma/);
});

test('DOT-07: card de compromisso sai em inglês numa conversa em inglês', async () => {
  const { proposal } = await propose(makeState('en-US'), {
    mode: 'schedule', title: 'Work shift', date: '2026-12-18', category: 'trabalho',
  });
  assert.ok(proposal.title.startsWith('Confirm in Journey:'), proposal.title);
  assert.match(proposal.summary, /time to be defined/);
});

test('DOT-07: recusa de confirmação sem horário sai no idioma da conversa', async () => {
  const base = makeState('en-US');
  const { state, proposal } = await propose(base, {
    mode: 'schedule', title: 'Work shift', date: '2026-12-18', category: 'trabalho',
  });
  const commit = commitProposal(state, proposal.id);
  assert.equal(commit.ok, false);
  assert.match(commit.message, /no defined time yet/);
});

test('DOT-07: confirmação de compromisso sai em italiano', async () => {
  const base = makeState('it-IT');
  const { state, proposal } = await propose(base, {
    mode: 'schedule', title: 'Visita medica', date: '2026-12-19', category: 'saude', startTime: '10:00', endTime: '11:00',
  });
  const commit = commitProposal(state, proposal.id);
  assert.equal(commit.ok, true, commit.message);
  assert.match(commit.message, /^Confermato:/);
});
