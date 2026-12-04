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
  signedAt: string; // ISO date
  statement: string;
  active: boolean;
}

export interface XpProtectionState {
  active: boolean;
  reason?: string;
  activatedAt?: string;
  activatedBy?: 'user' | 'guto';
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
  name: string;
  muscleGroup: string;
  movementPattern?: MovementPattern;
  equipment?: EquipmentType;
  restSeconds: number;
  notes?: string;
  adaptedFromName?: string;
  sets: WorkoutSet[];
}

export type WorkoutStatus = 'pendente' | 'em_andamento' | 'concluido' | 'adaptado';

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
  activeExerciseId?: string;
  validatedAt?: string;
  status: WorkoutStatus;
  exercises: WorkoutExercise[];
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

export interface OfficialDietPlan {
  updatedAt: string;
  sourceLabel: string; // Explicitly marks demonstrative vs professional plan
  slots: PrescribedMealSlot[];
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
  | 'update_official_diet'
  | 'update_settings'
  | 'save_permanent_memory';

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
}

export interface ExecutedToolAudit {
  toolName: string;
  humanLabel: string;
  summary: string;
  ok: boolean;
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
  error?: string;
}

export interface ProactiveRuntimeState {
  handledTriggerKeys: string[];
  lastEvaluatedAt?: string;
  lastDecision?: 'contacted' | 'silent';
  lastSilenceReason?: string;
}

/**
 * Multi-tenant & professional collaboration boundary contract.
 * In single-node demo mode, tenantId/userId stay local; in production,
 * professionals only read/write scoped prescription slices and NEVER access Dupla messages.
 */
export interface AccessContext {
  userId: string;
  tenantId: string | null; // null = independent individual GUTO experience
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

export interface GutoState {
  version: 2;
  revision: number; // Monotonic optimistic-concurrency revision owned by server persistence
  activeDate: string; // YYYY-MM-DD
  activation: ActivationState;
  pacto: DuplaPacto;
  xpProtection: XpProtectionState;
  settings: GoalSettings;
  workout: WorkoutSession;
  dietPlan: OfficialDietPlan;
  meals: MealEntry[];
  waterByDate: Record<string, number>;
  commitments: Commitment[];
  memories: MemoryEntry[];
  proposals: PendingProposal[];
  messages: DuplaMessage[];
  proactive: ProactiveRuntimeState;
  xpTotal: number;
  xpByDate: Record<string, number>;
  xpEventKeys: string[]; // Idempotency ledger preventing duplicate XP farming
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
