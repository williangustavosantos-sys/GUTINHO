import test from 'node:test';
import assert from 'node:assert/strict';
import { createCleanOnboardingState } from './guto-seed';
import {
  advanceStateToDate,
  applyInitialCalibration,
  closeWeeklyCycle,
  completeActivationPacto,
} from './guto-engine';
import { buildPersonalizedWeeklyPlan } from './guto-plans';
import { ensurePlannedActionCommunication } from './guto-proactive';
import type { BodyCalibration, GutoState, WorkoutExercise } from './guto-types';

// CONTRATO DE TREINO v1.2 (fundador, 17/12/2026): geração individualizada
// por divisão/frequência sem fórmula de carga; fechamento semanal como
// revisão do PROGRAMA (manter/evoluir/ajustar/proteger/encaminhar);
// métodos representados estruturalmente; comunicação composta do
// resultado estrutural oficial.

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

function trainingDays(plan: ReturnType<typeof buildPersonalizedWeeklyPlan>) {
  return plan.days.filter((d) => !d.isRestDay);
}

test('GEN-1: perfis de 2, 3, 4 e 5 dias geram programas estruturalmente diferentes', () => {
  const p2 = buildPersonalizedWeeklyPlan({ calibration: calibration({ trainingDaysPerWeek: 2 }), objective: 'hipertrofia' });
  const p3 = buildPersonalizedWeeklyPlan({
    calibration: calibration({ trainingDaysPerWeek: 3, fitnessLevel: 'voltando' }),
    objective: 'hipertrofia',
  });
  const p4 = buildPersonalizedWeeklyPlan({ calibration: calibration({ trainingDaysPerWeek: 4 }), objective: 'hipertrofia' });
  const p5 = buildPersonalizedWeeklyPlan({ calibration: calibration({ trainingDaysPerWeek: 5 }), objective: 'hipertrofia' });

  assert.equal(trainingDays(p2).length, 2);
  assert.equal(trainingDays(p3).length, 3);
  assert.equal(trainingDays(p4).length, 4);
  assert.equal(trainingDays(p5).length, 5);

  const titles = (p: typeof p2) => trainingDays(p).map((d) => d.title).join('|');
  assert.match(titles(p2), /Full Body A/);
  assert.match(titles(p2), /Full Body B/);
  assert.match(titles(p4), /Superiores A/);
  assert.match(titles(p4), /Inferiores B/);
  assert.match(titles(p5), /Empurrar/);
  assert.match(titles(p5), /Puxar/);
  assert.match(titles(p5), /Pernas/);
  assert.notEqual(titles(p2), titles(p4));
  assert.notEqual(titles(p4), titles(p5));
});

test('GEN-2: nenhuma carga é calculada — sexo, peso e nível não mudam carga alguma', () => {
  const male = buildPersonalizedWeeklyPlan({
    calibration: calibration({ sex: 'masculino', weightKg: 95, fitnessLevel: 'avancado', trainingDaysPerWeek: 4 }),
    objective: 'performance',
  });
  const female = buildPersonalizedWeeklyPlan({
    calibration: calibration({ sex: 'feminino', weightKg: 55, fitnessLevel: 'avancado', trainingDaysPerWeek: 4 }),
    objective: 'performance',
  });
  for (const plan of [male, female]) {
    for (const day of trainingDays(plan)) {
      for (const ex of day.exercises) {
        assert.ok(ex.sets.every((s) => s.weightKg === 0), `${ex.name} nasceu com carga prescrita`);
        if (ex.equipment && ex.equipment !== 'peso_corporal') {
          assert.equal(ex.loadPending, true, `${ex.name} deveria nascer com carga pendente`);
        } else {
          assert.equal(ex.loadPending, false);
        }
      }
    }
  }
  const shape = (p: typeof male) =>
    trainingDays(p).map((d) => `${d.title}:${d.exercises.map((e) => `${e.name}x${e.sets.length}`).join(',')}`).join('|');
  assert.equal(shape(male), shape(female), 'sexo/peso não podem mudar a estrutura gerada além do declarado');
});

test('GEN-3: dias declarados são respeitados (ter/qui) e duração curta vira circuito executável', () => {
  const declared = buildPersonalizedWeeklyPlan({
    calibration: calibration({ availableWeekdays: [2, 4] }),
    objective: 'recomposicao',
  });
  assert.deepEqual(
    trainingDays(declared).map((d) => d.dayOfWeek),
    [2, 4],
  );

  const circuit = buildPersonalizedWeeklyPlan({
    calibration: calibration({ trainingDaysPerWeek: 3, sessionDurationMin: 25 }),
    objective: 'definicao',
  });
  for (const day of trainingDays(circuit)) {
    // Pós-auditoria (2026-12-18): o circuito corporal de academia usa
    // os slots com par validado — puxada e dobradiça NÃO têm
    // demonstração oficial no circuito (remada curvada/stiff eram
    // pares falsos) e o slot cai, sem preenchimento: 3 exercícios.
    assert.ok(day.exercises.length >= 3);
    const blockIds = new Set(day.exercises.map((e) => e.blockId));
    assert.equal(blockIds.size, 1, 'o circuito é UM bloco');
    assert.ok(day.exercises.every((e) => e.blockKind === 'circuit'));
    assert.deepEqual(
      day.exercises.map((e) => e.blockPosition),
      day.exercises.map((_, i) => i + 1),
    );
  }
});

test('GEN-4: blocos estruturais íntegros em TODOS os programas gerados — bloco só existe completo', () => {
  // Pós-auditoria (2026-12-18): com o pool validado de 11 exercícios, a
  // geração não forma supersérie em nenhum perfil — os dias de
  // superiores/empurrar/puxar têm no máximo 3 exercícios (o overlay do
  // motor exige 4) e os pares de slots dos templates da organização
  // perderam membros para a auditoria de identidade (puxada frontal,
  // elevação lateral no cabo, remada de peito apoiado não têm
  // demonstração oficial). O mecanismo de blocos da Missão está
  // intacto; o que a geração precisa garantir — e este teste cobra em
  // todos os perfis — é a INTEGRIDADE: nenhum bloco órfão, nenhuma
  // supersérie de um membro só, circuito sempre re-sequenciado.
  // A supersérie gerada volta quando o pool ganhar exercícios
  // validados de puxada/acessórios.
  // Atualização (rodada final, 2026-12-18): com o catálogo unificado
  // (126) e o programador Workout Splits, a supersérie VOLTOU a se
  // formar nos perfis avançados de academia — e a integridade cobrada
  // aqui morde de verdade: a fonte prescreve séries por slot, então a
  // geração equaliza as voltas dos dois membros do bloco (buildWsDays).
  const profiles: Array<Partial<BodyCalibration>> = [
    { fitnessLevel: 'avancado', trainingDaysPerWeek: 4 },
    { fitnessLevel: 'avancado', trainingDaysPerWeek: 5 },
    { trainingDaysPerWeek: 6 },
    { trainingDaysPerWeek: 3, sessionDurationMin: 25 },
    { trainingLocation: 'casa, sem equipamentos', trainingDaysPerWeek: 3 },
    { trainingLocation: 'em casa, so halteres', trainingDaysPerWeek: 4 },
    { trainingDaysPerWeek: 2 },
  ];
  let circuitBlocks = 0;
  for (const profile of profiles) {
    const plan = buildPersonalizedWeeklyPlan({ calibration: calibration(profile), objective: 'hipertrofia' });
    for (const day of trainingDays(plan)) {
      const byBlock = new Map<string, WorkoutExercise[]>();
      for (const ex of day.exercises) {
        if (ex.blockId) byBlock.set(ex.blockId, [...(byBlock.get(ex.blockId) ?? []), ex]);
      }
      for (const [blockId, members] of byBlock) {
        const kind = members[0].blockKind;
        if (kind === 'superset') {
          assert.equal(members.length, 2, `${day.title}: supersérie ${blockId} órfã`);
          assert.deepEqual(members.map((m) => m.blockPosition).sort(), [1, 2]);
          assert.equal(members[0].sets.length, members[1].sets.length, 'membros do bloco têm o mesmo número de voltas');
        } else if (kind === 'circuit') {
          circuitBlocks++;
          assert.deepEqual(
            members.map((m) => m.blockPosition),
            members.map((_, i) => i + 1),
            `${day.title}: circuito não re-sequenciado após a filtragem de slots`,
          );
        }
      }
    }
  }
  assert.ok(circuitBlocks >= 1, 'o circuito continua formando bloco estrutural');
});

test('GEN-5: casa sem equipamentos gera só peso corporal', () => {
  const plan = buildPersonalizedWeeklyPlan({
    calibration: calibration({ trainingLocation: 'casa, sem equipamentos', trainingDaysPerWeek: 3 }),
    objective: 'recomposicao',
  });
  for (const day of trainingDays(plan)) {
    for (const ex of day.exercises) {
      assert.equal(ex.equipment, 'peso_corporal', `${ex.name} exige equipamento em casa sem equipamentos`);
    }
  }
});

// ---------------------------------------------------------------------------
// Revisão semanal do programa
// ---------------------------------------------------------------------------

function exercise(id: string, name: string, setsCount = 3, weightKg = 0): WorkoutExercise {
  return {
    id,
    name,
    muscleGroup: 'Peito',
    equipment: 'halteres',
    restSeconds: 60,
    repRangeLow: 8,
    repRangeHigh: 12,
    loadPending: weightKg === 0,
    sets: Array.from({ length: setsCount }, (_, i) => ({
      id: `${id}-s${i + 1}`,
      reps: 10,
      weightKg,
      completed: false,
    })),
  } as WorkoutExercise;
}

function controlledState(planOverrides: Record<string, unknown> = {}): GutoState {
  let state = createCleanOnboardingState({ dateIso: '2026-12-14', partnerName: 'Test' });
  state = applyInitialCalibration(
    state,
    { ...state.activation.calibration, country: 'Brasil', city: 'São Paulo', weightKg: 70 },
    'recomposicao',
  );
  state = completeActivationPacto(state);
  const days = [0, 1, 2, 3, 4, 5, 6].map((dow) => {
    const training = dow === 1 || dow === 3 || dow === 5;
    return {
      dayOfWeek: dow as 0 | 1 | 2 | 3 | 4 | 5 | 6,
      isRestDay: !training,
      title: training ? 'Treino' : 'Descanso',
      focus: training ? 'Corpo inteiro' : 'Descanso',
      durationMin: training ? 50 : 0,
      scheduledTime: '07:30',
      exercises: training
        ? [exercise('ex-sup', 'Supino com halteres'), exercise('ex-agach', 'Agachamento com barra')]
        : [],
    };
  });
  return {
    ...state,
    weeklyPlan: {
      ...state.weeklyPlan,
      planVersion: 1,
      prescribedBy: 'guto_initial' as const,
      days,
      ...planOverrides,
    },
    safetyReadiness: {
      physical: 'confirmed',
      food: 'confirmed',
      physicalConfirmedAt: '2026-12-10T09:00:00.000Z',
      foodConfirmedAt: '2026-12-10T09:05:00.000Z',
    },
  };
}

function historyEntry(id: string, date: string) {
  return {
    id,
    date,
    title: 'Treino',
    status: 'concluido' as const,
    durationMin: 50,
    baseDurationMin: 50,
    adapted: false,
    completedSets: 6,
    totalSets: 6,
    tonnageKg: 0,
    validatedAt: `${date}T18:00:00.000Z`,
  };
}

function feedback(
  date: string,
  sessionId: string,
  exerciseName: string,
  difficulty: 'FACIL' | 'BOA' | 'PESADA' | 'DOR',
  extra: Record<string, unknown> = {},
) {
  return {
    date,
    sourceSessionId: sessionId,
    provenanceStatus: 'verified' as const,
    prescriptionVersion: 1,
    exerciseId: exerciseName.toLowerCase().replace(/[^a-z0-9]+/g, '_'),
    exerciseName,
    repRangeLow: 8,
    repRangeHigh: 12,
    difficulty,
    cause: null,
    pain: difficulty === 'DOR',
    sets: [1, 2, 3].map((n) => ({
      setNumber: n,
      loadKg: 0,
      reps: 12,
      techniqueType: 'STRAIGHT_SET' as const,
      completed: true,
    })),
    ...extra,
  };
}

const WEEK_HISTORY = [
  historyEntry('wh-1', '2026-12-14'),
  historyEntry('wh-2', '2026-12-16'),
  historyEntry('wh-3', '2026-12-18'),
];

test('WK12-1: semana completa e sustentadamente fácil EVOLUI o programa (estrutura), sem tocar em carga', () => {
  const state: GutoState = {
    ...controlledState(),
    workoutHistory: WEEK_HISTORY,
    exerciseFeedbackHistory: [
      feedback('2026-12-14', 'wh-1', 'Supino com halteres', 'FACIL'),
      feedback('2026-12-16', 'wh-2', 'Agachamento com barra', 'FACIL'),
    ],
  };
  const closed = closeWeeklyCycle(state, '2026-12-14');
  const report = closed.weeklyCycleReports?.[0];
  assert.ok(report);
  assert.equal(report.outcome, 'EVOLVE');
  assert.ok((report.changes ?? []).length >= 1);
  assert.equal(report.decisions.length, 0, 'decisões de carga não existem mais');
  assert.equal(closed.weeklyPlan.planVersion, 2);
  // Nenhuma carga prescrita: todos os sets do plano seguem sem carga.
  for (const day of closed.weeklyPlan.days) {
    for (const ex of day.exercises) {
      assert.ok(ex.sets.every((s) => s.weightKg === 0));
    }
  }
  assert.equal(
    Object.values(closed.learnedLoadsByExercise ?? {}).some((e) => e.decision === 'PROGRESS'),
    false,
    'fechamento não escreve progressão de carga',
  );
  const opening = (closed.proactivePlannedActions ?? []).find((a) => a.kind === 'weekly_opening');
  assert.ok(opening);
  assert.ok(!/kg/.test(opening.summary), `summary não pode falar de carga: ${opening.summary}`);
  assert.match(opening.summary, /Evolução do programa aplicada/);
  // Readback: a primeira sessão da nova semana já carrega a mudança.
  const advanced = advanceStateToDate(closed, '2026-12-21');
  const supino = advanced.workout.exercises.find((e) => e.name === 'Supino com halteres');
  assert.ok(supino);
  const change = (report.changes ?? []).find((c) => c.exerciseName === 'Supino com halteres');
  if (change?.kind === 'sets_change') {
    assert.equal(supino.sets.length, 4, 'a sessão da nova semana já nasce com a série a mais');
  }
});

test('WK12-2: um único Fácil NÃO evolui; semana na medida MANTÉM o programa', () => {
  const single: GutoState = {
    ...controlledState(),
    workoutHistory: [historyEntry('wh-1', '2026-12-14')],
    exerciseFeedbackHistory: [feedback('2026-12-14', 'wh-1', 'Supino com halteres', 'FACIL')],
  };
  const closedSingle = closeWeeklyCycle(single, '2026-12-14');
  assert.equal(closedSingle.weeklyCycleReports?.[0]?.outcome, 'MAINTAIN');
  assert.equal(closedSingle.weeklyPlan.planVersion, 1);
  assert.equal(
    (closedSingle.proactivePlannedActions ?? []).some((a) => a.kind === 'weekly_opening'),
    false,
  );

  const onTrack: GutoState = {
    ...controlledState(),
    workoutHistory: WEEK_HISTORY,
    exerciseFeedbackHistory: [
      feedback('2026-12-14', 'wh-1', 'Supino com halteres', 'BOA'),
      feedback('2026-12-16', 'wh-2', 'Agachamento com barra', 'BOA'),
    ],
  };
  const closedOnTrack = closeWeeklyCycle(onTrack, '2026-12-14');
  assert.equal(closedOnTrack.weeklyCycleReports?.[0]?.outcome, 'MAINTAIN');
  assert.ok(closedOnTrack.weeklyCycleReports?.[0]?.reasonCodes?.includes('ON_TRACK'));
  assert.equal(closedOnTrack.weeklyPlan.planVersion, 1);
});

test('WK12-3: PESADA por treino repetida REDUZ o estímulo; PESADA por estado do usuário NÃO reduz', () => {
  const hard: GutoState = {
    ...controlledState(),
    workoutHistory: WEEK_HISTORY,
    exerciseFeedbackHistory: [
      feedback('2026-12-14', 'wh-1', 'Supino com halteres', 'PESADA', { cause: 'training' }),
      feedback('2026-12-16', 'wh-2', 'Supino com halteres', 'PESADA', { cause: 'training' }),
      feedback('2026-12-18', 'wh-3', 'Supino com halteres', 'PESADA', { cause: 'training' }),
    ],
  };
  const closedHard = closeWeeklyCycle(hard, '2026-12-14');
  const report = closedHard.weeklyCycleReports?.[0];
  assert.equal(report?.outcome, 'ADAPT_REDUCE');
  const supino = closedHard.weeklyPlan.days
    .flatMap((d) => d.exercises)
    .find((e) => e.name === 'Supino com halteres');
  assert.equal(supino?.sets.length, 2, 'volume reduzido de 3 para 2 séries');

  const tired: GutoState = {
    ...controlledState(),
    workoutHistory: WEEK_HISTORY,
    exerciseFeedbackHistory: [
      feedback('2026-12-14', 'wh-1', 'Supino com halteres', 'PESADA', { cause: 'user_state' }),
      feedback('2026-12-16', 'wh-2', 'Supino com halteres', 'PESADA', { cause: 'user_state' }),
      feedback('2026-12-18', 'wh-3', 'Supino com halteres', 'PESADA', { cause: 'user_state' }),
    ],
  };
  const closedTired = closeWeeklyCycle(tired, '2026-12-14');
  assert.equal(closedTired.weeklyCycleReports?.[0]?.outcome, 'MAINTAIN');
  assert.ok(closedTired.weeklyCycleReports?.[0]?.reasonCodes?.includes('USER_STATE_RECOVERY'));
});

test('WK12-4: dor no fechamento PROTEGE o programa (sem evolução, com trava e alerta)', () => {
  const state: GutoState = {
    ...controlledState(),
    workoutHistory: WEEK_HISTORY,
    exerciseFeedbackHistory: [
      feedback('2026-12-14', 'wh-1', 'Supino com halteres', 'FACIL'),
      feedback('2026-12-16', 'wh-2', 'Agachamento com barra', 'DOR'),
    ],
  };
  const closed = closeWeeklyCycle(state, '2026-12-14');
  const report = closed.weeklyCycleReports?.[0];
  assert.equal(report?.outcome, 'PROTECT');
  assert.equal(closed.weeklyPlan.planVersion, 1, 'programa não muda numa semana com dor');
  assert.equal(closed.learnedLoadsByExercise?.['agachamento_com_barra']?.decision, 'PAIN_SAFETY_HOLD');
  assert.ok(closed.coachAlerts.some((a) => a.kind === 'limitation_flagged'));
});

test('WK12-5: ficha do profissional NÃO é evoluída — a revisão ENCAMINHA ao Coach', () => {
  const state: GutoState = {
    ...controlledState({
      prescribedBy: 'coach' as const,
      coachName: 'Coach Marcos',
      lockedByProfessional: true,
      modality: 'professional' as const,
    }),
    workoutHistory: WEEK_HISTORY,
    exerciseFeedbackHistory: [
      feedback('2026-12-14', 'wh-1', 'Supino com halteres', 'FACIL'),
      feedback('2026-12-16', 'wh-2', 'Agachamento com barra', 'FACIL'),
    ],
  };
  const closed = closeWeeklyCycle(state, '2026-12-14');
  const report = closed.weeklyCycleReports?.[0];
  assert.equal(report?.outcome, 'REFER');
  assert.equal(closed.weeklyPlan.planVersion, 1);
  const supino = closed.weeklyPlan.days
    .flatMap((d) => d.exercises)
    .find((e) => e.name === 'Supino com halteres');
  assert.equal(supino?.sets.length, 3, 'ficha do Coach intacta');
  assert.ok(closed.coachAlerts.some((a) => a.kind === 'progression_review'));
});

test('WK12-6: allowSessionAdaptation=false NÃO bloqueia a revisão de programa em plano do GUTO', () => {
  const state: GutoState = {
    ...controlledState({ allowSessionAdaptation: false }),
    workoutHistory: WEEK_HISTORY,
    exerciseFeedbackHistory: [
      feedback('2026-12-14', 'wh-1', 'Supino com halteres', 'FACIL'),
      feedback('2026-12-16', 'wh-2', 'Agachamento com barra', 'FACIL'),
    ],
  };
  const closed = closeWeeklyCycle(state, '2026-12-14');
  assert.equal(closed.weeklyCycleReports?.[0]?.outcome, 'EVOLVE');
});

test('LOAD-1: recomendação aprendida legada NÃO é aplicada sozinha; aprovação pontual do Coach É prescrição profissional e vale', () => {
  const base = controlledState();
  const monday = {
    ...base.weeklyPlan.days.find((d) => d.dayOfWeek === 1)!,
    exercises: [exercise('ex-sup', 'Supino com halteres', 3, 10), exercise('ex-agach', 'Agachamento com barra')],
  };
  const days = base.weeklyPlan.days.map((d) => (d.dayOfWeek === 1 ? monday : d));
  const withLearned: GutoState = {
    ...base,
    activeDate: '2026-12-14',
    weeklyPlan: { ...base.weeklyPlan, planVersion: 1, days },
    learnedLoadsByExercise: {
      supino_com_halteres: {
        exerciseKey: 'supino_com_halteres',
        exerciseName: 'Supino com halteres',
        previousLoadKg: 10,
        nextLoadKg: 11,
        decision: 'PROGRESS',
        reasonCode: 'DOUBLE_PROGRESSION_TOP_RANGE',
        repTarget: '8-12',
        updatedOnDate: '2026-12-14',
        updatedAt: '2026-12-14T18:00:00.000Z',
        provenanceStatus: 'verified',
        prescriptionVersion: 1,
      },
    },
  };
  const next = advanceStateToDate(withLearned, '2026-12-15');
  const supinoNext = next.workout.exercises.find((e) => e.name === 'Supino com halteres');
  // A sessão de terça é outro dia do plano (sem supino); usa a segunda-feira seguinte.
  const nextMonday = advanceStateToDate(withLearned, '2026-12-21');
  const supinoMonday = nextMonday.workout.exercises.find((e) => e.name === 'Supino com halteres');
  assert.ok(supinoMonday);
  assert.ok(
    supinoMonday.sets.every((s) => s.weightKg === 10),
    'recomendação pendente não vira prescrição automática',
  );
  void supinoNext;

  const approved: GutoState = {
    ...withLearned,
    learnedLoadsByExercise: {
      supino_com_halteres: {
        ...withLearned.learnedLoadsByExercise!['supino_com_halteres'],
        reviewStatus: 'approved',
        approvedScope: 'single_session',
        approvedTargetDate: '2026-12-21',
      },
    },
  };
  const approvedMonday = advanceStateToDate(approved, '2026-12-21');
  const supinoApproved = approvedMonday.workout.exercises.find((e) => e.name === 'Supino com halteres');
  assert.ok(supinoApproved);
  assert.ok(
    supinoApproved.sets.every((s) => s.weightKg === 11),
    'carga aprovada pelo Coach para aquela sessão é aplicada',
  );
});

test('COM-1: a comunicação da abertura sai das mudanças estruturais; negação de carga do modelo fica fora', () => {
  const state: GutoState = {
    ...controlledState(),
    workoutHistory: WEEK_HISTORY,
    exerciseFeedbackHistory: [
      feedback('2026-12-14', 'wh-1', 'Supino com halteres', 'FACIL'),
      feedback('2026-12-16', 'wh-2', 'Agachamento com barra', 'FACIL'),
    ],
  };
  const closed = closeWeeklyCycle(state, '2026-12-14');
  const action = (closed.proactivePlannedActions ?? []).find((a) => a.kind === 'weekly_opening');
  assert.ok(action);
  const trigger = {
    key: `planned:${action.id}`,
    kind: 'planned_action_due' as const,
    headline: `Abertura da semana: ${action.summary}`,
    detail: '',
    severity: 'media' as const,
  };
  const denied = ensurePlannedActionCommunication({
    reply: 'Seu supino ainda não subiu para 11 kg.',
    state: closed,
    focusTriggers: [trigger],
    plannedActions: closed.proactivePlannedActions ?? [],
  });
  assert.ok(!denied.includes('ainda não subiu'), `negação do modelo vazou: ${denied}`);
  assert.ok(!/11 kg/.test(denied));
  assert.match(denied, /já evoluí seu treino/);
  assert.ok(
    (closed.weeklyCycleReports?.[0]?.changes ?? []).some((c) => denied.includes(c.detail)),
    'a mensagem carrega a mudança estrutural oficial',
  );

  const relational = ensurePlannedActionCommunication({
    reply: 'Estou orgulhoso do seu esforço essa semana!',
    state: closed,
    focusTriggers: [trigger],
    plannedActions: closed.proactivePlannedActions ?? [],
  });
  assert.match(relational, /já evoluí seu treino/);
  assert.ok(relational.includes('Estou orgulhoso do seu esforço essa semana!'));
});
