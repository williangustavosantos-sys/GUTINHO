import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildRoutineEngineCatalogue,
  buildRoutineEnginePlan,
  evaluateEngineWeekCoverage,
  mapAvailabilityToEngineEquipment,
  ROUTINE_ENGINE_REVISION,
  KB_TO_CATALOG_ID,
} from './guto-routine-engine-adapter';
import {
  buildWeek,
  BLOCK_WEEKS,
  type Plan as EnginePlan,
} from '../vendor/routine-engine/src/index';
import { buildPersonalizedWeeklyPlan } from './guto-plans';
import { createCleanOnboardingState } from './guto-seed';
import { applyInitialCalibration } from './guto-engine';
import type { BodyCalibration, WeeklyTrainingPlan } from './guto-types';

// INTEGRAÇÃO ROUTINE ENGINE (fundador, 2026-12-18): o motor original
// vendorizado (MIT, rev. 57351436) decide seleção de exercícios e forma da
// semana nos casos padrão (2–6 dias); a camada de organização do GUTO
// decide 1 dia, circuito de sessão curta e ambientes que o pool admitido
// não cobre no piso do produto. Nenhuma carga é prescrita; evolução por
// feedback continua no closeWeeklyCycle (testado em guto-treino-v12).

function calibration(overrides: Partial<BodyCalibration> = {}): BodyCalibration {
  return {
    country: 'Brasil',
    city: 'São Paulo',
    sex: 'masculino',
    age: 30,
    weightKg: 80,
    heightCm: 178,
    fitnessLevel: 'treinando',
    dietaryRestrictions: '',
    eatsEverything: true,
    limitations: '',
    trainingLocation: 'academia completa',
    ...overrides,
  };
}

function trainingDays(plan: WeeklyTrainingPlan) {
  return plan.days.filter((d) => !d.isRestDay);
}

function exerciseCatalogIds(plan: WeeklyTrainingPlan): string[] {
  return trainingDays(plan).flatMap((d) => d.exercises.map((e) => e.catalogId ?? ''));
}

// ---------------------------------------------------------------------------
// Adaptador: pool, derivações e pré-filtro de segurança
// ---------------------------------------------------------------------------

test('RE-ADAPTER-1: pool do motor = 18 exercícios (19 pares − 1 sem registro exato na KB); 17 programáveis', () => {
  const { catalogue, report } = buildRoutineEngineCatalogue();
  assert.equal(report.catalogTotal, 89);
  assert.equal(report.mappedPairs, 19);
  assert.equal(report.inPool, 18);
  assert.equal(catalogue.length, 18);
  assert.equal(report.programmable, 17);
  // Elevação lateral: o patternOf do PRÓPRIO motor classifica raise como
  // null (raise não é press vertical) — registrado, não contornado.
  assert.deepEqual(report.unprogrammableKbIds, ['elevacao-lateral-cabo']);
  // 'supino-inclinado-halteres' não tem registro próprio na KB: a busca
  // aproximada emprestaria o cue do supino reto — dado não validado para
  // ele. Fora do pool, com o motivo explícito.
  assert.deepEqual(report.excluded, [
    { kbId: 'supino-inclinado-halteres', catalogId: 'supino_inclinado_halter', reason: 'no_exact_kb_record' },
  ]);
  for (const ex of catalogue) {
    assert.ok(ex.instructions.length >= 1, `${ex.id} sem instruções — o motor não prescreveria`);
    assert.ok(Object.values(KB_TO_CATALOG_ID).includes(ex.id), `${ex.id} fora da correspondência oficial`);
  }
});

test('RE-ADAPTER-2: pré-filtro de segurança exclui por limitação ANTES do motor (ombro e lombar)', () => {
  const shoulder = buildRoutineEngineCatalogue({ limitationFlags: ['ombro'] });
  const shoulderIds = shoulder.catalogue.map((e) => e.id);
  assert.equal(shoulder.report.inPool, 16);
  assert.ok(!shoulderIds.includes('supino_reto'), 'supino com barra estressa o ombro');
  assert.ok(!shoulderIds.includes('desenvolvimento_sentado'), 'desenvolvimento estressa o ombro');
  assert.ok(
    shoulder.report.excluded.some((x) => x.kbId === 'supino-reto-barra' && x.reason === 'limitation_excluded'),
  );

  const lumbar = buildRoutineEngineCatalogue({ limitationFlags: ['lombar'] });
  const lumbarIds = lumbar.catalogue.map((e) => e.id);
  assert.equal(lumbar.report.inPool, 16);
  assert.ok(!lumbarIds.includes('remada_cavalinho'), 'remada curvada estressa a lombar');
  assert.ok(!lumbarIds.includes('posterior_maquina'), 'stiff estressa a lombar');
});

test('RE-ADAPTER-3: mapa de equipamentos segue o modelo único de disponibilidade', () => {
  assert.equal(mapAvailabilityToEngineEquipment({ mode: 'unrestricted' }), null);
  assert.deepEqual(
    mapAvailabilityToEngineEquipment({ mode: 'bodyweight_only', reason: 'absence_declared' }),
    ['Body Weight'],
  );
  assert.deepEqual(
    mapAvailabilityToEngineEquipment({ mode: 'limited', allowed: ['peso_corporal', 'halteres'] }),
    ['Body Weight', 'Dumbbell'],
  );
});

// ---------------------------------------------------------------------------
// Motor vendorizado executando (determinismo, rotação por seed, periodização)
// ---------------------------------------------------------------------------

function gymPlan(seed: string): EnginePlan {
  return buildRoutineEnginePlan({
    objective: 'hipertrofia',
    fitnessLevel: 'treinando',
    daysPerWeek: 4,
    availability: { mode: 'unrestricted' },
    seed,
  });
}

test('RE-ENGINE-1: seleção é determinística por seed e VARIA entre atletas (não é template fixo)', () => {
  const { catalogue } = buildRoutineEngineCatalogue();
  const a1 = buildWeek(catalogue, gymPlan('athlete-1'), 0);
  const a2 = buildWeek(catalogue, gymPlan('athlete-1'), 0);
  const b = buildWeek(catalogue, gymPlan('athlete-2'), 0);
  assert.deepEqual(a1, a2, 'mesma seed + mesmas entradas = mesmo programa (revisável)');
  const ids = (week: typeof a1) => week.flatMap((s) => s.exercises.map((e) => e.exerciseId)).join(',');
  assert.notEqual(ids(a1), ids(b), 'seeds diferentes geram seleções diferentes');
});

test('RE-ENGINE-2: periodização de bloco existe como recurso (4 semanas, deload na última)', () => {
  assert.equal(BLOCK_WEEKS, 4);
  const { catalogue } = buildRoutineEngineCatalogue();
  const week3 = buildWeek(catalogue, gymPlan('athlete-1'), 3);
  assert.ok(week3.every((s) => s.deload === true), 'semana 3 (última do bloco) é deload');
  assert.ok(week3.every((s) => s.block === 0));
  const week4 = buildWeek(catalogue, gymPlan('athlete-1'), 4);
  assert.ok(week4.every((s) => s.block === 1), 'semana 4 abre o bloco seguinte');
  // O modelo do motor não tem carga: nenhuma saída carrega peso.
  for (const s of week3) {
    for (const ex of s.exercises) {
      assert.ok(!('weightKg' in ex) && !('loadKg' in ex), 'o motor não prescreve kg');
    }
  }
});

test('RE-ENGINE-3: piso de completude separa o que o motor cobre do que ele não cobre', () => {
  const { catalogue } = buildRoutineEngineCatalogue();
  const gymWeek = buildWeek(catalogue, gymPlan('athlete-1'), 0);
  const gymCoverage = evaluateEngineWeekCoverage(gymWeek, 4);
  assert.equal(gymCoverage.ok, true);
  assert.ok(gymCoverage.totalExercises >= 12);

  const bwPlan = buildRoutineEnginePlan({
    objective: 'recomposicao',
    fitnessLevel: 'treinando',
    daysPerWeek: 3,
    availability: { mode: 'bodyweight_only', reason: 'absence_declared' },
    seed: 'athlete-1',
  });
  const bwWeek = buildWeek(catalogue, bwPlan, 0);
  const bwCoverage = evaluateEngineWeekCoverage(bwWeek, 3);
  assert.equal(bwCoverage.ok, false, 'pool corporal (4 exercícios) não sustenta o piso do produto');
  assert.ok(bwWeek.every((s) => s.exercises.every((e) => ['flexao', 'agachamento_livre', 'elevacao_quadril_barra_solo', 'prancha_isometrica'].includes(e.exerciseId))));
});

// ---------------------------------------------------------------------------
// Integração na geração oficial
// ---------------------------------------------------------------------------

test('RE-GEN-1: perfis de 2, 3, 4 e 5 dias em academia são decididos pelo Routine Engine', () => {
  const poolIds = new Set(buildRoutineEngineCatalogue().catalogue.map((e) => e.id));
  for (const days of [2, 3, 4, 5] as const) {
    const plan = buildPersonalizedWeeklyPlan({
      calibration: calibration({ trainingDaysPerWeek: days, fitnessLevel: days === 3 ? 'voltando' : 'treinando' }),
      objective: 'hipertrofia',
    });
    assert.equal(plan.generation?.decidedBy, 'routine-engine', `${days} dias deveria ser do motor`);
    assert.equal(plan.generation?.reason, 'standard');
    assert.equal(plan.generation?.routineEngineRevision, ROUTINE_ENGINE_REVISION);
    assert.equal(plan.generation?.blockWeeks, 4, 'periodização registrada como recurso disponível');
    assert.equal(plan.generation?.deload, false, 'semana gerada é a semana 0 do bloco — deload não é imposto');
    assert.equal(trainingDays(plan).length, days);
    for (const day of trainingDays(plan)) {
      assert.ok(day.exercises.length >= 2, `${day.title} abaixo do piso de completude`);
      for (const ex of day.exercises) {
        assert.ok(poolIds.has(ex.catalogId ?? ''), `${ex.name} fora do pool do motor`);
        assert.ok(ex.sets.every((s) => s.weightKg === 0), `${ex.name} nasceu com carga prescrita`);
        assert.equal(ex.loadPending, ex.equipment !== 'peso_corporal');
      }
    }
  }
});

test('RE-GEN-2: seed explícita muda a seleção; mesma seed reproduz o programa', () => {
  const base = { calibration: calibration({ trainingDaysPerWeek: 4 }), objective: 'hipertrofia' as const };
  const a = buildPersonalizedWeeklyPlan({ ...base, seed: 'athlete-1' });
  const aRepeat = buildPersonalizedWeeklyPlan({ ...base, seed: 'athlete-1' });
  const b = buildPersonalizedWeeklyPlan({ ...base, seed: 'athlete-2' });
  assert.deepEqual(exerciseCatalogIds(a), exerciseCatalogIds(aRepeat), 'mesma seed = mesmo programa');
  assert.notDeepEqual(exerciseCatalogIds(a), exerciseCatalogIds(b), 'atletas diferentes, seleções diferentes');
});

test('RE-GEN-3: objetivo flui para a prescrição do motor (performance=força, definição=resistência)', () => {
  const strength = buildPersonalizedWeeklyPlan({
    calibration: calibration({ trainingDaysPerWeek: 2 }),
    objective: 'performance',
  });
  const endurance = buildPersonalizedWeeklyPlan({
    calibration: calibration({ trainingDaysPerWeek: 2 }),
    objective: 'definicao',
  });
  const firstStrength = trainingDays(strength)[0].exercises[0];
  const firstEndurance = trainingDays(endurance)[0].exercises[0];
  assert.equal(firstStrength.repRangeLow, 4);
  assert.equal(firstStrength.repRangeHigh, 6);
  assert.equal(firstEndurance.repRangeLow, 12);
  assert.equal(firstEndurance.repRangeHigh, 15);
});

test('RE-GEN-4: casos fora do motor ficam na camada de organização, com a decisão registrada', () => {
  const oneDay = buildPersonalizedWeeklyPlan({
    calibration: calibration({ trainingDaysPerWeek: 1 }),
    objective: 'recomposicao',
  });
  assert.equal(oneDay.generation?.decidedBy, 'guto-organization');
  assert.equal(oneDay.generation?.reason, 'single_day');
  assert.equal(trainingDays(oneDay).length, 1);

  const circuit = buildPersonalizedWeeklyPlan({
    calibration: calibration({ trainingDaysPerWeek: 3, sessionDurationMin: 25 }),
    objective: 'definicao',
  });
  assert.equal(circuit.generation?.decidedBy, 'guto-organization');
  assert.equal(circuit.generation?.reason, 'circuit_short_session');
  for (const day of trainingDays(circuit)) {
    assert.ok(day.exercises.every((e) => e.blockKind === 'circuit'), 'circuito continua estrutural');
  }

  const bodyweight = buildPersonalizedWeeklyPlan({
    calibration: calibration({ trainingDaysPerWeek: 3, trainingLocation: 'casa, sem equipamentos' }),
    objective: 'recomposicao',
  });
  assert.equal(bodyweight.generation?.decidedBy, 'guto-organization');
  assert.equal(bodyweight.generation?.reason, 'engine_pool_coverage');
  const total = trainingDays(bodyweight).reduce((sum, d) => sum + d.exercises.length, 0);
  assert.ok(total >= 12, 'plano corporal mantém o piso DOT-04');
  for (const day of trainingDays(bodyweight)) {
    for (const ex of day.exercises) {
      assert.equal(ex.equipment, 'peso_corporal');
    }
  }
});

test('RE-GEN-5: limitação declarada atravessa o adaptador — ombro nunca recebe exercício que o estressa', () => {
  const plan = buildPersonalizedWeeklyPlan({
    calibration: calibration({ trainingDaysPerWeek: 4, limitations: 'dor no ombro direito' }),
    objective: 'hipertrofia',
  });
  assert.equal(plan.generation?.decidedBy, 'routine-engine');
  const kbIds = trainingDays(plan).flatMap((d) => d.exercises.map((e) => e.kbId));
  assert.ok(!kbIds.includes('supino-reto-barra'));
  assert.ok(!kbIds.includes('desenvolvimento-halteres'));
});

test('RE-GEN-6: ficha do profissional NÃO é regenerada pelo motor — calibragem só marca revisão', () => {
  let state = createCleanOnboardingState({ dateIso: '2026-12-14', partnerName: 'Test' });
  const coachPlan: WeeklyTrainingPlan = {
    ...state.weeklyPlan,
    generation: undefined,
    prescribedBy: 'coach',
    coachName: 'Coach Marcos',
    lockedByProfessional: true,
    modality: 'professional',
    days: state.weeklyPlan.days.map((d, i) =>
      i === 1
        ? {
            ...d,
            isRestDay: false,
            title: 'Treino do Coach',
            exercises: [
              {
                id: 'coach-ex-1',
                name: 'Exercício Sentinela do Coach',
                muscleGroup: 'Peito',
                equipment: 'halteres',
                restSeconds: 60,
                sets: [{ id: 'coach-ex-1-s1', reps: 10, weightKg: 20, completed: false }],
              },
            ],
          }
        : d,
    ),
  };
  state = { ...state, weeklyPlan: coachPlan };
  const next = applyInitialCalibration(
    state,
    { ...state.activation.calibration, country: 'Brasil', city: 'São Paulo', weightKg: 70 },
    'recomposicao',
  );
  const sentinel = next.weeklyPlan.days.flatMap((d) => d.exercises).find((e) => e.id === 'coach-ex-1');
  assert.ok(sentinel, 'exercício do Coach precisa sobreviver à calibragem');
  assert.equal(sentinel.sets[0].weightKg, 20, 'carga do profissional é dele — intacta');
  assert.equal(next.weeklyPlan.needsProfessionalReview, true);
  assert.notEqual(next.weeklyPlan.generation?.decidedBy, 'routine-engine');
});
