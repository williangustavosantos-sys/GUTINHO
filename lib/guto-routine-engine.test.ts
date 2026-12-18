import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildRoutineEngineCatalogue,
  buildRoutineEnginePlan,
  evaluateEngineWeekCoverage,
  mapAvailabilityToEngineEquipment,
  ROUTINE_ENGINE_REVISION,
  KB_TO_CATALOG_ID,
  isCatalogLimitationExcluded,
  listPrescribableCatalogExercises,
} from './guto-routine-engine-adapter';
import { getCatalogById } from './guto-exercise-catalog';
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
// decide 1 dia, circuito de sessão curta e semanas que o pool validado
// não cobre com sessões de pelo menos 2 exercícios. Nenhuma carga é
// prescrita; evolução por feedback continua no closeWeeklyCycle
// (testado em guto-treino-v12).
//
// CORREÇÃO DE CORRESPONDÊNCIAS (fundador, 2026-12-18): a auditoria de
// identidade KB<->catálogo rejeitou 8 pares que NÃO eram o mesmo
// exercício (stiff<->posterior máquina, Pallof<->perdigueiro, ponte
// corporal<->hip thrust com barra, entre outros) e o equipamento passou
// a vir do CATÁLOGO pareado (fonte única). O piso numérico de registros
// (12) foi abolido: qualidade e segurança prevalecem sobre quantidade.
//
// ENRIQUECIMENTO DO CATÁLOGO (fundador, 2026-12-18): a exigência de par
// KB foi abolida — o pool nasce do catálogo oficial de 89 enriquecido
// com a biblioteca OpenGym (71 correspondências auditadas, instruções
// localizadas validadas PT/IT/EN no próprio registro). Os testes RE-*
// abaixo foram migrados do pool de 11 pares para o pool do catálogo,
// registrando o motivo em cada um; as asserções de identidade,
// equipamento-fonte-única e segurança NÃO foram enfraquecidas.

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

test('RE-ADAPTER-1: pool do motor nasce do CATÁLOGO ENRIQUECIDO (sem requisito de KB): 68 no pool, 59 programáveis', () => {
  const { catalogue, entries, report } = buildRoutineEngineCatalogue();
  assert.equal(report.catalogTotal, 89);
  assert.equal(report.openGymMatched, 71);
  assert.equal(report.inPool, 68);
  assert.equal(catalogue.length, 68);
  assert.equal(report.programmable, 59);
  // No pool mas NÃO programáveis pelo motor (patternOf null — raises,
  // afundo por alvo glutes da fonte, wall sit, step-up): continuam
  // prescritíveis pela camada de organização, sobre o mesmo catálogo.
  assert.deepEqual(report.unprogrammableCatalogIds, [
    'crucifixo_inverso_maquina',
    'elevacao_frontal_anilha',
    'elevacao_frontal_sentado_barra',
    'elevacao_lateral_halter_sentado',
    'elevacao_lateral_simultanea_sentado',
    'elevacao_lateral_unilateral_banco',
    'afundo_halter',
    'agachamento_isometrico_parede',
    'sobe_desce_caixote_unilateral',
  ]);
  // Exclusões por critério, fail-closed e registradas:
  const byReason = (r: string) => report.excluded.filter((e) => e.reason === r).map((e) => e.catalogId);
  assert.equal(byReason('no_opengym_match').length, 18, 'sem correspondência auditada, sem enriquecimento');
  assert.deepEqual(byReason('unmapped_catalog_equipment'), ['corda_naval']);
  assert.deepEqual(byReason('unclassifiable_for_engine'), ['cadeira_abdutora', 'cadeira_adutora']);
  // Os 8 pares KB rejeitados continuam registrados como rejeitados.
  assert.equal(report.rejectedKbPairs.length, 8);
  assert.deepEqual(
    report.rejectedKbPairs.map((x) => x.kbId),
    [
      'stiff-halteres',
      'pallof-press-cabo',
      'elevacao-pelvica',
      'elevacao-lateral-cabo',
      'remada-curvada-barra',
      'remada-maquina-peito-apoiado',
      'puxada-frontal-neutra',
      'supino-inclinado-halteres',
    ],
  );
  for (const ex of catalogue) {
    assert.ok(ex.instructions.length >= 1, `${ex.id} sem instruções — o motor não prescreveria`);
  }
  const ids = catalogue.map((e) => e.id);
  assert.ok(!ids.includes('posterior_maquina'), 'posterior máquina não tem correspondência (posição não verificável)');
  assert.ok(!ids.includes('remada_cavalinho'), 'remada cavalinho não tem correspondência OpenGym');
  // A elevação de quadril com barra entra COMO ELA MESMA (identidade
  // OpenGym própria, 1409) — sem o kbId do par falso (ponte corporal).
  const hipThrust = entries.find((e) => e.catalogId === 'elevacao_quadril_barra_solo');
  assert.ok(hipThrust, 'hip thrust com barra é exercício do catálogo com identidade própria');
  assert.equal(hipThrust.kbId, undefined);
});

test('RE-ADAPTER-2: pré-filtro de segurança exclui por limitação ANTES do motor (ombro e lombar, pelas tags do catálogo)', () => {
  const shoulder = buildRoutineEngineCatalogue({ limitationFlags: ['ombro'] });
  const shoulderIds = shoulder.catalogue.map((e) => e.id);
  assert.equal(shoulder.report.inPool, 66);
  assert.ok(!shoulderIds.includes('supino_reto'), 'supino com barra estressa o ombro');
  assert.ok(!shoulderIds.includes('desenvolvimento_sentado'), 'desenvolvimento estressa o ombro');
  assert.ok(
    shoulder.report.excluded.some((x) => x.catalogId === 'supino_reto' && x.reason === 'limitation_excluded'),
  );
  assert.ok(
    shoulder.report.excluded.some(
      (x) => x.catalogId === 'desenvolvimento_sentado' && x.reason === 'limitation_excluded',
    ),
  );

  // Lombar (migração registrada): no pool de 11, a "proteção lombar"
  // era a AUSÊNCIA dos pares falsos (stiff/remada curvada). No pool
  // enriquecido, quem carrega tag de risco lombar no próprio registro
  // do catálogo é o burpee — e é ele que o pré-filtro exclui. Os
  // exercícios dos pares falsos seguem fora do pool (sem
  // correspondência), não por limitação.
  const lumbar = buildRoutineEngineCatalogue({ limitationFlags: ['lombar'] });
  assert.equal(lumbar.report.inPool, 67);
  assert.ok(
    lumbar.report.excluded.some((x) => x.catalogId === 'burpee' && x.reason === 'limitation_excluded'),
  );
  const lumbarIds = lumbar.catalogue.map((e) => e.id);
  assert.ok(!lumbarIds.includes('remada_cavalinho'), 'remada cavalinho (T-bar) não é remada curvada com barra');
  assert.ok(!lumbarIds.includes('posterior_maquina'), 'posterior máquina não é stiff');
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

test('RE-ENGINE-3: cobertura mínima viável separa o que o motor cobre do que ele não cobre (sem piso numérico)', () => {
  const { catalogue } = buildRoutineEngineCatalogue();
  const gymWeek = buildWeek(catalogue, gymPlan('athlete-1'), 0);
  const gymCoverage = evaluateEngineWeekCoverage(gymWeek, 4);
  assert.equal(gymCoverage.ok, true);
  // Medido com o pool enriquecido de 68: superiores com 6 exercícios e
  // inferiores com 4 (os acessórios de quadríceps/posterior do modelo
  // do motor não têm candidato isolado classificável). Não há piso a
  // atingir — há o total real.
  assert.equal(gymCoverage.totalExercises, 20);
  assert.equal(gymCoverage.minSessionExercises, 4);

  const bwPlan = buildRoutineEnginePlan({
    objective: 'recomposicao',
    fitnessLevel: 'treinando',
    daysPerWeek: 3,
    availability: { mode: 'bodyweight_only', reason: 'absence_declared' },
    seed: 'athlete-1',
  });
  const bwWeek = buildWeek(catalogue, bwPlan, 0);
  const bwCoverage = evaluateEngineWeekCoverage(bwWeek, 3);
  // O pool corporal prescritível tem 14 exercícios, mas os padrões de
  // puxar e de dobradiça não têm NENHUM candidato corporal: as sessões
  // saem com 3/3/2 exercícios — cobertura mínima viável na FORMA (a
  // coerência de foco reprova esta semana depois, na geração: não há
  // costas corporal com demonstração).
  assert.equal(bwCoverage.ok, true);
  assert.equal(bwCoverage.totalExercises, 8);
  assert.ok(
    bwWeek.every((s) =>
      s.exercises.every(
        (e) => catalogue.find((c) => c.id === e.exerciseId)?.equipment === 'Body Weight',
      ),
    ),
  );

  // O que o motor NÃO cobre: 5 dias só com peso corporal — o dia de
  // puxar sai VAZIO (zero exercício de costas corporal no catálogo) e
  // o de superiores sai com 1. Sessão vazia/de 1 não é programa: a
  // cobertura reprova e quem decide é a camada de organização.
  const fivePlan = buildRoutineEnginePlan({
    objective: 'hipertrofia',
    fitnessLevel: 'treinando',
    daysPerWeek: 5,
    availability: { mode: 'bodyweight_only', reason: 'absence_declared' },
    seed: 'athlete-1',
  });
  const fiveWeek = buildWeek(catalogue, fivePlan, 0);
  const fiveCoverage = evaluateEngineWeekCoverage(fiveWeek, 5);
  assert.equal(fiveCoverage.ok, false, 'dia de puxar vazio não é cobertura');
  assert.equal(fiveCoverage.minSessionExercises, 0);
});

test('RE-GEN-1: 4 e 5 dias em academia são decididos pelo Routine Engine; 2 e 3 dias caem para a organização por COERÊNCIA DE FOCO', () => {
  // Migração registrada: com o pool de 11, 2-4 dias eram do motor e 5
  // caía (dia de puxar de 1 exercício). Com o pool enriquecido, 5 dias
  // é do motor (puxar completo); 2-3 dias caem porque o full_body_c do
  // PRÓPRIO motor compõe o empurrar como press vertical (ombro) e o
  // dia não cobre o grupo peito que o rótulo promete — a organização
  // compõe a semana equivalente COM o foco coberto.
  const poolIds = new Set(listPrescribableCatalogExercises().map((c) => c.id));
  for (const days of [4, 5]) {
    const plan = buildPersonalizedWeeklyPlan({
      calibration: calibration({ trainingDaysPerWeek: days }),
      objective: 'hipertrofia',
    });
    assert.equal(plan.generation?.decidedBy, 'routine-engine', `${days} dias deveria ser do motor`);
    assert.equal(plan.generation?.reason, 'standard');
    assert.equal(plan.generation?.routineEngineRevision, ROUTINE_ENGINE_REVISION);
    assert.equal(plan.generation?.focusCoverage?.complete, true);
    assert.equal(trainingDays(plan).length, days);
    for (const day of trainingDays(plan)) {
      assert.ok(day.exercises.length >= 2, `${day.title} com menos de 2 exercícios`);
      for (const ex of day.exercises) {
        assert.ok(poolIds.has(ex.catalogId ?? ''), `${ex.name} fora do pool prescritível do catálogo`);
        assert.ok(ex.sets.every((s) => s.weightKg === 0), `${ex.name} nasceu com carga prescrita`);
        assert.equal(ex.loadPending, ex.equipment !== 'peso_corporal');
      }
    }
  }
  for (const days of [2, 3]) {
    const plan = buildPersonalizedWeeklyPlan({
      calibration: calibration({ trainingDaysPerWeek: days }),
      objective: 'hipertrofia',
    });
    assert.equal(plan.generation?.decidedBy, 'guto-organization', `${days} dias: organização por foco`);
    assert.equal(plan.generation?.reason, 'engine_pool_coverage');
    assert.equal(plan.generation?.focusCoverage?.complete, true, 'a organização cobre o foco que o motor não cobriu');
    assert.equal(trainingDays(plan).length, days);
    for (const day of trainingDays(plan)) {
      assert.ok(day.exercises.length >= 2, `${day.title} com menos de 2 exercícios`);
      for (const ex of day.exercises) {
        assert.ok(poolIds.has(ex.catalogId ?? ''), `${ex.name} sem demonstração oficial validada`);
        assert.ok(ex.sets.every((s) => s.weightKg === 0), `${ex.name} nasceu com carga prescrita`);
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
  // Migração registrada: o caso de 2 dias saiu do motor (coerência de
  // foco, RE-GEN-1); o fluxo objetivo->prescrição é provado no caso de
  // 4 dias, que o motor decide.
  const strength = buildPersonalizedWeeklyPlan({
    calibration: calibration({ trainingDaysPerWeek: 4 }),
    objective: 'performance',
  });
  const endurance = buildPersonalizedWeeklyPlan({
    calibration: calibration({ trainingDaysPerWeek: 4 }),
    objective: 'definicao',
  });
  assert.equal(strength.generation?.decidedBy, 'routine-engine');
  assert.equal(endurance.generation?.decidedBy, 'routine-engine');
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
  // Pós-enriquecimento (fundador, 2026-12-18): o pool corporal tem 14
  // exercícios prescritíveis, mas NENHUM exercício de costas com
  // demonstração — a semana do motor reprova na coerência de foco e a
  // organização compõe o que o pool sustenta: o dia de superiores
  // colapsa (só a flexão preencheria — sessão de 1 não é programa) e
  // vira descanso registrado; os dias que saem carregam a lacuna de
  // costas EXPLÍCITA em focusCoverage. Nada é preenchido com repetição
  // nem com exercício sem demonstração.
  assert.equal(bodyweight.generation?.decidedBy, 'guto-organization');
  assert.equal(bodyweight.generation?.reason, 'engine_pool_coverage');
  assert.equal(bodyweight.generation?.focusCoverage?.complete, false);
  const gapGroups = (bodyweight.generation?.focusCoverage?.gaps ?? []).flatMap((g) => g.missingGroups);
  assert.ok(gapGroups.includes('costas'), 'a ausência de costas no pool corporal é registrada, não disfarçada');
  assert.equal(bodyweight.generation?.poolLimited, true);
  assert.equal(
    bodyweight.generation?.weekExerciseTotal,
    trainingDays(bodyweight).reduce((sum, d) => sum + d.exercises.length, 0),
  );
  for (const day of trainingDays(bodyweight)) {
    assert.ok(day.exercises.length >= 2, `${day.title} com menos de 2 exercícios não é sessão`);
    const catalogIds = day.exercises.map((e) => e.catalogId);
    assert.equal(new Set(catalogIds).size, catalogIds.length, `${day.title} repete exercício na mesma sessão`);
    for (const ex of day.exercises) {
      assert.equal(ex.equipment, 'peso_corporal');
      assert.ok(ex.catalogId, `${ex.name} sem demonstração oficial`);
    }
  }
});
test('RE-GEN-5: limitação declarada atravessa TODOS os caminhos — ombro nunca recebe exercício que o estressa', () => {
  const plan = buildPersonalizedWeeklyPlan({
    calibration: calibration({ trainingDaysPerWeek: 4, limitations: 'dor no ombro direito' }),
    objective: 'hipertrofia',
  });
  // A semana do motor reprova na coerência de foco (o dia de superiores
  // perde o desenvolvimento — seu único exercício de ombro programável
  // — para o pré-filtro) e a organização decide, com o MESMO pré-filtro
  // de segurança sobre o catálogo enriquecido.
  assert.equal(plan.generation?.decidedBy, 'guto-organization');
  const catalogIds = trainingDays(plan).flatMap((d) => d.exercises.map((e) => e.catalogId));
  assert.ok(!catalogIds.includes('supino_reto'));
  assert.ok(!catalogIds.includes('desenvolvimento_sentado'));
  for (const id of catalogIds) {
    const catalog = getCatalogById(id as string);
    assert.ok(catalog, `${id} fora do catálogo`);
    assert.ok(
      !isCatalogLimitationExcluded(catalog, ['ombro']),
      `${id} cruza com a limitação de ombro pelas tags do catálogo`,
    );
  }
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
