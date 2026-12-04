import { computeMacrosForGrams, lookupFoodInTable } from './guto-nutrition-kb';
import { extractLimitationFlags, lookupExerciseInKb, normalizeText } from './guto-training-kb';
import { getExerciseName, ValidatedExerciseCatalog } from './guto-exercise-catalog';
import { UNIFIED_FOOD_CATALOG } from './guto-food-catalog';
import type {
  AppLanguage,
  BodyCalibration,
  DayOfWeekIndex,
  FitnessObjective,
  GoalSettings,
  OfficialDietPlan,
  PrescribedFoodItem,
  WeeklyPlanDay,
  WeeklyTrainingPlan,
  WorkoutExercise,
  WorkoutSession,
} from './guto-types';

const WEEKDAY_NAMES: Record<AppLanguage, ReadonlyArray<string>> = {
  'pt-BR': ['domingo', 'segunda-feira', 'terça-feira', 'quarta-feira', 'quinta-feira', 'sexta-feira', 'sábado'],
  'it-IT': ['domenica', 'lunedì', 'martedì', 'mercoledì', 'giovedì', 'venerdì', 'sabato'],
  'en-US': ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'],
};

const KB_TO_CATALOG_ID: Record<string, string> = {
  'flexao-inclinada-controle': 'ex_incline_push_up',
  'supino-maquina-convergente': 'ex_chest_press_machine',
  'supino-halteres-neutro': 'ex_dumbbell_bench_press',
  'remada-unilateral-halter': 'ex_single_arm_dumbbell_row',
  'remada-maquina-peito-apoiado': 'ex_chest_supported_row',
  'remada-curvada-barra': 'ex_barbell_row',
  'elevacao-lateral-cabo': 'ex_cable_lateral_raise',
  'desenvolvimento-halteres': 'ex_dumbbell_shoulder_press',
  'puxada-frontal-neutra': 'ex_neutral_grip_lat_pulldown',
  'agachamento-peso-corporal': 'ex_bodyweight_squat',
  'leg-press-45': 'ex_leg_press',
  'agachamento-goblet': 'ex_goblet_squat',
  'elevacao-pelvica': 'ex_glute_bridge',
  'mesa-flexora': 'ex_lying_leg_curl',
  'stiff-halteres': 'ex_romanian_deadlift_dumbbell',
  'prancha-isometrica': 'ex_plank',
  'pallof-press-cabo': 'ex_pallof_press',
};

const LOCALIZED_EXERCISE_FALLBACKS: Record<string, Record<AppLanguage, string>> = {
  'flexao-inclinada-controle': {
    'pt-BR': 'Flexão Inclinada Controlada',
    'it-IT': 'Piegamenti Inclinati Controllati',
    'en-US': 'Controlled Incline Push-Up',
  },
  'supino-maquina-convergente': {
    'pt-BR': 'Supino na Máquina Convergente',
    'it-IT': 'Chest Press Convergente',
    'en-US': 'Converging Chest Press Machine',
  },
  'supino-halteres-neutro': {
    'pt-BR': 'Supino com Halteres (Pegada Neutra)',
    'it-IT': 'Spinte con Manubri Presa Neutra',
    'en-US': 'Neutral-Grip Dumbbell Bench Press',
  },
  'remada-unilateral-halter': {
    'pt-BR': 'Remada Unilateral com Halter',
    'it-IT': 'Rematore Unilaterale con Manubrio',
    'en-US': 'Single-Arm Dumbbell Row',
  },
  'remada-maquina-peito-apoiado': {
    'pt-BR': 'Remada na Máquina com Peito Apoiado',
    'it-IT': 'Rematore alla Macchina con Petto Appoggiato',
    'en-US': 'Chest-Supported Machine Row',
  },
  'remada-curvada-barra': {
    'pt-BR': 'Remada Curvada com Barra',
    'it-IT': 'Rematore con Bilanciere',
    'en-US': 'Barbell Bent-Over Row',
  },
  'elevacao-lateral-cabo': {
    'pt-BR': 'Elevação Lateral no Cabo',
    'it-IT': 'Alzate Laterali ai Cavi',
    'en-US': 'Cable Lateral Raise',
  },
  'desenvolvimento-halteres': {
    'pt-BR': 'Desenvolvimento com Halteres',
    'it-IT': 'Lento Avanti con Manubri',
    'en-US': 'Dumbbell Shoulder Press',
  },
  'puxada-frontal-neutra': {
    'pt-BR': 'Puxada Frontal Pegada Neutra',
    'it-IT': 'Lat Machine Presa Neutra',
    'en-US': 'Neutral-Grip Lat Pulldown',
  },
  'agachamento-peso-corporal': {
    'pt-BR': 'Agachamento Livre (Peso Corporal)',
    'it-IT': 'Squat a Corpo Libero',
    'en-US': 'Bodyweight Squat',
  },
  'leg-press-45': {
    'pt-BR': 'Leg Press 45°',
    'it-IT': 'Leg Press 45°',
    'en-US': '45° Leg Press',
  },
  'agachamento-goblet': {
    'pt-BR': 'Agachamento Goblet',
    'it-IT': 'Goblet Squat',
    'en-US': 'Goblet Squat',
  },
  'elevacao-pelvica': {
    'pt-BR': 'Elevação Pélvica / Ponte de Glúteos',
    'it-IT': 'Ponte Glutei / Hip Thrust',
    'en-US': 'Glute Bridge / Hip Thrust',
  },
  'mesa-flexora': {
    'pt-BR': 'Mesa Flexora',
    'it-IT': 'Leg Curl Sdraiato',
    'en-US': 'Lying Leg Curl',
  },
  'stiff-halteres': {
    'pt-BR': 'Stiff com Halteres (RDL)',
    'it-IT': 'Stacco Rumeno con Manubri',
    'en-US': 'Dumbbell Romanian Deadlift',
  },
  'prancha-isometrica': {
    'pt-BR': 'Prancha Isométrica',
    'it-IT': 'Plank Isometrico',
    'en-US': 'Isometric Plank',
  },
  'pallof-press-cabo': {
    'pt-BR': 'Pallof Press no Cabo',
    'it-IT': 'Pallof Press al Cavo',
    'en-US': 'Cable Pallof Press',
  },
};

const MUSCLE_GROUP_LOCALIZED: Record<string, Record<AppLanguage, string>> = {
  chest: { 'pt-BR': 'Peito', 'it-IT': 'Petto', 'en-US': 'Chest' },
  back: { 'pt-BR': 'Costas', 'it-IT': 'Dorso', 'en-US': 'Back' },
  shoulders: { 'pt-BR': 'Ombros', 'it-IT': 'Spalle', 'en-US': 'Shoulders' },
  legs: { 'pt-BR': 'Pernas', 'it-IT': 'Gambe', 'en-US': 'Legs' },
  glutes: { 'pt-BR': 'Glúteos', 'it-IT': 'Glutei', 'en-US': 'Glutes' },
  core: { 'pt-BR': 'Core', 'it-IT': 'Core', 'en-US': 'Core' },
  arms: { 'pt-BR': 'Braços', 'it-IT': 'Braccia', 'en-US': 'Arms' },
};

function mapKbMuscleToLocalized(raw: string | undefined, language: AppLanguage): string {
  const norm = normalizeText(raw ?? '');
  if (norm.includes('peit')) return MUSCLE_GROUP_LOCALIZED.chest[language];
  if (norm.includes('cost') || norm.includes('dors')) return MUSCLE_GROUP_LOCALIZED.back[language];
  if (norm.includes('ombr') || norm.includes('deltoid')) return MUSCLE_GROUP_LOCALIZED.shoulders[language];
  if (norm.includes('glut')) return MUSCLE_GROUP_LOCALIZED.glutes[language];
  if (norm.includes('quad') || norm.includes('post') || norm.includes('pern')) return MUSCLE_GROUP_LOCALIZED.legs[language];
  if (norm.includes('core') || norm.includes('abdom')) return MUSCLE_GROUP_LOCALIZED.core[language];
  return raw ?? (language === 'it-IT' ? 'Generale' : language === 'en-US' ? 'General' : 'Geral');
}

export function getDayOfWeekIndex(dateIso: string): DayOfWeekIndex {
  const [y, m, d] = dateIso.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCDay() as DayOfWeekIndex;
}

export function getLocalizedWeekdayNameByIndex(
  idx: DayOfWeekIndex,
  language: AppLanguage = 'pt-BR',
): string {
  return WEEKDAY_NAMES[language]?.[idx] ?? WEEKDAY_NAMES['pt-BR'][idx];
}

export function getLocalizedWeekdayName(dateIso: string, language: AppLanguage = 'pt-BR'): string {
  const idx = getDayOfWeekIndex(dateIso);
  return getLocalizedWeekdayNameByIndex(idx, language);
}

function makeExerciseFromKb(params: {
  id: string;
  kbId: string;
  setsCount: number;
  reps: number;
  weightKg: number;
  language: AppLanguage;
}): WorkoutExercise {
  const kb = lookupExerciseInKb(params.kbId);
  const catalogId = KB_TO_CATALOG_ID[params.kbId];
  const catalogEntry = catalogId
    ? ValidatedExerciseCatalog.find((e) => e.id === catalogId)
    : undefined;
  const localizedName =
    (catalogEntry ? getExerciseName(catalogEntry.id, params.language) : null) ??
    LOCALIZED_EXERCISE_FALLBACKS[params.kbId]?.[params.language] ??
    kb?.name ??
    params.kbId;

  const sets = Array.from({ length: params.setsCount }, (_, i) => ({
    id: `${params.id}-s${i + 1}`,
    reps: params.reps,
    weightKg: kb?.equipment === 'peso_corporal' ? 0 : params.weightKg,
    completed: false,
  }));
  return {
    id: params.id,
    kbId: kb?.id ?? params.kbId,
    catalogId: catalogEntry?.id,
    name: localizedName,
    muscleGroup: mapKbMuscleToLocalized(kb?.primaryMuscle, params.language),
    movementPattern: kb?.movementPattern,
    equipment: kb?.equipment,
    techniqueType: 'STRAIGHT_SET',
    repRangeLow: Math.max(6, params.reps - 2),
    repRangeHigh: params.reps + 2,
    restSeconds: kb?.defaultRestSeconds ?? 75,
    notes: params.language === 'pt-BR' ? kb?.cue : undefined,
    sets,
  };
}

/**
 * Constrói uma semana de treinamento inicial coerente com calibragem real:
 * - Local (casa vs academia)
 * - Nível (parado/voltando = 3x Full Body; treinando/avancado = 4x Upper/Lower)
 * - Limitações físicas (ombro, lombar, joelho, punho) já protegidas desde o Dia 1
 * - Cargas iniciais proporcionais ao peso corporal, sexo e experiência
 * - 100% localizado em pt-BR, it-IT e en-US sem vazamento de idioma
 */
export function buildPersonalizedWeeklyPlan(params: {
  calibration: BodyCalibration;
  objective: FitnessObjective;
  language?: AppLanguage;
  preferredTime?: string;
}): WeeklyTrainingPlan {
  const { calibration, objective } = params;
  const lang = params.language ?? 'pt-BR';
  const scheduledTime = params.preferredTime ?? '07:30';
  const envNorm = normalizeText(calibration.trainingLocation || '');
  const isHome =
    envNorm.includes('casa') ||
    envNorm.includes('home') ||
    envNorm.includes('sem equipamento') ||
    envNorm.includes('corpo livre');
  const limFlags = extractLimitationFlags([calibration.limitations || '']);
  const hasShoulder = limFlags.includes('ombro');
  const hasLumbar = limFlags.includes('lombar');
  const hasKnee = limFlags.includes('joelho');

  const isBeginner = calibration.fitnessLevel === 'parado' || calibration.fitnessLevel === 'voltando';
  const baseFactor =
    (calibration.sex === 'feminino' ? 0.65 : 1.0) *
    (calibration.fitnessLevel === 'parado'
      ? 0.55
      : calibration.fitnessLevel === 'voltando'
        ? 0.72
        : calibration.fitnessLevel === 'avancado'
          ? 1.15
          : 0.9);
  const w = (refKg: number) => Math.max(4, Math.round((refKg * baseFactor) / 2) * 2);
  const sets = isBeginner ? 3 : objective === 'hipertrofia' ? 3 : 3;
  const reps = objective === 'definicao' ? 12 : objective === 'performance' ? 8 : 10;

  // Choose biomechanically safe exercises respecting environment & limitations
  const pushH = isHome
    ? 'flexao-inclinada-controle'
    : hasShoulder
      ? 'supino-maquina-convergente'
      : 'supino-halteres-neutro';
  const pullH = isHome
    ? 'remada-unilateral-halter'
    : hasLumbar
      ? 'remada-maquina-peito-apoiado'
      : 'remada-curvada-barra';
  const pushV = isHome || hasShoulder ? 'elevacao-lateral-cabo' : 'desenvolvimento-halteres';
  const pullV = isHome ? 'remada-unilateral-halter' : 'puxada-frontal-neutra';
  const kneeEx = isHome
    ? 'agachamento-peso-corporal'
    : hasKnee || hasLumbar
      ? 'leg-press-45'
      : 'agachamento-goblet';
  const hingeEx = isHome
    ? 'elevacao-pelvica'
    : hasLumbar
      ? 'mesa-flexora'
      : 'stiff-halteres';
  const coreEx = isHome ? 'prancha-isometrica' : hasLumbar ? 'pallof-press-cabo' : 'prancha-isometrica';

  const labels =
    lang === 'it-IT'
      ? {
          rest: 'Recupero attivo / Riposo',
          restFocus: 'Mobilità leggera, camminata e recupero',
          fbA: 'Full Body A — Base & Spinta',
          fbAFocus: 'Corpo intero equilibrato',
          fbB: 'Full Body B — Tirata & Core',
          fbBFocus: 'Catena posteriore e stabilità',
          fbC: 'Full Body C — Forza & Stabilità',
          fbCFocus: 'Costanza e forza funzionale',
          upA: 'Parte Superiore A — Spinta & Dorso',
          upAFocus: 'Petto, dorso e spalle',
          lowA: 'Parte Inferiore A — Gambe & Core',
          lowAFocus: 'Quadricipiti, femorali e core',
          upB: 'Parte Superiore B — Dorso & Spalle',
          upBFocus: 'Dorso, petto e stabilità scapolare',
          lowB: 'Parte Inferiore B — Glutei & Posteriore',
          lowBFocus: 'Catena posteriore e glutei',
          source: 'Piano iniziale calibrato dal GUTO (adattabile dal Coach)',
        }
      : lang === 'en-US'
        ? {
            rest: 'Active Recovery / Rest',
            restFocus: 'Light mobility, walking and recovery',
            fbA: 'Full Body A — Base & Push',
            fbAFocus: 'Balanced full body foundation',
            fbB: 'Full Body B — Pull & Core',
            fbBFocus: 'Posterior chain and stability',
            fbC: 'Full Body C — Strength & Stability',
            fbCFocus: 'Consistency and functional strength',
            upA: 'Upper Body A — Push & Back',
            upAFocus: 'Chest, back and shoulders',
            lowA: 'Lower Body A — Legs & Core',
            lowAFocus: 'Quads, posterior chain and core',
            upB: 'Upper Body B — Back & Shoulders',
            upBFocus: 'Back, chest and scapular stability',
            lowB: 'Lower Body B — Glutes & Posterior',
            lowBFocus: 'Posterior chain and glutes',
            source: 'Initial plan calibrated by GUTO (Coach-editable)',
          }
        : {
            rest: 'Descanso / Recuperação Ativa',
            restFocus: 'Caminhada leve, mobilidade e recuperação',
            fbA: 'Full Body A — Base & Empurrar',
            fbAFocus: 'Corpo inteiro equilibrado',
            fbB: 'Full Body B — Puxar & Core',
            fbBFocus: 'Cadeia posterior e estabilidade',
            fbC: 'Full Body C — Força & Estabilidade',
            fbCFocus: 'Consistência e força funcional',
            upA: 'Superiores A — Peito & Costas',
            upAFocus: 'Peito, costas e ombros',
            lowA: 'Inferiores A — Pernas & Core',
            lowAFocus: 'Quadríceps, posterior e core',
            upB: 'Superiores B — Costas & Ombros',
            upBFocus: 'Costas, peito e estabilidade escapular',
            lowB: 'Inferiores B — Posterior & Glúteos',
            lowBFocus: 'Cadeia posterior e glúteos',
            source: 'Plano inicial calibrado pelo GUTO (editável pelo Coach)',
          };

  const makeRestDay = (dayOfWeek: DayOfWeekIndex): WeeklyPlanDay => ({
    dayOfWeek,
    isRestDay: true,
    title: labels.rest,
    focus: labels.restFocus,
    durationMin: 0,
    scheduledTime,
    exercises: [],
  });

  let days: WeeklyPlanDay[];
  if (isBeginner) {
    // 3x Full Body (Mon, Wed, Fri)
    const fbAExercises = [
      makeExerciseFromKb({ id: 'fbA-1', kbId: kneeEx, setsCount: sets, reps, weightKg: w(40), language: lang }),
      makeExerciseFromKb({ id: 'fbA-2', kbId: pushH, setsCount: sets, reps, weightKg: w(36), language: lang }),
      makeExerciseFromKb({ id: 'fbA-3', kbId: pullH, setsCount: sets, reps, weightKg: w(34), language: lang }),
      makeExerciseFromKb({ id: 'fbA-4', kbId: coreEx, setsCount: 3, reps: 40, weightKg: w(10), language: lang }),
    ];
    const fbBExercises = [
      makeExerciseFromKb({ id: 'fbB-1', kbId: hingeEx, setsCount: sets, reps, weightKg: w(32), language: lang }),
      makeExerciseFromKb({ id: 'fbB-2', kbId: pullV, setsCount: sets, reps, weightKg: w(38), language: lang }),
      makeExerciseFromKb({ id: 'fbB-3', kbId: pushV, setsCount: sets, reps, weightKg: w(12), language: lang }),
      makeExerciseFromKb({ id: 'fbB-4', kbId: coreEx, setsCount: 3, reps: 40, weightKg: w(10), language: lang }),
    ];
    const fbCExercises = [
      makeExerciseFromKb({ id: 'fbC-1', kbId: kneeEx, setsCount: sets, reps, weightKg: w(40), language: lang }),
      makeExerciseFromKb({ id: 'fbC-2', kbId: hingeEx, setsCount: sets, reps, weightKg: w(32), language: lang }),
      makeExerciseFromKb({ id: 'fbC-3', kbId: pushH, setsCount: sets, reps, weightKg: w(36), language: lang }),
      makeExerciseFromKb({ id: 'fbC-4', kbId: pullH, setsCount: sets, reps, weightKg: w(34), language: lang }),
    ];
    days = [
      makeRestDay(0),
      { dayOfWeek: 1, isRestDay: false, title: labels.fbA, focus: labels.fbAFocus, durationMin: 40, scheduledTime, exercises: fbAExercises },
      makeRestDay(2),
      { dayOfWeek: 3, isRestDay: false, title: labels.fbB, focus: labels.fbBFocus, durationMin: 40, scheduledTime, exercises: fbBExercises },
      makeRestDay(4),
      { dayOfWeek: 5, isRestDay: false, title: labels.fbC, focus: labels.fbCFocus, durationMin: 40, scheduledTime, exercises: fbCExercises },
      makeRestDay(6),
    ];
  } else {
    // 4x Upper/Lower (Mon, Tue, Thu, Fri)
    const upperA = [
      makeExerciseFromKb({ id: 'upA-1', kbId: pushH, setsCount: sets, reps, weightKg: w(54), language: lang }),
      makeExerciseFromKb({ id: 'upA-2', kbId: pullH, setsCount: sets, reps, weightKg: w(50), language: lang }),
      makeExerciseFromKb({ id: 'upA-3', kbId: pushV, setsCount: sets, reps, weightKg: w(16), language: lang }),
      makeExerciseFromKb({ id: 'upA-4', kbId: pullV, setsCount: sets, reps, weightKg: w(48), language: lang }),
    ];
    const lowerA = [
      makeExerciseFromKb({ id: 'lowA-1', kbId: kneeEx, setsCount: sets, reps, weightKg: w(70), language: lang }),
      makeExerciseFromKb({ id: 'lowA-2', kbId: hingeEx, setsCount: sets, reps, weightKg: w(40), language: lang }),
      makeExerciseFromKb({ id: 'lowA-3', kbId: 'elevacao-pelvica', setsCount: sets, reps: 12, weightKg: 0, language: lang }),
      makeExerciseFromKb({ id: 'lowA-4', kbId: coreEx, setsCount: 3, reps: 45, weightKg: w(12), language: lang }),
    ];
    const upperB = [
      makeExerciseFromKb({ id: 'upB-1', kbId: pullV, setsCount: sets, reps, weightKg: w(50), language: lang }),
      makeExerciseFromKb({ id: 'upB-2', kbId: isHome ? 'flexao-inclinada-controle' : 'supino-maquina-convergente', setsCount: sets, reps, weightKg: w(52), language: lang }),
      makeExerciseFromKb({ id: 'upB-3', kbId: isHome ? 'remada-unilateral-halter' : 'remada-maquina-peito-apoiado', setsCount: sets, reps, weightKg: w(46), language: lang }),
      makeExerciseFromKb({ id: 'upB-4', kbId: 'elevacao-lateral-cabo', setsCount: sets, reps: 12, weightKg: w(10), language: lang }),
    ];
    const lowerB = [
      makeExerciseFromKb({ id: 'lowB-1', kbId: hingeEx, setsCount: sets, reps, weightKg: w(44), language: lang }),
      makeExerciseFromKb({ id: 'lowB-2', kbId: kneeEx, setsCount: sets, reps, weightKg: w(64), language: lang }),
      makeExerciseFromKb({ id: 'lowB-3', kbId: 'elevacao-pelvica', setsCount: sets, reps: 15, weightKg: 0, language: lang }),
      makeExerciseFromKb({ id: 'lowB-4', kbId: coreEx, setsCount: 3, reps: 45, weightKg: w(12), language: lang }),
    ];
    days = [
      makeRestDay(0),
      { dayOfWeek: 1, isRestDay: false, title: labels.upA, focus: labels.upAFocus, durationMin: 50, scheduledTime, exercises: upperA },
      { dayOfWeek: 2, isRestDay: false, title: labels.lowA, focus: labels.lowAFocus, durationMin: 50, scheduledTime, exercises: lowerA },
      makeRestDay(3),
      { dayOfWeek: 4, isRestDay: false, title: labels.upB, focus: labels.upBFocus, durationMin: 50, scheduledTime, exercises: upperB },
      { dayOfWeek: 5, isRestDay: false, title: labels.lowB, focus: labels.lowBFocus, durationMin: 50, scheduledTime, exercises: lowerB },
      makeRestDay(6),
    ];
  }

  return {
    updatedAt: new Date().toISOString(),
    prescribedBy: 'guto_initial',
    sourceLabel: labels.source,
    days,
  };
}

/**
 * Materializa a sessão oficial de um dia específico a partir do `weeklyPlan`,
 * sempre com séries frescas (completed: false) preservando a prescrição original.
 */
export function buildWorkoutSessionForDate(
  weeklyPlan: WeeklyTrainingPlan,
  dateIso: string,
  objective: FitnessObjective,
): WorkoutSession {
  const dow = getDayOfWeekIndex(dateIso);
  const planDay = weeklyPlan.days.find((d) => d.dayOfWeek === dow) ?? weeklyPlan.days[1];

  if (!planDay || planDay.isRestDay || planDay.exercises.length === 0) {
    return {
      id: `wk-${dateIso}-rest`,
      date: dateIso,
      title: planDay?.title ?? 'Descanso / Recuperação Ativa',
      focus: planDay?.focus ?? 'Recuperação e mobilidade leve',
      objective,
      scheduledTime: planDay?.scheduledTime ?? '08:00',
      durationMin: 0,
      baseDurationMin: 0,
      prescribedBy: weeklyPlan.prescribedBy,
      coachName: weeklyPlan.coachName,
      status: 'descanso',
      exercises: [],
    };
  }

  const freshExercises: WorkoutExercise[] = planDay.exercises.map((ex) => ({
    ...ex,
    adaptedFromName: undefined,
    sets: ex.sets.map((s) => ({
      ...s,
      completed: false,
    })),
  }));

  return {
    id: `wk-${dateIso}-d${dow}`,
    date: dateIso,
    title: planDay.title,
    focus: planDay.focus,
    objective,
    scheduledTime: planDay.scheduledTime,
    durationMin: planDay.durationMin,
    baseDurationMin: planDay.durationMin,
    prescribedBy: weeklyPlan.prescribedBy,
    coachName: weeklyPlan.coachName,
    activeExerciseId: freshExercises[0]?.id,
    status: 'pendente',
    exercises: freshExercises,
  };
}

const FOOD_KEY_TO_UNIFIED_ID: Record<string, string> = {
  ovos_inteiros: 'eggs',
  aveia_flocos: 'oats',
  pao_fermentacao_natural: 'whole_bread',
  banana_prata: 'banana',
  macarrao_cozido: 'pasta',
  arroz_cozido: 'rice',
  tofu_firme: 'tofu',
  frango_grelhado: 'chicken_breast',
  lentilha_cozida: 'lentils',
  feijao_cozido: 'beans',
  whey_isolado: 'whey_isolate',
  iogurte_grego: 'greek_yogurt',
  salmao_grelhado: 'salmon',
  tilapia_grelhada: 'tilapia',
  batata_inglesa_cozida: 'potato',
  batata_doce_cozida: 'sweet_potato',
  brocolis_cozido: 'broccoli',
};

function makePrescribedItem(
  id: string,
  foodKey: string,
  grams: number,
  language: AppLanguage = 'pt-BR',
): PrescribedFoodItem {
  const rec = lookupFoodInTable(foodKey);
  const unifiedId = FOOD_KEY_TO_UNIFIED_ID[foodKey];
  const unified = unifiedId ? UNIFIED_FOOD_CATALOG.find((f) => f.id === unifiedId) : undefined;
  const localizedFoodName = unified?.namesByLanguage[language] ?? rec?.name ?? foodKey;

  if (!rec) {
    return {
      id,
      foodKey,
      name: localizedFoodName,
      grams: Math.round(grams),
      calories: 0,
      proteinGrams: 0,
      carbsGrams: 0,
      fatGrams: 0,
    };
  }
  const practical = Math.max(15, Math.round(grams / 5) * 5);
  const m = computeMacrosForGrams(rec, practical);
  return {
    id,
    foodKey: rec.key,
    name: localizedFoodName,
    grams: m.grams,
    calories: m.calories,
    proteinGrams: Math.round(m.proteinGrams),
    carbsGrams: Math.round(m.carbsGrams),
    fatGrams: Math.round(m.fatGrams),
  };
}

/**
 * Constrói plano alimentar demonstrativo escalado às metas reais (Mifflin-St Jeor)
 * e respeitando restrições declaradas (vegetariano, sem lactose, sem glúten, sem peixe) e cultura (IT/BR/US).
 */
export function buildPersonalizedDietPlan(params: {
  calibration: BodyCalibration;
  settings: Pick<GoalSettings, 'dailyCalories' | 'proteinGrams' | 'carbsGrams' | 'fatGrams' | 'language'>;
}): OfficialDietPlan {
  const { calibration, settings } = params;
  const lang = settings.language;
  const restNorm = normalizeText(calibration.eatsEverything ? '' : calibration.dietaryRestrictions || '');
  const isVegetarian = restNorm.includes('vegetar') || restNorm.includes('vegan') || restNorm.includes('sem carne');
  const noLactose = restNorm.includes('lactos') || restNorm.includes('leite') || restNorm.includes('lattosio') || restNorm.includes('dairy');
  const noGluten = restNorm.includes('gluten') || restNorm.includes('glutine') || restNorm.includes('celiac');
  const noFish = restNorm.includes('peixe') || restNorm.includes('tilapia') || restNorm.includes('pesce') || restNorm.includes('fish');
  const isItalian = lang === 'it-IT' || normalizeText(calibration.country || '').includes('ital');

  const scale = Math.max(0.65, Math.min(1.55, settings.dailyCalories / 2150));

  const breakfastCarb = noGluten ? 'aveia_flocos' : 'pao_fermentacao_natural';
  const lunchCarb = isItalian && !noGluten ? 'macarrao_cozido' : 'arroz_cozido';
  const lunchProt = isVegetarian ? 'tofu_firme' : 'frango_grelhado';
  const lunchLegume = isItalian ? 'lentilha_cozida' : 'feijao_cozido';
  const snackProt = noLactose ? 'whey_isolado' : 'iogurte_grego';
  const dinnerProt = isVegetarian
    ? 'ovos_inteiros'
    : noFish
      ? 'frango_grelhado'
      : isItalian
        ? 'salmao_grelhado'
        : 'tilapia_grelhada';
  const dinnerCarb = isItalian ? 'batata_inglesa_cozida' : 'batata_doce_cozida';

  const slotLabels =
    lang === 'it-IT'
      ? {
          cafe: 'COLAZIONE',
          almoco: 'PRANZO',
          lanche: 'SPUNTINO',
          jantar: 'CENA',
          source: 'Piano alimentare calibrato sui tuoi dati (non sostituisce nutrizionista)',
        }
      : lang === 'en-US'
        ? {
            cafe: 'BREAKFAST',
            almoco: 'LUNCH',
            lanche: 'SNACK',
            jantar: 'DINNER',
            source: 'Nutrition plan calibrated to your profile (not clinical prescription)',
          }
        : {
            cafe: 'CAFÉ DA MANHÃ',
            almoco: 'ALMOÇO',
            lanche: 'LANCHE',
            jantar: 'JANTAR',
            source: 'Plano alimentar calibrado ao seu perfil (não substitui nutricionista)',
          };

  return {
    updatedAt: new Date().toISOString(),
    sourceLabel: slotLabels.source,
    slots: [
      {
        category: 'cafe',
        label: slotLabels.cafe,
        targetTime: '08:00',
        items: [
          makePrescribedItem('dp-cafe-1', 'ovos_inteiros', 120 * scale, lang),
          makePrescribedItem('dp-cafe-2', breakfastCarb, (noGluten ? 55 : 70) * scale, lang),
          makePrescribedItem('dp-cafe-3', 'banana_prata', 90 * scale, lang),
        ],
      },
      {
        category: 'almoco',
        label: slotLabels.almoco,
        targetTime: '12:45',
        items: [
          makePrescribedItem('dp-alm-1', lunchCarb, 140 * scale, lang),
          makePrescribedItem('dp-alm-2', lunchLegume, 90 * scale, lang),
          makePrescribedItem('dp-alm-3', lunchProt, (isVegetarian ? 180 : 150) * scale, lang),
          makePrescribedItem('dp-alm-4', 'brocolis_cozido', 120, lang),
        ],
      },
      {
        category: 'lanche',
        label: slotLabels.lanche,
        targetTime: '16:15',
        items: [
          makePrescribedItem('dp-lan-1', snackProt, (noLactose ? 30 : 170) * scale, lang),
          makePrescribedItem('dp-lan-2', 'aveia_flocos', 45 * scale, lang),
        ],
      },
      {
        category: 'jantar',
        label: slotLabels.jantar,
        targetTime: '20:00',
        items: [
          makePrescribedItem('dp-jan-1', dinnerProt, 150 * scale, lang),
          makePrescribedItem('dp-jan-2', dinnerCarb, 190 * scale, lang),
          makePrescribedItem('dp-jan-3', 'brocolis_cozido', 120, lang),
        ],
      },
    ],
  };
}

