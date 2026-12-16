import test from 'node:test';
import assert from 'node:assert/strict';
import { createCleanOnboardingState } from './guto-seed';
import { applyInitialCalibration, completeActivationPacto } from './guto-engine';
import { executeGutoCapability } from './guto-capabilities';
import { classifyToolActionOutcome } from './guto-agent';
import {
  canCompleteOfficialRead,
  captureOfficialActionChanges,
  effectiveActionTool,
} from './guto-action-readback';
import type { GutoState } from './guto-types';

// CONTR-02 (auditoria sobre 7896d20): a fusão de ferramentas fez a
// progressão de exercício — que GRAVA feedback e aprendizado — ser
// executada pela superfície get_workout_context (declarada de leitura) e
// classificada como read_only, com zero campos oficiais monitorados.
// A classificação segue a OPERAÇÃO EFETIVA, não o nome da superfície.

function makeState(): GutoState {
  let state = createCleanOnboardingState({ dateIso: '2026-12-14', partnerName: 'Test' });
  state = applyInitialCalibration(
    state,
    { ...state.activation.calibration, country: 'Brasil', city: 'São Paulo', weightKg: 70 },
    'recomposicao',
  );
  return completeActivationPacto(state);
}

test('CONTR-02: o mapa de operação efetiva resolve as visões fundidas', () => {
  assert.equal(effectiveActionTool('get_workout_context', { view: 'progression' }), 'evaluate_exercise_progression');
  assert.equal(effectiveActionTool('get_workout_context', { view: 'week' }), 'get_weekly_plan');
  assert.equal(effectiveActionTool('get_workout_context', { view: 'today' }), 'get_workout_context');
  assert.equal(effectiveActionTool('query_memory_and_journey', { view: 'trajectory' }), 'get_dupla_trajectory');
  assert.equal(effectiveActionTool('log_daily_intake', {}), 'log_daily_intake');
});

test('CONTR-02: progressão NÃO encerra o turno como leitura; a leitura de hoje, sim', () => {
  assert.equal(
    canCompleteOfficialRead('get_workout_context', { view: 'progression', completeWithReadback: true }, true),
    false,
  );
  assert.equal(
    canCompleteOfficialRead('get_workout_context', { view: 'today', completeWithReadback: true }, true),
    true,
  );
});

test('CONTR-02: progressão pela superfície fundida é mutação verificada com campos monitorados', () => {
  const state = makeState();
  const exercise = state.weeklyPlan.days.flatMap((d) => d.exercises)[0];
  assert.ok(exercise, 'o plano semanal precisa de exercícios');
  const args = {
    view: 'progression',
    exerciseName: exercise.name,
    repRangeLow: 8,
    repRangeHigh: 12,
    difficulty: 'FACIL',
    pain: false,
    isLowerBody: false,
    sets: [
      { loadKg: 20, reps: 12, techniqueType: 'STRAIGHT_SET', completed: true },
      { loadKg: 20, reps: 12, techniqueType: 'STRAIGHT_SET', completed: true },
      { loadKg: 20, reps: 12, techniqueType: 'STRAIGHT_SET', completed: true },
    ],
  };
  const out = executeGutoCapability(state, 'get_workout_context', args, { userMessage: '' });
  assert.equal(out.result.ok, true, out.result.summary);
  const effective = effectiveActionTool('get_workout_context', args);
  // Pela operação efetiva: mutação verificada. Pelo nome da superfície, o
  // classificador antigo dizia read_only — o defeito auditado.
  assert.equal(classifyToolActionOutcome(effective, out.result), 'verified_mutation');
  const changes = captureOfficialActionChanges(effective, state, out.nextState);
  assert.ok(
    changes.some((c) => c.field === 'exerciseFeedback' || c.field === 'learnedLoad'),
    `campos monitorados: ${changes.map((c) => c.field).join(',') || 'nenhum'}`,
  );
});
