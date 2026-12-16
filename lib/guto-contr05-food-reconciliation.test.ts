import test from 'node:test';
import assert from 'node:assert/strict';
import { createCleanOnboardingState } from './guto-seed';
import { applyInitialCalibration, completeActivationPacto } from './guto-engine';
import { executeGutoCapability } from './guto-capabilities';
import { mergeStructuredFoodRestrictions } from './guto-memory';
import type { FoodRestrictionItem, GutoState } from './guto-types';

// CONTR-05 (auditoria sobre 7896d20): (a) o merge reconciliava só o
// PRIMEIRO registro ativo por alimento — duplicados pré-existentes (ovo
// alergia + ovo preferência, ambos confirmados) sobreviviam para sempre;
// (b) a criação do card de prontidão exigia coincidência EXATA entre a
// classificação reinterpretada do texto e a armazenada, bloqueando o card
// de alimento já registrado. Identidade da restrição é o alvo; a
// classificação armazenada é a autoridade.

const NOW = '2026-12-16T10:00:00.000Z';

function item(partial: Partial<FoodRestrictionItem> & { normalizedTarget: string }): FoodRestrictionItem {
  return {
    id: `fr-${partial.normalizedTarget}-${partial.classification ?? 'unknown'}`,
    rawText: partial.normalizedTarget,
    classification: 'unknown',
    status: 'confirmed',
    source: 'chat',
    recordedAt: NOW,
    ...partial,
  } as FoodRestrictionItem;
}

test('CONTR-05: merge saneia duplicados pré-existentes, mantendo o registro mais protetivo', () => {
  const existing = [
    item({ normalizedTarget: 'ovo', classification: 'preference', status: 'confirmed' }),
    item({ normalizedTarget: 'ovo', classification: 'allergy', status: 'confirmed', protectiveSafetyHold: true }),
  ];
  const merged = mergeStructuredFoodRestrictions(existing, [], NOW);
  const active = merged.filter((r) => r.status !== 'retracted');
  assert.equal(active.length, 1, 'um único registro ativo por alimento');
  assert.equal(active[0].classification, 'allergy', 'o mais protetivo é o canônico');
  assert.equal(active[0].protectiveSafetyHold, true);
  const retracted = merged.filter((r) => r.status === 'retracted');
  assert.equal(retracted.length, 1, 'o duplicado é retraído, não apagado');
  assert.match(retracted[0].divergenceNote ?? '', /mesclado/);
});

test('CONTR-05: o canônico herda o protectiveSafetyHold de um duplicado', () => {
  const existing = [
    item({ normalizedTarget: 'camarao', classification: 'preference', status: 'confirmed' }),
    item({ normalizedTarget: 'camarao', classification: 'unknown', status: 'pending_clarification', protectiveSafetyHold: true }),
  ];
  const merged = mergeStructuredFoodRestrictions(existing, [], NOW);
  const active = merged.filter((r) => r.status !== 'retracted');
  assert.equal(active.length, 1);
  assert.equal(active[0].status, 'confirmed');
  assert.equal(active[0].protectiveSafetyHold, true, 'a proteção do duplicado não se perde');
});

function makeState(): GutoState {
  let state = createCleanOnboardingState({ dateIso: '2026-12-14', partnerName: 'Test' });
  state = applyInitialCalibration(
    state,
    { ...state.activation.calibration, country: 'Brasil', city: 'São Paulo', weightKg: 70 },
    'recomposicao',
  );
  return completeActivationPacto(state);
}

test('CONTR-05: card não é bloqueado por divergência de classificação de alimento já registrado', () => {
  const base = makeState();
  const stored = item({ normalizedTarget: 'ovo', classification: 'intolerance', status: 'confirmed', rawText: 'ovo (intolerância)' });
  const state: GutoState = { ...base, foodRestrictions: [stored] };
  const out = executeGutoCapability(
    state,
    'propose_safety_readiness_confirmation',
    { domain: 'food', declarationKind: 'has_restrictions', naoComoText: 'NÃO COMO: ovo' },
    { userMessage: 'Não como ovo.', requireFactEvidence: true },
  );
  assert.doesNotMatch(
    `${out.result.summary} ${out.result.error ?? ''}`,
    /ainda não foi registrada/,
    'a divergência de classificação não pode fingir que o alimento não está registrado',
  );
});
