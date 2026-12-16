// Importador OpenNutrition -> catálogo unificado oficial do GUTO.
// Lê o seed USDA FoodData Central (CC0) vendorizado em
// vendor/opennutrition/seed/ e gera lib/guto-food-catalog-imported.ts no
// formato UnifiedFoodItem consumido pelo motor HiGHS do GUTO.
// As propriedades dietéticas são inferidas de forma CONSERVADORA a partir
// de categoria + nome: na dúvida, o alimento NÃO é marcado como elegível
// para dietas estritas (strictGlutenFreeEligible=false) e a trava clínica
// NÃO COMO (filterUnifiedCatalogByFacts) continua acima de qualquer item.
import { gunzipSync } from 'node:zlib';
import { readFileSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const seedPath = join(root, 'vendor/opennutrition/seed/usda-foundation-2026-04-30.json.gz');
const raw = JSON.parse(gunzipSync(readFileSync(seedPath)).toString('utf8'));
const foods = (raw.FoundationFoods || []).filter(Boolean);

function nutrient(food, test) {
  for (const fn of food.foodNutrients || []) {
    const n = fn.nutrient || {};
    if (test(n.name || '', n.unitName || '')) return typeof fn.amount === 'number' ? fn.amount : null;
  }
  return null;
}
// Energia SOMENTE em kcal, por prioridade deterministica:
// 1) 'Energy' kcal direto; 2) Atwater Specific; 3) Atwater General.
// A fonte usa unitName 'kcal' (minusculo) e mantem a mesma grandeza tambem em
// kJ. O codigo antigo procurava 'KCAL' (maiusculo), nunca casava, e o fallback
// 'Energy*' pegava o primeiro registro — o kJ (hummus: 960 kJ gravados como kcal).
// kJ NUNCA e usado como kcal; sem kcal na fonte, o alimento e descartado.
const energy = (f) =>
  nutrient(f, (n, u) => n === 'Energy' && u === 'kcal') ??
  nutrient(f, (n, u) => n === 'Energy (Atwater Specific Factors)' && u === 'kcal') ??
  nutrient(f, (n, u) => n === 'Energy (Atwater General Factors)' && u === 'kcal');
const protein = (f) => nutrient(f, (n) => n === 'Protein');
const carbs = (f) => nutrient(f, (n) => n === 'Carbohydrate, by difference');
const fat = (f) => nutrient(f, (n) => n === 'Total lipid (fat)');
const fiber = (f) => nutrient(f, (n) => n === 'Fiber, total dietary') ?? 0;

const ROLE_BY_CATEGORY = [
  [/poultry/i, 'protein_primary'],
  [/beef|pork|meat|sausage|luncheon/i, 'protein_primary'],
  [/finfish|shellfish/i, 'protein_primary'],
  [/legume/i, 'legume'],
  [/fruit/i, 'fruit'],
  [/vegetable/i, 'vegetable'],
  [/dairy|egg/i, 'dairy'],
  [/cereal|grain|pasta|baked|bread/i, 'carb_primary'],
  [/fats|oils/i, 'fat'],
  [/nut|seed/i, 'fat'],
  [/breakfast/i, 'carb_primary'],
];
function roleFor(category, name) {
  for (const [re, role] of ROLE_BY_CATEGORY) if (re.test(category)) return role;
  if (/egg/i.test(name)) return 'protein_primary';
  if (/milk|cheese|yogurt/i.test(name)) return 'dairy';
  return 'mixed';
}
const GRAMS = {
  protein_primary: { minGrams: 0, maxGrams: 380, typicalGrams: 150 },
  carb_primary: { minGrams: 0, maxGrams: 400, typicalGrams: 150 },
  fruit: { minGrams: 0, maxGrams: 300, typicalGrams: 120 },
  vegetable: { minGrams: 0, maxGrams: 350, typicalGrams: 120 },
  dairy: { minGrams: 0, maxGrams: 300, typicalGrams: 150 },
  fat: { minGrams: 0, maxGrams: 60, typicalGrams: 20 },
  legume: { minGrams: 0, maxGrams: 300, typicalGrams: 120 },
  mixed: { minGrams: 0, maxGrams: 300, typicalGrams: 100 },
};
const AFFINITY = {
  protein_primary: ['almoco', 'jantar'],
  carb_primary: ['cafe', 'almoco', 'jantar'],
  fruit: ['cafe', 'lanche'],
  vegetable: ['almoco', 'jantar'],
  dairy: ['cafe', 'lanche'],
  fat: ['almoco', 'jantar', 'lanche'],
  legume: ['almoco', 'jantar'],
  mixed: ['almoco', 'jantar', 'lanche'],
};
function propertiesFor(category, name) {
  const s = `${category} ${name}`.toLowerCase();
  const dairyCat = /dairy/i.test(category);
  const has = (re) => re.test(s);
  const containsMilk = dairyCat && has(/milk|cheese|yogurt|butter|cream|whey|casein/);
  const glutenRisk = has(/wheat|barley|rye|flour|bread|pasta|noodle|cake|cookie|cracker|oat/);
  const wholeFoodCat = /fruit|vegetable|poultry|beef|pork|finfish|shellfish|legume|nut|egg/i.test(category);
  return {
    containsGluten: glutenRisk,
    containsLactose: containsMilk,
    containsMilkProtein: containsMilk,
    containsEgg: has(/\begg/),
    containsMeat: has(/beef|pork|chicken|turkey|lamb|veal|sausage|bacon|ham|duck|goose|meat|bison|venison/),
    containsFish: /finfish/i.test(category) || has(/fish|salmon|tuna|cod|trout|sardine|anchov|bass|tilapia|halibut|mackerel/),
    containsSoy: has(/soy|tofu|edamame/),
    containsPeanut: has(/peanut/),
    containsTreeNuts: has(/almond|walnut|cashew|pistachio|pecan|hazelnut|macadamia|chestnut|brazil nut/),
    containsShellfish: /shellfish/i.test(category) || has(/shrimp|crab|lobster|oyster|clam|mussel|scallop/),
    strictGlutenFreeEligible: wholeFoodCat && !glutenRisk,
  };
}
function cleanName(desc) {
  const n = String(desc || '').replace(/\s+/g, ' ').trim();
  return n.charAt(0).toUpperCase() + n.slice(1);
}
function slugify(name) {
  return name.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 60);
}

const seen = new Set();
const items = [];
let skipped = 0;
for (const f of foods) {
  const e = energy(f), p = protein(f), c = carbs(f), fa = fat(f);
  if (e == null || p == null || c == null || fa == null) { skipped++; continue; }
  // Guarda de sanidade: nenhum alimento tem mais de ~900 kcal/100 g (nem oleo puro).
  // Acima disso e erro de unidade na fonte — descarta em vez de envenenar o catalogo.
  if (e > 900) { skipped++; continue; }
  const category = f.foodCategory?.description || '';
  const name = cleanName(f.description);
  const role = roleFor(category, name);
  let id = `usda_${slugify(name)}`;
  if (seen.has(id)) id = `${id}_${f.fdcId}`;
  seen.add(id);
  items.push({
    id,
    namesByLanguage: { 'pt-BR': name, 'it-IT': name, 'en-US': name },
    aliases: [name.toLowerCase()],
    source: 'USDA_FOODDATA_CENTRAL',
    sourceRecordId: String(f.fdcId),
    nutritionPer100g: {
      calories: Math.round(e * 10) / 10,
      proteinGrams: Math.round(p * 10) / 10,
      carbsGrams: Math.round(c * 10) / 10,
      fatGrams: Math.round(fa * 10) / 10,
      fiberGrams: Math.round(fiber(f) * 10) / 10,
    },
    dietaryProperties: propertiesFor(category, name),
    role,
    ...GRAMS[role],
    mealAffinity: AFFINITY[role],
  });
}

const header = `// GERADO por scripts/import-usda-catalog.mjs — NÃO EDITAR À MÃO.
// Base alimentar completa do OpenNutrition (seed USDA FoodData Central,
// CC0/domínio público) convertida ao formato UnifiedFoodItem do GUTO.
// Nomes vêm da fonte em inglês (a fonte não traz PT/IT); os 29 itens
// curados do GUTO mantêm nomes trilíngues próprios. Propriedades dietéticas INFERIDAS (categoria + nome), SEM dado de
// alérgeno na fonte: ausência de informação NÃO é prova de segurança.
// A trava clínica NÃO COMO (filterUnifiedCatalogByFacts) governa o uso de tudo
// e NÃO admite importados para perfil com alergia clínica registrada.
import type { UnifiedFoodItem } from './guto-highs-nutrition';

export const IMPORTED_FOOD_CATALOG: readonly UnifiedFoodItem[] = `;
writeFileSync(join(root, 'lib/guto-food-catalog-imported.ts'), header + JSON.stringify(items, null, 1) + ';\n');
console.log(`imported=${items.length} skipped_incomplete=${skipped} total_seed=${foods.length}`);

