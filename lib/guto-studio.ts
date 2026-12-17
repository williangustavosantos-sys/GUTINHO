import { promises as fs } from 'node:fs';
import path from 'node:path';
import {
  appendCoachAdaptationAlert,
  appendDecisionAudit,
  appendPrescriptionHistory,
  authorizePrescriptionChange,
  calculateEvolutionStage,
  calculateStreakDays,
  evaluatePhysicalReadinessStatus,
  generateDeterministicId,
  getActiveMemories,
  isProfessionalProtectedDietPlan,
  isProfessionalProtectedWeeklyPlan,
  updateCalibrationProfileAndReevaluate,
  type PrescriptionChangeActor,
} from './guto-engine';
import {
  findLocalUserByEmail,
  registerLocalUser,
  updateLocalUserOrgIdByLinkedUserId,
  validateRealPassword,
  type AuthSessionPayload,
} from './guto-auth';
import { redactSensitivePii } from './guto-cognitive-engines';
import {
  UNIFIED_FOOD_CATALOG,
  calculateNutritionTargetV2,
  generateFullDayPlanWithHighs,
  validateDietPlanAgainstRestrictions,
} from './guto-highs-nutrition';
import {
  collectAllConfirmedFoodExclusions,
  hasMaterialPendingFoodSafetyBlock,
} from './guto-memory';
import { runWithServerRevisionReevaluation } from './guto-commands';
import { validateCustomExerciseSubmission } from './guto-custom-exercise-validation';
import {
  getCatalogById,
  registerCustomCatalogExercises,
  validateExercisesMediaPrescribability,
  type CatalogExercise,
} from './guto-exercise-catalog';
import { interpretFoodDeclarationsSemantically } from './guto-food-safety';
import {
  buildPersonalizedWeeklyPlan,
  KB_TO_CATALOG_ID,
  buildWorkoutSessionForDate,
  getDayOfWeekIndex,
} from './guto-plans';
import { createCleanOnboardingState, getLocalIsoDate } from './guto-seed';
import { serverFileGutoRepository } from './guto-storage';
import { scanSessionBiomechanicalRisks } from './guto-training-kb';
import {
  isCloudSqlConfigured,
  loadStudioDirectoryFromPostgres,
  saveStudioDirectoryToPostgres,
} from '../src/db/guto-pg-repository.ts';
import type {
  AppLanguage,
  CoachAdaptationAlert,
  CustomExerciseSubmission,
  GutoState,
  LoadAdjustmentScope,
  MembershipTransitionRecord,
  OfficialDietPlan,
  PrescribedMealSlot,
  PrescriptionCollaborationDraft,
  PrescriptionHistoryEntry,
  StudioCoach,
  StudioDirectoryState,
  StudioOrganization,
  StudioProfessionalRole,
  StudioStudentRecord,
  WeeklyPlanDay,
  WeeklyTrainingPlan,
  WorkoutHistoryEntry,
  WorkoutSession,
} from './guto-types';

function dataDir(): string {
  return process.env.GUTO_DATA_DIR?.trim() || path.join(process.cwd(), '.guto-data');
}
function studioFile(): string {
  return path.join(dataDir(), 'studio-store.json');
}

let studioWriteChain: Promise<void> = Promise.resolve();

function withStudioLock<T>(fn: () => Promise<T>): Promise<T> {
  const run = studioWriteChain.then(fn, fn);
  studioWriteChain = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

function createDefaultStudioDirectory(): StudioDirectoryState {
  const now = new Date().toISOString();
  return {
    version: 1,
    organizations: [
      {
        id: 'org-guto-individual',
        name: 'GUTO Individual',
        city: 'Global',
        country: 'Brasil',
        kind: 'individual_internal',
        active: true,
        createdAt: now,
      },
      {
        id: 'org-movimento-milano',
        name: 'Estúdio Movimento Milano',
        city: 'Milano',
        country: 'Italia',
        kind: 'studio',
        active: true,
        createdAt: now,
      },
    ],
    coaches: [
      {
        id: 'coach-guto-individual',
        orgId: 'org-guto-individual',
        name: 'Acompanhamento Individual GUTO',
        email: 'individual@guto.app',
        specialty: 'Autonomia acompanhada',
        professionalRole: 'coach',
        canPrescribeDiet: false,
        active: true,
        createdAt: now,
      },
      {
        id: 'coach-marco-rossi',
        orgId: 'org-movimento-milano',
        name: 'Coach Marco Rossi',
        email: 'marco@movimentomilano.it',
        specialty: 'Força, hipertrofia e biomecânica',
        professionalRole: 'coach',
        canPrescribeDiet: false,
        active: true,
        createdAt: now,
      },
    ],
    students: [],
    customExercises: [],
  };
}

async function readStudioDirectory(): Promise<StudioDirectoryState> {
  // Exclusive production authority when Cloud SQL PostgreSQL is configured
  if (isCloudSqlConfigured()) {
    const fromPg = await loadStudioDirectoryFromPostgres();
    if (fromPg && Array.isArray(fromPg.organizations) && Array.isArray(fromPg.coaches)) {
      return fromPg;
    }
    const seeded = createDefaultStudioDirectory();
    await saveStudioDirectoryToPostgres(seeded);
    return seeded;
  }

  // Local isolated fallback (unit tests / offline dev without SQL_*)
  try {
    const raw = await fs.readFile(studioFile(), 'utf8');
    const parsed = JSON.parse(raw) as {
      organizations?: Array<Record<string, unknown>>;
      coaches?: Array<Record<string, unknown>>;
      students?: Array<Record<string, unknown>>;
    };
    if (
      parsed &&
      Array.isArray(parsed.organizations) &&
      Array.isArray(parsed.coaches) &&
      Array.isArray(parsed.students)
    ) {
      const organizations: StudioOrganization[] = parsed.organizations.map((o) => ({
        id: String(o.id ?? ''),
        name: String(o.name ?? ''),
        city: String(o.city ?? 'Milano'),
        country: String(o.country ?? 'Italia'),
        kind:
          o.kind === 'individual_internal' || o.isInternalIndividual === true
            ? 'individual_internal'
            : 'studio',
        active: o.active !== false,
        createdAt: String(o.createdAt ?? new Date().toISOString()),
      }));
      const coaches: StudioCoach[] = parsed.coaches.map((c) => {
        const roleRaw = c.professionalRole;
        const professionalRole: StudioProfessionalRole =
          roleRaw === 'nutritionist' || roleRaw === 'coach_nutritionist' ? roleRaw : 'coach';
        const canPrescribeDiet =
          typeof c.canPrescribeDiet === 'boolean'
            ? c.canPrescribeDiet
            : professionalRole === 'nutritionist' || professionalRole === 'coach_nutritionist';
        return {
          id: String(c.id ?? ''),
          orgId: String(c.orgId ?? c.organizationId ?? ''),
          name: String(c.name ?? ''),
          email: String(c.email ?? ''),
          specialty: String(c.specialty ?? 'Treinamento personalizado'),
          professionalRole,
          canPrescribeDiet,
          active: c.active !== false,
          createdAt: String(c.createdAt ?? new Date().toISOString()),
        };
      });
      const students: StudioStudentRecord[] = parsed.students.map((s) => ({
        userId: String(s.userId ?? ''),
        orgId: String(s.orgId ?? s.organizationId ?? ''),
        coachId: s.coachId ? String(s.coachId) : null,
        name: String(s.name ?? ''),
        email: String(s.email ?? ''),
        inviteCode: String(s.inviteCode ?? ''),
        language:
          s.language === 'it-IT' || s.language === 'en-US' || s.language === 'pt-BR'
            ? s.language
            : 'pt-BR',
        activated:
          typeof s.activated === 'boolean' ? s.activated : s.inviteStatus === 'active',
        createdAt: String(s.createdAt ?? new Date().toISOString()),
        activatedAt: typeof s.activatedAt === 'string' ? s.activatedAt : undefined,
        detachedFromOrgId: typeof s.detachedFromOrgId === 'string' ? s.detachedFromOrgId : undefined,
        detachedAt: typeof s.detachedAt === 'string' ? s.detachedAt : undefined,
      }));
      const rawCustom = (parsed as { customExercises?: unknown }).customExercises;
      return {
        version: 1,
        organizations,
        coaches,
        students,
        customExercises: Array.isArray(rawCustom) ? (rawCustom as CustomExerciseSubmission[]) : [],
      };
    }
    return createDefaultStudioDirectory();
  } catch (err: unknown) {
    const code = (err as NodeJS.ErrnoException)?.code;
    if (code === 'ENOENT') {
      const seeded = createDefaultStudioDirectory();
      await writeStudioDirectory(seeded);
      return seeded;
    }
    throw err;
  }
}

async function writeStudioDirectory(dir: StudioDirectoryState): Promise<void> {
  // Exclusive production write path when Cloud SQL PostgreSQL is configured
  if (isCloudSqlConfigured()) {
    await saveStudioDirectoryToPostgres(dir);
    return;
  }
  await fs.mkdir(dataDir(), { recursive: true });
  const tempPath = `${studioFile()}.${Date.now()}.${Math.random().toString(36).slice(2, 6)}.tmp`;
  await fs.writeFile(tempPath, JSON.stringify(dir, null, 2), 'utf8');
  await fs.rename(tempPath, studioFile());
}

function makeInviteCode(orgName: string, existingCodes: Set<string>): string {
  const prefix =
    orgName
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-zA-Z]/g, '')
      .toUpperCase()
      .slice(0, 3) || 'GUT';
  for (let i = 0; i < 30; i += 1) {
    const suffix = Math.floor(1000 + Math.random() * 8999);
    const candidate = `${prefix}-${suffix}`;
    if (!existingCodes.has(candidate)) return candidate;
  }
  return `${prefix}-${Date.now().toString().slice(-4)}`;
}

function makeCleanStudentUserId(prefix: string, seed: string): string {
  const slug = seed
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 20);
  const tail = Math.random().toString(36).slice(2, 7);
  return `${prefix}-${slug || 'dupla'}-${tail}`;
}

export async function getStudioDirectory(): Promise<StudioDirectoryState> {
  return readStudioDirectory();
}

export async function createStudioOrganization(params: {
  name: string;
  city: string;
  country: string;
}): Promise<StudioOrganization> {
  const name = params.name.trim();
  const city = params.city.trim() || 'Milano';
  const country = params.country.trim() || 'Italia';
  if (!name) throw new Error('Nome da empresa/estúdio é obrigatório.');

  return withStudioLock(async () => {
    const dir = await readStudioDirectory();
    const org: StudioOrganization = {
      id: generateDeterministicId('org'),
      name,
      city,
      country,
      kind: 'studio',
      active: true,
      createdAt: new Date().toISOString(),
    };
    dir.organizations.push(org);
    await writeStudioDirectory(dir);
    return org;
  });
}

export async function createStudioCoach(params: {
  organizationId: string;
  name: string;
  email: string;
  specialty?: string;
  professionalRole?: StudioProfessionalRole;
  canPrescribeDiet?: boolean;
}): Promise<StudioCoach> {
  const name = params.name.trim();
  const email = params.email.trim().toLowerCase();
  if (!name || !email) throw new Error('Nome e e-mail do Coach são obrigatórios.');

  const professionalRole: StudioProfessionalRole =
    params.professionalRole === 'nutritionist' || params.professionalRole === 'coach_nutritionist'
      ? params.professionalRole
      : 'coach';
  const canPrescribeDiet =
    typeof params.canPrescribeDiet === 'boolean'
      ? params.canPrescribeDiet
      : professionalRole === 'nutritionist' || professionalRole === 'coach_nutritionist';

  return withStudioLock(async () => {
    const dir = await readStudioDirectory();
    const org = dir.organizations.find((o) => o.id === params.organizationId);
    if (!org) throw new Error('Empresa/estúdio não encontrado.');

    const coach: StudioCoach = {
      id: generateDeterministicId('coach'),
      orgId: org.id,
      name,
      email,
      specialty: params.specialty?.trim() || 'Treinamento personalizado',
      professionalRole,
      canPrescribeDiet,
      active: true,
      createdAt: new Date().toISOString(),
    };
    dir.coaches.push(coach);
    await writeStudioDirectory(dir);
    return coach;
  });
}

export function resolveCoachRecordForSession(
  dir: StudioDirectoryState,
  session: AuthSessionPayload | null,
): StudioCoach | null {
  if (!session || session.role !== 'coach' || !session.orgId) return null;
  const sessionEmail = session.email.trim().toLowerCase();
  return (
    dir.coaches.find(
      (c) =>
        c.orgId === session.orgId &&
        (c.id === session.linkedUserId || c.email.trim().toLowerCase() === sessionEmail),
    ) ?? null
  );
}

export async function createStudioStudent(params: {
  organizationId: string;
  coachId: string;
  name: string;
  email: string;
  language?: AppLanguage;
  activeDate?: string;
}): Promise<{ student: StudioStudentRecord; initialState: GutoState }> {
  const name = params.name.trim();
  const email = params.email.trim().toLowerCase();
  if (!name || !email || !email.includes('@')) {
    throw new Error('Nome e e-mail válido do aluno são obrigatórios.');
  }

  return withStudioLock(async () => {
    const dir = await readStudioDirectory();
    const org = dir.organizations.find((o) => o.id === params.organizationId);
    if (!org) throw new Error('Empresa/estúdio não encontrado.');
    const coach = dir.coaches.find((c) => c.id === params.coachId && c.orgId === org.id);
    if (!coach) throw new Error('Coach não encontrado nesta empresa.');

    const existingStudent = dir.students.find(
      (s) => (s.email || '').trim().toLowerCase() === email,
    );
    if (existingStudent) {
      throw new Error('Já existe um aluno ou convite cadastrado com este e-mail.');
    }
    const existingAuth = await findLocalUserByEmail(email);
    if (existingAuth) {
      throw new Error('Este e-mail já possui uma conta cadastrada no GUTO.');
    }

    const existingCodes = new Set(dir.students.map((s) => s.inviteCode.toUpperCase()));
    const inviteCode = makeInviteCode(org.name, existingCodes);
    const userId = makeCleanStudentUserId('stu', name);
    const language: AppLanguage = params.language ?? (org.country.toLowerCase().includes('ital') ? 'it-IT' : 'pt-BR');
    const activeDate = params.activeDate ?? getLocalIsoDate();

    const student: StudioStudentRecord = {
      userId,
      orgId: org.id,
      coachId: coach.id,
      name,
      email,
      language,
      inviteCode,
      activated: false,
      createdAt: new Date().toISOString(),
    };

    const cleanState = createCleanOnboardingState({
      dateIso: activeDate,
      userId,
      language,
      partnerName: name,
      inviteEmail: email,
      inviteCode,
      tenantId: org.id,
      tenantName: org.name,
      coach: { id: coach.id, name: coach.name },
      city: org.city === 'Global' ? 'São Paulo' : org.city,
      country: org.country,
    });

    await serverFileGutoRepository.save(userId, cleanState);

    dir.students.unshift(student);
    await writeStudioDirectory(dir);
    return { student, initialState: cleanState };
  });
}

export async function redeemInviteCode(params: {
  inviteCode: string;
  email: string;
  password: string;
  language?: AppLanguage;
  activeDate?: string;
}): Promise<
  | {
      ok: true;
      state: GutoState;
      sessionToken: string;
      organizationName: string;
      coachName?: string;
      isStudio: boolean;
    }
  | { ok: false; status: number; error: string }
> {
  const code = (typeof params.inviteCode === 'string' ? params.inviteCode : '').trim().toUpperCase();
  const email = params.email.trim().toLowerCase();
  const password = typeof params.password === 'string' ? params.password : '';
  const language: AppLanguage = params.language ?? 'pt-BR';
  const activeDate = params.activeDate ?? getLocalIsoDate();

  if (!code || !email || !email.includes('@')) {
    return { ok: false, status: 400, error: 'Informe um e-mail válido e o código de convite.' };
  }

  const passCheck = validateRealPassword(password);
  if (!passCheck.ok) {
    return { ok: false, status: 400, error: passCheck.error };
  }

  return withStudioLock(async () => {
    const dir = await readStudioDirectory();

    const SHARED_INDIVIDUAL_CODES = new Set([
      'GUTO-BETA',
      'GUTO-PILOTO',
      'GUTO-INDIVIDUAL',
    ]);

    // Hard rule: NEVER allow recovering an already-registered account via invite code!
    // Returning users MUST authenticate via POST /api/auth { action: 'login', email, password }.
    const existingAuth = await findLocalUserByEmail(email);
    if (existingAuth) {
      return {
        ok: false,
        status: 409,
        error:
          'Já existe uma conta ativa para este e-mail. Use "Já tenho conta" e entre com seu e-mail e senha.',
      };
    }

    // 1. Real Studio invite code lookup (strictly single-use first activation)
    const student = SHARED_INDIVIDUAL_CODES.has(code)
      ? undefined
      : dir.students.find(
          (s) => s.orgId !== 'org-guto-individual' && s.inviteCode.toUpperCase() === code,
        );
    if (student) {
      const assignedEmail = (student.email || '').trim().toLowerCase();
      if (assignedEmail && assignedEmail !== email) {
        return {
          ok: false,
          status: 403,
          error: 'Este código de convite pertence a outro e-mail cadastrado no Estúdio.',
        };
      }
      if (student.activated) {
        return {
          ok: false,
          status: 409,
          error:
            'Este código de convite já foi ativado. Use "Já tenho conta" com seu e-mail e senha para entrar.',
        };
      }

      const org = dir.organizations.find((o) => o.id === student.orgId);
      const coach = dir.coaches.find((c) => c.id === student.coachId);

      // Register real scrypt password credential bound to this exact student.userId
      let registered: Awaited<ReturnType<typeof registerLocalUser>>;
      try {
        registered = await registerLocalUser({
          email,
          password,
          name: student.name || email.split('@')[0] || 'Parceiro',
          role: 'aluno',
          orgId: student.orgId,
          linkedUserId: student.userId,
        });
      } catch (err) {
        return {
          ok: false,
          status: 409,
          error: err instanceof Error ? err.message : 'Conta já ativada para este e-mail.',
        };
      }

      student.activated = true;
      student.activatedAt = new Date().toISOString();
      if (!assignedEmail) {
        student.email = email;
      }
      await writeStudioDirectory(dir);

      const loaded = await serverFileGutoRepository.load(student.userId);
      const baseState =
        loaded ??
        createCleanOnboardingState({
          dateIso: activeDate,
          userId: student.userId,
          language,
          partnerName: student.name,
          inviteEmail: email,
          inviteCode: code,
          tenantId: org?.id ?? student.orgId,
          tenantName: org?.name ?? 'Estúdio GUTO',
          coach: coach ? { id: coach.id, name: coach.name } : null,
          city: org?.city ?? 'Milano',
          country: org?.country ?? 'Italia',
        });

      const updated: GutoState = {
        ...baseState,
        settings: {
          ...baseState.settings,
          language,
        },
        activation: {
          ...baseState.activation,
          inviteEmail: email,
          inviteCode: code,
          currentStep: baseState.activation.completed ? 6 : 3,
        },
      };

      const persisted = await serverFileGutoRepository.save(student.userId, updated);
      return {
        ok: true,
        state: persisted,
        sessionToken: registered.token,
        organizationName: org?.name ?? 'Estúdio GUTO',
        coachName: coach?.name,
        isStudio: true,
      };
    }

    // 2. Individual pilot invite code ("GUTO-BETA") -> creates isolated NEW Duo under internal "GUTO Individual" + Coach
    // NEVER recovers an existing Duo without password authentication!
    if (SHARED_INDIVIDUAL_CODES.has(code)) {
      const existingAnyStudent = dir.students.find(
        (s) => (s.email || '').trim().toLowerCase() === email,
      );
      if (existingAnyStudent) {
        return {
          ok: false,
          status: 409,
          error:
            'Já existe uma Dupla cadastrada para este e-mail. Use "Já tenho conta" com seu e-mail e senha (ou seu convite do Estúdio).',
        };
      }

      const userId = makeCleanStudentUserId('ind', email.split('@')[0] || 'dupla');
      let registered: Awaited<ReturnType<typeof registerLocalUser>>;
      try {
        registered = await registerLocalUser({
          email,
          password,
          name: email.split('@')[0] || 'Parceiro',
          role: 'individual',
          orgId: 'org-guto-individual',
          linkedUserId: userId,
        });
      } catch (err) {
        return {
          ok: false,
          status: 409,
          error: err instanceof Error ? err.message : 'Conta já cadastrada para este e-mail.',
        };
      }

      const internalCoach = dir.coaches.find((c) => c.id === 'coach-guto-individual');
      const cleanState = createCleanOnboardingState({
        dateIso: activeDate,
        userId,
        language,
        partnerName: '',
        inviteEmail: email,
        inviteCode: code,
        tenantId: 'org-guto-individual',
        tenantName: 'GUTO Individual',
        coach: {
          id: internalCoach?.id ?? 'coach-guto-individual',
          name: internalCoach?.name ?? 'Acompanhamento Individual GUTO',
        },
      });
      cleanState.activation.currentStep = 3;

      const persisted = await serverFileGutoRepository.save(userId, cleanState);
      const nowIso = new Date().toISOString();

      dir.students.unshift({
        userId,
        orgId: 'org-guto-individual',
        coachId: internalCoach?.id ?? 'coach-guto-individual',
        name: email.split('@')[0] || 'Parceiro',
        email,
        language,
        inviteCode: code,
        activated: true,
        createdAt: nowIso,
        activatedAt: nowIso,
      });
      await writeStudioDirectory(dir);

      return {
        ok: true,
        state: persisted,
        sessionToken: registered.token,
        organizationName: 'GUTO Individual',
        coachName: internalCoach?.name ?? 'Acompanhamento Individual GUTO',
        isStudio: false,
      };
    }

    return {
      ok: false,
      status: 404,
      error: `Código de convite "${code}" não encontrado. Solicite o convite ao seu Coach ou use GUTO-BETA.`,
    };
  });
}

/**
 * HARD PRIVACY WALL:
 * Visão operacional do Coach sobre um aluno.
 * NUNCA inclui `messages` (chat privado da Dupla), NUNCA inclui memórias pessoais/emocionais
 * e NUNCA inclui compromissos privados do aluno.
 */
export interface CoachStudentSafeView {
  privacyGuarantee: 'private_duo_chat_excluded';
  student: StudioStudentRecord;
  organizationName: string;
  coachName: string;
  coachRole: StudioProfessionalRole;
  canPrescribeDiet: boolean;
  profile: {
    userName: string;
    language: AppLanguage;
    objective: GutoState['settings']['objective'];
    gymEnvironment: string;
    calibration: GutoState['activation']['calibration'];
    activePhysicalLimitations: string[];
    confirmedFoodRestrictions?: string[];
    hasPendingFoodSafetyClarification?: boolean;
  };
  progress: {
    activeDate: string;
    activationCompleted: boolean;
    xpTotal: number;
    stageLabel: string;
    streakDays: number;
    validatedWorkoutsCount: number;
    xpProtectionActive: boolean;
    xpProtectionReason?: string;
  };
  weeklyPlan: WeeklyTrainingPlan;
  dietPlan: OfficialDietPlan;
  nutritionTargets: { dailyCalories: number; proteinGrams: number; carbsGrams: number; fatGrams: number; waterMl: number };
  collaborationDrafts: PrescriptionCollaborationDraft[];
  physicalReadiness: {
    ready: boolean;
    status: 'confirmed' | 'pending_confirmation' | 'paused_for_safety';
    unsafeExerciseNames: string[];
  };
  todayWorkout: WorkoutSession;
  workoutHistory: WorkoutHistoryEntry[];
  monthAgenda: {
    month: string;
    days: Array<{
      date: string;
      workoutTitle?: string;
      workoutStatus?: string;
      isPlanTrainingDay: boolean;
      commitments: Array<{ title: string; startTime: string; category: string }>;
    }>;
  };
  coachAlerts: CoachAdaptationAlert[];
  membershipHistory: MembershipTransitionRecord[];
  prescriptionHistory: PrescriptionHistoryEntry[];
  safetyWarnings?: string[];
}

export async function getCoachStudentView(
  userId: string,
  options?: { includeNutritionSafety?: boolean },
): Promise<CoachStudentSafeView | null> {
  const dir = await readStudioDirectory();
  const student = dir.students.find((s) => s.userId === userId);
  const state = await serverFileGutoRepository.load(userId);
  if (!student || !state) return null;

  const org = dir.organizations.find((o) => o.id === student.orgId);
  const coach = dir.coaches.find((c) => c.id === student.coachId);
  const stage = calculateEvolutionStage(state.xpTotal);
  const streak = calculateStreakDays(state.xpByDate, state.activeDate);

  const physicalFactSummaries = (state.operationalFacts ?? [])
    .filter((f) => f.factType === 'PHYSICAL_CONSTRAINT' && !f.supersededAt)
    .map((f) => f.summary);
  const physicalMemorySummaries = getActiveMemories(state, {
    category: 'limitacao',
    includeNeedsFollowUp: true,
  }).map((m) => m.content);
  const physicalLimitations = Array.from(
    new Set([...physicalFactSummaries, ...physicalMemorySummaries].map((s) => redactSensitivePii(s))),
  );
  const safeCoachAlerts: CoachAdaptationAlert[] = state.coachAlerts.map((alert) => ({
    ...alert,
    summary: redactSensitivePii(alert.summary),
    appliedChanges: alert.appliedChanges.map((change) => redactSensitivePii(change)),
  }));

  const linkedCoachName =
    state.access.linkedProfessionals.find((p) => p.role === 'treinador')?.name ?? 'Coach';
  const coachRole: StudioProfessionalRole = coach?.professionalRole ?? 'coach';
  const canPrescribeDiet = Boolean(
    coach?.canPrescribeDiet || coachRole === 'nutritionist' || coachRole === 'coach_nutritionist',
  );

  // Hard privacy boundary for Studio: expose ONLY confirmed food restrictions.
  // Undefined/pending clarifications remain strictly private inside the Duo until clarified!
  const confirmedOnlyTargets = Array.from(
    new Set(
      (state.foodRestrictions ?? [])
        .filter((r) => r.status === 'confirmed')
        .map((r) => r.normalizedTarget.trim())
        .filter(Boolean),
    ),
  );
  const pendingFoodBlock = hasMaterialPendingFoodSafetyBlock(state);
  const canSeeNutritionSafety = Boolean(options?.includeNutritionSafety || canPrescribeDiet);
  const sanitizedCalibration = {
    ...state.activation.calibration,
    // Hard privacy wall: NEVER expose raw chat text or unconfirmed pending items to Studio
    dietaryRestrictions: canSeeNutritionSafety ? confirmedOnlyTargets.join(', ') : '',
    limitations: redactSensitivePii(state.activation.calibration.limitations || ''),
  };

  return {
    privacyGuarantee: 'private_duo_chat_excluded',
    student,
    organizationName: org?.name ?? state.access.tenantName ?? 'Estúdio GUTO',
    coachName: coach?.name ?? linkedCoachName,
    coachRole,
    canPrescribeDiet,
    profile: {
      userName: state.settings.userName || student.name,
      language: state.settings.language,
      objective: state.settings.objective,
      gymEnvironment: state.settings.gymEnvironment,
      calibration: sanitizedCalibration,
      activePhysicalLimitations: physicalLimitations,
      ...(canSeeNutritionSafety
        ? {
            confirmedFoodRestrictions: confirmedOnlyTargets,
            hasPendingFoodSafetyClarification: pendingFoodBlock.blocked,
          }
        : {}),
    },
    progress: {
      activeDate: state.activeDate,
      activationCompleted: state.activation.completed,
      xpTotal: state.xpTotal,
      stageLabel: stage.label,
      streakDays: streak,
      validatedWorkoutsCount: state.validatedWorkoutDates.length,
      xpProtectionActive: state.xpProtection.active,
      xpProtectionReason: state.xpProtection.reason
        ? redactSensitivePii(state.xpProtection.reason)
        : undefined,
    },
    weeklyPlan: state.weeklyPlan,
    dietPlan: state.dietPlan,
    nutritionTargets: {
      dailyCalories: state.settings.dailyCalories,
      proteinGrams: state.settings.proteinGrams,
      carbsGrams: state.settings.carbsGrams,
      fatGrams: state.settings.fatGrams,
      waterMl: state.settings.waterMl,
    },
    collaborationDrafts: state.collaborationDrafts ?? [],
    physicalReadiness: (() => {
      const readiness = evaluatePhysicalReadinessStatus(state);
      return {
        ready: readiness.ready,
        status: readiness.status,
        unsafeExerciseNames: readiness.unsafeExercises.map((u) => u.name),
      };
    })(),
    todayWorkout: state.workout,
    workoutHistory: state.workoutHistory,
    monthAgenda: (() => {
      const [y, m] = state.activeDate.split('-').map(Number);
      const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
      const historyByDate = new Map(state.workoutHistory.map((h) => [h.date, h]));
      const days = Array.from({ length: daysInMonth }, (_, i) => {
        const date = `${state.activeDate.slice(0, 8)}${String(i + 1).padStart(2, '0')}`;
        const dow = new Date(`${date}T12:00:00`).getDay() as 0 | 1 | 2 | 3 | 4 | 5 | 6;
        const planDay = state.weeklyPlan.days.find((d) => d.dayOfWeek === dow);
        const hist = historyByDate.get(date);
        return {
          date,
          workoutTitle: hist?.title ?? planDay?.title,
          workoutStatus: hist?.status,
          isPlanTrainingDay: Boolean(planDay && !planDay.isRestDay),
          commitments: state.commitments
            .filter((c) => c.date <= date && date <= (c.endDate ?? c.date))
            .map((c) => ({ title: c.title, startTime: c.startTime, category: String(c.category) })),
        };
      });
      return { month: state.activeDate.slice(0, 7), days };
    })(),
    coachAlerts: safeCoachAlerts,
    membershipHistory: state.membershipHistory ?? [],
    prescriptionHistory: state.prescriptionHistory ?? [],
  };
}

/**
 * MODALIDADE 1 DE TREINO — Treino Profissional (Coach prescreve e trava autoria).
 * Também verifica riscos biomecânicos frente às limitações físicas ativas.
 */
/**
 * Converte submissões customizadas APROVADAS no fluxo vivo (revisão Admin
 * identificada e datada) em itens de catálogo prescritíveis (Gate 15A/B3).
 */
export function approvedCustomExercisesAsCatalog(
  dir: StudioDirectoryState,
): CatalogExercise[] {
  return (dir.customExercises ?? [])
    .filter((c) => c.status === 'approved' && Boolean(c.reviewedBy) && Boolean(c.reviewedAt))
    .map((c) => ({
      id: `custom_${c.id}`,
      canonicalNamePt: c.canonicalNamePt,
      namesByLanguage: c.namesByLanguage,
      aliasesByLanguage: { 'pt-BR': [], 'it-IT': [], 'en-US': [] },
      muscleGroup: c.muscleGroup,
      videoUrl: c.videoUrl,
      sourceFileName: c.sourceFileName,
      videoProvider: 'local' as const,
      movementPattern: c.movementPattern,
      equipment: c.equipment,
      tags: ['custom', c.orgId],
    }));
}

/** Registra no catálogo agregado os customs aprovados do diretório do Estúdio. */
export async function syncApprovedCustomExercisesIntoCatalog(): Promise<number> {
  const dir = await readStudioDirectory();
  const entries = approvedCustomExercisesAsCatalog(dir);
  registerCustomCatalogExercises(entries);
  return entries.length;
}

export async function updateStudentOfficialWeeklyPlanByCoach(params: {
  userId: string;
  coachName: string;
  planName: string;
  days: WeeklyPlanDay[];
  note?: string;
  modality?: 'professional' | 'collaboration';
  allowSessionAdaptation?: boolean;
  actor?: PrescriptionChangeActor;
}): Promise<CoachStudentSafeView | null> {
  const existingCheck = await serverFileGutoRepository.load(params.userId);
  if (!existingCheck) return null;

  const actor: PrescriptionChangeActor = params.actor ?? {
    role: 'coach',
    actorName: params.coachName,
    canPrescribeWorkout: true,
  };
  const auth = authorizePrescriptionChange({
    state: existingCheck,
    domain: 'workout',
    changeKind: 'professional_publish',
    actor,
  });
  if (!auth.allowed) {
    throw new Error(auth.reason);
  }

  // Customs aprovados pelo Admin entram no catálogo antes de validar a ficha.
  await syncApprovedCustomExercisesIntoCatalog();

  // Gate 15A/B2: mídia física válida é PRÉ-CONDIÇÃO de publicação — sem vídeo
  // MP4 oficial, a ficha NÃO é publicada (não é aviso; é bloqueio).
  const prescribedForMedia = params.days
    .filter((d) => !d.isRestDay)
    .flatMap((d) =>
      d.exercises.map((e) => {
        // catalogId e kbId convivem: fixtures e clientes antigos gravam o id da
        // KB em qualquer um dos dois campos — resolve pelo mapa KB->catalogo.
        const rawId = e.catalogId ?? e.kbId;
        return { kbId: rawId ? KB_TO_CATALOG_ID[rawId] ?? rawId : undefined, name: e.name };
      }),
    );
  const mediaGate = validateExercisesMediaPrescribability(prescribedForMedia);
  if (!mediaGate.valid) {
    throw new Error(
      `Publicação bloqueada: ${mediaGate.missingMediaExercises.length} exercício(s) sem mídia física válida no catálogo oficial (${mediaGate.missingMediaExercises
        .map((e) => e.name)
        .join(', ')}).`,
    );
  }

  const outcome = await runWithServerRevisionReevaluation<{ safetyWarnings: string[] }>({
    userId: params.userId,
    execute: async (state) => {
      const nowIso = new Date().toISOString();
      const existingCoach = state.access.linkedProfessionals.find((p) => p.role === 'treinador');
      const modality = params.modality ?? 'professional';
      const nextWeeklyPlan: WeeklyTrainingPlan = {
        updatedAt: nowIso,
        planVersion: (state.weeklyPlan.planVersion ?? 1) + 1,
        prescribedBy: 'coach',
        modality,
        coachId: actor.actorId ?? existingCoach?.id ?? 'coach-studio',
        coachName: params.coachName,
        sourceLabel: params.planName.trim() || state.weeklyPlan.sourceLabel,
        lockedByProfessional: true,
        allowSessionAdaptation:
          params.allowSessionAdaptation ?? state.weeklyPlan.allowSessionAdaptation ?? true,
        needsProfessionalReview: false,
        reviewReason: undefined,
        safetyBlocked: false,
        safetyConflictReason: undefined,
        days: params.days.map((day) => ({
          ...day,
          exercises: day.exercises.map((e) => {
            const rawId = e.catalogId ?? e.kbId;
            const mapped = rawId ? KB_TO_CATALOG_ID[rawId] : undefined;
            const resolvedId =
              mapped && getCatalogById(mapped)
                ? mapped
                : rawId && getCatalogById(rawId)
                  ? rawId
                  : undefined;
            return resolvedId && e.catalogId !== resolvedId ? { ...e, catalogId: resolvedId } : e;
          }),
        })),
      };

      // Diagnóstico determinístico de segurança frente às limitações físicas declaradas
      const activeLimitations = [
        ...(state.operationalFacts ?? [])
          .filter((f) => f.factType === 'PHYSICAL_CONSTRAINT' && !f.supersededAt)
          .map((f) => f.summary),
        ...(state.activation.calibration.limitations ? [state.activation.calibration.limitations] : []),
      ];
      const safetyWarnings: string[] = [];
      if (activeLimitations.length > 0) {
        for (const day of params.days) {
          if (day.isRestDay) continue;
          const risks = scanSessionBiomechanicalRisks(day.exercises, activeLimitations);
          for (const r of risks) {
            safetyWarnings.push(`${day.title} · ${r.exerciseName}: ${r.reason}`);
          }
        }
      }

      const refreshedTodayWorkout =
        state.workout.status === 'concluido'
          ? state.workout
          : buildWorkoutSessionForDate(nextWeeklyPlan, state.activeDate, state.settings.objective);

      const hasCoachEntry = state.access.linkedProfessionals.some(
        (p) => p.role === 'treinador' && p.name === params.coachName,
      );
      const nextProfessionals = hasCoachEntry
        ? state.access.linkedProfessionals
        : [
            ...state.access.linkedProfessionals,
            {
              id: existingCoach?.id ?? generateDeterministicId('coach'),
              role: 'treinador' as const,
              name: params.coachName,
              canAccessDuplaConversation: false as const,
            },
          ];

      let nextState: GutoState = {
        ...state,
        weeklyPlan: nextWeeklyPlan,
        workout: refreshedTodayWorkout,
        access: {
          ...state.access,
          linkedProfessionals: nextProfessionals,
        },
      };

      nextState = appendPrescriptionHistory(nextState, {
        domain: 'workout',
        changeKind: 'professional_publish',
        actorId: actor.actorId,
        actorName: actor.actorName ?? params.coachName,
        actorRole: actor.role,
        reason: params.note?.trim() || `Publicação oficial de treino (${modality}).`,
        previousModality: state.weeklyPlan.modality,
        previousPrescribedBy: state.weeklyPlan.prescribedBy,
        previousAuthorName: state.weeklyPlan.coachName,
        previousSourceLabel: state.weeklyPlan.sourceLabel,
        nextModality: nextWeeklyPlan.modality,
        nextPrescribedBy: nextWeeklyPlan.prescribedBy,
        nextAuthorName: nextWeeklyPlan.coachName,
        nextSourceLabel: nextWeeklyPlan.sourceLabel,
      });

      nextState = appendCoachAdaptationAlert(nextState, {
        date: state.activeDate,
        kind: 'workout_adapted',
        originalTitle: refreshedTodayWorkout.title,
        summary:
          params.note?.trim() ||
          `${params.coachName} atualizou o plano semanal (${modality === 'collaboration' ? 'Colaboração GUTO + Coach' : 'Profissional'}): "${nextWeeklyPlan.sourceLabel}".`,
        appliedChanges: [`Plano semanal (${modality}): ${nextWeeklyPlan.sourceLabel}`],
        preservesOriginalPrescription: true,
        acknowledgedByCoach: true,
      });

      return { nextState, shouldPersist: true, result: { safetyWarnings } };
    },
  });

  const view = await getCoachStudentView(params.userId);
  if (!view) return null;
  return { ...view, safetyWarnings: outcome.result.safetyWarnings };
}

/**
 * MODALIDADE 2 DE TREINO — Treino GUTO (GUTO gera e atualiza diretamente).
 * P0 Autoridade Profissional: BLOQUEIA sobrescrita silenciosa de treino protegido por Coach
 * salvo quando houver transição formal de modalidade explicitamente autorizada com histórico.
 */
export async function generateGutoWeeklyPlanForStudent(params: {
  userId: string;
  actor?: PrescriptionChangeActor;
  explicitTransitionAuthorized?: boolean;
  transitionReason?: string;
}): Promise<
  | { ok: true; view: CoachStudentSafeView }
  | { ok: false; status: number; error: string }
> {
  const existing = await serverFileGutoRepository.load(params.userId);
  if (!existing) return { ok: false, status: 404, error: 'Aluno não encontrado.' };

  const outcome = await runWithServerRevisionReevaluation<
    { ok: true } | { ok: false; status: number; error: string }
  >({
    userId: params.userId,
    execute: async (state) => {
      const isProtected = isProfessionalProtectedWeeklyPlan(state.weeklyPlan);
      const changeKind =
        isProtected && params.explicitTransitionAuthorized
          ? 'authorized_modality_transition'
          : 'guto_generation';
      const auth = authorizePrescriptionChange({
        state,
        domain: 'workout',
        changeKind,
        actor: params.actor ?? { role: 'guto', actorName: 'GUTO' },
        explicitTransitionAuthorized: params.explicitTransitionAuthorized,
        reason: params.transitionReason,
      });
      if (!auth.allowed) {
        return {
          nextState: state,
          shouldPersist: false,
          result: { ok: false, status: auth.status, error: auth.reason },
        };
      }

      const built = buildPersonalizedWeeklyPlan({
        objective: state.settings.objective,
        calibration: state.activation.calibration,
        language: state.settings.language,
        seed: params.userId,
      });
      const nextWeeklyPlan: WeeklyTrainingPlan = {
        ...built,
        planVersion: (state.weeklyPlan.planVersion ?? 1) + 1,
        prescribedBy: 'guto',
        modality: 'guto',
        lockedByProfessional: false,
        allowSessionAdaptation: true,
        needsProfessionalReview: false,
        sourceLabel: `Plano GUTO (${state.settings.objective})`,
      };
      const refreshedTodayWorkout =
        state.workout.status === 'concluido'
          ? state.workout
          : buildWorkoutSessionForDate(nextWeeklyPlan, state.activeDate, state.settings.objective);

      let nextState: GutoState = {
        ...state,
        weeklyPlan: nextWeeklyPlan,
        workout: refreshedTodayWorkout,
      };
      nextState = appendPrescriptionHistory(nextState, {
        domain: 'workout',
        changeKind,
        actorId: params.actor?.actorId,
        actorName: params.actor?.actorName ?? 'GUTO',
        actorRole: params.actor?.role ?? 'guto',
        reason: params.transitionReason ?? `Geração de treino GUTO (${state.settings.objective}).`,
        previousModality: state.weeklyPlan.modality,
        previousPrescribedBy: state.weeklyPlan.prescribedBy,
        previousAuthorName: state.weeklyPlan.coachName,
        previousSourceLabel: state.weeklyPlan.sourceLabel,
        nextModality: nextWeeklyPlan.modality,
        nextPrescribedBy: nextWeeklyPlan.prescribedBy,
        nextAuthorName: 'GUTO',
        nextSourceLabel: nextWeeklyPlan.sourceLabel,
      });
      nextState = appendDecisionAudit(nextState, {
        toolName: 'generate_workout_guto',
        humanLabel: 'Treino GUTO gerado',
        summary: `Plano semanal gerado pelo GUTO (${nextWeeklyPlan.sourceLabel}).`,
        ok: true,
        timestamp: new Date().toISOString(),
      });
      return { nextState, shouldPersist: true, result: { ok: true } };
    },
  });

  if (!outcome.result.ok) return outcome.result;
  const view = await getCoachStudentView(params.userId);
  return view ? { ok: true, view } : { ok: false, status: 404, error: 'Aluno não encontrado.' };
}

/**
 * MODALIDADE 3 DE TREINO — Colaboração (GUTO gera rascunho; Coach revisa, ajusta e publica).
 */
export async function proposeGutoWorkoutCollaborationDraft(params: {
  userId: string;
  summary?: string;
}): Promise<{ view: CoachStudentSafeView; draft: PrescriptionCollaborationDraft } | null> {
  const existing = await serverFileGutoRepository.load(params.userId);
  if (!existing) return null;

  const outcome = await runWithServerRevisionReevaluation<PrescriptionCollaborationDraft>({
    userId: params.userId,
    execute: async (state) => {
      const nowIso = new Date().toISOString();
      const built = buildPersonalizedWeeklyPlan({
        objective: state.settings.objective,
        calibration: state.activation.calibration,
        language: state.settings.language,
        seed: params.userId,
      });
      const draft: PrescriptionCollaborationDraft = {
        id: generateDeterministicId('collab-w'),
        domain: 'workout',
        status: 'pending_review',
        proposedBy: 'guto',
        proposedAt: nowIso,
        rationale:
          params.summary?.trim() ||
          `Rascunho colaborativo GUTO (${state.settings.objective}) pronto para revisão do Coach.`,
        weeklyPlanDays: built.days,
      };

      const nextState: GutoState = {
        ...state,
        collaborationDrafts: [draft, ...(state.collaborationDrafts ?? [])].slice(0, 20),
      };
      return { nextState, shouldPersist: true, result: draft };
    },
  });

  const view = await getCoachStudentView(params.userId);
  return view ? { view, draft: outcome.result } : null;
}

/**
 * MODALIDADE 1 DE DIETA — Dieta Profissional (somente nutricionista habilitado + hard-guard de alergias/restrições!).
 */
/**
 * Recálculo OFICIAL no servidor (Gate 15A): os macros de cada item publicado
 * por profissional são recomputados do catálogo unificado (por 100 g × gramas),
 * NUNCA aceitos como verdade vindos do navegador. Item fora do catálogo
 * (alimento livre criado pelo profissional) mantém os valores do autor —
 * ele é a fonte daquele alimento.
 */
export function recalculatePrescribedSlots(
  slots: readonly PrescribedMealSlot[],
): PrescribedMealSlot[] {
  const byId = new Map(UNIFIED_FOOD_CATALOG.map((f) => [f.id, f]));
  return slots.map((slot) => ({
    ...slot,
    items: slot.items.map((item) => {
      const food = byId.get(item.foodKey);
      if (!food) return item;
      const factor = item.grams / 100;
      return {
        ...item,
        calories: Math.round(food.nutritionPer100g.calories * factor),
        proteinGrams: Math.round(food.nutritionPer100g.proteinGrams * factor),
        carbsGrams: Math.round(food.nutritionPer100g.carbsGrams * factor),
        fatGrams: Math.round(food.nutritionPer100g.fatGrams * factor),
      };
    }),
  }));
}

export async function updateStudentOfficialDietByProfessional(params: {
  userId: string;
  authorId: string;
  authorName: string;
  sourceLabel: string;
  slots: PrescribedMealSlot[];
  modality?: 'professional' | 'collaboration';
  actor?: PrescriptionChangeActor;
}): Promise<
  | { ok: true; view: CoachStudentSafeView }
  | { ok: false; status: number; error: string; violations?: Array<{ slotLabel: string; foodName: string; foodKey: string; reason: string }> }
> {
  const existing = await serverFileGutoRepository.load(params.userId);
  if (!existing) return { ok: false, status: 404, error: 'Aluno não encontrado.' };

  const actor: PrescriptionChangeActor = params.actor ?? {
    role: 'nutritionist',
    actorId: params.authorId,
    actorName: params.authorName,
    canPrescribeDiet: true,
  };
  const auth = authorizePrescriptionChange({
    state: existing,
    domain: 'diet',
    changeKind: 'professional_publish',
    actor,
  });
  if (!auth.allowed) {
    return { ok: false, status: auth.status, error: auth.reason };
  }

  const outcome = await runWithServerRevisionReevaluation<
    | { ok: true }
    | {
        ok: false;
        status: number;
        error: string;
        violations?: Array<{ slotLabel: string; foodName: string; foodKey: string; reason: string }>;
      }
  >({
    userId: params.userId,
    execute: async (state) => {
      // Hard-guard fail-closed de segurança alimentar: pendência alimentar não esclarecida bloqueia publicação,
      // mantendo o texto bruto da pendência estritamente privado dentro da Dupla até esclarecimento!
      const pendingBlock = hasMaterialPendingFoodSafetyBlock(state);
      if (pendingBlock.blocked) {
        return {
          nextState: state,
          shouldPersist: false,
          result: {
            ok: false,
            status: 422,
            error:
              'Publicação bloqueada preventivamente: há esclarecimento alimentar pendente com o aluno (mantido privado na Dupla até confirmação).',
          },
        };
      }

      // Hard-guard fail-closed de segurança alimentar: nenhuma prescrição pode violar restrições confirmadas nem introduzir alimento não verificado!
      const confirmedExclusions = collectAllConfirmedFoodExclusions(state);
      const safety = validateDietPlanAgainstRestrictions(params.slots, confirmedExclusions);
      if (!safety.valid) {
        return {
          nextState: state,
          shouldPersist: false,
          result: {
            ok: false,
            status: 422,
            error: `Prescrição bloqueada por restrição alimentar confirmada do aluno: ${safety.violations
              .map((v) => `${v.foodName} (${v.slotLabel}): ${v.reason}`)
              .join('; ')}.`,
            violations: safety.violations,
          },
        };
      }

      const nowIso = new Date().toISOString();
      const modality = params.modality ?? 'professional';
      // Macros recalculados no servidor a partir do catálogo — o navegador propõe
      // itens e gramas; os números oficiais nascem aqui (Gate 15A).
      const recalculatedSlots = recalculatePrescribedSlots(params.slots);
      const nextDietPlan: OfficialDietPlan = {
        updatedAt: nowIso,
        validatedAgainstFoodVersion: state.foodSafetyVersion ?? 0,
        prescribedBy: 'nutritionist',
        modality,
        authorId: params.authorId,
        authorName: params.authorName,
        lockedByProfessional: true,
        needsProfessionalReview: false,
        reviewReason: undefined,
        safetyBlocked: false,
        safetyConflictReason: undefined,
        sourceLabel: params.sourceLabel.trim() || `Dieta Oficial (${params.authorName})`,
        slots: recalculatedSlots,
      };

      let nextState: GutoState = {
        ...state,
        dietPlan: nextDietPlan,
      };
      nextState = appendPrescriptionHistory(nextState, {
        domain: 'diet',
        changeKind: 'professional_publish',
        actorId: actor.actorId ?? params.authorId,
        actorName: actor.actorName ?? params.authorName,
        actorRole: actor.role,
        reason: `Publicação oficial de dieta (${modality}).`,
        previousModality: state.dietPlan.modality,
        previousPrescribedBy: state.dietPlan.prescribedBy,
        previousAuthorName: state.dietPlan.authorName,
        previousSourceLabel: state.dietPlan.sourceLabel,
        nextModality: nextDietPlan.modality,
        nextPrescribedBy: nextDietPlan.prescribedBy,
        nextAuthorName: nextDietPlan.authorName,
        nextSourceLabel: nextDietPlan.sourceLabel,
      });
      nextState = appendDecisionAudit(nextState, {
        toolName: 'update_official_diet',
        humanLabel: 'Dieta profissional publicada',
        summary: `${params.authorName} publicou "${nextDietPlan.sourceLabel}" (${modality}).`,
        ok: true,
        timestamp: nowIso,
      });
      return { nextState, shouldPersist: true, result: { ok: true } };
    },
  });

  if (!outcome.result.ok) {
    return outcome.result;
  }
  const view = await getCoachStudentView(params.userId, { includeNutritionSafety: true });
  if (!view) return { ok: false, status: 404, error: 'Aluno não encontrado.' };
  return { ok: true, view };
}

/**
 * MODALIDADE 2 DE DIETA — Dieta GUTO (otimização matemática HiGHS respeitando todas as restrições confirmadas).
 * P0 Autoridade Profissional: BLOQUEIA sobrescrita silenciosa de dieta protegida por nutricionista
 * salvo quando houver transição formal de modalidade explicitamente autorizada com histórico.
 */
/**
 * D1 — Suspender/reativar a dieta oficial prescrita, pelo profissional
 * habilitado em nutrição. Suspender NÃO apaga o plano: marca o estado,
 * registra no histórico e o pulso do agente passa a tratar a dieta como
 * suspensa (nunca servida como ativa) até a reativação.
 */
export async function setStudentOfficialDietSuspension(params: {
  userId: string;
  suspended: boolean;
  reason?: string;
  authorId?: string;
  authorName?: string;
  actor?: PrescriptionChangeActor;
}): Promise<
  | { ok: true; view: CoachStudentSafeView }
  | { ok: false; status: number; error: string }
> {
  const existing = await serverFileGutoRepository.load(params.userId);
  if (!existing) return { ok: false, status: 404, error: 'Aluno não encontrado.' };
  const actor: PrescriptionChangeActor = params.actor ?? {
    role: 'nutritionist',
    actorId: params.authorId ?? 'nutritionist',
    actorName: params.authorName ?? 'Profissional de nutrição',
    canPrescribeDiet: true,
  };
  const auth = authorizePrescriptionChange({
    state: existing,
    domain: 'diet',
    changeKind: 'professional_publish',
    actor,
  });
  if (!auth.allowed) return { ok: false, status: auth.status, error: auth.reason };

  const outcome = await runWithServerRevisionReevaluation<{ ok: true } | { ok: false; status: number; error: string }>({
    userId: params.userId,
    execute: async (state) => {
      const nowIso = new Date().toISOString();
      const nextDietPlan: OfficialDietPlan = params.suspended
        ? {
            ...state.dietPlan,
            suspended: true,
            suspendedAt: nowIso,
            suspendedBy: actor.actorName,
            suspensionReason: params.reason?.trim() || undefined,
          }
        : {
            ...state.dietPlan,
            suspended: undefined,
            suspendedAt: undefined,
            suspendedBy: undefined,
            suspensionReason: undefined,
          };
      let nextState: GutoState = { ...state, dietPlan: nextDietPlan };
      nextState = appendPrescriptionHistory(nextState, {
        domain: 'diet',
        changeKind: 'professional_suspension',
        actorId: actor.actorId,
        actorName: actor.actorName,
        actorRole: actor.role,
        reason: params.suspended
          ? `Dieta oficial suspensa pelo profissional. ${params.reason ?? ''}`.trim()
          : 'Dieta oficial reativada pelo profissional.',
        previousModality: state.dietPlan.modality,
        previousPrescribedBy: state.dietPlan.prescribedBy,
        previousAuthorName: state.dietPlan.authorName,
        previousSourceLabel: state.dietPlan.sourceLabel,
        nextModality: nextDietPlan.modality,
        nextPrescribedBy: nextDietPlan.prescribedBy,
        nextAuthorName: nextDietPlan.authorName,
        nextSourceLabel: nextDietPlan.sourceLabel,
      });
      nextState = appendDecisionAudit(nextState, {
        toolName: 'set_diet_suspension',
        humanLabel: params.suspended ? 'Dieta suspensa pelo profissional' : 'Dieta reativada pelo profissional',
        summary: params.suspended
          ? `${actor.actorName} suspendeu a dieta oficial do aluno.`
          : `${actor.actorName} reativou a dieta oficial do aluno.`,
        ok: true,
        timestamp: nowIso,
      });
      return { nextState, shouldPersist: true, result: { ok: true } };
    },
  });
  if (!outcome.result.ok) return outcome.result;
  const view = await getCoachStudentView(params.userId, { includeNutritionSafety: true });
  if (!view) return { ok: false, status: 404, error: 'Aluno não encontrado.' };
  return { ok: true, view };
}

export async function generateGutoDietForStudent(params: {
  userId: string;
  actor?: PrescriptionChangeActor;
  explicitTransitionAuthorized?: boolean;
  transitionReason?: string;
}): Promise<
  | { ok: true; view: CoachStudentSafeView }
  | { ok: false; status: number; error: string }
> {
  const existing = await serverFileGutoRepository.load(params.userId);
  if (!existing) return { ok: false, status: 404, error: 'Aluno não encontrado.' };

  const outcome = await runWithServerRevisionReevaluation<
    { ok: true } | { ok: false; status: number; error: string }
  >({
    userId: params.userId,
    execute: async (state) => {
      const isProtected = isProfessionalProtectedDietPlan(state.dietPlan);
      const changeKind =
        isProtected && params.explicitTransitionAuthorized
          ? 'authorized_modality_transition'
          : 'guto_generation';
      const auth = authorizePrescriptionChange({
        state,
        domain: 'diet',
        changeKind,
        actor: params.actor ?? { role: 'guto', actorName: 'GUTO' },
        explicitTransitionAuthorized: params.explicitTransitionAuthorized,
        reason: params.transitionReason,
      });
      if (!auth.allowed) {
        return {
          nextState: state,
          shouldPersist: false,
          result: { ok: false, status: auth.status, error: auth.reason },
        };
      }

      const block = hasMaterialPendingFoodSafetyBlock(state);
      if (block.blocked) {
        return {
          nextState: state,
          shouldPersist: false,
          result: {
            ok: false,
            status: 422,
            error:
              'Geração bloqueada preventivamente: há esclarecimento alimentar pendente com o aluno (mantido privado na Dupla até confirmação).',
          },
        };
      }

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
      const exclusions = collectAllConfirmedFoodExclusions(state);
      const solved = await generateFullDayPlanWithHighs({
        target,
        restrictionsAndExclusions: exclusions,
        language: state.settings.language,
      });
      if (!solved.ok || solved.slots.length === 0) {
        return {
          nextState: state,
          shouldPersist: false,
          result: {
            ok: false,
            status: 422,
            error: 'Não foi possível gerar uma dieta viável com as restrições atuais.',
          },
        };
      }

      const nowIso = new Date().toISOString();
      const nextDietPlan: OfficialDietPlan = {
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
      };
      let nextState: GutoState = {
        ...state,
        settings: {
          ...state.settings,
          dailyCalories: target.calories.target,
          proteinGrams: target.proteinGrams.target,
          carbsGrams: target.carbsGrams.target,
          fatGrams: target.fatGrams.target,
        },
        dietPlan: nextDietPlan,
      };
      nextState = appendPrescriptionHistory(nextState, {
        domain: 'diet',
        changeKind,
        actorId: params.actor?.actorId,
        actorName: params.actor?.actorName ?? 'GUTO',
        actorRole: params.actor?.role ?? 'guto',
        reason: params.transitionReason ?? 'Geração de dieta GUTO via HiGHS.',
        previousModality: state.dietPlan.modality,
        previousPrescribedBy: state.dietPlan.prescribedBy,
        previousAuthorName: state.dietPlan.authorName,
        previousSourceLabel: state.dietPlan.sourceLabel,
        nextModality: nextDietPlan.modality,
        nextPrescribedBy: nextDietPlan.prescribedBy,
        nextAuthorName: nextDietPlan.authorName,
        nextSourceLabel: nextDietPlan.sourceLabel,
      });
      return { nextState, shouldPersist: true, result: { ok: true } };
    },
  });

  if (!outcome.result.ok) return outcome.result;
  const view = await getCoachStudentView(params.userId, { includeNutritionSafety: true });
  return view ? { ok: true, view } : { ok: false, status: 404, error: 'Aluno não encontrado.' };
}

/**
 * MODALIDADE 3 DE DIETA — Colaboração (GUTO gera rascunho HiGHS; nutricionista habilitado edita e publica).
 */
export async function proposeGutoDietCollaborationDraft(params: {
  userId: string;
  summary?: string;
}): Promise<
  | { ok: true; view: CoachStudentSafeView; draft: PrescriptionCollaborationDraft }
  | { ok: false; status: number; error: string }
> {
  const existing = await serverFileGutoRepository.load(params.userId);
  if (!existing) return { ok: false, status: 404, error: 'Aluno não encontrado.' };

  const outcome = await runWithServerRevisionReevaluation<
    | { ok: true; draft: PrescriptionCollaborationDraft }
    | { ok: false; status: number; error: string }
  >({
    userId: params.userId,
    execute: async (state) => {
      const block = hasMaterialPendingFoodSafetyBlock(state);
      if (block.blocked) {
        return {
          nextState: state,
          shouldPersist: false,
          result: {
            ok: false,
            status: 422,
            error:
              'Rascunho bloqueado preventivamente: há esclarecimento alimentar pendente com o aluno (mantido privado na Dupla até confirmação).',
          },
        };
      }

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
      const exclusions = collectAllConfirmedFoodExclusions(state);
      const solved = await generateFullDayPlanWithHighs({
        target,
        restrictionsAndExclusions: exclusions,
        language: state.settings.language,
      });
      if (!solved.ok || solved.slots.length === 0) {
        return {
          nextState: state,
          shouldPersist: false,
          result: {
            ok: false,
            status: 422,
            error: 'HiGHS não encontrou combinação segura para o rascunho.',
          },
        };
      }

      const nowIso = new Date().toISOString();
      const draft: PrescriptionCollaborationDraft = {
        id: generateDeterministicId('collab-d'),
        domain: 'diet',
        status: 'pending_review',
        proposedBy: 'guto',
        proposedAt: nowIso,
        rationale:
          params.summary?.trim() ||
          'Rascunho alimentar HiGHS gerado pelo GUTO aguardando revisão do nutricionista.',
        dietSlots: solved.slots,
        dietTotals: solved.totals,
      };

      const nextState: GutoState = {
        ...state,
        collaborationDrafts: [draft, ...(state.collaborationDrafts ?? [])].slice(0, 20),
      };
      return { nextState, shouldPersist: true, result: { ok: true, draft } };
    },
  });

  if (!outcome.result.ok) return outcome.result;
  const view = await getCoachStudentView(params.userId, { includeNutritionSafety: true });
  return view
    ? { ok: true, view, draft: outcome.result.draft }
    : { ok: false, status: 404, error: 'Aluno não encontrado.' };
}

const SAFE_COACH_LOAD_MAX_KG = 400;

function normalizeExerciseLookupKey(raw: string): string {
  return raw
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_|_$/g, '');
}

function resolvePunctualLoadAdjustmentsFromDraft(
  state: GutoState,
  draft: PrescriptionCollaborationDraft,
): NonNullable<PrescriptionCollaborationDraft['loadAdjustments']> {
  if (Array.isArray(draft.loadAdjustments) && draft.loadAdjustments.length > 0) {
    return draft.loadAdjustments;
  }
  const learned = state.learnedLoadsByExercise ?? {};
  const rationaleNorm = normalizeExerciseLookupKey(draft.rationale);
  const dateMatch = draft.rationale.match(/\b(\d{4}-\d{2}-\d{2})\b/);
  const inferredTargetDate = dateMatch?.[1];
  const inferred: NonNullable<PrescriptionCollaborationDraft['loadAdjustments']> = [];
  for (const entry of Object.values(learned)) {
    if (
      (entry.decision !== 'PROGRESS' && entry.decision !== 'REGRESS') ||
      entry.reviewStatus === 'rejected' ||
      entry.nextLoadKg <= 0
    ) {
      continue;
    }
    const nameKey = normalizeExerciseLookupKey(entry.exerciseName);
    if (nameKey && rationaleNorm.includes(nameKey)) {
      inferred.push({
        exerciseKey: entry.exerciseKey,
        exerciseName: entry.exerciseName,
        previousLoadKg: entry.previousLoadKg,
        recommendedLoadKg: entry.nextLoadKg,
        decision: entry.decision,
        reasonCode: entry.reasonCode,
        sourceFeedbackDate: entry.updatedOnDate,
        targetDate: inferredTargetDate,
        targetDayOfWeek: inferredTargetDate ? getDayOfWeekIndex(inferredTargetDate) : undefined,
        scope: 'single_session',
      });
    }
  }
  return inferred;
}

function exerciseMatchesAdjustment(
  ex: WeeklyPlanDay['exercises'][number],
  adj: { exerciseKey: string; exerciseName: string },
): boolean {
  const adjKey = normalizeExerciseLookupKey(adj.exerciseKey);
  const adjNameKey = normalizeExerciseLookupKey(adj.exerciseName);
  const candidates = [
    ex.catalogId ? normalizeExerciseLookupKey(ex.catalogId) : '',
    ex.kbId ? normalizeExerciseLookupKey(ex.kbId) : '',
    normalizeExerciseLookupKey(ex.name),
  ].filter(Boolean);
  if (candidates.some((c) => c === adjKey || c === adjNameKey)) return true;
  const exNameKey = normalizeExerciseLookupKey(ex.name);
  return Boolean(adjNameKey && (exNameKey.includes(adjNameKey) || adjNameKey.includes(exNameKey)));
}

/**
 * Recusa um rascunho colaborativo (ficha completa ou recomendação pontual de carga):
 * - Preserva integralmente o histórico de feedback da Dupla (`exerciseFeedbackHistory`).
 * - Marca a recomendação aprendida correspondente como `reviewStatus: 'rejected'` para impedir
 *   reaplicação automática ou recriação duplicada no futuro.
 * - Registra autoria e histórico da decisão profissional.
 */
export async function rejectCollaborationDraft(params: {
  userId: string;
  draftId: string;
  reviewerId: string;
  reviewerName: string;
  reviewNote?: string;
  actor?: PrescriptionChangeActor;
}): Promise<
  | { ok: true; view: CoachStudentSafeView }
  | { ok: false; status: number; error: string }
> {
  const existing = await serverFileGutoRepository.load(params.userId);
  if (!existing) return { ok: false, status: 404, error: 'Aluno não encontrado.' };

  const draft = (existing.collaborationDrafts ?? []).find((d) => d.id === params.draftId);
  if (!draft) return { ok: false, status: 404, error: 'Rascunho de colaboração não encontrado.' };
  if (draft.status !== 'pending_review') {
    return {
      ok: false,
      status: 409,
      error: `Este rascunho já foi resolvido anteriormente (${draft.status}).`,
    };
  }

  const actor: PrescriptionChangeActor = params.actor ?? {
    actorId: params.reviewerId,
    actorName: params.reviewerName,
    role: draft.domain === 'diet' ? 'nutritionist' : 'coach',
    canPrescribeWorkout: draft.domain === 'workout',
    canPrescribeDiet: draft.domain === 'diet',
  };
  const auth = authorizePrescriptionChange({
    state: existing,
    domain: draft.domain,
    changeKind: 'professional_publish',
    actor,
  });
  if (!auth.allowed) {
    return { ok: false, status: auth.status, error: auth.reason };
  }

  const nowIso = new Date().toISOString();
  const note = params.reviewNote?.trim() || 'Recomendação recusada pelo profissional; prescrição atual mantida.';

  await runWithServerRevisionReevaluation({
    userId: params.userId,
    execute: async (latest) => {
      const target = (latest.collaborationDrafts ?? []).find((d) => d.id === params.draftId);
      if (!target || target.status !== 'pending_review') {
        return { nextState: latest, shouldPersist: false, result: false };
      }

      const adjustments =
        target.domain === 'workout'
          ? resolvePunctualLoadAdjustmentsFromDraft(latest, target)
          : [];

      const nextLearned = latest.learnedLoadsByExercise
        ? { ...latest.learnedLoadsByExercise }
        : undefined;
      if (nextLearned && adjustments.length > 0) {
        for (const adj of adjustments) {
          for (const [k, entry] of Object.entries(nextLearned)) {
            const keyMatch =
              k === adj.exerciseKey ||
              normalizeExerciseLookupKey(entry.exerciseKey) ===
                normalizeExerciseLookupKey(adj.exerciseKey) ||
              normalizeExerciseLookupKey(entry.exerciseName) ===
                normalizeExerciseLookupKey(adj.exerciseName);
            if (keyMatch && entry.nextLoadKg === adj.recommendedLoadKg) {
              nextLearned[k] = {
                ...entry,
                reviewStatus: 'rejected',
                reviewedById: params.reviewerId,
                reviewedByName: params.reviewerName,
                reviewedAt: nowIso,
                reviewNote: note,
              };
            }
          }
        }
      }

      const nextAlerts = (latest.coachAlerts ?? []).map((alert) => {
        if (
          alert.kind === 'progression_review' &&
          !alert.acknowledgedByCoach &&
          adjustments.some((adj) => {
            const alertHay = normalizeExerciseLookupKey(
              `${alert.originalTitle} ${alert.summary} ${(alert.appliedChanges ?? []).join(' ')}`,
            );
            return alertHay.includes(normalizeExerciseLookupKey(adj.exerciseName));
          })
        ) {
          return { ...alert, acknowledgedByCoach: true };
        }
        return alert;
      });

      let nextState: GutoState = {
        ...latest,
        learnedLoadsByExercise: nextLearned,
        coachAlerts: nextAlerts,
        collaborationDrafts: (latest.collaborationDrafts ?? []).map((d) =>
          d.id === params.draftId
            ? {
                ...d,
                status: 'rejected' as const,
                reviewedById: params.reviewerId,
                reviewedByName: params.reviewerName,
                reviewedAt: nowIso,
                reviewNote: note,
              }
            : d,
        ),
      };

      nextState = appendPrescriptionHistory(nextState, {
        domain: target.domain,
        changeKind: 'collaboration_proposal',
        actorId: params.reviewerId,
        actorName: params.reviewerName,
        actorRole: actor.role,
        reason: `Recomendação recusada pelo profissional: ${note}`,
        previousModality:
          target.domain === 'workout' ? latest.weeklyPlan.modality : latest.dietPlan.modality,
        previousPrescribedBy:
          target.domain === 'workout'
            ? latest.weeklyPlan.prescribedBy
            : latest.dietPlan.prescribedBy,
        previousAuthorName:
          target.domain === 'workout' ? latest.weeklyPlan.coachName : latest.dietPlan.authorName,
        previousSourceLabel:
          target.domain === 'workout'
            ? latest.weeklyPlan.sourceLabel
            : latest.dietPlan.sourceLabel,
        nextModality:
          target.domain === 'workout' ? latest.weeklyPlan.modality : latest.dietPlan.modality,
        nextPrescribedBy:
          target.domain === 'workout'
            ? latest.weeklyPlan.prescribedBy
            : latest.dietPlan.prescribedBy,
        nextAuthorName:
          target.domain === 'workout' ? latest.weeklyPlan.coachName : latest.dietPlan.authorName,
        nextSourceLabel:
          target.domain === 'workout'
            ? latest.weeklyPlan.sourceLabel
            : latest.dietPlan.sourceLabel,
      });

      nextState = appendDecisionAudit(nextState, {
        toolName: 'reject_collaboration_draft',
        humanLabel: 'Recomendação recusada pelo profissional',
        summary: `${params.reviewerName} recusou rascunho (${target.domain}): ${note}`,
        ok: true,
        timestamp: nowIso,
      });

      return { nextState, shouldPersist: true, result: true };
    },
  });

  const finalView = await getCoachStudentView(params.userId, {
    includeNutritionSafety: draft.domain === 'diet',
  });
  return finalView
    ? { ok: true, view: finalView }
    : { ok: false, status: 404, error: 'Aluno não encontrado.' };
}

/**
 * Publica um rascunho de Colaboração (Treino completo, Recomendação pontual de carga ou Dieta)
 * após revisão/edição do profissional habilitado.
 */
export async function publishCollaborationDraft(params: {
  userId: string;
  draftId: string;
  reviewerId: string;
  reviewerName: string;
  editedDays?: WeeklyPlanDay[];
  editedLoadAdjustments?: Array<{ exerciseKey: string; approvedLoadKg: number }>;
  approvedScope?: LoadAdjustmentScope;
  editedSlots?: PrescribedMealSlot[];
  sourceLabel?: string;
  reviewNote?: string;
  actor?: PrescriptionChangeActor;
}): Promise<
  | { ok: true; view: CoachStudentSafeView }
  | { ok: false; status: number; error: string }
> {
  const state = await serverFileGutoRepository.load(params.userId);
  if (!state) return { ok: false, status: 404, error: 'Aluno não encontrado.' };

  const draft = (state.collaborationDrafts ?? []).find((d) => d.id === params.draftId);
  if (!draft) return { ok: false, status: 404, error: 'Rascunho de colaboração não encontrado.' };
  if (draft.status !== 'pending_review') {
    return {
      ok: false,
      status: 409,
      error: `Este rascunho já foi resolvido anteriormente (${draft.status}).`,
    };
  }

  const nowIso = new Date().toISOString();
  if (draft.domain === 'workout') {
    const actor: PrescriptionChangeActor = params.actor ?? {
      actorId: params.reviewerId,
      actorName: params.reviewerName,
      role: 'coach',
      canPrescribeWorkout: true,
    };
    const auth = authorizePrescriptionChange({
      state,
      domain: 'workout',
      changeKind: 'professional_publish',
      actor,
    });
    if (!auth.allowed) {
      return { ok: false, status: auth.status, error: auth.reason };
    }

    const fullPlanDays = params.editedDays ?? draft.weeklyPlanDays;
    if (fullPlanDays && fullPlanDays.length === 7) {
      const publishedView = await updateStudentOfficialWeeklyPlanByCoach({
        userId: params.userId,
        coachName: params.reviewerName,
        planName: params.sourceLabel || 'Colaboração GUTO + Coach',
        days: fullPlanDays,
        modality: 'collaboration',
        note:
          params.reviewNote?.trim() ||
          `${params.reviewerName} revisou e publicou o rascunho colaborativo.`,
        actor,
      });
      if (!publishedView) return { ok: false, status: 404, error: 'Aluno não encontrado.' };
      await runWithServerRevisionReevaluation({
        userId: params.userId,
        execute: async (latest) => ({
          nextState: {
            ...latest,
            collaborationDrafts: (latest.collaborationDrafts ?? []).map((d) =>
              d.id === params.draftId
                ? {
                    ...d,
                    status: 'published' as const,
                    reviewedById: params.reviewerId,
                    reviewedByName: params.reviewerName,
                    reviewedAt: nowIso,
                    reviewNote: params.reviewNote?.trim() || undefined,
                  }
                : d,
            ),
          },
          shouldPersist: true,
          result: true,
        }),
      });
      const finalView = await getCoachStudentView(params.userId);
      return finalView
        ? { ok: true, view: finalView }
        : { ok: false, status: 404, error: 'Aluno não encontrado.' };
    }

    // Recomendação pontual de carga: aplica apenas o ajuste aprovado/editado sem reconstruir a ficha inteira!
    const punctualAdjustments = resolvePunctualLoadAdjustmentsFromDraft(state, draft);
    if (punctualAdjustments.length === 0) {
      return { ok: false, status: 400, error: 'Rascunho de treino inválido.' };
    }

    const overrideMap = new Map<string, number>();
    for (const ov of params.editedLoadAdjustments ?? []) {
      if (
        typeof ov.approvedLoadKg !== 'number' ||
        !Number.isFinite(ov.approvedLoadKg) ||
        ov.approvedLoadKg <= 0 ||
        ov.approvedLoadKg > SAFE_COACH_LOAD_MAX_KG
      ) {
        return {
          ok: false,
          status: 400,
          error: `Carga editada inválida (${String(ov.approvedLoadKg)} kg): informe um valor seguro entre 1 e ${SAFE_COACH_LOAD_MAX_KG} kg.`,
        };
      }
      overrideMap.set(normalizeExerciseLookupKey(ov.exerciseKey), Math.round(ov.approvedLoadKg * 2) / 2);
    }

    const resolvedAdjustments = punctualAdjustments.map((adj) => {
      const override =
        overrideMap.get(normalizeExerciseLookupKey(adj.exerciseKey)) ??
        overrideMap.get(normalizeExerciseLookupKey(adj.exerciseName));
      const approvedLoadKg = override ?? adj.recommendedLoadKg;
      return { ...adj, approvedLoadKg };
    });

    for (const adj of resolvedAdjustments) {
      if (
        !Number.isFinite(adj.approvedLoadKg) ||
        adj.approvedLoadKg <= 0 ||
        adj.approvedLoadKg > SAFE_COACH_LOAD_MAX_KG
      ) {
        return {
          ok: false,
          status: 400,
          error: `Carga recomendada inválida para ${adj.exerciseName} (${adj.approvedLoadKg} kg).`,
        };
      }
    }

    const outcome = await runWithServerRevisionReevaluation<
      { ok: true } | { ok: false; status: number; error: string }
    >({
      userId: params.userId,
      execute: async (latest) => {
        const currentDraft = (latest.collaborationDrafts ?? []).find((d) => d.id === params.draftId);
        if (!currentDraft || currentDraft.status !== 'pending_review') {
          return {
            nextState: latest,
            shouldPersist: false,
            result: { ok: false, status: 409, error: 'Este rascunho já foi resolvido anteriormente.' },
          };
        }

        // Autoridade concedida corresponde EXATAMENTE ao alcance apresentado antes do aceite:
        // - 'single_session' (padrão pontual): aplica SOMENTE na sessão autorizada e preserva a ficha-base semanal.
        // - 'all_occurrences': altera todas as ocorrências na ficha semanal SOMENTE quando explicitamente autorizado.
        const effectiveScope: LoadAdjustmentScope =
          params.approvedScope === 'all_occurrences'
            ? 'all_occurrences'
            : params.approvedScope === 'single_session'
              ? 'single_session'
              : resolvedAdjustments[0]?.scope === 'all_occurrences'
                ? 'all_occurrences'
                : 'single_session';
        const scopedAdjustments = resolvedAdjustments.map((adj) => ({
          ...adj,
          scope: effectiveScope,
          targetDate: adj.targetDate ?? latest.workout.date,
          targetDayOfWeek:
            adj.targetDayOfWeek ??
            getDayOfWeekIndex(adj.targetDate ?? latest.workout.date),
        }));
        const authorizedTargetDate = scopedAdjustments[0]?.targetDate ?? latest.workout.date;
        const authorizedTargetDow = getDayOfWeekIndex(authorizedTargetDate);

        let matchedAnyExercise = false;
        let nextWeeklyPlan: WeeklyTrainingPlan = latest.weeklyPlan;

        if (effectiveScope === 'all_occurrences') {
          const nextDays: WeeklyPlanDay[] = latest.weeklyPlan.days.map((day) => {
            if (day.isRestDay || day.exercises.length === 0) return day;
            const nextExercises = day.exercises.map((ex) => {
              const matchedAdj = scopedAdjustments.find((adj) =>
                exerciseMatchesAdjustment(ex, adj),
              );
              if (!matchedAdj) return ex;
              matchedAnyExercise = true;
              return {
                ...ex,
                sets: ex.sets.map((s) => ({
                  ...s,
                  weightKg: matchedAdj.approvedLoadKg,
                })),
              };
            });
            return { ...day, exercises: nextExercises };
          });
          nextWeeklyPlan = {
            ...latest.weeklyPlan,
            updatedAt: nowIso,
            planVersion: (latest.weeklyPlan.planVersion ?? 1) + 1,
            needsProfessionalReview: false,
            reviewReason: undefined,
            days: nextDays,
          };
        } else {
          // Escopo pontual ('single_session'): valida presença na sessão alvo SEM mutar `weeklyPlan.days`!
          const targetDay = latest.weeklyPlan.days.find((d) => d.dayOfWeek === authorizedTargetDow);
          const candidateExercises = [
            ...(latest.workout.date === authorizedTargetDate ? latest.workout.exercises : []),
            ...(targetDay && !targetDay.isRestDay ? targetDay.exercises : []),
          ];
          matchedAnyExercise = candidateExercises.some((ex) =>
            scopedAdjustments.some((adj) => exerciseMatchesAdjustment(ex, adj)),
          );
        }

        if (!matchedAnyExercise) {
          return {
            nextState: latest,
            shouldPersist: false,
            result: {
              ok: false,
              status: 422,
              error: 'Nenhum exercício correspondente encontrado na sessão autorizada.',
            },
          };
        }

        const shouldApplyToCurrentWorkout =
          latest.workout.status !== 'concluido' &&
          latest.workout.status !== 'descanso' &&
          latest.workout.exercises.length > 0 &&
          (effectiveScope === 'all_occurrences' ||
            latest.workout.date === authorizedTargetDate);

        const nextWorkout: WorkoutSession = shouldApplyToCurrentWorkout
          ? {
              ...latest.workout,
              exercises: latest.workout.exercises.map((ex) => {
                const matchedAdj = scopedAdjustments.find((adj) =>
                  exerciseMatchesAdjustment(ex, adj),
                );
                if (!matchedAdj) return ex;
                return {
                  ...ex,
                  sets: ex.sets.map((s) =>
                    s.completed ? s : { ...s, weightKg: matchedAdj.approvedLoadKg },
                  ),
                };
              }),
            }
          : latest.workout;

        const nextLearned = latest.learnedLoadsByExercise
          ? { ...latest.learnedLoadsByExercise }
          : undefined;
        if (nextLearned) {
          for (const adj of scopedAdjustments) {
            for (const [k, entry] of Object.entries(nextLearned)) {
              const keyMatch =
                k === adj.exerciseKey ||
                normalizeExerciseLookupKey(entry.exerciseKey) ===
                  normalizeExerciseLookupKey(adj.exerciseKey) ||
                normalizeExerciseLookupKey(entry.exerciseName) ===
                  normalizeExerciseLookupKey(adj.exerciseName);
              if (keyMatch) {
                nextLearned[k] = {
                  ...entry,
                  nextLoadKg: adj.approvedLoadKg,
                  reviewStatus: 'approved',
                  approvedScope: effectiveScope,
                  approvedTargetDate:
                    effectiveScope === 'single_session' ? adj.targetDate : undefined,
                  reviewedById: params.reviewerId,
                  reviewedByName: params.reviewerName,
                  reviewedAt: nowIso,
                  reviewNote: params.reviewNote?.trim() || undefined,
                };
              }
            }
          }
        }

        const scopeLabel =
          effectiveScope === 'all_occurrences'
            ? 'todas as ocorrências na ficha semanal (progressão permanente autorizada)'
            : `somente sessão de ${authorizedTargetDate} (ficha-base semanal preservada)`;

        const summaryLines = scopedAdjustments.map((adj) =>
          adj.approvedLoadKg !== adj.recommendedLoadKg
            ? `${adj.exerciseName}: ${adj.previousLoadKg}kg → ${adj.approvedLoadKg}kg (editado pelo Coach; sugerido ${adj.recommendedLoadKg}kg)`
            : `${adj.exerciseName}: ${adj.previousLoadKg}kg → ${adj.approvedLoadKg}kg (aprovado pelo Coach)`,
        );

        const nextAlerts = (latest.coachAlerts ?? []).map((alert) => {
          if (
            alert.kind === 'progression_review' &&
            !alert.acknowledgedByCoach &&
            scopedAdjustments.some((adj) => {
              const alertHay = normalizeExerciseLookupKey(
                `${alert.originalTitle} ${alert.summary} ${(alert.appliedChanges ?? []).join(' ')}`,
              );
              return alertHay.includes(normalizeExerciseLookupKey(adj.exerciseName));
            })
          ) {
            return { ...alert, acknowledgedByCoach: true };
          }
          return alert;
        });

        let nextState: GutoState = {
          ...latest,
          weeklyPlan: nextWeeklyPlan,
          workout: nextWorkout,
          learnedLoadsByExercise: nextLearned,
          coachAlerts: nextAlerts,
          collaborationDrafts: (latest.collaborationDrafts ?? []).map((d) =>
            d.id === params.draftId
              ? {
                  ...d,
                  kind: 'load_progression' as const,
                  loadAdjustments: scopedAdjustments,
                  status: 'published' as const,
                  reviewedById: params.reviewerId,
                  reviewedByName: params.reviewerName,
                  reviewedAt: nowIso,
                  reviewNote: params.reviewNote?.trim() || undefined,
                }
              : d,
          ),
        };

        nextState = appendPrescriptionHistory(nextState, {
          domain: 'workout',
          changeKind: 'professional_publish',
          actorId: params.reviewerId,
          actorName: params.reviewerName,
          actorRole: actor.role,
          reason:
            params.reviewNote?.trim() ||
            `Ajuste de carga publicado pelo Coach [${scopeLabel}]: ${summaryLines.join('; ')}.`,
          previousModality: latest.weeklyPlan.modality,
          previousPrescribedBy: latest.weeklyPlan.prescribedBy,
          previousAuthorName: latest.weeklyPlan.coachName,
          previousSourceLabel: latest.weeklyPlan.sourceLabel,
          nextModality: nextWeeklyPlan.modality,
          nextPrescribedBy: nextWeeklyPlan.prescribedBy,
          nextAuthorName: nextWeeklyPlan.coachName,
          nextSourceLabel: nextWeeklyPlan.sourceLabel,
        });

        nextState = appendDecisionAudit(nextState, {
          toolName: 'publish_collaboration_draft',
          humanLabel: 'Ajuste pontual de carga publicado',
          summary: `${params.reviewerName} aplicou ajuste pontual: ${summaryLines.join('; ')}.`,
          ok: true,
          timestamp: nowIso,
        });

        return { nextState, shouldPersist: true, result: { ok: true } };
      },
    });

    if (!outcome.result.ok) return outcome.result;
    const finalView = await getCoachStudentView(params.userId);
    return finalView
      ? { ok: true, view: finalView }
      : { ok: false, status: 404, error: 'Aluno não encontrado.' };
  }

  // Domain === 'diet'
  const slots = params.editedSlots ?? draft.dietSlots;
  if (!slots || slots.length === 0) {
    return { ok: false, status: 400, error: 'Rascunho alimentar inválido.' };
  }
  const dietRes = await updateStudentOfficialDietByProfessional({
    userId: params.userId,
    authorId: params.reviewerId,
    authorName: params.reviewerName,
    sourceLabel: params.sourceLabel || 'Colaboração GUTO + Nutricionista',
    slots,
    modality: 'collaboration',
    actor: params.actor,
  });
  if (!dietRes.ok) return dietRes;

  await runWithServerRevisionReevaluation({
    userId: params.userId,
    execute: async (latest) => ({
      nextState: {
        ...latest,
        collaborationDrafts: (latest.collaborationDrafts ?? []).map((d) =>
          d.id === params.draftId
            ? {
                ...d,
                status: 'published' as const,
                reviewedById: params.reviewerId,
                reviewedByName: params.reviewerName,
                reviewedAt: nowIso,
                reviewNote: params.reviewNote?.trim() || undefined,
              }
            : d,
        ),
      },
      shouldPersist: true,
      result: true,
    }),
  });
  const finalView = await getCoachStudentView(params.userId, { includeNutritionSafety: true });
  return finalView
    ? { ok: true, view: finalView }
    : { ok: false, status: 404, error: 'Aluno não encontrado.' };
}

/**
 * Atualização de calibragem pelo painel profissional autorizado (recalcula restrições e sinaliza revisão).
 */
export async function updateStudentCalibrationByProfessional(params: {
  userId: string;
  age?: number;
  weightKg?: number;
  heightCm?: number;
  limitations?: string;
  naoComoText?: string;
  eatsEverything?: boolean;
}): Promise<CoachStudentSafeView | null> {
  const existing = await serverFileGutoRepository.load(params.userId);
  if (!existing) return null;

  const semantic =
    params.naoComoText && params.naoComoText.trim().length > 0 && params.eatsEverything !== true
      ? await interpretFoodDeclarationsSemantically(params.naoComoText, {
          language: existing.settings.language,
          source: 'studio',
        })
      : null;

  await runWithServerRevisionReevaluation({
    userId: params.userId,
    execute: async (state) => {
      const nextState = updateCalibrationProfileAndReevaluate(
        state,
        {
          age: params.age,
          weightKg: params.weightKg,
          heightCm: params.heightCm,
          limitations: params.limitations,
          dietaryRestrictions: params.naoComoText,
          eatsEverything: params.eatsEverything,
          interpretedFoodRestrictions: semantic?.items,
        },
        'studio',
      );
      return { nextState, shouldPersist: true, result: true };
    },
  });
  return getCoachStudentView(params.userId, { includeNutritionSafety: true });
}

/**
 * CONTINUIDADE PROFISSIONAL — Saída da academia para GUTO Individual:
 * 1) Preserva INTEGRALMENTE a mesma Dupla viva (mesmo userId, duoName, memória, Mapa Cognitivo, XP, histórico).
 * 2) Revoga imediatamente o acesso da antiga academia e do antigo Coach (move para org-guto-individual / coach-guto-individual).
 * 3) Preserva a AUTORIA ORIGINAL e o histórico das prescrições anteriores (NÃO apaga nem atribui plano do Coach ao GUTO),
 *    apenas libera `lockedByProfessional: false` para que futuras atualizações passem à autoridade do GUTO.
 */
/**
 * Official organization authority for a Duo link: the Studio directory and
 * the Duo state itself migrate atomically on detach; a session token's org
 * claim is only a cache and never outranks them. Revocation is preserved:
 * callers still authenticate as their own linked user.
 */
export function resolveEffectiveOrganizationId(params: {
  sessionOrgId?: string | null;
  directoryOrgId?: string | null;
  stateTenantId?: string | null;
}): string {
  const pick = (v?: string | null) => (typeof v === 'string' && v.trim() ? v.trim() : null);
  return pick(params.directoryOrgId) ?? pick(params.stateTenantId) ?? pick(params.sessionOrgId) ?? 'org-guto-individual';
}

export async function detachStudentToIndividual(params: {
  userId: string;
  reason?: string;
}): Promise<
  | { ok: true; student: StudioStudentRecord; transition: MembershipTransitionRecord; state: GutoState }
  | { ok: false; status: number; error: string }
> {
  return withStudioLock(async () => {
    const dir = await readStudioDirectory();
    const student = dir.students.find((s) => s.userId === params.userId);
    const state = await serverFileGutoRepository.load(params.userId);
    if (!student || !state) {
      return { ok: false, status: 404, error: 'Aluno/Dupla não encontrado.' };
    }
    if (student.orgId === 'org-guto-individual') {
      return { ok: false, status: 400, error: 'Esta Dupla já está vinculada ao GUTO Individual.' };
    }

    const fromOrg = dir.organizations.find((o) => o.id === student.orgId);
    const internalCoach = dir.coaches.find((c) => c.id === 'coach-guto-individual');
    const nowIso = new Date().toISOString();

    const transition: MembershipTransitionRecord = {
      id: generateDeterministicId('trans'),
      transitionedAt: nowIso,
      previousOrgId: student.orgId,
      previousOrgName: fromOrg?.name ?? state.access.tenantName ?? 'Estúdio anterior',
      previousCoachId: student.coachId,
      newOrgId: 'org-guto-individual',
      newCoachId: internalCoach?.id ?? 'coach-guto-individual',
      reason: 'left_gym_to_individual',
      preservedPrescriptionAuthorship: true,
      revokedStudioAccess: true,
    };

    // Atualiza vínculo no diretório (revogando imediatamente acesso do antigo Coach e antiga Empresa!)
    student.detachedFromOrgId = student.orgId;
    student.detachedAt = nowIso;
    student.orgId = 'org-guto-individual';
    student.coachId = internalCoach?.id ?? 'coach-guto-individual';
    await writeStudioDirectory(dir);
    await updateLocalUserOrgIdByLinkedUserId(params.userId, 'org-guto-individual');

    // Preserva autoria histórica original nas prescrições, liberando apenas trava para futuras atualizações
    const detachedOutcome = await runWithServerRevisionReevaluation({
      userId: params.userId,
      execute: async (latestState) => {
        let nextState: GutoState = {
          ...latestState,
          access: {
            ...latestState.access,
            tenantId: 'org-guto-individual',
            tenantName: 'GUTO Individual',
            linkedProfessionals: [
              {
                id: internalCoach?.id ?? 'coach-guto-individual',
                role: 'treinador',
                name: internalCoach?.name ?? 'Acompanhamento Individual GUTO',
                canAccessDuplaConversation: false,
              },
            ],
          },
          weeklyPlan: {
            ...latestState.weeklyPlan,
            lockedByProfessional: false,
            allowSessionAdaptation: true,
          },
          dietPlan: {
            ...latestState.dietPlan,
            lockedByProfessional: false,
          },
          membershipHistory: [transition, ...(latestState.membershipHistory ?? [])],
        };
        nextState = appendPrescriptionHistory(nextState, {
          domain: 'workout',
          changeKind: 'authorized_modality_transition',
          actorRole: 'empresa',
          actorName: transition.previousOrgName,
          reason: params.reason ?? 'Saída formal da academia para GUTO Individual com preservação de autoria histórica.',
          previousModality: latestState.weeklyPlan.modality,
          previousPrescribedBy: latestState.weeklyPlan.prescribedBy,
          previousAuthorName: latestState.weeklyPlan.coachName,
          previousSourceLabel: latestState.weeklyPlan.sourceLabel,
          nextModality: latestState.weeklyPlan.modality,
          nextPrescribedBy: latestState.weeklyPlan.prescribedBy,
          nextAuthorName: latestState.weeklyPlan.coachName,
          nextSourceLabel: latestState.weeklyPlan.sourceLabel,
        });
        nextState = appendPrescriptionHistory(nextState, {
          domain: 'diet',
          changeKind: 'authorized_modality_transition',
          actorRole: 'empresa',
          actorName: transition.previousOrgName,
          reason: params.reason ?? 'Saída formal da academia para GUTO Individual com preservação de autoria histórica.',
          previousModality: latestState.dietPlan.modality,
          previousPrescribedBy: latestState.dietPlan.prescribedBy,
          previousAuthorName: latestState.dietPlan.authorName,
          previousSourceLabel: latestState.dietPlan.sourceLabel,
          nextModality: latestState.dietPlan.modality,
          nextPrescribedBy: latestState.dietPlan.prescribedBy,
          nextAuthorName: latestState.dietPlan.authorName,
          nextSourceLabel: latestState.dietPlan.sourceLabel,
        });
        nextState = appendDecisionAudit(nextState, {
          toolName: 'detach_to_individual',
          humanLabel: 'Transição para GUTO Individual',
          summary: `Dupla preservada (${latestState.duoName ?? `GUTO & ${latestState.settings.userName}`}); vínculo anterior (${transition.previousOrgName ?? transition.previousOrgId}) revogado mantendo autoria histórica.`,
          ok: true,
          timestamp: nowIso,
        });
        return { nextState, shouldPersist: true, result: true };
      },
    });
    return { ok: true, student, transition, state: detachedOutcome.state };
  });
}

/**
 * BANCO GUTO — Submissão de exercício personalizado por Coach (MP4 ≤30s, ≤12MB, ≤720p, sem áudio).
 */
export async function submitCustomExerciseByCoach(params: {
  coachId: string;
  coachName: string;
  orgId: string;
  name: string;
  muscleGroup: string;
  equipment?: string;
  videoUrl: string;
  durationSec: number;
  fileSizeMb: number;
  resolutionHeight: number;
  hasAudio: boolean;
  notes?: string;
}): Promise<
  | { ok: true; submission: CustomExerciseSubmission }
  | { ok: false; status: number; error: string }
> {
  const name = params.name.trim();
  const normalizedGroup = params.muscleGroup.trim().toLowerCase() as CustomExerciseSubmission['muscleGroup'];
  const videoUrl = params.videoUrl.trim();
  const validationError = validateCustomExerciseSubmission({
    name,
    muscleGroup: normalizedGroup,
    videoUrl,
    durationSec: params.durationSec,
    fileSizeMb: params.fileSizeMb,
    resolutionHeight: params.resolutionHeight,
    hasAudio: params.hasAudio,
  });
  if (validationError) {
    return { ok: false, status: 400, error: validationError };
  }

  return withStudioLock(async () => {
    const dir = await readStudioDirectory();
    const nowIso = new Date().toISOString();
    const sourceFileName = videoUrl.split('/').pop() || `${name.toLowerCase().replace(/\s+/g, '_')}.mp4`;
    const submission: CustomExerciseSubmission = {
      id: generateDeterministicId('cex'),
      orgId: params.orgId,
      coachId: params.coachId,
      coachName: params.coachName,
      canonicalNamePt: name,
      namesByLanguage: {
        'pt-BR': name,
        'en-US': name,
        'it-IT': name,
      },
      muscleGroup: normalizedGroup,
      equipment: params.equipment?.trim() || 'Livre',
      videoUrl,
      sourceFileName,
      durationSec: Math.round(params.durationSec),
      sizeBytes: Math.round(params.fileSizeMb * 1024 * 1024),
      maxHeightPx: Math.round(params.resolutionHeight),
      hasAudio: false,
      status: 'pending_admin',
      submittedAt: nowIso,
      reviewNotes: params.notes?.trim() || undefined,
    };
    dir.customExercises = [submission, ...(dir.customExercises ?? [])];
    await writeStudioDirectory(dir);
    return { ok: true, submission };
  });
}

/**
 * BANCO GUTO — Aprovação/rejeição de exercício personalizado pelo Admin (Fundador).
 */
export async function reviewCustomExerciseByAdmin(params: {
  submissionId: string;
  decision: 'approved' | 'rejected';
  reviewerName: string;
  notes?: string;
}): Promise<
  | { ok: true; submission: CustomExerciseSubmission }
  | { ok: false; status: number; error: string }
> {
  return withStudioLock(async () => {
    const dir = await readStudioDirectory();
    const list = dir.customExercises ?? [];
    const target = list.find((item) => item.id === params.submissionId);
    if (!target) {
      return { ok: false, status: 404, error: 'Submissão de exercício não encontrada.' };
    }
    target.status = params.decision;
    target.reviewedAt = new Date().toISOString();
    target.reviewedBy = params.reviewerName;
    if (params.notes?.trim()) {
      target.reviewNotes = params.notes.trim();
    }
    dir.customExercises = list;
    await writeStudioDirectory(dir);
    return { ok: true, submission: target };
  });
}

export async function acknowledgeCoachAlert(
  userId: string,
  alertId: string,
): Promise<CoachStudentSafeView | null> {
  const existing = await serverFileGutoRepository.load(userId);
  if (!existing) return null;
  await runWithServerRevisionReevaluation({
    userId,
    execute: async (state) => ({
      nextState: {
        ...state,
        coachAlerts: state.coachAlerts.map((a) =>
          a.id === alertId ? { ...a, acknowledgedByCoach: true } : a,
        ),
      },
      shouldPersist: true,
      result: true,
    }),
  });
  return getCoachStudentView(userId);
}
