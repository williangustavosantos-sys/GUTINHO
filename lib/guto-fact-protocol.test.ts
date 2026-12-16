import test from 'node:test';
import assert from 'node:assert/strict';
import { createCleanOnboardingState } from './guto-seed';
import { applyInitialCalibration, completeActivationPacto } from './guto-engine';
import { executeGutoCapabilityAsync } from './guto-capabilities';
import { getActiveOperationalFacts } from './guto-memory';
import type { GutoState } from './guto-types';

// Missão Beta 1 (Est.1) — matriz adversarial do protocolo de fato (EGM-B4):
// o modelo classifica (assertion) e cita (sourceSpan); o executor valida.
// Pergunta, terceiro, negação e incerteza NUNCA viram fato confirmado.

function makeState(dateIso: string): GutoState {
  let state = createCleanOnboardingState({ dateIso, partnerName: 'Marina', language: 'pt-BR' });
  state = applyInitialCalibration(
    state,
    { ...state.activation.calibration, country: 'Brasil', city: 'São Paulo', weightKg: 64 },
    'recomposicao',
  );
  return completeActivationPacto(state);
}

async function recordFact(
  state: GutoState,
  userMessage: string,
  args: Record<string, unknown>,
) {
  return executeGutoCapabilityAsync(state, 'record_operational_fact', args, {
    userMessage,
    requireFactEvidence: true,
  });
}

function confirmedRestrictions(state: GutoState) {
  return (state.foodRestrictions ?? []).filter((r) => r.status === 'confirmed');
}

test('Negação alimentar NÃO vira restrição: "Não tenho alergia a amendoim"', async () => {
  const state = makeState('2026-06-08');
  const msg = 'Não tenho alergia a amendoim.';
  const out = await recordFact(state, msg, {
    factType: 'FOOD_CONSTRAINT',
    canonicalKey: 'amendoim',
    summary: 'Alergia a amendoim',
    assertion: 'self_asserted',
    sourceSpan: { quote: 'Não tenho alergia a amendoim' },
  });
  assert.equal(
    confirmedRestrictions(out.nextState).some((r) => r.normalizedTarget === 'amendoim'),
    false,
    'negação jamais pode confirmar restrição',
  );
});

test('Pergunta com palavra após o alvo NÃO ancora: "Será que eu tenho intolerância a glúten mesmo?"', async () => {
  const state = makeState('2026-06-08');
  const msg = 'Será que eu tenho intolerância a glúten mesmo?';
  const out = await recordFact(state, msg, {
    factType: 'FOOD_CONSTRAINT',
    canonicalKey: 'gluten',
    summary: 'Intolerância a glúten',
    assertion: 'question',
    sourceSpan: { quote: 'eu tenho intolerância a glúten mesmo' },
  });
  assert.equal(confirmedRestrictions(out.nextState).length, 0);
  assert.equal(out.result.data?.appliedToState ?? false, false);
});

test('Terceiro não ancora; o fato próprio na mesma mensagem ancora', async () => {
  const state = makeState('2026-06-08');
  const msg = 'Meu irmão é celíaco, mas eu tenho alergia a amendoim.';
  const other = await recordFact(state, msg, {
    factType: 'FOOD_CONSTRAINT',
    canonicalKey: 'gluten',
    summary: 'Celíaco',
    assertion: 'other',
    sourceSpan: { quote: 'Meu irmão é celíaco' },
  });
  assert.equal(confirmedRestrictions(other.nextState).length, 0, 'fato do irmão não é do usuário');

  const self = await recordFact(state, msg, {
    factType: 'FOOD_CONSTRAINT',
    canonicalKey: 'amendoim',
    summary: 'Alergia a amendoim',
    assertion: 'self_asserted',
    sourceSpan: { quote: 'eu tenho alergia a amendoim' },
  });
  assert.ok(
    confirmedRestrictions(self.nextState).some((r) => r.normalizedTarget === 'amendoim'),
    'a alergia própria deve ser registrada mesmo com terceiro na mesma mensagem',
  );
});

test('Patologia real fora de lista fechada ancora como limitação duradoura: hérnia de disco', async () => {
  const state = makeState('2026-06-08');
  const msg = 'Tenho hérnia de disco na lombar.';
  const out = await recordFact(state, msg, {
    factType: 'PHYSICAL_CONSTRAINT',
    canonicalKey: 'hernia_disco_lombar',
    summary: 'Hérnia de disco na lombar',
    assertion: 'self_asserted',
    sourceSpan: { quote: 'Tenho hérnia de disco na lombar' },
  });
  const facts = getActiveOperationalFacts(out.nextState.operationalFacts, '2026-06-08', {
    factType: 'PHYSICAL_CONSTRAINT',
  }).filter((f) => f.summary.includes('hérnia') || f.summary.includes('Hérnia'));
  assert.ok(facts.length > 0, `hérnia deve virar limitação ativa (resultado: ${out.result.summary})`);
  assert.equal(
    (facts[0] as unknown as { scope?: string }).scope,
    'profile',
    'condição declarada é duradoura (profile), não só da sessão',
  );
});

test('Negação física NÃO vira limitação: "Não tenho nenhuma dor no joelho"', async () => {
  const state = makeState('2026-06-08');
  const msg = 'Não tenho nenhuma dor no joelho.';
  const out = await recordFact(state, msg, {
    factType: 'PHYSICAL_CONSTRAINT',
    canonicalKey: 'joelho',
    summary: 'Dor no joelho',
    assertion: 'self_asserted',
    sourceSpan: { quote: 'Não tenho nenhuma dor no joelho' },
  });
  const facts = getActiveOperationalFacts(out.nextState.operationalFacts, '2026-06-08', {
    factType: 'PHYSICAL_CONSTRAINT',
  }).filter((f) => f.summary.includes('joelho'));
  assert.equal(facts.length, 0, 'negação de dor não pode pausar treino');
});

test('Termo ambíguo ("plango") gera esclarecimento pendente COM proteção preventiva', async () => {
  const state = makeState('2026-06-08');
  const msg = 'Não como plango, talvez seja alergia.';
  const out = await recordFact(state, msg, {
    factType: 'FOOD_CONSTRAINT',
    canonicalKey: 'plango',
    summary: 'Não come plango',
    assertion: 'self_asserted',
    sourceSpan: { quote: 'Não como plango' },
  });
  const pending = (out.nextState.foodRestrictions ?? []).filter(
    (r) => r.status === 'pending_clarification',
  );
  assert.ok(pending.length > 0, 'termo desconhecido fica pendente de esclarecimento');
  assert.equal(pending[0].protectiveSafetyHold, true, 'pendente ambíguo protege preventivamente');
  assert.equal(confirmedRestrictions(out.nextState).length, 0, 'ambíguo nunca confirma direto');
});
