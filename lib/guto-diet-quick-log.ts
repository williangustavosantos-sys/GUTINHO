import {
  UNIFIED_FOOD_CATALOG,
  type UnifiedFoodItem,
} from './guto-highs-nutrition';
import { normalizeText } from './guto-training-kb';

/**
 * Quick-log ("Registro rápido fora do plano") macro helpers.
 *
 * Root cause of the P5 defect: the quick-log form was born with fixed
 * example macros (520 kcal / 42 g protein / 54 g carbs / 14 g fat), so any
 * food logged without manual editing was recorded with those invented
 * values (an apple became 520 kcal / 42 g protein). These helpers make
 * that class of bug impossible:
 * - the form always starts with EMPTY macro fields;
 * - the only suggested values come from the unified food catalog
 *   (per-100 g nutrition x the grams actually being logged);
 * - an unknown food yields NO suggestion (null) — never an invented value.
 */

export interface QuickLogMacroFields {
  calories: string;
  protein: string;
  carbs: string;
  fat: string;
}

/** Initial macro fields for the quick-log form: always empty strings. */
export function quickLogInitialMacroFields(): QuickLogMacroFields {
  return { calories: '', protein: '', carbs: '', fat: '' };
}

export interface QuickLogMacroSuggestion {
  foodId: string;
  foodName: string;
  grams: number;
  calories: number;
  proteinGrams: number;
  carbsGrams: number;
  fatGrams: number;
  /** Same values formatted for the form's text inputs. */
  fields: QuickLogMacroFields;
}

function candidateNames(food: UnifiedFoodItem): string[] {
  return [
    food.id.replace(/_/g, ' '),
    food.namesByLanguage['pt-BR'],
    food.namesByLanguage['en-US'],
    food.namesByLanguage['it-IT'],
    ...food.aliases,
  ]
    .map((candidate) => normalizeText(candidate))
    .filter(Boolean);
}

interface ParsedQuickLogQuery {
  gramsFromText: number | null;
  units: number;
  searchText: string;
}

function parseQuickLogQuery(rawName: string): ParsedQuickLogQuery {
  let text = normalizeText(rawName);

  // Explicit grams win over everything: "200g de frango", "200 gramas de frango".
  let gramsFromText: number | null = null;
  const gramsMatch = text.match(/(\d+(?:[.,]\d+)?)\s*(?:g|gr|gramas?)\b/);
  if (gramsMatch) {
    gramsFromText = Number(gramsMatch[1].replace(',', '.'));
    text = text.replace(gramsMatch[0], ' ');
  }
  text = text.replace(/\s+/g, ' ').trim();

  // Leading quantity = units of the typical portion: "1 maçã", "2 bananas".
  let units = 1;
  const unitMatch = text.match(/^(\d+(?:[.,]\d+)?)\s+(.+)$/);
  if (unitMatch && gramsFromText === null) {
    units = Number(unitMatch[1].replace(',', '.'));
    text = unitMatch[2];
  } else if (/^(uma|um)\s+/.test(text)) {
    text = text.replace(/^(uma|um)\s+/, '');
  }

  text = text.replace(/^(de|do|da)\s+/, '').trim();
  return { gramsFromText, units, searchText: text };
}

function findCatalogFood(searchText: string): UnifiedFoodItem | null {
  if (!searchText) return null;

  // 1) Exact match on id, name in any language, or alias.
  for (const food of UNIFIED_FOOD_CATALOG) {
    if (candidateNames(food).includes(searchText)) return food;
  }

  // 2) Longest catalog name/alias contained in the typed text
  //    (e.g. "maca gala" still resolves through the "maca" alias).
  let best: UnifiedFoodItem | null = null;
  let bestLength = 0;
  for (const food of UNIFIED_FOOD_CATALOG) {
    for (const candidate of candidateNames(food)) {
      if (
        candidate.length >= 3 &&
        candidate.length > bestLength &&
        searchText.includes(candidate)
      ) {
        best = food;
        bestLength = candidate.length;
      }
    }
  }
  return best;
}

/**
 * Suggest macros for a quick-log entry from the unified catalog.
 * Portion: explicit grams in the text when present, otherwise
 * units x typicalGrams (a bare food name = 1 typical portion).
 * Returns null when the food is not in the catalog — no invented values.
 */
export function suggestQuickLogMacros(
  name: string,
): QuickLogMacroSuggestion | null {
  const { gramsFromText, units, searchText } = parseQuickLogQuery(name);
  const food = findCatalogFood(searchText);
  if (!food) return null;

  const grams =
    gramsFromText !== null && gramsFromText > 0
      ? gramsFromText
      : Math.max(1, units) * food.typicalGrams;
  const factor = grams / 100;
  const per100g = food.nutritionPer100g;
  const calories = Math.round(per100g.calories * factor);
  const proteinGrams = Math.round(per100g.proteinGrams * factor * 10) / 10;
  const carbsGrams = Math.round(per100g.carbsGrams * factor * 10) / 10;
  const fatGrams = Math.round(per100g.fatGrams * factor * 10) / 10;

  return {
    foodId: food.id,
    foodName: food.namesByLanguage['pt-BR'],
    grams: Math.round(grams),
    calories,
    proteinGrams,
    carbsGrams,
    fatGrams,
    fields: {
      calories: String(calories),
      protein: String(proteinGrams),
      carbs: String(carbsGrams),
      fat: String(fatGrams),
    },
  };
}
