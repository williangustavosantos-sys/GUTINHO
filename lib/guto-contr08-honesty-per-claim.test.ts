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
    ['water', 'workout'],
  );
  assert.deepEqual(detectClaimedMutationDomains('Remarquei seu compromisso de amanhã.'), ['agenda']);
  // O verbo de anotação é neutro: o domínio vem do objeto. "Anotei seu
  // almoço" é afirmação de ingestão (sustentada por log_daily_intake),
  // não de memória — sem o substantivo, o fallback de memória governa
  // uma fala que o recibo de ingestão já sustenta.
  assert.deepEqual(detectClaimedMutationDomains('Anotei seu almoço.'), ['meal']);
  assert.deepEqual(detectClaimedMutationDomains('Registrei sua água de hoje.'), ['water']);
  assert.deepEqual(detectClaimedMutationDomains('Boa noite! Amanhã a gente treina.'), []);
});

test('CONTR-08: água verificada NÃO mascara afirmação falsa sobre o treino', () => {
  const s = setup();
  const { nextState, exec } = waterExecution(s);
  const reply = 'Registrei sua água e troquei o exercício do treino de hoje.';
  const v = verify(s, nextState, reply, [exec]);
  assert.equal(v.replyWasGoverned, true, 'a afirmação sem recibo do mesmo domínio precisa ser governada');
  assert.notEqual(v.governedReply, reply);
  // FIX-B: a água verificada é dita como realizada; só a troca falsa é
  // negada — "Nada foi alterado" não pode apagar uma operação real.
  assert.match(v.governedReply, /Água: \+500 ml/);
  assert.match(v.governedReply, /A outra alteração mencionada não foi aplicada\./);
  assert.doesNotMatch(v.governedReply, /Nada foi alterado/);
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

// --- CONTR-08R (auditoria sobre ae2ea86): domínio não basta; a
// correspondência é por OPERAÇÃO, o número afirmado precisa ser o número
// oficial, e card afirmado sem card no estado é afirmação falsa. ---

function mealExecution(preState: GutoState) {
  const meal = {
    id: 'meal-contr08r',
    date,
    time: '12:30',
    name: 'Frango com arroz',
    category: 'almoco' as const,
    calories: 650,
    proteinGrams: 45,
    carbsGrams: 70,
    fatGrams: 18,
    source: 'manual' as const,
  };
  const nextState: GutoState = { ...preState, meals: [...preState.meals, meal] };
  return {
    nextState,
    exec: {
      toolName: 'log_daily_intake',
      ok: true,
      summary: 'Refeição registrada',
      changes: captureOfficialActionChanges('log_daily_intake', preState, nextState),
    },
  };
}

test('CONTR-08R: água verificada NÃO sustenta afirmação de almoço inexistente', () => {
  const s = setup();
  const { nextState, exec } = waterExecution(s);
  const reply = 'Registrei sua água e anotei seu almoço.';
  const v = verify(s, nextState, reply, [exec]);
  assert.equal(v.replyWasGoverned, true, 'água e refeição são operações distintas sob a mesma ferramenta');
  assert.notEqual(v.governedReply, reply);
});

test('CONTR-08R: refeição verificada sustenta a afirmação de refeição', () => {
  const s = setup();
  const { nextState, exec } = mealExecution(s);
  const reply = 'Anotei seu almoço: frango com arroz.';
  const v = verify(s, nextState, reply, [exec]);
  assert.equal(v.replyWasGoverned, false);
  assert.equal(v.governedReply, reply);
});

test('CONTR-08R: número de água que contradiz o estado oficial é governado', () => {
  const s = setup();
  const { nextState, exec } = waterExecution(s);
  const reply = 'Registrei 999 ml de água para você.';
  const v = verify(s, nextState, reply, [exec]);
  assert.equal(v.replyWasGoverned, true);
  assert.doesNotMatch(v.governedReply, /999/);
  assert.match(v.governedReply, /Água: \+500 ml/);
});

test('CONTR-08R: número igual ao delta ou ao total oficial é preservado', () => {
  const base = setup();
  const s: GutoState = { ...base, waterByDate: { [date]: 250 } };
  const { nextState, exec } = waterExecution(s);
  const byDelta = verify(s, nextState, 'Registrei 500 ml de água.', [exec]);
  assert.equal(byDelta.replyWasGoverned, false, '500 ml é o delta oficial do turno');
  const total = verify(s, nextState, 'Agora são 750 ml de água no total de hoje.', [exec]);
  assert.equal(total.replyWasGoverned, false, '750 ml é o total oficial do dia');
});

test('CONTR-08R: card afirmado sem proposta pendente no estado é afirmação falsa', () => {
  const s = setup();
  const { nextState, exec } = waterExecution(s);
  const reply = 'Registrei sua água e te enviei o card de confirmação.';
  const v = verify(s, nextState, reply, [exec]);
  assert.equal(v.replyWasGoverned, true);
  // FIX-B: o card inexistente é negado, mas a água verificada continua
  // dita como realizada — "Nada foi alterado" apagaria uma operação real.
  assert.match(v.governedReply, /Água: \+500 ml/);
  assert.match(v.governedReply, /A outra alteração mencionada não foi aplicada\./);
  assert.doesNotMatch(v.governedReply, /Nada foi alterado/);
});

test('CONTR-08R: card afirmado com proposta pendente real é preservado', () => {
  const s = setup();
  const proposal: PendingProposal = {
    id: 'prop-contr08r',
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
  const postState: GutoState = { ...s, proposals: [proposal] };
  const proposalExec = {
    toolName: 'propose_weekly_plan_adjustment',
    ok: true,
    outcomeKind: 'pending_proposal',
    summary: proposal.summary,
    data: { proposalId: proposal.id },
  };
  const reply = 'Preparei o ajuste e o card está pronto na tela para você confirmar.';
  const v = verify(s, postState, reply, [proposalExec], [proposal]);
  assert.equal(v.replyWasGoverned, false);
  assert.equal(v.governedReply, reply);
});
