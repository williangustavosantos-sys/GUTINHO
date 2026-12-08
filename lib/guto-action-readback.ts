import type { GutoState, OfficialActionFieldChange } from './guto-types';
import { officialJourneyDate, type WorkoutHistoryRead } from './guto-turn-intents';

export function projectRecordedWorkout(state: GutoState, { on, includeDetails }: WorkoutHistoryRead) {
  const archived = (state.workoutHistory ?? []).filter((record) => record.status === 'concluido');
  const feedback = state.exerciseFeedbackHistory ?? [];
  const recordedSets = (item: typeof feedback[number]) => item.sets.filter((set) =>
    set.completed && Number.isFinite(set.reps) && set.reps > 0 && Number.isFinite(set.loadKg) && set.loadKg >= 0);
  const target = on === 'latest' ? [
    ...state.validatedWorkoutDates, ...archived.map((record) => record.date),
    ...feedback.filter((item) => recordedSets(item).length).map((item) => item.date),
  ].filter((date) => date <= state.activeDate).sort().at(-1) : officialJourneyDate(on);
  if (!target || target > state.activeDate) return { date: null, status: 'not_recorded' as const };
  const session = archived.find((record) => record.date === target);
  const completed = Boolean(session) || state.validatedWorkoutDates.includes(target);
  const title = session ? { title: session.title } : {};
  if (completed && !includeDetails) return { date: target, status: 'validated' as const, ...title };
  const byExercise = new Map(feedback.filter((item) => item.date === target)
    .map((item) => [JSON.stringify([item.sourceSessionId ?? null, item.exerciseId]), item]));
  const performed = [...byExercise.values()].flatMap((item) => {
    const sets = recordedSets(item).map(({ reps, loadKg }) => ({ reps, loadKg }));
    return sets.length ? [{ name: item.exerciseName, sets }] : [];
  });
  return {
    date: target,
    status: completed ? 'validated' as const : performed.length ? 'sets_logged' as const : 'not_recorded' as const,
    ...title,
    ...(includeDetails ? { exercises: performed } : {}),
  };
}

export const OFFICIAL_READBACK_TOOLS = new Set([
  'get_workout_context', 'get_weekly_plan', 'get_nutrition_plan', 'get_dupla_trajectory', 'query_memory_and_journey',
]);

export function canCompleteOfficialRead(tool: string, args: Record<string, unknown>, ok: boolean): boolean {
  return ok && args.completeWithReadback === true && OFFICIAL_READBACK_TOOLS.has(tool)
    && (tool !== 'query_memory_and_journey' || args.view === 'agenda');
}

type Row = { entityId: string; field: string; value: unknown };

export function officialActionRows(tool: string, state: GutoState): Row[] {
  const rows: Row[] = [];
  const put = (entityId: string, field: string, value: unknown) => rows.push({ entityId, field, value });
  const putList = (field: string, values: readonly { id: string }[]) =>
    values.forEach((value) => put(value.id, field, value));
  const food = () => {
    putList('foodRestriction', state.foodRestrictions ?? []);
    put('foodSafety', 'version', state.foodSafetyVersion ?? 0);
    put('foodSafety', 'readiness', state.safetyReadiness?.food ?? null);
    put('dietPlan', 'safetyBlocked', state.dietPlan.safetyBlocked ?? false);
  };
  switch (tool) {
    case 'cancel_or_reschedule_commitment':
    case 'resolve_commitment_status':
    case 'resolve_pending_proposal':
      putList('commitment', state.commitments);
      putList('proposal', state.proposals);
      break;
    case 'log_daily_intake':
      put(state.activeDate, 'waterMl', state.waterByDate[state.activeDate] ?? 0);
      putList('meal', state.meals);
      break;
    case 'record_operational_fact':
      putList('operationalFact', state.operationalFacts ?? []);
      put('physicalSafety', 'version', state.physicalSafetyVersion ?? 0);
      food();
      break;
    case 'resolve_food_restriction':
      food();
      break;
    case 'update_calibration_profile':
      food();
      put('calibration', 'profile', state.activation.calibration);
      put('physicalSafety', 'version', state.physicalSafetyVersion ?? 0);
      put('physicalSafety', 'readiness', state.safetyReadiness?.physical ?? null);
      break;
    case 'adapt_today_workout':
      put(state.workout.id, 'workout', state.workout);
      break;
    case 'complete_official_mission':
    case 'complete_today_workout':
      for (const m of state.dailyMissions ?? []) put(m.operationalDay, 'mission', m);
      put(state.workout.id, 'workoutStatus', state.workout.status);
      put(state.activeDate, 'xp', state.xpTotal);
      break;
    case 'evaluate_exercise_progression':
      (state.exerciseFeedbackHistory ?? []).forEach((value, i) => put(`feedback:${value.sourceSessionId ?? value.date}:${value.exerciseId}:${i}`, 'exerciseFeedback', value));
      for (const [id, value] of Object.entries(state.learnedLoadsByExercise ?? {})) put(id, 'learnedLoad', value);
      break;
    case 'set_xp_protection':
      put('xpProtection', 'value', state.xpProtection);
      break;
    case 'record_relational_memory':
    case 'record_temporary_context':
      putList('memory', state.memories);
      break;
  }
  return rows;
}

export const actionFieldKey = (entityId: string, field: string) => JSON.stringify([entityId, field]);
function canonicalValue(value: unknown): string {
  return JSON.stringify(value ?? null, (_key, v: unknown) => {
    if (!v || typeof v !== 'object' || Array.isArray(v)) return v;
    const record = v as Record<string, unknown>;
    return Object.fromEntries(Object.keys(record).sort().map((key) => [key, record[key]]));
  });
}
export const sameActionValue = (x: unknown, y: unknown) => canonicalValue(x) === canonicalValue(y);

export function captureOfficialActionChanges(tool: string, before: GutoState, after: GutoState): OfficialActionFieldChange[] {
  const index = (s: GutoState) => new Map(officialActionRows(tool, s).map((r) => [actionFieldKey(r.entityId, r.field), r]));
  const a = index(before);
  const b = index(after);
  return [...new Set([...a.keys(), ...b.keys()])].flatMap((key) => {
    const l = a.get(key);
    const r = b.get(key);
    const before = l?.value ?? null;
    const after = r?.value ?? null;
    const row = r ?? l;
    if (!row || sameActionValue(before, after)) return [];
    return [{ entityId: row.entityId, field: row.field, before, after }];
  });
}
