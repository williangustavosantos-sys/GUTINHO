import { GoogleGenAI, Type } from '@google/genai';
import { getGeminiServerClient } from './gemini-server';
import {
  buildFoodRestrictionsFromSemanticDeclarations,
  KNOWN_FOOD_TARGETS,
  matchKnownFoodTarget,
  normalizeFoodTokenText,
  parseNaoComoRestrictions,
  SEVERE_REACTION_CUE_RE,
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

const GROUNDING_STOPWORDS = new Set([
  'a',
  'o',
  'e',
  'de',
  'do',
  'da',
  'dos',
  'das',
  'ao',
  'aos',
  'as',
  'os',
  'em',
  'no',
  'na',
  'nao',
  'non',
  'not',
  'to',
  'of',
  'and',
  'or',
  'al',
  'alla',
  'alle',
  'ai',
  'il',
  'la',
  'le',
  'tenho',
  'sou',
  'ho',
  'sono',
  'have',
  'am',
  'como',
  'eat',
  'mangio',
  'alergia',
  'alergico',
  'alergica',
  'allergy',
  'allergic',
  'allergia',
  'intolerancia',
  'intolerance',
  'intolleranza',
  'restricao',
  'restriction',
  'sem',
  'without',
  'senza',
]);

const CATEGORY_UMBRELLA_CANONICALS = new Set([
  'oleaginosas',
  'frutos do mar',
  'peixe',
  'milk_protein',
  'lactose',
  'gluten',
]);

export interface SemanticFoodInterpretationResult {
  items: FoodRestrictionItem[];
  mode: 'gemini_semantic' | 'deterministic_fallback';
  modelUsed?: string;
  declarations: SemanticFoodDeclaration[];
  rejectedHallucinations: SemanticFoodDeclaration[];
  completenessRecoveredCount: number;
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
            description: 'Exact short span copied verbatim from the user declaration.',
          },
          canonicalTarget: {
            type: Type.STRING,
            description:
              'Canonical target in lowercase PT-BR or canonical key. Keep distinct foods separate (e.g. "castanha" and "nozes" separately, "camarao" and "lagosta" separately, "coco" and "pera" separately). Use "milk_protein" for milk/dairy/casein/whey, "lactose" ONLY for lactose sugar intolerance, or exact unrecognized token if typo/unknown.',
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
  '1. ZERO HALLUCINATIONS: NEVER invent, infer, or add any food/allergen that is NOT explicitly mentioned in the user text.',
  '2. ZERO OMISSIONS: Extract EVERY SINGLE declared food item even in long lists of 20+ foods. Keep distinct foods as separate entries (do NOT merge "castanha" and "nozes", or "coco" and "pera").',
  '3. NEGATED RESTRICTIONS ("Não tenho alergia a leite", "Non ho allergia al latte", "I don\'t have a milk allergy", "Sem restrições") MUST have polarity="negated_restriction". NEVER mark them as restrictions.',
  '4. NORMAL CONSUMPTION ("como amendoim normalmente", "mangio arachidi normalmente", "I eat peanuts normally", "adoro queijo") MUST have polarity="eats_normally". They are NOT restrictions (only used downstream to detect contradictions if the same message also bans that food).',
  '5. SHARED SCOPE ACROSS CONJUNCTIONS ("Tenho alergia a leite e amendoim", "Tenho alergia a amendoim, camarão, peixe, ...") MUST propagate classification="allergy" to ALL coordinated foods in that allergy clause!',
  '6. SEVERE REACTIONS ("fecha minha garganta", "falta de ar", "inchaço", "urticária", "choque", "hospital", "hives", "throat swells", "anaphylaxis") MUST ALWAYS have classification="allergy", NEVER "preference".',
  '7. STRICT DISTINCTION between milk protein vs lactose:',
  '   - Allergy to milk / leite / latte / dairy / casein / whey -> canonicalTarget="milk_protein", allergenCategory="milk_protein", classification="allergy".',
  '   - Intolerance specifically to lactose / lattosio -> canonicalTarget="lactose", allergenCategory="lactose", classification="intolerance".',
  '   - General dairy avoidance ("não como leite/laticínios") -> canonicalTarget="milk_protein", allergenCategory="milk_protein".',
  '8. UNKNOWN / TYPOS / DOUBT ("plango", "não sei se tenho alergia a nozes", "acho que sou alérgico a camarão") MUST set needsClarification=true and polarity="ambiguous" — NEVER guess a typo!',
  '9. If the user says they eat everything or have no restrictions, return declarations=[].',
].join('\n');

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function normalizeGroundingPhrase(text: string): string {
  return normalizeFoodTokenText(text)
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function containsWholePhrase(haystackNorm: string, needleNorm: string): boolean {
  if (!haystackNorm || !needleNorm) return false;
  const re = new RegExp(`(?:^|\\s)${escapeRegExp(needleNorm)}(?:\\s|$)`);
  return re.test(haystackNorm);
}

/**
 * Anti-hallucination grounding check:
 * Rejects any LLM-returned food declaration whose target AND aliases do not actually appear
 * in the user's raw input text (e.g. if Gemini invents "amendoim" when user only wrote "Não como coentro").
 */
export function isDeclarationGroundedInInput(
  rawInput: string,
  decl: SemanticFoodDeclaration,
): boolean {
  const inputNorm = normalizeGroundingPhrase(rawInput);
  if (!inputNorm) return false;

  const targetNorm = normalizeGroundingPhrase(decl.canonicalTarget);
  const spanNorm = normalizeGroundingPhrase(decl.rawSpan);

  // Check if canonicalTarget corresponds to a known food target
  const targetMatch = targetNorm ? matchKnownFoodTarget(targetNorm) : null;

  if (targetMatch) {
    const exactEntry = KNOWN_FOOD_TARGETS.find((e) => e.canonical === targetMatch.canonical);
    const candidateAliases = new Set<string>([
      normalizeGroundingPhrase(targetMatch.canonical),
      ...(exactEntry ? exactEntry.aliases.map((a) => normalizeGroundingPhrase(a)) : []),
    ]);

    // If Gemini normalized a specific food to an umbrella category (e.g. "nozes" -> "oleaginosas"),
    // allow aliases belonging to that exact allergenCategory to ground it.
    if (CATEGORY_UMBRELLA_CANONICALS.has(targetMatch.canonical)) {
      for (const entry of KNOWN_FOOD_TARGETS) {
        if (entry.allergenCategory === targetMatch.allergenCategory) {
          candidateAliases.add(normalizeGroundingPhrase(entry.canonical));
          for (const alias of entry.aliases) {
            candidateAliases.add(normalizeGroundingPhrase(alias));
          }
        }
      }
    }

    let targetFoundInInput = false;
    for (const alias of candidateAliases) {
      if (alias && containsWholePhrase(inputNorm, alias)) {
        targetFoundInInput = true;
        break;
      }
    }
    if (!targetFoundInInput) return false;

    // Also verify rawSpan is not fabricated from unrelated text
    if (spanNorm) {
      const spanTokens = spanNorm
        .split(/\s+/)
        .filter((t) => t.length >= 2 && !GROUNDING_STOPWORDS.has(t));
      if (spanTokens.length > 0 && !spanTokens.some((tok) => containsWholePhrase(inputNorm, tok))) {
        return false;
      }
    }
    return true;
  }

  // Unknown / typo target (e.g. "plango"): its content tokens MUST appear verbatim in rawInput
  const rawTokens = (targetNorm || spanNorm)
    .split(/\s+/)
    .filter((t) => t.length >= 3 && !GROUNDING_STOPWORDS.has(t));

  if (rawTokens.length === 0) {
    return Boolean(spanNorm && containsWholePhrase(inputNorm, spanNorm));
  }

  return rawTokens.some((tok) => containsWholePhrase(inputNorm, tok));
}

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
 * Applies clinical-safety post-processing over Gemini declarations:
 * 1) Anti-hallucination grounding filter: rejects any item not actually grounded in `rawInput`.
 * 2) Severe-reaction fail-closed upgrade: ensures severe-reaction clauses are never downgraded to 'preference'.
 * 3) Completeness cross-check against deterministic parser: recovers any food explicitly declared
 *    in `rawInput` that Gemini silently dropped (e.g. returning 19 of 20 declared allergies).
 */
export function guardGeminiFoodDeclarations(
  rawInput: string,
  rawDeclarations: readonly SemanticFoodDeclaration[],
  source: FoodRestrictionItem['source'] = 'calibration',
  nowIso: string = new Date().toISOString(),
): {
  items: FoodRestrictionItem[];
  groundedDeclarations: SemanticFoodDeclaration[];
  rejectedHallucinations: SemanticFoodDeclaration[];
  completenessRecoveredCount: number;
} {
  const groundedDeclarations: SemanticFoodDeclaration[] = [];
  const rejectedHallucinations: SemanticFoodDeclaration[] = [];

  for (const decl of rawDeclarations) {
    if (!isDeclarationGroundedInInput(rawInput, decl)) {
      rejectedHallucinations.push(decl);
      continue;
    }

    // Fail-closed severe reaction upgrade even on LLM output
    const spanNorm = normalizeGroundingPhrase(decl.rawSpan);
    const upgradedDecl: SemanticFoodDeclaration =
      decl.polarity === 'restrict' &&
      decl.classification === 'preference' &&
      SEVERE_REACTION_CUE_RE.test(spanNorm)
        ? { ...decl, classification: 'allergy' }
        : decl;

    groundedDeclarations.push(upgradedDecl);
  }

  const items = buildFoodRestrictionsFromSemanticDeclarations(groundedDeclarations, source, nowIso);

  // Track every canonical target Gemini explicitly accounted for (including negated & eats_normally!)
  const coveredTargets = new Set<string>();
  const coveredCategoriesFromUmbrella = new Set<FoodAllergenCategory>();

  for (const it of items) {
    coveredTargets.add(it.normalizedTarget);
    if (CATEGORY_UMBRELLA_CANONICALS.has(it.normalizedTarget) && it.allergenCategory) {
      coveredCategoriesFromUmbrella.add(it.allergenCategory);
    }
  }
  for (const decl of groundedDeclarations) {
    if (decl.polarity === 'negated_restriction' || decl.polarity === 'eats_normally') {
      const targetMatch =
        matchKnownFoodTarget(normalizeGroundingPhrase(decl.canonicalTarget)) ??
        matchKnownFoodTarget(normalizeGroundingPhrase(decl.rawSpan));
      if (targetMatch) {
        coveredTargets.add(targetMatch.canonical);
      } else if (decl.canonicalTarget) {
        coveredTargets.add(normalizeGroundingPhrase(decl.canonicalTarget));
      }
    }
  }

  // Completeness cross-check against deterministic parser so 19-of-20 silent drops are recovered!
  const deterministicItems = parseNaoComoRestrictions(rawInput, source, nowIso);
  let completenessRecoveredCount = 0;

  for (const det of deterministicItems) {
    if (det.status !== 'confirmed') continue;
    if (coveredTargets.has(det.normalizedTarget)) continue;

    // If Gemini already mapped a single tree_nut/shellfish to its umbrella (e.g. "nozes" -> "oleaginosas")
    // AND the deterministic parser only saw 1 item in that allergenCategory, don't duplicate it.
    if (det.allergenCategory && coveredCategoriesFromUmbrella.has(det.allergenCategory)) {
      const sameCategoryCountInDet = deterministicItems.filter(
        (d) => d.status === 'confirmed' && d.allergenCategory === det.allergenCategory,
      ).length;
      if (sameCategoryCountInDet <= 1) {
        continue;
      }
    }

    coveredTargets.add(det.normalizedTarget);
    items.push({
      ...det,
      id: `${det.id}-cov`,
    });
    completenessRecoveredCount += 1;
  }

  return {
    items,
    groundedDeclarations,
    rejectedHallucinations,
    completenessRecoveredCount,
  };
}

/**
 * Server-side semantic food declaration interpreter using Gemini structured JSON output,
 * protected by anti-hallucination grounding, completeness recovery (never silently dropping 19/20),
 * and safe deterministic fail-closed fallback.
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
    return {
      items: [],
      mode: 'deterministic_fallback',
      declarations: [],
      rejectedHallucinations: [],
      completenessRecoveredCount: 0,
    };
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
        const rawDeclarations = sanitizeGeminiDeclarations(parsed);
        const guarded = guardGeminiFoodDeclarations(trimmed, rawDeclarations, source, nowIso);
        return {
          items: guarded.items,
          mode: 'gemini_semantic',
          modelUsed: model,
          declarations: guarded.groundedDeclarations,
          rejectedHallucinations: guarded.rejectedHallucinations,
          completenessRecoveredCount: guarded.completenessRecoveredCount,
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
    rejectedHallucinations: [],
    completenessRecoveredCount: 0,
  };
}
