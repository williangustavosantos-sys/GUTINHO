import test from 'node:test';
import assert from 'node:assert/strict';
import { createCleanOnboardingState } from './guto-seed';
import { applyInitialCalibration, completeActivationPacto, commitProposal } from './guto-engine';
import type { GutoState, PendingProposal } from './guto-types';

// CONTR-03 (auditoria sobre 7896d20): confirmar um ajuste semanal mudava
// título e duração, preservava exercícios incompatíveis com o ambiente
// (halteres/barra para quem só tem cadeira e chão) e retornava sucesso —
// uma adaptação que não aconteceu. O plano RESULTANTE da confirmação é
// validado contra o inventário declarado, com substituição real.

function makeState(): GutoState {
  let state = createCleanOnboardingState({ dateIso: '2026-12-14', partnerName: 'Test' });
  state = applyInitialCalibration(
    state,
    { ...state.activation.calibration, country: 'Brasil', city: 'São Paulo', weightKg: 70, trainingLocation: 'Academia' },
    'recomposicao',
  );
  return completeActivationPacto(state);
}

test('CONTR-03: confirmar ajuste sem exercícios novos adapta de verdade ao inventário', () => {
  const base = makeState();
  // Ambiente declarado DEPOIS da geração do plano (o plano ainda tem equipamento).
  const state: GutoState = {
    ...base,
    activation: {
      ...base.activation,
      calibration: { ...base.activation.calibration, trainingLocation: 'Só cadeira e chão' },
    },
  };
  const trainingDay = state.weeklyPlan.days.find((d) => !d.isRestDay && d.exercises.length > 0);
  assert.ok(trainingDay);
  assert.ok(
    trainingDay.exercises.some((e) => e.equipment && e.equipment !== 'peso_corporal'),
    'a pré-condição do defeito: o plano ainda tem exercício com equipamento',
  );
  const proposal: PendingProposal = {
    id: 'prop-contr03',
    type: 'update_weekly_plan',
    title: 'Ajustar dia: Treino somente cadeira e chão',
    summary: 'Treino somente cadeira e chão (15 min)',
    impactDetail: 'Reorganização semanal combinada com a Dupla.',
    payload: {
      dayUpdates: [
        { dayOfWeek: trainingDay.dayOfWeek, title: 'Treino somente cadeira e chão', focus: 'Full Body', isRestDay: false, durationMin: 15 },
      ],
    },
    originSource: 'chat',
    proposalVersion: 1,
    status: 'pending',
    createdAt: new Date().toISOString(),
  };
  const withProposal: GutoState = { ...state, proposals: [proposal, ...state.proposals] };
  const commit = commitProposal(withProposal, proposal.id);
  assert.equal(commit.ok, true, commit.message);
  const day = commit.nextState.weeklyPlan.days.find((d) => d.dayOfWeek === trainingDay.dayOfWeek);
  assert.ok(day);
  assert.equal(day.title, 'Treino somente cadeira e chão');
  assert.equal(day.durationMin, 15);
  assert.ok(day.exercises.length > 0, 'a adaptação precisa manter uma sessão executável');
  for (const ex of day.exercises) {
    assert.ok(!ex.equipment || ex.equipment === 'peso_corporal', `${ex.name}: ${ex.equipment}`);
  }
});
