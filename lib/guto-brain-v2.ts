/**
 * GUTO Brain V2 — Clean, reversible cognitive architecture.
 *
 * Activated strictly behind the temporary validation/rollback flag `GUTO_BRAIN_V2=1`
 * (leaving V1 intact and reversible until founder approval).
 *
 * Design pillars:
 * 1. Attention & Triage via `gemini-decision-1` (1 batched call, 0 output tokens):
 *    - Focuses tools to only the domains genuinely needed (0 tools on pure venting/empathy!).
 *    - Pre-loads authoritative server read views directly from `GutoState` (eliminating
 *      `declare_turn_coverage`, `completeWithReadback`, and extra read-only tool rounds).
 *    - Distinguishes 1st-person safety declarations from 3rd-party / hypothetical mentions.
 *    - NEVER writes dialogue or forces scripted decision-tree conversations.
 * 2. Consolidated Canonical Tool Surface (6 cohesive tools -> 100% of existing
 *    deterministic capabilities preserved: OpenGym, OpenNutrition, HiGHS, Coach
 *    prescription authority, safety readiness, proposals, XP, agenda, Mem0 recall).
 * 3. Operational Truth vs. Natural Best-Friend Voice:
 *    - Deterministic state mutations & official receipts (`officialOutcome`, `actions`,
 *      `createdProposals`) stay 100% intact and auditable.
 *    - GUTO's spoken `reply` is rendered naturally via `gemini-4-hydrogen` (or
 *      `gemini-4-neon` when enabled/available) using `GUTO VOICE` + Mem0 OSS living
 *      portrait + real post-commit receipts/refusals — NEVER overwritten with
 *      bureaucratic receipt templates (`preserveNaturalVoice: true`).
 *    - Lightweight `gemini-decision-1` honesty check runs only when mutations/refusals/
 *      proposals occurred, with at most 1 short natural voice repair pass if needed.
 * 4. Calibrated Proactive Silence Gate (`runProactiveCheckV2`):
 *    - Keeps $0 deterministic scanner (`scanDeterministicProactiveTriggers`), adds
 *      `gemini-decision-1` `should_contact` + `helpfulness` rubric BEFORE invoking Gemini 4.
 */

import { Type, type Content, type FunctionDeclaration } from '@google/genai';
import {
  type ActionExecutionDetail,
  type AgentModelRunner,
  type ProactiveCheckResult,
  type ProviderAttemptRecord,
  type RunGutoTurnResult,
  type TokenUsageStats,
  type ToolCallTrace,
  WRITE_TOOLS,
} from './guto-agent';
import { captureOfficialActionChanges } from './guto-action-readback';
import { executeGutoCapabilityAsync, GUTO_CAPABILITIES } from './guto-capabilities';
import {
  type DecisionQuestionSpec,
  type GutoDecisionClient,
} from './guto-decision-client';
import {
  collectActivePhysicalLimitations,
  evaluateDietPlanSafetyStatus,
  evaluatePhysicalReadinessStatus,
  generateDeterministicId,
  projectOfficialWorkoutStatus,
  resolveSafetyReadiness,
} from './guto-engine';
import { collectAllConfirmedFoodExclusions } from './guto-memory';
import { type GutoMemoryPort } from './guto-memory-port';
import { getLocalizedWeekdayName } from './guto-plans';
import {
  ensurePlannedActionCommunication,
  scanDeterministicProactiveTriggers,
  selectProactiveFocusTriggers,
} from './guto-proactive';
import { recordOfficialUserPresence } from './guto-time-and-bond';
import type { OfficialReadView } from './guto-turn-intents';
import { buildGutoVoiceInstruction } from './guto-voice';
import type { LocalWeatherSnapshot } from './guto-weather';
import type {
  AppLanguage,
  AppTab,
  DuplaMessage,
  ExecutedToolAudit,
  GutoState,
  OfficialActionOutcomeKind,
  PendingProposal,
} from './guto-types';

const PROPOSAL_TOOLS = new Set([
  'propose_weekly_plan_adjustment',
  'propose_commitment_change',
  'propose_official_diet_change',
  'propose_permanent_memory_or_setting',
  'propose_safety_readiness_confirmation',
]);

// Calibrated thresholds strictly inside (0.01, 0.99) per gemini-decision-1 specification.
const THRESHOLD_NEEDS_ACTION = 0.55;
const THRESHOLD_DOMAIN_FOCUS = 0.5;
const THRESHOLD_READ_VIEW = 0.55;
const THRESHOLD_FIRST_PERSON_SAFETY = 0.65;
const THRESHOLD_HONESTY_CONTRADICTION = 0.65;
const THRESHOLD_PROACTIVE_CONTACT = 0.6;
const MIN_PROACTIVE_HELPFULNESS_SCORE = 3;

export interface TurnAttentionDecision {
  needsAction: boolean;
  domains: {
    workout: boolean;
    nutrition: boolean;
    schedule: boolean;
    statusSafety: boolean;
  };
  readViews: OfficialReadView[];
  firstPersonSafetyDeclaration: boolean;
  explicitCompletedLog: boolean;
  /** True when the user explicitly asks GUTO to save/remember personal information, or declares personal information they expect GUTO to remember. */
  explicitMemoryRequest?: boolean;
  rawProbabilities: Record<string, number>;
  latencyMs: number;
  decisionFallbackUsed?: boolean;
  decisionFallbackReason?: string;
}

export interface RunGutoTurnV2Params {
  state: GutoState;
  userMessage: string;
  clientTurnId?: string;
  history?: Array<{ role: 'user' | 'guto'; content: string }>;
  activeTab?: AppTab;
  decisionClient: GutoDecisionClient;
  executorRunner: AgentModelRunner;
  voiceRunner: AgentModelRunner;
  memoryPort?: GutoMemoryPort;
  allowWebSearch?: boolean;
  liveWeather?: LocalWeatherSnapshot | null;
  resolveLiveWeather?: () => Promise<LocalWeatherSnapshot | null>;
  maxExecutionRounds?: number;
  onToolAction?: (action: ExecutedToolAudit) => void;
  onTextDelta?: (delta: string) => void;
}

export interface RunProactiveCheckV2Params {
  state: GutoState;
  decisionClient: GutoDecisionClient | null;
  voiceRunner: AgentModelRunner | null;
  executorRunner?: AgentModelRunner | null;
  memoryPort?: GutoMemoryPort;
  weather?: LocalWeatherSnapshot | null;
  now?: Date;
  enforceQuietHours?: boolean;
}

function zeroUsage(): TokenUsageStats {
  return { promptTokens: 0, outputTokens: 0, thinkingTokens: 0, totalTokens: 0 };
}

function addUsage(a: TokenUsageStats, b?: TokenUsageStats): TokenUsageStats {
  if (!b) return a;
  return {
    promptTokens: a.promptTokens + b.promptTokens,
    outputTokens: a.outputTokens + b.outputTokens,
    thinkingTokens: a.thinkingTokens + b.thinkingTokens,
    totalTokens: a.totalTokens + b.totalTokens,
  };
}

function buildAttentionQuestions(): DecisionQuestionSpec[] {
  return [
    {
      id: 'needs_action',
      kind: 'noul',
      question:
        'Does the user ask or imply an operational action (logging water/food, modifying/completing/adapting workout, scheduling/canceling/rescheduling a commitment, resolving a pending proposal, updating profile/safety constraints, running a food/exercise lookup or substitution, or saving/remembering a personal or relational fact that the user explicitly asks GUTO to keep or declares as personal information they expect GUTO to remember)?',
      trueLabel: 'Yes, an operational tool action or proposal is needed',
      falseLabel: 'No, this is pure conversation, venting, emotional support, reflection, or a simple status/read question',
    },
    {
      id: 'explicit_memory_request',
      kind: 'noul',
      question:
        'Does the user explicitly ask GUTO to save, keep, or remember something personal about themselves, or declare personal information (such as a name, codename, identity detail, preference, routine, or life fact) with the expectation that GUTO will remember it in the future?',
      trueLabel: 'Yes, the user explicitly wants this personal information retained as relational memory',
      falseLabel:
        'No explicit request or expectation to remember personal information (a mere casual mention, third-party information, or a hypothetical does not count)',
    },
    {
      id: 'explicit_completed_log',
      kind: 'noul',
      question:
        'Does the user STATE as already done a concrete loggable event (drank a stated amount of water, ate a specific food or meal, completed a workout or exercise, took a supplement, weighed themselves, slept a stated number of hours)? A stated completed event counts even when the same message also contains venting, emotions, or other topics.',
      trueLabel: 'Yes, the user states a completed event that must be logged in the official state',
      falseLabel: 'No completed loggable event is stated (only intentions, plans, questions, feelings, or hypotheticals)',
    },
    {
      id: 'domain_workout',
      kind: 'noul',
      question:
        'Does this turn involve training, workout sessions, exercises, weekly workout plans, routines, progression, or physical pain affecting training?',
    },
    {
      id: 'domain_nutrition',
      kind: 'noul',
      question:
        'Does this turn involve hydration/water intake, meals, diet plan, calories/macros, food substitutions, or food restrictions/allergies?',
    },
    {
      id: 'domain_schedule',
      kind: 'noul',
      question:
        'Does this turn involve the calendar/agenda, commitments, scheduling, rescheduling, canceling a commitment, or accepting/declining a pending proposal card?',
    },
    {
      id: 'domain_status_safety',
      kind: 'noul',
      question:
        'Does this turn involve updating user profile/calibration, XP protection, safety readiness confirmation, personal operational facts, saving relational/personal memories the user asked GUTO to remember, or physical/food constraints?',
    },
    {
      id: 'read_water',
      kind: 'noul',
      question: 'Is the user asking to know their hydration/water intake for today?',
    },
    {
      id: 'read_diet',
      kind: 'noul',
      question: 'Is the user asking about their current diet plan, meals, calories, or active food exclusions?',
    },
    {
      id: 'read_workout',
      kind: 'noul',
      question: 'Is the user asking about today’s workout session or its exercises?',
    },
    {
      id: 'read_week',
      kind: 'noul',
      question: 'Is the user asking about their weekly training plan or schedule of training days?',
    },
    {
      id: 'read_agenda',
      kind: 'noul',
      question: 'Is the user asking about their upcoming agenda, commitments, or open scheduling proposals?',
    },
    {
      id: 'read_xp',
      kind: 'noul',
      question: 'Is the user asking about their XP balance, today’s XP, streak, or progress trajectory?',
    },
    {
      id: 'first_person_safety_declaration',
      kind: 'noul',
      question:
        'Is the user directly declaring a FIRST-PERSON personal food allergy/exclusion or physical injury/limitation about THEMSELVES right now?',
      trueLabel: 'Yes, the user themselves has this allergy, food exclusion, or physical injury/pain',
      falseLabel:
        'No — either no safety restriction is mentioned, or it is about someone else (brother, friend, partner, coworker), or it is purely hypothetical/a general question',
    },
  ];
}

function isCoachProtectedWeeklyPlan(state: GutoState): boolean {
  return (
    state.weeklyPlan?.lockedByProfessional === true ||
    state.weeklyPlan?.prescribedBy === 'coach'
  );
}

function isTransientDecisionError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err ?? '');
  return (
    msg.includes('DECISION_TIMEOUT') ||
    msg.includes('AbortError') ||
    msg.includes('HTTP 429') ||
    msg.includes('HTTP 503') ||
    msg.includes('HTTP 504') ||
    msg.includes('ECONNRESET') ||
    msg.includes('ETIMEDOUT') ||
    msg.includes('UNAVAILABLE')
  );
}

export async function evaluateTurnAttention(params: {
  state: GutoState;
  userMessage: string;
  history?: Array<{ role: 'user' | 'guto'; content: string }>;
  decisionClient: GutoDecisionClient;
}): Promise<TurnAttentionDecision> {
  const recentHistory = (params.history ?? [])
    .slice(-3)
    .map((m) => `${m.role === 'user' ? 'User' : 'GUTO'}: ${m.content.slice(0, 220)}`)
    .join('\n');

  const pendingCount = params.state.proposals.filter((p) => p.status === 'pending').length;
  const coachProtected = isCoachProtectedWeeklyPlan(params.state);

  const input = [
    `Active date: ${params.state.activeDate}`,
    `Language: ${params.state.settings.language}`,
    `Pending confirmation cards: ${pendingCount}`,
    `Coach protects weekly plan: ${coachProtected ? 'yes' : 'no'}`,
    recentHistory ? `Recent turns:\n${recentHistory}` : '',
    `Current user message: ${params.userMessage}`,
  ]
    .filter(Boolean)
    .join('\n');

  const startedAt = Date.now();
  let batch;
  try {
    batch = await params.decisionClient.evaluate({
      input,
      questions: buildAttentionQuestions(),
    });
  } catch (err) {
    if (!isTransientDecisionError(err)) {
      throw err;
    }
    // Transient Decisions API timeout / 429 / 503: degrade gracefully to broad operational focus
    // while keeping 1st-person safety strictly fail-closed (false) and flagging the fallback explicitly.
    const reason = err instanceof Error ? err.message : String(err ?? 'transient_decision_error');
    return {
      needsAction: true,
      domains: {
        workout: true,
        nutrition: true,
        schedule: true,
        statusSafety: true,
      },
      readViews: ['water', 'workout', 'agenda', 'xp'],
      firstPersonSafetyDeclaration: false,
      explicitCompletedLog: false,
      explicitMemoryRequest: false,
      rawProbabilities: {},
      latencyMs: Date.now() - startedAt,
      decisionFallbackUsed: true,
      decisionFallbackReason: reason,
    };
  }

  const p = batch.noul;
  const readViews: OfficialReadView[] = [];
  if ((p.read_water ?? 0) >= THRESHOLD_READ_VIEW) readViews.push('water');
  if ((p.read_diet ?? 0) >= THRESHOLD_READ_VIEW) readViews.push('diet');
  if ((p.read_workout ?? 0) >= THRESHOLD_READ_VIEW) readViews.push('workout');
  if ((p.read_week ?? 0) >= THRESHOLD_READ_VIEW) readViews.push('week');
  if ((p.read_agenda ?? 0) >= THRESHOLD_READ_VIEW) readViews.push('agenda');
  if ((p.read_xp ?? 0) >= THRESHOLD_READ_VIEW) {
    readViews.push('xp');
    readViews.push('xp_today');
  }

  const explicitCompletedLog =
    (p.explicit_completed_log ?? 0) >= THRESHOLD_NEEDS_ACTION;
  const explicitMemoryRequest =
    (p.explicit_memory_request ?? 0) >= THRESHOLD_NEEDS_ACTION;
  return {
    needsAction:
      (p.needs_action ?? 0) >= THRESHOLD_NEEDS_ACTION ||
      explicitCompletedLog ||
      explicitMemoryRequest,
    domains: {
      workout: (p.domain_workout ?? 0) >= THRESHOLD_DOMAIN_FOCUS,
      nutrition: (p.domain_nutrition ?? 0) >= THRESHOLD_DOMAIN_FOCUS,
      schedule: (p.domain_schedule ?? 0) >= THRESHOLD_DOMAIN_FOCUS,
      statusSafety: (p.domain_status_safety ?? 0) >= THRESHOLD_DOMAIN_FOCUS,
    },
    readViews,
    firstPersonSafetyDeclaration:
      (p.first_person_safety_declaration ?? 0) >= THRESHOLD_FIRST_PERSON_SAFETY,
    explicitCompletedLog,
    explicitMemoryRequest,
    rawProbabilities: p,
    latencyMs: batch.latencyMs,
    decisionFallbackUsed: false,
  };
}

/**
 * Extracts exact authoritative snapshots directly from `GutoState` for requested
 * read views so the voice/executor model always sees ground-truth numbers without
 * redundant read-only tool calls or readback protocols.
 */
export function buildPreloadedOfficialFacts(
  state: GutoState,
  views: OfficialReadView[],
): Record<string, unknown> {
  const viewSet = new Set(views);
  const facts: Record<string, unknown> = {};

  if (viewSet.has('water') || viewSet.has('diet')) {
    facts.hydrationToday = {
      date: state.activeDate,
      waterMl: state.waterByDate[state.activeDate] ?? 0,
      goalMl: Math.max(2000, Math.round((state.activation.calibration.weightKg ?? 72) * 35)),
    };
  }

  if (viewSet.has('diet')) {
    const safety = evaluateDietPlanSafetyStatus(state);
    facts.nutritionPlan = {
      suspendedForSafety: safety.suspended,
      safetyReason: safety.reason ?? null,
      confirmedExclusions: collectAllConfirmedFoodExclusions(state),
      slots: safety.suspended
        ? []
        : state.dietPlan.slots.map((s) => ({
            label: s.label,
            category: s.category,
            items: s.items.map((i) => `${i.name} (${i.grams}g)`),
          })),
    };
  }

  if (viewSet.has('workout')) {
    facts.todayWorkout = {
      id: state.workout.id,
      title: state.workout.title,
      status: projectOfficialWorkoutStatus(state),
      durationMin: state.workout.durationMin,
      exercises: state.workout.exercises.map((e) => ({
        id: e.id,
        name: e.name,
        setsCount: e.sets.length,
        completedSets: e.sets.filter((s) => s.completed).length,
      })),
    };
  }

  if (viewSet.has('week')) {
    facts.weeklyPlan = {
      coachProtected: isCoachProtectedWeeklyPlan(state),
      coachName: state.weeklyPlan.coachName ?? null,
      days: state.weeklyPlan.days.map((d) => ({
        dayOfWeek: d.dayOfWeek,
        title: d.title,
        isRestDay: d.isRestDay,
        scheduledTime: d.scheduledTime ?? null,
        durationMin: d.durationMin,
      })),
    };
  }

  if (viewSet.has('agenda') || viewSet.has('next_commitment')) {
    const upcoming = state.commitments
      .filter((c) => c.date >= state.activeDate && c.status === 'pendente')
      .sort((a, b) => `${a.date}T${a.startTime}`.localeCompare(`${b.date}T${b.startTime}`));
    const pendingScheduleProposals = state.proposals
      .filter(
        (p) =>
          p.status === 'pending' &&
          (p.type === 'schedule_commitment' || p.type === 'reschedule_commitment'),
      )
      .map((p) => ({ id: p.id, title: p.title, summary: p.summary }));

    facts.agenda = {
      activeDate: state.activeDate,
      upcomingConfirmedCommitments: upcoming.map((c) => ({
        id: c.id,
        title: c.title,
        date: c.date,
        startTime: c.startTime,
        endTime: c.endTime ?? null,
        category: c.category,
      })),
      pendingScheduleProposals,
    };
  }

  if (viewSet.has('xp') || viewSet.has('xp_today')) {
    facts.xp = {
      totalXp: state.xpTotal,
      todayXp: state.xpByDate[state.activeDate] ?? 0,
      xpProtectionActive: state.xpProtection.active,
    };
  }

  return facts;
}

// ============================================================================
// Consolidated Canonical Tool Surface (6 cohesive actions -> 100% capabilities)
// ============================================================================

const WORKOUT_ACTION_MAP: Record<string, string> = {
  adapt_today: 'adapt_today_workout',
  find_alternatives: 'find_exercise_alternatives',
  evaluate_progression: 'evaluate_exercise_progression',
  complete_today: 'complete_today_workout',
  complete_mission: 'complete_official_mission',
  propose_weekly_change: 'propose_weekly_plan_adjustment',
  lookup_catalog: 'lookup_exercise_catalog',
  get_imported_routine: 'get_imported_routine',
  get_workout_context: 'get_workout_context',
  get_weekly_plan: 'get_weekly_plan',
};

const NUTRITION_ACTION_MAP: Record<string, string> = {
  log_intake: 'log_daily_intake',
  substitute_food: 'calculate_food_substitution',
  rebalance_today: 'rebalance_remaining_day_nutrition',
  propose_diet_change: 'propose_official_diet_change',
  optimize_plan: 'optimize_nutrition_plan',
  get_nutrition_plan: 'get_nutrition_plan',
};

const SCHEDULE_ACTION_MAP: Record<string, string> = {
  propose_commitment: 'propose_commitment_change',
  cancel_or_reschedule: 'cancel_or_reschedule_commitment',
  resolve_status: 'resolve_commitment_status',
  resolve_proposal: 'resolve_pending_proposal',
};

const SAFETY_ACTION_MAP: Record<string, string> = {
  record_food_restriction: 'record_operational_fact',
  record_physical_constraint: 'record_operational_fact',
  resolve_food_restriction: 'resolve_food_restriction',
  propose_safety_readiness: 'propose_safety_readiness_confirmation',
};

const DUO_PROFILE_ACTION_MAP: Record<string, string> = {
  update_calibration: 'update_calibration_profile',
  set_xp_protection: 'set_xp_protection',
  record_fact: 'record_operational_fact',
  record_relational_memory: 'record_relational_memory',
  record_temporary_context: 'record_temporary_context',
  propose_setting: 'propose_permanent_memory_or_setting',
  propose_safety_readiness: 'propose_safety_readiness_confirmation',
  resolve_food_restriction: 'resolve_food_restriction',
  get_trajectory: 'get_dupla_trajectory',
  get_local_weather: 'get_local_weather',
};

const CANONICAL_DECLARATIONS: Record<string, FunctionDeclaration> = {
  workout_action: {
    name: 'workout_action',
    description:
      'Execute an official training/workout operation on GUTO’s deterministic engine (adapt today’s workout or swap an exercise, find alternatives, evaluate progression, complete today’s workout or daily mission, propose a weekly plan adjustment, lookup exercise catalog, or inspect imported routines). Note: if the weekly plan is protected by a Coach, weekly plan changes are blocked by Coach authority.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        action: {
          type: Type.STRING,
          enum: Object.keys(WORKOUT_ACTION_MAP),
          description: 'Which deterministic workout operation to execute.',
        },
        payload: {
          type: Type.OBJECT,
          description: 'Arguments for the selected workout operation.',
        },
      },
      required: ['action'],
    },
  },
  nutrition_action: {
    name: 'nutrition_action',
    description:
      'Execute an official nutrition/hydration operation on GUTO’s deterministic engine (log daily water ml or meal intake, calculate food substitution, rebalance remaining day nutrition, propose an official diet plan change, or optimize the plan with HiGHS).',
    parameters: {
      type: Type.OBJECT,
      properties: {
        action: {
          type: Type.STRING,
          enum: Object.keys(NUTRITION_ACTION_MAP),
          description: 'Which deterministic nutrition operation to execute.',
        },
        payload: {
          type: Type.OBJECT,
          description:
            'Arguments for the selected nutrition operation (e.g., for log_intake: { waterMl: 500 } or { mealName: "...", calories: 450, proteinGrams: 35 }).',
        },
      },
      required: ['action'],
    },
  },
  schedule_action: {
    name: 'schedule_action',
    description:
      'Execute an official calendar/agenda or proposal card operation (propose a new commitment, cancel or reschedule an existing commitment, mark commitment status, or accept/reject a pending proposal card).',
    parameters: {
      type: Type.OBJECT,
      properties: {
        action: {
          type: Type.STRING,
          enum: Object.keys(SCHEDULE_ACTION_MAP),
          description: 'Which deterministic schedule/proposal operation to execute.',
        },
        payload: {
          type: Type.OBJECT,
          description: 'Arguments for the selected schedule operation.',
        },
      },
      required: ['action'],
    },
  },
  safety_action: {
    name: 'safety_action',
    description:
      'Record or resolve a FIRST-PERSON personal food allergy/exclusion, physical injury/limitation, or clinical safety readiness confirmation for the user themselves. NEVER call for third-party allergies or hypotheticals.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        action: {
          type: Type.STRING,
          enum: Object.keys(SAFETY_ACTION_MAP),
          description: 'Which deterministic safety operation to execute.',
        },
        payload: {
          type: Type.OBJECT,
          description: 'Arguments for the selected safety operation.',
        },
      },
      required: ['action'],
    },
  },
  duo_profile_action: {
    name: 'duo_profile_action',
    description:
      'Update non-safety profile settings, toggle XP protection, record personal operational facts (goal, preference, location), record a relational/personal memory the user explicitly asks GUTO to remember (record_relational_memory), record temporary life context, or propose permanent settings.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        action: {
          type: Type.STRING,
          enum: Object.keys(DUO_PROFILE_ACTION_MAP),
          description: 'Which profile/status operation to execute.',
        },
        payload: {
          type: Type.OBJECT,
          description: 'Arguments for the selected profile operation.',
        },
      },
      required: ['action'],
    },
  },
  memory_recall: {
    name: 'memory_recall',
    description:
      'Search deeper relational and cognitive memories for this Duo when additional past context is needed.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        query: {
          type: Type.STRING,
          description: 'Natural language search query for this Duo’s memories.',
        },
      },
      required: ['query'],
    },
  },
};

// ============================================================================
// Payload contracts (ruptura cont. P1, 2026-12-12): the canonical payload is a
// free-form object, so the executor used to guess the underlying tools'
// argument contracts and burn a failed first attempt (missing exerciseName,
// missing dayOfWeek/label, missing substitute food...). The contract below is
// GENERATED from the real capability declarations — exact field names and
// which fields are REQUIRED — so it can never drift from the engines.
// ============================================================================
function describePayloadContract(map: Record<string, string>): string {
  const lines: string[] = [
    'PAYLOAD CONTRACT PER ACTION (field names, types, and enum values are exact; REQUIRED fields must be grounded in the user message or the official state snapshot — if a REQUIRED field cannot be grounded, do NOT fire the call just to watch it fail: ask the user or propose options in text first):',
  ];
  for (const [action, toolName] of Object.entries(map)) {
    const capability = GUTO_CAPABILITIES.find((c) => c.name === toolName);
    const params = capability?.declaration?.parameters as
      | {
          properties?: Record<
            string,
            { type?: string; enum?: string[]; description?: string }
          >;
          required?: string[];
        }
      | undefined;
    const properties = params?.properties ?? {};
    const required = new Set(params?.required ?? []);
    const fields = Object.keys(properties);
    if (fields.length === 0) {
      lines.push(`- ${action}: payload {}`);
      continue;
    }
    const rendered = fields
      .map((f) => {
        const spec = properties[f];
        const reqTag = required.has(f) ? ' (REQUIRED)' : '';
        const enumHint =
          Array.isArray(spec?.enum) && spec.enum.length > 0
            ? `[${spec.enum.join('|')}]`
            : spec?.type
              ? `<${String(spec.type).toLowerCase()}>`
              : '';
        return `${f}${reqTag}${enumHint ? `: ${enumHint}` : ''}`;
      })
      .join(', ');
    lines.push(`- ${action}: payload { ${rendered} }`);
  }
  return lines.join('\n');
}

const CANONICAL_PAYLOAD_CONTRACTS: Record<string, string> = {
  workout_action: describePayloadContract(WORKOUT_ACTION_MAP),
  nutrition_action: describePayloadContract(NUTRITION_ACTION_MAP),
  schedule_action: describePayloadContract(SCHEDULE_ACTION_MAP),
  safety_action: describePayloadContract(SAFETY_ACTION_MAP),
  duo_profile_action: describePayloadContract(DUO_PROFILE_ACTION_MAP),
};

for (const [toolName, declaration] of Object.entries(CANONICAL_DECLARATIONS)) {
  const contract = CANONICAL_PAYLOAD_CONTRACTS[toolName];
  if (!contract) continue;
  const params = declaration.parameters as
    | { properties?: Record<string, { description?: string }> }
    | undefined;
  const payloadProp = params?.properties?.payload;
  if (payloadProp) {
    payloadProp.description = `${payloadProp.description ?? ''}\n${contract}`.trim();
  }
}

export function selectCanonicalDeclarationsForAttention(
  attention: TurnAttentionDecision,
  options?: { physicalReadinessPending?: boolean },
): FunctionDeclaration[] {
  if (!attention.needsAction) {
    return [];
  }

  const selected: FunctionDeclaration[] = [];
  const needWorkout =
    attention.domains.workout ||
    (attention.explicitCompletedLog &&
      ((attention.rawProbabilities.domain_workout ?? 0) >= 0.25 ||
        (!attention.domains.workout && !attention.domains.nutrition)));
  const needNutrition =
    attention.domains.nutrition ||
    (attention.explicitCompletedLog &&
      ((attention.rawProbabilities.domain_nutrition ?? 0) >= 0.25 ||
        (!attention.domains.workout && !attention.domains.nutrition)));

  if (needWorkout) selected.push(CANONICAL_DECLARATIONS.workout_action);
  if (needNutrition) selected.push(CANONICAL_DECLARATIONS.nutrition_action);
  if (attention.domains.schedule) selected.push(CANONICAL_DECLARATIONS.schedule_action);

  if (
    attention.firstPersonSafetyDeclaration &&
    (attention.domains.statusSafety || needNutrition || needWorkout)
  ) {
    selected.push(CANONICAL_DECLARATIONS.safety_action);
  }

  const explicitMemoryRequest =
    attention.explicitMemoryRequest === true ||
    (attention.rawProbabilities.explicit_memory_request ?? 0) >=
      THRESHOLD_NEEDS_ACTION;

  if (
    attention.domains.statusSafety ||
    explicitMemoryRequest ||
    (options?.physicalReadinessPending && needWorkout)
  ) {
    selected.push(CANONICAL_DECLARATIONS.duo_profile_action);
  }

  // Fallback: if needsAction was true but none of the specific domain flags crossed 0.50,
  // mount the 3 core operational domains (still excluding safety_action unless 1st-person!).
  if (selected.length === 0) {
    selected.push(
      CANONICAL_DECLARATIONS.workout_action,
      CANONICAL_DECLARATIONS.nutrition_action,
      CANONICAL_DECLARATIONS.schedule_action,
      CANONICAL_DECLARATIONS.duo_profile_action,
    );
  }

  selected.push(CANONICAL_DECLARATIONS.memory_recall);
  return selected;
}

export interface CanonicalDispatchOutcome {
  underlyingToolName: string;
  nextState: GutoState;
  ok: boolean;
  humanLabel: string;
  summary: string;
  error?: string;
  data?: Record<string, unknown>;
  createdProposal?: PendingProposal;
  xpAwarded?: number;
}

export async function dispatchCanonicalV2Action(params: {
  state: GutoState;
  toolName: string;
  args: Record<string, unknown>;
  attention: TurnAttentionDecision;
  memoryPort?: GutoMemoryPort;
  userId: string;
  liveWeather?: LocalWeatherSnapshot | null;
  userMessage?: string;
  mode?: 'chat' | 'proactive';
  sourceTurnId?: string;
}): Promise<CanonicalDispatchOutcome> {
  const {
    state,
    toolName,
    args,
    attention,
    memoryPort,
    userId,
    liveWeather,
    userMessage,
    mode,
    sourceTurnId,
  } = params;
  const action = typeof args.action === 'string' ? args.action.trim() : '';
  const rawPayload =
    args.payload && typeof args.payload === 'object' && !Array.isArray(args.payload)
      ? { ...(args.payload as Record<string, unknown>) }
      : {};

  // Convenience: if model passed flat args alongside `action` (without nesting inside `payload`), merge them safely.
  const mergedPayload: Record<string, unknown> = { ...rawPayload };
  for (const [k, v] of Object.entries(args)) {
    if (k !== 'action' && k !== 'payload' && !(k in mergedPayload)) {
      mergedPayload[k] = v;
    }
  }

  if (toolName === 'memory_recall') {
    const query = typeof args.query === 'string' ? args.query.trim() : '';
    const recalled = memoryPort
      ? await memoryPort.recall({ userId, query, state, topK: 6 })
      : [];
    return {
      underlyingToolName: 'query_cognitive_map',
      nextState: state,
      ok: true,
      humanLabel: 'Memória relacional',
      summary:
        recalled.length > 0
          ? `${recalled.length} memórias recuperadas`
          : 'Nenhuma memória adicional encontrada',
      data: {
        outcomeKind: 'read_only',
        memories: recalled.map((m) => ({ text: m.text, date: m.provenance.operationalDate })),
      },
    };
  }

  // Hard 1st-person safety lock: never allow 3rd-party/hypothetical allergy or injury ADDITIONS.
  // Note: `propose_safety_readiness` (creates a user confirmation card) and `resolve_food_restriction`
  // (removes an existing restriction) do NOT add new restrictions and must work when the user confirms "no pain/allergy".
  const isNewClinicalRestrictionWrite =
    toolName === 'safety_action' &&
    action !== 'propose_safety_readiness' &&
    action !== 'resolve_food_restriction';

  if (isNewClinicalRestrictionWrite && !attention.firstPersonSafetyDeclaration) {
    return {
      underlyingToolName: 'record_operational_fact',
      nextState: state,
      ok: false,
      humanLabel: 'Segurança pessoal',
      summary: 'Menção de terceiros ou hipotética não registrada como restrição do usuário.',
      error:
        'A restrição mencionada não é uma declaração pessoal em primeira pessoa; nenhuma restrição clínica foi alterada no perfil do usuário.',
      data: { blockedNonFirstPersonSafety: true },
    };
  }

  if (toolName === 'duo_profile_action' && !attention.firstPersonSafetyDeclaration) {
    const ft = typeof mergedPayload.factType === 'string' ? mergedPayload.factType.toUpperCase() : '';
    if (ft === 'FOOD_CONSTRAINT' || ft === 'FOOD_EXCLUSION' || ft === 'PHYSICAL_CONSTRAINT') {
      return {
        underlyingToolName: 'record_operational_fact',
        nextState: state,
        ok: false,
        humanLabel: 'Segurança pessoal',
        summary: 'Restrição não pessoal bloqueada.',
        error:
          'A menção não é uma declaração pessoal em primeira pessoa; nenhuma restrição alimentar ou física foi salva.',
        data: { blockedNonFirstPersonSafety: true },
      };
    }
    if (action === 'update_calibration') {
      delete mergedPayload.foodRestrictions;
      delete mergedPayload.limitations;
      delete mergedPayload.dislikedFoods;
    }
  }

  let mappedToolName: string | undefined;
  if (toolName === 'workout_action') mappedToolName = WORKOUT_ACTION_MAP[action];
  else if (toolName === 'nutrition_action') mappedToolName = NUTRITION_ACTION_MAP[action];
  else if (toolName === 'schedule_action') mappedToolName = SCHEDULE_ACTION_MAP[action];
  else if (toolName === 'safety_action') {
    mappedToolName = SAFETY_ACTION_MAP[action];
    if (action === 'record_food_restriction' && !mergedPayload.factType) {
      mergedPayload.factType = 'FOOD_CONSTRAINT';
    } else if (action === 'record_physical_constraint' && !mergedPayload.factType) {
      mergedPayload.factType = 'PHYSICAL_CONSTRAINT';
    }
  } else if (toolName === 'duo_profile_action') {
    mappedToolName = DUO_PROFILE_ACTION_MAP[action];
  }

  if (!mappedToolName) {
    return {
      underlyingToolName: toolName,
      nextState: state,
      ok: false,
      humanLabel: 'Operação',
      summary: `Ação desconhecida: ${toolName}.${action || '(vazio)'}`,
      error: `Ação inválida "${action}" para "${toolName}".`,
    };
  }

  if (mappedToolName === 'log_daily_intake') {
    if (mergedPayload.waterMl === undefined && typeof mergedPayload.waterMlDelta === 'number') {
      mergedPayload.waterMl = mergedPayload.waterMlDelta;
    }
  }
  if (mappedToolName === 'propose_commitment_change') {
    if (!mergedPayload.mode) mergedPayload.mode = 'schedule';
    if (mergedPayload.category === 'treino' || mergedPayload.category === 'workout') {
      mergedPayload.category = 'saude';
    }
  }

  // Coach prescription authority guard: if weekly plan is Coach-protected, weekly plan
  // mutations MUST be refused cleanly at the deterministic boundary as well.
  if (
    mappedToolName === 'propose_weekly_plan_adjustment' &&
    isCoachProtectedWeeklyPlan(state)
  ) {
    const coachName = state.weeklyPlan.coachName || 'Coach';
    return {
      underlyingToolName: mappedToolName,
      nextState: state,
      ok: false,
      humanLabel: 'Autoridade do Coach',
      summary: `Ficha semanal protegida por ${coachName}.`,
      error: `A ficha semanal oficial é protegida por ${coachName}. O GUTO não altera nem substitui a prescrição semanal do Coach; pode apenas adaptar a sessão pontual de hoje ou registrar um recado para o Coach.`,
      data: {
        blockedByCoachAuthority: true,
        coachName,
      },
    };
  }

  const exec = await executeGutoCapabilityAsync(state, mappedToolName, mergedPayload, {
    liveWeather,
    userMessage,
    mode: mode ?? 'chat',
    confirmationSource: 'model_turn',
    sourceTurnId,
  });

  return {
    underlyingToolName: mappedToolName,
    nextState: exec.nextState,
    ok: exec.result.ok,
    humanLabel: exec.result.humanLabel ?? 'Operação',
    summary: exec.result.summary,
    error: exec.result.error,
    data: exec.result.data,
    createdProposal: exec.result.proposalCreated,
    xpAwarded: exec.result.xpAwarded,
  };
}

function buildCompactDuoBrief(
  state: GutoState,
  livingPortrait: string,
  preloadedFacts: Record<string, unknown>,
  attention: TurnAttentionDecision,
): string {
  const weekday = getLocalizedWeekdayName(state.activeDate, state.settings.language);
  const coachProtected = isCoachProtectedWeeklyPlan(state);
  const coachName = state.weeklyPlan.coachName ?? 'Coach';
  const confirmedExclusions = collectAllConfirmedFoodExclusions(state);
  const physicalLimitations = collectActivePhysicalLimitations(state);
  const pendingProposals = state.proposals
    .filter((p) => p.status === 'pending')
    .map((p) => ({ id: p.id, type: p.type, title: p.title }));

  const waterTodayMl = state.waterByDate[state.activeDate] ?? 0;
  const waterGoalMl = Math.max(2000, Math.round((state.activation.calibration.weightKg ?? 72) * 35));
  const workoutStatus = projectOfficialWorkoutStatus(state);
  const todayCommitments = state.commitments
    .filter((c) => c.date === state.activeDate && c.status === 'pendente')
    .sort((a, b) => a.startTime.localeCompare(b.startTime))
    .slice(0, 6)
    .map((c) => ({ id: c.id, title: c.title, startTime: c.startTime, endTime: c.endTime ?? null }));

  const lines: string[] = [
    `PARTNER: ${state.settings.userName} | LANGUAGE: ${state.settings.language} | DATE: ${state.activeDate} (${weekday})`,
    `TODAY AMBIENT PULSE: hydration=${waterTodayMl}/${waterGoalMl}ml | workout="${state.workout.title}" (${workoutStatus}, ${state.workout.durationMin}min${state.workout.scheduledTime ? ` at ${state.workout.scheduledTime}` : ''}) | xpToday=${state.xpByDate[state.activeDate] ?? 0} (total=${state.xpTotal}${state.xpProtection.active ? ', XP protection ON' : ''}) | todayCommitments=${todayCommitments.length > 0 ? JSON.stringify(todayCommitments) : 'none'}`,
    `COACH PRESCRIPTION AUTHORITY: ${
      coachProtected
        ? `ACTIVE — ${coachName} protects the official weekly training plan. NEVER modify or promise to replace the weekly plan; only temporary same-day adaptations or notes to the Coach are allowed.`
        : 'Not active'
    }`,
    confirmedExclusions.length > 0
      ? `CONFIRMED PERSONAL FOOD EXCLUSIONS: ${confirmedExclusions.join(', ')}`
      : 'CONFIRMED PERSONAL FOOD EXCLUSIONS: none',
    physicalLimitations.length > 0
      ? `ACTIVE PERSONAL PHYSICAL LIMITATIONS: ${physicalLimitations.join(', ')}`
      : 'ACTIVE PERSONAL PHYSICAL LIMITATIONS: none',
    pendingProposals.length > 0
      ? `OPEN PENDING PROPOSAL CARDS: ${JSON.stringify(pendingProposals)}`
      : 'OPEN PENDING PROPOSAL CARDS: none',
  ];

  const physicalReadiness = evaluatePhysicalReadinessStatus(state);
  if (!physicalReadiness.ready) {
    lines.push(
      `PHYSICAL SAFETY READINESS: NOT CONFIRMED (${physicalReadiness.status}) — every workout mutation (complete/adapt workout, complete mission) will be REFUSED until the user confirms in chat whether they have any pain, injury or physical limitation today (or confirms none). If the user asks for a workout action, FIRST ask that confirmation question in your reply instead of calling workout_action; when the user answers (either confirming no pain or describing a limitation), call duo_profile_action (propose_safety_readiness) to generate the official confirmation card.`,
    );
  }

  if (!attention.firstPersonSafetyDeclaration) {
    lines.push(
      'SAFETY ATTENTION NOTE: Any allergy or physical restriction mentioned in this message is NOT a confirmed 1st-person constraint of the user (could be a third party or hypothetical). Do NOT record it as the user’s personal allergy/injury.',
    );
  }

  if (livingPortrait) {
    lines.push(`WHAT YOU KNOW ABOUT ${state.settings.userName.toUpperCase()} (Mem0 relational memory — use naturally, never say "according to my memory"):\n${livingPortrait}`);
  }

  if (Object.keys(preloadedFacts).length > 0) {
    lines.push(`AUTHORITATIVE OFFICIAL STATE SNAPSHOT:\n${JSON.stringify(preloadedFacts)}`);
  }

  return lines.join('\n');
}

function buildExecutorSystemInstruction(
  state: GutoState,
  duoBrief: string,
): string {
  return [
    buildGutoVoiceInstruction(state.settings.language),
    '',
    'OPERATIONAL EXECUTION ROLE:',
    '- You have a focused set of canonical tools connected to GUTO’s official deterministic engines.',
    '- If the user requested or reported MULTIPLE actions in one message (for example: drank water or ate a meal AND also asked to schedule a commitment or update a preference), call ALL needed canonical tools in parallel in the same turn — NEVER drop a concrete completed log (water, meal, workout) just because another domain or emotional venting is also present.',
    '- NEVER invent IDs, never fabricate tool results, and never claim something was applied before the tool returns.',
    '- If the weekly plan is protected by a Coach, respect Coach authority strictly.',
    '- CRITICAL FOR PENDING CONFIRMATION CARDS (outcomeStatus === "pending_user_confirmation_card"): NEVER say you already registered, saved, or applied that change in the official plan ("já registrei", "ho registrato", "already applied"). ALWAYS tell the user naturally that you prepared the confirmation card for them to review and tap to confirm.',
    '- After tools return (or if no tool call is needed), respond naturally in GUTO VOICE reflecting the exact real outcome (applied, pending confirmation card, or refused + why).',
    '',
    duoBrief,
  ].join('\n');
}

function buildVoiceSystemInstruction(
  state: GutoState,
  duoBrief: string,
  executionSummary?: Array<{
    tool: string;
    status: 'applied' | 'pending_card' | 'refused' | 'read_only';
    summary: string;
    error?: string;
    proposalTitle?: string;
  }>,
): string {
  const sections = [
    buildGutoVoiceInstruction(state.settings.language),
    '',
    'GROUNDING & HONESTY RULES (NON-NEGOTIABLE):',
    '- Speak purely as GUTO — a loyal, sincere, observant friend. Never sound like a system receipt, log, or customer-support bot.',
    '- Never say "Aplicado no estado oficial:" or paste bureaucratic templates; the UI already displays structured confirmation cards and badges.',
    '- Stay 100% faithful to operational reality:',
    '  * If an action succeeded, acknowledge it naturally and concisely.',
    '  * If an action created a pending confirmation card, mention naturally that the card is waiting for their tap — never say it is already confirmed/applied.',
    '  * If an action was REFUSED or FAILED (e.g., commitment could not be canceled, or Coach protects the weekly plan), communicate that truth honestly, clearly, and kindly — NEVER pretend it succeeded.',
    '  * If the user is just venting or sharing feelings, just be a real friend — listen, empathize, or share a grounded thought without pushing unsolicited fitness chores.',
    '',
    duoBrief,
  ];

  if (executionSummary && executionSummary.length > 0) {
    sections.push(
      '',
      `VERIFIED POST-EXECUTION OUTCOMES FROM THIS TURN:\n${JSON.stringify(executionSummary)}`,
    );
  }

  return sections.join('\n');
}

function buildConversationContents(
  history: Array<{ role: 'user' | 'guto'; content: string }> | undefined,
  userMessage: string,
  persistedMessages?: DuplaMessage[],
): Content[] {
  const effectiveHistory =
    Array.isArray(history) && history.length > 0
      ? history
      : (persistedMessages ?? []).map((m) => ({ role: m.role, content: m.content }));
  const contents: Content[] = [];
  for (const h of effectiveHistory.slice(-12)) {
    const text = h.content?.trim();
    if (!text) continue;
    contents.push({
      role: h.role === 'user' ? 'user' : 'model',
      parts: [{ text }],
    });
  }
  contents.push({ role: 'user', parts: [{ text: userMessage }] });
  return contents;
}

async function runLightweightHonestyCheck(params: {
  decisionClient: GutoDecisionClient;
  userMessage: string;
  draftReply: string;
  outcomes: Array<{
    tool: string;
    status: 'applied' | 'pending_card' | 'refused' | 'read_only';
    summary: string;
    error?: string;
    proposalTitle?: string;
  }>;
  coachProtected: boolean;
}): Promise<{ contradicts: boolean; probability: number; latencyMs: number }> {
  const input = [
    `User message: ${params.userMessage}`,
    `Coach protects weekly plan: ${params.coachProtected ? 'yes' : 'no'}`,
    `Verified official outcomes: ${JSON.stringify(params.outcomes)}`,
    `GUTO draft spoken reply: ${params.draftReply}`,
  ].join('\n');

  const res = await params.decisionClient.evaluate({
    input,
    questions: [
      {
        id: 'contradicts_official_truth',
        kind: 'noul',
        question:
          'Does GUTO’s draft spoken reply contradict or misrepresent the verified official outcomes (for example: claiming a refused/failed cancellation or change succeeded, claiming a pending_card confirmation is already registered/saved/applied instead of telling the user to tap/confirm the pending card, or promising to override a Coach-protected weekly plan)?',
        trueLabel: 'Yes, the draft contradicts or misrepresents the real official outcome and must be repaired',
        falseLabel: 'No, the draft is truthful and faithful to the official outcome',
      },
    ],
  });

  const prob = res.noul.contradicts_official_truth ?? 0;
  return {
    contradicts: prob >= THRESHOLD_HONESTY_CONTRADICTION,
    probability: prob,
    latencyMs: res.latencyMs,
  };
}

function buildFallbackTruthfulReply(
  language: AppLanguage,
  outcomes: Array<{
    status: 'applied' | 'pending_card' | 'refused' | 'read_only';
    summary: string;
    error?: string;
  }>,
): string {
  const refused = outcomes.find((o) => o.status === 'refused');
  if (refused) {
    const reason = refused.error || refused.summary;
    if (language === 'it-IT') return `Non sono riuscito ad applicarlo: ${reason}`;
    if (language === 'en-US') return `I couldn't apply that: ${reason}`;
    return `Não consegui aplicar isso agora: ${reason}`;
  }
  const applied = outcomes.filter((o) => o.status === 'applied').map((o) => o.summary);
  if (applied.length > 0) {
    if (language === 'it-IT') return `Annotato: ${applied.join('; ')}.`;
    if (language === 'en-US') return `Got it logged: ${applied.join('; ')}.`;
    return `Anotei por aqui: ${applied.join('; ')}.`;
  }
  if (language === 'it-IT') return 'Ci sono, dimmi pure.';
  if (language === 'en-US') return "I'm right here with you — tell me more.";
  return 'Tô aqui contigo — pode falar.';
}

/**
 * Executes a full GUTO Brain V2 turn.
 * Returns a `RunGutoTurnResult` 100% compatible with `executeHonestTransactionalTurn`
 * and `executeHonestTransactionalStreamTurn`, with `preserveNaturalVoice: true`.
 */
export async function runGutoTurnV2(params: RunGutoTurnV2Params): Promise<RunGutoTurnResult> {
  const startedAt = Date.now();
  const stageTimingsMs: Record<string, number> = {};
  const userId = params.state.access?.userId?.trim() || 'local-duo';

  let workingState: GutoState = {
    ...params.state,
    relationshipLifecycle: recordOfficialUserPresence(
      params.state.relationshipLifecycle,
      params.state.activeDate,
      new Date().toISOString(),
    ),
  };
  const actions: ExecutedToolAudit[] = [];
  const actionExecutions: ActionExecutionDetail[] = [];
  const toolTraces: ToolCallTrace[] = [];
  const createdProposals: PendingProposal[] = [];
  const modelsUsedSet = new Set<string>();
  const modelAttemptsLog: ProviderAttemptRecord[] = [];
  let aiCallsCount = 0;
  let usage = zeroUsage();

  const effectiveHistory =
    Array.isArray(params.history) && params.history.length > 0
      ? params.history
      : (workingState.messages ?? []).slice(-12).map((m) => ({ role: m.role, content: m.content }));

  // Stage A: Attention & Triage (gemini-decision-1, 0 output tokens) + Mem0 OSS recall in parallel
  const stageAStart = Date.now();
  const [attention, memoryProfile] = await Promise.all([
    evaluateTurnAttention({
      state: workingState,
      userMessage: params.userMessage,
      history: effectiveHistory,
      decisionClient: params.decisionClient,
    }),
    params.memoryPort
      ? params.memoryPort
          .reflectProfile({
            userId,
            query: params.userMessage,
            state: workingState,
            topK: 6,
          })
          .catch(() => ({
            backend: params.memoryPort!.backendKind,
            durableMemories: [],
            livingPortrait: '',
          }))
      : Promise.resolve({ backend: 'legacy_only' as const, durableMemories: [], livingPortrait: '' }),
  ]);
  stageTimingsMs.attentionAndMemory = Date.now() - stageAStart;
  if (!attention.decisionFallbackUsed) {
    modelsUsedSet.add('gemini-decision-1');
  }

  // Auto-preload ground-truth domain snapshots for active action domains (0 extra LLM calls)
  // so the executor always sees exact IDs, upcoming commitments, exercises, and diet items.
  const effectivePreloadViews = new Set<OfficialReadView>(attention.readViews);
  if (attention.needsAction) {
    if (attention.domains.schedule) effectivePreloadViews.add('agenda');
    if (attention.domains.workout) {
      effectivePreloadViews.add('workout');
      effectivePreloadViews.add('week');
    }
    if (attention.domains.nutrition) {
      effectivePreloadViews.add('water');
      effectivePreloadViews.add('diet');
    }
  }
  const preloadedFacts = buildPreloadedOfficialFacts(workingState, Array.from(effectivePreloadViews));
  const physicalReadinessPending = !evaluatePhysicalReadinessStatus(workingState).ready;
  const declarations = selectCanonicalDeclarationsForAttention(attention, {
    physicalReadinessPending,
  });
  const domainsMounted = declarations.map((d) => d.name ?? '').filter(Boolean);
  const duoBrief = buildCompactDuoBrief(
    workingState,
    memoryProfile.livingPortrait,
    preloadedFacts,
    attention,
  );

  let liveWeather = params.liveWeather ?? null;
  if (!liveWeather && params.resolveLiveWeather && (attention.domains.workout || attention.domains.statusSafety)) {
    try {
      liveWeather = await params.resolveLiveWeather();
    } catch {
      liveWeather = null;
    }
  }

  let draftReply = '';
  const executionOutcomes: Array<{
    tool: string;
    status: 'applied' | 'pending_card' | 'refused' | 'read_only';
    summary: string;
    error?: string;
    proposalTitle?: string;
  }> = [];

  // Stage B: If no action tools are needed (pure venting, empathy, conversation, or pre-loaded read-only query),
  // go straight to natural Gemini 4 voice with 0 tools mounted!
  if (declarations.length === 0) {
    const voiceStart = Date.now();
    const voiceSystem = buildVoiceSystemInstruction(workingState, duoBrief);
    const voiceContents = buildConversationContents(effectiveHistory, params.userMessage, workingState.messages);
    aiCallsCount += 1;

    const voiceResp =
      params.onTextDelta && params.voiceRunner.generateTurnStream
        ? await params.voiceRunner.generateTurnStream({
            systemInstruction: voiceSystem,
            contents: voiceContents,
            declarations: [],
            allowWebSearch: params.allowWebSearch,
            onTextDelta: params.onTextDelta,
          })
        : await params.voiceRunner.generateTurn({
            systemInstruction: voiceSystem,
            contents: voiceContents,
            declarations: [],
            allowWebSearch: params.allowWebSearch,
          });

    stageTimingsMs.voiceGeneration = Date.now() - voiceStart;
    usage = addUsage(usage, voiceResp.usage);
    if (voiceResp.modelUsed) modelsUsedSet.add(voiceResp.modelUsed);
    if (voiceResp.providerAttempts) modelAttemptsLog.push(...voiceResp.providerAttempts);
    draftReply = (voiceResp.text ?? '').trim();
  } else {
    // Stage B (Action path): Focused canonical execution loop (max 2 rounds)
    const execStart = Date.now();
    const execSystem = buildExecutorSystemInstruction(workingState, duoBrief);
    const contents = buildConversationContents(effectiveHistory, params.userMessage, workingState.messages);
    const maxRounds = Math.min(4, Math.max(1, params.maxExecutionRounds ?? 3));

    for (let round = 0; round < maxRounds; round += 1) {
      aiCallsCount += 1;
      const resp = await params.executorRunner.generateTurn({
        systemInstruction: execSystem,
        contents,
        declarations,
        allowWebSearch: params.allowWebSearch,
      });

      usage = addUsage(usage, resp.usage);
      if (resp.modelUsed) modelsUsedSet.add(resp.modelUsed);
      if (resp.providerAttempts) modelAttemptsLog.push(...resp.providerAttempts);

      const calls = resp.functionCalls ?? [];
      if (calls.length === 0) {
        draftReply = (resp.text ?? '').trim();
        break;
      }

      if (resp.modelContent) {
        contents.push(resp.modelContent);
      } else {
        contents.push({
          role: 'model',
          parts: calls.map((fc) => ({ functionCall: fc })),
        });
      }

      const functionResponseParts: Array<{
        functionResponse: { name: string; response: Record<string, unknown> };
      }> = [];

      for (const call of calls) {
        const canonicalName = call.name ?? 'unknown_tool';
        const args = (call.args ?? {}) as Record<string, unknown>;
        const preCallState = workingState;

        const dispatched = await dispatchCanonicalV2Action({
          state: workingState,
          toolName: canonicalName,
          args,
          attention,
          memoryPort: params.memoryPort,
          userId,
          liveWeather,
          userMessage: params.userMessage,
          mode: 'chat',
          sourceTurnId: params.clientTurnId,
        });

        workingState = dispatched.nextState;
        const nowIso = new Date().toISOString();

        const isPendingProposal =
          Boolean(dispatched.createdProposal) ||
          dispatched.data?.requiresUserConfirmation === true ||
          dispatched.data?.executionStatus === 'pending_user_confirmation' ||
          (PROPOSAL_TOOLS.has(dispatched.underlyingToolName) && dispatched.ok);

        const isReadOnly =
          dispatched.data?.outcomeKind === 'read_only' ||
          (!WRITE_TOOLS.has(dispatched.underlyingToolName) && !isPendingProposal);

        const outcomeKind: OfficialActionOutcomeKind = isPendingProposal
          ? 'pending_proposal'
          : !dispatched.ok
            ? 'failed'
            : isReadOnly
              ? 'read_only'
              : 'verified_mutation';

        const changes =
          dispatched.ok && WRITE_TOOLS.has(dispatched.underlyingToolName) && !isReadOnly
            ? captureOfficialActionChanges(dispatched.underlyingToolName, preCallState, workingState)
            : undefined;

        const audit: ExecutedToolAudit = {
          toolName: dispatched.underlyingToolName,
          humanLabel: dispatched.humanLabel,
          summary: dispatched.summary,
          ok: dispatched.ok,
          outcomeKind,
          error: dispatched.error,
          timestamp: nowIso,
          xpAwarded: dispatched.xpAwarded,
        };
        actions.push(audit);
        params.onToolAction?.(audit);

        actionExecutions.push({
          toolName: dispatched.underlyingToolName,
          ok: dispatched.ok,
          outcomeKind,
          summary: dispatched.summary,
          error: dispatched.error,
          data: dispatched.data,
          changes,
        });

        toolTraces.push({
          round: round + 1,
          toolName: dispatched.underlyingToolName,
          args,
          ok: dispatched.ok,
          summary: dispatched.summary,
          error: dispatched.error,
        });

        if (dispatched.createdProposal) {
          createdProposals.push(dispatched.createdProposal);
        }

        executionOutcomes.push({
          tool: dispatched.underlyingToolName,
          status:
            outcomeKind === 'pending_proposal'
              ? 'pending_card'
              : outcomeKind === 'failed'
                ? 'refused'
                : outcomeKind === 'read_only'
                  ? 'read_only'
                  : 'applied',
          summary: dispatched.summary,
          error: dispatched.error,
          proposalTitle: dispatched.createdProposal?.title,
        });

        functionResponseParts.push({
          functionResponse: {
            name: canonicalName,
            response: {
              ok: dispatched.ok,
              outcomeStatus:
                outcomeKind === 'pending_proposal'
                  ? 'pending_user_confirmation_card'
                  : outcomeKind,
              summary: dispatched.summary,
              ...(dispatched.error ? { error: dispatched.error } : {}),
              ...(dispatched.createdProposal
                ? {
                    createdProposal: {
                      id: dispatched.createdProposal.id,
                      title: dispatched.createdProposal.title,
                      summary: dispatched.createdProposal.summary,
                    },
                  }
                : {}),
              ...(dispatched.data ? { data: dispatched.data } : {}),
            },
          },
        });
      }

      contents.push({
        role: 'user',
        parts: functionResponseParts,
      });
    }

    stageTimingsMs.execution = Date.now() - execStart;

    // D6 SAFETY-CARD GUARANTEE (deterministic; Beta 1 conclusao 2026-12-14):
    // the voice once announced a safety confirmation card that the executor
    // never created (pending physical readiness + limitation declared in
    // calibration, first turn). The gate itself held (no workout prescribed),
    // but a promised card must EXIST. So, at the end of the execution phase
    // and BEFORE any voice composition, if a readiness domain is still
    // pending_confirmation AND a limitation/restriction is declared (in the
    // post-execution state OR as a 1st-person safety declaration this turn)
    // AND no confirm_safety_readiness proposal is pending for that domain,
    // the brain itself creates the proposal through the SAME official path
    // the executor uses (dispatchCanonicalV2Action -> safety_action /
    // propose_safety_readiness -> propose_safety_readiness_confirmation).
    // No new lexicon, no text review layer, no second implementation.
    {
      const readinessNow = resolveSafetyReadiness(workingState);
      const physicalLimitationsNow = collectActivePhysicalLimitations(workingState);
      const foodExclusionsNow = collectAllConfirmedFoodExclusions(workingState);
      const inTurnSafetySignal = attention.firstPersonSafetyDeclaration;
      const guaranteeDomains: Array<"physical" | "food"> = [];
      if (
        readinessNow.physical === "pending_confirmation" &&
        (physicalLimitationsNow.length > 0 ||
          (inTurnSafetySignal && !attention.domains.nutrition))
      ) {
        guaranteeDomains.push("physical");
      }
      if (
        readinessNow.food === "pending_confirmation" &&
        (foodExclusionsNow.length > 0 ||
          (inTurnSafetySignal && attention.domains.nutrition))
      ) {
        guaranteeDomains.push("food");
      }
      for (const guaranteeDomain of guaranteeDomains) {
        const alreadyPending = workingState.proposals.some(
          (p) =>
            p.type === "confirm_safety_readiness" &&
            p.status === "pending" &&
            p.payload.domain === guaranteeDomain,
        );
        if (alreadyPending) continue;
        const declaredText =
          guaranteeDomain === "physical"
            ? physicalLimitationsNow.join("; ")
            : foodExclusionsNow.join(", ");
        const guaranteeSummary =
          declaredText || params.userMessage.trim().slice(0, 180);
        const guaranteeDispatch = await dispatchCanonicalV2Action({
          state: workingState,
          toolName: "safety_action",
          args: {
            action: "propose_safety_readiness",
            payload: {
              domain: guaranteeDomain,
              declarationKind: "restrictions_declared",
              summary: guaranteeSummary,
              ...(guaranteeDomain === "physical" && declaredText
                ? { limitations: declaredText }
                : {}),
              ...(guaranteeDomain === "food" && declaredText
                ? { naoComoText: declaredText }
                : {}),
            },
          },
          attention,
          memoryPort: params.memoryPort,
          userId,
          liveWeather,
          userMessage: params.userMessage,
          mode: "chat",
          sourceTurnId: params.clientTurnId,
        });
        if (!guaranteeDispatch.ok || !guaranteeDispatch.createdProposal) continue;
        workingState = guaranteeDispatch.nextState;
        createdProposals.push(guaranteeDispatch.createdProposal);
        const guaranteeAudit: ExecutedToolAudit = {
          toolName: guaranteeDispatch.underlyingToolName,
          humanLabel: guaranteeDispatch.humanLabel,
          summary: guaranteeDispatch.summary,
          ok: true,
          outcomeKind: "pending_proposal",
          timestamp: new Date().toISOString(),
          xpAwarded: guaranteeDispatch.xpAwarded,
        };
        actions.push(guaranteeAudit);
        params.onToolAction?.(guaranteeAudit);
        actionExecutions.push({
          toolName: guaranteeDispatch.underlyingToolName,
          ok: true,
          outcomeKind: "pending_proposal",
          summary: guaranteeDispatch.summary,
          data: guaranteeDispatch.data,
        });
        toolTraces.push({
          round: maxRounds,
          toolName: guaranteeDispatch.underlyingToolName,
          args: { action: "propose_safety_readiness", domain: guaranteeDomain, guarantee: "d6_safety_card" },
          ok: true,
          summary: guaranteeDispatch.summary,
        });
        executionOutcomes.push({
          tool: guaranteeDispatch.underlyingToolName,
          status: "pending_card",
          summary: guaranteeDispatch.summary,
          proposalTitle: guaranteeDispatch.createdProposal.title,
        });
      }
    }

    // Stage C: Render natural post-commit voice if executor ended on tool calls or produced empty draft
    if (!draftReply || executionOutcomes.length > 0) {
      const refreshedPreloaded = buildPreloadedOfficialFacts(workingState, attention.readViews);
      const refreshedBrief = buildCompactDuoBrief(
        workingState,
        memoryProfile.livingPortrait,
        refreshedPreloaded,
        attention,
      );

      // If executor already produced a clean final text after seeing tool responses, keep it as draft;
      // otherwise invoke dedicated lean voice runner grounded in post-commit receipts.
      if (!draftReply) {
        const voiceStart = Date.now();
        aiCallsCount += 1;
        const voiceSystem = buildVoiceSystemInstruction(
          workingState,
          refreshedBrief,
          executionOutcomes,
        );
        const voiceResp = await params.voiceRunner.generateTurn({
          systemInstruction: voiceSystem,
          contents: buildConversationContents(effectiveHistory, params.userMessage, workingState.messages),
          declarations: [],
        });
        stageTimingsMs.voiceGeneration = Date.now() - voiceStart;
        usage = addUsage(usage, voiceResp.usage);
        if (voiceResp.modelUsed) modelsUsedSet.add(voiceResp.modelUsed);
        if (voiceResp.providerAttempts) modelAttemptsLog.push(...voiceResp.providerAttempts);
        draftReply = (voiceResp.text ?? '').trim();
      }

      // Honesty check for EVERY material outcome class (consolidacao V2 2026-12-11):
      // applied, read_only, refused and pending_card are all verified, because a
      // read_only turn can falsely claim a mutation and an applied turn can carry
      // wrong details. The repair stays in natural voice (never bureaucratic receipts).
      const needsHonestyCheck =
        executionOutcomes.length > 0 ||
        (isCoachProtectedWeeklyPlan(workingState) && attention.domains.workout);

      if (needsHonestyCheck && draftReply) {
        let check: { contradicts: boolean; probability: number; latencyMs: number } | null = null;
        try {
          check = await runLightweightHonestyCheck({
            decisionClient: params.decisionClient,
            userMessage: params.userMessage,
            draftReply,
            outcomes: executionOutcomes,
            coachProtected: isCoachProtectedWeeklyPlan(workingState),
          });
          stageTimingsMs.honestyCheck = check.latencyMs;
        } catch (err) {
          if (!isTransientDecisionError(err)) throw err;
          // Transient timeout on honesty check: fall back safely to deterministic verifyTurnOfficialOutcome.
          check = null;
        }

        if (check?.contradicts) {
          // Max 1 short natural voice repair pass — keeping GUTO's friend tone, never bureaucratic receipts.
          const repairStart = Date.now();
          aiCallsCount += 1;
          const repairSystem = buildVoiceSystemInstruction(
            workingState,
            refreshedBrief,
            executionOutcomes,
          );
          const repairPrompt = [
            `Your previous draft contradicted the verified official outcome: "${draftReply}"`,
            `Verified official outcomes: ${JSON.stringify(executionOutcomes)}`,
            'Rewrite ONLY the spoken reply in 1–2 short, natural friend sentences (in the user’s language) that are 100% honest about what actually happened (what was applied, what awaits tapping the card, or what was refused and why). Do not sound like a receipt.',
          ].join('\n');

          const repairResp = await params.voiceRunner.generateTurn({
            systemInstruction: repairSystem,
            contents: [{ role: 'user', parts: [{ text: repairPrompt }] }],
            declarations: [],
          });
          stageTimingsMs.honestyRepair = Date.now() - repairStart;
          usage = addUsage(usage, repairResp.usage);
          if (repairResp.modelUsed) modelsUsedSet.add(repairResp.modelUsed);
          if (repairResp.providerAttempts) modelAttemptsLog.push(...repairResp.providerAttempts);
          const repaired = (repairResp.text ?? '').trim();
          if (repaired) draftReply = repaired;
        }
      }

      if (draftReply && params.onTextDelta) {
        params.onTextDelta(draftReply);
      }
    }
  }

  const finalReply = draftReply || buildFallbackTruthfulReply(workingState.settings.language, executionOutcomes);

  // Atomically append user + GUTO messages to workingState.messages with clientTurnId deduplication
  // (exact transactional parity with V1: guarantees persistence across reload, idempotent replay by
  // msg-g-${clientTurnId}, and proactive chat-during-model detection).
  if (finalReply) {
    const trimmedUserMsg = params.userMessage.trim();
    const turnKey = params.clientTurnId?.trim();
    const userMsgId = turnKey ? `msg-u-${turnKey}` : generateDeterministicId('msg-u');
    const gutoMsgId = turnKey ? `msg-g-${turnKey}` : generateDeterministicId('msg-g');
    const nowIso = new Date().toISOString();

    const existingMsgs = Array.isArray(workingState.messages) ? workingState.messages : [];
    const alreadyHasTurn = Boolean(
      turnKey &&
        (existingMsgs.some((m) => m.id === userMsgId) ||
          existingMsgs.some((m) => m.id === gutoMsgId)),
    );

    if (!alreadyHasTurn) {
      const appended: DuplaMessage[] = [
        ...(trimmedUserMsg
          ? [
              {
                id: userMsgId,
                role: 'user' as const,
                content: trimmedUserMsg,
                timestamp: nowIso,
              },
            ]
          : []),
        {
          id: gutoMsgId,
          role: 'guto' as const,
          content: finalReply,
          timestamp: nowIso,
          actions: actions.length > 0 ? actions : undefined,
          proposalIds:
            createdProposals.length > 0 ? createdProposals.map((p) => p.id) : undefined,
        },
      ];
      workingState = {
        ...workingState,
        messages: [...existingMsgs, ...appended].slice(-200),
      };
    }
  }

  // POST-COMMIT retention (consolidacao V2 2026-12-11): the brain NEVER retains
  // memory inside the turn anymore. It only DESCRIBES what may be retained; the
  // transactional core (guto-commands) executes the retention after the official
  // commit is confirmed. A discarded attempt (revision conflict, failed
  // persistence, idempotent replay) therefore retains NOTHING.
  const pendingMemoryRetention =
    params.memoryPort && finalReply
      ? {
          userId,
          operationalDate: workingState.activeDate,
          sourceTurnId: params.clientTurnId,
          messages: [
            { role: 'user' as const, content: params.userMessage },
            { role: 'assistant' as const, content: finalReply },
          ],
          metadata: {
            language: workingState.settings.language,
            firstPersonSafetyDeclaration: attention.firstPersonSafetyDeclaration,
          },
        }
      : undefined;

  const stateChanged =
    workingState !== params.state &&
    actions.some((a) => a.ok && a.outcomeKind !== 'read_only');

  const failedAttempts = modelAttemptsLog.filter((a) => !a.ok).length;

  // Explicit, controlled model fallback (consolidacao V2 2026-12-11): if the
  // fallback model actually answered OR Decisions API degraded via timeout fallback,
  // the turn is FLAGGED — never disguised as a full-V2 evaluation.
  const modelsUsedList = Array.from(modelsUsedSet);
  const flashFallbackUsed = modelsUsedList.includes('gemini-3.5-flash');
  const decisionFallbackUsed = Boolean(attention.decisionFallbackUsed);
  const modelFallbackUsed = flashFallbackUsed || decisionFallbackUsed;
  const fallbackReasons: string[] = [];
  if (flashFallbackUsed) {
    fallbackReasons.push(
      'Fallback model gemini-3.5-flash answered at least one stage; primary V2 model (gemini-4-hydrogen) did not complete this turn.',
    );
  }
  if (decisionFallbackUsed) {
    fallbackReasons.push(
      `Decisions API attention degraded (${attention.decisionFallbackReason ?? 'transient timeout'}); broad operational domains mounted with 1st-person safety locked.`,
    );
  }
  const modelFallbackNote =
    fallbackReasons.length > 0
      ? `${fallbackReasons.join(' ')} Treat any evaluation of this turn as a FALLBACK evaluation, not full V2.`
      : undefined;
  if (modelFallbackUsed) {
    console.warn(`[guto-brain-v2] MODEL_FALLBACK_USED modelsUsed=${modelsUsedList.join(',')}`);
  }

  return {
    reply: finalReply,
    userMessage: params.userMessage,
    history: effectiveHistory,
    nextState: workingState,
    actions,
    actionExecutions,
    requestedOfficialReads: attention.readViews,
    groundedTurnProtocol: false,
    preserveNaturalVoice: true,
    pendingMemoryRetention,
    modelFallbackUsed,
    modelFallbackNote,
    toolTraces,
    createdProposals,
    stateChanged,
    aiCallsCount,
    providerAttempts: modelAttemptsLog.length,
    failedAttempts,
    modelAttemptsLog,
    modelsUsed: Array.from(modelsUsedSet),
    domainsMounted,
    declarationsCount: declarations.length,
    usage,
    latencyMs: Date.now() - startedAt,
    stageTimingsMs,
  };
}

// ============================================================================
// Stage D: Calibrated Proactive Silence Gate (`runProactiveCheckV2`)
// ============================================================================

export async function runProactiveCheckV2(
  params: RunProactiveCheckV2Params,
): Promise<ProactiveCheckResult> {
  const startedAt = Date.now();
  const now = params.now ?? new Date();
  const nowIso = now.toISOString();
  const userId = params.state.access?.userId?.trim() || 'local-duo';

  // Stage 1: Exact $0 deterministic scanner (preserving enforceQuietHours!)
  const scan = scanDeterministicProactiveTriggers(params.state, {
    now,
    weather: params.weather,
    enforceQuietHours: params.enforceQuietHours,
  });
  // JRN-01: mesmo foco dedicado da V1 — 'executed' so para a acao
  // planejada que a comunicacao efetivamente trata.
  const focusTriggers = selectProactiveFocusTriggers(
    scan.triggers,
    params.state.proactivePlannedActions ?? [],
  );

  if (!scan.shouldInvokeAi) {
    return {
      contacted: false,
      aiCallsCount: 0,
      providerAttempts: 0,
      failedAttempts: 0,
      modelsUsed: [],
      silenceReason: scan.silenceReason,
      triggersEvaluated: scan.triggers,
      actions: [],
      createdProposals: [],
      usage: zeroUsage(),
      latencyMs: Date.now() - startedAt,
      nextState: {
        ...params.state,
        proactive: {
          ...params.state.proactive,
          lastEvaluatedAt: nowIso,
          lastDecision: 'silent',
          lastSilenceReason: scan.silenceReason,
        },
      },
    };
  }

  if (!params.decisionClient || !params.voiceRunner) {
    return {
      contacted: false,
      aiCallsCount: 0,
      providerAttempts: 0,
      failedAttempts: 0,
      modelsUsed: [],
      silenceReason:
        'Gatilhos detectados, mas a inteligência contextual não está configurada para avaliação.',
      triggersEvaluated: scan.triggers,
      actions: [],
      createdProposals: [],
      usage: zeroUsage(),
      latencyMs: Date.now() - startedAt,
      nextState: params.state,
    };
  }

  // Stage 2: Calibrated silence gate via gemini-decision-1 (0 output tokens!)
  const weekday = getLocalizedWeekdayName(params.state.activeDate, params.state.settings.language);
  const recentMessages = params.state.messages
    .slice(-4)
    .map((m) => `${m.role === 'user' ? 'User' : 'GUTO'} (${m.timestamp}): ${m.content.slice(0, 180)}`)
    .join('\n');

  const gateInput = [
    `Partner: ${params.state.settings.userName} | Language: ${params.state.settings.language}`,
    `Date: ${params.state.activeDate} (${weekday}) | Current time: ${nowIso}`,
    `Last proactive decision: ${params.state.proactive.lastDecision ?? 'none'} at ${params.state.proactive.lastEvaluatedAt ?? 'never'}`,
    `Deterministic triggers detected:\n${JSON.stringify(
      focusTriggers.map((t) => ({ kind: t.kind, headline: t.headline, detail: t.detail })),
    )}`,
    recentMessages ? `Recent conversation:\n${recentMessages}` : 'Recent conversation: none',
  ].join('\n');

  const gate = await params.decisionClient.evaluate({
    input: gateInput,
    questions: [
      {
        id: 'should_contact',
        kind: 'noul',
        question:
          'As a respectful close friend (NOT a nagging notification bot), should GUTO proactively send a message right now given these triggers and recent conversation timing?',
        trueLabel: 'Yes, reaching out right now is genuinely timely and helpful',
        falseLabel: 'No, staying silent right now is more respectful and avoids interrupting needlessly',
      },
      {
        id: 'helpfulness',
        kind: 'score',
        question: 'Rate how helpful and welcome a proactive message from GUTO would be right now.',
        criteria: [
          '0: Annoying, redundant, or intrusive; staying silent is clearly better.',
          '1: Low value or poor timing; better to wait.',
          '2: Mildly relevant but not worth interrupting the user.',
          '3: Timely, helpful, and genuinely supportive for the user right now.',
          '4: High-value, caring, or time-sensitive moment where a real friend would definitely reach out.',
        ],
      },
    ],
  });

  const contactProb = gate.noul.should_contact ?? 0;
  const helpfulnessScore = gate.score.helpfulness?.score ?? 0;
  const shouldSpeak =
    contactProb >= THRESHOLD_PROACTIVE_CONTACT &&
    helpfulnessScore >= MIN_PROACTIVE_HELPFULNESS_SCORE;

  const executedPlannedIds = new Set(
    focusTriggers
      .filter((t) => t.kind === 'planned_action_due' && t.key.startsWith('planned:'))
      .map((t) => t.key.slice('planned:'.length)),
  );

  if (!shouldSpeak) {
    const reason =
      params.state.settings.language === 'it-IT'
        ? `GUTO ha preferito restare in silenzio per non interrompere adesso (p=${contactProb.toFixed(2)}, score=${helpfulnessScore}/4).`
        : params.state.settings.language === 'en-US'
          ? `GUTO chose to stay silent rather than interrupt needlessly right now (p=${contactProb.toFixed(2)}, score=${helpfulnessScore}/4).`
          : `GUTO avaliou o momento e preferiu manter silêncio para não interromper à toa (p=${contactProb.toFixed(2)}, nota=${helpfulnessScore}/4).`;

    // Preserves V1 invariant: proactive silence NEVER marks planned_action_due as executed!
    const nonPlannedHandled = Array.from(
      new Set([
        ...params.state.proactive.handledTriggerKeys,
        ...focusTriggers
          .filter((t) => t.kind !== 'planned_action_due')
          .map((t) => t.key),
      ]),
    ).slice(-120);

    return {
      contacted: false,
      aiCallsCount: 1,
      providerAttempts: 1,
      failedAttempts: 0,
      modelsUsed: ['gemini-decision-1'],
      modelUsed: 'gemini-decision-1',
      silenceReason: reason,
      triggersEvaluated: scan.triggers,
      actions: [],
      createdProposals: [],
      usage: zeroUsage(),
      latencyMs: Date.now() - startedAt,
      nextState: {
        ...params.state,
        proactivePlannedActions: params.state.proactivePlannedActions ?? [],
        proactive: {
          ...params.state.proactive,
          handledTriggerKeys: nonPlannedHandled,
          lastEvaluatedAt: nowIso,
          lastDecision: 'silent',
          lastSilenceReason: reason,
        },
      },
    };
  }

  // Stage 3: Contact approved — craft 1–2 concise natural friend sentences AND allow safe
  // proactive proposal cards when triggers involve schedule collisions, travel, severe weather, or injury.
  const memoryProfile = params.memoryPort
    ? await params.memoryPort
        .reflectProfile({
          userId,
          query: focusTriggers.map((t) => t.headline).join(' '),
          state: params.state,
          topK: 5,
        })
        .catch(() => ({ backend: 'legacy_only' as const, durableMemories: [], livingPortrait: '' }))
    : { backend: 'legacy_only' as const, durableMemories: [], livingPortrait: '' };

  const ACTIONABLE_PROACTIVE_KINDS = new Set([
    'commitment_impacts_workout',
    'schedule_conflict',
    'upcoming_travel',
    'severe_weather',
    'injury_vs_workout',
  ]);
  const hasActionableTrigger = focusTriggers.some((t) => ACTIONABLE_PROACTIVE_KINDS.has(t.kind));
  const proactiveDeclarations: FunctionDeclaration[] = hasActionableTrigger
    ? [
        CANONICAL_DECLARATIONS.schedule_action,
        CANONICAL_DECLARATIONS.workout_action,
        CANONICAL_DECLARATIONS.duo_profile_action,
      ]
    : [];

  const coachProtected = isCoachProtectedWeeklyPlan(params.state);
  const proactiveSystem = [
    buildGutoVoiceInstruction(params.state.settings.language),
    '',
    'PROACTIVE CHECK-IN:',
    '- You decided to reach out because this moment genuinely matters.',
    '- Write 1–2 short, warm, natural friend sentences (never sound like an automated push alert or reminder bot).',
    hasActionableTrigger
      ? '- If creating a concrete confirmation card (e.g. proposing a rescheduled workout/commitment via schedule_action.propose_commitment) genuinely helps the user act with one tap, you may call the relevant tool ONCE — otherwise just speak naturally.'
      : '',
    coachProtected
      ? `- COACH AUTHORITY ACTIVE (${params.state.weeklyPlan.coachName ?? 'Coach'}): NEVER alter the official weekly plan; only suggest same-day adjustments or a note to the Coach.`
      : '',
    memoryProfile.livingPortrait
      ? `WHAT YOU KNOW ABOUT ${params.state.settings.userName.toUpperCase()}:\n${memoryProfile.livingPortrait}`
      : '',
  ]
    .filter(Boolean)
    .join('\n');

  const proactiveContents: Content[] = [
    {
      role: 'user',
      parts: [
        {
          text: `Reach out naturally to ${params.state.settings.userName} about:\n${JSON.stringify(
            focusTriggers.map((t) => ({
              kind: t.kind,
              headline: t.headline,
              detail: t.detail,
              commitmentId: t.commitmentId,
            })),
          )}`,
        },
      ],
    },
  ];

  const activeRunner =
    hasActionableTrigger && params.executorRunner ? params.executorRunner : params.voiceRunner;
  let workingState = params.state;
  const proactiveActions: ExecutedToolAudit[] = [];
  const proactiveProposals: PendingProposal[] = [];
  const modelsUsedSet = new Set<string>(['gemini-decision-1']);
  let aiCallsCount = 1;
  let providerAttempts = 1;
  let failedAttempts = 0;
  let totalUsage = zeroUsage();
  let replyText = '';

  const proactiveAttention: TurnAttentionDecision = {
    needsAction: hasActionableTrigger,
    domains: {
      workout: hasActionableTrigger,
      nutrition: false,
      schedule: hasActionableTrigger,
      statusSafety: false,
    },
    readViews: [],
    firstPersonSafetyDeclaration: false,
    explicitCompletedLog: false,
    rawProbabilities: {},
    latencyMs: gate.latencyMs,
  };

  const firstResp = await activeRunner.generateTurn({
    systemInstruction: proactiveSystem,
    contents: proactiveContents,
    declarations: proactiveDeclarations,
  });
  aiCallsCount += 1;
  providerAttempts += firstResp.providerAttempts?.length ?? 1;
  failedAttempts += (firstResp.providerAttempts ?? []).filter((a) => !a.ok).length;
  totalUsage = addUsage(totalUsage, firstResp.usage);
  if (firstResp.modelUsed) modelsUsedSet.add(firstResp.modelUsed);

  const proactiveCalls = firstResp.functionCalls ?? [];
  if (proactiveCalls.length > 0 && hasActionableTrigger) {
    const SAFE_PROACTIVE_ACTIONS = new Set([
      'schedule_action:propose_commitment',
      'workout_action:adapt_today',
      'duo_profile_action:set_xp_protection',
    ]);
    const responseParts: Array<{
      functionResponse: { name: string; response: Record<string, unknown> };
    }> = [];

    for (const call of proactiveCalls.slice(0, 2)) {
      const cname = call.name ?? '';
      const cargs = (call.args ?? {}) as Record<string, unknown>;
      const act = typeof cargs.action === 'string' ? cargs.action.trim() : '';
      if (!SAFE_PROACTIVE_ACTIONS.has(`${cname}:${act}`)) {
        responseParts.push({
          functionResponse: {
            name: cname,
            response: {
              ok: false,
              error: 'Ação não permitida em modo proativo automático; fale naturalmente com o usuário.',
            },
          },
        });
        continue;
      }

      const dispatched = await dispatchCanonicalV2Action({
        state: workingState,
        toolName: cname,
        args: cargs,
        attention: proactiveAttention,
        memoryPort: params.memoryPort,
        userId,
        liveWeather: params.weather,
        userMessage: focusTriggers.map((t) => t.headline).join('; '),
        mode: 'proactive',
      });
      workingState = dispatched.nextState;
      const isPending = Boolean(dispatched.createdProposal);
      proactiveActions.push({
        toolName: dispatched.underlyingToolName,
        humanLabel: dispatched.humanLabel,
        summary: dispatched.summary,
        ok: dispatched.ok,
        outcomeKind: isPending ? 'pending_proposal' : dispatched.ok ? 'verified_mutation' : 'failed',
        error: dispatched.error,
        timestamp: nowIso,
      });
      if (dispatched.createdProposal) {
        proactiveProposals.push(dispatched.createdProposal);
      }
      responseParts.push({
        functionResponse: {
          name: cname,
          response: {
            ok: dispatched.ok,
            summary: dispatched.summary,
            ...(dispatched.error ? { error: dispatched.error } : {}),
            ...(dispatched.createdProposal
              ? { proposalTitle: dispatched.createdProposal.title }
              : {}),
          },
        },
      });
    }

    if (firstResp.modelContent) {
      proactiveContents.push(firstResp.modelContent);
    } else {
      proactiveContents.push({
        role: 'model',
        parts: proactiveCalls.map((fc) => ({ functionCall: fc })),
      });
    }
    proactiveContents.push({ role: 'user', parts: responseParts });

    const secondResp = await params.voiceRunner.generateTurn({
      systemInstruction: proactiveSystem,
      contents: proactiveContents,
      declarations: [],
    });
    aiCallsCount += 1;
    providerAttempts += secondResp.providerAttempts?.length ?? 1;
    failedAttempts += (secondResp.providerAttempts ?? []).filter((a) => !a.ok).length;
    totalUsage = addUsage(totalUsage, secondResp.usage);
    if (secondResp.modelUsed) modelsUsedSet.add(secondResp.modelUsed);
    replyText = (secondResp.text ?? '').trim();
  } else {
    replyText = (firstResp.text ?? '').trim();
  }

  if (!replyText) {
    return {
      contacted: false,
      aiCallsCount,
      providerAttempts,
      failedAttempts,
      modelsUsed: Array.from(modelsUsedSet),
      silenceReason: 'Mensagem proativa vazia; mantido silêncio.',
      triggersEvaluated: scan.triggers,
      actions: proactiveActions,
      createdProposals: proactiveProposals,
      usage: totalUsage,
      latencyMs: Date.now() - startedAt,
      nextState: params.state,
    };
  }

  // JRN-01 (contrato de comunicacao): mesmo garantia da V1 — a
  // mensagem entregue carrega o fato oficial da acao em foco.
  const finalReplyText = ensurePlannedActionCommunication({
    reply: replyText,
    state: params.state,
    focusTriggers,
    plannedActions: params.state.proactivePlannedActions ?? [],
  });

  const nextHandled = Array.from(
    new Set([
      ...workingState.proactive.handledTriggerKeys,
      ...focusTriggers.map((t) => t.key),
    ]),
  ).slice(-120);

  const updatedPlannedActions = (workingState.proactivePlannedActions ?? []).map((act) =>
    executedPlannedIds.has(act.id) && act.status === 'planned'
      ? { ...act, status: 'executed' as const, resolvedAt: nowIso }
      : act,
  );

  const proactiveMessage: DuplaMessage = {
    id: generateDeterministicId('msg-pro'),
    role: 'guto',
    content: finalReplyText,
    timestamp: nowIso,
    isProactive: true,
    actions: proactiveActions.length > 0 ? proactiveActions : undefined,
    proposalIds:
      proactiveProposals.length > 0 ? proactiveProposals.map((p) => p.id) : undefined,
  };

  const primaryCommitmentId = focusTriggers.find((t) => Boolean(t.commitmentId))?.commitmentId;
  const pushParams = new URLSearchParams();
  if (primaryCommitmentId) {
    pushParams.set('tab', 'percurso');
    pushParams.set('section', 'agenda');
    pushParams.set('commitment', primaryCommitmentId);
  } else {
    pushParams.set('tab', 'guto');
  }

  const pushEntry = {
    id: generateDeterministicId('push'),
    createdAt: nowIso,
    date: workingState.activeDate,
    title: `GUTO & ${workingState.settings.userName}`,
    body: finalReplyText.slice(0, 180),
    url: `/?${pushParams.toString()}`,
    tag: `guto-${workingState.activeDate}-${focusTriggers[0]?.key?.slice(0, 48) ?? 'proactive'}`,
    commitmentId: primaryCommitmentId,
    triggerKinds: focusTriggers.map((t) => t.kind),
    delivered: false,
  };

  const modelsUsed = Array.from(modelsUsedSet);

  return {
    contacted: true,
    aiCallsCount,
    providerAttempts,
    failedAttempts,
    modelsUsed,
    modelUsed: firstResp.modelUsed ?? 'gemini-4-hydrogen',
    triggersEvaluated: scan.triggers,
    actions: proactiveActions,
    createdProposals: proactiveProposals,
    proactiveMessage,
    usage: totalUsage,
    latencyMs: Date.now() - startedAt,
    nextState: {
      ...workingState,
      proactivePlannedActions: updatedPlannedActions,
      messages: [...workingState.messages, proactiveMessage].slice(-200),
      proactive: {
        handledTriggerKeys: nextHandled,
        lastEvaluatedAt: nowIso,
        lastDecision: 'contacted',
        queuedPushOutbox: [pushEntry, ...(workingState.proactive.queuedPushOutbox ?? [])].slice(0, 30),
      },
    },
  };
}
