import test from 'node:test';
import assert from 'node:assert/strict';
import { createInitialGutoState } from './guto-seed';
import { verifyTurnOfficialOutcome } from './guto-commands';
import { executeGutoCapability } from './guto-capabilities';
import { captureOfficialActionChanges } from './guto-action-readback';
import { detectClaimedMutationDomains } from './guto-declaration-semantics';
import type { GutoState, PendingProposal } from './guto-types';

// CONTR-08 (auditoria sobre 7896d20 + item 8 do fundador): o portão de
// honestidade decidia por contagens globais do turno — uma operação
// verificada mascarava a afirmação falsa sobre outra, e proposta pendente
// podia ser vendida como execução se outra ação tivesse dado certo. A
// correspondência agora é individual: afirmação ↔ domínio ↔ recibo
// verificado do mesmo domínio ↔ estado oficial.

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

test('CONTR-08: domínios afirmados são detectados por sentença', () => {
  assert.deepEqual(
    detectClaimedMutationDomains('Registrei sua água e troquei o exercício do treino.').sort(),
    ['intake', 'workout'],
  );
  assert.deepEqual(detectClaimedMutationDomains('Remarquei seu compromisso de amanhã.'), ['agenda']);
  // O verbo de anotação é neutro: o domínio vem do objeto. "Anotei seu
  // almoço" é afirmação de ingestão (sustentada por log_daily_intake),
  // não de memória — sem o substantivo, o fallback de memória governa
  // uma fala que o recibo de ingestão já sustenta.
  assert.deepEqual(detectClaimedMutationDomains('Anotei seu almoço.'), ['intake']);
  assert.deepEqual(detectClaimedMutationDomains('Registrei sua água de hoje.'), ['intake']);
  assert.deepEqual(detectClaimedMutationDomains('Boa noite! Amanhã a gente treina.'), []);
});

test('CONTR-08: água verificada NÃO mascara afirmação falsa sobre o treino', () => {
  const s = setup();
  const { nextState, exec } = waterExecution(s);
  const reply = 'Registrei sua água e troquei o exercício do treino de hoje.';
  const v = verify(s, nextState, reply, [exec]);
  assert.equal(v.replyWasGoverned, true, 'a afirmação sem recibo do mesmo domínio precisa ser governada');
  assert.notEqual(v.governedReply, reply);
  assert.match(v.governedReply, /Nada foi alterado/);
});

test('CONTR-08: afirmação coberta pelo recibo do mesmo domínio preserva a voz natural', () => {
  const s = setup();
  const { nextState, exec } = waterExecution(s);
  const reply = 'Registrei sua água de hoje: 500 ml no total.';
  const v = verify(s, nextState, reply, [exec]);
  assert.equal(v.replyWasGoverned, false);
  assert.equal(v.governedReply, reply);
});

test('CONTR-08: proposta pendente não é vendida como execução, mesmo com outra ação verificada', () => {
  const s = setup();
  const { nextState, exec } = waterExecution(s);
  const proposal: PendingProposal = {
    id: 'prop-contr08',
    type: 'update_weekly_plan',
    title: 'Ajustar treino da semana',
    summary: 'Ajustar o treino da semana (Full Body, 40 min)',
    impactDetail: 'Só altera o plano semanal se você confirmar.',
    payload: { dayUpdates: [] },
    originSource: 'chat',
    proposalVersion: 1,
    status: 'pending',
    createdAt: new Date().toISOString(),
  };
  const postState: GutoState = { ...nextState, proposals: [proposal] };
  const proposalExec = {
    toolName: 'propose_weekly_plan_adjustment',
    ok: true,
    outcomeKind: 'pending_proposal',
    summary: proposal.summary,
    data: { proposalId: proposal.id },
  };
  const reply = 'Pronto! Ajustei o treino da sua semana e registrei sua água.';
  const v = verify(s, postState, reply, [exec, proposalExec], [proposal]);
  assert.equal(v.replyWasGoverned, true);
  assert.notEqual(v.governedReply, reply);
  assert.match(v.governedReply, /proposta/);
  assert.match(v.governedReply, /card/);
});
