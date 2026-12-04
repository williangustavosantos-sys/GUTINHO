import { normalizeText } from './guto-training-kb';
import type { AppLanguage, BiologicalSex, FitnessObjective, MealCategory, PrescribedMealSlot } from './guto-types';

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
    containsEgg: boolean;
    containsMeat: boolean;
    containsFish: boolean;
    containsSoy: boolean;
    strictGlutenFreeEligible: boolean;
  };
  role: FoodRole;
  minGrams: number;
  maxGrams: number;
  typicalGrams: number;
  mealAffinity: MealCategory[];
}

export const UNIFIED_FOOD_CATALOG: readonly UnifiedFoodItem[] = [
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
    dietaryProperties: { containsGluten: false, containsLactose: false, containsEgg: false, containsMeat: false, containsFish: false, containsSoy: false, strictGlutenFreeEligible: true },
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
    dietaryProperties: { containsGluten: false, containsLactose: true, containsEgg: false, containsMeat: false, containsFish: false, containsSoy: false, strictGlutenFreeEligible: true },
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
    dietaryProperties: { containsGluten: false, containsLactose: false, containsEgg: false, containsMeat: false, containsFish: false, containsSoy: true, strictGlutenFreeEligible: true },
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
    dietaryProperties: { containsGluten: false, containsLactose: true, containsEgg: false, containsMeat: false, containsFish: false, containsSoy: false, strictGlutenFreeEligible: true },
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
    dietaryProperties: { containsGluten: false, containsLactose: false, containsEgg: false, containsMeat: false, containsFish: false, containsSoy: false, strictGlutenFreeEligible: true },
    role: 'fat',
    minGrams: 0,
    maxGrams: 45,
    typicalGrams: 20,
    mealAffinity: ['cafe', 'lanche'],
  },
];

// =========================================================================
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

  const lactoseFree = /\b(lactose|lattosio|leite|latte|dairy|laticinio)\b/.test(joined);
  const glutenFree = /\b(gluten|glutine|celiac)\b/.test(joined);
  const noEgg = /\b(sem ovo|no egg|senza uova|alergia a ovo)\b/.test(joined);
  const noMeat = /\b(vegetarian|vegan|sem carne|no meat|senza carne)\b/.test(joined);
  const noFish = /\b(sem peixe|no fish|senza pesce|vegan|vegetarian|alergia a peixe)\b/.test(joined);
  const soyFree = /\b(sem soja|no soy|senza soia|alergia a soja)\b/.test(joined);

  return foods.filter((food) => {
    const dp = food.dietaryProperties;
    if (lactoseFree && dp.containsLactose) return false;
    if (glutenFree && !dp.strictGlutenFreeEligible) return false;
    if (noEgg && dp.containsEgg) return false;
    if (noMeat && dp.containsMeat) return false;
    if (noFish && dp.containsFish) return false;
    if (soyFree && dp.containsSoy) return false;

    // Exact named food exclusion (e.g. "Não gosta de tilápia" excludes tilapia specifically!)
    const tokens = [
      food.id.replace(/_/g, ' '),
      ...Object.values(food.namesByLanguage),
      ...food.aliases,
    ].map((t) => normalizeText(t));

    for (const raw of restrictionsAndExclusions) {
      const rNorm = normalizeText(raw);
      if (tokens.some((tok) => tok.length >= 4 && rNorm.includes(tok))) {
        return false;
      }
    }
    return true;
  });
}
