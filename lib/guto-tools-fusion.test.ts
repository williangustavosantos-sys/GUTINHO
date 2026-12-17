import test from 'node:test';
import assert from 'node:assert/strict';
import { createCleanOnboardingState } from './guto-seed';
import {
  GUTO_FUNCTION_DECLARATIONS,
  executeGutoCapability,
  executeGutoCapabilityAsync,
} from './guto-capabilities';
import { commitProposal } from './guto-engine';
import type { GutoState } from './guto-types';

// Est.1 (fusão) — Declarações canônicas com discriminador; executores
// absorvidos continuam chamáveis pelo nome legado.

const ABSORBED = [
  'get_weekly_plan',
  'evaluate_exercise_progression',
  'lookup_exercise_catalog',
  'resolve_commitment_status',
  'optimize_nutrition_plan',
  'rebalance_remaining_day_nutrition',
  'get_dupla_trajectory',
];
const CANONICAL = [
  'get_workout_context',
  'find_exercise_alternatives',
  'cancel_or_reschedule_commitment',
  'propose_official_diet_change',
  'query_memory_and_journey',
];

function baseState(): GutoState {
  const state = createCleanOnboardingState({ dateIso: '2026-06-01' });
  state.activation.completed = true;
  state.activeDate = '2026-06-01';
  return state;
}

test('declarações: absorvidas fora, canônicas dentro, total enxuto', () => {
  const names = GUTO_FUNCTION_DECLARATIONS.map((d) => d.name);
  for (const n of ABSORBED) assert.ok(!names.includes(n), `${n} não deveria ser declarada`);
  for (const n of CANONICAL) assert.ok(names.includes(n), `${n} deveria ser declarada`);
  assert.equal(names.length, 22, `esperava 22 declarações; veio ${names.length}: ${names.join(', ')}`);
});

test('executores legados continuam chamáveis pelo nome', () => {
  const state = baseState();
  const weekly = executeGutoCapability(state, 'get_weekly_plan', {});
  assert.equal(weekly.result.ok, true);
  const trajectory = executeGutoCapability(state, 'get_dupla_trajectory', {});
  assert.equal(trajectory.result.ok, true);
});

test('get_workout_context: view=week delega; sem view lê o treino de hoje', () => {
  const state = baseState();
  const week = executeGutoCapability(state, 'get_workout_context', { view: 'week' });
  assert.equal(week.result.ok, true);
  const today = executeGutoCapability(state, 'get_workout_context', {});
  assert.equal(today.result.ok, true);
});

test('find_exercise_alternatives: mode=catalog delega ao catálogo', () => {
  const state = baseState();
  const res = executeGutoCapability(state, 'find_exercise_alternatives', {
    mode: 'catalog',
    query: 'supino',
  });
  assert.equal(res.result.ok, true, res.result.summary);
});

test('cancel_or_reschedule: action=complete prepara o CARD de encerramento; confirmar conclui (FECHAMENTO §06.4)', () => {
  const state = baseState();
  state.commitments = [
    {
      id: 'cmt-fusao',
      date: '2026-06-01',
      startTime: '10:00',
      endTime: '11:00',
      title: 'Consulta dentista',
      category: 'saude',
      priority: 'media',
      status: 'pendente',
      source: 'manual',
    },
  ];
  const res = executeGutoCapability(state, 'cancel_or_reschedule_commitment', {
    commitmentIdOrTitle: 'cmt-fusao',
    action: 'complete',
  });
  assert.equal(res.result.ok, true, res.result.summary);
  // FECHAMENTO (§06.4): concluir pelo chat prepara o card de
  // encerramento — nada é concluído antes da confirmação.
  assert.equal(res.nextState.commitments[0].status, 'pendente');
  const closeCard = res.nextState.proposals.find(
    (p) => p.type === 'close_commitment' && p.status === 'pending',
  );
  assert.ok(closeCard, 'action=complete deve preparar o card de encerramento');
  const committed = commitProposal(res.nextState, closeCard.id);
  assert.equal(committed.ok, true);
  assert.equal(committed.nextState.commitments[0].status, 'concluido');
});

test('query_memory_and_journey: view=trajectory delega à trajetória da Dupla', () => {
  const state = baseState();
  const res = executeGutoCapability(state, 'query_memory_and_journey', { view: 'trajectory' });
  assert.equal(res.result.ok, true, res.result.summary);
});

test('propose_official_diet_change: action=rebalance executa o rebalanceamento real (async)', async () => {
  const state = baseState();
  const res = await executeGutoCapabilityAsync(state, 'propose_official_diet_change', {
    action: 'rebalance',
    extraPlannedCalories: 500,
    extraPlannedProteinGrams: 20,
  });
  assert.equal(res.result.ok, true, res.result.summary);
  assert.ok(!res.result.summary.includes('assíncrona'), 'não pode devolver o stub assíncrono');
});
