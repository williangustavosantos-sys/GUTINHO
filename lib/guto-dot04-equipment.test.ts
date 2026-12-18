import test from 'node:test';
import assert from 'node:assert/strict';
import { createCleanOnboardingState } from './guto-seed';
import { applyInitialCalibration, completeActivationPacto } from './guto-engine';
import {
  buildPersonalizedWeeklyPlan,
  buildWorkoutSessionForDate,
  hasNoEquipmentDeclaration,
} from './guto-plans';
import type { BodyCalibration, WeeklyTrainingPlan } from './guto-types';

// DOT-04 (validação independente do Dot, 2026-12-16): Lia declarou "Casa,
// sem equipamentos" e recebeu sessão de 40 min com elevação de quadril com
// barra, serrote e elevação lateral com halteres. Causas gerais: (1) o ramo
// "casa" do gerador escolhia exercícios COM equipamento (remada com halter,
// elevação no cabo) — disponibilidade de equipamento não era consultada;
// (2) mudar o ambiente na recalibragem não regenerava o plano; (3) a
// materialização da sessão reutilizava o plano sem nenhuma guarda.
// Correção: perfil de equipamento derivado da declaração (PT/IT/EN), slots
// sem equipamento usam peso corporal (KB ganhou remada invertida e flexão
// pike), invariante final no gerador, guarda na materialização da sessão
// (planos de profissional preservados) e regeneração do plano quando o
// ambiente declarado muda.

function calibration(trainingLocation: string, fitnessLevel: BodyCalibration['fitnessLevel'] = 'parado'): BodyCalibration {
  const seed = createCleanOnboardingState({ dateIso: '2026-06-08', partnerName: 'Lia', language: 'pt-BR' });
  return { ...seed.activation.calibration, trainingLocation, fitnessLevel, weightKg: 60 };
}

function allExercises(plan: WeeklyTrainingPlan) {
  return plan.days.flatMap((d) => d.exercises);
}

test('DOT-04: declaração de ausência de equipamento é reconhecida em PT/IT/EN', () => {
  assert.equal(hasNoEquipmentDeclaration('Casa, sem equipamentos'), true);
  assert.equal(hasNoEquipmentDeclaration('Allenamento a casa, senza attrezzatura'), true);
  assert.equal(hasNoEquipmentDeclaration('Home workouts, no equipment'), true);
  assert.equal(hasNoEquipmentDeclaration('Treino a corpo libero'), true);
  assert.equal(hasNoEquipmentDeclaration('Academia completa (barras, halteres, máquinas e cabos)'), false);
  assert.equal(hasNoEquipmentDeclaration('Casa com halteres e banco'), false);
});

test('DOT-04: plano de quem não tem equipamento só contém peso corporal (iniciante e avançado)', () => {
  for (const level of ['parado', 'avancado'] as const) {
    const plan = buildPersonalizedWeeklyPlan({
      calibration: calibration('Casa, sem equipamentos', level),
      objective: 'recomposicao',
      language: 'pt-BR',
    });
    const exercises = allExercises(plan);
    // Pós-auditoria (fundador, 2026-12-18): o piso de 12 registros foi
    // ABOLIDO — o plano corporal nasce do pool validado de peso
    // corporal (flexão, agachamento corporal, prancha: 8 registros,
    // com a redução registrada em generation.poolLimited). O que
    // DOT-04 protege continua integral: NENHUM exercício com
    // equipamento — e agora também: nenhum sem demonstração oficial.
    assert.equal(exercises.length, plan.generation?.weekExerciseTotal);
    assert.ok(exercises.length >= 6, 'o plano continua sendo um programa real');
    assert.equal(plan.generation?.poolLimited, true, 'a redução pelo pool validado fica registrada');
    for (const ex of exercises) {
      assert.equal(ex.equipment, 'peso_corporal', `${ex.name} (${ex.kbId}) exige equipamento num ambiente sem nenhum`);
      assert.ok(ex.catalogId, `${ex.name} (${ex.kbId}) sem demonstração oficial`);
    }
  }
});

test('DOT-04: plano de academia continua usando equipamento normalmente', () => {
  const plan = buildPersonalizedWeeklyPlan({
    calibration: calibration('Academia completa (barras, halteres, máquinas e cabos)', 'avancado'),
    objective: 'hipertrofia',
    language: 'pt-BR',
  });
  const withEquipment = allExercises(plan).filter((ex) => ex.equipment && ex.equipment !== 'peso_corporal');
  assert.ok(withEquipment.length >= 4, 'a guarda não pode esvaziar o plano de academia');
});

test('DOT-04: materialização da sessão aplica a guarda sobre plano antigo (reutilização)', () => {
  const gymPlan = buildPersonalizedWeeklyPlan({
    calibration: calibration('Academia completa (barras, halteres, máquinas e cabos)', 'avancado'),
    objective: 'hipertrofia',
    language: 'pt-BR',
  });
  // 2026-06-08 é segunda-feira (índice 1 = Upper A no plano avançado).
  const unguarded = buildWorkoutSessionForDate(gymPlan, '2026-06-08', 'hipertrofia');
  assert.ok(unguarded.exercises.some((ex) => ex.equipment && ex.equipment !== 'peso_corporal'));
  const guarded = buildWorkoutSessionForDate(gymPlan, '2026-06-08', 'hipertrofia', {
    noEquipment: true,
    language: 'pt-BR',
  });
  assert.ok(guarded.exercises.length > 0);
  for (const ex of guarded.exercises) {
    assert.equal(ex.equipment, 'peso_corporal', `${ex.name} não pode entrar na sessão de quem não tem equipamento`);
  }
});

test('DOT-04: estado inicial de Lia (casa, sem equipamentos) nasce sem exercício com equipamento', () => {
  let state = createCleanOnboardingState({ dateIso: '2026-06-08', partnerName: 'Lia', language: 'pt-BR' });
  state = applyInitialCalibration(
    state,
    { ...state.activation.calibration, trainingLocation: 'Casa, sem equipamentos', weightKg: 60 },
    'recomposicao',
  );
  state = completeActivationPacto(state);
  for (const ex of allExercises(state.weeklyPlan)) {
    assert.equal(ex.equipment, 'peso_corporal', `${ex.name} no plano semanal de quem declarou não ter equipamento`);
  }
});
