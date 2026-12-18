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
 *    OUTRO exercício.
 *    AUDITORIA DE IDENTIDADE (fundador, 2026-12-18): cada par de
 *    KB_TO_CATALOG_ID foi verificado como SENDO o mesmo exercício (nome
 *    PT/EN, padrão, equipamento e demonstração do catálogo — frames dos
 *    vídeos conferidos nos casos ambíguos e corroboração da biblioteca
 *    OpenGym vendorizada). 8 pares foram REJEITADOS por não serem o mesmo
 *    exercício — ver REJECTED_KB_TO_CATALOG_PAIRS abaixo; correspondência
 *    emprestada é proibida mesmo que o pool encolha. Resultado medido
 *    após a auditoria: 11 pares válidos, 11 no pool, 11 programáveis.
 *    Os demais exercícios do catálogo oficial não têm correspondência de
 *    instrução validada na KB e ficam fora do pool do motor.
 * 3. Mídia física válida é obrigatória (regra P2 do produto):
 *    isOfficialExercisePrescribable precisa ser verdade no ambiente.
 * 4. Segurança é PRÉ-FILTRO absoluto: limitação declarada (flags de
 *    extractLimitationFlags) exclui do pool qualquer exercício cujo registro
 *    da KB marque estresse na articulação (jointStress), friendly=false para
 *    ombro/joelho, ou cujo avoidIfTags do catálogo cruze com a limitação.
 *    O motor nunca vê exercício proibido — não é penalidade, é ausência.
 * 5. Equipamento tem FONTE ÚNICA: o equipamento que o motor enxerga (e
 *    que a guarda de disponibilidade confere) é o do exercício do
 *    CATÁLOGO pareado — o mesmo da demonstração que a Missão mostra —
 *    traduzido pelo mapa fechado catalogEquipmentToGutoType. Nunca o
 *    equipamento de outro registro (a KB divergia do catálogo justamente
 *    nos pares rejeitados: 'stiff-halteres' dizia halteres para uma
 *    flexão de pernas em máquina; 'elevacao-pelvica' dizia peso corporal
 *    para um hip thrust com barra — foi assim que um usuário só com
 *    halteres recebeu posterior máquina). Equipamento de catálogo fora
 *    do mapa fechado exclui o par ('unmapped_catalog_equipment'): falhar
 *    fechado, nunca chutar.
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
  'flexao-inclinada-controle': 'flexao',
  'supino-maquina-convergente': 'supino_reto_maquina',
  'supino-halteres-neutro': 'supino_reto_fechado_halter',
  'remada-unilateral-halter': 'serrote',
  'desenvolvimento-halteres': 'desenvolvimento_sentado',
  'agachamento-peso-corporal': 'agachamento_livre',
  'leg-press-45': 'legpress_45',
  'agachamento-goblet': 'agachamento_halter_frente',
  'mesa-flexora': 'posterior_deitado_maquina',
  'prancha-isometrica': 'prancha_isometrica',
};

/**
 * Pares REJEITADOS na auditoria de identidade de 2026-12-18 (ordem do
 * fundador): NÃO são o mesmo exercício — ficam registrados aqui para
 * que a correspondência falsa não volte silenciosamente. Evidência:
 * - stiff-halteres -> posterior_maquina: terra romeno com halteres
 *   (dobradiça de quadril) x flexão de pernas em máquina (flexão de
 *   joelho). OpenGym 0432 'dumbbell stiff leg deadlift' confirma a
 *   identidade do stiff; o catálogo não tem stiff/RDL com demonstração.
 * - pallof-press-cabo -> perdigueiro: anti-rotação no cabo x
 *   estabilidade em quatro apoios com peso corporal (OpenGym 1241
 *   'bird dog' é registro próprio, outro exercício); o catálogo não
 *   tem Pallof.
 * - elevacao-pelvica -> elevacao_quadril_barra_solo: ponte glútea com
 *   peso corporal x hip thrust com barra (OpenGym 2471 'glute bridge
 *   two legs on floor' x 1409 'barbell glute bridge'); o catálogo não
 *   tem ponte corporal.
 * - elevacao-lateral-cabo -> elevacao_lateral_halter_sentado: cabo em
 *   pé x halter sentado (OpenGym 0178 'cable lateral raise' confirma o
 *   exercício no cabo); o catálogo só tem elevação lateral com halter.
 * - remada-curvada-barra -> remada_cavalinho: barra livre pronada x
 *   barra ancorada/T-bar — o frame do vídeo do catálogo mostra a barra
 *   ancorada no solo (landmine); o nome EN do catálogo ('Bent-over
 *   row') não corresponde à própria demonstração. OpenGym 0027
 *   'barbell bent over row' confirma a identidade da curvada livre; o
 *   catálogo não a tem.
 * - remada-maquina-peito-apoiado -> remada_neutra_maquina: o cue da KB
 *   exige peito colado no apoio (é o que poupa a lombar); o frame do
 *   vídeo mostra remada sentada em máquina SEM apoio de peito.
 * - puxada-frontal-neutra -> puxada_frente: o cue da KB exige pegada
 *   neutra na largura dos ombros (é o que a torna amigável ao ombro);
 *   o frame do vídeo mostra barra larga pronada.
 * - supino-inclinado-halteres -> supino_inclinado_halter: o kbId nem
 *   tem registro próprio na KB ('no_exact_kb_record') — sem instrução
 *   validada, sem par.
 */
export const REJECTED_KB_TO_CATALOG_PAIRS: ReadonlyArray<{
  kbId: string;
  catalogId: string;
  reason: 'identity_mismatch' | 'no_exact_kb_record';
}> = [
  { kbId: 'stiff-halteres', catalogId: 'posterior_maquina', reason: 'identity_mismatch' },
  { kbId: 'pallof-press-cabo', catalogId: 'perdigueiro', reason: 'identity_mismatch' },
  { kbId: 'elevacao-pelvica', catalogId: 'elevacao_quadril_barra_solo', reason: 'identity_mismatch' },
  { kbId: 'elevacao-lateral-cabo', catalogId: 'elevacao_lateral_halter_sentado', reason: 'identity_mismatch' },
  { kbId: 'remada-curvada-barra', catalogId: 'remada_cavalinho', reason: 'identity_mismatch' },
  { kbId: 'remada-maquina-peito-apoiado', catalogId: 'remada_neutra_maquina', reason: 'identity_mismatch' },
  { kbId: 'puxada-frontal-neutra', catalogId: 'puxada_frente', reason: 'identity_mismatch' },
  { kbId: 'supino-inclinado-halteres', catalogId: 'supino_inclinado_halter', reason: 'no_exact_kb_record' },
];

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

const GUTO_EQUIPMENT_BY_CATALOG: Record<string, EquipmentType> = {
  barra: 'barra',
  halter: 'halteres',
  maquina: 'maquina',
  polia: 'cabo',
  bodyweight: 'peso_corporal',
  banco: 'banco',
};

/**
 * Equipamento do exercício do CATÁLOGO traduzido ao vocabulário do GUTO
 * (EquipmentType). Mapa fechado: string de catálogo desconhecida
 * devolve null e o par é excluído — nunca se chuta o equipamento da
 * demonstração.
 */
export function catalogEquipmentToGutoType(catalog: CatalogExercise): EquipmentType | null {
  if (!catalog.equipment) return null;
  return GUTO_EQUIPMENT_BY_CATALOG[normalizeText(catalog.equipment)] ?? null;
}

export interface ValidatedKbPair {
  kbId: string;
  catalogId: string;
  kb: ExerciseKnowledgeRecord;
  catalog: CatalogExercise;
  /** Equipamento ÚNICO do par: o do catálogo (o da demonstração). */
  gutoEquipment: EquipmentType;
}

/**
 * Par KB <-> catálogo VALIDADO para prescrição: correspondência de
 * identidade auditada (KB_TO_CATALOG_ID), registro KB próprio com cue,
 * mídia física válida no ambiente e equipamento de catálogo
 * traduzível. Qualquer falha -> null: o exercício não é prescritível
 * em NENHUM caminho de geração (motor ou camada de organização).
 */
export function getValidatedKbPair(
  kbId: string,
  prescribableOptions?: PrescribableOptions,
): ValidatedKbPair | null {
  const catalogId = KB_TO_CATALOG_ID[kbId];
  if (!catalogId) return null;
  const kb = DEMONSTRATIVE_TRAINING_KB.find((r) => r.id === kbId);
  if (!kb || !kb.cue || kb.cue.trim().length === 0) return null;
  const catalog = getCatalogById(catalogId);
  if (!catalog) return null;
  if (!isOfficialExercisePrescribable(catalog, prescribableOptions)) return null;
  const gutoEquipment = catalogEquipmentToGutoType(catalog);
  if (!gutoEquipment) return null;
  return { kbId, catalogId, kb, catalog, gutoEquipment };
}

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
  | 'identity_mismatch'
  | 'unmapped_catalog_equipment'
  | 'limitation_excluded';

export interface AdapterPoolEntry {
  kbId: string;
  catalogId: string;
  kb: ExerciseKnowledgeRecord;
  catalog: CatalogExercise;
  /** Equipamento do par: o do catálogo pareado (fonte única). */
  gutoEquipment: EquipmentType;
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
  // Os pares rejeitados na auditoria de identidade entram no relatório
  // de exclusões: a correspondência falsa fica visível, não some.
  const excluded: AdapterPoolReport['excluded'] = [
    ...REJECTED_KB_TO_CATALOG_PAIRS.map((p) => ({ ...p })),
  ];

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
    // Fonte única de equipamento: o do CATÁLOGO pareado (o da
    // demonstração). Fora do mapa fechado -> par excluído (falha
    // fechada), nunca o equipamento de outro registro.
    const gutoEquipment = catalogEquipmentToGutoType(catalog);
    if (!gutoEquipment) {
      excluded.push({ kbId, catalogId, reason: 'unmapped_catalog_equipment' });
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
      equipment: ENGINE_EQUIPMENT_BY_GUTO[gutoEquipment],
      force: engineForceFor(kb),
      mechanic: engineMechanicFor(kb),
      category: 'strength',
      // Sem dado de nível validado em nenhuma fonte (0/89 no catálogo, KB sem
      // nível): default uniforme e documentado — não é nível inventado por
      // exercício; torna inerte o teto de dificuldade do motor.
      difficulty: 'beginner',
      instructions: [kb.cue],
    };
    entries.push({ kbId, catalogId, kb, catalog, gutoEquipment, exercise, enginePattern: patternOf(exercise) });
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

/** Resolve uma escolha do motor (catalogId) de volta ao par validado. */
export function resolveEnginePick(
  catalogId: string,
): {
  kbId: string;
  catalogId: string;
  kb: ExerciseKnowledgeRecord;
  catalog: CatalogExercise;
  gutoEquipment: EquipmentType;
} | null {
  const kbId = CATALOG_ID_TO_KB_ID[catalogId];
  if (!kbId) return null;
  const pair = getValidatedKbPair(kbId);
  if (!pair) return null;
  return {
    kbId: pair.kbId,
    catalogId: pair.catalogId,
    kb: pair.kb,
    catalog: pair.catalog,
    gutoEquipment: pair.gutoEquipment,
  };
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
 * Cobertura da semana do motor (camada GUTO, não do motor): a semana do
 * motor é adotada quando ele devolve sessão para TODOS os dias pedidos
 * e nenhuma sessão tem menos de 2 exercícios — uma "sessão" de 1
 * exercício não é um programa (ex.: dia de puxar só com a remada
 * unilateral, porque o pool validado não tem puxada vertical).
 *
 * NÃO há mais piso numérico de registros (o antigo mínimo de 12, de
 * DOT-04): ordem do fundador de 2026-12-18 — é proibido preencher o
 * treino com exercícios repetidos ou sem demonstração oficial para
 * atingir quantidade; qualidade e segurança prevalecem sobre
 * quantidade. Se o pool válido rende menos, o programa sai menor e a
 * redução fica registrada em plan.generation (poolLimited +
 * weekExerciseTotal, em guto-plans).
 */
export function evaluateEngineWeekCoverage(
  sessions: ReadonlyArray<EngineSession>,
  daysPerWeek: number,
): { ok: boolean; totalExercises: number; minSessionExercises: number } {
  const totalExercises = sessions.reduce((sum, s) => sum + s.exercises.length, 0);
  const minSessionExercises =
    sessions.length > 0 ? Math.min(...sessions.map((s) => s.exercises.length)) : 0;
  return {
    ok: sessions.length === daysPerWeek && minSessionExercises >= 2,
    totalExercises,
    minSessionExercises,
  };
}
