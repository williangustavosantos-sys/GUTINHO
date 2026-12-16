import test from 'node:test';
import assert from 'node:assert/strict';
import { createInitialGutoState } from './guto-seed';
import { verifyTurnOfficialOutcome } from './guto-commands';
import { executeGutoCapability } from './guto-capabilities';
import type { GutoState } from './guto-types';

// FIN-5 (vistoria longitudinal sobre 48869ad): a renderização oficial de
// consultas substituía a resposta contextual do modelo (negociação,
// orientação e acompanhamento sumiam), e uma leitura podia receber a
// resposta genérica de operação recusada. Fatos oficiais são preservados
// como âncora — sem apagar a conversa, e leitura nunca é recusada.

const date = '2026-12-14';
const setup = (): GutoState => {
  const s = createInitialGutoState(date);
  return {
    ...s,
    proposals: [],
    memories: [],
    foodRestrictions: [],
    operationalFacts: [],
    safetyReadiness: { physical: 'confirmed', food: 'confirmed' } as const,
  };
};

function readTurn(state: GutoState, reply: string) {
  const read = executeGutoCapability(state, 'get_weekly_plan', {});
  assert.equal(read.result.ok, true, read.result.error);
  const exec = {
    toolName: 'get_weekly_plan',
    ok: true,
    summary: read.result.summary,
    data: read.result.data,
  };
  return verifyTurnOfficialOutcome({
    preState: state,
    postState: state,
    attempt: 1,
    committedRevision: 3,
    turnResult: {
      reply,
      nextState: state,
      actions: [exec],
      actionExecutions: [exec],
      createdProposals: [],
      requestedOfficialReads: ['week'],
      modelsUsed: ['test'],
      latencyMs: 1,
    },
  });
}

test('FIN-5: leitura preserva a resposta contextual e ancora os fatos oficiais', () => {
  const s = setup();
  const negotiation =
    'Se a quinta ficar pesada por causa do plantão, a gente pode negociar mover esse treino para sábado de manhã — me fala como sua semana vai se desenhar que eu te acompanho nisso.';
  const v = readTurn(s, negotiation);
  assert.equal(v.officialOutcome.kind, 'read_only');
  assert.match(v.governedReply, /negociar mover esse treino/, 'a negociação do modelo sobrevive');
  assert.match(v.governedReply, /te acompanho nisso/, 'o acompanhamento do modelo sobrevive');
  assert.match(v.governedReply, /min/, 'os fatos oficiais da semana estão presentes como âncora');
  assert.doesNotMatch(v.governedReply, /Nada foi alterado/);
});

test('FIN-5: leitura com menção conversacional a card não recebe a recusa genérica', () => {
  const s = setup();
  const reply = 'Seu plano da semana está no card aqui do app, é só conferir quando puder. Quer que eu comente algum dia específico?';
  const v = readTurn(s, reply);
  assert.equal(v.officialOutcome.kind, 'read_only');
  assert.doesNotMatch(v.governedReply, /Não foi possível confirmar essa alteração/, 'leitura nunca recebe a linha de operação recusada');
  assert.doesNotMatch(v.governedReply, /Nada foi alterado/);
  assert.match(v.governedReply, /comente algum dia/, 'a resposta contextual permanece');
});
