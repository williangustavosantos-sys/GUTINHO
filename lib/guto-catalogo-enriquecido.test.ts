import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CATALOG_OPEN_GYM_MATCHES,
  CATALOG_WITHOUT_OPEN_GYM_MATCH,
} from './guto-catalog-correspondences';

const CATALOG_CORRESPONDENCES = CATALOG_OPEN_GYM_MATCHES;
const CATALOG_WITHOUT_CORRESPONDENCE = CATALOG_WITHOUT_OPEN_GYM_MATCH;
import {
  getCatalogById,
  registerCustomCatalogExercises,
  ValidatedExerciseCatalog,
} from './guto-exercise-catalog';
import {
  buildRoutineEngineCatalogue,
  isCatalogLimitationExcluded,
  listPrescribableCatalogExercises,
  resolveEnginePick,
} from './guto-routine-engine-adapter';
import {
  buildPersonalizedWeeklyPlan,
  deriveEquipmentAvailability,
  enforceEquipmentAvailability,
  enforceNoEquipmentExercises,
  validateDayFocusCoverage,
} from './guto-plans';
import { createCleanOnboardingState } from './guto-seed';
import {
  applyInitialCalibration,
  closeWeeklyCycle,
  completeActivationPacto,
  swapWorkoutExercise,
} from './guto-engine';
import type { GutoState, WorkoutExercise, WorkoutSession } from './guto-types';

// CATÁLOGO ENRIQUECIDO (fundador, 2026-12-18): o catálogo oficial de 89
// foi enriquecido DIRETAMENTE com a biblioteca OpenGym — correspondência
// por identidade auditada, instruções localizadas validadas nos três
// idiomas no próprio registro, proveniência rastreável — e virou a
// fonte ÚNICA de prescrição: geração inicial, evolução semanal,
// substituições, adaptações e editor do Coach leem o mesmo módulo.
// Estes testes são a contraprova permanente do enriquecimento, da
// localização, da coerência de foco e da integração completa.

const EXPECTED_UNPROGRAMMABLE = [
  'crucifixo_inverso_maquina',
  'elevacao_frontal_anilha',
  'elevacao_frontal_sentado_barra',
  'elevacao_lateral_halter_sentado',
  'elevacao_lateral_simultanea_sentado',
  'elevacao_lateral_unilateral_banco',
  'afundo_halter',
  'agachamento_isometrico_parede',
  'sobe_desce_caixote_unilateral',
];

test('CAT-1: correspondências auditadas cobrem o catálogo sem sobreposição e batem com o registro enriquecido', () => {
  // Migração registrada (unificação de fontes, 2026-12-18): o catálogo
  // cresceu de 89 para 126. A auditoria de correspondências OpenGym
  // continua cobrindo os 89 ORIGINAIS (71 com / 18 sem); os 37
  // registros novos (36 Workout Free Videos + pullover do Wger) não
  // passam por esta tabela — cada um carrega a proveniência da própria
  // fonte, provada no fim deste teste.
  assert.equal(ValidatedExerciseCatalog.length, 126);
  assert.equal(CATALOG_CORRESPONDENCES.length, 71);
  assert.equal(CATALOG_WITHOUT_CORRESPONDENCE.length, 18);
  const matched = new Set(CATALOG_CORRESPONDENCES.map((c) => c.catalogId));
  const unmatched = new Set(CATALOG_WITHOUT_CORRESPONDENCE.map((c) => c.catalogId));
  assert.equal(matched.size, 71);
  assert.equal(unmatched.size, 18);
  for (const id of matched) assert.ok(!unmatched.has(id), `${id} nas duas listas`);
  for (const entry of ValidatedExerciseCatalog) {
    if (matched.has(entry.id) || unmatched.has(entry.id)) continue;
    // Fora da auditoria OpenGym só pode estar registro de fonte nova,
    // com a proveniência declarada no próprio registro.
    assert.ok(
      entry.wfvSlug || entry.wgerExerciseId,
      `${entry.id} fora da auditoria OpenGym e sem fonte própria declarada`,
    );
  }
  const outsideAudit = ValidatedExerciseCatalog.filter(
    (entry) => !matched.has(entry.id) && !unmatched.has(entry.id),
  );
  assert.equal(outsideAudit.length, 37, 'os registros novos são exatamente os das fontes novas');
  for (const c of CATALOG_CORRESPONDENCES) {
    const entry = getCatalogById(c.catalogId);
    assert.ok(entry, `${c.catalogId} sem registro no catálogo`);
    assert.equal(entry.importedExerciseId, c.importedId, `${c.catalogId}: importedExerciseId diverge da tabela`);
    assert.ok(entry.instructionsByLanguage, `${c.catalogId} sem instruções enriquecidas`);
  }
  for (const c of CATALOG_WITHOUT_CORRESPONDENCE) {
    assert.ok(c.reason.length > 10, `${c.catalogId} sem motivo registrado`);
    const entry = getCatalogById(c.catalogId);
    assert.equal(entry?.importedExerciseId, undefined, `${c.catalogId} ganhou correspondência sem auditoria`);
  }
});

test('CAT-2: fidelidade de localização — três idiomas, mesmo número de passos, proveniência declarada; nível só com fonte declarada (OpenGym não tem)', () => {
  let ptFromSource = 0;
  let ptValidatedTranslation = 0;
  for (const c of CATALOG_CORRESPONDENCES) {
    const entry = getCatalogById(c.catalogId)!;
    const byLang = entry.instructionsByLanguage!;
    const counts = (['pt-BR', 'it-IT', 'en-US'] as const).map((l) => byLang[l]?.length ?? 0);
    assert.ok(counts.every((n) => n >= 1), `${c.catalogId}: idioma sem instruções ${counts}`);
    assert.equal(counts[0], counts[2], `${c.catalogId}: passos PT != EN (${counts})`);
    assert.equal(counts[1], counts[2], `${c.catalogId}: passos IT != EN (${counts})`);
    assert.equal(entry.instructionsProvenance?.it, 'opengym-i18n');
    const pt = entry.instructionsProvenance?.pt;
    if (pt === 'opengym-i18n') ptFromSource += 1;
    else if (pt === 'validated-translation') ptValidatedTranslation += 1;
    else assert.fail(`${c.catalogId}: proveniência PT inesperada ${pt}`);
  }
  // A fonte tem PT-BR para 1.324 dos 5.632 registros completos; dos 71
  // correspondentes, 49 vieram da fonte e 22 foram traduzidos com
  // fidelidade validada (mesmo número de passos, conferência cruzada).
  assert.equal(ptFromSource, 49);
  assert.equal(ptValidatedTranslation, 22);
  // A biblioteca OpenGym NÃO tem nível em nenhum registro (0/6.554) —
  // e continua sem: nível agora EXISTE no catálogo, mas só onde outra
  // fonte o declara (MoveYourBody ou Workout Free Videos), com a
  // proveniência no próprio registro (migração da unificação,
  // 2026-12-18). Nível sem fonte segue proibido — inventar, não.
  let withLevel = 0;
  for (const entry of ValidatedExerciseCatalog) {
    if (entry.level === undefined) continue;
    withLevel += 1;
    assert.ok(
      entry.moveyourbodyId || entry.wfvSlug,
      `${entry.id} tem level sem fonte declarada`,
    );
  }
  assert.ok(withLevel > 0, 'nenhum nível importado — as fontes novas não foram ligadas');
});

test('CAT-3: metadados corrigidos pela evidência — remada cavalinho é T-bar nos três idiomas', () => {
  const tbar = getCatalogById('remada_cavalinho')!;
  assert.equal(tbar.namesByLanguage['en-US'], 'T-bar row');
  assert.equal(tbar.namesByLanguage['it-IT'], 'Rematore T-bar');
  assert.equal(tbar.namesByLanguage['pt-BR'], 'Remada cavalinho');
  assert.ok(!(tbar.aliasesByLanguage['en-US'] ?? []).includes('Bent-over row'));
  // E o exercício continua FORA do pool: a fonte não tem a remada T
  // bilateral do vídeo oficial — correção de nome não fabrica
  // correspondência.
  assert.equal(resolveEnginePick('remada_cavalinho'), null);
});

test('CAT-4: coerência de foco — dia de costas e bíceps só com prancha REPROVA; o plano real de 5 dias cobre o dia de puxar', () => {
  // Contraprova literal do fundador: "um treino denominado costas e
  // bíceps não pode entregar apenas uma prancha".
  const plankOnly = validateDayFocusCoverage(
    {
      title: 'Puxar — Costas & Bíceps',
      exercises: [{ catalogId: 'prancha_isometrica' } as WorkoutExercise],
    },
    ['costas', 'bracos'],
  );
  assert.equal(plankOnly.complete, false);
  assert.deepEqual(plankOnly.missingGroups, ['costas', 'bracos']);

  const seedState = createCleanOnboardingState({ dateIso: '2026-12-14', partnerName: 'Test' });
  const plan = buildPersonalizedWeeklyPlan({
    calibration: {
      ...seedState.activation.calibration,
      trainingLocation: 'academia completa',
      trainingDaysPerWeek: 5,
      sessionDurationMin: 60,
      limitations: '',
      fitnessLevel: 'avancado',
    },
    objective: 'hipertrofia',
    seed: 'founder-demo',
  });
  // Migração (rodada final, 2026-12-18): quem decide o plano de 5 dias
  // agora é o Workout Splits (o RE saiu do caminho de decisão).
  assert.equal(plan.generation?.decidedBy, 'workout-splits');
  assert.equal(plan.generation?.focusCoverage?.complete, true);
  const pullDay = plan.days.find((d) => !d.isRestDay && d.title.startsWith('Puxar'));
  assert.ok(pullDay, 'plano de 5 dias sem dia de puxar');
  const pullCheck = validateDayFocusCoverage(pullDay, ['costas', 'bracos']);
  assert.equal(pullCheck.complete, true);
  assert.ok(pullDay.exercises.length >= 3, 'dia de puxar precisa de costas E bíceps, não um exercício só');
  const groups = new Set(
    pullDay.exercises.map((e) => getCatalogById(e.catalogId ?? '')?.muscleGroup),
  );
  assert.ok(groups.has('costas'));
  assert.ok(groups.has('bracos'));
});

test('CAT-5: evolução semanal enxerga o catálogo enriquecido — troca por complexidade usa level quando ele existe no registro', () => {
  // Nenhum registro oficial tem level (a fonte não tem o campo); o
  // fechamento já lia getCatalogById — este teste injeta registros no
  // MESMO catálogo agregado (fluxo do Estúdio) e prova que a alavanca
  // de complexidade consome level/substitutes dele, sem segunda base.
  const flexao = getCatalogById('flexao')!;
  registerCustomCatalogExercises([
    { ...flexao, id: 'cat_teste_base', level: 'beginner', substitutes: ['cat_teste_avancado'] },
    { ...flexao, id: 'cat_teste_avancado', level: 'intermediate', substitutes: undefined },
  ]);
  assert.equal(getCatalogById('cat_teste_base')?.level, 'beginner');

  let state = createCleanOnboardingState({ dateIso: '2026-12-14', partnerName: 'Test' });
  state = applyInitialCalibration(
    state,
    { ...state.activation.calibration, country: 'Brasil', city: 'São Paulo', weightKg: 70 },
    'recomposicao',
  );
  state = completeActivationPacto(state);
  const mkExercise = (id: string): WorkoutExercise =>
    ({
      id,
      catalogId: 'cat_teste_base',
      name: 'Flexão de braços',
      muscleGroup: 'Peito',
      equipment: 'peso_corporal',
      restSeconds: 60,
      repRangeLow: 8,
      repRangeHigh: 12,
      sets: [1, 2, 3].map((n) => ({ id: `${id}-s${n}`, reps: 12, weightKg: 0, completed: false })),
    }) as WorkoutExercise;
  const days = [0, 1, 2, 3, 4, 5, 6].map((dow) => {
    const training = dow === 1 || dow === 3 || dow === 5;
    return {
      dayOfWeek: dow as 0 | 1 | 2 | 3 | 4 | 5 | 6,
      isRestDay: !training,
      title: training ? 'Treino' : 'Descanso',
      focus: training ? 'Corpo inteiro' : 'Descanso',
      durationMin: training ? 50 : 0,
      scheduledTime: '07:30',
      exercises: training ? [mkExercise(`ex-${dow}`)] : [],
    };
  });
  const historyEntry = (id: string, date: string) => ({
    id,
    date,
    title: 'Treino',
    status: 'concluido' as const,
    durationMin: 40,
    baseDurationMin: 40,
    adapted: false,
    completedSets: 3,
    totalSets: 3,
    tonnageKg: 0,
    validatedAt: `${date}T18:00:00.000Z`,
  });
  const feedback = (date: string, sessionId: string) => ({
    date,
    sourceSessionId: sessionId,
    provenanceStatus: 'verified' as const,
    prescriptionVersion: 1,
    exerciseId: 'cat_teste_base',
    exerciseName: 'Flexão de braços',
    repRangeLow: 8,
    repRangeHigh: 12,
    difficulty: 'FACIL' as const,
    cause: null,
    pain: false,
    sets: [1, 2, 3].map((n) => ({
      setNumber: n,
      loadKg: 0,
      reps: 12,
      techniqueType: 'STRAIGHT_SET' as const,
      completed: true,
    })),
  });
  const withWeek: GutoState = {
    ...state,
    weeklyPlan: { ...state.weeklyPlan, planVersion: 1, prescribedBy: 'guto_initial', days },
    workoutHistory: [
      historyEntry('wh-1', '2026-12-14'),
      historyEntry('wh-2', '2026-12-16'),
      historyEntry('wh-3', '2026-12-18'),
    ],
    exerciseFeedbackHistory: [feedback('2026-12-14', 'wh-1'), feedback('2026-12-16', 'wh-2')],
  };
  const closed = closeWeeklyCycle(withWeek, '2026-12-14');
  const report = closed.weeklyCycleReports?.[0];
  assert.ok(report);
  assert.equal(report.outcome, 'EVOLVE');
  const swap = (report.changes ?? []).find((c) => c.kind === 'exercise_swap');
  assert.ok(swap, 'a troca por complexidade não aconteceu');
  const swappedIds = closed.weeklyPlan.days.flatMap((d) =>
    d.exercises.map((e) => e.catalogId),
  );
  assert.ok(swappedIds.includes('cat_teste_avancado'), 'o plano novo não usa o substituto de nível maior');
});

test('CAT-6: substituição de sessão resolve pelo catálogo enriquecido, sem par KB', () => {
  let state = createCleanOnboardingState({ dateIso: '2026-12-14', partnerName: 'Test' });
  state = applyInitialCalibration(
    state,
    { ...state.activation.calibration, country: 'Brasil', city: 'São Paulo', weightKg: 70 },
    'recomposicao',
  );
  state = completeActivationPacto(state);
  const workout: WorkoutSession = {
    ...state.workout,
    title: 'Treino',
    durationMin: 40,
    baseDurationMin: 40,
    status: 'pendente',
    prescribedBy: 'guto',
    exercises: [
      {
        id: 'ex-sup',
        name: 'Supino reto com barra',
        muscleGroup: 'Peito',
        equipment: 'barra',
        restSeconds: 90,
        sets: [{ id: 'ex-sup-s1', reps: 10, weightKg: 0, completed: false }],
      } as WorkoutExercise,
    ],
  };
  // Perdigueiro: antes só "existia" pelo par falso com Pallof (rejeitado).
  // Hoje resolve como ele mesmo, pelo catálogo enriquecido.
  const swapped = swapWorkoutExercise(workout, {
    targetExerciseQuery: 'Supino reto com barra',
    replacementKbIdOrName: 'perdigueiro',
  });
  assert.equal(swapped.ok, true, swapped.error);
  assert.equal(swapped.replacementCatalogId, 'perdigueiro');
});

test('CAT-7: guarda de equipamento lê o catálogo enriquecido (padrão, depois grupo) — nunca inventa substituto', () => {
  const availability = deriveEquipmentAvailability('em casa, so halteres e banco');
  assert.equal(availability.mode, 'limited');
  // Remada em cabo (cabo não declarado): o substituto é a remada com
  // halter de mesmo padrão (puxar horizontal) — serrote.
  const cable: WorkoutExercise = {
    id: 'x1',
    catalogId: 'remada_baixa_polia',
    name: 'Remada baixa na polia',
    muscleGroup: 'Costas',
    equipment: 'cabo',
    restSeconds: 60,
    sets: [{ id: 'x1-s1', reps: 12, weightKg: 0, completed: false }],
  } as WorkoutExercise;
  const out = enforceEquipmentAvailability([cable], availability, 'pt-BR');
  assert.equal(out.length, 1);
  assert.equal(out[0].catalogId, 'serrote');
  assert.equal(out[0].equipment, 'halteres');

  // Sem equipamentos: supino com barra vira flexão (mesmo padrão,
  // peso corporal), não some nem vira outro grupo.
  const barbell: WorkoutExercise = {
    id: 'x2',
    catalogId: 'supino_reto',
    name: 'Supino reto com barra',
    muscleGroup: 'Peito',
    equipment: 'barra',
    restSeconds: 60,
    sets: [{ id: 'x2-s1', reps: 10, weightKg: 0, completed: false }],
  } as WorkoutExercise;
  const bw = enforceNoEquipmentExercises([barbell], 'pt-BR');
  assert.equal(bw.length, 1);
  assert.equal(bw[0].catalogId, 'flexao');
  assert.equal(bw[0].equipment, 'peso_corporal');
});

test('CAT-8: pool por critério — 71 correspondências, 68 no pool do RE, 59 programáveis, 107 prescritíveis no pool unificado', () => {
  const { catalogue, report } = buildRoutineEngineCatalogue();
  // Migração (unificação, 2026-12-18): catálogo total 126; o pool do
  // construtor RE (que exige correspondência OpenGym) não muda.
  assert.equal(report.catalogTotal, 126);
  assert.equal(report.openGymMatched, 71);
  assert.equal(report.inPool, 68);
  assert.equal(catalogue.length, 68);
  assert.equal(report.programmable, 59);
  assert.deepEqual(report.unprogrammableCatalogIds, EXPECTED_UNPROGRAMMABLE);
  const prescribable = listPrescribableCatalogExercises();
  // Pool prescritível UNIFICADO (unificação, 2026-12-18): 107 dos 126
  // registros — os 70 de antes + os 37 das fontes novas validadas;
  // corda_naval continua fora (equipamento sem tradução para o
  // vocabulário do app — fail-closed registrado).
  assert.equal(prescribable.length, 107);
  assert.ok(prescribable.some((c) => c.id === 'cadeira_abdutora'));
  assert.ok(prescribable.some((c) => c.id === 'cadeira_adutora'));
  assert.ok(!prescribable.some((c) => c.id === 'corda_naval'));
  // Segurança pelo catálogo: quem tem avoidIfTags cruzando com a
  // limitação é excluído pelo helper único que TODOS os caminhos usam
  // (o burpee carrega lower_back no próprio registro; a flexão não
  // carrega tag lombar). A exclusão do supino por ombro vem do estresse
  // articular da KB no par válido — provada em RE-ADAPTER-2 pelo
  // helper combinado.
  const burpee = getCatalogById('burpee')!;
  assert.equal(isCatalogLimitationExcluded(burpee, ['lombar']), true);
  const flexaoEntry = getCatalogById('flexao')!;
  assert.equal(isCatalogLimitationExcluded(flexaoEntry, ['lombar']), false);
});
