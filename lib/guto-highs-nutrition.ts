import type loadHighs from 'highs';
import { normalizeText } from './guto-training-kb';
import type { AppLanguage, BiologicalSex, FitnessObjective, MealCategory, PrescribedMealSlot } from './guto-types';
import { IMPORTED_FOOD_CATALOG } from './guto-food-catalog-imported';

/**
 * Unified USDA / TACO Trilingual Nutrition Catalog + HiGHS Mathematical LP Optimizer.
 *
 * ZERO LLM nutrition math:
 * - All calorie/macro targets follow Mifflin-St Jeor + frequency activity factors + safety floors (1200 F / 1500 M).
 * - Full-day generation (INITIAL) and day-wide reorganization (REOPTIMIZE) are solved deterministically
 *   by the HiGHS linear programming solver (WASM) with bounded 5g culinary rounding repair.
 * - Single unified food catalog fixes the legacy split (where HiGHS only saw 16 foods and FISH_FOOD_IDS only had tuna).
 */

export type FoodRole =
  | 'carb_primary'
  | 'protein_primary'
  | 'mixed'
  | 'fruit'
  | 'fat'
  | 'vegetable'
  | 'dairy'
  | 'legume';

export interface UnifiedFoodItem {
  id: string;
  namesByLanguage: Record<AppLanguage, string>;
  aliases: string[];
  source: 'USDA_FOODDATA_CENTRAL' | 'TACO_UNICAMP';
  sourceRecordId: string;
  nutritionPer100g: {
    calories: number;
    proteinGrams: number;
    carbsGrams: number;
    fatGrams: number;
    fiberGrams: number;
  };
  dietaryProperties: {
    containsGluten: boolean;
    containsLactose: boolean;
    containsMilkProtein?: boolean;
    containsEgg: boolean;
    containsMeat: boolean;
    containsFish: boolean;
    containsSoy: boolean;
    containsPeanut?: boolean;
    containsTreeNuts?: boolean;
    containsShellfish?: boolean;
    strictGlutenFreeEligible: boolean;
  };
  role: FoodRole;
  minGrams: number;
  maxGrams: number;
  typicalGrams: number;
  mealAffinity: MealCategory[];
}

const CURATED_UNIFIED_FOOD_CATALOG: readonly UnifiedFoodItem[] = [
  // PROTEINS (MEAT, POULTRY, FISH, EGGS, PLANT)
  {
    id: 'chicken_breast',
    namesByLanguage: { 'pt-BR': 'Peito de frango grelhado', 'it-IT': 'Petto di pollo alla piastra', 'en-US': 'Grilled chicken breast' },
    aliases: ['frango', 'peito de frango', 'pollo', 'petto di pollo', 'chicken', 'chicken breast'],
    source: 'USDA_FOODDATA_CENTRAL',
    sourceRecordId: '171477',
    nutritionPer100g: { calories: 165, proteinGrams: 31.0, carbsGrams: 0, fatGrams: 3.6, fiberGrams: 0 },
    dietaryProperties: { containsGluten: false, containsLactose: false, containsEgg: false, containsMeat: true, containsFish: false, containsSoy: false, strictGlutenFreeEligible: true },
    role: 'protein_primary',
    minGrams: 0,
    maxGrams: 380,
    typicalGrams: 160,
    mealAffinity: ['almoco', 'jantar'],
  },
  {
    id: 'lean_beef',
    namesByLanguage: { 'pt-BR': 'Patinho bovino grelhado', 'it-IT': 'Manzo magro alla piastra', 'en-US': 'Lean grilled beef' },
    aliases: ['patinho', 'carne magra', 'carne moida', 'manzo', 'beef', 'steak'],
    source: 'TACO_UNICAMP',
    sourceRecordId: 'TACO-318',
    nutritionPer100g: { calories: 189, proteinGrams: 32.0, carbsGrams: 0, fatGrams: 6.2, fiberGrams: 0 },
    dietaryProperties: { containsGluten: false, containsLactose: false, containsEgg: false, containsMeat: true, containsFish: false, containsSoy: false, strictGlutenFreeEligible: true },
    role: 'protein_primary',
    minGrams: 0,
    maxGrams: 320,
    typicalGrams: 150,
    mealAffinity: ['almoco', 'jantar'],
  },
  {
    id: 'bresaola',
    namesByLanguage: { 'pt-BR': 'Bresaola magra', 'it-IT': 'Bresaola della Valtellina', 'en-US': 'Lean bresaola' },
    aliases: ['bresaola'],
    source: 'USDA_FOODDATA_CENTRAL',
    sourceRecordId: 'USDA-bresaola',
    nutritionPer100g: { calories: 151, proteinGrams: 32.0, carbsGrams: 0, fatGrams: 2.6, fiberGrams: 0 },
    dietaryProperties: { containsGluten: false, containsLactose: false, containsEgg: false, containsMeat: true, containsFish: false, containsSoy: false, strictGlutenFreeEligible: true },
    role: 'protein_primary',
    minGrams: 0,
    maxGrams: 150,
    typicalGrams: 80,
    mealAffinity: ['lanche', 'almoco', 'jantar'],
  },
  {
    id: 'tilapia',
    namesByLanguage: { 'pt-BR': 'Filé de tilápia grelhado', 'it-IT': 'Filetto di tilapia', 'en-US': 'Grilled tilapia fillet' },
    aliases: ['tilapia', 'tilápia', 'peixe branco', 'pesce bianco'],
    source: 'USDA_FOODDATA_CENTRAL',
    sourceRecordId: '175177',
    nutritionPer100g: { calories: 128, proteinGrams: 26.2, carbsGrams: 0, fatGrams: 2.7, fiberGrams: 0 },
    dietaryProperties: { containsGluten: false, containsLactose: false, containsEgg: false, containsMeat: false, containsFish: true, containsSoy: false, strictGlutenFreeEligible: true },
    role: 'protein_primary',
    minGrams: 0,
    maxGrams: 360,
    typicalGrams: 160,
    mealAffinity: ['almoco', 'jantar'],
  },
  {
    id: 'salmon',
    namesByLanguage: { 'pt-BR': 'Salmão grelhado', 'it-IT': 'Salmone alla piastra', 'en-US': 'Grilled salmon' },
    aliases: ['salmao', 'salmão', 'salmone', 'salmon'],
    source: 'USDA_FOODDATA_CENTRAL',
    sourceRecordId: '175168',
    nutritionPer100g: { calories: 206, proteinGrams: 22.1, carbsGrams: 0, fatGrams: 12.4, fiberGrams: 0 },
    dietaryProperties: { containsGluten: false, containsLactose: false, containsEgg: false, containsMeat: false, containsFish: true, containsSoy: false, strictGlutenFreeEligible: true },
    role: 'protein_primary',
    minGrams: 0,
    maxGrams: 260,
    typicalGrams: 140,
    mealAffinity: ['almoco', 'jantar'],
  },
  {
    id: 'tuna',
    namesByLanguage: { 'pt-BR': 'Atum sólido em água', 'it-IT': 'Tonno al naturale', 'en-US': 'Canned tuna in water' },
    aliases: ['atum', 'tonno', 'tuna'],
    source: 'USDA_FOODDATA_CENTRAL',
    sourceRecordId: '171986',
    nutritionPer100g: { calories: 116, proteinGrams: 25.5, carbsGrams: 0, fatGrams: 0.8, fiberGrams: 0 },
    dietaryProperties: { containsGluten: false, containsLactose: false, containsEgg: false, containsMeat: false, containsFish: true, containsSoy: false, strictGlutenFreeEligible: true },
    role: 'protein_primary',
    minGrams: 0,
    maxGrams: 240,
    typicalGrams: 120,
    mealAffinity: ['almoco', 'lanche', 'jantar'],
  },
  {
    id: 'eggs',
    namesByLanguage: { 'pt-BR': 'Ovos inteiros cozidos/mexidos', 'it-IT': 'Uova intere', 'en-US': 'Whole eggs' },
    aliases: ['ovo', 'ovos', 'uovo', 'uova', 'egg', 'eggs'],
    source: 'USDA_FOODDATA_CENTRAL',
    sourceRecordId: '171287',
    nutritionPer100g: { calories: 143, proteinGrams: 12.6, carbsGrams: 0.7, fatGrams: 9.5, fiberGrams: 0 },
    dietaryProperties: { containsGluten: false, containsLactose: false, containsEgg: true, containsMeat: false, containsFish: false, containsSoy: false, strictGlutenFreeEligible: true },
    role: 'protein_primary',
    minGrams: 0,
    maxGrams: 250,
    typicalGrams: 120,
    mealAffinity: ['cafe', 'lanche', 'jantar'],
  },
  {
    id: 'tofu',
    namesByLanguage: { 'pt-BR': 'Tofu firme', 'it-IT': 'Tofu compatto', 'en-US': 'Firm tofu' },
    aliases: ['tofu', 'tofu firme', 'soja', 'soia', 'soy'],
    source: 'USDA_FOODDATA_CENTRAL',
    sourceRecordId: '172475',
    nutritionPer100g: { calories: 144, proteinGrams: 17.3, carbsGrams: 2.8, fatGrams: 8.7, fiberGrams: 2.3 },
    dietaryProperties: { containsGluten: false, containsLactose: false, containsEgg: false, containsMeat: false, containsFish: false, containsSoy: true, strictGlutenFreeEligible: true },
    role: 'protein_primary',
    minGrams: 0,
    maxGrams: 350,
    typicalGrams: 150,
    mealAffinity: ['almoco', 'jantar'],
  },
  {
    id: 'whey_isolate',
    namesByLanguage: { 'pt-BR': 'Whey isolado (zero lactose)', 'it-IT': 'Whey isolate (senza lattosio)', 'en-US': 'Whey protein isolate' },
    aliases: ['whey', 'whey isolado', 'proteina em po', 'protein powder'],
    source: 'USDA_FOODDATA_CENTRAL',
    sourceRecordId: 'USDA-whey-iso',
    nutritionPer100g: { calories: 375, proteinGrams: 85.0, carbsGrams: 3.5, fatGrams: 1.5, fiberGrams: 0 },
    dietaryProperties: { containsGluten: false, containsLactose: false, containsMilkProtein: true, containsEgg: false, containsMeat: false, containsFish: false, containsSoy: false, strictGlutenFreeEligible: true },
    role: 'protein_primary',
    minGrams: 0,
    maxGrams: 60,
    typicalGrams: 30,
    mealAffinity: ['cafe', 'lanche', 'pos_treino'],
  },
  {
    id: 'greek_yogurt',
    namesByLanguage: { 'pt-BR': 'Iogurte grego natural desnatado', 'it-IT': 'Yogurt greco 0%', 'en-US': 'Plain nonfat Greek yogurt' },
    aliases: ['iogurte', 'iogurte grego', 'yogurt greco', 'greek yogurt'],
    source: 'USDA_FOODDATA_CENTRAL',
    sourceRecordId: '170903',
    nutritionPer100g: { calories: 59, proteinGrams: 10.2, carbsGrams: 3.6, fatGrams: 0.4, fiberGrams: 0 },
    dietaryProperties: { containsGluten: false, containsLactose: true, containsMilkProtein: true, containsEgg: false, containsMeat: false, containsFish: false, containsSoy: false, strictGlutenFreeEligible: true },
    role: 'dairy',
    minGrams: 0,
    maxGrams: 300,
    typicalGrams: 170,
    mealAffinity: ['cafe', 'lanche'],
  },
  {
    id: 'soy_yogurt',
    namesByLanguage: { 'pt-BR': 'Iogurte vegetal de soja', 'it-IT': 'Yogurt di soia', 'en-US': 'Unsweetened soy yogurt' },
    aliases: ['iogurte de soja', 'iogurte vegetal', 'yogurt di soia', 'soy yogurt'],
    source: 'USDA_FOODDATA_CENTRAL',
    sourceRecordId: 'USDA-soy-yogurt',
    nutritionPer100g: { calories: 52, proteinGrams: 4.0, carbsGrams: 2.5, fatGrams: 2.3, fiberGrams: 0.6 },
    dietaryProperties: { containsGluten: false, containsLactose: false, containsMilkProtein: false, containsEgg: false, containsMeat: false, containsFish: false, containsSoy: true, strictGlutenFreeEligible: true },
    role: 'dairy',
    minGrams: 0,
    maxGrams: 250,
    typicalGrams: 150,
    mealAffinity: ['cafe', 'lanche'],
  },
  {
    id: 'cottage_cheese',
    namesByLanguage: { 'pt-BR': 'Queijo cottage light', 'it-IT': 'Fiocchi di latte', 'en-US': 'Low-fat cottage cheese' },
    aliases: ['cottage', 'queijo cottage', 'fiocchi di latte'],
    source: 'USDA_FOODDATA_CENTRAL',
    sourceRecordId: '173417',
    nutritionPer100g: { calories: 72, proteinGrams: 12.4, carbsGrams: 2.7, fatGrams: 1.0, fiberGrams: 0 },
    dietaryProperties: { containsGluten: false, containsLactose: true, containsMilkProtein: true, containsEgg: false, containsMeat: false, containsFish: false, containsSoy: false, strictGlutenFreeEligible: true },
    role: 'dairy',
    minGrams: 0,
    maxGrams: 200,
    typicalGrams: 100,
    mealAffinity: ['cafe', 'lanche'],
  },

  // CARBOHYDRATES & LEGUMES
  {
    id: 'rice',
    namesByLanguage: { 'pt-BR': 'Arroz branco cozido', 'it-IT': 'Riso bianco cotto', 'en-US': 'Cooked white rice' },
    aliases: ['arroz', 'arroz branco', 'riso', 'riso bianco', 'rice', 'white rice'],
    source: 'USDA_FOODDATA_CENTRAL',
    sourceRecordId: '169757',
    nutritionPer100g: { calories: 130, proteinGrams: 2.7, carbsGrams: 28.2, fatGrams: 0.3, fiberGrams: 0.4 },
    dietaryProperties: { containsGluten: false, containsLactose: false, containsEgg: false, containsMeat: false, containsFish: false, containsSoy: false, strictGlutenFreeEligible: true },
    role: 'carb_primary',
    minGrams: 0,
    maxGrams: 420,
    typicalGrams: 160,
    mealAffinity: ['almoco', 'jantar'],
  },
  {
    id: 'pasta',
    namesByLanguage: { 'pt-BR': 'Macarrão cozido al dente', 'it-IT': 'Pasta di semola cotta', 'en-US': 'Cooked pasta' },
    aliases: ['macarrao', 'macarrão', 'pasta', 'massa', 'spaghetti', 'penne'],
    source: 'USDA_FOODDATA_CENTRAL',
    sourceRecordId: '169737',
    nutritionPer100g: { calories: 158, proteinGrams: 5.8, carbsGrams: 30.9, fatGrams: 0.9, fiberGrams: 1.8 },
    dietaryProperties: { containsGluten: true, containsLactose: false, containsEgg: false, containsMeat: false, containsFish: false, containsSoy: false, strictGlutenFreeEligible: false },
    role: 'carb_primary',
    minGrams: 0,
    maxGrams: 350,
    typicalGrams: 150,
    mealAffinity: ['almoco', 'jantar'],
  },
  {
    id: 'polenta',
    namesByLanguage: { 'pt-BR': 'Polenta cozida', 'it-IT': 'Polenta cotta', 'en-US': 'Cooked polenta' },
    aliases: ['polenta', 'fuba', 'fubá', 'angu'],
    source: 'TACO_UNICAMP',
    sourceRecordId: 'TACO-69',
    nutritionPer100g: { calories: 70, proteinGrams: 1.6, carbsGrams: 15.2, fatGrams: 0.3, fiberGrams: 0.8 },
    dietaryProperties: { containsGluten: false, containsLactose: false, containsEgg: false, containsMeat: false, containsFish: false, containsSoy: false, strictGlutenFreeEligible: true },
    role: 'carb_primary',
    minGrams: 0,
    maxGrams: 450,
    typicalGrams: 220,
    mealAffinity: ['almoco', 'jantar'],
  },
  {
    id: 'potato',
    namesByLanguage: { 'pt-BR': 'Batata inglesa cozida', 'it-IT': 'Patate bollite', 'en-US': 'Boiled potato' },
    aliases: ['batata', 'batata inglesa', 'patata', 'patate', 'potato', 'potatoes'],
    source: 'USDA_FOODDATA_CENTRAL',
    sourceRecordId: '170030',
    nutritionPer100g: { calories: 87, proteinGrams: 1.9, carbsGrams: 20.1, fatGrams: 0.1, fiberGrams: 1.8 },
    dietaryProperties: { containsGluten: false, containsLactose: false, containsEgg: false, containsMeat: false, containsFish: false, containsSoy: false, strictGlutenFreeEligible: true },
    role: 'carb_primary',
    minGrams: 0,
    maxGrams: 450,
    typicalGrams: 220,
    mealAffinity: ['almoco', 'jantar'],
  },
  {
    id: 'sweet_potato',
    namesByLanguage: { 'pt-BR': 'Batata-doce cozida', 'it-IT': 'Patata dolce cotta', 'en-US': 'Cooked sweet potato' },
    aliases: ['batata doce', 'batata-doce', 'patata dolce', 'sweet potato'],
    source: 'USDA_FOODDATA_CENTRAL',
    sourceRecordId: '168484',
    nutritionPer100g: { calories: 76, proteinGrams: 1.4, carbsGrams: 17.7, fatGrams: 0.1, fiberGrams: 2.5 },
    dietaryProperties: { containsGluten: false, containsLactose: false, containsEgg: false, containsMeat: false, containsFish: false, containsSoy: false, strictGlutenFreeEligible: true },
    role: 'carb_primary',
    minGrams: 0,
    maxGrams: 420,
    typicalGrams: 200,
    mealAffinity: ['almoco', 'jantar', 'lanche'],
  },
  {
    id: 'cassava',
    namesByLanguage: { 'pt-BR': 'Mandioca cozida', 'it-IT': 'Manioca cotta', 'en-US': 'Cooked cassava' },
    aliases: ['mandioca', 'aipim', 'macaxeira', 'cassava', 'yuca'],
    source: 'TACO_UNICAMP',
    sourceRecordId: 'TACO-146',
    nutritionPer100g: { calories: 125, proteinGrams: 0.6, carbsGrams: 30.1, fatGrams: 0.3, fiberGrams: 1.6 },
    dietaryProperties: { containsGluten: false, containsLactose: false, containsEgg: false, containsMeat: false, containsFish: false, containsSoy: false, strictGlutenFreeEligible: true },
    role: 'carb_primary',
    minGrams: 0,
    maxGrams: 350,
    typicalGrams: 150,
    mealAffinity: ['almoco', 'jantar'],
  },
  {
    id: 'tapioca',
    namesByLanguage: { 'pt-BR': 'Goma de tapioca hidratada', 'it-IT': 'Tapioca', 'en-US': 'Tapioca starch' },
    aliases: ['tapioca', 'goma de tapioca'],
    source: 'TACO_UNICAMP',
    sourceRecordId: 'TACO-79',
    nutritionPer100g: { calories: 240, proteinGrams: 0.2, carbsGrams: 59.6, fatGrams: 0.0, fiberGrams: 0.4 },
    dietaryProperties: { containsGluten: false, containsLactose: false, containsEgg: false, containsMeat: false, containsFish: false, containsSoy: false, strictGlutenFreeEligible: true },
    role: 'carb_primary',
    minGrams: 0,
    maxGrams: 120,
    typicalGrams: 70,
    mealAffinity: ['cafe', 'lanche'],
  },
  {
    id: 'oats',
    namesByLanguage: { 'pt-BR': 'Aveia em flocos', 'it-IT': 'Fiocchi di avena', 'en-US': 'Rolled oats' },
    aliases: ['aveia', 'avena', 'oats', 'oatmeal'],
    source: 'USDA_FOODDATA_CENTRAL',
    sourceRecordId: '173904',
    nutritionPer100g: { calories: 389, proteinGrams: 16.9, carbsGrams: 66.3, fatGrams: 6.9, fiberGrams: 10.6 },
    dietaryProperties: { containsGluten: false, containsLactose: false, containsEgg: false, containsMeat: false, containsFish: false, containsSoy: false, strictGlutenFreeEligible: false },
    role: 'carb_primary',
    minGrams: 0,
    maxGrams: 120,
    typicalGrams: 55,
    mealAffinity: ['cafe', 'lanche'],
  },
  {
    id: 'whole_bread',
    namesByLanguage: { 'pt-BR': 'Pão integral', 'it-IT': 'Pane integrale', 'en-US': 'Whole-wheat bread' },
    aliases: ['pao', 'pão', 'pao integral', 'pane', 'pane integrale', 'bread'],
    source: 'USDA_FOODDATA_CENTRAL',
    sourceRecordId: '172688',
    nutritionPer100g: { calories: 252, proteinGrams: 12.5, carbsGrams: 42.7, fatGrams: 3.5, fiberGrams: 6.0 },
    dietaryProperties: { containsGluten: true, containsLactose: false, containsEgg: false, containsMeat: false, containsFish: false, containsSoy: false, strictGlutenFreeEligible: false },
    role: 'carb_primary',
    minGrams: 0,
    maxGrams: 140,
    typicalGrams: 60,
    mealAffinity: ['cafe', 'lanche'],
  },
  {
    id: 'beans',
    namesByLanguage: { 'pt-BR': 'Feijão carioca cozido', 'it-IT': 'Fagioli borlotti cotti', 'en-US': 'Cooked pinto beans' },
    aliases: ['feijao', 'feijão', 'fagioli', 'beans'],
    source: 'TACO_UNICAMP',
    sourceRecordId: 'TACO-541',
    nutritionPer100g: { calories: 76, proteinGrams: 4.8, carbsGrams: 13.6, fatGrams: 0.5, fiberGrams: 8.5 },
    dietaryProperties: { containsGluten: false, containsLactose: false, containsEgg: false, containsMeat: false, containsFish: false, containsSoy: false, strictGlutenFreeEligible: true },
    role: 'legume',
    minGrams: 0,
    maxGrams: 260,
    typicalGrams: 120,
    mealAffinity: ['almoco', 'jantar'],
  },
  {
    id: 'lentils',
    namesByLanguage: { 'pt-BR': 'Lentilha cozida', 'it-IT': 'Lenticchie cotte', 'en-US': 'Cooked lentils' },
    aliases: ['lentilha', 'lenticchie', 'lentils'],
    source: 'USDA_FOODDATA_CENTRAL',
    sourceRecordId: '172421',
    nutritionPer100g: { calories: 116, proteinGrams: 9.0, carbsGrams: 20.1, fatGrams: 0.4, fiberGrams: 7.9 },
    dietaryProperties: { containsGluten: false, containsLactose: false, containsEgg: false, containsMeat: false, containsFish: false, containsSoy: false, strictGlutenFreeEligible: true },
    role: 'legume',
    minGrams: 0,
    maxGrams: 260,
    typicalGrams: 130,
    mealAffinity: ['almoco', 'jantar'],
  },
  {
    id: 'chickpeas',
    namesByLanguage: { 'pt-BR': 'Grão-de-bico cozido', 'it-IT': 'Ceci cotti', 'en-US': 'Cooked chickpeas' },
    aliases: ['grao de bico', 'grão-de-bico', 'ceci', 'chickpeas'],
    source: 'USDA_FOODDATA_CENTRAL',
    sourceRecordId: '173757',
    nutritionPer100g: { calories: 164, proteinGrams: 8.9, carbsGrams: 27.4, fatGrams: 2.6, fiberGrams: 7.6 },
    dietaryProperties: { containsGluten: false, containsLactose: false, containsEgg: false, containsMeat: false, containsFish: false, containsSoy: false, strictGlutenFreeEligible: true },
    role: 'legume',
    minGrams: 0,
    maxGrams: 240,
    typicalGrams: 120,
    mealAffinity: ['almoco', 'jantar'],
  },

  // FRUITS, VEGETABLES & HEALTHY FATS
  {
    id: 'banana',
    namesByLanguage: { 'pt-BR': 'Banana prata', 'it-IT': 'Banana', 'en-US': 'Banana' },
    aliases: ['banana', 'banane'],
    source: 'USDA_FOODDATA_CENTRAL',
    sourceRecordId: '173944',
    nutritionPer100g: { calories: 89, proteinGrams: 1.1, carbsGrams: 22.8, fatGrams: 0.3, fiberGrams: 2.6 },
    dietaryProperties: { containsGluten: false, containsLactose: false, containsEgg: false, containsMeat: false, containsFish: false, containsSoy: false, strictGlutenFreeEligible: true },
    role: 'fruit',
    minGrams: 0,
    maxGrams: 220,
    typicalGrams: 110,
    mealAffinity: ['cafe', 'lanche', 'pos_treino'],
  },
  {
    id: 'apple',
    namesByLanguage: { 'pt-BR': 'Maçã fresca', 'it-IT': 'Mela', 'en-US': 'Apple' },
    aliases: ['maca', 'maçã', 'mela', 'apple'],
    source: 'USDA_FOODDATA_CENTRAL',
    sourceRecordId: '171688',
    nutritionPer100g: { calories: 52, proteinGrams: 0.3, carbsGrams: 13.8, fatGrams: 0.2, fiberGrams: 2.4 },
    dietaryProperties: { containsGluten: false, containsLactose: false, containsEgg: false, containsMeat: false, containsFish: false, containsSoy: false, strictGlutenFreeEligible: true },
    role: 'fruit',
    minGrams: 0,
    maxGrams: 260,
    typicalGrams: 140,
    mealAffinity: ['cafe', 'lanche'],
  },
  {
    id: 'broccoli',
    namesByLanguage: { 'pt-BR': 'Brócolis cozido no vapor', 'it-IT': 'Broccoli al vapore', 'en-US': 'Steamed broccoli' },
    aliases: ['brocolis', 'brócolis', 'broccoli', 'legumes', 'verdura'],
    source: 'USDA_FOODDATA_CENTRAL',
    sourceRecordId: '169967',
    nutritionPer100g: { calories: 35, proteinGrams: 2.4, carbsGrams: 7.2, fatGrams: 0.4, fiberGrams: 3.3 },
    dietaryProperties: { containsGluten: false, containsLactose: false, containsEgg: false, containsMeat: false, containsFish: false, containsSoy: false, strictGlutenFreeEligible: true },
    role: 'vegetable',
    minGrams: 60,
    maxGrams: 360,
    typicalGrams: 160,
    mealAffinity: ['almoco', 'jantar'],
  },
  {
    id: 'olive_oil',
    namesByLanguage: { 'pt-BR': 'Azeite de oliva extravirgem', 'it-IT': 'Olio extravergine di oliva', 'en-US': 'Extra-virgin olive oil' },
    aliases: ['azeite', 'azeite de oliva', 'olio', 'olio evo', 'olive oil'],
    source: 'USDA_FOODDATA_CENTRAL',
    sourceRecordId: '171413',
    nutritionPer100g: { calories: 884, proteinGrams: 0, carbsGrams: 0, fatGrams: 100.0, fiberGrams: 0 },
    dietaryProperties: { containsGluten: false, containsLactose: false, containsEgg: false, containsMeat: false, containsFish: false, containsSoy: false, strictGlutenFreeEligible: true },
    role: 'fat',
    minGrams: 0,
    maxGrams: 40,
    typicalGrams: 15,
    mealAffinity: ['almoco', 'jantar'],
  },
  {
    id: 'almonds',
    namesByLanguage: { 'pt-BR': 'Amêndoas naturais', 'it-IT': 'Mandorle naturali', 'en-US': 'Raw almonds' },
    aliases: ['amendoa', 'amêndoa', 'amendoas', 'amêndoas', 'mandorle', 'almonds', 'castanha'],
    source: 'USDA_FOODDATA_CENTRAL',
    sourceRecordId: '170567',
    nutritionPer100g: { calories: 579, proteinGrams: 21.2, carbsGrams: 21.6, fatGrams: 49.9, fiberGrams: 12.5 },
    dietaryProperties: { containsGluten: false, containsLactose: false, containsMilkProtein: false, containsEgg: false, containsMeat: false, containsFish: false, containsSoy: false, containsTreeNuts: true, strictGlutenFreeEligible: true },
    role: 'fat',
    minGrams: 0,
    maxGrams: 45,
    typicalGrams: 20,
    mealAffinity: ['cafe', 'lanche'],
  },
];

// =========================================================================
/** Catálogo unificado oficial: os 29 itens curados do GUTO + a base
 *  alimentar completa importada do OpenNutrition (USDA, CC0) já convertida
 *  por scripts/import-usda-catalog.mjs. Uma única verdade alimentar: todo
 *  consumidor (LP HiGHS, planos, substituições, validações) lê daqui. */
const IMPORTED_FOOD_IDS: ReadonlySet<string> = new Set(
  IMPORTED_FOOD_CATALOG.map((f) => f.id),
);

export const UNIFIED_FOOD_CATALOG: readonly UnifiedFoodItem[] = [
  ...CURATED_UNIFIED_FOOD_CATALOG,
  ...IMPORTED_FOOD_CATALOG,
];

// TARGET POLICY V2 (MIFFLIN-ST JEOR + FREQUENCY FACTORS + FLOORS)
// =========================================================================

const ACTIVITY_BY_FREQUENCY: Record<number, number> = {
  0: 1.2,
  1: 1.35,
  2: 1.35,
  3: 1.45,
  4: 1.55,
  5: 1.6,
  6: 1.65,
  7: 1.7,
};

export interface NutritionRange {
  min: number;
  target: number;
  max: number;
}

export interface NutritionTargetEnvelope {
  bmr: number;
  activityFactor: number;
  tdee: number;
  calories: NutritionRange;
  proteinGrams: NutritionRange;
  fatGrams: NutritionRange;
  carbsGrams: NutritionRange;
  fiberGrams: { min: number; target: number };
}

export function calculateNutritionTargetV2(params: {
  sex: BiologicalSex;
  age: number;
  weightKg: number;
  heightCm: number;
  weeklyFrequency: number;
  objective: FitnessObjective;
}): NutritionTargetEnvelope {
  const bmr = Math.round(
    10 * params.weightKg + 6.25 * params.heightCm - 5 * params.age + (params.sex === 'feminino' ? -161 : 5),
  );
  const safeFreq = Math.max(0, Math.min(7, Math.round(params.weeklyFrequency)));
  const activityFactor = ACTIVITY_BY_FREQUENCY[safeFreq] ?? 1.45;
  const tdee = Math.round(bmr * activityFactor);

  const adjRate =
    params.objective === 'hipertrofia'
      ? 0.08
      : params.objective === 'definicao'
        ? -0.15
        : params.objective === 'performance'
          ? 0.05
          : 0;
  const floor = params.sex === 'feminino' ? 1200 : 1500;
  const targetCalories = Math.max(floor, Math.round(tdee * (1 + adjRate)));

  const proteinPerKg = params.objective === 'hipertrofia' || params.objective === 'definicao' ? 1.85 : 1.6;
  const pTarget = Math.round(params.weightKg * proteinPerKg);
  const fTarget = Math.round(params.weightKg * 0.8);
  const cTarget = Math.max(50, Math.round((targetCalories - pTarget * 4 - fTarget * 9) / 4));
  const fiberMin = params.sex === 'feminino' ? 22 : 26;

  return {
    bmr,
    activityFactor,
    tdee,
    calories: {
      min: Math.max(floor, Math.round(targetCalories * 0.94)),
      target: targetCalories,
      max: Math.round(targetCalories * 1.06),
    },
    proteinGrams: {
      min: Math.round(pTarget * 0.9),
      target: pTarget,
      max: Math.round(pTarget * 1.15),
    },
    fatGrams: {
      min: Math.round(fTarget * 0.8),
      target: fTarget,
      max: Math.round(fTarget * 1.2),
    },
    carbsGrams: {
      min: Math.max(30, Math.round(cTarget * 0.85)),
      target: cTarget,
      max: Math.round(cTarget * 1.15),
    },
    fiberGrams: { min: fiberMin, target: fiberMin + 4 },
  };
}

// =========================================================================
// RESTRICTION & EXCLUSION FILTERING (RESPECTS FOOD_CONSTRAINT & FOOD_EXCLUSION)
// =========================================================================

export function filterUnifiedCatalogByFacts(
  foods: readonly UnifiedFoodItem[],
  restrictionsAndExclusions: readonly string[],
): UnifiedFoodItem[] {
  const joined = normalizeText(restrictionsAndExclusions.join(' | '));
  if (!joined) return [...foods];

  const isVegan = /\b(vegan|vegano|vegana|100% vegetal|plant based)\b/.test(joined);
  const isVegetarian = /\b(vegetarian|vegetariano|vegetariana)\b/.test(joined);
  // STRICT DISTINCTION:
  // - milkProteinFree (leite, milk, latte, milk_protein, dairy, laticinios, caseina, whey, vegan):
  //   blocks ALL dairy proteins INCLUDING whey_isolate (zero lactose)!
  // - lactoseFree (lactose, lattosio):
  //   blocks ONLY containsLactose (so whey_isolate zero-lactose remains safe for lactose intolerance!).
  const milkProteinFree =
    isVegan ||
    /\b(milk_protein|milk protein|proteina do leite|proteinas do leite|proteine del latte|caseina|casein|whey|leite|latte|dairy|laticinio|laticinios|latticini|milk|queijo|formaggio|cheese|iogurte|yogurt|manteiga|butter)\b/.test(
      joined,
    );
  const lactoseFree =
    milkProteinFree || /\b(lactose|lattosio|sem lactose|senza lattosio|lactose[- ]free)\b/.test(joined);
  const glutenFree = /\b(gluten|glutine|celiac|celiaco|celiaca|trigo|wheat)\b/.test(joined);
  const noEgg = isVegan || /\b(ovo|ovos|uovo|uova|egg|eggs)\b/.test(joined);
  const noMeat = isVegan || isVegetarian || /\b(sem carne|no meat|senza carne)\b/.test(joined);
  const noFish =
    isVegan || isVegetarian || /\b(peixe|peixes|pesce|fish)\b/.test(joined);
  const soyFree = /\b(soja|soia|soy|tofu)\b/.test(joined);
  const noPeanut = /\b(amendoim|peanut|peanuts|arachidi|arachide)\b/.test(joined);
  const noTreeNuts = /\b(tree_nut|tree nut|oleaginosas|castanha|castanhas|amendoa|amendoas|nozes|almond|almonds|mandorle|walnut|nuts)\b/.test(joined);
  const noShellfish = /\b(shellfish|frutos do mar|camarao|shrimp|crostacei|marisco)\b/.test(joined);
  const noRedMeat = /\b(red_meat|carne vermelha|carne bovina|boi|patinho|manzo|beef|red meat|bresaola)\b/.test(joined);

  // FAIL-CLOSED DE ALÉRGENOS (NÃO COMO): a base importada (USDA via
  // OpenNutrition) NÃO traz dado de alérgeno na fonte — as propriedades
  // dietéticas dos importados são inferidas por nome/categoria, ou seja,
  // AUSÊNCIA DE INFORMAÇÃO, não prova de segurança. Para perfil com
  // alergia clínica ativa (classes de alto risco amendoim/oleaginosas/
  // frutos do mar, ou declaração explícita de alergia em qualquer classe),
  // alimento importado NÃO é admitido: só entra o que tem propriedade
  // verificada no catálogo curado. Sem alergia registrada, os importados
  // seguem disponíveis normalmente.
  const explicitAllergyDeclaration = /\b(alergia|allergia|allergy|allergie)\b/.test(joined);
  // Classes de alto risco declaradas como CLASSE (categoria estruturada ou
  // o proprio nome do alergeno), nao a exclusao nominal de um alimento
  // especifico (ex.: excluir 'Amendoas naturais' do plano nao bloqueia a
  // base importada; alergia a oleaginosas, sim).
  const peanutClassDeclared = /\b(amendoim|peanut|peanuts|arachidi|arachide)\b/.test(joined);
  const treeNutClassDeclared = /\b(tree_nut|tree nuts?|oleaginosas|oleaginosa)\b/.test(joined);
  const shellfishClassDeclared = /\b(shellfish|frutos do mar|crostacei|crustaceos|marisco)\b/.test(joined);
  const highRiskAllergenActive =
    peanutClassDeclared || treeNutClassDeclared || shellfishClassDeclared;
  const anyAllergenClassActive =
    highRiskAllergenActive || noPeanut || noTreeNuts || noShellfish ||
    noEgg || soyFree || milkProteinFree || noFish;
  const blockImportedForAllergy =
    highRiskAllergenActive || (explicitAllergyDeclaration && anyAllergenClassActive);
  const noPoultry = /\b(poultry|frango|pollo|chicken|peru|turkey)\b/.test(joined);

  return foods.filter((food) => {
    if (blockImportedForAllergy && IMPORTED_FOOD_IDS.has(food.id)) return false;
    const dp = food.dietaryProperties;
    if (milkProteinFree && (dp.containsMilkProtein || dp.containsLactose)) return false;
    if (lactoseFree && dp.containsLactose) return false;
    if (glutenFree && !dp.strictGlutenFreeEligible) return false;
    if (noEgg && dp.containsEgg) return false;
    if (noMeat && dp.containsMeat) return false;
    if (noFish && dp.containsFish) return false;
    if (soyFree && dp.containsSoy) return false;
    if (noPeanut && dp.containsPeanut) return false;
    if (noTreeNuts && dp.containsTreeNuts) return false;
    if (noShellfish && dp.containsShellfish) return false;

    const foodBlob = normalizeText(
      [food.id.replace(/_/g, ' '), ...Object.values(food.namesByLanguage), ...food.aliases].join(' '),
    );
    if (noPeanut && /\b(amendoim|peanut|arachidi)\b/.test(foodBlob)) return false;
    if (noTreeNuts && /\b(amendoa|amendoas|almond|mandorle|castanha|nozes|nuts)\b/.test(foodBlob)) return false;
    if (noShellfish && /\b(camarao|shrimp|marisco|shellfish|lula|polvo|lagosta)\b/.test(foodBlob)) return false;
    if (noRedMeat && (food.id === 'lean_beef' || food.id === 'bresaola')) return false;
    if (noPoultry && food.id === 'chicken_breast') return false;

    // Exact named food exclusion with safe word-boundary matching (supports 3-letter tokens like ovo, pao, mel, uva)
    const tokens = [
      food.id.replace(/_/g, ' '),
      ...Object.values(food.namesByLanguage),
      ...food.aliases,
    ].map((t) => normalizeText(t));

    for (const raw of restrictionsAndExclusions) {
      const rNorm = normalizeText(raw);
      if (!rNorm) continue;
      for (const tok of tokens) {
        if (tok.length < 3) continue;
        const escaped = tok.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        if (new RegExp(`(^|\\s)${escaped}(\\s|$)`).test(rNorm)) {
          return false;
        }
      }
    }
    return true;
  });
}

export interface DietRestrictionViolation {
  slotLabel: string;
  foodName: string;
  foodKey: string;
  restrictedToken: string;
  reason: string;
}

function findViolatedRestrictionToken(
  food: UnifiedFoodItem,
  restrictionsAndExclusions: readonly string[],
): string {
  const matched: string[] = [];
  for (const token of restrictionsAndExclusions) {
    if (!token.trim()) continue;
    if (filterUnifiedCatalogByFacts([food], [token]).length === 0) {
      matched.push(token.trim());
    }
  }
  return matched.length > 0 ? matched.join(', ') : (restrictionsAndExclusions[0] ?? food.id);
}

/**
 * Deterministic FAIL-CLOSED hard-guard for ALL diet paths (GUTO HiGHS, substitution,
 * regeneration, proposal commit, AND professional/collaboration prescription saves).
 *
 * Security invariants:
 * 1. Never lets a confirmed allergy/intolerance/restriction slip into any official diet.
 * 2. Distinguishes milk_protein/leite (blocks whey_isolate) vs lactose intolerance (allows whey_isolate).
 * 3. FAIL-CLOSED: When active restrictions exist, ANY food whose composition is NOT verified
 *    in UNIFIED_FOOD_CATALOG is REJECTED instead of silently approved by lack of keyword match!
 */
const VERIFIED_LEGACY_FOOD_KEY_TO_UNIFIED_ID: Readonly<Record<string, string>> = {
  arroz_cozido: 'rice',
  polenta_cozida: 'polenta',
  batata_doce_cozida: 'sweet_potato',
  batata_inglesa_cozida: 'potato',
  mandioca_cozida: 'cassava',
  macarrao_cozido: 'pasta',
  pao_fermentacao_natural: 'whole_bread',
  aveia_flocos: 'oats',
  feijao_cozido: 'beans',
  lentilha_cozida: 'lentils',
  frango_grelhado: 'chicken_breast',
  patinho_grelhado: 'lean_beef',
  tilapia_grelhada: 'tilapia',
  salmao_grelhado: 'salmon',
  atum_natural: 'tuna',
  ovos_inteiros: 'eggs',
  tofu_firme: 'tofu',
  iogurte_grego: 'greek_yogurt',
  ricota_fresca: 'cottage_cheese',
  whey_isolado: 'whey_isolate',
  banana_prata: 'banana',
  brocolis_cozido: 'broccoli',
};

export function validateDietPlanAgainstRestrictions(
  slots: readonly PrescribedMealSlot[],
  restrictionsAndExclusions: readonly string[],
): { valid: boolean; violations: DietRestrictionViolation[] } {
  if (!restrictionsAndExclusions.length) {
    return { valid: true, violations: [] };
  }

  const eligibleIds = new Set(
    filterUnifiedCatalogByFacts(UNIFIED_FOOD_CATALOG, restrictionsAndExclusions).map((f) => f.id),
  );
  const catalogById = new Map(UNIFIED_FOOD_CATALOG.map((f) => [f.id, f]));
  const violations: DietRestrictionViolation[] = [];

  for (const slot of slots) {
    for (const item of slot.items) {
      const resolvedId =
        VERIFIED_LEGACY_FOOD_KEY_TO_UNIFIED_ID[item.foodKey] ?? item.foodKey;
      const catalogItem = catalogById.get(resolvedId);
      if (!catalogItem) {
        // FAIL-CLOSED: never approve food of unknown/unverified composition when restrictions are active!
        violations.push({
          slotLabel: slot.label,
          foodName: item.name,
          foodKey: item.foodKey,
          restrictedToken: item.foodKey || item.name,
          reason: `Composição alergênica não verificada para "${item.name}" (${item.foodKey}). Com restrições alimentares ativas, alimentos fora do catálogo oficial verificado não podem ser aprovados (fail-closed).`,
        });
        continue;
      }

      if (!eligibleIds.has(catalogItem.id)) {
        const restrictedToken = findViolatedRestrictionToken(catalogItem, restrictionsAndExclusions);
        violations.push({
          slotLabel: slot.label,
          foodName: item.name,
          foodKey: item.foodKey,
          restrictedToken,
          reason: `"${item.name}" viola restrição/exclusão alimentar confirmada do aluno (${restrictedToken}).`,
        });
      }
    }
  }

  return { valid: violations.length === 0, violations };
}

// =========================================================================
// HIGHS WASM LP SOLVER (INITIAL & REOPTIMIZE + 5G BOUNDED ROUNDING REPAIR)
// =========================================================================

export type HighsOptimizationMode = 'INITIAL' | 'REOPTIMIZE';

export interface HighsSolveInput {
  mode: HighsOptimizationMode;
  foods: readonly UnifiedFoodItem[];
  target: {
    calories: { min: number; target: number; max: number };
    proteinGrams: { min: number; target: number; max: number };
    fatGrams: { min: number; target: number; max: number };
    carbsGrams: { min: number; target: number; max: number };
    fiberGrams?: { min: number };
  };
  previousGrams?: Record<string, number>;
  unavailableFoodIds?: readonly string[];
  roundingStepGrams?: number;
}

export interface HighsSolveResult {
  status: 'OPTIMAL' | 'FEASIBLE' | 'INFEASIBLE' | 'ERROR';
  foods: Array<{ foodId: string; grams: number; item: UnifiedFoodItem }>;
  totals: {
    calories: number;
    proteinGrams: number;
    carbsGrams: number;
    fatGrams: number;
    fiberGrams: number;
  };
  durationMs: number;
  message?: string;
}

let cachedHighsPromise: Promise<Awaited<ReturnType<typeof loadHighs>>> | null = null;
function getHighsInstance() {
  if (!cachedHighsPromise) {
    cachedHighsPromise = import(/* webpackIgnore: true */ 'highs').then((mod) => {
      const loader =
        (mod as unknown as { default?: typeof loadHighs }).default ??
        (mod as unknown as typeof loadHighs);
      return loader();
    });
  }
  return cachedHighsPromise;
}

const fmt = (n: number) => {
  if (!Number.isFinite(n)) return '0';
  const r = Number(n.toFixed(10));
  return r === 0 ? '0' : String(r);
};

function computeTotals(foods: readonly UnifiedFoodItem[], gramsMap: Map<string, number>) {
  let calories = 0;
  let proteinGrams = 0;
  let carbsGrams = 0;
  let fatGrams = 0;
  let fiberGrams = 0;
  for (const f of foods) {
    const factor = (gramsMap.get(f.id) ?? 0) / 100;
    calories += f.nutritionPer100g.calories * factor;
    proteinGrams += f.nutritionPer100g.proteinGrams * factor;
    carbsGrams += f.nutritionPer100g.carbsGrams * factor;
    fatGrams += f.nutritionPer100g.fatGrams * factor;
    fiberGrams += f.nutritionPer100g.fiberGrams * factor;
  }
  return {
    calories: Math.round(calories),
    proteinGrams: Math.round(proteinGrams),
    carbsGrams: Math.round(carbsGrams),
    fatGrams: Math.round(fatGrams),
    fiberGrams: Math.round(fiberGrams),
  };
}

function buildLpProblem(input: HighsSolveInput): string {
  const unavailable = new Set(input.unavailableFoodIds ?? []);
  const active = input.foods.filter((f) => !unavailable.has(f.id));
  const inactive = input.foods.filter((f) => unavailable.has(f.id));
  const { target, mode } = input;

  const lines: string[] = ['Minimize'];

  if (mode === 'INITIAL') {
    const calScale = 1 / Math.max(100, target.calories.target);
    const pScale = 1.4 / Math.max(20, target.proteinGrams.target);
    const fScale = 1.0 / Math.max(15, target.fatGrams.target);
    const cScale = 1.0 / Math.max(30, target.carbsGrams.target);
    const terms = [
      `${fmt(calScale)} dev_cal`,
      `${fmt(pScale)} dev_pro`,
      `${fmt(fScale)} dev_fat`,
      `${fmt(cScale)} dev_car`,
    ];
    for (const f of active) {
      terms.push(`${fmt(0.0008)} p_${f.id}`);
    }
    lines.push(`  obj: ${terms.join(' + ')}`);
  } else {
    // REOPTIMIZE: minimize weighted movement away from previous grams while hitting remaining targets
    const calScale = 0.8 / Math.max(100, target.calories.target);
    const pScale = 1.2 / Math.max(20, target.proteinGrams.target);
    const terms = [`${fmt(calScale)} dev_cal`, `${fmt(pScale)} dev_pro`];
    for (const f of active) {
      terms.push(`${fmt(0.004)} d_${f.id}`);
    }
    lines.push(`  obj: ${terms.join(' + ')}`);
  }

  lines.push('Subject To');

  const linearExpr = (key: keyof UnifiedFoodItem['nutritionPer100g']) =>
    active.map((f) => `${fmt(f.nutritionPer100g[key] / 100)} ${f.id}`).join(' + ') || '0';

  // Hard nutrient envelopes
  const calExpr = linearExpr('calories');
  const proExpr = linearExpr('proteinGrams');
  const fatExpr = linearExpr('fatGrams');
  const carExpr = linearExpr('carbsGrams');
  const fibExpr = linearExpr('fiberGrams');

  lines.push(`  cal_min: ${calExpr} >= ${fmt(target.calories.min)}`);
  lines.push(`  cal_max: ${calExpr} <= ${fmt(target.calories.max)}`);
  lines.push(`  pro_min: ${proExpr} >= ${fmt(target.proteinGrams.min)}`);
  lines.push(`  pro_max: ${proExpr} <= ${fmt(target.proteinGrams.max)}`);
  lines.push(`  fat_min: ${fatExpr} >= ${fmt(target.fatGrams.min)}`);
  lines.push(`  fat_max: ${fatExpr} <= ${fmt(target.fatGrams.max)}`);
  lines.push(`  car_min: ${carExpr} >= ${fmt(target.carbsGrams.min)}`);
  lines.push(`  car_max: ${carExpr} <= ${fmt(target.carbsGrams.max)}`);
  if (target.fiberGrams && target.fiberGrams.min > 0) {
    lines.push(`  fib_min: ${fibExpr} >= ${fmt(target.fiberGrams.min)}`);
  }

  // Absolute deviation linking constraints
  lines.push(`  dev_cal_pos: ${calExpr} - dev_cal <= ${fmt(target.calories.target)}`);
  lines.push(`  dev_cal_neg: ${calExpr} + dev_cal >= ${fmt(target.calories.target)}`);
  lines.push(`  dev_pro_pos: ${proExpr} - dev_pro <= ${fmt(target.proteinGrams.target)}`);
  lines.push(`  dev_pro_neg: ${proExpr} + dev_pro >= ${fmt(target.proteinGrams.target)}`);

  if (mode === 'INITIAL') {
    lines.push(`  dev_fat_pos: ${fatExpr} - dev_fat <= ${fmt(target.fatGrams.target)}`);
    lines.push(`  dev_fat_neg: ${fatExpr} + dev_fat >= ${fmt(target.fatGrams.target)}`);
    lines.push(`  dev_car_pos: ${carExpr} - dev_car <= ${fmt(target.carbsGrams.target)}`);
    lines.push(`  dev_car_neg: ${carExpr} + dev_car >= ${fmt(target.carbsGrams.target)}`);
    for (const f of active) {
      lines.push(`  p_pos_${f.id}: ${f.id} - p_${f.id} <= ${fmt(f.typicalGrams)}`);
      lines.push(`  p_neg_${f.id}: ${f.id} + p_${f.id} >= ${fmt(f.typicalGrams)}`);
    }
  } else {
    const prev = input.previousGrams ?? {};
    for (const f of active) {
      const base = prev[f.id] ?? f.typicalGrams;
      lines.push(`  d_pos_${f.id}: ${f.id} - d_${f.id} <= ${fmt(base)}`);
      lines.push(`  d_neg_${f.id}: ${f.id} + d_${f.id} >= ${fmt(base)}`);
    }
  }

  lines.push('Bounds');
  for (const f of active) {
    lines.push(`  ${fmt(f.minGrams)} <= ${f.id} <= ${fmt(f.maxGrams)}`);
  }
  for (const f of inactive) {
    lines.push(`  0 <= ${f.id} <= 0`);
  }
  lines.push('  0 <= dev_cal');
  lines.push('  0 <= dev_pro');
  if (mode === 'INITIAL') {
    lines.push('  0 <= dev_fat');
    lines.push('  0 <= dev_car');
    for (const f of active) lines.push(`  0 <= p_${f.id}`);
  } else {
    for (const f of active) lines.push(`  0 <= d_${f.id}`);
  }
  lines.push('End');
  return lines.join('\n');
}

export interface RelaxedMacroNote {
  macro: 'calories' | 'proteinGrams' | 'carbsGrams' | 'fatGrams';
  target: number;
  minAllowed: number;
  maxAllowed: number;
  achieved: number;
  reason: string;
}

function auditPostRoundingMacros(
  target: HighsSolveInput['target'],
  totals: HighsSolveResult['totals'],
): { relaxedMacros: RelaxedMacroNote[]; withinStrictEnvelope: boolean; calorieErrorPct: number } {
  const relaxedMacros: RelaxedMacroNote[] = [];
  const check = (
    macro: RelaxedMacroNote['macro'],
    bounds: { min: number; target: number; max: number },
    achieved: number,
    label: string,
  ) => {
    if (achieved < bounds.min) {
      relaxedMacros.push({
        macro,
        target: bounds.target,
        minAllowed: bounds.min,
        maxAllowed: bounds.max,
        achieved,
        reason: `${label} após arredondamento de 5g ficou abaixo do mínimo estrito (${achieved} vs mín ${bounds.min}).`,
      });
    } else if (achieved > bounds.max) {
      relaxedMacros.push({
        macro,
        target: bounds.target,
        minAllowed: bounds.min,
        maxAllowed: bounds.max,
        achieved,
        reason: `${label} flexibilizada acima do teto estrito (${achieved} vs máx ${bounds.max}) para manter viabilidade real dos demais macros.`,
      });
    }
  };

  check('calories', target.calories, totals.calories, 'Calorias (kcal)');
  check('proteinGrams', target.proteinGrams, totals.proteinGrams, 'Proteína (g)');
  check('carbsGrams', target.carbsGrams, totals.carbsGrams, 'Carboidratos (g)');
  check('fatGrams', target.fatGrams, totals.fatGrams, 'Gordura (g)');

  const calorieErrorPct =
    target.calories.target > 0
      ? Math.abs(totals.calories - target.calories.target) / target.calories.target
      : 0;

  return {
    relaxedMacros,
    withinStrictEnvelope: relaxedMacros.length === 0,
    calorieErrorPct: Number((calorieErrorPct * 100).toFixed(1)),
  };
}

function buildSoftSlackLpProblem(input: HighsSolveInput): string {
  const unavailable = new Set(input.unavailableFoodIds ?? []);
  const active = input.foods.filter((f) => !unavailable.has(f.id));
  const inactive = input.foods.filter((f) => unavailable.has(f.id));
  const { target } = input;

  const lines: string[] = ['Minimize'];
  // Normalized percentage-deviation weights:
  // Calories and protein are strongly protected so a tight fat budget (after a high-fat off-plan meal)
  // NEVER starves the user of 500+ kcal just to save 3g of fat.
  const calW = 24 / Math.max(200, target.calories.target);
  const proW = 28 / Math.max(25, target.proteinGrams.target);
  const carW = 10 / Math.max(30, target.carbsGrams.target);
  const fatLoW = 2 / Math.max(25, target.fatGrams.target);
  const fatHiW = 4 / Math.max(30, target.fatGrams.target);

  const terms = [
    `${fmt(calW)} s_cal_lo`,
    `${fmt(calW)} s_cal_hi`,
    `${fmt(proW)} s_pro_lo`,
    `${fmt(proW)} s_pro_hi`,
    `${fmt(carW)} s_car_lo`,
    `${fmt(carW)} s_car_hi`,
    `${fmt(fatLoW)} s_fat_lo`,
    `${fmt(fatHiW)} s_fat_hi`,
  ];
  for (const f of active) {
    terms.push(`${fmt(0.0002)} p_${f.id}`);
  }
  lines.push(`  obj: ${terms.join(' + ')}`);

  lines.push('Subject To');
  const linearExpr = (key: keyof UnifiedFoodItem['nutritionPer100g']) =>
    active.map((f) => `${fmt(f.nutritionPer100g[key] / 100)} ${f.id}`).join(' + ') || '0';

  const calExpr = linearExpr('calories');
  const proExpr = linearExpr('proteinGrams');
  const fatExpr = linearExpr('fatGrams');
  const carExpr = linearExpr('carbsGrams');

  lines.push(`  soft_cal_lo: ${calExpr} + s_cal_lo >= ${fmt(target.calories.min)}`);
  lines.push(`  soft_cal_hi: ${calExpr} - s_cal_hi <= ${fmt(target.calories.max)}`);
  lines.push(`  soft_pro_lo: ${proExpr} + s_pro_lo >= ${fmt(target.proteinGrams.min)}`);
  lines.push(`  soft_pro_hi: ${proExpr} - s_pro_hi <= ${fmt(target.proteinGrams.max)}`);
  lines.push(`  soft_car_lo: ${carExpr} + s_car_lo >= ${fmt(target.carbsGrams.min)}`);
  lines.push(`  soft_car_hi: ${carExpr} - s_car_hi <= ${fmt(target.carbsGrams.max)}`);
  lines.push(`  soft_fat_lo: ${fatExpr} + s_fat_lo >= ${fmt(target.fatGrams.min)}`);
  lines.push(`  soft_fat_hi: ${fatExpr} - s_fat_hi <= ${fmt(target.fatGrams.max)}`);

  for (const f of active) {
    lines.push(`  p_pos_${f.id}: ${f.id} - p_${f.id} <= ${fmt(f.typicalGrams)}`);
    lines.push(`  p_neg_${f.id}: ${f.id} + p_${f.id} >= ${fmt(f.typicalGrams)}`);
  }

  lines.push('Bounds');
  for (const f of active) {
    lines.push(`  ${fmt(f.minGrams)} <= ${f.id} <= ${fmt(f.maxGrams)}`);
  }
  for (const f of inactive) {
    lines.push(`  0 <= ${f.id} <= 0`);
  }
  for (const s of ['s_cal_lo', 's_cal_hi', 's_pro_lo', 's_pro_hi', 's_car_lo', 's_car_hi', 's_fat_lo', 's_fat_hi']) {
    lines.push(`  0 <= ${s}`);
  }
  for (const f of active) {
    lines.push(`  0 <= p_${f.id}`);
  }
  lines.push('End');
  return lines.join('\n');
}

/**
 * Solves the nutrition LP deterministically using HiGHS WASM and rounds portions to practical
 * culinary steps (default 5g) while validating post-rounding totals honestly.
 */
export async function solveNutritionWithHighs(input: HighsSolveInput): Promise<
  HighsSolveResult & {
    relaxedMacros?: RelaxedMacroNote[];
    calorieErrorPct?: number;
    solverStage?: 'strict_lp' | 'relaxed_envelope_lp' | 'soft_slack_lp' | 'infeasible';
  }
> {
  const t0 = Date.now();
  const step = input.roundingStepGrams ?? 5;
  if (input.foods.length === 0) {
    return {
      status: 'INFEASIBLE',
      foods: [],
      totals: { calories: 0, proteinGrams: 0, carbsGrams: 0, fatGrams: 0, fiberGrams: 0 },
      durationMs: Date.now() - t0,
      solverStage: 'infeasible',
      relaxedMacros: [],
      calorieErrorPct: 100,
      message: 'Nenhum alimento elegível após aplicar restrições.',
    };
  }

  const finalize = (
    columns: Record<string, { Primal?: number }>,
    status: 'OPTIMAL' | 'FEASIBLE',
    solverStage: 'strict_lp' | 'relaxed_envelope_lp' | 'soft_slack_lp',
    extraNote?: string,
  ) => {
    const rounded = extractRoundedResult(input.foods, columns, step, Date.now() - t0, status);
    const audit = auditPostRoundingMacros(input.target, rounded.totals);
    if (rounded.foods.length === 0 || audit.calorieErrorPct > 25) {
      return {
        ...rounded,
        status: 'INFEASIBLE' as const,
        solverStage: 'infeasible' as const,
        relaxedMacros: audit.relaxedMacros,
        calorieErrorPct: audit.calorieErrorPct,
        message: `Solução pós-arredondamento inviável: desvio calórico de ${audit.calorieErrorPct}% (${rounded.totals.calories} kcal vs alvo ${input.target.calories.target} kcal).`,
      };
    }
    return {
      ...rounded,
      status: audit.withinStrictEnvelope ? status : ('FEASIBLE' as const),
      solverStage,
      relaxedMacros: audit.relaxedMacros,
      calorieErrorPct: audit.calorieErrorPct,
      message:
        extraNote ??
        (audit.relaxedMacros.length > 0
          ? `Metas flexibilizadas: ${audit.relaxedMacros.map((r) => r.macro).join(', ')}.`
          : undefined),
    };
  };

  try {
    const highs = await getHighsInstance();
    const lp = buildLpProblem(input);
    const solution = highs.solve(lp);

    if (solution.Status === 'Optimal') {
      return finalize(solution.Columns, 'OPTIMAL', 'strict_lp');
    }

    const relaxedLp = buildLpProblem({
      ...input,
      target: {
        calories: {
          min: Math.max(0, Math.round(input.target.calories.min * 0.88)),
          target: input.target.calories.target,
          max: Math.round(input.target.calories.max * 1.12),
        },
        proteinGrams: {
          min: Math.max(0, Math.round(input.target.proteinGrams.min * 0.88)),
          target: input.target.proteinGrams.target,
          max: Math.round(input.target.proteinGrams.max * 1.15),
        },
        fatGrams: {
          min: Math.max(0, Math.round(input.target.fatGrams.min * 0.7)),
          target: input.target.fatGrams.target,
          max: Math.round(input.target.fatGrams.max * 1.25),
        },
        carbsGrams: {
          min: Math.max(0, Math.round(input.target.carbsGrams.min * 0.8)),
          target: input.target.carbsGrams.target,
          max: Math.round(input.target.carbsGrams.max * 1.18),
        },
        fiberGrams: undefined,
      },
    });
    const relaxedSol = highs.solve(relaxedLp);
    if (relaxedSol.Status === 'Optimal') {
      return finalize(relaxedSol.Columns, 'FEASIBLE', 'relaxed_envelope_lp');
    }

    const softLp = buildSoftSlackLpProblem(input);
    const softSol = highs.solve(softLp);
    if (softSol.Status === 'Optimal') {
      return finalize(
        softSol.Columns,
        'FEASIBLE',
        'soft_slack_lp',
        'Solução via HiGHS soft-slack priorizando calorias e proteína com flexibilização explícita das metas mais restritas.',
      );
    }

    return {
      status: 'INFEASIBLE',
      foods: [],
      totals: { calories: 0, proteinGrams: 0, carbsGrams: 0, fatGrams: 0, fiberGrams: 0 },
      durationMs: Date.now() - t0,
      solverStage: 'infeasible',
      relaxedMacros: [],
      calorieErrorPct: 100,
      message: `HiGHS status: ${softSol.Status}`,
    };
  } catch (err) {
    return {
      status: 'ERROR',
      foods: [],
      totals: { calories: 0, proteinGrams: 0, carbsGrams: 0, fatGrams: 0, fiberGrams: 0 },
      durationMs: Date.now() - t0,
      solverStage: 'infeasible',
      relaxedMacros: [],
      calorieErrorPct: 100,
      message: err instanceof Error ? err.message : String(err),
    };
  }
}

function extractRoundedResult(
  foods: readonly UnifiedFoodItem[],
  columns: Record<string, { Primal?: number }>,
  step: number,
  durationMs: number,
  status: 'OPTIMAL' | 'FEASIBLE',
): HighsSolveResult {
  const gramsMap = new Map<string, number>();
  const picked: Array<{ foodId: string; grams: number; item: UnifiedFoodItem }> = [];

  for (const f of foods) {
    const raw = columns[f.id]?.Primal ?? 0;
    const rounded = raw < step * 0.5 ? 0 : Math.round(raw / step) * step;
    const clamped = Math.min(f.maxGrams, Math.max(0, rounded));
    if (clamped > 0) {
      gramsMap.set(f.id, clamped);
      picked.push({ foodId: f.id, grams: clamped, item: f });
    }
  }

  return {
    status,
    foods: picked,
    totals: computeTotals(foods, gramsMap),
    durationMs,
  };
}

/**
 * High-level helper: Reorganizes the remaining meals of the day using HiGHS LP
 * given what the user already ate (calories/protein/carbs/fat) and their active restrictions/exclusions.
 */
export async function rebalanceRemainingDayWithHighs(params: {
  remainingCalories: number;
  remainingProtein: number;
  remainingCarbs: number;
  remainingFat: number;
  restrictionsAndExclusions: readonly string[];
  unavailableFoodIds?: readonly string[];
  language: AppLanguage;
}): Promise<{
  ok: boolean;
  status: HighsSolveResult['status'];
  solverStage?: string;
  target: {
    calories: number;
    proteinGrams: number;
    carbsGrams: number;
    fatGrams: number;
  };
  suggestedItems: Array<{
    foodId: string;
    name: string;
    grams: number;
    calories: number;
    proteinGrams: number;
    carbsGrams: number;
    fatGrams: number;
    source: string;
  }>;
  totals: HighsSolveResult['totals'];
  deltaFromTarget: {
    calories: number;
    proteinGrams: number;
    carbsGrams: number;
    fatGrams: number;
  };
  relaxedMacros: RelaxedMacroNote[];
  calorieErrorPct: number;
  durationMs: number;
  message?: string;
}> {
  const remCal = Math.max(250, Math.round(params.remainingCalories));
  const remPro = Math.max(20, Math.round(params.remainingProtein));
  const remCar = Math.max(20, Math.round(params.remainingCarbs));
  const remFat = Math.max(6, Math.round(params.remainingFat));

  const eligible = filterUnifiedCatalogByFacts(
    UNIFIED_FOOD_CATALOG,
    params.restrictionsAndExclusions,
  );
  // Keep all eligible lunch/snack/dinner foods so lean proteins and clean carbs are never truncated out
  const pool = eligible.filter((f) =>
    f.mealAffinity.some((m) => m === 'almoco' || m === 'lanche' || m === 'jantar'),
  );

  const solved = await solveNutritionWithHighs({
    mode: 'REOPTIMIZE',
    foods: pool.length > 0 ? pool : eligible,
    unavailableFoodIds: params.unavailableFoodIds,
    target: {
      calories: { min: Math.round(remCal * 0.92), target: remCal, max: Math.round(remCal * 1.08) },
      proteinGrams: { min: Math.round(remPro * 0.88), target: remPro, max: Math.round(remPro * 1.12) },
      carbsGrams: { min: Math.round(remCar * 0.82), target: remCar, max: Math.round(remCar * 1.18) },
      fatGrams: { min: Math.max(0, Math.round(remFat * 0.7)), target: remFat, max: Math.round(remFat * 1.25) },
    },
    roundingStepGrams: 5,
  });

  const targetSummary = {
    calories: remCal,
    proteinGrams: remPro,
    carbsGrams: remCar,
    fatGrams: remFat,
  };

  const deltaFromTarget = {
    calories: solved.totals.calories - remCal,
    proteinGrams: solved.totals.proteinGrams - remPro,
    carbsGrams: solved.totals.carbsGrams - remCar,
    fatGrams: solved.totals.fatGrams - remFat,
  };

  if (solved.status !== 'OPTIMAL' && solved.status !== 'FEASIBLE') {
    return {
      ok: false,
      status: solved.status,
      solverStage: solved.solverStage,
      target: targetSummary,
      suggestedItems: [],
      totals: solved.totals,
      deltaFromTarget,
      relaxedMacros: solved.relaxedMacros ?? [],
      calorieErrorPct: solved.calorieErrorPct ?? 100,
      durationMs: solved.durationMs,
      message: solved.message,
    };
  }

  return {
    ok: true,
    status: solved.status,
    solverStage: solved.solverStage,
    target: targetSummary,
    suggestedItems: solved.foods.map(({ foodId, grams, item }) => ({
      foodId,
      name: item.namesByLanguage[params.language] ?? item.namesByLanguage['pt-BR'],
      grams,
      calories: Math.round((item.nutritionPer100g.calories * grams) / 100),
      proteinGrams: Math.round((item.nutritionPer100g.proteinGrams * grams) / 100),
      carbsGrams: Math.round((item.nutritionPer100g.carbsGrams * grams) / 100),
      fatGrams: Math.round((item.nutritionPer100g.fatGrams * grams) / 100),
      source: `${item.source}:${item.sourceRecordId}`,
    })),
    totals: solved.totals,
    deltaFromTarget,
    relaxedMacros: solved.relaxedMacros ?? [],
    calorieErrorPct: solved.calorieErrorPct ?? 0,
    durationMs: solved.durationMs,
    message: solved.message,
  };
}

export interface MealSlotScheduleSpec {
  category: MealCategory;
  label?: string;
  targetTime?: string;
  calorieShare?: number;
}

export interface AdaptiveMealPlanOptions {
  mealsPerDay?: 3 | 4 | 5;
  customSlots?: readonly MealSlotScheduleSpec[];
  routineNotes?: readonly string[];
  preferredFoodHints?: readonly string[];
}

const FOOD_FAMILY_BY_ID: Record<string, string> = {
  greek_yogurt: 'yogurt',
  soy_yogurt: 'yogurt',
  eggs: 'eggs',
  whey_isolate: 'whey',
  chicken_breast: 'poultry',
  tilapia: 'fish',
  lean_beef: 'red_meat',
  tofu: 'tofu',
  rice: 'rice',
  potato: 'potato',
  sweet_potato: 'sweet_potato',
  tapioca: 'tapioca',
  oats: 'oats',
  whole_bread: 'bread',
  beans: 'legume',
  lentils: 'legume',
  chickpeas: 'legume',
  banana: 'fruit_banana',
  apple: 'fruit_apple',
  broccoli: 'vegetable',
  olive_oil: 'olive_oil',
  almonds: 'nuts',
};

const SLOT_LABELS: Record<MealCategory, Record<AppLanguage, string>> = {
  cafe: { 'pt-BR': 'Café da manhã', 'it-IT': 'Colazione', 'en-US': 'Breakfast' },
  almoco: { 'pt-BR': 'Almoço', 'it-IT': 'Pranzo', 'en-US': 'Lunch' },
  lanche: { 'pt-BR': 'Lanche da tarde', 'it-IT': 'Spuntino', 'en-US': 'Afternoon snack' },
  jantar: { 'pt-BR': 'Jantar', 'it-IT': 'Cena', 'en-US': 'Dinner' },
  pos_treino: { 'pt-BR': 'Pós-treino', 'it-IT': 'Post-workout', 'en-US': 'Post-workout' },
};

const DEFAULT_SLOT_TIMES: Record<MealCategory, string> = {
  cafe: '08:00',
  almoco: '12:30',
  lanche: '16:30',
  pos_treino: '18:30',
  jantar: '20:00',
};

interface ResolvedMealSlotSpec {
  category: MealCategory;
  label: string;
  targetTime: string;
  calorieShare: number;
}

/**
 * Infers an adaptive meal schedule (count, times, and calorie shares) from user preferences,
 * explicit custom slots, or routine cues — never imposing a single universal rigid distribution.
 */
export function resolveAdaptiveMealSchedule(params: {
  language: AppLanguage;
  options?: AdaptiveMealPlanOptions;
}): ResolvedMealSlotSpec[] {
  const lang = params.language;
  const opts = params.options;
  const notesJoined = normalizeText((opts?.routineNotes ?? []).join(' | '));

  if (opts?.customSlots && opts.customSlots.length > 0) {
    const raw = opts.customSlots.map((slot) => ({
      category: slot.category,
      label: slot.label?.trim() || SLOT_LABELS[slot.category][lang],
      targetTime: slot.targetTime?.trim() || DEFAULT_SLOT_TIMES[slot.category],
      calorieShare:
        typeof slot.calorieShare === 'number' && slot.calorieShare > 0
          ? slot.calorieShare
          : slot.category === 'almoco'
            ? 0.34
            : slot.category === 'jantar'
              ? 0.28
              : slot.category === 'cafe'
                ? 0.22
                : 0.16,
    }));
    const sum = raw.reduce((acc, s) => acc + s.calorieShare, 0) || 1;
    return raw.map((s) => ({ ...s, calorieShare: s.calorieShare / sum }));
  }

  const skipsBreakfast =
    /\b(jejum|intermitente|sem cafe|pulo o cafe|nao tomo cafe|salto la colazione|senza colazione|skip breakfast|intermittent fasting)\b/.test(
      notesJoined,
    );
  const explicit3Meals = /\b(3 refeicoes|tres refeicoes|3 pasti|tre pasti|3 meals|three meals)\b/.test(
    notesJoined,
  );
  const explicit5Meals = /\b(5 refeicoes|cinco refeicoes|5 pasti|cinque pasti|5 meals|five meals|pos treino|post workout)\b/.test(
    notesJoined,
  );
  const mealsPerDay: 3 | 4 | 5 =
    opts?.mealsPerDay ?? (explicit5Meals ? 5 : explicit3Meals || skipsBreakfast ? 3 : 4);

  let base: Array<{ category: MealCategory; targetTime: string; calorieShare: number }>;

  if (mealsPerDay === 3 && skipsBreakfast) {
    base = [
      { category: 'almoco', targetTime: '12:30', calorieShare: 0.42 },
      { category: 'lanche', targetTime: '16:30', calorieShare: 0.2 },
      { category: 'jantar', targetTime: '20:00', calorieShare: 0.38 },
    ];
  } else if (mealsPerDay === 3) {
    base = [
      { category: 'cafe', targetTime: '08:00', calorieShare: 0.24 },
      { category: 'almoco', targetTime: '13:00', calorieShare: 0.42 },
      { category: 'jantar', targetTime: '20:00', calorieShare: 0.34 },
    ];
  } else if (mealsPerDay === 5) {
    base = [
      { category: 'cafe', targetTime: '07:30', calorieShare: 0.19 },
      { category: 'almoco', targetTime: '12:30', calorieShare: 0.3 },
      { category: 'lanche', targetTime: '16:00', calorieShare: 0.14 },
      { category: 'pos_treino', targetTime: '18:30', calorieShare: 0.13 },
      { category: 'jantar', targetTime: '20:30', calorieShare: 0.24 },
    ];
  } else {
    base = [
      { category: 'cafe', targetTime: '08:00', calorieShare: 0.22 },
      { category: 'almoco', targetTime: '12:30', calorieShare: 0.34 },
      { category: 'lanche', targetTime: '16:30', calorieShare: 0.16 },
      { category: 'jantar', targetTime: '20:00', calorieShare: 0.28 },
    ];
  }

  // Adaptive share adjustments from routine cues
  const lightBreakfast = /\b(cafe leve|cafe pequeno|colazione leggera|light breakfast)\b/.test(notesJoined);
  const heartyBreakfast = /\b(cafe reforcado|cafe grande|colazione abbondante|big breakfast)\b/.test(notesJoined);
  const lightDinner = /\b(jantar leve|jantar pequeno|cena leggera|light dinner)\b/.test(notesJoined);
  const heartyLunch = /\b(almoco reforcado|almoco principal|pranzo abbondante|big lunch)\b/.test(notesJoined);

  const adjusted = base.map((slot) => {
    let share = slot.calorieShare;
    if (slot.category === 'cafe' && lightBreakfast) share *= 0.78;
    if (slot.category === 'cafe' && heartyBreakfast) share *= 1.22;
    if (slot.category === 'jantar' && lightDinner) share *= 0.8;
    if (slot.category === 'almoco' && heartyLunch) share *= 1.15;
    return {
      category: slot.category,
      label: SLOT_LABELS[slot.category][lang],
      targetTime: slot.targetTime,
      calorieShare: share,
    };
  });

  const totalShare = adjusted.reduce((acc, s) => acc + s.calorieShare, 0) || 1;
  return adjusted.map((s) => ({ ...s, calorieShare: s.calorieShare / totalShare }));
}

function buildCuratedSlotFoods(params: {
  category: MealCategory;
  eligible: readonly UnifiedFoodItem[];
  preferredFoodHints?: readonly string[];
  usedPrimaryProteins: Set<string>;
  usedPrimaryCarbs: Set<string>;
}): UnifiedFoodItem[] {
  const { category, eligible, usedPrimaryProteins, usedPrimaryCarbs } = params;
  const prefNorm = normalizeText((params.preferredFoodHints ?? []).join(' | '));
  const isPreferred = (food: UnifiedFoodItem) => {
    if (!prefNorm) return false;
    return [food.id.replace(/_/g, ' '), ...food.aliases, ...Object.values(food.namesByLanguage)]
      .map((t) => normalizeText(t))
      .some((tok) => tok.length >= 4 && prefNorm.includes(tok));
  };

  const slotEligible = eligible.filter((f) => f.mealAffinity.includes(category));
  const pool = slotEligible.length >= 3 ? slotEligible : [...eligible];

  const rankByPreferenceAndVariety = (
    items: UnifiedFoodItem[],
    priorityIds: readonly string[],
    avoidIds?: Set<string>,
  ): UnifiedFoodItem[] => {
    return [...items].sort((a, b) => {
      const aPref = isPreferred(a) ? 1 : 0;
      const bPref = isPreferred(b) ? 1 : 0;
      if (aPref !== bPref) return bPref - aPref;
      const aUsed = avoidIds?.has(a.id) ? 1 : 0;
      const bUsed = avoidIds?.has(b.id) ? 1 : 0;
      if (aUsed !== bUsed) return aUsed - bUsed;
      const aIdx = priorityIds.indexOf(a.id);
      const bIdx = priorityIds.indexOf(b.id);
      const aRank = aIdx === -1 ? 99 : aIdx;
      const bRank = bIdx === -1 ? 99 : bIdx;
      return aRank - bRank;
    });
  };

  const selected: UnifiedFoodItem[] = [];
  const usedFamilies = new Set<string>();
  const addFood = (item: UnifiedFoodItem | undefined) => {
    if (!item) return;
    const fam = FOOD_FAMILY_BY_ID[item.id] ?? item.id;
    if (usedFamilies.has(fam)) return;
    if (selected.some((s) => s.id === item.id)) return;
    usedFamilies.add(fam);
    selected.push(item);
  };

  const byRole = (role: UnifiedFoodItem['role']) => pool.filter((f) => f.role === role);

  if (category === 'cafe') {
    const pro = rankByPreferenceAndVariety(
      byRole('protein_primary'),
      ['eggs', 'greek_yogurt', 'soy_yogurt', 'whey_isolate', 'tofu'],
    );
    const carbs = rankByPreferenceAndVariety(
      byRole('carb_primary'),
      ['oats', 'whole_bread', 'tapioca'],
    );
    const fruits = rankByPreferenceAndVariety(byRole('fruit'), ['banana', 'apple']);
    const fats = rankByPreferenceAndVariety(byRole('fat'), ['almonds']);

    // One dairy/egg protein + optionally a second distinct protein family only if needed for high protein
    addFood(pro[0]);
    if (pro[1] && (FOOD_FAMILY_BY_ID[pro[1].id] ?? pro[1].id) !== (FOOD_FAMILY_BY_ID[pro[0]?.id ?? ''] ?? '')) {
      // Allow eggs + greek_yogurt, NEVER greek_yogurt + soy_yogurt (same family 'yogurt')
      addFood(pro[1]);
    }
    addFood(carbs[0]);
    addFood(fruits[0]);
    addFood(fats[0]);
  } else if (category === 'lanche' || category === 'pos_treino') {
    const pro = rankByPreferenceAndVariety(
      byRole('protein_primary'),
      category === 'pos_treino'
        ? ['whey_isolate', 'greek_yogurt', 'soy_yogurt', 'eggs', 'chicken_breast']
        : ['greek_yogurt', 'soy_yogurt', 'whey_isolate', 'eggs'],
      usedPrimaryProteins,
    );
    const carbs = rankByPreferenceAndVariety(
      byRole('carb_primary'),
      category === 'pos_treino' ? ['tapioca', 'oats', 'whole_bread', 'rice'] : ['whole_bread', 'oats', 'tapioca'],
      usedPrimaryCarbs,
    );
    const fruits = rankByPreferenceAndVariety(
      byRole('fruit'),
      category === 'pos_treino' ? ['banana', 'apple'] : ['apple', 'banana'],
    );
    const fats = rankByPreferenceAndVariety(byRole('fat'), ['almonds']);

    addFood(pro[0]);
    addFood(carbs[0]);
    addFood(fruits[0]);
    if (category === 'lanche') addFood(fats[0]);
  } else {
    // almoco or jantar: balanced savory plate (1 protein, 1 starch, 1 legume, 1 vegetable, 1 healthy oil)
    const proPriority =
      category === 'almoco'
        ? ['chicken_breast', 'lean_beef', 'tilapia', 'tofu', 'eggs']
        : ['tilapia', 'chicken_breast', 'lean_beef', 'tofu', 'eggs'];
    const carbPriority =
      category === 'almoco'
        ? ['rice', 'potato', 'sweet_potato']
        : ['sweet_potato', 'potato', 'rice'];
    const legPriority =
      category === 'almoco' ? ['beans', 'lentils', 'chickpeas'] : ['lentils', 'chickpeas', 'beans'];

    const pro = rankByPreferenceAndVariety(byRole('protein_primary'), proPriority, usedPrimaryProteins);
    const carbs = rankByPreferenceAndVariety(byRole('carb_primary'), carbPriority, usedPrimaryCarbs);
    const legumes = rankByPreferenceAndVariety(byRole('legume'), legPriority);
    const vegs = rankByPreferenceAndVariety(byRole('vegetable'), ['broccoli']);
    const fats = rankByPreferenceAndVariety(byRole('fat'), ['olive_oil', 'almonds']);

    addFood(pro[0]);
    addFood(carbs[0]);
    addFood(legumes[0]);
    addFood(vegs[0]);
    addFood(fats[0]);
  }

  // Record chosen primary protein & carb so subsequent meals naturally vary
  const primaryPro = selected.find((s) => s.role === 'protein_primary');
  const primaryCarb = selected.find((s) => s.role === 'carb_primary');
  if (primaryPro) usedPrimaryProteins.add(primaryPro.id);
  if (primaryCarb) usedPrimaryCarbs.add(primaryCarb.id);

  // Keep per-meal realistic bounds without starving high-calorie plans (>2600 kcal)
  return selected.map((item) => {
    const isMain = category === 'almoco' || category === 'jantar';
    const scaleCap = isMain ? 1.0 : 0.85;
    const slotMax = Math.max(
      item.minGrams + 30,
      Math.round((item.maxGrams * scaleCap) / 5) * 5,
    );
    const slotMin =
      item.role === 'vegetable'
        ? Math.min(slotMax, 60)
        : 0;
    const slotTypical = Math.min(
      slotMax,
      Math.max(slotMin, Math.round((item.typicalGrams * (isMain ? 0.9 : 0.8)) / 5) * 5),
    );
    return {
      ...item,
      minGrams: slotMin,
      maxGrams: slotMax,
      typicalGrams: slotTypical,
    };
  });
}

/**
 * Generates an adaptive full-day Official Diet Plan mathematically optimized slot-by-slot by HiGHS LP.
 * Respects user meal count, routine/preferences, realistic meal calorie shares, non-duplicate food families,
 * and tight daily macro reconciliation.
 */
export async function generateFullDayPlanWithHighs(params: {
  target: NutritionTargetEnvelope;
  restrictionsAndExclusions: readonly string[];
  language: AppLanguage;
  mealPlanOptions?: AdaptiveMealPlanOptions;
}): Promise<{
  ok: boolean;
  slots: PrescribedMealSlot[];
  totals: HighsSolveResult['totals'];
  durationMs: number;
}> {
  const t0 = Date.now();
  const eligible = filterUnifiedCatalogByFacts(
    UNIFIED_FOOD_CATALOG,
    params.restrictionsAndExclusions,
  );
  if (eligible.length === 0) {
    return {
      ok: false,
      slots: [],
      totals: { calories: 0, proteinGrams: 0, carbsGrams: 0, fatGrams: 0, fiberGrams: 0 },
      durationMs: Date.now() - t0,
    };
  }

  const schedule = resolveAdaptiveMealSchedule({
    language: params.language,
    options: params.mealPlanOptions,
  });

  const usedPrimaryProteins = new Set<string>();
  const usedPrimaryCarbs = new Set<string>();
  const builtSlots: PrescribedMealSlot[] = [];

  let accCalories = 0;
  let accProtein = 0;
  let accCarbs = 0;
  let accFat = 0;
  let accFiber = 0;

  let remainingShare = 1;

  for (let idx = 0; idx < schedule.length; idx += 1) {
    const spec = schedule[idx];
    const isLastSlot = idx === schedule.length - 1;
    const shareWithinRemaining = isLastSlot
      ? 1
      : Math.min(0.65, Math.max(0.12, spec.calorieShare / Math.max(0.05, remainingShare)));

    const remCal = Math.max(180, params.target.calories.target - accCalories);
    const remPro = Math.max(12, params.target.proteinGrams.target - accProtein);
    const remCar = Math.max(15, params.target.carbsGrams.target - accCarbs);
    const remFat = Math.max(4, params.target.fatGrams.target - accFat);

    // Keep slot target anchored to its share while gently correcting drift from previous 5g rounding
    const desiredCal = isLastSlot
      ? Math.max(220, Math.round(remCal))
      : Math.round(params.target.calories.target * spec.calorieShare * 0.7 + remCal * shareWithinRemaining * 0.3);
    const desiredPro = isLastSlot
      ? Math.max(14, Math.round(remPro))
      : Math.round(params.target.proteinGrams.target * spec.calorieShare * 0.7 + remPro * shareWithinRemaining * 0.3);
    const desiredCar = isLastSlot
      ? Math.max(15, Math.round(remCar))
      : Math.round(params.target.carbsGrams.target * spec.calorieShare * 0.7 + remCar * shareWithinRemaining * 0.3);
    const desiredFat = isLastSlot
      ? Math.max(4, Math.round(remFat))
      : Math.round(params.target.fatGrams.target * spec.calorieShare * 0.7 + remFat * shareWithinRemaining * 0.3);

    const slotFoods = buildCuratedSlotFoods({
      category: spec.category,
      eligible,
      preferredFoodHints: params.mealPlanOptions?.preferredFoodHints,
      usedPrimaryProteins,
      usedPrimaryCarbs,
    });

    const slotTarget = {
      calories: {
        min: Math.max(140, Math.round(desiredCal * 0.92)),
        target: desiredCal,
        max: Math.round(desiredCal * 1.08),
      },
      proteinGrams: {
        min: Math.max(8, Math.round(desiredPro * 0.84)),
        target: desiredPro,
        max: Math.round(desiredPro * 1.2),
      },
      carbsGrams: {
        min: Math.max(8, Math.round(desiredCar * 0.8)),
        target: desiredCar,
        max: Math.round(desiredCar * 1.22),
      },
      fatGrams: {
        min: Math.max(2, Math.round(desiredFat * 0.7)),
        target: desiredFat,
        max: Math.round(desiredFat * 1.3),
      },
      fiberGrams:
        spec.category === 'almoco' || spec.category === 'jantar'
          ? { min: Math.max(3, Math.round(params.target.fiberGrams.min * spec.calorieShare * 0.65)) }
          : undefined,
    };

    let solvedSlot = await solveNutritionWithHighs({
      mode: 'INITIAL',
      foods: slotFoods.length > 0 ? slotFoods : eligible,
      target: slotTarget,
      roundingStepGrams: 5,
    });

    // If curated pool couldn't fit high-energy slot bounds, expand to all unique-family slot-compatible foods
    if (solvedSlot.status !== 'OPTIMAL' && solvedSlot.status !== 'FEASIBLE') {
      const seenFam = new Set<string>();
      const expandedPool = eligible
        .filter((f) => f.mealAffinity.includes(spec.category))
        .filter((f) => {
          const fam = FOOD_FAMILY_BY_ID[f.id] ?? f.id;
          if (seenFam.has(fam)) return false;
          seenFam.add(fam);
          return true;
        })
        .map((f) => ({ ...f, minGrams: 0 }));

      solvedSlot = await solveNutritionWithHighs({
        mode: 'INITIAL',
        foods: expandedPool.length > 0 ? expandedPool : eligible.map((f) => ({ ...f, minGrams: 0 })),
        target: { ...slotTarget, fiberGrams: undefined },
        roundingStepGrams: 5,
      });
    }

    if ((solvedSlot.status === 'OPTIMAL' || solvedSlot.status === 'FEASIBLE') && solvedSlot.foods.length > 0) {
      const items = solvedSlot.foods.map(({ foodId, grams, item }) => ({
        id: `hi-${spec.category}-${idx}-${foodId}`,
        foodKey: foodId,
        name: item.namesByLanguage[params.language] ?? item.namesByLanguage['pt-BR'],
        grams,
        calories: Math.round((item.nutritionPer100g.calories * grams) / 100),
        proteinGrams: Math.round((item.nutritionPer100g.proteinGrams * grams) / 100),
        carbsGrams: Math.round((item.nutritionPer100g.carbsGrams * grams) / 100),
        fatGrams: Math.round((item.nutritionPer100g.fatGrams * grams) / 100),
      }));

      builtSlots.push({
        category: spec.category,
        label: spec.label,
        targetTime: spec.targetTime,
        items,
      });

      accCalories += solvedSlot.totals.calories;
      accProtein += solvedSlot.totals.proteinGrams;
      accCarbs += solvedSlot.totals.carbsGrams;
      accFat += solvedSlot.totals.fatGrams;
      accFiber += solvedSlot.totals.fiberGrams;
    }

    remainingShare = Math.max(0.05, remainingShare - spec.calorieShare);
  }

  const totalTotals = {
    calories: accCalories,
    proteinGrams: accProtein,
    carbsGrams: accCarbs,
    fatGrams: accFat,
    fiberGrams: accFiber,
  };

  if (builtSlots.length === 0) {
    return {
      ok: false,
      slots: [],
      totals: totalTotals,
      durationMs: Date.now() - t0,
    };
  }

  return {
    ok: true,
    slots: builtSlots,
    totals: totalTotals,
    durationMs: Date.now() - t0,
  };
}
