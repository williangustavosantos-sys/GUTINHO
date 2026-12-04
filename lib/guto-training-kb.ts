import type { EquipmentType, FitnessObjective, MovementPattern } from './guto-types';

export interface ExerciseKnowledgeRecord {
  id: string;
  name: string;
  aliases: string[];
  primaryMuscle: string;
  secondaryMuscles: string[];
  movementPattern: MovementPattern;
  equipment: EquipmentType;
  objectives: FitnessObjective[];
  jointStress: Array<'ombro' | 'lombar' | 'joelho' | 'punho' | 'cotovelo'>;
  shoulderFriendly: boolean;
  loadRatioVsBarbell: number; // Approximate conversion factor vs primary barbell movement
  defaultRestSeconds: number;
  cue: string;
  demonstrativeNote: string;
}

/**
 * Base de conhecimento demonstrativa de biomecânica e equivalência de exercícios.
 * Identificada explicitamente como demonstrativa (não substitui prescrição individual de profissional de Educação Física).
 */
export const DEMONSTRATIVE_TRAINING_KB: ReadonlyArray<ExerciseKnowledgeRecord> = [
  {
    id: 'supino-reto-barra',
    name: 'Supino reto com barra',
    aliases: ['supino', 'supino reto', 'bench press', 'supino barra'],
    primaryMuscle: 'Peitoral',
    secondaryMuscles: ['Tríceps', 'Deltoide anterior'],
    movementPattern: 'horizontal_push',
    equipment: 'barra',
    objectives: ['hipertrofia', 'performance', 'recomposicao'],
    jointStress: ['ombro', 'punho'],
    shoulderFriendly: false,
    loadRatioVsBarbell: 1.0,
    defaultRestSeconds: 120,
    cue: 'Escápulas retraídas e descida controlada até a linha do esterno.',
    demonstrativeNote: 'Referência demonstrativa de empurrar horizontal com barra.',
  },
  {
    id: 'supino-halteres-neutro',
    name: 'Supino com halteres (pegada neutra)',
    aliases: ['supino halter', 'supino com halteres', 'dumbbell press', 'supino neutro'],
    primaryMuscle: 'Peitoral',
    secondaryMuscles: ['Tríceps', 'Deltoide anterior'],
    movementPattern: 'horizontal_push',
    equipment: 'halteres',
    objectives: ['hipertrofia', 'recomposicao', 'definicao', 'performance'],
    jointStress: [],
    shoulderFriendly: true,
    loadRatioVsBarbell: 0.36, // Peso por halter aproximado em relação à carga total da barra
    defaultRestSeconds: 90,
    cue: 'Cotovelos em 45° e pegada neutra para reduzir impacto anterior no ombro.',
    demonstrativeNote: 'Alternativa demonstrativa segura quando o banco de barra está ocupado ou há desconforto no ombro.',
  },
  {
    id: 'supino-maquina-convergente',
    name: 'Supino convergente na máquina',
    aliases: ['supino maquina', 'chest press', 'peitoral maquina'],
    primaryMuscle: 'Peitoral',
    secondaryMuscles: ['Tríceps', 'Deltoide anterior'],
    movementPattern: 'horizontal_push',
    equipment: 'maquina',
    objectives: ['hipertrofia', 'recomposicao', 'definicao'],
    jointStress: [],
    shoulderFriendly: true,
    loadRatioVsBarbell: 0.85,
    defaultRestSeconds: 90,
    cue: 'Ajuste o banco na linha média do peitoral e mantenha amplitude confortável.',
    demonstrativeNote: 'Alternativa demonstrativa guiada de alta estabilidade articular.',
  },
  {
    id: 'flexao-inclinada-controle',
    name: 'Flexão controlada no banco (ou solo)',
    aliases: ['flexao', 'push up', 'flexao de braco'],
    primaryMuscle: 'Peitoral',
    secondaryMuscles: ['Tríceps', 'Core'],
    movementPattern: 'horizontal_push',
    equipment: 'peso_corporal',
    objectives: ['recomposicao', 'definicao', 'performance'],
    jointStress: ['punho'],
    shoulderFriendly: true,
    loadRatioVsBarbell: 0,
    defaultRestSeconds: 60,
    cue: 'Corpo alinhado, cotovelos em 45° e pausa curta no fundo sem dor.',
    demonstrativeNote: 'Alternativa demonstrativa sem equipamento, útil em viagem ou academia lotada.',
  },
  {
    id: 'crucifixo-cabo-medio',
    name: 'Crossover / Press no cabo (altura média)',
    aliases: ['crossover', 'cabo peitoral', 'press cabo'],
    primaryMuscle: 'Peitoral',
    secondaryMuscles: ['Deltoide anterior', 'Core'],
    movementPattern: 'horizontal_push',
    equipment: 'cabo',
    objectives: ['hipertrofia', 'definicao'],
    jointStress: [],
    shoulderFriendly: true,
    loadRatioVsBarbell: 0.3,
    defaultRestSeconds: 75,
    cue: 'Tensão constante sem hiperextensão posterior do ombro.',
    demonstrativeNote: 'Alternativa demonstrativa com curva de resistência suave para ombros sensíveis.',
  },
  {
    id: 'remada-curvada-barra',
    name: 'Remada curvada pronada',
    aliases: ['remada curvada', 'barbell row', 'remada barra'],
    primaryMuscle: 'Costas',
    secondaryMuscles: ['Bíceps', 'Lombar'],
    movementPattern: 'horizontal_pull',
    equipment: 'barra',
    objectives: ['hipertrofia', 'performance', 'recomposicao'],
    jointStress: ['lombar'],
    shoulderFriendly: true,
    loadRatioVsBarbell: 1.0,
    defaultRestSeconds: 90,
    cue: 'Tronco firme sem balanço lombar e retração escapular completa.',
    demonstrativeNote: 'Referência demonstrativa de puxar horizontal livre.',
  },
  {
    id: 'remada-maquina-peito-apoiado',
    name: 'Remada máquina com peito apoiado',
    aliases: ['remada maquina', 'remada apoiada', 'chest supported row'],
    primaryMuscle: 'Costas',
    secondaryMuscles: ['Bíceps', 'Posterior de ombro'],
    movementPattern: 'horizontal_pull',
    equipment: 'maquina',
    objectives: ['hipertrofia', 'recomposicao', 'definicao'],
    jointStress: [],
    shoulderFriendly: true,
    loadRatioVsBarbell: 0.9,
    defaultRestSeconds: 75,
    cue: 'Peito colado no apoio protegendo lombar e foco total na contração dorsal.',
    demonstrativeNote: 'Alternativa demonstrativa que poupa a lombar e acelera montagem em sessões curtas.',
  },
  {
    id: 'remada-unilateral-halter',
    name: 'Remada unilateral com halter (serrote)',
    aliases: ['remada unilateral', 'serrote', 'remada halter'],
    primaryMuscle: 'Costas',
    secondaryMuscles: ['Bíceps', 'Core'],
    movementPattern: 'horizontal_pull',
    equipment: 'halteres',
    objectives: ['hipertrofia', 'recomposicao', 'performance'],
    jointStress: [],
    shoulderFriendly: true,
    loadRatioVsBarbell: 0.45,
    defaultRestSeconds: 75,
    cue: 'Puxe em direção ao quadril mantendo ombro longe da orelha.',
    demonstrativeNote: 'Alternativa demonstrativa versátil em qualquer academia.',
  },
  {
    id: 'desenvolvimento-halteres',
    name: 'Desenvolvimento com halteres',
    aliases: ['desenvolvimento', 'ombro halteres', 'shoulder press'],
    primaryMuscle: 'Ombros',
    secondaryMuscles: ['Tríceps'],
    movementPattern: 'vertical_push',
    equipment: 'halteres',
    objectives: ['hipertrofia', 'performance', 'recomposicao'],
    jointStress: ['ombro'],
    shoulderFriendly: false,
    loadRatioVsBarbell: 1.0,
    defaultRestSeconds: 90,
    cue: 'Plano escapular (30° à frente) evitando arqueamento lombar.',
    demonstrativeNote: 'Referência demonstrativa de empurrar vertical.',
  },
  {
    id: 'elevacao-lateral-cabo',
    name: 'Elevação lateral no plano escapular (leve/cabo)',
    aliases: ['elevacao lateral', 'lateral raise'],
    primaryMuscle: 'Ombros',
    secondaryMuscles: ['Trapézio'],
    movementPattern: 'vertical_push',
    equipment: 'cabo',
    objectives: ['hipertrofia', 'definicao', 'recomposicao'],
    jointStress: [],
    shoulderFriendly: true,
    loadRatioVsBarbell: 0.35,
    defaultRestSeconds: 60,
    cue: 'Eleve até a linha do ombro sem impacto subacromial, carga controlada.',
    demonstrativeNote: 'Alternativa demonstrativa de menor estresse articular quando há desconforto acima da cabeça.',
  },
  {
    id: 'puxada-frontal-neutra',
    name: 'Puxada frontal neutra',
    aliases: ['puxada', 'puxada frontal', 'lat pulldown'],
    primaryMuscle: 'Costas',
    secondaryMuscles: ['Bíceps'],
    movementPattern: 'vertical_pull',
    equipment: 'cabo',
    objectives: ['hipertrofia', 'recomposicao', 'definicao'],
    jointStress: [],
    shoulderFriendly: true,
    loadRatioVsBarbell: 1.0,
    defaultRestSeconds: 75,
    cue: 'Pegada neutra na largura dos ombros puxando cotovelos para baixo.',
    demonstrativeNote: 'Referência demonstrativa de puxar vertical amigável aos ombros.',
  },
  {
    id: 'barra-fixa-assistida',
    name: 'Barra fixa assistida (ou graviton)',
    aliases: ['barra fixa', 'graviton', 'pull up'],
    primaryMuscle: 'Costas',
    secondaryMuscles: ['Bíceps', 'Core'],
    movementPattern: 'vertical_pull',
    equipment: 'maquina',
    objectives: ['hipertrofia', 'performance'],
    jointStress: [],
    shoulderFriendly: true,
    loadRatioVsBarbell: 0.9,
    defaultRestSeconds: 90,
    cue: 'Subida controlada iniciando pela depressão escapular.',
    demonstrativeNote: 'Alternativa demonstrativa quando a polia alta está ocupada.',
  },
];

export function normalizeText(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
}

export function lookupExerciseInKb(query: string): ExerciseKnowledgeRecord | null {
  const norm = normalizeText(query);
  if (!norm) return null;

  for (const record of DEMONSTRATIVE_TRAINING_KB) {
    if (record.id === norm || normalizeText(record.name) === norm) {
      return record;
    }
  }
  for (const record of DEMONSTRATIVE_TRAINING_KB) {
    if (
      normalizeText(record.name).includes(norm) ||
      norm.includes(normalizeText(record.name)) ||
      record.aliases.some((alias) => norm.includes(normalizeText(alias)) || normalizeText(alias).includes(norm))
    ) {
      return record;
    }
  }
  return null;
}

export interface ExerciseAlternativeRecommendation {
  kbId: string;
  name: string;
  equipment: EquipmentType;
  primaryMuscle: string;
  movementPattern: MovementPattern;
  suggestedWeightKg: number | null;
  restSeconds: number;
  shoulderFriendly: boolean;
  compatibilityScore: number;
  rationale: string;
  demonstrativeDisclaimer: string;
}

export function extractLimitationFlags(limitationsText: string[]): Array<'ombro' | 'lombar' | 'punho'> {
  const limCombined = normalizeText(limitationsText.join(' '));
  const flags: Array<'ombro' | 'lombar' | 'punho'> = [];
  if (limCombined.includes('ombro') || limCombined.includes('shoulder') || limCombined.includes('spalla')) {
    flags.push('ombro');
  }
  if (limCombined.includes('lombar') || limCombined.includes('costas baixa') || limCombined.includes('lower back')) {
    flags.push('lombar');
  }
  if (limCombined.includes('punho') || limCombined.includes('pulso') || limCombined.includes('wrist')) {
    flags.push('punho');
  }
  return flags;
}

export interface SessionBiomechanicalRisk {
  exerciseId: string;
  exerciseName: string;
  conflictingJoints: string[];
  reason: string;
}

/**
 * Avalia TODA a sessão pendente frente às limitações ativas (não apenas o exercício ativo),
 * garantindo que ao adaptar Supino por dor no ombro o GUTO já enxergue também Desenvolvimento com halteres.
 */
export function scanSessionBiomechanicalRisks(
  exercises: Array<{ id: string; kbId?: string; name: string; sets: Array<{ completed: boolean }> }>,
  limitationsText: string[],
): SessionBiomechanicalRisk[] {
  const flags = extractLimitationFlags(limitationsText);
  if (flags.length === 0) return [];

  const risks: SessionBiomechanicalRisk[] = [];
  for (const ex of exercises) {
    const hasPendingSets = ex.sets.some((s) => !s.completed);
    if (!hasPendingSets) continue;
    const kb = lookupExerciseInKb(ex.kbId ?? ex.name);
    if (!kb) continue;

    const conflicts: string[] = [];
    if (flags.includes('ombro') && (!kb.shoulderFriendly || kb.jointStress.includes('ombro'))) {
      conflicts.push('ombro');
    }
    if (flags.includes('lombar') && kb.jointStress.includes('lombar')) {
      conflicts.push('lombar');
    }
    if (flags.includes('punho') && kb.jointStress.includes('punho')) {
      conflicts.push('punho');
    }

    if (conflicts.length > 0) {
      risks.push({
        exerciseId: ex.id,
        exerciseName: ex.name,
        conflictingJoints: conflicts,
        reason: `"${ex.name}" exige carga relevante em ${conflicts.join('/')} enquanto há limitação ativa.`,
      });
    }
  }
  return risks;
}

/**
 * Converte e valida a carga de substituição dentro de limites biomecânicos seguros.
 * Bloqueia cargas absurdas (ex: 999 kg) vindas do modelo ou de payload externo.
 */
export function computeSafeConvertedLoad(params: {
  sourceKb: ExerciseKnowledgeRecord | null;
  replacementKb: ExerciseKnowledgeRecord;
  currentWeightKg: number;
  hasPain: boolean;
  requestedWeightKg?: number;
}): { ok: boolean; weightKg: number; error?: string } {
  const MAX_SAFE_KG = 260;

  if (params.replacementKb.equipment === 'peso_corporal') {
    if (typeof params.requestedWeightKg === 'number' && params.requestedWeightKg > 40) {
      return {
        ok: false,
        weightKg: 0,
        error: `Carga ${params.requestedWeightKg} kg é insegura para exercício com peso corporal.`,
      };
    }
    return { ok: true, weightKg: 0 };
  }

  let baselineKg = Math.max(0, Math.round(params.currentWeightKg));
  if (
    baselineKg > 0 &&
    params.sourceKb &&
    params.sourceKb.loadRatioVsBarbell > 0 &&
    params.replacementKb.loadRatioVsBarbell > 0
  ) {
    const rawConverted =
      (baselineKg / params.sourceKb.loadRatioVsBarbell) * params.replacementKb.loadRatioVsBarbell;
    const painFactor = params.hasPain ? 0.85 : 1.0;
    baselineKg = Math.max(4, Math.round((rawConverted * painFactor) / 2) * 2);
  }

  if (typeof params.requestedWeightKg === 'number') {
    if (!Number.isFinite(params.requestedWeightKg) || params.requestedWeightKg < 0 || params.requestedWeightKg > MAX_SAFE_KG) {
      return {
        ok: false,
        weightKg: baselineKg,
        error: `Carga sugerida (${params.requestedWeightKg} kg) fora dos limites físicos seguros (0 a ${MAX_SAFE_KG} kg).`,
      };
    }
    if (baselineKg > 0) {
      const upperBound = Math.min(MAX_SAFE_KG, Math.max(baselineKg + 12, Math.round(baselineKg * 1.4)));
      if (params.requestedWeightKg > upperBound) {
        return {
          ok: false,
          weightKg: baselineKg,
          error: `Carga sugerida (${params.requestedWeightKg} kg) excede o teto seguro de conversão (${upperBound} kg) para "${params.replacementKb.name}".`,
        };
      }
    }
    return { ok: true, weightKg: Math.round(params.requestedWeightKg) };
  }

  return { ok: true, weightKg: Math.min(MAX_SAFE_KG, baselineKg) };
}

export function findCompatibleExerciseAlternatives(params: {
  sourceExerciseName: string;
  currentWeightKg?: number;
  objective?: FitnessObjective;
  unavailableEquipment?: EquipmentType[];
  limitationsText?: string[];
  maxResults?: number;
}): {
  sourceMatched: ExerciseKnowledgeRecord | null;
  alternatives: ExerciseAlternativeRecommendation[];
  activeLimitationFlags: string[];
} {
  const source = lookupExerciseInKb(params.sourceExerciseName);
  const unavailable = new Set(params.unavailableEquipment ?? []);
  const activeLimitationFlags = extractLimitationFlags(params.limitationsText ?? []);
  const hasShoulderPain = activeLimitationFlags.includes('ombro');
  const hasLowerBackPain = activeLimitationFlags.includes('lombar');
  const hasWristPain = activeLimitationFlags.includes('punho');

  const candidates = DEMONSTRATIVE_TRAINING_KB.filter((rec) => {
    if (source && rec.id === source.id) return false;
    if (unavailable.has(rec.equipment)) return false;
    if (source) {
      const samePattern = rec.movementPattern === source.movementPattern;
      const sameMuscle = normalizeText(rec.primaryMuscle) === normalizeText(source.primaryMuscle);
      if (!samePattern && !sameMuscle) return false;
    }
    if (hasShoulderPain && !rec.shoulderFriendly) return false;
    if (hasLowerBackPain && rec.jointStress.includes('lombar')) return false;
    if (hasWristPain && rec.jointStress.includes('punho')) return false;
    return true;
  });

  const scored = candidates
    .map((rec) => {
      let score = 60;
      if (source && rec.movementPattern === source.movementPattern) score += 25;
      if (params.objective && rec.objectives.includes(params.objective)) score += 10;
      if (hasShoulderPain && rec.shoulderFriendly) score += 12;
      if (rec.equipment === 'halteres' || rec.equipment === 'maquina') score += 5;

      let suggestedWeightKg: number | null = null;
      if (typeof params.currentWeightKg === 'number' && params.currentWeightKg > 0) {
        const conv = computeSafeConvertedLoad({
          sourceKb: source,
          replacementKb: rec,
          currentWeightKg: params.currentWeightKg,
          hasPain: activeLimitationFlags.length > 0,
        });
        suggestedWeightKg = rec.equipment === 'peso_corporal' ? 0 : conv.weightKg;
      }

      const reasons: string[] = [];
      if (source && rec.movementPattern === source.movementPattern) {
        reasons.push(`mesmo padrão motor (${rec.movementPattern})`);
      }
      reasons.push(`equipamento: ${rec.equipment}`);
      if (hasShoulderPain && rec.shoulderFriendly) {
        reasons.push('menor sobrecarga no ombro');
      }

      return {
        kbId: rec.id,
        name: rec.name,
        equipment: rec.equipment,
        primaryMuscle: rec.primaryMuscle,
        movementPattern: rec.movementPattern,
        suggestedWeightKg,
        restSeconds: rec.defaultRestSeconds,
        shoulderFriendly: rec.shoulderFriendly,
        compatibilityScore: Math.min(100, score),
        rationale: `${reasons.join(' · ')}. ${rec.cue}`,
        demonstrativeDisclaimer: rec.demonstrativeNote,
      };
    })
    .sort((a, b) => b.compatibilityScore - a.compatibilityScore)
    .slice(0, params.maxResults ?? 3);

  return {
    sourceMatched: source,
    alternatives: scored,
    activeLimitationFlags,
  };
}
