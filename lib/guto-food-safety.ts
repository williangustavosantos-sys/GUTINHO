import { GoogleGenAI, Type } from '@google/genai';
import { getGeminiServerClient } from './gemini-server';
import {
  buildFoodRestrictionsFromSemanticDeclarations,
  parseNaoComoRestrictions,
  type SemanticFoodDeclaration,
} from './guto-memory';
import type {
  AppLanguage,
  FoodAllergenCategory,
  FoodRestrictionClassification,
  FoodRestrictionItem,
} from './guto-types';

const SEMANTIC_FOOD_MODELS = [
  'gemini-3.1-flash-lite',
  'gemini-3.1-flash-lite-preview',
  'gemini-4-hydrogen',
  'gemini-2.5-flash',
] as const;

const VALID_ALLERGEN_CATEGORIES = new Set<FoodAllergenCategory>([
  'milk_protein',
  'lactose',
  'peanut',
  'tree_nut',
  'gluten',
  'egg',
  'soy',
  'fish',
  'shellfish',
  'meat',
  'pork',
  'red_meat',
  'poultry',
  'specific_food',
  'ethical',
  'unknown',
]);

const VALID_POLARITIES = new Set<SemanticFoodDeclaration['polarity']>([
  'restrict',
  'negated_restriction',
  'eats_normally',
  'ambiguous',
]);

const VALID_CLASSIFICATIONS = new Set<FoodRestrictionClassification>([
  'allergy',
  'intolerance',
  'preference',
  'ethical',
  'unknown',
]);

export interface SemanticFoodInterpretationResult {
  items: FoodRestrictionItem[];
  mode: 'gemini_semantic' | 'deterministic_fallback';
  modelUsed?: string;
  declarations: SemanticFoodDeclaration[];
}

const FOOD_INTERPRETATION_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    declarations: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          rawSpan: {
            type: Type.STRING,
            description: 'Exact short span from the user declaration.',
          },
          canonicalTarget: {
            type: Type.STRING,
            description:
              'Canonical target in lowercase PT-BR or canonical key (use "milk_protein" for milk/dairy/casein/whey allergy/avoidance, "lactose" ONLY for lactose sugar intolerance, "amendoim" for peanut/arachidi, "gluten", "ovo", "soja", "oleaginosas", "frutos do mar", "peixe", "vegano", "vegetariano", or exact unrecognized token if typo/unknown).',
          },
          allergenCategory: {
            type: Type.STRING,
            enum: [
              'milk_protein',
              'lactose',
              'peanut',
              'tree_nut',
              'gluten',
              'egg',
              'soy',
              'fish',
              'shellfish',
              'meat',
              'pork',
              'red_meat',
              'poultry',
              'specific_food',
              'ethical',
              'unknown',
            ],
          },
          polarity: {
            type: Type.STRING,
            enum: ['restrict', 'negated_restriction', 'eats_normally', 'ambiguous'],
          },
          classification: {
            type: Type.STRING,
            enum: ['allergy', 'intolerance', 'preference', 'ethical', 'unknown'],
          },
          temporality: {
            type: Type.STRING,
            enum: ['permanent', 'temporary'],
          },
          needsClarification: {
            type: Type.BOOLEAN,
          },
          clarificationReason: {
            type: Type.STRING,
          },
        },
        required: [
          'rawSpan',
          'canonicalTarget',
          'allergenCategory',
          'polarity',
          'classification',
          'needsClarification',
        ],
      },
    },
  },
  required: ['declarations'],
};

const SEMANTIC_FOOD_SYSTEM_PROMPT = [
  'You are a clinical-safety food declaration semantic interpreter for PT-BR, IT-IT, and EN-US.',
  'Comprehend the ENTIRE user sentence BEFORE extracting items. NEVER split blindly by punctuation or conjunctions.',
  'Strict rules:',
  '1. NEGATED RESTRICTIONS ("Não tenho alergia a leite", "Non ho allergia al latte", "I don\'t have a milk allergy", "Sem restrições") MUST have polarity="negated_restriction". NEVER mark them as restrictions.',
  '2. NORMAL CONSUMPTION ("como amendoim normalmente", "mangio arachidi normalmente", "I eat peanuts normally", "adoro queijo") MUST have polarity="eats_normally". They are NOT restrictions (only used downstream to detect contradictions if the same message also bans that food).',
  '3. SHARED SCOPE ACROSS CONJUNCTIONS ("Tenho alergia a leite e amendoim", "Ho allergia al latte e alle arachidi", "I am allergic to milk and peanuts") MUST propagate classification="allergy" to ALL coordinated foods in that allergy clause!',
  '4. STRICT DISTINCTION between milk protein vs lactose:',
  '   - Allergy to milk / leite / latte / dairy / casein / whey -> canonicalTarget="milk_protein", allergenCategory="milk_protein", classification="allergy".',
  '   - Intolerance specifically to lactose / lattosio -> canonicalTarget="lactose", allergenCategory="lactose", classification="intolerance".',
  '   - General dairy avoidance ("não como leite/laticínios") -> canonicalTarget="milk_protein", allergenCategory="milk_protein".',
  '5. UNKNOWN / TYPOS / DOUBT ("plango", "não sei se tenho alergia a nozes", "acho que sou alérgico a camarão") MUST set needsClarification=true and polarity="ambiguous" — NEVER guess a typo!',
  '6. If the user says they eat everything or have no restrictions, return declarations=[].',
].join('\n');

function sanitizeGeminiDeclarations(raw: unknown): SemanticFoodDeclaration[] {
  if (!raw || typeof raw !== 'object') return [];
  const list = (raw as { declarations?: unknown }).declarations;
  if (!Array.isArray(list)) return [];

  const cleaned: SemanticFoodDeclaration[] = [];
  for (const entry of list) {
    if (!entry || typeof entry !== 'object') continue;
    const obj = entry as Record<string, unknown>;
    const rawSpan = typeof obj.rawSpan === 'string' ? obj.rawSpan.trim() : '';
    const canonicalTarget = typeof obj.canonicalTarget === 'string' ? obj.canonicalTarget.trim() : '';
    const allergenCategory = VALID_ALLERGEN_CATEGORIES.has(obj.allergenCategory as FoodAllergenCategory)
      ? (obj.allergenCategory as FoodAllergenCategory)
      : 'unknown';
    const polarity = VALID_POLARITIES.has(obj.polarity as SemanticFoodDeclaration['polarity'])
      ? (obj.polarity as SemanticFoodDeclaration['polarity'])
      : 'ambiguous';
    const classification = VALID_CLASSIFICATIONS.has(
      obj.classification as FoodRestrictionClassification,
    )
      ? (obj.classification as FoodRestrictionClassification)
      : 'unknown';
    const temporality = obj.temporality === 'temporary' ? 'temporary' : 'permanent';
    const needsClarification = Boolean(obj.needsClarification);
    const clarificationReason =
      typeof obj.clarificationReason === 'string' ? obj.clarificationReason.trim() : undefined;

    if (!rawSpan && !canonicalTarget) continue;
    cleaned.push({
      rawSpan: rawSpan || canonicalTarget,
      canonicalTarget: canonicalTarget || rawSpan,
      allergenCategory,
      polarity,
      classification,
      temporality,
      needsClarification,
      clarificationReason,
    });
  }
  return cleaned;
}

/**
 * Server-side semantic food declaration interpreter using Gemini structured JSON output,
 * validated and converted into deterministic `FoodRestrictionItem[]` with safe fail-closed fallback.
 */
export async function interpretFoodDeclarationsSemantically(
  rawInput: string,
  options: {
    source?: FoodRestrictionItem['source'];
    language?: AppLanguage;
    nowIso?: string;
    apiKey?: string;
    ai?: GoogleGenAI | null;
    disableRemoteLlm?: boolean;
  } = {},
): Promise<SemanticFoodInterpretationResult> {
  const source = options.source ?? 'calibration';
  const nowIso = options.nowIso ?? new Date().toISOString();
  const trimmed = rawInput.trim();
  if (!trimmed) {
    return { items: [], mode: 'deterministic_fallback', declarations: [] };
  }

  const customKey = options.apiKey?.trim();
  const ai =
    options.disableRemoteLlm
      ? null
      : options.ai ??
        (customKey && customKey !== 'MY_GEMINI_API_KEY'
          ? new GoogleGenAI({
              apiKey: customKey,
              httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
            })
          : getGeminiServerClient());

  if (ai) {
    for (const model of SEMANTIC_FOOD_MODELS) {
      try {
        const response = await ai.models.generateContent({
          model,
          contents: [
            {
              role: 'user',
              parts: [
                {
                  text: `Language hint: ${options.language ?? 'pt-BR'}\nUser food declaration:\n"""${trimmed}"""`,
                },
              ],
            },
          ],
          config: {
            systemInstruction: SEMANTIC_FOOD_SYSTEM_PROMPT,
            temperature: 0,
            responseMimeType: 'application/json',
            responseSchema: FOOD_INTERPRETATION_SCHEMA,
          },
        });

        const text = response.text?.trim();
        if (!text) continue;
        const parsed = JSON.parse(text) as unknown;
        const declarations = sanitizeGeminiDeclarations(parsed);
        const items = buildFoodRestrictionsFromSemanticDeclarations(declarations, source, nowIso);
        return {
          items,
          mode: 'gemini_semantic',
          modelUsed: model,
          declarations,
        };
      } catch {
        // Try fallback model before safe deterministic clause parser
      }
    }
  }

  const fallbackItems = parseNaoComoRestrictions(trimmed, source, nowIso);
  return {
    items: fallbackItems,
    mode: 'deterministic_fallback',
    declarations: [],
  };
}
