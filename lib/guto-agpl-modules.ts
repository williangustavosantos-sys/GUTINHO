// Integração AGPL (decisão do Will, 2026-12-10): sistemas completos de dieta
// (openNutrition, AGPL-3.0-or-later) e treino (openGym, AGPL-3.0, sem mídia
// restrita) vendorizados em vendor/. Este adaptador é a única porta de
// entrada: nenhum dado importado contorna a trava clínica NÃO COMO nem a
// verdade operacional única do GUTO.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import {
  filterUnifiedCatalogByFacts,
  type UnifiedFoodItem,
} from './guto-highs-nutrition';

export const AGPL_MODULES = [
  {
    id: 'opennutrition',
    role: 'dieta',
    license: 'AGPL-3.0-or-later',
    upstream: 'https://github.com/DuarteSantos8/openNutrition',
    path: 'vendor/opennutrition',
    dataNote: 'Seed USDA FoodData Central (CC0) e NIH DSLD (domínio público); Open Food Facts (ODbL) não é fundido ao catálogo.',
  },
  {
    id: 'opengym',
    role: 'treino',
    license: 'AGPL-3.0',
    upstream: 'https://github.com/DuarteSantos8/openGym',
    path: 'vendor/opengym',
    dataNote: 'Lógica e texto do catálogo apenas; mídia Gym visual excluída integralmente, MP4 do GUTO mantidos.',
  },
] as const;

/** Alimentos vindos do sistema importado só entram após a exclusão clínica
 *  absoluta do GUTO (NÃO COMO/alergia). Aviso de alérgeno importado nunca
 *  substitui esta trava. */
export function admitImportedFoods(
  foods: readonly UnifiedFoodItem[],
  restrictionsAndExclusions: readonly string[],
): UnifiedFoodItem[] {
  return filterUnifiedCatalogByFacts(foods, restrictionsAndExclusions);
}

export interface ImportedExercise {
  id: string;
  name: string;
  bodyPart?: string;
  equipment?: string;
  target?: string;
  instructions?: string[];
}

function readRawImportedExercises<T>(root: string): T[] {
  const base = join(root, 'vendor/opengym/catalogue');
  const gzPath = join(base, 'exercises.json.gz');
  if (existsSync(gzPath)) {
    const raw = gunzipSync(readFileSync(gzPath)).toString('utf8');
    return JSON.parse(raw) as T[];
  }
  const dir = join(base, 'exercises');
  return readdirSync(dir)
    .filter((f) => f.endsWith('.json'))
    .sort()
    .map((f) => JSON.parse(readFileSync(join(dir, f), 'utf8')) as T);
}

/** Catálogo de exercícios importado (texto). Mídia continua sendo a do GUTO. */
export function loadImportedExerciseCatalogue(
  root: string = process.cwd(),
): ImportedExercise[] {
  return readRawImportedExercises<ImportedExercise>(root);
}

// =========================================================================
// OpenGym ligado à experiência da Dupla (2026-12-10): catálogo localizado
// (nomes/instruções pt-BR e it dos arquivos i18n do próprio OpenGym),
// busca, rotinas resolvidas contra o catálogo e políticas de progressão.
// Mídia continua sendo exclusivamente a do GUTO: exercício importado é
// texto (media: 'none') e NÃO entra no catálogo prescritível com vídeo.
// =========================================================================
import { normalizeText } from './guto-training-kb';
import type { AppLanguage } from './guto-types';

export type ImportedLanguage = AppLanguage;

const MUSCLE_GROUP_MAP: Record<string, string> = {
  chest: 'peito',
  back: 'costas',
  shoulders: 'ombro',
  'upper arms': 'bracos',
  'lower arms': 'bracos',
  'upper legs': 'pernas',
  'lower legs': 'pernas',
  waist: 'abdomen',
  cardio: 'aquecimento',
  'full body': 'corpo inteiro',
  neck: 'ombro',
};

export interface LocalizedImportedExercise {
  id: string;
  sourceId: string;
  name: string;
  namesByLanguage: Record<ImportedLanguage, string>;
  bodyPart: string;
  muscleGroup: string;
  equipment?: string;
  target?: string;
  secondaryMuscles?: string[];
  description?: string;
  instructionsByLanguage: Record<ImportedLanguage, string[]>;
  media: 'none';
  source: 'opengym';
}

interface RawExercise {
  id: string;
  name?: string;
  bodyPart?: string;
  equipment?: string;
  target?: string;
  secondaryMuscles?: string[];
  description?: string;
  instructions?: string[];
  variantOf?: string;
}

type I18nMap = Record<string, { name?: string; instructions?: string[]; description?: string }>;

function readJson<T>(path: string): T {
  return JSON.parse(readFileSync(path, 'utf8')) as T;
}

let localizedCache: LocalizedImportedExercise[] | null = null;

/** Catálogo OpenGym completo e localizado: resolve os stubs de variante
 *  (variantOf) para o exercício de origem e aplica os nomes/instruções
 *  pt-BR e it dos arquivos i18n do próprio projeto. */
export function loadLocalizedImportedExercises(
  root: string = process.cwd(),
): LocalizedImportedExercise[] {
  if (localizedCache) return localizedCache;
  const base = join(root, 'vendor/opengym/catalogue');
  const rawById = new Map<string, RawExercise>();
  for (const raw of readRawImportedExercises<RawExercise>(root)) {
    rawById.set(raw.id, raw);
  }
  const resolve = (raw: RawExercise, depth = 0): RawExercise => {
    if (!raw.variantOf || depth > 5) return raw;
    const parent = rawById.get(raw.variantOf);
    return parent ? { ...resolve(parent, depth + 1), id: raw.id } : raw;
  };
  const i18nPt = readJson<I18nMap>(join(base, 'i18n', 'pt-BR.json'));
  const i18nIt = readJson<I18nMap>(join(base, 'i18n', 'it.json'));
  const out: LocalizedImportedExercise[] = [];
  for (const raw0 of rawById.values()) {
    const raw = resolve(raw0);
    if (!raw.name) continue;
    const pt = i18nPt[raw.id];
    const it = i18nIt[raw.id];
    out.push({
      id: `og-${raw.id}`,
      sourceId: raw.id,
      name: raw.name,
      namesByLanguage: {
        'en-US': raw.name,
        'pt-BR': pt?.name ?? raw.name,
        'it-IT': it?.name ?? raw.name,
      },
      bodyPart: raw.bodyPart ?? '',
      muscleGroup: MUSCLE_GROUP_MAP[raw.bodyPart ?? ''] ?? raw.bodyPart ?? '',
      equipment: raw.equipment,
      target: raw.target,
      secondaryMuscles: raw.secondaryMuscles,
      description: raw.description,
      instructionsByLanguage: {
        'en-US': raw.instructions ?? [],
        'pt-BR': pt?.instructions ?? raw.instructions ?? [],
        'it-IT': it?.instructions ?? raw.instructions ?? [],
      },
      media: 'none',
      source: 'opengym',
    });
  }
  localizedCache = out;
  return out;
}

/** Busca no catálogo importado (texto/instruções; sem mídia). */
export function searchImportedExercises(params: {
  query?: string;
  muscleGroup?: string;
  language?: ImportedLanguage;
  limit?: number;
  root?: string;
}): LocalizedImportedExercise[] {
  const lang = params.language ?? 'pt-BR';
  const q = params.query ? normalizeText(params.query) : '';
  const mg = params.muscleGroup ? normalizeText(params.muscleGroup) : '';
  const limit = Math.max(1, Math.min(50, params.limit ?? 10));
  const all = loadLocalizedImportedExercises(params.root);
  return all
    .filter((ex) => {
      if (mg && !normalizeText(`${ex.muscleGroup} ${ex.bodyPart} ${ex.target ?? ''}`).includes(mg)) return false;
      if (!q) return true;
      const hay = normalizeText(
        [ex.name, ex.namesByLanguage[lang], ex.bodyPart, ex.target ?? '', ex.equipment ?? '', ...(ex.secondaryMuscles ?? [])].join(' '),
      );
      return hay.includes(q);
    })
    .slice(0, limit);
}

export interface ImportedRoutineSummary {
  slug: string;
  title: string;
  goal?: string;
  level?: string;
  hasSessions: boolean;
}

interface RawRoutine {
  title?: string;
  goal?: string;
  level?: string;
  description?: string;
  about?: string;
  sessions?: Array<{
    name: string;
    exercises: Array<{ id: string; sets?: number; reps?: number | string; rest?: number; note?: string }>;
  }>;
  schedule?: Array<[number, number]>;
}

function routineFiles(root: string): Array<{ slug: string; path: string }> {
  const dir = join(root, 'vendor/opengym/routines/opengym');
  return readdirSync(dir)
    .filter((f) => f.endsWith('.json'))
    .sort()
    .map((f) => ({ slug: f.replace(/\.json$/, ''), path: join(dir, f) }));
}

export function listImportedRoutines(root: string = process.cwd()): ImportedRoutineSummary[] {
  return routineFiles(root).map(({ slug, path }) => {
    const r = readJson<RawRoutine>(path);
    return { slug, title: r.title ?? slug, goal: r.goal, level: r.level, hasSessions: Array.isArray(r.sessions) && r.sessions.length > 0 };
  });
}

export interface InstantiatedRoutine {
  slug: string;
  title: string;
  goal?: string;
  level?: string;
  about?: string;
  schedule?: Array<[number, number]>;
  sessions: Array<{
    name: string;
    exercises: Array<{
      exercise: LocalizedImportedExercise;
      sets?: number;
      reps?: number | string;
      rest?: number;
      note?: string;
    }>;
  }>;
  unresolvedIds: string[];
}

/** Instancia uma rotina do OpenGym resolvendo cada referência contra o
 *  catálogo localizado. Referência sem resolução é reportada, nunca
 *  inventada. */
export function instantiateImportedRoutine(
  slug: string,
  root: string = process.cwd(),
): InstantiatedRoutine | null {
  const file = routineFiles(root).find((f) => f.slug === slug);
  if (!file) return null;
  const r = readJson<RawRoutine>(file.path);
  if (!r.sessions) return null;
  const bySourceId = new Map(loadLocalizedImportedExercises(root).map((e) => [e.sourceId, e]));
  const unresolvedIds: string[] = [];
  const sessions = r.sessions.map((s) => ({
    name: s.name,
    exercises: s.exercises.flatMap((ref) => {
      const exercise = bySourceId.get(ref.id);
      if (!exercise) {
        unresolvedIds.push(ref.id);
        return [];
      }
      return [{ exercise, sets: ref.sets, reps: ref.reps, rest: ref.rest, note: ref.note }];
    }),
  }));
  return { slug, title: r.title ?? slug, goal: r.goal, level: r.level, about: r.about, schedule: r.schedule, sessions, unresolvedIds };
}

/** Vocabulário de políticas de progressão do OpenGym (validado em
 *  vendor/opengym/api/coach/core/validate.js). O motor de progressão do
 *  GUTO (lib/guto-progression.ts) continua único; 'double' é o equivalente
 *  direto da política homônima. O motor do frontend do OpenGym não foi
 *  vendorizado (ver relatório) — políticas sem equivalente ficam como
 *  metadado da rotina, sem segundo motor. */
export const OPENGYM_PROGRESSION_POLICIES = [
  'off', 'linear', 'greyskull', 'double', 'steady', 'triple', 'undulating', 'density', 'ladder', 'time',
] as const;

// =========================================================================
// OpenNutrition ligado: o módulo de metas do projeto original (Mifflin-St
// Jeor, TS puro) é importado diretamente — não reimplementado. O motor de
// metas oficial do GUTO (calculateNutritionTargetV2) segue como verdade
// operacional; este é o mesmo mecanismo do sistema de dieta importado,
// disponível pela porta AGPL para conferência e uso dos fluxos da Dupla.
// O catálogo de alimentos do OpenNutrition entra pelo catálogo unificado
// (lib/guto-food-catalog-imported.ts) e o plano é gerado pelo motor do
// GUTO sobre essa base, sempre após a trava NÃO COMO.
// =========================================================================
export { suggestTargets as openNutritionSuggestTargets } from '../vendor/opennutrition/src/lib/targets';
export type { Profile as OpenNutritionProfile, Suggestion as OpenNutritionSuggestion } from '../vendor/opennutrition/src/lib/targets';
export { allergensFromTags as openNutritionAllergensFromTags, ALLERGENS as OPENNUTRITION_ALLERGENS } from '../vendor/opennutrition/src/lib/allergens';
