import { computeMacrosForGrams, lookupFoodInTable } from './guto-nutrition-kb';
import { DEMONSTRATIVE_TRAINING_KB, extractLimitationFlags, lookupExerciseInKb, normalizeText } from './guto-training-kb';
import {
  getCatalogById,
  getExerciseName,
  type CatalogExercise,
} from './guto-exercise-catalog';
import {
  filterUnifiedCatalogByFacts,
  UNIFIED_FOOD_CATALOG,
  type UnifiedFoodItem,
} from './guto-highs-nutrition';
import { parseNaoComoRestrictions } from './guto-memory';
import {
  buildRoutineEngineCatalogue,
  CATALOG_ID_TO_KB_ID,
  KB_TO_CATALOG_ID,
  catalogEquipmentToGutoType,
  isExerciseLimitationExcluded,
  listPrescribableCatalogExercises,
  getValidatedKbPair,
} from './guto-routine-engine-adapter';
import {
  buildWorkoutSplitsPlan,
  WORKOUT_SPLITS_REVISION,
  type WorkoutSplitsDay,
  type WorkoutSplitsPick,
} from './guto-workout-splits-adapter';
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

/** A correspondência KB <-> catálogo oficial vive no adaptador do Routine
 * Engine (dono da fronteira KB <-> catálogo <-> motor) e é re-exportada
 * aqui para preservar a API pública histórica deste módulo. */
export { KB_TO_CATALOG_ID } from './guto-routine-engine-adapter';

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
  language: AppLanguage;
  block?: { id: string; kind: 'superset' | 'circuit' | 'interval'; position: number };
}): WorkoutExercise {
  const kb = lookupExerciseInKb(params.kbId);
  const pair = getValidatedKbPair(params.kbId);
  const catalogEntry = pair?.catalog;
  // Fonte única de equipamento (auditoria 2026-12-18): com par validado,
  // o equipamento é o do CATÁLOGO pareado — o mesmo da demonstração que
  // a Missão mostra. Sem par validado, o exercício não é prescritível
  // pelos caminhos de geração (buildDay o descarta antes); o fallback
  // para o equipamento da KB só atende exibição legada fora da geração.
  const equipment = pair?.gutoEquipment ?? kb?.equipment;
  const localizedName =
    (catalogEntry ? getExerciseName(catalogEntry.id, params.language) : null) ??
    LOCALIZED_EXERCISE_FALLBACKS[params.kbId]?.[params.language] ??
    kb?.name ??
    params.kbId;

  // Contrato de treino v1.2: nenhuma carga e calculada ou prescrita
  // pelo GUTO. Series nascem sem carga registrada; exercicio com
  // equipamento nasce com carga pendente (definida na execucao).
  const sets = Array.from({ length: params.setsCount }, (_, i) => ({
    id: `${params.id}-s${i + 1}`,
    reps: params.reps,
    weightKg: 0,
    completed: false,
  }));
  return {
    id: params.id,
    kbId: kb?.id ?? params.kbId,
    catalogId: catalogEntry?.id,
    name: localizedName,
    muscleGroup: mapKbMuscleToLocalized(kb?.primaryMuscle, params.language),
    movementPattern: kb?.movementPattern,
    equipment,
    techniqueType: 'STRAIGHT_SET',
    loadPending: equipment !== 'peso_corporal',
    blockId: params.block?.id,
    blockKind: params.block?.kind,
    blockPosition: params.block?.position,
    repRangeLow: Math.max(6, params.reps - 2),
    repRangeHigh: params.reps + 2,
    restSeconds: kb?.defaultRestSeconds ?? 75,
    notes: params.language === 'pt-BR' ? kb?.cue : undefined,
    sets,
  };
}


const CATALOG_GROUP_LABELS: Record<CatalogExercise['muscleGroup'], Record<AppLanguage, string>> = {
  peito: { 'pt-BR': 'Peito', 'it-IT': 'Petto', 'en-US': 'Chest' },
  costas: { 'pt-BR': 'Costas', 'it-IT': 'Schiena', 'en-US': 'Back' },
  ombro: { 'pt-BR': 'Ombros', 'it-IT': 'Spalle', 'en-US': 'Shoulders' },
  bracos: { 'pt-BR': 'Braços', 'it-IT': 'Braccia', 'en-US': 'Arms' },
  pernas: { 'pt-BR': 'Pernas', 'it-IT': 'Gambe', 'en-US': 'Legs' },
  abdomen: { 'pt-BR': 'Abdômen', 'it-IT': 'Addome', 'en-US': 'Abs' },
  aquecimento: { 'pt-BR': 'Aquecimento', 'it-IT': 'Riscaldamento', 'en-US': 'Warm-up' },
};

/**
 * Constrói o WorkoutExercise de um exercício do CATÁLOGO enriquecido —
 * o construtor único da geração pós-enriquecimento (organização e
 * substituições de equipamento). Nome/grupo/equipamento vêm do registro
 * do catálogo (fonte única); o cue da KB entra como nota SOMENTE quando
 * existe par KB<->catálogo validado para este exercício. Sem carga
 * prescrita (contrato v1.2): séries nascem com weightKg 0 e carga
 * pendente quando há equipamento.
 */
function makeExerciseFromCatalog(params: {
  id: string;
  catalogId: string;
  setsCount: number;
  reps: number;
  language: AppLanguage;
  block?: { id: string; kind: 'superset' | 'circuit' | 'interval'; position: number };
}): WorkoutExercise | null {
  const catalog = getCatalogById(params.catalogId);
  if (!catalog) return null;
  const equipment = catalogEquipmentToGutoType(catalog);
  if (!equipment) return null;
  const kbId = CATALOG_ID_TO_KB_ID[catalog.id];
  const pair = kbId ? getValidatedKbPair(kbId) : null;
  const sets = Array.from({ length: params.setsCount }, (_, i) => ({
    id: `${params.id}-s${i + 1}`,
    reps: params.reps,
    weightKg: 0,
    completed: false,
  }));
  return {
    id: params.id,
    kbId: pair?.kbId,
    catalogId: catalog.id,
    name: getExerciseName(catalog.id, params.language),
    muscleGroup: CATALOG_GROUP_LABELS[catalog.muscleGroup][params.language],
    movementPattern: pair?.kb.movementPattern,
    equipment,
    techniqueType: 'STRAIGHT_SET',
    loadPending: equipment !== 'peso_corporal',
    blockId: params.block?.id,
    blockKind: params.block?.kind,
    blockPosition: params.block?.position,
    repRangeLow: Math.max(6, params.reps - 2),
    repRangeHigh: params.reps + 2,
    restSeconds: pair?.kb.defaultRestSeconds ?? 60,
    notes: params.language === 'pt-BR' ? pair?.kb.cue : undefined,
    sets,
  };
}

/**
 * Coerência de foco (fundador, 2026-12-18): os grupos primários que o
 * foco da sessão promete precisam estar cobertos por exercícios cujo
 * grupo muscular DO CATÁLOGO corresponda. Um dia "costas e bíceps"
 * composto só de core NÃO é completo — a cobertura reprova, a camada de
 * organização recompõe e, se o pool do ambiente não tiver o grupo, a
 * lacuna é registrada em plan.generation.focusCoverage em vez de a
 * sessão ser apresentada como completa.
 */
export function validateDayFocusCoverage(
  day: Pick<WeeklyPlanDay, 'title' | 'exercises'>,
  focusGroups: readonly CatalogExercise['muscleGroup'][],
): { complete: boolean; missingGroups: CatalogExercise['muscleGroup'][] } {
  const covered = new Set<string>();
  for (const ex of day.exercises) {
    if (!ex.catalogId) continue;
    const catalog = getCatalogById(ex.catalogId);
    if (catalog) covered.add(catalog.muscleGroup);
  }
  const missingGroups = focusGroups.filter((g) => !covered.has(g));
  return { complete: missingGroups.length === 0, missingGroups };
}

/**
 * Músculo-alvo primário de cada padrão do motor (vocabulário dele),
 * usado pela organização para ordenar candidatos de um slot: dentro do
 * padrão certo, quem tem o alvo primário do padrão vem primeiro (a
 * remada alta é Delts — não vence a remada de costas no slot de puxar
 * horizontal). Deriva do targetMuscle enriquecido, via mapa do motor.
 */
const PATTERN_PRIMARY_TARGETS: Record<string, readonly string[]> = {
  push_horizontal: ['Pectorals'],
  push_vertical: ['Delts'],
  pull_horizontal: ['Upper Back', 'Lats'],
  pull_vertical: ['Lats', 'Upper Back'],
  squat: ['Quads', 'Glutes'],
  hinge: ['Hamstrings', 'Glutes'],
  core: ['Abs', 'Spine'],
  biceps: ['Biceps'],
  triceps: ['Triceps'],
  calves: ['Calves'],
  cardio: ['Cardiovascular System'],
};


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
  return substituteDisallowedExercises(exercises, allowed, language);
}

const KB_PATTERN_TO_ENGINE_PATTERN: Record<string, string> = {
  horizontal_push: 'push_horizontal',
  vertical_push: 'push_vertical',
  horizontal_pull: 'pull_horizontal',
  vertical_pull: 'pull_vertical',
  knee_dominant: 'squat',
  hip_hinge: 'hinge',
  core_stability: 'core',
};

function enginePatternByCatalogId(): Map<string, string | null> {
  const { entries } = buildRoutineEngineCatalogue();
  return new Map(entries.map((e) => [e.catalogId, e.enginePattern]));
}

/**
 * Substituição por restrição de equipamento sobre o CATÁLOGO ENRIQUECIDO
 * (mesma fronteira de prescrição da geração): o substituto é outro
 * exercício prescritível — preferência pelo mesmo padrão do motor,
 * depois pelo mesmo movementPattern do catálogo, depois pelo mesmo
 * grupo muscular — cujo equipamento (o do catálogo, fonte única) é
 * permitido. Sem substituto válido, o exercício é removido: sessão
 * menor é válida; exercício impossível ou sem demonstração, não.
 * Exercício substituído NÃO herda nem recebe carga: nasce com carga
 * pendente (makeExerciseFromCatalog).
 */
function substituteDisallowedExercises(
  exercises: WorkoutExercise[],
  allowed: ReadonlySet<EquipmentType>,
  language: AppLanguage,
): WorkoutExercise[] {
  const patternByCatalogId = enginePatternByCatalogId();
  const candidates = listPrescribableCatalogExercises().filter((c) => {
    const eq = catalogEquipmentToGutoType(c);
    return eq !== null && allowed.has(eq);
  });
  const out: WorkoutExercise[] = [];
  for (const ex of exercises) {
    if (!ex.equipment || allowed.has(ex.equipment)) {
      out.push(ex);
      continue;
    }
    const original =
      (ex.catalogId ? getCatalogById(ex.catalogId) : undefined) ??
      (ex.kbId ? getCatalogById(KB_TO_CATALOG_ID[ex.kbId] ?? '') : undefined);
    const originalPattern =
      (original ? patternByCatalogId.get(original.id) : undefined) ??
      (ex.movementPattern ? KB_PATTERN_TO_ENGINE_PATTERN[ex.movementPattern] : undefined);
    const pick =
      candidates.find(
        (c) =>
          c.id !== ex.catalogId &&
          originalPattern != null &&
          patternByCatalogId.get(c.id) === originalPattern &&
          (!original || c.muscleGroup === original.muscleGroup),
      ) ??
      candidates.find(
        (c) => c.id !== ex.catalogId && originalPattern != null && patternByCatalogId.get(c.id) === originalPattern,
      ) ??
      candidates.find((c) => c.id !== ex.catalogId && original && c.movementPattern === original.movementPattern) ??
      candidates.find((c) => c.id !== ex.catalogId && original && c.muscleGroup === original.muscleGroup);
    if (!pick) continue;
    const sub = makeExerciseFromCatalog({
      id: ex.id,
      catalogId: pick.id,
      setsCount: ex.sets.length || 3,
      reps: ex.sets[0]?.reps ?? 10,
      language,
    });
    if (sub) out.push(sub);
  }
  return out;
}

/**
 * Invariante DOT-04: num ambiente sem equipamento, nenhum exercício que
 * exija barra/halteres/máquina/cabo/banco pode permanecer na prescrição —
 * é substituído pelo equivalente prescritível de peso corporal (mesma
 * regra de substituição do catálogo enriquecido). Sem alternativa
 * válida, o exercício é removido (sessão menor é válida; exercício
 * impossível, não).
 */
export function enforceNoEquipmentExercises(
  exercises: WorkoutExercise[],
  language: AppLanguage,
): WorkoutExercise[] {
  return substituteDisallowedExercises(exercises, new Set<EquipmentType>(['peso_corporal']), language);
}

/**
 * Constrói uma semana de treinamento inicial coerente com calibragem real:
 * - Local (casa vs academia)
 * - Nível (parado/voltando = 3x Full Body; treinando/avancado = 4x Upper/Lower)
 * - Limitações físicas (ombro, lombar, joelho, punho) já protegidas desde o Dia 1
 * - SEM carga calculada (contrato de treino v1.2): a carga e do usuario
 *   na execucao ou do profissional; o GUTO nao inventa kg por formula
 * - 100% localizado em pt-BR, it-IT e en-US sem vazamento de idioma
 */
export function buildPersonalizedWeeklyPlan(params: {
  calibration: BodyCalibration;
  objective: FitnessObjective;
  language?: AppLanguage;
  preferredTime?: string;
  /** Seed estável por atleta para o programador Workout Splits (ex.:
   * userId). Sem ela, usa-se uma seed derivada só do perfil de treino
   * declarado. */
  seed?: string;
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
  const isAdvanced = calibration.fitnessLevel === 'avancado';
  const sets = 3;
  const reps = objective === 'definicao' ? 12 : objective === 'performance' ? 8 : 10;

  // (As antigas variáveis de slot com kbIds fixos por ambiente saíram
  // no enriquecimento de 2026-12-18: ambiente e limitação agora filtram
  // o POOL do catálogo — ver prescribablePool — e os templates abaixo
  // são especificações de padrão/grupo preenchidas a partir dele.)

  const L = (pt: string, en: string, it: string) => (lang === 'en-US' ? en : lang === 'it-IT' ? it : pt);
  const labels = {
    rest: L('Descanso / Recuperação Ativa', 'Active Recovery / Rest', 'Recupero attivo / Riposo'),
    restFocus: L('Caminhada leve, mobilidade e recuperação', 'Light mobility, walking and recovery', 'Mobilità leggera, camminata e recupero'),
    source: L(
      'Plano inicial calibrado pelo GUTO (editável pelo Coach)',
      'Initial plan calibrated by GUTO (Coach-editable)',
      'Piano iniziale calibrato dal GUTO (adattabile dal Coach)',
    ),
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

  // ---------------------------------------------------------------------
  // CONTRATO DE TREINO v1.2 — disponibilidade e divisão.
  // Frequência, dias e duração vêm da pessoa quando declarados na
  // calibração; sem declaração, vale o fallback histórico por nível
  // (iniciante 3x, demais 4x). A divisão é escolhida entre possibilidades
  // profissionais conforme frequência, nível, objetivo e tempo — não é
  // hierarquia fixa por nível, e nenhuma carga é calculada: os exercícios
  // nascem com carga NÃO prescrita (o usuário define na execução, ou o
  // profissional prescreve na ficha dele).
  // ---------------------------------------------------------------------
  const declaredWeekdays = [...new Set((calibration.availableWeekdays ?? []).filter((d) => Number.isInteger(d) && d >= 0 && d <= 6))].sort(
    (a, b) => a - b,
  );
  const frequency =
    declaredWeekdays.length > 0
      ? Math.min(6, declaredWeekdays.length)
      : Math.max(1, Math.min(6, Math.round(calibration.trainingDaysPerWeek ?? (isBeginner ? 3 : 4))));
  const defaultWeekdays = (freq: number): number[] =>
    freq <= 1 ? [1] : freq === 2 ? [1, 4] : freq === 3 ? [1, 3, 5] : freq === 4 ? [1, 2, 4, 5] : freq === 5 ? [1, 2, 3, 4, 5] : [1, 2, 3, 4, 5, 6];
  const trainingWeekdays = declaredWeekdays.length > 0 ? declaredWeekdays.slice(0, 6) : defaultWeekdays(frequency);
  const durationMin = Math.max(20, Math.min(120, Math.round(calibration.sessionDurationMin ?? (isBeginner ? 40 : 50))));
  // Disponibilidade de equipamentos (modelo único CONTR-04/FIN-1): alimenta
  // o pool do programador (Workout Splits) e a guarda final de invariante —
  // mesma fonte.
  const availability = deriveEquipmentAvailability(calibration.trainingLocation);

  type SlotSpec = {
    /** Padrões da taxonomia de classificação (adaptador RE) aceitos, em ordem de preferência. */
    patterns?: readonly string[];
    /** movementPattern do catálogo (fallback quando o motor não classifica). */
    movementPatterns?: readonly string[];
    /** Grupos musculares do catálogo (último fallback do slot). */
    groups?: readonly CatalogExercise['muscleGroup'][];
    setsCount?: number;
    reps?: number;
  };
  type SessionTemplate = {
    title: string;
    focus: string;
    slots: SlotSpec[];
    /** Grupos primários que o foco da sessão promete — validados por sessão. */
    focusGroups: readonly CatalogExercise['muscleGroup'][];
    circuit?: boolean;
    /** Par de supersérie ESTRUTURAL (índices dos slots associados): os
     *  dois exercícios executam em bloco, descanso só ao fim da volta. */
    supersetPair?: readonly [number, number];
  };

  // Pool prescritível ÚNICO (catálogo enriquecido, fundador 2026-12-18):
  // mídia física válida + instruções validadas nos três idiomas (ou cue
  // de par KB válido) + equipamento traduzível — filtrado pela limitação
  // declarada (pré-filtro de segurança) e pela disponibilidade do
  // ambiente. Motor e camada de organização leem ESTE pool; nenhum
  // caminho de geração exige registro na KB demonstrativa.
  const prescribablePool = listPrescribableCatalogExercises().filter((catalog) => {
    if (isExerciseLimitationExcluded(catalog, limFlags)) return false;
    const eq = catalogEquipmentToGutoType(catalog);
    if (!eq) return false;
    if (availability.mode === 'bodyweight_only') return eq === 'peso_corporal';
    if (availability.mode === 'limited') return availability.allowed.includes(eq);
    return true;
  });
  const { entries: engineEntries } = buildRoutineEngineCatalogue({ limitationFlags: limFlags });
  const enginePatternOf = new Map<string, string | null>(
    engineEntries.map((e) => [e.catalogId, e.enginePattern] as const),
  );
  const engineTargetOf = new Map<string, string>(
    engineEntries.map((e) => [e.catalogId, e.exercise.target] as const),
  );

  const mainSets = isAdvanced ? 4 : 3;
  const exCount = durationMin <= 35 ? 4 : durationMin <= 55 ? 5 : 6;
  const trim = (slots: SlotSpec[]) => slots.slice(0, Math.max(3, exCount));


  const fullBodyA: SessionTemplate = {
    title: L('Full Body A — Base & Empurrar', 'Full Body A — Base & Push', 'Full Body A — Base & Spinta'),
    focus: L('Corpo inteiro equilibrado', 'Balanced full body foundation', 'Corpo intero equilibrato'),
    focusGroups: ['peito', 'costas', 'pernas'],
    slots: trim([
      { patterns: ['squat'], setsCount: mainSets },
      { patterns: ['push_horizontal'], setsCount: mainSets },
      { patterns: ['pull_horizontal'] },
      { patterns: ['push_vertical'] },
      { patterns: ['core'], reps: 40 },
    ]),
  };
  const fullBodyB: SessionTemplate = {
    title: L('Full Body B — Puxar & Core', 'Full Body B — Pull & Core', 'Full Body B — Tirata & Core'),
    focus: L('Cadeia posterior e estabilidade', 'Posterior chain and stability', 'Catena posteriore e stabilità'),
    focusGroups: ['costas', 'pernas'],
    slots: trim([
      { patterns: ['hinge'], setsCount: mainSets },
      { patterns: ['pull_vertical'], setsCount: mainSets },
      { patterns: ['push_vertical'] },
      { patterns: ['squat'] },
      { patterns: ['core'], reps: 40 },
    ]),
  };
  const fullBodyC: SessionTemplate = {
    title: L('Full Body C — Força & Estabilidade', 'Full Body C — Strength & Stability', 'Full Body C — Forza & Stabilità'),
    focus: L('Consistência e força funcional', 'Consistency and functional strength', 'Costanza e forza funzionale'),
    focusGroups: ['peito', 'costas', 'pernas'],
    slots: trim([
      { patterns: ['push_horizontal'], setsCount: mainSets },
      { patterns: ['pull_horizontal'], setsCount: mainSets },
      { patterns: ['squat'] },
      { patterns: ['hinge'] },
      { patterns: ['core'], reps: 40 },
    ]),
  };
  const upperA: SessionTemplate = {
    title: L('Superiores A — Peito & Costas', 'Upper Body A — Push & Back', 'Parte Superiore A — Spinta & Dorso'),
    focus: L('Peito, costas e ombros', 'Chest, back and shoulders', 'Petto, dorso e spalle'),
    focusGroups: ['peito', 'costas', 'ombro'],
    slots: trim([
      { patterns: ['push_horizontal'], setsCount: mainSets },
      { patterns: ['pull_horizontal'], setsCount: mainSets },
      { patterns: ['push_vertical'] },
      { patterns: ['pull_vertical'] },
      { movementPatterns: ['adducao'], groups: ['peito'] },
    ]),
    supersetPair: isAdvanced && !isHome ? ([2, 3] as const) : undefined,
  };
  const lowerA: SessionTemplate = {
    title: L('Inferiores A — Pernas & Core', 'Lower Body A — Legs & Core', 'Parte Inferiore A — Gambe & Core'),
    focus: L('Quadríceps, posterior e core', 'Quads, posterior chain and core', 'Quadricipiti, femorali e core'),
    focusGroups: ['pernas'],
    slots: trim([
      { patterns: ['squat'], setsCount: mainSets },
      { patterns: ['hinge'], setsCount: mainSets },
      { patterns: ['hinge'], reps: 12 },
      { patterns: ['squat'] },
      { patterns: ['core'], reps: 45 },
    ]),
  };
  const upperB: SessionTemplate = {
    title: L('Superiores B — Costas & Ombros', 'Upper Body B — Back & Shoulders', 'Parte Superiore B — Dorso & Spalle'),
    focus: L('Costas, peito e estabilidade escapular', 'Back, chest and scapular stability', 'Dorso, petto e stabilità scapolare'),
    focusGroups: ['peito', 'costas', 'ombro'],
    slots: trim([
      { patterns: ['pull_vertical'], setsCount: mainSets },
      { patterns: ['push_horizontal'], setsCount: mainSets },
      { patterns: ['pull_horizontal'] },
      { movementPatterns: ['elevacao'], groups: ['ombro'], reps: 12 },
      { patterns: ['core'], reps: 45 },
    ]),
    supersetPair: isAdvanced && !isHome ? ([2, 3] as const) : undefined,
  };
  const lowerB: SessionTemplate = {
    title: L('Inferiores B — Posterior & Glúteos', 'Lower Body B — Glutes & Posterior', 'Parte Inferiore B — Glutei & Posteriore'),
    focus: L('Cadeia posterior e glúteos', 'Posterior chain and glutes', 'Catena posteriore e glutei'),
    focusGroups: ['pernas'],
    slots: trim([
      { patterns: ['hinge'], setsCount: mainSets },
      { patterns: ['squat'], setsCount: mainSets },
      { patterns: ['hinge'], reps: 15 },
      { patterns: ['squat'] },
      { patterns: ['core'], reps: 45 },
    ]),
  };
  const pushDay: SessionTemplate = {
    title: L('Empurrar — Peito, Ombros & Tríceps', 'Push — Chest, Shoulders & Triceps', 'Spinta — Petto, Spalle & Tricipiti'),
    focus: L('Empurrar horizontal e vertical', 'Horizontal and vertical push', 'Spinta orizzontale e verticale'),
    focusGroups: ['peito', 'ombro', 'bracos'],
    slots: trim([
      { patterns: ['push_horizontal'], setsCount: mainSets },
      { patterns: ['push_horizontal'], setsCount: mainSets },
      { patterns: ['push_vertical'] },
      { movementPatterns: ['adducao'], groups: ['peito'] },
      { patterns: ['triceps'] },
    ]),
    supersetPair: isAdvanced && !isHome ? ([2, 3] as const) : undefined,
  };
  const pullDay: SessionTemplate = {
    title: L('Puxar — Costas & Bíceps', 'Pull — Back & Biceps', 'Tirata — Dorso & Bicipiti'),
    focus: L('Puxar horizontal e vertical', 'Horizontal and vertical pull', 'Tirata orizzontale e verticale'),
    focusGroups: ['costas', 'bracos'],
    slots: trim([
      { patterns: ['pull_horizontal'], setsCount: mainSets },
      { patterns: ['pull_vertical'], setsCount: mainSets },
      { patterns: ['pull_vertical'] },
      { patterns: ['pull_horizontal'] },
      { patterns: ['biceps'] },
    ]),
    supersetPair: isAdvanced && !isHome ? ([2, 3] as const) : undefined,
  };
  const legsDay: SessionTemplate = {
    title: L('Pernas — Quadríceps, Posterior & Glúteos', 'Legs — Quads, Posterior & Glutes', 'Gambe — Quadricipiti, Femorali & Glutei'),
    focus: L('Membros inferiores completos', 'Complete lower body', 'Arti inferiori completi'),
    focusGroups: ['pernas'],
    slots: trim([
      { patterns: ['squat'], setsCount: mainSets },
      { patterns: ['hinge'], setsCount: mainSets },
      { patterns: ['squat'] },
      { patterns: ['hinge'], reps: 12 },
      { patterns: ['core'], reps: 45 },
    ]),
  };
  const pushDayB: SessionTemplate = {
    ...pushDay,
    title: L('Empurrar B — Volume & Controle', 'Push B — Volume & Control', 'Spinta B — Volume & Controllo'),
    slots: trim([
      { patterns: ['push_horizontal'], setsCount: mainSets },
      { patterns: ['push_vertical'], setsCount: mainSets },
      { movementPatterns: ['adducao'], groups: ['peito'] },
      { patterns: ['push_horizontal'] },
      { patterns: ['triceps'] },
    ]),
  };
  const pullDayB: SessionTemplate = {
    ...pullDay,
    title: L('Puxar B — Volume & Controle', 'Pull B — Volume & Control', 'Tirata B — Volume & Controllo'),
    slots: trim([
      { patterns: ['pull_vertical'], setsCount: mainSets },
      { patterns: ['pull_horizontal'], setsCount: mainSets },
      { patterns: ['pull_vertical'] },
      { patterns: ['biceps'] },
    ]),
  };
  const legsDayB: SessionTemplate = {
    ...legsDay,
    title: L('Pernas B — Posterior & Glúteos', 'Legs B — Posterior & Glutes', 'Gambe B — Femorali & Glutei'),
    slots: trim([
      { patterns: ['hinge'], setsCount: mainSets },
      { patterns: ['squat'], setsCount: mainSets },
      { patterns: ['hinge'], reps: 15 },
      { patterns: ['core'], reps: 45 },
    ]),
  };
  const circuitDay = (letter: string): SessionTemplate => ({
    title: L(`Circuito ${letter} — Corpo Inteiro`, `Circuit ${letter} — Full Body`, `Circuito ${letter} — Corpo Intero`),
    focus: L('Circuito contínuo com pausas entre voltas', 'Continuous circuit with rest between rounds', 'Circuito continuo con pause tra i giri'),
    focusGroups: ['peito', 'costas', 'pernas'],
    slots: [
      { patterns: ['squat'], setsCount: 3, reps: 12 },
      { patterns: ['push_horizontal'], setsCount: 3, reps: 12 },
      { patterns: ['pull_horizontal'], setsCount: 3, reps: 12 },
      { patterns: ['hinge'], setsCount: 3, reps: 12 },
      { patterns: ['core'], setsCount: 3, reps: 40 },
    ],
    circuit: true,
  });

  // Preenchimento de slot da organização: cadeia de critérios em ordem
  // (padrão do motor -> movementPattern do catálogo -> grupo muscular),
  // sempre sobre o pool prescritível, sem repetir exercício na sessão.
  // O deslocamento por dia faz os dias A/B/C escolherem candidatos
  // distintos quando o pool permite — variedade real entre sessões.
  const fillSlot = (
    spec: SlotSpec,
    usedCatalogIds: Set<string>,
    variantOffset: number,
  ): CatalogExercise | null => {
    const stages: Array<(c: CatalogExercise) => boolean> = [];
    if (spec.patterns?.length) {
      const patterns = spec.patterns;
      stages.push((c) => {
        const pat = enginePatternOf.get(c.id);
        return pat != null && patterns.includes(pat);
      });
    }
    if (spec.movementPatterns?.length) {
      const mps = spec.movementPatterns;
      stages.push((c) => mps.includes(c.movementPattern ?? ''));
    }
    if (spec.groups?.length) {
      const groups = spec.groups;
      stages.push((c) => groups.includes(c.muscleGroup));
    }
    for (const [stageIndex, stage] of stages.entries()) {
      let candidates = prescribablePool.filter((c) => !usedCatalogIds.has(c.id) && stage(c));
      if (stageIndex === 0 && spec.patterns?.length === 1) {
        const primaryTargets = PATTERN_PRIMARY_TARGETS[spec.patterns[0]];
        if (primaryTargets) {
          const isPrimary = (c: CatalogExercise) =>
            primaryTargets.includes(engineTargetOf.get(c.id) ?? '');
          candidates = [...candidates.filter(isPrimary), ...candidates.filter((c) => !isPrimary(c))];
        }
      }
      if (candidates.length > 0) {
        const picked = candidates[variantOffset % candidates.length];
        usedCatalogIds.add(picked.id);
        return picked;
      }
    }
    return null;
  };


  // ---------------------------------------------------------------------
  // PROGRAMAÇÃO — Workout Splits (fundador, 2026-12-18, rodada final).
  // O Workout Splits original (vendor/workout-splits, MIT, rev. d41474a)
  // é o PROGRAMADOR da geração inicial nos casos padrão (2–6 dias):
  // recomenda a divisão, distribui o volume semanal por músculo,
  // rotaciona por seed e apara a sessão ao orçamento de minutos, sobre o
  // pool prescritível ÚNICO do GUTO já pré-filtrado (mídia física válida,
  // instruções validadas, limitação/contraindicação, disponibilidade) —
  // ver lib/guto-workout-splits-adapter.ts. O GUTO mantém: entradas da
  // Fachada, calendário, títulos/localização, métodos estruturais,
  // guarda de equipamentos e TODA a segurança/autoridade. NENHUMA carga
  // é prescrita: as divisões de progressão de carga da fonte (5x5, 5/3/1,
  // GVT) nem são apresentadas ao motor, e todo exercício nasce
  // loadPending, como manda o contrato v1.2.
  //
  // O Routine Engine (vendor/routine-engine) SAIU do caminho de decisão
  // nesta rodada — preservado no repositório com a proveniência
  // atualizada. O que resta dele em uso é a TAXONOMIA de padrões do seu
  // adaptador (buildRoutineEngineCatalogue/enginePatternOf), consumida
  // como utilitário de classificação pela camada de organização abaixo:
  // classificação não é decisão — quem decide cada semana é UM só
  // caminho, registrado em plan.generation.
  //
  // A camada de organização decide SOMENTE o que o programador não
  // cobre, com a decisão registrada em plan.generation:
  // - circuito de sessão curta (<= 30 min): fica com a organização;
  // - 1 dia de treino: o programador cobre 2–6 dias;
  // - cobertura insuficiente: quando a semana do programador sai com
  //   algum dia de menos de 2 exercícios ou reprova na coerência de
  //   foco, ela não é adotada. NÃO existe piso numérico de registros a
  //   preencher (fundador, 2026-12-18).
  // ---------------------------------------------------------------------

  /** Grupos de IDENTIDADE de um dia do Workout Splits, pelo nome do
   * template da fonte — é contra eles que a coerência de foco valida
   * (o mesmo padrão dos templates do GUTO: um dia de puxar sem costas
   * não é um dia de puxar; um full body promete corpo inteiro, não um
   * acessório específico por dia). Os slots menores do template (ex.:
   * braços num dia full body) são distribuídos pela fonte ao longo da
   * semana — prometer cada slot em cada dia reprovaria semanas que a
   * própria fonte considera completas. Nome fora do mapa valida contra
   * os grupos dos slots do dia (estrito). */
  const WS_DAY_FOCUS_GROUPS: Record<string, readonly CatalogExercise['muscleGroup'][]> = {
    Upper: ['peito', 'costas', 'ombro', 'bracos'],
    Lower: ['pernas'],
    Push: ['peito', 'ombro', 'bracos'],
    Pull: ['costas', 'bracos'],
    Legs: ['pernas'],
    'Full Body': ['pernas', 'peito', 'costas'],
    Chest: ['peito'],
    Back: ['costas'],
    Shoulders: ['ombro'],
    Arms: ['bracos'],
    Torso: ['peito', 'costas', 'ombro'],
    Limbs: ['pernas', 'bracos'],
    Anterior: ['peito', 'ombro', 'pernas'],
    Posterior: ['costas', 'pernas'],
    Glutes: ['pernas'],
    Core: ['abdomen'],
  };

  /** Título/foco localizados de um dia do Workout Splits: os nomes de
   * template da fonte ('Upper', 'Lower', 'Push', 'Pull', 'Legs',
   * 'Full Body') reutilizam os rótulos curados do GUTO por ocorrência;
   * os demais (divisões por grupo muscular da fonte — 'Chest', 'Back',
   * 'Arms', 'Torso'...) compõem o título dos grupos que o próprio dia
   * promete (focusGroups da fonte), sem inventar foco. */
  const wsDayLabels = (
    wsDay: WorkoutSplitsDay,
    base: string,
    occurrenceByBase: Map<string, number>,
  ): { title: string; focus: string } => {
    const occurrence = occurrenceByBase.get(base) ?? 0;
    occurrenceByBase.set(base, occurrence + 1);
    const fromTemplate = (t: SessionTemplate) => ({ title: t.title, focus: t.focus });
    switch (base) {
      case 'Upper':
        return fromTemplate(occurrence === 0 ? upperA : upperB);
      case 'Lower':
        return fromTemplate(occurrence === 0 ? lowerA : lowerB);
      case 'Push':
        return fromTemplate(occurrence === 0 ? pushDay : pushDayB);
      case 'Pull':
        return fromTemplate(occurrence === 0 ? pullDay : pullDayB);
      case 'Legs':
        return fromTemplate(occurrence === 0 ? legsDay : legsDayB);
      case 'Full Body': {
        if (occurrence <= 2) {
          return fromTemplate([fullBodyA, fullBodyB, fullBodyC][occurrence] as SessionTemplate);
        }
        // 4o dia full body em diante (a fonte renomeia sequencialmente):
        // reusa o conteudo do template C com a letra do dia da fonte, para
        // dois dias nunca dividirem o mesmo titulo na mesma semana.
        return {
          title: fullBodyC.title.replace(/^Full Body C/, wsDay.name),
          focus: fullBodyC.focus,
        };
      }
      default: {
        const groupNames = wsDay.focusGroups.map((g) => CATALOG_GROUP_LABELS[g][lang]);
        const suffix = occurrence > 0 ? ` ${String.fromCharCode(65 + occurrence)}` : '';
        return { title: `${groupNames.join(' · ')}${suffix}`, focus: groupNames.join(', ') };
      }
    }
  };

  /** Constrói o WorkoutExercise de uma escolha do Workout Splits a
   * partir do registro do CATÁLOGO unificado (fonte única de nome, grupo
   * e equipamento — o mesmo da demonstração). Séries/reps/descanso são
   * os NUMÉRICOS convertidos na borda do adaptador; nenhuma carga é
   * prescrita (contrato v1.2): séries nascem com weightKg 0 e carga
   * pendente quando há equipamento. */
  const makeExerciseFromWsPick = (params: {
    id: string;
    pick: WorkoutSplitsPick;
    block?: { id: string; kind: 'superset' | 'circuit' | 'interval'; position: number };
  }): WorkoutExercise | null => {
    const catalog = getCatalogById(params.pick.catalogId);
    if (!catalog) return null;
    const equipment = catalogEquipmentToGutoType(catalog);
    if (!equipment) return null;
    const kbId = CATALOG_ID_TO_KB_ID[catalog.id];
    const pair = kbId ? getValidatedKbPair(kbId) : null;
    const sets = Array.from({ length: params.pick.sets }, (_, i) => ({
      id: `${params.id}-s${i + 1}`,
      reps: params.pick.repsHigh,
      weightKg: 0,
      completed: false,
    }));
    return {
      id: params.id,
      kbId: pair?.kbId,
      catalogId: catalog.id,
      name: getExerciseName(catalog.id, lang),
      muscleGroup: CATALOG_GROUP_LABELS[catalog.muscleGroup][lang],
      movementPattern: pair?.kb.movementPattern,
      equipment,
      techniqueType: 'STRAIGHT_SET',
      loadPending: equipment !== 'peso_corporal',
      blockId: params.block?.id,
      blockKind: params.block?.kind,
      blockPosition: params.block?.position,
      repRangeLow: params.pick.repsLow,
      repRangeHigh: params.pick.repsHigh,
      restSeconds: params.pick.restSeconds,
      notes: lang === 'pt-BR' ? pair?.kb.cue : undefined,
      sets,
    };
  };

  const buildWsDays = (): {
    days: WeeklyPlanDay[];
    splitId: string;
    splitName: string;
    focusByWeekday: Map<number, readonly CatalogExercise['muscleGroup'][]>;
  } | null => {
    if (frequency < 2 || frequency > 6) return null;
    // Seed estável por atleta: chamadores com identidade passam
    // params.seed (userId); o fallback deriva SÓ do perfil de treino
    // declarado — nunca de sexo/peso/idade (GEN-2).
    const seed =
      params.seed ??
      `guto-profile:${objective}:${calibration.fitnessLevel}:${frequency}:${trainingWeekdays.join('.')}`;
    const built = buildWorkoutSplitsPlan({
      pool: prescribablePool,
      objective,
      fitnessLevel: calibration.fitnessLevel,
      age: calibration.age,
      daysPerWeek: frequency,
      durationMin,
      seed,
    });
    if (!built) return null;
    const { result } = built;
    const occurrenceByBase = new Map<string, number>();
    const focusByWeekday = new Map<number, readonly CatalogExercise['muscleGroup'][]>();
    const builtDays: WeeklyPlanDay[] = [];
    for (const [dayIndex, wsDay] of result.days.entries()) {
      const base = wsDay.name.replace(/\s+[A-E]$/, '').trim();
      const labels = wsDayLabels(wsDay, base, occurrenceByBase);
      const identityGroups = WS_DAY_FOCUS_GROUPS[base] ?? wsDay.focusGroups;
      // Método estrutural (regra existente do produto): avançado em
      // academia associa as escolhas 3 e 4 do dia em supersérie
      // executável na Missão; dia de circuito da fonte vincula TODAS as
      // escolhas num bloco só, descanso ao fim da volta.
      const supersetApplies =
        isAdvanced && !isHome && !wsDay.circuit && wsDay.picks.length >= 4;
      const exercises: WorkoutExercise[] = [];
      wsDay.picks.forEach((pick, i) => {
        const block = wsDay.circuit
          ? { id: `d${dayIndex}-circuit`, kind: 'circuit' as const, position: i + 1 }
          : supersetApplies && (i === 2 || i === 3)
            ? { id: `d${dayIndex}-ss`, kind: 'superset' as const, position: i === 2 ? 1 : 2 }
            : undefined;
        const exercise = makeExerciseFromWsPick({ id: `d${dayIndex}-e${i + 1}`, pick, block });
        if (exercise) exercises.push(exercise);
      });
      // Integridade de bloco: circuito re-sequencia as posições dos
      // membros mantidos (1..n); supersérie que perdeu um membro no
      // caminho deixa de ser bloco — bloco órfão não executa na Missão.
      if (wsDay.circuit) {
        let position = 0;
        for (const ex of exercises) {
          if (ex.blockKind === 'circuit') ex.blockPosition = ++position;
        }
      }
      const blockCounts = new Map<string, number>();
      for (const ex of exercises) {
        if (ex.blockId) blockCounts.set(ex.blockId, (blockCounts.get(ex.blockId) ?? 0) + 1);
      }
      for (const ex of exercises) {
        if (ex.blockId && ex.blockKind === 'superset' && (blockCounts.get(ex.blockId) ?? 0) < 2) {
          ex.blockId = undefined;
          ex.blockKind = undefined;
          ex.blockPosition = undefined;
        }
      }
      // Bloco executa em VOLTAS (GEN-4): os dois membros da supersérie
      // precisam do mesmo número de séries — a fonte prescreve séries
      // por slot, então o segundo membro é ajustado ao número de voltas
      // do primeiro (as reps de cada série continuam as do seu slot).
      const supersetMembers = exercises.filter((ex) => ex.blockKind === 'superset');
      if (supersetMembers.length === 2) {
        const [first, second] = supersetMembers;
        if (second.sets.length !== first.sets.length) {
          const reps = second.sets[0]?.reps ?? first.sets[0]?.reps ?? 10;
          second.sets = Array.from({ length: first.sets.length }, (_, i) => ({
            id: `${second.id}-s${i + 1}`,
            reps,
            weightKg: 0,
            completed: false,
          }));
        }
      }
      const day: WeeklyPlanDay = {
        dayOfWeek: trainingWeekdays[dayIndex] as DayOfWeekIndex,
        isRestDay: false,
        title: labels.title,
        focus: labels.focus,
        durationMin,
        scheduledTime,
        exercises,
      };
      // Cobertura mínima e coerência de foco (fundador, 2026-12-18): a
      // semana do programador só é adotada se CADA dia tiver pelo menos
      // 2 exercícios e cobrir os grupos de IDENTIDADE do seu template
      // (WS_DAY_FOCUS_GROUPS) — um dia de puxar sem nenhum exercício de
      // costas não é um dia de puxar. Reprovada, quem decide é a
      // organização.
      if (exercises.length < 2) return null;
      if (!validateDayFocusCoverage(day, identityGroups).complete) return null;
      focusByWeekday.set(trainingWeekdays[dayIndex] as number, identityGroups);
      builtDays.push(day);
    }
    return {
      days: builtDays,
      splitId: result.splitId,
      splitName: result.splitName,
      focusByWeekday,
    };
  };


  // Decisão registrada: quem gera ESTA semana e por quê (plan.generation).
  let generation: NonNullable<WeeklyTrainingPlan['generation']>;
  const focusGroupsByWeekday = new Map<number, readonly CatalogExercise['muscleGroup'][]>();
  const collapsedFocusGaps: Array<{ dayTitle: string; missingGroups: string[] }> = [];
  let programmerDays: WeeklyPlanDay[] | null = null;
  if (durationMin <= 30) {
    generation = { decidedBy: 'guto-organization', reason: 'circuit_short_session' };
  } else if (frequency <= 1) {
    generation = { decidedBy: 'guto-organization', reason: 'single_day' };
  } else {
    const wsResult = buildWsDays();
    if (wsResult) {
      programmerDays = wsResult.days;
      for (const [dow, fg] of wsResult.focusByWeekday) focusGroupsByWeekday.set(dow, fg);
      generation = {
        decidedBy: 'workout-splits',
        reason: 'standard',
        workoutSplitsRevision: WORKOUT_SPLITS_REVISION,
        workoutSplitsId: wsResult.splitId,
        workoutSplitsName: wsResult.splitName,
      };
    } else {
      generation = { decidedBy: 'guto-organization', reason: 'engine_pool_coverage' };
    }
  }

  let days: WeeklyPlanDay[];
  if (programmerDays) {
    const programmerByWeekday = new Map<number, WeeklyPlanDay>(
      programmerDays.map((d) => [d.dayOfWeek as number, d]),
    );
    days = [0, 1, 2, 3, 4, 5, 6].map(
      (dow) => programmerByWeekday.get(dow) ?? makeRestDay(dow as DayOfWeekIndex),
    );
  } else {
  // Escolha da divisão (organização aproveitada das rotinas profissionais
  // e do OpenGym: twice-a-week, full body, upper/lower, A/B/C, PPL,
  // divisão por grupos e circuitos — aplicadas sobre o catálogo admitido).
  let templates: SessionTemplate[];
  if (durationMin <= 30) {
    templates = trainingWeekdays.map((_, i) => circuitDay(String.fromCharCode(65 + i)));
  } else if (frequency <= 1) {
    templates = [fullBodyA];
  } else if (frequency === 2) {
    templates = [fullBodyA, fullBodyB];
  } else if (frequency === 3) {
    templates = isBeginner ? [fullBodyA, fullBodyB, fullBodyC] : [upperA, lowerA, fullBodyC];
  } else if (frequency === 4) {
    templates = isAdvanced ? [pushDay, pullDay, legsDay, fullBodyC] : [upperA, lowerA, upperB, lowerB];
  } else if (frequency === 5) {
    templates =
      isAdvanced && objective === 'hipertrofia'
        ? [pushDay, pullDay, legsDay, upperB, lowerB]
        : [pushDay, pullDay, legsDay, upperA, lowerA];
  } else {
    templates = [pushDay, pullDay, legsDay, pushDayB, pullDayB, legsDayB];
  }

  const buildDay = (dayOfWeek: DayOfWeekIndex, template: SessionTemplate, dayIndex: number): WeeklyPlanDay => {
    // A camada de organização preenche as especificações de slot a
    // partir do pool prescritível ÚNICO do catálogo enriquecido (mídia +
    // instruções validadas + equipamento + segurança já filtrados) —
    // sem requisito de KB. Slot sem candidato no pool é omitido: sessão
    // menor é válida; exercício sem demonstração ou impossível, não.
    const usedCatalogIds = new Set<string>();
    const kept: Array<{ spec: SlotSpec; catalog: CatalogExercise; originalIndex: number }> = [];
    template.slots.forEach((spec, originalIndex) => {
      const catalog = fillSlot(spec, usedCatalogIds, dayIndex);
      if (catalog) kept.push({ spec, catalog, originalIndex });
    });
    const exercises = kept
      .map((slot, i) => {
        const block =
          template.circuit
            ? { id: `d${dayIndex}-circuit`, kind: 'circuit' as const, position: i + 1 }
            : template.supersetPair &&
                (slot.originalIndex === template.supersetPair[0] ||
                  slot.originalIndex === template.supersetPair[1])
              ? {
                  id: `d${dayIndex}-ss`,
                  kind: 'superset' as const,
                  position: slot.originalIndex === template.supersetPair[0] ? 1 : 2,
                }
              : undefined;
        return makeExerciseFromCatalog({
          id: `d${dayIndex}-e${i + 1}`,
          catalogId: slot.catalog.id,
          setsCount: slot.spec.setsCount ?? sets,
          reps: slot.spec.reps ?? reps,
          language: lang,
          block,
        });
      })
      .filter((e): e is WorkoutExercise => e !== null);
    // Integridade de bloco: supersérie que perdeu um membro no
    // preenchimento deixa de ser bloco — o membro restante vira série
    // simples (bloco órfão não executa na Missão). O circuito já nasce
    // re-sequenciado acima (positions 1..n dos mantidos).
    const supersetCounts = new Map<string, number>();
    for (const ex of exercises) {
      if (ex.blockId && ex.blockKind === 'superset') {
        supersetCounts.set(ex.blockId, (supersetCounts.get(ex.blockId) ?? 0) + 1);
      }
    }
    for (const ex of exercises) {
      if (ex.blockId && ex.blockKind === 'superset' && (supersetCounts.get(ex.blockId) ?? 0) < 2) {
        ex.blockId = undefined;
        ex.blockKind = undefined;
        ex.blockPosition = undefined;
      }
    }
    return {
      dayOfWeek,
      isRestDay: false,
      title: template.title,
      focus: template.focus,
      durationMin,
      scheduledTime,
      exercises,
    };
  };


  const byWeekday = new Map<number, WeeklyPlanDay>();
  trainingWeekdays.forEach((weekday, i) => {
    const template = templates[i % templates.length];
    const built = buildDay(weekday as DayOfWeekIndex, template, i);
    focusGroupsByWeekday.set(weekday as number, template.focusGroups);
    if (built.exercises.length < 2) {
      // Sessão de 0-1 exercício não é programa (a mesma regra que a
      // cobertura do motor aplica): o dia vira descanso e a lacuna fica
      // registrada — o pool daquele ambiente não sustenta o foco
      // prometido, e isso é dito, não disfarçado.
      const coverage = validateDayFocusCoverage(built, template.focusGroups);
      collapsedFocusGaps.push({
        dayTitle: template.title,
        missingGroups: [...coverage.missingGroups],
      });
      byWeekday.set(weekday, makeRestDay(weekday as DayOfWeekIndex));
      return;
    }
    byWeekday.set(weekday, built);
  });
  days = [0, 1, 2, 3, 4, 5, 6].map(
    (dow) => byWeekday.get(dow) ?? makeRestDay(dow as DayOfWeekIndex),
  );
  }


  // Invariante final (DOT-04): ambiente sem equipamento ⇒ plano inteiro só
  // com peso corporal, qualquer que tenha sido a escolha de slot acima
  // (inclui os exercícios fixos dos dias Upper, como a elevação no cabo).
  const guardedDays =
    availability.mode !== 'unrestricted'
      ? days.map((d) => ({ ...d, exercises: enforceEquipmentAvailability(d.exercises, availability, lang) }))
      : days;

  // Registro honesto de tamanho (fundador, 2026-12-18): sem piso de
  // quantidade — se o pool validado rendeu menos que o antigo mínimo de
  // 12 registros, a semana sai menor e a redução fica registrada aqui,
  // nunca disfarçada com preenchimento.
  const weekExerciseTotal = guardedDays.reduce(
    (sum, d) => sum + (d.isRestDay ? 0 : d.exercises.length),
    0,
  );
  // Coerência de foco registrada sobre o plano FINAL (pós-guarda de
  // equipamento): a lacuna que restou é limitação explícita do pool
  // naquele ambiente — nunca uma sessão "completa" falsa.
  const focusGaps: Array<{ dayTitle: string; missingGroups: string[] }> = [...collapsedFocusGaps];
  for (const d of guardedDays) {
    if (d.isRestDay) continue;
    const fg = focusGroupsByWeekday.get(d.dayOfWeek as number);
    if (!fg) continue;
    const coverage = validateDayFocusCoverage(d, fg);
    if (!coverage.complete) {
      focusGaps.push({ dayTitle: d.title, missingGroups: [...coverage.missingGroups] });
    }
  }
  const focusCoverage = { complete: focusGaps.length === 0, gaps: focusGaps };

  return {
    updatedAt: new Date().toISOString(),
    prescribedBy: 'guto_initial',
    sourceLabel: labels.source,
    generation: { ...generation, weekExerciseTotal, poolLimited: weekExerciseTotal < 12, focusCoverage },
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

