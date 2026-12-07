import { GoogleGenAI, Type } from '@google/genai';
import { getGeminiServerClient } from './gemini-server';
import {
  ALLERGY_CUE_RE,
  buildFoodRestrictionsFromSemanticDeclarations,
  hasSevereReactionCue,
  isNonFoodPersonalPendingItem,
  KNOWN_FOOD_TARGETS,
  matchKnownFoodTarget,
  normalizeFoodTokenText,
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
  'informational_question',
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
  'eu',
  'i',
  'io',
  'me',
  'mi',
  'meu',
  'minha',
  'meus',
  'minhas',
  'my',
  'com',
  'with',
  'con',
  'para',
  'pra',
  'por',
  'for',
  'per',
  'the',
  'in',
  'on',
  'di',
  'del',
  'della',
  'degli',
  'delle',
  'gli',
  'lo',
  'un',
  'una',
  'um',
  'uma',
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
  timingsMs?: {
    totalMs: number;
    attempts: Array<{ model: string; ms: number; ok: boolean; error?: string }>;
  };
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
            enum: ['restrict', 'negated_restriction', 'eats_normally', 'ambiguous', 'informational_question'],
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
  '10. INFORMATIONAL QUESTIONS & MEAL NAMES: Ordinary questions ("Posso tomar café?", "O que comer no café da manhã?", "Posso trocar arroz por batata?") are NOT food restrictions — set polarity="informational_question" or omit them. NEVER confuse meal names like "café da manhã" (breakfast) with a caffeine/coffee restriction.',
  '11. NON-FOOD / PERSONAL TOPICS: Ignore personal, work, family, emotional, or schedule statements mixed into the same message. NEVER extract non-food sentences or personal disclosures as food restrictions or pending clarifications.',
  '12. TRACE QUALIFIERS: Phrases like "inclusive a traços", "mesmo traços", "including traces", "anche tracce", or "contaminação cruzada" qualify the linked food allergen — NEVER emit them as a separate food item. Only emit them as ambiguous if NO food is mentioned anywhere in the message.',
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

    // Strict evidence grounding: EVERY non-stopword content token in rawSpan must appear in rawInput
    // so partially fabricated evidence (e.g. "amendoim torrado com veneno" when input is only "amendoim") is rejected!
    if (spanNorm) {
      const spanTokens = spanNorm
        .split(/\s+/)
        .filter((t) => t.length >= 2 && !GROUNDING_STOPWORDS.has(t));
      if (spanTokens.length > 0 && !spanTokens.every((tok) => containsWholePhrase(inputNorm, tok))) {
        return false;
      }
    }
    return true;
  }

  // Unknown / typo target (e.g. "plango"): EVERY content token of BOTH canonicalTarget and rawSpan
  // MUST appear verbatim in rawInput — never accepting partially fabricated multi-word evidence!
  const targetTokens = targetNorm
    .split(/\s+/)
    .filter((t) => t.length >= 2 && !GROUNDING_STOPWORDS.has(t));
  const spanTokens = spanNorm
    .split(/\s+/)
    .filter((t) => t.length >= 2 && !GROUNDING_STOPWORDS.has(t));

  if (targetTokens.length === 0 && spanTokens.length === 0) {
    return Boolean(spanNorm && containsWholePhrase(inputNorm, spanNorm));
  }

  if (targetTokens.length > 0 && !targetTokens.every((tok) => containsWholePhrase(inputNorm, tok))) {
    return false;
  }
  if (spanTokens.length > 0 && !spanTokens.every((tok) => containsWholePhrase(inputNorm, tok))) {
    return false;
  }

  return true;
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
  divergenceDetectedCount: number;
} {
  const groundedDeclarations: SemanticFoodDeclaration[] = [];
  const rejectedHallucinations: SemanticFoodDeclaration[] = [];

  for (const decl of rawDeclarations) {
    if (!isDeclarationGroundedInInput(rawInput, decl)) {
      rejectedHallucinations.push(decl);
      continue;
    }

    // Fail-closed severe reaction upgrade even on LLM output, preserving clinical uncertainty
    // when the user reported a severe symptom without stating a confirmed clinical diagnosis.
    const spanNorm = normalizeGroundingPhrase(decl.rawSpan);
    const hasSevereCue = hasSevereReactionCue(decl.rawSpan);
    const hasLiteralAllergy = ALLERGY_CUE_RE.test(spanNorm);

    let upgradedDecl: SemanticFoodDeclaration = decl;
    if (decl.polarity === 'restrict' && hasSevereCue) {
      upgradedDecl = {
        ...decl,
        classification: decl.classification === 'preference' || decl.classification === 'unknown' ? 'allergy' : decl.classification,
        protectiveSafetyHold: true,
        clinicalUncertainty: hasLiteralAllergy
          ? 'self_reported_allergy'
          : 'reported_severe_reaction_unconfirmed',
        reportedSymptomNote: hasLiteralAllergy ? decl.reportedSymptomNote : decl.rawSpan,
      };
    }

    groundedDeclarations.push(upgradedDecl);
  }

  const items = buildFoodRestrictionsFromSemanticDeclarations(groundedDeclarations, source, nowIso);

  // Separate targets that Gemini actively restricted/flagged from targets Gemini dismissed
  // as eats_normally / negated_restriction. NEVER allow a dismissed LLM interpretation to silently
  // suppress an explicit restriction detected deterministically in rawInput!
  const restrictedTargets = new Map<string, FoodRestrictionItem>();
  const coveredCategoriesFromUmbrella = new Set<FoodAllergenCategory>();
  const dismissedByLlm = new Map<string, SemanticFoodDeclaration>();
  const dismissedByLlmByCategory = new Map<FoodAllergenCategory, SemanticFoodDeclaration>();

  for (const it of items) {
    restrictedTargets.set(it.normalizedTarget, it);
    if (CATEGORY_UMBRELLA_CANONICALS.has(it.normalizedTarget) && it.allergenCategory) {
      coveredCategoriesFromUmbrella.add(it.allergenCategory);
    }
  }
  const informationalQuestionTargets = new Set<string>();
  for (const decl of groundedDeclarations) {
    if (decl.polarity === 'informational_question') {
      const targetMatch =
        matchKnownFoodTarget(normalizeGroundingPhrase(decl.canonicalTarget)) ??
        matchKnownFoodTarget(normalizeGroundingPhrase(decl.rawSpan));
      const key = targetMatch?.canonical ?? normalizeGroundingPhrase(decl.canonicalTarget);
      if (key) informationalQuestionTargets.add(key);
      continue;
    }
    if (decl.polarity === 'negated_restriction' || decl.polarity === 'eats_normally') {
      const targetMatch =
        matchKnownFoodTarget(normalizeGroundingPhrase(decl.canonicalTarget)) ??
        matchKnownFoodTarget(normalizeGroundingPhrase(decl.rawSpan));
      const key = targetMatch?.canonical ?? normalizeGroundingPhrase(decl.canonicalTarget);
      if (key) {
        dismissedByLlm.set(key, decl);
      }
      const cat = targetMatch?.allergenCategory ?? decl.allergenCategory;
      if (cat && cat !== 'unknown' && cat !== 'specific_food') {
        dismissedByLlmByCategory.set(cat, decl);
      }
    }
  }

  // Completeness & divergence cross-check against deterministic parser across BOTH confirmed AND
  // unknown/pending_clarification items (PT-BR, IT-IT, EN-US).
  const deterministicItems = parseNaoComoRestrictions(rawInput, source, nowIso);
  let completenessRecoveredCount = 0;
  let divergenceDetectedCount = 0;

  for (const det of deterministicItems) {
    if (det.status === 'retracted') continue;
    if (isNonFoodPersonalPendingItem(det)) continue;
    // If Gemini comprehended the whole message and classified this mention as an ordinary informational question,
    // do NOT override it into a restriction unless deterministic parser saw an explicit allergy/severe-reaction!
    if (
      informationalQuestionTargets.has(det.normalizedTarget) &&
      det.classification !== 'allergy' &&
      !det.protectiveSafetyHold
    ) {
      continue;
    }

    const existingItem = restrictedTargets.get(det.normalizedTarget);
    if (existingItem) {
      // Check material classification downgrade divergence:
      // e.g. deterministic sees allergy/severe-reaction while Gemini downgraded to preference
      if (
        det.classification === 'allergy' &&
        existingItem.classification !== 'allergy'
      ) {
        existingItem.classification = 'allergy';
        existingItem.protectiveSafetyHold = true;
        existingItem.clinicalUncertainty =
          det.clinicalUncertainty ?? existingItem.clinicalUncertainty ?? 'self_reported_allergy';
        existingItem.reportedSymptomNote = det.reportedSymptomNote ?? existingItem.reportedSymptomNote;
        existingItem.divergenceNote =
          'Divergência de severidade entre interpretação semântica e relato explícito — mantido sob proteção preventiva.';
        divergenceDetectedCount += 1;
      }
      continue;
    }

    // Check material polarity divergence:
    // Gemini interpreted this food (or its allergen category) as eats_normally or negated_restriction,
    // YET rawInput contains an explicit restriction/allergy clause for it! Fail closed: preserve as
    // pending_clarification with protectiveSafetyHold so the allergen is NEVER silently dropped!
    const llmDismissal =
      dismissedByLlm.get(det.normalizedTarget) ??
      (det.allergenCategory &&
      det.allergenCategory !== 'unknown' &&
      det.allergenCategory !== 'specific_food'
        ? dismissedByLlmByCategory.get(det.allergenCategory)
        : undefined);
    if (llmDismissal) {
      const divergenceItem: FoodRestrictionItem = {
        ...det,
        id: `${det.id}-div`,
        status: 'pending_clarification',
        protectiveSafetyHold: true,
        divergenceNote: `Divergência detectada: modelo interpretou "${llmDismissal.rawSpan}" como ${llmDismissal.polarity}, mas o texto original contém restrição explícita ("${det.rawText}"). Mantido bloqueado preventivamente até confirmação.`,
        contradictionNote: `Conflito de interpretação sobre "${det.rawText}" — mantido sob proteção preventiva até confirmação explícita.`,
      };
      restrictedTargets.set(det.normalizedTarget, divergenceItem);
      items.push(divergenceItem);
      divergenceDetectedCount += 1;
      completenessRecoveredCount += 1;
      continue;
    }

    // If Gemini already mapped a single confirmed tree_nut/shellfish to its umbrella (e.g. "nozes" -> "oleaginosas")
    // AND the deterministic parser only saw 1 confirmed item in that allergenCategory, don't duplicate it.
    if (
      det.status === 'confirmed' &&
      det.allergenCategory &&
      coveredCategoriesFromUmbrella.has(det.allergenCategory)
    ) {
      const sameCategoryCountInDet = deterministicItems.filter(
        (d) => d.status === 'confirmed' && d.allergenCategory === det.allergenCategory,
      ).length;
      if (sameCategoryCountInDet <= 1) {
        continue;
      }
    }

    // Recover BOTH confirmed (19/20 silent drop) AND pending_clarification (unknown food like "plango")
    restrictedTargets.set(det.normalizedTarget, det);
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
    divergenceDetectedCount,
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
  const startedAt = Date.now();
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
      timingsMs: { totalMs: Date.now() - startedAt, attempts: [] },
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

  const attempts: Array<{ model: string; ms: number; ok: boolean; error?: string }> = [];
  const SEMANTIC_FOOD_TIMEOUT_MS = 10_000;

  if (ai) {
    for (const model of SEMANTIC_FOOD_MODELS) {
      const t0 = Date.now();
      try {
        const response = await new Promise<Awaited<ReturnType<typeof ai.models.generateContent>>>(
          (resolve, reject) => {
            const timer = setTimeout(() => {
              reject(new Error(`FOOD_SEMANTIC_TIMEOUT (${SEMANTIC_FOOD_TIMEOUT_MS}ms) on ${model}`));
            }, SEMANTIC_FOOD_TIMEOUT_MS);
            ai.models
              .generateContent({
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
              })
              .then(
                (res) => {
                  clearTimeout(timer);
                  resolve(res);
                },
                (err) => {
                  clearTimeout(timer);
                  reject(err);
                },
              );
          },
        );

        const text = response.text?.trim();
        if (!text) {
          attempts.push({ model, ms: Date.now() - t0, ok: false, error: 'empty_response' });
          continue;
        }
        const parsed = JSON.parse(text) as unknown;
        const rawDeclarations = sanitizeGeminiDeclarations(parsed);
        const guarded = guardGeminiFoodDeclarations(trimmed, rawDeclarations, source, nowIso);
        attempts.push({ model, ms: Date.now() - t0, ok: true });
        return {
          items: guarded.items,
          mode: 'gemini_semantic',
          modelUsed: model,
          declarations: guarded.groundedDeclarations,
          rejectedHallucinations: guarded.rejectedHallucinations,
          completenessRecoveredCount: guarded.completenessRecoveredCount,
          timingsMs: { totalMs: Date.now() - startedAt, attempts },
        };
      } catch (err) {
        attempts.push({
          model,
          ms: Date.now() - t0,
          ok: false,
          error: err instanceof Error ? err.message.slice(0, 140) : String(err),
        });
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
    timingsMs: { totalMs: Date.now() - startedAt, attempts },
  };
}
