/**
 * Adaptador GUTO -> Routine Engine (vendor/routine-engine — MIT, revisão
 * 57351436f472e1cbe73b8cf8af17bb3e9a5e17f1, código original sem modificações;
 * ver vendor/routine-engine/PROVENANCE.md).
 *
 * RESPONSABILIDADE DESTA CAMADA: (a) construir o POOL PRESCRITÍVEL
 * UNIFICADO e o PRÉ-FILTRO DE SEGURANÇA que TODOS os caminhos de geração
 * usam (o programador Workout Splits e a camada de organização); (b)
 * classificar o catálogo na taxonomia de padrões (patternOf do motor)
 * que a camada de organização consome ao preencher slots; (c) traduzir o
 * catálogo para o formato de entrada do motor vendorizado.
 *
 * MUDANÇA DE PAPEL (rodada final, 2026-12-18): o Routine Engine SAIU do
 * caminho de decisão da geração inicial — quem programa é o Workout
 * Splits (lib/guto-workout-splits-adapter.ts) e buildWeek não é mais
 * chamado por guto-plans. O motor segue vendorizado e preservado, com a
 * suíte dele exercitada pelos testes RE-ENGINE e RE-ADAPTER; a
 * taxonomia do adaptador é utilitário de CLASSIFICAÇÃO, não decisão.
 * Esta camada NÃO prescreve carga e NÃO recebe feedback — evolução
 * semanal é do closeWeeklyCycle.
 *
 * POOL A PARTIR DO CATÁLOGO ENRIQUECIDO (fundador, 2026-12-18): a exigência
 * de registro na KB demonstrativa foi ABOLIDA pelo fundador — a biblioteca
 * profissional é o catálogo oficial UNIFICADO de 126 registros (os 89
 * originais enriquecidos com a biblioteca OpenGym — identidade auditada
 * exercício a exercício, ver guto-catalog-correspondences.ts — mais os
 * registros das fontes da unificação de 2026-12-18: Workout Free Videos,
 * Wger e os dados do MoveYourBody). Um exercício
 * do catálogo entra no pool prescritível quando tem, NO PRÓPRIO REGISTRO:
 * 1. Mídia física válida (isOfficialExercisePrescribable);
 * 2. Instruções exibíveis validadas nos três idiomas
 *    (instructionsByLanguage com o mesmo nº de passos por idioma — o
 *    texto-fonte EN é a versão en-US; PT/IT vêm da i18n da própria fonte
 *    ou de tradução técnica validada, ver instructionsProvenance) OU o cue
 *    da KB num par KB<->catálogo validado (os 11 pares auditados);
 * 3. Equipamento traduzível pelo mapa fechado a partir do CATÁLOGO (fonte
 *    única — o equipamento da demonstração, nunca o de outro registro);
 * 4. Segurança como PRÉ-FILTRO absoluto: limitação declarada exclui o
 *    exercício ANTES do motor (avoidIfTags do catálogo cruzando com a
 *    limitação; nos pares KB válidos, também o jointStress/friendly da KB).
 * Para o MOTOR enxergar o exercício é preciso ainda classificá-lo no
 * vocabulário dele (target/force/mechanic/categoria — derivações abaixo).
 * Exercício prescritível que o motor não classifica (patternOf null ou
 * alvo fora do vocabulário dele) NÃO some: continua acessível pela camada
 * de organização do GUTO (guto-plans), sobre o mesmo catálogo.
 *
 * O QUE A FONTE OPENGYM NÃO TEM (declarado, não inventado): a biblioteca
 * importada NÃO possui campo de nível em nenhum registro, nem force/
 * mechanic, nem contraindicações. Portanto:
 * - `level` do catálogo: a fonte OpenGym não tem; desde a unificação de
 *   2026-12-18 o campo existe SOMENTE onde outra fonte o declara
 *   (MoveYourBody ou Workout Free Videos), com a proveniência no próprio
 *   registro — a alavanca de complexidade do closeWeeklyCycle lê o level
 *   do catálogo quando presente;
 * - contraindicações: os avoidIfTags que o catálogo já tinha E, desde a
 *   unificação, as contraindicações do MoveYourBody em 9 registros
 *   (campo contraindications com proveniência) — o pré-filtro honra os
 *   dois (ver isCatalogLimitationExcluded);
 * - force/mechanic são DERIVAÇÕES documentadas do movementPattern do
 *   próprio catálogo do GUTO (mapas fechados abaixo), não dados da fonte.
 *
 * DERIVAÇÕES (classificação, nunca dado inventado por exercício):
 * - target: do targetMuscle transferido da fonte (vocabulário EN dela),
 *   traduzido por mapa fechado ao vocabulário do motor. Alvo sem mapa
 *   (forearms, adductors, abductors, hip flexors, shins, serratus,
 *   levator scapulae) -> fora do pool do motor (a organização ainda usa).
 *   O nome passado ao motor é o nome EN-US do catálogo, porque as regras
 *   de nome do patternOf são escritas para um catálogo em inglês.
 * - force: do movementPattern do catálogo (mapa fechado; 'glutes' fica sem
 *   mapa de propósito — fail-closed, o padrão é ambíguo demais).
 * - mechanic: padrões multiarticulares do mapa -> 'compound'; demais ->
 *   'isolation' (slots primários do motor exigem compound; acessórios não).
 * - category: da sourceCategory da fonte ('cardio'->'cardio';
 *   stretching/mobility/yoga->'flexibility'; resto->'strength').
 * - popularityRank: inexistente nos dados do GUTO — omitido (motor usa 0).
 *
 * MAPAS DA FACHADA:
 * - objetivo: hipertrofia/recomposicao -> hypertrophy; performance ->
 *   strength; definicao -> endurance.
 * - nível: parado/voltando -> beginner; treinando -> intermediate;
 *   avancado -> advanced.
 * - equipamentos: derivados de EquipmentAvailability traduzidos ao
 *   vocabulário do motor; 'unrestricted' -> null.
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
 *   row') não correspondia à própria demonstração e foi corrigido para
 *   'T-bar row' no enriquecimento de 2026-12-18. OpenGym 0027 'barbell
 *   bent over row' confirma a identidade da curvada livre; o catálogo
 *   não a tem.
 * - remada-maquina-peito-apoiado -> remada_neutra_maquina: o cue da KB
 *   exige peito colado no apoio (é o que poupa a lombar); o frame do
 *   vídeo mostra remada sentada em máquina SEM apoio de peito.
 * - puxada-frontal-neutra -> puxada_frente: o cue da KB exige pegada
 *   neutra na largura dos ombros (é o que a torna amigável ao ombro);
 *   o frame do vídeo mostra barra larga pronada.
 * - supino-inclinado-halteres -> supino_inclinado_halter: o kbId nem
 *   tem registro próprio na KB ('no_exact_kb_record') — sem instrução
 *   validada, sem par. (O exercício do catálogo, em si, ganhou
 *   correspondência OpenGym própria no enriquecimento e entra no pool
 *   como ele mesmo — sem o kbId.)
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
  // Extensões do enriquecimento (2026-12-18), decididas sobre o
  // vocabulário real do catálogo de 89:
  smith: 'maquina', // smith é uma máquina guiada
  gravitron: 'maquina', // máquina de assistência
  bike: 'maquina', // ergômetros são máquinas do ambiente academia
  eliptico: 'maquina',
  escada: 'maquina', // escada_academia = stepmill (máquina); panturrilha_escada não está no pool
  esteira: 'maquina', // caminhada na esteira inclinada — ergômetro, mesma classe da bike/escada
  caixote: 'peso_corporal', // caixote/banco baixo é móvel do ambiente — mesma filosofia DOT-04 (cadeira/chão)
  anilha: 'barra', // anilha é parte do kit da barra
  'banco-romano': 'banco',
  // Fontes 2026-12-18 (Workout Free Videos): estação fixa do ambiente de
  // academia — barra fixa e paralelas NÃO são peso corporal livre: um
  // perfil sem equipamentos nunca as recebe (fail-closed, mesma regra
  // que resolveu o caso do acessório no balde bodyweight do WS).
  barra_fixa: 'maquina',
  paralelas: 'maquina',
};

/**
 * Equipamento do exercício do CATÁLOGO traduzido ao vocabulário do GUTO
 * (EquipmentType). Mapa fechado: string de catálogo desconhecida
 * devolve null e o exercício é excluído — nunca se chuta o equipamento
 * da demonstração.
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
 * Par KB <-> catálogo VALIDADO: correspondência de identidade auditada
 * (KB_TO_CATALOG_ID), registro KB próprio com cue, mídia física válida
 * no ambiente e equipamento de catálogo traduzível. Qualquer falha ->
 * null. Continua sendo a fonte do cue onde o par é válido; NÃO é mais
 * requisito para um exercício do catálogo ser prescritível (ver
 * isCatalogExercisePrescribable).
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

/**
 * Vocabulário de condições das fontes de contraindicações (ex.:
 * MoveYourBody) traduzido às flags de limitação do GUTO — mapa fechado
 * de fronteira, aplicado SOMENTE quando o registro do catálogo trouxer
 * `contraindications` de uma fonte real. A contraindicação importada é
 * classificação da fonte, nunca diagnóstico do GUTO.
 */
const CONTRAINDICATION_FLAG_TERMS: Record<LimitationFlag, ReadonlyArray<string>> = {
  ombro: ['shoulder', 'ombro', 'spalla'],
  lombar: ['lower back', 'lower_back', 'lumbar', 'lombar', 'lombare', 'spine', 'coluna'],
  joelho: ['knee', 'joelho', 'ginocchio'],
  punho: ['wrist', 'punho', 'polso'],
  // Extensão MoveYourBody (2026-12-18): tokens verbatim do vocabulário de
  // `contraindications` da fonte que NÃO continham os termos acima —
  // 'rotator_cuff_*'/'shoulder_impingement' (ombro), 'herniated_disc',
  // 'sciatica', 'spinal_*', 'back_injury', 'back_pain', 'scoliosis',
  // 'spondyl*' (lombar/coluna), 'carpal_tunnel' (punho). Mapa fechado:
  // token de condição fora destas listas não ativa flag nenhuma.
  // (Aplicado por concatenação abaixo para preservar as listas-base.)
};

const CONTRAINDICATION_FLAG_TERMS_FULL: Record<LimitationFlag, ReadonlyArray<string>> = {
  ombro: [...CONTRAINDICATION_FLAG_TERMS.ombro, 'rotator', 'impingement'],
  lombar: [
    ...CONTRAINDICATION_FLAG_TERMS.lombar,
    'herniated',
    'sciatica',
    'spinal',
    'back_injury',
    'back_pain',
    'disc',
    'scoliosis',
    'spondyl',
  ],
  joelho: [...CONTRAINDICATION_FLAG_TERMS.joelho, 'meniscus'],
  punho: [...CONTRAINDICATION_FLAG_TERMS.punho, 'carpal'],
};

/** Cruzamento limitação x avoidIfTags DO CATÁLOGO (fonte única de risco). */
export function isCatalogLimitationExcluded(
  catalog: CatalogExercise,
  limitationFlags: ReadonlyArray<LimitationFlag>,
): boolean {
  for (const flag of limitationFlags) {
    const tags = LIMITATION_AVOID_TAGS[flag] ?? [];
    if (catalog.avoidIfTags?.some((t) => tags.includes(t))) return true;
    const terms = CONTRAINDICATION_FLAG_TERMS_FULL[flag] ?? [];
    if (
      catalog.contraindications?.some((c) => {
        const n = c.toLowerCase();
        return terms.some((t) => n.includes(t));
      })
    ) {
      return true;
    }
  }
  return false;
}

function isLimitationExcluded(
  kb: ExerciseKnowledgeRecord | undefined,
  catalog: CatalogExercise,
  limitationFlags: ReadonlyArray<LimitationFlag>,
): boolean {
  if (isCatalogLimitationExcluded(catalog, limitationFlags)) return true;
  if (!kb) return false;
  for (const flag of limitationFlags) {
    if (kb.jointStress.includes(flag)) return true;
    if (flag === 'ombro' && !kb.shoulderFriendly) return true;
    if (flag === 'joelho' && !kb.kneeFriendly) return true;
  }
  return false;
}

/**
 * Instruções exibíveis validadas nos três idiomas: presentes, não vazias
 * e com o MESMO número de passos em PT/IT/EN (a fidelidade ao original da
 * fonte é invariante do enriquecimento — sem isso, nada de instrução em
 * inglês vazando para usuário brasileiro/italiano).
 */
export function hasValidatedLocalizedInstructions(catalog: CatalogExercise): boolean {
  const ins = catalog.instructionsByLanguage;
  if (!ins) return false;
  const pt = ins['pt-BR'];
  const it = ins['it-IT'];
  const en = ins['en-US'];
  if (!pt?.length || !it?.length || !en?.length) return false;
  return pt.length === en.length && it.length === en.length;
}

type PrescribableOptions = Parameters<typeof isOfficialExercisePrescribable>[1];

/**
 * Um exercício do catálogo é PRESCRITÍVEL (por qualquer camada — motor ou
 * organização) quando: mídia física válida + instruções validadas
 * (localizadas do enriquecimento OU cue de par KB válido) + equipamento
 * traduzível pela fonte única. É a fronteira única de prescrição do
 * produto depois do enriquecimento.
 */
export function isCatalogExercisePrescribable(
  catalog: CatalogExercise,
  prescribableOptions?: PrescribableOptions,
): boolean {
  if (!isOfficialExercisePrescribable(catalog, prescribableOptions)) return false;
  if (!catalogEquipmentToGutoType(catalog)) return false;
  if (hasValidatedLocalizedInstructions(catalog)) return true;
  const kbId = CATALOG_ID_TO_KB_ID[catalog.id];
  if (!kbId) return false;
  const kb = DEMONSTRATIVE_TRAINING_KB.find((r) => r.id === kbId);
  return Boolean(kb?.cue && kb.cue.trim().length > 0);
}

/** Todos os exercícios prescritíveis do catálogo (sem filtro de limitação). */
export function listPrescribableCatalogExercises(
  prescribableOptions?: PrescribableOptions,
): CatalogExercise[] {
  return ValidatedExerciseCatalog.filter((c) => isCatalogExercisePrescribable(c, prescribableOptions));
}

// ---------------------------------------------------------------------------
// Derivações catálogo -> vocabulário do motor (mapas fechados, documentados
// no cabeçalho). A fonte OpenGym não tem force/mechanic/level: target vem
// do targetMuscle transferido; force/mechanic derivam do movementPattern
// do próprio catálogo do GUTO.
// ---------------------------------------------------------------------------

const ENGINE_TARGET_BY_SOURCE_TARGET: Record<string, string> = {
  pectorals: 'Pectorals',
  'front delts': 'Delts',
  'side delts': 'Delts',
  'rear delts': 'Delts',
  lats: 'Lats',
  'upper back': 'Upper Back',
  traps: 'Traps',
  quads: 'Quads',
  hamstrings: 'Hamstrings',
  glutes: 'Glutes',
  abs: 'Abs',
  obliques: 'Abs',
  spine: 'Spine',
  calves: 'Calves',
  biceps: 'Biceps',
  triceps: 'Triceps',
  'cardiovascular system': 'Cardiovascular System',
};

function engineTargetForCatalog(catalog: CatalogExercise): string | null {
  if (!catalog.targetMuscle) return null;
  return ENGINE_TARGET_BY_SOURCE_TARGET[normalizeText(catalog.targetMuscle)] ?? null;
}

function engineForceForCatalog(catalog: CatalogExercise): string | null {
  const pattern = normalizeText(catalog.movementPattern ?? '');
  switch (pattern) {
    case 'empurrar':
    case 'agachamento':
    case 'unilateral':
    case 'elevacao':
    case 'adducao':
    case 'aducao':
    case 'abducao':
    case 'extensao-plantar':
      return 'push';
    case 'puxar':
    case 'extensao-quadril':
      return 'pull';
    case 'isometrico':
    case 'estabilizacao':
    case 'cardio':
    case 'flexao-lateral':
    case 'rotacao':
    case 'alternado':
      return 'static';
    case 'flexao':
      if (catalog.muscleGroup === 'bracos' || catalog.muscleGroup === 'pernas') return 'pull';
      if (catalog.muscleGroup === 'abdomen') return 'static';
      return null;
    case 'extensao':
      if (catalog.muscleGroup === 'bracos' || catalog.muscleGroup === 'pernas') return 'push';
      return null;
    default:
      // 'glutes' e padrões desconhecidos: sem mapa — fail-closed.
      return null;
  }
}

const COMPOUND_CATALOG_PATTERNS: ReadonlySet<string> = new Set([
  'empurrar',
  'puxar',
  'agachamento',
  'unilateral',
  'extensao-quadril',
]);

function engineMechanicForCatalog(catalog: CatalogExercise): string {
  return COMPOUND_CATALOG_PATTERNS.has(normalizeText(catalog.movementPattern ?? ''))
    ? 'compound'
    : 'isolation';
}

function engineCategoryForCatalog(catalog: CatalogExercise): string {
  switch (normalizeText(catalog.sourceCategory ?? '')) {
    case 'cardio':
      return 'cardio';
    case 'stretching':
    case 'mobility':
    case 'yoga':
      return 'flexibility';
    default:
      return 'strength';
  }
}

/**
 * Pré-filtro de segurança de UM exercício do catálogo contra as
 * limitações declaradas: avoidIfTags do próprio catálogo e, quando o
 * exercício tem par KB validado, também o jointStress/friendly da KB
 * (o par é o mesmo exercício — auditoria de identidade). Usado pelo pool
 * do motor E pela camada de organização: mesma regra, mesma fonte.
 */
export function isExerciseLimitationExcluded(
  catalog: CatalogExercise,
  limitationFlags: ReadonlyArray<LimitationFlag>,
): boolean {
  const kbId = CATALOG_ID_TO_KB_ID[catalog.id];
  const kb = kbId ? DEMONSTRATIVE_TRAINING_KB.find((r) => r.id === kbId) : undefined;
  return isLimitationExcluded(kb, catalog, limitationFlags);
}

export type AdapterExclusionReason =
  | 'no_opengym_match'
  | 'no_validated_instructions'
  | 'no_valid_media'
  | 'unmapped_catalog_equipment'
  | 'unclassifiable_for_engine'
  | 'limitation_excluded';

export interface AdapterPoolEntry {
  catalogId: string;
  /** Presente só quando existe par KB<->catálogo validado para o exercício. */
  kbId?: string;
  kb?: ExerciseKnowledgeRecord;
  catalog: CatalogExercise;
  /** Equipamento do exercício: o do catálogo (fonte única). */
  gutoEquipment: EquipmentType;
  exercise: EngineExercise;
  /** Padrão que o PRÓPRIO patternOf do motor atribui (null = motor nunca prescreve). */
  enginePattern: EnginePattern | null;
}

export interface AdapterPoolReport {
  catalogTotal: number;
  /** Registros do catálogo com correspondência OpenGym auditada (importedExerciseId). */
  openGymMatched: number;
  /** Exercícios no pool do motor (prescritíveis e classificáveis por ele). */
  inPool: number;
  /** Exercícios do pool que o patternOf do motor classifica (prescritíveis por ele). */
  programmable: number;
  /** catalogIds no pool que o motor classifica como null (só a organização prescreve). */
  unprogrammableCatalogIds: string[];
  excluded: Array<{ catalogId: string; reason: AdapterExclusionReason }>;
  /** Pares KB rejeitados na auditoria de identidade — registro permanente. */
  rejectedKbPairs: typeof REJECTED_KB_TO_CATALOG_PAIRS;
}

export function buildRoutineEngineCatalogue(params?: {
  limitationFlags?: ReadonlyArray<LimitationFlag>;
  prescribableOptions?: PrescribableOptions;
}): { catalogue: EngineExercise[]; entries: AdapterPoolEntry[]; report: AdapterPoolReport } {
  const limitationFlags = params?.limitationFlags ?? [];
  const entries: AdapterPoolEntry[] = [];
  const excluded: AdapterPoolReport['excluded'] = [];

  for (const catalog of ValidatedExerciseCatalog) {
    const kbId = CATALOG_ID_TO_KB_ID[catalog.id];
    const kb = kbId ? DEMONSTRATIVE_TRAINING_KB.find((r) => r.id === kbId) : undefined;
    const hasKbCue = Boolean(kb?.cue && kb.cue.trim().length > 0);
    if (!catalog.importedExerciseId && !hasKbCue) {
      excluded.push({ catalogId: catalog.id, reason: 'no_opengym_match' });
      continue;
    }
    if (!hasValidatedLocalizedInstructions(catalog) && !hasKbCue) {
      excluded.push({ catalogId: catalog.id, reason: 'no_validated_instructions' });
      continue;
    }
    if (!isOfficialExercisePrescribable(catalog, params?.prescribableOptions)) {
      excluded.push({ catalogId: catalog.id, reason: 'no_valid_media' });
      continue;
    }
    const gutoEquipment = catalogEquipmentToGutoType(catalog);
    if (!gutoEquipment) {
      excluded.push({ catalogId: catalog.id, reason: 'unmapped_catalog_equipment' });
      continue;
    }
    if (isExerciseLimitationExcluded(catalog, limitationFlags)) {
      excluded.push({ catalogId: catalog.id, reason: 'limitation_excluded' });
      continue;
    }
    const target = engineTargetForCatalog(catalog);
    const force = engineForceForCatalog(catalog);
    if (!target || !force) {
      excluded.push({ catalogId: catalog.id, reason: 'unclassifiable_for_engine' });
      continue;
    }
    const exercise: EngineExercise = {
      id: catalog.id,
      name: catalog.namesByLanguage['en-US'],
      target,
      equipment: ENGINE_EQUIPMENT_BY_GUTO[gutoEquipment],
      force,
      mechanic: engineMechanicForCatalog(catalog),
      category: engineCategoryForCatalog(catalog),
      // Nível: o do catálogo quando existir validado; a fonte OpenGym não
      // tem nível (0/89 enriquecidos) — default uniforme documentado, que
      // torna inerte o teto de dificuldade do motor. Não é nível inventado
      // por exercício.
      difficulty: catalog.level ?? 'beginner',
      instructions: catalog.instructionsByLanguage?.['en-US'] ?? [kb?.cue as string],
    };
    entries.push({
      catalogId: catalog.id,
      kbId,
      kb,
      catalog,
      gutoEquipment,
      exercise,
      enginePattern: patternOf(exercise),
    });
  }

  const report: AdapterPoolReport = {
    catalogTotal: ValidatedExerciseCatalog.length,
    openGymMatched: ValidatedExerciseCatalog.filter((c) => c.importedExerciseId).length,
    inPool: entries.length,
    programmable: entries.filter((e) => e.enginePattern !== null).length,
    unprogrammableCatalogIds: entries
      .filter((e) => e.enginePattern === null)
      .map((e) => e.catalogId),
    excluded,
    rejectedKbPairs: REJECTED_KB_TO_CATALOG_PAIRS,
  };
  return { catalogue: entries.map((e) => e.exercise), entries, report };
}

/** Resolve uma escolha do motor (catalogId) de volta ao registro do catálogo. */
export function resolveEnginePick(
  catalogId: string,
): {
  catalogId: string;
  kbId?: string;
  kb?: ExerciseKnowledgeRecord;
  catalog: CatalogExercise;
  gutoEquipment: EquipmentType;
} | null {
  const { entries } = buildRoutineEngineCatalogue();
  const entry = entries.find((e) => e.catalogId === catalogId);
  if (!entry) return null;
  return {
    catalogId: entry.catalogId,
    kbId: entry.kbId,
    kb: entry.kb,
    catalog: entry.catalog,
    gutoEquipment: entry.gutoEquipment,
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
 * exercício não é um programa.
 *
 * NÃO há piso numérico de registros (o antigo mínimo de 12, de DOT-04):
 * ordem do fundador de 2026-12-18 — é proibido preencher o treino com
 * exercícios repetidos ou sem demonstração oficial para atingir
 * quantidade; qualidade e segurança prevalecem sobre quantidade. Se o
 * pool válido rende menos, o programa sai menor e a redução fica
 * registrada em plan.generation (poolLimited + weekExerciseTotal, em
 * guto-plans).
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
