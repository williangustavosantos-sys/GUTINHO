import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildWorkoutSplitsPlan,
  WORKOUT_SPLITS_REVISION,
  EXCLUDED_SPLIT_IDS,
} from './guto-workout-splits-adapter';
import {
  catalogEquipmentToGutoType,
  isCatalogLimitationExcluded,
  listPrescribableCatalogExercises,
} from './guto-routine-engine-adapter';
import { getCatalogById } from './guto-exercise-catalog';
import { buildPersonalizedWeeklyPlan } from './guto-plans';
import type { BodyCalibration, WeeklyTrainingPlan } from './guto-types';

// PROGRAMADOR WORKOUT SPLITS (fundador, 2026-12-18, rodada final): o
// Workout Splits original vendorizado (MIT, rev. d41474a) decide a
// geração inicial nos casos padrão (2–6 dias), sobre o catálogo
// UNIFICADO de 126 registros pré-filtrado pelo GUTO (equipamento real
// declarado, limitações/contraindicações ativas, mídia válida). O
// Routine Engine saiu do caminho de decisão. Estes testes são as
// contraprovas permanentes da troca e das fronteiras de segurança do
// adaptador: nenhum acessório para quem não tem equipamento, nenhuma
// carga prescrita, contraindicação real do MoveYourBody excluindo de
// verdade, determinismo por seed.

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
  } as BodyCalibration;
}

function trainingDays(plan: WeeklyTrainingPlan) {
  return plan.days.filter((d) => !d.isRestDay);
}

test('WS-1: casos padrão (2–6 dias, academia) são do Workout Splits, com a decisão registrada e o contrato intacto', () => {
  const poolIds = new Set(listPrescribableCatalogExercises().map((c) => c.id));
  for (const days of [2, 3, 4, 5, 6]) {
    const plan = buildPersonalizedWeeklyPlan({
      calibration: calibration({ trainingDaysPerWeek: days }),
      objective: 'hipertrofia',
    });
    assert.equal(plan.generation?.decidedBy, 'workout-splits', `${days} dias`);
    assert.equal(plan.generation?.reason, 'standard');
    assert.equal(plan.generation?.workoutSplitsRevision, WORKOUT_SPLITS_REVISION);
    assert.ok(plan.generation?.workoutSplitsId, 'divisão registrada');
    assert.ok(
      !EXCLUDED_SPLIT_IDS.includes(plan.generation?.workoutSplitsId as string),
      'divisão de progressão de carga da fonte nunca é selecionada',
    );
    assert.equal(plan.generation?.focusCoverage?.complete, true);
    assert.equal(trainingDays(plan).length, days);
    for (const day of trainingDays(plan)) {
      assert.ok(day.exercises.length >= 2, `${day.title} com menos de 2 exercícios`);
      for (const ex of day.exercises) {
        assert.ok(poolIds.has(ex.catalogId ?? ''), `${ex.name} fora do pool prescritível unificado`);
        assert.ok(ex.sets.length >= 1, `${ex.name} sem séries`);
        assert.ok(ex.sets.every((s) => s.weightKg === 0), `${ex.name} nasceu com carga prescrita`);
        assert.equal(ex.loadPending, ex.equipment !== 'peso_corporal');
        assert.ok((ex.repRangeLow ?? 0) >= 1 && (ex.repRangeHigh ?? 0) >= (ex.repRangeLow ?? 0), `${ex.name} sem faixa de reps numérica`);
        assert.ok((ex.restSeconds ?? 0) > 0, `${ex.name} sem descanso numérico`);
      }
    }
  }
});

test('WS-2: perfil sem equipamentos NÃO recebe acessório — o balde bodyweight da fonte é neutralizado pela pré-filtragem', () => {
  // Contraprova do caso real da fonte: no Workout Splits, o balde
  // 'bodyweight' inclui exercícios com faixa elástica (ex.: Band
  // Pallof Press [band]). Na fronteira do GUTO isso não se repete: o
  // adaptador só enxerga o pool pré-filtrado do catálogo unificado, e
  // cada escolha resolve para um registro cujo equipamento (fonte
  // única: o catálogo) é peso corporal no vocabulário do app.
  const bwPool = listPrescribableCatalogExercises().filter(
    (c) => catalogEquipmentToGutoType(c) === 'peso_corporal',
  );
  assert.ok(bwPool.length > 0);
  const built = buildWorkoutSplitsPlan({
    pool: bwPool,
    objective: 'recomposicao',
    fitnessLevel: 'treinando',
    age: 30,
    daysPerWeek: 2,
    durationMin: 45,
    seed: 'ws-bw',
  });
  assert.ok(built, 'o adaptador deveria sustentar 2 dias com o pool corporal');
  const poolIds = new Set(bwPool.map((c) => c.id));
  for (const day of built.result.days) {
    for (const pick of day.picks) {
      assert.ok(poolIds.has(pick.catalogId), `${pick.catalogId} fora do pool pré-filtrado`);
      const catalog = getCatalogById(pick.catalogId);
      assert.equal(
        catalogEquipmentToGutoType(catalog!),
        'peso_corporal',
        `${pick.catalogId} não é peso corporal no vocabulário do app`,
      );
    }
  }

  // E no plano completo (qualquer decisor): casa sem equipamentos só
  // tem exercício de peso corporal.
  const plan = buildPersonalizedWeeklyPlan({
    calibration: calibration({ trainingDaysPerWeek: 3, trainingLocation: 'casa, sem equipamentos' }),
    objective: 'recomposicao',
  });
  for (const day of trainingDays(plan)) {
    for (const ex of day.exercises) {
      assert.equal(ex.equipment, 'peso_corporal', `${ex.name} com equipamento num plano sem equipamentos`);
    }
  }
});

test('WS-3: contraindicação REAL do MoveYourBody exclui de verdade (dado ativo, não só mecanismo)', () => {
  // O desenvolvimento sentado NÃO tem avoidIfTags: a exclusão por ombro
  // vem SÓ das contraindicações importadas do MoveYourBody (Ex58).
  const dev = getCatalogById('desenvolvimento_sentado')!;
  assert.equal(dev.avoidIfTags, undefined);
  assert.ok((dev.contraindications?.length ?? 0) > 0, 'sem contraindicações da fonte — o dado não foi ligado');
  assert.ok(dev.moveyourbodyId, 'sem proveniência MoveYourBody');
  assert.equal(isCatalogLimitationExcluded(dev, ['ombro']), true);
  const remadaAlta = getCatalogById('remada_alta_halter')!;
  assert.equal(isCatalogLimitationExcluded(remadaAlta, ['ombro']), true);

  // E o plano de quem declarou a limitação não contém nenhum dos dois.
  const plan = buildPersonalizedWeeklyPlan({
    calibration: calibration({ trainingDaysPerWeek: 4, limitations: 'dor no ombro direito' }),
    objective: 'hipertrofia',
  });
  const ids = trainingDays(plan).flatMap((d) => d.exercises.map((e) => e.catalogId));
  assert.ok(!ids.includes('desenvolvimento_sentado'), 'desenvolvimento sentado vazou para plano com ombro protegido');
  assert.ok(!ids.includes('remada_alta_halter'), 'remada alta vazou para plano com ombro protegido');
  for (const id of ids) {
    const catalog = getCatalogById(id as string);
    assert.ok(catalog && !isCatalogLimitationExcluded(catalog, ['ombro']), `${id} cruza a limitação`);
  }
});

test('WS-4: determinismo por seed no caminho do programador (mesma seed = mesmo programa; seed diferente = seleção diferente)', () => {
  const base = { calibration: calibration({ trainingDaysPerWeek: 4 }), objective: 'hipertrofia' as const };
  const a = buildPersonalizedWeeklyPlan({ ...base, seed: 'atleta-ws-1' });
  const aRepeat = buildPersonalizedWeeklyPlan({ ...base, seed: 'atleta-ws-1' });
  const b = buildPersonalizedWeeklyPlan({ ...base, seed: 'atleta-ws-2' });
  assert.equal(a.generation?.decidedBy, 'workout-splits');
  assert.equal(b.generation?.decidedBy, 'workout-splits');
  const ids = (p: WeeklyTrainingPlan) =>
    trainingDays(p).flatMap((d) => d.exercises.map((e) => e.catalogId)).join(',');
  assert.equal(ids(a), ids(aRepeat), 'mesma seed + mesmas entradas = mesmo programa');
  assert.notEqual(ids(a), ids(b), 'seeds diferentes rotacionam a seleção');
});

test('WS-5: nenhuma carga é prescrita em semana do programador — séries nascem zeradas e a carga é do usuário/profissional', () => {
  const plan = buildPersonalizedWeeklyPlan({
    calibration: calibration({ trainingDaysPerWeek: 5, fitnessLevel: 'avancado' }),
    objective: 'performance',
  });
  assert.equal(plan.generation?.decidedBy, 'workout-splits');
  for (const day of trainingDays(plan)) {
    for (const ex of day.exercises) {
      assert.ok(ex.sets.every((s) => s.weightKg === 0), `${ex.name} com kg prescrito`);
      assert.equal(ex.loadPending, ex.equipment !== 'peso_corporal', `${ex.name} sem loadPending coerente`);
    }
  }
});
