/**
 * Primitivas semânticas e de veracidade recuperadas do patrimônio do GUTO original:
 * - `GUTOO/guto-backend/src/v3/declaration-semantics.ts` (AssertionState PRESENT/ABSENT/UNKNOWN,
 *   distinção entre declaração direta, hipótese/terceiros, preferência com escopo de refeição,
 *   restrição de segurança e limitação física durável).
 * - `GUTOO/guto-backend/src/v3/flow.ts` (`hasUnexecutedMutationClaim`: portão fail-closed
 *   universal contra confirmação verbal de mutação não persistida em PT/IT/EN).
 *
 * Regra arquitetônica: este módulo não substitui o modelo Gemini como intérprete livre nem
 * escolhe diálogos; ele fornece validação determinística de polaridade, escopo e veracidade.
 */

export type AssertionState = 'PRESENT' | 'ABSENT' | 'UNKNOWN';
type Operator<T> = readonly [RegExp, T];

export function normalizeDeclaration(value: string): string {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
}

export function declarationClauses(message: string): string[] {
  return normalizeDeclaration(message)
    .split(
      /[.;!?\n]+|,\s+(?=(?:(?:eu|io|i)\s+)?(?:prefiro|preferisco|prefer|evito|evitar|avoid|nao\s+(?:como|consumo|gosto)|non\s+(?:mangio|consumo|mi\s+piace))\b)|,?\s+\b(?:mas|porem|ma|pero|but|however)\b\s+|,?\s+\b(?:e|and)\b\s+(?=(?:(?:eu|io|i)\s+)?(?:nao|non|como|consumo|mangio|bevo|bebo|sinto|tenho|ho|prefiro|preferisco|gosto|mi piace)\b)/u,
    )
    .map((value) => value.trim())
    .filter(Boolean);
}

/**
 * Modalidade e atribuição precedem polaridade: hipótese ("talvez", "não sei") ou
 * relato de terceiro ("meu irmão", "my friend") nunca vira fato operacional da pessoa.
 */
export function isDirectDeclaration(clause: string): boolean {
  const norm = normalizeDeclaration(clause);
  return !/\b(?:talvez|forse|maybe|se|if|nao sei|non so|i don't know|i do not know|nao posso afirmar|non posso affermare|ainda nao declarei|ainda nao informei|nao declarei ainda|non ho ancora dichiarato|haven't declared yet|have not declared yet|meu irmao|minha irma|meu amigo|minha amiga|mio fratello|mia sorella|my brother|my sister|my friend)\b/u.test(
    norm,
  );
}

/**
 * Polaridade negativa da CONDIÇÃO (não da capacidade): "não tenho dor",
 * "não sinto dor", "sem dor", "non ho dolore", "no pain" declaram AUSÊNCIA
 * da condição — nunca podem gravar limitação nem restrição. Conjunto fechado
 * e estável de formas de negação PT/IT/EN (não é lista de doenças nem de
 * sintomas): exige a negação de ter/sentir + menção à condição, ou a forma
 * direta "sem dor/senza dolore/no pain".
 */
export function isNegatedConditionDeclaration(text: string): boolean {
  const norm = normalizeDeclaration(text);
  if (/\b(?:sem|senza)\s+(?:dor|dolore|limitacao|pain)\b/u.test(norm)) return true;
  if (/\bno\s+pain\b/u.test(norm)) return true;
  const negatesHaving =
    /\b(?:nao\s+(?:tenho|sinto|estou\s+com)|non\s+(?:ho|sento|provo)|i\s+(?:don'?t|do\s+not)\s+(?:have|feel)|nunca\s+tive)\b/u.test(
      norm,
    );
  const mentionsCondition =
    /\b(?:dor|pain|dolore|limitacao|lesao|injur|sintoma|symptom|alergi|allerg|intoler|restricao|problem)\b/u.test(
      norm,
    );
  return negatesHaving && mentionsCondition;
}

function scopedOperator<T>(
  text: string,
  position: number,
  operators: readonly Operator<T>[],
): T | undefined {
  const matches = operators.flatMap(([pattern, value]) =>
    [...text.matchAll(new RegExp(pattern.source, 'gu'))].map((match) => ({
      start: match.index ?? 0,
      end: (match.index ?? 0) + match[0].length,
      value,
    })),
  );
  const independent = matches.filter(
    (match) =>
      !matches.some(
        (other) =>
          other !== match &&
          other.start <= match.start &&
          other.end >= match.end &&
          other.end - other.start > match.end - match.start,
      ),
  );
  return independent
    .filter((match) => match.start <= position)
    .sort((a, b) => b.start - a.start)[0]?.value;
}

const FOOD_OPERATORS: readonly Operator<boolean>[] = [
  [/\b(?:nao|non|do not|don't)\s+(?:evito|evitar|avoid|excluo)\b/u, false],
  [/\b(?:nem|ne|nor)\s+(?:alerg\w*|allerg\w*|intoler\w*)/u, false],
  [/\b(?:nao|non)\s+(?:tenho|ho|sou|sono|soffro di)\s+(?:nenhuma?\s+)?(?:alerg\w*|allerg\w*|intoler\w*)/u, false],
  [
    /\b(?:nao|non|do not|don't)\s+(?:como|consumo|posso comer|posso consumir|mangio|mangiare|posso mangiare|eat|consume|tollero)\b/u,
    true,
  ],
  [
    /\b(?:nao gosto de|non mi piace|non mi piacciono|odeio|detesto|evito|evitar|avoid|exclude|excluo|sem|senza|without|alerg\w*|allerg\w*|intoler\w*)\b/u,
    true,
  ],
  [/\b(?:como|consumo|mangio|bevo|bebo|eat|drink|tollero|gosto de|mi piace|mi piacciono)\b/u, false],
];

const PREFERENCE_OPERATORS: readonly Operator<'like' | 'dislike' | 'prefer'>[] = [
  [
    /\b(?:nao gosto de|nao curto|nao quero|non mi piace|non mi piacciono|non voglio|odeio|detesto|evito|dislike|hate)\b/u,
    'dislike',
  ],
  [/\b(?:gosto de|curto|amo|adoro|comecei a gostar de|mi piace|mi piacciono|like|love)\b/u, 'like'],
  [/\b(?:prefiro|preferisco|prefer)\b/u, 'prefer'],
];

const PHYSICAL_ABSENCE =
  /\b(?:nao|non|not|no|sem|senza|without|nenhuma?|nessun[oa]?|don['’]?t|doesn['’]?t|didn['’]?t)\b/u;

function negatesAssertion(prefix: string): boolean {
  const scope = prefix.replace(/\b(?:nao so|non solo|not only)\b/gu, '');
  const negative = PHYSICAL_ABSENCE.test(scope);
  const cessation = /\b(?:deixei de|parei de|smesso di|cessato di|stopped)\b/u.test(scope);
  return negative !== cessation;
}

export type FoodRestrictionGroup =
  | 'gluten_free'
  | 'lactose_free'
  | 'no_egg'
  | 'no_meat'
  | 'no_fish'
  | 'soy_free';

export type FoodMealSlot = 'breakfast' | 'lunch' | 'snack' | 'dinner';

const FOOD_MEAL_TERMS: readonly (readonly [FoodMealSlot, RegExp])[] = [
  ['breakfast', /\b(?:cafe da manha|breakfast|colazione)\b/u],
  ['lunch', /\b(?:almoco|lunch|pranzo)\b/u],
  ['snack', /\b(?:lanche|snack|spuntino)\b/u],
  ['dinner', /\b(?:jantar|dinner|cena)\b/u],
];

/** Um qualificador de refeição restringe preferência ou exclusão, nunca uma alergia. */
export function foodMealScopes(clause: string): FoodMealSlot[] {
  const normalized = normalizeDeclaration(clause);
  return FOOD_MEAL_TERMS.filter(([, pattern]) => pattern.test(normalized)).map(([slot]) => slot);
}

export const FOOD_GROUPS: readonly (readonly [FoodRestrictionGroup, RegExp])[] = [
  ['soy_free', /\b(?:soja|soia|soy|soybean)\b/u],
  ['gluten_free', /\b(?:gluten|glutine)\b/u],
  ['lactose_free', /\b(?:lactose|lattosio|leite|latte|milk|dairy)\b/u],
  ['no_egg', /\b(?:ovo|ovos|egg|eggs|uovo|uova)\b/u],
  ['no_meat', /\b(?:carne|meat)\b/u],
  ['no_fish', /\b(?:peixe|peixes|fish|pesce)\b/u],
];

export function foodTermExcluded(clause: string, term: RegExp): boolean | undefined {
  if (!isDirectDeclaration(clause)) return undefined;
  const match = term.exec(clause);
  if (!match) return undefined;
  return scopedOperator(clause, match.index, FOOD_OPERATORS);
}

export function preferenceStance(
  clause: string,
  entity: RegExp,
): 'like' | 'dislike' | 'prefer' | undefined {
  if (!isDirectDeclaration(clause)) return undefined;
  const match = entity.exec(clause);
  return match ? scopedOperator(clause, match.index, PREFERENCE_OPERATORS) : undefined;
}

export function labelAffirmed(clause: string, pattern: RegExp): boolean | undefined {
  const match = pattern.exec(clause);
  if (!match) return undefined;
  const before = clause.slice(0, match.index);
  if (/\b(?:talvez|forse|maybe|se|if)\b/u.test(before)) return undefined;
  return !negatesAssertion(before);
}

const EXPLICIT_NO_FOOD_RESTRICTIONS_RE =
  /\b(?:sem\s+(?:nenhuma?\s+)?(?:restrico\w*|alerg\w*)|nenhuma?\s+(?:restricao|alerg\w*)|nao\s+tenho\s+(?:nenhuma?\s+)?(?:restrico\w*|alerg\w*)|como\s+de\s+tudo|nessuna\s+(?:restrizion\w*|allerg\w*)|non\s+ho\s+(?:alcuna\s+)?(?:restrizion\w*|allerg\w*)|mangio\s+(?:di\s+)?tutto|no\s+(?:food\s+)?(?:restrictions|allerg\w*)|i\s+(?:have\s+no|don't\s+have\s+any)\s+(?:food\s+)?(?:restrictions|allerg\w*)|eat\s+everything)\b/u;

/**
 * Distingue PRESENT (restrição declarada), ABSENT (ausência explicitamente afirmada)
 * e UNKNOWN (ausência de informação, dúvida, hipótese ou fala de terceiro).
 */
export function interpretFoodDeclaration(declaration: string): {
  state: AssertionState;
  restrictions: Set<FoodRestrictionGroup>;
  explicitAbsenceDeclared: boolean;
} {
  const restrictions = new Set<FoodRestrictionGroup>();
  let recognized = false;
  let explicitAbsenceDeclared = false;
  for (const clause of declarationClauses(declaration)) {
    if (!isDirectDeclaration(clause)) continue;
    if (EXPLICIT_NO_FOOD_RESTRICTIONS_RE.test(clause)) {
      recognized = true;
      explicitAbsenceDeclared = true;
    }
    const vegan = labelAffirmed(clause, /\bvegan[oa]?\b/u);
    const vegetarian = labelAffirmed(clause, /\bvegetarian[oa]?\b/u);
    if (vegan !== undefined || vegetarian !== undefined) recognized = true;
    if (vegan) {
      restrictions.add('lactose_free');
      restrictions.add('no_egg');
      restrictions.add('no_meat');
      restrictions.add('no_fish');
    }
    if (vegetarian) {
      restrictions.add('no_meat');
      restrictions.add('no_fish');
    }
    for (const [key, pattern] of FOOD_GROUPS) {
      const excluded = foodTermExcluded(clause, pattern);
      if (excluded !== undefined) {
        recognized = true;
        if (excluded) restrictions.add(key);
        else if (!vegan && !vegetarian) restrictions.delete(key);
      }
    }
    if (labelAffirmed(clause, /\b(?:celiac[oa]?|celiachia|celiac disease)\b/u)) {
      restrictions.add('gluten_free');
    }
  }
  return {
    state: restrictions.size ? 'PRESENT' : recognized ? 'ABSENT' : 'UNKNOWN',
    restrictions,
    explicitAbsenceDeclared: explicitAbsenceDeclared && restrictions.size === 0,
  };
}

/**
 * Dor pontual atual é evidência de segurança da sessão; limitação física durável exige
 * declaração explícita de lesão/condição/limitação, sem transformar dor isolada em traço eterno.
 */
export function isDurablePhysicalConstraintDeclaration(declaration: string): boolean {
  return declarationClauses(declaration).some(
    (clause) =>
      isDirectDeclaration(clause) &&
      /\b(?:nao posso|nao consigo|nao devo|devo evitar|evito|evitar|non posso|non riesco|devo evitare|cannot|limita\w*|limitazion\w*|lesao|lesion\w*|patologia|condicao|condizione|surgery|cirurgia|operad\w*)\b/u.test(
        clause,
      ),
  );
}

/**
 * Sintoma físico pontual declarado em primeira pessoa (dor/incomodo atual).
 * Mera menção a parte do corpo ou preferência de treino não é sintoma:
 * sem este vocabulário, não há evidência de sessão para uma limitação física.
 */
export function hasPhysicalSymptomDeclaration(declaration: string): boolean {
  return declarationClauses(declaration).some(
    (clause) =>
      isDirectDeclaration(clause) &&
      /\b(?:dor|dores|doi|doendo|incomod\w*|desconfort\w*|fisgad\w*|pontad\w*|latej\w*|inflamad\w*|pain|pains|hurt|hurts|hurting|ache|aches|aching|discomfort|sore|soreness|twinge|stiffness|stiff|dolore|dolori|fa male|fanno male|fastidi\w*|fitt[ae]|indolenzit\w*|infiamm\w*|bruciore)\b/u.test(
        clause,
      ),
  );
}

/**
 * Portão fail-closed recuperado de `GUTOO/guto-backend/src/v3/flow.ts` (`hasUnexecutedMutationClaim`).
 * Detecta qualquer afirmação explícita de mutação oficial concluída (agenda, treino, carga,
 * dieta, hidratação, XP, restrições, prescrição) quando nenhuma mutação persistida a sustenta.
 */
export function hasUnexecutedMutationClaim(
  speech: string,
  memoryWriteConfirmed = false,
): boolean {
  const text = normalizeDeclaration(speech);
  if (!text) return false;
  const negated = text
    .replace(
      /\b(?:nao|nem|not|nor|non|ne|ainda\s+nao|haven't|have\s+not|didn't|did\s+not)\s+(?:ja\s+|ho\s+|have\s+)?(?:anotei|agendei|marquei|remarquei|mudei|alterei|corrigi|cancelei|retirei|removi|confirmei|atualizei|adicionei|inclui|ajustei|salvei|registrei|programei|criei|preparei|montei|coloquei|apliquei|subi|aumentei|reduzi|troquei|movi|encurtei|diminui|scheduled|changed|cancelled|canceled|saved|updated|added|put|applied|logged|recorded|booked|moved|increased|reduced|removed)\b/gu,
      '',
    )
    .replace(
      /\b(?:nao|nem|not|nor|non|ne|ainda\s+nao)\s+(?:(?:foi|esta|was|has\s+been|e\s+stat[oa])\s+)?(?:adicionad[oa]|incluid[oa]|ajustad[oa]|enviad[oa]|criad[oa]|disponibilizad[oa]|salvad[oa]|salv[oa]|alterad[oa]|atualizad[oa]|aplicad[oa]|registrad[oa]|agendad[oa]|marcad[oa]|added|saved|updated|applied|changed|scheduled|logged)\b/gu,
      '',
    );

  return (
    /\b(?:agendei|marquei|remarquei|mudei|alterei|corrigi|cancelei|retirei|removi|confirmei|atualizei|atualizad[oa]|adicionei|adicionad[oa]|inclui|incluid[oa]|ajustei|ajustad[oa]|salvei|registrei|programei|coloquei|apliquei|subi|aumentei|reduzi|troquei|movi|movid[oa]|encurtei|encurtad[oa]|diminui|diminuid[oa]|ho\s+(?:fissato|spostato|cancellato|aggiornato|salvato|aggiunto|messo|inserito|registrato|modificato|applicato|aumentato|ridotto|rimosso|scambiato|cambiato|sostituito)|i(?:'ve|\s+have)?\s+(?:scheduled|changed|cancelled|canceled|updated|saved|booked|added|put|placed|logged|recorded|applied|adjusted|moved|swapped|increased|reduced|removed)|ficou\s+(?:agendado|marcado|alterado|cancelado|salvo|registrado|atualizado))\b/u.test(
      negated,
    ) ||
    /(?:^|[.!?]\s+)(?:updated|changed|saved|booked|scheduled|logged|applied|recorded)\s+(?:your|the|a|this)\s+(?:proposal|card|workout|training|plan|diet|load|weight|hydration|water|xp|calendar|schedule|commitment|restriction)\b/u.test(
      negated,
    ) ||
    /\b(?:your|the|this)\s+(?:proposal|card|workout|training|plan|diet|load|weight|hydration|water|xp|calendar|schedule|commitment|restriction)\s+(?:was|has\s+been|is\s+now)\s+(?:updated|changed|saved|booked|scheduled|logged|applied|recorded|added|cancelled|canceled)\b/u.test(
      negated,
    ) ||
    /\b(?:it'?s\s+(?:now\s+)?on\s+your\s+calendar|ja\s+esta\s+na\s+(?:sua\s+)?agenda|e\s+gia\s+in\s+calendario)\b/u.test(
      negated,
    ) ||
    (!memoryWriteConfirmed && /\b(?:anotei|anotad[oa])\b/u.test(negated))
  );
}
