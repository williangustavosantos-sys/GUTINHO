import test from 'node:test';
import assert from 'node:assert/strict';
import { createInitialGutoState } from './guto-seed';
import { executeGutoCapability } from './guto-capabilities';
import { verifyTurnOfficialOutcome } from './guto-commands';
import type { GutoState } from './guto-types';

// FIX-A (auditoria sobre 4ed9f37): get_nutrition_plan ignorava a data
// histórica solicitada e consultava o dia atual; a renderização oficial
// idem. A leitura e a renderização respeitam a data pedida.

const today = '2026-12-14';
const yesterday = '2026-12-13';

function setup(): GutoState {
  const s = createInitialGutoState(today);
  return {
    ...s,
    proposals: [],
    memories: [],
    foodRestrictions: [],
    operationalFacts: [],
    safetyReadiness: { physical: 'confirmed', food: 'confirmed' } as GutoState['safetyReadiness'],
    waterByDate: { [yesterday]: 700, [today]: 250 },
    meals: [
      { id: 'm-old', date: yesterday, time: '12:00', name: 'Almoço de ontem', category: 'almoco', calories: 500, proteinGrams: 40, carbsGrams: 50, fatGrams: 15, source: 'manual' },
      { id: 'm-today', date: today, time: '12:00', name: 'Almoço de hoje', category: 'almoco', calories: 300, proteinGrams: 25, carbsGrams: 30, fatGrams: 10, source: 'manual' },
    ],
  } as GutoState;
}

test('FIX-A: hidratação histórica retorna a água da data pedida, não a de hoje', () => {
  const s = setup();
  const read = executeGutoCapability(s, 'get_nutrition_plan', { view: 'hydration', date: yesterday });
  assert.equal(read.result.ok, true, read.result.error);
  assert.equal(read.result.data?.date, yesterday);
  assert.equal(read.result.data?.waterMl, 700);
  const readToday = executeGutoCapability(s, 'get_nutrition_plan', { view: 'hydration' });
  assert.equal(readToday.result.data?.waterMl, 250, 'sem data, continua sendo hoje');
});

test('FIX-A: dieta histórica soma as refeições da data pedida', () => {
  const s = setup();
  const read = executeGutoCapability(s, 'get_nutrition_plan', { view: 'diet', date: yesterday });
  assert.equal(read.result.ok, true, read.result.error);
  assert.equal(read.result.data?.date, yesterday);
  const data = read.result.data as { consumed?: { calories: number }; loggedMeals?: Array<{ date: string }> } | undefined;
  assert.equal(data?.consumed?.calories, 500);
  assert.equal(data?.loggedMeals?.length, 1);
  assert.equal(data?.loggedMeals?.[0]?.date, yesterday);
});

test('FIX-A: renderização oficial usa a data consultada', () => {
  const s = setup();
  const read = executeGutoCapability(s, 'get_nutrition_plan', { view: 'hydration', date: yesterday });
  const exec = { toolName: 'get_nutrition_plan', ok: true, summary: read.result.summary, data: read.result.data };
  const v = verifyTurnOfficialOutcome({
    preState: s,
    postState: s,
    attempt: 1,
    committedRevision: 3,
    turnResult: {
      reply: 'Ontem você registrou 700 ml de água.',
      nextState: s,
      actions: [exec],
      actionExecutions: [exec],
      createdProposals: [],
      requestedOfficialReads: ['water'],
      modelsUsed: ['test'],
      latencyMs: 1,
    },
  });
  assert.match(v.governedReply, /Em 2026-12-13 você registrou 700 ml de água\./);
  assert.doesNotMatch(v.governedReply, /250 ml/);
});
