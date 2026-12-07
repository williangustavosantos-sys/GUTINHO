import type { AppLanguage } from './guto-types';

/**
 * Deterministic Double Progression, Difficulty Policy & Pain Safety Engine.
 * Ported and unified from canonical GUTO training science modules:
 * - beta1-progression.ts (double progression + technique exclusion)
 * - difficulty-policy.ts (FACIL | BOA | PESADA | DOR + 3x training-caused PESADA rule)
 * - session-learning.ts + pain-safety.ts (OBSERVED vs USER_DECLARED pain branch)
 */

export type TechniqueType = 'STRAIGHT_SET' | 'SUPERSET' | 'DROP_SET' | 'REST_PAUSE';
export type DifficultyLabel = 'FACIL' | 'BOA' | 'PESADA' | 'DOR';
export type DifficultyCause = 'training' | 'user_state' | null;
export type ProgressionDecisionKind = 'PROGRESS' | 'MAINTAIN' | 'REGRESS' | 'PAIN_SAFETY_HOLD';

export interface SetExecutionRecord {
  setNumber: number;
  loadKg: number;
  reps: number;
  techniqueType: TechniqueType;
  completed: boolean;
}

export interface ExerciseExecutionFeedback {
  date: string; // YYYY-MM-DD
  exerciseId: string;
  exerciseName: string;
  repRangeLow: number;
  repRangeHigh: number;
  sets: SetExecutionRecord[];
  difficulty: DifficultyLabel;
  cause: DifficultyCause;
  pain: boolean;
  painRegion?: string;
}

export interface DoubleProgressionResult {
  decision: ProgressionDecisionKind;
  reasonCode: string;
  currentWorkingLoadKg: number;
  recommendedNextLoadKg: number;
  recommendedRepTarget: string;
  prescribedWorkingSetCount: number;
  evidenceSetCount: number;
  excludedExtensionSets: number;
  explanation: string;
}

const EXTENSION_TECHNIQUES = new Set<TechniqueType>(['DROP_SET', 'REST_PAUSE']);

/**
 * Rounds loads to realistic gym plate/dumbbell increments:
 * <= 20 kg -> 1 kg steps; > 20 kg -> 2.5 kg steps.
 */
export function roundToGymIncrement(loadKg: number): number {
  if (!Number.isFinite(loadKg) || loadKg <= 0) return 0;
  if (loadKg <= 20) return Math.max(1, Math.round(loadKg));
  return Math.max(2.5, Math.round(loadKg / 2.5) * 2.5);
}

export function reducedWorkingLoadKg(currentKg: number, pctReduction = 0.1): number {
  if (!Number.isFinite(currentKg) || currentKg <= 0) return 0;
  return roundToGymIncrement(currentKg * (1 - pctReduction));
}

export function increasedWorkingLoadKg(currentKg: number, isLowerBody = false): number {
  if (!Number.isFinite(currentKg) || currentKg <= 0) return 2;
  const pct = isLowerBody ? 0.05 : 0.04;
  const minStep = currentKg <= 20 ? 1 : 2.5;
  const raw = Math.max(currentKg + minStep, currentKg * (1 + pct));
  return roundToGymIncrement(raw);
}

/**
 * Canonical Difficulty Policy (difficulty-policy.ts):
 * - DOR -> SAFETY (never progress, requires pain review)
 * - FACIL | BOA -> NO_CHANGE (normal progression eligible)
 * - PESADA caused by 'user_state' (bad sleep, stress) -> NO_CHANGE (do NOT slash official loads!)
 * - PESADA caused by 'training' with < 3 consecutive hard sessions -> INVESTIGATE
 * - PESADA caused by 'training' with >= 3 consecutive hard sessions -> ADAPT (deload/regress 10%)
 */
export function evaluateDifficultyPolicy(input: {
  difficulty: DifficultyLabel;
  cause: DifficultyCause;
  consecutiveTrainingHardSessions: number;
}): 'SAFETY' | 'NO_CHANGE' | 'INVESTIGATE' | 'ADAPT_REDUCE' {
  if (input.difficulty === 'DOR') return 'SAFETY';
  if (input.difficulty === 'FACIL' || input.difficulty === 'BOA') return 'NO_CHANGE';
  // PESADA
  if (input.cause === 'user_state') return 'NO_CHANGE';
  if (input.cause === 'training' && input.consecutiveTrainingHardSessions >= 3) {
    return 'ADAPT_REDUCE';
  }
  return 'INVESTIGATE';
}

/**
 * Deterministic Double Progression evaluator for an exercise based on real set history.
 * - Extension sets (DROP_SET / REST_PAUSE) are NEVER counted as progression evidence.
 * - Any pain signal (OBSERVED in execution OR USER_DECLARED) immediately locks progression.
 * - Progresses load ONLY when ALL prescribed working sets are completed AND every one reaches >= repRangeHigh cleanly.
 * - Incomplete volume (e.g., 1 of 3 prescribed sets completed) ALWAYS returns MAINTAIN (never false progression).
 * - Regresses load ONLY on >= 3 consecutive training-caused PESADA sessions OR repeated failure below repRangeLow.
 */
export function evaluateDoubleProgression(params: {
  latest: ExerciseExecutionFeedback;
  priorHistoryForExercise?: readonly ExerciseExecutionFeedback[];
  isLowerBody?: boolean;
  userDeclaredActivePain?: boolean;
  prescribedWorkingSetsCount?: number;
}): DoubleProgressionResult {
  const {
    latest,
    priorHistoryForExercise = [],
    isLowerBody = false,
    userDeclaredActivePain = false,
  } = params;

  const prescribedWorkingSets = latest.sets.filter(
    (s) => !EXTENSION_TECHNIQUES.has(s.techniqueType),
  );
  const eligibleSets = prescribedWorkingSets.filter((s) => s.completed);
  const prescribedWorkingSetCount = Math.max(
    prescribedWorkingSets.length,
    params.prescribedWorkingSetsCount ?? 0,
  );
  const excludedExtensionSets = latest.sets.filter((s) =>
    EXTENSION_TECHNIQUES.has(s.techniqueType),
  ).length;

  const workingLoad =
    eligibleSets.length > 0
      ? Math.max(...eligibleSets.map((s) => s.loadKg))
      : Math.max(0, ...latest.sets.map((s) => s.loadKg));

  // 1. Pain safety branch (OBSERVED or USER_DECLARED) ALWAYS blocks progression
  if (latest.pain || latest.difficulty === 'DOR' || userDeclaredActivePain) {
    return {
      decision: 'PAIN_SAFETY_HOLD',
      reasonCode: 'PAIN_SAFETY_BRANCH',
      currentWorkingLoadKg: workingLoad,
      recommendedNextLoadKg: workingLoad,
      recommendedRepTarget: `${latest.repRangeLow}-${latest.repRangeHigh}`,
      prescribedWorkingSetCount,
      evidenceSetCount: eligibleSets.length,
      excludedExtensionSets,
      explanation:
        'Progressão bloqueada por segurança devido a relato ou sinal de dor. Revisar movimento/substituição antes de aumentar carga.',
    };
  }

  if (eligibleSets.length === 0) {
    return {
      decision: 'MAINTAIN',
      reasonCode: 'INSUFFICIENT_STRAIGHT_SET_EVIDENCE',
      currentWorkingLoadKg: workingLoad,
      recommendedNextLoadKg: workingLoad,
      recommendedRepTarget: `${latest.repRangeLow}-${latest.repRangeHigh}`,
      prescribedWorkingSetCount,
      evidenceSetCount: 0,
      excludedExtensionSets,
      explanation: 'Nenhuma série regular concluída para basear progressão; manter carga atual.',
    };
  }

  // Guard: weightKg === 0 (ajuste manual pendente / sem carga numérica definida) NUNCA vira referência de carga futura!
  if (workingLoad <= 0) {
    return {
      decision: 'MAINTAIN',
      reasonCode: 'UNDEFINED_NUMERIC_LOAD',
      currentWorkingLoadKg: 0,
      recommendedNextLoadKg: 0,
      recommendedRepTarget: `${latest.repRangeLow}-${latest.repRangeHigh}`,
      prescribedWorkingSetCount,
      evidenceSetCount: eligibleSets.length,
      excludedExtensionSets,
      explanation:
        'Sessão sem carga numérica definida (ajuste manual pendente ou peso corporal): nenhuma carga automática foi promovida a referência futura.',
    };
  }

  // Count consecutive PESADA sessions caused by training (including latest)
  let consecutiveTrainingHard = 0;
  const timeline = [latest, ...priorHistoryForExercise];
  for (const entry of timeline) {
    if (entry.difficulty === 'PESADA' && entry.cause === 'training') {
      consecutiveTrainingHard += 1;
    } else {
      break;
    }
  }

  const diffAction = evaluateDifficultyPolicy({
    difficulty: latest.difficulty,
    cause: latest.cause,
    consecutiveTrainingHardSessions: consecutiveTrainingHard,
  });

  if (diffAction === 'ADAPT_REDUCE') {
    const nextLoad = reducedWorkingLoadKg(workingLoad, 0.1);
    return {
      decision: 'REGRESS',
      reasonCode: 'THREE_CONSECUTIVE_TRAINING_HARD_SESSIONS',
      currentWorkingLoadKg: workingLoad,
      recommendedNextLoadKg: nextLoad,
      recommendedRepTarget: `${latest.repRangeLow}-${latest.repRangeHigh}`,
      prescribedWorkingSetCount,
      evidenceSetCount: eligibleSets.length,
      excludedExtensionSets,
      explanation: `3 sessões consecutivas pesadas por causa do treino (${workingLoad} kg). Redução determinística de ~10% para ${nextLoad} kg para recuperar qualidade técnica.`,
    };
  }

  // Guard: Incomplete prescribed volume NEVER triggers progression!
  if (prescribedWorkingSetCount > 0 && eligibleSets.length < prescribedWorkingSetCount) {
    return {
      decision: 'MAINTAIN',
      reasonCode: 'INCOMPLETE_PRESCRIBED_VOLUME',
      currentWorkingLoadKg: workingLoad,
      recommendedNextLoadKg: workingLoad,
      recommendedRepTarget: `${latest.repRangeLow}-${latest.repRangeHigh}`,
      prescribedWorkingSetCount,
      evidenceSetCount: eligibleSets.length,
      excludedExtensionSets,
      explanation: `Execução incompleta: apenas ${eligibleSets.length} de ${prescribedWorkingSetCount} séries prescritas foram concluídas. Carga mantida em ${workingLoad} kg até completar todo o volume prescrito.`,
    };
  }

  // Check if ALL prescribed working sets were completed AND hit the top of the rep range
  const allHitTop = eligibleSets.every((s) => s.reps >= latest.repRangeHigh);
  const anyBelowFloor = eligibleSets.some((s) => s.reps < latest.repRangeLow);

  if (allHitTop && (latest.difficulty === 'FACIL' || latest.difficulty === 'BOA')) {
    const nextLoad = increasedWorkingLoadKg(workingLoad, isLowerBody);
    return {
      decision: 'PROGRESS',
      reasonCode: 'DOUBLE_PROGRESSION_TOP_RANGE_REACHED',
      currentWorkingLoadKg: workingLoad,
      recommendedNextLoadKg: nextLoad,
      recommendedRepTarget: `${latest.repRangeLow}-${latest.repRangeHigh}`,
      prescribedWorkingSetCount,
      evidenceSetCount: eligibleSets.length,
      excludedExtensionSets,
      explanation: `Todas as ${eligibleSets.length}/${prescribedWorkingSetCount} séries prescritas atingiram ${latest.repRangeHigh}+ reps com percepção ${latest.difficulty}. Progressão dupla de ${workingLoad} kg para ${nextLoad} kg buscando ${latest.repRangeLow} reps na próxima sessão.`,
    };
  }

  if (anyBelowFloor && latest.cause !== 'user_state') {
    // Check if previous session ALSO fell below floor -> regress
    const prev = priorHistoryForExercise[0];
    const prevBelowFloor = prev
      ? prev.sets
          .filter((s) => s.completed && !EXTENSION_TECHNIQUES.has(s.techniqueType))
          .some((s) => s.reps < prev.repRangeLow)
      : false;
    if (prevBelowFloor) {
      const nextLoad = reducedWorkingLoadKg(workingLoad, 0.08);
      return {
        decision: 'REGRESS',
        reasonCode: 'REPEATED_BELOW_REP_FLOOR',
        currentWorkingLoadKg: workingLoad,
        recommendedNextLoadKg: nextLoad,
        recommendedRepTarget: `${latest.repRangeLow}-${latest.repRangeHigh}`,
        prescribedWorkingSetCount,
        evidenceSetCount: eligibleSets.length,
        excludedExtensionSets,
        explanation: `Duas sessões seguidas abaixo do piso de ${latest.repRangeLow} reps. Ajuste técnico de ${workingLoad} kg para ${nextLoad} kg.`,
      };
    }
  }

  return {
    decision: 'MAINTAIN',
    reasonCode:
      diffAction === 'INVESTIGATE'
        ? 'HARD_SESSION_NEEDS_OBSERVATION'
        : 'CONSOLIDATING_REP_RANGE',
    currentWorkingLoadKg: workingLoad,
    recommendedNextLoadKg: workingLoad,
    recommendedRepTarget: `${latest.repRangeLow}-${latest.repRangeHigh}`,
    prescribedWorkingSetCount,
    evidenceSetCount: eligibleSets.length,
    excludedExtensionSets,
    explanation:
      latest.difficulty === 'PESADA' && latest.cause === 'user_state'
        ? `Sessão pesada por estado do dia (sono/cansaço) — carga de ${workingLoad} kg preservada sem regressão prematura.`
        : `Mantendo ${workingLoad} kg até consolidar ${latest.repRangeHigh} reps em todas as séries válidas.`,
  };
}

export function buildNextSessionLearningSummary(
  results: readonly DoubleProgressionResult[],
  language: AppLanguage = 'pt-BR',
): string {
  const progresses = results.filter((r) => r.decision === 'PROGRESS').length;
  const regresses = results.filter((r) => r.decision === 'REGRESS').length;
  const painHolds = results.filter((r) => r.decision === 'PAIN_SAFETY_HOLD').length;

  if (language === 'it-IT') {
    if (painHolds > 0) return `Sicurezza attiva: ${painHolds} esercizio/i in revisione dolore prima di aumentare i carichi.`;
    if (progresses > 0) return `${progresses} esercizio/i pronti a progredire di carico nella prossima sessione.`;
    if (regresses > 0) return `${regresses} esercizio/i calibrati al ribasso per preservare la tecnica.`;
    return 'Carichi consolidati nel range attuale di ripetizioni.';
  }
  if (language === 'en-US') {
    if (painHolds > 0) return `Safety hold active: ${painHolds} exercise(s) paused for pain review before progressing.`;
    if (progresses > 0) return `${progresses} exercise(s) ready to progress load on the next session.`;
    if (regresses > 0) return `${regresses} exercise(s) deloaded slightly to restore clean reps.`;
    return 'Working loads maintained while building toward the top of the rep range.';
  }
  if (painHolds > 0) {
    return `Trava de segurança ativa: ${painHolds} exercício(s) em revisão por dor antes de qualquer progressão.`;
  }
  if (progresses > 0) {
    return `${progresses} exercício(s) prontos para progredir carga na próxima sessão.`;
  }
  if (regresses > 0) {
    return `${regresses} exercício(s) ajustados para baixo para consolidar técnica e volume.`;
  }
  return 'Cargas mantidas enquanto consolida o topo da faixa de repetições.';
}
