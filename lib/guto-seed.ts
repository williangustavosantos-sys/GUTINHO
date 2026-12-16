import { buildPersonalizedDietPlan, buildPersonalizedWeeklyPlan, buildWorkoutSessionForDate } from './guto-plans';
import { operationalDayKey } from './guto-time-and-bond';
import type { AppLanguage, GutoState } from './guto-types';

export function getLocalIsoDate(date: Date = new Date(), timeZone?: string): string {
  if (timeZone) {
    return operationalDayKey(date, timeZone);
  }
  const shifted = new Date(date.getTime());
  if (shifted.getHours() < 4) {
    shifted.setDate(shifted.getDate() - 1);
  }
  const year = shifted.getFullYear();
  const month = String(shifted.getMonth() + 1).padStart(2, '0');
  const day = String(shifted.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function shiftIsoDate(dateIso: string, deltaDays: number): string {
  const [y, m, d] = dateIso.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  const year = dt.getUTCFullYear();
  const month = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const day = String(dt.getUTCDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/**
 * Estado LIMPO para o nascimento real de uma nova Dupla.
 * ZERO dados herdados de Lucas ou Rafael: 0 XP, 0 refeições falsas, 0 compromissos falsos, 0 memórias falsas.
 */
export function createCleanOnboardingState(params?: {
  dateIso?: string;
  userId?: string;
  language?: AppLanguage;
  inviteCode?: string;
  inviteEmail?: string;
  partnerName?: string;
  tenantId?: string | null;
  tenantName?: string;
  coach?: { id: string; name: string } | null;
  city?: string;
  country?: string;
}): GutoState {
  const dateIso = params?.dateIso ?? getLocalIsoDate();
  const language = params?.language ?? 'pt-BR';
  const userId = params?.userId ?? `dupla-${Date.now().toString(36)}`;
  const partnerName = params?.partnerName?.trim() ?? '';

  const defaultCalibration = {
    // Est.3: cidade/país NUNCA presumidos pelo idioma — nascem vazios e a
    // calibragem real os preenche; presumir 'São Paulo'/'Milano' criava
    // localidade (e fuso) falsos para uma Dupla que nunca os informou.
    country: params?.country ?? '',
    city: params?.city ?? '',
    sex: 'masculino' as const,
    age: 28,
    weightKg: 75,
    heightCm: 175,
    fitnessLevel: 'voltando' as const,
    dietaryRestrictions: '',
    eatsEverything: false,
    limitations: '',
    trainingLocation:
      language === 'it-IT'
        ? 'Palestra completa'
        : language === 'en-US'
          ? 'Full gym'
          : 'Academia completa',
  };

  const weeklyPlan = buildPersonalizedWeeklyPlan({
    calibration: defaultCalibration,
    objective: 'recomposicao',
    language,
  });
  // Ausência de informação != confirmação de ausência: nova Dupla nasce com prontidão física e alimentar
  // pendentes de confirmação, sem plano executável publicado antes da conversa de segurança.
  const pendingWorkout = {
    ...buildWorkoutSessionForDate(weeklyPlan, dateIso, 'recomposicao'),
    status: 'pendente' as const,
    exercises: [],
  };
  const pendingDietPlan = {
    updatedAt: `${dateIso}T00:00:00.000Z`,
    prescribedBy: 'guto' as const,
    modality: 'guto' as const,
    safetyBlocked: true,
    safetyConflictReason:
      language === 'it-IT'
        ? 'Conferma le tue restrizioni o preferenze alimentari in chat prima di sbloccare il piano alimentare.'
        : language === 'en-US'
          ? 'Confirm your food restrictions or preferences in chat before unlocking your meal plan.'
          : 'Confirme suas restrições ou preferências alimentares no chat antes de liberar a dieta.',
    sourceLabel:
      language === 'it-IT'
        ? 'In attesa di conferma alimentare'
        : language === 'en-US'
          ? 'Awaiting food safety confirmation'
          : 'Aguardando confirmação de segurança alimentar',
    slots: [],
  };

  return {
    version: 2,
    revision: 1,
    activeDate: dateIso,
    duoCreatedAt: dateIso,
    activation: {
      completed: false,
      currentStep: 1,
      inviteEmail: params?.inviteEmail ?? '',
      inviteCode: params?.inviteCode ?? '',
      healthDataAccepted: false,
      termsAccepted: false,
      calibration: defaultCalibration,
    },
    safetyReadiness: {
      physical: 'pending_confirmation',
      food: 'pending_confirmation',
    },
    pacto: {
      signedAt: dateIso,
      statement: 'Presença real, verdade sem desculpas e constância no ritmo da vida real.',
      active: false,
    },
    xpProtection: { active: false },
    settings: {
      userName: partnerName || 'Parceiro',
      objective: 'recomposicao',
      dailyCalories: 2100,
      proteinGrams: 145,
      carbsGrams: 240,
      fatGrams: 62,
      waterMl: 2600,
      preferredWorkoutWindow: '07:30 - 08:30',
      gymEnvironment: defaultCalibration.trainingLocation,
      theme: 'light',
      voiceEnabled: false,
      language,
    },
    workout: pendingWorkout,
    weeklyPlan,
    workoutHistory: [],
    coachAlerts: [],
    dietPlan: pendingDietPlan,
    meals: [],
    waterByDate: {},
    commitments: [],
    memories: [],
    proposals: [],
    messages: [],
    proactive: { handledTriggerKeys: [], queuedPushOutbox: [] },
    xpTotal: 0,
    xpByDate: {},
    xpEventKeys: [],
    validatedWorkoutDates: [],
    decisionLog: [],
    access: {
      userId,
      tenantId: params?.tenantId ?? 'org-guto-individual',
      tenantName: params?.tenantName ?? 'GUTO Individual',
      linkedProfessionals: params?.coach
        ? [
            {
              id: params.coach.id,
              role: 'treinador',
              name: params.coach.name,
              canAccessDuplaConversation: false,
            },
          ]
        : [],
    },
  };
}

/**
 * Estado demonstrativo pré-populado (Lucas) usado apenas em `?autostart=1` e testes unitários legados.
 * Nunca herdado quando uma nova Dupla completa a Calibragem + Pacto!
 */
export function createInitialGutoState(dateIso: string = getLocalIsoDate()): GutoState {
  const yesterday = shiftIsoDate(dateIso, -1);
  const twoDaysAgo = shiftIsoDate(dateIso, -2);
  const pactoDate = shiftIsoDate(dateIso, -14);

  const demoCalibration = {
    country: 'Brasil',
    city: 'São Paulo',
    sex: 'masculino' as const,
    age: 24,
    weightKg: 82.0,
    heightCm: 180,
    fitnessLevel: 'treinando' as const,
    dietaryRestrictions: 'Sem lactose',
    eatsEverything: false,
    limitations: '',
    trainingLocation: 'Academia completa (barras, halteres, máquinas e cabos)',
  };

  const weeklyPlan = buildPersonalizedWeeklyPlan({
    calibration: demoCalibration,
    objective: 'hipertrofia',
    language: 'pt-BR',
    preferredTime: '07:15',
  });

  return {
    version: 2,
    revision: 1,
    activeDate: dateIso,
    duoCreatedAt: pactoDate,
    activation: {
      completed: false,
      currentStep: 1,
      inviteEmail: '',
      inviteCode: 'GUTO-BETA',
      healthDataAccepted: false,
      termsAccepted: false,
      calibration: demoCalibration,
    },
    pacto: {
      signedAt: pactoDate,
      statement: 'Presença real, verdade sem desculpas e constância no ritmo da vida real.',
      active: false,
    },
    xpProtection: {
      active: false,
    },
    settings: {
      userName: 'Lucas',
      objective: 'hipertrofia',
      dailyCalories: 2250,
      proteinGrams: 165,
      carbsGrams: 255,
      fatGrams: 62,
      waterMl: 3000,
      preferredWorkoutWindow: '07:00 - 08:15',
      gymEnvironment: 'Academia completa (barras, halteres, máquinas e cabos)',
      theme: 'light',
      voiceEnabled: false,
      language: 'pt-BR',
    },
    workout: {
      id: 'wk-superiores-a',
      date: dateIso,
      title: 'Superiores A — Força & Peitoral',
      focus: 'Peito, costas e estabilidade escapular',
      objective: 'hipertrofia',
      scheduledTime: '07:15',
      durationMin: 55,
      baseDurationMin: 55,
      activeExerciseId: 'ex-supino',
      status: 'em_andamento',
      exercises: [
        {
          id: 'ex-supino',
          kbId: 'supino-reto-barra',
          catalogId: 'supino_reto',
          name: 'Supino reto com barra',
          muscleGroup: 'Peitoral',
          movementPattern: 'horizontal_push',
          equipment: 'barra',
          restSeconds: 120,
          notes: 'Controle excêntrico de 2 segundos',
          sets: [
            { id: 'set-sup-1', reps: 8, weightKg: 70, completed: true },
            { id: 'set-sup-2', reps: 8, weightKg: 75, completed: true },
            { id: 'set-sup-3', reps: 6, weightKg: 80, completed: false },
          ],
        },
        {
          id: 'ex-remada',
          kbId: 'remada-curvada-barra',
          catalogId: 'remada_cavalinho',
          name: 'Remada curvada pronada',
          muscleGroup: 'Costas',
          movementPattern: 'horizontal_pull',
          equipment: 'barra',
          restSeconds: 90,
          notes: 'Tronco estável sem balanço lombar',
          sets: [
            { id: 'set-rem-1', reps: 10, weightKg: 60, completed: true },
            { id: 'set-rem-2', reps: 10, weightKg: 65, completed: false },
            { id: 'set-rem-3', reps: 8, weightKg: 65, completed: false },
          ],
        },
        {
          id: 'ex-desenv',
          kbId: 'desenvolvimento-halteres',
          catalogId: 'desenvolvimento_sentado',
          name: 'Desenvolvimento com halteres',
          muscleGroup: 'Ombros',
          movementPattern: 'vertical_push',
          equipment: 'halteres',
          restSeconds: 90,
          sets: [
            { id: 'set-des-1', reps: 10, weightKg: 22, completed: false },
            { id: 'set-des-2', reps: 10, weightKg: 22, completed: false },
            { id: 'set-des-3', reps: 8, weightKg: 24, completed: false },
          ],
        },
        {
          id: 'ex-barra',
          kbId: 'puxada-frontal-neutra',
          catalogId: 'puxada_frente',
          name: 'Puxada frontal neutra',
          muscleGroup: 'Costas',
          movementPattern: 'vertical_pull',
          equipment: 'cabo',
          restSeconds: 75,
          sets: [
            { id: 'set-bar-1', reps: 10, weightKg: 55, completed: false },
            { id: 'set-bar-2', reps: 10, weightKg: 55, completed: false },
            { id: 'set-bar-3', reps: 10, weightKg: 55, completed: false },
          ],
        },
      ],
    },
    weeklyPlan,
    workoutHistory: [
      {
        id: 'wh-seed-1',
        date: twoDaysAgo,
        title: 'Inferiores A — Pernas & Core',
        status: 'concluido',
        durationMin: 50,
        baseDurationMin: 50,
        adapted: false,
        completedSets: 12,
        totalSets: 12,
        tonnageKg: 4820,
        validatedAt: `${twoDaysAgo}T08:10:00.000Z`,
      },
    ],
    coachAlerts: [],
    dietPlan: {
      updatedAt: `${dateIso}T07:00:00.000Z`,
      sourceLabel: 'Plano demonstrativo (baseado em referências médias; sem validação clínica)',
      slots: [
        {
          category: 'cafe',
          label: 'CAFÉ DA MANHÃ',
          targetTime: '08:00',
          items: [
            {
              id: 'dp-cafe-1',
              foodKey: 'ovos_inteiros',
              name: 'Ovos inteiros mexidos',
              grams: 150,
              calories: 222,
              proteinGrams: 19,
              carbsGrams: 2,
              fatGrams: 16,
            },
            {
              id: 'dp-cafe-2',
              foodKey: 'pao_fermentacao_natural',
              name: 'Pão de fermentação natural',
              grams: 80,
              calories: 212,
              proteinGrams: 7,
              carbsGrams: 41,
              fatGrams: 2,
            },
            {
              id: 'dp-cafe-3',
              foodKey: 'banana_prata',
              name: 'Banana prata',
              grams: 100,
              calories: 98,
              proteinGrams: 1,
              carbsGrams: 26,
              fatGrams: 0,
            },
          ],
        },
        {
          category: 'almoco',
          label: 'ALMOÇO',
          targetTime: '12:45',
          items: [
            {
              id: 'dp-alm-1',
              foodKey: 'arroz_cozido',
              name: 'Arroz branco cozido',
              grams: 150,
              calories: 192,
              proteinGrams: 4,
              carbsGrams: 42,
              fatGrams: 0,
            },
            {
              id: 'dp-alm-2',
              foodKey: 'feijao_cozido',
              name: 'Feijão carioca cozido',
              grams: 100,
              calories: 76,
              proteinGrams: 5,
              carbsGrams: 14,
              fatGrams: 1,
            },
            {
              id: 'dp-alm-3',
              foodKey: 'frango_grelhado',
              name: 'Peito de frango grelhado',
              grams: 160,
              calories: 254,
              proteinGrams: 51,
              carbsGrams: 0,
              fatGrams: 4,
            },
            {
              id: 'dp-alm-4',
              foodKey: 'brocolis_cozido',
              name: 'Brócolis cozido',
              grams: 120,
              calories: 30,
              proteinGrams: 3,
              carbsGrams: 5,
              fatGrams: 1,
            },
          ],
        },
        {
          category: 'lanche',
          label: 'LANCHE',
          targetTime: '16:15',
          items: [
            {
              id: 'dp-lan-1',
              foodKey: 'whey_isolado',
              name: 'Whey protein isolado (zero lactose)',
              grams: 35,
              calories: 131,
              proteinGrams: 30,
              carbsGrams: 1,
              fatGrams: 1,
            },
            {
              id: 'dp-lan-2',
              foodKey: 'aveia_flocos',
              name: 'Aveia em flocos',
              grams: 50,
              calories: 195,
              proteinGrams: 7,
              carbsGrams: 33,
              fatGrams: 3,
            },
          ],
        },
        {
          category: 'jantar',
          label: 'JANTAR',
          targetTime: '20:00',
          items: [
            {
              id: 'dp-jan-1',
              foodKey: 'tilapia_grelhada',
              name: 'Filé de tilápia grelhado',
              grams: 160,
              calories: 205,
              proteinGrams: 42,
              carbsGrams: 0,
              fatGrams: 4,
            },
            {
              id: 'dp-jan-2',
              foodKey: 'batata_doce_cozida',
              name: 'Batata-doce cozida',
              grams: 220,
              calories: 169,
              proteinGrams: 1,
              carbsGrams: 40,
              fatGrams: 0,
            },
          ],
        },
      ],
    },
    meals: [
      {
        id: 'meal-cafe-1',
        date: dateIso,
        time: '08:15',
        name: 'Ovos mexidos (150g), pão de fermentação natural (80g) e banana (100g)',
        category: 'cafe',
        calories: 532,
        proteinGrams: 27,
        carbsGrams: 69,
        fatGrams: 18,
        source: 'manual',
      },
    ],
    waterByDate: {
      [dateIso]: 1500,
    },
    commitments: [
      {
        id: 'cmt-foco-1',
        date: dateIso,
        startTime: '09:00',
        endTime: '11:30',
        title: 'Bloco de foco profundo — produto',
        category: 'trabalho',
        priority: 'alta',
        status: 'concluido',
        notes: 'Sem reuniões nesta janela.',
        source: 'manual',
      },
      {
        id: 'cmt-rev-2',
        date: dateIso,
        startTime: '14:00',
        endTime: '15:00',
        title: 'Revisão semanal de metas',
        category: 'trabalho',
        priority: 'alta',
        status: 'pendente',
        source: 'manual',
      },
      {
        id: 'cmt-mob-3',
        date: dateIso,
        startTime: '18:00',
        endTime: '18:30',
        title: 'Mobilidade de ombro e descompressão lombar',
        category: 'saude',
        priority: 'media',
        status: 'pendente',
        source: 'manual',
      },
    ],
    memories: [
      {
        id: 'mem-1',
        category: 'restricao',
        scope: 'permanent',
        status: 'active',
        content: 'Intolerância leve à lactose — priorizar whey isolado ou proteínas sem laticínios.',
        createdAt: `${pactoDate}T07:00:00.000Z`,
        pinned: true,
        source: 'manual',
      },
      {
        id: 'mem-2',
        category: 'ambiente',
        scope: 'permanent',
        status: 'active',
        content: 'Treina em academia completa com barras, halteres, máquinas e cabos.',
        createdAt: `${pactoDate}T07:05:00.000Z`,
        pinned: true,
        source: 'manual',
      },
      {
        id: 'mem-3',
        category: 'objetivo',
        scope: 'permanent',
        status: 'active',
        content: 'Hipertrofia limpa mantendo consistência semanal e mínimo de 165 g de proteína/dia.',
        createdAt: `${pactoDate}T07:10:00.000Z`,
        pinned: true,
        source: 'manual',
      },
    ],
    proposals: [],
    messages: [
      {
        id: 'msg-welcome-1',
        role: 'guto',
        content:
          'Lucas, estou por aqui. Seu treino Superiores A já tem 3 séries feitas e o almoço do plano ainda está em aberto. Se o dia apertar, faltar algum alimento ou algum aparelho travar, me chama que a gente ajusta na hora.',
        timestamp: `${dateIso}T08:00:00.000Z`,
      },
    ],
    proactive: {
      handledTriggerKeys: [],
      queuedPushOutbox: [],
    },
    xpTotal: 145,
    xpByDate: {
      [twoDaysAgo]: 65,
      [yesterday]: 55,
      [dateIso]: 25,
    },
    xpEventKeys: [`workout:${twoDaysAgo}`, `meal:${dateIso}:cafe`, `water:${dateIso}`],
    validatedWorkoutDates: [twoDaysAgo, yesterday],
    decisionLog: [
      {
        toolName: 'pacto_dupla',
        humanLabel: 'Pacto firmado',
        summary: 'Pacto da Dupla GUTO & Lucas iniciado.',
        ok: true,
        timestamp: `${pactoDate}T07:00:00.000Z`,
      },
      {
        toolName: 'update_commitment_status',
        humanLabel: 'Compromisso concluído',
        summary: 'Bloco de foco profundo (09:00–11:30) concluído no Percurso.',
        ok: true,
        timestamp: `${dateIso}T11:35:00.000Z`,
        xpAwarded: 15,
      },
    ],
    access: {
      userId: 'local-demo-lucas',
      tenantId: null,
      linkedProfessionals: [],
    },
  };
}
