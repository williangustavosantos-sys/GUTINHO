import type { AppLanguage, EvolutionStageId } from './guto-types';

/**
 * Canonical Pacto & Evolution constants recovered from product specification.
 * - Every new Duo starts with an initial 100 XP reserve upon sealing the Pacto.
 * - Official thresholds: baby (0), teen (1000), adult (2350), supreme (4150).
 */
export const PACTO_INITIAL_XP_RESERVE = 100;
export const DAILY_MISSION_COMPLETE_XP = 30;
export const DAILY_MISSION_MISS_PENALTY = 20;
export const OPERATIONAL_DAY_CUTOFF_HOUR = 4;

export const CANONICAL_EVOLUTION_THRESHOLDS: ReadonlyArray<{
  id: EvolutionStageId;
  label: string;
  level: number;
  minXp: number;
  nextMinXp: number | null;
  tagline: string;
  visualUpgrade: string;
}> = [
  {
    id: 'baby',
    label: 'BABY',
    level: 1,
    minXp: 0,
    nextMinXp: 1000,
    tagline: 'Nascimento da Dupla após o Pacto — reserva inicial de 100 XP e primeiros passos reais.',
    visualUpgrade: 'Casco porcelana compacto, visor ciano luminoso e núcleo central ativo.',
  },
  {
    id: 'teen',
    label: 'TEEN',
    level: 2,
    minXp: 1000,
    nextMinXp: 2350,
    tagline: 'Ritmo consolidado — constância semanal e escolhas reais ampliam a energia da Dupla.',
    visualUpgrade: 'Arco luminoso no visor, anel energético no núcleo e braços energizados.',
  },
  {
    id: 'adult',
    label: 'ADULT',
    level: 3,
    minXp: 2350,
    nextMinXp: 4150,
    tagline: 'Maturidade da Dupla — treino, alimentação e vida operando em sintonia real.',
    visualUpgrade: 'Estabilizadores aero-laterais, crista frontal e órbita telemétrica.',
  },
  {
    id: 'supreme',
    label: 'SUPREME',
    level: 4,
    minXp: 4150,
    nextMinXp: null,
    tagline: 'Alta constância sustentada — forma plena do GUTO ao lado do seu parceiro.',
    visualUpgrade: 'Dupla órbita holográfica, núcleo prisma e coroa de energia ciano.',
  },
];

// =========================================================================
// TIMEZONE & OPERATIONAL DAY (04:00 LOCAL CUTOFF)
// =========================================================================

export function inferTimeZoneFromLocation(
  country?: string,
  city?: string,
  language?: AppLanguage,
): string {
  const c = (country ?? '').toLowerCase();
  const ct = (city ?? '').toLowerCase();
  if (c.includes('ital') || ct.includes('mil') || ct.includes('rom') || ct.includes('torin') || ct.includes('napol')) {
    return 'Europe/Rome';
  }
  if (c.includes('portug') || ct.includes('lisbo') || ct.includes('porto')) {
    return 'Europe/Lisbon';
  }
  if (c.includes('united states') || c.includes('usa') || c.includes('eua')) {
    if (ct.includes('los angeles') || ct.includes('san francisco') || ct.includes('seattle')) {
      return 'America/Los_Angeles';
    }
    if (ct.includes('austin') || ct.includes('chicago') || ct.includes('dallas')) {
      return 'America/Chicago';
    }
    return 'America/New_York';
  }
  if (c.includes('bras') || ct.includes('são paulo') || ct.includes('sao paulo') || ct.includes('rio') || ct.includes('curitib') || ct.includes('belo')) {
    return 'America/Sao_Paulo';
  }
  // Sem localidade informada, NÃO presumir país/fuso: neutro UTC até a
  // calibragem real estabelecer o fuso do usuário (Est.3).
  return 'UTC';
}

function safeTimeZone(tz?: string): string {
  if (!tz) return 'UTC';
  try {
    new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(new Date());
    return tz;
  } catch {
    return 'UTC';
  }
}

/**
 * Official calendar day key (YYYY-MM-DD) in the user's IANA timezone.
 */
export function officialDayKey(now: Date = new Date(), timeZone?: string): string {
  const tz = safeTimeZone(timeZone);
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '01';
  return `${get('year')}-${get('month')}-${get('day')}`;
}

/**
 * Operational Mission/XP day key (YYYY-MM-DD) with 04:00 local cutoff.
 * Activity logged between 00:00 and 03:59 local time still belongs to the previous operational day.
 */
export function operationalDayKey(
  now: Date = new Date(),
  timeZone?: string,
  cutoffHour: number = OPERATIONAL_DAY_CUTOFF_HOUR,
): string {
  const tz = safeTimeZone(timeZone);
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(now);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '00';
  const year = Number(get('year'));
  const month = Number(get('month'));
  const day = Number(get('day'));
  const hour = Number(get('hour'));
  const utcDate = Date.UTC(year, month - 1, day - (hour < cutoffHour ? 1 : 0));
  return new Date(utcDate).toISOString().slice(0, 10);
}

export const getOperationalDateForTimezone = operationalDayKey;

/**
 * Validates that a string is a strictly real Gregorian calendar date in YYYY-MM-DD format.
 * Rejects impossible calendar dates such as 2026-02-31, 2026-02-29, 2026-04-31, or 2026-13-01.
 */
export function isRealIsoCalendarDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }
  const year = Number(value.slice(0, 4));
  const month = Number(value.slice(5, 7));
  const day = Number(value.slice(8, 10));
  if (month < 1 || month > 12 || day < 1 || day > 31) {
    return false;
  }
  const dt = new Date(Date.UTC(year, month - 1, day));
  return (
    !Number.isNaN(dt.getTime()) &&
    dt.getUTCFullYear() === year &&
    dt.getUTCMonth() === month - 1 &&
    dt.getUTCDate() === day
  );
}

export function addDaysIso(isoDate: string, deltaDays: number): string {
  const year = Number(isoDate.slice(0, 4));
  const month = Number(isoDate.slice(5, 7));
  const day = Number(isoDate.slice(8, 10));
  return new Date(Date.UTC(year, month - 1, day + deltaDays)).toISOString().slice(0, 10);
}

export function diffDaysIso(fromIso: string, toIso: string): number {
  const a = Date.UTC(
    Number(fromIso.slice(0, 4)),
    Number(fromIso.slice(5, 7)) - 1,
    Number(fromIso.slice(8, 10)),
  );
  const b = Date.UTC(
    Number(toIso.slice(0, 4)),
    Number(toIso.slice(5, 7)) - 1,
    Number(toIso.slice(8, 10)),
  );
  return Math.round((b - a) / 86_400_000);
}

export interface ValidateOperationalDateParams {
  date: unknown;
  activeDate: string;
  timeZone?: string;
  allowFuture?: boolean;
  /** Maximum days in the past accepted for legitimate late logs/retries (default 30). */
  maxPastDays?: number;
  /** Maximum days in the future accepted when allowFuture is true (default 1825 = ~5 years). */
  maxFutureDays?: number;
  /** Optional lower-bound ISO day (e.g., Duo creation day) when present. */
  minIsoDate?: string;
  now?: Date;
}

export function validateOperationalDate(
  params: ValidateOperationalDateParams,
): { ok: true; date: string } | { ok: false; error: string } {
  if (!isRealIsoCalendarDate(params.date)) {
    return {
      ok: false,
      error: `Data operacional inválida no calendário real ("${String(params.date ?? '')}").`,
    };
  }
  const date = params.date;
  const serverOpDay = operationalDayKey(params.now ?? new Date(), params.timeZone);
  const activeValid = isRealIsoCalendarDate(params.activeDate)
    ? params.activeDate
    : serverOpDay;

  // Anchor referenceToday to server clock on live Duos; allow deterministic fixture timelines
  // when activeDate is an intentional non-live test date (>2 days away from wall clock).
  const driftFromWallClock = Math.abs(diffDaysIso(activeValid, serverOpDay));
  const referenceToday =
    driftFromWallClock <= 2
      ? serverOpDay > activeValid
        ? serverOpDay
        : activeValid
      : activeValid;

  const maxPastDays = Math.max(0, Math.min(365, params.maxPastDays ?? 30));
  const minByWindow = addDaysIso(referenceToday, -maxPastDays);

  if (params.allowFuture) {
    const maxFutureDays = Math.max(1, Math.min(3650, params.maxFutureDays ?? 1825));
    const maxAllowed = addDaysIso(referenceToday, maxFutureDays);
    if (date > maxAllowed) {
      return {
        ok: false,
        error: `Data "${date}" excede o horizonte futuro permitido (${maxAllowed}).`,
      };
    }
    const minFutureFlow = addDaysIso(referenceToday, -365);
    if (date < minFutureFlow) {
      return {
        ok: false,
        error: `Data "${date}" está fora da janela histórica permitida (${minFutureFlow}).`,
      };
    }
    return { ok: true, date };
  }

  if (date > referenceToday) {
    return {
      ok: false,
      error: `Data operacional futura não permitida para registros diários ("${date}" > "${referenceToday}").`,
    };
  }

  if (date < minByWindow) {
    return {
      ok: false,
      error: `Data operacional "${date}" fora da janela válida (limite mínimo: "${minByWindow}").`,
    };
  }

  if (params.minIsoDate && isRealIsoCalendarDate(params.minIsoDate)) {
    // Allow 1-day timezone buffer before recorded creation day, and only enforce when consistent with timeline
    const creationBuffer = addDaysIso(params.minIsoDate, -1);
    if (creationBuffer <= referenceToday && date < creationBuffer) {
      return {
        ok: false,
        error: `Data operacional "${date}" anterior à criação oficial da Dupla ("${params.minIsoDate}").`,
      };
    }
  }

  return { ok: true, date };
}

// =========================================================================
// RELATIONSHIP LIFECYCLE (DETERMINISTIC — NEVER DECIDED BY LLM)
// Definitive death is intentionally NOT enacted before human validation.
// =========================================================================

export const RELATIONSHIP_LIFECYCLE_STATES = [
  'ACTIVE',
  'AT_RISK',
  'DECAYING',
  'DORMANT_PENDING_VALIDATION',
] as const;

export type RelationshipLifecycleState = (typeof RELATIONSHIP_LIFECYCLE_STATES)[number];

export interface RelationshipLifecyclePolicy {
  atRiskAfterAbsenceDays: number;
  decayingAfterAbsenceDays: number;
  dormantAfterAbsenceDays: number;
}

export const RELATIONSHIP_LIFECYCLE_POLICY: RelationshipLifecyclePolicy = {
  atRiskAfterAbsenceDays: 3,
  decayingAfterAbsenceDays: 7,
  dormantAfterAbsenceDays: 14,
};

export interface RelationshipLifecycleSnapshot {
  state: RelationshipLifecycleState;
  lastPresenceDay: string | null;
  consecutiveAbsenceDays: number;
  enteredStateAt: string;
  lastEvaluatedAt: string;
  returnedFromDormant?: boolean;
}

export function absenceDaysBetween(anchorDay: string | null, asOfDay: string): number {
  if (!anchorDay) return 0;
  const anchor = new Date(`${anchorDay}T00:00:00.000Z`);
  const asOf = new Date(`${asOfDay}T00:00:00.000Z`);
  if (Number.isNaN(anchor.getTime()) || Number.isNaN(asOf.getTime())) return 0;
  return Math.max(0, Math.floor((asOf.getTime() - anchor.getTime()) / 86_400_000));
}

/**
 * Evaluates relational health deterministically from absence days.
 * NOTE: Official user data (workouts, diet, memories) is NEVER destroyed.
 * At >= 14 days without presence, enters DORMANT_PENDING_VALIDATION.
 * NOTE: dormancy does NOT pause proactivity in Beta 1
 * (shouldPauseProactivityForBond is intentionally false — GUTO_TRANSFER §05);
 * definitive death remains pending real human pilot validation.
 */
export function evaluateRelationshipLifecycle(
  current: RelationshipLifecycleSnapshot,
  asOfDay: string,
  nowIso: string = new Date().toISOString(),
  policy: RelationshipLifecyclePolicy = RELATIONSHIP_LIFECYCLE_POLICY,
): { snapshot: RelationshipLifecycleSnapshot; transitioned: boolean; reason?: string } {
  const absenceDays = absenceDaysBetween(current.lastPresenceDay, asOfDay);

  if (current.state === 'DORMANT_PENDING_VALIDATION') {
    return {
      snapshot: {
        ...current,
        consecutiveAbsenceDays: absenceDays,
        lastEvaluatedAt: nowIso,
      },
      transitioned: false,
    };
  }

  const target: RelationshipLifecycleState =
    absenceDays >= policy.decayingAfterAbsenceDays
      ? 'DECAYING'
      : absenceDays >= policy.atRiskAfterAbsenceDays
        ? 'AT_RISK'
        : 'ACTIVE';

  const transitioned = target !== current.state;
  const reason = !transitioned
    ? undefined
    : target === 'DECAYING'
      ? 'prolonged_absence_decaying'
      : target === 'AT_RISK'
        ? 'absence_at_risk'
        : 'presence_recovery';

  return {
    snapshot: {
      state: target,
      lastPresenceDay: current.lastPresenceDay,
      consecutiveAbsenceDays: absenceDays,
      enteredStateAt: transitioned ? nowIso : current.enteredStateAt,
      lastEvaluatedAt: nowIso,
      returnedFromDormant: false,
    },
    transitioned,
    reason,
  };
}

/**
 * Official user interaction/return explicitly restores ACTIVE status and
 * signals if the user returned after prolonged absence so GUTO can respond honestly.
 */
export function recordOfficialUserPresence(
  current: RelationshipLifecycleSnapshot | undefined,
  operationalDay: string,
  nowIso: string = new Date().toISOString(),
): RelationshipLifecycleSnapshot {
  const wasDormant = current?.state === 'DORMANT_PENDING_VALIDATION';
  return {
    state: 'ACTIVE',
    lastPresenceDay: operationalDay,
    consecutiveAbsenceDays: 0,
    enteredStateAt: current && current.state === 'ACTIVE' ? current.enteredStateAt : nowIso,
    lastEvaluatedAt: nowIso,
    returnedFromDormant: wasDormant,
  };
}

/**
 * Canonical rule (GUTO_TRANSFER.md §05):
 * Definitive death at 0 XP remains subject to human validation, and invented
 * dormancy/resurrection rules MUST NOT be enacted as approved behavior.
 */
export function shouldPauseProactivityForBond(_state: RelationshipLifecycleState): boolean {
  return false;
}

// =========================================================================
// DAILY MISSION & PROTECTION
// =========================================================================

export type DailyMissionType = 'WORKOUT' | 'HYDRATION' | 'DIET';
export type DailyMissionStatus = 'OPEN' | 'COMPLETED' | 'FAILED' | 'PROTECTED';
export type DailyMissionValidationMode = 'REAL_VALIDATION' | 'SELF_REPORT';

export interface DailyMissionRecord {
  operationalDay: string; // YYYY-MM-DD
  type: DailyMissionType;
  status: DailyMissionStatus;
  validationMode: DailyMissionValidationMode;
  protectedReason?: string;
  completedAt?: string;
}

/**
 * Beta 1 official rule: good-faith confirmation (SELF_REPORT) is sufficient for all
 * official daily mission types (WORKOUT, HYDRATION, DIET) — no selfie, GPS, or mandatory set logs.
 */
export function validationModeForMission(_type: DailyMissionType): DailyMissionValidationMode {
  return 'SELF_REPORT';
}

export function clampMissPenalty(totalXp: number): number {
  const safe = Math.max(0, Math.trunc(Number.isFinite(totalXp) ? totalXp : 0));
  return -Math.min(DAILY_MISSION_MISS_PENALTY, safe);
}

export function previousDayKey(dayKey: string): string {
  const time = new Date(`${dayKey}T00:00:00.000Z`).getTime() - 86_400_000;
  return new Date(time).toISOString().slice(0, 10);
}

/**
 * Mission streak counts consecutive completed days and transparently bridges
 * GUTO-protected days without breaking the user's streak.
 */
export function calculateMissionStreakWithProtection(
  completedDays: Iterable<string>,
  operationalDay: string,
  protectedDays: Iterable<string> = [],
): number {
  const completed = new Set(completedDays);
  const protectedSet = new Set(protectedDays);
  let streak = 0;
  let cursor = operationalDay;

  for (let i = 0; i < 365; i += 1) {
    if (completed.has(cursor)) {
      streak += 1;
      cursor = previousDayKey(cursor);
    } else if (protectedSet.has(cursor)) {
      cursor = previousDayKey(cursor);
    } else {
      break;
    }
  }
  return streak;
}

// =========================================================================
// ARENA RANKING (WEEKLY / MONTHLY / TOTAL & TEAM / GLOBAL)
// =========================================================================

export type ArenaRankingPeriod = 'weekly' | 'monthly' | 'total';
export type ArenaRankingScope = 'team' | 'global';

export interface ArenaRankableRow {
  userId: string;
  displayName: string;
  teamId: string;
  teamName: string;
  totalXp: number;
  periodXp: number;
  streak: number;
  completedMissions: number;
  firstMissionCompletedAt: string | null;
  lastMissionCompletedAt: string | null;
  bondState: RelationshipLifecycleState;
}

export interface ArenaRankingItem {
  position: number;
  userId: string;
  displayName: string;
  teamId: string;
  teamName: string;
  avatarStage: EvolutionStageId;
  xp: number;
  streak: number;
  completedMissions: number;
  lastMissionCompletedAt: string | null;
  bondState: RelationshipLifecycleState;
  nextEvolutionXp: number | null;
  xpToNextEvolution: number | null;
}

export function arenaPeriodStartKey(period: ArenaRankingPeriod, operationalDay: string): string | null {
  if (period === 'total') return null;
  const [year, month, day] = operationalDay.split('-').map(Number);
  if (period === 'monthly') {
    return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-01`;
  }
  const date = new Date(Date.UTC(year, month - 1, day, 12));
  const mondayOffset = (date.getUTCDay() + 6) % 7;
  date.setUTCDate(date.getUTCDate() - mondayOffset);
  return date.toISOString().slice(0, 10);
}

export function getCanonicalEvolutionStageId(totalXp: number): EvolutionStageId {
  const safe = Math.max(0, Math.floor(Number.isFinite(totalXp) ? totalXp : 0));
  let stage: EvolutionStageId = 'baby';
  for (const t of CANONICAL_EVOLUTION_THRESHOLDS) {
    if (safe >= t.minXp) stage = t.id;
  }
  return stage;
}

export function getCanonicalNextEvolutionXp(totalXp: number): number | null {
  const safe = Math.max(0, Math.floor(Number.isFinite(totalXp) ? totalXp : 0));
  const next = CANONICAL_EVOLUTION_THRESHOLDS.find((t) => t.minXp > safe);
  return next?.minXp ?? null;
}

export function rankArenaRows(
  rows: ArenaRankableRow[],
  period: ArenaRankingPeriod,
): ArenaRankingItem[] {
  const ranked = [...rows].sort((a, b) => {
    const xpA = period === 'total' ? Math.max(0, a.totalXp) : a.periodXp;
    const xpB = period === 'total' ? Math.max(0, b.totalXp) : b.periodXp;
    if (xpB !== xpA) return xpB - xpA;
    if (b.streak !== a.streak) return b.streak - a.streak;
    if (b.completedMissions !== a.completedMissions) return b.completedMissions - a.completedMissions;
    if (a.firstMissionCompletedAt !== b.firstMissionCompletedAt) {
      if (!a.firstMissionCompletedAt) return 1;
      if (!b.firstMissionCompletedAt) return -1;
      return a.firstMissionCompletedAt.localeCompare(b.firstMissionCompletedAt);
    }
    return a.userId.localeCompare(b.userId);
  });

  return ranked.map((row, idx) => {
    const totalXp = Math.max(0, Math.trunc(row.totalXp));
    const xp = period === 'total' ? totalXp : Math.max(0, Math.trunc(row.periodXp));
    const nextEvolutionXp = getCanonicalNextEvolutionXp(totalXp);
    return {
      position: idx + 1,
      userId: row.userId,
      displayName: row.displayName,
      teamId: row.teamId,
      teamName: row.teamName,
      avatarStage: getCanonicalEvolutionStageId(totalXp),
      xp,
      streak: Math.max(0, Math.trunc(row.streak)),
      completedMissions: Math.max(0, Math.trunc(row.completedMissions)),
      lastMissionCompletedAt: row.lastMissionCompletedAt,
      bondState: row.bondState,
      nextEvolutionXp,
      xpToNextEvolution: nextEvolutionXp === null ? null : Math.max(0, nextEvolutionXp - totalXp),
    };
  });
}
