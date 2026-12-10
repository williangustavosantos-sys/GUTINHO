import { normalizeText } from './guto-training-kb';
import { UNIFIED_FOOD_CATALOG, type UnifiedFoodItem } from './guto-highs-nutrition';

export interface FoodNutritionRecord {
  key: string;
  name: string;
  aliases: string[];
  group: 'carboidrato' | 'proteina' | 'gordura' | 'vegetal' | 'fruta' | 'laticinio';
  containsLactose: boolean;
  isVegetarian: boolean;
  containsGluten: boolean;
  per100g: {
    calories: number;
    proteinGrams: number;
    carbsGrams: number;
    fatGrams: number;
  };
}

/**
 * Tabela nutricional demonstrativa (valores médios cozidos/prontos inspirados em referências TACO/CREA/USDA).
 * Cobre itens cotidianos de Brasil, Itália e EUA.
 * Identificada explicitamente como demonstrativa — não substitui prescrição individual de nutricionista.
 */
export const DEMONSTRATIVE_NUTRITION_TABLE: ReadonlyArray<FoodNutritionRecord> = [
  {
    key: 'arroz_cozido',
    name: 'Arroz branco cozido',
    aliases: ['arroz', 'arroz branco', 'arroz integral', 'arroz cozido', 'rice', 'riso', 'riso basmati', 'riso integrale'],
    group: 'carboidrato',
    containsLactose: false,
    isVegetarian: true,
    containsGluten: false,
    per100g: { calories: 128, proteinGrams: 2.5, carbsGrams: 28.1, fatGrams: 0.2 },
  },
  {
    key: 'polenta_cozida',
    name: 'Polenta cozida (fubá)',
    aliases: ['polenta', 'polenta cozida', 'angu', 'fuba cozido'],
    group: 'carboidrato',
    containsLactose: false,
    isVegetarian: true,
    containsGluten: false,
    per100g: { calories: 70, proteinGrams: 1.6, carbsGrams: 15.2, fatGrams: 0.3 },
  },
  {
    key: 'batata_doce_cozida',
    name: 'Batata-doce cozida',
    aliases: ['batata doce', 'batata-doce', 'sweet potato', 'patata dolce'],
    group: 'carboidrato',
    containsLactose: false,
    isVegetarian: true,
    containsGluten: false,
    per100g: { calories: 77, proteinGrams: 0.6, carbsGrams: 18.4, fatGrams: 0.1 },
  },
  {
    key: 'batata_inglesa_cozida',
    name: 'Batata inglesa cozida',
    aliases: ['batata', 'batata inglesa', 'batata cozida', 'potato', 'patate', 'patate lesse', 'patate al forno'],
    group: 'carboidrato',
    containsLactose: false,
    isVegetarian: true,
    containsGluten: false,
    per100g: { calories: 52, proteinGrams: 1.2, carbsGrams: 11.9, fatGrams: 0.1 },
  },
  {
    key: 'mandioca_cozida',
    name: 'Mandioca cozida (aipim)',
    aliases: ['mandioca', 'aipim', 'macaxeira'],
    group: 'carboidrato',
    containsLactose: false,
    isVegetarian: true,
    containsGluten: false,
    per100g: { calories: 125, proteinGrams: 0.6, carbsGrams: 30.1, fatGrams: 0.3 },
  },
  {
    key: 'macarrao_cozido',
    name: 'Macarrão cozido (Pasta)',
    aliases: ['macarrao', 'massa', 'pasta', 'espaguete', 'spaghetti', 'penne', 'fusilli', 'pasta integrale'],
    group: 'carboidrato',
    containsLactose: false,
    isVegetarian: true,
    containsGluten: true,
    per100g: { calories: 131, proteinGrams: 5.0, carbsGrams: 25.0, fatGrams: 1.1 },
  },
  {
    key: 'quinoa_cozida',
    name: 'Quinoa cozida',
    aliases: ['quinoa', 'quinua'],
    group: 'carboidrato',
    containsLactose: false,
    isVegetarian: true,
    containsGluten: false,
    per100g: { calories: 120, proteinGrams: 4.4, carbsGrams: 21.3, fatGrams: 1.9 },
  },
  {
    key: 'pao_fermentacao_natural',
    name: 'Pão de fermentação natural',
    aliases: ['pao', 'pao integral', 'pao frances', 'pao de fermentacao natural', 'pane', 'pane integrale', 'bread', 'sourdough'],
    group: 'carboidrato',
    containsLactose: false,
    isVegetarian: true,
    containsGluten: true,
    per100g: { calories: 265, proteinGrams: 9.0, carbsGrams: 51.0, fatGrams: 2.2 },
  },
  {
    key: 'aveia_flocos',
    name: 'Aveia em flocos',
    aliases: ['aveia', 'oats', 'flocos de aveia', 'avena', 'fiocchi di avena', 'porridge'],
    group: 'carboidrato',
    containsLactose: false,
    isVegetarian: true,
    containsGluten: false,
    per100g: { calories: 389, proteinGrams: 13.9, carbsGrams: 66.3, fatGrams: 6.9 },
  },
  {
    key: 'feijao_cozido',
    name: 'Feijão carioca cozido',
    aliases: ['feijao', 'feijao carioca', 'feijao preto', 'beans', 'fagioli'],
    group: 'carboidrato',
    containsLactose: false,
    isVegetarian: true,
    containsGluten: false,
    per100g: { calories: 76, proteinGrams: 4.8, carbsGrams: 13.6, fatGrams: 0.5 },
  },
  {
    key: 'lentilha_cozida',
    name: 'Lentilha cozida',
    aliases: ['lentilha', 'lentils', 'lenticchie'],
    group: 'carboidrato',
    containsLactose: false,
    isVegetarian: true,
    containsGluten: false,
    per100g: { calories: 116, proteinGrams: 9.0, carbsGrams: 20.1, fatGrams: 0.4 },
  },
  {
    key: 'frango_grelhado',
    name: 'Peito de frango grelhado',
    aliases: ['frango', 'peito de frango', 'file de frango', 'chicken', 'pollo', 'petto di pollo', 'tacchino'],
    group: 'proteina',
    containsLactose: false,
    isVegetarian: false,
    containsGluten: false,
    per100g: { calories: 159, proteinGrams: 32.0, carbsGrams: 0, fatGrams: 2.5 },
  },
  {
    key: 'patinho_grelhado',
    name: 'Carne bovina magra (patinho)',
    aliases: ['patinho', 'carne', 'carne moida', 'bife', 'manzo', 'carne magra', 'beef', 'steak'],
    group: 'proteina',
    containsLactose: false,
    isVegetarian: false,
    containsGluten: false,
    per100g: { calories: 219, proteinGrams: 35.9, carbsGrams: 0, fatGrams: 7.3 },
  },
  {
    key: 'bresaola',
    name: 'Bresaola',
    aliases: ['bresaola'],
    group: 'proteina',
    containsLactose: false,
    isVegetarian: false,
    containsGluten: false,
    per100g: { calories: 151, proteinGrams: 32.0, carbsGrams: 0, fatGrams: 2.6 },
  },
  {
    key: 'tilapia_grelhada',
    name: 'Filé de tilápia grelhado',
    aliases: ['tilapia', 'peixe', 'peixe branco', 'fish', 'merluzzo', 'orata', 'branzino', 'pesce bianco'],
    group: 'proteina',
    containsLactose: false,
    isVegetarian: false,
    containsGluten: false,
    per100g: { calories: 128, proteinGrams: 26.2, carbsGrams: 0, fatGrams: 2.7 },
  },
  {
    key: 'salmao_grelhado',
    name: 'Salmão grelhado',
    aliases: ['salmao', 'salmon', 'salmone'],
    group: 'proteina',
    containsLactose: false,
    isVegetarian: false,
    containsGluten: false,
    per100g: { calories: 208, proteinGrams: 22.1, carbsGrams: 0, fatGrams: 13.4 },
  },
  {
    key: 'atum_natural',
    name: 'Atum ao natural (drenado)',
    aliases: ['atum', 'tuna', 'tonno', 'tonno al naturale'],
    group: 'proteina',
    containsLactose: false,
    isVegetarian: false,
    containsGluten: false,
    per100g: { calories: 116, proteinGrams: 25.5, carbsGrams: 0, fatGrams: 1.0 },
  },
  {
    key: 'ovos_inteiros',
    name: 'Ovos inteiros mexidos',
    aliases: ['ovo', 'ovos', 'ovos mexidos', 'eggs', 'uova', 'uovo', 'frittata'],
    group: 'proteina',
    containsLactose: false,
    isVegetarian: true,
    containsGluten: false,
    per100g: { calories: 148, proteinGrams: 12.6, carbsGrams: 1.1, fatGrams: 10.6 },
  },
  {
    key: 'tofu_firme',
    name: 'Tofu firme grelhado',
    aliases: ['tofu'],
    group: 'proteina',
    containsLactose: false,
    isVegetarian: true,
    containsGluten: false,
    per100g: { calories: 144, proteinGrams: 15.8, carbsGrams: 2.8, fatGrams: 8.7 },
  },
  {
    key: 'iogurte_grego',
    name: 'Iogurte grego natural desnatado',
    aliases: ['iogurte', 'iogurte grego', 'yogurt greco', 'greek yogurt', 'skyr'],
    group: 'laticinio',
    containsLactose: true,
    isVegetarian: true,
    containsGluten: false,
    per100g: { calories: 59, proteinGrams: 10.3, carbsGrams: 3.6, fatGrams: 0.4 },
  },
  {
    key: 'ricota_fresca',
    name: 'Ricota fresca magra',
    aliases: ['ricota', 'ricotta', 'cottage'],
    group: 'laticinio',
    containsLactose: true,
    isVegetarian: true,
    containsGluten: false,
    per100g: { calories: 138, proteinGrams: 11.4, carbsGrams: 4.0, fatGrams: 8.0 },
  },
  {
    key: 'whey_isolado',
    name: 'Whey protein isolado (zero lactose)',
    aliases: ['whey', 'whey isolado', 'proteina em po', 'proteine in polvere', 'protein powder'],
    group: 'proteina',
    containsLactose: false,
    isVegetarian: true,
    containsGluten: false,
    per100g: { calories: 375, proteinGrams: 85.0, carbsGrams: 3.5, fatGrams: 1.5 },
  },
  {
    key: 'banana_prata',
    name: 'Banana prata',
    aliases: ['banana', 'banana prata', 'banana nanica'],
    group: 'fruta',
    containsLactose: false,
    isVegetarian: true,
    containsGluten: false,
    per100g: { calories: 98, proteinGrams: 1.3, carbsGrams: 26.0, fatGrams: 0.1 },
  },
  {
    key: 'brocolis_cozido',
    name: 'Brócolis cozido',
    aliases: ['brocolis', 'legumes', 'verduras', 'broccoli', 'verdure', 'zucchine'],
    group: 'vegetal',
    containsLactose: false,
    isVegetarian: true,
    containsGluten: false,
    per100g: { calories: 25, proteinGrams: 2.1, carbsGrams: 4.4, fatGrams: 0.5 },
  },
];

const UNIFIED_ROLE_TO_KB_GROUP: Record<UnifiedFoodItem['role'], FoodNutritionRecord['group']> = {
  protein_primary: 'proteina',
  carb_primary: 'carboidrato',
  fat: 'gordura',
  vegetable: 'vegetal',
  fruit: 'fruta',
  dairy: 'laticinio',
  legume: 'proteina',
  mixed: 'carboidrato',
};

function unifiedFoodToRecord(food: UnifiedFoodItem): FoodNutritionRecord {
  const dp = food.dietaryProperties;
  return {
    key: food.id,
    name: food.namesByLanguage['pt-BR'],
    aliases: [...food.aliases, food.namesByLanguage['en-US'], food.namesByLanguage['it-IT']],
    group: UNIFIED_ROLE_TO_KB_GROUP[food.role],
    containsLactose: dp.containsLactose,
    isVegetarian: !dp.containsMeat && !dp.containsFish,
    containsGluten: dp.containsGluten || !dp.strictGlutenFreeEligible,
    per100g: {
      calories: food.nutritionPer100g.calories,
      proteinGrams: food.nutritionPer100g.proteinGrams,
      carbsGrams: food.nutritionPer100g.carbsGrams,
      fatGrams: food.nutritionPer100g.fatGrams,
    },
  };
}

export function lookupFoodInTable(query: string): FoodNutritionRecord | null {
  const norm = normalizeText(query);
  if (!norm) return null;

  // 1) Exato na tabela demonstrativa (referencia curada tem prioridade).
  for (const food of DEMONSTRATIVE_NUTRITION_TABLE) {
    if (food.key === norm || normalizeText(food.name) === norm) {
      return food;
    }
  }
  // 2) Exato na base oficial unificada (curados + importados USDA/OpenNutrition):
  //    id ou nome em qualquer idioma resolve o alimento importado antes que
  //    o casamento difuso da tabela demonstrativa capture a consulta.
  for (const food of UNIFIED_FOOD_CATALOG) {
    if (!food.id.startsWith('usda_')) continue;
    if (
      normalizeText(food.id.replace(/_/g, ' ')) === norm ||
      normalizeText(food.namesByLanguage['pt-BR']) === norm ||
      normalizeText(food.namesByLanguage['en-US']) === norm ||
      normalizeText(food.namesByLanguage['it-IT']) === norm
    ) {
      return unifiedFoodToRecord(food);
    }
  }
  // 3) Difuso na tabela demonstrativa.
  for (const food of DEMONSTRATIVE_NUTRITION_TABLE) {
    if (
      normalizeText(food.name).includes(norm) ||
      norm.includes(normalizeText(food.name)) ||
      food.aliases.some((alias) => norm.includes(normalizeText(alias)) || normalizeText(alias).includes(norm))
    ) {
      return food;
    }
  }
  // 4) Difuso na base unificada (somente importados; os curados ja sao
  //    cobertos pela tabela demonstrativa).
  for (const food of UNIFIED_FOOD_CATALOG) {
    if (!food.id.startsWith('usda_')) continue;
    const names = [
      food.namesByLanguage['pt-BR'],
      food.namesByLanguage['en-US'],
      food.namesByLanguage['it-IT'],
      ...food.aliases,
    ].map((n) => normalizeText(n));
    if (names.some((n) => n.length >= 4 && (n.includes(norm) || norm.includes(n)))) {
      return unifiedFoodToRecord(food);
    }
  }
  return null;
}

export function computeMacrosForGrams(food: FoodNutritionRecord, grams: number) {
  const factor = Math.max(0, grams) / 100;
  return {
    grams: Math.round(grams),
    calories: Math.round(food.per100g.calories * factor),
    proteinGrams: Math.round(food.per100g.proteinGrams * factor * 10) / 10,
    carbsGrams: Math.round(food.per100g.carbsGrams * factor * 10) / 10,
    fatGrams: Math.round(food.per100g.fatGrams * factor * 10) / 10,
  };
}

export interface PortionBoundsValidation {
  ok: boolean;
  error?: string;
}

/**
 * Limites fisiológicos determinísticos para porções de substituição alimentar.
 * Aplicados tanto na criação da proposta quanto no commitProposal para impedir
 * quantidades absurdas (ex: 999g) mesmo se o modelo ou payload tentar injetá-las.
 */
export function validateNutritionalPortionBounds(params: {
  originalGrams: number;
  substituteGrams: number;
  originalCalories: number;
  substituteCalories: number;
}): PortionBoundsValidation {
  if (!Number.isFinite(params.substituteGrams) || params.substituteGrams < 10 || params.substituteGrams > 450) {
    return {
      ok: false,
      error: `Porção substituta (${Math.round(params.substituteGrams)}g) fora dos limites seguros (10g a 450g).`,
    };
  }
  if (!Number.isFinite(params.originalGrams) || params.originalGrams < 5 || params.originalGrams > 600) {
    return {
      ok: false,
      error: `Porção original (${Math.round(params.originalGrams)}g) fora dos limites seguros (5g a 600g).`,
    };
  }
  if (params.originalCalories >= 40) {
    const kcalRatio = params.substituteCalories / params.originalCalories;
    if (kcalRatio < 0.45 || kcalRatio > 2.15) {
      return {
        ok: false,
        error: `Desequilíbrio calórico excessivo na substituição (${params.substituteCalories} kcal vs ${params.originalCalories} kcal originais).`,
      };
    }
  }
  return { ok: true };
}

export interface FoodSubstitutionResult {
  ok: boolean;
  error?: string;
  original?: {
    key: string;
    name: string;
    grams: number;
    calories: number;
    proteinGrams: number;
    carbsGrams: number;
    fatGrams: number;
  };
  substitute?: {
    key: string;
    name: string;
    grams: number;
    calories: number;
    proteinGrams: number;
    carbsGrams: number;
    fatGrams: number;
  };
  matchedBy?: 'carboidrato' | 'proteina' | 'calorias';
  deltas?: {
    calories: number;
    proteinGrams: number;
    carbsGrams: number;
    fatGrams: number;
  };
  honestEquivalenceNote?: string;
  lactoseWarning?: string;
  demonstrativeSource: string;
}

export function calculateFoodSubstitution(params: {
  originalFoodQuery: string;
  originalGrams: number;
  substituteFoodQuery: string;
  lactoseRestricted?: boolean;
}): FoodSubstitutionResult {
  const source = lookupFoodInTable(params.originalFoodQuery);
  const target = lookupFoodInTable(params.substituteFoodQuery);

  if (!source) {
    return {
      ok: false,
      error: `Alimento de origem "${params.originalFoodQuery}" não está na tabela nutricional demonstrativa. Não improvise gramas exatos sem referência.`,
      demonstrativeSource: 'Tabela demonstrativa local (valores médios de referência).',
    };
  }
  if (!target) {
    return {
      ok: false,
      error: `Alimento substituto "${params.substituteFoodQuery}" não está na tabela nutricional demonstrativa. Admita que não há referência exata na base em vez de inventar números.`,
      demonstrativeSource: 'Tabela demonstrativa local (valores médios de referência).',
    };
  }
  if (!Number.isFinite(params.originalGrams) || params.originalGrams < 5 || params.originalGrams > 600) {
    return {
      ok: false,
      error: 'A quantidade original deve estar entre 5g e 600g.',
      demonstrativeSource: 'Tabela demonstrativa local (valores médios de referência).',
    };
  }

  const origMacros = computeMacrosForGrams(source, params.originalGrams);

  let matchedBy: 'carboidrato' | 'proteina' | 'calorias' = 'calorias';
  let targetGrams = params.originalGrams;

  if (source.group === 'carboidrato' && target.per100g.carbsGrams >= 8) {
    matchedBy = 'carboidrato';
    targetGrams = (origMacros.carbsGrams / target.per100g.carbsGrams) * 100;
  } else if (source.group === 'proteina' && target.per100g.proteinGrams >= 10) {
    matchedBy = 'proteina';
    targetGrams = (origMacros.proteinGrams / target.per100g.proteinGrams) * 100;
  } else if (target.per100g.calories > 0) {
    matchedBy = 'calorias';
    targetGrams = (origMacros.calories / target.per100g.calories) * 100;
  }

  // Round to nearest 5g for practical kitchen measurement
  const practicalGrams = Math.max(10, Math.round(targetGrams / 5) * 5);
  const subMacros = computeMacrosForGrams(target, practicalGrams);

  const bounds = validateNutritionalPortionBounds({
    originalGrams: origMacros.grams,
    substituteGrams: subMacros.grams,
    originalCalories: origMacros.calories,
    substituteCalories: subMacros.calories,
  });
  if (!bounds.ok) {
    return {
      ok: false,
      error: bounds.error,
      demonstrativeSource: 'Tabela demonstrativa local (valores médios de referência).',
    };
  }

  const deltas = {
    calories: Math.round(subMacros.calories - origMacros.calories),
    proteinGrams: Math.round((subMacros.proteinGrams - origMacros.proteinGrams) * 10) / 10,
    carbsGrams: Math.round((subMacros.carbsGrams - origMacros.carbsGrams) * 10) / 10,
    fatGrams: Math.round((subMacros.fatGrams - origMacros.fatGrams) * 10) / 10,
  };

  const fmtDelta = (v: number, unit: string) => `${v >= 0 ? '+' : ''}${v}${unit}`;
  const honestEquivalenceNote = `Equivalência calculada por ${matchedBy}. Diferença real: ${fmtDelta(deltas.calories, ' kcal')}, ${fmtDelta(deltas.proteinGrams, 'g prot')}, ${fmtDelta(deltas.carbsGrams, 'g carb')}, ${fmtDelta(deltas.fatGrams, 'g gord')}.`;

  return {
    ok: true,
    original: {
      key: source.key,
      name: source.name,
      ...origMacros,
    },
    substitute: {
      key: target.key,
      name: target.name,
      ...subMacros,
    },
    matchedBy,
    deltas,
    honestEquivalenceNote,
    lactoseWarning:
      params.lactoseRestricted && target.containsLactose
        ? 'Atenção: este substituto contém lactose e conflita com sua restrição ativa.'
        : undefined,
    demonstrativeSource:
      'Cálculo determinístico sobre tabela nutricional demonstrativa (valores médios cozidos/prontos).',
  };
}
