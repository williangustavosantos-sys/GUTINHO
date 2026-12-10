// GERADO por scripts/import-usda-catalog.mjs — NÃO EDITAR À MÃO.
// Base alimentar completa do OpenNutrition (seed USDA FoodData Central,
// CC0/domínio público) convertida ao formato UnifiedFoodItem do GUTO.
// Nomes vêm da fonte em inglês (a fonte não traz PT/IT); os 29 itens
// curados do GUTO mantêm nomes trilíngues próprios. Propriedades dietéticas INFERIDAS (categoria + nome), SEM dado de
// alérgeno na fonte: ausência de informação NÃO é prova de segurança.
// A trava
// clínica NÃO COMO (filterUnifiedCatalogByFacts) governa o uso de tudo.
import type { UnifiedFoodItem } from './guto-highs-nutrition';

export const IMPORTED_FOOD_CATALOG: readonly UnifiedFoodItem[] = [
 {
  "id": "usda_hummus_commercial",
  "namesByLanguage": {
   "pt-BR": "Hummus, commercial",
   "it-IT": "Hummus, commercial",
   "en-US": "Hummus, commercial"
  },
  "aliases": [
   "hummus, commercial"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "321358",
  "nutritionPer100g": {
   "calories": 960,
   "proteinGrams": 7.4,
   "carbsGrams": 14.9,
   "fatGrams": 17.1,
   "fiberGrams": 5.4
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "legume",
  "minGrams": 0,
  "maxGrams": 300,
  "typicalGrams": 120,
  "mealAffinity": [
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_tomatoes_grape_raw",
  "namesByLanguage": {
   "pt-BR": "Tomatoes, grape, raw",
   "it-IT": "Tomatoes, grape, raw",
   "en-US": "Tomatoes, grape, raw"
  },
  "aliases": [
   "tomatoes, grape, raw"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "321360",
  "nutritionPer100g": {
   "calories": 27,
   "proteinGrams": 0.8,
   "carbsGrams": 5.5,
   "fatGrams": 0.6,
   "fiberGrams": 2.1
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "vegetable",
  "minGrams": 0,
  "maxGrams": 350,
  "typicalGrams": 120,
  "mealAffinity": [
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_beans_snap_green_canned_regular_pack_drained_solids",
  "namesByLanguage": {
   "pt-BR": "Beans, snap, green, canned, regular pack, drained solids",
   "it-IT": "Beans, snap, green, canned, regular pack, drained solids",
   "en-US": "Beans, snap, green, canned, regular pack, drained solids"
  },
  "aliases": [
   "beans, snap, green, canned, regular pack, drained solids"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "321611",
  "nutritionPer100g": {
   "calories": 21,
   "proteinGrams": 1,
   "carbsGrams": 4.1,
   "fatGrams": 0.4,
   "fiberGrams": 0
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "vegetable",
  "minGrams": 0,
  "maxGrams": 350,
  "typicalGrams": 120,
  "mealAffinity": [
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_frankfurter_beef_unheated",
  "namesByLanguage": {
   "pt-BR": "Frankfurter, beef, unheated",
   "it-IT": "Frankfurter, beef, unheated",
   "en-US": "Frankfurter, beef, unheated"
  },
  "aliases": [
   "frankfurter, beef, unheated"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "323121",
  "nutritionPer100g": {
   "calories": 314,
   "proteinGrams": 11.7,
   "carbsGrams": 2.9,
   "fatGrams": 28,
   "fiberGrams": 0
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": true,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": false
  },
  "role": "protein_primary",
  "minGrams": 0,
  "maxGrams": 380,
  "typicalGrams": 150,
  "mealAffinity": [
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_nuts_almonds_dry_roasted_with_salt_added",
  "namesByLanguage": {
   "pt-BR": "Nuts, almonds, dry roasted, with salt added",
   "it-IT": "Nuts, almonds, dry roasted, with salt added",
   "en-US": "Nuts, almonds, dry roasted, with salt added"
  },
  "aliases": [
   "nuts, almonds, dry roasted, with salt added"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "323294",
  "nutritionPer100g": {
   "calories": 620,
   "proteinGrams": 20.4,
   "carbsGrams": 16.2,
   "fatGrams": 57.8,
   "fiberGrams": 11
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": true,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "fat",
  "minGrams": 0,
  "maxGrams": 60,
  "typicalGrams": 20,
  "mealAffinity": [
   "almoco",
   "jantar",
   "lanche"
  ]
 },
 {
  "id": "usda_kale_raw",
  "namesByLanguage": {
   "pt-BR": "Kale, raw",
   "it-IT": "Kale, raw",
   "en-US": "Kale, raw"
  },
  "aliases": [
   "kale, raw"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "323505",
  "nutritionPer100g": {
   "calories": 148,
   "proteinGrams": 2.9,
   "carbsGrams": 4.4,
   "fatGrams": 1.5,
   "fiberGrams": 4.1
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "vegetable",
  "minGrams": 0,
  "maxGrams": 350,
  "typicalGrams": 120,
  "mealAffinity": [
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_egg_whole_raw_frozen_pasteurized",
  "namesByLanguage": {
   "pt-BR": "Egg, whole, raw, frozen, pasteurized",
   "it-IT": "Egg, whole, raw, frozen, pasteurized",
   "en-US": "Egg, whole, raw, frozen, pasteurized"
  },
  "aliases": [
   "egg, whole, raw, frozen, pasteurized"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "323604",
  "nutritionPer100g": {
   "calories": 627,
   "proteinGrams": 12.3,
   "carbsGrams": 0.9,
   "fatGrams": 10.3,
   "fiberGrams": 0
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": true,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "dairy",
  "minGrams": 0,
  "maxGrams": 300,
  "typicalGrams": 150,
  "mealAffinity": [
   "cafe",
   "lanche"
  ]
 },
 {
  "id": "usda_egg_white_raw_frozen_pasteurized",
  "namesByLanguage": {
   "pt-BR": "Egg, white, raw, frozen, pasteurized",
   "it-IT": "Egg, white, raw, frozen, pasteurized",
   "en-US": "Egg, white, raw, frozen, pasteurized"
  },
  "aliases": [
   "egg, white, raw, frozen, pasteurized"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "323697",
  "nutritionPer100g": {
   "calories": 48,
   "proteinGrams": 10.1,
   "carbsGrams": 0.7,
   "fatGrams": 0.2,
   "fiberGrams": 0
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": true,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "dairy",
  "minGrams": 0,
  "maxGrams": 300,
  "typicalGrams": 150,
  "mealAffinity": [
   "cafe",
   "lanche"
  ]
 },
 {
  "id": "usda_egg_white_dried",
  "namesByLanguage": {
   "pt-BR": "Egg, white, dried",
   "it-IT": "Egg, white, dried",
   "en-US": "Egg, white, dried"
  },
  "aliases": [
   "egg, white, dried"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "323793",
  "nutritionPer100g": {
   "calories": 1570,
   "proteinGrams": 79.9,
   "carbsGrams": 6,
   "fatGrams": 0.7,
   "fiberGrams": 0
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": true,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "dairy",
  "minGrams": 0,
  "maxGrams": 300,
  "typicalGrams": 150,
  "mealAffinity": [
   "cafe",
   "lanche"
  ]
 },
 {
  "id": "usda_onion_rings_breaded_par_fried_frozen_prepared_heated_in_oven",
  "namesByLanguage": {
   "pt-BR": "Onion rings, breaded, par fried, frozen, prepared, heated in oven",
   "it-IT": "Onion rings, breaded, par fried, frozen, prepared, heated in oven",
   "en-US": "Onion rings, breaded, par fried, frozen, prepared, heated in oven"
  },
  "aliases": [
   "onion rings, breaded, par fried, frozen, prepared, heated in oven"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "324317",
  "nutritionPer100g": {
   "calories": 288,
   "proteinGrams": 4.5,
   "carbsGrams": 36.3,
   "fatGrams": 14.4,
   "fiberGrams": 2.4
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": false
  },
  "role": "vegetable",
  "minGrams": 0,
  "maxGrams": 350,
  "typicalGrams": 120,
  "mealAffinity": [
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_pickles_cucumber_dill_or_kosher_dill",
  "namesByLanguage": {
   "pt-BR": "Pickles, cucumber, dill or kosher dill",
   "it-IT": "Pickles, cucumber, dill or kosher dill",
   "en-US": "Pickles, cucumber, dill or kosher dill"
  },
  "aliases": [
   "pickles, cucumber, dill or kosher dill"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "324653",
  "nutritionPer100g": {
   "calories": 50,
   "proteinGrams": 0.5,
   "carbsGrams": 2,
   "fatGrams": 0.4,
   "fiberGrams": 1
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "vegetable",
  "minGrams": 0,
  "maxGrams": 350,
  "typicalGrams": 120,
  "mealAffinity": [
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_cheese_parmesan_grated",
  "namesByLanguage": {
   "pt-BR": "Cheese, parmesan, grated",
   "it-IT": "Cheese, parmesan, grated",
   "en-US": "Cheese, parmesan, grated"
  },
  "aliases": [
   "cheese, parmesan, grated"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "325036",
  "nutritionPer100g": {
   "calories": 421,
   "proteinGrams": 29.6,
   "carbsGrams": 12.4,
   "fatGrams": 28,
   "fiberGrams": 0
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": true,
   "containsMilkProtein": true,
   "containsEgg": true,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "dairy",
  "minGrams": 0,
  "maxGrams": 300,
  "typicalGrams": 150,
  "mealAffinity": [
   "cafe",
   "lanche"
  ]
 },
 {
  "id": "usda_cheese_pasteurized_process_american_vitamin_d_fortified",
  "namesByLanguage": {
   "pt-BR": "Cheese, pasteurized process, American, vitamin D fortified",
   "it-IT": "Cheese, pasteurized process, American, vitamin D fortified",
   "en-US": "Cheese, pasteurized process, American, vitamin D fortified"
  },
  "aliases": [
   "cheese, pasteurized process, american, vitamin d fortified"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "325198",
  "nutritionPer100g": {
   "calories": 1530,
   "proteinGrams": 18,
   "carbsGrams": 5.3,
   "fatGrams": 30.6,
   "fiberGrams": 0
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": true,
   "containsMilkProtein": true,
   "containsEgg": true,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "dairy",
  "minGrams": 0,
  "maxGrams": 300,
  "typicalGrams": 150,
  "mealAffinity": [
   "cafe",
   "lanche"
  ]
 },
 {
  "id": "usda_grapefruit_juice_white_canned_or_bottled_unsweetened",
  "namesByLanguage": {
   "pt-BR": "Grapefruit juice, white, canned or bottled, unsweetened",
   "it-IT": "Grapefruit juice, white, canned or bottled, unsweetened",
   "en-US": "Grapefruit juice, white, canned or bottled, unsweetened"
  },
  "aliases": [
   "grapefruit juice, white, canned or bottled, unsweetened"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "325287",
  "nutritionPer100g": {
   "calories": 157,
   "proteinGrams": 0.6,
   "carbsGrams": 7.6,
   "fatGrams": 0.7,
   "fiberGrams": 0.2
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "fruit",
  "minGrams": 0,
  "maxGrams": 300,
  "typicalGrams": 120,
  "mealAffinity": [
   "cafe",
   "lanche"
  ]
 },
 {
  "id": "usda_peaches_yellow_raw",
  "namesByLanguage": {
   "pt-BR": "Peaches, yellow, raw",
   "it-IT": "Peaches, yellow, raw",
   "en-US": "Peaches, yellow, raw"
  },
  "aliases": [
   "peaches, yellow, raw"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "325430",
  "nutritionPer100g": {
   "calories": 42,
   "proteinGrams": 0.9,
   "carbsGrams": 10.1,
   "fatGrams": 0.3,
   "fiberGrams": 1.5
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "fruit",
  "minGrams": 0,
  "maxGrams": 300,
  "typicalGrams": 120,
  "mealAffinity": [
   "cafe",
   "lanche"
  ]
 },
 {
  "id": "usda_seeds_sunflower_seed_kernels_dry_roasted_with_salt_added",
  "namesByLanguage": {
   "pt-BR": "Seeds, sunflower seed kernels, dry roasted, with salt added",
   "it-IT": "Seeds, sunflower seed kernels, dry roasted, with salt added",
   "en-US": "Seeds, sunflower seed kernels, dry roasted, with salt added"
  },
  "aliases": [
   "seeds, sunflower seed kernels, dry roasted, with salt added"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "325524",
  "nutritionPer100g": {
   "calories": 612,
   "proteinGrams": 21,
   "carbsGrams": 17.1,
   "fatGrams": 56.1,
   "fiberGrams": 10.3
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "fat",
  "minGrams": 0,
  "maxGrams": 60,
  "typicalGrams": 20,
  "mealAffinity": [
   "almoco",
   "jantar",
   "lanche"
  ]
 },
 {
  "id": "usda_kale_frozen_cooked_boiled_drained_without_salt",
  "namesByLanguage": {
   "pt-BR": "Kale, frozen, cooked, boiled, drained, without salt",
   "it-IT": "Kale, frozen, cooked, boiled, drained, without salt",
   "en-US": "Kale, frozen, cooked, boiled, drained, without salt"
  },
  "aliases": [
   "kale, frozen, cooked, boiled, drained, without salt"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "326196",
  "nutritionPer100g": {
   "calories": 36,
   "proteinGrams": 2.9,
   "carbsGrams": 5.3,
   "fatGrams": 1.2,
   "fiberGrams": 0
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "vegetable",
  "minGrams": 0,
  "maxGrams": 350,
  "typicalGrams": 120,
  "mealAffinity": [
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_mustard_prepared_yellow",
  "namesByLanguage": {
   "pt-BR": "Mustard, prepared, yellow",
   "it-IT": "Mustard, prepared, yellow",
   "en-US": "Mustard, prepared, yellow"
  },
  "aliases": [
   "mustard, prepared, yellow"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "326698",
  "nutritionPer100g": {
   "calories": 254,
   "proteinGrams": 4.3,
   "carbsGrams": 5.3,
   "fatGrams": 3.4,
   "fiberGrams": 4.3
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": false
  },
  "role": "mixed",
  "minGrams": 0,
  "maxGrams": 300,
  "typicalGrams": 100,
  "mealAffinity": [
   "almoco",
   "jantar",
   "lanche"
  ]
 },
 {
  "id": "usda_kiwifruit_green_raw",
  "namesByLanguage": {
   "pt-BR": "Kiwifruit, green, raw",
   "it-IT": "Kiwifruit, green, raw",
   "en-US": "Kiwifruit, green, raw"
  },
  "aliases": [
   "kiwifruit, green, raw"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "327046",
  "nutritionPer100g": {
   "calories": 58,
   "proteinGrams": 1.1,
   "carbsGrams": 14,
   "fatGrams": 0.4,
   "fiberGrams": 3
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "fruit",
  "minGrams": 0,
  "maxGrams": 300,
  "typicalGrams": 120,
  "mealAffinity": [
   "cafe",
   "lanche"
  ]
 },
 {
  "id": "usda_nectarines_raw",
  "namesByLanguage": {
   "pt-BR": "Nectarines, raw",
   "it-IT": "Nectarines, raw",
   "en-US": "Nectarines, raw"
  },
  "aliases": [
   "nectarines, raw"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "327357",
  "nutritionPer100g": {
   "calories": 163,
   "proteinGrams": 1.1,
   "carbsGrams": 9.2,
   "fatGrams": 0.3,
   "fiberGrams": 1.5
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "fruit",
  "minGrams": 0,
  "maxGrams": 300,
  "typicalGrams": 120,
  "mealAffinity": [
   "cafe",
   "lanche"
  ]
 },
 {
  "id": "usda_cheese_cheddar",
  "namesByLanguage": {
   "pt-BR": "Cheese, cheddar",
   "it-IT": "Cheese, cheddar",
   "en-US": "Cheese, cheddar"
  },
  "aliases": [
   "cheese, cheddar"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "328637",
  "nutritionPer100g": {
   "calories": 408,
   "proteinGrams": 23.3,
   "carbsGrams": 2.4,
   "fatGrams": 34,
   "fiberGrams": 0
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": true,
   "containsMilkProtein": true,
   "containsEgg": true,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "dairy",
  "minGrams": 0,
  "maxGrams": 300,
  "typicalGrams": 150,
  "mealAffinity": [
   "cafe",
   "lanche"
  ]
 },
 {
  "id": "usda_cheese_cottage_lowfat_2_milkfat",
  "namesByLanguage": {
   "pt-BR": "Cheese, cottage, lowfat, 2% milkfat",
   "it-IT": "Cheese, cottage, lowfat, 2% milkfat",
   "en-US": "Cheese, cottage, lowfat, 2% milkfat"
  },
  "aliases": [
   "cheese, cottage, lowfat, 2% milkfat"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "328841",
  "nutritionPer100g": {
   "calories": 84,
   "proteinGrams": 11,
   "carbsGrams": 4.3,
   "fatGrams": 2.3,
   "fiberGrams": 0
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": true,
   "containsMilkProtein": true,
   "containsEgg": true,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "dairy",
  "minGrams": 0,
  "maxGrams": 300,
  "typicalGrams": 150,
  "mealAffinity": [
   "cafe",
   "lanche"
  ]
 },
 {
  "id": "usda_cheese_mozzarella_low_moisture_part_skim",
  "namesByLanguage": {
   "pt-BR": "Cheese, mozzarella, low moisture, part-skim",
   "it-IT": "Cheese, mozzarella, low moisture, part-skim",
   "en-US": "Cheese, mozzarella, low moisture, part-skim"
  },
  "aliases": [
   "cheese, mozzarella, low moisture, part-skim"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "329370",
  "nutritionPer100g": {
   "calories": 1240,
   "proteinGrams": 23.7,
   "carbsGrams": 4.4,
   "fatGrams": 20.4,
   "fiberGrams": 0
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": true,
   "containsMilkProtein": true,
   "containsEgg": true,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "dairy",
  "minGrams": 0,
  "maxGrams": 300,
  "typicalGrams": 150,
  "mealAffinity": [
   "cafe",
   "lanche"
  ]
 },
 {
  "id": "usda_egg_whole_dried",
  "namesByLanguage": {
   "pt-BR": "Egg, whole, dried",
   "it-IT": "Egg, whole, dried",
   "en-US": "Egg, whole, dried"
  },
  "aliases": [
   "egg, whole, dried"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "329490",
  "nutritionPer100g": {
   "calories": 2410,
   "proteinGrams": 48.1,
   "carbsGrams": 1.9,
   "fatGrams": 39.8,
   "fiberGrams": 0
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": true,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "dairy",
  "minGrams": 0,
  "maxGrams": 300,
  "typicalGrams": 150,
  "mealAffinity": [
   "cafe",
   "lanche"
  ]
 },
 {
  "id": "usda_egg_yolk_raw_frozen_pasteurized",
  "namesByLanguage": {
   "pt-BR": "Egg, yolk, raw, frozen, pasteurized",
   "it-IT": "Egg, yolk, raw, frozen, pasteurized",
   "en-US": "Egg, yolk, raw, frozen, pasteurized"
  },
  "aliases": [
   "egg, yolk, raw, frozen, pasteurized"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "329596",
  "nutritionPer100g": {
   "calories": 296,
   "proteinGrams": 15.6,
   "carbsGrams": 0.6,
   "fatGrams": 25.1,
   "fiberGrams": 0
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": true,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "dairy",
  "minGrams": 0,
  "maxGrams": 300,
  "typicalGrams": 150,
  "mealAffinity": [
   "cafe",
   "lanche"
  ]
 },
 {
  "id": "usda_egg_yolk_dried",
  "namesByLanguage": {
   "pt-BR": "Egg, yolk, dried",
   "it-IT": "Egg, yolk, dried",
   "en-US": "Egg, yolk, dried"
  },
  "aliases": [
   "egg, yolk, dried"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "329716",
  "nutritionPer100g": {
   "calories": 654,
   "proteinGrams": 34.2,
   "carbsGrams": 1.1,
   "fatGrams": 55.5,
   "fiberGrams": 0
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": true,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "dairy",
  "minGrams": 0,
  "maxGrams": 300,
  "typicalGrams": 150,
  "mealAffinity": [
   "cafe",
   "lanche"
  ]
 },
 {
  "id": "usda_yogurt_greek_plain_nonfat",
  "namesByLanguage": {
   "pt-BR": "Yogurt, Greek, plain, nonfat",
   "it-IT": "Yogurt, Greek, plain, nonfat",
   "en-US": "Yogurt, Greek, plain, nonfat"
  },
  "aliases": [
   "yogurt, greek, plain, nonfat"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "330137",
  "nutritionPer100g": {
   "calories": 256,
   "proteinGrams": 10.3,
   "carbsGrams": 3.6,
   "fatGrams": 0.4,
   "fiberGrams": 0
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": true,
   "containsMilkProtein": true,
   "containsEgg": true,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "dairy",
  "minGrams": 0,
  "maxGrams": 300,
  "typicalGrams": 150,
  "mealAffinity": [
   "cafe",
   "lanche"
  ]
 },
 {
  "id": "usda_yogurt_greek_strawberry_nonfat",
  "namesByLanguage": {
   "pt-BR": "Yogurt, Greek, strawberry, nonfat",
   "it-IT": "Yogurt, Greek, strawberry, nonfat",
   "en-US": "Yogurt, Greek, strawberry, nonfat"
  },
  "aliases": [
   "yogurt, greek, strawberry, nonfat"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "330415",
  "nutritionPer100g": {
   "calories": 83,
   "proteinGrams": 8.1,
   "carbsGrams": 12.2,
   "fatGrams": 0.2,
   "fiberGrams": 0.6
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": true,
   "containsMilkProtein": true,
   "containsEgg": true,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "dairy",
  "minGrams": 0,
  "maxGrams": 300,
  "typicalGrams": 150,
  "mealAffinity": [
   "cafe",
   "lanche"
  ]
 },
 {
  "id": "usda_oil_coconut",
  "namesByLanguage": {
   "pt-BR": "Oil, coconut",
   "it-IT": "Oil, coconut",
   "en-US": "Oil, coconut"
  },
  "aliases": [
   "oil, coconut"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "330458",
  "nutritionPer100g": {
   "calories": 3480,
   "proteinGrams": 0,
   "carbsGrams": 0.8,
   "fatGrams": 99.1,
   "fiberGrams": 0
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": false
  },
  "role": "fat",
  "minGrams": 0,
  "maxGrams": 60,
  "typicalGrams": 20,
  "mealAffinity": [
   "almoco",
   "jantar",
   "lanche"
  ]
 },
 {
  "id": "usda_chicken_broilers_or_fryers_drumstick_meat_only_cooked_braise",
  "namesByLanguage": {
   "pt-BR": "Chicken, broilers or fryers, drumstick, meat only, cooked, braised",
   "it-IT": "Chicken, broilers or fryers, drumstick, meat only, cooked, braised",
   "en-US": "Chicken, broilers or fryers, drumstick, meat only, cooked, braised"
  },
  "aliases": [
   "chicken, broilers or fryers, drumstick, meat only, cooked, braised"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "331897",
  "nutritionPer100g": {
   "calories": 652,
   "proteinGrams": 23.9,
   "carbsGrams": 0,
   "fatGrams": 6,
   "fiberGrams": 0
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": true,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": false
  },
  "role": "protein_primary",
  "minGrams": 0,
  "maxGrams": 380,
  "typicalGrams": 150,
  "mealAffinity": [
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_chicken_broiler_or_fryers_breast_skinless_boneless_meat_only",
  "namesByLanguage": {
   "pt-BR": "Chicken, broiler or fryers, breast, skinless, boneless, meat only, cooked, braised",
   "it-IT": "Chicken, broiler or fryers, breast, skinless, boneless, meat only, cooked, braised",
   "en-US": "Chicken, broiler or fryers, breast, skinless, boneless, meat only, cooked, braised"
  },
  "aliases": [
   "chicken, broiler or fryers, breast, skinless, boneless, meat only, cooked, braised"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "331960",
  "nutritionPer100g": {
   "calories": 166,
   "proteinGrams": 32.1,
   "carbsGrams": 0,
   "fatGrams": 3.2,
   "fiberGrams": 0
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": true,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": false
  },
  "role": "protein_primary",
  "minGrams": 0,
  "maxGrams": 380,
  "typicalGrams": 150,
  "mealAffinity": [
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_sauce_pasta_spaghetti_marinara_ready_to_serve",
  "namesByLanguage": {
   "pt-BR": "Sauce, pasta, spaghetti/marinara, ready-to-serve",
   "it-IT": "Sauce, pasta, spaghetti/marinara, ready-to-serve",
   "en-US": "Sauce, pasta, spaghetti/marinara, ready-to-serve"
  },
  "aliases": [
   "sauce, pasta, spaghetti/marinara, ready-to-serve"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "332282",
  "nutritionPer100g": {
   "calories": 45,
   "proteinGrams": 1.4,
   "carbsGrams": 8.1,
   "fatGrams": 1.5,
   "fiberGrams": 1.8
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": false
  },
  "role": "mixed",
  "minGrams": 0,
  "maxGrams": 300,
  "typicalGrams": 100,
  "mealAffinity": [
   "almoco",
   "jantar",
   "lanche"
  ]
 },
 {
  "id": "usda_ham_sliced_pre_packaged_deli_meat_96_fat_free_water_added",
  "namesByLanguage": {
   "pt-BR": "Ham, sliced, pre-packaged, deli meat (96%fat free, water added)",
   "it-IT": "Ham, sliced, pre-packaged, deli meat (96%fat free, water added)",
   "en-US": "Ham, sliced, pre-packaged, deli meat (96%fat free, water added)"
  },
  "aliases": [
   "ham, sliced, pre-packaged, deli meat (96%fat free, water added)"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "332397",
  "nutritionPer100g": {
   "calories": 443,
   "proteinGrams": 16.7,
   "carbsGrams": 0.3,
   "fatGrams": 3.7,
   "fiberGrams": 0
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": true,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": false
  },
  "role": "protein_primary",
  "minGrams": 0,
  "maxGrams": 380,
  "typicalGrams": 150,
  "mealAffinity": [
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_olives_green_manzanilla_stuffed_with_pimiento",
  "namesByLanguage": {
   "pt-BR": "Olives, green, Manzanilla, stuffed with pimiento",
   "it-IT": "Olives, green, Manzanilla, stuffed with pimiento",
   "en-US": "Olives, green, Manzanilla, stuffed with pimiento"
  },
  "aliases": [
   "olives, green, manzanilla, stuffed with pimiento"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "332791",
  "nutritionPer100g": {
   "calories": 130,
   "proteinGrams": 1.2,
   "carbsGrams": 5,
   "fatGrams": 12.9,
   "fiberGrams": 4
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "fruit",
  "minGrams": 0,
  "maxGrams": 300,
  "typicalGrams": 120,
  "mealAffinity": [
   "cafe",
   "lanche"
  ]
 },
 {
  "id": "usda_cookies_oatmeal_soft_with_raisins",
  "namesByLanguage": {
   "pt-BR": "Cookies, oatmeal, soft, with raisins",
   "it-IT": "Cookies, oatmeal, soft, with raisins",
   "en-US": "Cookies, oatmeal, soft, with raisins"
  },
  "aliases": [
   "cookies, oatmeal, soft, with raisins"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "333008",
  "nutritionPer100g": {
   "calories": 430,
   "proteinGrams": 5.8,
   "carbsGrams": 69.6,
   "fatGrams": 14.3,
   "fiberGrams": 3.3
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": false
  },
  "role": "carb_primary",
  "minGrams": 0,
  "maxGrams": 400,
  "typicalGrams": 150,
  "mealAffinity": [
   "cafe",
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_tomatoes_canned_red_ripe_diced",
  "namesByLanguage": {
   "pt-BR": "Tomatoes, canned, red, ripe, diced",
   "it-IT": "Tomatoes, canned, red, ripe, diced",
   "en-US": "Tomatoes, canned, red, ripe, diced"
  },
  "aliases": [
   "tomatoes, canned, red, ripe, diced"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "333281",
  "nutritionPer100g": {
   "calories": 18,
   "proteinGrams": 0.8,
   "carbsGrams": 3.3,
   "fatGrams": 0.5,
   "fiberGrams": 0
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "vegetable",
  "minGrams": 0,
  "maxGrams": 350,
  "typicalGrams": 120,
  "mealAffinity": [
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_fish_haddock_raw",
  "namesByLanguage": {
   "pt-BR": "Fish, haddock, raw",
   "it-IT": "Fish, haddock, raw",
   "en-US": "Fish, haddock, raw"
  },
  "aliases": [
   "fish, haddock, raw"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "333374",
  "nutritionPer100g": {
   "calories": 74,
   "proteinGrams": 16.3,
   "carbsGrams": 0,
   "fatGrams": 0.5,
   "fiberGrams": 0
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": true,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": true,
   "strictGlutenFreeEligible": true
  },
  "role": "protein_primary",
  "minGrams": 0,
  "maxGrams": 380,
  "typicalGrams": 150,
  "mealAffinity": [
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_fish_pollock_raw",
  "namesByLanguage": {
   "pt-BR": "Fish, pollock, raw",
   "it-IT": "Fish, pollock, raw",
   "en-US": "Fish, pollock, raw"
  },
  "aliases": [
   "fish, pollock, raw"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "333476",
  "nutritionPer100g": {
   "calories": 56,
   "proteinGrams": 12.3,
   "carbsGrams": 0,
   "fatGrams": 0.4,
   "fiberGrams": 0
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": true,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": true,
   "strictGlutenFreeEligible": true
  },
  "role": "protein_primary",
  "minGrams": 0,
  "maxGrams": 380,
  "typicalGrams": 150,
  "mealAffinity": [
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_fish_tuna_light_canned_in_water_drained_solids",
  "namesByLanguage": {
   "pt-BR": "Fish, tuna, light, canned in water, drained solids",
   "it-IT": "Fish, tuna, light, canned in water, drained solids",
   "en-US": "Fish, tuna, light, canned in water, drained solids"
  },
  "aliases": [
   "fish, tuna, light, canned in water, drained solids"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "334194",
  "nutritionPer100g": {
   "calories": 90,
   "proteinGrams": 19,
   "carbsGrams": 0.1,
   "fatGrams": 0.9,
   "fiberGrams": 0
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": true,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": true,
   "strictGlutenFreeEligible": true
  },
  "role": "protein_primary",
  "minGrams": 0,
  "maxGrams": 380,
  "typicalGrams": 150,
  "mealAffinity": [
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_restaurant_chinese_fried_rice_without_meat",
  "namesByLanguage": {
   "pt-BR": "Restaurant, Chinese, fried rice, without meat",
   "it-IT": "Restaurant, Chinese, fried rice, without meat",
   "en-US": "Restaurant, Chinese, fried rice, without meat"
  },
  "aliases": [
   "restaurant, chinese, fried rice, without meat"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "334536",
  "nutritionPer100g": {
   "calories": 174,
   "proteinGrams": 3.8,
   "carbsGrams": 32.5,
   "fatGrams": 3.2,
   "fiberGrams": 0
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": true,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": false
  },
  "role": "mixed",
  "minGrams": 0,
  "maxGrams": 300,
  "typicalGrams": 100,
  "mealAffinity": [
   "almoco",
   "jantar",
   "lanche"
  ]
 },
 {
  "id": "usda_restaurant_latino_tamale_pork",
  "namesByLanguage": {
   "pt-BR": "Restaurant, Latino, tamale, pork",
   "it-IT": "Restaurant, Latino, tamale, pork",
   "en-US": "Restaurant, Latino, tamale, pork"
  },
  "aliases": [
   "restaurant, latino, tamale, pork"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "334628",
  "nutritionPer100g": {
   "calories": 728,
   "proteinGrams": 7.4,
   "carbsGrams": 15.8,
   "fatGrams": 9,
   "fiberGrams": 2.4
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": true,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": false
  },
  "role": "mixed",
  "minGrams": 0,
  "maxGrams": 300,
  "typicalGrams": 100,
  "mealAffinity": [
   "almoco",
   "jantar",
   "lanche"
  ]
 },
 {
  "id": "usda_restaurant_latino_pupusas_con_frijoles_pupusas_bean",
  "namesByLanguage": {
   "pt-BR": "Restaurant, Latino, pupusas con frijoles (pupusas, bean)",
   "it-IT": "Restaurant, Latino, pupusas con frijoles (pupusas, bean)",
   "en-US": "Restaurant, Latino, pupusas con frijoles (pupusas, bean)"
  },
  "aliases": [
   "restaurant, latino, pupusas con frijoles (pupusas, bean)"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "334720",
  "nutritionPer100g": {
   "calories": 959,
   "proteinGrams": 5.6,
   "carbsGrams": 31.5,
   "fatGrams": 9,
   "fiberGrams": 5.8
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": false
  },
  "role": "mixed",
  "minGrams": 0,
  "maxGrams": 300,
  "typicalGrams": 100,
  "mealAffinity": [
   "almoco",
   "jantar",
   "lanche"
  ]
 },
 {
  "id": "usda_beef_loin_tenderloin_roast_separable_lean_only_boneless_trim",
  "namesByLanguage": {
   "pt-BR": "Beef, loin, tenderloin roast, separable lean only, boneless, trimmed to 0\" fat, select, cooked, roasted",
   "it-IT": "Beef, loin, tenderloin roast, separable lean only, boneless, trimmed to 0\" fat, select, cooked, roasted",
   "en-US": "Beef, loin, tenderloin roast, separable lean only, boneless, trimmed to 0\" fat, select, cooked, roasted"
  },
  "aliases": [
   "beef, loin, tenderloin roast, separable lean only, boneless, trimmed to 0\" fat, select, cooked, roasted"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "746758",
  "nutritionPer100g": {
   "calories": 176,
   "proteinGrams": 27.7,
   "carbsGrams": 0,
   "fatGrams": 6.4,
   "fiberGrams": 0
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": true,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "protein_primary",
  "minGrams": 0,
  "maxGrams": 380,
  "typicalGrams": 150,
  "mealAffinity": [
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_beef_loin_top_loin_steak_boneless_lip_on_separable_lean_only",
  "namesByLanguage": {
   "pt-BR": "Beef, loin, top loin steak, boneless, lip-on, separable lean only, trimmed to 1/8\" fat, choice, raw",
   "it-IT": "Beef, loin, top loin steak, boneless, lip-on, separable lean only, trimmed to 1/8\" fat, choice, raw",
   "en-US": "Beef, loin, top loin steak, boneless, lip-on, separable lean only, trimmed to 1/8\" fat, choice, raw"
  },
  "aliases": [
   "beef, loin, top loin steak, boneless, lip-on, separable lean only, trimmed to 1/8\" fat, choice, raw"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "746759",
  "nutritionPer100g": {
   "calories": 155,
   "proteinGrams": 22.8,
   "carbsGrams": 0,
   "fatGrams": 6.4,
   "fiberGrams": 0
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": true,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "protein_primary",
  "minGrams": 0,
  "maxGrams": 380,
  "typicalGrams": 150,
  "mealAffinity": [
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_beef_round_eye_of_round_roast_boneless_separable_lean_only_t",
  "namesByLanguage": {
   "pt-BR": "Beef, round, eye of round roast, boneless, separable lean only, trimmed to 0\" fat, select, raw",
   "it-IT": "Beef, round, eye of round roast, boneless, separable lean only, trimmed to 0\" fat, select, raw",
   "en-US": "Beef, round, eye of round roast, boneless, separable lean only, trimmed to 0\" fat, select, raw"
  },
  "aliases": [
   "beef, round, eye of round roast, boneless, separable lean only, trimmed to 0\" fat, select, raw"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "746760",
  "nutritionPer100g": {
   "calories": 512,
   "proteinGrams": 23.4,
   "carbsGrams": 0,
   "fatGrams": 2.5,
   "fiberGrams": 0
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": true,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "protein_primary",
  "minGrams": 0,
  "maxGrams": 380,
  "typicalGrams": 150,
  "mealAffinity": [
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_beef_round_top_round_roast_boneless_separable_lean_only_trim",
  "namesByLanguage": {
   "pt-BR": "Beef, round, top round roast, boneless, separable lean only, trimmed to 0\" fat, select, raw",
   "it-IT": "Beef, round, top round roast, boneless, separable lean only, trimmed to 0\" fat, select, raw",
   "en-US": "Beef, round, top round roast, boneless, separable lean only, trimmed to 0\" fat, select, raw"
  },
  "aliases": [
   "beef, round, top round roast, boneless, separable lean only, trimmed to 0\" fat, select, raw"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "746761",
  "nutritionPer100g": {
   "calories": 123,
   "proteinGrams": 23.7,
   "carbsGrams": 0,
   "fatGrams": 2.4,
   "fiberGrams": 0
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": true,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "protein_primary",
  "minGrams": 0,
  "maxGrams": 380,
  "typicalGrams": 150,
  "mealAffinity": [
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_beef_short_loin_porterhouse_steak_separable_lean_only_trimme",
  "namesByLanguage": {
   "pt-BR": "Beef, short loin, porterhouse steak, separable lean only, trimmed to 1/8\" fat, select, raw",
   "it-IT": "Beef, short loin, porterhouse steak, separable lean only, trimmed to 1/8\" fat, select, raw",
   "en-US": "Beef, short loin, porterhouse steak, separable lean only, trimmed to 1/8\" fat, select, raw"
  },
  "aliases": [
   "beef, short loin, porterhouse steak, separable lean only, trimmed to 1/8\" fat, select, raw"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "746762",
  "nutritionPer100g": {
   "calories": 145,
   "proteinGrams": 22.7,
   "carbsGrams": 0,
   "fatGrams": 5.3,
   "fiberGrams": 0
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": true,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "protein_primary",
  "minGrams": 0,
  "maxGrams": 380,
  "typicalGrams": 150,
  "mealAffinity": [
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_beef_short_loin_t_bone_steak_bone_in_separable_lean_only_tri",
  "namesByLanguage": {
   "pt-BR": "Beef, short loin, t-bone steak, bone-in, separable lean only, trimmed to 1/8\" fat, choice, cooked, grilled",
   "it-IT": "Beef, short loin, t-bone steak, bone-in, separable lean only, trimmed to 1/8\" fat, choice, cooked, grilled",
   "en-US": "Beef, short loin, t-bone steak, bone-in, separable lean only, trimmed to 1/8\" fat, choice, cooked, grilled"
  },
  "aliases": [
   "beef, short loin, t-bone steak, bone-in, separable lean only, trimmed to 1/8\" fat, choice, cooked, grilled"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "746763",
  "nutritionPer100g": {
   "calories": 918,
   "proteinGrams": 27.3,
   "carbsGrams": 0,
   "fatGrams": 11.4,
   "fiberGrams": 0
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": true,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "protein_primary",
  "minGrams": 0,
  "maxGrams": 380,
  "typicalGrams": 150,
  "mealAffinity": [
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_carrots_frozen_unprepared",
  "namesByLanguage": {
   "pt-BR": "Carrots, frozen, unprepared",
   "it-IT": "Carrots, frozen, unprepared",
   "en-US": "Carrots, frozen, unprepared"
  },
  "aliases": [
   "carrots, frozen, unprepared"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "746764",
  "nutritionPer100g": {
   "calories": 37,
   "proteinGrams": 0.8,
   "carbsGrams": 7.9,
   "fatGrams": 0.5,
   "fiberGrams": 3.2
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "vegetable",
  "minGrams": 0,
  "maxGrams": 350,
  "typicalGrams": 120,
  "mealAffinity": [
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_cheese_dry_white_queso_seco",
  "namesByLanguage": {
   "pt-BR": "Cheese, dry white, queso seco",
   "it-IT": "Cheese, dry white, queso seco",
   "en-US": "Cheese, dry white, queso seco"
  },
  "aliases": [
   "cheese, dry white, queso seco"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "746765",
  "nutritionPer100g": {
   "calories": 1360,
   "proteinGrams": 24.5,
   "carbsGrams": 2.1,
   "fatGrams": 24.3,
   "fiberGrams": 0
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": true,
   "containsMilkProtein": true,
   "containsEgg": true,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "dairy",
  "minGrams": 0,
  "maxGrams": 300,
  "typicalGrams": 150,
  "mealAffinity": [
   "cafe",
   "lanche"
  ]
 },
 {
  "id": "usda_cheese_ricotta_whole_milk",
  "namesByLanguage": {
   "pt-BR": "Cheese, ricotta, whole milk",
   "it-IT": "Cheese, ricotta, whole milk",
   "en-US": "Cheese, ricotta, whole milk"
  },
  "aliases": [
   "cheese, ricotta, whole milk"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "746766",
  "nutritionPer100g": {
   "calories": 657,
   "proteinGrams": 7.8,
   "carbsGrams": 6.9,
   "fatGrams": 11,
   "fiberGrams": 0
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": true,
   "containsMilkProtein": true,
   "containsEgg": true,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "dairy",
  "minGrams": 0,
  "maxGrams": 300,
  "typicalGrams": 150,
  "mealAffinity": [
   "cafe",
   "lanche"
  ]
 },
 {
  "id": "usda_cheese_swiss",
  "namesByLanguage": {
   "pt-BR": "Cheese, swiss",
   "it-IT": "Cheese, swiss",
   "en-US": "Cheese, swiss"
  },
  "aliases": [
   "cheese, swiss"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "746767",
  "nutritionPer100g": {
   "calories": 393,
   "proteinGrams": 27,
   "carbsGrams": 1.4,
   "fatGrams": 31,
   "fiberGrams": 0
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": true,
   "containsMilkProtein": true,
   "containsEgg": true,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "dairy",
  "minGrams": 0,
  "maxGrams": 300,
  "typicalGrams": 150,
  "mealAffinity": [
   "cafe",
   "lanche"
  ]
 },
 {
  "id": "usda_figs_dried_uncooked",
  "namesByLanguage": {
   "pt-BR": "Figs, dried, uncooked",
   "it-IT": "Figs, dried, uncooked",
   "en-US": "Figs, dried, uncooked"
  },
  "aliases": [
   "figs, dried, uncooked"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "746768",
  "nutritionPer100g": {
   "calories": 1040,
   "proteinGrams": 3.3,
   "carbsGrams": 63.9,
   "fatGrams": 0.9,
   "fiberGrams": 9.8
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "fruit",
  "minGrams": 0,
  "maxGrams": 300,
  "typicalGrams": 120,
  "mealAffinity": [
   "cafe",
   "lanche"
  ]
 },
 {
  "id": "usda_lettuce_cos_or_romaine_raw",
  "namesByLanguage": {
   "pt-BR": "Lettuce, cos or romaine, raw",
   "it-IT": "Lettuce, cos or romaine, raw",
   "en-US": "Lettuce, cos or romaine, raw"
  },
  "aliases": [
   "lettuce, cos or romaine, raw"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "746769",
  "nutritionPer100g": {
   "calories": 17,
   "proteinGrams": 1.2,
   "carbsGrams": 3.2,
   "fatGrams": 0.3,
   "fiberGrams": 1.8
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "vegetable",
  "minGrams": 0,
  "maxGrams": 350,
  "typicalGrams": 120,
  "mealAffinity": [
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_melons_cantaloupe_raw",
  "namesByLanguage": {
   "pt-BR": "Melons, cantaloupe, raw",
   "it-IT": "Melons, cantaloupe, raw",
   "en-US": "Melons, cantaloupe, raw"
  },
  "aliases": [
   "melons, cantaloupe, raw"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "746770",
  "nutritionPer100g": {
   "calories": 34,
   "proteinGrams": 0.8,
   "carbsGrams": 8.2,
   "fatGrams": 0.2,
   "fiberGrams": 0.8
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "fruit",
  "minGrams": 0,
  "maxGrams": 300,
  "typicalGrams": 120,
  "mealAffinity": [
   "cafe",
   "lanche"
  ]
 },
 {
  "id": "usda_oranges_raw_navels",
  "namesByLanguage": {
   "pt-BR": "Oranges, raw, navels",
   "it-IT": "Oranges, raw, navels",
   "en-US": "Oranges, raw, navels"
  },
  "aliases": [
   "oranges, raw, navels"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "746771",
  "nutritionPer100g": {
   "calories": 47,
   "proteinGrams": 0.9,
   "carbsGrams": 11.8,
   "fatGrams": 0.2,
   "fiberGrams": 2
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "fruit",
  "minGrams": 0,
  "maxGrams": 300,
  "typicalGrams": 120,
  "mealAffinity": [
   "cafe",
   "lanche"
  ]
 },
 {
  "id": "usda_milk_lowfat_fluid_1_milkfat_with_added_vitamin_a_and_vitamin",
  "namesByLanguage": {
   "pt-BR": "Milk, lowfat, fluid, 1% milkfat, with added vitamin A and vitamin D",
   "it-IT": "Milk, lowfat, fluid, 1% milkfat, with added vitamin A and vitamin D",
   "en-US": "Milk, lowfat, fluid, 1% milkfat, with added vitamin A and vitamin D"
  },
  "aliases": [
   "milk, lowfat, fluid, 1% milkfat, with added vitamin a and vitamin d"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "746772",
  "nutritionPer100g": {
   "calories": 179,
   "proteinGrams": 3.4,
   "carbsGrams": 5.2,
   "fatGrams": 1,
   "fiberGrams": 0
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": true,
   "containsMilkProtein": true,
   "containsEgg": true,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "dairy",
  "minGrams": 0,
  "maxGrams": 300,
  "typicalGrams": 150,
  "mealAffinity": [
   "cafe",
   "lanche"
  ]
 },
 {
  "id": "usda_pears_raw_bartlett",
  "namesByLanguage": {
   "pt-BR": "Pears, raw, bartlett",
   "it-IT": "Pears, raw, bartlett",
   "en-US": "Pears, raw, bartlett"
  },
  "aliases": [
   "pears, raw, bartlett"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "746773",
  "nutritionPer100g": {
   "calories": 238,
   "proteinGrams": 0.4,
   "carbsGrams": 15.1,
   "fatGrams": 0.2,
   "fiberGrams": 3.1
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "fruit",
  "minGrams": 0,
  "maxGrams": 300,
  "typicalGrams": 120,
  "mealAffinity": [
   "cafe",
   "lanche"
  ]
 },
 {
  "id": "usda_restaurant_chinese_sweet_and_sour_pork",
  "namesByLanguage": {
   "pt-BR": "Restaurant, Chinese, sweet and sour pork",
   "it-IT": "Restaurant, Chinese, sweet and sour pork",
   "en-US": "Restaurant, Chinese, sweet and sour pork"
  },
  "aliases": [
   "restaurant, chinese, sweet and sour pork"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "746774",
  "nutritionPer100g": {
   "calories": 1090,
   "proteinGrams": 8.9,
   "carbsGrams": 25.5,
   "fatGrams": 13.6,
   "fiberGrams": 1
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": true,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": false
  },
  "role": "mixed",
  "minGrams": 0,
  "maxGrams": 300,
  "typicalGrams": 100,
  "mealAffinity": [
   "almoco",
   "jantar",
   "lanche"
  ]
 },
 {
  "id": "usda_milk_nonfat_fluid_with_added_vitamin_a_and_vitamin_d_fat_fre",
  "namesByLanguage": {
   "pt-BR": "Milk, nonfat, fluid, with added vitamin A and vitamin D (fat free or skim)",
   "it-IT": "Milk, nonfat, fluid, with added vitamin A and vitamin D (fat free or skim)",
   "en-US": "Milk, nonfat, fluid, with added vitamin A and vitamin D (fat free or skim)"
  },
  "aliases": [
   "milk, nonfat, fluid, with added vitamin a and vitamin d (fat free or skim)"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "746776",
  "nutritionPer100g": {
   "calories": 34,
   "proteinGrams": 3.4,
   "carbsGrams": 4.9,
   "fatGrams": 0.1,
   "fiberGrams": 0
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": true,
   "containsMilkProtein": true,
   "containsEgg": true,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "dairy",
  "minGrams": 0,
  "maxGrams": 300,
  "typicalGrams": 150,
  "mealAffinity": [
   "cafe",
   "lanche"
  ]
 },
 {
  "id": "usda_sauce_salsa_ready_to_serve",
  "namesByLanguage": {
   "pt-BR": "Sauce, salsa, ready-to-serve",
   "it-IT": "Sauce, salsa, ready-to-serve",
   "en-US": "Sauce, salsa, ready-to-serve"
  },
  "aliases": [
   "sauce, salsa, ready-to-serve"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "746777",
  "nutritionPer100g": {
   "calories": 122,
   "proteinGrams": 1.4,
   "carbsGrams": 6.7,
   "fatGrams": 0.2,
   "fiberGrams": 1.8
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": false
  },
  "role": "mixed",
  "minGrams": 0,
  "maxGrams": 300,
  "typicalGrams": 100,
  "mealAffinity": [
   "almoco",
   "jantar",
   "lanche"
  ]
 },
 {
  "id": "usda_milk_reduced_fat_fluid_2_milkfat_with_added_vitamin_a_and_vi",
  "namesByLanguage": {
   "pt-BR": "Milk, reduced fat, fluid, 2% milkfat, with added vitamin A and vitamin D",
   "it-IT": "Milk, reduced fat, fluid, 2% milkfat, with added vitamin A and vitamin D",
   "en-US": "Milk, reduced fat, fluid, 2% milkfat, with added vitamin A and vitamin D"
  },
  "aliases": [
   "milk, reduced fat, fluid, 2% milkfat, with added vitamin a and vitamin d"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "746778",
  "nutritionPer100g": {
   "calories": 209,
   "proteinGrams": 3.4,
   "carbsGrams": 4.9,
   "fatGrams": 1.9,
   "fiberGrams": 0
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": true,
   "containsMilkProtein": true,
   "containsEgg": true,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "dairy",
  "minGrams": 0,
  "maxGrams": 300,
  "typicalGrams": 150,
  "mealAffinity": [
   "cafe",
   "lanche"
  ]
 },
 {
  "id": "usda_sausage_breakfast_sausage_beef_pre_cooked_unprepared",
  "namesByLanguage": {
   "pt-BR": "Sausage, breakfast sausage, beef, pre-cooked, unprepared",
   "it-IT": "Sausage, breakfast sausage, beef, pre-cooked, unprepared",
   "en-US": "Sausage, breakfast sausage, beef, pre-cooked, unprepared"
  },
  "aliases": [
   "sausage, breakfast sausage, beef, pre-cooked, unprepared"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "746779",
  "nutritionPer100g": {
   "calories": 328,
   "proteinGrams": 13.3,
   "carbsGrams": 3.4,
   "fatGrams": 28.7,
   "fiberGrams": 0
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": true,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": false
  },
  "role": "protein_primary",
  "minGrams": 0,
  "maxGrams": 380,
  "typicalGrams": 150,
  "mealAffinity": [
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_sausage_italian_pork_mild_cooked_pan_fried",
  "namesByLanguage": {
   "pt-BR": "Sausage, Italian, pork, mild, cooked, pan-fried",
   "it-IT": "Sausage, Italian, pork, mild, cooked, pan-fried",
   "en-US": "Sausage, Italian, pork, mild, cooked, pan-fried"
  },
  "aliases": [
   "sausage, italian, pork, mild, cooked, pan-fried"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "746780",
  "nutritionPer100g": {
   "calories": 322,
   "proteinGrams": 18.2,
   "carbsGrams": 2.2,
   "fatGrams": 26.2,
   "fiberGrams": 0
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": true,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": false
  },
  "role": "protein_primary",
  "minGrams": 0,
  "maxGrams": 380,
  "typicalGrams": 150,
  "mealAffinity": [
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_sausage_pork_chorizo_link_or_ground_cooked_pan_fried",
  "namesByLanguage": {
   "pt-BR": "Sausage, pork, chorizo, link or ground, cooked, pan-fried",
   "it-IT": "Sausage, pork, chorizo, link or ground, cooked, pan-fried",
   "en-US": "Sausage, pork, chorizo, link or ground, cooked, pan-fried"
  },
  "aliases": [
   "sausage, pork, chorizo, link or ground, cooked, pan-fried"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "746781",
  "nutritionPer100g": {
   "calories": 346,
   "proteinGrams": 19.3,
   "carbsGrams": 2.6,
   "fatGrams": 28.1,
   "fiberGrams": 0
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": true,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": false
  },
  "role": "protein_primary",
  "minGrams": 0,
  "maxGrams": 380,
  "typicalGrams": 150,
  "mealAffinity": [
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_milk_whole_3_25_milkfat_with_added_vitamin_d",
  "namesByLanguage": {
   "pt-BR": "Milk, whole, 3.25% milkfat, with added vitamin D",
   "it-IT": "Milk, whole, 3.25% milkfat, with added vitamin D",
   "en-US": "Milk, whole, 3.25% milkfat, with added vitamin D"
  },
  "aliases": [
   "milk, whole, 3.25% milkfat, with added vitamin d"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "746782",
  "nutritionPer100g": {
   "calories": 60,
   "proteinGrams": 3.3,
   "carbsGrams": 4.6,
   "fatGrams": 3.2,
   "fiberGrams": 0
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": true,
   "containsMilkProtein": true,
   "containsEgg": true,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "dairy",
  "minGrams": 0,
  "maxGrams": 300,
  "typicalGrams": 150,
  "mealAffinity": [
   "cafe",
   "lanche"
  ]
 },
 {
  "id": "usda_sausage_turkey_breakfast_links_mild_raw",
  "namesByLanguage": {
   "pt-BR": "Sausage, turkey, breakfast links, mild, raw",
   "it-IT": "Sausage, turkey, breakfast links, mild, raw",
   "en-US": "Sausage, turkey, breakfast links, mild, raw"
  },
  "aliases": [
   "sausage, turkey, breakfast links, mild, raw"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "746783",
  "nutritionPer100g": {
   "calories": 706,
   "proteinGrams": 16.7,
   "carbsGrams": 0.9,
   "fatGrams": 10.4,
   "fiberGrams": 0
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": true,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": false
  },
  "role": "protein_primary",
  "minGrams": 0,
  "maxGrams": 380,
  "typicalGrams": 150,
  "mealAffinity": [
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_sugars_granulated",
  "namesByLanguage": {
   "pt-BR": "Sugars, granulated",
   "it-IT": "Sugars, granulated",
   "en-US": "Sugars, granulated"
  },
  "aliases": [
   "sugars, granulated"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "746784",
  "nutritionPer100g": {
   "calories": 1610,
   "proteinGrams": 0,
   "carbsGrams": 99.6,
   "fatGrams": 0.3,
   "fiberGrams": 0
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": false
  },
  "role": "mixed",
  "minGrams": 0,
  "maxGrams": 300,
  "typicalGrams": 100,
  "mealAffinity": [
   "almoco",
   "jantar",
   "lanche"
  ]
 },
 {
  "id": "usda_turkey_ground_93_lean_7_fat_pan_broiled_crumbles",
  "namesByLanguage": {
   "pt-BR": "Turkey, ground, 93% lean, 7% fat, pan-broiled crumbles",
   "it-IT": "Turkey, ground, 93% lean, 7% fat, pan-broiled crumbles",
   "en-US": "Turkey, ground, 93% lean, 7% fat, pan-broiled crumbles"
  },
  "aliases": [
   "turkey, ground, 93% lean, 7% fat, pan-broiled crumbles"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "746785",
  "nutritionPer100g": {
   "calories": 220,
   "proteinGrams": 27.1,
   "carbsGrams": 0,
   "fatGrams": 11.6,
   "fiberGrams": 0
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": true,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "protein_primary",
  "minGrams": 0,
  "maxGrams": 380,
  "typicalGrams": 150,
  "mealAffinity": [
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_ham_sliced_restaurant",
  "namesByLanguage": {
   "pt-BR": "Ham, sliced, restaurant",
   "it-IT": "Ham, sliced, restaurant",
   "en-US": "Ham, sliced, restaurant"
  },
  "aliases": [
   "ham, sliced, restaurant"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "746952",
  "nutritionPer100g": {
   "calories": 121,
   "proteinGrams": 19.6,
   "carbsGrams": 2.4,
   "fatGrams": 3.7,
   "fiberGrams": 0
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": true,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "protein_primary",
  "minGrams": 0,
  "maxGrams": 380,
  "typicalGrams": 150,
  "mealAffinity": [
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_cheese_american_restaurant",
  "namesByLanguage": {
   "pt-BR": "Cheese, American, restaurant",
   "it-IT": "Cheese, American, restaurant",
   "en-US": "Cheese, American, restaurant"
  },
  "aliases": [
   "cheese, american, restaurant"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "747429",
  "nutritionPer100g": {
   "calories": 375,
   "proteinGrams": 17.5,
   "carbsGrams": 6.4,
   "fatGrams": 31.1,
   "fiberGrams": 0
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": true,
   "containsMilkProtein": true,
   "containsEgg": true,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "dairy",
  "minGrams": 0,
  "maxGrams": 300,
  "typicalGrams": 150,
  "mealAffinity": [
   "cafe",
   "lanche"
  ]
 },
 {
  "id": "usda_broccoli_raw",
  "namesByLanguage": {
   "pt-BR": "Broccoli, raw",
   "it-IT": "Broccoli, raw",
   "en-US": "Broccoli, raw"
  },
  "aliases": [
   "broccoli, raw"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "747447",
  "nutritionPer100g": {
   "calories": 132,
   "proteinGrams": 2.6,
   "carbsGrams": 6.3,
   "fatGrams": 0.3,
   "fiberGrams": 2.4
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "vegetable",
  "minGrams": 0,
  "maxGrams": 350,
  "typicalGrams": 120,
  "mealAffinity": [
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_ketchup_restaurant",
  "namesByLanguage": {
   "pt-BR": "Ketchup, restaurant",
   "it-IT": "Ketchup, restaurant",
   "en-US": "Ketchup, restaurant"
  },
  "aliases": [
   "ketchup, restaurant"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "747693",
  "nutritionPer100g": {
   "calories": 117,
   "proteinGrams": 1.1,
   "carbsGrams": 26.8,
   "fatGrams": 0.6,
   "fiberGrams": 0
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "vegetable",
  "minGrams": 0,
  "maxGrams": 350,
  "typicalGrams": 120,
  "mealAffinity": [
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_eggs_grade_a_large_egg_white",
  "namesByLanguage": {
   "pt-BR": "Eggs, Grade A, Large, egg white",
   "it-IT": "Eggs, Grade A, Large, egg white",
   "en-US": "Eggs, Grade A, Large, egg white"
  },
  "aliases": [
   "eggs, grade a, large, egg white"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "747997",
  "nutritionPer100g": {
   "calories": 231,
   "proteinGrams": 10.7,
   "carbsGrams": 2.4,
   "fatGrams": 0,
   "fiberGrams": 0
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": true,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "dairy",
  "minGrams": 0,
  "maxGrams": 300,
  "typicalGrams": 150,
  "mealAffinity": [
   "cafe",
   "lanche"
  ]
 },
 {
  "id": "usda_eggs_grade_a_large_egg_yolk",
  "namesByLanguage": {
   "pt-BR": "Eggs, Grade A, Large, egg yolk",
   "it-IT": "Eggs, Grade A, Large, egg yolk",
   "en-US": "Eggs, Grade A, Large, egg yolk"
  },
  "aliases": [
   "eggs, grade a, large, egg yolk"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "748236",
  "nutritionPer100g": {
   "calories": 334,
   "proteinGrams": 16.2,
   "carbsGrams": 1,
   "fatGrams": 28.8,
   "fiberGrams": 0
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": true,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "dairy",
  "minGrams": 0,
  "maxGrams": 300,
  "typicalGrams": 150,
  "mealAffinity": [
   "cafe",
   "lanche"
  ]
 },
 {
  "id": "usda_eggs_grade_a_large_egg_whole",
  "namesByLanguage": {
   "pt-BR": "Eggs, Grade A, Large, egg whole",
   "it-IT": "Eggs, Grade A, Large, egg whole",
   "en-US": "Eggs, Grade A, Large, egg whole"
  },
  "aliases": [
   "eggs, grade a, large, egg whole"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "748967",
  "nutritionPer100g": {
   "calories": 148,
   "proteinGrams": 12.4,
   "carbsGrams": 1,
   "fatGrams": 10,
   "fiberGrams": 0
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": true,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "dairy",
  "minGrams": 0,
  "maxGrams": 300,
  "typicalGrams": 150,
  "mealAffinity": [
   "cafe",
   "lanche"
  ]
 },
 {
  "id": "usda_pork_cured_bacon_cooked_restaurant",
  "namesByLanguage": {
   "pt-BR": "Pork, cured, bacon, cooked, restaurant",
   "it-IT": "Pork, cured, bacon, cooked, restaurant",
   "en-US": "Pork, cured, bacon, cooked, restaurant"
  },
  "aliases": [
   "pork, cured, bacon, cooked, restaurant"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "749420",
  "nutritionPer100g": {
   "calories": 500,
   "proteinGrams": 40.9,
   "carbsGrams": 2.1,
   "fatGrams": 36.5,
   "fiberGrams": 0
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": true,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "protein_primary",
  "minGrams": 0,
  "maxGrams": 380,
  "typicalGrams": 150,
  "mealAffinity": [
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_flour_wheat_all_purpose_enriched_bleached",
  "namesByLanguage": {
   "pt-BR": "Flour, wheat, all-purpose, enriched, bleached",
   "it-IT": "Flour, wheat, all-purpose, enriched, bleached",
   "en-US": "Flour, wheat, all-purpose, enriched, bleached"
  },
  "aliases": [
   "flour, wheat, all-purpose, enriched, bleached"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "789890",
  "nutritionPer100g": {
   "calories": 1530,
   "proteinGrams": 10.9,
   "carbsGrams": 77.3,
   "fatGrams": 1.5,
   "fiberGrams": 0
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": false
  },
  "role": "carb_primary",
  "minGrams": 0,
  "maxGrams": 400,
  "typicalGrams": 150,
  "mealAffinity": [
   "cafe",
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_flour_wheat_all_purpose_enriched_unbleached",
  "namesByLanguage": {
   "pt-BR": "Flour, wheat, all-purpose, enriched, unbleached",
   "it-IT": "Flour, wheat, all-purpose, enriched, unbleached",
   "en-US": "Flour, wheat, all-purpose, enriched, unbleached"
  },
  "aliases": [
   "flour, wheat, all-purpose, enriched, unbleached"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "789951",
  "nutritionPer100g": {
   "calories": 1500,
   "proteinGrams": 13.1,
   "carbsGrams": 73.2,
   "fatGrams": 1.5,
   "fiberGrams": 0
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": false
  },
  "role": "carb_primary",
  "minGrams": 0,
  "maxGrams": 400,
  "typicalGrams": 150,
  "mealAffinity": [
   "cafe",
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_flour_wheat_all_purpose_unenriched_unbleached",
  "namesByLanguage": {
   "pt-BR": "Flour, wheat, all-purpose, unenriched, unbleached",
   "it-IT": "Flour, wheat, all-purpose, unenriched, unbleached",
   "en-US": "Flour, wheat, all-purpose, unenriched, unbleached"
  },
  "aliases": [
   "flour, wheat, all-purpose, unenriched, unbleached"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "790018",
  "nutritionPer100g": {
   "calories": 362,
   "proteinGrams": 12,
   "carbsGrams": 74.6,
   "fatGrams": 1.7,
   "fiberGrams": 3
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": false
  },
  "role": "carb_primary",
  "minGrams": 0,
  "maxGrams": 400,
  "typicalGrams": 150,
  "mealAffinity": [
   "cafe",
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_flour_whole_wheat_unenriched",
  "namesByLanguage": {
   "pt-BR": "Flour, whole wheat, unenriched",
   "it-IT": "Flour, whole wheat, unenriched",
   "en-US": "Flour, whole wheat, unenriched"
  },
  "aliases": [
   "flour, whole wheat, unenriched"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "790085",
  "nutritionPer100g": {
   "calories": 370,
   "proteinGrams": 15.1,
   "carbsGrams": 71.2,
   "fatGrams": 2.7,
   "fiberGrams": 10.6
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": false
  },
  "role": "carb_primary",
  "minGrams": 0,
  "maxGrams": 400,
  "typicalGrams": 150,
  "mealAffinity": [
   "cafe",
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_flour_bread_white_enriched_unbleached",
  "namesByLanguage": {
   "pt-BR": "Flour, bread, white, enriched, unbleached",
   "it-IT": "Flour, bread, white, enriched, unbleached",
   "en-US": "Flour, bread, white, enriched, unbleached"
  },
  "aliases": [
   "flour, bread, white, enriched, unbleached"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "790146",
  "nutritionPer100g": {
   "calories": 363,
   "proteinGrams": 14.3,
   "carbsGrams": 72.8,
   "fatGrams": 1.7,
   "fiberGrams": 0
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": false
  },
  "role": "carb_primary",
  "minGrams": 0,
  "maxGrams": 400,
  "typicalGrams": 150,
  "mealAffinity": [
   "cafe",
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_flour_rice_white_unenriched",
  "namesByLanguage": {
   "pt-BR": "Flour, rice, white, unenriched",
   "it-IT": "Flour, rice, white, unenriched",
   "en-US": "Flour, rice, white, unenriched"
  },
  "aliases": [
   "flour, rice, white, unenriched"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "790214",
  "nutritionPer100g": {
   "calories": 1500,
   "proteinGrams": 6.9,
   "carbsGrams": 79.8,
   "fatGrams": 1.3,
   "fiberGrams": 0.5
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": false
  },
  "role": "carb_primary",
  "minGrams": 0,
  "maxGrams": 400,
  "typicalGrams": 150,
  "mealAffinity": [
   "cafe",
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_flour_corn_yellow_fine_meal_enriched",
  "namesByLanguage": {
   "pt-BR": "Flour, corn, yellow, fine meal, enriched",
   "it-IT": "Flour, corn, yellow, fine meal, enriched",
   "en-US": "Flour, corn, yellow, fine meal, enriched"
  },
  "aliases": [
   "flour, corn, yellow, fine meal, enriched"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "790276",
  "nutritionPer100g": {
   "calories": 364,
   "proteinGrams": 6.2,
   "carbsGrams": 80.8,
   "fatGrams": 1.7,
   "fiberGrams": 4.3
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": false
  },
  "role": "carb_primary",
  "minGrams": 0,
  "maxGrams": 400,
  "typicalGrams": 150,
  "mealAffinity": [
   "cafe",
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_onions_red_raw",
  "namesByLanguage": {
   "pt-BR": "Onions, red, raw",
   "it-IT": "Onions, red, raw",
   "en-US": "Onions, red, raw"
  },
  "aliases": [
   "onions, red, raw"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "790577",
  "nutritionPer100g": {
   "calories": 44,
   "proteinGrams": 0.9,
   "carbsGrams": 9.9,
   "fatGrams": 0.1,
   "fiberGrams": 2.2
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "vegetable",
  "minGrams": 0,
  "maxGrams": 350,
  "typicalGrams": 120,
  "mealAffinity": [
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_onions_yellow_raw",
  "namesByLanguage": {
   "pt-BR": "Onions, yellow, raw",
   "it-IT": "Onions, yellow, raw",
   "en-US": "Onions, yellow, raw"
  },
  "aliases": [
   "onions, yellow, raw"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "790646",
  "nutritionPer100g": {
   "calories": 38,
   "proteinGrams": 0.8,
   "carbsGrams": 8.6,
   "fatGrams": 0.1,
   "fiberGrams": 1.9
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "vegetable",
  "minGrams": 0,
  "maxGrams": 350,
  "typicalGrams": 120,
  "mealAffinity": [
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_garlic_raw",
  "namesByLanguage": {
   "pt-BR": "Garlic, raw",
   "it-IT": "Garlic, raw",
   "en-US": "Garlic, raw"
  },
  "aliases": [
   "garlic, raw"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "1104647",
  "nutritionPer100g": {
   "calories": 143,
   "proteinGrams": 6.6,
   "carbsGrams": 28.2,
   "fatGrams": 0.4,
   "fiberGrams": 2.7
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "vegetable",
  "minGrams": 0,
  "maxGrams": 350,
  "typicalGrams": 120,
  "mealAffinity": [
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_flour_soy_defatted",
  "namesByLanguage": {
   "pt-BR": "Flour, soy, defatted",
   "it-IT": "Flour, soy, defatted",
   "en-US": "Flour, soy, defatted"
  },
  "aliases": [
   "flour, soy, defatted"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "1104705",
  "nutritionPer100g": {
   "calories": 366,
   "proteinGrams": 51.1,
   "carbsGrams": 32.9,
   "fatGrams": 3.3,
   "fiberGrams": 0
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": true,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": false
  },
  "role": "legume",
  "minGrams": 0,
  "maxGrams": 300,
  "typicalGrams": 120,
  "mealAffinity": [
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_flour_soy_full_fat",
  "namesByLanguage": {
   "pt-BR": "Flour, soy, full-fat",
   "it-IT": "Flour, soy, full-fat",
   "en-US": "Flour, soy, full-fat"
  },
  "aliases": [
   "flour, soy, full-fat"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "1104766",
  "nutritionPer100g": {
   "calories": 452,
   "proteinGrams": 38.6,
   "carbsGrams": 27.9,
   "fatGrams": 20.7,
   "fiberGrams": 0
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": true,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": false
  },
  "role": "legume",
  "minGrams": 0,
  "maxGrams": 300,
  "typicalGrams": 120,
  "mealAffinity": [
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_flour_rice_brown",
  "namesByLanguage": {
   "pt-BR": "Flour, rice, brown",
   "it-IT": "Flour, rice, brown",
   "en-US": "Flour, rice, brown"
  },
  "aliases": [
   "flour, rice, brown"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "1104812",
  "nutritionPer100g": {
   "calories": 1580,
   "proteinGrams": 7.2,
   "carbsGrams": 75.5,
   "fatGrams": 3.9,
   "fiberGrams": 0
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": false
  },
  "role": "carb_primary",
  "minGrams": 0,
  "maxGrams": 400,
  "typicalGrams": 150,
  "mealAffinity": [
   "cafe",
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_flour_rice_glutinous",
  "namesByLanguage": {
   "pt-BR": "Flour, rice, glutinous",
   "it-IT": "Flour, rice, glutinous",
   "en-US": "Flour, rice, glutinous"
  },
  "aliases": [
   "flour, rice, glutinous"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "1104867",
  "nutritionPer100g": {
   "calories": 358,
   "proteinGrams": 6.7,
   "carbsGrams": 80.1,
   "fatGrams": 1.2,
   "fiberGrams": 0
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": false
  },
  "role": "carb_primary",
  "minGrams": 0,
  "maxGrams": 400,
  "typicalGrams": 150,
  "mealAffinity": [
   "cafe",
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_flour_pastry_unenriched_unbleached",
  "namesByLanguage": {
   "pt-BR": "Flour, pastry, unenriched, unbleached",
   "it-IT": "Flour, pastry, unenriched, unbleached",
   "en-US": "Flour, pastry, unenriched, unbleached"
  },
  "aliases": [
   "flour, pastry, unenriched, unbleached"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "1104913",
  "nutritionPer100g": {
   "calories": 358,
   "proteinGrams": 8.8,
   "carbsGrams": 77.2,
   "fatGrams": 1.6,
   "fiberGrams": 0
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": false
  },
  "role": "carb_primary",
  "minGrams": 0,
  "maxGrams": 400,
  "typicalGrams": 150,
  "mealAffinity": [
   "cafe",
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_onions_white_raw",
  "namesByLanguage": {
   "pt-BR": "Onions, white, raw",
   "it-IT": "Onions, white, raw",
   "en-US": "Onions, white, raw"
  },
  "aliases": [
   "onions, white, raw"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "1104962",
  "nutritionPer100g": {
   "calories": 35,
   "proteinGrams": 0.9,
   "carbsGrams": 7.7,
   "fatGrams": 0.1,
   "fiberGrams": 1.2
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "vegetable",
  "minGrams": 0,
  "maxGrams": 350,
  "typicalGrams": 120,
  "mealAffinity": [
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_bananas_overripe_raw",
  "namesByLanguage": {
   "pt-BR": "Bananas, overripe, raw",
   "it-IT": "Bananas, overripe, raw",
   "en-US": "Bananas, overripe, raw"
  },
  "aliases": [
   "bananas, overripe, raw"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "1105073",
  "nutritionPer100g": {
   "calories": 85,
   "proteinGrams": 0.7,
   "carbsGrams": 20.1,
   "fatGrams": 0.2,
   "fiberGrams": 1.7
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "fruit",
  "minGrams": 0,
  "maxGrams": 300,
  "typicalGrams": 120,
  "mealAffinity": [
   "cafe",
   "lanche"
  ]
 },
 {
  "id": "usda_bananas_ripe_and_slightly_ripe_raw",
  "namesByLanguage": {
   "pt-BR": "Bananas, ripe and slightly ripe, raw",
   "it-IT": "Bananas, ripe and slightly ripe, raw",
   "en-US": "Bananas, ripe and slightly ripe, raw"
  },
  "aliases": [
   "bananas, ripe and slightly ripe, raw"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "1105314",
  "nutritionPer100g": {
   "calories": 408,
   "proteinGrams": 0.7,
   "carbsGrams": 23,
   "fatGrams": 0.3,
   "fiberGrams": 1.7
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "fruit",
  "minGrams": 0,
  "maxGrams": 300,
  "typicalGrams": 120,
  "mealAffinity": [
   "cafe",
   "lanche"
  ]
 },
 {
  "id": "usda_apples_red_delicious_with_skin_raw",
  "namesByLanguage": {
   "pt-BR": "Apples, red delicious, with skin, raw",
   "it-IT": "Apples, red delicious, with skin, raw",
   "en-US": "Apples, red delicious, with skin, raw"
  },
  "aliases": [
   "apples, red delicious, with skin, raw"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "1750339",
  "nutritionPer100g": {
   "calories": 61.8,
   "proteinGrams": 0.2,
   "carbsGrams": 14.8,
   "fatGrams": 0.2,
   "fiberGrams": 2
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "fruit",
  "minGrams": 0,
  "maxGrams": 300,
  "typicalGrams": 120,
  "mealAffinity": [
   "cafe",
   "lanche"
  ]
 },
 {
  "id": "usda_apples_fuji_with_skin_raw",
  "namesByLanguage": {
   "pt-BR": "Apples, fuji, with skin, raw",
   "it-IT": "Apples, fuji, with skin, raw",
   "en-US": "Apples, fuji, with skin, raw"
  },
  "aliases": [
   "apples, fuji, with skin, raw"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "1750340",
  "nutritionPer100g": {
   "calories": 64.7,
   "proteinGrams": 0.1,
   "carbsGrams": 15.7,
   "fatGrams": 0.2,
   "fiberGrams": 2.1
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "fruit",
  "minGrams": 0,
  "maxGrams": 300,
  "typicalGrams": 120,
  "mealAffinity": [
   "cafe",
   "lanche"
  ]
 },
 {
  "id": "usda_apples_gala_with_skin_raw",
  "namesByLanguage": {
   "pt-BR": "Apples, gala, with skin, raw",
   "it-IT": "Apples, gala, with skin, raw",
   "en-US": "Apples, gala, with skin, raw"
  },
  "aliases": [
   "apples, gala, with skin, raw"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "1750341",
  "nutritionPer100g": {
   "calories": 61,
   "proteinGrams": 0.1,
   "carbsGrams": 14.8,
   "fatGrams": 0.2,
   "fiberGrams": 2.1
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "fruit",
  "minGrams": 0,
  "maxGrams": 300,
  "typicalGrams": 120,
  "mealAffinity": [
   "cafe",
   "lanche"
  ]
 },
 {
  "id": "usda_apples_granny_smith_with_skin_raw",
  "namesByLanguage": {
   "pt-BR": "Apples, granny smith, with skin, raw",
   "it-IT": "Apples, granny smith, with skin, raw",
   "en-US": "Apples, granny smith, with skin, raw"
  },
  "aliases": [
   "apples, granny smith, with skin, raw"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "1750342",
  "nutritionPer100g": {
   "calories": 58.9,
   "proteinGrams": 0.3,
   "carbsGrams": 14.1,
   "fatGrams": 0.1,
   "fiberGrams": 2.5
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "fruit",
  "minGrams": 0,
  "maxGrams": 300,
  "typicalGrams": 120,
  "mealAffinity": [
   "cafe",
   "lanche"
  ]
 },
 {
  "id": "usda_apples_honeycrisp_with_skin_raw",
  "namesByLanguage": {
   "pt-BR": "Apples, honeycrisp, with skin, raw",
   "it-IT": "Apples, honeycrisp, with skin, raw",
   "en-US": "Apples, honeycrisp, with skin, raw"
  },
  "aliases": [
   "apples, honeycrisp, with skin, raw"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "1750343",
  "nutritionPer100g": {
   "calories": 60,
   "proteinGrams": 0.1,
   "carbsGrams": 14.7,
   "fatGrams": 0.1,
   "fiberGrams": 1.7
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "fruit",
  "minGrams": 0,
  "maxGrams": 300,
  "typicalGrams": 120,
  "mealAffinity": [
   "cafe",
   "lanche"
  ]
 },
 {
  "id": "usda_mushroom_lion_s_mane",
  "namesByLanguage": {
   "pt-BR": "Mushroom, lion's mane",
   "it-IT": "Mushroom, lion's mane",
   "en-US": "Mushroom, lion's mane"
  },
  "aliases": [
   "mushroom, lion's mane"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "1999626",
  "nutritionPer100g": {
   "calories": 42.7,
   "proteinGrams": 2.5,
   "carbsGrams": 7.6,
   "fatGrams": 0.3,
   "fiberGrams": 4.4
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "vegetable",
  "minGrams": 0,
  "maxGrams": 350,
  "typicalGrams": 120,
  "mealAffinity": [
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_mushroom_oyster",
  "namesByLanguage": {
   "pt-BR": "Mushroom, oyster",
   "it-IT": "Mushroom, oyster",
   "en-US": "Mushroom, oyster"
  },
  "aliases": [
   "mushroom, oyster"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "1999627",
  "nutritionPer100g": {
   "calories": 41,
   "proteinGrams": 2.9,
   "carbsGrams": 6.9,
   "fatGrams": 0.2,
   "fiberGrams": 2.9
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": true,
   "strictGlutenFreeEligible": true
  },
  "role": "vegetable",
  "minGrams": 0,
  "maxGrams": 350,
  "typicalGrams": 120,
  "mealAffinity": [
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_mushrooms_shiitake",
  "namesByLanguage": {
   "pt-BR": "Mushrooms, shiitake",
   "it-IT": "Mushrooms, shiitake",
   "en-US": "Mushrooms, shiitake"
  },
  "aliases": [
   "mushrooms, shiitake"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "1999628",
  "nutritionPer100g": {
   "calories": 44.1,
   "proteinGrams": 2.4,
   "carbsGrams": 8.2,
   "fatGrams": 0.2,
   "fiberGrams": 4.2
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "vegetable",
  "minGrams": 0,
  "maxGrams": 350,
  "typicalGrams": 120,
  "mealAffinity": [
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_mushrooms_white_button",
  "namesByLanguage": {
   "pt-BR": "Mushrooms, white button",
   "it-IT": "Mushrooms, white button",
   "en-US": "Mushrooms, white button"
  },
  "aliases": [
   "mushrooms, white button"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "1999629",
  "nutritionPer100g": {
   "calories": 31.2,
   "proteinGrams": 2.9,
   "carbsGrams": 4.1,
   "fatGrams": 0.4,
   "fiberGrams": 1.7
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "vegetable",
  "minGrams": 0,
  "maxGrams": 350,
  "typicalGrams": 120,
  "mealAffinity": [
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_soy_milk_unsweetened_plain_shelf_stable",
  "namesByLanguage": {
   "pt-BR": "Soy milk, unsweetened, plain, shelf stable",
   "it-IT": "Soy milk, unsweetened, plain, shelf stable",
   "en-US": "Soy milk, unsweetened, plain, shelf stable"
  },
  "aliases": [
   "soy milk, unsweetened, plain, shelf stable"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "1999630",
  "nutritionPer100g": {
   "calories": 38.5,
   "proteinGrams": 3.6,
   "carbsGrams": 1.3,
   "fatGrams": 2.1,
   "fiberGrams": 0
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": true,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "legume",
  "minGrams": 0,
  "maxGrams": 300,
  "typicalGrams": 120,
  "mealAffinity": [
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_almond_milk_unsweetened_plain_shelf_stable",
  "namesByLanguage": {
   "pt-BR": "Almond milk, unsweetened, plain, shelf stable",
   "it-IT": "Almond milk, unsweetened, plain, shelf stable",
   "en-US": "Almond milk, unsweetened, plain, shelf stable"
  },
  "aliases": [
   "almond milk, unsweetened, plain, shelf stable"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "1999631",
  "nutritionPer100g": {
   "calories": 14.6,
   "proteinGrams": 0.6,
   "carbsGrams": 0.3,
   "fatGrams": 1.2,
   "fiberGrams": 0
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": true,
   "containsShellfish": false,
   "strictGlutenFreeEligible": false
  },
  "role": "dairy",
  "minGrams": 0,
  "maxGrams": 300,
  "typicalGrams": 150,
  "mealAffinity": [
   "cafe",
   "lanche"
  ]
 },
 {
  "id": "usda_spinach_baby",
  "namesByLanguage": {
   "pt-BR": "Spinach, baby",
   "it-IT": "Spinach, baby",
   "en-US": "Spinach, baby"
  },
  "aliases": [
   "spinach, baby"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "1999632",
  "nutritionPer100g": {
   "calories": 26.6,
   "proteinGrams": 2.9,
   "carbsGrams": 2.4,
   "fatGrams": 0.6,
   "fiberGrams": 1.6
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "vegetable",
  "minGrams": 0,
  "maxGrams": 350,
  "typicalGrams": 120,
  "mealAffinity": [
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_spinach_mature",
  "namesByLanguage": {
   "pt-BR": "Spinach, mature",
   "it-IT": "Spinach, mature",
   "en-US": "Spinach, mature"
  },
  "aliases": [
   "spinach, mature"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "1999633",
  "nutritionPer100g": {
   "calories": 27.6,
   "proteinGrams": 2.9,
   "carbsGrams": 2.6,
   "fatGrams": 0.6,
   "fiberGrams": 1.6
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "vegetable",
  "minGrams": 0,
  "maxGrams": 350,
  "typicalGrams": 120,
  "mealAffinity": [
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_tomato_roma",
  "namesByLanguage": {
   "pt-BR": "Tomato, roma",
   "it-IT": "Tomato, roma",
   "en-US": "Tomato, roma"
  },
  "aliases": [
   "tomato, roma"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "1999634",
  "nutritionPer100g": {
   "calories": 22,
   "proteinGrams": 0.7,
   "carbsGrams": 3.8,
   "fatGrams": 0.4,
   "fiberGrams": 1
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "vegetable",
  "minGrams": 0,
  "maxGrams": 350,
  "typicalGrams": 120,
  "mealAffinity": [
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_flour_00",
  "namesByLanguage": {
   "pt-BR": "Flour, 00",
   "it-IT": "Flour, 00",
   "en-US": "Flour, 00"
  },
  "aliases": [
   "flour, 00"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2003586",
  "nutritionPer100g": {
   "calories": 357,
   "proteinGrams": 11.4,
   "carbsGrams": 74.4,
   "fatGrams": 1.5,
   "fiberGrams": 2.7
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": false
  },
  "role": "carb_primary",
  "minGrams": 0,
  "maxGrams": 400,
  "typicalGrams": 150,
  "mealAffinity": [
   "cafe",
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_flour_spelt_whole_grain",
  "namesByLanguage": {
   "pt-BR": "Flour, spelt, whole grain",
   "it-IT": "Flour, spelt, whole grain",
   "en-US": "Flour, spelt, whole grain"
  },
  "aliases": [
   "flour, spelt, whole grain"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2003587",
  "nutritionPer100g": {
   "calories": 364,
   "proteinGrams": 14.5,
   "carbsGrams": 70.7,
   "fatGrams": 2.5,
   "fiberGrams": 9.3
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": false
  },
  "role": "carb_primary",
  "minGrams": 0,
  "maxGrams": 400,
  "typicalGrams": 150,
  "mealAffinity": [
   "cafe",
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_flour_semolina_coarse_and_semi_coarse",
  "namesByLanguage": {
   "pt-BR": "Flour, semolina, coarse and semi-coarse",
   "it-IT": "Flour, semolina, coarse and semi-coarse",
   "en-US": "Flour, semolina, coarse and semi-coarse"
  },
  "aliases": [
   "flour, semolina, coarse and semi-coarse"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2003588",
  "nutritionPer100g": {
   "calories": 357,
   "proteinGrams": 11.7,
   "carbsGrams": 73.8,
   "fatGrams": 1.6,
   "fiberGrams": 3.2
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": false
  },
  "role": "carb_primary",
  "minGrams": 0,
  "maxGrams": 400,
  "typicalGrams": 150,
  "mealAffinity": [
   "cafe",
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_flour_semolina_fine",
  "namesByLanguage": {
   "pt-BR": "Flour, semolina, fine",
   "it-IT": "Flour, semolina, fine",
   "en-US": "Flour, semolina, fine"
  },
  "aliases": [
   "flour, semolina, fine"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2003589",
  "nutritionPer100g": {
   "calories": 358,
   "proteinGrams": 13.3,
   "carbsGrams": 72,
   "fatGrams": 1.8,
   "fiberGrams": 3.7
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": false
  },
  "role": "carb_primary",
  "minGrams": 0,
  "maxGrams": 400,
  "typicalGrams": 150,
  "mealAffinity": [
   "cafe",
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_apple_juice_with_added_vitamin_c_from_concentrate_shelf_stab",
  "namesByLanguage": {
   "pt-BR": "Apple juice, with added vitamin C, from concentrate, shelf stable",
   "it-IT": "Apple juice, with added vitamin C, from concentrate, shelf stable",
   "en-US": "Apple juice, with added vitamin C, from concentrate, shelf stable"
  },
  "aliases": [
   "apple juice, with added vitamin c, from concentrate, shelf stable"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2003590",
  "nutritionPer100g": {
   "calories": 48.4,
   "proteinGrams": 0.1,
   "carbsGrams": 11.4,
   "fatGrams": 0.3,
   "fiberGrams": 0
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "fruit",
  "minGrams": 0,
  "maxGrams": 300,
  "typicalGrams": 120,
  "mealAffinity": [
   "cafe",
   "lanche"
  ]
 },
 {
  "id": "usda_orange_juice_no_pulp_not_fortified_from_concentrate_refriger",
  "namesByLanguage": {
   "pt-BR": "Orange juice, no pulp, not fortified, from concentrate, refrigerated",
   "it-IT": "Orange juice, no pulp, not fortified, from concentrate, refrigerated",
   "en-US": "Orange juice, no pulp, not fortified, from concentrate, refrigerated"
  },
  "aliases": [
   "orange juice, no pulp, not fortified, from concentrate, refrigerated"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2003591",
  "nutritionPer100g": {
   "calories": 47.2,
   "proteinGrams": 0.7,
   "carbsGrams": 10.3,
   "fatGrams": 0.3,
   "fiberGrams": 0
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "fruit",
  "minGrams": 0,
  "maxGrams": 300,
  "typicalGrams": 120,
  "mealAffinity": [
   "cafe",
   "lanche"
  ]
 },
 {
  "id": "usda_grape_juice_purple_with_added_vitamin_c_from_concentrate_she",
  "namesByLanguage": {
   "pt-BR": "Grape juice, purple, with added vitamin C, from concentrate, shelf stable",
   "it-IT": "Grape juice, purple, with added vitamin C, from concentrate, shelf stable",
   "en-US": "Grape juice, purple, with added vitamin C, from concentrate, shelf stable"
  },
  "aliases": [
   "grape juice, purple, with added vitamin c, from concentrate, shelf stable"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2003592",
  "nutritionPer100g": {
   "calories": 66.1,
   "proteinGrams": 0.3,
   "carbsGrams": 15.6,
   "fatGrams": 0.3,
   "fiberGrams": 0
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "fruit",
  "minGrams": 0,
  "maxGrams": 300,
  "typicalGrams": 120,
  "mealAffinity": [
   "cafe",
   "lanche"
  ]
 },
 {
  "id": "usda_grape_juice_white_with_added_vitamin_c_from_concentrate_shel",
  "namesByLanguage": {
   "pt-BR": "Grape juice, white, with added vitamin C, from concentrate, shelf stable",
   "it-IT": "Grape juice, white, with added vitamin C, from concentrate, shelf stable",
   "en-US": "Grape juice, white, with added vitamin C, from concentrate, shelf stable"
  },
  "aliases": [
   "grape juice, white, with added vitamin c, from concentrate, shelf stable"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2003593",
  "nutritionPer100g": {
   "calories": 66.1,
   "proteinGrams": 0.1,
   "carbsGrams": 15.8,
   "fatGrams": 0.3,
   "fiberGrams": 0
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "fruit",
  "minGrams": 0,
  "maxGrams": 300,
  "typicalGrams": 120,
  "mealAffinity": [
   "cafe",
   "lanche"
  ]
 },
 {
  "id": "usda_cranberry_juice_not_fortified_from_concentrate_shelf_stable",
  "namesByLanguage": {
   "pt-BR": "Cranberry juice, not fortified, from concentrate, shelf stable",
   "it-IT": "Cranberry juice, not fortified, from concentrate, shelf stable",
   "en-US": "Cranberry juice, not fortified, from concentrate, shelf stable"
  },
  "aliases": [
   "cranberry juice, not fortified, from concentrate, shelf stable"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2003594",
  "nutritionPer100g": {
   "calories": 32.1,
   "proteinGrams": 0,
   "carbsGrams": 7.3,
   "fatGrams": 0.3,
   "fiberGrams": 0
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "fruit",
  "minGrams": 0,
  "maxGrams": 300,
  "typicalGrams": 120,
  "mealAffinity": [
   "cafe",
   "lanche"
  ]
 },
 {
  "id": "usda_grapefruit_juice_red_not_fortified_not_from_concentrate_refr",
  "namesByLanguage": {
   "pt-BR": "Grapefruit juice, red, not fortified, not from concentrate, refrigerated",
   "it-IT": "Grapefruit juice, red, not fortified, not from concentrate, refrigerated",
   "en-US": "Grapefruit juice, red, not fortified, not from concentrate, refrigerated"
  },
  "aliases": [
   "grapefruit juice, red, not fortified, not from concentrate, refrigerated"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2003595",
  "nutritionPer100g": {
   "calories": 41.1,
   "proteinGrams": 0.6,
   "carbsGrams": 9.1,
   "fatGrams": 0.3,
   "fiberGrams": 0
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "fruit",
  "minGrams": 0,
  "maxGrams": 300,
  "typicalGrams": 120,
  "mealAffinity": [
   "cafe",
   "lanche"
  ]
 },
 {
  "id": "usda_tomato_juice_with_added_ingredients_from_concentrate_shelf_s",
  "namesByLanguage": {
   "pt-BR": "Tomato juice, with added ingredients, from concentrate, shelf stable",
   "it-IT": "Tomato juice, with added ingredients, from concentrate, shelf stable",
   "en-US": "Tomato juice, with added ingredients, from concentrate, shelf stable"
  },
  "aliases": [
   "tomato juice, with added ingredients, from concentrate, shelf stable"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2003596",
  "nutritionPer100g": {
   "calories": 23.3,
   "proteinGrams": 0.9,
   "carbsGrams": 4.3,
   "fatGrams": 0.3,
   "fiberGrams": 0
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "vegetable",
  "minGrams": 0,
  "maxGrams": 350,
  "typicalGrams": 120,
  "mealAffinity": [
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_orange_juice_no_pulp_not_fortified_not_from_concentrate_refr",
  "namesByLanguage": {
   "pt-BR": "Orange juice, no pulp, not fortified, not from concentrate, refrigerated",
   "it-IT": "Orange juice, no pulp, not fortified, not from concentrate, refrigerated",
   "en-US": "Orange juice, no pulp, not fortified, not from concentrate, refrigerated"
  },
  "aliases": [
   "orange juice, no pulp, not fortified, not from concentrate, refrigerated"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2003597",
  "nutritionPer100g": {
   "calories": 46.5,
   "proteinGrams": 0.8,
   "carbsGrams": 10,
   "fatGrams": 0.4,
   "fiberGrams": 0
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "fruit",
  "minGrams": 0,
  "maxGrams": 300,
  "typicalGrams": 120,
  "mealAffinity": [
   "cafe",
   "lanche"
  ]
 },
 {
  "id": "usda_mushroom_portabella",
  "namesByLanguage": {
   "pt-BR": "Mushroom, portabella",
   "it-IT": "Mushroom, portabella",
   "en-US": "Mushroom, portabella"
  },
  "aliases": [
   "mushroom, portabella"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2003598",
  "nutritionPer100g": {
   "calories": 32.4,
   "proteinGrams": 2.8,
   "carbsGrams": 4.7,
   "fatGrams": 0.3,
   "fiberGrams": 1.9
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "vegetable",
  "minGrams": 0,
  "maxGrams": 350,
  "typicalGrams": 120,
  "mealAffinity": [
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_mushroom_king_oyster",
  "namesByLanguage": {
   "pt-BR": "Mushroom, king oyster",
   "it-IT": "Mushroom, king oyster",
   "en-US": "Mushroom, king oyster"
  },
  "aliases": [
   "mushroom, king oyster"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2003599",
  "nutritionPer100g": {
   "calories": 46.4,
   "proteinGrams": 2.4,
   "carbsGrams": 8.5,
   "fatGrams": 0.3,
   "fiberGrams": 3
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": true,
   "strictGlutenFreeEligible": true
  },
  "role": "vegetable",
  "minGrams": 0,
  "maxGrams": 350,
  "typicalGrams": 120,
  "mealAffinity": [
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_mushroom_enoki",
  "namesByLanguage": {
   "pt-BR": "Mushroom, enoki",
   "it-IT": "Mushroom, enoki",
   "en-US": "Mushroom, enoki"
  },
  "aliases": [
   "mushroom, enoki"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2003600",
  "nutritionPer100g": {
   "calories": 44.4,
   "proteinGrams": 2.4,
   "carbsGrams": 8.1,
   "fatGrams": 0.2,
   "fiberGrams": 2.9
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "vegetable",
  "minGrams": 0,
  "maxGrams": 350,
  "typicalGrams": 120,
  "mealAffinity": [
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_mushroom_crimini",
  "namesByLanguage": {
   "pt-BR": "Mushroom, crimini",
   "it-IT": "Mushroom, crimini",
   "en-US": "Mushroom, crimini"
  },
  "aliases": [
   "mushroom, crimini"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2003601",
  "nutritionPer100g": {
   "calories": 30.2,
   "proteinGrams": 3.1,
   "carbsGrams": 4,
   "fatGrams": 0.2,
   "fiberGrams": 1.8
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "vegetable",
  "minGrams": 0,
  "maxGrams": 350,
  "typicalGrams": 120,
  "mealAffinity": [
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_mushroom_maitake",
  "namesByLanguage": {
   "pt-BR": "Mushroom, maitake",
   "it-IT": "Mushroom, maitake",
   "en-US": "Mushroom, maitake"
  },
  "aliases": [
   "mushroom, maitake"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2003602",
  "nutritionPer100g": {
   "calories": 37.6,
   "proteinGrams": 2.2,
   "carbsGrams": 6.6,
   "fatGrams": 0.3,
   "fiberGrams": 3.1
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "vegetable",
  "minGrams": 0,
  "maxGrams": 350,
  "typicalGrams": 120,
  "mealAffinity": [
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_mushroom_beech",
  "namesByLanguage": {
   "pt-BR": "Mushroom, beech",
   "it-IT": "Mushroom, beech",
   "en-US": "Mushroom, beech"
  },
  "aliases": [
   "mushroom, beech"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2003603",
  "nutritionPer100g": {
   "calories": 39.8,
   "proteinGrams": 2.2,
   "carbsGrams": 6.8,
   "fatGrams": 0.4,
   "fiberGrams": 3.1
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "vegetable",
  "minGrams": 0,
  "maxGrams": 350,
  "typicalGrams": 120,
  "mealAffinity": [
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_mushroom_pioppini",
  "namesByLanguage": {
   "pt-BR": "Mushroom, pioppini",
   "it-IT": "Mushroom, pioppini",
   "en-US": "Mushroom, pioppini"
  },
  "aliases": [
   "mushroom, pioppini"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2003604",
  "nutritionPer100g": {
   "calories": 39.2,
   "proteinGrams": 3.5,
   "carbsGrams": 5.8,
   "fatGrams": 0.2,
   "fiberGrams": 2.8
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "vegetable",
  "minGrams": 0,
  "maxGrams": 350,
  "typicalGrams": 120,
  "mealAffinity": [
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_soy_milk_sweetened_plain_refrigerated",
  "namesByLanguage": {
   "pt-BR": "Soy milk, sweetened, plain, refrigerated",
   "it-IT": "Soy milk, sweetened, plain, refrigerated",
   "en-US": "Soy milk, sweetened, plain, refrigerated"
  },
  "aliases": [
   "soy milk, sweetened, plain, refrigerated"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2257044",
  "nutritionPer100g": {
   "calories": 40.7,
   "proteinGrams": 2.8,
   "carbsGrams": 3,
   "fatGrams": 2,
   "fiberGrams": 0
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": true,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "legume",
  "minGrams": 0,
  "maxGrams": 300,
  "typicalGrams": 120,
  "mealAffinity": [
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_almond_milk_unsweetened_plain_refrigerated",
  "namesByLanguage": {
   "pt-BR": "Almond milk, unsweetened, plain, refrigerated",
   "it-IT": "Almond milk, unsweetened, plain, refrigerated",
   "en-US": "Almond milk, unsweetened, plain, refrigerated"
  },
  "aliases": [
   "almond milk, unsweetened, plain, refrigerated"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2257045",
  "nutritionPer100g": {
   "calories": 19.3,
   "proteinGrams": 0.7,
   "carbsGrams": 0.7,
   "fatGrams": 1.6,
   "fiberGrams": 0
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": true,
   "containsShellfish": false,
   "strictGlutenFreeEligible": false
  },
  "role": "dairy",
  "minGrams": 0,
  "maxGrams": 300,
  "typicalGrams": 150,
  "mealAffinity": [
   "cafe",
   "lanche"
  ]
 },
 {
  "id": "usda_oat_milk_unsweetened_plain_refrigerated",
  "namesByLanguage": {
   "pt-BR": "Oat milk, unsweetened, plain, refrigerated",
   "it-IT": "Oat milk, unsweetened, plain, refrigerated",
   "en-US": "Oat milk, unsweetened, plain, refrigerated"
  },
  "aliases": [
   "oat milk, unsweetened, plain, refrigerated"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2257046",
  "nutritionPer100g": {
   "calories": 48.3,
   "proteinGrams": 0.8,
   "carbsGrams": 5.1,
   "fatGrams": 2.8,
   "fiberGrams": 0
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": false
  },
  "role": "dairy",
  "minGrams": 0,
  "maxGrams": 300,
  "typicalGrams": 150,
  "mealAffinity": [
   "cafe",
   "lanche"
  ]
 },
 {
  "id": "usda_carrots_mature_raw",
  "namesByLanguage": {
   "pt-BR": "Carrots, mature, raw",
   "it-IT": "Carrots, mature, raw",
   "en-US": "Carrots, mature, raw"
  },
  "aliases": [
   "carrots, mature, raw"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2258586",
  "nutritionPer100g": {
   "calories": 48,
   "proteinGrams": 0.9,
   "carbsGrams": 10.3,
   "fatGrams": 0.4,
   "fiberGrams": 3.1
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "vegetable",
  "minGrams": 0,
  "maxGrams": 350,
  "typicalGrams": 120,
  "mealAffinity": [
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_carrots_baby_raw",
  "namesByLanguage": {
   "pt-BR": "Carrots, baby, raw",
   "it-IT": "Carrots, baby, raw",
   "en-US": "Carrots, baby, raw"
  },
  "aliases": [
   "carrots, baby, raw"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2258587",
  "nutritionPer100g": {
   "calories": 40.8,
   "proteinGrams": 0.8,
   "carbsGrams": 9.1,
   "fatGrams": 0.1,
   "fiberGrams": 2.7
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "vegetable",
  "minGrams": 0,
  "maxGrams": 350,
  "typicalGrams": 120,
  "mealAffinity": [
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_peppers_bell_green_raw",
  "namesByLanguage": {
   "pt-BR": "Peppers, bell, green, raw",
   "it-IT": "Peppers, bell, green, raw",
   "en-US": "Peppers, bell, green, raw"
  },
  "aliases": [
   "peppers, bell, green, raw"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2258588",
  "nutritionPer100g": {
   "calories": 22.9,
   "proteinGrams": 0.7,
   "carbsGrams": 4.8,
   "fatGrams": 0.1,
   "fiberGrams": 0.9
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "vegetable",
  "minGrams": 0,
  "maxGrams": 350,
  "typicalGrams": 120,
  "mealAffinity": [
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_peppers_bell_yellow_raw",
  "namesByLanguage": {
   "pt-BR": "Peppers, bell, yellow, raw",
   "it-IT": "Peppers, bell, yellow, raw",
   "en-US": "Peppers, bell, yellow, raw"
  },
  "aliases": [
   "peppers, bell, yellow, raw"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2258589",
  "nutritionPer100g": {
   "calories": 30.8,
   "proteinGrams": 0.8,
   "carbsGrams": 6.6,
   "fatGrams": 0.1,
   "fiberGrams": 1.1
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "vegetable",
  "minGrams": 0,
  "maxGrams": 350,
  "typicalGrams": 120,
  "mealAffinity": [
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_peppers_bell_red_raw",
  "namesByLanguage": {
   "pt-BR": "Peppers, bell, red, raw",
   "it-IT": "Peppers, bell, red, raw",
   "en-US": "Peppers, bell, red, raw"
  },
  "aliases": [
   "peppers, bell, red, raw"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2258590",
  "nutritionPer100g": {
   "calories": 31.3,
   "proteinGrams": 0.9,
   "carbsGrams": 6.7,
   "fatGrams": 0.1,
   "fiberGrams": 1.2
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "vegetable",
  "minGrams": 0,
  "maxGrams": 350,
  "typicalGrams": 120,
  "mealAffinity": [
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_peppers_bell_orange_raw",
  "namesByLanguage": {
   "pt-BR": "Peppers, bell, orange, raw",
   "it-IT": "Peppers, bell, orange, raw",
   "en-US": "Peppers, bell, orange, raw"
  },
  "aliases": [
   "peppers, bell, orange, raw"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2258591",
  "nutritionPer100g": {
   "calories": 31.7,
   "proteinGrams": 0.9,
   "carbsGrams": 6.7,
   "fatGrams": 0.2,
   "fiberGrams": 1
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "vegetable",
  "minGrams": 0,
  "maxGrams": 350,
  "typicalGrams": 120,
  "mealAffinity": [
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_buttermilk_low_fat",
  "namesByLanguage": {
   "pt-BR": "Buttermilk, low fat",
   "it-IT": "Buttermilk, low fat",
   "en-US": "Buttermilk, low fat"
  },
  "aliases": [
   "buttermilk, low fat"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2259792",
  "nutritionPer100g": {
   "calories": 42.8,
   "proteinGrams": 3.5,
   "carbsGrams": 4.8,
   "fatGrams": 1.1,
   "fiberGrams": 0
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": true,
   "containsMilkProtein": true,
   "containsEgg": true,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "dairy",
  "minGrams": 0,
  "maxGrams": 300,
  "typicalGrams": 150,
  "mealAffinity": [
   "cafe",
   "lanche"
  ]
 },
 {
  "id": "usda_yogurt_plain_whole_milk",
  "namesByLanguage": {
   "pt-BR": "Yogurt, plain, whole milk",
   "it-IT": "Yogurt, plain, whole milk",
   "en-US": "Yogurt, plain, whole milk"
  },
  "aliases": [
   "yogurt, plain, whole milk"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2259793",
  "nutritionPer100g": {
   "calories": 78,
   "proteinGrams": 3.8,
   "carbsGrams": 5.6,
   "fatGrams": 4.5,
   "fiberGrams": 0
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": true,
   "containsMilkProtein": true,
   "containsEgg": true,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "dairy",
  "minGrams": 0,
  "maxGrams": 300,
  "typicalGrams": 150,
  "mealAffinity": [
   "cafe",
   "lanche"
  ]
 },
 {
  "id": "usda_yogurt_greek_plain_whole_milk",
  "namesByLanguage": {
   "pt-BR": "Yogurt, Greek, plain, whole milk",
   "it-IT": "Yogurt, Greek, plain, whole milk",
   "en-US": "Yogurt, Greek, plain, whole milk"
  },
  "aliases": [
   "yogurt, greek, plain, whole milk"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2259794",
  "nutritionPer100g": {
   "calories": 93.7,
   "proteinGrams": 8.8,
   "carbsGrams": 4.8,
   "fatGrams": 4.4,
   "fiberGrams": 0
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": true,
   "containsMilkProtein": true,
   "containsEgg": true,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "dairy",
  "minGrams": 0,
  "maxGrams": 300,
  "typicalGrams": 150,
  "mealAffinity": [
   "cafe",
   "lanche"
  ]
 },
 {
  "id": "usda_cheese_parmesan_grated_refrigerated",
  "namesByLanguage": {
   "pt-BR": "Cheese, parmesan, grated, refrigerated",
   "it-IT": "Cheese, parmesan, grated, refrigerated",
   "en-US": "Cheese, parmesan, grated, refrigerated"
  },
  "aliases": [
   "cheese, parmesan, grated, refrigerated"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2259795",
  "nutritionPer100g": {
   "calories": 403,
   "proteinGrams": 30.1,
   "carbsGrams": 4.3,
   "fatGrams": 29.5,
   "fiberGrams": 0
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": true,
   "containsMilkProtein": true,
   "containsEgg": true,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "dairy",
  "minGrams": 0,
  "maxGrams": 300,
  "typicalGrams": 150,
  "mealAffinity": [
   "cafe",
   "lanche"
  ]
 },
 {
  "id": "usda_cheese_feta_whole_milk_crumbled",
  "namesByLanguage": {
   "pt-BR": "Cheese, feta, whole milk, crumbled",
   "it-IT": "Cheese, feta, whole milk, crumbled",
   "en-US": "Cheese, feta, whole milk, crumbled"
  },
  "aliases": [
   "cheese, feta, whole milk, crumbled"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2259796",
  "nutritionPer100g": {
   "calories": 273,
   "proteinGrams": 19.7,
   "carbsGrams": 5.6,
   "fatGrams": 19.1,
   "fiberGrams": 0
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": true,
   "containsMilkProtein": true,
   "containsEgg": true,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "dairy",
  "minGrams": 0,
  "maxGrams": 300,
  "typicalGrams": 150,
  "mealAffinity": [
   "cafe",
   "lanche"
  ]
 },
 {
  "id": "usda_flour_almond",
  "namesByLanguage": {
   "pt-BR": "Flour, almond",
   "it-IT": "Flour, almond",
   "en-US": "Flour, almond"
  },
  "aliases": [
   "flour, almond"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2261420",
  "nutritionPer100g": {
   "calories": 622,
   "proteinGrams": 26.2,
   "carbsGrams": 16.2,
   "fatGrams": 50.2,
   "fiberGrams": 9.3
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": true,
   "containsShellfish": false,
   "strictGlutenFreeEligible": false
  },
  "role": "fat",
  "minGrams": 0,
  "maxGrams": 60,
  "typicalGrams": 20,
  "mealAffinity": [
   "almoco",
   "jantar",
   "lanche"
  ]
 },
 {
  "id": "usda_flour_oat_whole_grain",
  "namesByLanguage": {
   "pt-BR": "Flour, oat, whole grain",
   "it-IT": "Flour, oat, whole grain",
   "en-US": "Flour, oat, whole grain"
  },
  "aliases": [
   "flour, oat, whole grain"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2261421",
  "nutritionPer100g": {
   "calories": 389,
   "proteinGrams": 13.2,
   "carbsGrams": 69.9,
   "fatGrams": 6.3,
   "fiberGrams": 10.5
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": false
  },
  "role": "carb_primary",
  "minGrams": 0,
  "maxGrams": 400,
  "typicalGrams": 150,
  "mealAffinity": [
   "cafe",
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_flour_potato",
  "namesByLanguage": {
   "pt-BR": "Flour, potato",
   "it-IT": "Flour, potato",
   "en-US": "Flour, potato"
  },
  "aliases": [
   "flour, potato"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2261422",
  "nutritionPer100g": {
   "calories": 361,
   "proteinGrams": 8.1,
   "carbsGrams": 79.9,
   "fatGrams": 1,
   "fiberGrams": 5.4
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": false
  },
  "role": "vegetable",
  "minGrams": 0,
  "maxGrams": 350,
  "typicalGrams": 120,
  "mealAffinity": [
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_peanut_butter_creamy",
  "namesByLanguage": {
   "pt-BR": "Peanut butter, creamy",
   "it-IT": "Peanut butter, creamy",
   "en-US": "Peanut butter, creamy"
  },
  "aliases": [
   "peanut butter, creamy"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2262072",
  "nutritionPer100g": {
   "calories": 632,
   "proteinGrams": 24,
   "carbsGrams": 22.7,
   "fatGrams": 49.4,
   "fiberGrams": 6.3
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": true,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "legume",
  "minGrams": 0,
  "maxGrams": 300,
  "typicalGrams": 120,
  "mealAffinity": [
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_sesame_butter_creamy",
  "namesByLanguage": {
   "pt-BR": "Sesame butter, creamy",
   "it-IT": "Sesame butter, creamy",
   "en-US": "Sesame butter, creamy"
  },
  "aliases": [
   "sesame butter, creamy"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2262073",
  "nutritionPer100g": {
   "calories": 697,
   "proteinGrams": 19.7,
   "carbsGrams": 14.2,
   "fatGrams": 62.4,
   "fiberGrams": 8.4
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "fat",
  "minGrams": 0,
  "maxGrams": 60,
  "typicalGrams": 20,
  "mealAffinity": [
   "almoco",
   "jantar",
   "lanche"
  ]
 },
 {
  "id": "usda_almond_butter_creamy",
  "namesByLanguage": {
   "pt-BR": "Almond butter, creamy",
   "it-IT": "Almond butter, creamy",
   "en-US": "Almond butter, creamy"
  },
  "aliases": [
   "almond butter, creamy"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2262074",
  "nutritionPer100g": {
   "calories": 645,
   "proteinGrams": 20.8,
   "carbsGrams": 21.2,
   "fatGrams": 53,
   "fiberGrams": 9.7
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": true,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "fat",
  "minGrams": 0,
  "maxGrams": 60,
  "typicalGrams": 20,
  "mealAffinity": [
   "almoco",
   "jantar",
   "lanche"
  ]
 },
 {
  "id": "usda_flaxseed_ground",
  "namesByLanguage": {
   "pt-BR": "Flaxseed, ground",
   "it-IT": "Flaxseed, ground",
   "en-US": "Flaxseed, ground"
  },
  "aliases": [
   "flaxseed, ground"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2262075",
  "nutritionPer100g": {
   "calories": 545,
   "proteinGrams": 18,
   "carbsGrams": 34.4,
   "fatGrams": 37.3,
   "fiberGrams": 23.1
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "fat",
  "minGrams": 0,
  "maxGrams": 60,
  "typicalGrams": 20,
  "mealAffinity": [
   "almoco",
   "jantar",
   "lanche"
  ]
 },
 {
  "id": "usda_cottage_cheese_full_fat_large_or_small_curd",
  "namesByLanguage": {
   "pt-BR": "Cottage cheese, full fat, large or small curd",
   "it-IT": "Cottage cheese, full fat, large or small curd",
   "en-US": "Cottage cheese, full fat, large or small curd"
  },
  "aliases": [
   "cottage cheese, full fat, large or small curd"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2346384",
  "nutritionPer100g": {
   "calories": 103,
   "proteinGrams": 11.6,
   "carbsGrams": 4.6,
   "fatGrams": 4.2,
   "fiberGrams": 0
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": true,
   "containsMilkProtein": true,
   "containsEgg": true,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "dairy",
  "minGrams": 0,
  "maxGrams": 300,
  "typicalGrams": 150,
  "mealAffinity": [
   "cafe",
   "lanche"
  ]
 },
 {
  "id": "usda_cream_cheese_full_fat_block",
  "namesByLanguage": {
   "pt-BR": "Cream cheese, full fat, block",
   "it-IT": "Cream cheese, full fat, block",
   "en-US": "Cream cheese, full fat, block"
  },
  "aliases": [
   "cream cheese, full fat, block"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2346385",
  "nutritionPer100g": {
   "calories": 343,
   "proteinGrams": 5.8,
   "carbsGrams": 4.6,
   "fatGrams": 33.5,
   "fiberGrams": 0
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": true,
   "containsMilkProtein": true,
   "containsEgg": true,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "dairy",
  "minGrams": 0,
  "maxGrams": 300,
  "typicalGrams": 150,
  "mealAffinity": [
   "cafe",
   "lanche"
  ]
 },
 {
  "id": "usda_cream_heavy",
  "namesByLanguage": {
   "pt-BR": "Cream, heavy",
   "it-IT": "Cream, heavy",
   "en-US": "Cream, heavy"
  },
  "aliases": [
   "cream, heavy"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2346386",
  "nutritionPer100g": {
   "calories": 343,
   "proteinGrams": 2,
   "carbsGrams": 3.8,
   "fatGrams": 35.6,
   "fiberGrams": 0
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": true,
   "containsMilkProtein": true,
   "containsEgg": true,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "dairy",
  "minGrams": 0,
  "maxGrams": 300,
  "typicalGrams": 150,
  "mealAffinity": [
   "cafe",
   "lanche"
  ]
 },
 {
  "id": "usda_cream_sour_full_fat",
  "namesByLanguage": {
   "pt-BR": "Cream, sour, full fat",
   "it-IT": "Cream, sour, full fat",
   "en-US": "Cream, sour, full fat"
  },
  "aliases": [
   "cream, sour, full fat"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2346387",
  "nutritionPer100g": {
   "calories": 196,
   "proteinGrams": 3.1,
   "carbsGrams": 5.6,
   "fatGrams": 18,
   "fiberGrams": 0
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": true,
   "containsMilkProtein": true,
   "containsEgg": true,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "dairy",
  "minGrams": 0,
  "maxGrams": 300,
  "typicalGrams": 150,
  "mealAffinity": [
   "cafe",
   "lanche"
  ]
 },
 {
  "id": "usda_lettuce_iceberg_raw",
  "namesByLanguage": {
   "pt-BR": "Lettuce, iceberg, raw",
   "it-IT": "Lettuce, iceberg, raw",
   "en-US": "Lettuce, iceberg, raw"
  },
  "aliases": [
   "lettuce, iceberg, raw"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2346388",
  "nutritionPer100g": {
   "calories": 17.1,
   "proteinGrams": 0.7,
   "carbsGrams": 3.4,
   "fatGrams": 0.1,
   "fiberGrams": 0
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "vegetable",
  "minGrams": 0,
  "maxGrams": 350,
  "typicalGrams": 120,
  "mealAffinity": [
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_lettuce_romaine_green_raw",
  "namesByLanguage": {
   "pt-BR": "Lettuce, romaine, green, raw",
   "it-IT": "Lettuce, romaine, green, raw",
   "en-US": "Lettuce, romaine, green, raw"
  },
  "aliases": [
   "lettuce, romaine, green, raw"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2346389",
  "nutritionPer100g": {
   "calories": 20.8,
   "proteinGrams": 1,
   "carbsGrams": 4.1,
   "fatGrams": 0.1,
   "fiberGrams": 0
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "vegetable",
  "minGrams": 0,
  "maxGrams": 350,
  "typicalGrams": 120,
  "mealAffinity": [
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_lettuce_leaf_red_raw",
  "namesByLanguage": {
   "pt-BR": "Lettuce, leaf, red, raw",
   "it-IT": "Lettuce, leaf, red, raw",
   "en-US": "Lettuce, leaf, red, raw"
  },
  "aliases": [
   "lettuce, leaf, red, raw"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2346390",
  "nutritionPer100g": {
   "calories": 17.5,
   "proteinGrams": 0.9,
   "carbsGrams": 3.3,
   "fatGrams": 0.1,
   "fiberGrams": 0
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "vegetable",
  "minGrams": 0,
  "maxGrams": 350,
  "typicalGrams": 120,
  "mealAffinity": [
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_lettuce_leaf_green_raw",
  "namesByLanguage": {
   "pt-BR": "Lettuce, leaf, green, raw",
   "it-IT": "Lettuce, leaf, green, raw",
   "en-US": "Lettuce, leaf, green, raw"
  },
  "aliases": [
   "lettuce, leaf, green, raw"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2346391",
  "nutritionPer100g": {
   "calories": 22,
   "proteinGrams": 1.1,
   "carbsGrams": 4.1,
   "fatGrams": 0.2,
   "fiberGrams": 0
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "vegetable",
  "minGrams": 0,
  "maxGrams": 350,
  "typicalGrams": 120,
  "mealAffinity": [
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_nuts_pine_nuts_raw",
  "namesByLanguage": {
   "pt-BR": "Nuts, pine nuts, raw",
   "it-IT": "Nuts, pine nuts, raw",
   "en-US": "Nuts, pine nuts, raw"
  },
  "aliases": [
   "nuts, pine nuts, raw"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2346392",
  "nutritionPer100g": {
   "calories": 689,
   "proteinGrams": 15.7,
   "carbsGrams": 18.6,
   "fatGrams": 61.3,
   "fiberGrams": 3.9
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "fat",
  "minGrams": 0,
  "maxGrams": 60,
  "typicalGrams": 20,
  "mealAffinity": [
   "almoco",
   "jantar",
   "lanche"
  ]
 },
 {
  "id": "usda_nuts_almonds_whole_raw",
  "namesByLanguage": {
   "pt-BR": "Nuts, almonds, whole, raw",
   "it-IT": "Nuts, almonds, whole, raw",
   "en-US": "Nuts, almonds, whole, raw"
  },
  "aliases": [
   "nuts, almonds, whole, raw"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2346393",
  "nutritionPer100g": {
   "calories": 626,
   "proteinGrams": 21.5,
   "carbsGrams": 20,
   "fatGrams": 51.1,
   "fiberGrams": 10.8
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": true,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "fat",
  "minGrams": 0,
  "maxGrams": 60,
  "typicalGrams": 20,
  "mealAffinity": [
   "almoco",
   "jantar",
   "lanche"
  ]
 },
 {
  "id": "usda_nuts_walnuts_english_halves_raw",
  "namesByLanguage": {
   "pt-BR": "Nuts, walnuts, English, halves, raw",
   "it-IT": "Nuts, walnuts, English, halves, raw",
   "en-US": "Nuts, walnuts, English, halves, raw"
  },
  "aliases": [
   "nuts, walnuts, english, halves, raw"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2346394",
  "nutritionPer100g": {
   "calories": 730,
   "proteinGrams": 14.6,
   "carbsGrams": 10.9,
   "fatGrams": 69.7,
   "fiberGrams": 5.2
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": true,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "fat",
  "minGrams": 0,
  "maxGrams": 60,
  "typicalGrams": 20,
  "mealAffinity": [
   "almoco",
   "jantar",
   "lanche"
  ]
 },
 {
  "id": "usda_nuts_pecans_halves_raw",
  "namesByLanguage": {
   "pt-BR": "Nuts, pecans, halves, raw",
   "it-IT": "Nuts, pecans, halves, raw",
   "en-US": "Nuts, pecans, halves, raw"
  },
  "aliases": [
   "nuts, pecans, halves, raw"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2346395",
  "nutritionPer100g": {
   "calories": 750,
   "proteinGrams": 10,
   "carbsGrams": 12.7,
   "fatGrams": 73.3,
   "fiberGrams": 5.8
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": true,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "fat",
  "minGrams": 0,
  "maxGrams": 60,
  "typicalGrams": 20,
  "mealAffinity": [
   "almoco",
   "jantar",
   "lanche"
  ]
 },
 {
  "id": "usda_oats_whole_grain_rolled_old_fashioned",
  "namesByLanguage": {
   "pt-BR": "Oats, whole grain, rolled, old fashioned",
   "it-IT": "Oats, whole grain, rolled, old fashioned",
   "en-US": "Oats, whole grain, rolled, old fashioned"
  },
  "aliases": [
   "oats, whole grain, rolled, old fashioned"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2346396",
  "nutritionPer100g": {
   "calories": 382,
   "proteinGrams": 13.5,
   "carbsGrams": 68.7,
   "fatGrams": 5.9,
   "fiberGrams": 0
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": false
  },
  "role": "carb_primary",
  "minGrams": 0,
  "maxGrams": 400,
  "typicalGrams": 150,
  "mealAffinity": [
   "cafe",
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_oats_whole_grain_steel_cut",
  "namesByLanguage": {
   "pt-BR": "Oats, whole grain, steel cut",
   "it-IT": "Oats, whole grain, steel cut",
   "en-US": "Oats, whole grain, steel cut"
  },
  "aliases": [
   "oats, whole grain, steel cut"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2346397",
  "nutritionPer100g": {
   "calories": 381,
   "proteinGrams": 12.5,
   "carbsGrams": 69.8,
   "fatGrams": 5.8,
   "fiberGrams": 0
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": false
  },
  "role": "carb_primary",
  "minGrams": 0,
  "maxGrams": 400,
  "typicalGrams": 150,
  "mealAffinity": [
   "cafe",
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_pineapple_raw",
  "namesByLanguage": {
   "pt-BR": "Pineapple, raw",
   "it-IT": "Pineapple, raw",
   "en-US": "Pineapple, raw"
  },
  "aliases": [
   "pineapple, raw"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2346398",
  "nutritionPer100g": {
   "calories": 60.1,
   "proteinGrams": 0.5,
   "carbsGrams": 14.1,
   "fatGrams": 0.2,
   "fiberGrams": 0.9
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "fruit",
  "minGrams": 0,
  "maxGrams": 300,
  "typicalGrams": 120,
  "mealAffinity": [
   "cafe",
   "lanche"
  ]
 },
 {
  "id": "usda_cherries_sweet_dark_red_raw",
  "namesByLanguage": {
   "pt-BR": "Cherries, sweet, dark red, raw",
   "it-IT": "Cherries, sweet, dark red, raw",
   "en-US": "Cherries, sweet, dark red, raw"
  },
  "aliases": [
   "cherries, sweet, dark red, raw"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2346399",
  "nutritionPer100g": {
   "calories": 70.5,
   "proteinGrams": 1,
   "carbsGrams": 16.2,
   "fatGrams": 0.2,
   "fiberGrams": 0
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "fruit",
  "minGrams": 0,
  "maxGrams": 300,
  "typicalGrams": 120,
  "mealAffinity": [
   "cafe",
   "lanche"
  ]
 },
 {
  "id": "usda_beans_snap_green_raw",
  "namesByLanguage": {
   "pt-BR": "Beans, snap, green, raw",
   "it-IT": "Beans, snap, green, raw",
   "en-US": "Beans, snap, green, raw"
  },
  "aliases": [
   "beans, snap, green, raw"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2346400",
  "nutritionPer100g": {
   "calories": 40,
   "proteinGrams": 2,
   "carbsGrams": 7.4,
   "fatGrams": 0.3,
   "fiberGrams": 3
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "vegetable",
  "minGrams": 0,
  "maxGrams": 350,
  "typicalGrams": 120,
  "mealAffinity": [
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_potatoes_russet_without_skin_raw",
  "namesByLanguage": {
   "pt-BR": "Potatoes, russet, without skin, raw",
   "it-IT": "Potatoes, russet, without skin, raw",
   "en-US": "Potatoes, russet, without skin, raw"
  },
  "aliases": [
   "potatoes, russet, without skin, raw"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2346401",
  "nutritionPer100g": {
   "calories": 83.4,
   "proteinGrams": 2.3,
   "carbsGrams": 17.8,
   "fatGrams": 0.4,
   "fiberGrams": 0
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "vegetable",
  "minGrams": 0,
  "maxGrams": 350,
  "typicalGrams": 120,
  "mealAffinity": [
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_potatoes_red_without_skin_raw",
  "namesByLanguage": {
   "pt-BR": "Potatoes, red, without skin, raw",
   "it-IT": "Potatoes, red, without skin, raw",
   "en-US": "Potatoes, red, without skin, raw"
  },
  "aliases": [
   "potatoes, red, without skin, raw"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2346402",
  "nutritionPer100g": {
   "calories": 75.6,
   "proteinGrams": 2.1,
   "carbsGrams": 16.3,
   "fatGrams": 0.2,
   "fiberGrams": 0
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "vegetable",
  "minGrams": 0,
  "maxGrams": 350,
  "typicalGrams": 120,
  "mealAffinity": [
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_potatoes_gold_without_skin_raw",
  "namesByLanguage": {
   "pt-BR": "Potatoes, gold, without skin, raw",
   "it-IT": "Potatoes, gold, without skin, raw",
   "en-US": "Potatoes, gold, without skin, raw"
  },
  "aliases": [
   "potatoes, gold, without skin, raw"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2346403",
  "nutritionPer100g": {
   "calories": 73.5,
   "proteinGrams": 1.8,
   "carbsGrams": 16,
   "fatGrams": 0.3,
   "fiberGrams": 0
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "vegetable",
  "minGrams": 0,
  "maxGrams": 350,
  "typicalGrams": 120,
  "mealAffinity": [
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_sweet_potatoes_orange_flesh_without_skin_raw",
  "namesByLanguage": {
   "pt-BR": "Sweet potatoes, orange flesh, without skin, raw",
   "it-IT": "Sweet potatoes, orange flesh, without skin, raw",
   "en-US": "Sweet potatoes, orange flesh, without skin, raw"
  },
  "aliases": [
   "sweet potatoes, orange flesh, without skin, raw"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2346404",
  "nutritionPer100g": {
   "calories": 79,
   "proteinGrams": 1.6,
   "carbsGrams": 17.3,
   "fatGrams": 0.4,
   "fiberGrams": 0
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "vegetable",
  "minGrams": 0,
  "maxGrams": 350,
  "typicalGrams": 120,
  "mealAffinity": [
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_celery_raw",
  "namesByLanguage": {
   "pt-BR": "Celery, raw",
   "it-IT": "Celery, raw",
   "en-US": "Celery, raw"
  },
  "aliases": [
   "celery, raw"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2346405",
  "nutritionPer100g": {
   "calories": 16.7,
   "proteinGrams": 0.5,
   "carbsGrams": 3.3,
   "fatGrams": 0.2,
   "fiberGrams": 0
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "vegetable",
  "minGrams": 0,
  "maxGrams": 350,
  "typicalGrams": 120,
  "mealAffinity": [
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_cucumber_with_peel_raw",
  "namesByLanguage": {
   "pt-BR": "Cucumber, with peel, raw",
   "it-IT": "Cucumber, with peel, raw",
   "en-US": "Cucumber, with peel, raw"
  },
  "aliases": [
   "cucumber, with peel, raw"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2346406",
  "nutritionPer100g": {
   "calories": 15.9,
   "proteinGrams": 0.6,
   "carbsGrams": 3,
   "fatGrams": 0.2,
   "fiberGrams": 0
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "vegetable",
  "minGrams": 0,
  "maxGrams": 350,
  "typicalGrams": 120,
  "mealAffinity": [
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_cabbage_green_raw",
  "namesByLanguage": {
   "pt-BR": "Cabbage, green, raw",
   "it-IT": "Cabbage, green, raw",
   "en-US": "Cabbage, green, raw"
  },
  "aliases": [
   "cabbage, green, raw"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2346407",
  "nutritionPer100g": {
   "calories": 31.4,
   "proteinGrams": 1,
   "carbsGrams": 6.4,
   "fatGrams": 0.2,
   "fiberGrams": 0
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "vegetable",
  "minGrams": 0,
  "maxGrams": 350,
  "typicalGrams": 120,
  "mealAffinity": [
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_cabbage_red_raw",
  "namesByLanguage": {
   "pt-BR": "Cabbage, red, raw",
   "it-IT": "Cabbage, red, raw",
   "en-US": "Cabbage, red, raw"
  },
  "aliases": [
   "cabbage, red, raw"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2346408",
  "nutritionPer100g": {
   "calories": 34.1,
   "proteinGrams": 1.2,
   "carbsGrams": 6.8,
   "fatGrams": 0.2,
   "fiberGrams": 0
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "vegetable",
  "minGrams": 0,
  "maxGrams": 350,
  "typicalGrams": 120,
  "mealAffinity": [
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_strawberries_raw",
  "namesByLanguage": {
   "pt-BR": "Strawberries, raw",
   "it-IT": "Strawberries, raw",
   "en-US": "Strawberries, raw"
  },
  "aliases": [
   "strawberries, raw"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2346409",
  "nutritionPer100g": {
   "calories": 36.4,
   "proteinGrams": 0.6,
   "carbsGrams": 8,
   "fatGrams": 0.2,
   "fiberGrams": 0
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "fruit",
  "minGrams": 0,
  "maxGrams": 300,
  "typicalGrams": 120,
  "mealAffinity": [
   "cafe",
   "lanche"
  ]
 },
 {
  "id": "usda_raspberries_raw",
  "namesByLanguage": {
   "pt-BR": "Raspberries, raw",
   "it-IT": "Raspberries, raw",
   "en-US": "Raspberries, raw"
  },
  "aliases": [
   "raspberries, raw"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2346410",
  "nutritionPer100g": {
   "calories": 57.3,
   "proteinGrams": 1,
   "carbsGrams": 12.9,
   "fatGrams": 0.2,
   "fiberGrams": 0
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "fruit",
  "minGrams": 0,
  "maxGrams": 300,
  "typicalGrams": 120,
  "mealAffinity": [
   "cafe",
   "lanche"
  ]
 },
 {
  "id": "usda_blueberries_raw",
  "namesByLanguage": {
   "pt-BR": "Blueberries, raw",
   "it-IT": "Blueberries, raw",
   "en-US": "Blueberries, raw"
  },
  "aliases": [
   "blueberries, raw"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2346411",
  "nutritionPer100g": {
   "calories": 63.9,
   "proteinGrams": 0.7,
   "carbsGrams": 14.6,
   "fatGrams": 0.3,
   "fiberGrams": 0
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "fruit",
  "minGrams": 0,
  "maxGrams": 300,
  "typicalGrams": 120,
  "mealAffinity": [
   "cafe",
   "lanche"
  ]
 },
 {
  "id": "usda_grapes_red_seedless_raw",
  "namesByLanguage": {
   "pt-BR": "Grapes, red, seedless, raw",
   "it-IT": "Grapes, red, seedless, raw",
   "en-US": "Grapes, red, seedless, raw"
  },
  "aliases": [
   "grapes, red, seedless, raw"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2346412",
  "nutritionPer100g": {
   "calories": 85.9,
   "proteinGrams": 0.9,
   "carbsGrams": 20.2,
   "fatGrams": 0.2,
   "fiberGrams": 0
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "fruit",
  "minGrams": 0,
  "maxGrams": 300,
  "typicalGrams": 120,
  "mealAffinity": [
   "cafe",
   "lanche"
  ]
 },
 {
  "id": "usda_grapes_green_seedless_raw",
  "namesByLanguage": {
   "pt-BR": "Grapes, green, seedless, raw",
   "it-IT": "Grapes, green, seedless, raw",
   "en-US": "Grapes, green, seedless, raw"
  },
  "aliases": [
   "grapes, green, seedless, raw"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2346413",
  "nutritionPer100g": {
   "calories": 80.1,
   "proteinGrams": 0.9,
   "carbsGrams": 18.6,
   "fatGrams": 0.2,
   "fiberGrams": 0
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "fruit",
  "minGrams": 0,
  "maxGrams": 300,
  "typicalGrams": 120,
  "mealAffinity": [
   "cafe",
   "lanche"
  ]
 },
 {
  "id": "usda_applesauce_unsweetened_with_added_vitamin_c",
  "namesByLanguage": {
   "pt-BR": "Applesauce, unsweetened, with added vitamin C",
   "it-IT": "Applesauce, unsweetened, with added vitamin C",
   "en-US": "Applesauce, unsweetened, with added vitamin C"
  },
  "aliases": [
   "applesauce, unsweetened, with added vitamin c"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2346414",
  "nutritionPer100g": {
   "calories": 51.6,
   "proteinGrams": 0.3,
   "carbsGrams": 12.3,
   "fatGrams": 0.2,
   "fiberGrams": 0
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "fruit",
  "minGrams": 0,
  "maxGrams": 300,
  "typicalGrams": 120,
  "mealAffinity": [
   "cafe",
   "lanche"
  ]
 },
 {
  "id": "usda_flour_amaranth",
  "namesByLanguage": {
   "pt-BR": "Flour, amaranth",
   "it-IT": "Flour, amaranth",
   "en-US": "Flour, amaranth"
  },
  "aliases": [
   "flour, amaranth"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2512371",
  "nutritionPer100g": {
   "calories": 384,
   "proteinGrams": 13.2,
   "carbsGrams": 68.8,
   "fatGrams": 6.2,
   "fiberGrams": 7.2
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": false
  },
  "role": "carb_primary",
  "minGrams": 0,
  "maxGrams": 400,
  "typicalGrams": 150,
  "mealAffinity": [
   "cafe",
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_flour_quinoa",
  "namesByLanguage": {
   "pt-BR": "Flour, quinoa",
   "it-IT": "Flour, quinoa",
   "en-US": "Flour, quinoa"
  },
  "aliases": [
   "flour, quinoa"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2512372",
  "nutritionPer100g": {
   "calories": 385,
   "proteinGrams": 11.9,
   "carbsGrams": 69.5,
   "fatGrams": 6.6,
   "fiberGrams": 6.3
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": false
  },
  "role": "carb_primary",
  "minGrams": 0,
  "maxGrams": 400,
  "typicalGrams": 150,
  "mealAffinity": [
   "cafe",
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_flour_sorghum",
  "namesByLanguage": {
   "pt-BR": "Flour, sorghum",
   "it-IT": "Flour, sorghum",
   "en-US": "Flour, sorghum"
  },
  "aliases": [
   "flour, sorghum"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2512373",
  "nutritionPer100g": {
   "calories": 375,
   "proteinGrams": 8.3,
   "carbsGrams": 77.4,
   "fatGrams": 3.6,
   "fiberGrams": 6
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": false
  },
  "role": "carb_primary",
  "minGrams": 0,
  "maxGrams": 400,
  "typicalGrams": 150,
  "mealAffinity": [
   "cafe",
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_flour_buckwheat",
  "namesByLanguage": {
   "pt-BR": "Flour, buckwheat",
   "it-IT": "Flour, buckwheat",
   "en-US": "Flour, buckwheat"
  },
  "aliases": [
   "flour, buckwheat"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2512374",
  "nutritionPer100g": {
   "calories": 358,
   "proteinGrams": 8.9,
   "carbsGrams": 75,
   "fatGrams": 2.5,
   "fiberGrams": 10.4
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": false
  },
  "role": "carb_primary",
  "minGrams": 0,
  "maxGrams": 400,
  "typicalGrams": 150,
  "mealAffinity": [
   "cafe",
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_flour_rye",
  "namesByLanguage": {
   "pt-BR": "Flour, rye",
   "it-IT": "Flour, rye",
   "en-US": "Flour, rye"
  },
  "aliases": [
   "flour, rye"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2512375",
  "nutritionPer100g": {
   "calories": 359,
   "proteinGrams": 8.4,
   "carbsGrams": 77.2,
   "fatGrams": 1.9,
   "fiberGrams": 13.7
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": false
  },
  "role": "carb_primary",
  "minGrams": 0,
  "maxGrams": 400,
  "typicalGrams": 150,
  "mealAffinity": [
   "cafe",
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_flour_barley",
  "namesByLanguage": {
   "pt-BR": "Flour, barley",
   "it-IT": "Flour, barley",
   "en-US": "Flour, barley"
  },
  "aliases": [
   "flour, barley"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2512376",
  "nutritionPer100g": {
   "calories": 367,
   "proteinGrams": 8.7,
   "carbsGrams": 77.4,
   "fatGrams": 2.5,
   "fiberGrams": 12.8
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": false
  },
  "role": "carb_primary",
  "minGrams": 0,
  "maxGrams": 400,
  "typicalGrams": 150,
  "mealAffinity": [
   "cafe",
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_flour_cassava",
  "namesByLanguage": {
   "pt-BR": "Flour, cassava",
   "it-IT": "Flour, cassava",
   "en-US": "Flour, cassava"
  },
  "aliases": [
   "flour, cassava"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2512377",
  "nutritionPer100g": {
   "calories": 357,
   "proteinGrams": 0.9,
   "carbsGrams": 87.3,
   "fatGrams": 0.5,
   "fiberGrams": 4.8
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": false
  },
  "role": "vegetable",
  "minGrams": 0,
  "maxGrams": 350,
  "typicalGrams": 120,
  "mealAffinity": [
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_buckwheat_whole_grain",
  "namesByLanguage": {
   "pt-BR": "Buckwheat, whole grain",
   "it-IT": "Buckwheat, whole grain",
   "en-US": "Buckwheat, whole grain"
  },
  "aliases": [
   "buckwheat, whole grain"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2512378",
  "nutritionPer100g": {
   "calories": 356,
   "proteinGrams": 11.1,
   "carbsGrams": 71.1,
   "fatGrams": 3,
   "fiberGrams": 4.1
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": false
  },
  "role": "carb_primary",
  "minGrams": 0,
  "maxGrams": 400,
  "typicalGrams": 150,
  "mealAffinity": [
   "cafe",
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_millet_whole_grain",
  "namesByLanguage": {
   "pt-BR": "Millet, whole grain",
   "it-IT": "Millet, whole grain",
   "en-US": "Millet, whole grain"
  },
  "aliases": [
   "millet, whole grain"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2512379",
  "nutritionPer100g": {
   "calories": 376,
   "proteinGrams": 10,
   "carbsGrams": 74.4,
   "fatGrams": 4.2,
   "fiberGrams": 2.6
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": false
  },
  "role": "carb_primary",
  "minGrams": 0,
  "maxGrams": 400,
  "typicalGrams": 150,
  "mealAffinity": [
   "cafe",
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_rice_brown_long_grain_unenriched_raw",
  "namesByLanguage": {
   "pt-BR": "Rice, brown, long grain, unenriched, raw",
   "it-IT": "Rice, brown, long grain, unenriched, raw",
   "en-US": "Rice, brown, long grain, unenriched, raw"
  },
  "aliases": [
   "rice, brown, long grain, unenriched, raw"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2512380",
  "nutritionPer100g": {
   "calories": 366,
   "proteinGrams": 7.3,
   "carbsGrams": 76.7,
   "fatGrams": 3.3,
   "fiberGrams": 3
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": false
  },
  "role": "carb_primary",
  "minGrams": 0,
  "maxGrams": 400,
  "typicalGrams": 150,
  "mealAffinity": [
   "cafe",
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_rice_white_long_grain_unenriched_raw",
  "namesByLanguage": {
   "pt-BR": "Rice, white, long grain, unenriched, raw",
   "it-IT": "Rice, white, long grain, unenriched, raw",
   "en-US": "Rice, white, long grain, unenriched, raw"
  },
  "aliases": [
   "rice, white, long grain, unenriched, raw"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2512381",
  "nutritionPer100g": {
   "calories": 359,
   "proteinGrams": 7,
   "carbsGrams": 80.3,
   "fatGrams": 1,
   "fiberGrams": 0.1
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": false
  },
  "role": "carb_primary",
  "minGrams": 0,
  "maxGrams": 400,
  "typicalGrams": 150,
  "mealAffinity": [
   "cafe",
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_beef_ground_90_lean_meat_10_fat_raw",
  "namesByLanguage": {
   "pt-BR": "Beef, ground, 90% lean meat / 10% fat, raw",
   "it-IT": "Beef, ground, 90% lean meat / 10% fat, raw",
   "en-US": "Beef, ground, 90% lean meat / 10% fat, raw"
  },
  "aliases": [
   "beef, ground, 90% lean meat / 10% fat, raw"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2514743",
  "nutritionPer100g": {
   "calories": 185,
   "proteinGrams": 18.2,
   "carbsGrams": 0,
   "fatGrams": 12.8,
   "fiberGrams": 0
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": true,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "protein_primary",
  "minGrams": 0,
  "maxGrams": 380,
  "typicalGrams": 150,
  "mealAffinity": [
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_beef_ground_80_lean_meat_20_fat_raw",
  "namesByLanguage": {
   "pt-BR": "Beef, ground, 80% lean meat / 20% fat, raw",
   "it-IT": "Beef, ground, 80% lean meat / 20% fat, raw",
   "en-US": "Beef, ground, 80% lean meat / 20% fat, raw"
  },
  "aliases": [
   "beef, ground, 80% lean meat / 20% fat, raw"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2514744",
  "nutritionPer100g": {
   "calories": 243,
   "proteinGrams": 17.5,
   "carbsGrams": 0,
   "fatGrams": 19.4,
   "fiberGrams": 0
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": true,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "protein_primary",
  "minGrams": 0,
  "maxGrams": 380,
  "typicalGrams": 150,
  "mealAffinity": [
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_pork_ground_raw",
  "namesByLanguage": {
   "pt-BR": "Pork, ground, raw",
   "it-IT": "Pork, ground, raw",
   "en-US": "Pork, ground, raw"
  },
  "aliases": [
   "pork, ground, raw"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2514745",
  "nutritionPer100g": {
   "calories": 228,
   "proteinGrams": 17.8,
   "carbsGrams": 0,
   "fatGrams": 17.5,
   "fiberGrams": 0
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": true,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "protein_primary",
  "minGrams": 0,
  "maxGrams": 380,
  "typicalGrams": 150,
  "mealAffinity": [
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_chicken_ground_with_additives_raw",
  "namesByLanguage": {
   "pt-BR": "Chicken, ground, with additives, raw",
   "it-IT": "Chicken, ground, with additives, raw",
   "en-US": "Chicken, ground, with additives, raw"
  },
  "aliases": [
   "chicken, ground, with additives, raw"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2514746",
  "nutritionPer100g": {
   "calories": 133,
   "proteinGrams": 17.9,
   "carbsGrams": 0,
   "fatGrams": 7.2,
   "fiberGrams": 0
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": true,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "protein_primary",
  "minGrams": 0,
  "maxGrams": 380,
  "typicalGrams": 150,
  "mealAffinity": [
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_turkey_ground_93_lean_7_fat_raw",
  "namesByLanguage": {
   "pt-BR": "Turkey, ground, 93% lean/ 7% fat, raw",
   "it-IT": "Turkey, ground, 93% lean/ 7% fat, raw",
   "en-US": "Turkey, ground, 93% lean/ 7% fat, raw"
  },
  "aliases": [
   "turkey, ground, 93% lean/ 7% fat, raw"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2514747",
  "nutritionPer100g": {
   "calories": 153,
   "proteinGrams": 17.3,
   "carbsGrams": 0,
   "fatGrams": 9.6,
   "fiberGrams": 0
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": true,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "protein_primary",
  "minGrams": 0,
  "maxGrams": 380,
  "typicalGrams": 150,
  "mealAffinity": [
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_nuts_brazilnuts_raw",
  "namesByLanguage": {
   "pt-BR": "Nuts, brazilnuts, raw",
   "it-IT": "Nuts, brazilnuts, raw",
   "en-US": "Nuts, brazilnuts, raw"
  },
  "aliases": [
   "nuts, brazilnuts, raw"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2515373",
  "nutritionPer100g": {
   "calories": 664,
   "proteinGrams": 15,
   "carbsGrams": 21.6,
   "fatGrams": 57.4,
   "fiberGrams": 6
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "fat",
  "minGrams": 0,
  "maxGrams": 60,
  "typicalGrams": 20,
  "mealAffinity": [
   "almoco",
   "jantar",
   "lanche"
  ]
 },
 {
  "id": "usda_nuts_cashew_nuts_raw",
  "namesByLanguage": {
   "pt-BR": "Nuts, cashew nuts, raw",
   "it-IT": "Nuts, cashew nuts, raw",
   "en-US": "Nuts, cashew nuts, raw"
  },
  "aliases": [
   "nuts, cashew nuts, raw"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2515374",
  "nutritionPer100g": {
   "calories": 565,
   "proteinGrams": 17.4,
   "carbsGrams": 36.3,
   "fatGrams": 38.9,
   "fiberGrams": 4.1
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": true,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "fat",
  "minGrams": 0,
  "maxGrams": 60,
  "typicalGrams": 20,
  "mealAffinity": [
   "almoco",
   "jantar",
   "lanche"
  ]
 },
 {
  "id": "usda_nuts_hazelnuts_or_filberts_raw",
  "namesByLanguage": {
   "pt-BR": "Nuts, hazelnuts or filberts, raw",
   "it-IT": "Nuts, hazelnuts or filberts, raw",
   "en-US": "Nuts, hazelnuts or filberts, raw"
  },
  "aliases": [
   "nuts, hazelnuts or filberts, raw"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2515375",
  "nutritionPer100g": {
   "calories": 641,
   "proteinGrams": 13.5,
   "carbsGrams": 26.5,
   "fatGrams": 53.5,
   "fiberGrams": 8.4
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": true,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "fat",
  "minGrams": 0,
  "maxGrams": 60,
  "typicalGrams": 20,
  "mealAffinity": [
   "almoco",
   "jantar",
   "lanche"
  ]
 },
 {
  "id": "usda_peanuts_raw",
  "namesByLanguage": {
   "pt-BR": "Peanuts, raw",
   "it-IT": "Peanuts, raw",
   "en-US": "Peanuts, raw"
  },
  "aliases": [
   "peanuts, raw"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2515376",
  "nutritionPer100g": {
   "calories": 588,
   "proteinGrams": 23.2,
   "carbsGrams": 26.5,
   "fatGrams": 43.3,
   "fiberGrams": 8
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": true,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "legume",
  "minGrams": 0,
  "maxGrams": 300,
  "typicalGrams": 120,
  "mealAffinity": [
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_flour_chestnut",
  "namesByLanguage": {
   "pt-BR": "Flour, chestnut",
   "it-IT": "Flour, chestnut",
   "en-US": "Flour, chestnut"
  },
  "aliases": [
   "flour, chestnut"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2515377",
  "nutritionPer100g": {
   "calories": 385,
   "proteinGrams": 5.3,
   "carbsGrams": 80.5,
   "fatGrams": 4.6,
   "fiberGrams": 8.7
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": true,
   "containsShellfish": false,
   "strictGlutenFreeEligible": false
  },
  "role": "fat",
  "minGrams": 0,
  "maxGrams": 60,
  "typicalGrams": 20,
  "mealAffinity": [
   "almoco",
   "jantar",
   "lanche"
  ]
 },
 {
  "id": "usda_nuts_macadamia_nuts_raw",
  "namesByLanguage": {
   "pt-BR": "Nuts, macadamia nuts, raw",
   "it-IT": "Nuts, macadamia nuts, raw",
   "en-US": "Nuts, macadamia nuts, raw"
  },
  "aliases": [
   "nuts, macadamia nuts, raw"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2515378",
  "nutritionPer100g": {
   "calories": 712,
   "proteinGrams": 7.8,
   "carbsGrams": 24.1,
   "fatGrams": 64.9,
   "fiberGrams": 7.6
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": true,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "fat",
  "minGrams": 0,
  "maxGrams": 60,
  "typicalGrams": 20,
  "mealAffinity": [
   "almoco",
   "jantar",
   "lanche"
  ]
 },
 {
  "id": "usda_nuts_pistachio_nuts_raw",
  "namesByLanguage": {
   "pt-BR": "Nuts, pistachio nuts, raw",
   "it-IT": "Nuts, pistachio nuts, raw",
   "en-US": "Nuts, pistachio nuts, raw"
  },
  "aliases": [
   "nuts, pistachio nuts, raw"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2515379",
  "nutritionPer100g": {
   "calories": 598,
   "proteinGrams": 20.5,
   "carbsGrams": 27.7,
   "fatGrams": 45,
   "fiberGrams": 7
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": true,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "fat",
  "minGrams": 0,
  "maxGrams": 60,
  "typicalGrams": 20,
  "mealAffinity": [
   "almoco",
   "jantar",
   "lanche"
  ]
 },
 {
  "id": "usda_seeds_pumpkin_seeds_pepitas_raw",
  "namesByLanguage": {
   "pt-BR": "Seeds, pumpkin seeds (pepitas), raw",
   "it-IT": "Seeds, pumpkin seeds (pepitas), raw",
   "en-US": "Seeds, pumpkin seeds (pepitas), raw"
  },
  "aliases": [
   "seeds, pumpkin seeds (pepitas), raw"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2515380",
  "nutritionPer100g": {
   "calories": 555,
   "proteinGrams": 29.9,
   "carbsGrams": 18.7,
   "fatGrams": 40,
   "fiberGrams": 5.1
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "fat",
  "minGrams": 0,
  "maxGrams": 60,
  "typicalGrams": 20,
  "mealAffinity": [
   "almoco",
   "jantar",
   "lanche"
  ]
 },
 {
  "id": "usda_seeds_sunflower_seed_kernel_raw",
  "namesByLanguage": {
   "pt-BR": "Seeds, sunflower seed, kernel, raw",
   "it-IT": "Seeds, sunflower seed, kernel, raw",
   "en-US": "Seeds, sunflower seed, kernel, raw"
  },
  "aliases": [
   "seeds, sunflower seed, kernel, raw"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2515381",
  "nutritionPer100g": {
   "calories": 609,
   "proteinGrams": 18.9,
   "carbsGrams": 24.5,
   "fatGrams": 48.4,
   "fiberGrams": 7.2
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "fat",
  "minGrams": 0,
  "maxGrams": 60,
  "typicalGrams": 20,
  "mealAffinity": [
   "almoco",
   "jantar",
   "lanche"
  ]
 },
 {
  "id": "usda_flour_coconut",
  "namesByLanguage": {
   "pt-BR": "Flour, coconut",
   "it-IT": "Flour, coconut",
   "en-US": "Flour, coconut"
  },
  "aliases": [
   "flour, coconut"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2515382",
  "nutritionPer100g": {
   "calories": 438,
   "proteinGrams": 16.1,
   "carbsGrams": 58.9,
   "fatGrams": 15.3,
   "fiberGrams": 34.2
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": false
  },
  "role": "fat",
  "minGrams": 0,
  "maxGrams": 60,
  "typicalGrams": 20,
  "mealAffinity": [
   "almoco",
   "jantar",
   "lanche"
  ]
 },
 {
  "id": "usda_beans_cannellini_dry",
  "namesByLanguage": {
   "pt-BR": "Beans, cannellini, dry",
   "it-IT": "Beans, cannellini, dry",
   "en-US": "Beans, cannellini, dry"
  },
  "aliases": [
   "beans, cannellini, dry"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2644281",
  "nutritionPer100g": {
   "calories": 345,
   "proteinGrams": 21.6,
   "carbsGrams": 59.8,
   "fatGrams": 2.2,
   "fiberGrams": 0
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "legume",
  "minGrams": 0,
  "maxGrams": 300,
  "typicalGrams": 120,
  "mealAffinity": [
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_chickpeas_garbanzo_beans_bengal_gram_dry",
  "namesByLanguage": {
   "pt-BR": "Chickpeas, (garbanzo beans, bengal gram), dry",
   "it-IT": "Chickpeas, (garbanzo beans, bengal gram), dry",
   "en-US": "Chickpeas, (garbanzo beans, bengal gram), dry"
  },
  "aliases": [
   "chickpeas, (garbanzo beans, bengal gram), dry"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2644282",
  "nutritionPer100g": {
   "calories": 383,
   "proteinGrams": 21.3,
   "carbsGrams": 60.4,
   "fatGrams": 6.3,
   "fiberGrams": 0
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "legume",
  "minGrams": 0,
  "maxGrams": 300,
  "typicalGrams": 120,
  "mealAffinity": [
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_lentils_dry",
  "namesByLanguage": {
   "pt-BR": "Lentils, dry",
   "it-IT": "Lentils, dry",
   "en-US": "Lentils, dry"
  },
  "aliases": [
   "lentils, dry"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2644283",
  "nutritionPer100g": {
   "calories": 360,
   "proteinGrams": 23.6,
   "carbsGrams": 62.2,
   "fatGrams": 1.9,
   "fiberGrams": 0
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "legume",
  "minGrams": 0,
  "maxGrams": 300,
  "typicalGrams": 120,
  "mealAffinity": [
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_blackeye_pea_dry",
  "namesByLanguage": {
   "pt-BR": "Blackeye pea, dry",
   "it-IT": "Blackeye pea, dry",
   "en-US": "Blackeye pea, dry"
  },
  "aliases": [
   "blackeye pea, dry"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2644284",
  "nutritionPer100g": {
   "calories": 354,
   "proteinGrams": 21.2,
   "carbsGrams": 61.8,
   "fatGrams": 2.4,
   "fiberGrams": 0
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "legume",
  "minGrams": 0,
  "maxGrams": 300,
  "typicalGrams": 120,
  "mealAffinity": [
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_beans_black_canned_sodium_added_drained_and_rinsed",
  "namesByLanguage": {
   "pt-BR": "Beans, black, canned, sodium added, drained and rinsed",
   "it-IT": "Beans, black, canned, sodium added, drained and rinsed",
   "en-US": "Beans, black, canned, sodium added, drained and rinsed"
  },
  "aliases": [
   "beans, black, canned, sodium added, drained and rinsed"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2644285",
  "nutritionPer100g": {
   "calories": 115,
   "proteinGrams": 6.9,
   "carbsGrams": 19.8,
   "fatGrams": 1.3,
   "fiberGrams": 0
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "legume",
  "minGrams": 0,
  "maxGrams": 300,
  "typicalGrams": 120,
  "mealAffinity": [
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_beans_navy_canned_sodium_added_drained_and_rinsed",
  "namesByLanguage": {
   "pt-BR": "Beans, navy, canned, sodium added, drained and rinsed",
   "it-IT": "Beans, navy, canned, sodium added, drained and rinsed",
   "en-US": "Beans, navy, canned, sodium added, drained and rinsed"
  },
  "aliases": [
   "beans, navy, canned, sodium added, drained and rinsed"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2644286",
  "nutritionPer100g": {
   "calories": 119,
   "proteinGrams": 6.6,
   "carbsGrams": 20,
   "fatGrams": 1.4,
   "fiberGrams": 0
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "legume",
  "minGrams": 0,
  "maxGrams": 300,
  "typicalGrams": 120,
  "mealAffinity": [
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_beans_cannellini_canned_sodium_added_drained_and_rinsed",
  "namesByLanguage": {
   "pt-BR": "Beans, cannellini, canned, sodium added, drained and rinsed",
   "it-IT": "Beans, cannellini, canned, sodium added, drained and rinsed",
   "en-US": "Beans, cannellini, canned, sodium added, drained and rinsed"
  },
  "aliases": [
   "beans, cannellini, canned, sodium added, drained and rinsed"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2644287",
  "nutritionPer100g": {
   "calories": 115,
   "proteinGrams": 7.4,
   "carbsGrams": 18.8,
   "fatGrams": 1.2,
   "fiberGrams": 0
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "legume",
  "minGrams": 0,
  "maxGrams": 300,
  "typicalGrams": 120,
  "mealAffinity": [
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_chickpeas_garbanzo_beans_bengal_gram_canned_sodium_added_dra",
  "namesByLanguage": {
   "pt-BR": "Chickpeas (garbanzo beans, bengal gram), canned, sodium added, drained and rinsed",
   "it-IT": "Chickpeas (garbanzo beans, bengal gram), canned, sodium added, drained and rinsed",
   "en-US": "Chickpeas (garbanzo beans, bengal gram), canned, sodium added, drained and rinsed"
  },
  "aliases": [
   "chickpeas (garbanzo beans, bengal gram), canned, sodium added, drained and rinsed"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2644288",
  "nutritionPer100g": {
   "calories": 137,
   "proteinGrams": 7,
   "carbsGrams": 20.3,
   "fatGrams": 3.1,
   "fiberGrams": 0
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "legume",
  "minGrams": 0,
  "maxGrams": 300,
  "typicalGrams": 120,
  "mealAffinity": [
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_beans_kidney_dark_red_canned_sodium_added_sugar_added_draine",
  "namesByLanguage": {
   "pt-BR": "Beans, kidney, dark red, canned, sodium added, sugar added, drained and rinsed",
   "it-IT": "Beans, kidney, dark red, canned, sodium added, sugar added, drained and rinsed",
   "en-US": "Beans, kidney, dark red, canned, sodium added, sugar added, drained and rinsed"
  },
  "aliases": [
   "beans, kidney, dark red, canned, sodium added, sugar added, drained and rinsed"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2644289",
  "nutritionPer100g": {
   "calories": 127,
   "proteinGrams": 7.8,
   "carbsGrams": 21,
   "fatGrams": 1.3,
   "fiberGrams": 0
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "legume",
  "minGrams": 0,
  "maxGrams": 300,
  "typicalGrams": 120,
  "mealAffinity": [
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_beans_kidney_light_red_canned_sodium_added_sugar_added_drain",
  "namesByLanguage": {
   "pt-BR": "Beans, kidney, light red, canned, sodium added, sugar added, drained and rinsed",
   "it-IT": "Beans, kidney, light red, canned, sodium added, sugar added, drained and rinsed",
   "en-US": "Beans, kidney, light red, canned, sodium added, sugar added, drained and rinsed"
  },
  "aliases": [
   "beans, kidney, light red, canned, sodium added, sugar added, drained and rinsed"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2644290",
  "nutritionPer100g": {
   "calories": 127,
   "proteinGrams": 7.3,
   "carbsGrams": 21.4,
   "fatGrams": 1.3,
   "fiberGrams": 0
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "legume",
  "minGrams": 0,
  "maxGrams": 300,
  "typicalGrams": 120,
  "mealAffinity": [
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_peas_green_sweet_canned_sodium_added_sugar_added_drained_and",
  "namesByLanguage": {
   "pt-BR": "Peas, green, sweet, canned, sodium added, sugar added, drained and rinsed",
   "it-IT": "Peas, green, sweet, canned, sodium added, sugar added, drained and rinsed",
   "en-US": "Peas, green, sweet, canned, sodium added, sugar added, drained and rinsed"
  },
  "aliases": [
   "peas, green, sweet, canned, sodium added, sugar added, drained and rinsed"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2644291",
  "nutritionPer100g": {
   "calories": 80.1,
   "proteinGrams": 4.7,
   "carbsGrams": 12.7,
   "fatGrams": 1.2,
   "fiberGrams": 0
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "vegetable",
  "minGrams": 0,
  "maxGrams": 350,
  "typicalGrams": 120,
  "mealAffinity": [
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_beans_pinto_canned_sodium_added_drained_and_rinsed",
  "namesByLanguage": {
   "pt-BR": "Beans, pinto, canned, sodium added, drained and rinsed",
   "it-IT": "Beans, pinto, canned, sodium added, drained and rinsed",
   "en-US": "Beans, pinto, canned, sodium added, drained and rinsed"
  },
  "aliases": [
   "beans, pinto, canned, sodium added, drained and rinsed"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2644292",
  "nutritionPer100g": {
   "calories": 117,
   "proteinGrams": 6.7,
   "carbsGrams": 19.6,
   "fatGrams": 1.3,
   "fiberGrams": 0
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "legume",
  "minGrams": 0,
  "maxGrams": 300,
  "typicalGrams": 120,
  "mealAffinity": [
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_blackeye_pea_canned_sodium_added_drained_and_rinsed",
  "namesByLanguage": {
   "pt-BR": "Blackeye pea, canned, sodium added, drained and rinsed",
   "it-IT": "Blackeye pea, canned, sodium added, drained and rinsed",
   "en-US": "Blackeye pea, canned, sodium added, drained and rinsed"
  },
  "aliases": [
   "blackeye pea, canned, sodium added, drained and rinsed"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2644293",
  "nutritionPer100g": {
   "calories": 116,
   "proteinGrams": 6.9,
   "carbsGrams": 19.2,
   "fatGrams": 1.3,
   "fiberGrams": 0
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "legume",
  "minGrams": 0,
  "maxGrams": 300,
  "typicalGrams": 120,
  "mealAffinity": [
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_beans_great_northern_canned_sodium_added_drained_and_rinsed",
  "namesByLanguage": {
   "pt-BR": "Beans, great northern, canned, sodium added, drained and rinsed",
   "it-IT": "Beans, great northern, canned, sodium added, drained and rinsed",
   "en-US": "Beans, great northern, canned, sodium added, drained and rinsed"
  },
  "aliases": [
   "beans, great northern, canned, sodium added, drained and rinsed"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2644294",
  "nutritionPer100g": {
   "calories": 117,
   "proteinGrams": 7,
   "carbsGrams": 19.3,
   "fatGrams": 1.3,
   "fiberGrams": 0
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "legume",
  "minGrams": 0,
  "maxGrams": 300,
  "typicalGrams": 120,
  "mealAffinity": [
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_pork_loin_boneless_raw",
  "namesByLanguage": {
   "pt-BR": "Pork, loin, boneless, raw",
   "it-IT": "Pork, loin, boneless, raw",
   "en-US": "Pork, loin, boneless, raw"
  },
  "aliases": [
   "pork, loin, boneless, raw"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2646168",
  "nutritionPer100g": {
   "calories": 168,
   "proteinGrams": 21.1,
   "carbsGrams": 0,
   "fatGrams": 9.5,
   "fiberGrams": 0
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": true,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "protein_primary",
  "minGrams": 0,
  "maxGrams": 380,
  "typicalGrams": 150,
  "mealAffinity": [
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_pork_loin_tenderloin_boneless_raw",
  "namesByLanguage": {
   "pt-BR": "Pork, loin, tenderloin, boneless, raw",
   "it-IT": "Pork, loin, tenderloin, boneless, raw",
   "en-US": "Pork, loin, tenderloin, boneless, raw"
  },
  "aliases": [
   "pork, loin, tenderloin, boneless, raw"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2646169",
  "nutritionPer100g": {
   "calories": 119,
   "proteinGrams": 21.6,
   "carbsGrams": 0,
   "fatGrams": 3.9,
   "fiberGrams": 0
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": true,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "protein_primary",
  "minGrams": 0,
  "maxGrams": 380,
  "typicalGrams": 150,
  "mealAffinity": [
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_chicken_breast_boneless_skinless_raw",
  "namesByLanguage": {
   "pt-BR": "Chicken, breast, boneless, skinless, raw",
   "it-IT": "Chicken, breast, boneless, skinless, raw",
   "en-US": "Chicken, breast, boneless, skinless, raw"
  },
  "aliases": [
   "chicken, breast, boneless, skinless, raw"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2646170",
  "nutritionPer100g": {
   "calories": 106,
   "proteinGrams": 22.5,
   "carbsGrams": 0,
   "fatGrams": 1.9,
   "fiberGrams": 0
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": true,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "protein_primary",
  "minGrams": 0,
  "maxGrams": 380,
  "typicalGrams": 150,
  "mealAffinity": [
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_chicken_thigh_boneless_skinless_raw",
  "namesByLanguage": {
   "pt-BR": "Chicken, thigh, boneless, skinless, raw",
   "it-IT": "Chicken, thigh, boneless, skinless, raw",
   "en-US": "Chicken, thigh, boneless, skinless, raw"
  },
  "aliases": [
   "chicken, thigh, boneless, skinless, raw"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2646171",
  "nutritionPer100g": {
   "calories": 144,
   "proteinGrams": 18.6,
   "carbsGrams": 0,
   "fatGrams": 7.9,
   "fiberGrams": 0
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": true,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "protein_primary",
  "minGrams": 0,
  "maxGrams": 380,
  "typicalGrams": 150,
  "mealAffinity": [
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_beef_ribeye_steak_boneless_choice_raw",
  "namesByLanguage": {
   "pt-BR": "Beef, ribeye, steak, boneless, choice, raw",
   "it-IT": "Beef, ribeye, steak, boneless, choice, raw",
   "en-US": "Beef, ribeye, steak, boneless, choice, raw"
  },
  "aliases": [
   "beef, ribeye, steak, boneless, choice, raw"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2646172",
  "nutritionPer100g": {
   "calories": 254,
   "proteinGrams": 18.7,
   "carbsGrams": 0,
   "fatGrams": 20,
   "fiberGrams": 0
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": true,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "protein_primary",
  "minGrams": 0,
  "maxGrams": 380,
  "typicalGrams": 150,
  "mealAffinity": [
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_beef_round_top_round_boneless_choice_raw",
  "namesByLanguage": {
   "pt-BR": "Beef, round, top round, boneless, choice, raw",
   "it-IT": "Beef, round, top round, boneless, choice, raw",
   "en-US": "Beef, round, top round, boneless, choice, raw"
  },
  "aliases": [
   "beef, round, top round, boneless, choice, raw"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2646173",
  "nutritionPer100g": {
   "calories": 141,
   "proteinGrams": 21.5,
   "carbsGrams": 0.9,
   "fatGrams": 5.7,
   "fiberGrams": 0
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": true,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "protein_primary",
  "minGrams": 0,
  "maxGrams": 380,
  "typicalGrams": 150,
  "mealAffinity": [
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_beef_chuck_roast_boneless_choice_raw",
  "namesByLanguage": {
   "pt-BR": "Beef, chuck, roast, boneless, choice, raw",
   "it-IT": "Beef, chuck, roast, boneless, choice, raw",
   "en-US": "Beef, chuck, roast, boneless, choice, raw"
  },
  "aliases": [
   "beef, chuck, roast, boneless, choice, raw"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2646174",
  "nutritionPer100g": {
   "calories": 232,
   "proteinGrams": 18.4,
   "carbsGrams": 0,
   "fatGrams": 17.8,
   "fiberGrams": 0
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": true,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "protein_primary",
  "minGrams": 0,
  "maxGrams": 380,
  "typicalGrams": 150,
  "mealAffinity": [
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_beef_flank_steak_boneless_choice_raw",
  "namesByLanguage": {
   "pt-BR": "Beef, flank, steak, boneless, choice, raw",
   "it-IT": "Beef, flank, steak, boneless, choice, raw",
   "en-US": "Beef, flank, steak, boneless, choice, raw"
  },
  "aliases": [
   "beef, flank, steak, boneless, choice, raw"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2646175",
  "nutritionPer100g": {
   "calories": 164,
   "proteinGrams": 20.1,
   "carbsGrams": 0,
   "fatGrams": 9.4,
   "fiberGrams": 0
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": true,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "protein_primary",
  "minGrams": 0,
  "maxGrams": 380,
  "typicalGrams": 150,
  "mealAffinity": [
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_yogurt_plain_nonfat",
  "namesByLanguage": {
   "pt-BR": "Yogurt, plain, nonfat",
   "it-IT": "Yogurt, plain, nonfat",
   "en-US": "Yogurt, plain, nonfat"
  },
  "aliases": [
   "yogurt, plain, nonfat"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2647437",
  "nutritionPer100g": {
   "calories": 50,
   "proteinGrams": 4.2,
   "carbsGrams": 8.1,
   "fatGrams": 0.1,
   "fiberGrams": 0
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": true,
   "containsMilkProtein": true,
   "containsEgg": true,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "dairy",
  "minGrams": 0,
  "maxGrams": 300,
  "typicalGrams": 150,
  "mealAffinity": [
   "cafe",
   "lanche"
  ]
 },
 {
  "id": "usda_cheese_monterey_jack_solid",
  "namesByLanguage": {
   "pt-BR": "Cheese, monterey jack, solid",
   "it-IT": "Cheese, monterey jack, solid",
   "en-US": "Cheese, monterey jack, solid"
  },
  "aliases": [
   "cheese, monterey jack, solid"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2647438",
  "nutritionPer100g": {
   "calories": 392,
   "proteinGrams": 22.6,
   "carbsGrams": 1.9,
   "fatGrams": 32.6,
   "fiberGrams": 0
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": true,
   "containsMilkProtein": true,
   "containsEgg": true,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "dairy",
  "minGrams": 0,
  "maxGrams": 300,
  "typicalGrams": 150,
  "mealAffinity": [
   "cafe",
   "lanche"
  ]
 },
 {
  "id": "usda_cheese_pasteurized_process_cheese_food_or_product_american_s",
  "namesByLanguage": {
   "pt-BR": "Cheese, pasteurized process cheese food or product, American, singles",
   "it-IT": "Cheese, pasteurized process cheese food or product, American, singles",
   "en-US": "Cheese, pasteurized process cheese food or product, American, singles"
  },
  "aliases": [
   "cheese, pasteurized process cheese food or product, american, singles"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2647439",
  "nutritionPer100g": {
   "calories": 310,
   "proteinGrams": 15.6,
   "carbsGrams": 8.2,
   "fatGrams": 23.9,
   "fiberGrams": 0
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": true,
   "containsMilkProtein": true,
   "containsEgg": true,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "dairy",
  "minGrams": 0,
  "maxGrams": 300,
  "typicalGrams": 150,
  "mealAffinity": [
   "cafe",
   "lanche"
  ]
 },
 {
  "id": "usda_cheese_provolone_sliced",
  "namesByLanguage": {
   "pt-BR": "Cheese, provolone, sliced",
   "it-IT": "Cheese, provolone, sliced",
   "en-US": "Cheese, provolone, sliced"
  },
  "aliases": [
   "cheese, provolone, sliced"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2647440",
  "nutritionPer100g": {
   "calories": 357,
   "proteinGrams": 23.5,
   "carbsGrams": 2.5,
   "fatGrams": 28.1,
   "fiberGrams": 0
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": true,
   "containsMilkProtein": true,
   "containsEgg": true,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "dairy",
  "minGrams": 0,
  "maxGrams": 300,
  "typicalGrams": 150,
  "mealAffinity": [
   "cafe",
   "lanche"
  ]
 },
 {
  "id": "usda_cheese_oaxaca_solid",
  "namesByLanguage": {
   "pt-BR": "Cheese, oaxaca, solid",
   "it-IT": "Cheese, oaxaca, solid",
   "en-US": "Cheese, oaxaca, solid"
  },
  "aliases": [
   "cheese, oaxaca, solid"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2647441",
  "nutritionPer100g": {
   "calories": 297,
   "proteinGrams": 22.1,
   "carbsGrams": 2.4,
   "fatGrams": 22.1,
   "fiberGrams": 0
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": true,
   "containsMilkProtein": true,
   "containsEgg": true,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "dairy",
  "minGrams": 0,
  "maxGrams": 300,
  "typicalGrams": 150,
  "mealAffinity": [
   "cafe",
   "lanche"
  ]
 },
 {
  "id": "usda_cheese_queso_fresco_solid",
  "namesByLanguage": {
   "pt-BR": "Cheese, queso fresco, solid",
   "it-IT": "Cheese, queso fresco, solid",
   "en-US": "Cheese, queso fresco, solid"
  },
  "aliases": [
   "cheese, queso fresco, solid"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2647442",
  "nutritionPer100g": {
   "calories": 298,
   "proteinGrams": 18.9,
   "carbsGrams": 3,
   "fatGrams": 23.4,
   "fiberGrams": 0
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": true,
   "containsMilkProtein": true,
   "containsEgg": true,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "dairy",
  "minGrams": 0,
  "maxGrams": 300,
  "typicalGrams": 150,
  "mealAffinity": [
   "cafe",
   "lanche"
  ]
 },
 {
  "id": "usda_cheese_cotija_solid",
  "namesByLanguage": {
   "pt-BR": "Cheese, cotija, solid",
   "it-IT": "Cheese, cotija, solid",
   "en-US": "Cheese, cotija, solid"
  },
  "aliases": [
   "cheese, cotija, solid"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2647443",
  "nutritionPer100g": {
   "calories": 351,
   "proteinGrams": 23.8,
   "carbsGrams": 2.7,
   "fatGrams": 27.2,
   "fiberGrams": 0
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": true,
   "containsMilkProtein": true,
   "containsEgg": true,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "dairy",
  "minGrams": 0,
  "maxGrams": 300,
  "typicalGrams": 150,
  "mealAffinity": [
   "cafe",
   "lanche"
  ]
 },
 {
  "id": "usda_fish_salmon_sockeye_wild_caught_raw",
  "namesByLanguage": {
   "pt-BR": "Fish, salmon, sockeye, wild caught, raw",
   "it-IT": "Fish, salmon, sockeye, wild caught, raw",
   "en-US": "Fish, salmon, sockeye, wild caught, raw"
  },
  "aliases": [
   "fish, salmon, sockeye, wild caught, raw"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2684440",
  "nutritionPer100g": {
   "calories": 130,
   "proteinGrams": 22.3,
   "carbsGrams": 0,
   "fatGrams": 4.9,
   "fiberGrams": 0
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": true,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": true,
   "strictGlutenFreeEligible": true
  },
  "role": "protein_primary",
  "minGrams": 0,
  "maxGrams": 380,
  "typicalGrams": 150,
  "mealAffinity": [
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_fish_salmon_atlantic_farm_raised_raw",
  "namesByLanguage": {
   "pt-BR": "Fish, salmon, Atlantic, farm raised, raw",
   "it-IT": "Fish, salmon, Atlantic, farm raised, raw",
   "en-US": "Fish, salmon, Atlantic, farm raised, raw"
  },
  "aliases": [
   "fish, salmon, atlantic, farm raised, raw"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2684441",
  "nutritionPer100g": {
   "calories": 197,
   "proteinGrams": 20.3,
   "carbsGrams": 0,
   "fatGrams": 13.1,
   "fiberGrams": 0
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": true,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": true,
   "strictGlutenFreeEligible": true
  },
  "role": "protein_primary",
  "minGrams": 0,
  "maxGrams": 380,
  "typicalGrams": 150,
  "mealAffinity": [
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_fish_tilapia_farm_raised_raw",
  "namesByLanguage": {
   "pt-BR": "Fish, tilapia, farm raised, raw",
   "it-IT": "Fish, tilapia, farm raised, raw",
   "en-US": "Fish, tilapia, farm raised, raw"
  },
  "aliases": [
   "fish, tilapia, farm raised, raw"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2684442",
  "nutritionPer100g": {
   "calories": 94.7,
   "proteinGrams": 19,
   "carbsGrams": 0,
   "fatGrams": 2.5,
   "fiberGrams": 0
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": true,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": true,
   "strictGlutenFreeEligible": true
  },
  "role": "protein_primary",
  "minGrams": 0,
  "maxGrams": 380,
  "typicalGrams": 150,
  "mealAffinity": [
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_crustaceans_shrimp_farm_raised_raw",
  "namesByLanguage": {
   "pt-BR": "Crustaceans, shrimp, farm raised, raw",
   "it-IT": "Crustaceans, shrimp, farm raised, raw",
   "en-US": "Crustaceans, shrimp, farm raised, raw"
  },
  "aliases": [
   "crustaceans, shrimp, farm raised, raw"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2684443",
  "nutritionPer100g": {
   "calories": 71.4,
   "proteinGrams": 15.6,
   "carbsGrams": 0.5,
   "fatGrams": 0.8,
   "fiberGrams": 0
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": true,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": true,
   "strictGlutenFreeEligible": true
  },
  "role": "protein_primary",
  "minGrams": 0,
  "maxGrams": 380,
  "typicalGrams": 150,
  "mealAffinity": [
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_fish_cod_atlantic_wild_caught_raw",
  "namesByLanguage": {
   "pt-BR": "Fish, cod, Atlantic, wild caught, raw",
   "it-IT": "Fish, cod, Atlantic, wild caught, raw",
   "en-US": "Fish, cod, Atlantic, wild caught, raw"
  },
  "aliases": [
   "fish, cod, atlantic, wild caught, raw"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2684444",
  "nutritionPer100g": {
   "calories": 66,
   "proteinGrams": 16.1,
   "carbsGrams": 0,
   "fatGrams": 0.7,
   "fiberGrams": 0
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": true,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": true,
   "strictGlutenFreeEligible": true
  },
  "role": "protein_primary",
  "minGrams": 0,
  "maxGrams": 380,
  "typicalGrams": 150,
  "mealAffinity": [
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_fish_catfish_farm_raised_raw",
  "namesByLanguage": {
   "pt-BR": "Fish, catfish, farm raised, raw",
   "it-IT": "Fish, catfish, farm raised, raw",
   "en-US": "Fish, catfish, farm raised, raw"
  },
  "aliases": [
   "fish, catfish, farm raised, raw"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2684445",
  "nutritionPer100g": {
   "calories": 129,
   "proteinGrams": 16.5,
   "carbsGrams": 0,
   "fatGrams": 7.3,
   "fiberGrams": 0
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": true,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": true,
   "strictGlutenFreeEligible": true
  },
  "role": "protein_primary",
  "minGrams": 0,
  "maxGrams": 380,
  "typicalGrams": 150,
  "mealAffinity": [
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_crustaceans_crab_blue_swimming_lump_pasteurized_refrigerated",
  "namesByLanguage": {
   "pt-BR": "Crustaceans, crab, blue swimming, lump, pasteurized, refrigerated",
   "it-IT": "Crustaceans, crab, blue swimming, lump, pasteurized, refrigerated",
   "en-US": "Crustaceans, crab, blue swimming, lump, pasteurized, refrigerated"
  },
  "aliases": [
   "crustaceans, crab, blue swimming, lump, pasteurized, refrigerated"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2684446",
  "nutritionPer100g": {
   "calories": 81,
   "proteinGrams": 18.6,
   "carbsGrams": 0,
   "fatGrams": 0.8,
   "fiberGrams": 0
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": true,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": true,
   "strictGlutenFreeEligible": true
  },
  "role": "protein_primary",
  "minGrams": 0,
  "maxGrams": 380,
  "typicalGrams": 150,
  "mealAffinity": [
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_squash_summer_green_zucchini_includes_skin_raw",
  "namesByLanguage": {
   "pt-BR": "Squash, summer, green, zucchini, includes skin, raw",
   "it-IT": "Squash, summer, green, zucchini, includes skin, raw",
   "en-US": "Squash, summer, green, zucchini, includes skin, raw"
  },
  "aliases": [
   "squash, summer, green, zucchini, includes skin, raw"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2685568",
  "nutritionPer100g": {
   "calories": 19,
   "proteinGrams": 1,
   "carbsGrams": 3.3,
   "fatGrams": 0.2,
   "fiberGrams": 0.8
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "vegetable",
  "minGrams": 0,
  "maxGrams": 350,
  "typicalGrams": 120,
  "mealAffinity": [
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_squash_summer_yellow_includes_skin_raw",
  "namesByLanguage": {
   "pt-BR": "Squash, summer, yellow, includes skin, raw",
   "it-IT": "Squash, summer, yellow, includes skin, raw",
   "en-US": "Squash, summer, yellow, includes skin, raw"
  },
  "aliases": [
   "squash, summer, yellow, includes skin, raw"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2685569",
  "nutritionPer100g": {
   "calories": 22,
   "proteinGrams": 0.9,
   "carbsGrams": 4.4,
   "fatGrams": 0.1,
   "fiberGrams": 1
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "vegetable",
  "minGrams": 0,
  "maxGrams": 350,
  "typicalGrams": 120,
  "mealAffinity": [
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_squash_winter_butternut_raw",
  "namesByLanguage": {
   "pt-BR": "Squash, winter, butternut, raw",
   "it-IT": "Squash, winter, butternut, raw",
   "en-US": "Squash, winter, butternut, raw"
  },
  "aliases": [
   "squash, winter, butternut, raw"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2685570",
  "nutritionPer100g": {
   "calories": 48.1,
   "proteinGrams": 1.2,
   "carbsGrams": 10.5,
   "fatGrams": 0.2,
   "fiberGrams": 2
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "vegetable",
  "minGrams": 0,
  "maxGrams": 350,
  "typicalGrams": 120,
  "mealAffinity": [
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_squash_winter_acorn_raw",
  "namesByLanguage": {
   "pt-BR": "Squash, winter, acorn, raw",
   "it-IT": "Squash, winter, acorn, raw",
   "en-US": "Squash, winter, acorn, raw"
  },
  "aliases": [
   "squash, winter, acorn, raw"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2685571",
  "nutritionPer100g": {
   "calories": 48.6,
   "proteinGrams": 1.3,
   "carbsGrams": 10.5,
   "fatGrams": 0.2,
   "fiberGrams": 2.6
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "vegetable",
  "minGrams": 0,
  "maxGrams": 350,
  "typicalGrams": 120,
  "mealAffinity": [
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_cabbage_bok_choy_raw",
  "namesByLanguage": {
   "pt-BR": "Cabbage, bok choy, raw",
   "it-IT": "Cabbage, bok choy, raw",
   "en-US": "Cabbage, bok choy, raw"
  },
  "aliases": [
   "cabbage, bok choy, raw"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2685572",
  "nutritionPer100g": {
   "calories": 20.3,
   "proteinGrams": 1,
   "carbsGrams": 3.5,
   "fatGrams": 0.2,
   "fiberGrams": 1.3
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "vegetable",
  "minGrams": 0,
  "maxGrams": 350,
  "typicalGrams": 120,
  "mealAffinity": [
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_cauliflower_raw",
  "namesByLanguage": {
   "pt-BR": "Cauliflower, raw",
   "it-IT": "Cauliflower, raw",
   "en-US": "Cauliflower, raw"
  },
  "aliases": [
   "cauliflower, raw"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2685573",
  "nutritionPer100g": {
   "calories": 27.6,
   "proteinGrams": 1.6,
   "carbsGrams": 4.7,
   "fatGrams": 0.2,
   "fiberGrams": 2
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "vegetable",
  "minGrams": 0,
  "maxGrams": 350,
  "typicalGrams": 120,
  "mealAffinity": [
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_collards_raw",
  "namesByLanguage": {
   "pt-BR": "Collards, raw",
   "it-IT": "Collards, raw",
   "en-US": "Collards, raw"
  },
  "aliases": [
   "collards, raw"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2685574",
  "nutritionPer100g": {
   "calories": 46.9,
   "proteinGrams": 3,
   "carbsGrams": 7,
   "fatGrams": 0.8,
   "fiberGrams": 3.8
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "vegetable",
  "minGrams": 0,
  "maxGrams": 350,
  "typicalGrams": 120,
  "mealAffinity": [
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_brussels_sprouts_raw",
  "namesByLanguage": {
   "pt-BR": "Brussels sprouts, raw",
   "it-IT": "Brussels sprouts, raw",
   "en-US": "Brussels sprouts, raw"
  },
  "aliases": [
   "brussels sprouts, raw"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2685575",
  "nutritionPer100g": {
   "calories": 59.5,
   "proteinGrams": 4,
   "carbsGrams": 9.6,
   "fatGrams": 0.6,
   "fiberGrams": 4.8
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "vegetable",
  "minGrams": 0,
  "maxGrams": 350,
  "typicalGrams": 120,
  "mealAffinity": [
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_beets_raw",
  "namesByLanguage": {
   "pt-BR": "Beets, raw",
   "it-IT": "Beets, raw",
   "en-US": "Beets, raw"
  },
  "aliases": [
   "beets, raw"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2685576",
  "nutritionPer100g": {
   "calories": 44.6,
   "proteinGrams": 1.7,
   "carbsGrams": 8.8,
   "fatGrams": 0.3,
   "fiberGrams": 3.1
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "vegetable",
  "minGrams": 0,
  "maxGrams": 350,
  "typicalGrams": 120,
  "mealAffinity": [
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_eggplant_raw",
  "namesByLanguage": {
   "pt-BR": "Eggplant, raw",
   "it-IT": "Eggplant, raw",
   "en-US": "Eggplant, raw"
  },
  "aliases": [
   "eggplant, raw"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2685577",
  "nutritionPer100g": {
   "calories": 26.1,
   "proteinGrams": 0.9,
   "carbsGrams": 5.4,
   "fatGrams": 0.1,
   "fiberGrams": 2.5
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": true,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "vegetable",
  "minGrams": 0,
  "maxGrams": 350,
  "typicalGrams": 120,
  "mealAffinity": [
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_tomatoes_whole_canned_solids_and_liquids_with_salt_added",
  "namesByLanguage": {
   "pt-BR": "Tomatoes, whole, canned, solids and liquids, with salt added",
   "it-IT": "Tomatoes, whole, canned, solids and liquids, with salt added",
   "en-US": "Tomatoes, whole, canned, solids and liquids, with salt added"
  },
  "aliases": [
   "tomatoes, whole, canned, solids and liquids, with salt added"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2685578",
  "nutritionPer100g": {
   "calories": 22.5,
   "proteinGrams": 0.9,
   "carbsGrams": 4.3,
   "fatGrams": 0.2,
   "fiberGrams": 0.9
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "vegetable",
  "minGrams": 0,
  "maxGrams": 350,
  "typicalGrams": 120,
  "mealAffinity": [
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_tomato_sauce_canned_with_salt_added",
  "namesByLanguage": {
   "pt-BR": "Tomato, sauce, canned, with salt added",
   "it-IT": "Tomato, sauce, canned, with salt added",
   "en-US": "Tomato, sauce, canned, with salt added"
  },
  "aliases": [
   "tomato, sauce, canned, with salt added"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2685579",
  "nutritionPer100g": {
   "calories": 29.1,
   "proteinGrams": 1.4,
   "carbsGrams": 6.3,
   "fatGrams": 0.4,
   "fiberGrams": 1.6
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "vegetable",
  "minGrams": 0,
  "maxGrams": 350,
  "typicalGrams": 120,
  "mealAffinity": [
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_tomato_paste_canned_without_salt_added",
  "namesByLanguage": {
   "pt-BR": "Tomato, paste, canned, without salt added",
   "it-IT": "Tomato, paste, canned, without salt added",
   "en-US": "Tomato, paste, canned, without salt added"
  },
  "aliases": [
   "tomato, paste, canned, without salt added"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2685580",
  "nutritionPer100g": {
   "calories": 104,
   "proteinGrams": 4.2,
   "carbsGrams": 20.2,
   "fatGrams": 0.7,
   "fiberGrams": 4.7
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "vegetable",
  "minGrams": 0,
  "maxGrams": 350,
  "typicalGrams": 120,
  "mealAffinity": [
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_tomatoes_crushed_canned",
  "namesByLanguage": {
   "pt-BR": "Tomatoes, crushed, canned",
   "it-IT": "Tomatoes, crushed, canned",
   "en-US": "Tomatoes, crushed, canned"
  },
  "aliases": [
   "tomatoes, crushed, canned"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2685581",
  "nutritionPer100g": {
   "calories": 37.9,
   "proteinGrams": 1.4,
   "carbsGrams": 7.1,
   "fatGrams": 0.4,
   "fiberGrams": 1.9
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "vegetable",
  "minGrams": 0,
  "maxGrams": 350,
  "typicalGrams": 120,
  "mealAffinity": [
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_tomato_puree_canned",
  "namesByLanguage": {
   "pt-BR": "Tomato, puree, canned",
   "it-IT": "Tomato, puree, canned",
   "en-US": "Tomato, puree, canned"
  },
  "aliases": [
   "tomato, puree, canned"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2685582",
  "nutritionPer100g": {
   "calories": 40.8,
   "proteinGrams": 1.6,
   "carbsGrams": 8,
   "fatGrams": 0.3,
   "fiberGrams": 2
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "vegetable",
  "minGrams": 0,
  "maxGrams": 350,
  "typicalGrams": 120,
  "mealAffinity": [
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_apricot_with_skin_raw",
  "namesByLanguage": {
   "pt-BR": "Apricot, with skin, raw",
   "it-IT": "Apricot, with skin, raw",
   "en-US": "Apricot, with skin, raw"
  },
  "aliases": [
   "apricot, with skin, raw"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2710815",
  "nutritionPer100g": {
   "calories": 48.4,
   "proteinGrams": 1,
   "carbsGrams": 10.2,
   "fatGrams": 0.4,
   "fiberGrams": 1.5
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "fruit",
  "minGrams": 0,
  "maxGrams": 300,
  "typicalGrams": 120,
  "mealAffinity": [
   "cafe",
   "lanche"
  ]
 },
 {
  "id": "usda_melons_honeydew_raw",
  "namesByLanguage": {
   "pt-BR": "Melons, honeydew, raw",
   "it-IT": "Melons, honeydew, raw",
   "en-US": "Melons, honeydew, raw"
  },
  "aliases": [
   "melons, honeydew, raw"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2710816",
  "nutritionPer100g": {
   "calories": 36.7,
   "proteinGrams": 0.5,
   "carbsGrams": 8.2,
   "fatGrams": 0.2,
   "fiberGrams": 0
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "fruit",
  "minGrams": 0,
  "maxGrams": 300,
  "typicalGrams": 120,
  "mealAffinity": [
   "cafe",
   "lanche"
  ]
 },
 {
  "id": "usda_plantains_ripe_raw",
  "namesByLanguage": {
   "pt-BR": "Plantains, ripe, raw",
   "it-IT": "Plantains, ripe, raw",
   "en-US": "Plantains, ripe, raw"
  },
  "aliases": [
   "plantains, ripe, raw"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2710817",
  "nutritionPer100g": {
   "calories": 136,
   "proteinGrams": 1.2,
   "carbsGrams": 31,
   "fatGrams": 0.9,
   "fiberGrams": 2.1
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "fruit",
  "minGrams": 0,
  "maxGrams": 300,
  "typicalGrams": 120,
  "mealAffinity": [
   "cafe",
   "lanche"
  ]
 },
 {
  "id": "usda_plantains_underripe_raw",
  "namesByLanguage": {
   "pt-BR": "Plantains, underripe, raw",
   "it-IT": "Plantains, underripe, raw",
   "en-US": "Plantains, underripe, raw"
  },
  "aliases": [
   "plantains, underripe, raw"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2710818",
  "nutritionPer100g": {
   "calories": 145,
   "proteinGrams": 1.2,
   "carbsGrams": 33.6,
   "fatGrams": 0.7,
   "fiberGrams": 2.5
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "fruit",
  "minGrams": 0,
  "maxGrams": 300,
  "typicalGrams": 120,
  "mealAffinity": [
   "cafe",
   "lanche"
  ]
 },
 {
  "id": "usda_chia_seeds_dry_raw",
  "namesByLanguage": {
   "pt-BR": "Chia seeds, dry, raw",
   "it-IT": "Chia seeds, dry, raw",
   "en-US": "Chia seeds, dry, raw"
  },
  "aliases": [
   "chia seeds, dry, raw"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2710819",
  "nutritionPer100g": {
   "calories": 517,
   "proteinGrams": 17,
   "carbsGrams": 38.3,
   "fatGrams": 32.9,
   "fiberGrams": 0
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": false
  },
  "role": "carb_primary",
  "minGrams": 0,
  "maxGrams": 400,
  "typicalGrams": 150,
  "mealAffinity": [
   "cafe",
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_bulgur_dry_raw",
  "namesByLanguage": {
   "pt-BR": "Bulgur, dry, raw",
   "it-IT": "Bulgur, dry, raw",
   "en-US": "Bulgur, dry, raw"
  },
  "aliases": [
   "bulgur, dry, raw"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2710820",
  "nutritionPer100g": {
   "calories": 372,
   "proteinGrams": 11.8,
   "carbsGrams": 75.9,
   "fatGrams": 2.4,
   "fiberGrams": 11.7
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": false
  },
  "role": "carb_primary",
  "minGrams": 0,
  "maxGrams": 400,
  "typicalGrams": 150,
  "mealAffinity": [
   "cafe",
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_wild_rice_dry_raw",
  "namesByLanguage": {
   "pt-BR": "Wild rice, dry, raw",
   "it-IT": "Wild rice, dry, raw",
   "en-US": "Wild rice, dry, raw"
  },
  "aliases": [
   "wild rice, dry, raw"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2710821",
  "nutritionPer100g": {
   "calories": 369,
   "proteinGrams": 12.8,
   "carbsGrams": 75.7,
   "fatGrams": 1.7,
   "fiberGrams": 4.3
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": false
  },
  "role": "carb_primary",
  "minGrams": 0,
  "maxGrams": 400,
  "typicalGrams": 150,
  "mealAffinity": [
   "cafe",
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_arugula_baby_raw",
  "namesByLanguage": {
   "pt-BR": "Arugula, baby, raw",
   "it-IT": "Arugula, baby, raw",
   "en-US": "Arugula, baby, raw"
  },
  "aliases": [
   "arugula, baby, raw"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2710822",
  "nutritionPer100g": {
   "calories": 31,
   "proteinGrams": 1.7,
   "carbsGrams": 5.4,
   "fatGrams": 0.3,
   "fiberGrams": 2.3
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "vegetable",
  "minGrams": 0,
  "maxGrams": 350,
  "typicalGrams": 120,
  "mealAffinity": [
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_asparagus_green_raw",
  "namesByLanguage": {
   "pt-BR": "Asparagus, green, raw",
   "it-IT": "Asparagus, green, raw",
   "en-US": "Asparagus, green, raw"
  },
  "aliases": [
   "asparagus, green, raw"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2710823",
  "nutritionPer100g": {
   "calories": 28.1,
   "proteinGrams": 1.4,
   "carbsGrams": 5.1,
   "fatGrams": 0.2,
   "fiberGrams": 1.9
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "vegetable",
  "minGrams": 0,
  "maxGrams": 350,
  "typicalGrams": 120,
  "mealAffinity": [
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_avocado_hass_peeled_raw",
  "namesByLanguage": {
   "pt-BR": "Avocado, Hass, peeled, raw",
   "it-IT": "Avocado, Hass, peeled, raw",
   "en-US": "Avocado, Hass, peeled, raw"
  },
  "aliases": [
   "avocado, hass, peeled, raw"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2710824",
  "nutritionPer100g": {
   "calories": 223,
   "proteinGrams": 1.8,
   "carbsGrams": 8.3,
   "fatGrams": 20.3,
   "fiberGrams": 0
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "fruit",
  "minGrams": 0,
  "maxGrams": 300,
  "typicalGrams": 120,
  "mealAffinity": [
   "cafe",
   "lanche"
  ]
 },
 {
  "id": "usda_rice_black_unenriched_raw",
  "namesByLanguage": {
   "pt-BR": "Rice, black, unenriched, raw",
   "it-IT": "Rice, black, unenriched, raw",
   "en-US": "Rice, black, unenriched, raw"
  },
  "aliases": [
   "rice, black, unenriched, raw"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2710825",
  "nutritionPer100g": {
   "calories": 370,
   "proteinGrams": 7.6,
   "carbsGrams": 77.2,
   "fatGrams": 3.4,
   "fiberGrams": 4.2
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": false
  },
  "role": "carb_primary",
  "minGrams": 0,
  "maxGrams": 400,
  "typicalGrams": 150,
  "mealAffinity": [
   "cafe",
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_corn_sweet_yellow_and_white_kernels_fresh_raw",
  "namesByLanguage": {
   "pt-BR": "Corn, sweet, yellow and white kernels, fresh, raw",
   "it-IT": "Corn, sweet, yellow and white kernels, fresh, raw",
   "en-US": "Corn, sweet, yellow and white kernels, fresh, raw"
  },
  "aliases": [
   "corn, sweet, yellow and white kernels, fresh, raw"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2710826",
  "nutritionPer100g": {
   "calories": 84.6,
   "proteinGrams": 2.8,
   "carbsGrams": 14.7,
   "fatGrams": 1.6,
   "fiberGrams": 2.4
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "vegetable",
  "minGrams": 0,
  "maxGrams": 350,
  "typicalGrams": 120,
  "mealAffinity": [
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_einkorn_grain_dry_raw",
  "namesByLanguage": {
   "pt-BR": "Einkorn, grain, dry, raw",
   "it-IT": "Einkorn, grain, dry, raw",
   "en-US": "Einkorn, grain, dry, raw"
  },
  "aliases": [
   "einkorn, grain, dry, raw"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2710827",
  "nutritionPer100g": {
   "calories": 369,
   "proteinGrams": 15.1,
   "carbsGrams": 68.7,
   "fatGrams": 3.8,
   "fiberGrams": 8.9
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": false
  },
  "role": "carb_primary",
  "minGrams": 0,
  "maxGrams": 400,
  "typicalGrams": 150,
  "mealAffinity": [
   "cafe",
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_farro_pearled_dry_raw",
  "namesByLanguage": {
   "pt-BR": "Farro, pearled, dry, raw",
   "it-IT": "Farro, pearled, dry, raw",
   "en-US": "Farro, pearled, dry, raw"
  },
  "aliases": [
   "farro, pearled, dry, raw"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2710828",
  "nutritionPer100g": {
   "calories": 367,
   "proteinGrams": 12.6,
   "carbsGrams": 72.1,
   "fatGrams": 3.1,
   "fiberGrams": 7.3
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": false
  },
  "role": "carb_primary",
  "minGrams": 0,
  "maxGrams": 400,
  "typicalGrams": 150,
  "mealAffinity": [
   "cafe",
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_fonio_grain_dry_raw",
  "namesByLanguage": {
   "pt-BR": "Fonio, grain, dry, raw",
   "it-IT": "Fonio, grain, dry, raw",
   "en-US": "Fonio, grain, dry, raw"
  },
  "aliases": [
   "fonio, grain, dry, raw"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2710829",
  "nutritionPer100g": {
   "calories": 369,
   "proteinGrams": 7.2,
   "carbsGrams": 81.3,
   "fatGrams": 1.7,
   "fiberGrams": 2.2
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": false
  },
  "role": "carb_primary",
  "minGrams": 0,
  "maxGrams": 400,
  "typicalGrams": 150,
  "mealAffinity": [
   "cafe",
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_khorasan_grain_dry_raw",
  "namesByLanguage": {
   "pt-BR": "Khorasan, grain, dry, raw",
   "it-IT": "Khorasan, grain, dry, raw",
   "en-US": "Khorasan, grain, dry, raw"
  },
  "aliases": [
   "khorasan, grain, dry, raw"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2710830",
  "nutritionPer100g": {
   "calories": 371,
   "proteinGrams": 14.8,
   "carbsGrams": 71.8,
   "fatGrams": 2.8,
   "fiberGrams": 10.5
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": false
  },
  "role": "carb_primary",
  "minGrams": 0,
  "maxGrams": 400,
  "typicalGrams": 150,
  "mealAffinity": [
   "cafe",
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_kiwifruit_kiwi_green_peeled_raw",
  "namesByLanguage": {
   "pt-BR": "Kiwifruit (kiwi), green, peeled, raw",
   "it-IT": "Kiwifruit (kiwi), green, peeled, raw",
   "en-US": "Kiwifruit (kiwi), green, peeled, raw"
  },
  "aliases": [
   "kiwifruit (kiwi), green, peeled, raw"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2710831",
  "nutritionPer100g": {
   "calories": 65.1,
   "proteinGrams": 1,
   "carbsGrams": 13.8,
   "fatGrams": 0.6,
   "fiberGrams": 2.1
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "fruit",
  "minGrams": 0,
  "maxGrams": 300,
  "typicalGrams": 120,
  "mealAffinity": [
   "cafe",
   "lanche"
  ]
 },
 {
  "id": "usda_mandarin_seedless_peeled_raw",
  "namesByLanguage": {
   "pt-BR": "Mandarin, seedless, peeled, raw",
   "it-IT": "Mandarin, seedless, peeled, raw",
   "en-US": "Mandarin, seedless, peeled, raw"
  },
  "aliases": [
   "mandarin, seedless, peeled, raw"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2710832",
  "nutritionPer100g": {
   "calories": 62,
   "proteinGrams": 1,
   "carbsGrams": 13.4,
   "fatGrams": 0.5,
   "fiberGrams": 1.3
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "fruit",
  "minGrams": 0,
  "maxGrams": 300,
  "typicalGrams": 120,
  "mealAffinity": [
   "cafe",
   "lanche"
  ]
 },
 {
  "id": "usda_mango_tommy_atkins_peeled_raw",
  "namesByLanguage": {
   "pt-BR": "Mango, Tommy Atkins, peeled, raw",
   "it-IT": "Mango, Tommy Atkins, peeled, raw",
   "en-US": "Mango, Tommy Atkins, peeled, raw"
  },
  "aliases": [
   "mango, tommy atkins, peeled, raw"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2710833",
  "nutritionPer100g": {
   "calories": 68.5,
   "proteinGrams": 0.6,
   "carbsGrams": 15.3,
   "fatGrams": 0.6,
   "fiberGrams": 1.8
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "fruit",
  "minGrams": 0,
  "maxGrams": 300,
  "typicalGrams": 120,
  "mealAffinity": [
   "cafe",
   "lanche"
  ]
 },
 {
  "id": "usda_mango_ataulfo_peeled_raw",
  "namesByLanguage": {
   "pt-BR": "Mango, Ataulfo, peeled, raw",
   "it-IT": "Mango, Ataulfo, peeled, raw",
   "en-US": "Mango, Ataulfo, peeled, raw"
  },
  "aliases": [
   "mango, ataulfo, peeled, raw"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2710834",
  "nutritionPer100g": {
   "calories": 78.5,
   "proteinGrams": 0.7,
   "carbsGrams": 17.4,
   "fatGrams": 0.7,
   "fiberGrams": 1.3
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "fruit",
  "minGrams": 0,
  "maxGrams": 300,
  "typicalGrams": 120,
  "mealAffinity": [
   "cafe",
   "lanche"
  ]
 },
 {
  "id": "usda_corn_flour_masa_harina_white_or_yellow_dry_raw",
  "namesByLanguage": {
   "pt-BR": "Corn flour, masa harina, white or yellow, dry, raw",
   "it-IT": "Corn flour, masa harina, white or yellow, dry, raw",
   "en-US": "Corn flour, masa harina, white or yellow, dry, raw"
  },
  "aliases": [
   "corn flour, masa harina, white or yellow, dry, raw"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2710835",
  "nutritionPer100g": {
   "calories": 376,
   "proteinGrams": 7.6,
   "carbsGrams": 76.7,
   "fatGrams": 4.3,
   "fiberGrams": 7
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": false
  },
  "role": "carb_primary",
  "minGrams": 0,
  "maxGrams": 400,
  "typicalGrams": 150,
  "mealAffinity": [
   "cafe",
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_pear_anjou_green_with_skin_raw",
  "namesByLanguage": {
   "pt-BR": "Pear, Anjou, green, with skin, raw",
   "it-IT": "Pear, Anjou, green, with skin, raw",
   "en-US": "Pear, Anjou, green, with skin, raw"
  },
  "aliases": [
   "pear, anjou, green, with skin, raw"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2710836",
  "nutritionPer100g": {
   "calories": 63.7,
   "proteinGrams": 0.3,
   "carbsGrams": 14.8,
   "fatGrams": 0.4,
   "fiberGrams": 2.6
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "fruit",
  "minGrams": 0,
  "maxGrams": 300,
  "typicalGrams": 120,
  "mealAffinity": [
   "cafe",
   "lanche"
  ]
 },
 {
  "id": "usda_plum_black_with_skin_raw",
  "namesByLanguage": {
   "pt-BR": "Plum, black, with skin, raw",
   "it-IT": "Plum, black, with skin, raw",
   "en-US": "Plum, black, with skin, raw"
  },
  "aliases": [
   "plum, black, with skin, raw"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2710837",
  "nutritionPer100g": {
   "calories": 52.7,
   "proteinGrams": 0.6,
   "carbsGrams": 13.5,
   "fatGrams": 0.3,
   "fiberGrams": 1.4
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "fruit",
  "minGrams": 0,
  "maxGrams": 300,
  "typicalGrams": 120,
  "mealAffinity": [
   "cafe",
   "lanche"
  ]
 },
 {
  "id": "usda_rice_red_unenriched_dry_raw",
  "namesByLanguage": {
   "pt-BR": "Rice, red, unenriched, dry, raw",
   "it-IT": "Rice, red, unenriched, dry, raw",
   "en-US": "Rice, red, unenriched, dry, raw"
  },
  "aliases": [
   "rice, red, unenriched, dry, raw"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2710838",
  "nutritionPer100g": {
   "calories": 370,
   "proteinGrams": 8.6,
   "carbsGrams": 76.2,
   "fatGrams": 3.4,
   "fiberGrams": 4.2
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": false
  },
  "role": "carb_primary",
  "minGrams": 0,
  "maxGrams": 400,
  "typicalGrams": 150,
  "mealAffinity": [
   "cafe",
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_sorghum_bran_white_unenriched_dry_raw",
  "namesByLanguage": {
   "pt-BR": "Sorghum bran, white, unenriched, dry, raw",
   "it-IT": "Sorghum bran, white, unenriched, dry, raw",
   "en-US": "Sorghum bran, white, unenriched, dry, raw"
  },
  "aliases": [
   "sorghum bran, white, unenriched, dry, raw"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2710839",
  "nutritionPer100g": {
   "calories": 403,
   "proteinGrams": 11.2,
   "carbsGrams": 68.7,
   "fatGrams": 9.3,
   "fiberGrams": 35
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": false
  },
  "role": "carb_primary",
  "minGrams": 0,
  "maxGrams": 400,
  "typicalGrams": 150,
  "mealAffinity": [
   "cafe",
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_sorghum_flour_white_pearled_unenriched_dry_raw",
  "namesByLanguage": {
   "pt-BR": "Sorghum flour, white, pearled, unenriched, dry, raw",
   "it-IT": "Sorghum flour, white, pearled, unenriched, dry, raw",
   "en-US": "Sorghum flour, white, pearled, unenriched, dry, raw"
  },
  "aliases": [
   "sorghum flour, white, pearled, unenriched, dry, raw"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2710840",
  "nutritionPer100g": {
   "calories": 364,
   "proteinGrams": 10.2,
   "carbsGrams": 73.5,
   "fatGrams": 3.2,
   "fiberGrams": 3.3
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": false
  },
  "role": "carb_primary",
  "minGrams": 0,
  "maxGrams": 400,
  "typicalGrams": 150,
  "mealAffinity": [
   "cafe",
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_sorghum_grain_white_pearled_unenriched_dry_raw",
  "namesByLanguage": {
   "pt-BR": "Sorghum grain, white, pearled, unenriched, dry, raw",
   "it-IT": "Sorghum grain, white, pearled, unenriched, dry, raw",
   "en-US": "Sorghum grain, white, pearled, unenriched, dry, raw"
  },
  "aliases": [
   "sorghum grain, white, pearled, unenriched, dry, raw"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2710841",
  "nutritionPer100g": {
   "calories": 370,
   "proteinGrams": 10.2,
   "carbsGrams": 74.9,
   "fatGrams": 3.3,
   "fiberGrams": 3.9
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": false
  },
  "role": "carb_primary",
  "minGrams": 0,
  "maxGrams": 400,
  "typicalGrams": 150,
  "mealAffinity": [
   "cafe",
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_sorghum_whole_grain_white_dry_raw",
  "namesByLanguage": {
   "pt-BR": "Sorghum, whole grain, white, dry, raw",
   "it-IT": "Sorghum, whole grain, white, dry, raw",
   "en-US": "Sorghum, whole grain, white, dry, raw"
  },
  "aliases": [
   "sorghum, whole grain, white, dry, raw"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2710842",
  "nutritionPer100g": {
   "calories": 373,
   "proteinGrams": 10.1,
   "carbsGrams": 73.6,
   "fatGrams": 4.2,
   "fiberGrams": 8.3
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": false
  },
  "role": "carb_primary",
  "minGrams": 0,
  "maxGrams": 400,
  "typicalGrams": 150,
  "mealAffinity": [
   "cafe",
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_plantains_overripe_raw",
  "namesByLanguage": {
   "pt-BR": "Plantains, overripe, raw",
   "it-IT": "Plantains, overripe, raw",
   "en-US": "Plantains, overripe, raw"
  },
  "aliases": [
   "plantains, overripe, raw"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2710843",
  "nutritionPer100g": {
   "calories": 130,
   "proteinGrams": 1.2,
   "carbsGrams": 29.2,
   "fatGrams": 1,
   "fiberGrams": 1.8
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "fruit",
  "minGrams": 0,
  "maxGrams": 300,
  "typicalGrams": 120,
  "mealAffinity": [
   "cafe",
   "lanche"
  ]
 },
 {
  "id": "usda_chicken_drumstick_meat_and_skin_raw",
  "namesByLanguage": {
   "pt-BR": "Chicken, drumstick, meat and skin, raw",
   "it-IT": "Chicken, drumstick, meat and skin, raw",
   "en-US": "Chicken, drumstick, meat and skin, raw"
  },
  "aliases": [
   "chicken, drumstick, meat and skin, raw"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2727566",
  "nutritionPer100g": {
   "calories": 125,
   "proteinGrams": 18.4,
   "carbsGrams": -0.5,
   "fatGrams": 5.9,
   "fiberGrams": 0
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": true,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "protein_primary",
  "minGrams": 0,
  "maxGrams": 380,
  "typicalGrams": 150,
  "mealAffinity": [
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_chicken_thigh_meat_and_skin_raw",
  "namesByLanguage": {
   "pt-BR": "Chicken, thigh, meat and skin, raw",
   "it-IT": "Chicken, thigh, meat and skin, raw",
   "en-US": "Chicken, thigh, meat and skin, raw"
  },
  "aliases": [
   "chicken, thigh, meat and skin, raw"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2727567",
  "nutritionPer100g": {
   "calories": 188,
   "proteinGrams": 17.1,
   "carbsGrams": -0.2,
   "fatGrams": 13.4,
   "fiberGrams": 0
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": true,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "protein_primary",
  "minGrams": 0,
  "maxGrams": 380,
  "typicalGrams": 150,
  "mealAffinity": [
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_chicken_wing_meat_and_skin_raw",
  "namesByLanguage": {
   "pt-BR": "Chicken, wing, meat and skin, raw",
   "it-IT": "Chicken, wing, meat and skin, raw",
   "en-US": "Chicken, wing, meat and skin, raw"
  },
  "aliases": [
   "chicken, wing, meat and skin, raw"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2727568",
  "nutritionPer100g": {
   "calories": 168,
   "proteinGrams": 18.4,
   "carbsGrams": -0.5,
   "fatGrams": 10.6,
   "fiberGrams": 0
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": true,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "protein_primary",
  "minGrams": 0,
  "maxGrams": 380,
  "typicalGrams": 150,
  "mealAffinity": [
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_chicken_breast_meat_and_skin_raw",
  "namesByLanguage": {
   "pt-BR": "Chicken, breast, meat and skin, raw",
   "it-IT": "Chicken, breast, meat and skin, raw",
   "en-US": "Chicken, breast, meat and skin, raw"
  },
  "aliases": [
   "chicken, breast, meat and skin, raw"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2727569",
  "nutritionPer100g": {
   "calories": 127,
   "proteinGrams": 21.4,
   "carbsGrams": -0.4,
   "fatGrams": 4.8,
   "fiberGrams": 0
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": true,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "protein_primary",
  "minGrams": 0,
  "maxGrams": 380,
  "typicalGrams": 150,
  "mealAffinity": [
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_lamb_ground_raw",
  "namesByLanguage": {
   "pt-BR": "Lamb, ground, raw",
   "it-IT": "Lamb, ground, raw",
   "en-US": "Lamb, ground, raw"
  },
  "aliases": [
   "lamb, ground, raw"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2727570",
  "nutritionPer100g": {
   "calories": 237,
   "proteinGrams": 17.5,
   "carbsGrams": -0.3,
   "fatGrams": 18.6,
   "fiberGrams": 0
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": true,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": false
  },
  "role": "mixed",
  "minGrams": 0,
  "maxGrams": 300,
  "typicalGrams": 100,
  "mealAffinity": [
   "almoco",
   "jantar",
   "lanche"
  ]
 },
 {
  "id": "usda_bison_ground_raw",
  "namesByLanguage": {
   "pt-BR": "Bison, ground, raw",
   "it-IT": "Bison, ground, raw",
   "en-US": "Bison, ground, raw"
  },
  "aliases": [
   "bison, ground, raw"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2727571",
  "nutritionPer100g": {
   "calories": 159,
   "proteinGrams": 19.9,
   "carbsGrams": -0.1,
   "fatGrams": 8.9,
   "fiberGrams": 0
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": true,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": false
  },
  "role": "mixed",
  "minGrams": 0,
  "maxGrams": 300,
  "typicalGrams": 100,
  "mealAffinity": [
   "almoco",
   "jantar",
   "lanche"
  ]
 },
 {
  "id": "usda_beef_short_loin_ny_strip_steak_raw",
  "namesByLanguage": {
   "pt-BR": "Beef, short loin (NY strip steak), raw",
   "it-IT": "Beef, short loin (NY strip steak), raw",
   "en-US": "Beef, short loin (NY strip steak), raw"
  },
  "aliases": [
   "beef, short loin (ny strip steak), raw"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2727572",
  "nutritionPer100g": {
   "calories": 190,
   "proteinGrams": 21.3,
   "carbsGrams": 0.2,
   "fatGrams": 11.5,
   "fiberGrams": 0
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": true,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "protein_primary",
  "minGrams": 0,
  "maxGrams": 380,
  "typicalGrams": 150,
  "mealAffinity": [
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_beef_tenderloin_steak_raw",
  "namesByLanguage": {
   "pt-BR": "Beef, tenderloin steak, raw",
   "it-IT": "Beef, tenderloin steak, raw",
   "en-US": "Beef, tenderloin steak, raw"
  },
  "aliases": [
   "beef, tenderloin steak, raw"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2727573",
  "nutritionPer100g": {
   "calories": 143,
   "proteinGrams": 21.1,
   "carbsGrams": 0.2,
   "fatGrams": 6.5,
   "fiberGrams": 0
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": true,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "protein_primary",
  "minGrams": 0,
  "maxGrams": 380,
  "typicalGrams": 150,
  "mealAffinity": [
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_beef_top_sirloin_steak_raw",
  "namesByLanguage": {
   "pt-BR": "Beef, top sirloin steak, raw",
   "it-IT": "Beef, top sirloin steak, raw",
   "en-US": "Beef, top sirloin steak, raw"
  },
  "aliases": [
   "beef, top sirloin steak, raw"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2727574",
  "nutritionPer100g": {
   "calories": 140,
   "proteinGrams": 22,
   "carbsGrams": 0.2,
   "fatGrams": 5.7,
   "fiberGrams": 0
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": true,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "protein_primary",
  "minGrams": 0,
  "maxGrams": 380,
  "typicalGrams": 150,
  "mealAffinity": [
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_pork_chop_center_cut_raw",
  "namesByLanguage": {
   "pt-BR": "Pork, chop, center cut, raw",
   "it-IT": "Pork, chop, center cut, raw",
   "en-US": "Pork, chop, center cut, raw"
  },
  "aliases": [
   "pork, chop, center cut, raw"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2727575",
  "nutritionPer100g": {
   "calories": 138,
   "proteinGrams": 22.8,
   "carbsGrams": -0.6,
   "fatGrams": 5.5,
   "fiberGrams": 0
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": true,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "protein_primary",
  "minGrams": 0,
  "maxGrams": 380,
  "typicalGrams": 150,
  "mealAffinity": [
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_pork_belly_with_skin_raw",
  "namesByLanguage": {
   "pt-BR": "Pork, belly, with skin, raw",
   "it-IT": "Pork, belly, with skin, raw",
   "en-US": "Pork, belly, with skin, raw"
  },
  "aliases": [
   "pork, belly, with skin, raw"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2727576",
  "nutritionPer100g": {
   "calories": 380,
   "proteinGrams": 15.2,
   "carbsGrams": -0.7,
   "fatGrams": 35.8,
   "fiberGrams": 0
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": true,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "protein_primary",
  "minGrams": 0,
  "maxGrams": 380,
  "typicalGrams": 150,
  "mealAffinity": [
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_anchovies_canned_in_olive_oil_with_salt_drained",
  "namesByLanguage": {
   "pt-BR": "Anchovies, canned in olive oil, with salt, drained",
   "it-IT": "Anchovies, canned in olive oil, with salt, drained",
   "en-US": "Anchovies, canned in olive oil, with salt, drained"
  },
  "aliases": [
   "anchovies, canned in olive oil, with salt, drained"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2747652",
  "nutritionPer100g": {
   "calories": 206,
   "proteinGrams": 26.9,
   "carbsGrams": 2.4,
   "fatGrams": 9.9,
   "fiberGrams": 0
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": true,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": true,
   "strictGlutenFreeEligible": true
  },
  "role": "protein_primary",
  "minGrams": 0,
  "maxGrams": 380,
  "typicalGrams": 150,
  "mealAffinity": [
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_beet_greens_raw",
  "namesByLanguage": {
   "pt-BR": "Beet greens, raw",
   "it-IT": "Beet greens, raw",
   "en-US": "Beet greens, raw"
  },
  "aliases": [
   "beet greens, raw"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2747653",
  "nutritionPer100g": {
   "calories": 26.4,
   "proteinGrams": 1.6,
   "carbsGrams": 4.7,
   "fatGrams": 0.1,
   "fiberGrams": 2.6
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "vegetable",
  "minGrams": 0,
  "maxGrams": 350,
  "typicalGrams": 120,
  "mealAffinity": [
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_cod_pacific_or_alaskan_frozen_wild_caught",
  "namesByLanguage": {
   "pt-BR": "Cod, Pacific or Alaskan, frozen, wild caught",
   "it-IT": "Cod, Pacific or Alaskan, frozen, wild caught",
   "en-US": "Cod, Pacific or Alaskan, frozen, wild caught"
  },
  "aliases": [
   "cod, pacific or alaskan, frozen, wild caught"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2747654",
  "nutritionPer100g": {
   "calories": 60.8,
   "proteinGrams": 14.2,
   "carbsGrams": 0.5,
   "fatGrams": 0.2,
   "fiberGrams": 0
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": true,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": true,
   "strictGlutenFreeEligible": true
  },
  "role": "protein_primary",
  "minGrams": 0,
  "maxGrams": 380,
  "typicalGrams": 150,
  "mealAffinity": [
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_fennel_bulb_raw",
  "namesByLanguage": {
   "pt-BR": "Fennel, bulb, raw",
   "it-IT": "Fennel, bulb, raw",
   "en-US": "Fennel, bulb, raw"
  },
  "aliases": [
   "fennel, bulb, raw"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2747655",
  "nutritionPer100g": {
   "calories": 26.9,
   "proteinGrams": 0.9,
   "carbsGrams": 5.5,
   "fatGrams": 0.1,
   "fiberGrams": 2.1
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "vegetable",
  "minGrams": 0,
  "maxGrams": 350,
  "typicalGrams": 120,
  "mealAffinity": [
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_halibut_frozen_wild_caught",
  "namesByLanguage": {
   "pt-BR": "Halibut, frozen, wild caught",
   "it-IT": "Halibut, frozen, wild caught",
   "en-US": "Halibut, frozen, wild caught"
  },
  "aliases": [
   "halibut, frozen, wild caught"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2747656",
  "nutritionPer100g": {
   "calories": 81.3,
   "proteinGrams": 19.1,
   "carbsGrams": -0.1,
   "fatGrams": 0.6,
   "fiberGrams": 0
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": true,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": true,
   "strictGlutenFreeEligible": true
  },
  "role": "protein_primary",
  "minGrams": 0,
  "maxGrams": 380,
  "typicalGrams": 150,
  "mealAffinity": [
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_lobster_tail_only_frozen_wild_caught",
  "namesByLanguage": {
   "pt-BR": "Lobster, tail only, frozen, wild caught",
   "it-IT": "Lobster, tail only, frozen, wild caught",
   "en-US": "Lobster, tail only, frozen, wild caught"
  },
  "aliases": [
   "lobster, tail only, frozen, wild caught"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2747657",
  "nutritionPer100g": {
   "calories": 58.8,
   "proteinGrams": 13,
   "carbsGrams": 0.9,
   "fatGrams": 0.4,
   "fiberGrams": 0
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": true,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": true,
   "strictGlutenFreeEligible": true
  },
  "role": "protein_primary",
  "minGrams": 0,
  "maxGrams": 380,
  "typicalGrams": 150,
  "mealAffinity": [
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_mahi_mahi_frozen_wild_caught",
  "namesByLanguage": {
   "pt-BR": "Mahi mahi, frozen, wild caught",
   "it-IT": "Mahi mahi, frozen, wild caught",
   "en-US": "Mahi mahi, frozen, wild caught"
  },
  "aliases": [
   "mahi mahi, frozen, wild caught"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2747658",
  "nutritionPer100g": {
   "calories": 83.7,
   "proteinGrams": 19.8,
   "carbsGrams": 0.3,
   "fatGrams": 0.4,
   "fiberGrams": 0
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": true,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": true,
   "strictGlutenFreeEligible": true
  },
  "role": "protein_primary",
  "minGrams": 0,
  "maxGrams": 380,
  "typicalGrams": 150,
  "mealAffinity": [
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_parsnips_raw",
  "namesByLanguage": {
   "pt-BR": "Parsnips, raw",
   "it-IT": "Parsnips, raw",
   "en-US": "Parsnips, raw"
  },
  "aliases": [
   "parsnips, raw"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2747659",
  "nutritionPer100g": {
   "calories": 87.1,
   "proteinGrams": 1.3,
   "carbsGrams": 19.3,
   "fatGrams": 0.5,
   "fiberGrams": 5.4
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "vegetable",
  "minGrams": 0,
  "maxGrams": 350,
  "typicalGrams": 120,
  "mealAffinity": [
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_peppers_banana_or_hungarian_wax_seeded_raw",
  "namesByLanguage": {
   "pt-BR": "Peppers, banana or Hungarian wax, seeded, raw",
   "it-IT": "Peppers, banana or Hungarian wax, seeded, raw",
   "en-US": "Peppers, banana or Hungarian wax, seeded, raw"
  },
  "aliases": [
   "peppers, banana or hungarian wax, seeded, raw"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2747660",
  "nutritionPer100g": {
   "calories": 23.9,
   "proteinGrams": 0.7,
   "carbsGrams": 5,
   "fatGrams": 0.1,
   "fiberGrams": 1.8
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "vegetable",
  "minGrams": 0,
  "maxGrams": 350,
  "typicalGrams": 120,
  "mealAffinity": [
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_peppers_jalapeno_seeded_raw",
  "namesByLanguage": {
   "pt-BR": "Peppers, jalapeno, seeded, raw",
   "it-IT": "Peppers, jalapeno, seeded, raw",
   "en-US": "Peppers, jalapeno, seeded, raw"
  },
  "aliases": [
   "peppers, jalapeno, seeded, raw"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2747661",
  "nutritionPer100g": {
   "calories": 24.1,
   "proteinGrams": 0.6,
   "carbsGrams": 5.1,
   "fatGrams": 0.1,
   "fiberGrams": 1.7
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "vegetable",
  "minGrams": 0,
  "maxGrams": 350,
  "typicalGrams": 120,
  "mealAffinity": [
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_peppers_poblano_seeded_raw",
  "namesByLanguage": {
   "pt-BR": "Peppers, poblano, seeded, raw",
   "it-IT": "Peppers, poblano, seeded, raw",
   "en-US": "Peppers, poblano, seeded, raw"
  },
  "aliases": [
   "peppers, poblano, seeded, raw"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2747662",
  "nutritionPer100g": {
   "calories": 28,
   "proteinGrams": 1.4,
   "carbsGrams": 5.1,
   "fatGrams": 0.2,
   "fiberGrams": 2.1
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "vegetable",
  "minGrams": 0,
  "maxGrams": 350,
  "typicalGrams": 120,
  "mealAffinity": [
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_peppers_serrano_seeded_raw",
  "namesByLanguage": {
   "pt-BR": "Peppers, serrano, seeded, raw",
   "it-IT": "Peppers, serrano, seeded, raw",
   "en-US": "Peppers, serrano, seeded, raw"
  },
  "aliases": [
   "peppers, serrano, seeded, raw"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2747663",
  "nutritionPer100g": {
   "calories": 29.2,
   "proteinGrams": 0.9,
   "carbsGrams": 6.1,
   "fatGrams": 0.1,
   "fiberGrams": 2.5
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "vegetable",
  "minGrams": 0,
  "maxGrams": 350,
  "typicalGrams": 120,
  "mealAffinity": [
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_radicchio_raw",
  "namesByLanguage": {
   "pt-BR": "Radicchio, raw",
   "it-IT": "Radicchio, raw",
   "en-US": "Radicchio, raw"
  },
  "aliases": [
   "radicchio, raw"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2747664",
  "nutritionPer100g": {
   "calories": 26.4,
   "proteinGrams": 1.3,
   "carbsGrams": 5,
   "fatGrams": 0.1,
   "fiberGrams": 2.1
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "vegetable",
  "minGrams": 0,
  "maxGrams": 350,
  "typicalGrams": 120,
  "mealAffinity": [
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_radishes_red_raw",
  "namesByLanguage": {
   "pt-BR": "Radishes, red, raw",
   "it-IT": "Radishes, red, raw",
   "en-US": "Radishes, red, raw"
  },
  "aliases": [
   "radishes, red, raw"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2747665",
  "nutritionPer100g": {
   "calories": 19.6,
   "proteinGrams": 0.7,
   "carbsGrams": 4.1,
   "fatGrams": 0.1,
   "fiberGrams": 1.3
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "vegetable",
  "minGrams": 0,
  "maxGrams": 350,
  "typicalGrams": 120,
  "mealAffinity": [
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_scallops_bay_patagonian_frozen_wild_caught",
  "namesByLanguage": {
   "pt-BR": "Scallops, bay, Patagonian, frozen, wild caught",
   "it-IT": "Scallops, bay, Patagonian, frozen, wild caught",
   "en-US": "Scallops, bay, Patagonian, frozen, wild caught"
  },
  "aliases": [
   "scallops, bay, patagonian, frozen, wild caught"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2747666",
  "nutritionPer100g": {
   "calories": 78.5,
   "proteinGrams": 16.4,
   "carbsGrams": 2.3,
   "fatGrams": 0.4,
   "fiberGrams": 0
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": true,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": true,
   "strictGlutenFreeEligible": true
  },
  "role": "protein_primary",
  "minGrams": 0,
  "maxGrams": 380,
  "typicalGrams": 150,
  "mealAffinity": [
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_scallops_sea_frozen_wild_caught",
  "namesByLanguage": {
   "pt-BR": "Scallops, sea, frozen, wild caught",
   "it-IT": "Scallops, sea, frozen, wild caught",
   "en-US": "Scallops, sea, frozen, wild caught"
  },
  "aliases": [
   "scallops, sea, frozen, wild caught"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2747667",
  "nutritionPer100g": {
   "calories": 66.4,
   "proteinGrams": 13.5,
   "carbsGrams": 2,
   "fatGrams": 0.5,
   "fiberGrams": 0
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": true,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": true,
   "strictGlutenFreeEligible": true
  },
  "role": "protein_primary",
  "minGrams": 0,
  "maxGrams": 380,
  "typicalGrams": 150,
  "mealAffinity": [
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_sea_bass_chilean_frozen_wild_caught",
  "namesByLanguage": {
   "pt-BR": "Sea bass, Chilean, frozen, wild caught",
   "it-IT": "Sea bass, Chilean, frozen, wild caught",
   "en-US": "Sea bass, Chilean, frozen, wild caught"
  },
  "aliases": [
   "sea bass, chilean, frozen, wild caught"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2747668",
  "nutritionPer100g": {
   "calories": 209,
   "proteinGrams": 14.9,
   "carbsGrams": 0.1,
   "fatGrams": 16.6,
   "fiberGrams": 0
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": true,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": true,
   "strictGlutenFreeEligible": true
  },
  "role": "protein_primary",
  "minGrams": 0,
  "maxGrams": 380,
  "typicalGrams": 150,
  "mealAffinity": [
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_snapper_frozen_wild_caught",
  "namesByLanguage": {
   "pt-BR": "Snapper, frozen, wild caught",
   "it-IT": "Snapper, frozen, wild caught",
   "en-US": "Snapper, frozen, wild caught"
  },
  "aliases": [
   "snapper, frozen, wild caught"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2747669",
  "nutritionPer100g": {
   "calories": 89.5,
   "proteinGrams": 20.7,
   "carbsGrams": 0.4,
   "fatGrams": 0.6,
   "fiberGrams": 0
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": true,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": true,
   "strictGlutenFreeEligible": true
  },
  "role": "protein_primary",
  "minGrams": 0,
  "maxGrams": 380,
  "typicalGrams": 150,
  "mealAffinity": [
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_snow_crab_legs_only_frozen",
  "namesByLanguage": {
   "pt-BR": "Snow crab, legs only, frozen",
   "it-IT": "Snow crab, legs only, frozen",
   "en-US": "Snow crab, legs only, frozen"
  },
  "aliases": [
   "snow crab, legs only, frozen"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2747670",
  "nutritionPer100g": {
   "calories": 69.2,
   "proteinGrams": 15.5,
   "carbsGrams": 1.1,
   "fatGrams": 0.3,
   "fiberGrams": 0
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": true,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": true,
   "strictGlutenFreeEligible": true
  },
  "role": "protein_primary",
  "minGrams": 0,
  "maxGrams": 380,
  "typicalGrams": 150,
  "mealAffinity": [
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_squid_calamari_frozen_tubes_only",
  "namesByLanguage": {
   "pt-BR": "Squid (calamari), frozen, tubes only",
   "it-IT": "Squid (calamari), frozen, tubes only",
   "en-US": "Squid (calamari), frozen, tubes only"
  },
  "aliases": [
   "squid (calamari), frozen, tubes only"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2747671",
  "nutritionPer100g": {
   "calories": 43.9,
   "proteinGrams": 8.8,
   "carbsGrams": 0.9,
   "fatGrams": 0.6,
   "fiberGrams": 0
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": true,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": true,
   "strictGlutenFreeEligible": true
  },
  "role": "protein_primary",
  "minGrams": 0,
  "maxGrams": 380,
  "typicalGrams": 150,
  "mealAffinity": [
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_swordfish_frozen_wild_caught",
  "namesByLanguage": {
   "pt-BR": "Swordfish, frozen, wild caught",
   "it-IT": "Swordfish, frozen, wild caught",
   "en-US": "Swordfish, frozen, wild caught"
  },
  "aliases": [
   "swordfish, frozen, wild caught"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2747672",
  "nutritionPer100g": {
   "calories": 152,
   "proteinGrams": 19.2,
   "carbsGrams": 0.5,
   "fatGrams": 8.1,
   "fiberGrams": 0
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": true,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": true,
   "strictGlutenFreeEligible": true
  },
  "role": "protein_primary",
  "minGrams": 0,
  "maxGrams": 380,
  "typicalGrams": 150,
  "mealAffinity": [
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_tuna_ahi_or_yellowfin_frozen_wild_caught",
  "namesByLanguage": {
   "pt-BR": "Tuna, ahi or yellowfin, frozen, wild caught",
   "it-IT": "Tuna, ahi or yellowfin, frozen, wild caught",
   "en-US": "Tuna, ahi or yellowfin, frozen, wild caught"
  },
  "aliases": [
   "tuna, ahi or yellowfin, frozen, wild caught"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2747673",
  "nutritionPer100g": {
   "calories": 102,
   "proteinGrams": 24.7,
   "carbsGrams": -0.1,
   "fatGrams": 0.4,
   "fiberGrams": 0
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": true,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": true,
   "strictGlutenFreeEligible": true
  },
  "role": "protein_primary",
  "minGrams": 0,
  "maxGrams": 380,
  "typicalGrams": 150,
  "mealAffinity": [
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_turnips_raw",
  "namesByLanguage": {
   "pt-BR": "Turnips, raw",
   "it-IT": "Turnips, raw",
   "en-US": "Turnips, raw"
  },
  "aliases": [
   "turnips, raw"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2747674",
  "nutritionPer100g": {
   "calories": 34,
   "proteinGrams": 1,
   "carbsGrams": 7.3,
   "fatGrams": 0.1,
   "fiberGrams": 1.9
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "vegetable",
  "minGrams": 0,
  "maxGrams": 350,
  "typicalGrams": 120,
  "mealAffinity": [
   "almoco",
   "jantar"
  ]
 },
 {
  "id": "usda_watermelon_seedless_rind_only_raw",
  "namesByLanguage": {
   "pt-BR": "Watermelon, seedless, rind only, raw",
   "it-IT": "Watermelon, seedless, rind only, raw",
   "en-US": "Watermelon, seedless, rind only, raw"
  },
  "aliases": [
   "watermelon, seedless, rind only, raw"
  ],
  "source": "USDA_FOODDATA_CENTRAL",
  "sourceRecordId": "2747676",
  "nutritionPer100g": {
   "calories": 19.4,
   "proteinGrams": 0.5,
   "carbsGrams": 4.2,
   "fatGrams": 0.1,
   "fiberGrams": 1.5
  },
  "dietaryProperties": {
   "containsGluten": false,
   "containsLactose": false,
   "containsMilkProtein": false,
   "containsEgg": false,
   "containsMeat": false,
   "containsFish": false,
   "containsSoy": false,
   "containsPeanut": false,
   "containsTreeNuts": false,
   "containsShellfish": false,
   "strictGlutenFreeEligible": true
  },
  "role": "fruit",
  "minGrams": 0,
  "maxGrams": 300,
  "typicalGrams": 120,
  "mealAffinity": [
   "cafe",
   "lanche"
  ]
 }
];
