/**
 * Fronteira GUTO -> Workout Splits (vendor/workout-splits — MIT, revisão
 * d41474a9763593c5a495b58a9a116a0e8c028f52, código original SEM
 * modificações; ver vendor/workout-splits/PROVENANCE.md).
 *
 * Autorização específica do fundador (2026-12-18 13:43): copiar, executar
 * e importar os componentes compatíveis do Workout Splits.
 *
 * DECISÃO DESTA RODADA (fundador, 2026-12-18): o Workout Splits é o
 * PROGRAMADOR da geração inicial de 2–6 dias/semana. O Routine Engine
 * (vendor/routine-engine) SAIU do caminho de decisão — preservado no
 * repositório com a proveniência atualizada; a camada de organização do
 * GUTO (guto-plans) continua decidindo 1 dia e circuito de sessão curta.
 *
 * O QUE ESTA CAMADA FAZ (e o que ela NÃO faz):
 * - Alimenta `WS.EXERCISES` com o CATÁLOGO UNIFICADO do GUTO traduzido ao
 *   esquema da fonte (id, pattern, eq, skill, tier, flags), a partir do
 *   pool prescritível ÚNICO já pré-filtrado por quem chama (mídia física
 *   válida + instruções validadas + limitação/contraindicação ativa +
 *   disponibilidade de equipamentos do ambiente). É ESTE pré-filtro, na
 *   camada de contrato, que resolve a limitação conhecida da fonte: o
 *   balde `bodyweight` do EQUIP dela inclui 'band', e um perfil sem
 *   equipamentos chegou a receber "Band Pallof Press [band]" na auditoria
 *   — aqui o motor só enxerga exercício que o ambiente declarado sustenta,
 *   porque o pool já nasceu filtrado e o perfil passado ao motor é sempre
 *   'gym' (quem restringe é o GUTO, nunca o balde da fonte).
 * - Executa o motor ORIGINAL (`WS.engine.recommend` + `buildPlan`) sobre
 *   divisões filtradas na borda e converte a saída para os tipos do GUTO.
 * - NÃO prescreve carga: os esquemas da fonte viram séries/reps/descanso
 *   NUMÉRICOS; qualquer texto de progressão de carga é descartado na
 *   borda (as divisões de progressão de carga — 5x5, 5/3/1, GVT — nem
 *   são apresentadas ao motor; ver EXCLUDED_SPLIT_IDS). Todo exercício
 *   nasce `loadPending` em guto-plans, como manda o contrato v1.2.
 * - NÃO decide evolução: feedback, fechamento semanal e Percurso
 *   continuam do closeWeeklyCycle.
 *
 * CAMADA DE SEGURANÇA DO GUTO SOBRE A FONTE (além do pré-filtro):
 * - iniciante (parado/voltando): exercícios com skill 3 saem do pool
 *   traduzido (a fonte só penaliza skill acima do teto no ranking; aqui
 *   a exclusão é na fronteira, provada por contraprova);
 * - sênior (idade >= 60): saem também skill 3, impacto e carga axial
 *   (a fonte penaliza os três no escore sênior; a fronteira os exclui);
 * - `gender` fixo na borda: na fonte ele só troca strings cosméticas de
 *   descanso de isolados ('60–90 s' x '1–2 min'); fixado, o sexo NUNCA
 *   muda o programa (contrato GEN-2). Idade entra porque a fonte a usa
 *   para segurança de sênior (grupo etário), não para variar o programa
 *   entre adultos.
 *
 * CONVERSÕES DA BORDA (documentadas, sem invenção):
 * - reps: primeira faixa numérica da string da fonte ('8–12' -> 8–12;
 *   '10–15 or 20–40 s' -> 10–15; '30–40 m' de carry -> 30–40, o valor é a
 *   distância-alvo expressa como número da série);
 * - descanso: primeira especificação da string ('1–2 min' -> 90 s;
 *   '90 s–2 min' -> 90 s; '3–5 min' -> 240 s; '—' -> 60 s; circuito
 *   'Next exercise; 2 min between rounds' -> 120 s);
 * - itens de condicionamento puro e de equilíbrio NÃO viram exercício da
 *   Missão nesta borda (o esquema deles é tempo/estímulo, não série
 *   contável — ex.: '10–15 min'); o condicionamento do catálogo segue
 *   acessível pela camada de organização e pelo split `circuit` da
 *   própria fonte, cujos itens são padrões de força em modo circuito.
 *
 * CLASSIFICAÇÃO catálogo -> WS (CATALOG_TO_WS): quando o exercício do
 * catálogo É um exercício da fonte, a classificação (pattern/skill/tier/
 * flags) é LIDA do registro original vendorizado (`wsId`) — nunca
 * redigitada. Quando a fonte não tem o exercício, pattern/skill/tier são
 * DERIVAÇÃO documentada do movementPattern/grupo/equipamento do próprio
 * catálogo (entradas sem `wsId`, marcadas). Exercício prescritível SEM
 * classificação fica fora do pool do motor e segue acessível pela
 * organização (WS_NO_PATTERN_CATALOG_IDS documenta os casos conhecidos:
 * adução de quadril, elevação frontal e encolhimento não têm padrão na
 * fonte; a extensão lombar isolada idem).
 */
// CARREGAMENTO DA FONTE (corrigido na rodada final, 2026-12-18): os
// arquivos originais são IIFEs que leem e escrevem `window.WS`. Um shim
// que aliasasse `window = globalThis` de forma PERMANENTE no servidor
// quebra o runtime do Next (código que detecta ambiente por
// `typeof window !== 'undefined'` passa a tratar o servidor como
// navegador e desestrutura `window.location`, inexistente — HTTP 500
// em todas as rotas, provado contra a main). Por isso o carregamento
// aqui é SÍNCRONO VIA require, com o alias existindo SÓ durante a
// execução das IIFEs: no servidor, `window` nasce e morre dentro desta
// função (o namespace WS fica em globalThis, de onde a fronteira lê);
// no navegador, `window` já existe e nada é tocado. Nenhum código da
// fonte é modificado.
function loadWorkoutSplitsSource(): void {
  const g = globalThis as unknown as { window?: unknown; WS?: unknown };
  if (g.WS) return;
  const hadWindow = typeof g.window !== 'undefined';
  if (!hadWindow) g.window = g;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    require('../vendor/workout-splits/js/data/exercises.js');
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    require('../vendor/workout-splits/js/data/splits.js');
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    require('../vendor/workout-splits/js/engine.js');
  } finally {
    if (!hadWindow) delete (g as { window?: unknown }).window;
  }
}
loadWorkoutSplitsSource();
import { catalogEquipmentToGutoType } from './guto-routine-engine-adapter';
import type { CatalogExercise } from './guto-exercise-catalog';
import type {
  EquipmentType,
  FitnessObjective,
  TrainingStatusLevel,
} from './guto-types';

export const WORKOUT_SPLITS_REVISION = 'd41474a9763593c5a495b58a9a116a0e8c028f52';
export const WORKOUT_SPLITS_SOURCE = 'https://github.com/SaikiranMadupoju/workout-splits';

// ---------------------------------------------------------------------------
// Formas mínimas da fonte (os arquivos vendorizados são JS puro sem tipos).
// ---------------------------------------------------------------------------

interface WsExerciseShape {
  id: string;
  name: string;
  pattern: string;
  eq: string;
  skill: number;
  tier: string;
  why: string;
  cues: string[];
  main?: boolean;
  axial?: boolean;
  impact?: boolean;
  senior?: boolean;
}

interface WsPlanItem {
  slot: string;
  kind: string;
  ex: WsExerciseShape;
  sets: number;
  reps: string;
  rest: string;
}

interface WsPlanDay {
  name: string;
  mode?: string;
  slots: string[];
  items: WsPlanItem[];
  minutes: number;
}

interface WsSplit {
  id: string;
  name: string;
  days: number[];
}

interface WsNamespace {
  EXERCISES: WsExerciseShape[];
  SPLITS: WsSplit[];
  PATTERNS: Record<string, { muscle?: string; kind: string } | undefined>;
  engine: {
    recommend: (p: Record<string, unknown>) => {
      ranked: Array<{ split: WsSplit; score: number }>;
    };
    buildPlan: (
      split: WsSplit,
      p: Record<string, unknown>,
    ) => { days: WsPlanDay[]; volume: Record<string, number> };
  };
}

function wsNamespace(): WsNamespace {
  const ns = (globalThis as unknown as { WS?: WsNamespace }).WS;
  if (!ns?.engine || !Array.isArray(ns.EXERCISES) || !Array.isArray(ns.SPLITS)) {
    throw new Error('Workout Splits vendorizado não carregou (window.WS ausente).');
  }
  return ns;
}

// ---------------------------------------------------------------------------
// Classificação catálogo -> vocabulário do Workout Splits.
// ---------------------------------------------------------------------------

type WsClassification =
  | { wsId: string }
  | {
      pattern: string;
      skill: 1 | 2 | 3;
      tier: 'S' | 'A' | 'B';
      main?: boolean;
      axial?: boolean;
      impact?: boolean;
      senior?: boolean;
    };

export const CATALOG_TO_WS: Record<string, WsClassification> = {
  // --- com registro correspondente na fonte (classificação LIDA dela) ---
  bike_academia: { wsId: 'bike-intervals' },
  caminhada_esteira_inclinada: { wsId: 'incline-walk' },
  corda_naval: { wsId: 'battle-ropes' },
  eliptico: { wsId: 'elliptical' },
  escada_academia: { wsId: 'stair-climber' },
  remo_ergometro: { wsId: 'rower-intervals' },
  burpee: { wsId: 'burpees' },
  abs_supra_cabo: { wsId: 'cable-crunch' },
  prancha_isometrica: { wsId: 'plank' },
  prancha_lateral: { wsId: 'side-plank' },
  biceps_maquina: { wsId: 'machine-curl' },
  rosca_alternada: { wsId: 'db-alternating-curl' },
  rosca_martelo_alternada: { wsId: 'hammer-curl' },
  rosca_martelo_halter: { wsId: 'hammer-curl' },
  rosca_polia_corda: { wsId: 'rope-hammer-curl' },
  rosca_direta_barra: { wsId: 'barbell-curl' },
  rosca_polia_barra: { wsId: 'cable-curl' },
  triceps_barra_v_cabo: { wsId: 'v-bar-pushdown' },
  triceps_frances_cabo: { wsId: 'overhead-cable-extension' },
  triceps_frances_halter: { wsId: 'overhead-db-extension' },
  triceps_frances_sentado_halter: { wsId: 'overhead-db-extension' },
  triceps_testa_barra: { wsId: 'skull-crusher' },
  triceps_coice_halter_com_apoio: { wsId: 'db-kickback' },
  paralelas_gravitron: { wsId: 'machine-dip' },
  paralelas_livres: { wsId: 'chest-dip' },
  puxada_frente: { wsId: 'lat-pulldown' },
  remada_baixa_polia: { wsId: 'seated-cable-row' },
  remada_cavalinho: { wsId: 't-bar-row' },
  remada_neutra_maquina: { wsId: 'machine-row' },
  serrote: { wsId: 'one-arm-db-row' },
  desenvolvimento_sentado: { wsId: 'db-shoulder-press' },
  desenvolvimento_maquina: { wsId: 'machine-shoulder-press' },
  desenvolvimento_barra: { wsId: 'overhead-press' },
  elevacao_lateral_halter_sentado: { wsId: 'seated-db-lateral' },
  elevacao_lateral_halter: { wsId: 'db-lateral-raise' },
  elevacao_lateral_maquina: { wsId: 'machine-lateral-raise' },
  remada_alta_halter: { wsId: 'db-upright-row' },
  crucifixo_inverso_maquina: { wsId: 'reverse-pec-deck' },
  crucifixo_inverso_halter: { wsId: 'db-rear-delt-fly' },
  face_pull: { wsId: 'face-pull' },
  supino_reto: { wsId: 'bench-press' },
  supino_halteres: { wsId: 'db-bench-press' },
  supino_inclinado: { wsId: 'incline-bench-press' },
  supino_inclinado_halter: { wsId: 'incline-db-press' },
  supino_reto_maquina: { wsId: 'machine-chest-press' },
  supino_inclinado_maquina: { wsId: 'incline-machine-press' },
  supino_reto_fechado_halter: { wsId: 'close-grip-db-press' },
  flexao: { wsId: 'push-up' },
  crucifixo_halter: { wsId: 'db-fly' },
  crucifixo_maquina: { wsId: 'pec-deck' },
  crossover_polia_alta: { wsId: 'cable-fly' },
  agachamento_halter_abaixo: { wsId: 'goblet-squat' },
  agachamento_livre: { wsId: 'bodyweight-squat' },
  agachamento_smith: { wsId: 'smith-squat' },
  agachamento_barra: { wsId: 'back-squat' },
  hack_maquina: { wsId: 'hack-squat' },
  afundo_smith: { wsId: 'smith-split-squat' },
  bulgaro_halter: { wsId: 'bulgarian-split-squat' },
  sobe_desce_caixote_unilateral: { wsId: 'step-up' },
  legpress_45: { wsId: 'leg-press' },
  cadeira_extensora: { wsId: 'leg-extension' },
  cadeira_abdutora: { wsId: 'hip-abduction-machine' },
  abducao_cabo: { wsId: 'cable-hip-abduction' },
  elevacao_quadril_barra_banco: { wsId: 'barbell-hip-thrust' },
  elevacao_quadril_barra_solo: { wsId: 'barbell-glute-bridge' },
  ponte_glutea: { wsId: 'glute-bridge' },
  posterior_deitado_maquina: { wsId: 'lying-leg-curl' },
  posterior_nordico: { wsId: 'nordic-curl' },
  panturrilha_em_pe_maquina: { wsId: 'standing-calf-raise' },
  panturrilha_sentado_maquina: { wsId: 'seated-calf-raise' },
  panturrilha_corporal: { wsId: 'step-calf-raise' },
  barra_fixa: { wsId: 'pull-up' },
  barra_fixa_supinada: { wsId: 'chin-up' },
  remada_invertida: { wsId: 'inverted-row' },
  remada_curvada_barra: { wsId: 'barbell-row' },
  remada_curvada_halteres: { wsId: 'two-db-row' },
  remada_apoiada_halteres: { wsId: 'chest-supported-row' },
  pullover_polia: { wsId: 'straight-arm-pulldown' },
  pullover_halter: { wsId: 'db-pullover' },
  terra: { wsId: 'deadlift' },
  stiff_barra: { wsId: 'stiff-leg-deadlift' },
  bom_dia: { wsId: 'good-morning' },
  hiperextensao_maquina: { wsId: 'back-extension' },
  dead_bug: { wsId: 'dead-bug' },
  farmers_walk: { wsId: 'suitcase-carry' },
  obliquio_cabo_alto_baixo: { wsId: 'cable-woodchop' },
  // --- derivações documentadas (a fonte não tem o exercício) ---
  polichinelo: { pattern: 'conditioning', skill: 1, tier: 'B', impact: true },
  abs_supra_halter: { pattern: 'core', skill: 1, tier: 'B' },
  abs_infra: { pattern: 'core', skill: 1, tier: 'B' },
  abs_infra_elevacao: { pattern: 'core', skill: 1, tier: 'B' },
  abs_supra: { pattern: 'core', skill: 1, tier: 'B' },
  flexao_lateral_banco_romano: { pattern: 'core', skill: 1, tier: 'B' },
  obliquio_halter: { pattern: 'core', skill: 1, tier: 'B' },
  perdigueiro: { pattern: 'core', skill: 1, tier: 'B', senior: true },
  rosca_unilateral_halter_sentado: { pattern: 'bicepCurl', skill: 1, tier: 'B' },
  mergulho_banco: { pattern: 'tricepExt', skill: 1, tier: 'A' },
  puxada_atras_maquina: { pattern: 'verticalPull', skill: 1, tier: 'B' },
  remada_frontal_cross: { pattern: 'rearDelt', skill: 1, tier: 'B' },
  remada_alta_guiada: { pattern: 'lateralRaise', skill: 1, tier: 'B' },
  agachamento_halter_frente: { pattern: 'squat', skill: 2, tier: 'B' },
  agachamento_isometrico_parede: { pattern: 'squat', skill: 1, tier: 'B', senior: true },
  afundo_halter: { pattern: 'lunge', skill: 2, tier: 'A' },
  posterior_maquina: { pattern: 'legCurl', skill: 1, tier: 'A' },
  aducao_abducao_maquina: { pattern: 'gluteIso', skill: 1, tier: 'B' },
  agachamento_salto: { pattern: 'power', skill: 2, tier: 'B', impact: true },
};

/**
 * Prescritíveis conhecidos SEM padrão no vocabulário da fonte — ficam
 * fora do pool do motor por desenho (a organização os usa): adução de
 * quadril (cadeira_adutora, aducao_cabo), elevação frontal
 * (elevacao_frontal_anilha, elevacao_frontal_sentado_barra,
 * elevacao_frontal_halter), extensão lombar isolada (superman_solo) e
 * encolhimento (encolhimento_halter). A fonte classifica remada alta
 * como lateralRaise e não tem slot para nenhum destes movimentos.
 */
export const WS_NO_PATTERN_CATALOG_IDS: readonly string[] = [
  'cadeira_adutora',
  'aducao_cabo',
  'elevacao_frontal_anilha',
  'elevacao_frontal_sentado_barra',
  'elevacao_frontal_halter',
  'superman_solo',
  'encolhimento_halter',
];

/** Divisões fora da borda: progressão de carga (5x5/531/GVT) e foco que
 * a Fachada não coleta (specialization). Ver PROVENANCE do vendor. */
export const EXCLUDED_SPLIT_IDS: readonly string[] = [
  'strength-5x5',
  'strength-531',
  'gvt',
  'specialization',
];

const WS_EQ_BY_GUTO: Record<EquipmentType, string> = {
  barra: 'barbell',
  halteres: 'dumbbell',
  maquina: 'machine',
  cabo: 'cable',
  peso_corporal: 'bodyweight',
  // O banco é móvel de apoio; a carga do exercício é o peso corporal
  // (mesma filosofia DOT-04 do caixote). Sem isso o EQUIP da fonte, que
  // não lista 'bench' nem no modo gym, descartaria o exercício.
  banco: 'bodyweight',
};

const WS_GOAL_BY_OBJECTIVE: Record<FitnessObjective, string> = {
  hipertrofia: 'muscle',
  recomposicao: 'recomp',
  definicao: 'fatloss',
  performance: 'strength',
};

const WS_LEVEL_BY_STATUS: Record<TrainingStatusLevel, string> = {
  parado: 'beginner',
  voltando: 'beginner',
  treinando: 'intermediate',
  avancado: 'advanced',
};

const GROUP_BY_WS_MUSCLE: Record<string, CatalogExercise['muscleGroup']> = {
  chest: 'peito',
  back: 'costas',
  shoulders: 'ombro',
  biceps: 'bracos',
  triceps: 'bracos',
  forearms: 'bracos',
  quads: 'pernas',
  hamstrings: 'pernas',
  glutes: 'pernas',
  calves: 'pernas',
  core: 'abdomen',
};

function hashSeed(seed: string): number {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function parseRepsRange(reps: string): { low: number; high: number } | null {
  const range = reps.match(/(\d+)\s*[–-]\s*(\d+)/);
  if (range) return { low: Number(range[1]), high: Number(range[2]) };
  const single = reps.match(/(\d+)/);
  if (single) return { low: Number(single[1]), high: Number(single[1]) };
  return null;
}

function parseRestSeconds(rest: string): number {
  if (rest.includes('Next exercise')) {
    const rounds = rest.match(/(\d+)\s*min/);
    return rounds ? Number(rounds[1]) * 60 : 120;
  }
  const rangeMin = rest.match(/(\d+)\s*[–-]\s*(\d+)\s*min/);
  if (rangeMin) return Math.round(((Number(rangeMin[1]) + Number(rangeMin[2])) / 2) * 60);
  const singleMin = rest.match(/(\d+)\s*min/);
  if (singleMin) return Number(singleMin[1]) * 60;
  const rangeSec = rest.match(/(\d+)\s*[–-]\s*(\d+)\s*s/);
  if (rangeSec) return Math.round((Number(rangeSec[1]) + Number(rangeSec[2])) / 2);
  const singleSec = rest.match(/(\d+)\s*s/);
  if (singleSec) return Number(singleSec[1]);
  return 60;
}

// ---------------------------------------------------------------------------
// Tradução do pool + execução do motor original.
// ---------------------------------------------------------------------------

export interface WorkoutSplitsPick {
  catalogId: string;
  sets: number;
  repsLow: number;
  repsHigh: number;
  restSeconds: number;
  pattern: string;
}

export interface WorkoutSplitsDay {
  /** Nome do dia no template da fonte (ex.: 'Upper A', 'Pull', 'Legs B')
   * — o GUTO deriva título/foco localizados dele em guto-plans. */
  name: string;
  picks: WorkoutSplitsPick[];
  /** Grupos primários prometidos pelo dia-MODELO (todos os slots, incl.
   * os que o pool não preencheu) — a coerência de foco valida contra
   * eles, nunca contra um foco rebaixado ao que foi entregue. */
  focusGroups: readonly CatalogExercise['muscleGroup'][];
  circuit: boolean;
  estimatedMinutes: number;
}

export interface WorkoutSplitsResult {
  splitId: string;
  splitName: string;
  days: WorkoutSplitsDay[];
  weeklyVolume: Record<string, number>;
}

export interface WorkoutSplitsReport {
  poolSize: number;
  translatedSize: number;
  unclassifiedCatalogIds: string[];
}

function translatePool(
  pool: readonly CatalogExercise[],
  byWsId: Map<string, WsExerciseShape>,
): { exercises: WsExerciseShape[]; unclassified: string[] } {
  const exercises: WsExerciseShape[] = [];
  const unclassified: string[] = [];
  for (const catalog of pool) {
    const classification = CATALOG_TO_WS[catalog.id];
    if (!classification) {
      unclassified.push(catalog.id);
      continue;
    }
    const gutoEq = catalogEquipmentToGutoType(catalog);
    if (!gutoEq) {
      unclassified.push(catalog.id);
      continue;
    }
    const base: WsExerciseShape = {
      id: catalog.id,
      name: catalog.namesByLanguage['en-US'],
      pattern: '',
      eq: WS_EQ_BY_GUTO[gutoEq],
      skill: 1,
      tier: 'B',
      why: '',
      cues: [],
    };
    if ('wsId' in classification) {
      const source = byWsId.get(classification.wsId);
      if (!source) {
        unclassified.push(catalog.id);
        continue;
      }
      base.pattern = source.pattern;
      base.skill = source.skill;
      base.tier = source.tier;
      base.main = source.main;
      base.axial = source.axial;
      base.impact = source.impact;
      base.senior = source.senior;
    } else {
      base.pattern = classification.pattern;
      base.skill = classification.skill;
      base.tier = classification.tier;
      base.main = classification.main;
      base.axial = classification.axial;
      base.impact = classification.impact;
      base.senior = classification.senior;
    }
    exercises.push(base);
  }
  return { exercises, unclassified };
}

/**
 * Executa o Workout Splits ORIGINAL sobre o pool prescritível PRÉ-
 * FILTRADO do GUTO. Devolve null quando nenhuma das três divisões mais
 * recomendadas sustenta a semana (dias == frequência e >= 2 exercícios
 * por dia após a conversão) — quem decide então é a organização.
 */
export function buildWorkoutSplitsPlan(params: {
  pool: readonly CatalogExercise[];
  objective: FitnessObjective;
  fitnessLevel: TrainingStatusLevel;
  age: number;
  daysPerWeek: number;
  durationMin: number;
  seed: string;
}): { result: WorkoutSplitsResult; report: WorkoutSplitsReport } | null {
  const WS = wsNamespace();
  const byWsId = new Map(WS.EXERCISES.map((e) => [e.id, e] as const));
  const { exercises, unclassified } = translatePool(params.pool, byWsId);
  const report: WorkoutSplitsReport = {
    poolSize: params.pool.length,
    translatedSize: exercises.length,
    unclassifiedCatalogIds: unclassified,
  };

  // Camada de segurança do GUTO sobre a fonte (fronteira, não ranking).
  const level = WS_LEVEL_BY_STATUS[params.fitnessLevel];
  const senior = params.age >= 60;
  const safeExercises = exercises.filter((e) => {
    if (level === 'beginner' && e.skill > 2) return false;
    if (senior && (e.skill > 2 || e.impact || e.axial)) return false;
    return true;
  });

  const profile: Record<string, unknown> = {
    days: params.daysPerWeek,
    level,
    goal: WS_GOAL_BY_OBJECTIVE[params.objective],
    age: params.age,
    gender: 'male', // fixo: ver cabeçalho (GEN-2)
    minutes: params.durationMin,
    equipment: 'gym', // quem restringe é o pré-filtro do pool (cabeçalho)
    variety: 'medium',
    seed: hashSeed(params.seed),
    week: 1,
    cycle: 1,
  };

  const originalExercises = WS.EXERCISES;
  const originalSplits = WS.SPLITS;
  try {
    WS.EXERCISES = safeExercises;
    WS.SPLITS = originalSplits.filter((s) => !EXCLUDED_SPLIT_IDS.includes(s.id));
    const { ranked } = WS.engine.recommend(profile);
    for (const candidate of ranked.slice(0, 3)) {
      const plan = WS.engine.buildPlan(candidate.split, profile);
      const days: WorkoutSplitsDay[] = plan.days.map((day) => {
        const picks: WorkoutSplitsPick[] = [];
        for (const item of day.items) {
          if (item.kind === 'conditioning' || item.kind === 'balance') continue;
          const reps = parseRepsRange(item.reps);
          if (!reps) continue;
          picks.push({
            catalogId: item.ex.id,
            sets: item.sets,
            repsLow: reps.low,
            repsHigh: reps.high,
            restSeconds: parseRestSeconds(item.rest),
            pattern: item.slot,
          });
        }
        const focusGroups: CatalogExercise['muscleGroup'][] = [];
        for (const slot of day.slots) {
          const muscle = WS.PATTERNS[slot]?.muscle;
          const group = muscle ? GROUP_BY_WS_MUSCLE[muscle] : undefined;
          if (group && !focusGroups.includes(group)) focusGroups.push(group);
        }
        return {
          name: day.name,
          picks,
          focusGroups,
          circuit: day.mode === 'circuit',
          estimatedMinutes: day.minutes,
        };
      });
      const coverageOk =
        days.length === params.daysPerWeek && days.every((d) => d.picks.length >= 2);
      if (!coverageOk) continue;
      return {
        result: {
          splitId: candidate.split.id,
          splitName: candidate.split.name,
          days,
          weeklyVolume: plan.volume,
        },
        report,
      };
    }
    return null;
  } finally {
    WS.EXERCISES = originalExercises;
    WS.SPLITS = originalSplits;
  }
}
