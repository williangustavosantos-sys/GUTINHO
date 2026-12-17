import { resolveTurnSourceSpan, sourceSpanSchema, type TurnSourceSpan } from './guto-turn-intents';
import { OFFICIAL_READBACK_TOOLS } from './guto-action-readback';
import { getCommitmentCardCopy } from './guto-i18n';
import { Type, type FunctionDeclaration } from '@google/genai';
import {
  adaptWorkoutForMinutes,
  appendCoachAdaptationAlert,
  appendDecisionAudit,
  authorizeMissionCompletion,
  authorizePrescriptionChange,
  calculateEvolutionStage,
  calculateFreeWindows,
  calculateNutritionSummary,
  calculateStreakDays,
  calculateWorkoutSummary,
  projectOfficialWorkoutStatus,
  collectActivePhysicalLimitations,
  cancelOrRescheduleCommitmentWithCascade,
  completeOfficialDailyMission,
  createOpportunisticWorkoutSession,
  detectScheduleConflicts,
  evaluateDietPlanSafetyStatus,
  evaluatePhysicalReadinessStatus,
  finalizeWorkoutSession,
  formatMinutesToTime,
  generateDeterministicId,
  getActiveMemories,
  getMemoriesNeedingFollowUp,
  invalidateContradictedSafetyProposals,
  isProfessionalProtectedDietPlan,
  isProfessionalProtectedWeeklyPlan,
  parseTimeToMinutes,
  rejectProposal,
  resolveOfficialDailyMission,
  resolveSafetyReadiness,
  swapWorkoutExercise,
  updateCalibrationProfileAndReevaluate,
} from './guto-engine';
import {
  extractLimitationFlags,
  findCompatibleExerciseAlternatives,
  normalizeText,
  scanSessionBiomechanicalRisks,
} from './guto-training-kb';
import {
  calculateFoodSubstitution,
  computeMacrosForGrams,
  lookupFoodInTable,
  validateNutritionalPortionBounds,
} from './guto-nutrition-kb';
import {
  ALLERGY_CUE_RE,
  collectAllConfirmedFoodExclusions,
  getActiveOperationalFacts,
  getFactImpactDomains,
  hasMaterialPendingFoodSafetyBlock,
  hasSevereReactionCue,
  isProtectedHealthRestriction,
  matchKnownFoodTarget,
  mergeStructuredFoodRestrictions,
  NEGATED_RESTRICTION_RE,
  OPERATIONAL_FACT_TYPES,
  parseNaoComoRestrictions,
  resolveFoodRestrictionClarificationDetailed,
  upsertOperationalFact,
} from './guto-memory';
import { interpretFoodDeclarationsSemantically } from './guto-food-safety';
import { hasPhysicalSymptomDeclaration, interpretFoodDeclaration, isDirectDeclaration, isDurablePhysicalConstraintDeclaration, isNegatedConditionDeclaration, messageNegatesCondition, sentenceContainingSpan } from './guto-declaration-semantics';
import {
  buildPersonalizedDietPlan,
  deriveEquipmentAvailability,
  enforceEquipmentAvailability,
  equipmentAllowedForAvailability,
  findEquipmentConflicts,
  getDayOfWeekIndex,
  getLocalizedWeekdayNameByIndex,
} from './guto-plans';
import { queryCognitiveMap } from './guto-cognitive-map';
import {
  instantiateImportedRoutine,
  listImportedRoutines,
  searchImportedExercises,
} from './guto-agpl-modules';
import { shiftIsoDate } from './guto-seed';
import type { LocalWeatherSnapshot } from './guto-weather';
import type {
  AppTab,
  CommitmentCategory,
  CommitmentPriority,
  DayOfWeekIndex,
  EquipmentType,
  FoodRestrictionItem,
  GutoState,
  MealCategory,
  MealEntry,
  MemoryCategory,
  MemoryEntry,
  OperationalFactType,
  PendingProposal,
  ToolExecutionResult,
} from './guto-types';

import {
  filterExercisesBySafety,
  getCatalogById,
  getExerciseLocations,
  getExerciseName,
  getExerciseRiskTags,
  suggestExerciseSubstitutes,
  ValidatedExerciseCatalog,
  type CatalogLocation,
} from './guto-exercise-catalog';
import {
  evaluateDoubleProgression,
  type DifficultyCause,
  type DoubleProgressionResult,
  type DifficultyLabel,
  type ExerciseExecutionFeedback,
  type TechniqueType,
} from './guto-progression';
import {
  calculateNutritionTargetV2,
  generateFullDayPlanWithHighs,
  rebalanceRemainingDayWithHighs,
  UNIFIED_FOOD_CATALOG,
  validateDietPlanAgainstRestrictions,
} from './guto-highs-nutrition';

export type CapabilityPermission = 'read' | 'safe_autonomous' | 'requires_consent';
export type CapabilityDomain = 'core' | 'training' | 'nutrition' | 'meta' | 'proactive';

export interface CapabilityRuntimeContext {
  liveWeather?: LocalWeatherSnapshot | null;
  userMessage?: string;
  mode?: 'chat' | 'proactive';
  confirmationSource?: 'ui_confirmation' | 'model_turn';
  uiConfirmedRetraction?: boolean;
  requireFactEvidence?: boolean;
  factEvidence?: TurnSourceSpan;
  sourceTurnId?: string;
}

export interface GutoCapability {
  name: string;
  domain: CapabilityDomain;
  permission: CapabilityPermission;
  humanLabel: string;
  declaration: FunctionDeclaration;
  execute: (
    state: GutoState,
    args: Record<string, unknown>,
    runtime?: CapabilityRuntimeContext,
  ) => { nextState: GutoState; result: ToolExecutionResult };
  executeAsync?: (
    state: GutoState,
    args: Record<string, unknown>,
    runtime?: CapabilityRuntimeContext,
  ) => Promise<{ nextState: GutoState; result: ToolExecutionResult }>;
}

function asString(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const t = value.trim();
  return t.length > 0 ? t : null;
}

function asNumber(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim() !== '') {
    const n = Number(value);
    if (Number.isFinite(n)) return n;
  }
  return null;
}

const VALID_EQUIPMENTS: EquipmentType[] = [
  'barra',
  'halteres',
  'maquina',
  'cabo',
  'peso_corporal',
  'banco',
];

const VALID_MEAL_CATEGORIES: MealCategory[] = [
  'cafe',
  'almoco',
  'lanche',
  'jantar',
  'pos_treino',
];

const VALID_MEMORY_CATEGORIES: MemoryCategory[] = [
  'preferencia',
  'restricao',
  'objetivo',
  'rotina',
  'decisao',
  'acontecimento',
  'limitacao',
  'ambiente',
  'hipotese',
];

function normalizeTimeWindowToHHMM(raw: string | null): string | undefined {
  if (!raw) return undefined;
  const trimmed = raw.trim();
  const hhmm = trimmed.match(/\b([01]?\d|2[0-3]):([0-5]\d)\b/);
  if (hhmm) {
    return `${hhmm[1].padStart(2, '0')}:${hhmm[2]}`;
  }
  const hOnly = trimmed.match(/\b([01]?\d|2[0-3])\s*h(?:(\d{2}))?\b/i);
  if (hOnly) {
    return `${hOnly[1].padStart(2, '0')}:${(hOnly[2] ?? '00').padStart(2, '0')}`;
  }
  return undefined;
}

const ONE_OFF_EVENT_TIME_MARKER_RE =
  /\b(ess[ae]\s+(segunda|terca|terça|quarta|quinta|sexta|sabado|sábado|domingo|semana)|est[ae]\s+(segunda|terca|terça|quarta|quinta|sexta|sabado|sábado|domingo|semana)|ness[ae]\s+(segunda|terca|terça|quarta|quinta|sexta|sabado|sábado|domingo)|amanha|amanhã|hoje|this\s+(monday|tuesday|wednesday|thursday|friday|saturday|sunday|week)|tomorrow|today|quest[ao]\s+(lunedi|lunedì|martedi|martedì|mercoledi|mercoledì|giovedi|giovedì|venerdi|venerdì|sabato|domenica|settimana)|domani|oggi|\d{4}-\d{2}-\d{2}|\d{1,2}\/\d{1,2})\b/i;

const EXPLICIT_RECURRENCE_MARKER_RE =
  /\b(tod[ao]s?\s+(as\s+|os\s+)?(segundas|tercas|terças|quartas|quintas|sextas|sabados|sábados|domingos|semanas|dias)|sempre|semanalmente|toda\s+(segunda|terca|terça|quarta|quinta|sexta|sabado|sábado|domingo)|every\s+(monday|tuesday|wednesday|thursday|friday|saturday|sunday|week|day)|weekly|always|ogni\s+(lunedi|lunedì|martedi|martedì|mercoledi|mercoledì|giovedi|giovedì|venerdi|venerdì|sabato|domenica|settimana)|tutti\s+i\s+(lunedi|lunedì|martedi|martedì|mercoledi|mercoledì|giovedi|giovedì|venerdi|venerdì|sabati|giorni)|sempre)\b/i;

function executeRecordOperationalFactSync(
  state: GutoState,
  args: Record<string, unknown>,
  runtime?: CapabilityRuntimeContext,
  interpretedFoodRestrictions?: FoodRestrictionItem[],
): { nextState: GutoState; result: ToolExecutionResult } {
  const rawType = (asString(args.factType) ?? '').toUpperCase() as OperationalFactType;
  const summary = asString(args.summary);
  if (!OPERATIONAL_FACT_TYPES.includes(rawType) || !summary) {
    return {
      nextState: state,
      result: {
        ok: false,
        summary: 'Fato operacional inválido',
        error: `Informe factType válido (${OPERATIONAL_FACT_TYPES.join(', ')}) e summary.`,
      },
    };
  }
  const canonicalKey = asString(args.canonicalKey) ?? normalizeText(summary).slice(0, 40);
  let scope: 'session' | 'profile' = asString(args.scope) === 'session' ? 'session' : 'profile';
  const supersedesQuery = asString(args.supersedesQuery) ?? undefined;
  const resolveOnly = Boolean(args.resolveOnly);
  const nowIso = new Date().toISOString();
  const newId = generateDeterministicId('fact');

  // Distinção UNKNOWN vs restrição (recuperada de declaration-semantics.ts do GUTO original):
  // hipótese ("talvez", "não sei") ou fala de terceiro ("meu irmão") não vira restrição da pessoa.
  if (
    (rawType === 'FOOD_CONSTRAINT' || rawType === 'FOOD_EXCLUSION') &&
    !resolveOnly &&
    !runtime?.factEvidence &&
    runtime?.userMessage &&
    !isDirectDeclaration(runtime.userMessage)
  ) {
    return {
      nextState: state,
      result: {
        ok: true,
        humanLabel: 'Declaração incerta ou de terceiro (UNKNOWN)',
        summary:
          'A fala atual é hipotética, incerta ou refere-se a outra pessoa — nenhuma restrição foi gravada no perfil oficial até declaração direta.',
        data: {
          outcomeKind: 'read_only',
          appliedToState: false,
          ignoredAsNonRestriction: true,
          assertionState: 'UNKNOWN',
          factType: rawType,
        },
      },
    };
  }
  // Declaração de AUSÊNCIA (self_denied): a pessoa afirma não ter a condição.
  // Nunca grava fato novo; encerra o fato ativo — o alvo indicado ou, sem
  // alvo, todos os fatos ativos do mesmo tipo de saúde. É o caminho de
  // correção quando um registro nasceu errado e a pessoa nega o domínio:
  // antes, corrigir exigia o ID do fato, que a conversa não conhece.
  if (
    args.assertion === 'self_denied' &&
    (rawType === 'PHYSICAL_CONSTRAINT' || rawType === 'FOOD_CONSTRAINT' || rawType === 'FOOD_EXCLUSION')
  ) {
    const targetId = asString(args.supersedesFactId) ?? undefined;
    const activeOfType = getActiveOperationalFacts(state.operationalFacts, state.activeDate, {
      factType: rawType,
    });
    const targets = targetId ? activeOfType.filter((f) => f.id === targetId) : activeOfType;
    if (targetId && targets.length === 0) {
      return {
        nextState: state,
        result: {
          ok: false,
          summary: 'Alvo da negação não está ativo',
          error: 'O fato indicado não está ativo neste domínio; nada foi encerrado.',
        },
      };
    }
    let facts = state.operationalFacts;
    let closed = 0;
    for (const target of targets) {
      const step = upsertOperationalFact({
        existingFacts: facts,
        factType: rawType,
        canonicalKey: target.canonicalKey,
        summary,
        scope: target.scope,
        activeDate: state.activeDate,
        supersedesFactId: target.id,
        resolveOnly: true,
        source: 'user_declared',
        newId: generateDeterministicId('fact'),
        nowIso,
      });
      facts = step.facts;
      closed += step.supersededCount;
    }
    let deniedState: GutoState = { ...state, operationalFacts: facts };
    if (rawType === 'PHYSICAL_CONSTRAINT' && closed > 0) {
      deniedState = {
        ...deniedState,
        physicalSafetyVersion: (deniedState.physicalSafetyVersion ?? 0) + 1,
      };
    }
    const deniedAudit = `Declaração de ausência registrada (${rawType}): ${closed} fato(s) ativo(s) encerrado(s) — a pessoa nega a condição.`;
    deniedState = appendDecisionAudit(deniedState, {
      toolName: 'record_operational_fact',
      humanLabel: 'Ausência declarada — fato encerrado',
      summary: deniedAudit,
      ok: true,
      timestamp: nowIso,
    });
    return {
      nextState: deniedState,
      result: {
        ok: true,
        humanLabel: 'Ausência declarada — fato encerrado',
        summary: deniedAudit,
        data: {
          appliedToState: closed > 0,
          factType: rawType,
          supersededCount: closed,
          closedFactIds: targets.map((f) => f.id),
        },
      },
    };
  }
  // Polaridade negativa da condição: "não tenho dor/alergia" declara AUSÊNCIA.
  // Nunca grava fato de saúde — nem pelo caminho com evidência (a citação é a
  // própria negação) nem pelo legado. Fail-closed e sem lista de doenças.
  // Com evidência, a fonte é a oração completa citada; sem evidência, a
  // mensagem inteira é avaliada por sentenças (uma afirmação no meio da
  // mensagem impede o bloqueio dos fatos afirmados).
  const negationSource = runtime?.userMessage ?? summary;
  const conditionNegated = runtime?.factEvidence
    ? isNegatedConditionDeclaration(negationSource)
    : messageNegatesCondition(negationSource) || isNegatedConditionDeclaration(negationSource);
  if (
    (rawType === 'FOOD_CONSTRAINT' || rawType === 'FOOD_EXCLUSION' || rawType === 'PHYSICAL_CONSTRAINT') &&
    !resolveOnly &&
    conditionNegated
  ) {
    return {
      nextState: state,
      result: {
        ok: true,
        humanLabel: 'Condição negada — nada gravado',
        summary:
          'A fala nega a condição; nenhuma restrição ou limitação foi gravada no perfil oficial.',
        data: {
          outcomeKind: 'read_only',
          appliedToState: false,
          ignoredAsNonRestriction: true,
          assertionState: 'ABSENT',
          factType: rawType,
        },
      },
    };
  }
  // Se a interpretação semântica concluiu que a fala não contém nenhuma restrição alimentar
  // (ex.: pergunta comum sobre alimentação), não gravar fato nem inventar restrição.
  if (
    (rawType === 'FOOD_CONSTRAINT' || rawType === 'FOOD_EXCLUSION') &&
    !resolveOnly &&
    interpretedFoodRestrictions !== undefined &&
    interpretedFoodRestrictions.length === 0
  ) {
    return {
      nextState: state,
      result: {
        ok: true,
        humanLabel: 'Nenhuma restrição declarada',
        summary:
          'A mensagem foi identificada como pergunta ou comentário sem restrição alimentar declarada; nenhuma restrição foi adicionada ao perfil.',
        data: {
          ignoredAsNonRestriction: true,
          factType: rawType,
          structuredFoodRestrictions: (state.foodRestrictions ?? []).filter(
            (r) => r.status !== 'retracted',
          ),
        },
      },
    };
  }

  // Physical reports from conversation: durable declarations may become
  // profile conditions; transient symptom reports stay session-scoped;
  // preference-only reports are not physical conditions in any scope and
  // are refused here (preference belongs to BEHAVIORAL_PREFERENCE).
  if (rawType === 'PHYSICAL_CONSTRAINT' && !resolveOnly && runtime?.userMessage?.trim()) {
    const declaration = runtime.userMessage;
    // Com evidência (citação validada + assertion do modelo), a semântica é do
    // modelo: condição declarada é duradoura salvo scope='session' explícito.
    // A heurística de lista fechada só governa o caminho legado sem evidência.
    if (!runtime?.factEvidence && !isDurablePhysicalConstraintDeclaration(declaration)) {
      if (extractLimitationFlags([declaration]).length === 0 || !hasPhysicalSymptomDeclaration(declaration)) {
        return {
          nextState: state,
          result: {
            ok: false,
            summary: 'O relato não confirma uma condição física aplicável.',
            error: 'Diferencie a preferência do aluno de uma limitação ou sintoma que afete o treino.',
          },
        };
      }
      scope = 'session';
    }
  }

  const upserted = upsertOperationalFact({
    existingFacts: state.operationalFacts,
    ...(runtime?.factEvidence ? { value: {
      sourceSpan: { ...(runtime.sourceTurnId ? { turnId: runtime.sourceTurnId } : {}),
        start: runtime.factEvidence.start, end: runtime.factEvidence.end, quote: runtime.factEvidence.quote },
    } } : {}),
    factType: rawType,
    canonicalKey,
    summary,
    scope,
    activeDate: state.activeDate,
    supersedesQuery: runtime?.factEvidence ? undefined : supersedesQuery,
    supersedesFactId: runtime?.factEvidence ? asString(args.supersedesFactId) ?? undefined : undefined,
    resolveOnly,
    source: 'user_declared',
    newId,
    nowIso,
  });

  let nextState: GutoState = {
    ...state,
    operationalFacts: upserted.facts,
  };

  // Blocker 1 — Autoridade Única de Segurança Alimentar & Privacidade:
  // Qualquer declaração alimentar via chat (FOOD_CONSTRAINT ou FOOD_EXCLUSION) passa pelo
  // MESMO caminho oficial da calibragem (`updateCalibrationProfileAndReevaluate`), alimentando
  // `state.foodRestrictions`, `dietPlan.safetyBlocked`, `needsProfessionalReview` e preservação de autoria,
  // mas NUNCA grava a fala bruta do chat em `activation.calibration.dietaryRestrictions`.
  let dietSafetyAfter: ReturnType<typeof evaluateDietPlanSafetyStatus> | null = null;
  if ((rawType === 'FOOD_CONSTRAINT' || rawType === 'FOOD_EXCLUSION') && !resolveOnly) {
    const structuredDeclaration =
      rawType === 'FOOD_CONSTRAINT' &&
      !/alerg|intoler|reac|reaç|anafil|respir|incha|gl[uú]ten|lactos|cel[ií]ac|traco|traço|allerg|breath|swell/i.test(
        summary,
      )
        ? `Alergia/intolerância alimentar: ${summary}`
        : summary;
    const existingCalText = nextState.activation.calibration.dietaryRestrictions?.trim() ?? '';
    const mergedNaoComo =
      existingCalText && !normalizeText(existingCalText).includes(normalizeText(structuredDeclaration))
        ? `${existingCalText}; ${structuredDeclaration}`
        : existingCalText || structuredDeclaration;
    const mergedInterpreted =
      interpretedFoodRestrictions && interpretedFoodRestrictions.length > 0
        ? mergeStructuredFoodRestrictions(
            // FIN-4: base completa — filtrar os retraídos aqui apagava o
            // histórico de retratações a cada nova declaração no chat.
            nextState.foodRestrictions ?? [],
            interpretedFoodRestrictions,
            nowIso,
          )
        : undefined;

    nextState = updateCalibrationProfileAndReevaluate(
      nextState,
      {
        dietaryRestrictions: mergedNaoComo,
        eatsEverything: false,
        interpretedFoodRestrictions: mergedInterpreted,
      },
      'chat',
    );

    // Sanitiza `activation.calibration.dietaryRestrictions` para conter SOMENTE os alvos
    // estruturados CONFIRMADOS (pendências indefinidas ficam privadas em `state.foodRestrictions`
    // até esclarecimento; nunca frases livres ou conversa pessoal do usuário).
    const cleanStructuredTargets = Array.from(
      new Set(
        (nextState.foodRestrictions ?? [])
          .filter((r) => r.status === 'confirmed')
          .map((r) => r.normalizedTarget.trim())
          .filter(Boolean),
      ),
    );
    const hasAnyActiveFoodSafety = (nextState.foodRestrictions ?? []).some(
      (r) => r.status === 'confirmed' || r.status === 'pending_clarification',
    );
    nextState = {
      ...nextState,
      proposals: invalidateContradictedSafetyProposals(
        nextState.proposals,
        'food',
        `Restrição/alergia alimentar registrada (${summary}) invalida proposta alimentar anterior.`,
        nowIso,
      ),
      activation: {
        ...nextState.activation,
        calibration: {
          ...nextState.activation.calibration,
          dietaryRestrictions: cleanStructuredTargets.join(', '),
          eatsEverything: !hasAnyActiveFoodSafety,
        },
      },
    };
    if (runtime?.factEvidence && (interpretedFoodRestrictions ?? []).some((item) =>
      item.classification === 'allergy' || item.classification === 'intolerance' || item.protectiveSafetyHold)) {
      nextState = { ...nextState, safetyReadiness: { ...resolveSafetyReadiness(nextState), food: 'pending_confirmation' } };
    }
    dietSafetyAfter = evaluateDietPlanSafetyStatus(nextState);
  }

  // Somente PHYSICAL_CONSTRAINT aciona alerta profissional ao Coach e scan biomecânico da sessão!
  // Relatar limitação física registra e aplica proteção imediatamente, mas NUNCA auto-confirma safetyReadiness.physical.
  // FOOD_EXCLUSION ("não gosta de tilápia") e BEHAVIORAL_PREFERENCE NUNCA vazam para o Coach de treino.
  let sessionRisks: ReturnType<typeof scanSessionBiomechanicalRisks> = [];
  if (rawType === 'PHYSICAL_CONSTRAINT' && !resolveOnly) {
    nextState = {
      ...nextState,
      physicalSafetyVersion: (nextState.physicalSafetyVersion ?? 0) + 1,
      proposals: invalidateContradictedSafetyProposals(
        nextState.proposals,
        'physical',
        `Limitação física relatada (${summary}) invalida proposta anterior de ausência de limitações.`,
        nowIso,
      ),
    };
    nextState = appendCoachAdaptationAlert(nextState, {
      date: state.activeDate,
      kind: 'limitation_flagged',
      originalTitle: nextState.workout.title,
      summary: `Restrição física relatada: ${summary}`,
      appliedChanges: [summary],
      preservesOriginalPrescription: true,
    });
    const allConstraints = getActiveOperationalFacts(nextState.operationalFacts, state.activeDate, {
      factType: 'PHYSICAL_CONSTRAINT',
    }).map((f) => f.summary);
    sessionRisks = scanSessionBiomechanicalRisks(nextState.workout.exercises, allConstraints);
  }

  const dietSafetyNote =
    dietSafetyAfter?.suspended
      ? ` Segurança alimentar acionada: ${dietSafetyAfter.reason ?? 'dieta atual suspensa até revisão.'}`
      : dietSafetyAfter && (nextState.foodRestrictions?.length ?? 0) > 0
        ? ` Restrição estruturada registrada (${nextState.foodRestrictions?.filter((r) => r.status !== 'retracted').map((r) => `${r.normalizedTarget}:${r.classification}`).join(', ')}).`
        : '';

  const auditSummary = resolveOnly
    ? `Fato operacional encerrado (${rawType}): ${summary} (${upserted.supersededCount} resolvido(s)).`
    : upserted.supersededCount > 0
      ? `Fato operacional atualizado (${rawType}): "${summary}" (${upserted.supersededCount} anterior substituído).${dietSafetyNote}`
      : `Fato operacional salvo (${rawType}): "${summary}".${dietSafetyNote}`;

  nextState = appendDecisionAudit(nextState, {
    toolName: 'record_operational_fact',
    humanLabel: resolveOnly
      ? 'Fato encerrado'
      : dietSafetyAfter?.suspended
        ? 'Segurança alimentar acionada'
        : 'Fato operacional salvo',
    summary: auditSummary,
    ok: true,
    timestamp: nowIso,
  });

  return {
    nextState,
    result: {
      ok: true,
      humanLabel: resolveOnly
        ? 'Fato encerrado'
        : dietSafetyAfter?.suspended
          ? 'Segurança alimentar acionada'
          : 'Fato operacional salvo',
      summary: auditSummary,
      data: {
        factId: upserted.created?.id,
        factType: rawType,
        impactDomains: upserted.impactDomains,
        supersededCount: upserted.supersededCount,
        coachAlertSent: rawType === 'PHYSICAL_CONSTRAINT' && !resolveOnly,
        sessionBiomechanicalRisks: sessionRisks,
        ...(dietSafetyAfter
          ? {
              dietSafetyStatus: dietSafetyAfter.suspended ? 'suspended' : 'active',
              safetyBlocked: dietSafetyAfter.suspended,
              requiresProfessionalReview: dietSafetyAfter.requiresProfessionalReview,
              violations: dietSafetyAfter.violations,
              pendingClarifications: dietSafetyAfter.pendingClarifications,
              structuredFoodRestrictions: (nextState.foodRestrictions ?? []).filter(
                (r) => r.status !== 'retracted',
              ),
            }
          : {}),
      },
    },
  };
}

/**
 * Registro Único de Capacidades do GUTO (Single Source of Truth).
 *
 * Princípios:
 * - Zero condicionamento frágil por palavras-chave ou regex de recusa: o modelo recebe
 *   as ferramentas completas do produto e decide livremente conforme o contexto humano.
 * - Autoridade determinística: fatos oficiais, cálculos de dieta/treino, impacto por domínio
 *   (FactImpactMap) e confirmações oficiais são garantidos pelo aplicativo.
 */
export const GUTO_CAPABILITIES: ReadonlyArray<GutoCapability> = [
  // =========================================================================
  // DOMAIN: CORE (Always mounted — lean cross-domain spine)
  // =========================================================================
  {
    name: 'query_memory_and_journey',
    domain: 'core',
    permission: 'read',
    humanLabel: 'Consulta de percurso e memória',
    declaration: {
      name: 'query_memory_and_journey',
      description: 'Lê memórias ativas/em acompanhamento, compromissos, conflitos, janelas livres e propostas pendentes.',
      parameters: {
        type: Type.OBJECT,
        properties: {
          view: { type: Type.STRING, enum: ['agenda', 'trajectory'], description: 'agenda: apenas compromissos oficiais e cards pendentes. trajectory: Pacto, XP, estágio e sequência da Dupla.' },
          topicQuery: { type: Type.STRING, description: 'Filtro opcional por tema.' },
          date: { type: Type.STRING, description: 'Data YYYY-MM-DD opcional.' },
        },
      },
    },
    execute: (state, args, runtime) => {
      const topicQuery = asString(args.topicQuery) ?? undefined;
      const targetDate = asString(args.date) ?? state.activeDate;
      if (args.view === 'trajectory') {
        return executeGutoCapability(state, 'get_dupla_trajectory', {}, runtime);
      }
      if (args.view === 'agenda') return {
        nextState: state,
        result: { ok: true, summary: 'Agenda consultada', data: { view: 'agenda', date: targetDate,
          commitments: state.commitments.filter((c) => c.date >= state.activeDate && c.status !== 'cancelado'),
          pending: state.proposals.filter((x) => x.status === 'pending').map(({ id, type, title }) => ({ id, type, title })),
        } },
      };
      const activeMemories = getActiveMemories(state, { query: topicQuery, includeNeedsFollowUp: true });
      const followUpMemories = getMemoriesNeedingFollowUp(state);
      const upcomingCommitments = state.commitments.filter(
        (c) => c.date >= state.activeDate && c.status !== 'cancelado',
      );
      const overduePendingCommitments = state.commitments.filter(
        (c) => c.date < state.activeDate && c.status === 'pendente',
      );
      const conflicts = detectScheduleConflicts(state.commitments, targetDate);
      const freeWindows = calculateFreeWindows(state.commitments, targetDate);
      const pendingProposals = state.proposals.filter((p) => p.status === 'pending');

      const activeOperationalFacts = getActiveOperationalFacts(
        state.operationalFacts,
        state.activeDate,
      );

      return {
        nextState: state,
        result: {
          ok: true,
          humanLabel: 'Percurso consultado',
          summary: `${activeOperationalFacts.length} fatos operacionais, ${activeMemories.length} memórias relacionais, ${upcomingCommitments.length} compromissos futuros.`,
          data: {
            activeDate: state.activeDate,
            duoCreatedAt: state.duoCreatedAt ?? state.activeDate,
            operationalFacts: activeOperationalFacts.map((f) => ({
              id: f.id,
              factType: f.factType,
              canonicalKey: f.canonicalKey,
              summary: f.summary,
              scope: f.scope,
              impactDomains: getFactImpactDomains(f.factType),
              validFrom: f.validFrom,
              validTo: f.validTo,
            })),
            memories: activeMemories.slice(0, 15).map((m) => ({
              id: m.id,
              category: m.category,
              scope: m.scope,
              status: m.status,
              expiresAt: m.expiresAt,
              followUpAfter: m.followUpAfter,
              content: m.content,
            })),
            memoriesNeedingFollowUp: followUpMemories.map((m) => ({
              id: m.id,
              category: m.category,
              content: m.content,
            })),
            commitments: upcomingCommitments.map((c) => ({
              id: c.id,
              date: c.date,
              interval: `${c.startTime}-${c.endTime}`,
              title: c.title,
              category: c.category,
              status: c.status,
            })),
            overduePendingCommitments: overduePendingCommitments.map((c) => ({
              id: c.id,
              date: c.date,
              title: c.title,
              category: c.category,
            })),
            conflictsOnDate: conflicts,
            freeWindowsOnDate: freeWindows,
            pendingProposals: pendingProposals.map((p) => ({
              id: p.id,
              type: p.type,
              title: p.title,
              summary: p.summary,
              date: p.payload.date,
              endDate: p.payload.endDate,
            })),
          },
        },
      };
    },
  },
  {
    name: 'record_operational_fact',
    domain: 'core',
    permission: 'safe_autonomous',
    humanLabel: 'Fato operacional registrado',
    declaration: {
      name: 'record_operational_fact',
      description:
        'Salva, atualiza ou encerra um FATO OPERACIONAL estruturado da pessoa com impacto automático por domínio (FactImpactMap). Use FOOD_EXCLUSION para alimentos que a pessoa não gosta (ex: tilápia — nunca use PHYSICAL_CONSTRAINT!), FOOD_CONSTRAINT para alergia/intolerância, PHYSICAL_CONSTRAINT apenas para dor/lesão física, BEHAVIORAL_PREFERENCE para preferências permanentes (ex: prefere treinar de manhã), LOCATION para local de treino, GOAL/BODY_WEIGHT/TRAINING_FREQUENCY/EXPERIENCE_LEVEL para mudanças de perfil. Se a pessoa DECLARA A AUSÊNCIA de condição ou do domínio inteiro (não tenho/não sinto/non ho/I have no/no restrictions), use assertion=self_denied: nunca grava fato novo; com supersedesFactId encerra aquele fato; sem id e factType=PHYSICAL_CONSTRAINT ou FOOD_RESTRICTION, encerra TODOS os fatos ativos desse tipo (caminho para corrigir registro falso quando a pessoa afirma não ter nada).',
      parameters: {
        type: Type.OBJECT,
        properties: {
          sourceSpan: sourceSpanSchema,
          supersedesFactId: { type: Type.STRING, description: 'ID do fato oficial do mesmo domínio que está sendo corrigido.' },
          assertion: { type: Type.STRING, enum: ['self_asserted', 'self_corrected', 'self_denied', 'other', 'uncertain', 'question'], description: 'Classifique esta oração individual, nunca a mensagem toda. self_denied = a pessoa afirma explicitamente a AUSÊNCIA da condição/domínio nesta oração (não tenho, non ho, no…, I have no…): nunca grava restrição/limitação e encerra fato falso ativo do mesmo tipo.' },

          factType: {
            type: Type.STRING,
            enum: [
              'GOAL',
              'BODY_WEIGHT',
              'TRAINING_FREQUENCY',
              'EXPERIENCE_LEVEL',
              'FOOD_CONSTRAINT',
              'FOOD_EXCLUSION',
              'PHYSICAL_CONSTRAINT',
              'LOCATION',
              'BEHAVIORAL_PREFERENCE',
            ],
            description:
              'Um de: GOAL, BODY_WEIGHT, TRAINING_FREQUENCY, EXPERIENCE_LEVEL, FOOD_CONSTRAINT, FOOD_EXCLUSION, PHYSICAL_CONSTRAINT, LOCATION, BEHAVIORAL_PREFERENCE.',
          },
          canonicalKey: {
            type: Type.STRING,
            description: 'Chave curta normalizada (ex: tilapia, ombro_direito, horario_treino, peso_corporal).',
          },
          summary: {
            type: Type.STRING,
            description: 'Descrição objetiva do fato (ex: "Não gosta de tilápia", "Prefere treinar à noite", "Dor no ombro direito ao empurrar").',
          },
          scope: {
            type: Type.STRING,
            enum: ['profile', 'session'],
            description: '"profile" (duradouro, padrão) ou "session" (válido apenas hoje).',
          },
          supersedesQuery: {
            type: Type.STRING,
            description: 'Trecho de fato anterior contradito/substituído (ex: "manhã" ao mudar para "noite").',
          },
          resolveOnly: {
            type: Type.BOOLEAN,
            description: 'true para encerrar um fato/limitação que já foi resolvido.',
          },
        },
        required: ['factType', 'summary'],
      },
    },
    execute: (state, args, runtime) => executeRecordOperationalFactSync(state, args, runtime),
    executeAsync: async (state, args, runtime) => {
      const rawType = (asString(args.factType) ?? '').toUpperCase() as OperationalFactType;
      const summary = asString(args.summary);
      const canonicalKey = asString(args.canonicalKey);
      const resolveOnly = Boolean(args.resolveOnly);
      let interpreted: FoodRestrictionItem[] | undefined;

      // Chat provider chooses each semantic assertion. Only the exact anchored
      // clause is interpreted; the surrounding questions are not evidence.
      if (runtime?.requireFactEvidence || args.sourceSpan !== undefined) {
        const message = runtime?.userMessage ?? '';
        const evidence = resolveTurnSourceSpan(message, args.sourceSpan);
        // Declaração de AUSÊNCIA: validada sobre a ORAÇÃO inteira que contém a
        // citação (a negação pode governar um fragmento citado menor — "o dolori"
        // sozinho não mostra o "non ho"). Sem oração negada, nada se encerra.
        if (args.assertion === 'self_denied') {
          if (!evidence) {
            return { nextState: state, result: { ok: false, summary: 'Origem da declaração não verificada',
              error: 'Use a citação exata da declaração de ausência própria. Não encerre fato por inferência.' } };
          }
          const clause = sentenceContainingSpan(message, evidence.start, evidence.end);
          const healthType = rawType === 'PHYSICAL_CONSTRAINT' || rawType === 'FOOD_CONSTRAINT' || rawType === 'FOOD_EXCLUSION';
          if (!healthType || !isNegatedConditionDeclaration(clause)) {
            return { nextState: state, result: { ok: false, summary: 'Ausência não verificada na declaração',
              error: 'self_denied exige uma oração que negue explicitamente a condição ou o domínio de saúde.' } };
          }
          const deniedTarget = asString(args.supersedesFactId);
          if (deniedTarget && !getActiveOperationalFacts(state.operationalFacts, state.activeDate, { factType: rawType }).some((f) => f.id === deniedTarget)) {
            return { nextState: state, result: { ok: false, summary: 'Alvo da negação não está ativo',
              error: 'O fato indicado não está ativo neste domínio; nada foi encerrado.' } };
          }
          const scopedDenied = { ...runtime, userMessage: clause, factEvidence: evidence };
          return executeRecordOperationalFactSync(state, { ...args, summary: clause }, scopedDenied);
        }
        const asserted = args.assertion === 'self_asserted' || args.assertion === 'self_corrected';
        if (!asserted) {
          const nonAssertion = ['other', 'uncertain', 'question'].includes(String(args.assertion));
          return { nextState: state, result: { ok: nonAssertion,
            summary: nonAssertion ? 'Trecho não declara fato próprio; nada gravado.' : 'Classificação da declaração ausente.',
            ...(!nonAssertion ? { error: 'Indique a afirmação e sua origem antes de registrar.' } : {}),
            data: { appliedToState: false, ...(nonAssertion ? { outcomeKind: 'read_only' } : {}) } } };
        }
        if (!evidence || (resolveOnly && args.assertion !== 'self_corrected')) {
          return { nextState: state, result: { ok: false, summary: 'Origem da declaração não verificada',
            error: 'Use a citação exata da declaração/correção própria, com negação, sujeito e condição. Não grave nem libere o domínio por inferência.' } };
        }
        const targetId = asString(args.supersedesFactId);
        const foodFact = rawType === 'FOOD_CONSTRAINT' || rawType === 'FOOD_EXCLUSION';
        if ((targetId && (args.assertion !== 'self_corrected' || !getActiveOperationalFacts(state.operationalFacts, state.activeDate, { factType: rawType }).some((f) => f.id === targetId)))
          || (resolveOnly && !targetId) || (foodFact && (resolveOnly || targetId))) {
          return { nextState: state, result: { ok: false, summary: 'Correção exige alvo oficial e autorização',
            error: foodFact ? 'Use a retratação alimentar oficial e seu card para retirar proteção.' : 'Informe o ID do fato ativo do mesmo domínio que a citação corrige.' } };
        }
        // O executor avalia a ORAÇÃO completa que contém a citação, não só o
        // fragmento citado: a negação que governa a condição pode estar fora
        // do fragmento ("Non ho allergie o dolori" citado como "o dolori").
        const scoped = { ...runtime, userMessage: sentenceContainingSpan(message, evidence.start, evidence.end), factEvidence: evidence };
        if ((rawType === 'FOOD_CONSTRAINT' || rawType === 'FOOD_EXCLUSION') && !resolveOnly) {
          const found = parseNaoComoRestrictions(evidence.quote, 'chat');
          if (found.length === 0) {
            return { nextState: state, result: { ok: false, summary: 'O alvo alimentar não pôde ser verificado no trecho',
              error: 'Não invente um alimento. Peça esclarecimento antes de recomendar.' } };
          }
          // Explicit serious restrictions with an identified target are user reports,
          // not clinical diagnoses. Known facts protect immediately; the existing
          // readiness card remains separate. Unknowns retain the preventive hold.
          const restrictions = found.map((item) => ({ ...item,
            ...(rawType === 'FOOD_CONSTRAINT' && item.status === 'pending_clarification' ? { protectiveSafetyHold: true } : {}) }));
          // DOT-03: a identidade de uma restrição é o ALVO. Um turno que só
          // menciona alvos já registrados é CONFIRMAÇÃO/repetição, não nova
          // declaração: itens pendentes são confirmados no lugar, preservando
          // a classificação e a proteção já registradas (a reinterpretação do
          // turno nunca reclassifica nem duplica o que já existe), e itens já
          // confirmados ficam intocados. Em turno misto, só os alvos novos
          // seguem para o registro.
          const activeExisting = (state.foodRestrictions ?? []).filter((r) => r.status !== 'retracted');
          const knownTargets = new Set(activeExisting.map((r) => r.normalizedTarget));
          const newItems = restrictions.filter((item) => !knownTargets.has(item.normalizedTarget));
          if (newItems.length === 0) {
            const pendingKnown = activeExisting.filter((r) =>
              r.status === 'pending_clarification' && restrictions.some((item) => item.normalizedTarget === r.normalizedTarget));
            if (pendingKnown.length === 0) {
              return { nextState: state, result: { ok: true, summary: 'A restrição já consta no estado oficial.', data: { appliedToState: false, outcomeKind: 'read_only' } } };
            }
            let confirmedState = state;
            for (const pending of pendingKnown) {
              const detailed = resolveFoodRestrictionClarificationDetailed({
                existing: confirmedState.foodRestrictions, restrictionId: pending.id, action: 'confirm',
              });
              if (detailed.ok) confirmedState = { ...confirmedState, foodRestrictions: detailed.items };
            }
            const dietAfter = evaluateDietPlanSafetyStatus(confirmedState);
            return { nextState: confirmedState, result: { ok: true,
              summary: `Confirmação registrada: ${pendingKnown.length} restrição(ões) pendente(s) confirmada(s), nenhum registro novo criado.${dietAfter.suspended ? ' A dieta segue suspensa até a confirmação da prontidão alimentar.' : ''}`,
              data: { appliedToState: true, confirmedRestrictionIds: pendingKnown.map((p) => p.id), dietSafetyStatus: dietAfter.suspended ? 'suspended' : 'active' } } };
          }
          return executeRecordOperationalFactSync(state, { ...args, summary: evidence.quote, canonicalKey: newItems.map((item) => item.normalizedTarget).join('|') }, scoped, newItems);
        }
        return executeRecordOperationalFactSync(state, { ...args, summary: evidence.quote }, scoped);
      }


      if ((rawType === 'FOOD_CONSTRAINT' || rawType === 'FOOD_EXCLUSION') && !resolveOnly && summary) {
        // 1) Hipótese/terceiros (UNKNOWN) ou pergunta/negação sem restrição não disparam interpretador alimentar.
        const userMsg = runtime?.userMessage?.trim() ?? '';
        if (userMsg && !isDirectDeclaration(userMsg)) {
          return executeRecordOperationalFactSync(state, args, runtime, undefined);
        }
        const normUserMsg = normalizeText(userMsg);
        const isCardRequestOnly =
          Boolean(normUserMsg) &&
          /\b(?:card|cards|mostrar|mostra|enviar|envia|abrir|abre|reapresent|confirmar\s+os\s+dois|two\s+cards|due\s+card)\b/i.test(
            normUserMsg,
          ) &&
          !ALLERGY_CUE_RE.test(normUserMsg) &&
          !hasSevereReactionCue(normUserMsg) &&
          !/\b(?:nao\s+como|nao\s+gosto|evito|non\s+mangio|don'?t\s+eat|avoid|intoler)\b/i.test(normUserMsg);
        if (isCardRequestOnly) {
          return {
            nextState: state,
            result: {
              ok: true,
              humanLabel: 'Conhecimento alimentar já consultado',
              summary:
                'Solicitação de apresentação de cards não cria nova declaração alimentar; o conhecimento oficial já registrado foi preservado.',
              data: {
                outcomeKind: 'read_only',
                appliedToState: false,
                ignoredAsNonRestriction: true,
                structuredFoodRestrictions: (state.foodRestrictions ?? []).filter(
                  (r) => r.status !== 'retracted',
                ),
              },
            },
          };
        }
        const isPureNonFoodQuestion =
          userMsg.endsWith('?') &&
          !ALLERGY_CUE_RE.test(normUserMsg) &&
          !hasSevereReactionCue(normUserMsg) &&
          !/\b(?:nao\s+como|nao\s+posso\s+comer|evito|intoler|non\s+mangio|don'?t\s+eat|avoid)\b/i.test(normUserMsg);
        if (isPureNonFoodQuestion) {
          return executeRecordOperationalFactSync(state, args, runtime, []);
        }

        // 2) Se o alvo alimentar já está confirmado no estado oficial com mesma ou maior severidade,
        // consulta diretamente sem reinterpretar via LLM.
        const targetHint = matchKnownFoodTarget(normalizeText(canonicalKey || summary));
        if (targetHint) {
          const existingConfirmed = (state.foodRestrictions ?? []).find(
            (r) =>
              r.status === 'confirmed' &&
              r.normalizedTarget === targetHint.canonical &&
              (rawType === 'FOOD_EXCLUSION' ||
                r.classification === 'allergy' ||
                r.classification === 'intolerance'),
          );
          if (existingConfirmed) {
            return {
              nextState: state,
              result: {
                ok: true,
                humanLabel: 'Restrição já confirmada no perfil',
                summary: `Restrição alimentar "${existingConfirmed.normalizedTarget}" (${existingConfirmed.classification}) já está oficialmente registrada e ativa.`,
                data: {
                  outcomeKind: 'read_only',
                  appliedToState: false,
                  alreadyConfirmed: true,
                  factType: rawType,
                  structuredFoodRestrictions: (state.foodRestrictions ?? []).filter(
                    (r) => r.status !== 'retracted',
                  ),
                },
              },
            };
          }
        }

        // 3) Escopo estrito: interpreta APENAS o fato alimentar (`summary`), NUNCA a mensagem inteira
        // multi-assunto (evita transformar fala sobre ombro ou cards em suposta alergia).
        const scopedDeclaration =
          rawType === 'FOOD_CONSTRAINT' &&
          !/alerg|intoler|reac|reaç|anafil|respir|incha|gl[uú]ten|lactos|cel[ií]ac|traco|traço|allerg|breath|swell/i.test(
            summary,
          )
            ? `Alergia/intolerância alimentar: ${summary}`
            : summary;

        if (NEGATED_RESTRICTION_RE.test(normalizeText(scopedDeclaration)) && !hasSevereReactionCue(scopedDeclaration)) {
          return executeRecordOperationalFactSync(state, args, runtime, []);
        }

        // 4) Determinístico primeiro: se o parser determinístico resolve 100% como confirmado sem ambiguidade,
        // evita chamada LLM redundante; aciona Gemini apenas para termos desconhecidos ou ambíguos.
        const deterministicItems = parseNaoComoRestrictions(scopedDeclaration, 'chat');
        const hasPendingOrAmbiguous = deterministicItems.some((it) => it.status === 'pending_clarification');
        if (deterministicItems.length > 0 && !hasPendingOrAmbiguous) {
          interpreted = deterministicItems;
        } else {
          try {
            const semantic = await interpretFoodDeclarationsSemantically(scopedDeclaration, {
              language: state.settings.language,
              source: 'chat',
            });
            interpreted = semantic.items;
          } catch {
            // Fail-closed fallback inside updateCalibrationProfileAndReevaluate
          }
        }
      }
      return executeRecordOperationalFactSync(state, args, runtime, interpreted);
    },
  },
  {
    name: 'record_relational_memory',
    domain: 'core',
    permission: 'safe_autonomous',
    humanLabel: 'Memória relacional atualizada',
    declaration: {
      name: 'record_relational_memory',
      description:
        'Salva, atualiza ou encerra uma MEMÓRIA RELACIONAL da pessoa: rotina recorrente ("quarta trabalho até tarde"), histórias pessoais, acontecimentos em andamento (semana puxada, visita da família) ou preferências duradouras. ATENÇÃO: viagem, reunião ou qualquer evento com data NÃO é memória relacional — isso é compromisso do Percurso: use propose_commitment_change (com endDate quando houver volta em outro dia). Memórias "permanent" nunca expiram arbitrariamente; "ongoing_situation" fica em acompanhamento até ser resolvida; "single_day" vale apenas hoje.',
      parameters: {
        type: Type.OBJECT,
        properties: {
          category: {
            type: Type.STRING,
            description: 'preferencia, rotina, acontecimento, decisao, ambiente ou hipotese.',
          },
          content: { type: Type.STRING, description: 'Resumo claro e objetivo.' },
          permanence: {
            type: Type.STRING,
            description: '"permanent" (permanente enquanto representar a pessoa), "ongoing_situation" (em acompanhamento até resolver) ou "single_day" (apenas hoje).',
          },
          followUpInDays: {
            type: Type.NUMBER,
            description: 'Para ongoing_situation, em quantos dias reavaliar naturalmente (ex: 2 ou 3).',
          },
          supersedesQuery: {
            type: Type.STRING,
            description: 'Trecho de memória anterior contradita/atualizada a superar ou resolver.',
          },
          resolveOnly: {
            type: Type.BOOLEAN,
            description: 'true para apenas marcar como resolvida uma situação anterior.',
          },
        },
        required: ['category', 'content'],
      },
    },
    execute: (state, args, runtime) => {
      const content = asString(args.content);
      if (!content) {
        return {
          nextState: state,
          result: { ok: false, summary: 'Memória vazia', error: 'Descrição obrigatória.' },
        };
      }
      const rawCat = asString(args.category) as MemoryCategory | null;
      // Guardrail estrutural: nunca misturar 'limitacao' física aqui — se vier, redireciona categoria para 'acontecimento'
      let category: MemoryCategory =
        rawCat && VALID_MEMORY_CATEGORIES.includes(rawCat) && rawCat !== 'limitacao'
          ? rawCat
          : 'acontecimento';

      let permanence = asString(args.permanence) ?? (category === 'rotina' || category === 'preferencia' ? 'permanent' : 'ongoing_situation');
      // Blocker 3 — Governança de memória: nunca transformar evento pontual datado em rotina semanal fixa
      const evidenceText = `${content} ${runtime?.userMessage ?? ''}`;
      if (
        (category === 'rotina' || permanence === 'permanent') &&
        ONE_OFF_EVENT_TIME_MARKER_RE.test(evidenceText) &&
        !EXPLICIT_RECURRENCE_MARKER_RE.test(evidenceText)
      ) {
        category = 'acontecimento';
        permanence = 'ongoing_situation';
      }
      const isPermanent = permanence === 'permanent';
      const isOngoing = permanence === 'ongoing_situation';
      const followUpDays = Math.max(1, Math.min(30, Math.round(asNumber(args.followUpInDays) ?? 2)));
      const supersedesQuery = asString(args.supersedesQuery);
      const resolveOnly = Boolean(args.resolveOnly);
      const newId = generateDeterministicId(isPermanent ? 'mem-perm' : 'mem-rel');
      const nowIso = new Date().toISOString();

      let updatedCount = 0;
      const updatedMemories = state.memories.map((m) => {
        if (
          (m.status === 'active' || m.status === 'needs_followup') &&
          supersedesQuery &&
          normalizeText(m.content).includes(normalizeText(supersedesQuery))
        ) {
          updatedCount += 1;
          return resolveOnly
            ? { ...m, status: 'resolved' as const, resolvedAt: nowIso }
            : { ...m, status: 'superseded' as const, supersededById: newId };
        }
        return m;
      });

      if (resolveOnly) {
        if (updatedCount === 0) {
          return {
            nextState: state,
            result: {
              ok: false,
              summary: 'Situação não encontrada para encerrar',
              error: 'Nenhuma memória ativa correspondeu ao filtro informado.',
            },
          };
        }
        const summary = `${updatedCount} situação(ões) encerrada(s): ${content}.`;
        return {
          nextState: appendDecisionAudit(
            { ...state, memories: updatedMemories },
            {
              toolName: 'record_relational_memory',
              humanLabel: 'Situação encerrada',
              summary,
              ok: true,
              timestamp: nowIso,
            },
          ),
          result: { ok: true, humanLabel: 'Situação encerrada', summary, data: { resolvedCount: updatedCount } },
        };
      }

      const entry: MemoryEntry = {
        id: newId,
        category,
        scope: isPermanent ? 'permanent' : 'temporary',
        status: 'active',
        content,
        createdAt: nowIso,
        // Memórias permanentes e situações em andamento NUNCA expiram arbitrariamente por relógio!
        expiresAt: isPermanent || isOngoing ? undefined : state.activeDate,
        followUpAfter: isOngoing ? shiftIsoDate(state.activeDate, followUpDays) : undefined,
        pinned: isPermanent,
        source: 'guto',
      };

      const summary =
        updatedCount > 0
          ? `Memória relacional atualizada (${category}, ${permanence}): "${content}" (${updatedCount} anterior substituída).`
          : `Memória relacional salva (${category}, ${permanence}): "${content}".`;

      const nextState = appendDecisionAudit(
        { ...state, memories: [entry, ...updatedMemories] },
        {
          toolName: 'record_relational_memory',
          humanLabel: 'Memória salva',
          summary,
          ok: true,
          timestamp: nowIso,
        },
      );

      return {
        nextState,
        result: {
          ok: true,
          humanLabel: 'Memória salva',
          summary,
          data: {
            memoryId: newId,
            scope: entry.scope,
            permanence,
            expiresAt: entry.expiresAt ?? null,
            followUpAfter: entry.followUpAfter ?? null,
            supersededCount: updatedCount,
          },
        },
      };
    },
  },
  {
    name: 'record_temporary_context',
    domain: 'core',
    permission: 'safe_autonomous',
    humanLabel: 'Contexto atualizado',
    declaration: {
      name: 'record_temporary_context',
      description: 'Salva contexto temporário (dor, sono, falta de item) ou encerra/supera memória anterior.',
      parameters: {
        type: Type.OBJECT,
        properties: {
          category: { type: Type.STRING, description: 'limitacao, acontecimento, hipotese ou decisao.' },
          content: { type: Type.STRING, description: 'Resumo objetivo.' },
          validForDays: { type: Type.NUMBER, description: 'Dias (1 a 14; default 1).' },
          supersedesQuery: { type: Type.STRING, description: 'Trecho de memória antiga a superar/resolver.' },
          resolveOnly: { type: Type.BOOLEAN, description: 'true para apenas encerrar uma limitação resolvida.' },
        },
        required: ['category', 'content'],
      },
    },
    execute: (state, args) => {
      const content = asString(args.content);
      if (!content) {
        return {
          nextState: state,
          result: { ok: false, summary: 'Contexto vazio', error: 'Descrição obrigatória.' },
        };
      }
      const rawCat = asString(args.category) as MemoryCategory | null;
      const category: MemoryCategory =
        rawCat && VALID_MEMORY_CATEGORIES.includes(rawCat) ? rawCat : 'acontecimento';
      const days = Math.max(1, Math.min(14, Math.round(asNumber(args.validForDays) ?? (category === 'limitacao' ? 2 : 1))));
      const cutoffDate = shiftIsoDate(state.activeDate, days - 1);
      const supersedesQuery = asString(args.supersedesQuery);
      const resolveOnly = Boolean(args.resolveOnly);
      const newId = generateDeterministicId('mem-tmp');
      const nowIso = new Date().toISOString();

      let updatedCount = 0;
      const updatedMemories = state.memories.map((m) => {
        if (
          (m.status === 'active' || m.status === 'needs_followup') &&
          supersedesQuery &&
          normalizeText(m.content).includes(normalizeText(supersedesQuery))
        ) {
          updatedCount += 1;
          return resolveOnly
            ? { ...m, status: 'resolved' as const, resolvedAt: nowIso }
            : { ...m, status: 'superseded' as const, supersededById: newId };
        }
        return m;
      });

      if (resolveOnly) {
        if (updatedCount === 0) {
          return {
            nextState: state,
            result: {
              ok: false,
              summary: 'Memória não encontrada para encerrar',
              error: 'Nenhuma memória ativa ou em acompanhamento correspondeu ao filtro informado.',
            },
          };
        }
        const summary = `${updatedCount} registro(s) encerrado(s) como resolvido(s): ${content}.`;
        return {
          nextState: appendDecisionAudit(
            { ...state, memories: updatedMemories },
            {
              toolName: 'record_temporary_context',
              humanLabel: 'Memória resolvida',
              summary,
              ok: true,
              timestamp: nowIso,
            },
          ),
          result: { ok: true, humanLabel: 'Memória resolvida', summary, data: { resolvedCount: updatedCount } },
        };
      }

      const entry: MemoryEntry = {
        id: newId,
        category,
        scope: 'temporary',
        status: 'active',
        content,
        createdAt: nowIso,
        expiresAt: category === 'limitacao' ? undefined : cutoffDate,
        followUpAfter: category === 'limitacao' ? cutoffDate : undefined,
        pinned: category === 'limitacao',
        source: 'guto',
      };

      const lifecycleNote =
        category === 'limitacao' ? `reavaliação após ${cutoffDate}` : `até ${cutoffDate}`;
      const summary =
        updatedCount > 0
          ? `Contexto atualizado (${category}, ${lifecycleNote}): "${content}" (${updatedCount} anterior superado).`
          : `Contexto anotado (${category}, ${lifecycleNote}): "${content}".`;

      let nextState = appendDecisionAudit(
        { ...state, memories: [entry, ...updatedMemories] },
        {
          toolName: 'record_temporary_context',
          humanLabel: 'Contexto salvo',
          summary,
          ok: true,
          timestamp: nowIso,
        },
      );

      // Somente limitações FÍSICAS são sinalizadas operacionalmente ao Coach (NUNCA eventos pessoais/emocionais)
      if (category === 'limitacao') {
        nextState = appendCoachAdaptationAlert(nextState, {
          date: state.activeDate,
          kind: 'limitation_flagged',
          originalTitle: state.workout.title,
          summary: `Limitação física relatada: ${content}`,
          appliedChanges: [content],
          preservesOriginalPrescription: true,
        });
      }

      // Se uma limitação física foi registrada agora, já devolvemos o impacto biomecânico na sessão inteira!
      const sessionRisks =
        category === 'limitacao'
          ? scanSessionBiomechanicalRisks(
              nextState.workout.exercises,
              getActiveMemories(nextState, { category: 'limitacao', includeNeedsFollowUp: true }).map(
                (m) => m.content,
              ),
            )
          : [];

      return {
        nextState,
        result: {
          ok: true,
          humanLabel: 'Contexto salvo',
          summary,
          data: {
            memoryId: newId,
            expiresAt: entry.expiresAt,
            followUpAfter: entry.followUpAfter,
            supersededCount: updatedCount,
            sessionBiomechanicalRisks: sessionRisks,
          },
        },
      };
    },
  },
  {
    name: 'propose_commitment_change',
    domain: 'core',
    permission: 'requires_consent',
    humanLabel: 'Proposta de compromisso',
    declaration: {
      name: 'propose_commitment_change',
      description:
        'Cria Card de Confirmação no Percurso. mode="schedule" cria novo (passe supersedesProposalId se estiver corrigindo/substituindo um card pendente anterior); mode="revise_proposal" exige targetProposalId exato para corrigir card pendente; mode="reschedule" reagenda compromisso já confirmado.',
      parameters: {
        type: Type.OBJECT,
        properties: {
          mode: { type: Type.STRING, description: 'schedule, revise_proposal ou reschedule.' },
          title: { type: Type.STRING, description: 'Título claro.' },
          date: { type: Type.STRING, description: 'Data YYYY-MM-DD.' },
          endDate: { type: Type.STRING, description: 'Opcional: último dia YYYY-MM-DD quando o compromisso dura vários dias (ex.: viagem — ida em date, volta em endDate).' },
          startTime: { type: Type.STRING, description: 'Início HH:MM — SOMENTE se a pessoa disse o horário. Se ela não disse, OMITA: o card mostrará "horário a definir" em vez de um horário inventado.' },
          endTime: { type: Type.STRING, description: 'Término HH:MM — SOMENTE se a pessoa disse. Nunca estime duração (ex.: +1h) por conta própria; omita quando desconhecido.' },
          category: { type: Type.STRING, description: 'viagem, trabalho, saude, pessoal ou estudo.' },
          priority: { type: Type.STRING, description: 'alta, media ou baixa.' },
          targetProposalId: { type: Type.STRING, description: 'ID exato da proposta pendente (obrigatório em revise_proposal).' },
          supersedesProposalId: { type: Type.STRING, description: 'Opcional: ID exato de proposta pendente anterior que deve ser encerrada ao criar esta proposta corrigida.' },
          commitmentId: { type: Type.STRING, description: 'ID do compromisso confirmado (para reschedule).' },
          rescheduleTodayWorkout: {
            type: Type.BOOLEAN,
            description:
              'true quando o card também propõe remarcar o horário da sessão executável de hoje (preservando a ficha semanal do Coach se allowSessionAdaptation permitir; caso contrário o card avisa que é apenas sugestão de horário).',
          },
        },
        required: ['mode', 'title', 'date'],
      },
    },
    execute: (state, args) => {
      const rawMode = asString(args.mode) ?? 'schedule';
      const mode: 'schedule' | 'revise_proposal' | 'reschedule' =
        rawMode === 'revise_proposal' || rawMode === 'reschedule' ? rawMode : 'schedule';
      const title = asString(args.title);
      const date = asString(args.date);
      const endDate = asString(args.endDate);
      // DOT-05: horário só existe se a PESSOA o disse. Sem startTime, a
      // proposta nasce sem horário (o card mostra "horário a definir");
      // sem endTime, o término fica desconhecido. Fabricar 08:00 e somar
      // +1h apresentava hipótese como horário do evento.
      const providedStartTime = asString(args.startTime);
      const providedEndTime = asString(args.endTime);
      const wantsWorkoutReschedule = Boolean(args.rescheduleTodayWorkout);

      if (!title || !date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
        return {
          nextState: state,
          result: {
            ok: false,
            summary: 'Proposta inválida',
            error: 'Informe título e data YYYY-MM-DD válida.',
          },
        };
      }
      if (endDate !== null && (!/^\d{4}-\d{2}-\d{2}$/.test(endDate) || endDate < date)) {
        return {
          nextState: state,
          result: {
            ok: false,
            summary: 'Data final inválida',
            error: 'endDate deve ser YYYY-MM-DD igual ou posterior a date (ex.: viagem de vários dias).',
          },
        };
      }
      const startMin = providedStartTime !== null ? parseTimeToMinutes(providedStartTime) : null;
      const endMin = providedEndTime !== null ? parseTimeToMinutes(providedEndTime) : null;
      if (
        (providedStartTime !== null && startMin === null) ||
        (providedEndTime !== null && endMin === null) ||
        (startMin !== null && endMin !== null && endMin <= startMin)
      ) {
        return {
          nextState: state,
          result: {
            ok: false,
            summary: 'Horário inválido',
            error: 'Use HH:MM com término após o início.',
          },
        };
      }
      if (mode === 'reschedule' && startMin === null) {
        return {
          nextState: state,
          result: {
            ok: false,
            summary: 'Reagendamento exige o novo horário',
            error: 'Para reagendar, informe o novo startTime dito pela pessoa — reagendar para um horário inventado não é permitido.',
          },
        };
      }
      if (wantsWorkoutReschedule && startMin === null) {
        return {
          nextState: state,
          result: {
            ok: false,
            summary: 'Remarcar o treino exige o horário',
            error: 'Para remarcar a sessão de hoje, informe o startTime dito pela pessoa.',
          },
        };
      }

      const rawCategory = asString(args.category) as CommitmentCategory | null;
      const inferredFromTitle: CommitmentCategory | null = normalizeText(title).includes('viagem')
        ? 'viagem'
        : null;
      const priority = (asString(args.priority) as CommitmentPriority | null) ?? 'alta';
      const targetProposalId = asString(args.targetProposalId);
      const supersedesProposalId = asString(args.supersedesProposalId) ?? (mode === 'revise_proposal' ? targetProposalId : null);
      const commitmentId = asString(args.commitmentId);
      const nowIso = new Date().toISOString();
      const newProposalId = generateDeterministicId('prop');

      let inheritedCategory: CommitmentCategory | null = null;
      let nextProposals = state.proposals;

      // IDENTIDADE EXPLÍCITA: nunca cancela outra viagem/compromisso por palavra-chave fuzzy!
      // Encerra proposta pendente anterior somente via `mode === 'revise_proposal'` (targetProposalId)
      // ou via `supersedesProposalId` explícito ao corrigir uma proposta.
      if (mode === 'revise_proposal') {
        if (!targetProposalId) {
          return {
            nextState: state,
            result: {
              ok: false,
              summary: 'targetProposalId obrigatório para revisar proposta',
              error: 'Para corrigir um card pendente, informe o targetProposalId exato obtido no pulso ou em query_memory_and_journey.',
            },
          };
        }
        const targetProp = state.proposals.find(
          (p) => p.id === targetProposalId && p.status === 'pending',
        );
        if (!targetProp) {
          return {
            nextState: state,
            result: {
              ok: false,
              summary: 'Proposta pendente não encontrada',
              error: `Nenhuma proposta pendente encontrada com ID "${targetProposalId}".`,
            },
          };
        }
        inheritedCategory = (targetProp.payload.category as CommitmentCategory | undefined) ?? null;
        nextProposals = rejectProposal(state, targetProposalId, `Substituída por proposta revisada (${title}).`, newProposalId, 'superseded').proposals;
      } else if (supersedesProposalId) {
        nextProposals = rejectProposal(state, supersedesProposalId, `Substituída por proposta corrigida (${title}).`, newProposalId, 'superseded').proposals;
      }

      if (mode === 'reschedule') {
        const match = state.commitments.find(
          (c) =>
            (commitmentId && c.id === commitmentId) ||
            (!commitmentId && c.status === 'pendente' && normalizeText(c.title).includes(normalizeText(title))),
        );
        if (!match) {
          return {
            nextState: state,
            result: {
              ok: false,
              summary: 'Compromisso confirmado não encontrado',
              error: 'Não há compromisso confirmado correspondente para reagendar. Se ainda é um card pendente, use mode="revise_proposal" com targetProposalId.',
            },
          };
        }
      }

      const category: CommitmentCategory =
        rawCategory ?? inferredFromTitle ?? inheritedCategory ?? 'pessoal';
      // Revisão de card herda os horários já apresentados no card original
      // quando a revisão não traz horários novos (não são invenção: já
      // estavam no card que a pessoa viu).
      const inheritPayload =
        mode === 'revise_proposal' && targetProposalId
          ? (state.proposals.find((p) => p.id === targetProposalId)?.payload ?? null)
          : null;
      const effStartMin =
        startMin ??
        (inheritPayload && typeof inheritPayload.startTime === 'string'
          ? parseTimeToMinutes(inheritPayload.startTime)
          : null);
      const effEndMin =
        endMin ??
        (inheritPayload && typeof inheritPayload.endTime === 'string'
          ? parseTimeToMinutes(inheritPayload.endTime)
          : null);
      const timeUnknown = effStartMin === null;
      const endUnknown = !timeUnknown && effEndMin === null;
      const formattedStart = effStartMin !== null ? formatMinutesToTime(effStartMin) : null;
      const formattedEnd = effEndMin !== null ? formatMinutesToTime(effEndMin) : null;
      // DOT-07: o card é superfície do usuário — textos no idioma da conversa.
      const card = getCommitmentCardCopy(state.settings.language);
      const timeLabel = timeUnknown
        ? card.timeUnknownLabel
        : endUnknown
          ? card.startKnownEndUnknownLabel(formattedStart as string)
          : `${formattedStart}–${formattedEnd}`;

      const hasExecutableTodayWorkout =
        date === state.activeDate &&
        state.workout.status !== 'descanso' &&
        state.workout.status !== 'concluido' &&
        state.workout.exercises.length > 0;
      const sessionAuth = wantsWorkoutReschedule
        ? authorizePrescriptionChange({
            state,
            domain: 'workout',
            changeKind: 'session_adaptation',
            actor: { role: 'student' },
          })
        : null;
      const canRescheduleWorkoutSession = Boolean(
        wantsWorkoutReschedule && hasExecutableTodayWorkout && sessionAuth?.allowed,
      );
      const blockedBySessionPermission = Boolean(
        wantsWorkoutReschedule && hasExecutableTodayWorkout && sessionAuth && !sessionAuth.allowed,
      );

      const proposalTitle = canRescheduleWorkoutSession
        ? card.rescheduleWorkoutTitle(formattedStart as string, title)
        : blockedBySessionPermission
          ? card.suggestionTitle(formattedStart as string, state.workout.scheduledTime)
          : mode === 'reschedule'
            ? `${card.reschedulePrefix}${title}`
            : mode === 'revise_proposal'
              ? `${card.revisedPrefix}${title}`
              : `${card.confirmPrefix}${title}`;

      const proposalImpactDetail = canRescheduleWorkoutSession
        ? card.impactRescheduleWorkout(state.workout.scheduledTime, formattedStart as string)
        : blockedBySessionPermission
          ? card.impactSuggestionBlocked(sessionAuth?.reason ?? 'Coach não autorizou alterar a sessão', state.workout.scheduledTime)
          : card.impactDefault;

      const proposal: PendingProposal = {
        id: newProposalId,
        type: mode === 'reschedule' ? 'reschedule_commitment' : 'schedule_commitment',
        title: proposalTitle,
        summary: `${title} ${card.dateConnector} ${endDate ? `${date}–${endDate}` : date} (${timeLabel})`,
        impactDetail: proposalImpactDetail,
        payload: {
          commitmentId: commitmentId ?? undefined,
          title,
          date,
          ...(endDate ? { endDate } : {}),
          ...(formattedStart ? { startTime: formattedStart } : { timeUnknown: true }),
          ...(formattedEnd ? { endTime: formattedEnd } : formattedStart ? { endTimeUnknown: true } : {}),
          category,
          priority,
          ...(canRescheduleWorkoutSession
            ? {
                rescheduleTodayWorkout: true,
                workoutSessionId: state.workout.id,
                previousWorkoutTime: state.workout.scheduledTime,
              }
            : {}),
          ...(blockedBySessionPermission
            ? {
                rescheduleTodayWorkout: false,
                sessionAdaptationBlockedByPermission: true,
                sessionAdaptationBlockedReason: sessionAuth?.reason,
              }
            : {}),
        },
        status: 'pending',
        createdAt: nowIso,
      };

      return {
        nextState: { ...state, proposals: [proposal, ...nextProposals] },
        result: {
          ok: true,
          humanLabel: 'Aguardando confirmação',
          summary: canRescheduleWorkoutSession
            ? `PROPOSTA PENDENTE (aguarda confirmação no card): salvar "${title}" na Agenda e remarcar a sessão oficial de hoje para ${formattedStart} (${date}, id: ${proposal.id}).`
            : blockedBySessionPermission
              ? `PROPOSTA PENDENTE DE SUGESTÃO (aguarda confirmação no card; sessão oficial bloqueada pelo Coach e mantida às ${state.workout.scheduledTime}): "${title}" em ${date} (${timeLabel}, id: ${proposal.id}).`
              : `PROPOSTA PENDENTE (ainda NÃO salva no Percurso; aguarda confirmação do usuário no card): "${title}" em ${date} (${timeLabel}, id: ${proposal.id}).`,
          proposalCreated: proposal,
          data: {
            proposalId: proposal.id,
            requiresUserConfirmation: true,
            appliedToState: false,
            executionStatus: 'pending_user_confirmation',
            mode,
            willRescheduleTodayWorkout: canRescheduleWorkoutSession,
            sessionAdaptationBlockedByPermission: blockedBySessionPermission,
          },
        },
      };
    },
  },
  {
    name: 'resolve_commitment_status',
    domain: 'core',
    permission: 'requires_consent',
    humanLabel: 'Compromisso encerrado',
    declaration: {
      name: 'resolve_commitment_status',
      description: 'Prepara o CARD de encerramento (concluido) ou de cancelamento (cancelado) de um compromisso do Percurso. Nada muda até o usuário confirmar o card; o encerramento descarta as condições temporárias vinculadas e preserva os fatos de segurança.',
      parameters: {
        type: Type.OBJECT,
        properties: {
          commitmentId: { type: Type.STRING, description: 'ID do compromisso.' },
          titleQuery: { type: Type.STRING, description: 'Trecho do título se não tiver ID.' },
          status: { type: Type.STRING, description: 'concluido ou cancelado.' },
        },
        required: ['status'],
      },
    },
    execute: (state, args) => {
      const targetStatus = asString(args.status);
      if (targetStatus !== 'concluido' && targetStatus !== 'cancelado') {
        return {
          nextState: state,
          result: { ok: false, summary: 'Status inválido', error: 'Use "concluido" ou "cancelado".' },
        };
      }
      const idQuery = asString(args.commitmentId);
      const titleQuery = asString(args.titleQuery);
      const matches = state.commitments.filter((c) => {
        if (idQuery && c.id === idQuery) return true;
        if (titleQuery && c.status === 'pendente' && normalizeText(c.title).includes(normalizeText(titleQuery))) {
          return true;
        }
        return false;
      });

      if (matches.length === 0) {
        return {
          nextState: state,
          result: {
            ok: false,
            summary: 'Compromisso não encontrado',
            error: 'Nenhum compromisso em aberto encontrado com esse ID ou título.',
          },
        };
      }
      if (!idQuery && matches.length > 1) {
        return {
          nextState: state,
          result: {
            ok: false,
            summary: 'Mais de um compromisso correspondente',
            error: `Existem ${matches.length} compromissos correspondentes (${matches.map((m) => `${m.id}: ${m.title}`).join(', ')}). Informe commitmentId exato.`,
          },
        };
      }

      const target = matches[0];
      const nowIso = new Date().toISOString();

      if (targetStatus === 'cancelado') {
        // FECHAMENTO (porta irmã da D1): cancelar por esta porta seguia
        // DIRETO para a cascata, sem card. Agora delega à porta única de
        // cancelamento, que cria o card — a cascata só roda na confirmação.
        return executeGutoCapability(state, 'cancel_or_reschedule_commitment', {
          commitmentIdOrTitle: target.id,
          action: 'cancel',
          reason: 'Cancelado via conversa com o GUTO',
        });
      }

      // FECHAMENTO (Contrato Floor Plan §06.4): 'concluido' pelo chat é
      // o ENCERRAMENTO composto — alteração material que vira CARD. A
      // confirmação executa closeCommitmentWithEffects via commitProposal:
      // o compromisso vira história, as condições temporárias vinculadas
      // são descartadas e os fatos de segurança são preservados.
      if (target.status !== 'pendente') {
        return {
          nextState: state,
          result: {
            ok: false,
            summary: 'Compromisso já resolvido',
            error: `"${target.title}" já está ${target.status}; não há encerramento a preparar.`,
          },
        };
      }
      const copy = getCommitmentCardCopy(state.settings.language);
      const proposalId = generateDeterministicId('prop');
      let proposalsState: GutoState = state;
      for (const p of state.proposals) {
        if (p.status === 'pending' && p.type === 'close_commitment' && p.payload.commitmentId === target.id) {
          proposalsState = rejectProposal(
            proposalsState,
            p.id,
            'Substituída por card de encerramento atualizado.',
            proposalId,
            'superseded',
          );
        }
      }
      const closeSummary = `Encerrar "${target.title}" (${target.date}): o compromisso vira história no Percurso, as condições temporárias vinculadas a ele são descartadas e a rotina habitual volta a governar. Fatos de segurança não são apagados.`;
      const proposal: PendingProposal = {
        id: proposalId,
        type: 'close_commitment',
        title: `${copy.closePrefix}"${target.title}"`,
        summary: closeSummary,
        impactDetail: closeSummary,
        createdAt: nowIso,
        status: 'pending',
        payload: { commitmentId: target.id, title: target.title },
      };
      return {
        nextState: { ...proposalsState, proposals: [...proposalsState.proposals, proposal] },
        result: {
          ok: true,
          humanLabel: 'Card de encerramento criado',
          summary: `Preparei o card para encerrar "${target.title}". Nada foi encerrado ainda: confirme no card para concluir o compromisso e descartar as condições temporárias vinculadas.`,
          data: {
            commitmentId: target.id,
            title: target.title,
            status: target.status,
            proposalId,
            proposalCreated: true,
            appliedToState: false,
          },
        },
      };
    },
  },
  {
    name: 'unlock_capabilities',
    domain: 'core',
    permission: 'read',
    humanLabel: 'Capacidades ativadas',
    declaration: {
      name: 'unlock_capabilities',
      description: 'Ativa ferramentas extras sob demanda se precisar operar fora dos domínios atuais: "training", "nutrition" ou "meta" (clima, XP, metas/memória permanente).',
      parameters: {
        type: Type.OBJECT,
        properties: {
          domains: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
            description: 'Lista com um ou mais de: training, nutrition, meta.',
          },
        },
        required: ['domains'],
      },
    },
    execute: (state, args) => {
      const raw = Array.isArray(args.domains) ? args.domains : [];
      const valid = raw
        .map((d) => String(d).trim())
        .filter((d) => d === 'training' || d === 'nutrition' || d === 'meta');
      if (valid.length === 0) {
        return {
          nextState: state,
          result: {
            ok: false,
            summary: 'Domínio inválido',
            error: 'Informe ao menos um domínio válido: training, nutrition ou meta.',
          },
        };
      }
      return {
        nextState: state,
        result: {
          ok: true,
          humanLabel: 'Domínios carregados',
          summary: `Ferramentas dos domínios [${valid.join(', ')}] desbloqueadas para a próxima rodada.`,
          data: { unlockedDomains: valid },
        },
      };
    },
  },

  // =========================================================================
  // DOMAIN: TRAINING
  // =========================================================================
  {
    name: 'get_workout_context',
    domain: 'training',
    permission: 'read',
    humanLabel: 'Treino consultado',
    declaration: {
      name: 'get_workout_context',
      description: 'Contexto de treino unificado. view=today (padrão): treino oficial de hoje e riscos biomecânicos. view=week: plano semanal oficial. view=progression: avalia a progressão de um exercício executado (campos de progressão obrigatórios). date (YYYY-MM-DD, opcional): consulta endereçada a uma data passada — devolve a sessão daquela data no histórico oficial e o feedback de exercício daquele dia; sem registro, a ausência é explícita (nunca devolve os dados de hoje).',
      parameters: {
        type: Type.OBJECT,
        properties: {
          view: { type: Type.STRING, enum: ['today', 'week', 'progression'], description: 'Qual leitura de treino executar.' },
          date: { type: Type.STRING, description: 'Data YYYY-MM-DD da sessão a consultar no histórico (ex.: a terça passada). Omitir para hoje.' },
          exerciseName: { type: Type.STRING, description: 'Progressão: nome do exercício executado.' },
          repRangeLow: { type: Type.NUMBER, description: 'Progressão: limite inferior da faixa alvo de repetições.' },
          repRangeHigh: { type: Type.NUMBER, description: 'Progressão: limite superior da faixa alvo de repetições.' },
          difficulty: { type: Type.STRING, description: 'Progressão: FACIL, BOA, PESADA ou DOR.' },
          cause: { type: Type.STRING, description: 'Progressão: se PESADA, training ou user_state.' },
          pain: { type: Type.BOOLEAN, description: 'Progressão: houve dor articular preocupante.' },
          painRegion: { type: Type.STRING, description: 'Progressão: região da dor, se houver.' },
          isLowerBody: { type: Type.BOOLEAN, description: 'Progressão: exercício de membros inferiores.' },
          sets: { type: Type.ARRAY, items: { type: Type.OBJECT, properties: {} }, description: 'Progressão: séries executadas.' },
        },
      },
    },
    execute: (state, args, runtime) => {
      // Fusão (Est.1): visões absorvidas delegam aos executores preservados.
      if (args?.view === 'week') {
        return executeGutoCapability(state, 'get_weekly_plan', {}, runtime);
      }
      if (args?.view === 'progression') {
        return executeGutoCapability(state, 'evaluate_exercise_progression', args, runtime);
      }
      // FLOORPLAN-D2 (decisão do fundador, 16/12/2026): consulta endereçada
      // por data — "a remada de terça" lê a sessão DAQUELA data no histórico
      // oficial + o feedback registrado naquele dia. Sem registro, a ausência
      // é explícita; nunca devolve os dados de hoje no lugar.
      const requestedDate = asString(args?.date);
      if (requestedDate && requestedDate !== state.activeDate) {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(requestedDate)) {
          return {
            nextState: state,
            result: { ok: false, summary: 'Data inválida', error: 'Use date no formato YYYY-MM-DD.' },
          };
        }
        const historyEntry = state.workoutHistory.find((h) => h.date === requestedDate) ?? null;
        const dayFeedback = (state.exerciseFeedbackHistory ?? []).filter((f) => f.date === requestedDate);
        const dayMission = (state.dailyMissions ?? []).find((m) => m.operationalDay === requestedDate) ?? null;
        const missionData = dayMission ? { type: dayMission.type, status: dayMission.status, xpDelta: dayMission.xpDelta ?? 0 } : null;
        if (!historyEntry && dayFeedback.length === 0) {
          return {
            nextState: state,
            result: {
              ok: true,
              humanLabel: 'Treino consultado',
              summary: `Sem registro de treino em ${requestedDate}: nenhuma sessão foi registrada nessa data.`,
              data: {
                outcomeKind: 'read_only',
                date: requestedDate,
                found: false,
                session: null,
                feedback: [],
                mission: missionData,
              },
            },
          };
        }
        return {
          nextState: state,
          result: {
            ok: true,
            humanLabel: 'Treino consultado',
            summary: historyEntry
              ? `Em ${requestedDate}: "${historyEntry.title}" (${historyEntry.status}, ${historyEntry.durationMin} min${historyEntry.adapted ? ', sessão adaptada' : ''}). ${dayFeedback.length} feedback(s) de exercício registrado(s) nesse dia.`
              : `Em ${requestedDate}: sem sessão no histórico, mas ${dayFeedback.length} feedback(s) de exercício registrado(s).`,
            data: {
              outcomeKind: 'read_only',
              date: requestedDate,
              found: true,
              session: historyEntry
                ? {
                    id: historyEntry.id,
                    title: historyEntry.title,
                    status: historyEntry.status,
                    durationMin: historyEntry.durationMin,
                    baseDurationMin: historyEntry.baseDurationMin,
                    adapted: historyEntry.adapted,
                    adaptationSummary: historyEntry.adaptationSummary ?? null,
                    completedSets: historyEntry.completedSets,
                    totalSets: historyEntry.totalSets,
                    tonnageKg: historyEntry.tonnageKg,
                  }
                : null,
              feedback: dayFeedback.map((f) => ({
                exerciseName: f.exerciseName,
                difficulty: f.difficulty,
                cause: f.cause,
                pain: f.pain,
                painRegion: f.painRegion ?? null,
                sourceSessionId: f.sourceSessionId ?? null,
                provenanceStatus: f.provenanceStatus ?? null,
                sets: f.sets.map((set) => ({
                  setNumber: set.setNumber,
                  loadKg: set.loadKg,
                  reps: set.reps,
                  completed: set.completed,
                })),
              })),
              mission: missionData,
            },
          },
        };
      }

      const summary = calculateWorkoutSummary(state.workout);
      const activeExercise =
        state.workout.exercises.find((e) => e.id === state.workout.activeExerciseId) ??
        state.workout.exercises.find((e) => e.sets.some((s) => !s.completed)) ??
        state.workout.exercises[0] ??
        null;
      const official = projectOfficialWorkoutStatus(state);
      const limitations = collectActivePhysicalLimitations(state);
      const sessionRisks = scanSessionBiomechanicalRisks(state.workout.exercises, limitations);

      return {
        nextState: state,
        result: {
          ok: true,
          humanLabel: 'Treino consultado',
          summary: `${official.title} (${official.minutes} min): ${official.status}.`,
          data: {
            title: state.workout.title,
            focus: state.workout.focus,
            objective: state.workout.objective,
            status: official.status,
            reason: official.reason,
            scheduledTime: official.time,
            durationMin: state.workout.durationMin,
            baseDurationMin: state.workout.baseDurationMin,
            gymEnvironment: state.settings.gymEnvironment,
            activeLimitations: limitations,
            sessionBiomechanicalRisks: sessionRisks,
            activeExercise: activeExercise
              ? {
                  id: activeExercise.id,
                  kbId: activeExercise.kbId,
                  name: activeExercise.name,
                  equipment: activeExercise.equipment,
                  nextPendingSet: activeExercise.sets.find((s) => !s.completed) ?? activeExercise.sets[0],
                }
              : null,
            summary,
            exercises: state.workout.exercises.map((ex) => ({
              id: ex.id,
              kbId: ex.kbId,
              name: ex.name,
              muscleGroup: ex.muscleGroup,
              equipment: ex.equipment,
              completedSets: ex.sets.filter((s) => s.completed).length,
              totalSets: ex.sets.length,
              typicalWeightKg: ex.sets[0]?.weightKg ?? 0,
            })),
          },
        },
      };
    },
  },
  {
    name: 'find_exercise_alternatives',
    domain: 'training',
    permission: 'read',
    humanLabel: 'Alternativas verificadas',
    declaration: {
      name: 'find_exercise_alternatives',
      description: 'Busca substitutos compatíveis e checa riscos na sessão inteira frente a equipamento ocupado/dor.',
      parameters: {
        type: Type.OBJECT,
        properties: {
          mode: { type: Type.STRING, enum: ['alternatives', 'catalog'], description: 'alternatives (padrão): substitutos para um exercício da sessão. catalog: busca livre no catálogo de exercícios (query/muscleGroup/location/avoidPainRegion/limit).' },
          sourceExerciseName: { type: Type.STRING, description: 'Exercício a substituir (default: ativo).' },
          unavailableEquipment: { type: Type.STRING, description: 'barra, halteres, maquina, cabo, peso_corporal ou banco.' },
          extraLimitation: { type: Type.STRING, description: 'Limitação relatada agora.' },
          query: { type: Type.STRING, description: 'Catálogo: nome, apelido ou padrão de movimento buscado.' },
          muscleGroup: { type: Type.STRING, description: 'Catálogo: grupo muscular (chest, back, shoulders, quads, hamstrings, glutes, calves, biceps, triceps, core).' },
          location: { type: Type.STRING, description: 'Catálogo: ambiente gym, home ou park.' },
          avoidPainRegion: { type: Type.STRING, description: 'Catálogo: região articular a proteger (shoulder, knee, lower_back, wrist, elbow, hip, ankle).' },
          limit: { type: Type.NUMBER, description: 'Catálogo: máximo de exercícios retornados (padrão 8).' },
        },
      },
    },
    execute: (state, args, runtime) => {
      // Fusão (Est.1): mode=catalog delega ao executor preservado do catálogo.
      if (args?.mode === 'catalog') {
        return executeGutoCapability(state, 'lookup_exercise_catalog', args, runtime);
      }
      const lang = state.settings.language;
      const activeEx =
        state.workout.exercises.find((e) => e.id === state.workout.activeExerciseId) ??
        state.workout.exercises.find((e) => e.sets.some((s) => !s.completed)) ??
        state.workout.exercises[0];

      const sourceName = asString(args.sourceExerciseName) ?? activeEx?.name ?? '';
      if (!sourceName) {
        return {
          nextState: state,
          result: { ok: false, summary: 'Nenhum exercício informado', error: 'Informe o exercício.' },
        };
      }

      const matchedInSession = state.workout.exercises.find((ex) =>
        normalizeText(ex.name).includes(normalizeText(sourceName)),
      );
      const currentWeightKg =
        matchedInSession?.sets.find((s) => !s.completed)?.weightKg ??
        matchedInSession?.sets[0]?.weightKg;

      const unavailableRaw = asString(args.unavailableEquipment);
      const unavailableList: EquipmentType[] = [];
      if (unavailableRaw && VALID_EQUIPMENTS.includes(unavailableRaw as EquipmentType)) {
        unavailableList.push(unavailableRaw as EquipmentType);
      }

      const activeLimitations = [
        ...getActiveMemories(state, {
          category: 'limitacao',
          includeNeedsFollowUp: true,
        }).map((m) => m.content),
        ...getActiveOperationalFacts(state.operationalFacts, state.activeDate)
          .filter((f) => f.factType === 'PHYSICAL_CONSTRAINT')
          .map((f) => f.summary),
      ];
      const extraLim = asString(args.extraLimitation);
      if (extraLim) activeLimitations.push(extraLim);

      // Match against the 89-exercise trilingual catalog across PT/IT/EN names & aliases
      const normSource = normalizeText(sourceName);
      const findCatalogByText = (text: string) => {
        const needle = normalizeText(text);
        if (!needle) return null;
        return (
          ValidatedExerciseCatalog.find((ex) => {
            const names = [
              ex.namesByLanguage['pt-BR'],
              ex.namesByLanguage['it-IT'],
              ex.namesByLanguage['en-US'],
              ...(ex.aliasesByLanguage['pt-BR'] ?? []),
              ...(ex.aliasesByLanguage['it-IT'] ?? []),
              ...(ex.aliasesByLanguage['en-US'] ?? []),
            ].map(normalizeText);
            return names.some((n) => n === needle || n.includes(needle) || needle.includes(n));
          }) ?? null
        );
      };

      const catalogSource = findCatalogByText(sourceName);
      const kbSourceQuery = catalogSource?.namesByLanguage['pt-BR'] ?? sourceName;

      const lookup = findCompatibleExerciseAlternatives({
        sourceExerciseName: kbSourceQuery,
        currentWeightKg,
        objective: state.workout.objective,
        unavailableEquipment: unavailableList,
        limitationsText: activeLimitations,
      });

      const sessionRisks = scanSessionBiomechanicalRisks(
        state.workout.exercises,
        activeLimitations,
      );

      const limitationTextJoined = normalizeText(activeLimitations.join(' '));
      const userBodyRegion =
        limitationTextJoined.includes('ombro') || limitationTextJoined.includes('spall') || limitationTextJoined.includes('shoulder')
          ? 'ombro'
          : limitationTextJoined.includes('joelho') || limitationTextJoined.includes('ginocchi') || limitationTextJoined.includes('knee')
            ? 'joelho'
            : limitationTextJoined.includes('lombar') || limitationTextJoined.includes('schien') || limitationTextJoined.includes('lower back')
              ? 'lombar'
              : limitationTextJoined.includes('punho') || limitationTextJoined.includes('pols') || limitationTextJoined.includes('wrist')
                ? 'punho'
                : undefined;

      // Localize legacy KB alternatives via trilingual catalog; prefer trilingual catalog substitutes
      // whenever user language is non-Portuguese so Italian/English never leak Portuguese names.
      let localizedAlternatives: Array<Record<string, unknown>> = [];

      if (catalogSource) {
        const safeCatalogSubIds = suggestExerciseSubstitutes(catalogSource.id, {
          userBodyRegion,
        }).slice(0, 5);
        localizedAlternatives = safeCatalogSubIds
          .map((id) => getCatalogById(id))
          .filter((sub): sub is NonNullable<typeof sub> => Boolean(sub))
          .map((sub) => {
            const kbMatch = lookup.alternatives.find(
              (a) => normalizeText(a.name) === normalizeText(sub.namesByLanguage['pt-BR']),
            );
            return {
              kbId: sub.id,
              name: getExerciseName(sub.id, lang),
              muscleGroup: sub.muscleGroup,
              movementPattern: sub.movementPattern,
              equipment: sub.equipment,
              suggestedWeightKg: kbMatch?.suggestedWeightKg ?? currentWeightKg,
              riskTags: getExerciseRiskTags(sub),
              stimulusPreserved: true,
            };
          });
      }

      if (localizedAlternatives.length === 0) {
        localizedAlternatives = lookup.alternatives
          .map((alt) => {
            const catMatch = findCatalogByText(alt.name);
            if (!catMatch && lang !== 'pt-BR') {
              return null;
            }
            return {
              ...alt,
              kbId: catMatch?.id ?? alt.kbId,
              name: catMatch ? getExerciseName(catMatch.id, lang) : alt.name,
            };
          })
          .filter((item): item is NonNullable<typeof item> => item !== null);
      }

      // Final fallback from 89-exercise catalog filtered by safety + muscle keywords (e.g. "petto" / "chest")
      if (localizedAlternatives.length === 0) {
        const muscleHint =
          normSource.includes('pett') || normSource.includes('chest') || normSource.includes('peit') || normSource.includes('panca')
            ? 'peito'
            : normSource.includes('dors') || normSource.includes('back') || normSource.includes('cost')
              ? 'costas'
              : normSource.includes('gamb') || normSource.includes('quad') || normSource.includes('leg') || normSource.includes('squat')
                ? 'pernas'
                : normSource.includes('spall') || normSource.includes('should') || normSource.includes('ombr')
                  ? 'ombro'
                  : undefined;
        const poolIds = ValidatedExerciseCatalog.filter((e) => !muscleHint || e.muscleGroup === muscleHint).map((e) => e.id);
        const safeIds = filterExercisesBySafety(poolIds, { userBodyRegion }).slice(0, 5);
        localizedAlternatives = safeIds
          .map((id) => getCatalogById(id))
          .filter((e): e is NonNullable<typeof e> => Boolean(e))
          .map((sub) => ({
            kbId: sub.id,
            name: getExerciseName(sub.id, lang),
            muscleGroup: sub.muscleGroup,
            movementPattern: sub.movementPattern,
            equipment: sub.equipment,
            riskTags: getExerciseRiskTags(sub),
            stimulusPreserved: true,
          }));
      }

      const localizedSourceName = catalogSource ? getExerciseName(catalogSource.id, lang) : sourceName;

      return {
        nextState: state,
        result: {
          ok: localizedAlternatives.length > 0,
          humanLabel: 'Alternativas verificadas',
          summary:
            localizedAlternatives.length > 0
              ? `${localizedAlternatives.length} alternativas seguras (${lang}) para "${localizedSourceName}".`
              : `Nenhuma alternativa compatível para "${localizedSourceName}".`,
          error:
            localizedAlternatives.length === 0
              ? 'Nenhuma alternativa segura disponível na base para essas restrições.'
              : undefined,
          data: {
            outcomeKind: 'read_only',
            appliedToState: false,
            sessionId: state.workout.id,
            sessionDate: state.workout.date,
            sourceExerciseId: matchedInSession?.id ?? activeEx?.id ?? null,
            language: lang,
            sourceExercise: localizedSourceName,
            activeLimitationFlags: lookup.activeLimitationFlags,
            activeLimitations,
            alternatives: localizedAlternatives,
            sessionBiomechanicalRisks: sessionRisks,
          },
        },
      };
    },
  },
  {
    name: 'adapt_today_workout',
    domain: 'training',
    permission: 'requires_consent',
    humanLabel: 'Adaptação do treino de hoje (card)',
    declaration: {
      name: 'adapt_today_workout',
      description: 'Prepara a adaptação APENAS do treino de hoje (tempo e/ou troca de exercício), ou de uma sessão oportunista segura (opportunistic=true) em dia de hidratação/descanso, e apresenta CARD de confirmação: a sessão oficial só muda quando o usuário confirmar o card. A ficha semanal nunca é alterada e não há XP extra.',
      parameters: {
        type: Type.OBJECT,
        properties: {
          availableMinutes: { type: Type.NUMBER, description: 'Minutos disponíveis (15 a 120).' },
          replaceExerciseName: { type: Type.STRING, description: 'Exercício atual a trocar.' },
          replacementKbIdOrName: { type: Type.STRING, description: 'kbId ou nome da alternativa.' },
          suggestedWeightKg: { type: Type.NUMBER, description: 'Opcional: ajuste dentro dos limites seguros.' },
          opportunistic: { type: Type.BOOLEAN, description: 'true somente para criar sessão oportunista segura em dia de hidratação/descanso (+0 XP extra, preserva missão oficial).' },
          sourceDayOfWeek: { type: Type.NUMBER, description: 'Opcional (0-6): dia do plano semanal usado como base na sessão oportunista.' },
          reason: { type: Type.STRING, description: 'Motivo objetivo da adaptação (ex: só 20 min hoje, equipamento ocupado, desconforto no ombro).' },
          temporaryEnvironment: { type: Type.STRING, description: 'Ambiente TEMPORÁRIO de hoje (ex.: "academia do hotel, só halteres"). Vale só para esta sessão — NUNCA altera o ambiente habitual do perfil.' },
        },
      },
    },
    execute: (state, args) => {
      const physicalReadiness = evaluatePhysicalReadinessStatus(state);
      const isCorrectiveExerciseSwap =
        Boolean(asString(args.replaceExerciseName)) && Boolean(asString(args.replacementKbIdOrName));
      if (
        physicalReadiness.status === 'pending_confirmation' ||
        (physicalReadiness.status === 'paused_for_safety' && !isCorrectiveExerciseSwap)
      ) {
        return {
          nextState: state,
          result: {
            ok: false,
            humanLabel:
              physicalReadiness.status === 'paused_for_safety'
                ? 'Treino pausado por segurança'
                : 'Confirmação física pendente',
            summary:
              physicalReadiness.reason ??
              'Confirme condições físicas no chat antes de adaptar ou iniciar o treino.',
            error: physicalReadiness.reason ?? 'Confirmação física pendente.',
            data: {
              appliedToState: false,
              requiresPhysicalReadinessConfirmation:
                physicalReadiness.status === 'pending_confirmation',
              pausedForSafety: physicalReadiness.status === 'paused_for_safety',
              unsafeExercises: physicalReadiness.unsafeExercises,
            },
          },
        };
      }
      if (state.workout.status === 'descanso' || state.workout.exercises.length === 0) {
        if (args.opportunistic === true) {
          const availableMin = asNumber(args.availableMinutes) ?? undefined;
          const sourceDowNum = asNumber(args.sourceDayOfWeek);
          const sourceDayOfWeek =
            sourceDowNum !== null && sourceDowNum >= 0 && sourceDowNum <= 6
              ? (Math.round(sourceDowNum) as DayOfWeekIndex)
              : undefined;
          const opp = createOpportunisticWorkoutSession(state, {
            sourceDayOfWeek,
            availableMinutes: availableMin,
            reason: asString(args.reason) ?? undefined,
            temporaryEnvironment: asString(args.temporaryEnvironment) ?? undefined,
          });
          if (!opp.ok) {
            return {
              nextState: state,
              result: {
                ok: false,
                humanLabel: 'Sessão oportunista bloqueada',
                summary: opp.error ?? 'Não foi possível criar sessão oportunista.',
                error: opp.error,
                data: { appliedToState: false, opportunistic: true },
              },
            };
          }
          // FLOORPLAN-CARDS (decisão do fundador, 16/12/2026): criar sessão
          // oportunista também é alteração material da sessão de hoje — vira
          // CARD; sessão e nota na missão só se aplicam na confirmação.
          const oppWorkout = opp.nextState.workout;
          const beforeMission = (state.dailyMissions ?? []).find((m) => m.operationalDay === state.activeDate);
          const afterMission = (opp.nextState.dailyMissions ?? []).find((m) => m.operationalDay === state.activeDate);
          const beforeNotes = new Set(beforeMission?.opportunisticActivities ?? []);
          const newNote = (afterMission?.opportunisticActivities ?? []).find((n) => !beforeNotes.has(n));
          const oppProposalId = generateDeterministicId('prop');
          let oppProposalsState = state;
          for (const p of state.proposals.filter(
            (p) => p.status === 'pending' && p.type === 'adapt_today_workout' && p.payload.sessionDate === state.activeDate,
          )) {
            oppProposalsState = rejectProposal(
              oppProposalsState,
              p.id,
              'Substituída por nova proposta de adaptação da sessão de hoje.',
              oppProposalId,
              'superseded',
            );
          }
          const oppProposal: PendingProposal = {
            id: oppProposalId,
            type: 'adapt_today_workout',
            title: 'Sessão oportunista de hoje',
            summary: `Criar "${oppWorkout.title}" (${oppWorkout.durationMin} min) hoje, preservando a missão oficial do dia.`,
            impactDetail: 'A sessão só é criada depois da sua confirmação. A missão oficial do dia não muda e não há XP extra.',
            payload: {
              sessionDate: state.activeDate,
              workout: oppWorkout,
              changes: [`sessão oportunista "${oppWorkout.title}" (${oppWorkout.durationMin} min)`],
              baseTitle: state.workout.title,
              opportunistic: true,
              ...(newNote ? { opportunisticNote: newNote } : {}),
              ...(() => {
                const materialized = (opp.nextState.dailyMissions ?? []).find(
                  (m) => m.operationalDay === state.activeDate,
                );
                return materialized ? { opportunisticMission: materialized } : {};
              })(),
              ...(asString(args.temporaryEnvironment) ? { temporaryEnvironment: asString(args.temporaryEnvironment) } : {}),
            },
            status: 'pending',
            createdAt: new Date().toISOString(),
            originSource: 'chat',
          };
          return {
            nextState: { ...oppProposalsState, proposals: [oppProposal, ...oppProposalsState.proposals] },
            result: {
              ok: true,
              humanLabel: 'Aguardando confirmação',
              summary: `PROPOSTA PENDENTE (aguarda confirmação no card): sessão oportunista "${oppWorkout.title}" (${oppWorkout.durationMin} min) — ainda NÃO criada. A missão oficial do dia segue preservada.`,
              proposalCreated: oppProposal,
              xpAwarded: 0,
              data: {
                outcomeKind: 'pending_proposal',
                appliedToState: false,
                requiresUserConfirmation: true,
                executionStatus: 'pending_user_confirmation',
                proposalId: oppProposal.id,
                opportunistic: true,
                sessionId: oppWorkout.id,
                exerciseCount: oppWorkout.exercises.length,
                durationMin: oppWorkout.durationMin,
                officialMissionType: resolveOfficialDailyMission(state).type,
                xpDelta: 0,
                preservesOriginalWeeklyPlan: true,
                environmentScope: asString(args.temporaryEnvironment) ? 'temporary' : 'habitual',
                habitualEnvironment: state.activation.calibration.trainingLocation,
              },
            },
          };
        }
        return {
          nextState: state,
          result: {
            ok: false,
            humanLabel: 'Sem sessão executável hoje',
            summary:
              'Hoje é dia de descanso ou não há exercícios executáveis na sessão atual para adaptar ou substituir.',
            error:
              'Não é possível adaptar duração nem substituir exercícios em uma sessão de descanso ou sem exercícios definidos.',
            data: {
              appliedToState: false,
              verifiedWorkoutStatus: state.workout.status,
              verifiedExerciseCount: state.workout.exercises.length,
            },
          },
        };
      }

      if (state.workout.status === 'concluido') {
        return {
          nextState: state,
          result: {
            ok: false,
            humanLabel: 'Sessão já concluída',
            summary:
              'A sessão de hoje já foi concluída e registrada; adaptação não altera o histórico sem correção explícita do desfecho.',
            error:
              'Não é possível adaptar duração nem substituir exercícios em uma sessão concluída. Nada foi alterado.',
            data: {
              appliedToState: false,
              verifiedWorkoutStatus: state.workout.status,
              verifiedExerciseCount: state.workout.exercises.length,
            },
          },
        };
      }

      const sessionAuth = authorizePrescriptionChange({
        state,
        domain: 'workout',
        changeKind: 'session_adaptation',
        actor: { role: 'student' },
      });
      if (!sessionAuth.allowed) {
        return {
          nextState: state,
          result: {
            ok: false,
            humanLabel: 'Adaptação bloqueada pelo Coach',
            summary: `${sessionAuth.reason} A sessão de hoje não foi alterada; posso negociar uma alternativa ou preparar uma proposta para o Coach.`,
            error: sessionAuth.reason,
            data: {
              outcomeKind: 'failed',
              appliedToState: false,
              blockedByCoachAuthority: true,
              code: sessionAuth.code,
              canPrepareCoachProposal: true,
              sessionId: state.workout.id,
              durationMin: state.workout.durationMin,
            },
          },
        };
      }

      const availableMinutes = asNumber(args.availableMinutes);
      const replacementKbIdOrName = asString(args.replacementKbIdOrName);
      const replaceExerciseName = asString(args.replaceExerciseName) ?? undefined;
      const suggestedWeightKg = asNumber(args.suggestedWeightKg) ?? undefined;

      const activeLimitations = Array.from(
        new Set([
          ...getActiveMemories(state, {
            category: 'limitacao',
            includeNeedsFollowUp: true,
          }).map((m) => m.content),
          ...getActiveOperationalFacts(state.operationalFacts, state.activeDate, {
            factType: 'PHYSICAL_CONSTRAINT',
          }).map((f) => f.summary || f.canonicalKey),
        ]),
      );

      let nextWorkout = state.workout;
      const changes: string[] = [];
      let replacedExerciseId: string | undefined;
      let replacedExerciseName: string | undefined;
      let activeReplacementName: string | undefined;
      let activeReplacementCatalogId: string | undefined;
      let activeReplacementVideoUrl: string | undefined;
      let appliedSwapWeightKg: number | undefined;
      let loadRequiresManualAdjustment = false;
      let sourceEquipment: string | undefined;
      let equipmentConflictNames: string[] = [];
      let replacementEquipment: string | undefined;

      if (availableMinutes !== null) {
        if (availableMinutes < 15 || availableMinutes > 120) {
          return {
            nextState: state,
            result: {
              ok: false,
              summary: 'Tempo inválido',
              error: 'Informe entre 15 e 120 minutos disponíveis para adaptar o treino de hoje.',
              data: { outcomeKind: 'failed', appliedToState: false },
            },
          };
        }
        nextWorkout = adaptWorkoutForMinutes(nextWorkout, availableMinutes);
        changes.push(`duração ajustada para ${nextWorkout.durationMin} min`);
      }

      if (replacementKbIdOrName) {
        const swap = swapWorkoutExercise(nextWorkout, {
          targetExerciseQuery: replaceExerciseName,
          replacementKbIdOrName,
          suggestedWeightKg,
          hasPain: activeLimitations.length > 0,
          language: state.settings.language,
        });
        if (!swap.ok) {
          return {
            nextState: state,
            result: {
              ok: false,
              summary: 'Substituição de exercício recusada',
              error: swap.error,
              data: { outcomeKind: 'failed', appliedToState: false },
            },
          };
        }
        nextWorkout = swap.nextWorkout;
        replacedExerciseId = swap.originalExerciseId;
        replacedExerciseName = swap.replacedName;
        activeReplacementName = swap.replacementName;
        const swappedEx = nextWorkout.exercises.find(
          (e) => (replacedExerciseId && e.id === replacedExerciseId) || e.name === swap.replacementName,
        );
        activeReplacementCatalogId = swap.replacementCatalogId ?? swappedEx?.catalogId;
        const catalogEntry = activeReplacementCatalogId
          ? getCatalogById(activeReplacementCatalogId)
          : null;
        activeReplacementVideoUrl = swap.replacementVideoUrl ?? catalogEntry?.videoUrl;
        appliedSwapWeightKg = swap.appliedWeightKg ?? swappedEx?.sets[0]?.weightKg ?? 0;
        loadRequiresManualAdjustment = Boolean(swap.loadRequiresManualAdjustment);
        sourceEquipment = swap.sourceEquipment;
        replacementEquipment = swap.replacementEquipment;
        changes.push(
          loadRequiresManualAdjustment
            ? `"${swap.replacedName}" trocado por "${swap.replacementName}" (carga não definida automaticamente na troca de equipamento — ajuste na sessão ou revisão profissional)`
            : `"${swap.replacedName}" trocado por "${swap.replacementName}" (${appliedSwapWeightKg} kg)`,
        );
      }

      // FIN-1 (vistoria longitudinal sobre 48869ad): a disponibilidade de
      // equipamentos existia na geração do plano e na confirmação semanal,
      // mas NÃO neste caminho — reduzir 40→15 min mantinha exercícios com
      // halteres e barra fora do ambiente declarado. A disponibilidade vale
      // também para a sessão atual, adaptações temporárias e substituições.
      // Autoridade profissional preservada: sessão prescrita por Coach não
      // é reescrita em silêncio — o conflito é reportado nos dados para
      // negociação/proposta, como nos demais caminhos de autoridade.
      // FIX-C: ambiente temporário de hoje (hotel, viagem) vale só para esta
      // adaptação — a disponibilidade é derivada dele SEM tocar no ambiente
      // habitual (calibration.trainingLocation permanece o de origem).
      const temporaryEnvironment = asString(args.temporaryEnvironment) ?? undefined;
      const environmentText = temporaryEnvironment ?? state.activation.calibration.trainingLocation;
      const availability = deriveEquipmentAvailability(environmentText);
      if (availability.mode !== 'unrestricted') {
        if (state.workout.prescribedBy === 'coach') {
          equipmentConflictNames = findEquipmentConflicts(nextWorkout.exercises, availability).map((e) => e.name);
        } else {
          if (
            replacementKbIdOrName &&
            replacementEquipment &&
            !equipmentAllowedForAvailability(replacementEquipment, availability)
          ) {
            return {
              nextState: state,
              result: {
                ok: false,
                summary: 'Substituição fora do ambiente declarado',
                error: `O exercício substituto usa ${replacementEquipment}, que não faz parte do ambiente declarado (${environmentText}). Escolha um substituto executável nesse ambiente ou revise o ambiente no perfil.`,
                data: { outcomeKind: 'failed', appliedToState: false, equipmentConflict: replacementEquipment },
              },
            };
          }
          const beforeIds = nextWorkout.exercises.map((e) => `${e.id}:${e.equipment ?? ''}`).join('|');
          const enforcedExercises = enforceEquipmentAvailability(nextWorkout.exercises, availability, state.settings.language);
          const afterIds = enforcedExercises.map((e) => `${e.id}:${e.equipment ?? ''}`).join('|');
          if (enforcedExercises.length === 0) {
            return {
              nextState: state,
              result: {
                ok: false,
                summary: 'Sem exercício executável no ambiente declarado',
                error: `Nenhum exercício da sessão de hoje é executável no ambiente declarado (${environmentText}). A sessão não foi adaptada.`,
                data: { outcomeKind: 'failed', appliedToState: false },
              },
            };
          }
          if (afterIds !== beforeIds) {
            nextWorkout = { ...nextWorkout, exercises: enforcedExercises };
            changes.push('exercícios fora do ambiente declarado substituídos por equivalentes executáveis');
          }
        }
      }

      if (changes.length === 0) {
        return {
          nextState: state,
          result: {
            ok: false,
            summary: 'Nenhuma adaptação informada',
            error: 'Informe minutos disponíveis e/ou exercício substituto compatível.',
            data: { outcomeKind: 'failed', appliedToState: false },
          },
        };
      }

      // Adaptação operacional NÃO concede XP (evita XP farming ao repetir adaptações!)
      // Privacidade: o motivo livre do chat NUNCA vaza para o alerta técnico do Coach/Estúdio.
      const reason = asString(args.reason);
      const finalWorkout = {
        ...nextWorkout,
        adaptationReason: changes.join(' e '),
      };
      const summary = `Sessão de hoje adaptada: ${changes.join(' e ')}.`;
      // FLOORPLAN-CARDS (decisão do fundador, 16/12/2026): a adaptação
      // calculada vira CARD (proposta adapt_today_workout com a sessão exata).
      // A sessão oficial, o alerta ao Coach e a auditoria só acontecem na
      // confirmação, via commitProposal — com revalidação de dia, identidade
      // da sessão, autoridade profissional e ambiente.
      const remainingRisks = scanSessionBiomechanicalRisks(
        finalWorkout.exercises,
        activeLimitations,
      );
      const adaptProposalId = generateDeterministicId('prop');
      let adaptProposalsState = state;
      for (const p of state.proposals.filter(
        (p) => p.status === 'pending' && p.type === 'adapt_today_workout' && p.payload.sessionDate === state.activeDate,
      )) {
        adaptProposalsState = rejectProposal(
          adaptProposalsState,
          p.id,
          'Substituída por nova proposta de adaptação da sessão de hoje.',
          adaptProposalId,
          'superseded',
        );
      }
      const adaptProposal: PendingProposal = {
        id: adaptProposalId,
        type: 'adapt_today_workout',
        title: 'Adaptar treino de hoje',
        summary,
        impactDetail: 'A sessão de hoje só muda depois da sua confirmação. A ficha semanal não é alterada.',
        payload: {
          sessionDate: state.activeDate,
          workout: finalWorkout,
          changes,
          baseTitle: state.workout.title,
          ...(temporaryEnvironment ? { temporaryEnvironment } : {}),
          environmentScope: temporaryEnvironment ? 'temporary' : 'habitual',
        },
        status: 'pending',
        createdAt: new Date().toISOString(),
        originSource: 'chat',
      };
      return {
        nextState: { ...adaptProposalsState, proposals: [adaptProposal, ...adaptProposalsState.proposals] },
        result: {
          ok: true,
          humanLabel: 'Aguardando confirmação',
          summary: `PROPOSTA PENDENTE (aguarda confirmação no card): ${summary} A sessão atual não foi alterada.`,
          proposalCreated: adaptProposal,
          xpAwarded: 0,
          data: {
            outcomeKind: 'pending_proposal',
            appliedToState: false,
            requiresUserConfirmation: true,
            executionStatus: 'pending_user_confirmation',
            proposalId: adaptProposal.id,
            sessionId: finalWorkout.id,
            sessionDate: finalWorkout.date,
            durationMin: finalWorkout.durationMin,
            baseDurationMin: finalWorkout.baseDurationMin,
            scheduledTime: finalWorkout.scheduledTime ?? null,
            status: finalWorkout.status,
            missionCompleted: false,
            xpDelta: 0,
            prescribedByCoach: finalWorkout.prescribedBy === 'coach',
            preservesOriginalWeeklyPlan: true,
            environmentScope: temporaryEnvironment ? 'temporary' : 'habitual',
            habitualEnvironment: state.activation.calibration.trainingLocation,
            coachAlertLogged: false,
            originalExerciseId: replacedExerciseId ?? null,
            replacedExercise: replacedExerciseName ?? null,
            activeReplacementExercise: activeReplacementName ?? null,
            activeReplacementCatalogId: activeReplacementCatalogId ?? null,
            activeReplacementVideoUrl: activeReplacementVideoUrl ?? null,
            hasValidOfficialVideo: Boolean(
              activeReplacementVideoUrl && activeReplacementVideoUrl.endsWith('.mp4'),
            ),
            appliedWeightKg: appliedSwapWeightKg ?? null,
            loadRequiresManualAdjustment,
            sourceEquipment: sourceEquipment ?? null,
            replacementEquipment: replacementEquipment ?? null,
            hasChatReason: Boolean(reason),
            otherRiskyExercisesInSession: remainingRisks,
            equipmentConflicts: equipmentConflictNames,
            exercises: finalWorkout.exercises.map((e) => ({
              id: e.id,
              name: e.name,
              kbId: e.kbId ?? null,
              catalogId: e.catalogId ?? null,
              sets: e.sets.length,
              weightKg: e.sets[0]?.weightKg ?? 0,
            })),
          },
        },
      };
    },
  },
  {
    name: 'get_weekly_plan',
    domain: 'training',
    permission: 'read',
    humanLabel: 'Plano semanal consultado',
    declaration: {
      name: 'get_weekly_plan',
      description:
        'Lê o plano semanal oficial de 7 dias (Dom–Sáb), se foi prescrito por Coach, qual é o dia da semana hoje, os próximos dias da semana e o histórico recente de treinos executados/perdidos.',
      parameters: { type: Type.OBJECT, properties: {} },
    },
    execute: (state) => {
      const todayDow = getDayOfWeekIndex(state.activeDate);
      const todayName = getLocalizedWeekdayNameByIndex(todayDow, state.settings.language);
      const remainingDaysThisWeek = state.weeklyPlan.days.filter(
        (d) => d.dayOfWeek >= todayDow && !d.isRestDay,
      );
      const isCoachPlan = state.weeklyPlan.prescribedBy === 'coach';

      const duoCreatedAt = state.duoCreatedAt ?? state.activeDate;
      const daysTogether = Math.max(
        1,
        Math.round(
          (new Date(`${state.activeDate}T00:00:00Z`).getTime() -
            new Date(`${duoCreatedAt}T00:00:00Z`).getTime()) /
            86_400_000,
        ) + 1,
      );
      const completedHistory = state.workoutHistory.filter((h) => h.status === 'concluido');

      return {
        nextState: state,
        result: {
          ok: true,
          humanLabel: 'Plano semanal consultado',
          summary: `${state.weeklyPlan.sourceLabel} (${isCoachPlan ? `Coach ${state.weeklyPlan.coachName ?? ''}` : 'base calibrada'}). Hoje é ${todayName} (dia ${daysTogether} da Dupla; ${completedHistory.length} treino(s) concluído(s) no histórico real).`,
          data: {
            activeDate: state.activeDate,
            duoCreatedAt,
            daysTogether,
            hasAnyCompletedWorkouts: completedHistory.length > 0,
            completedWorkoutsCount: completedHistory.length,
            completedDatesInHistory: completedHistory.map((h) => h.date),
            todayDayOfWeek: todayDow,
            todayWeekdayName: todayName,
            planName: state.weeklyPlan.sourceLabel,
            prescribedByCoach: isCoachPlan,
            coachName:
              state.weeklyPlan.coachName ??
              state.access.linkedProfessionals.find((p) => p.role === 'treinador')?.name,
            organizationName: state.access.tenantName,
            updatedAt: state.weeklyPlan.updatedAt,
            days: state.weeklyPlan.days.map((d) => ({
              dayOfWeek: d.dayOfWeek,
              weekdayName: getLocalizedWeekdayNameByIndex(d.dayOfWeek, state.settings.language),
              title: d.title,
              focus: d.focus,
              durationMin: d.durationMin,
              isRestDay: d.isRestDay,
              exerciseCount: d.exercises.length,
              exercises: d.exercises.map((ex) => ex.name),
            })),
            remainingTrainingDaysCount: remainingDaysThisWeek.length,
            recentHistory: state.workoutHistory.slice(0, 7),
          },
        },
      };
    },
  },
  {
    name: 'propose_weekly_plan_adjustment',
    domain: 'training',
    permission: 'requires_consent',
    humanLabel: 'Proposta de ajuste semanal',
    declaration: {
      name: 'propose_weekly_plan_adjustment',
      description:
        'Cria Card de Confirmação para reorganizar dias do plano semanal (ex: mover treino de quarta para quinta às 19h em UM único card usando sourceDayOfWeek + dayOfWeek + timeWindow, ou ajustar um dia isolado). Nunca aplica antes da confirmação do usuário.',
      parameters: {
        type: Type.OBJECT,
        properties: {
          dayOfWeek: {
            type: Type.NUMBER,
            description: 'Dia da semana alvo (0=Dom, 1=Seg, 2=Ter, 3=Qua, 4=Qui, 5=Sex, 6=Sáb).',
          },
          sourceDayOfWeek: {
            type: Type.NUMBER,
            description: 'Opcional: dia de origem de onde o treino está sendo movido (0-6). Quando informado, move a sessão e libera o dia de origem como descanso em UM único card atômico.',
          },
          label: { type: Type.STRING, description: 'Título completo da sessão no dia alvo (ex: Treino B — Costas e Bíceps, Descanso).' },
          focus: { type: Type.STRING, description: 'Foco do dia.' },
          isRestDay: { type: Type.BOOLEAN, description: 'true para tornar o dia alvo descanso.' },
          durationMin: { type: Type.NUMBER, description: 'Duração planejada em minutos.' },
          timeWindow: { type: Type.STRING, description: 'Horário planejado (ex: 19:00) para aparecer claramente no card antes da confirmação.' },
          dependsOnCommitmentId: { type: Type.STRING, description: 'ID oficial do compromisso que causa esta proposta, se houver.' },
          dependsOnProposalId: { type: Type.STRING, description: 'ID do card pendente que causa esta proposta, se houver.' },
          supersedesProposalId: { type: Type.STRING, description: 'Opcional: ID exato de proposta pendente anterior que deve ser encerrada ao criar esta proposta corrigida.' },
          reason: { type: Type.STRING, description: 'Motivo da reorganização.' },
        },
        required: ['dayOfWeek', 'label'],
      },
    },
    execute: (state, args) => {
      const dowNum = asNumber(args.dayOfWeek);
      const rawLabel = asString(args.label);
      if (dowNum === null || dowNum < 0 || dowNum > 6 || !rawLabel) {
        return {
          nextState: state,
          result: {
            ok: false,
            summary: 'Parâmetros inválidos para ajuste semanal',
            error: 'Informe dayOfWeek (0 a 6) e label da sessão.',
          },
        };
      }
      const dow = Math.round(dowNum) as DayOfWeekIndex;
      const sourceDowNum = asNumber(args.sourceDayOfWeek);
      const sourceDow =
        sourceDowNum !== null && sourceDowNum >= 0 && sourceDowNum <= 6 && Math.round(sourceDowNum) !== dow
          ? (Math.round(sourceDowNum) as DayOfWeekIndex)
          : undefined;
      const weekdayName = getLocalizedWeekdayNameByIndex(dow, state.settings.language);
      const sourceWeekdayName =
        sourceDow !== undefined
          ? getLocalizedWeekdayNameByIndex(sourceDow, state.settings.language)
          : undefined;
      const sourceDay = sourceDow !== undefined ? state.weeklyPlan.days.find((d) => d.dayOfWeek === sourceDow) : undefined;
      const existingDay = state.weeklyPlan.days.find((d) => d.dayOfWeek === dow);
      const isRestDay = Boolean(args.isRestDay);
      const rawTimeWindow = asString(args.timeWindow);
      const normalizedTimeWindow = normalizeTimeWindowToHHMM(rawTimeWindow);
      const timeWindow = normalizedTimeWindow ?? rawTimeWindow ?? undefined;

      // Não criar proposta de dia de treino sem sessão executável válida nem copiar treino arbitrário.
      if (!isRestDay) {
        const hasSourceExercises = Boolean(sourceDay && sourceDay.exercises.length > 0);
        const hasExistingExercises = Boolean(existingDay && existingDay.exercises.length > 0);
        if (!hasSourceExercises && !hasExistingExercises) {
          return {
            nextState: state,
            result: {
              ok: false,
              humanLabel: 'Sessão executável necessária',
              summary: `Não há sessão executável definida para ${weekdayName} sem indicar um dia de origem com treino.`,
              error: `Não é possível agendar um dia de treino sem exercícios em ${weekdayName} nem copiar um treino aleatório. Informe sourceDayOfWeek de um dia com sessão executável no plano semanal.`,
              data: {
                appliedToState: false,
                requiresSourceDayOfWeek: true,
                targetDayOfWeek: dow,
              },
            },
          };
        }
      }

      const resolvedTitle =
        !isRestDay && sourceDay && !sourceDay.isRestDay && normalizeText(rawLabel) === 'treino'
          ? sourceDay.title
          : rawLabel;
      const focus =
        asString(args.focus) ??
        (isRestDay ? 'Recuperação' : sourceDay?.focus ?? resolvedTitle);
      const durationMin = Math.max(
        0,
        Math.min(
          120,
          Math.round(
            asNumber(args.durationMin) ??
              (isRestDay ? 0 : sourceDay?.durationMin || existingDay?.durationMin || 45),
          ),
        ),
      );
      const reason = asString(args.reason) ?? 'Reorganização semanal combinada com a Dupla.';

      const dayUpdates: Array<{
        dayOfWeek: DayOfWeekIndex;
        title: string;
        focus: string;
        isRestDay: boolean;
        durationMin: number;
        scheduledTime?: string;
        copyExercisesFromDayOfWeek?: DayOfWeekIndex;
      }> = [
        {
          dayOfWeek: dow,
          title: resolvedTitle,
          focus,
          isRestDay,
          durationMin,
          ...(normalizedTimeWindow && !isRestDay ? { scheduledTime: normalizedTimeWindow } : {}),
          ...(sourceDow !== undefined && !isRestDay ? { copyExercisesFromDayOfWeek: sourceDow } : {}),
        },
      ];
      if (sourceDow !== undefined && !isRestDay) {
        dayUpdates.push({
          dayOfWeek: sourceDow,
          title: 'Descanso',
          focus: 'Recuperação',
          isRestDay: true,
          durationMin: 0,
        });
      }

      const coachNote =
        state.weeklyPlan.prescribedBy === 'coach'
          ? ` (Prescrição original do ${state.weeklyPlan.coachName ?? 'Coach'} será sinalizada no painel.)`
          : '';
      const timeSuffix = timeWindow ? ` às ${timeWindow}` : '';

      const nowIso = new Date().toISOString();
      const supersedesProposalId = asString(args.supersedesProposalId);
      const newProposalId = generateDeterministicId('prop');
      const baseProposals = supersedesProposalId
        ? rejectProposal(state, supersedesProposalId, `Substituída por proposta semanal corrigida (${resolvedTitle}).`, newProposalId, 'superseded').proposals
        : state.proposals;
      const resolvedDepCommitmentId = asString(args.dependsOnCommitmentId) ?? undefined;
      const resolvedDepProposalId = asString(args.dependsOnProposalId) ?? undefined;
      if ((resolvedDepCommitmentId && !state.commitments.some((c) => c.id === resolvedDepCommitmentId && c.status !== 'cancelado'))
        || (resolvedDepProposalId && !baseProposals.some((p) => p.id === resolvedDepProposalId && p.status === 'pending'))) {
        return { nextState: state, result: { ok: false, summary: 'Dependência indisponível', error: 'Informe o ID oficial de um compromisso ativo ou card pendente.' } };
      }

      const proposal: PendingProposal = {
        id: newProposalId,
        type: 'update_weekly_plan',
        title:
          sourceWeekdayName && !isRestDay
            ? `Mover ${resolvedTitle}: ${sourceWeekdayName} → ${weekdayName}${timeSuffix}`
            : `Ajustar ${weekdayName}${timeSuffix}: ${resolvedTitle}`,
        summary:
          sourceWeekdayName && !isRestDay
            ? `Mover "${sourceDay?.title ?? resolvedTitle}" de ${sourceWeekdayName} para ${weekdayName}${timeSuffix} (${durationMin} min) e deixar ${sourceWeekdayName} como Descanso.`
            : `${weekdayName}${timeSuffix}: "${existingDay?.title ?? 'Sessão'}" -> "${resolvedTitle}" (${isRestDay ? 'Descanso' : `${durationMin} min`}).`,
        impactDetail: `${reason}${coachNote} Só altera o plano semanal se você confirmar.`,
        payload: {
          dayUpdates,
          timeWindow,
          sourceDayOfWeek: sourceDow,
          targetDayOfWeek: dow,
          sessionTitle: resolvedTitle,
          reason,
          ...(resolvedDepCommitmentId ? { commitmentId: resolvedDepCommitmentId } : {}),
          ...(resolvedDepProposalId ? { dependsOnProposalId: resolvedDepProposalId } : {}),
        },
        ...(resolvedDepCommitmentId ? { dependsOnCommitmentId: resolvedDepCommitmentId } : {}),
        ...(resolvedDepProposalId ? { dependsOnProposalId: resolvedDepProposalId } : {}),
        originSource: 'chat',
        proposalVersion: 1,
        status: 'pending',
        createdAt: nowIso,
      };

      return {
        nextState: { ...state, proposals: [proposal, ...baseProposals] },
        result: {
          ok: true,
          humanLabel: 'Aguardando confirmação',
          summary: `PROPOSTA PENDENTE (ainda NÃO aplicada ao plano semanal; aguarda confirmação do usuário no card): ${proposal.summary}`,
          proposalCreated: proposal,
          data: {
            proposalId: proposal.id,
            requiresUserConfirmation: true,
            appliedToState: false,
            executionStatus: 'pending_user_confirmation',
            targetDayOfWeek: dow,
            sourceDayOfWeek: sourceDow ?? null,
            timeWindow: timeWindow ?? null,
            sessionTitle: resolvedTitle,
          },
        },
      };
    },
  },
  {
    name: 'complete_today_workout',
    domain: 'training',
    permission: 'safe_autonomous',
    humanLabel: 'Treino concluído',
    declaration: {
      name: 'complete_today_workout',
      description:
        'Finaliza e valida o treino de hoje SOMENTE quando a pessoa declarou explicitamente que concluiu o treino (integral ou adaptado), exigindo outcome explícito e citação literal da declaração do usuário neste turno (userDeclarationQuote). Se a pessoa fez apenas parte ou interrompeu sem concluir, informe outcome="partial", "interrupted" ou "not_done" (0 XP).',
      parameters: {
        type: Type.OBJECT,
        properties: {
          outcome: {
            type: Type.STRING,
            description:
              'OBRIGATÓRIO: completed, interrupted_adapted, partial, interrupted ou not_done. NUNCA inventar completed quando o usuário não concluiu.',
          },
          userDeclarationQuote: {
            type: Type.STRING,
            description:
              'Trecho literal (cláusula completa) da mensagem do usuário neste turno que declara a conclusão do treino.',
          },
          declarationType: {
            type: Type.STRING,
            description:
              'explicit_completion quando o usuário declarou claramente conclusão; partial_report, interrupted_report ou not_done_report caso contrário.',
          },
          note: {
            type: Type.STRING,
            description: 'Observação curta do desfecho real.',
          },
        },
        required: ['outcome'],
      },
    },
    execute: (state, args, runtime) => {
      const physicalReadiness = evaluatePhysicalReadinessStatus(state);
      if (physicalReadiness.status === 'pending_confirmation') {
        return {
          nextState: state,
          result: {
            ok: false,
            xpAwarded: 0,
            summary: physicalReadiness.reason ?? 'Confirme condições físicas antes de liberar o treino.',
            error: physicalReadiness.reason ?? 'Confirmação física pendente.',
          },
        };
      }
      if (state.workout.status === 'descanso' || state.workout.exercises.length === 0) {
        return {
          nextState: state,
          result: {
            ok: false,
            xpAwarded: 0,
            summary: 'Hoje é dia de descanso',
            error: 'Não há treino ativo planejado para hoje.',
          },
        };
      }

      const rawOutcome = asString(args.outcome);
      const outcome =
        rawOutcome === 'completed' ||
        rawOutcome === 'interrupted_adapted' ||
        rawOutcome === 'partial' ||
        rawOutcome === 'interrupted' ||
        rawOutcome === 'not_done'
          ? rawOutcome
          : 'unknown';
      const note = asString(args.note) ?? undefined;

      const auth = authorizeMissionCompletion({
        outcome,
        authority:
          runtime?.confirmationSource === 'ui_confirmation'
            ? { kind: 'ui_confirmation' }
            : {
                kind: 'model_turn',
                mode: runtime?.mode ?? 'chat',
                turnUserMessage: runtime?.userMessage ?? '',
                userDeclarationQuote: asString(args.userDeclarationQuote) ?? undefined,
                declarationType: asString(args.declarationType) ?? undefined,
              },
      });

      if (!auth.allowed) {
        return {
          nextState: state,
          result: {
            ok: false,
            humanLabel: 'Conclusão não autorizada',
            summary: auth.reason ?? 'Conclusão de treino não autorizada sem declaração explícita do usuário.',
            error: auth.reason ?? 'Conclusão de treino bloqueada pela autoridade de domínio.',
            xpAwarded: 0,
            data: {
              requiresExplicitUserConfirmation: Boolean(auth.requiresExplicitUserConfirmation),
              xpAwarded: 0,
              xpTotal: state.xpTotal,
            },
          },
        };
      }

      if (outcome === 'partial' || outcome === 'interrupted' || outcome === 'not_done') {
        const missionRes = completeOfficialDailyMission(state, {
          type: 'WORKOUT',
          outcome,
          note,
        });
        const nextState = appendDecisionAudit(missionRes.nextState, {
          toolName: 'complete_today_workout',
          humanLabel: 'Desfecho real registrado',
          summary: `Treino registrado honestamente como "${outcome}" (+0 XP; sessão não concluída).`,
          ok: true,
          timestamp: new Date().toISOString(),
          xpAwarded: 0,
        });
        return {
          nextState,
          result: {
            ok: true,
            humanLabel: 'Desfecho real registrado',
            summary: `Treino registrado como ${outcome} (+0 XP, sem concluir a sessão).`,
            xpAwarded: 0,
            data: {
              outcome,
              mission: missionRes.mission,
              xpAwarded: 0,
              xpTotal: nextState.xpTotal,
            },
          },
        };
      }

      const stateForFinalize: GutoState =
        outcome === 'interrupted_adapted' && state.workout.status !== 'adaptado'
          ? {
              ...state,
              workout: {
                ...state.workout,
                status: 'adaptado',
                adaptationReason:
                  state.workout.adaptationReason ?? note ?? 'Sessão adaptada concluída pelo usuário',
              },
            }
          : state;

      const res = finalizeWorkoutSession(stateForFinalize, {
        adapted: outcome === 'interrupted_adapted',
      });
      return {
        nextState: res.nextState,
        result: {
          ok: true,
          humanLabel: 'Treino validado',
          summary: res.alreadyValidated
            ? 'Treino de hoje já estava validado.'
            : `Treino "${state.workout.title}" concluído e validado (+${res.xpAwarded} XP).`,
          xpAwarded: res.xpAwarded,
          data: {
            alreadyValidated: res.alreadyValidated,
            outcome,
            xpAwarded: res.xpAwarded,
            xpTotal: res.nextState.xpTotal,
            stage: calculateEvolutionStage(res.nextState.xpTotal),
          },
        },
      };
    },
  },

  // =========================================================================
  // DOMAIN: NUTRITION
  // =========================================================================
  {
    name: 'get_nutrition_plan',
    domain: 'nutrition',
    permission: 'read',
    humanLabel: 'Dieta consultada',
    declaration: {
      name: 'get_nutrition_plan',
      description: 'Lê plano alimentar oficial (refeições, alimentos, gramas), status de segurança alimentar, consumo de hoje, metas e restrições.',
      parameters: {
        type: Type.OBJECT,
        properties: {
          view: { type: Type.STRING, enum: ['hydration', 'diet'], description: 'hydration: só água; diet: dieta oficial e segurança.' },
          mealCategory: { type: Type.STRING, description: 'cafe, almoco, lanche, jantar ou pos_treino.' },
          date: { type: Type.STRING, description: 'Data da consulta (AAAA-MM-DD). Omitir = hoje. Use a data que o usuário pediu (ex.: ontem, segunda passada) — a leitura respeita essa data.' },
        },
      },
    },
    execute: (state, args) => {
      const cat = asString(args.mealCategory) as MealCategory | null;
      // FIX-A (auditoria sobre 4ed9f37): a leitura ignorava a data pedida e
      // sempre consultava o dia atual. A data solicitada manda na leitura:
      // resumo, água e refeições registradas são os DAQUELA data.
      const requestedDate = asString(args.date);
      const targetDate =
        requestedDate && /^\d{4}-\d{2}-\d{2}$/.test(requestedDate) ? requestedDate : state.activeDate;
      const summary = calculateNutritionSummary(state, targetDate);
      if (args.view === 'hydration') return {
        nextState: state,
        result: { ok: true, summary: 'Hidratação consultada', data: { view: 'hydration', date: targetDate, waterMl: summary.waterMl, goalMl: state.settings.waterMl } },
      };
      const dietSafety = evaluateDietPlanSafetyStatus(state);
      const slots = cat
        ? state.dietPlan.slots.filter((s) => s.category === cat)
        : state.dietPlan.slots;
      const restrictions = Array.from(
        new Set([
          ...getActiveMemories(state, { category: 'restricao' }).map((m) => m.content),
          ...getActiveOperationalFacts(state.operationalFacts, state.activeDate)
            .filter(
              (f) => f.factType === 'FOOD_CONSTRAINT' || f.factType === 'FOOD_EXCLUSION',
            )
            .map((f) => f.summary || f.canonicalKey),
          ...collectAllConfirmedFoodExclusions(state),
        ]),
      );

      if (dietSafety.suspended) {
        return {
          nextState: state,
          result: {
            ok: true,
            humanLabel: 'Dieta suspensa por segurança',
            summary:
              dietSafety.reason ??
              'Prescrição alimentar oficial suspensa por segurança alimentar. NÃO recomendar as refeições bloqueadas.',
            data: {
              usableAsRecommendation: false,
              dietSafetyStatus: 'suspended',
              safetyBlocked: true,
              safetyConflictReason: dietSafety.reason,
              requiresProfessionalReview: dietSafety.requiresProfessionalReview,
              isProfessionalProtected: dietSafety.isProfessionalProtected,
              canOfferSafeAlternatives: dietSafety.canOfferSafeAlternatives,
              violations: dietSafety.violations,
              pendingClarifications: dietSafety.pendingClarifications,
              sourceLabel: state.dietPlan.sourceLabel,
              authorName: state.dietPlan.authorName ?? null,
              modality: dietSafety.modality,
              dailyGoals: {
                calories: state.settings.dailyCalories,
                proteinGrams: state.settings.proteinGrams,
                carbsGrams: state.settings.carbsGrams,
                fatGrams: state.settings.fatGrams,
                waterMl: state.settings.waterMl,
              },
              consumedToday: summary,
            date: targetDate,
            consumed: summary,
              activeRestrictions: restrictions,
              officialPlanSlots: [],
              suspendedPrescriptionArchive: {
                readOnly: true,
                warning:
                  'PRESCRIÇÃO SUSPENSA POR SEGURANÇA ALIMENTAR — registro histórico preservado apenas para consulta/auditoria. NUNCA recomendar estes alimentos como plano ativo.',
                slots,
              },
              loggedMealsToday: state.meals.filter((m) => m.date === state.activeDate),
            loggedMeals: state.meals.filter((m) => m.date === targetDate),
            },
          },
        };
      }

      return {
        nextState: state,
        result: {
          ok: true,
          humanLabel: 'Dieta consultada',
          summary: `Dieta consultada (${summary.calories}/${state.settings.dailyCalories} kcal ${targetDate === state.activeDate ? 'hoje' : `em ${targetDate}`}).`,
          data: {
            usableAsRecommendation: true,
            dietSafetyStatus: 'active',
            safetyBlocked: false,
            requiresProfessionalReview: false,
            sourceLabel: state.dietPlan.sourceLabel,
            authorName: state.dietPlan.authorName ?? null,
            modality: dietSafety.modality,
            dailyGoals: {
              calories: state.settings.dailyCalories,
              proteinGrams: state.settings.proteinGrams,
              carbsGrams: state.settings.carbsGrams,
              fatGrams: state.settings.fatGrams,
              waterMl: state.settings.waterMl,
            },
            consumedToday: summary,
            date: targetDate,
            consumed: summary,
            activeRestrictions: restrictions,
            officialPlanSlots: slots,
            loggedMealsToday: state.meals.filter((m) => m.date === state.activeDate),
            loggedMeals: state.meals.filter((m) => m.date === targetDate),
          },
        },
      };
    },
  },
  {
    name: 'calculate_food_substitution',
    domain: 'nutrition',
    permission: 'read',
    humanLabel: 'Equivalência calculada',
    declaration: {
      name: 'calculate_food_substitution',
      description: 'Calcula troca nutricional usando SEMPRE os gramas oficiais do plano do usuário (quando presente no plano). Retorna deltas reais de kcal/macros. Respeita rigorosamente o bloqueio de segurança alimentar e alergias. NÃO altera a dieta.',
      parameters: {
        type: Type.OBJECT,
        properties: {
          originalFood: { type: Type.STRING, description: 'Alimento do plano (ex: arroz branco cozido).' },
          substituteFood: { type: Type.STRING, description: 'Substituto (ex: polenta cozida).' },
          mealCategory: { type: Type.STRING, description: 'cafe, almoco, lanche ou jantar.' },
          offPlanGrams: { type: Type.NUMBER, description: 'Somente se o alimento NÃO existir no plano oficial.' },
        },
        required: ['originalFood', 'substituteFood'],
      },
    },
    execute: (state, args) => {
      const originalFood = asString(args.originalFood);
      const substituteFood = asString(args.substituteFood);
      if (!originalFood || !substituteFood) {
        return {
          nextState: state,
          result: {
            ok: false,
            summary: 'Parâmetros insuficientes',
            error: 'Informe alimento original e substituto.',
          },
        };
      }

      const dietSafety = evaluateDietPlanSafetyStatus(state);
      if (dietSafety.pendingClarifications.length > 0) {
        return {
          nextState: state,
          result: {
            ok: false,
            humanLabel: 'Esclarecimento alimentar pendente',
            summary: `Restrição alimentar pendente de esclarecimento (${dietSafety.pendingClarifications.map((p) => p.rawText).join(', ')}) antes de sugerir substituições.`,
            error: `Bloqueio de segurança alimentar: esclareça primeiro com o usuário (${dietSafety.pendingClarifications.map((p) => p.rawText).join(', ')}).`,
            data: {
              safetyBlocked: true,
              dietSafetyStatus: 'suspended',
              pendingClarifications: dietSafety.pendingClarifications,
            },
          },
        };
      }

      const confirmedExclusions = collectAllConfirmedFoodExclusions(state);
      if (confirmedExclusions.length > 0) {
        const normSubQuery = normalizeText(substituteFood);
        const unifiedSubMatch = UNIFIED_FOOD_CATALOG.find(
          (f) =>
            normalizeText(f.id) === normSubQuery ||
            Object.values(f.namesByLanguage).some((n) => normalizeText(n) === normSubQuery) ||
            f.aliases.some((a) => normalizeText(a) === normSubQuery),
        );
        const tableSubMatch = lookupFoodInTable(substituteFood);
        const resolvedFoodKey = unifiedSubMatch?.id ?? tableSubMatch?.key ?? normSubQuery;
        const subSafetyCheck = validateDietPlanAgainstRestrictions(
          [
            {
              category: 'almoco',
              label: 'Substituição proposta',
              targetTime: '12:00',
              items: [
                {
                  id: 'sub-check-item',
                  foodKey: resolvedFoodKey,
                  name: substituteFood,
                  grams: 100,
                  calories: 100,
                  proteinGrams: 10,
                  carbsGrams: 10,
                  fatGrams: 2,
                },
              ],
            },
          ],
          confirmedExclusions,
        );
        if (!subSafetyCheck.valid) {
          return {
            nextState: state,
            result: {
              ok: false,
              humanLabel: 'Substituição bloqueada por segurança',
              summary: `Substituto "${substituteFood}" bloqueado por conflito com restrição alimentar ativa (${subSafetyCheck.violations.map((v) => v.restrictedToken).join(', ')}).`,
              error: `Segurança alimentar: "${substituteFood}" conflita com restrição ativa no perfil (${subSafetyCheck.violations.map((v) => v.restrictedToken).join(', ')}). Escolha outra opção segura.`,
              data: {
                safetyBlocked: true,
                violations: subSafetyCheck.violations,
              },
            },
          };
        }
      }

      if (dietSafety.suspended && dietSafety.isProfessionalProtected) {
        return {
          nextState: state,
          result: {
            ok: false,
            humanLabel: 'Prescrição profissional suspensa',
            summary:
              dietSafety.reason ??
              'A dieta profissional está suspensa por segurança alimentar e aguarda revisão do profissional.',
            error:
              'Prescrição alimentar profissional suspensa por conflito com restrição ativa. Não realizar substituições sobre a prescrição bloqueada sem revisão profissional.',
            data: {
              safetyBlocked: true,
              usableAsRecommendation: false,
              dietSafetyStatus: 'suspended',
              requiresProfessionalReview: true,
              violations: dietSafety.violations,
            },
          },
        };
      }

      // AUTORIDADE DO APP: Busca SEMPRE os gramas oficiais no plano alimentar antes de aceitar qualquer número do modelo!
      const mealCat = asString(args.mealCategory);
      const orderedSlots = mealCat
        ? [
            ...state.dietPlan.slots.filter((s) => s.category === mealCat),
            ...state.dietPlan.slots.filter((s) => s.category !== mealCat),
          ]
        : state.dietPlan.slots;

      const canonicalFood = lookupFoodInTable(originalFood);
      let officialItem: { name: string; grams: number; slotCategory: MealCategory } | null = null;
      for (const slot of orderedSlots) {
        const found = slot.items.find(
          (item) =>
            normalizeText(item.name).includes(normalizeText(originalFood)) ||
            normalizeText(originalFood).includes(normalizeText(item.name)) ||
            (canonicalFood && item.foodKey === canonicalFood.key),
        );
        if (found) {
          officialItem = { name: found.name, grams: found.grams, slotCategory: slot.category };
          break;
        }
      }

      const modelProvidedGrams = asNumber(args.originalGrams) ?? asNumber(args.offPlanGrams);
      const authoritativeGrams = officialItem ? officialItem.grams : modelProvidedGrams;
      const sourceOfGrams = officialItem ? 'official_diet_plan' : 'off_plan_parameter';

      if (authoritativeGrams === null || authoritativeGrams <= 0) {
        return {
          nextState: state,
          result: {
            ok: false,
            summary: 'Quantidade original não encontrada',
            error: `Não encontrei "${originalFood}" no plano oficial. Informe offPlanGrams se for item fora do plano.`,
          },
        };
      }

      const activeFoodRestrictions = [
        ...getActiveMemories(state, { category: 'restricao' }).map((m) => m.content),
        ...getActiveOperationalFacts(state.operationalFacts, state.activeDate)
          .filter(
            (f) => f.factType === 'FOOD_CONSTRAINT' || f.factType === 'FOOD_EXCLUSION',
          )
          .map((f) => `${f.canonicalKey} ${f.summary ?? ''}`.trim()),
        ...confirmedExclusions,
      ];
      const lactoseRestricted = activeFoodRestrictions.some((text) =>
        normalizeText(text).includes('lactose'),
      );
      const normalizedSub = normalizeText(substituteFood);
      const matchedExclusion = activeFoodRestrictions.find((text) => {
        const norm = normalizeText(text);
        return normalizedSub.length >= 3 && (norm.includes(normalizedSub) || normalizedSub.split(/\s+/).some((tok) => tok.length >= 4 && norm.includes(tok)));
      });

      const calc = calculateFoodSubstitution({
        originalFoodQuery: officialItem?.name ?? originalFood,
        originalGrams: authoritativeGrams,
        substituteFoodQuery: substituteFood,
        lactoseRestricted,
      });

      const isPrescriptionSuspended = dietSafety.suspended;
      const recommendationMode = isPrescriptionSuspended
        ? 'safe_verifiable_alternative_only'
        : 'active_prescription_substitution';

      return {
        nextState: state,
        result: {
          ok: calc.ok,
          humanLabel: isPrescriptionSuspended
            ? 'Alternativa segura verificável (prescrição suspensa)'
            : 'Equivalência calculada',
          summary:
            calc.ok && calc.original && calc.substitute
              ? isPrescriptionSuspended
                ? `Prescrição oficial suspensa por segurança; como alternativa isolada verificada contra suas restrições ativas, ${calc.original.grams}g de ${calc.original.name} equivalem a ~${calc.substitute.grams}g de ${calc.substitute.name}. ${calc.honestEquivalenceNote ?? ''}`
                : `${calc.original.grams}g de ${calc.original.name} -> ~${calc.substitute.grams}g de ${calc.substitute.name}. ${calc.honestEquivalenceNote ?? ''}`
              : calc.error ?? 'Não foi possível calcular a substituição.',
          error: calc.error,
          data: {
            ...calc,
            dietSafetyStatus: isPrescriptionSuspended ? 'suspended' : 'active',
            recommendationMode,
            verifiedSafeAgainstRestrictions: true,
            usableAsActivePrescriptionRecommendation: !isPrescriptionSuspended,
            ...(isPrescriptionSuspended
              ? {
                  suspendedPrescriptionNotice:
                    'A prescrição alimentar oficial está suspensa por segurança. Este cálculo oferece apenas uma alternativa isolada verificada contra as restrições ativas, sem recomendar o plano suspenso.',
                }
              : {}),
            sourceOfGrams,
            officialSlotCategory: officialItem?.slotCategory,
            ...(matchedExclusion
              ? {
                  restrictionConflictWarning: `Atenção: o perfil ativo registra restrição/exclusão relacionada ("${matchedExclusion}"). Avise o usuário antes de confirmar esta troca.`,
                }
              : {}),
            ...(officialItem &&
            modelProvidedGrams !== null &&
            Math.round(modelProvidedGrams) !== officialItem.grams
              ? {
                  ignoredModelGrams: modelProvidedGrams,
                  authorityNote: `O aplicativo usou os ${officialItem.grams}g oficiais do plano (ignorando ${modelProvidedGrams}g enviados pelo modelo).`,
                }
              : {}),
          },
        },
      };
    },
  },
  {
    name: 'log_daily_intake',
    domain: 'nutrition',
    permission: 'safe_autonomous',
    humanLabel: 'Consumo registrado',
    declaration: {
      name: 'log_daily_intake',
      description: 'Registra água ou refeição realmente consumida hoje no diário (NUNCA altera dieta oficial).',
      parameters: {
        type: Type.OBJECT,
        properties: {
          waterMl: { type: Type.NUMBER, description: 'Água em ml (50 a 3000).' },
          mealName: { type: Type.STRING, description: 'Descrição da refeição consumida.' },
          mealCategory: { type: Type.STRING, description: 'cafe, almoco, lanche, jantar ou pos_treino.' },
          calories: { type: Type.NUMBER, description: 'Calorias (0 a 3500).' },
          proteinGrams: { type: Type.NUMBER, description: 'Proteína em g.' },
          carbsGrams: { type: Type.NUMBER, description: 'Carboidratos em g.' },
          fatGrams: { type: Type.NUMBER, description: 'Gorduras em g.' },
          isTemporarySubstitution: { type: Type.BOOLEAN, description: 'true se substituição pontual.' },
        },
      },
    },
    execute: (state, args) => {
      const waterMl = asNumber(args.waterMl);
      const mealName = asString(args.mealName);
      let working = state;
      const parts: string[] = [];
      let totalXp = 0;

      if (waterMl !== null) {
        if (waterMl <= 0 || waterMl > 3000) {
          return {
            nextState: state,
            result: { ok: false, summary: 'Volume de água inválido', error: 'Informe entre 1 e 3000 ml por registro.' },
          };
        }
        const curr = working.waterByDate[working.activeDate] ?? 0;
        const nextWater = Math.min(12000, Math.round(curr + waterMl));
        working = {
          ...working,
          waterByDate: { ...working.waterByDate, [working.activeDate]: nextWater },
        };
        parts.push(`+${Math.round(waterMl)} ml de água (${nextWater} ml hoje)`);
      }

      if (mealName) {
        const cal = asNumber(args.calories);
        if (cal === null || cal < 0 || cal > 3500) {
          return {
            nextState: state,
            result: {
              ok: false,
              summary: 'Calorias inválidas',
              error: 'Calorias da refeição devem estar entre 0 e 3500 kcal.',
            },
          };
        }
        const catRaw = asString(args.mealCategory) as MealCategory | null;
        const category: MealCategory =
          catRaw && VALID_MEAL_CATEGORIES.includes(catRaw) ? catRaw : 'lanche';

        const now = new Date();
        const entry: MealEntry = {
          id: generateDeterministicId('meal'),
          date: working.activeDate,
          time: `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`,
          name: mealName,
          category,
          calories: Math.round(cal),
          proteinGrams: Math.max(0, Math.min(250, Math.round(asNumber(args.proteinGrams) ?? 0))),
          carbsGrams: Math.max(0, Math.min(400, Math.round(asNumber(args.carbsGrams) ?? 0))),
          fatGrams: Math.max(0, Math.min(200, Math.round(asNumber(args.fatGrams) ?? 0))),
          source: 'guto',
          isTemporarySubstitution: Boolean(args.isTemporarySubstitution),
        };
        working = { ...working, meals: [...working.meals, entry] };
        parts.push(`refeição "${entry.name}" (${entry.calories} kcal)`);
      }

      if (parts.length === 0) {
        return {
          nextState: state,
          result: {
            ok: false,
            summary: 'Nenhum consumo informado',
            error: 'Informe água ou refeição válida.',
          },
        };
      }

      const summary = `Registrado hoje: ${parts.join(' e ')}.`;
      working = appendDecisionAudit(working, {
        toolName: 'log_daily_intake',
        humanLabel: 'Consumo registrado',
        summary,
        ok: true,
        timestamp: new Date().toISOString(),
        xpAwarded: 0,
      });

      return {
        nextState: working,
        result: {
          ok: true,
          humanLabel: 'Consumo registrado',
          summary,
          xpAwarded: 0,
          data: { nutritionSummary: calculateNutritionSummary(working) },
        },
      };
    },
  },
  {
    name: 'propose_official_diet_change',
    domain: 'nutrition',
    permission: 'requires_consent',
    humanLabel: 'Proposta de alteração na dieta',
    declaration: {
      name: 'propose_official_diet_change',
      description: 'Dieta oficial unificada. action=swap (padrão): Card de Confirmação para trocar PERMANENTEMENTE um item do plano (gramas calculados e validados pelo app; exige mealCategory/originalFood/substituteFood). action=rebalance: recalcula o saldo do resto do dia após refeição fora do plano (extraPlannedCalories/extraPlannedProteinGrams). action=optimize: solver gera o plano diário completo ou reorganiza o resto do dia (mode + extraConsumed*).',
      parameters: {
        type: Type.OBJECT,
        properties: {
          action: { type: Type.STRING, enum: ['swap', 'rebalance', 'optimize'], description: 'Qual operação de dieta executar.' },
          mealCategory: { type: Type.STRING, description: 'swap: cafe, almoco, lanche ou jantar.' },
          originalFood: { type: Type.STRING, description: 'swap: alimento atual na dieta oficial.' },
          substituteFood: { type: Type.STRING, description: 'swap: novo alimento da tabela.' },
          substituteGrams: { type: Type.NUMBER, description: 'swap opcional: se informado, passa por validação fisiológica estrita.' },
          mode: { type: Type.STRING, description: 'optimize: rebalance_remaining_day ou full_day_plan.' },
          extraConsumedCalories: { type: Type.NUMBER, description: 'optimize: calorias de refeição fora do plano ainda não registrada.' },
          extraConsumedProtein: { type: Type.NUMBER, description: 'optimize: proteína (g) dessa refeição.' },
          extraConsumedCarbs: { type: Type.NUMBER, description: 'optimize: carboidratos (g) dessa refeição.' },
          extraConsumedFat: { type: Type.NUMBER, description: 'optimize: gordura (g) dessa refeição.' },
          extraExclusions: { type: Type.ARRAY, items: { type: Type.STRING }, description: 'optimize: alimentos a excluir do plano gerado.' },
          extraPlannedCalories: { type: Type.NUMBER, description: 'rebalance: calorias estimadas da refeição fora do plano.' },
          extraPlannedProteinGrams: { type: Type.NUMBER, description: 'rebalance: proteína estimada da refeição fora do plano.' },
        },
      },
    },
    executeAsync: async (state, args, runtime) => {
      // Fusão (Est.1): optimize/rebalance delegam aos executores preservados.
      const dietAction = asString(args.action) ?? 'swap';
      if (dietAction === 'optimize') {
        return executeGutoCapabilityAsync(state, 'optimize_nutrition_plan', args, runtime);
      }
      if (dietAction === 'rebalance') {
        return executeGutoCapabilityAsync(state, 'rebalance_remaining_day_nutrition', args, runtime);
      }
      return executeGutoCapability(state, 'propose_official_diet_change', args, runtime);
    },
    execute: (state, args) => {
      const dietActionSync = asString(args.action) ?? 'swap';
      if (dietActionSync === 'rebalance' || dietActionSync === 'optimize') {
        return {
          nextState: state,
          result: {
            ok: false,
            summary:
              'propose_official_diet_change (rebalance/optimize) requer execução assíncrona (executeGutoCapabilityAsync).',
            error: 'Use executeGutoCapabilityAsync para as ações rebalance/optimize da dieta.',
          },
        };
      }
      const mealCategory = asString(args.mealCategory) as MealCategory | null;
      const originalFood = asString(args.originalFood);
      const substituteFood = asString(args.substituteFood);
      const explicitGrams = asNumber(args.substituteGrams);

      if (!mealCategory || !VALID_MEAL_CATEGORIES.includes(mealCategory) || !originalFood || !substituteFood) {
        return {
          nextState: state,
          result: {
            ok: false,
            summary: 'Proposta alimentar inválida',
            error: 'Informe refeição oficial, alimento original e substituto.',
          },
        };
      }

      // P0 Autoridade Profissional: dieta protegida por nutricionista não pode ser alterada permanentemente pelo chat
      const dietAuth = authorizePrescriptionChange({
        state,
        domain: 'diet',
        changeKind: 'guto_generation',
        actor: { role: 'student' },
      });
      if (!dietAuth.allowed) {
        return {
          nextState: state,
          result: {
            ok: false,
            summary: 'Dieta protegida pelo profissional',
            error: dietAuth.reason,
          },
        };
      }

      // P0 Segurança Alimentar: bloqueia proposta se houver pendência alimentar não esclarecida
      const pendingFood = hasMaterialPendingFoodSafetyBlock(state);
      if (pendingFood.blocked) {
        return {
          nextState: state,
          result: {
            ok: false,
            summary: 'Restrição alimentar pendente',
            error: `Esclareça primeiro a restrição alimentar pendente (${pendingFood.pendingItems
              .map((i) => i.rawText)
              .join(', ')}) antes de propor substituição na dieta oficial.`,
          },
        };
      }

      const slot = state.dietPlan.slots.find((s) => s.category === mealCategory);
      const canonicalOrig = lookupFoodInTable(originalFood);
      const originalItem = slot?.items.find(
        (item) =>
          normalizeText(item.name).includes(normalizeText(originalFood)) ||
          normalizeText(originalFood).includes(normalizeText(item.name)) ||
          (canonicalOrig && item.foodKey === canonicalOrig.key),
      );
      if (!originalItem) {
        return {
          nextState: state,
          result: {
            ok: false,
            summary: 'Alimento não encontrado no plano',
            error: `"${originalFood}" não foi encontrado no slot ${mealCategory} da dieta oficial.`,
          },
        };
      }

      const subRecord = lookupFoodInTable(substituteFood);
      if (!subRecord) {
        return {
          nextState: state,
          result: {
            ok: false,
            summary: 'Substituto desconhecido',
            error: `Alimento "${substituteFood}" não existe na tabela nutricional demonstrativa.`,
          },
        };
      }

      // Se o modelo tentou informar gramas explícitos (ex: 999g), valida estritamente e rejeita fora da faixa!
      let finalGrams: number;
      let deltaNote = '';
      if (explicitGrams !== null) {
        const subMacros = computeMacrosForGrams(subRecord, explicitGrams);
        const bounds = validateNutritionalPortionBounds({
          originalGrams: originalItem.grams,
          substituteGrams: explicitGrams,
          originalCalories: originalItem.calories,
          substituteCalories: subMacros.calories,
        });
        if (!bounds.ok) {
          return {
            nextState: state,
            result: {
              ok: false,
              summary: 'Porção substituta fora dos limites seguros',
              error: bounds.error,
            },
          };
        }
        finalGrams = Math.round(explicitGrams);
      } else {
        const calc = calculateFoodSubstitution({
          originalFoodQuery: originalItem.name,
          originalGrams: originalItem.grams,
          substituteFoodQuery: subRecord.name,
        });
        if (!calc.ok || !calc.substitute) {
          return {
            nextState: state,
            result: {
              ok: false,
              summary: 'Não foi possível calcular equivalência segura',
              error: calc.error ?? 'Equivalência inválida.',
            },
          };
        }
        finalGrams = calc.substitute.grams;
        deltaNote = calc.honestEquivalenceNote ? ` (${calc.honestEquivalenceNote})` : '';
      }

      // P0 Segurança Alimentar: valida o alimento substituto contra TODAS as restrições confirmadas/protegidas antes mesmo de criar proposta!
      const confirmedExclusions = collectAllConfirmedFoodExclusions(state);
      const subMacrosForSafety = computeMacrosForGrams(subRecord, finalGrams);
      const subSafety = validateDietPlanAgainstRestrictions(
        [
          {
            category: mealCategory,
            label: slot?.label ?? mealCategory,
            targetTime: slot?.targetTime ?? '12:00',
            items: [
              {
                id: 'candidate-sub',
                foodKey: subRecord.key,
                name: subRecord.name,
                grams: finalGrams,
                calories: subMacrosForSafety.calories,
                proteinGrams: Math.round(subMacrosForSafety.proteinGrams),
                carbsGrams: Math.round(subMacrosForSafety.carbsGrams),
                fatGrams: Math.round(subMacrosForSafety.fatGrams),
              },
            ],
          },
        ],
        confirmedExclusions,
      );
      if (!subSafety.valid) {
        return {
          nextState: state,
          result: {
            ok: false,
            summary: 'Substituição bloqueada por segurança alimentar',
            error: `Substituição bloqueada por restrição alimentar: ${subSafety.violations
              .map((v) => v.reason)
              .join(' ')}`,
          },
        };
      }

      const nowIso = new Date().toISOString();
      const proposal: PendingProposal = {
        id: generateDeterministicId('prop'),
        type: 'update_official_diet',
        title: `Alterar dieta oficial (${mealCategory})`,
        summary: `Trocar ${originalItem.grams}g de ${originalItem.name} por ${finalGrams}g de ${subRecord.name}`,
        impactDetail: `Altera o plano alimentar base para os próximos dias${deltaNote}. Só será salvo se você confirmar.`,
        payload: {
          mealCategory,
          originalFood: originalItem.name,
          substituteFood: subRecord.name,
          substituteGrams: finalGrams,
        },
        originSource: 'chat',
        proposalVersion: 1,
        basedOnFoodVersion: state.foodSafetyVersion ?? 0,
        status: 'pending',
        createdAt: nowIso,
      };

      return {
        nextState: { ...state, proposals: [proposal, ...state.proposals] },
        result: {
          ok: true,
          humanLabel: 'Aguardando confirmação',
          summary: `PROPOSTA PENDENTE (ainda NÃO aplicada à dieta oficial; aguarda confirmação do usuário no card): trocar ${originalItem.grams}g de ${originalItem.name} por ${finalGrams}g de ${subRecord.name} no ${mealCategory}.`,
          proposalCreated: proposal,
          data: {
            proposalId: proposal.id,
            substituteGrams: finalGrams,
            requiresUserConfirmation: true,
            appliedToState: false,
            executionStatus: 'pending_user_confirmation',
          },
        },
      };
    },
  },
  {
    name: 'rebalance_remaining_day_nutrition',
    domain: 'nutrition',
    permission: 'read',
    humanLabel: 'Reequilíbrio diário calculado',
    declaration: {
      name: 'rebalance_remaining_day_nutrition',
      description:
        'Calcula de forma determinística o saldo restante de calorias e macros do dia após uma refeição fora do plano ou restaurante, comparando com os slots que ainda faltam hoje.',
      parameters: {
        type: Type.OBJECT,
        properties: {
          extraPlannedCalories: {
            type: Type.NUMBER,
            description: 'Opcional: calorias estimadas de uma refeição fora do plano ainda não registrada.',
          },
          extraPlannedProteinGrams: {
            type: Type.NUMBER,
            description: 'Opcional: proteína estimada da refeição fora do plano.',
          },
        },
      },
    },
    execute: (state, args) => {
      const dietSafety = evaluateDietPlanSafetyStatus(state);
      if (dietSafety.pendingClarifications.length > 0) {
        return {
          nextState: state,
          result: {
            ok: false,
            humanLabel: 'Esclarecimento alimentar pendente',
            summary: `Restrição alimentar pendente de esclarecimento (${dietSafety.pendingClarifications.map((i) => i.rawText).join(', ')}) antes de reequilibrar refeições.`,
            error: `Bloqueio de segurança alimentar: esclareça primeiro com o usuário (${dietSafety.pendingClarifications.map((i) => i.rawText).join(', ')}).`,
            data: { pendingFoodClarifications: dietSafety.pendingClarifications },
          },
        };
      }
      if (dietSafety.suspended && dietSafety.isProfessionalProtected) {
        return {
          nextState: state,
          result: {
            ok: false,
            humanLabel: 'Dieta profissional suspensa',
            summary:
              dietSafety.reason ??
              'Prescrição alimentar profissional suspensa por conflito com restrição ativa.',
            error:
              'A dieta profissional está suspensa por segurança alimentar e exige revisão profissional antes de reequilibrar os slots prescritos.',
            data: {
              usableAsRecommendation: false,
              dietSafetyStatus: 'suspended',
              requiresProfessionalReview: true,
              violations: dietSafety.violations,
            },
          },
        };
      }

      const summary = calculateNutritionSummary(state);
      const extraKcal = Math.max(0, Math.round(asNumber(args.extraPlannedCalories) ?? 0));
      const extraProt = Math.max(0, Math.round(asNumber(args.extraPlannedProteinGrams) ?? 0));

      const projectedCalories = summary.calories + extraKcal;
      const projectedProtein = summary.proteinGrams + extraProt;
      const remainingCalories = state.settings.dailyCalories - projectedCalories;
      const remainingProtein = Math.max(0, state.settings.proteinGrams - projectedProtein);

      const loggedCategories = new Set(
        state.meals.filter((m) => m.date === state.activeDate).map((m) => m.category),
      );
      const remainingSlots = dietSafety.suspended
        ? []
        : state.dietPlan.slots.filter((s) => !loggedCategories.has(s.category));
      const remainingSlotsPlannedKcal = remainingSlots.reduce(
        (acc, slot) => acc + slot.items.reduce((sAcc, i) => sAcc + i.calories, 0),
        0,
      );

      let guidance: string;
      if (dietSafety.suspended) {
        guidance = `A prescrição atual está suspensa por segurança alimentar (${dietSafety.reason ?? 'restrição ativa'}). Restam ~${Math.max(0, remainingCalories)} kcal e ${remainingProtein}g de proteína — use apenas alimentos seguros compatíveis com suas restrições até atualizar o plano.`;
      } else if (remainingCalories < -150) {
        guidance = `Saldo excedido em ${Math.abs(remainingCalories)} kcal. Não corte proteína: priorize refeições leves com proteína magra e vegetais nas próximas horas, sem punição extrema.`;
      } else if (remainingSlots.length > 0 && remainingCalories < remainingSlotsPlannedKcal * 0.75) {
        const scalePct = Math.max(45, Math.round((remainingCalories / Math.max(1, remainingSlotsPlannedKcal)) * 100));
        guidance = `Restam ~${Math.max(0, remainingCalories)} kcal e ${remainingProtein}g de proteína para ${remainingSlots.length} refeição(ões). Mantenha a proteína intacta e reduza carboidratos/gorduras para ~${scalePct}% do planejado nos próximos slots.`;
      } else {
        guidance = `Dia sob controle: ainda cabem ~${Math.max(0, remainingCalories)} kcal e ${remainingProtein}g de proteína nos próximos ${remainingSlots.length || 1} slot(s).`;
      }

      return {
        nextState: state,
        result: {
          ok: true,
          humanLabel: 'Reequilíbrio diário calculado',
          summary: guidance,
          data: {
            dietSafetyStatus: dietSafety.suspended ? 'suspended' : 'active',
            usableAsRecommendation: !dietSafety.suspended,
            dailyGoals: {
              calories: state.settings.dailyCalories,
              proteinGrams: state.settings.proteinGrams,
              carbsGrams: state.settings.carbsGrams,
              fatGrams: state.settings.fatGrams,
            },
            consumedToday: summary,
            projectedWithExtra: { calories: projectedCalories, proteinGrams: projectedProtein },
            remainingCalories,
            remainingProtein,
            remainingSlots: remainingSlots.map((s) => ({
              category: s.category,
              label: s.label,
              plannedKcal: s.items.reduce((acc, i) => acc + i.calories, 0),
              plannedProtein: s.items.reduce((acc, i) => acc + i.proteinGrams, 0),
            })),
            guidance,
          },
        },
      };
    },
    executeAsync: async (state, args) => {
      const dietSafety = evaluateDietPlanSafetyStatus(state);
      const summary = calculateNutritionSummary(state);
      const extraKcal = Math.max(0, Math.round(asNumber(args.extraPlannedCalories) ?? 0));
      const extraProt = Math.max(0, Math.round(asNumber(args.extraPlannedProteinGrams) ?? 0));
      const extraCarbs = Math.max(0, Math.round(asNumber(args.extraPlannedCarbsGrams) ?? 0));
      const extraFat = Math.max(0, Math.round(asNumber(args.extraPlannedFatGrams) ?? 0));

      const projectedCalories = summary.calories + extraKcal;
      const projectedProtein = summary.proteinGrams + extraProt;
      const projectedCarbs = summary.carbsGrams + extraCarbs;
      const projectedFat = summary.fatGrams + extraFat;

      const remainingCalories = state.settings.dailyCalories - projectedCalories;
      const remainingProtein = Math.max(0, state.settings.proteinGrams - projectedProtein);
      const remainingCarbs = Math.max(0, state.settings.carbsGrams - projectedCarbs);
      const remainingFat = Math.max(0, state.settings.fatGrams - projectedFat);

      const safetyBlock = hasMaterialPendingFoodSafetyBlock(state);
      if (safetyBlock.blocked) {
        return {
          nextState: state,
          result: {
            ok: false,
            humanLabel: 'Esclarecimento alimentar pendente',
            summary: `Restrição alimentar pendente de esclarecimento (${safetyBlock.pendingItems.map((i) => i.rawText).join(', ')}) antes de montar cardápio.`,
            error: `Bloqueio de segurança alimentar: esclareça primeiro com o usuário (${safetyBlock.pendingItems.map((i) => i.rawText).join(', ')}).`,
            data: { pendingFoodClarifications: safetyBlock.pendingItems },
          },
        };
      }

      if (dietSafety.suspended && dietSafety.isProfessionalProtected) {
        return {
          nextState: state,
          result: {
            ok: false,
            humanLabel: 'Dieta profissional suspensa',
            summary:
              dietSafety.reason ??
              'Prescrição alimentar profissional suspensa por conflito com restrição ativa.',
            error:
              'A dieta profissional está suspensa por segurança alimentar e aguarda revisão profissional — não gerar cardápio substituto sobre a prescrição bloqueada.',
            data: {
              usableAsRecommendation: false,
              dietSafetyStatus: 'suspended',
              requiresProfessionalReview: true,
              violations: dietSafety.violations,
            },
          },
        };
      }

      const restrictionsAndExclusions = collectAllConfirmedFoodExclusions(state);

      const highs = await rebalanceRemainingDayWithHighs({
        remainingCalories: Math.max(300, remainingCalories),
        remainingProtein: Math.max(25, remainingProtein),
        remainingCarbs: Math.max(25, remainingCarbs),
        remainingFat: Math.max(8, remainingFat),
        restrictionsAndExclusions,
        language: state.settings.language,
      });

      const loggedCategories = new Set(
        state.meals.filter((m) => m.date === state.activeDate).map((m) => m.category),
      );
      const remainingSlots = dietSafety.suspended
        ? []
        : state.dietPlan.slots.filter((s) => !loggedCategories.has(s.category));

      const highsSummary = highs.ok
        ? `Otimização matemática HiGHS (${highs.status}, ${highs.durationMs}ms): ${highs.suggestedItems
            .map((i) => `${i.grams}g de ${i.name}`)
            .join(', ')} (Total: ${highs.totals.calories} kcal, ${highs.totals.proteinGrams}g P, ${highs.totals.carbsGrams}g C, ${highs.totals.fatGrams}g G).`
        : `Saldo restante: ~${Math.max(0, remainingCalories)} kcal e ${remainingProtein}g de proteína.`;

      return {
        nextState: state,
        result: {
          ok: true,
          humanLabel: 'Reequilíbrio HiGHS calculado',
          summary: highsSummary,
          data: {
            dietSafetyStatus: dietSafety.suspended ? 'suspended' : 'active',
            dailyGoals: {
              calories: state.settings.dailyCalories,
              proteinGrams: state.settings.proteinGrams,
              carbsGrams: state.settings.carbsGrams,
              fatGrams: state.settings.fatGrams,
            },
            consumedToday: summary,
            remainingCalories,
            remainingProtein,
            remainingCarbs,
            remainingFat,
            appliedRestrictionsAndExclusions: restrictionsAndExclusions,
            remainingSlots: remainingSlots.map((s) => ({
              category: s.category,
              label: s.label,
              plannedKcal: s.items.reduce((acc, i) => acc + i.calories, 0),
              plannedProtein: s.items.reduce((acc, i) => acc + i.proteinGrams, 0),
            })),
            highsOptimization: highs,
          },
        },
      };
    },
  },
  {
    name: 'lookup_exercise_catalog',
    domain: 'training',
    permission: 'read',
    humanLabel: 'Catálogo profissional de exercícios',
    declaration: {
      name: 'lookup_exercise_catalog',
      description:
        'Consulta o catálogo biomecânico oficial de 89 exercícios localizados (pt-BR/it-IT/en-US), filtrando por músculo, local (gym/home_free_weights/home_bodyweight) e segurança articular (evitando regiões com dor).',
      parameters: {
        type: Type.OBJECT,
        properties: {
          query: {
            type: Type.STRING,
            description: 'Nome, apelido ou padrão de movimento buscado (ex: supino, remada, gluteo, squat).',
          },
          muscleGroup: {
            type: Type.STRING,
            description: 'Grupo muscular opcional: chest, back, shoulders, quads, hamstrings, glutes, calves, biceps, triceps, core.',
          },
          location: {
            type: Type.STRING,
            description: 'Ambiente opcional: gym, home ou park.',
          },
          avoidPainRegion: {
            type: Type.STRING,
            description: 'Região articular a proteger (ex: shoulder, knee, lower_back, wrist, elbow, hip, ankle).',
          },
          limit: {
            type: Type.NUMBER,
            description: 'Máximo de exercícios retornados (padrão 8).',
          },
        },
      },
    },
    execute: (state, args) => {
      const queryNorm = normalizeText(asString(args.query) ?? '');
      const muscleNorm = normalizeText(asString(args.muscleGroup) ?? '');
      const locRaw = normalizeText(asString(args.location) ?? '');
      const location: CatalogLocation | undefined =
        locRaw === 'gym' || locRaw === 'academia'
          ? 'gym'
          : locRaw.includes('home') || locRaw.includes('casa')
            ? 'home'
            : locRaw === 'park' || locRaw === 'parque'
              ? 'park'
              : undefined;
      const avoidRegion = asString(args.avoidPainRegion) ?? '';
      const limit = Math.max(1, Math.min(20, Math.round(asNumber(args.limit) ?? 8)));
      const lang = state.settings.language;

      const activePainFacts = getActiveOperationalFacts(state.operationalFacts, state.activeDate)
        .filter((f) => f.factType === 'PHYSICAL_CONSTRAINT')
        .map((f) => f.summary);

      const safeIds = filterExercisesBySafety(
        ValidatedExerciseCatalog.map((e) => e.id),
        {
          userBodyRegion: [avoidRegion, ...activePainFacts].filter(Boolean).join(' '),
        },
      );
      let candidates = safeIds
        .map((id) => getCatalogById(id))
        .filter((ex): ex is NonNullable<typeof ex> => Boolean(ex));

      if (location) {
        candidates = candidates.filter((ex) => getExerciseLocations(ex).includes(location));
      }

      if (muscleNorm) {
        const muscleAliasMap: Record<string, string> = {
          chest: 'peito',
          back: 'costas',
          shoulders: 'ombro',
          shoulder: 'ombro',
          arms: 'bracos',
          biceps: 'bracos',
          triceps: 'bracos',
          legs: 'pernas',
          quads: 'pernas',
          hamstrings: 'pernas',
          glutes: 'pernas',
          core: 'abdomen',
          abs: 'abdomen',
        };
        const mappedGroup = muscleAliasMap[muscleNorm] ?? muscleNorm;
        candidates = candidates.filter((ex) => {
          const hay = normalizeText(`${ex.muscleGroup} ${(ex.tags ?? []).join(' ')}`);
          return hay.includes(mappedGroup) || hay.includes(muscleNorm);
        });
      }

      if (queryNorm) {
        const filtered = candidates.filter((ex) => {
          const hay = normalizeText(
            [
              ex.id,
              ex.canonicalNamePt,
              ex.namesByLanguage['pt-BR'],
              ex.namesByLanguage['it-IT'],
              ex.namesByLanguage['en-US'],
              ...ex.aliasesByLanguage['pt-BR'],
              ...ex.aliasesByLanguage['it-IT'],
              ...ex.aliasesByLanguage['en-US'],
              ex.muscleGroup,
              ex.movementPattern ?? '',
            ].join(' '),
          );
          return hay.includes(queryNorm);
        });
        if (filtered.length > 0) candidates = filtered;
      }

      const items = candidates.slice(0, limit).map((ex) => ({
        id: ex.id,
        localizedName: getExerciseName(ex.id, lang),
        namesByLanguage: ex.namesByLanguage,
        muscleGroup: ex.muscleGroup,
        movementPattern: ex.movementPattern,
        equipment: ex.equipment,
        locations: getExerciseLocations(ex),
        riskTags: getExerciseRiskTags(ex),
        safeSubstitutes: suggestExerciseSubstitutes(ex.id, {
          location,
          userBodyRegion: [avoidRegion, ...activePainFacts].filter(Boolean).join(' '),
        })
          .slice(0, 3)
          .map((sid) => getExerciseName(sid, lang)),
      }));

      const imported = searchImportedExercises({
        query: asString(args.query) ?? undefined,
        muscleGroup: asString(args.muscleGroup) ?? undefined,
        language: lang,
        limit,
      }).map((ex) => ({
        id: ex.id,
        localizedName: ex.namesByLanguage[lang],
        namesByLanguage: ex.namesByLanguage,
        muscleGroup: ex.muscleGroup,
        bodyPart: ex.bodyPart,
        equipment: ex.equipment,
        target: ex.target,
        instructions: ex.instructionsByLanguage[lang],
        media: ex.media,
        source: ex.source,
      }));

      return {
        nextState: state,
        result: {
          ok: true,
          humanLabel: 'Catálogo de 89 exercícios consultado',
          summary: `Encontrados ${candidates.length} exercícios compatíveis no catálogo oficial de ${ValidatedExerciseCatalog.length} exercícios (mostrando ${items.length}). Catálogo importado OpenGym (texto, sem vídeo): ${imported.length} exercícios adicionais encontrados.`,
          data: {
            catalogTotal: ValidatedExerciseCatalog.length,
            matchedTotal: candidates.length,
            exercises: items,
            importedExercises: imported,
          },
        },
      };
    },
  },
  {
    name: 'get_imported_routine',
    domain: 'training',
    permission: 'read',
    humanLabel: 'Rotinas importadas do OpenGym',
    declaration: {
      name: 'get_imported_routine',
      description:
        'Lista ou instancia rotinas completas importadas do OpenGym (AGPL), resolvendo cada exercício contra o catálogo importado localizado (pt-BR/it-IT/en-US, texto e instruções, sem vídeo). Sem routineId, lista as rotinas disponíveis.',
      parameters: {
        type: Type.OBJECT,
        properties: {
          routineId: {
            type: Type.STRING,
            description: 'Slug da rotina (ex: linear-strength, ppl-six-days). Omitir para listar as rotinas.',
          },
        },
      },
    },
    execute: (state, args) => {
      const lang = state.settings.language;
      const slug = asString(args.routineId);
      if (!slug) {
        const routines = listImportedRoutines();
        return {
          nextState: state,
          result: {
            ok: true,
            humanLabel: 'Rotinas OpenGym listadas',
            summary: `${routines.length} rotinas importadas do OpenGym disponíveis.`,
            data: { routines },
          },
        };
      }
      const routine = instantiateImportedRoutine(slug);
      if (!routine) {
        return {
          nextState: state,
          result: {
            ok: false,
            humanLabel: 'Rotina importada não encontrada',
            summary: `Rotina ${slug} não encontrada entre as importadas do OpenGym.`,
            data: { routines: listImportedRoutines() },
          },
        };
      }
      return {
        nextState: state,
        result: {
          ok: true,
          humanLabel: 'Rotina OpenGym instanciada',
          summary: `Rotina "${routine.title}": ${routine.sessions.length} sessões resolvidas contra o catálogo importado, no idioma ${lang}.`,
          data: {
            routine: {
              slug: routine.slug,
              title: routine.title,
              goal: routine.goal,
              level: routine.level,
              schedule: routine.schedule,
              unresolvedIds: routine.unresolvedIds,
              sessions: routine.sessions.map((s) => ({
                name: s.name,
                exercises: s.exercises.map((e) => ({
                  id: e.exercise.id,
                  name: e.exercise.namesByLanguage[lang],
                  muscleGroup: e.exercise.muscleGroup,
                  equipment: e.exercise.equipment,
                  instructions: e.exercise.instructionsByLanguage[lang],
                  sets: e.sets,
                  reps: e.reps,
                  rest: e.rest,
                  note: e.note,
                })),
              })),
            },
          },
        },
      };
    },
  },
  {
    name: 'evaluate_exercise_progression',
    domain: 'training',
    permission: 'safe_autonomous',
    humanLabel: 'Progressão dupla avaliada',
    declaration: {
      name: 'evaluate_exercise_progression',
      description:
        'Registra a execução real de um exercício (séries, carga, repetições, técnica, dificuldade FACIL/BOA/PESADA/DOR, causa training/user_state e dor) e calcula deterministicamente se deve progredir carga, manter, regredir (regra 3x PESADA de treino) ou travar por dor.',
      parameters: {
        type: Type.OBJECT,
        properties: {
          exerciseName: {
            type: Type.STRING,
            description: 'Nome do exercício executado.',
          },
          repRangeLow: {
            type: Type.NUMBER,
            description: 'Limite inferior da faixa alvo de repetições (ex: 8).',
          },
          repRangeHigh: {
            type: Type.NUMBER,
            description: 'Limite superior da faixa alvo de repetições (ex: 12).',
          },
          difficulty: {
            type: Type.STRING,
            description: 'Sensação da execução: FACIL, BOA, PESADA ou DOR.',
          },
          cause: {
            type: Type.STRING,
            description: 'Se PESADA, qual a causa provável: training (carga/volume do treino) ou user_state (sono ruim, estresse, cansaço externo).',
          },
          pain: {
            type: Type.BOOLEAN,
            description: 'true se houve dor articular ou desconforto preocupante.',
          },
          painRegion: {
            type: Type.STRING,
            description: 'Região da dor se houver (ex: ombro direito, joelho).',
          },
          isLowerBody: {
            type: Type.BOOLEAN,
            description: 'true se for exercício de membros inferiores.',
          },
          sessionDate: {
            type: Type.STRING,
            description: 'Opcional: data (YYYY-MM-DD) da sessão a que o feedback se refere, quando NÃO é a sessão de hoje. O vínculo só é feito se a sessão constar no histórico oficial; sem correspondência, o relato é tratado como comentário, sem vínculo inventado.',
          },
          sessionId: {
            type: Type.STRING,
            description: 'Opcional: id da sessão histórica a que o feedback se refere.',
          },
          sets: {
            type: Type.ARRAY,
            description: 'Séries executadas: cada item com loadKg, reps, techniqueType (STRAIGHT_SET|SUPERSET|DROP_SET|REST_PAUSE) e completed.',
            items: {
              type: Type.OBJECT,
              properties: {
                loadKg: { type: Type.NUMBER },
                reps: { type: Type.NUMBER },
                techniqueType: { type: Type.STRING },
                completed: { type: Type.BOOLEAN },
              },
            },
          },
        },
        required: ['exerciseName', 'difficulty', 'sets'],
      },
    },
    execute: (state, args) => {
      const exerciseName = asString(args.exerciseName);
      if (!exerciseName) {
        return {
          nextState: state,
          result: { ok: false, summary: 'Exercício não informado', error: 'Informe exerciseName.' },
        };
      }
      const repRangeLow = Math.max(1, Math.round(asNumber(args.repRangeLow) ?? 8));
      const repRangeHigh = Math.max(repRangeLow, Math.round(asNumber(args.repRangeHigh) ?? 12));
      const diffRaw = (asString(args.difficulty) ?? 'BOA').toUpperCase();
      const difficulty: DifficultyLabel =
        diffRaw === 'FACIL' || diffRaw === 'BOA' || diffRaw === 'PESADA' || diffRaw === 'DOR'
          ? diffRaw
          : 'BOA';
      const causeRaw = asString(args.cause);
      const cause: DifficultyCause =
        causeRaw === 'training' || causeRaw === 'user_state' ? causeRaw : null;
      const pain = Boolean(args.pain) || difficulty === 'DOR';
      const painRegion = asString(args.painRegion) ?? undefined;
      const isLowerBody = Boolean(args.isLowerBody);

      const rawSets = Array.isArray(args.sets) ? args.sets : [];
      const sets = rawSets.map((raw, idx) => {
        const s = (raw ?? {}) as Record<string, unknown>;
        const techRaw = (asString(s.techniqueType) ?? 'STRAIGHT_SET').toUpperCase();
        const techniqueType: TechniqueType =
          techRaw === 'SUPERSET' || techRaw === 'DROP_SET' || techRaw === 'REST_PAUSE'
            ? techRaw
            : 'STRAIGHT_SET';
        return {
          setNumber: idx + 1,
          loadKg: Math.max(0, Number(asNumber(s.loadKg) ?? 0)),
          reps: Math.max(0, Math.round(asNumber(s.reps) ?? 0)),
          techniqueType,
          completed: s.completed === undefined ? true : Boolean(s.completed),
        };
      });

      const exerciseId = normalizeText(exerciseName).replace(/[^a-z0-9]+/g, '_');
      const feedback: ExerciseExecutionFeedback = {
        date: state.activeDate,
        exerciseId,
        exerciseName,
        repRangeLow,
        repRangeHigh,
        sets,
        difficulty,
        cause,
        pain,
        painRegion,
      };

      const existingHistory = state.exerciseFeedbackHistory ?? [];
      const priorForExercise = existingHistory.filter(
        (h) => h.exerciseId === exerciseId || normalizeText(h.exerciseName) === normalizeText(exerciseName),
      );
      const hasDeclaredPain =
        pain ||
        getActiveOperationalFacts(state.operationalFacts, state.activeDate).some(
          (f) =>
            f.factType === 'PHYSICAL_CONSTRAINT' &&
            painRegion &&
            normalizeText(f.summary).includes(normalizeText(painRegion)),
        );

      // Lookup prescribed working set count in today's session or weekly plan so incomplete volume NEVER falsely progresses
      const normExName = normalizeText(exerciseName);
      const matchingSessionEx =
        state.workout.exercises.find(
          (e) =>
            normalizeText(e.name) === normExName ||
            normalizeText(e.name).includes(normExName) ||
            normExName.includes(normalizeText(e.name)),
        ) ??
        state.weeklyPlan.days
          .flatMap((d) => d.exercises)
          .find(
            (e) =>
              normalizeText(e.name) === normExName ||
              normalizeText(e.name).includes(normExName) ||
              normExName.includes(normalizeText(e.name)),
          );
      const prescribedWorkingSetsCount = matchingSessionEx
        ? matchingSessionEx.sets.length
        : sets.filter((s) => s.techniqueType !== 'DROP_SET' && s.techniqueType !== 'REST_PAUSE').length;

      // FIN-2 (vistoria longitudinal): proveniência do feedback. Antes, TODO
      // feedback era vinculado à data, à sessão e à versão de prescrição
      // ATUAIS — inclusive feedback sem séries, vinculado a uma sessão de
      // descanso, e feedback sobre uma sessão histórica relatada pelo
      // aluno. Agora a sessão de referência precisa existir no registro
      // oficial; dado histórico ausente não é inventado.
      const refSessionDate = asString(args.sessionDate) ?? undefined;
      const refSessionId = asString(args.sessionId) ?? undefined;
      const exerciseMatchesName = (e: { name: string }) =>
        normalizeText(e.name) === normExName ||
        normalizeText(e.name).includes(normExName) ||
        normExName.includes(normalizeText(e.name));
      // A prescrição de hoje mora na sessão de hoje OU no dia de hoje do
      // plano semanal (a sessão pode ainda não ter materializado a lista).
      const todayPlanDay = state.weeklyPlan.days.find(
        (d) => d.dayOfWeek === getDayOfWeekIndex(state.activeDate),
      );
      const inTodayPrescription =
        state.workout.exercises.some(exerciseMatchesName) ||
        (todayPlanDay?.exercises ?? []).some(exerciseMatchesName);
      type FeedbackProvenance =
        | { kind: 'today'; sessionId: string; date: string }
        | { kind: 'historical'; sessionId: string; date: string }
        | { kind: 'unresolved' };
      let provenance: FeedbackProvenance = { kind: 'unresolved' };
      if (refSessionId || refSessionDate) {
        const hist = (state.workoutHistory ?? []).find(
          (h) =>
            (refSessionId !== undefined && h.id === refSessionId) ||
            (refSessionDate !== undefined && h.date === refSessionDate),
        );
        if (hist && hist.status !== 'descanso') {
          provenance = { kind: 'historical', sessionId: hist.id, date: hist.date };
        }
      } else if (state.workout.status !== 'descanso' && inTodayPrescription) {
        provenance = { kind: 'today', sessionId: state.workout.id, date: state.activeDate };
      }
      const hasSetEvidence = sets.some(
        (x) => x.completed && x.techniqueType !== 'DROP_SET' && x.techniqueType !== 'REST_PAUSE' && x.reps > 0,
      );
      if (provenance.kind === 'unresolved') {
        // Comentário conversacional: não vira feedback de execução, não
        // alimenta progressão e não finge vínculo com sessão alguma.
        return {
          nextState: state,
          result: {
            ok: true,
            humanLabel: 'Comentário registrado sem vínculo de sessão',
            summary: `O comentário sobre ${exerciseName} foi anotado na conversa, mas não virou feedback de execução: ${refSessionDate || refSessionId ? 'a sessão referida não consta no histórico oficial' : 'hoje não há sessão executável com esse exercício'} — nenhum vínculo foi inventado e nenhuma progressão foi calculada.`,
            data: {
              outcomeKind: 'read_only',
              appliedToState: false,
              recordedAs: 'comment',
              progressionEvaluated: false,
              exerciseName,
            },
          },
        };
      }
      const boundFeedback = {
        ...feedback,
        date: provenance.date,
        sourceSessionId: provenance.sessionId,
        provenanceStatus: 'verified' as const,
        prescriptionVersion: provenance.kind === 'today' ? (state.weeklyPlan.planVersion ?? 1) : undefined,
      };
      const evaluation: DoubleProgressionResult = hasSetEvidence
        ? evaluateDoubleProgression({
            latest: boundFeedback,
            priorHistoryForExercise: priorForExercise,
            isLowerBody,
            userDeclaredActivePain: hasDeclaredPain,
            prescribedWorkingSetsCount,
          })
        : {
            decision: 'MAINTAIN',
            reasonCode: 'NO_SET_EVIDENCE',
            currentWorkingLoadKg: 0,
            recommendedNextLoadKg: 0,
            recommendedRepTarget: '',
            prescribedWorkingSetCount: prescribedWorkingSetsCount,
            evidenceSetCount: 0,
            excludedExtensionSets: 0,
            explanation: `Feedback de ${exerciseName} registrado com vínculo à sessão de ${provenance.date}, sem séries válidas: a sensação foi anotada, mas progressão não é recalculada sem evidência de execução.`,
          };

      const canonicalLearnedKey =
        matchingSessionEx?.catalogId
          ? normalizeText(matchingSessionEx.catalogId).replace(/[^a-z0-9]+/g, '_')
          : matchingSessionEx?.kbId
            ? normalizeText(matchingSessionEx.kbId).replace(/[^a-z0-9]+/g, '_')
            : exerciseId;

      const nextLearnedLoads = {
        ...(state.learnedLoadsByExercise ?? {}),
      };
      const activePrescriptionVersion = state.weeklyPlan.planVersion ?? 1;
      if (
        hasSetEvidence &&
        (evaluation.decision === 'PROGRESS' ||
          evaluation.decision === 'REGRESS' ||
          evaluation.decision === 'PAIN_SAFETY_HOLD')
      ) {
        nextLearnedLoads[canonicalLearnedKey] = {
          exerciseKey: canonicalLearnedKey,
          exerciseName: matchingSessionEx?.name ?? exerciseName,
          previousLoadKg: evaluation.currentWorkingLoadKg,
          nextLoadKg: evaluation.recommendedNextLoadKg,
          decision: evaluation.decision,
          reasonCode: evaluation.reasonCode,
          repTarget: evaluation.recommendedRepTarget,
          updatedOnDate: provenance.date,
          updatedAt: new Date().toISOString(),
          sourceSessionId: provenance.sessionId,
          provenanceStatus: 'verified' as const,
          prescriptionVersion: provenance.kind === 'today' ? activePrescriptionVersion : undefined,
        };
      }

      const sessionAdaptationAuth = authorizePrescriptionChange({
        state,
        domain: 'workout',
        changeKind: 'session_adaptation',
        actor: { role: 'student' },
      });
      const hasLoadChangeRecommendation =
        evaluation.decision === 'PROGRESS' || evaluation.decision === 'REGRESS';
      const requiresProfessionalReview =
        hasLoadChangeRecommendation && !sessionAdaptationAuth.allowed;

      let nextState: GutoState = {
        ...state,
        exerciseFeedbackHistory: [...existingHistory, boundFeedback].slice(-120),
        learnedLoadsByExercise: nextLearnedLoads,
      };

      if (pain) {
        nextState = appendCoachAdaptationAlert(nextState, {
          date: state.activeDate,
          kind: 'limitation_flagged',
          originalTitle: exerciseName,
          summary: `Dor sinalizada durante ${exerciseName}${painRegion ? ` (${painRegion})` : ''}. Progressão travada por segurança.`,
          appliedChanges: [`PAIN_SAFETY_HOLD em ${exerciseName}`],
          preservesOriginalPrescription: true,
        });
      } else if (requiresProfessionalReview) {
        nextState = appendCoachAdaptationAlert(nextState, {
          date: state.activeDate,
          kind: 'progression_review',
          originalTitle: matchingSessionEx?.name ?? exerciseName,
          summary: `Recomendação de progressão registrada para revisão do Coach (${evaluation.currentWorkingLoadKg}kg → ${evaluation.recommendedNextLoadKg}kg); aplicação automática bloqueada pela regra atual.`,
          appliedChanges: [
            `${matchingSessionEx?.name ?? exerciseName}: ${evaluation.currentWorkingLoadKg}kg → ${evaluation.recommendedNextLoadKg}kg (${evaluation.decision})`,
          ],
          preservesOriginalPrescription: true,
        });
      }

      nextState = appendDecisionAudit(nextState, {
        toolName: 'evaluate_exercise_progression',
        humanLabel: requiresProfessionalReview
          ? 'Recomendação enviada para revisão do Coach'
          : 'Progressão dupla avaliada',
        summary: requiresProfessionalReview
          ? `${exerciseName}: recomendação ${evaluation.decision} (${evaluation.currentWorkingLoadKg}kg -> ${evaluation.recommendedNextLoadKg}kg) aguardando revisão do Coach.`
          : `${exerciseName}: ${evaluation.decision} (${evaluation.currentWorkingLoadKg}kg -> ${evaluation.recommendedNextLoadKg}kg)`,
        ok: true,
        timestamp: new Date().toISOString(),
      });

      return {
        nextState,
        result: {
          ok: true,
          humanLabel: requiresProfessionalReview
            ? 'Recomendação para revisão do Coach'
            : `Progressão: ${evaluation.decision}`,
          summary: requiresProfessionalReview
            ? `${evaluation.explanation} Como a adaptação automática está desabilitada pelo Coach, a carga prescrita será mantida e esta recomendação ficará disponível para revisão profissional.`
            : evaluation.explanation,
          data: {
            exerciseName,
            ...evaluation,
            appliedToNextSession: hasLoadChangeRecommendation && sessionAdaptationAuth.allowed,
            requiresProfessionalReview,
            isProfessionalProtected: isProfessionalProtectedWeeklyPlan(state.weeklyPlan),
            preservesCoachBasePlan: true,
            priorSessionsConsidered: priorForExercise.length,
            recordedAs: hasSetEvidence ? 'progression_evidence' : 'feedback',
            provenance: { kind: provenance.kind, sessionId: provenance.sessionId, date: provenance.date },
          },
        },
      };
    },
  },
  {
    name: 'optimize_nutrition_plan',
    domain: 'nutrition',
    permission: 'read',
    humanLabel: 'Otimização matemática HiGHS',
    declaration: {
      name: 'optimize_nutrition_plan',
      description:
        'Executa o otimizador matemático HiGHS (programação linear em WASM) sobre o catálogo unificado USDA/TACO para (1) reorganizar matematicamente as refeições restantes do dia com porções arredondadas em 5g, ou (2) gerar um dia alimentar completo respeitando TODAS as restrições e exclusões ativas do aluno. ZERO cálculo mental de macros.',
      parameters: {
        type: Type.OBJECT,
        properties: {
          mode: {
            type: Type.STRING,
            description: '"rebalance_remaining_day" (reorganizar o resto do dia) ou "full_day_plan" (gerar plano diário completo).',
          },
          extraConsumedCalories: {
            type: Type.NUMBER,
            description: 'Opcional: calorias já consumidas numa refeição fora do plano ainda não registrada.',
          },
          extraConsumedProtein: {
            type: Type.NUMBER,
            description: 'Opcional: proteína (g) dessa refeição fora do plano.',
          },
          extraConsumedCarbs: {
            type: Type.NUMBER,
            description: 'Opcional: carboidratos (g) dessa refeição fora do plano.',
          },
          extraConsumedFat: {
            type: Type.NUMBER,
            description: 'Opcional: gordura (g) dessa refeição fora do plano.',
          },
          extraExclusions: {
            type: Type.ARRAY,
            description: 'Opcional: alimentos adicionais para excluir nesta otimização (ex: ["tilapia", "lactose"]).',
            items: { type: Type.STRING },
          },
        },
        required: ['mode'],
      },
    },
    execute: (state) => ({
      nextState: state,
      result: {
        ok: false,
        summary: 'optimize_nutrition_plan requer execução assíncrona (executeGutoCapabilityAsync).',
        error: 'Use executeGutoCapabilityAsync para invocar o solver HiGHS WASM.',
      },
    }),
    executeAsync: async (state, args) => {
      const safetyBlock = hasMaterialPendingFoodSafetyBlock(state);
      if (safetyBlock.blocked) {
        return {
          nextState: state,
          result: {
            ok: false,
            humanLabel: 'Esclarecimento alimentar pendente',
            summary: `Restrição alimentar pendente de esclarecimento (${safetyBlock.pendingItems.map((i) => i.rawText).join(', ')}) antes de gerar ou otimizar dieta.`,
            error: `Não é seguro gerar dieta enquanto houver item pendente ou contradição alimentar: ${safetyBlock.pendingItems
              .map((i) => `${i.rawText}${i.contradictionNote ? ` (${i.contradictionNote})` : ''}`)
              .join('; ')}. Pergunte diretamente ao usuário antes.`,
            data: { pendingFoodClarifications: safetyBlock.pendingItems },
          },
        };
      }

      // P0 Segurança Alimentar universal: bloqueia otimização/rebalanceamento se houver pendência alimentar não esclarecida
      const pendingFoodSafety = hasMaterialPendingFoodSafetyBlock(state);
      if (pendingFoodSafety.blocked) {
        const terms = pendingFoodSafety.pendingItems.map((i) => `"${i.rawText}"`).join(', ');
        return {
          nextState: state,
          result: {
            ok: false,
            humanLabel: 'Segurança alimentar pendente',
            summary: `Otimização alimentar bloqueada até esclarecer restrição pendente (${terms}).`,
            error: `Existe restrição alimentar pendente de esclarecimento (${terms}). Confirme antes de montar ou rebalancear refeições.`,
          },
        };
      }

      const mode = asString(args.mode) === 'full_day_plan' ? 'full_day_plan' : 'rebalance_remaining_day';
      const extraExclusions = Array.isArray(args.extraExclusions)
        ? args.extraExclusions.filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
        : [];

      const restrictionsAndExclusions = Array.from(
        new Set([...collectAllConfirmedFoodExclusions(state), ...extraExclusions].filter(Boolean)),
      );

      if (mode === 'full_day_plan') {
        const cal = state.activation.calibration;
        const activeTrainingDays = state.weeklyPlan.days.filter((d) => !d.isRestDay).length || 3;
        const target = calculateNutritionTargetV2({
          sex: cal.sex,
          age: cal.age,
          weightKg: cal.weightKg,
          heightCm: cal.heightCm,
          weeklyFrequency: activeTrainingDays,
          objective: state.settings.objective,
        });
        const routineNotes = [
          ...getActiveOperationalFacts(state.operationalFacts, state.activeDate)
            .filter((f) => f.factType === 'BEHAVIORAL_PREFERENCE' || f.factType === 'LOCATION')
            .map((f) => f.summary),
          ...(state.cognitiveMap?.learnings ?? [])
            .filter((l) => l.status !== 'retracted' && (l.domain === 'nutrition' || l.domain === 'routine'))
            .map((l) => l.statement),
        ];
        const rawMeals = asNumber(args.mealsPerDay);
        const mealsPerDay = rawMeals === 3 || rawMeals === 4 || rawMeals === 5 ? rawMeals : undefined;

        const solved = await generateFullDayPlanWithHighs({
          target,
          restrictionsAndExclusions,
          language: state.settings.language,
          mealPlanOptions: {
            mealsPerDay,
            routineNotes,
            preferredFoodHints: routineNotes,
          },
        });

        const dietAuth = authorizePrescriptionChange({
          state,
          domain: 'diet',
          changeKind: 'guto_generation',
          actor: { role: 'guto', actorName: 'GUTO' },
        });
        const canPersistDirectly =
          solved.ok &&
          solved.slots.length > 0 &&
          !isProfessionalProtectedDietPlan(state.dietPlan) &&
          dietAuth.allowed;
        const nowIso = new Date().toISOString();
        const nextState: GutoState = canPersistDirectly
          ? {
              ...state,
              settings: {
                ...state.settings,
                dailyCalories: target.calories.target,
                proteinGrams: target.proteinGrams.target,
                carbsGrams: target.carbsGrams.target,
                fatGrams: target.fatGrams.target,
              },
              dietPlan: {
                updatedAt: nowIso,
                prescribedBy: 'guto',
                modality: 'guto',
                authorName: 'GUTO',
                lockedByProfessional: false,
                needsProfessionalReview: false,
                safetyBlocked: false,
                safetyConflictReason: undefined,
                sourceLabel: 'Plano GUTO otimizado via HiGHS (USDA/TACO · porções 5g)',
                slots: solved.slots,
              },
            }
          : state;

        return {
          nextState,
          result: {
            ok: solved.ok,
            humanLabel: canPersistDirectly
              ? 'Plano alimentar GUTO salvo'
              : 'Plano diário HiGHS calculado',
            summary: solved.ok
              ? canPersistDirectly
                ? `Plano alimentar atualizado e salvo via HiGHS (${solved.durationMs}ms): ${solved.totals.calories} kcal, ${solved.totals.proteinGrams}g P, ${solved.totals.carbsGrams}g C, ${solved.totals.fatGrams}g G, respeitando ${restrictionsAndExclusions.length} restrição(ões)/exclusão(ões).`
                : `Sugestão calculada via HiGHS (${solved.durationMs}ms), preservando a dieta oficial do nutricionista (${state.dietPlan.authorName ?? 'profissional'}).`
              : 'Não foi possível encontrar combinação viável com todas as restrições acumuladas.',
            data: {
              mode,
              persistedToOfficialDiet: canPersistDirectly,
              target,
              appliedRestrictionsAndExclusions: restrictionsAndExclusions,
              slots: solved.slots,
              totals: solved.totals,
              durationMs: solved.durationMs,
            },
          },
        };
      }

      const summary = calculateNutritionSummary(state);
      const extraKcal = Math.max(0, Math.round(asNumber(args.extraConsumedCalories) ?? 0));
      const extraProt = Math.max(0, Math.round(asNumber(args.extraConsumedProtein) ?? 0));
      const extraCarbs = Math.max(0, Math.round(asNumber(args.extraConsumedCarbs) ?? 0));
      const extraFat = Math.max(0, Math.round(asNumber(args.extraConsumedFat) ?? 0));

      const remainingCalories = state.settings.dailyCalories - (summary.calories + extraKcal);
      const remainingProtein = Math.max(20, state.settings.proteinGrams - (summary.proteinGrams + extraProt));
      const remainingCarbs = Math.max(20, state.settings.carbsGrams - (summary.carbsGrams + extraCarbs));
      const remainingFat = Math.max(8, state.settings.fatGrams - (summary.fatGrams + extraFat));

      const solved = await rebalanceRemainingDayWithHighs({
        remainingCalories: Math.max(300, remainingCalories),
        remainingProtein,
        remainingCarbs,
        remainingFat,
        restrictionsAndExclusions,
        language: state.settings.language,
      });

      return {
        nextState: state,
        result: {
          ok: solved.ok,
          humanLabel: 'Resto do dia otimizado via HiGHS',
          summary: solved.ok
            ? `HiGHS (${solved.status}, ${solved.durationMs}ms) montou o restante do dia: ${solved.suggestedItems
                .map((i) => `${i.grams}g de ${i.name}`)
                .join(', ')} (${solved.totals.calories} kcal | ${solved.totals.proteinGrams}g P | ${solved.totals.carbsGrams}g C | ${solved.totals.fatGrams}g G).`
            : `Não foi possível otimizar via HiGHS: ${solved.message ?? solved.status}.`,
          data: {
            mode,
            remainingBudget: {
              calories: remainingCalories,
              proteinGrams: remainingProtein,
              carbsGrams: remainingCarbs,
              fatGrams: remainingFat,
            },
            appliedRestrictionsAndExclusions: restrictionsAndExclusions,
            ...solved,
          },
        },
      };
    },
  },

  // =========================================================================
  // DOMAIN: META (Weather, Trajectory, XP Protection, Permanent Settings/Memory)
  // =========================================================================
  {
    name: 'get_local_weather',
    domain: 'meta',
    permission: 'read',
    humanLabel: 'Clima consultado',
    declaration: {
      name: 'get_local_weather',
      description: 'Consulta clima real (Open-Meteo) da cidade calibrada para segurança de deslocamento/treino.',
      parameters: { type: Type.OBJECT, properties: {} },
    },
    execute: (state, _args, runtime) => {
      const city = state.activation.calibration.city?.trim() || '';
      const weather = runtime?.liveWeather;
      if (!weather || !weather.available) {
        return {
          nextState: state,
          result: {
            ok: false,
            humanLabel: 'Clima indisponível',
            summary: weather?.reason ?? `Não consegui consultar o clima real${city ? ` para ${city}` : ''} agora.`,
            error: weather?.reason ?? 'Serviço meteorológico indisponível.',
            data: { available: false, city },
          },
        };
      }
      return {
        nextState: state,
        result: {
          ok: true,
          humanLabel: 'Clima consultado',
          summary: `${weather.city}: ${weather.conditionLabel ?? 'ok'}, ${weather.temperatureC ?? '?'}°C, chuva ${weather.precipitationMmToday ?? 0} mm, vento ${weather.windKmh ?? 0} km/h.${weather.isHazardous ? ` Alerta: ${weather.hazardSummary}.` : ''}`,
          data: { ...weather },
        },
      };
    },
  },
  {
    name: 'get_dupla_trajectory',
    domain: 'meta',
    permission: 'read',
    humanLabel: 'Trajetória consultada',
    declaration: {
      name: 'get_dupla_trajectory',
      description: 'Consulta Pacto, reserva de XP, proteção de XP, estágio (Baby/Teen/Adult/Supreme), sequência e o histórico recente de missões diárias (tipo, status e XP por dia) — a fonte oficial para responder "o que eu concluí/registrei" sobre dias anteriores.',
      parameters: { type: Type.OBJECT, properties: {} },
    },
    execute: (state) => {
      const stage = calculateEvolutionStage(state.xpTotal);
      const streak = calculateStreakDays(state.xpByDate, state.activeDate);
      return {
        nextState: state,
        result: {
          ok: true,
          humanLabel: 'Trajetória consultada',
          summary: `Estágio ${stage.label}, ${state.xpTotal} XP, sequência ${streak} dias.`,
          data: {
            pacto: state.pacto,
            xpReserve: state.xpTotal,
            xpToday: state.xpByDate[state.activeDate] ?? 0,
            xpProtection: state.xpProtection,
            stage,
            streakDays: streak,
            validatedWorkoutsCount: state.validatedWorkoutDates.length,
            // DOT-06: histórico oficial de missões — conclusão de missão é
            // fato próprio (status + XP do dia), distinto do volume de água
            // ou do treino de hoje.
            recentDailyMissions: (state.dailyMissions ?? [])
              .slice(-14)
              .reverse()
              .map((m) => ({
                date: m.operationalDay,
                type: m.type,
                status: m.status,
                xpDelta: m.xpDelta ?? 0,
                ...(m.protectedReason ? { protectedReason: m.protectedReason } : {}),
              })),
            completedMissionsCount: (state.dailyMissions ?? []).filter((m) => m.status === 'COMPLETED').length,
          },
        },
      };
    },
  },
  {
    name: 'set_xp_protection',
    domain: 'meta',
    permission: 'safe_autonomous',
    humanLabel: 'Proteção de XP',
    declaration: {
      name: 'set_xp_protection',
      description: 'Ativa ou encerra Proteção de XP diante de impossibilidade real (lesão, doença, viagem emergencial).',
      parameters: {
        type: Type.OBJECT,
        properties: {
          active: { type: Type.BOOLEAN, description: 'true ativa; false encerra.' },
          reason: { type: Type.STRING, description: 'Motivo contextual.' },
        },
        required: ['active'],
      },
    },
    execute: (state, args) => {
      const active = Boolean(args.active);
      const reason = asString(args.reason) ?? (active ? 'Impossibilidade real avaliada pela Dupla' : undefined);
      const nowIso = new Date().toISOString();

      const nextState = appendDecisionAudit(
        {
          ...state,
          xpProtection: active
            ? { active: true, reason, activatedAt: nowIso, activatedBy: 'guto' }
            : { active: false },
        },
        {
          toolName: 'set_xp_protection',
          humanLabel: active ? 'Proteção de XP ativada' : 'Proteção de XP encerrada',
          summary: active ? `Reserva protegida (${reason}).` : 'Proteção encerrada.',
          ok: true,
          timestamp: nowIso,
        },
      );

      return {
        nextState,
        result: {
          ok: true,
          humanLabel: active ? 'Proteção de XP ativada' : 'Proteção de XP encerrada',
          summary: active ? `Proteção de XP ativada: ${reason}.` : 'Proteção de XP encerrada.',
          data: { xpProtection: nextState.xpProtection },
        },
      };
    },
  },
  {
    name: 'propose_permanent_memory_or_setting',
    domain: 'meta',
    permission: 'requires_consent',
    humanLabel: 'Proposta permanente',
    declaration: {
      name: 'propose_permanent_memory_or_setting',
      description: 'Card de memória relacional ou metas. Não use para segurança física/alimentar.',
      parameters: {
        type: Type.OBJECT,
        properties: {
          kind: { type: Type.STRING, description: 'memory ou settings.' },
          title: { type: Type.STRING, description: 'Título curto.' },
          summary: { type: Type.STRING, description: 'O que muda permanentemente.' },
          memoryCategory: { type: Type.STRING, description: 'ambiente, preferencia, objetivo ou rotina.' },
          content: { type: Type.STRING, description: 'Conteúdo da memória.' },
          supersedesQuery: { type: Type.STRING, description: 'Memória antiga a substituir.' },
          dailyCalories: { type: Type.NUMBER, description: 'Meta kcal (1000-6500).' },
          proteinGrams: { type: Type.NUMBER, description: 'Meta proteína g (40-400).' },
          waterMl: { type: Type.NUMBER, description: 'Meta água ml (1000-8000).' },
          gymEnvironment: { type: Type.STRING, description: 'Novo local de treino.' },
        },
        required: ['kind', 'title', 'summary'],
      },
    },
    execute: (state, args) => {
      const kind = asString(args.kind);
      const title = asString(args.title);
      const summary = asString(args.summary);
      if (!title || !summary || (kind !== 'memory' && kind !== 'settings')) {
        return {
          nextState: state,
          result: {
            ok: false,
            summary: 'Proposta permanente inválida',
            error: 'Informe kind ("memory" ou "settings"), title e summary.',
          },
        };
      }

      if (kind === 'memory' && (args.memoryCategory === 'restricao' || args.memoryCategory === 'limitacao')) {
        return { nextState: state, result: { ok: false, summary: 'Segurança exige fatos oficiais', error:
          'Use record_operational_fact para proteção preventiva e propose_safety_readiness_confirmation para o card oficial.' } };
      }
      const nowIso = new Date().toISOString();
      const proposal: PendingProposal = {
        id: generateDeterministicId('prop'),
        type: kind === 'memory' ? 'save_permanent_memory' : 'update_settings',
        title,
        summary,
        impactDetail: 'Mudança permanente no perfil da Dupla. Só passa a valer se você confirmar.',
        payload:
          kind === 'memory'
            ? {
                category: asString(args.memoryCategory) ?? 'ambiente',
                content: asString(args.content) ?? summary,
                supersedesQuery: asString(args.supersedesQuery) ?? undefined,
              }
            : {
                dailyCalories: asNumber(args.dailyCalories) ?? undefined,
                proteinGrams: asNumber(args.proteinGrams) ?? undefined,
                waterMl: asNumber(args.waterMl) ?? undefined,
                gymEnvironment: asString(args.gymEnvironment) ?? undefined,
              },
        status: 'pending',
        createdAt: nowIso,
      };

      return {
        nextState: { ...state, proposals: [proposal, ...state.proposals] },
        result: {
          ok: true,
          humanLabel: 'Aguardando confirmação',
          summary: `PROPOSTA PENDENTE (ainda NÃO aplicada; aguarda confirmação do usuário no card): ${title}.`,
          proposalCreated: proposal,
          data: {
            proposalId: proposal.id,
            requiresUserConfirmation: true,
            appliedToState: false,
            executionStatus: 'pending_user_confirmation',
          },
        },
      };
    },
  },

  {
    name: 'query_cognitive_map',
    domain: 'core',
    permission: 'read',
    humanLabel: 'Mapa Cognitivo consultado',
    declaration: {
      name: 'query_cognitive_map',
      description:
        'Consulta sob demanda (drill-down) o Mapa Cognitivo hierárquico da Dupla (Níveis 1 a 6: identidade, perfil, rotina, contexto atual, episódios brutos imutáveis e aprendizados consolidados com suas evidências). Use quando precisar inspecionar detalhes ou evidências que não estão no resumo compacto.',
      parameters: {
        type: Type.OBJECT,
        properties: {
          level: {
            type: Type.STRING,
            description:
              'Nível desejado: all, identity, profile, routine, current_context, episodes ou learnings.',
          },
          query: {
            type: Type.STRING,
            description: 'Termo ou tema para buscar episódios e aprendizados relacionados.',
          },
          learningId: {
            type: Type.STRING,
            description: 'ID de um aprendizado específico (lrn-...) para ver todas as evidências de suporte e contradição.',
          },
        },
      },
    },
    execute: (state, args) => {
      const rawLevel = asString(args.level);
      const validLevels = new Set([
        'all',
        'identity',
        'profile',
        'routine',
        'current_context',
        'episodes',
        'learnings',
      ]);
      const level =
        rawLevel && validLevels.has(rawLevel)
          ? (rawLevel as
              | 'all'
              | 'identity'
              | 'profile'
              | 'routine'
              | 'current_context'
              | 'episodes'
              | 'learnings')
          : undefined;
      const query = asString(args.query) ?? undefined;
      const learningId = asString(args.learningId) ?? undefined;
      const data = queryCognitiveMap(state, { level, query, learningId });
      return {
        nextState: state,
        result: {
          ok: true,
          humanLabel: 'Mapa Cognitivo consultado',
          summary: learningId
            ? `Evidências do aprendizado ${learningId} consultadas.`
            : query
              ? `Mapa Cognitivo pesquisado para "${query}".`
              : `Nível "${level ?? 'all'}" do Mapa Cognitivo consultado.`,
          data: data as Record<string, unknown>,
        },
      };
    },
  },

  {
    name: 'complete_official_mission',
    domain: 'core',
    permission: 'safe_autonomous',
    humanLabel: 'Missão Oficial concluída',
    declaration: {
      name: 'complete_official_mission',
      description:
        'Registra o desfecho real em boa-fé da Missão Oficial única do dia (WORKOUT, HYDRATION ou DIET, +30 XP no máximo uma vez por dia) ou registra treino oportunista em dia de descanso/hidratação preservando a hidratação (+0 XP extra). Para desfechos de mérito (completed ou interrupted_adapted), exige userDeclarationQuote literal da mensagem do usuário neste turno.',
      parameters: {
        type: Type.OBJECT,
        properties: {
          missionType: {
            type: Type.STRING,
            description: 'WORKOUT, HYDRATION ou DIET. Opcional: assume a missão oficial de hoje.',
          },
          outcome: {
            type: Type.STRING,
            description:
              'OBRIGATÓRIO — desfecho real confirmado pela pessoa: completed, interrupted_adapted, partial, interrupted ou not_done. NUNCA assumir completed quando o desfecho estiver ausente ou incerto.',
          },
          userDeclarationQuote: {
            type: Type.STRING,
            description:
              'Trecho literal (cláusula completa) da mensagem do usuário neste turno que declara a conclusão da missão (obrigatório para completed ou interrupted_adapted).',
          },
          declarationType: {
            type: Type.STRING,
            description:
              'explicit_completion quando o usuário declarou claramente conclusão; partial_report, interrupted_report ou not_done_report caso contrário.',
          },
          opportunistic: {
            type: Type.BOOLEAN,
            description: 'true quando o usuário faz um treino extra/oportunista em dia cuja missão oficial era HYDRATION ou DIET.',
          },
          note: {
            type: Type.STRING,
            description: 'Observação curta do desfecho real.',
          },
        },
        required: ['outcome'],
      },
    },
    execute: (state, args, runtime) => {
      const rawType = asString(args.missionType)?.toUpperCase();
      const missionType =
        rawType === 'WORKOUT' || rawType === 'HYDRATION' || rawType === 'DIET'
          ? rawType
          : resolveOfficialDailyMission(state).type;
      const rawOutcome = asString(args.outcome);
      const outcome =
        rawOutcome === 'completed' ||
        rawOutcome === 'partial' ||
        rawOutcome === 'interrupted_adapted' ||
        rawOutcome === 'interrupted' ||
        rawOutcome === 'not_done'
          ? rawOutcome
          : 'unknown';
      const opportunistic = Boolean(args.opportunistic);
      const note = asString(args.note) ?? undefined;

      const auth = authorizeMissionCompletion({
        outcome,
        opportunistic,
        authority:
          runtime?.confirmationSource === 'ui_confirmation'
            ? { kind: 'ui_confirmation' }
            : {
                kind: 'model_turn',
                mode: runtime?.mode ?? 'chat',
                turnUserMessage: runtime?.userMessage ?? '',
                userDeclarationQuote: asString(args.userDeclarationQuote) ?? undefined,
                declarationType: asString(args.declarationType) ?? undefined,
              },
      });

      if (!auth.allowed) {
        return {
          nextState: state,
          result: {
            ok: false,
            humanLabel: 'Missão oficial',
            summary:
              auth.reason ??
              'Conclusão da missão oficial bloqueada sem declaração explícita do usuário.',
            error:
              auth.reason ??
              'Conclusão da missão oficial bloqueada pela autoridade de domínio.',
            xpAwarded: 0,
            data: {
              requiresExplicitUserConfirmation: Boolean(auth.requiresExplicitUserConfirmation),
              xpDelta: 0,
              xpTotal: state.xpTotal,
            },
          },
        };
      }

      const res = completeOfficialDailyMission(state, {
        type: missionType,
        outcome,
        opportunisticLabel: opportunistic ? (note ?? 'Treino oportunista') : undefined,
        note,
      });

      const summary =
        outcome === 'unknown'
          ? `Desfecho real da missão (${res.mission.type}) ainda não confirmado — mantida em aberto (+0 XP) até confirmação explícita.`
          : opportunistic && res.xpAwarded === 0
            ? `Treino oportunista registrado preservando a missão oficial de hoje (+0 XP extra).`
            : res.xpAwarded > 0
              ? `Missão oficial (${res.mission.type}) registrada como ${outcome} (+${res.xpAwarded} XP).`
              : `Missão oficial (${res.mission.type}) atualizada (${outcome}; +0 XP).`;

      const nextState = appendDecisionAudit(res.nextState, {
        toolName: 'complete_official_mission',
        humanLabel: 'Missão oficial',
        summary,
        ok: outcome !== 'unknown',
        timestamp: new Date().toISOString(),
        xpAwarded: res.xpAwarded,
      });

      const isUnconfirmedOutcome = !opportunistic && outcome === 'unknown';

      return {
        nextState,
        result: {
          ok: !isUnconfirmedOutcome,
          humanLabel: 'Missão oficial',
          summary,
          ...(isUnconfirmedOutcome
            ? {
                error:
                  'Desfecho real da missão ausente ou desconhecido (unknown). Informe completed, interrupted_adapted, partial, interrupted ou not_done.',
              }
            : {}),
          xpAwarded: res.xpAwarded,
          data: {
            mission: res.mission,
            xpDelta: res.xpAwarded,
            xpTotal: nextState.xpTotal,
          },
        },
      };
    },
  },
  {
    name: 'cancel_or_reschedule_commitment',
    domain: 'core',
    permission: 'requires_consent',
    humanLabel: 'Alteração de compromisso (card)',
    declaration: {
      name: 'cancel_or_reschedule_commitment',
      description:
        'Cancela ou remarca um compromisso real da agenda (ex: viagem cancelada, reunião movida). ALTERAÇÃO MATERIAL: para compromisso OFICIAL confirmado, cria CARD de confirmação (proposta) — o cancelamento/remarcação e a cascata sobre ações dependentes só acontecem quando o usuário confirmar o card. action=\"complete\" (registrar desfecho) segue direto, assim como cancelar uma proposta ainda pendente.',
      parameters: {
        type: Type.OBJECT,
        properties: {
          commitmentIdOrTitle: {
            type: Type.STRING,
            description: 'ID ou trecho do título do compromisso existente.',
          },
          action: {
            type: Type.STRING,
            description: '\"cancel\" para cancelar, \"reschedule\" para remarcar ou \"complete\" para marcar como concluído.',
          },
          newDate: {
            type: Type.STRING,
            description: 'Nova data YYYY-MM-DD (obrigatório quando action="reschedule").',
          },
          newStartTime: {
            type: Type.STRING,
            description: 'Novo horário inicial HH:mm (opcional).',
          },
          newEndTime: {
            type: Type.STRING,
            description: 'Novo horário final HH:mm (opcional).',
          },
          clearTime: {
            type: Type.BOOLEAN,
            description: 'CONTR-06: true SOMENTE quando a intenção é REMOVER o horário (o usuário diz que o horário não vale mais, sem informar um novo). Distinto de omitir o horário para preservá-lo.',
          },
          reason: {
            type: Type.STRING,
            description: 'Motivo curto da mudança.',
          },
        },
        required: ['commitmentIdOrTitle', 'action'],
      },
    },
    execute: (state, args, runtime) => {
      // Fusão (Est.1): action=complete delega ao executor preservado de status.
      if (asString(args.action) === 'complete') {
        const ref = asString(args.commitmentIdOrTitle) ?? '';
        return executeGutoCapability(
          state,
          'resolve_commitment_status',
          { commitmentId: ref, titleQuery: ref, status: 'concluido' },
          runtime,
        );
      }
      const commitmentIdOrTitle = asString(args.commitmentIdOrTitle);
      const action = asString(args.action) === 'reschedule' ? 'reschedule' : 'cancel';
      if (!commitmentIdOrTitle) {
        return {
          nextState: state,
          result: { ok: false, summary: 'Compromisso não informado', error: 'Informe commitmentIdOrTitle.' },
        };
      }
      const normNeedle = normalizeText(commitmentIdOrTitle);
      const matched = state.commitments.find(
        (c) =>
          c.status !== 'cancelado' &&
          (c.id === commitmentIdOrTitle || normalizeText(c.title).includes(normNeedle)),
      );
      if (!matched) {
        // Se ainda era uma PROPOSTA PENDENTE (não confirmada em commitments) e o usuário cancelou,
        // resolve/rejeita a proposta correspondente preservando histórico e compromissos independentes.
        if (action === 'cancel') {
          const pendingMatches = state.proposals.filter((p) => {
            if (p.status !== 'pending') return false;
            if (p.id === commitmentIdOrTitle) return true;
            const titleHay = normalizeText(`${String(p.payload.title ?? '')} ${p.title} ${p.summary}`);
            return normNeedle.length >= 3 && titleHay.includes(normNeedle);
          });
          if (pendingMatches.length === 1) {
            const targetProp = pendingMatches[0];
            const reason = asString(args.reason) ?? 'Proposta cancelada pelo usuário antes da confirmação.';
            const rejectedState = appendDecisionAudit(
              rejectProposal(state, targetProp.id, reason),
              {
                toolName: 'cancel_or_reschedule_commitment',
                humanLabel: 'Proposta pendente cancelada',
                summary: `Proposta ainda não confirmada "${targetProp.title}" (${targetProp.id}) cancelada/encerrada.`,
                ok: true,
                timestamp: new Date().toISOString(),
                xpAwarded: 0,
              },
            );
            return {
              nextState: rejectedState,
              result: {
                ok: true,
                humanLabel: 'Proposta pendente cancelada',
                summary: `Proposta ainda não confirmada "${targetProp.title}" cancelada (não havia compromisso oficial confirmado na agenda).`,
                data: {
                  appliedToState: true,
                  wasUnconfirmedProposal: true,
                  resolvedPendingProposalId: targetProp.id,
                  title: targetProp.title,
                },
              },
            };
          }
          if (pendingMatches.length > 1) {
            return {
              nextState: state,
              result: {
                ok: false,
                summary: 'Mais de uma proposta pendente correspondente',
                error: `Existem ${pendingMatches.length} propostas pendentes correspondentes (${pendingMatches.map((p) => `${p.id}: ${p.title}`).join(', ')}). Informe o ID exato.`,
              },
            };
          }
        }
        return {
          nextState: state,
          result: {
            ok: false,
            summary: 'Compromisso ou proposta não encontrado',
            error: `Nenhum compromisso confirmado ou proposta pendente correspondente a "${commitmentIdOrTitle}" foi encontrado.`,
          },
        };
      }
      // FLOORPLAN-CARDS (decisão do fundador, 16/12/2026): cancelar/remarcar
      // compromisso OFICIAL pelo chat é alteração material — vira CARD
      // (proposta reschedule_commitment; cancelamento com cancel=true). A
      // cascata só executa na confirmação, via commitProposal. Registrar
      // desfecho (complete) e cancelar proposta pendente seguem diretos.
      const newDate = asString(args.newDate) ?? undefined;
      const newStartTime = asString(args.newStartTime) ?? undefined;
      const newEndTime = asString(args.newEndTime) ?? undefined;
      const clearTime = args.clearTime === true;
      if (action === 'reschedule' && !newDate && !newStartTime && !newEndTime && !clearTime) {
        return {
          nextState: state,
          result: {
            ok: false,
            summary: 'Remarcação sem mudança informada',
            error: 'Para remarcar, informe a nova data e/ou o novo horário dito pela pessoa.',
          },
        };
      }
      const card = getCommitmentCardCopy(state.settings.language);
      const nowIso = new Date().toISOString();
      const proposalId = generateDeterministicId('prop');
      let proposalsState = state;
      for (const p of state.proposals.filter(
        (p) => p.status === 'pending' && p.type === 'reschedule_commitment' && p.payload.commitmentId === matched.id,
      )) {
        proposalsState = rejectProposal(
          proposalsState,
          p.id,
          'Substituída por nova proposta de alteração do mesmo compromisso.',
          proposalId,
          'superseded',
        );
      }
      const reasonText = asString(args.reason);
      const proposal: PendingProposal = {
        id: proposalId,
        type: 'reschedule_commitment',
        title:
          action === 'cancel'
            ? `${card.cancelPrefix}${matched.title}`
            : `${card.reschedulePrefix}${matched.title}`,
        summary:
          action === 'cancel'
            ? `${matched.title} ${card.dateConnector} ${matched.date} (${matched.startTime}–${matched.endTime})`
            : `${matched.title} ${card.dateConnector} ${newDate ?? matched.date} (${newStartTime ?? matched.startTime}–${newEndTime ?? (clearTime ? card.timeUnknownLabel : matched.endTime)})`,
        impactDetail: card.impactDefault,
        payload: {
          commitmentId: matched.id,
          title: matched.title,
          ...(action === 'cancel'
            ? { cancel: true }
            : {
                ...(newDate ? { date: newDate } : {}),
                ...(newStartTime ? { startTime: newStartTime } : {}),
                ...(newEndTime ? { endTime: newEndTime } : {}),
                ...(clearTime ? { clearTime: true } : {}),
              }),
          ...(reasonText ? { reason: reasonText } : {}),
        },
        status: 'pending',
        createdAt: nowIso,
        originSource: 'chat',
        dependsOnCommitmentId: matched.id,
      };
      return {
        nextState: { ...state, proposals: [proposal, ...proposalsState.proposals] },
        result: {
          ok: true,
          humanLabel: 'Aguardando confirmação',
          summary:
            action === 'cancel'
              ? `PROPOSTA PENDENTE (aguarda confirmação no card): cancelar "${matched.title}" (${matched.date}). O compromisso segue oficial até a confirmação.`
              : `PROPOSTA PENDENTE (aguarda confirmação no card): remarcar "${matched.title}" para ${newDate ?? matched.date}. O compromisso segue na data atual até a confirmação.`,
          proposalCreated: proposal,
          data: {
            proposalId: proposal.id,
            requiresUserConfirmation: true,
            appliedToState: false,
            executionStatus: 'pending_user_confirmation',
            commitmentId: matched.id,
            title: matched.title,
            action,
          },
        },
      };
    },
  },
  {
    name: 'resolve_pending_proposal',
    domain: 'core',
    permission: 'safe_autonomous',
    humanLabel: 'Proposta pendente encerrada',
    declaration: {
      name: 'resolve_pending_proposal',
      description:
        'Cancela ou recusa explicitamente uma PROPOSTA PENDENTE (card ainda não confirmado pelo usuário) no banco oficial, preservando o histórico e sem afetar compromissos independentes. Use quando o usuário recusar, cancelar ou corrigir uma proposta anterior que deve deixar de ficar pendente.',
      parameters: {
        type: Type.OBJECT,
        properties: {
          proposalId: {
            type: Type.STRING,
            description: 'ID exato da proposta pendente (preferencial, obtido em pendingProposals).',
          },
          titleQuery: {
            type: Type.STRING,
            description: 'Trecho do título/resumo da proposta pendente se não houver ID.',
          },
          resolution: { type: Type.STRING, enum: ['reject', 'cancel'], description: 'Recusa do card ou desistência do evento proposto.' },
          reason: {
            type: Type.STRING,
            description: 'Motivo objetivo do cancelamento/recusa/correção.',
          },
        },
      },
    },
    execute: (state, args) => {
      const proposalId = asString(args.proposalId);
      const titleQuery = asString(args.titleQuery);
      const reason = asString(args.reason) ?? 'Proposta recusada/cancelada pelo usuário.';
      if (!proposalId && !titleQuery) {
        return {
          nextState: state,
          result: {
            ok: false,
            summary: 'Identificador da proposta obrigatório',
            error: 'Informe proposalId ou titleQuery da proposta pendente a encerrar.',
          },
        };
      }
      const normQuery = titleQuery ? normalizeText(titleQuery) : '';
      const matches = state.proposals.filter((p) => {
        if (p.status !== 'pending') return false;
        if (proposalId) return p.id === proposalId;
        const hay = normalizeText(`${String(p.payload.title ?? '')} ${p.title} ${p.summary}`);
        return normQuery.length >= 3 && hay.includes(normQuery);
      });
      if (matches.length === 0) {
        return {
          nextState: state,
          result: {
            ok: false,
            summary: 'Proposta pendente não encontrada',
            error: `Nenhuma proposta pendente encontrada para "${proposalId ?? titleQuery}".`,
          },
        };
      }
      if (matches.length > 1) {
        return {
          nextState: state,
          result: {
            ok: false,
            summary: 'Mais de uma proposta pendente correspondente',
            error: `Mais de uma proposta pendente corresponde (${matches.map((m) => `${m.id}: ${m.title}`).join(', ')}). Informe proposalId exato.`,
          },
        };
      }
      const target = matches[0];
      const nowIso = new Date().toISOString();
      const nextState = appendDecisionAudit(rejectProposal(state, target.id, reason, undefined, args.resolution === 'reject' ? 'rejected' : 'cancelled'), {
        toolName: 'resolve_pending_proposal',
        humanLabel: 'Proposta pendente recusada',
        summary: `Proposta pendente "${target.title}" (${target.id}) encerrada: ${reason}`,
        ok: true,
        timestamp: nowIso,
        xpAwarded: 0,
      });
      return {
        nextState,
        result: {
          ok: true,
          humanLabel: 'Proposta pendente recusada',
          summary: `Proposta pendente "${target.title}" encerrada (não está mais aberta).`,
          data: {
            appliedToState: true,
            resolvedPendingProposalId: target.id,
            previousTitle: target.title,
            status: 'rejected',
          },
        },
      };
    },
  },
  {
    name: 'resolve_food_restriction',
    domain: 'nutrition',
    permission: 'safe_autonomous',
    humanLabel: 'Restrição alimentar esclarecida',
    declaration: {
      name: 'resolve_food_restriction',
      description:
        'Confirma, corrige ou propõe remoção de uma restrição alimentar (ex: usuário confirmou que "plango" era "frango", ou resolveu contradição). ATENÇÃO: remover uma alergia, intolerância ou proteção preventiva NUNCA ocorre silenciosamente — cria Card de Confirmação explícito obrigatório.',
      parameters: {
        type: Type.OBJECT,
        properties: {
          rawOrId: {
            type: Type.STRING,
            description: 'ID ou texto original do item pendente (ex: "plango").',
          },
          resolution: {
            type: Type.STRING,
            description: '"confirm" para confirmar/corrigir a exclusão ou "remove" se foi erro de digitação e o usuário come normalmente.',
          },
          canonicalName: {
            type: Type.STRING,
            description: 'Nome corrigido/confirmado do alimento ou restrição (ex: "frango").',
          },
          classification: {
            type: Type.STRING,
            description: 'allergy, intolerance, ethical ou preference.',
          },
          retractionReason: {
            type: Type.STRING,
            description: 'Motivo declarado pelo usuário quando resolution="remove".',
          },
        },
        required: ['rawOrId', 'resolution'],
      },
    },
    execute: (state, args, runtime) => {
      const rawOrId = asString(args.rawOrId);
      const resolution = asString(args.resolution) === 'remove' ? 'remove' : 'confirm';
      if (!rawOrId) {
        return {
          nextState: state,
          result: { ok: false, summary: 'Item pendente não informado', error: 'Informe rawOrId.' },
        };
      }
      const clsRaw = asString(args.classification);
      const classification =
        clsRaw === 'allergy' || clsRaw === 'intolerance' || clsRaw === 'ethical' || clsRaw === 'preference'
          ? clsRaw
          : undefined;
      const canonicalName = asString(args.canonicalName) ?? undefined;
      const retractionReason = asString(args.retractionReason) ?? undefined;

      const existingList = state.foodRestrictions ?? [];
      const normNeedle = rawOrId.toLowerCase().trim();
      const matchedItem = existingList.find(
        (i) =>
          i.id === rawOrId ||
          i.normalizedTarget.toLowerCase() === normNeedle ||
          i.rawText.toLowerCase().trim() === normNeedle,
      );
      if (!matchedItem) {
        return {
          nextState: state,
          result: {
            ok: false,
            summary: `Item "${rawOrId}" não encontrado nas restrições pendentes.`,
            error: `Restrição "${rawOrId}" não encontrada.`,
          },
        };
      }

      // Guard rail: retracting ANY protected health restriction (allergy, intolerance, protectiveSafetyHold)
      // via chat/model NEVER executes autonomously — requires explicit user confirmation via Proposal Card!
      if (
        resolution === 'remove' &&
        isProtectedHealthRestriction(matchedItem) &&
        !runtime?.uiConfirmedRetraction
      ) {
        const nowIso = new Date().toISOString();
        const proposal: PendingProposal = {
          id: generateDeterministicId('prop'),
          type: 'retract_food_restriction',
          title: `Confirmar remoção da proteção alimentar: ${matchedItem.normalizedTarget}`,
          summary: `Remover "${matchedItem.rawText}" (${matchedItem.classification}) das suas restrições de segurança alimentar.`,
          impactDetail:
            retractionReason ||
            'Esta restrição protege sua prescrição contra alergia/reação adversa. Ela permanece ativa até você confirmar explicitamente a retratação.',
          payload: {
            restrictionId: matchedItem.id,
            rawText: matchedItem.rawText,
            normalizedTarget: matchedItem.normalizedTarget,
            classification: matchedItem.classification,
            reason:
              retractionReason ||
              'Usuário solicitou confirmação explícita para retratar restrição alimentar protegida.',
          },
          status: 'pending',
          createdAt: nowIso,
        };
        const nextStateWithProposal: GutoState = {
          ...state,
          proposals: [proposal, ...state.proposals],
        };
        return {
          nextState: nextStateWithProposal,
          result: {
            ok: false,
            humanLabel: 'Confirmação de segurança obrigatória',
            summary: `A proteção alimentar "${matchedItem.rawText}" permanece ativa. Card de confirmação explícita criado antes de qualquer remoção.`,
            error: `Retratação de restrição de saúde/proteção ("${matchedItem.rawText}") exige confirmação explícita do usuário no card antes de ser aplicada.`,
            proposalCreated: proposal,
            data: {
              requiresUserConfirmation: true,
              proposalId: proposal.id,
              protectedRestriction: matchedItem,
            },
          },
        };
      }

      const detailed = resolveFoodRestrictionClarificationDetailed({
        existing: existingList,
        restrictionId: matchedItem.id,
        action: resolution === 'remove' ? 'retract' : 'confirm',
        resolvedTarget: canonicalName,
        classification,
        explicitConfirmation: Boolean(runtime?.uiConfirmedRetraction),
        retractionReason,
      });

      if (!detailed.ok) {
        return {
          nextState: state,
          result: {
            ok: false,
            humanLabel: 'Proteção alimentar preservada',
            summary: detailed.blockedReason ?? 'Retratação bloqueada por segurança alimentar.',
            error: detailed.blockedReason ?? 'Retratação exige confirmação explícita.',
            data: {
              requiresUserConfirmation: true,
              protectedRestriction: matchedItem,
            },
          },
        };
      }

      const nextList = detailed.items;
      const resolvedItem = nextList.find((i) => i.id === matchedItem.id) ?? null;
      const confirmedList = nextList
        .filter((i) => i.status === 'confirmed')
        .map((i) => i.normalizedTarget)
        .join(', ');

      let nextState: GutoState = {
        ...state,
        foodRestrictions: nextList,
        activation: {
          ...state.activation,
          calibration: {
            ...state.activation.calibration,
            eatsEverything: confirmedList.length === 0,
            dietaryRestrictions: confirmedList || '',
          },
        },
      };

      if (resolution === 'confirm' && resolvedItem) {
        const upserted = upsertOperationalFact({
          existingFacts: nextState.operationalFacts,
          factType:
            resolvedItem.classification === 'allergy' ||
            resolvedItem.classification === 'intolerance'
              ? 'FOOD_CONSTRAINT'
              : 'FOOD_EXCLUSION',
          canonicalKey: `food:${resolvedItem.normalizedTarget}`,
          summary: `Restrição alimentar (${resolvedItem.classification}): ${resolvedItem.normalizedTarget}`,
          source: 'user_declared',
          activeDate: state.activeDate,
          newId: generateDeterministicId('fact-food'),
        });
        nextState = {
          ...nextState,
          operationalFacts: upserted.facts,
        };
      }

      // Immediately synchronize dietPlan.safetyBlocked with the resolved food restrictions (F11)
      // Resolver um item isolado NUNCA auto-confirma a prontidão alimentar inteira (`pending_confirmation` permanece até aceite explícito).
      const postExclusions = collectAllConfirmedFoodExclusions(nextState);
      const postPending = hasMaterialPendingFoodSafetyBlock(nextState);
      const prevReadiness = resolveSafetyReadiness(nextState);
      const nextFoodReadiness = prevReadiness.food;
      const isProDiet = isProfessionalProtectedDietPlan(nextState.dietPlan);
      const rebuiltDietPlan =
        nextFoodReadiness === 'confirmed' &&
        !postPending.blocked &&
        !isProDiet &&
        nextState.dietPlan.slots.length === 0
          ? buildPersonalizedDietPlan({
              calibration: nextState.activation.calibration,
              settings: nextState.settings,
              confirmedExclusions: postExclusions,
            })
          : nextState.dietPlan;
      const postValidation =
        postExclusions.length > 0
          ? validateDietPlanAgainstRestrictions(rebuiltDietPlan.slots, postExclusions)
          : { valid: true, violations: [] };
      const isNowBlocked =
        nextFoodReadiness !== 'confirmed' || !postValidation.valid || postPending.blocked;
      nextState = {
        ...nextState,
        safetyReadiness: {
          ...prevReadiness,
          food: nextFoodReadiness,
        },
        dietPlan: {
          ...rebuiltDietPlan,
          safetyBlocked: isNowBlocked ? true : false,
          safetyConflictReason: !postValidation.valid
            ? `Prescrição alimentar suspensa por segurança: conflito em ${postValidation.violations.map((v) => `${v.foodName} (${v.slotLabel})`).join(', ')}.`
            : postPending.blocked
              ? `Restrição alimentar pendente de esclarecimento (${postPending.pendingItems.map((p) => p.rawText).join(', ')}).`
              : nextFoodReadiness !== 'confirmed'
                ? 'Aguardando confirmação alimentar explícita no card do chat antes de liberar a dieta.'
                : undefined,
        },
      };

      const summary =
        resolution === 'remove'
          ? `Item "${rawOrId}" removido da lista de restrições alimentares.`
          : `Restrição "${rawOrId}" esclarecida como "${resolvedItem?.normalizedTarget ?? canonicalName ?? rawOrId}".`;

      nextState = appendDecisionAudit(nextState, {
        toolName: 'resolve_food_restriction',
        humanLabel: 'Restrição alimentar atualizada',
        summary,
        ok: true,
        timestamp: new Date().toISOString(),
      });

      return {
        nextState,
        result: {
          ok: true,
          humanLabel: 'Restrição alimentar atualizada',
          summary,
          data: {
            resolvedItem,
            pendingCount: nextList.filter((i) => i.status === 'pending_clarification').length,
            confirmedExclusions: collectAllConfirmedFoodExclusions(nextState),
            dietSafetyBlocked: Boolean(nextState.dietPlan.safetyBlocked),
          },
        },
      };
    },
  },
  {
    name: 'propose_safety_readiness_confirmation',
    domain: 'core',
    permission: 'requires_consent',
    humanLabel: 'Card de confirmação de segurança',
    declaration: {
      name: 'propose_safety_readiness_confirmation',
      description:
        'Cria um CARD OFICIAL de aprovação explícita pelo usuário para confirmar prontidão física OU prontidão alimentar. REGRA CRÍTICA: ausência de informação (usuário dizendo que ainda não declarou/informou se tem alergias ou limitações) NÃO É ausência de alergia — NUNCA crie declarationKind="no_restrictions" ou eatsEverything=true se a pessoa disse que ainda não declarou ou está em dúvida! Separe sempre físico e alimentação em cards distintos.',
      parameters: {
        type: Type.OBJECT,
        properties: {
          domain: {
            type: Type.STRING,
            description: '"physical" (prontidão física/treino) ou "food" (prontidão alimentar/dieta).',
          },
          declarationKind: {
            type: Type.STRING,
            description: '"no_restrictions" (SOMENTE quando a pessoa afirmou explicitamente não ter alergias/limitações) ou "restrictions_declared" (restrições/limitações declaradas).',
          },
          summary: {
            type: Type.STRING,
            description: 'Resumo curto e objetivo do que o usuário declarou para confirmar no card.',
          },
          limitations: {
            type: Type.STRING,
            description: 'Opcional (domain=physical): limitações físicas declaradas ou vazio se nenhuma.',
          },
          naoComoText: {
            type: Type.STRING,
            description: 'Opcional (domain=food): restrições alimentares declaradas ou vazio se nenhuma.',
          },
          eatsEverything: {
            type: Type.BOOLEAN,
            description: 'Opcional (domain=food): true SOMENTE se o usuário afirmou explicitamente não ter alergias nem restrições.',
          },
        },
        required: ['domain', 'summary'],
      },
    },
    execute: (state, args, runtime) => {
      const rawDomain = asString(args.domain)?.toLowerCase();
      const domain = rawDomain === 'physical' || rawDomain === 'food' ? rawDomain : null;
      if (!domain) {
        return {
          nextState: state,
          result: {
            ok: false,
            summary: 'Domínio inválido para confirmação de prontidão',
            error: 'Informe domain="physical" ou domain="food".',
          },
        };
      }
      const declarationKind = asString(args.declarationKind) ?? 'no_restrictions';
      const limitations = typeof args.limitations === 'string' ? args.limitations.trim() : undefined;
      const naoComoText = typeof args.naoComoText === 'string' ? args.naoComoText.trim() : undefined;
      const eatsEverything = typeof args.eatsEverything === 'boolean' ? args.eatsEverything : undefined;
      const claimsNoRestrictions = declarationKind === 'no_restrictions' || eatsEverything === true;

      if (domain === 'food') {
        // Distinção UNKNOWN vs ABSENT (recuperado de declaration-semantics.ts do GUTO original):
        // ausência de informação ("ainda não declarei alergias", dúvida ou hipótese) NUNCA autoriza card `no_restrictions`.
        if (claimsNoRestrictions && runtime?.userMessage) {
          const interpreted = interpretFoodDeclaration(runtime.userMessage);
          if (interpreted.state === 'UNKNOWN' || !interpreted.explicitAbsenceDeclared) {
            return {
              nextState: state,
              result: {
                ok: false,
                humanLabel: 'Ausência de informação não confirma ausência de alergia',
                summary:
                  'A mensagem atual não afirma explicitamente ausência de alergias/restrições (estado UNKNOWN) — card de "sem restrições" bloqueado.',
                error:
                  'Ausência de informação não equivale a ausência de alergia. Pergunte diretamente antes de propor confirmação.',
                data: { appliedToState: false, assertionState: interpreted.state },
              },
            };
          }
        }
        const pendingBlock = hasMaterialPendingFoodSafetyBlock(state);
        if (pendingBlock.blocked) {
          return {
            nextState: state,
            result: {
              ok: false,
              humanLabel: 'Pendência alimentar em aberto',
              summary: `Não é possível propor liberação alimentar enquanto há pendência não esclarecida (${pendingBlock.pendingItems.map((p) => p.rawText).join(', ')}).`,
              error: 'Esclareça todas as pendências alimentares antes de propor a confirmação da dieta.',
              data: {
                appliedToState: false,
                pendingClarifications: pendingBlock.pendingItems.map((p) => p.rawText),
              },
            },
          };
        }
        const activeFoodRestrictions = (state.foodRestrictions ?? []).filter(
          (r) => r.status !== 'retracted',
        );
        // CONTR-05: a identidade da restrição é o ALVO, não o par
        // (alvo, classificação reinterpretada). Exigir coincidência exata
        // de classificação bloqueava o card mesmo com o alimento já
        // registrado sob outra classificação — a classificação ARMAZENADA
        // é a autoridade e prevalece no merge/confirmação (DOT-03).
        if (runtime?.requireFactEvidence && naoComoText && parseNaoComoRestrictions(naoComoText, 'chat').some((item) =>
          !activeFoodRestrictions.some((stored) => stored.normalizedTarget === item.normalizedTarget))) {
          return { nextState: state, result: { ok: false, summary: 'Card inclui restrição que ainda não foi registrada',
            error: 'Registre primeiro a declaração própria com citação exata para que a proteção preceda o card.' } };
        }
        const activeFoodFacts = getActiveOperationalFacts(state.operationalFacts, state.activeDate).filter(
          (f) => f.factType === 'FOOD_CONSTRAINT' || f.factType === 'FOOD_EXCLUSION',
        );
        if (claimsNoRestrictions && (activeFoodRestrictions.length > 0 || activeFoodFacts.length > 0)) {
          return {
            nextState: state,
            result: {
              ok: false,
              humanLabel: 'Proposta contradita por restrição ativa',
              summary: 'Já existe restrição ou alergia alimentar registrada no perfil — não é permitido propor card afirmando ausência de restrições.',
              error: 'Contradição de segurança alimentar: restrições/alergias já registradas impedem card de ausência de restrições.',
              data: { appliedToState: false },
            },
          };
        }
      }
      if (domain === 'physical' && claimsNoRestrictions) {
        const activePhysical = getActiveOperationalFacts(state.operationalFacts, state.activeDate, {
          factType: 'PHYSICAL_CONSTRAINT',
        });
        if (activePhysical.length > 0) {
          return {
            nextState: state,
            result: {
              ok: false,
              humanLabel: 'Proposta contradita por limitação física',
              summary: 'Já existe limitação física registrada — não é permitido propor card afirmando ausência de limitações.',
              error: 'Contradição de segurança física: limitação ativa impede card de ausência de limitações.',
              data: { appliedToState: false },
            },
          };
        }
      }
      const nowIso = new Date().toISOString();
      const lang = state.settings.language;
      const localizedTitle =
        domain === 'physical'
          ? lang === 'it-IT'
            ? 'Conferma prontezza fisica'
            : lang === 'en-US'
              ? 'Confirm physical readiness'
              : 'Confirmar prontidão física'
          : lang === 'it-IT'
            ? 'Conferma prontezza alimentare'
            : lang === 'en-US'
              ? 'Confirm nutrition readiness'
              : 'Confirmar prontidão alimentar';
      const localizedDefaultSummary =
        domain === 'physical'
          ? lang === 'it-IT'
            ? 'Confermare le condizioni fisiche per l’allenamento'
            : lang === 'en-US'
              ? 'Confirm physical conditions for training'
              : 'Confirmar condições físicas para treino'
          : lang === 'it-IT'
            ? 'Confermare le condizioni alimentari per il piano nutrizionale'
            : lang === 'en-US'
              ? 'Confirm dietary conditions for your nutrition plan'
              : 'Confirmar condições alimentares para dieta';
      const localizedImpact =
        domain === 'physical'
          ? lang === 'it-IT'
            ? 'Confermando, GUTO registra la tua condizione fisica e verifica l’allenamento rispetto a eventuali limitazioni (la scheda del Coach resta invariata).'
            : lang === 'en-US'
              ? 'By confirming, GUTO records your physical condition and validates your workout against any limitations (your Coach plan stays protected).'
              : 'Ao confirmar, o GUTO registra sua condição física e valida a sessão de treino contra eventuais limitações (a ficha do Coach permanece preservada).'
          : lang === 'it-IT'
            ? 'Confermando, GUTO registra la tua prontezza alimentare e libera il piano rispettando tutte le restrizioni attive.'
            : lang === 'en-US'
              ? 'By confirming, GUTO records your nutrition readiness and unlocks your plan while respecting all active restrictions.'
              : 'Ao confirmar, o GUTO registra sua prontidão alimentar e libera a dieta respeitando todas as restrições ativas.';
      const localizedSuperseded =
        lang === 'it-IT'
          ? 'Sostituita da una nuova proposta di conferma di prontezza.'
          : lang === 'en-US'
            ? 'Replaced by a newer readiness confirmation proposal.'
            : 'Substituída por nova proposta de confirmação de prontidão.';
      const summary = asString(args.summary) ?? localizedDefaultSummary;
      const newProposalId = generateDeterministicId('prop-ready');
      const activeRestrictionIds =
        domain === 'food'
          ? (state.foodRestrictions ?? []).filter((r) => r.status !== 'retracted').map((r) => r.id)
          : undefined;

      const proposal: PendingProposal = {
        id: newProposalId,
        type: 'confirm_safety_readiness',
        title: localizedTitle,
        summary,
        impactDetail: localizedImpact,
        payload: {
          domain,
          declarationKind,
          ...(limitations !== undefined ? { limitations } : {}),
          ...(naoComoText !== undefined ? { naoComoText } : {}),
          ...(eatsEverything !== undefined ? { eatsEverything } : {}),
        },
        originSource: 'chat',
        proposalVersion: 1,
        ...(activeRestrictionIds !== undefined ? { basedOnRestrictionIds: activeRestrictionIds } : {}),
        ...(domain === 'food' ? { basedOnFoodVersion: state.foodSafetyVersion ?? 0 } : {}),
        ...(domain === 'physical' ? { basedOnPhysicalVersion: state.physicalSafetyVersion ?? 0 } : {}),
        status: 'pending',
        createdAt: nowIso,
      };

      const nextProposals = state.proposals.map((p) =>
        p.type === 'confirm_safety_readiness' && p.status === 'pending' && p.payload.domain === domain
          ? {
              ...p,
              status: 'rejected' as const,
              resolvedAt: nowIso,
              invalidationReason: localizedSuperseded,
              supersededByProposalId: newProposalId,
            }
          : p,
      );

      const nextState: GutoState = {
        ...state,
        proposals: [proposal, ...nextProposals],
      };

      return {
        nextState,
        result: {
          ok: true,
          humanLabel: proposal.title,
          summary: `Card de aprovação criado: ${proposal.title} (aguarda aceite explícito do usuário).`,
          proposalCreated: proposal,
          data: {
            outcomeKind: 'pending_proposal',
            appliedToState: false,
            domain,
            proposalId: proposal.id,
          },
        },
      };
    },
  },
  {
    name: 'update_calibration_profile',
    domain: 'meta',
    permission: 'safe_autonomous',
    humanLabel: 'Calibragem atualizada',
    declaration: {
      name: 'update_calibration_profile',
      description:
        'Atualiza dados reais da calibragem (idade, peso, altura, limitações físicas/patologias declaradas ou campo NÃO COMO). Quando o usuário confirmar ausência de dores/limitações ou ausência de restrições alimentares (confirmPhysicalReadiness / confirmFoodReadiness), encaminha automaticamente para um CARD OFICIAL de aceite sem auto-confirmar sozinho.',
      parameters: {
        type: Type.OBJECT,
        properties: {
          age: { type: Type.NUMBER },
          weightKg: { type: Type.NUMBER },
          heightCm: { type: Type.NUMBER },
          limitations: { type: Type.STRING, description: 'Limitações físicas ou patologias declaradas pelo usuário (vazio quando declarar ausência).' },
          naoComoText: { type: Type.STRING, description: 'Lista atualizada de alimentos/restrições no campo NÃO COMO.' },
          eatsEverything: { type: Type.BOOLEAN },
          confirmPhysicalReadiness: { type: Type.BOOLEAN, description: 'true quando o usuário declarar que está pronto para confirmar condições físicas (gera card de aceite).' },
          confirmFoodReadiness: { type: Type.BOOLEAN, description: 'true quando o usuário declarar que está pronto para confirmar condições alimentares (gera card de aceite).' },
        },
      },
    },
    execute: (state, args) => {
      const rawLimitations = typeof args.limitations === 'string' ? args.limitations : undefined;
      const rawNaoComo = typeof args.naoComoText === 'string' ? args.naoComoText : undefined;
      const eatsEverything = typeof args.eatsEverything === 'boolean' ? args.eatsEverything : undefined;
      const prevReadiness = resolveSafetyReadiness(state);
      const wantsPhysicalConfirmCard =
        args.confirmPhysicalReadiness === true ||
        (rawLimitations !== undefined && rawLimitations.trim() === '' && prevReadiness.physical !== 'confirmed');
      const wantsFoodConfirmCard =
        args.confirmFoodReadiness === true ||
        (eatsEverything === true && prevReadiness.food !== 'confirmed');

      let nextState = updateCalibrationProfileAndReevaluate(
        state,
        {
          age: asNumber(args.age) ?? undefined,
          weightKg: asNumber(args.weightKg) ?? undefined,
          heightCm: asNumber(args.heightCm) ?? undefined,
          limitations: rawLimitations,
          dietaryRestrictions: rawNaoComo,
          eatsEverything: prevReadiness.food === 'confirmed' ? eatsEverything : undefined,
        },
        'chat',
      );

      const createdProposals: PendingProposal[] = [];
      const nowIso = new Date().toISOString();
      const lang = nextState.settings.language;
      if (wantsPhysicalConfirmCard && resolveSafetyReadiness(nextState).physical !== 'confirmed') {
        const trimmedLim = rawLimitations?.trim() ?? '';
        const prop: PendingProposal = {
          id: generateDeterministicId('prop-ready-phys'),
          type: 'confirm_safety_readiness',
          title:
            lang === 'it-IT'
              ? 'Conferma prontezza fisica'
              : lang === 'en-US'
                ? 'Confirm physical readiness'
                : 'Confirmar prontidão física',
          summary: trimmedLim
            ? lang === 'it-IT'
              ? `Confermare la limitazione fisica segnalata: ${trimmedLim}`
              : lang === 'en-US'
                ? `Confirm reported physical limitation: ${trimmedLim}`
                : `Confirmar limitação física registrada: ${trimmedLim}`
            : lang === 'it-IT'
              ? 'Confermare che non ci sono dolori o limitazioni fisiche per sbloccare l’allenamento.'
              : lang === 'en-US'
                ? 'Confirm there is no pain or physical limitation to unlock your workout.'
                : 'Confirmar que não há dores ou limitações físicas para liberar o treino.',
          impactDetail:
            lang === 'it-IT'
              ? 'Confermando, la tua prontezza fisica viene convalidata e l’allenamento controllato rispetto a eventuali limitazioni.'
              : lang === 'en-US'
                ? 'By approving, your physical readiness is confirmed and your workout is validated against any limitations.'
                : 'Ao aprovar, sua prontidão física é confirmada e a sessão de treino é validada contra eventuais limitações.',
          payload: {
            domain: 'physical',
            declarationKind: trimmedLim ? 'restrictions_declared' : 'no_restrictions',
            ...(rawLimitations !== undefined ? { limitations: trimmedLim } : {}),
          },
          status: 'pending',
          createdAt: nowIso,
        };
        createdProposals.push(prop);
        nextState = {
          ...nextState,
          proposals: [
            prop,
            ...nextState.proposals.filter((p) => !(p.type === 'confirm_safety_readiness' && p.status === 'pending' && p.payload.domain === 'physical')),
          ],
        };
      }
      let foodConfirmBlockedReason: string | null = null;
      if (wantsFoodConfirmCard && resolveSafetyReadiness(nextState).food !== 'confirmed') {
        const pendingBlock = hasMaterialPendingFoodSafetyBlock(nextState);
        const activeFoodList = (nextState.foodRestrictions ?? []).filter((r) => r.status !== 'retracted');
        const contradictsNoRestrictions = eatsEverything === true && activeFoodList.length > 0;
        if (pendingBlock.blocked) {
          foodConfirmBlockedReason = `Pendência alimentar em aberto (${pendingBlock.pendingItems.map((p) => p.rawText).join(', ')}) impede liberação genérica da dieta.`;
        } else if (contradictsNoRestrictions) {
          foodConfirmBlockedReason = 'Já existem restrições/alergias alimentares registradas — confirmação genérica de ausência de restrições bloqueada.';
        } else {
          const newFoodPropId = generateDeterministicId('prop-ready-food');
          const prop: PendingProposal = {
            id: newFoodPropId,
            type: 'confirm_safety_readiness',
            title:
              lang === 'it-IT'
                ? 'Conferma prontezza alimentare'
                : lang === 'en-US'
                  ? 'Confirm nutrition readiness'
                  : 'Confirmar prontidão alimentar',
            summary: eatsEverything === true
              ? lang === 'it-IT'
                ? 'Confermare assenza di allergie o restrizioni alimentari per sbloccare il piano.'
                : lang === 'en-US'
                  ? 'Confirm no food allergies or restrictions to unlock your nutrition plan.'
                  : 'Confirmar ausência de alergias ou restrições alimentares para liberar a dieta.'
              : lang === 'it-IT'
                ? 'Confermare le condizioni alimentari dichiarate per sbloccare un piano sicuro.'
                : lang === 'en-US'
                  ? 'Confirm declared dietary conditions to unlock a safe nutrition plan.'
                  : 'Confirmar condições alimentares declaradas para liberar a dieta segura.',
            impactDetail:
              lang === 'it-IT'
                ? 'Confermando, la tua prontezza alimentare viene convalidata nel rispetto di tutte le restrizioni attive.'
                : lang === 'en-US'
                  ? 'By approving, your nutrition readiness is confirmed while respecting all active restrictions.'
                  : 'Ao aprovar, sua prontidão alimentar é confirmada e a dieta é liberada respeitando restrições ativas.',
            payload: {
              domain: 'food',
              declarationKind: eatsEverything === true ? 'no_restrictions' : 'restrictions_declared',
              ...(eatsEverything !== undefined ? { eatsEverything } : {}),
              ...(rawNaoComo !== undefined ? { naoComoText: rawNaoComo.trim() } : {}),
            },
            basedOnRestrictionIds: activeFoodList.map((r) => r.id),
            status: 'pending',
            createdAt: nowIso,
          };
          createdProposals.push(prop);
          nextState = {
            ...nextState,
            proposals: [
              prop,
              ...nextState.proposals.map((p) =>
                p.type === 'confirm_safety_readiness' && p.status === 'pending' && p.payload.domain === 'food'
                  ? { ...p, status: 'rejected' as const, resolvedAt: nowIso, invalidationReason: 'Substituída por nova proposta de prontidão alimentar.', supersededByProposalId: newFoodPropId }
                  : p,
              ),
            ],
          };
        }
      }
      const hasOtherCalibrationEdits =
        asNumber(args.age) !== null ||
        asNumber(args.weightKg) !== null ||
        asNumber(args.heightCm) !== null ||
        rawLimitations !== undefined ||
        rawNaoComo !== undefined;
      if (foodConfirmBlockedReason && !hasOtherCalibrationEdits && createdProposals.length === 0) {
        return {
          nextState,
          result: {
            ok: false,
            humanLabel: 'Confirmação alimentar bloqueada',
            summary: foodConfirmBlockedReason,
            error: foodConfirmBlockedReason,
            data: { appliedToState: false },
          },
        };
      }

      const pendingFoodClarifications = (nextState.foodRestrictions ?? [])
        .filter((r) => r.status === 'pending_clarification')
        .map((r) => r.rawText);
      const flaggedProfessionalPlans = Boolean(
        nextState.weeklyPlan.needsProfessionalReview ||
          nextState.dietPlan.needsProfessionalReview,
      );
      return {
        nextState,
        result: {
          ok: true,
          humanLabel: createdProposals.length > 0 ? createdProposals[0].title : 'Calibragem atualizada',
          summary:
            createdProposals.length > 0
              ? `Card de confirmação criado (${createdProposals.map((p) => p.title).join(', ')}); aguarda aprovação explícita do usuário.`
              : 'Perfil de calibragem atualizado e reavaliado.',
          ...(createdProposals.length > 0 ? { proposalCreated: createdProposals[0] } : {}),
          data: {
            flaggedProfessionalPlans,
            pendingFoodClarifications,
            createdProposalIds: createdProposals.map((p) => p.id),
            ...(createdProposals.length > 0 ? { outcomeKind: 'pending_proposal', appliedToState: false } : {}),
          },
        },
      };
    },
    executeAsync: async (state, args, runtime) => {
      if (runtime?.requireFactEvidence && (args.naoComoText !== undefined || args.limitations !== undefined ||
        args.eatsEverything !== undefined || args.confirmFoodReadiness === true || args.confirmPhysicalReadiness === true)) {
        return { nextState: state, result: { ok: false, summary: 'Calibragem de segurança exige declaração e card oficiais',
          error: 'Use record_operational_fact com o trecho próprio e o card de prontidão; para retirar proteção use a retratação autorizada.' } };
      }
      const rawLimitations = typeof args.limitations === 'string' ? args.limitations : undefined;
      const naoComoText = typeof args.naoComoText === 'string' ? args.naoComoText : undefined;
      const eatsEverything =
        typeof args.eatsEverything === 'boolean' ? args.eatsEverything : undefined;
      const prevReadiness = resolveSafetyReadiness(state);
      const wantsPhysicalConfirmCard =
        args.confirmPhysicalReadiness === true ||
        (rawLimitations !== undefined && rawLimitations.trim() === '' && prevReadiness.physical !== 'confirmed');
      const wantsFoodConfirmCard =
        args.confirmFoodReadiness === true ||
        (eatsEverything === true && prevReadiness.food !== 'confirmed');
      let semantic: Awaited<ReturnType<typeof interpretFoodDeclarationsSemantically>> | null = null;
      if (naoComoText && naoComoText.trim().length > 0 && eatsEverything !== true) {
        const detItems = parseNaoComoRestrictions(naoComoText, 'chat');
        const needsLlm = detItems.length === 0 || detItems.some((it) => it.status === 'pending_clarification');
        if (needsLlm) {
          semantic = await interpretFoodDeclarationsSemantically(naoComoText, {
            language: state.settings.language,
            source: 'chat',
          });
        } else {
          semantic = {
            items: detItems,
            declarations: [],
            rejectedHallucinations: [],
            completenessRecoveredCount: 0,
            mode: 'deterministic_fallback',
          };
        }
      }

      let nextState = updateCalibrationProfileAndReevaluate(
        state,
        {
          age: asNumber(args.age) ?? undefined,
          weightKg: asNumber(args.weightKg) ?? undefined,
          heightCm: asNumber(args.heightCm) ?? undefined,
          limitations: rawLimitations,
          dietaryRestrictions: naoComoText,
          eatsEverything: prevReadiness.food === 'confirmed' ? eatsEverything : undefined,
          interpretedFoodRestrictions: semantic?.items,
        },
        'chat',
      );

      const createdProposals: PendingProposal[] = [];
      const nowIso = new Date().toISOString();
      const lang = nextState.settings.language;
      if (wantsPhysicalConfirmCard && resolveSafetyReadiness(nextState).physical !== 'confirmed') {
        const trimmedLim = rawLimitations?.trim() ?? '';
        const prop: PendingProposal = {
          id: generateDeterministicId('prop-ready-phys'),
          type: 'confirm_safety_readiness',
          title:
            lang === 'it-IT'
              ? 'Conferma prontezza fisica'
              : lang === 'en-US'
                ? 'Confirm physical readiness'
                : 'Confirmar prontidão física',
          summary: trimmedLim
            ? lang === 'it-IT'
              ? `Confermare la limitazione fisica segnalata: ${trimmedLim}`
              : lang === 'en-US'
                ? `Confirm reported physical limitation: ${trimmedLim}`
                : `Confirmar limitação física registrada: ${trimmedLim}`
            : lang === 'it-IT'
              ? 'Confermare che non ci sono dolori o limitazioni fisiche per sbloccare l’allenamento.'
              : lang === 'en-US'
                ? 'Confirm there is no pain or physical limitation to unlock your workout.'
                : 'Confirmar que não há dores ou limitações físicas para liberar o treino.',
          impactDetail:
            lang === 'it-IT'
              ? 'Confermando, la tua prontezza fisica viene convalidata e l’allenamento controllato rispetto a eventuali limitazioni.'
              : lang === 'en-US'
                ? 'By approving, your physical readiness is confirmed and your workout is validated against any limitations.'
                : 'Ao aprovar, sua prontidão física é confirmada e a sessão de treino é validada contra eventuais limitações.',
          payload: {
            domain: 'physical',
            declarationKind: trimmedLim ? 'restrictions_declared' : 'no_restrictions',
            ...(rawLimitations !== undefined ? { limitations: trimmedLim } : {}),
          },
          status: 'pending',
          createdAt: nowIso,
        };
        createdProposals.push(prop);
        nextState = {
          ...nextState,
          proposals: [
            prop,
            ...nextState.proposals.filter((p) => !(p.type === 'confirm_safety_readiness' && p.status === 'pending' && p.payload.domain === 'physical')),
          ],
        };
      }
      let foodConfirmBlockedReason: string | null = null;
      if (wantsFoodConfirmCard && resolveSafetyReadiness(nextState).food !== 'confirmed') {
        const pendingBlock = hasMaterialPendingFoodSafetyBlock(nextState);
        const activeFoodList = (nextState.foodRestrictions ?? []).filter((r) => r.status !== 'retracted');
        const contradictsNoRestrictions = eatsEverything === true && activeFoodList.length > 0;
        if (pendingBlock.blocked) {
          foodConfirmBlockedReason = `Pendência alimentar em aberto (${pendingBlock.pendingItems.map((p) => p.rawText).join(', ')}) impede liberação genérica da dieta.`;
        } else if (contradictsNoRestrictions) {
          foodConfirmBlockedReason = 'Já existem restrições/alergias alimentares registradas — confirmação genérica de ausência de restrições bloqueada.';
        } else {
          const newFoodPropId = generateDeterministicId('prop-ready-food');
          const prop: PendingProposal = {
            id: newFoodPropId,
            type: 'confirm_safety_readiness',
            title:
              lang === 'it-IT'
                ? 'Conferma prontezza alimentare'
                : lang === 'en-US'
                  ? 'Confirm nutrition readiness'
                  : 'Confirmar prontidão alimentar',
            summary: eatsEverything === true
              ? lang === 'it-IT'
                ? 'Confermare assenza di allergie o restrizioni alimentari per sbloccare il piano.'
                : lang === 'en-US'
                  ? 'Confirm no food allergies or restrictions to unlock your nutrition plan.'
                  : 'Confirmar ausência de alergias ou restrições alimentares para liberar a dieta.'
              : lang === 'it-IT'
                ? 'Confermare le condizioni alimentari dichiarate per sbloccare un piano sicuro.'
                : lang === 'en-US'
                  ? 'Confirm declared dietary conditions to unlock a safe nutrition plan.'
                  : 'Confirmar condições alimentares declaradas para liberar a dieta segura.',
            impactDetail:
              lang === 'it-IT'
                ? 'Confermando, la tua prontezza alimentare viene convalidata nel rispetto di tutte le restrizioni attive.'
                : lang === 'en-US'
                  ? 'By approving, your nutrition readiness is confirmed while respecting all active restrictions.'
                  : 'Ao aprovar, sua prontidão alimentar é confirmada e a dieta é liberada respeitando restrições ativas.',
            payload: {
              domain: 'food',
              declarationKind: eatsEverything === true ? 'no_restrictions' : 'restrictions_declared',
              ...(eatsEverything !== undefined ? { eatsEverything } : {}),
              ...(naoComoText !== undefined ? { naoComoText: naoComoText.trim() } : {}),
            },
            basedOnRestrictionIds: activeFoodList.map((r) => r.id),
            status: 'pending',
            createdAt: nowIso,
          };
          createdProposals.push(prop);
          nextState = {
            ...nextState,
            proposals: [
              prop,
              ...nextState.proposals.map((p) =>
                p.type === 'confirm_safety_readiness' && p.status === 'pending' && p.payload.domain === 'food'
                  ? { ...p, status: 'rejected' as const, resolvedAt: nowIso, invalidationReason: 'Substituída por nova proposta de prontidão alimentar.', supersededByProposalId: newFoodPropId }
                  : p,
              ),
            ],
          };
        }
      }
      const hasOtherCalibrationEdits =
        asNumber(args.age) !== null ||
        asNumber(args.weightKg) !== null ||
        asNumber(args.heightCm) !== null ||
        rawLimitations !== undefined ||
        naoComoText !== undefined;
      if (foodConfirmBlockedReason && !hasOtherCalibrationEdits && createdProposals.length === 0) {
        return {
          nextState,
          result: {
            ok: false,
            humanLabel: 'Confirmação alimentar bloqueada',
            summary: foodConfirmBlockedReason,
            error: foodConfirmBlockedReason,
            data: { appliedToState: false },
          },
        };
      }

      const pendingFoodClarifications = (nextState.foodRestrictions ?? [])
        .filter((r) => r.status === 'pending_clarification')
        .map((r) => r.rawText);
      const flaggedProfessionalPlans = Boolean(
        nextState.weeklyPlan.needsProfessionalReview ||
          nextState.dietPlan.needsProfessionalReview,
      );
      return {
        nextState,
        result: {
          ok: true,
          humanLabel: createdProposals.length > 0 ? createdProposals[0].title : 'Calibragem atualizada',
          summary:
            createdProposals.length > 0
              ? `Card de confirmação criado (${createdProposals.map((p) => p.title).join(', ')}); aguarda aprovação explícita do usuário.`
              : 'Perfil de calibragem atualizado e reavaliado com interpretação semântica.',
          ...(createdProposals.length > 0 ? { proposalCreated: createdProposals[0] } : {}),
          data: {
            flaggedProfessionalPlans,
            pendingFoodClarifications,
            createdProposalIds: createdProposals.map((p) => p.id),
            semanticInterpreterUsedLlm: semantic?.mode === 'gemini_semantic',
            ...(createdProposals.length > 0 ? { outcomeKind: 'pending_proposal', appliedToState: false } : {}),
          },
        },
      };
    },
  },

  // =========================================================================
  // DOMAIN: PROACTIVE (Mounted ONLY during unified proactive turns)
  // =========================================================================
  {
    name: 'stay_silent',
    domain: 'proactive',
    permission: 'read',
    humanLabel: 'Silêncio intencional',
    declaration: {
      name: 'stay_silent',
      description: 'Escolha explícita de permanecer em silêncio em uma avaliação proativa quando falar agora não ajuda.',
      parameters: {
        type: Type.OBJECT,
        properties: {
          reason: { type: Type.STRING, description: 'Motivo curto do silêncio.' },
        },
        required: ['reason'],
      },
    },
    execute: (state, args) => {
      const reason = asString(args.reason) ?? 'Melhor não interromper agora.';
      return {
        nextState: state,
        result: {
          ok: true,
          humanLabel: 'Silêncio intencional',
          summary: reason,
          data: { staySilent: true, reason },
        },
      };
    },
  },
];

// Ferramentas NÃO expostas ao modelo (executores preservados para chamadas diretas/testes):
// - record_temporary_context, unlock_capabilities: legadas (substituídas por record_operational_fact
//   + record_relational_memory e pela montagem integral de domínios, sem desbloqueio).
// - query_cognitive_map: camada cognitiva congelada fora do caminho do chat (Missão Beta 1, Est.1).
// - get_imported_routine: rotina do vendor AGPL (OpenGym) — sai das declarações até a decisão do Est.2.
const HIDDEN_LEGACY_TOOLS = new Set([
  'record_temporary_context',
  'unlock_capabilities',
  'query_cognitive_map',
  'get_imported_routine',
  // Fusão (Est.1): absorvidas pelas canônicas com discriminador — os
  // executores seguem chamáveis pelo nome; só a declaração foi fundida.
  'get_weekly_plan',
  'evaluate_exercise_progression',
  'lookup_exercise_catalog',
  'resolve_commitment_status',
  'optimize_nutrition_plan',
  'rebalance_remaining_day_nutrition',
  'get_dupla_trajectory',
]);

export const GUTO_FUNCTION_DECLARATIONS: FunctionDeclaration[] = GUTO_CAPABILITIES.filter(
  (cap) => cap.domain !== 'proactive' && !HIDDEN_LEGACY_TOOLS.has(cap.name),
).map((cap) => cap.declaration);

/**
 * Montagem integral de capacidades SEM filtro frágil por palavras-chave.
 * O modelo recebe todas as ferramentas relevantes do produto desde a primeira rodada
 * e tem liberdade plena para conectar treino, alimentação, memória, agenda e clima.
 */
export function inferInitialDomainsForTurn(params: {
  userMessage?: string;
  activeTab?: AppTab;
  mode?: 'chat' | 'proactive';
  proactiveTriggerKinds?: string[];
}): Set<CapabilityDomain> {
  const domains = new Set<CapabilityDomain>(['core', 'training', 'nutrition', 'meta']);
  if (params.mode === 'proactive') {
    domains.add('proactive');
  }
  return domains;
}

export function getFunctionDeclarationsForDomains(
  domains: Set<CapabilityDomain>,
): FunctionDeclaration[] {
  return GUTO_CAPABILITIES.filter(
    (cap) => domains.has(cap.domain) && !HIDDEN_LEGACY_TOOLS.has(cap.name),
  ).map(({ declaration }) => OFFICIAL_READBACK_TOOLS.has(declaration.name ?? '') && declaration.parameters
    ? {
      ...declaration,
      parameters: {
        ...declaration.parameters,
        properties: {
          ...declaration.parameters.properties,
          completeWithReadback: { type: Type.BOOLEAN, description: 'true se estas consultas juntas respondem a todo o pedido, sem interpretação adicional.' },
        },
      },
    }
    : declaration);
}

export function executeGutoCapability(
  state: GutoState,
  toolName: string,
  rawArgs: Record<string, unknown>,
  runtime?: CapabilityRuntimeContext,
): { nextState: GutoState; result: ToolExecutionResult } {
  const capability = GUTO_CAPABILITIES.find((c) => c.name === toolName);
  if (!capability) {
    return {
      nextState: state,
      result: {
        ok: false,
        summary: `Capacidade inexistente: ${toolName}`,
        error: `A capacidade "${toolName}" não existe no registro do GUTO.`,
      },
    };
  }

  return capability.execute(state, rawArgs ?? {}, runtime);
}

export async function executeGutoCapabilityAsync(
  state: GutoState,
  toolName: string,
  rawArgs: Record<string, unknown>,
  runtime?: CapabilityRuntimeContext,
): Promise<{ nextState: GutoState; result: ToolExecutionResult }> {
  const capability = GUTO_CAPABILITIES.find((c) => c.name === toolName);
  if (!capability) {
    return {
      nextState: state,
      result: {
        ok: false,
        summary: `Capacidade inexistente: ${toolName}`,
        error: `A capacidade "${toolName}" não existe no registro do GUTO.`,
      },
    };
  }

  if (capability.executeAsync) {
    return capability.executeAsync(state, rawArgs ?? {}, runtime);
  }
  return capability.execute(state, rawArgs ?? {}, runtime);
}
