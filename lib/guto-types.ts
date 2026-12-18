export type AppTab = 'guto' | 'missao' | 'dieta' | 'arena' | 'evoluir' | 'percurso';
export type ThemeMode = 'light' | 'dark';
export type FitnessObjective = 'hipertrofia' | 'recomposicao' | 'definicao' | 'performance';
export type AppLanguage = 'pt-BR' | 'en-US' | 'it-IT';
export type EvolutionStageId = 'baby' | 'teen' | 'adult' | 'supreme';

export interface EvolutionStageInfo {
  id: EvolutionStageId;
  label: string;
  level: number;
  minXp: number;
  nextMinXp: number | null;
  xpInStage: number;
  xpNeededForNext: number;
  progressPct: number;
  tagline: string;
  visualUpgrade: string;
}

export interface DuplaPacto {
  signedAt: string; // ISO date YYYY-MM-DD
  statement: string;
  active: boolean;
}

export interface XpProtectionState {
  active: boolean;
  reason?: string;
  activatedAt?: string;
  activatedBy?: 'user' | 'guto';
  reviewAfterDate?: string; // YYYY-MM-DD when GUTO should check if protection can end
}

export interface GoalSettings {
  userName: string;
  objective: FitnessObjective;
  dailyCalories: number;
  proteinGrams: number;
  carbsGrams: number;
  fatGrams: number;
  waterMl: number;
  preferredWorkoutWindow: string;
  gymEnvironment: string;
  theme: ThemeMode;
  voiceEnabled: boolean;
  language: AppLanguage;
}

export type MovementPattern =
  | 'horizontal_push'
  | 'vertical_push'
  | 'horizontal_pull'
  | 'vertical_pull'
  | 'knee_dominant'
  | 'hip_hinge'
  | 'core_stability';

export type EquipmentType =
  | 'barra'
  | 'halteres'
  | 'maquina'
  | 'cabo'
  | 'peso_corporal'
  | 'banco';

export interface WorkoutSet {
  id: string;
  reps: number;
  weightKg: number;
  completed: boolean;
}

export interface WorkoutExercise {
  id: string;
  kbId?: string;
  catalogId?: string;
  name: string;
  muscleGroup: string;
  movementPattern?: MovementPattern;
  equipment?: EquipmentType;
  techniqueType?: 'STRAIGHT_SET' | 'SUPERSET' | 'DROP_SET' | 'REST_PAUSE';
  /**
   * CONTRATO DE TREINO v1.2: a carga NAO e prescrita pelo GUTO — o
   * exercicio nasce com carga pendente (o usuario define na execucao ou
   * o profissional prescreve na ficha dele). weightKg 0 = ausencia de
   * registro, nunca zero realizado.
   */
  loadPending?: boolean;
  /** Vinculo estrutural de metodo: exercicios com o mesmo blockId sao
   *  executados em bloco (superserie/circuito), na ordem de
   *  blockPosition; o descanso ocorre ao fim da volta do bloco. */
  blockId?: string;
  blockKind?: 'superset' | 'circuit' | 'interval';
  blockPosition?: number;
  repRangeLow?: number;
  repRangeHigh?: number;
  restSeconds: number;
  notes?: string;
  adaptedFromName?: string;
  sets: WorkoutSet[];
}

export type WorkoutStatus = 'pendente' | 'em_andamento' | 'concluido' | 'adaptado' | 'descanso';

export interface WorkoutSession {
  id: string;
  date: string; // YYYY-MM-DD
  title: string;
  focus: string;
  objective: FitnessObjective;
  scheduledTime: string; // HH:MM
  durationMin: number;
  baseDurationMin: number;
  adaptedForMinutes?: number;
  adaptationReason?: string;
  adaptedForCommitmentId?: string;
  prescribedBy?: 'guto_initial' | 'coach' | 'guto' | 'collaboration';
  coachName?: string;
  activeExerciseId?: string;
  validatedAt?: string;
  status: WorkoutStatus;
  exercises: WorkoutExercise[];
}

export type DayOfWeekIndex = 0 | 1 | 2 | 3 | 4 | 5 | 6; // 0 = Sun, 1 = Mon ... 6 = Sat

export interface WeeklyPlanDay {
  dayOfWeek: DayOfWeekIndex;
  isRestDay: boolean;
  title: string;
  focus: string;
  durationMin: number;
  scheduledTime: string; // HH:MM
  coachNotes?: string;
  exercises: WorkoutExercise[];
}

export type PrescriptionModality = 'professional' | 'guto' | 'collaboration';

export interface WeeklyTrainingPlan {
  updatedAt: string;
  /** Versão monotônica da prescrição oficial (recuperada de session-learning.ts do GUTO original). */
  planVersion?: number;
  prescribedBy: 'guto_initial' | 'coach' | 'guto' | 'collaboration';
  modality?: PrescriptionModality;
  coachId?: string;
  coachName?: string;
  lockedByProfessional?: boolean;
  allowSessionAdaptation?: boolean;
  needsProfessionalReview?: boolean;
  reviewReason?: string;
  safetyBlocked?: boolean;
  safetyConflictReason?: string;
  sourceLabel: string;
  /**
   * Quem decidiu a geração deste plano. Desde a rodada final de
   * 2026-12-18, o PROGRAMADOR dos casos padrão (2–6 dias) é o Workout
   * Splits original vendorizado (MIT, rev. d41474a): recomenda a divisão,
   * distribui o volume semanal e rotaciona sobre o catálogo unificado
   * pré-filtrado pelo GUTO. A camada de organização do GUTO decide os
   * casos que ele não cobre (1 dia, circuito de sessão curta, cobertura
   * insuficiente do pool no ambiente declarado). O Routine Engine
   * (decisor até esta rodada) SAIU do caminho de decisão — o valor
   * 'routine-engine' e os campos de revisao, bloco e deload dele permanecem
   * no tipo apenas para planos históricos já gerados; o motor segue
   * preservado em vendor/routine-engine. A evolução semanal continua
   * sendo do closeWeeklyCycle, por feedback real.
   */
  generation?: {
    decidedBy: 'workout-splits' | 'routine-engine' | 'guto-organization';
    reason: 'standard' | 'circuit_short_session' | 'single_day' | 'engine_pool_coverage';
    routineEngineRevision?: string;
    blockWeeks?: number;
    blockIndex?: number;
    deload?: boolean;
    /** Revisão do Workout Splits vendorizado que programou a semana. */
    workoutSplitsRevision?: string;
    /** Divisão escolhida pelo recomendador da fonte (ex.: 'upper-lower'). */
    workoutSplitsId?: string;
    /** Nome da divisão na fonte (ex.: 'Upper / Lower'). */
    workoutSplitsName?: string;
    /** Total de registros de exercício da semana gerada (transparência). */
    weekExerciseTotal?: number;
    /**
     * true quando a semana ficou abaixo do antigo piso de 12 registros
     * porque o pool validado (demonstração oficial + equipamento do
     * catálogo) não sustenta mais — redução registrada, NUNCA preenchida
     * artificialmente com repetição ou exercício sem demonstração
     * (fundador, 2026-12-18: qualidade e segurança > quantidade).
     */
    poolLimited?: boolean;
    /**
     * Coerência de foco (fundador, 2026-12-18): cada sessão gerada
     * declara foco/grupos primários e os exercícios precisam cobri-los
     * pelo grupo muscular do CATÁLOGO. Sessão cujo foco ficou descoberto
     * (ex.: dia de costas sem nenhum exercício de costas no pool do
     * ambiente) NÃO é apresentada como completa: a lacuna fica
     * registrada aqui, por dia, com os grupos faltantes.
     */
    focusCoverage?: {
      complete: boolean;
      gaps: Array<{ dayTitle: string; missingGroups: string[] }>;
    };
  };
  days: WeeklyPlanDay[];
}

export interface WorkoutHistoryEntry {
  id: string;
  date: string; // YYYY-MM-DD
  title: string;
  status: WorkoutStatus;
  durationMin: number;
  baseDurationMin: number;
  adapted: boolean;
  adaptationSummary?: string;
  completedSets: number;
  totalSets: number;
  tonnageKg: number;
  validatedAt?: string;
}

/**
 * Structured professional signal shared with the student's Coach.
 * HARD INVARIANT: NEVER includes private Duo conversation messages or personal life disclosures.
 */
export interface CoachAdaptationAlert {
  id: string;
  date: string; // YYYY-MM-DD
  createdAt: string;
  kind:
    | 'workout_adapted'
    | 'limitation_flagged'
    | 'workout_completed'
    | 'missed_session'
    | 'progression_review';
  originalTitle: string;
  summary: string;
  appliedChanges: string[];
  preservesOriginalPrescription: boolean;
  acknowledgedByCoach?: boolean;
}

export type MealCategory = 'cafe' | 'almoco' | 'lanche' | 'jantar' | 'pos_treino';

export interface PrescribedFoodItem {
  id: string;
  foodKey: string;
  name: string;
  grams: number;
  calories: number;
  proteinGrams: number;
  carbsGrams: number;
  fatGrams: number;
}

export interface PrescribedMealSlot {
  category: MealCategory;
  label: string;
  targetTime: string;
  items: PrescribedFoodItem[];
}

/** FIN-3: fechamento do plano gerado contra as metas oficiais. `closed`
 * false significa que o gerador NÃO atingiu a meta — o plano carrega os
 * números reais em vez de fingir adequação. */
export interface DietTargetClosure {
  targetKcal: number;
  achievedKcal: number;
  gapKcal: number;
  targetProteinGrams: number;
  achievedProteinGrams: number;
  /** FIX-D: carboidrato e gordura medidos e reportados contra as metas. */
  targetCarbsGrams?: number;
  achievedCarbsGrams?: number;
  targetFatGrams?: number;
  achievedFatGrams?: number;
  /** Proteína dentro da tolerância da meta oficial. */
  macrosClosed?: boolean;
  /** Dimensão que NÃO fechou ('calories' | 'protein' | 'calories+protein') — limitação explícita, nunca adequação fingida. */
  limitation?: string;
  closed: boolean;
}

export interface OfficialDietPlan {
  updatedAt: string;
  targetClosure?: DietTargetClosure;
  /** Versão do estado de restrições alimentares contra a qual este plano foi validado. */
  validatedAgainstFoodVersion?: number;
  prescribedBy?: 'guto' | 'nutritionist' | 'collaboration';
  modality?: PrescriptionModality;
  authorId?: string;
  authorName?: string;
  lockedByProfessional?: boolean;
  needsProfessionalReview?: boolean;
  reviewReason?: string;
  safetyBlocked?: boolean;
  /** D1: suspensao profissional da dieta prescrita (nao apaga o plano). */
  suspended?: boolean;
  suspendedAt?: string;
  suspendedBy?: string;
  suspensionReason?: string;
  safetyConflictReason?: string;
  sourceLabel: string; // Explicitly marks modality & authorship
  slots: PrescribedMealSlot[];
}

export interface PrescriptionHistoryEntry {
  id: string;
  domain: 'workout' | 'diet';
  changeKind:
    | 'guto_generation'
    | 'session_adaptation'
    | 'collaboration_proposal'
    | 'professional_publish'
    | 'authorized_modality_transition'
    | 'safety_review_hold'
    | 'professional_suspension';
  recordedAt: string;
  actorId?: string;
  actorName?: string;
  actorRole?: string;
  reason?: string;
  previousModality?: PrescriptionModality;
  previousPrescribedBy?: string;
  previousAuthorName?: string;
  previousSourceLabel?: string;
  nextModality?: PrescriptionModality;
  nextPrescribedBy?: string;
  nextAuthorName?: string;
  nextSourceLabel?: string;
}

export type FoodRestrictionClassification =
  | 'allergy'
  | 'intolerance'
  | 'preference'
  | 'ethical'
  | 'unknown';

export type FoodRestrictionStatus =
  | 'confirmed'
  | 'pending_clarification'
  | 'retracted';

export type FoodAllergenCategory =
  | 'milk_protein'
  | 'lactose'
  | 'peanut'
  | 'tree_nut'
  | 'gluten'
  | 'egg'
  | 'soy'
  | 'fish'
  | 'shellfish'
  | 'meat'
  | 'pork'
  | 'red_meat'
  | 'poultry'
  | 'specific_food'
  | 'ethical'
  | 'unknown';

export interface FoodRestrictionItem {
  id: string;
  rawText: string;
  normalizedTarget: string;
  allergenCategory?: FoodAllergenCategory;
  classification: FoodRestrictionClassification;
  temporality?: 'permanent' | 'temporary';
  status: FoodRestrictionStatus;
  /**
   * Preserves clinical honesty: a severe reported symptom triggers preventive safety exclusion
   * without falsely fabricating a confirmed clinical allergy diagnosis.
   */
  clinicalUncertainty?:
    | 'reported_severe_reaction_unconfirmed'
    | 'self_reported_allergy'
    | 'confirmed_by_user';
  protectiveSafetyHold?: boolean;
  reportedSymptomNote?: string;
  divergenceNote?: string;
  contradictsId?: string;
  contradictionNote?: string;
  source: 'calibration' | 'chat' | 'settings' | 'studio';
  recordedAt: string;
  updatedAt?: string;
  retractedAt?: string;
  retractionReason?: string;
}

export type DailyMissionType = 'WORKOUT' | 'HYDRATION' | 'DIET';

export type DailyMissionOutcome =
  | 'completed'
  | 'partial'
  | 'interrupted_adapted'
  | 'interrupted'
  | 'not_done'
  | 'unknown';

export interface ProactivePlannedAction {
  id: string;
  commitmentId?: string;
  commitmentDate?: string; // YYYY-MM-DD of the commitment version that originated this action
  kind: 'pre_event_prep' | 'post_event_outcome' | 'weekly_opening' | 'opportunity_check' | 'milestone_recognition';
  scheduledDate: string; // YYYY-MM-DD
  summary: string;
  status: 'planned' | 'executed' | 'invalidated' | 'resolved';
  createdAt: string;
  resolvedAt?: string;
  invalidationReason?: string;
}

export type LoadAdjustmentScope = 'single_session' | 'all_occurrences';

export interface CollaborationLoadAdjustment {
  exerciseKey: string;
  exerciseName: string;
  previousLoadKg: number;
  recommendedLoadKg: number;
  approvedLoadKg?: number;
  decision: 'PROGRESS' | 'REGRESS';
  reasonCode: string;
  sourceFeedbackDate: string;
  targetDate?: string;
  targetDayOfWeek?: DayOfWeekIndex;
  targetSessionTitle?: string;
  scope?: LoadAdjustmentScope;
}

export interface PrescriptionCollaborationDraft {
  id: string;
  domain: 'workout' | 'diet';
  kind?: 'full_plan' | 'load_progression';
  status: 'pending_review' | 'published' | 'rejected';
  proposedBy: 'guto';
  proposedAt: string;
  rationale: string;
  weeklyPlanDays?: WeeklyPlanDay[];
  loadAdjustments?: CollaborationLoadAdjustment[];
  dietSlots?: PrescribedMealSlot[];
  dietTotals?: {
    calories: number;
    proteinGrams: number;
    carbsGrams: number;
    fatGrams: number;
  };
  reviewedById?: string;
  reviewedByName?: string;
  reviewedAt?: string;
  reviewNote?: string;
}

export interface MembershipTransitionRecord {
  id: string;
  transitionedAt: string;
  previousOrgId: string;
  previousOrgName?: string;
  previousCoachId: string | null;
  newOrgId: string;
  newCoachId: string | null;
  reason: 'left_gym_to_individual' | 'studio_transfer';
  preservedPrescriptionAuthorship: boolean;
  revokedStudioAccess: boolean;
}

export interface MealEntry {
  id: string;
  date: string; // YYYY-MM-DD
  time: string; // HH:MM
  name: string;
  category: MealCategory;
  calories: number;
  proteinGrams: number;
  carbsGrams: number;
  fatGrams: number;
  source: 'manual' | 'guto';
  isTemporarySubstitution?: boolean;
}

export type CommitmentPriority = 'alta' | 'media' | 'baixa';
export type CommitmentStatus = 'pendente' | 'concluido' | 'cancelado';
export type CommitmentCategory = 'trabalho' | 'saude' | 'pessoal' | 'estudo' | 'viagem';

export interface Commitment {
  id: string;
  date: string; // YYYY-MM-DD
  endDate?: string; // YYYY-MM-DD — último dia quando o compromisso dura vários dias (ex.: viagem ida/volta); ausente = só `date`
  startTime: string; // HH:MM
  endTime: string; // HH:MM
  title: string;
  category: CommitmentCategory;
  priority: CommitmentPriority;
  status: CommitmentStatus;
  notes?: string;
  source: 'manual' | 'guto';
}

export type MemoryCategory =
  | 'preferencia'
  | 'restricao'
  | 'objetivo'
  | 'rotina'
  | 'decisao'
  | 'acontecimento'
  | 'limitacao'
  | 'ambiente'
  | 'hipotese';

export type MemoryScope = 'permanent' | 'temporary';
export type MemoryStatus = 'active' | 'needs_followup' | 'resolved' | 'superseded' | 'expired';

export interface MemoryEntry {
  id: string;
  category: MemoryCategory;
  scope: MemoryScope;
  status: MemoryStatus;
  content: string;
  createdAt: string; // ISO string
  expiresAt?: string; // ISO date YYYY-MM-DD for temporary context
  followUpAfter?: string; // ISO date YYYY-MM-DD when limitation should be checked instead of silently dropped
  resolvedAt?: string;
  supersededById?: string;
  pinned: boolean;
  source: 'manual' | 'guto';
}

export type ProposalType =
  | 'schedule_commitment'
  | 'reschedule_commitment'
  | 'close_commitment'
  | 'update_calibration_profile'
  | 'update_official_diet'
  | 'update_settings'
  | 'save_permanent_memory'
  | 'update_weekly_plan'
  | 'retract_food_restriction'
  | 'confirm_safety_readiness'
  | 'adapt_today_workout';

export interface PendingProposal {
  id: string;
  type: ProposalType;
  title: string;
  summary: string;
  impactDetail: string;
  payload: Record<string, unknown>;
  status: 'pending' | 'approved' | 'rejected';
  createdAt: string;
  resolvedAt?: string;
  proposalVersion?: number;
  originSource?: 'chat' | 'calibration' | 'studio' | 'system';
  resolutionAction?: 'approved' | 'rejected' | 'cancelled' | 'superseded';
  invalidationReason?: string;
  supersededByProposalId?: string;
  dependsOnCommitmentId?: string;
  dependsOnProposalId?: string;
  basedOnRestrictionIds?: string[];
  basedOnFoodVersion?: number;
  basedOnPhysicalVersion?: number;
}

export type OfficialActionOutcomeKind =
  | 'read_only'
  | 'pending_proposal'
  | 'verified_mutation'
  | 'failed'
  | 'unknown';

export interface VerifiedWorkoutSwapReceipt {
  kind: 'workout_exercise_swap';
  sessionId: string;
  sessionDate: string;
  originalExerciseId: string;
  originalExerciseName: string;
  replacementExerciseName: string;
  replacementCatalogId: string;
  replacementVideoUrl: string;
  appliedWeightKg: number;
  loadRequiresManualAdjustment?: boolean;
  sourceEquipment?: string;
  replacementEquipment?: string;
  preservesWeeklyPlan: boolean;
  missionCompleted: boolean;
  xpDelta: number;
  attempt: number;
  committedRevision: number;
}

export interface OfficialActionFieldChange {
  entityId: string;
  field: string;
  before: unknown;
  after: unknown;
}

export interface OfficialTurnActionReceipt {
  toolName: string;
  /** CONTR-02/08: operação efetiva quando a superfície é fundida. */
  effectiveToolName?: string;
  outcomeKind: OfficialActionOutcomeKind;
  ok: boolean;
  appliedToState: boolean;
  summary: string;
  entityId?: string;
  changes?: OfficialActionFieldChange[];
  committedRevision?: number;
  error?: string;
}

export interface TurnOfficialOutcome {
  kind: OfficialActionOutcomeKind;
  partialExecution?: boolean;
  verifiedMutationsCount: number;
  pendingProposalsCount: number;
  failedActionsCount: number;
  readOnlyActionsCount: number;
  verifiedWorkoutSwaps: VerifiedWorkoutSwapReceipt[];
  actionReceipts?: OfficialTurnActionReceipt[];
  pendingProposalReceipts?: Array<{
    id: string;
    type: ProposalType;
    title: string;
    summary: string;
    basedOnFoodVersion?: number;
    basedOnPhysicalVersion?: number;
  }>;
  failedActionReceipts?: Array<{
    toolName: string;
    reason: string;
  }>;
  stateVersions?: {
    planVersion: number;
    foodSafetyVersion: number;
    physicalSafetyVersion: number;
  };
  officialConfirmationLine?: string;
  idempotentReplay?: boolean;
  requestedOfficialReads?: string[];
  committedRevision?: number;
  winningAttempt?: number;
  stageTimingsMs?: Record<string, number>;
}

export interface ExecutedToolAudit {
  toolName: string;
  humanLabel: string;
  summary: string;
  ok: boolean;
  outcomeKind?: OfficialActionOutcomeKind;
  error?: string;
  timestamp: string;
  xpAwarded?: number;
}

export interface DuplaMessage {
  id: string;
  role: 'user' | 'guto';
  content: string;
  timestamp: string;
  isProactive?: boolean;
  actions?: ExecutedToolAudit[];
  proposalIds?: string[];
  officialOutcome?: TurnOfficialOutcome;
  error?: string;
}

export interface ProactiveRuntimeState {
  handledTriggerKeys: string[];
  lastEvaluatedAt?: string;
  lastDecision?: 'contacted' | 'silent';
  lastSilenceReason?: string;
  queuedPushOutbox?: Array<{
    id: string;
    createdAt: string;
    date: string;
    title: string;
    body: string;
    url?: string;
    tag?: string;
    commitmentId?: string;
    proposalId?: string;
    triggerKinds: string[];
    delivered: boolean;
  }>;
}

/**
 * Multi-tenant & professional collaboration boundary contract.
 * Professionals ONLY read/write scoped prescription slices and NEVER access Dupla messages.
 */
export interface AccessContext {
  userId: string;
  tenantId: string | null; // null or 'org-guto-individual' = independent individual GUTO experience
  tenantName?: string;
  linkedProfessionals: Array<{
    id: string;
    role: 'treinador' | 'nutricionista';
    name: string;
    canAccessDuplaConversation: false; // Hard invariant: never true
  }>;
}

export type OnboardingStep = 1 | 2 | 3 | 4 | 5 | 6;
export type BiologicalSex = 'feminino' | 'masculino';
export type TrainingStatusLevel = 'parado' | 'voltando' | 'treinando' | 'avancado';

export interface BodyCalibration {
  country: string;
  city: string;
  sex: BiologicalSex;
  age: number;
  weightKg: number;
  heightCm: number;
  fitnessLevel: TrainingStatusLevel;
  dietaryRestrictions: string;
  eatsEverything: boolean;
  limitations: string;
  trainingLocation: string;
  /** Disponibilidade declarada (contrato de treino v1.2): frequencia,
   *  dias possiveis e duracao de sessao. Ausente = fallback por nivel. */
  trainingDaysPerWeek?: number;
  availableWeekdays?: number[];
  sessionDurationMin?: number;
}

export type DomainReadinessStatus = 'pending_confirmation' | 'confirmed';

export interface SafetyReadinessState {
  physical: DomainReadinessStatus;
  food: DomainReadinessStatus;
  physicalConfirmedAt?: string;
  foodConfirmedAt?: string;
}

export interface ActivationState {
  completed: boolean;
  currentStep: OnboardingStep;
  inviteEmail: string;
  inviteCode: string;
  healthDataAccepted: boolean;
  termsAccepted: boolean;
  consentAcceptedAt?: string;
  calibration: BodyCalibration;
}

export type OperationalFactType =
  | 'GOAL'
  | 'BODY_WEIGHT'
  | 'TRAINING_FREQUENCY'
  | 'EXPERIENCE_LEVEL'
  | 'FOOD_CONSTRAINT'
  | 'FOOD_EXCLUSION'
  | 'PHYSICAL_CONSTRAINT'
  | 'LOCATION'
  | 'BEHAVIORAL_PREFERENCE';

export type OperationalFactDomain =
  | 'WORKOUT'
  | 'NUTRITION'
  | 'PROGRESS'
  | 'PROACTIVITY'
  | 'SESSION';

export interface OperationalFact {
  id: string;
  factType: OperationalFactType;
  canonicalKey: string;
  summary: string;
  value: Record<string, unknown>;
  scope: 'profile' | 'session';
  source: 'user_declared' | 'calibration' | 'system';
  validFrom: string; // YYYY-MM-DD
  validTo: string | null;
  recordedAt: string; // ISO
  supersededAt: string | null;
  supersededBy: string | null;
}

export interface LearnedExerciseLoad {
  exerciseKey: string;
  exerciseName: string;
  previousLoadKg: number;
  nextLoadKg: number;
  decision: 'PROGRESS' | 'MAINTAIN' | 'REGRESS' | 'PAIN_SAFETY_HOLD';
  reasonCode: string;
  repTarget: string;
  updatedOnDate: string; // YYYY-MM-DD
  updatedAt: string; // ISO
  /** Vinculação de feedback à sessão e à versão da prescrição (recuperado de session-learning.ts). */
  sourceSessionId?: string;
  /** FIX-E: carga aprendida de proveniência não comprovada não se aplica automaticamente. */
  provenanceStatus?: 'verified' | 'unverified';
  prescriptionVersion?: number;
  reviewStatus?: 'pending_review' | 'approved' | 'rejected';
  approvedScope?: LoadAdjustmentScope;
  approvedTargetDate?: string;
  reviewedById?: string;
  reviewedByName?: string;
  reviewedAt?: string;
  reviewNote?: string;
}

export interface WeeklyCycleDecision {
  exerciseKey: string;
  exerciseName: string;
  decision: 'PROGRESS' | 'REGRESS' | 'PAIN_SAFETY_HOLD';
  previousLoadKg: number;
  nextLoadKg: number;
  reasonCode: string;
  /** learned_load = aplicada pela autoridade existente; coach_review = retida para o Coach; safety_hold = trava de segurança. */
  appliedVia: 'learned_load' | 'coach_review' | 'safety_hold';
  sourceDate: string; // data do feedback que sustentou a decisão
}

/**
 * CONTRATO DE TREINO v1.2: desfecho da revisão semanal do PROGRAMA.
 * MAINTAIN (manter é decisão válida) · EVOLVE (evolução estrutural) ·
 * ADAPT_REDUCE (reduzir estímulo) · PROTECT (dor/segurança) · REFER
 * (ficha do profissional: encaminhado ao Coach, sem alteração).
 */
export type WeeklyProgramOutcome = 'MAINTAIN' | 'EVOLVE' | 'ADAPT_REDUCE' | 'PROTECT' | 'REFER';

/** Mudança estrutural oficial aplicada ao programa (nunca carga). */
export interface WeeklyStructuralChange {
  kind: 'exercise_swap' | 'sets_change' | 'rest_change';
  exerciseName: string;
  /** Descrição factual da mudança, ex.: "Séries de Supino: 3 → 4". */
  detail: string;
}

/** Fechamento semanal do circuito de feedback/evolução (cycle.week): organização oficial dos resultados da semana. */
export interface WeeklyCycleReport {
  id: string;
  weekStart: string; // segunda-feira YYYY-MM-DD
  weekEnd: string; // domingo YYYY-MM-DD
  closedAt: string; // ISO
  sessionsCompleted: number;
  feedbackEntries: number;
  /** Legado (pré-v1.2): decisões de carga por exercício. Relatórios novos
   *  nascem com a lista vazia e usam outcome/changes. */
  decisions: WeeklyCycleDecision[];
  /** Revisão de programa v1.2 (ausente em relatórios legados). */
  outcome?: WeeklyProgramOutcome;
  changes?: WeeklyStructuralChange[];
  reasonCodes?: string[];
  /**
   * Análise de volume/recuperação por músculo do OpenGym Coach original
   * (muscleLoad, vendor/opengym-coach) sobre o histórico de feedback do
   * GUTO, gravada como INSUMO oficial da revisão semanal. A decisão do
   * fechamento continua exclusivamente do closeWeeklyCycle — este campo
   * registra a evidência, não decide. Ausente em relatórios legados e
   * quando não há feedback resolvível ao catálogo.
   */
  recoveryByMuscle?: Array<{
    muscle: string;
    sets7d: number;
    weeklyAvg: number;
    sets72h: number;
    daysSince: number;
  }>;
}

export type CognitiveDomain =
  | 'training'
  | 'nutrition'
  | 'routine'
  | 'work'
  | 'energy'
  | 'social'
  | 'personal'
  | 'other';

export type CognitiveAssimilationState = 'OWED' | 'MEANT' | 'LIVED' | 'REFUSED';

export interface CognitiveEpisode {
  id: string;
  date: string; // YYYY-MM-DD (operational day)
  recordedAt: string; // ISO
  source: 'chat' | 'workout' | 'nutrition' | 'proactive' | 'calendar';
  rawExcerpt: string;
  domainHint: CognitiveDomain;
  /** 0..1 novelty estimate vs already-known patterns (Honcho surprisal concept) */
  surprisalScore: number;
  /** NativeAgent-inspired 4-state assimilation lifecycle: OWED -> MEANT -> LIVED (or REFUSED) */
  assimilationState?: CognitiveAssimilationState;
  claimedAt?: string;
  assimilatedAt?: string;
  refusalReason?: string;
  retryCount?: number;
  /** Backwards-compatible boolean mirror: true iff assimilationState === 'LIVED' */
  consolidated: boolean;
  retracted?: boolean;
  retractedAt?: string;
  retractionReason?: string;
}

export type CognitiveLearningStatus =
  | 'emerging_hypothesis'
  | 'consolidated'
  | 'contested'
  | 'revised'
  | 'retracted';

export interface CognitiveLearningRevision {
  at: string;
  previousStatus: CognitiveLearningStatus;
  previousStatement: string;
  reason: string;
}

export interface CognitiveLearning {
  id: string;
  domain: CognitiveDomain;
  statement: string;
  contextCondition?: string;
  status: CognitiveLearningStatus;
  supportingEpisodeIds: string[];
  contradictingEpisodeIds: string[];
  evidenceAnchors?: Array<{ episodeId: string; excerpt: string }>;
  validFrom: string; // YYYY-MM-DD
  validUntil?: string;
  createdAt: string; // ISO
  updatedAt: string; // ISO
  needsRevalidation?: boolean;
  revisionHistory: CognitiveLearningRevision[];
}

export interface CognitiveTemporalEdge {
  id: string;
  subject: string;
  relation: string;
  object: string;
  evidenceEpisodeIds: string[];
  validFrom: string; // YYYY-MM-DD
  validUntil?: string;
  supersededById?: string;
  recordedAt: string; // ISO
}

export interface CognitiveMapState {
  /** Complete historical episode log (no 120-item silent truncation) */
  episodes: CognitiveEpisode[];
  learnings: CognitiveLearning[];
  relations: CognitiveTemporalEdge[];
  /** Compact living profile summary (NativeAgent UserMDGen concept, strictly about the person, never mutating GUTO personality) */
  livingProfileSummary?: string;
  lastConsolidatedAt?: string;
  lastRemSynthesisAt?: string;
  pendingConsolidationCount: number;
}

export interface GutoState {
  version: 2;
  revision: number; // Monotonic optimistic-concurrency revision owned by server persistence
  activeDate: string; // YYYY-MM-DD (operational day)
  timezone?: string; // IANA timezone e.g. America/Sao_Paulo, Europe/Rome
  duoCreatedAt?: string; // ISO date YYYY-MM-DD when the Duo was born
  activation: ActivationState;
  /** Prontidão de segurança separada por domínio: ausência de informação != confirmação de ausência. */
  safetyReadiness?: SafetyReadinessState;
  pacto: DuplaPacto;
  xpProtection: XpProtectionState;
  relationshipLifecycle?: {
    state: 'ACTIVE' | 'AT_RISK' | 'DECAYING' | 'DORMANT_PENDING_VALIDATION';
    lastPresenceDay: string | null;
    consecutiveAbsenceDays: number;
    enteredStateAt: string;
    lastEvaluatedAt: string;
    returnedFromDormant?: boolean;
  };
  duoName?: string; // Sovereign Duo identity ("GUTO & Nome"), distinct from settings.userName
  pactoBufferDate?: string; // Operational day when +100 XP Pacto buffer was seeded (never counts as weekly/monthly Arena merit)
  dailyMissions?: Array<{
    operationalDay: string;
    type: DailyMissionType;
    status: 'OPEN' | 'PARTIAL' | 'INTERRUPTED' | 'COMPLETED' | 'FAILED' | 'PROTECTED';
    outcome?: DailyMissionOutcome;
    validationMode: 'REAL_VALIDATION' | 'SELF_REPORT';
    xpDelta?: number;
    protectedReason?: string;
    completedAt?: string;
    opportunisticActivities?: string[];
  }>;
  settings: GoalSettings;
  workout: WorkoutSession;
  weeklyPlan: WeeklyTrainingPlan;
  workoutHistory: WorkoutHistoryEntry[];
  learnedLoadsByExercise?: Record<string, LearnedExerciseLoad>;
  weeklyCycleReports?: WeeklyCycleReport[];
  /** Versões monotônicas de segurança alimentar e física (validação por origem e versão). */
  foodSafetyVersion?: number;
  physicalSafetyVersion?: number;
  exerciseFeedbackHistory?: Array<{
    date: string;
    sourceSessionId?: string;
    /** FIX-E: 'verified' quando o vínculo com a sessão oficial confere no histórico; 'unverified' quando a proveniência não pode ser comprovada (recuperação marca, nunca inventa). */
    provenanceStatus?: 'verified' | 'unverified';
    prescriptionVersion?: number;
    exerciseId: string;
    exerciseName: string;
    repRangeLow: number;
    repRangeHigh: number;
    sets: Array<{
      setNumber: number;
      loadKg: number;
      reps: number;
      techniqueType: 'STRAIGHT_SET' | 'SUPERSET' | 'DROP_SET' | 'REST_PAUSE';
      completed: boolean;
    }>;
    difficulty: 'FACIL' | 'BOA' | 'PESADA' | 'DOR';
    cause: 'training' | 'user_state' | null;
    pain: boolean;
    painRegion?: string;
  }>;
  coachAlerts: CoachAdaptationAlert[];
  dietPlan: OfficialDietPlan;
  foodRestrictions?: FoodRestrictionItem[];
  collaborationDrafts?: PrescriptionCollaborationDraft[];
  prescriptionHistory?: PrescriptionHistoryEntry[];
  proactivePlannedActions?: ProactivePlannedAction[];
  membershipHistory?: MembershipTransitionRecord[];
  meals: MealEntry[];
  waterByDate: Record<string, number>;
  commitments: Commitment[];
  operationalFacts?: OperationalFact[];
  memories: MemoryEntry[];
  cognitiveMap?: CognitiveMapState;
  proposals: PendingProposal[];
  messages: DuplaMessage[];
  proactive: ProactiveRuntimeState;
  xpTotal: number;
  xpByDate: Record<string, number>;
  xpEventKeys: string[]; // Idempotency ledger preventing duplicate XP farming
  appliedCommandKeys?: string[]; // Idempotency ledger preventing duplicate authoritative mutations
  validatedWorkoutDates: string[];
  decisionLog: ExecutedToolAudit[];
  access: AccessContext;
}

export interface NutritionSummary {
  calories: number;
  proteinGrams: number;
  carbsGrams: number;
  fatGrams: number;
  waterMl: number;
  remainingCalories: number;
  remainingProtein: number;
  remainingWaterMl: number;
  caloriePct: number;
  proteinPct: number;
  waterPct: number;
  mealCount: number;
}

export interface WorkoutSummary {
  totalExercises: number;
  totalSets: number;
  completedSets: number;
  completionPct: number;
  completedTonnageKg: number;
  plannedTonnageKg: number;
}

export interface ScheduleConflict {
  commitmentAId: string;
  commitmentATitle: string;
  commitmentBId: string;
  commitmentBTitle: string;
  overlapStart: string;
  overlapEnd: string;
}

export interface TimeWindow {
  startTime: string;
  endTime: string;
  durationMin: number;
}

export interface WeekDayStripItem {
  date: string;
  dayLabel: string;
  dayNumber: number;
  xp: number;
  isToday: boolean;
  hasActivity: boolean;
}

export interface ToolExecutionResult {
  ok: boolean;
  humanLabel?: string;
  summary: string;
  error?: string;
  xpAwarded?: number;
  proposalCreated?: PendingProposal;
  data?: Record<string, unknown>;
}

// =========================================================================
// STUDIO HIERARCHY: ADMIN -> EMPRESA -> COACH -> ALUNO (+ GUTO INDIVIDUAL)
// =========================================================================

export interface StudioOrganization {
  id: string;
  name: string;
  city: string;
  country: string;
  kind: 'studio' | 'individual_internal';
  active: boolean;
  createdAt: string;
}

export type StudioProfessionalRole = 'coach' | 'nutritionist' | 'coach_nutritionist';

export interface StudioCoach {
  id: string;
  orgId: string;
  name: string;
  email: string;
  specialty: string;
  professionalRole?: StudioProfessionalRole;
  canPrescribeDiet?: boolean;
  active: boolean;
  createdAt: string;
}

export interface CustomExerciseSubmission {
  id: string;
  orgId: string;
  coachId: string;
  coachName: string;
  canonicalNamePt: string;
  namesByLanguage: Record<AppLanguage, string>;
  muscleGroup: 'aquecimento' | 'peito' | 'costas' | 'ombro' | 'bracos' | 'pernas' | 'abdomen';
  movementPattern?: string;
  equipment?: string;
  videoUrl: string;
  sourceFileName: string;
  durationSec: number;
  sizeBytes: number;
  maxHeightPx: number;
  hasAudio: boolean;
  status: 'pending_admin' | 'approved' | 'rejected';
  submittedAt: string;
  reviewedBy?: string;
  reviewedAt?: string;
  reviewNotes?: string;
}

export interface StudioStudentRecord {
  userId: string;
  orgId: string;
  coachId: string | null;
  name: string;
  email: string;
  inviteCode: string;
  language: AppLanguage;
  activated: boolean;
  createdAt: string;
  activatedAt?: string;
  detachedFromOrgId?: string;
  detachedAt?: string;
}

export interface StudioDirectoryState {
  version: 1;
  organizations: StudioOrganization[];
  coaches: StudioCoach[];
  students: StudioStudentRecord[];
  customExercises?: CustomExerciseSubmission[];
}
