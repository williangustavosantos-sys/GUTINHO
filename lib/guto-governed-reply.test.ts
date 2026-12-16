import test from 'node:test';
import assert from 'node:assert/strict';
import { createInitialGutoState } from './guto-seed';
import { verifyTurnOfficialOutcome } from './guto-commands';
import { executeGutoCapability } from './guto-capabilities';
import { captureOfficialActionChanges } from './guto-action-readback';

// Regressões EGM-B3 (auditoria independente 2026-12-16): a governança da
// fala apagou um alerta real de glúten em produção, vazou razões internas
// de validação ao usuário e puniu tentativas recuperadas dentro do turno.
// Contrato novo: a voz natural é soberana; a governança só intervém em
// afirmação falsa de mutação, contradição factual material ou fala vazia.

const date = '2026-12-14';
const setup = () => {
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

test('EGM-B3: alerta de segurança sobrevive a falha de gravação no mesmo turno', () => {
  const s = setup();
  const reply =
    'Tiago, o pão francês tem glúten, então não rola pra você. Quer uma opção sem glúten pro café?';
  const failed = {
    toolName: 'record_operational_fact',
    ok: false,
    summary: 'Registro recusado',
    error: 'Origem da declaração não verificada: use a citação exata da fala do usuário.',
  };
  const v = verifyTurnOfficialOutcome({
    preState: s,
    postState: s,
    attempt: 1,
    committedRevision: 3,
    turnResult: {
      reply,
      nextState: s,
      actions: [failed],
      actionExecutions: [failed],
      createdProposals: [],
      modelsUsed: ['test'],
      latencyMs: 1,
    },
  });
  assert.equal(v.officialOutcome.kind, 'failed');
  assert.equal(v.governedReply, reply);
  assert.equal(v.replyWasGoverned, false);
  assert.doesNotMatch(v.governedReply, /Nada foi alterado/);
});

test('EGM-B3: falhas intermediárias recuperadas não punem a fala natural', () => {
  const s = setup();
  const water = executeGutoCapability(s, 'log_daily_intake', { waterMl: 500 });
  assert.equal(water.result.ok, true, water.result.error);
  const failedFact = {
    toolName: 'record_operational_fact',
    ok: false,
    summary: 'Registro recusado',
    error: 'Origem da declaração não verificada',
  };
  const waterExec = {
    toolName: 'log_daily_intake',
    ok: true,
    summary: 'Água registrada',
    changes: captureOfficialActionChanges('log_daily_intake', s, water.nextState),
  };
  const reply = 'Boa, Tiago! Sua água de hoje foi pra 500 ml.';
  const v = verifyTurnOfficialOutcome({
    preState: s,
    postState: water.nextState,
    attempt: 1,
    committedRevision: 4,
    turnResult: {
      reply,
      nextState: water.nextState,
      actions: [failedFact, waterExec],
      actionExecutions: [failedFact, waterExec],
      createdProposals: [],
      modelsUsed: ['test'],
      latencyMs: 1,
    },
  });
  assert.equal(v.officialOutcome.verifiedMutationsCount, 1);
  assert.equal(v.officialOutcome.failedActionsCount, 1);
  assert.equal(v.governedReply, reply);
  assert.doesNotMatch(v.governedReply, /Aplicado no estado oficial|Não aplicado:/);
});

test('EGM-B3: afirmação falsa de mutação vira linha curta, sem razão interna', () => {
  const s = setup();
  const failed = {
    toolName: 'record_operational_fact',
    ok: false,
    summary: 'Registro recusado',
    error: 'Origem da declaração não verificada: use a citação exata (sourceSpan) da fala do usuário.',
  };
  const reply = 'Pronto, registrei sua intolerância a glúten!';
  const v = verifyTurnOfficialOutcome({
    preState: s,
    postState: s,
    attempt: 1,
    committedRevision: 5,
    turnResult: {
      reply,
      nextState: s,
      actions: [failed],
      actionExecutions: [failed],
      createdProposals: [],
      modelsUsed: ['test'],
      latencyMs: 1,
    },
  });
  assert.equal(v.replyWasGoverned, true);
  assert.doesNotMatch(v.governedReply, /registrei sua intolerância/i);
  assert.doesNotMatch(v.governedReply, /citação|sourceSpan|Origem da declaração/i);
  assert.match(v.governedReply, /Nada foi alterado/);
});

test('EGM-B3: proposta pendente sem menção ao card ganha uma linha curta anexada', () => {
  const s = setup();
  const step = executeGutoCapability(s, 'propose_weekly_plan_adjustment', {
    sourceDayOfWeek: 3,
    dayOfWeek: 4,
    label: 'Costas e Bíceps',
    reason: 'Mover quarta para quinta',
  });
  assert.equal(step.result.ok, true, step.result.error);
  const proposal = step.result.proposalCreated;
  assert.ok(proposal);
  const exec = {
    toolName: 'propose_weekly_plan_adjustment',
    ok: true,
    summary: step.result.summary,
    data: step.result.data,
  };
  const reply = 'Beleza, Tiago, vou preparar esse ajuste pra você.';
  const v = verifyTurnOfficialOutcome({
    preState: s,
    postState: step.nextState,
    attempt: 1,
    committedRevision: 6,
    turnResult: {
      reply,
      nextState: step.nextState,
      actions: [exec],
      actionExecutions: [exec],
      createdProposals: [proposal],
      modelsUsed: ['test'],
      latencyMs: 1,
    },
  });
  assert.equal(v.officialOutcome.pendingProposalsCount, 1);
  assert.ok(v.governedReply.startsWith(reply));
  assert.match(v.governedReply, /aguardando sua confirmação no card/i);
});
