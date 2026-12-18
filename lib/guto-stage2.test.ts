import test from 'node:test';
import assert from 'node:assert/strict';
import {
  filterExercisesBySafety,
  getExerciseLocations,
  getExerciseName,
  ValidatedExerciseCatalog,
} from './guto-exercise-catalog';
import {
  evaluateDifficultyPolicy,
  evaluateDoubleProgression,
} from './guto-progression';
import {
  calculateNutritionTargetV2,
  filterUnifiedCatalogByFacts,
  generateFullDayPlanWithHighs,
  rebalanceRemainingDayWithHighs,
  UNIFIED_FOOD_CATALOG,
} from './guto-highs-nutrition';
import { buildPersonalizedDietPlan, buildPersonalizedWeeklyPlan } from './guto-plans';
import { executeGutoCapabilityAsync } from './guto-capabilities';
import { createInitialGutoState } from './guto-seed';
import { upsertOperationalFact } from './guto-memory';

test('Etapa 2: Catálogo de 126 exercícios trilíngues tem cobertura completa de locais e nomes PT/IT/EN', () => {
  // Migração (unificação de fontes, 2026-12-18): 89 originais + 37 das
  // fontes novas (Workout Free Videos/Wger), todos trilíngues.
  assert.equal(ValidatedExerciseCatalog.length, 126);
  for (const ex of ValidatedExerciseCatalog) {
    assert.ok(ex.namesByLanguage['pt-BR'].trim().length > 0, `PT missing on ${ex.id}`);
    assert.ok(ex.namesByLanguage['it-IT'].trim().length > 0, `IT missing on ${ex.id}`);
    assert.ok(ex.namesByLanguage['en-US'].trim().length > 0, `EN missing on ${ex.id}`);
    assert.ok(getExerciseLocations(ex).length > 0, `Locations missing on ${ex.id}`);
  }

  const allIds = ValidatedExerciseCatalog.map((e) => e.id);
  const shoulderSafe = filterExercisesBySafety(allIds, {
    userBodyRegion: 'ombro',
  });
  assert.ok(shoulderSafe.length > 40 && shoulderSafe.length < allIds.length);
  const firstIt = getExerciseName(ValidatedExerciseCatalog[0].id, 'it-IT');
  assert.ok(firstIt.length > 0);
});

test('Etapa 2: Plano semanal e dieta em italiano e inglês NÃO vazam nomes em português', () => {
  const cal = {
    country: 'Italia',
    city: 'Milano',
    sex: 'masculino' as const,
    age: 34,
    weightKg: 82,
    heightCm: 180,
    fitnessLevel: 'treinando' as const,
    dietaryRestrictions: 'sem lactose',
    eatsEverything: false,
    limitations: '',
    trainingLocation: 'academia',
  };

  const itPlan = buildPersonalizedWeeklyPlan({
    calibration: cal,
    objective: 'hipertrofia',
    language: 'it-IT',
  });
  const itText = JSON.stringify(itPlan);
  for (const ptLeak of ['Puxada', 'Remada', 'Agachamento', 'Supino', 'Peito, costas', 'Quadríceps']) {
    assert.ok(!itText.includes(ptLeak), `Italian plan leaked Portuguese term: ${ptLeak}`);
  }

  const enPlan = buildPersonalizedWeeklyPlan({
    calibration: cal,
    objective: 'hipertrofia',
    language: 'en-US',
  });
  const enText = JSON.stringify(enPlan);
  for (const ptLeak of ['Puxada', 'Remada', 'Agachamento', 'Supino', 'Peito, costas', 'Quadríceps']) {
    assert.ok(!enText.includes(ptLeak), `English plan leaked Portuguese term: ${ptLeak}`);
  }

  const itDiet = buildPersonalizedDietPlan({
    calibration: cal,
    settings: {
      dailyCalories: 2350,
      proteinGrams: 160,
      carbsGrams: 260,
      fatGrams: 70,
      language: 'it-IT',
    },
  });
  const itDietText = JSON.stringify(itDiet);
  assert.ok(!itDietText.includes('Frango grelhado'));
  assert.ok(!itDietText.includes('Iogurte grego'));
});

test('Etapa 2: Double Progression ignora DROP_SET/REST_PAUSE, respeita 3x PESADA (training vs user_state) e trava em DOR', () => {
  // 1) Progressão limpa quando todas as séries válidas atingem o teto (12 reps), ignorando drop-set
  const prog = evaluateDoubleProgression({
    latest: {
      date: '2026-05-10',
      exerciseId: 'supino_halteres',
      exerciseName: 'Supino com Halteres',
      repRangeLow: 8,
      repRangeHigh: 12,
      difficulty: 'BOA',
      cause: null,
      pain: false,
      sets: [
        { setNumber: 1, loadKg: 24, reps: 12, techniqueType: 'STRAIGHT_SET', completed: true },
        { setNumber: 2, loadKg: 24, reps: 12, techniqueType: 'STRAIGHT_SET', completed: true },
        { setNumber: 3, loadKg: 24, reps: 12, techniqueType: 'STRAIGHT_SET', completed: true },
        { setNumber: 4, loadKg: 14, reps: 6, techniqueType: 'DROP_SET', completed: true },
      ],
    },
  });
  assert.equal(prog.decision, 'PROGRESS');
  assert.equal(prog.excludedExtensionSets, 1);
  assert.ok(prog.recommendedNextLoadKg > 24);

  // 2) PESADA por user_state (sono ruim) NÃO reduz carga
  assert.equal(
    evaluateDifficultyPolicy({
      difficulty: 'PESADA',
      cause: 'user_state',
      consecutiveTrainingHardSessions: 5,
    }),
    'NO_CHANGE',
  );

  // 3) 3x consecutivas PESADA por causa 'training' reduz 10%
  const priorTwo = [1, 2].map((i) => ({
    date: `2026-05-0${i}`,
    exerciseId: 'agachamento',
    exerciseName: 'Agachamento',
    repRangeLow: 8,
    repRangeHigh: 10,
    difficulty: 'PESADA' as const,
    cause: 'training' as const,
    pain: false,
    sets: [{ setNumber: 1, loadKg: 80, reps: 8, techniqueType: 'STRAIGHT_SET' as const, completed: true }],
  }));
  const regress = evaluateDoubleProgression({
    latest: {
      date: '2026-05-08',
      exerciseId: 'agachamento',
      exerciseName: 'Agachamento',
      repRangeLow: 8,
      repRangeHigh: 10,
      difficulty: 'PESADA',
      cause: 'training',
      pain: false,
      sets: [{ setNumber: 1, loadKg: 80, reps: 7, techniqueType: 'STRAIGHT_SET', completed: true }],
    },
    priorHistoryForExercise: priorTwo,
    isLowerBody: true,
  });
  assert.equal(regress.decision, 'REGRESS');
  assert.ok(regress.recommendedNextLoadKg < 80);

  // 4) Dor -> PAIN_SAFETY_HOLD imediato
  const hold = evaluateDoubleProgression({
    latest: {
      date: '2026-05-10',
      exerciseId: 'desenvolvimento',
      exerciseName: 'Desenvolvimento com Halteres',
      repRangeLow: 8,
      repRangeHigh: 12,
      difficulty: 'DOR',
      cause: 'training',
      pain: true,
      painRegion: 'ombro direito',
      sets: [{ setNumber: 1, loadKg: 16, reps: 12, techniqueType: 'STRAIGHT_SET', completed: true }],
    },
  });
  assert.equal(hold.decision, 'PAIN_SAFETY_HOLD');
  assert.equal(hold.recommendedNextLoadKg, 16);
});

test('Etapa 2: HiGHS WASM LP otimiza dia inteiro (INITIAL) e reorganiza restante (REOPTIMIZE) respeitando exclusões (tilápia + lactose) em múltiplos de 5g', async () => {
  // Filtro unificado exclui tilápia (containsFish=true + named match) e iogurte grego (lactose)
  const filtered = filterUnifiedCatalogByFacts(UNIFIED_FOOD_CATALOG, [
    'Não gosta de tilápia',
    'Intolerância à lactose',
  ]);
  assert.ok(!filtered.some((f) => f.id === 'tilapia'), 'Tilapia must be excluded');
  assert.ok(!filtered.some((f) => f.dietaryProperties.containsLactose), 'Lactose items must be excluded');
  // Mas frango, arroz, ovos, whey isolado permanecem!
  assert.ok(filtered.some((f) => f.id === 'chicken_breast'));
  assert.ok(filtered.some((f) => f.id === 'whey_isolate'));

  const target = calculateNutritionTargetV2({
    sex: 'masculino',
    age: 32,
    weightKg: 78,
    heightCm: 178,
    weeklyFrequency: 4,
    objective: 'recomposicao',
  });
  assert.ok(target.calories.target >= 1500);

  // INITIAL full day LP solve
  const fullDay = await generateFullDayPlanWithHighs({
    target,
    restrictionsAndExclusions: ['Não gosta de tilápia', 'Intolerância à lactose'],
    language: 'pt-BR',
  });
  assert.equal(fullDay.ok, true, 'HiGHS full day solve must succeed');
  assert.ok(fullDay.slots.length >= 2);
  for (const slot of fullDay.slots) {
    for (const item of slot.items) {
      assert.equal(item.grams % 5, 0, `${item.name} grams (${item.grams}) must be rounded to 5g step`);
      assert.notEqual(item.foodKey, 'tilapia');
      assert.notEqual(item.foodKey, 'greek_yogurt');
    }
  }
  // Macros within reasonable tolerance of target envelope
  assert.ok(
    Math.abs(fullDay.totals.calories - target.calories.target) <= target.calories.target * 0.15,
    `Solved kcal ${fullDay.totals.calories} too far from target ${target.calories.target}`,
  );

  // REOPTIMIZE remaining day LP solve via async capability
  let state = createInitialGutoState('2026-05-11');
  const f1 = upsertOperationalFact({
    existingFacts: state.operationalFacts,
    factType: 'FOOD_EXCLUSION',
    canonicalKey: 'food_excl:tilapia',
    summary: 'Não gosta de tilápia',
    value: { food: 'tilapia' },
    activeDate: '2026-05-11',
    source: 'user_declared',
    newId: 'fact-tilapia',
  });
  const f2 = upsertOperationalFact({
    existingFacts: f1.facts,
    factType: 'FOOD_CONSTRAINT',
    canonicalKey: 'food_constraint:lactose',
    summary: 'Intolerância à lactose',
    value: { constraint: 'lactose_free' },
    activeDate: '2026-05-11',
    source: 'user_declared',
    newId: 'fact-lactose',
  });
  state = { ...state, operationalFacts: f2.facts };

  const exec = await executeGutoCapabilityAsync(state, 'optimize_nutrition_plan', {
    mode: 'rebalance_remaining_day',
    extraConsumedCalories: 950,
    extraConsumedProtein: 35,
    extraConsumedCarbs: 90,
    extraConsumedFat: 45,
  });
  assert.equal(exec.result.ok, true);
  const suggested = (exec.result.data?.suggestedItems ?? []) as Array<{ foodId: string; grams: number }>;
  assert.ok(suggested.length > 0, 'HiGHS rebalance must return concrete food items');
  for (const item of suggested) {
    assert.equal(item.grams % 5, 0);
    assert.notEqual(item.foodId, 'tilapia');
    assert.notEqual(item.foodId, 'greek_yogurt');
  }
});

test('Etapa 2 (Hotfix): HiGHS soft-slack resolve almoço fora do plano com gordura quase zerada (moqueca 920 kcal / 45g G)', async () => {
  const solved = await rebalanceRemainingDayWithHighs({
    remainingCalories: 1220,
    remainingProtein: 87,
    remainingCarbs: 150,
    remainingFat: 6,
    restrictionsAndExclusions: ['Não gosta de tilápia', 'Intolerância à lactose'],
    language: 'pt-BR',
  });
  assert.equal(solved.ok, true, `Soft-slack must stay feasible even with 6g fat left (got ${solved.status}: ${solved.message})`);
  assert.ok(solved.suggestedItems.length >= 2);
  for (const item of solved.suggestedItems) {
    assert.equal(item.grams % 5, 0, `${item.name} must be rounded to 5g`);
    assert.notEqual(item.foodId, 'tilapia');
    assert.notEqual(item.foodId, 'greek_yogurt');
  }
  assert.ok(solved.totals.proteinGrams >= 65, `Protein should stay protected (${solved.totals.proteinGrams}g)`);
  assert.ok(solved.totals.fatGrams <= 30, `Fat should stay minimal (${solved.totals.fatGrams}g)`);
});

test('Etapa 2 (Hotfix): find_exercise_alternatives respeita PHYSICAL_CONSTRAINT e retorna nomes em italiano sem vazar português', async () => {
  let state = createInitialGutoState('2026-05-11');
  state = {
    ...state,
    settings: { ...state.settings, language: 'it-IT' },
  };
  const f = upsertOperationalFact({
    existingFacts: state.operationalFacts,
    factType: 'PHYSICAL_CONSTRAINT',
    canonicalKey: 'physical:spalla_destra',
    summary: 'Fastidio alla spalla destra',
    value: { region: 'ombro' },
    activeDate: '2026-05-11',
    source: 'user_declared',
    newId: 'fact-spalla',
  });
  state = { ...state, operationalFacts: f.facts };

  const exec = await executeGutoCapabilityAsync(state, 'find_exercise_alternatives', {
    sourceExerciseName: 'Panca piana con bilanciere',
    extraLimitation: 'dolore alla spalla destra',
  });
  assert.equal(exec.result.ok, true);
  const alts = (exec.result.data?.alternatives ?? []) as Array<{ name: string }>;
  assert.ok(alts.length > 0);
  const joined = alts.map((a) => a.name).join(' | ');
  for (const ptLeak of ['Supino', 'Puxada', 'Remada', 'Desenvolvimento', 'Halteres', 'Flexão']) {
    assert.ok(!joined.includes(ptLeak), `Italian alternatives leaked Portuguese term "${ptLeak}" in: ${joined}`);
  }
});

