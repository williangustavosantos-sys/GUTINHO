/**
 * Adaptador GUTO -> Routine Engine (vendor/routine-engine — MIT, revisão
 * 57351436f472e1cbe73b8cf8af17bb3e9a5e17f1, código original sem modificações;
 * ver vendor/routine-engine/PROVENANCE.md).
 *
 * RESPONSABILIDADE DESTA CAMADA: traduzir o catálogo oficial do GUTO para o
 * formato de entrada do motor e mapear os parâmetros da Fachada (objetivo,
 * nível, disponibilidade de equipamentos) para o `Plan` do motor. O motor
 * decide seleção de exercícios e formato da semana (2–6 dias); esta camada
 * NÃO seleciona exercícios, NÃO prescreve carga (o modelo do motor nem tem
 * peso) e NÃO recebe feedback — evolução semanal é do closeWeeklyCycle.
 *
 * REGRAS DO POOL (o que o motor enxerga):
 * 1. Só entram exercícios com correspondência KB <-> catálogo oficial
 *    (KB_TO_CATALOG_ID) — a mesma fronteira do gerador anterior.
 * 2. Instrução validada é obrigatória: o motor, por desenho, nunca prescreve
 *    exercício sem `instructions[]`. A instrução do GUTO é o `cue` do registro
 *    da KB com o MESMO id (correspondência exata). Busca aproximada
 *    (lookupExerciseInKb) NÃO é usada aqui: ela devolveria a instrução de
 *    OUTRO exercício (ex.: 'supino-inclinado-halteres' não tem registro
 *    próprio na KB e casaria por alias com 'supino-reto-barra'). Resultado
 *    medido em 2026-12-18: dos 19 pares mapeados, 18 têm registro exato com
 *    cue; 'supino-inclinado-halteres' fica fora por 'no_exact_kb_record'.
 *    Os outros 70 exercícios do catálogo oficial não têm correspondência de
 *    instrução na KB e ficam fora do pool do motor.
 * 3. Mídia física válida é obrigatória (regra P2 do produto):
 *    isOfficialExercisePrescribable precisa ser verdade no ambiente.
 * 4. Segurança é PRÉ-FILTRO absoluto: limitação declarada (flags de
 *    extractLimitationFlags) exclui do pool qualquer exercício cujo registro
 *    da KB marque estresse na articulação (jointStress), friendly=false para
 *    ombro/joelho, ou cujo avoidIfTags do catálogo cruze com a limitação.
 *    O motor nunca vê exercício proibido — não é penalidade, é ausência.
 *
 * DERIVAÇÕES (classificação, nunca dado inventado por exercício):
 * - target/force: derivados do movementPattern da KB, que é a classificação
 *   profissional existente (o vocabulário de padrões do motor é o mesmo:
 *   push/pull horizontal/vertical, squat, hinge, core). O nome passado ao
 *   motor é o nome EN-US do catálogo oficial, porque as regras de nome do
 *   patternOf do motor são escritas para um catálogo em inglês.
 * - mechanic: a KB e o catálogo não têm esse campo. Derivado do padrão:
 *   padrões multiarticulares -> 'compound'; core_stability -> 'isolation'
 *   (slots de core do motor são sempre acessórios). Imperfeição conhecida e
 *   registrada: 'mesa-flexora' é anatomicamente isolado, mas a própria KB o
 *   classifica como hip_hinge e o gerador anterior o usava no slot de hinge.
 * - difficulty: NENHUM exercício do catálogo tem nível preenchido
 *   (verificado: 0 de 89) e a KB também não tem nível. Não inventamos nível
 *   por exercício: todos entram como 'beginner', o que torna inerte o teto
 *   de dificuldade do motor até o catálogo ganhar esse dado validado.
 *   Limitação registrada, não disfarçada.
 * - popularityRank: inexistente nos dados do GUTO — omitido (motor usa 0).
 * - category: 'strength' para todo o pool (são os exercícios de força da KB;
 *   nenhum é flexibilidade/cardio).
 *
 * MAPAS DA FACHADA:
 * - objetivo: hipertrofia/recomposicao -> hypertrophy; performance ->
 *   strength; definicao -> endurance (faixas de reps do motor acompanham a
 *   direção histórica do GUTO: definição = reps mais altas).
 * - nível: parado/voltando -> beginner; treinando -> intermediate;
 *   avancado -> advanced.
 * - equipamentos: derivados de EquipmentAvailability (modelo único de
 *   disponibilidade, CONTR-04/FIN-1) traduzidos ao vocabulário do motor;
 *   'unrestricted' -> null (sem restrição, mesma semântica da guarda atual).
 */
import {
  patternOf,
  type Exercise as EngineExercise,
  type Goal as EngineGoal,
  type Level as EngineLevel,
  type Pattern as EnginePattern,
  type Plan as EnginePlan,
  type Session as EngineSession,
} from '../vendor/routine-engine/src/index';
import {
  DEMONSTRATIVE_TRAINING_KB,
  normalizeText,
  type ExerciseKnowledgeRecord,
} from './guto-training-kb';
import {
  ValidatedExerciseCatalog,
  getCatalogById,
  isOfficialExercisePrescribable,
  type CatalogExercise,
} from './guto-exercise-catalog';
import type {
  EquipmentType,
  FitnessObjective,
  TrainingStatusLevel,
} from './guto-types';
import type { EquipmentAvailability } from './guto-plans';

export const ROUTINE_ENGINE_REVISION = '57351436f472e1cbe73b8cf8af17bb3e9a5e17f1';
export const ROUTINE_ENGINE_SOURCE = 'https://github.com/sugarshaneaz/routine-engine';

/**
 * Correspondência KB -> catálogo oficial. Vive aqui (e é re-exportada por
 * guto-plans, que a definia) porque o adaptador é o dono da fronteira
 * KB <-> catálogo <-> motor; fonte única, sem duplicar o mapa.
 */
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

export const CATALOG_ID_TO_KB_ID: Record<string, string> = Object.fromEntries(
  Object.entries(KB_TO_CATALOG_ID).map(([kbId, catalogId]) => [catalogId, kbId]),
);

const ENGINE_EQUIPMENT_BY_GUTO: Record<EquipmentType, string> = {
  barra: 'Barbell',
  halteres: 'Dumbbell',
  maquina: 'Machine',
  cabo: 'Cable',
  peso_corporal: 'Body Weight',
  banco: 'Bench',
};

export type LimitationFlag = 'ombro' | 'lombar' | 'punho' | 'joelho';

const LIMITATION_AVOID_TAGS: Record<LimitationFlag, ReadonlyArray<string>> = {
  ombro: ['shoulder', 'shoulder_overhead', 'shoulder_load'],
  lombar: ['lower_back', 'spine_compression', 'lumbar'],
  joelho: ['knee', 'knee_sensitive', 'knee_load'],
  punho: ['wrist'],
};

function engineTargetFor(kb: ExerciseKnowledgeRecord): string {
  switch (kb.movementPattern) {
    case 'horizontal_push':
      return 'Pectorals';
    case 'vertical_push':
      return 'Delts';
    case 'horizontal_pull':
      return 'Upper Back';
    case 'vertical_pull':
      return 'Lats';
    case 'knee_dominant':
      return 'Quads';
    case 'hip_hinge':
      return normalizeText(kb.primaryMuscle).includes('glut') ? 'Glutes' : 'Hamstrings';
    case 'core_stability':
      return 'Abs';
  }
}

function engineForceFor(kb: ExerciseKnowledgeRecord): string {
  switch (kb.movementPattern) {
    case 'horizontal_push':
    case 'vertical_push':
    case 'knee_dominant':
      return 'push';
    case 'horizontal_pull':
    case 'vertical_pull':
    case 'hip_hinge':
      return 'pull';
    case 'core_stability':
      return 'static';
  }
}

function engineMechanicFor(kb: ExerciseKnowledgeRecord): string {
  return kb.movementPattern === 'core_stability' ? 'isolation' : 'compound';
}

function isLimitationExcluded(
  kb: ExerciseKnowledgeRecord,
  catalog: CatalogExercise,
  limitationFlags: ReadonlyArray<LimitationFlag>,
): boolean {
  for (const flag of limitationFlags) {
    if (kb.jointStress.includes(flag)) return true;
    if (flag === 'ombro' && !kb.shoulderFriendly) return true;
    if (flag === 'joelho' && !kb.kneeFriendly) return true;
    const tags = LIMITATION_AVOID_TAGS[flag] ?? [];
    if (catalog.avoidIfTags?.some((t) => tags.includes(t))) return true;
  }
  return false;
}

export type AdapterExclusionReason =
  | 'no_exact_kb_record'
  | 'no_instructions'
  | 'no_catalog_entry'
  | 'no_valid_media'
  | 'limitation_excluded';

export interface AdapterPoolEntry {
  kbId: string;
  catalogId: string;
  kb: ExerciseKnowledgeRecord;
  catalog: CatalogExercise;
  exercise: EngineExercise;
  /** Padrão que o PRÓPRIO patternOf do motor atribui (null = motor nunca prescreve). */
  enginePattern: EnginePattern | null;
}

export interface AdapterPoolReport {
  catalogTotal: number;
  mappedPairs: number;
  inPool: number;
  /** Exercícios do pool que o patternOf do motor classifica (prescritíveis por ele). */
  programmable: number;
  /** kbIds no pool que o motor classifica como null (ex.: elevação lateral — raise não é press). */
  unprogrammableKbIds: string[];
  excluded: Array<{ kbId: string; catalogId: string; reason: AdapterExclusionReason }>;
}

type PrescribableOptions = Parameters<typeof isOfficialExercisePrescribable>[1];

export function buildRoutineEngineCatalogue(params?: {
  limitationFlags?: ReadonlyArray<LimitationFlag>;
  prescribableOptions?: PrescribableOptions;
}): { catalogue: EngineExercise[]; entries: AdapterPoolEntry[]; report: AdapterPoolReport } {
  const limitationFlags = params?.limitationFlags ?? [];
  const entries: AdapterPoolEntry[] = [];
  const excluded: AdapterPoolReport['excluded'] = [];

  for (const [kbId, catalogId] of Object.entries(KB_TO_CATALOG_ID)) {
    // Correspondência EXATA de id — nunca a busca aproximada (ver cabeçalho).
    const kb = DEMONSTRATIVE_TRAINING_KB.find((r) => r.id === kbId);
    if (!kb) {
      excluded.push({ kbId, catalogId, reason: 'no_exact_kb_record' });
      continue;
    }
    if (!kb.cue || kb.cue.trim().length === 0) {
      excluded.push({ kbId, catalogId, reason: 'no_instructions' });
      continue;
    }
    const catalog = getCatalogById(catalogId);
    if (!catalog) {
      excluded.push({ kbId, catalogId, reason: 'no_catalog_entry' });
      continue;
    }
    if (!isOfficialExercisePrescribable(catalog, params?.prescribableOptions)) {
      excluded.push({ kbId, catalogId, reason: 'no_valid_media' });
      continue;
    }
    if (isLimitationExcluded(kb, catalog, limitationFlags)) {
      excluded.push({ kbId, catalogId, reason: 'limitation_excluded' });
      continue;
    }
    const exercise: EngineExercise = {
      id: catalog.id,
      name: catalog.namesByLanguage['en-US'],
      target: engineTargetFor(kb),
      equipment: ENGINE_EQUIPMENT_BY_GUTO[kb.equipment],
      force: engineForceFor(kb),
      mechanic: engineMechanicFor(kb),
      category: 'strength',
      // Sem dado de nível validado em nenhuma fonte (0/89 no catálogo, KB sem
      // nível): default uniforme e documentado — não é nível inventado por
      // exercício; torna inerte o teto de dificuldade do motor.
      difficulty: 'beginner',
      instructions: [kb.cue],
    };
    entries.push({ kbId, catalogId, kb, catalog, exercise, enginePattern: patternOf(exercise) });
  }

  const report: AdapterPoolReport = {
    catalogTotal: ValidatedExerciseCatalog.length,
    mappedPairs: Object.keys(KB_TO_CATALOG_ID).length,
    inPool: entries.length,
    programmable: entries.filter((e) => e.enginePattern !== null).length,
    unprogrammableKbIds: entries.filter((e) => e.enginePattern === null).map((e) => e.kbId),
    excluded,
  };
  return { catalogue: entries.map((e) => e.exercise), entries, report };
}

/** Resolve uma escolha do motor (catalogId) de volta ao registro KB + catálogo. */
export function resolveEnginePick(
  catalogId: string,
): { kbId: string; catalogId: string; kb: ExerciseKnowledgeRecord; catalog: CatalogExercise } | null {
  const kbId = CATALOG_ID_TO_KB_ID[catalogId];
  if (!kbId) return null;
  const kb = DEMONSTRATIVE_TRAINING_KB.find((r) => r.id === kbId);
  const catalog = getCatalogById(catalogId);
  if (!kb || !catalog) return null;
  return { kbId, catalogId, kb, catalog };
}

export function mapObjectiveToEngineGoal(objective: FitnessObjective): EngineGoal {
  switch (objective) {
    case 'hipertrofia':
    case 'recomposicao':
      return 'hypertrophy';
    case 'performance':
      return 'strength';
    case 'definicao':
      return 'endurance';
  }
}

export function mapFitnessLevelToEngineLevel(level: TrainingStatusLevel): EngineLevel {
  switch (level) {
    case 'parado':
    case 'voltando':
      return 'beginner';
    case 'treinando':
      return 'intermediate';
    case 'avancado':
      return 'advanced';
  }
}

export function mapAvailabilityToEngineEquipment(
  availability: EquipmentAvailability,
): string[] | null {
  if (availability.mode === 'unrestricted') return null;
  if (availability.mode === 'bodyweight_only') return [ENGINE_EQUIPMENT_BY_GUTO.peso_corporal];
  return availability.allowed.map((eq) => ENGINE_EQUIPMENT_BY_GUTO[eq]);
}

export function buildRoutineEnginePlan(params: {
  objective: FitnessObjective;
  fitnessLevel: TrainingStatusLevel;
  daysPerWeek: 2 | 3 | 4 | 5 | 6;
  availability: EquipmentAvailability;
  seed: string;
}): EnginePlan {
  return {
    goal: mapObjectiveToEngineGoal(params.objective),
    daysPerWeek: params.daysPerWeek,
    level: mapFitnessLevelToEngineLevel(params.fitnessLevel),
    allowedEquipment: mapAvailabilityToEngineEquipment(params.availability),
    seed: params.seed,
  };
}

/**
 * Piso de completude do produto para um plano oficial (camada GUTO, não do
 * motor): nenhuma sessão com menos de 2 exercícios e a semana com pelo menos
 * 12 registros de exercício (10 em 2 dias) — o número 12 é o piso já
 * contratualizado na validação DOT-04; uma "sessão" de 1 exercício não é um
 * programa. Quando o pool admitido para o ambiente declarado não sustenta o
 * piso (ex.: só peso corporal — o pool do motor tem 4 exercícios), a semana
 * do motor NÃO é adotada e quem decide é a camada de organização do GUTO,
 * com a decisão registrada nos metadados do plano.
 */
export function evaluateEngineWeekCoverage(
  sessions: ReadonlyArray<EngineSession>,
  daysPerWeek: number,
): { ok: boolean; totalExercises: number; minSessionExercises: number; floor: number } {
  const totalExercises = sessions.reduce((sum, s) => sum + s.exercises.length, 0);
  const minSessionExercises =
    sessions.length > 0 ? Math.min(...sessions.map((s) => s.exercises.length)) : 0;
  const floor = daysPerWeek <= 2 ? 10 : 12;
  return {
    ok: sessions.length === daysPerWeek && minSessionExercises >= 2 && totalExercises >= floor,
    totalExercises,
    minSessionExercises,
    floor,
  };
}
