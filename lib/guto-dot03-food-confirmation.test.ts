import test from 'node:test';
import assert from 'node:assert/strict';
import { createCleanOnboardingState } from './guto-seed';
import { applyInitialCalibration, completeActivationPacto } from './guto-engine';
import { executeGutoCapabilityAsync } from './guto-capabilities';
import { mergeStructuredFoodRestrictions } from './guto-memory';
import type { FoodRestrictionItem, GutoState } from './guto-types';

// DOT-03 (validação independente do Dot, 2026-12-16): Nora CONFIRMOU a lista
// de restrições já registrada e o turno criou registros adicionais — ovo com
// duas classificações (alergia e preferência), cogumelo duplicado — e a dieta
// continuou suspensa enquanto a conversa apresentava como resolvido.
// Causa geral: a identidade de uma restrição é o ALVO, mas o caminho de
// registro tratava a confirmação como nova declaração — reinterpretava o
// turno, reclassificava itens confirmados (preferência virava alergia com
// proteção) e ressuspendia a dieta. Correção: (1) no caminho com evidência,
// alvos já conhecidos nunca são re-registrados — pendentes são confirmados
// no lugar, preservando classificação/proteção; em turno misto, só alvos
// novos são registrados; (2) o merge preserva classificação e status de
// item já confirmado contra redeclaração comum.

function makeState(dateIso: string): GutoState {
  let state = createCleanOnboardingState({ dateIso, partnerName: 'Marina', language: 'en-US' });
  state = applyInitialCalibration(
    state,
    { ...state.activation.calibration, country: 'Italy', city: 'Milan', weightKg: 64 },
    'recomposicao',
  );
  return completeActivationPacto(state);
}

async function recordFact(state: GutoState, userMessage: string, args: Record<string, unknown>) {
  return executeGutoCapabilityAsync(state, 'record_operational_fact', args, {
    userMessage,
    requireFactEvidence: true,
  });
}

function activeItems(state: GutoState): FoodRestrictionItem[] {
  return (state.foodRestrictions ?? []).filter((r) => r.status !== 'retracted');
}

async function seedEggAndMushroom(): Promise<GutoState> {
  const msg = "I'm allergic to egg and I don't eat mushrooms.";
  const t1 = await recordFact(makeState('2026-06-08'), msg, {
    factType: 'FOOD_CONSTRAINT', canonicalKey: 'egg', summary: 'Allergic to egg',
    assertion: 'self_asserted', sourceSpan: { quote: "I'm allergic to egg" },
  });
  const t2 = await recordFact(t1.nextState, msg, {
    factType: 'FOOD_EXCLUSION', canonicalKey: 'mushroom', summary: "Don't eat mushrooms",
    assertion: 'self_asserted', sourceSpan: { quote: "I don't eat mushrooms" },
  });
  return t2.nextState;
}

test('DOT-03: confirmar a lista já registrada não duplica nem reclassifica', async () => {
  const seeded = await seedEggAndMushroom();
  const before = activeItems(seeded).map((r) => `${r.normalizedTarget}:${r.classification}:${r.status}:${Boolean(r.protectiveSafetyHold)}`);
  assert.deepEqual(before, ['ovo:allergy:confirmed:true', 'cogumelo:preference:confirmed:false']);
  const confirm = await recordFact(seeded, 'Yes, that is correct: egg allergy and no mushrooms.', {
    factType: 'FOOD_CONSTRAINT', canonicalKey: 'egg', summary: 'Egg allergy confirmed',
    assertion: 'self_corrected', sourceSpan: { quote: 'egg allergy and no mushrooms' },
  });
  const after = activeItems(confirm.nextState).map((r) => `${r.normalizedTarget}:${r.classification}:${r.status}:${Boolean(r.protectiveSafetyHold)}`);
  assert.deepEqual(after, before, 'a confirmação não pode criar registros nem mudar classificação/status');
  assert.equal(confirm.result.data?.appliedToState ?? false, false);
});

test('DOT-03: confirmação de item pendente confirma no lugar, sem duplicar', async () => {
  const base = makeState('2026-06-08');
  const pending: FoodRestrictionItem = {
    id: 'fr-pending-shrimp', rawText: 'shrimp (termo ambíguo)', normalizedTarget: 'camarao',
    classification: 'allergy', status: 'pending_clarification', protectiveSafetyHold: true,
    source: 'chat', recordedAt: '2026-06-08T10:00:00.000Z',
  };
  const seeded: GutoState = { ...base, foodRestrictions: [pending] };
  const out = await recordFact(seeded, 'Yes, shrimp — I am allergic to shrimp.', {
    factType: 'FOOD_CONSTRAINT', canonicalKey: 'shrimp', summary: 'Allergic to shrimp',
    assertion: 'self_asserted', sourceSpan: { quote: 'I am allergic to shrimp' },
  });
  const items = activeItems(out.nextState);
  assert.equal(items.length, 1, 'nenhum registro adicional pode nascer da confirmação');
  assert.equal(items[0].normalizedTarget, 'camarao');
  assert.equal(items[0].status, 'confirmed');
  assert.equal(items[0].classification, 'allergy', 'a classificação registrada é preservada');
  assert.equal(out.result.data?.appliedToState, true);
});

test('DOT-03: turno misto registra só o alvo novo e preserva os conhecidos', async () => {
  const seeded = await seedEggAndMushroom();
  const out = await recordFact(seeded, "I'm also allergic to peanut.", {
    factType: 'FOOD_CONSTRAINT', canonicalKey: 'peanut', summary: 'Allergic to peanut',
    assertion: 'self_asserted', sourceSpan: { quote: "I'm also allergic to peanut" },
  });
  const items = activeItems(out.nextState);
  const targets = items.map((r) => r.normalizedTarget).sort();
  assert.deepEqual(targets, ['amendoim', 'cogumelo', 'ovo']);
  const mushroom = items.find((r) => r.normalizedTarget === 'cogumelo');
  assert.equal(mushroom?.classification, 'preference');
  assert.equal(mushroom?.status, 'confirmed');
});

test('DOT-03: merge preserva classificação e status de item confirmado', () => {
  const existing: FoodRestrictionItem[] = [{
    id: 'fr-mushroom', rawText: "I don't eat mushrooms", normalizedTarget: 'cogumelo',
    classification: 'preference', status: 'confirmed', source: 'chat',
    recordedAt: '2026-06-08T10:00:00.000Z',
  }];
  const incoming: FoodRestrictionItem[] = [{
    id: 'fr-mushroom-2', rawText: 'no mushrooms', normalizedTarget: 'cogumelo',
    classification: 'allergy', status: 'pending_clarification', protectiveSafetyHold: true,
    source: 'chat', recordedAt: '2026-06-08T11:00:00.000Z',
  }];
  const merged = mergeStructuredFoodRestrictions(existing, incoming, '2026-06-08T11:00:00.000Z');
  assert.equal(merged.length, 1);
  assert.equal(merged[0].classification, 'preference', 'redeclaração não escala preferência para alergia');
  assert.equal(merged[0].status, 'confirmed', 'item confirmado não volta a pendente por redeclaração');
});
