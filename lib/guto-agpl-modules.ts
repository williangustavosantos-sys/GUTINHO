// Integração AGPL (decisão do Will, 2026-12-10): sistemas completos de dieta
// (openNutrition, AGPL-3.0-or-later) e treino (openGym, AGPL-3.0, sem mídia
// restrita) vendorizados em vendor/. Este adaptador é a única porta de
// entrada: nenhum dado importado contorna a trava clínica NÃO COMO nem a
// verdade operacional única do GUTO.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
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

/** Catálogo de exercícios importado (texto). Mídia continua sendo a do GUTO. */
export function loadImportedExerciseCatalogue(
  root: string = process.cwd(),
): ImportedExercise[] {
  const dir = join(root, 'vendor/opengym/catalogue/exercises');
  return readdirSync(dir)
    .filter((f) => f.endsWith('.json'))
    .sort()
    .map((f) => JSON.parse(readFileSync(join(dir, f), 'utf8')) as ImportedExercise);
}
