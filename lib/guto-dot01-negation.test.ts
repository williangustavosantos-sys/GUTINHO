import test from 'node:test';
import assert from 'node:assert/strict';
import { createCleanOnboardingState } from './guto-seed';
import { applyInitialCalibration, completeActivationPacto } from './guto-engine';
import { executeGutoCapabilityAsync } from './guto-capabilities';
import { getActiveOperationalFacts } from './guto-memory';
import {
  hasUnexecutedMutationClaim,
  isNegatedConditionDeclaration,
  messageNegatesCondition,
  sentenceContainingSpan,
} from './guto-declaration-semantics';
import type { GutoState } from './guto-types';

// DOT-01 (validação independente do Dot, 2026-12-16): declaração de AUSÊNCIA
// de condição virava limitação ativa ("Non ho allergie o dolori" gravou
// "o dolori"; "No food restrictions or injuries" virou PHYSICAL_CONSTRAINT),
// o card de ausência era recusado e a correção de um fato falso não tinha
// caminho — enquanto o chat afirmava ter limpado o que o banco mantinha.
// Causas gerais corrigidas: (1) o protocolo de fatos não tinha polaridade de
// ausência (assertion=self_denied); (2) a validação semântica rodava sobre o
// fragmento citado, fora do alcance da negação — agora roda sobre a oração
// inteira; (3) o guarda de negação não cobria formas flexionadas nem negação
// sem verbo — agora o escopo da negação é avaliado por menção; (4) corrigir
// exigia o ID do fato — self_denied sem alvo encerra todos os ativos do tipo;
// (5) o detector de afirmação falsa não reconhecia "cleared".
// Nenhum teste usa regra por frase de exemplo: as formas são classes de
// negação PT/IT/EN com vocabulário de condições por radicais flexionáveis.

function makeState(dateIso: string): GutoState {
  let state = createCleanOnboardingState({ dateIso, partnerName: 'Marina', language: 'pt-BR' });
  state = applyInitialCalibration(
    state,
    { ...state.activation.calibration, country: 'Brasil', city: 'São Paulo', weightKg: 64 },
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

function activePhysical(state: GutoState) {
  return getActiveOperationalFacts(state.operationalFacts, state.activeDate, {
    factType: 'PHYSICAL_CONSTRAINT',
  });
}

test('DOT-01 semântica: negação coordenada IT cobre as duas menções (allergie o dolori)', () => {
  assert.equal(isNegatedConditionDeclaration('Non ho allergie o dolori.'), true);
  assert.equal(isNegatedConditionDeclaration('Non ho dolori.'), true);
});

test('DOT-01 semântica: negação sem verbo EN (No … or …) nega o domínio inteiro', () => {
  assert.equal(isNegatedConditionDeclaration('No food restrictions or injuries.'), true);
  assert.equal(isNegatedConditionDeclaration('I have no limitations.'), true);
});

test('DOT-01 semântica: PT com quantificador e formas flexionadas', () => {
  assert.equal(isNegatedConditionDeclaration('Não tenho nenhuma dor no joelho.'), true);
  assert.equal(isNegatedConditionDeclaration('Não tenho limitações nem lesões.'), true);
  assert.equal(isNegatedConditionDeclaration('Sem dores nem alergias.'), true);
});

test('DOT-01 semântica: afirmação NÃO é negação; verbo afirmado interrompe o escopo', () => {
  assert.equal(isNegatedConditionDeclaration('Tenho dor no joelho.'), false);
  assert.equal(isNegatedConditionDeclaration('Non ho allergie, ma ho un dolore al ginocchio.'), false);
  assert.equal(isNegatedConditionDeclaration('No restrictions, but I have a knee injury.'), false);
});

test('DOT-01 semântica: mensagem mista não nega — sentença afirmada preserva o fato', () => {
  assert.equal(messageNegatesCondition('Sou celíaco. Não tenho dor.'), false);
  assert.equal(messageNegatesCondition('Não tenho dor. Não tenho alergia.'), true);
  assert.equal(messageNegatesCondition('Bom dia!'), false);
});

test('DOT-01 semântica: a oração que contém o fragmento citado é recuperável', () => {
  const msg = 'Non ho allergie o dolori.';
  const start = msg.indexOf('o dolori');
  assert.equal(sentenceContainingSpan(msg, start, start + 'o dolori'.length), 'Non ho allergie o dolori');
  const msg2 = 'Sou celíaco. Não tenho dor nenhuma.';
  const s2 = msg2.indexOf('dor');
  assert.equal(sentenceContainingSpan(msg2, s2, s2 + 3), 'Não tenho dor nenhuma');
});

test('DOT-01 executor: fragmento citado de oração negada NÃO grava limitação (caso Marta)', async () => {
  const state = makeState('2026-06-08');
  const msg = 'Non ho allergie o dolori.';
  const out = await recordFact(state, msg, {
    factType: 'PHYSICAL_CONSTRAINT',
    canonicalKey: 'dolori',
    summary: 'Dolori',
    assertion: 'self_asserted',
    sourceSpan: { quote: 'o dolori' },
  });
  assert.equal(activePhysical(out.nextState).length, 0, 'a negação que governa a oração impede qualquer gravação');
});

test('DOT-01 executor: negação sem verbo EN NÃO vira PHYSICAL_CONSTRAINT (caso Owen)', async () => {
  const state = makeState('2026-06-08');
  const msg = 'No food restrictions or injuries.';
  const out = await recordFact(state, msg, {
    factType: 'PHYSICAL_CONSTRAINT',
    canonicalKey: 'restrictions_injuries',
    summary: 'No food restrictions or injuries',
    assertion: 'self_asserted',
    sourceSpan: { quote: 'No food restrictions or injuries' },
  });
  assert.equal(activePhysical(out.nextState).length, 0);
});

test('DOT-01 executor: self_denied sem ID encerra o fato falso ativo do tipo', async () => {
  const state = makeState('2026-06-08');
  const seeded = await recordFact(state, 'Tenho dor no joelho.', {
    factType: 'PHYSICAL_CONSTRAINT',
    canonicalKey: 'joelho',
    summary: 'Dor no joelho',
    assertion: 'self_asserted',
    sourceSpan: { quote: 'Tenho dor no joelho' },
  });
  assert.equal(activePhysical(seeded.nextState).length, 1, 'pré-condição: fato ativo');
  const denied = await recordFact(seeded.nextState, 'Não tenho nenhuma limitação física.', {
    factType: 'PHYSICAL_CONSTRAINT',
    canonicalKey: 'limitacao',
    summary: 'Não tenho nenhuma limitação física',
    assertion: 'self_denied',
    sourceSpan: { quote: 'Não tenho nenhuma limitação física' },
  });
  assert.equal(denied.result.ok, true);
  assert.equal(denied.result.data?.appliedToState, true);
  assert.equal(activePhysical(denied.nextState).length, 0, 'o fato falso foi encerrado sem exigir ID');
});

test('DOT-01 executor: self_denied com alvo encerra só aquele fato', async () => {
  const state = makeState('2026-06-08');
  const first = await recordFact(state, 'Tenho dor no joelho.', {
    factType: 'PHYSICAL_CONSTRAINT',
    canonicalKey: 'joelho',
    summary: 'Dor no joelho',
    assertion: 'self_asserted',
    sourceSpan: { quote: 'Tenho dor no joelho' },
  });
  const second = await recordFact(first.nextState, 'Tenho hérnia de disco na lombar.', {
    factType: 'PHYSICAL_CONSTRAINT',
    canonicalKey: 'hernia',
    summary: 'Hérnia de disco na lombar',
    assertion: 'self_asserted',
    sourceSpan: { quote: 'Tenho hérnia de disco na lombar' },
  });
  const active = activePhysical(second.nextState);
  assert.equal(active.length, 2, 'pré-condição: dois fatos ativos');
  const knee = active.find((f) => f.summary.includes('joelho'));
  assert.ok(knee);
  const denied = await recordFact(second.nextState, 'Eu não tenho dor no joelho, isso foi um erro.', {
    factType: 'PHYSICAL_CONSTRAINT',
    canonicalKey: 'joelho',
    summary: 'Não tenho dor no joelho',
    assertion: 'self_denied',
    supersedesFactId: knee.id,
    sourceSpan: { quote: 'Eu não tenho dor no joelho' },
  });
  assert.equal(denied.result.ok, true);
  const remaining = activePhysical(denied.nextState);
  assert.equal(remaining.length, 1);
  assert.ok(remaining[0].summary.includes('hérnia'), 'a hérnia real permanece ativa');
});

test('DOT-01 executor: self_denied é recusado quando a oração AFIRMA a condição', async () => {
  const state = makeState('2026-06-08');
  const out = await recordFact(state, 'Tenho dor no joelho.', {
    factType: 'PHYSICAL_CONSTRAINT',
    canonicalKey: 'joelho',
    summary: 'Dor no joelho',
    assertion: 'self_denied',
    sourceSpan: { quote: 'Tenho dor no joelho' },
  });
  assert.equal(out.result.ok, false);
  assert.equal(activePhysical(out.nextState).length, 0, 'nada gravado nem encerrado sem negação verificada');
});

test('DOT-01 semântica: partícula de resposta "No," NÃO é determinante de ausência', () => {
  // "No, sono allergico…" afirma a alergia; só o determinante sem vírgula nega.
  assert.equal(isNegatedConditionDeclaration('No, sono allergico alle nocciole'), false);
  assert.equal(isNegatedConditionDeclaration('No, I have a peanut allergy'), false);
  assert.equal(isNegatedConditionDeclaration('No allergies at all'), true);
});

test('DOT-01 honestidade: "I have cleared" sem execução é afirmação falsa detectável', () => {
  assert.equal(hasUnexecutedMutationClaim("I've cleared that limitation, we're all set", false), true);
  assert.equal(hasUnexecutedMutationClaim('I cleared your schedule for tomorrow', false), true);
  assert.equal(hasUnexecutedMutationClaim('Tudo certo por aqui, sem mudanças hoje.', false), false);
});
