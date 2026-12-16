import test from 'node:test';
import assert from 'node:assert/strict';
import { createCleanOnboardingState } from './guto-seed';
import { applyInitialCalibration, completeActivationPacto, commitProposal } from './guto-engine';
import { executeGutoCapability, getFunctionDeclarationsForDomains } from './guto-capabilities';
import { scanDeterministicProactiveTriggers } from './guto-proactive';
import type { GutoState } from './guto-types';

// EGM-B5 / Missão Beta 1 (Est.1): viagem é compromisso do Percurso com
// início e fim — nunca memória relacional solta.

function makeState(dateIso: string): GutoState {
  let state = createCleanOnboardingState({ dateIso, partnerName: 'Marina', language: 'pt-BR' });
  state = applyInitialCalibration(
    state,
    { ...state.activation.calibration, country: 'Brasil', city: 'São Paulo', weightKg: 64 },
    'recomposicao',
  );
  return completeActivationPacto(state);
}

test('Viagem NÃO é exemplo de memória relacional; a declaração roteia ao Percurso', () => {
  const decls = getFunctionDeclarationsForDomains(new Set(['core', 'training', 'nutrition', 'meta']));
  const mem = decls.find((d) => d.name === 'record_relational_memory');
  assert.ok(mem, 'record_relational_memory deve estar declarada');
  assert.ok(
    !String(mem.description).includes('acontecimentos em andamento (viagem'),
    'viagem não pode ser exemplo de memória relacional',
  );
  assert.ok(
    String(mem.description).includes('propose_commitment_change'),
    'a declaração deve apontar o endereço oficial do Percurso',
  );
});

test('Viagem de vários dias: proposta carrega endDate e a confirmação materializa no Percurso', () => {
  const state = makeState('2026-06-08');
  const out = executeGutoCapability(state, 'propose_commitment_change', {
    mode: 'schedule',
    title: 'Viagem a trabalho',
    date: '2026-06-10',
    endDate: '2026-06-12',
    startTime: '08:00',
    endTime: '18:00',
    category: 'viagem',
  });
  assert.equal(out.result.ok, true);
  const proposal = out.result.proposalCreated;
  assert.ok(proposal, 'proposta criada');
  assert.equal(proposal.payload.endDate, '2026-06-12');

  const committed = commitProposal(out.nextState, proposal.id);
  assert.equal(committed.ok, true, committed.message);
  const cmt = committed.nextState.commitments.find((c) => c.title === 'Viagem a trabalho');
  assert.ok(cmt, 'compromisso criado no Percurso');
  assert.equal(cmt.category, 'viagem');
  assert.equal(cmt.date, '2026-06-10');
  assert.equal(cmt.endDate, '2026-06-12');

  const post = (committed.nextState.proactivePlannedActions ?? []).find(
    (a) => a.commitmentId === cmt.id && a.kind === 'post_event_outcome',
  );
  assert.ok(post, 'ação pós-evento ligada ao compromisso');
  assert.equal(post.scheduledDate, '2026-06-13', 'desfecho só no dia seguinte à VOLTA, não à ida');
});

test('endDate anterior à ida é rejeitado na proposta', () => {
  const state = makeState('2026-06-08');
  const out = executeGutoCapability(state, 'propose_commitment_change', {
    mode: 'schedule',
    title: 'Viagem a trabalho',
    date: '2026-06-10',
    endDate: '2026-06-09',
    category: 'viagem',
  });
  assert.equal(out.result.ok, false);
});

test('Proatividade: no meio da viagem NÃO pergunta como foi; depois da volta, pergunta', () => {
  const base = makeState('2026-06-11');
  const tripState: GutoState = {
    ...base,
    activeDate: '2026-06-11',
    commitments: [
      {
        id: 'cmt-trip',
        date: '2026-06-10',
        endDate: '2026-06-12',
        startTime: '08:00',
        endTime: '18:00',
        title: 'Viagem a trabalho',
        category: 'viagem',
        priority: 'alta',
        status: 'pendente',
        source: 'guto',
      },
    ],
  };
  const mid = scanDeterministicProactiveTriggers(tripState);
  assert.ok(
    !mid.triggers.some((t) => t.kind === 'trip_return_followup'),
    'quinta-feira, meio da viagem: nenhum follow-up de retorno',
  );

  const after = scanDeterministicProactiveTriggers({ ...tripState, activeDate: '2026-06-13' });
  assert.ok(
    after.triggers.some((t) => t.kind === 'trip_return_followup'),
    'depois da volta (13/06), o follow-up de retorno deve existir',
  );
});
