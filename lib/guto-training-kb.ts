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
  kneeFriendly: boolean;
  loadRatioVsBarbell: number; // Approximate conversion factor vs primary barbell movement
  defaultRestSeconds: number;
  cue: string;
  demonstrativeNote: string;
}

/**
 * Base de conhecimento demonstrativa de biomecânica e equivalência de exercícios.
 * Cobre superiores, inferiores e core + aliases em PT-BR, IT-IT e EN-US.
 * Identificada explicitamente como demonstrativa — não substitui prescrição clínica individual.
 */
export const DEMONSTRATIVE_TRAINING_KB: ReadonlyArray<ExerciseKnowledgeRecord> = [
  // EMPURRAR HORIZONTAL
  {
    id: 'supino-reto-barra',
    name: 'Supino reto com barra',
    aliases: ['supino', 'supino reto', 'bench press', 'supino barra', 'panca piana', 'panca bilanciere'],
    primaryMuscle: 'Peitoral',
    secondaryMuscles: ['Tríceps', 'Deltoide anterior'],
    movementPattern: 'horizontal_push',
    equipment: 'barra',
    objectives: ['hipertrofia', 'performance', 'recomposicao'],
    jointStress: ['ombro', 'punho'],
    shoulderFriendly: false,
    kneeFriendly: true,
    loadRatioVsBarbell: 1.0,
    defaultRestSeconds: 120,
    cue: 'Escápulas retraídas e descida controlada até a linha do esterno.',
    demonstrativeNote: 'Referência demonstrativa de empurrar horizontal com barra.',
  },
  {
    id: 'supino-halteres-neutro',
    name: 'Supino com halteres (pegada neutra)',
    aliases: ['supino halter', 'supino com halteres', 'dumbbell press', 'supino neutro', 'panca manubri', 'spinte manubri'],
    primaryMuscle: 'Peitoral',
    secondaryMuscles: ['Tríceps', 'Deltoide anterior'],
    movementPattern: 'horizontal_push',
    equipment: 'halteres',
    objectives: ['hipertrofia', 'recomposicao', 'definicao', 'performance'],
    jointStress: [],
    shoulderFriendly: true,
    kneeFriendly: true,
    loadRatioVsBarbell: 0.36,
    defaultRestSeconds: 90,
    cue: 'Cotovelos em 45° e pegada neutra para reduzir impacto anterior no ombro.',
    demonstrativeNote: 'Alternativa demonstrativa segura quando o banco de barra está ocupado ou há desconforto no ombro.',
  },
  {
    id: 'supino-maquina-convergente',
    name: 'Supino convergente na máquina',
    aliases: ['supino maquina', 'chest press', 'peitoral maquina', 'chest press macchina'],
    primaryMuscle: 'Peitoral',
    secondaryMuscles: ['Tríceps', 'Deltoide anterior'],
    movementPattern: 'horizontal_push',
    equipment: 'maquina',
    objectives: ['hipertrofia', 'recomposicao', 'definicao'],
    jointStress: [],
    shoulderFriendly: true,
    kneeFriendly: true,
    loadRatioVsBarbell: 0.85,
    defaultRestSeconds: 90,
    cue: 'Ajuste o banco na linha média do peitoral e mantenha amplitude confortável.',
    demonstrativeNote: 'Alternativa demonstrativa guiada de alta estabilidade articular.',
  },
  {
    id: 'flexao-inclinada-controle',
    name: 'Flexão controlada no banco (ou solo)',
    aliases: ['flexao', 'push up', 'flexao de braco', 'piegamenti', 'flessioni'],
    primaryMuscle: 'Peitoral',
    secondaryMuscles: ['Tríceps', 'Core'],
    movementPattern: 'horizontal_push',
    equipment: 'peso_corporal',
    objectives: ['recomposicao', 'definicao', 'performance'],
    jointStress: ['punho'],
    shoulderFriendly: true,
    kneeFriendly: true,
    loadRatioVsBarbell: 0,
    defaultRestSeconds: 60,
    cue: 'Corpo alinhado, cotovelos em 45° e pausa curta no fundo sem dor.',
    demonstrativeNote: 'Alternativa demonstrativa sem equipamento, útil em casa ou viagem.',
  },
  {
    id: 'crucifixo-cabo-medio',
    name: 'Crossover / Press no cabo (altura média)',
    aliases: ['crossover', 'cabo peitoral', 'press cabo', 'croci ai cavi'],
    primaryMuscle: 'Peitoral',
    secondaryMuscles: ['Deltoide anterior', 'Core'],
    movementPattern: 'horizontal_push',
    equipment: 'cabo',
    objectives: ['hipertrofia', 'definicao'],
    jointStress: [],
    shoulderFriendly: true,
    kneeFriendly: true,
    loadRatioVsBarbell: 0.3,
    defaultRestSeconds: 75,
    cue: 'Tensão constante sem hiperextensão posterior do ombro.',
    demonstrativeNote: 'Alternativa demonstrativa com curva de resistência suave para ombros sensíveis.',
  },

  // PUXAR HORIZONTAL
  {
    id: 'remada-curvada-barra',
    name: 'Remada curvada pronada',
    aliases: ['remada curvada', 'barbell row', 'remada barra', 'rematore bilanciere', 'rematore'],
    primaryMuscle: 'Costas',
    secondaryMuscles: ['Bíceps', 'Lombar'],
    movementPattern: 'horizontal_pull',
    equipment: 'barra',
    objectives: ['hipertrofia', 'performance', 'recomposicao'],
    jointStress: ['lombar'],
    shoulderFriendly: true,
    kneeFriendly: true,
    loadRatioVsBarbell: 1.0,
    defaultRestSeconds: 90,
    cue: 'Tronco firme sem balanço lombar e retração escapular completa.',
    demonstrativeNote: 'Referência demonstrativa de puxar horizontal livre.',
  },
  {
    id: 'remada-maquina-peito-apoiado',
    name: 'Remada máquina com peito apoiado',
    aliases: ['remada maquina', 'remada apoiada', 'chest supported row', 'row machine', 'rematore con appoggio'],
    primaryMuscle: 'Costas',
    secondaryMuscles: ['Bíceps', 'Posterior de ombro'],
    movementPattern: 'horizontal_pull',
    equipment: 'maquina',
    objectives: ['hipertrofia', 'recomposicao', 'definicao'],
    jointStress: [],
    shoulderFriendly: true,
    kneeFriendly: true,
    loadRatioVsBarbell: 0.9,
    defaultRestSeconds: 75,
    cue: 'Peito colado no apoio protegendo lombar e foco total na contração dorsal.',
    demonstrativeNote: 'Alternativa demonstrativa que poupa a lombar e acelera montagem em sessões curtas.',
  },
  {
    id: 'remada-unilateral-halter',
    name: 'Remada unilateral com halter (serrote)',
    aliases: ['remada unilateral', 'serrote', 'remada halter', 'rematore manubrio', 'one arm row'],
    primaryMuscle: 'Costas',
    secondaryMuscles: ['Bíceps', 'Core'],
    movementPattern: 'horizontal_pull',
    equipment: 'halteres',
    objectives: ['hipertrofia', 'recomposicao', 'performance'],
    jointStress: [],
    shoulderFriendly: true,
    kneeFriendly: true,
    loadRatioVsBarbell: 0.45,
    defaultRestSeconds: 75,
    cue: 'Puxe em direção ao quadril mantendo ombro longe da orelha.',
    demonstrativeNote: 'Alternativa demonstrativa versátil em qualquer academia ou casa com halteres.',
  },

  // EMPURRAR VERTICAL
  {
    id: 'desenvolvimento-halteres',
    name: 'Desenvolvimento com halteres',
    aliases: ['desenvolvimento', 'ombro halteres', 'shoulder press', 'military press', 'spinte spalle', 'lento avanti'],
    primaryMuscle: 'Ombros',
    secondaryMuscles: ['Tríceps'],
    movementPattern: 'vertical_push',
    equipment: 'halteres',
    objectives: ['hipertrofia', 'performance', 'recomposicao'],
    jointStress: ['ombro'],
    shoulderFriendly: false,
    kneeFriendly: true,
    loadRatioVsBarbell: 1.0,
    defaultRestSeconds: 90,
    cue: 'Plano escapular (30° à frente) evitando arqueamento lombar.',
    demonstrativeNote: 'Referência demonstrativa de empurrar vertical.',
  },
  {
    id: 'elevacao-lateral-cabo',
    name: 'Elevação lateral no plano escapular (leve/cabo)',
    aliases: ['elevacao lateral', 'lateral raise', 'alzate laterali'],
    primaryMuscle: 'Ombros',
    secondaryMuscles: ['Trapézio'],
    movementPattern: 'vertical_push',
    equipment: 'cabo',
    objectives: ['hipertrofia', 'definicao', 'recomposicao'],
    jointStress: [],
    shoulderFriendly: true,
    kneeFriendly: true,
    loadRatioVsBarbell: 0.35,
    defaultRestSeconds: 60,
    cue: 'Eleve até a linha do ombro sem impacto subacromial, carga controlada.',
    demonstrativeNote: 'Alternativa demonstrativa de menor estresse articular quando há desconforto acima da cabeça.',
  },

  // PUXAR VERTICAL
  {
    id: 'puxada-frontal-neutra',
    name: 'Puxada frontal neutra',
    aliases: ['puxada', 'puxada frontal', 'lat pulldown', 'lat machine'],
    primaryMuscle: 'Costas',
    secondaryMuscles: ['Bíceps'],
    movementPattern: 'vertical_pull',
    equipment: 'cabo',
    objectives: ['hipertrofia', 'recomposicao', 'definicao'],
    jointStress: [],
    shoulderFriendly: true,
    kneeFriendly: true,
    loadRatioVsBarbell: 1.0,
    defaultRestSeconds: 75,
    cue: 'Pegada neutra na largura dos ombros puxando cotovelos para baixo.',
    demonstrativeNote: 'Referência demonstrativa de puxar vertical amigável aos ombros.',
  },
  {
    id: 'barra-fixa-assistida',
    name: 'Barra fixa assistida (ou graviton)',
    aliases: ['barra fixa', 'graviton', 'pull up', 'trazioni'],
    primaryMuscle: 'Costas',
    secondaryMuscles: ['Bíceps', 'Core'],
    movementPattern: 'vertical_pull',
    equipment: 'maquina',
    objectives: ['hipertrofia', 'performance'],
    jointStress: [],
    shoulderFriendly: true,
    kneeFriendly: true,
    loadRatioVsBarbell: 0.9,
    defaultRestSeconds: 90,
    cue: 'Subida controlada iniciando pela depressão escapular.',
    demonstrativeNote: 'Alternativa demonstrativa quando a polia alta está ocupada.',
  },

  // INFERIORES — DOMINANTE DE JOELHO
  {
    id: 'agachamento-livre',
    name: 'Agachamento livre com barra',
    aliases: ['agachamento', 'squat', 'back squat', 'agachamento barra', 'squat bilanciere'],
    primaryMuscle: 'Quadríceps',
    secondaryMuscles: ['Glúteos', 'Core', 'Lombar'],
    movementPattern: 'knee_dominant',
    equipment: 'barra',
    objectives: ['hipertrofia', 'performance', 'recomposicao'],
    jointStress: ['lombar', 'joelho'],
    shoulderFriendly: true,
    kneeFriendly: false,
    loadRatioVsBarbell: 1.0,
    defaultRestSeconds: 120,
    cue: 'Pés firmes, joelhos alinhados com a ponta dos pés e descida controlada.',
    demonstrativeNote: 'Referência demonstrativa de empurrar de membros inferiores.',
  },
  {
    id: 'leg-press-45',
    name: 'Leg Press 45° (amplitude controlada)',
    aliases: ['leg press', 'pressa', 'leg press 45'],
    primaryMuscle: 'Quadríceps',
    secondaryMuscles: ['Glúteos'],
    movementPattern: 'knee_dominant',
    equipment: 'maquina',
    objectives: ['hipertrofia', 'recomposicao', 'definicao'],
    jointStress: [],
    shoulderFriendly: true,
    kneeFriendly: true,
    loadRatioVsBarbell: 1.4,
    defaultRestSeconds: 90,
    cue: 'Lombar totalmente apoiada no encosto; não tire o quadril do banco no fundo.',
    demonstrativeNote: 'Alternativa guiada que poupa a lombar e permite ajuste confortável de joelho.',
  },
  {
    id: 'agachamento-goblet',
    name: 'Agachamento Goblet com halter',
    aliases: ['goblet', 'goblet squat', 'agachamento halter'],
    primaryMuscle: 'Quadríceps',
    secondaryMuscles: ['Glúteos', 'Core'],
    movementPattern: 'knee_dominant',
    equipment: 'halteres',
    objectives: ['hipertrofia', 'recomposicao', 'definicao', 'performance'],
    jointStress: [],
    shoulderFriendly: true,
    kneeFriendly: true,
    loadRatioVsBarbell: 0.35,
    defaultRestSeconds: 75,
    cue: 'Halter junto ao peito mantendo tronco ereto e cadência limpa.',
    demonstrativeNote: 'Excelente opção para casa, retomada ou proteção lombar.',
  },
  {
    id: 'agachamento-peso-corporal',
    name: 'Agachamento livre controlado (peso corporal)',
    aliases: ['air squat', 'agachamento livre sem peso', 'squat corpo libero'],
    primaryMuscle: 'Quadríceps',
    secondaryMuscles: ['Glúteos', 'Core'],
    movementPattern: 'knee_dominant',
    equipment: 'peso_corporal',
    objectives: ['recomposicao', 'definicao', 'performance'],
    jointStress: [],
    shoulderFriendly: true,
    kneeFriendly: true,
    loadRatioVsBarbell: 0,
    defaultRestSeconds: 60,
    cue: 'Desça com 2 segundos de controle sem deixar joelhos fecharem para dentro.',
    demonstrativeNote: 'Opção sem equipamento para casa ou viagem.',
  },

  // INFERIORES — DOBRADIÇA DE QUADRIL
  {
    id: 'stiff-halteres',
    name: 'Stiff / Terra Romeno com halteres',
    aliases: ['stiff', 'rdl', 'terra romeno', 'stacco rumeno', 'romanian deadlift'],
    primaryMuscle: 'Posteriores de coxa',
    secondaryMuscles: ['Glúteos', 'Lombar'],
    movementPattern: 'hip_hinge',
    equipment: 'halteres',
    objectives: ['hipertrofia', 'performance', 'recomposicao'],
    jointStress: ['lombar'],
    shoulderFriendly: true,
    kneeFriendly: true,
    loadRatioVsBarbell: 0.65,
    defaultRestSeconds: 90,
    cue: 'Quadril para trás mantendo coluna neutra e halteres próximos às coxas.',
    demonstrativeNote: 'Referência demonstrativa de cadeia posterior.',
  },
  {
    id: 'mesa-flexora',
    name: 'Mesa flexora (ou cadeira flexora)',
    aliases: ['mesa flexora', 'cadeira flexora', 'leg curl', 'flexora'],
    primaryMuscle: 'Posteriores de coxa',
    secondaryMuscles: ['Panturrilhas'],
    movementPattern: 'hip_hinge',
    equipment: 'maquina',
    objectives: ['hipertrofia', 'recomposicao', 'definicao'],
    jointStress: [],
    shoulderFriendly: true,
    kneeFriendly: true,
    loadRatioVsBarbell: 0.85,
    defaultRestSeconds: 75,
    cue: 'Quadril firme no apoio e volta controlada em 2 segundos.',
    demonstrativeNote: 'Alternativa guiada para posteriores sem sobrecarga lombar.',
  },
  {
    id: 'elevacao-pelvica',
    name: 'Elevação pélvica (Hip Thrust / Ponte glútea)',
    aliases: ['elevacao pelvica', 'hip thrust', 'ponte glutea', 'ponte glutei'],
    primaryMuscle: 'Glúteos',
    secondaryMuscles: ['Posteriores de coxa', 'Core'],
    movementPattern: 'hip_hinge',
    equipment: 'peso_corporal',
    objectives: ['hipertrofia', 'recomposicao', 'definicao'],
    jointStress: [],
    shoulderFriendly: true,
    kneeFriendly: true,
    loadRatioVsBarbell: 0,
    defaultRestSeconds: 60,
    cue: 'Contraia glúteos no topo sem hiperestender a lombar.',
    demonstrativeNote: 'Segura para joelhos e lombar; executável em academia ou em casa.',
  },

  // CORE / ESTABILIDADE
  {
    id: 'prancha-isometrica',
    name: 'Prancha frontal isométrica',
    aliases: ['prancha', 'plank', 'core', 'abdominal'],
    primaryMuscle: 'Core',
    secondaryMuscles: ['Glúteos', 'Ombros'],
    movementPattern: 'core_stability',
    equipment: 'peso_corporal',
    objectives: ['hipertrofia', 'recomposicao', 'definicao', 'performance'],
    jointStress: [],
    shoulderFriendly: true,
    kneeFriendly: true,
    loadRatioVsBarbell: 0,
    defaultRestSeconds: 45,
    cue: 'Costelas encaixadas, glúteos firmes e respiração constante sem afundar o quadril.',
    demonstrativeNote: 'Estabilidade central segura para praticamente qualquer ambiente.',
  },
  {
    id: 'pallof-press-cabo',
    name: 'Pallof Press no cabo (anti-rotação)',
    aliases: ['pallof', 'anti rotacao', 'core cabo'],
    primaryMuscle: 'Core',
    secondaryMuscles: ['Oblíquos'],
    movementPattern: 'core_stability',
    equipment: 'cabo',
    objectives: ['recomposicao', 'performance', 'definicao'],
    jointStress: [],
    shoulderFriendly: true,
    kneeFriendly: true,
    loadRatioVsBarbell: 0.25,
    defaultRestSeconds: 45,
    cue: 'Empurre o cabo à frente resistindo à rotação do tronco sem dor lombar.',
    demonstrativeNote: 'Proteção ativa de tronco para quem tem sensibilidade lombar.',
  },
  // PUXAR HORIZONTAL — PESO CORPORAL (ambientes sem equipamento, DOT-04)
  {
    id: 'remada-invertida-corporal',
    name: 'Remada invertida (mesa ou borda firme)',
    aliases: ['remada invertida', 'remada australiana', 'inverted row', 'rematore inverso', 'rematore australiano'],
    primaryMuscle: 'Costas',
    secondaryMuscles: ['Bíceps', 'Core'],
    movementPattern: 'horizontal_pull',
    equipment: 'peso_corporal',
    objectives: ['hipertrofia', 'recomposicao', 'definicao', 'performance'],
    jointStress: [],
    shoulderFriendly: true,
    kneeFriendly: true,
    loadRatioVsBarbell: 0,
    defaultRestSeconds: 60,
    cue: 'Corpo reto como uma prancha sob a mesa; puxe o peito até a borda mantendo os cotovelos próximos ao corpo.',
    demonstrativeNote: 'Puxada horizontal com o peso do corpo — alternativa sem equipamento para remadas com halter/barra.',
  },
  // EMPURRAR VERTICAL — PESO CORPORAL (ambientes sem equipamento, DOT-04)
  {
    id: 'flexao-pike-ombros',
    name: 'Flexão pike (ombros)',
    aliases: ['flexao pike', 'pike push up', 'pike push-up', 'piegamenti pike', 'flessione pike'],
    primaryMuscle: 'Ombros',
    secondaryMuscles: ['Tríceps', 'Peitoral'],
    movementPattern: 'vertical_push',
    equipment: 'peso_corporal',
    objectives: ['hipertrofia', 'recomposicao', 'definicao', 'performance'],
    jointStress: ['punho'],
    shoulderFriendly: false,
    kneeFriendly: true,
    loadRatioVsBarbell: 0,
    defaultRestSeconds: 60,
    cue: 'Quadril alto em V invertido e pés firmes; desça a cabeça entre as mãos com controle e empurre o chão.',
    demonstrativeNote: 'Empurrar vertical com o peso do corpo — alternativa sem equipamento para desenvolvimento/elevação lateral.',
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
  // Correspondencia parcial: vence a MAIS ESPECIFICA (maior trecho
  // casado), nao a primeira da lista. Sem isso, o alias generico
  // 'supino reto' do supino com barra engolia a consulta 'supino reto
  // com halteres' antes do alias especifico 'supino com halteres' do
  // registro de halteres — e a troca resolvia para o proprio exercicio
  // original (defeito exposto pela validacao estrutural do OpenGym
  // Coach, que recusa troca de um exercicio por ele mesmo).
  let best: ExerciseKnowledgeRecord | null = null;
  let bestLength = -1;
  for (const record of DEMONSTRATIVE_TRAINING_KB) {
    const candidates = [record.name, ...record.aliases].map(normalizeText);
    for (const candidate of candidates) {
      if (!candidate) continue;
      if (candidate.includes(norm) || norm.includes(candidate)) {
        if (candidate.length > bestLength) {
          best = record;
          bestLength = candidate.length;
        }
      }
    }
  }
  return best;
}

/**
 * Lookup ESTRITO na KB: so casa por id, nome ou alias EXATOS
 * (normalizados). Diferente de lookupExerciseInKb (parcial, para
 * busca livre), esta variante e a unica confiavel para IDENTIDADE —
 * resolucao parcial por substring ja atribuiu 'supino reto com
 * halteres' ao registro da barra pelo alias generico 'supino reto'.
 */
export function lookupExerciseInKbExact(query: string): ExerciseKnowledgeRecord | null {
  const norm = normalizeText(query);
  if (!norm) return null;
  for (const record of DEMONSTRATIVE_TRAINING_KB) {
    if (
      record.id === norm ||
      normalizeText(record.name) === norm ||
      record.aliases.some((alias) => normalizeText(alias) === norm)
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

export function extractLimitationFlags(
  limitationsText: string[],
): Array<'ombro' | 'lombar' | 'punho' | 'joelho'> {
  const limCombined = normalizeText(limitationsText.join(' '));
  const flags: Array<'ombro' | 'lombar' | 'punho' | 'joelho'> = [];
  if (limCombined.includes('ombro') || limCombined.includes('shoulder') || limCombined.includes('spalla')) {
    flags.push('ombro');
  }
  if (
    limCombined.includes('lombar') ||
    limCombined.includes('costas baixa') ||
    limCombined.includes('lower back') ||
    limCombined.includes('schiena') ||
    limCombined.includes('lombare')
  ) {
    flags.push('lombar');
  }
  if (
    limCombined.includes('punho') ||
    limCombined.includes('pulso') ||
    limCombined.includes('wrist') ||
    limCombined.includes('polso')
  ) {
    flags.push('punho');
  }
  if (
    limCombined.includes('joelho') ||
    limCombined.includes('knee') ||
    limCombined.includes('ginocchio') ||
    limCombined.includes('ginocchia')
  ) {
    flags.push('joelho');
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
 * garantindo que ao adaptar um movimento por dor o GUTO enxergue o restante da sessão.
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
    if (flags.includes('joelho') && (!kb.kneeFriendly || kb.jointStress.includes('joelho'))) {
      conflicts.push('joelho');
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
 * Valida a carga de substituição sem equiparar equipamentos diferentes nem aceitar
 * números inventados pelo modelo ou tetos genéricos como prescrição oficial.
 * - Peso corporal -> 0 kg.
 * - Troca entre equipamentos diferentes (ex.: halteres -> máquina, barra -> máquina):
 *   NÃO converte por razão fixa nem copia a carga original. Sem ajuste explicitamente
 *   confirmado, não grava carga numérica como prescrição (weightKg: 0 + loadRequiresManualAdjustment: true).
 * - Mesmo equipamento: preserva a carga original (com fator conservador se houver dor) e
 *   nunca permite que o modelo infle a carga acima da prescrição original.
 */
export function computeSafeConvertedLoad(params: {
  sourceKb: ExerciseKnowledgeRecord | null;
  replacementKb: ExerciseKnowledgeRecord;
  sourceEquipment?: EquipmentType;
  currentWeightKg: number;
  hasPain: boolean;
  requestedWeightKg?: number;
  explicitUserConfirmedLoad?: boolean;
}): {
  ok: boolean;
  weightKg: number;
  loadRequiresManualAdjustment?: boolean;
  error?: string;
} {
  const MAX_SAFE_KG = 260;
  const srcEquip = params.sourceEquipment ?? params.sourceKb?.equipment;
  const repEquip = params.replacementKb.equipment;

  if (repEquip === 'peso_corporal') {
    if (typeof params.requestedWeightKg === 'number' && params.requestedWeightKg > 40) {
      return {
        ok: false,
        weightKg: 0,
        error: `Carga ${params.requestedWeightKg} kg é insegura para exercício com peso corporal.`,
      };
    }
    return { ok: true, weightKg: 0 };
  }

  // Troca entre equipamentos diferentes: cargas não são equivalentes entre equipamentos
  // (ex.: halteres -> máquina). Não prescreve carga numérica automática nem aceita número do modelo.
  const isCrossEquipment = Boolean(srcEquip && repEquip && srcEquip !== repEquip);
  if (isCrossEquipment) {
    if (
      typeof params.requestedWeightKg === 'number' &&
      params.requestedWeightKg > 0 &&
      !params.explicitUserConfirmedLoad
    ) {
      return {
        ok: false,
        weightKg: 0,
        loadRequiresManualAdjustment: true,
        error: `Não é seguro prescrever ${params.requestedWeightKg} kg automaticamente na troca de equipamento (${srcEquip} → ${repEquip}). Aplique a troca sem carga numérica automática para ajuste confirmado na sessão ou revisão profissional.`,
      };
    }
    if (
      typeof params.requestedWeightKg === 'number' &&
      params.explicitUserConfirmedLoad
    ) {
      if (!Number.isFinite(params.requestedWeightKg) || params.requestedWeightKg < 0 || params.requestedWeightKg > MAX_SAFE_KG) {
        return {
          ok: false,
          weightKg: 0,
          error: `Carga informada (${params.requestedWeightKg} kg) fora dos limites físicos seguros (0 a ${MAX_SAFE_KG} kg).`,
        };
      }
      return { ok: true, weightKg: Math.round(params.requestedWeightKg), loadRequiresManualAdjustment: false };
    }
    return { ok: true, weightKg: 0, loadRequiresManualAdjustment: true };
  }

  // Mesmo equipamento com dor ativa: a redução de carga (ex.: -15%) NÃO autoriza por si só treinar com dor.
  // Exige esclarecimento, adaptação segura sem carga prescrita automática, pausa ou encaminhamento profissional.
  if (params.hasPain && !params.explicitUserConfirmedLoad) {
    if (typeof params.requestedWeightKg === 'number' && params.requestedWeightKg > 0) {
      return {
        ok: false,
        weightKg: 0,
        loadRequiresManualAdjustment: true,
        error:
          'Há dor ativa relatada: reduzir carga automaticamente não autoriza treinar com dor. Esclareça o relato, adapte sem carga numérica automática, pause ou encaminhe ao profissional.',
      };
    }
    return {
      ok: true,
      weightKg: 0,
      loadRequiresManualAdjustment: true,
    };
  }

  // Mesmo equipamento sem dor ativa: preserva a carga original sem inflar acima da prescrição.
  const baseOriginal = Math.max(0, Math.round(params.currentWeightKg));
  const baselineKg = baseOriginal;

  if (typeof params.requestedWeightKg === 'number') {
    if (!Number.isFinite(params.requestedWeightKg) || params.requestedWeightKg < 0 || params.requestedWeightKg > MAX_SAFE_KG) {
      return {
        ok: false,
        weightKg: baselineKg,
        error: `Carga sugerida (${params.requestedWeightKg} kg) fora dos limites físicos seguros (0 a ${MAX_SAFE_KG} kg).`,
      };
    }
    if (baseOriginal > 0 && params.requestedWeightKg > baseOriginal && !params.explicitUserConfirmedLoad) {
      return {
        ok: false,
        weightKg: baselineKg,
        error: `Carga sugerida (${params.requestedWeightKg} kg) excede a prescrição original (${baseOriginal} kg) sem confirmação explícita.`,
      };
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
  const hasKneePain = activeLimitationFlags.includes('joelho');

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
    if (hasKneePain && (!rec.kneeFriendly || rec.jointStress.includes('joelho'))) return false;
    return true;
  });

  const scored = candidates
    .map((rec) => {
      let score = 60;
      if (source && rec.movementPattern === source.movementPattern) score += 25;
      if (params.objective && rec.objectives.includes(params.objective)) score += 10;
      if (hasShoulderPain && rec.shoulderFriendly) score += 12;
      if (hasKneePain && rec.kneeFriendly) score += 12;
      if (rec.equipment === 'halteres' || rec.equipment === 'maquina') score += 5;

      let suggestedWeightKg: number | null = null;
      if (typeof params.currentWeightKg === 'number' && params.currentWeightKg > 0) {
        const conv = computeSafeConvertedLoad({
          sourceKb: source,
          replacementKb: rec,
          currentWeightKg: params.currentWeightKg,
          hasPain: activeLimitationFlags.length > 0,
        });
        suggestedWeightKg =
          rec.equipment === 'peso_corporal'
            ? 0
            : conv.loadRequiresManualAdjustment
              ? null
              : conv.weightKg;
      }

      const reasons: string[] = [];
      if (source && rec.movementPattern === source.movementPattern) {
        reasons.push(`mesmo padrão motor (${rec.movementPattern})`);
      }
      reasons.push(`equipamento: ${rec.equipment}`);
      if (hasShoulderPain && rec.shoulderFriendly) {
        reasons.push('menor sobrecarga no ombro');
      }
      if (hasKneePain && rec.kneeFriendly) {
        reasons.push('menor sobrecarga no joelho');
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
