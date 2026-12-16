import { computeMacrosForGrams, lookupFoodInTable } from './guto-nutrition-kb';
import { DEMONSTRATIVE_TRAINING_KB, extractLimitationFlags, lookupExerciseInKb, normalizeText } from './guto-training-kb';
import { getExerciseName, ValidatedExerciseCatalog } from './guto-exercise-catalog';
import {
  filterUnifiedCatalogByFacts,
  UNIFIED_FOOD_CATALOG,
  type UnifiedFoodItem,
} from './guto-highs-nutrition';
import { parseNaoComoRestrictions } from './guto-memory';
import type {
  AppLanguage,
  BodyCalibration,
  DayOfWeekIndex,
  EquipmentType,
  FitnessObjective,
  GoalSettings,
  DietTargetClosure,
  OfficialDietPlan,
  PrescribedFoodItem,
  PrescribedMealSlot,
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

export const KB_TO_CATALOG_ID: Record<string, string> = {
  'supino-reto-barra': 'supino_reto',
  'supino-inclinado-halteres': 'supino_inclinado_halter',
  'flexao-inclinada-controle': 'flexao',
  'supino-maquina-convergente': 'supino_reto_maquina',
  'supino-halteres-neutro': 'supino_reto_fechado_halter',
  'remada-unilateral-halter': 'serrote',
  'remada-maquina-peito-apoiado': 'remada_neutra_maquina',
  'remada-curvada-barra': 'remada_cavalinho',
  'elevacao-lateral-cabo': 'elevacao_lateral_halter_sentado',
  'desenvolvimento-halteres': 'desenvolvimento_sentado',
  'puxada-frontal-neutra': 'puxada_frente',
  'agachamento-peso-corporal': 'agachamento_livre',
  'leg-press-45': 'legpress_45',
  'agachamento-goblet': 'agachamento_halter_frente',
  'elevacao-pelvica': 'elevacao_quadril_barra_solo',
  'mesa-flexora': 'posterior_deitado_maquina',
  'stiff-halteres': 'posterior_maquina',
  'prancha-isometrica': 'prancha_isometrica',
  'pallof-press-cabo': 'perdigueiro',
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
 * O ambiente declarado declara AUSÊNCIA de equipamento? Formas estáveis
 * PT/IT/EN (radicais, não frases de exemplo): "sem equipamentos", "senza
 * attrezzatura/attrezzi", "no/without equipment", "a corpo libero",
 * "bodyweight". Disponibilidade de equipamento é fato do ambiente —
 * distinto de contraindicação física (DOT-04).
 */
export function hasNoEquipmentDeclaration(trainingLocation: string | undefined | null): boolean {
  const env = normalizeText(trainingLocation || '');
  return /(sem equipamento|senza attrezz|no equipment|without equipment|corpo libero|corpo livre|bodyweight|peso do corpo)/u.test(env);
}

/**
 * CONTR-04 (auditoria sobre 7896d20): disponibilidade de equipamentos é um
 * INVENTÁRIO, não um booleano de ausência. O detector anterior só reconhecia
 * a declaração de ausência ("sem equipamentos"); quem declara um inventário
 * restritivo positivo ("só cadeira e chão", "só uma faixa elástica leve",
 * "só halteres") não era detectado e recebia prescrição impossível.
 * Modelo: sem sinal explícito, comportamento histórico (irrestrito); com
 * ausência declarada ou inventário restritivo, a prescrição só pode usar o
 * que a pessoa TEM (peso corporal é sempre disponível; itens fora do
 * catálogo de exercícios — cadeira, chão, faixa — sustentam peso corporal).
 */
export type EquipmentAvailability =
  | { mode: 'unrestricted' }
  | { mode: 'bodyweight_only'; reason: 'absence_declared' | 'inventory_without_equipment' }
  | { mode: 'limited'; allowed: EquipmentType[] };

const INVENTORY_TAG_PATTERNS: Array<{ tag: EquipmentType; pattern: RegExp }> = [
  { tag: 'halteres', pattern: /(haltere|halter|dumbbell|manubri)/u },
  { tag: 'barra', pattern: /(barra(?! fixa)|bilanciere|barbell)/u },
  { tag: 'banco', pattern: /(banco|panca|bench)/u },
  { tag: 'cabo', pattern: /(cabo|cavo|cable|polia)/u },
  { tag: 'maquina', pattern: /(maquina|macchina|machine)/u },
];

/**
 * A menção de equipamento está sob negação quando o segmento que a
 * precede (desde o início ou desde a última vírgula/ponto-e-vírgula)
 * contém um marcador de negação (não/sem/nunca, no/not/never, non/senza).
 */
function isNegatedEquipmentMention(env: string, index: number): boolean {
  const before = env.slice(0, index);
  const segmentStart = Math.max(before.lastIndexOf(','), before.lastIndexOf(';')) + 1;
  const segment = before.slice(segmentStart);
  return /\b(nao|nunca|sem|no|not|never|non|senza)\b/u.test(segment);
}

export function deriveEquipmentAvailability(
  trainingLocation: string | undefined | null,
): EquipmentAvailability {
  const env = normalizeText(trainingLocation || '');
  if (!env) return { mode: 'unrestricted' };
  if (hasNoEquipmentDeclaration(trainingLocation)) {
    return { mode: 'bodyweight_only', reason: 'absence_declared' };
  }
  const restrictive = /(^|\s)(so|somente|apenas|only|solo|solamente|just)(\s|$)/u.test(env);
  if (!restrictive) return { mode: 'unrestricted' };
  // CONTR-04R (auditoria sobre ae2ea86): o inventário restritivo vence o
  // lugar — "na academia do hotel só tenho halteres" NÃO é irrestrito — e
  // equipamento citado sob NEGAÇÃO é indisponível, não disponível
  // ("I have no bench, only dumbbells" não inclui banco). A interpretação
  // semântica separa disponível de indisponível; quem valida a prescrição
  // continua sendo enforceEquipmentAvailability.
  const available = new Set<EquipmentType>(['peso_corporal']);
  let mentionedAny = false;
  for (const { tag, pattern } of INVENTORY_TAG_PATTERNS) {
    for (const m of env.matchAll(new RegExp(pattern.source, 'gu'))) {
      mentionedAny = true;
      if (!isNegatedEquipmentMention(env, m.index ?? 0)) available.add(tag);
    }
  }
  if (available.size > 1) return { mode: 'limited', allowed: [...available] };
  if (mentionedAny) return { mode: 'bodyweight_only', reason: 'inventory_without_equipment' };
  if (/(academia|palestra|gym)/u.test(env)) return { mode: 'unrestricted' };
  return { mode: 'bodyweight_only', reason: 'inventory_without_equipment' };
}

/**
 * Invariante de disponibilidade: nenhum exercício fora do inventário
 * declarado permanece — substituído por exercício do mesmo padrão de
 * movimento com equipamento permitido; sem alternativa no inventário, cai
 * para o equivalente de peso corporal; sem equivalente, é removido.
 */
/**
 * FIN-1: predicado único de compatibilidade exercício × disponibilidade,
 * usado pelos caminhos de adaptação/substituição para recusar o que o
 * ambiente declarado não comporta (em vez de cada caminho reinventar a
 * regra). Sem equipamento declarado no exercício, ele é executável.
 */
export function equipmentAllowedForAvailability(
  equipment: string | undefined | null,
  availability: EquipmentAvailability,
): boolean {
  if (availability.mode === 'unrestricted') return true;
  if (!equipment) return true;
  if (availability.mode === 'bodyweight_only') return equipment === 'peso_corporal';
  return availability.allowed.includes(equipment as EquipmentType);
}

export function findEquipmentConflicts(
  exercises: WorkoutExercise[],
  availability: EquipmentAvailability,
): WorkoutExercise[] {
  if (availability.mode === 'unrestricted') return [];
  return exercises.filter((ex) => !equipmentAllowedForAvailability(ex.equipment, availability));
}

export function enforceEquipmentAvailability(
  exercises: WorkoutExercise[],
  availability: EquipmentAvailability,
  language: AppLanguage,
): WorkoutExercise[] {
  if (availability.mode === 'unrestricted') return exercises;
  if (availability.mode === 'bodyweight_only') return enforceNoEquipmentExercises(exercises, language);
  const allowed = new Set<EquipmentType>(availability.allowed);
  const out: WorkoutExercise[] = [];
  for (const ex of exercises) {
    if (!ex.equipment || allowed.has(ex.equipment)) {
      out.push(ex);
      continue;
    }
    const alt = ex.movementPattern
      ? DEMONSTRATIVE_TRAINING_KB.find(
          (k) => k.movementPattern === ex.movementPattern && allowed.has(k.equipment) && k.id !== ex.kbId,
        )
      : undefined;
    const fallbackId =
      alt?.id ?? (ex.movementPattern ? BODYWEIGHT_FALLBACK_BY_PATTERN[ex.movementPattern] : undefined);
    if (!fallbackId) continue;
    out.push(
      makeExerciseFromKb({
        id: ex.id,
        kbId: fallbackId,
        setsCount: ex.sets.length || 3,
        reps: ex.sets[0]?.reps ?? 10,
        weightKg: alt ? (ex.sets[0]?.weightKg ?? 0) : 0,
        language,
      }),
    );
  }
  return out;
}

const BODYWEIGHT_FALLBACK_BY_PATTERN: Record<string, string> = {
  horizontal_push: 'flexao-inclinada-controle',
  horizontal_pull: 'remada-invertida-corporal',
  vertical_push: 'flexao-pike-ombros',
  vertical_pull: 'remada-invertida-corporal',
  knee_dominant: 'agachamento-peso-corporal',
  hip_hinge: 'elevacao-pelvica',
  core_stability: 'prancha-isometrica',
};

/**
 * Invariante DOT-04: num ambiente sem equipamento, nenhum exercício que
 * exija barra/halteres/máquina/cabo/banco pode permanecer na prescrição —
 * é substituído pelo equivalente de peso corporal do mesmo padrão de
 * movimento, preservando séries e repetições. Sem alternativa conhecida,
 * o exercício é removido (sessão menor é válida; exercício impossível, não).
 */
export function enforceNoEquipmentExercises(
  exercises: WorkoutExercise[],
  language: AppLanguage,
): WorkoutExercise[] {
  const out: WorkoutExercise[] = [];
  for (const ex of exercises) {
    if (!ex.equipment || ex.equipment === 'peso_corporal') {
      out.push(ex);
      continue;
    }
    const fallbackId = ex.movementPattern ? BODYWEIGHT_FALLBACK_BY_PATTERN[ex.movementPattern] : undefined;
    if (!fallbackId) continue;
    out.push(
      makeExerciseFromKb({
        id: ex.id,
        kbId: fallbackId,
        setsCount: ex.sets.length || 3,
        reps: ex.sets[0]?.reps ?? 10,
        weightKg: 0,
        language,
      }),
    );
  }
  return out;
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
  const noEquipment = hasNoEquipmentDeclaration(calibration.trainingLocation);
  const isHome =
    noEquipment ||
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
  const pullH = noEquipment
    ? 'remada-invertida-corporal'
    : isHome
      ? 'remada-unilateral-halter'
      : hasLumbar
        ? 'remada-maquina-peito-apoiado'
        : 'remada-curvada-barra';
  const pushV = noEquipment
    ? 'flexao-pike-ombros'
    : isHome || hasShoulder
      ? 'elevacao-lateral-cabo'
      : 'desenvolvimento-halteres';
  const pullV = noEquipment ? 'remada-invertida-corporal' : isHome ? 'remada-unilateral-halter' : 'puxada-frontal-neutra';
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

  // Invariante final (DOT-04): ambiente sem equipamento ⇒ plano inteiro só
  // com peso corporal, qualquer que tenha sido a escolha de slot acima
  // (inclui os exercícios fixos dos dias Upper, como a elevação no cabo).
  const availability = deriveEquipmentAvailability(calibration.trainingLocation);
  const guardedDays =
    availability.mode !== 'unrestricted'
      ? days.map((d) => ({ ...d, exercises: enforceEquipmentAvailability(d.exercises, availability, lang) }))
      : days;

  return {
    updatedAt: new Date().toISOString(),
    prescribedBy: 'guto_initial',
    sourceLabel: labels.source,
    days: guardedDays,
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
  options?: { noEquipment?: boolean; availability?: EquipmentAvailability; language?: AppLanguage },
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

  const materialized: WorkoutExercise[] = planDay.exercises.map((ex) => ({
    ...ex,
    adaptedFromName: undefined,
    sets: ex.sets.map((s) => ({
      ...s,
      completed: false,
    })),
  }));
  // Reutilização do plano (DOT-04): um plano gerado antes da correção — ou
  // gerado sem conhecer o ambiente — não pode materializar sessão com
  // equipamento que a pessoa declarou não ter. Plano de profissional
  // (coach/bloqueado) é autoridade do profissional e não é alterado aqui.
  const isProfessionalPlan =
    weeklyPlan.prescribedBy === 'coach' ||
    weeklyPlan.lockedByProfessional === true ||
    weeklyPlan.modality === 'professional';
  const sessionAvailability =
    options?.availability ??
    (options?.noEquipment ? ({ mode: 'bodyweight_only', reason: 'absence_declared' } as EquipmentAvailability) : undefined);
  const freshExercises: WorkoutExercise[] =
    sessionAvailability && sessionAvailability.mode !== 'unrestricted' && !isProfessionalPlan
      ? enforceEquipmentAvailability(materialized, sessionAvailability, options?.language ?? 'pt-BR')
      : materialized;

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

function makeUnifiedPrescribedItem(
  id: string,
  item: UnifiedFoodItem,
  grams: number,
  language: AppLanguage = 'pt-BR',
): PrescribedFoodItem {
  const practical = Math.max(15, Math.round(grams / 5) * 5);
  return {
    id,
    foodKey: item.id,
    name: item.namesByLanguage[language] ?? item.namesByLanguage['pt-BR'],
    grams: practical,
    calories: Math.round((item.nutritionPer100g.calories * practical) / 100),
    proteinGrams: Math.round((item.nutritionPer100g.proteinGrams * practical) / 100),
    carbsGrams: Math.round((item.nutritionPer100g.carbsGrams * practical) / 100),
    fatGrams: Math.round((item.nutritionPer100g.fatGrams * practical) / 100),
  };
}

function makePrescribedItem(
  id: string,
  foodKey: string,
  grams: number,
  language: AppLanguage = 'pt-BR',
): PrescribedFoodItem {
  const unifiedId = FOOD_KEY_TO_UNIFIED_ID[foodKey] ?? foodKey;
  const unified = UNIFIED_FOOD_CATALOG.find((f) => f.id === unifiedId);
  if (unified) {
    return makeUnifiedPrescribedItem(id, unified, grams, language);
  }
  const rec = lookupFoodInTable(foodKey);
  const localizedFoodName = rec?.name ?? foodKey;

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

function pickFirstEligibleFood(
  eligible: readonly UnifiedFoodItem[],
  preferredIds: readonly string[],
  fallbackRole?: UnifiedFoodItem['role'],
): UnifiedFoodItem | null {
  for (const id of preferredIds) {
    const found = eligible.find((f) => f.id === id);
    if (found) return found;
  }
  if (fallbackRole) {
    const byRole = eligible.find((f) => f.role === fallbackRole);
    if (byRole) return byRole;
  }
  return eligible[0] ?? null;
}

/**
 * Constrói plano alimentar inicial escalado às metas reais (Mifflin-St Jeor)
 * filtrando TODOS os alimentos pelo catálogo verificado USDA/TACO via `filterUnifiedCatalogByFacts`,
 * diferenciando rigorosamente `milk_protein` (alergia a leite -> bloqueia whey) vs `lactose`
 * e respeitando TODAS as restrições confirmadas (sem nunca selecionar item proibido ou não verificado).
 */
export function buildPersonalizedDietPlan(params: {
  calibration: BodyCalibration;
  settings: Pick<GoalSettings, 'dailyCalories' | 'proteinGrams' | 'carbsGrams' | 'fatGrams' | 'language'>;
  confirmedExclusions?: readonly string[];
}): OfficialDietPlan {
  const { calibration, settings } = params;
  const lang = settings.language;

  const exclusions: string[] =
    params.confirmedExclusions !== undefined
      ? [...params.confirmedExclusions]
      : calibration.eatsEverything || !calibration.dietaryRestrictions?.trim()
        ? []
        : parseNaoComoRestrictions(calibration.dietaryRestrictions, 'calibration')
            .filter((r) => r.status === 'confirmed')
            .map((r) => r.normalizedTarget);

  const eligible = filterUnifiedCatalogByFacts(UNIFIED_FOOD_CATALOG, exclusions);
  const isItalian = lang === 'it-IT' || normalizeText(calibration.country || '').includes('ital');
  const scale = Math.max(0.65, Math.min(1.55, settings.dailyCalories / 2150));

  const pick = (ids: readonly string[], role?: UnifiedFoodItem['role']) =>
    pickFirstEligibleFood(eligible, ids, role);

  const breakfastProt = pick(['eggs', 'greek_yogurt', 'soy_yogurt', 'tofu', 'whey_isolate'], 'protein_primary');
  const breakfastCarb = pick(isItalian ? ['whole_bread', 'tapioca', 'oats', 'rice'] : ['whole_bread', 'oats', 'tapioca', 'rice'], 'carb_primary');
  const breakfastFruit = pick(['banana', 'apple'], 'fruit');

  const lunchCarb = pick(isItalian ? ['pasta', 'rice', 'potato', 'sweet_potato'] : ['rice', 'potato', 'sweet_potato', 'cassava'], 'carb_primary');
  const lunchLegume = pick(isItalian ? ['lentils', 'chickpeas', 'beans'] : ['beans', 'lentils', 'chickpeas'], 'legume');
  const lunchProt = pick(['chicken_breast', 'lean_beef', 'tilapia', 'tofu', 'eggs'], 'protein_primary');
  const lunchVeg = pick(['broccoli'], 'vegetable');

  const snackProt = pick(['greek_yogurt', 'whey_isolate', 'soy_yogurt', 'eggs', 'tofu'], 'protein_primary');
  const snackCarb = pick(['oats', 'tapioca', 'whole_bread', 'banana', 'apple'], 'carb_primary');

  const dinnerProt = pick(
    isItalian
      ? ['salmon', 'tilapia', 'chicken_breast', 'tofu', 'eggs']
      : ['tilapia', 'chicken_breast', 'lean_beef', 'tofu', 'eggs'],
    'protein_primary',
  );
  const dinnerCarb = pick(isItalian ? ['potato', 'sweet_potato', 'rice'] : ['sweet_potato', 'potato', 'rice'], 'carb_primary');
  const dinnerVeg = pick(['broccoli'], 'vegetable');

  const buildItems = (
    entries: Array<{ id: string; item: UnifiedFoodItem | null; grams: number }>,
  ): PrescribedFoodItem[] => {
    const out: PrescribedFoodItem[] = [];
    const usedIds = new Set<string>();
    for (const entry of entries) {
      if (!entry.item || usedIds.has(entry.item.id)) continue;
      usedIds.add(entry.item.id);
      out.push(makeUnifiedPrescribedItem(entry.id, entry.item, entry.grams, lang));
    }
    return out;
  };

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

  const slots: PrescribedMealSlot[] = [
      {
        category: 'cafe',
        label: slotLabels.cafe,
        targetTime: '08:00',
        items: buildItems([
          { id: 'dp-cafe-1', item: breakfastProt, grams: (breakfastProt?.typicalGrams ?? 120) * scale },
          { id: 'dp-cafe-2', item: breakfastCarb, grams: (breakfastCarb?.typicalGrams ?? 65) * scale },
          { id: 'dp-cafe-3', item: breakfastFruit, grams: 90 * scale },
        ]),
      },
      {
        category: 'almoco',
        label: slotLabels.almoco,
        targetTime: '12:45',
        items: buildItems([
          { id: 'dp-alm-1', item: lunchCarb, grams: 140 * scale },
          { id: 'dp-alm-2', item: lunchLegume, grams: 90 * scale },
          { id: 'dp-alm-3', item: lunchProt, grams: 150 * scale },
          { id: 'dp-alm-4', item: lunchVeg, grams: 120 },
        ]),
      },
      {
        category: 'lanche',
        label: slotLabels.lanche,
        targetTime: '16:15',
        items: buildItems([
          {
            id: 'dp-lan-1',
            item: snackProt,
            grams: (snackProt?.id === 'whey_isolate' ? 30 : (snackProt?.typicalGrams ?? 150)) * scale,
          },
          { id: 'dp-lan-2', item: snackCarb, grams: (snackCarb?.typicalGrams ?? 50) * scale },
        ]),
      },
      {
        category: 'jantar',
        label: slotLabels.jantar,
        targetTime: '20:00',
        items: buildItems([
          { id: 'dp-jan-1', item: dinnerProt, grams: 150 * scale },
          { id: 'dp-jan-2', item: dinnerCarb, grams: 190 * scale },
          { id: 'dp-jan-3', item: dinnerVeg, grams: 120 },
        ]),
      },
  ];

  // FIN-3 (defeito da Nora, reproduzido pelo ChatGPT): o gerador aplicava
  // um escalonamento global presumindo que o gabarito somava ~2.150 kcal,
  // mas nunca media o resultado — meta de 2.218 kcal virava plano de
  // 1.591 kcal apresentado como adequado. Agora o plano é MEDIDO contra a
  // meta e fechado por escalonamento iterativo das porções (passos de 5 g,
  // limites por item); o que não fechar é reportado com os números reais
  // em targetClosure, sem fingir adequação.
  const targetKcal = Math.max(0, Math.round(settings.dailyCalories));
  const targetProtein = Math.max(0, Math.round(settings.proteinGrams));
  const sumSlots = (ss: PrescribedMealSlot[]) => ({
    kcal: ss.reduce((acc, slot) => acc + slot.items.reduce((x, i) => x + i.calories, 0), 0),
    protein: ss.reduce((acc, slot) => acc + slot.items.reduce((x, i) => x + i.proteinGrams, 0), 0),
    carbs: ss.reduce((acc, slot) => acc + slot.items.reduce((x, i) => x + i.carbsGrams, 0), 0),
    fat: ss.reduce((acc, slot) => acc + slot.items.reduce((x, i) => x + i.fatGrams, 0), 0),
  });
  const rescaleItem = (item: PrescribedFoodItem, factor: number): PrescribedFoodItem => {
    const grams = Math.max(20, Math.min(450, Math.round((item.grams * factor) / 5) * 5));
    const ratio = grams / item.grams;
    return {
      ...item,
      grams,
      calories: Math.round(item.calories * ratio),
      proteinGrams: Math.round(item.proteinGrams * ratio),
      carbsGrams: Math.round(item.carbsGrams * ratio),
      fatGrams: Math.round(item.fatGrams * ratio),
    };
  };
  let closedSlots = slots;
  let totals = sumSlots(closedSlots);
  const toleranceKcal = Math.max(60, Math.round(targetKcal * 0.04));
  const toleranceProtein = Math.max(8, Math.round(targetProtein * 0.06));
  // FIX-D: o fechamento mira calorias E proteína (o macronutriente com meta
  // oficial independente). Calorias: escalonamento global das porções.
  // Proteína: escalonamento só dos itens densos em proteína (>=30% da
  // energia do item), para não distorcer o restante do plano. Carboidrato
  // e gordura são medidos e reportados em targetClosure.
  const isProteinDense = (item: PrescribedFoodItem) =>
    item.calories > 0 && (item.proteinGrams * 4) / item.calories >= 0.3;
  for (let iter = 0; iter < 14 && totals.kcal > 0; iter += 1) {
    const kcalOff = Math.abs(totals.kcal - targetKcal) > toleranceKcal;
    const proteinOff = targetProtein > 0 && Math.abs(totals.protein - targetProtein) > toleranceProtein;
    if (!kcalOff && !proteinOff) break;
    if (kcalOff) {
      const factor = Math.max(0.85, Math.min(1.18, targetKcal / totals.kcal));
      closedSlots = closedSlots.map((slot) => ({
        ...slot,
        items: slot.items.map((i) => rescaleItem(i, factor)),
      }));
    } else {
      // Ajuste de proteína NEUTRO em energia: os itens densos se movem em
      // direção à meta e os demais compensam a diferença de kcal no mesmo
      // passo — sem isso, as duas fases se anulam (sobe proteína, estoura
      // kcal; corrige kcal, a proteína volta).
      const factor = Math.max(0.7, Math.min(1.4, targetProtein / Math.max(1, totals.protein)));
      const denseKcal = closedSlots.reduce(
        (acc, slot) => acc + slot.items.reduce((x, i) => x + (isProteinDense(i) ? i.calories : 0), 0),
        0,
      );
      const nonDenseKcal = Math.max(0, totals.kcal - denseKcal);
      const kcalDelta = (factor - 1) * denseKcal;
      const compensation =
        nonDenseKcal > 0 ? Math.max(0.7, Math.min(1.4, (nonDenseKcal - kcalDelta) / nonDenseKcal)) : 1;
      closedSlots = closedSlots.map((slot) => ({
        ...slot,
        items: slot.items.map((i) => rescaleItem(i, isProteinDense(i) ? factor : compensation)),
      }));
    }
    totals = sumSlots(closedSlots);
  }
  const kcalClosed = totals.kcal > 0 && Math.abs(totals.kcal - targetKcal) <= toleranceKcal;
  const proteinClosed = targetProtein === 0 || Math.abs(totals.protein - targetProtein) <= toleranceProtein;
  const targetClosure: DietTargetClosure = {
    targetKcal,
    achievedKcal: totals.kcal,
    gapKcal: totals.kcal - targetKcal,
    targetProteinGrams: targetProtein,
    achievedProteinGrams: totals.protein,
    targetCarbsGrams: Math.max(0, Math.round(settings.carbsGrams)),
    achievedCarbsGrams: totals.carbs,
    targetFatGrams: Math.max(0, Math.round(settings.fatGrams)),
    achievedFatGrams: totals.fat,
    macrosClosed: proteinClosed,
    limitation:
      kcalClosed && proteinClosed
        ? undefined
        : !kcalClosed && !proteinClosed
          ? 'calories+protein'
          : !kcalClosed
            ? 'calories'
            : 'protein',
    closed: kcalClosed && proteinClosed,
  };

  return {
    updatedAt: new Date().toISOString(),
    sourceLabel: slotLabels.source,
    targetClosure,
    slots: closedSlots,
  };
}

