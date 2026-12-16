import test from 'node:test';
import assert from 'node:assert/strict';
import { createInitialGutoState } from './guto-seed';
import { verifyTurnOfficialOutcome, buildOfficialMutationNotAppliedLine } from './guto-commands';
import { executeGutoCapability } from './guto-capabilities';
import { captureOfficialActionChanges } from './guto-action-readback';
import type { GutoState, PendingProposal } from './guto-types';

// FIX-B (auditoria sobre 4ed9f37): o portão de honestidade retornava "Nada
// foi alterado" mesmo com mutação oficialmente verificada no turno. A
// resposta distingue realizadas, pendentes e não aplicadas.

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

function verify(preState: GutoState, postState: GutoState, reply: string, executions: unknown[], createdProposals: PendingProposal[] = []) {
  return verifyTurnOfficialOutcome({
    preState,
    postState,
    attempt: 1,
    committedRevision: 7,
    turnResult: {
      reply,
      nextState: postState,
      actions: executions as never[],
      actionExecutions: executions as never[],
      createdProposals,
      modelsUsed: ['test'],
      latencyMs: 1,
    },
  });
}

function waterExecution(preState: GutoState) {
  const water = executeGutoCapability(preState, 'log_daily_intake', { waterMl: 500 });
  assert.equal(water.result.ok, true, water.result.error);
  return {
    nextState: water.nextState,
    exec: {
      toolName: 'log_daily_intake',
      ok: true,
      summary: 'Água: +500 ml (500 ml hoje)',
      changes: captureOfficialActionChanges('log_daily_intake', preState, water.nextState),
    },
  };
}

test('FIX-B: mutação verificada + afirmação falsa — realizadas e não aplicadas são distintas', () => {
  const s = setup();
  const { nextState, exec } = waterExecution(s);
  const v = verify(s, nextState, 'Registrei sua água e troquei o exercício do treino de hoje.', [exec]);
  assert.match(v.governedReply, /Água: \+500 ml/);
  assert.match(v.governedReply, /A outra alteração mencionada não foi aplicada\./);
  assert.doesNotMatch(v.governedReply, /Nada foi alterado/);
});

test('FIX-B: mutação verificada + card inexistente afirmado — o card é negado sem apagar a operação', () => {
  const s = setup();
  const { nextState, exec } = waterExecution(s);
  const v = verify(s, nextState, 'Registrei sua água. Te mostrei um card para confirmar.', [exec]);
  assert.match(v.governedReply, /Água: \+500 ml/);
  assert.doesNotMatch(v.governedReply, /Nada foi alterado/);
});

test('FIX-B: sem nada verificado nem pendente, a linha genérica permanece exata', () => {
  const s = setup();
  const v = verify(s, s, 'Troquei o exercício do treino de hoje.', []);
  assert.equal(v.governedReply, buildOfficialMutationNotAppliedLine('pt-BR'));
});
