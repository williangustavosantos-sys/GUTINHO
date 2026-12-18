import { rankSubstitutesWithOpenGym } from './guto-opengym-coach';

export type CatalogLanguage = "pt-BR" | "it-IT" | "en-US";
export type CatalogMuscleGroup =
  | "aquecimento"
  | "peito"
  | "costas"
  | "ombro"
  | "bracos"
  | "pernas"
  | "abdomen";

export type CatalogLocation = "gym" | "home" | "park";
export type CatalogLevel = "beginner" | "intermediate" | "advanced";

export interface CatalogExercise {
  id: string;
  canonicalNamePt: string;
  namesByLanguage: Record<CatalogLanguage, string>;
  aliasesByLanguage: Record<CatalogLanguage, string[]>;
  muscleGroup: CatalogMuscleGroup;
  videoUrl: string;
  sourceFileName: string;
  videoProvider: "local";
  /** A static frame legitimately demonstrates the held posture of an isometric exercise. */
  demonstrationType?: "isometric_hold" | "dynamic";
  movementPattern?: string;
  equipment?: string;
  tags?: string[];
  /**
   * Optional fields used by the safety/substitution layer. When absent we
   * derive sensible defaults from `equipment` and `movementPattern` — a
   * progressive enrichment, not a forced migration.
   */
  locations?: CatalogLocation[];
  level?: CatalogLevel;
  /**
   * Tags that should EXCLUDE this exercise when present in the user's
   * resolved pathology riskTags or bodyRegion. Examples:
   * ["knee_load", "spine_compression", "shoulder_overhead", "high_impact"].
   */
  avoidIfTags?: string[];
  /**
   * Exercise IDs that can replace this one without changing the training stimulus.
   */
  substitutes?: string[];
  // Enriquecimento OpenGym (fundador, 2026-12-18): campos transferidos
  // do registro correspondente da biblioteca importada, com identidade
  // auditada (ver guto-catalog-correspondences.ts). A fonte NAO tem
  // nivel (level), force/mechanic nem contraindicacoes — level segue
  // ausente e as contraindicacoes sao apenas os avoidIfTags acima.
  /** Id do registro correspondente na biblioteca OpenGym (proveniencia). */
  importedExerciseId?: string;
  /** Musculo-alvo verbatim da fonte (vocabulario EN da fonte). */
  targetMuscle?: string;
  /** Musculos primarios (muscleMap da fonte quando existe; senao [targetMuscle]). */
  primaryMuscles?: string[];
  /** Musculos secundarios verbatim da fonte. */
  secondaryMuscles?: string[];
  /** Categoria verbatim da fonte (strength, calisthenics, cardio, ...). */
  sourceCategory?: string;
  /** Tipo de maquina verbatim da fonte, quando ela o declara. */
  machineKind?: string;
  /** Exercicio isometrico (flag hold da fonte). */
  isometricHold?: boolean;
  /**
   * Instrucoes EXIBIVEIS validadas nos tres idiomas (mesmo numero de
   * passos do original da fonte em cada idioma). O texto-fonte EN e a
   * versao en-US; PT/IT vem da i18n da propria fonte ou de traducao
   * tecnica validada (instructionsProvenance). Sem este campo validado,
   * o exercicio NAO entra no pool prescritivel.
   */
  instructionsByLanguage?: Record<CatalogLanguage, string[]>;
  instructionsProvenance?: {
    pt: "opengym-i18n" | "validated-translation" | "workout-free-videos-i18n";
    it: "opengym-i18n" | "validated-translation" | "workout-free-videos-i18n";
  };
  /** Id do registro correspondente no MoveYourBody (proveniência dos dados
   * de contraindicação/nível importados desta fonte). */
  moveyourbodyId?: string;
  /** Slug do registro correspondente no Workout Free Videos (CC0). */
  wfvSlug?: string;
  /** Id do exercício no Wger (mídias com licença registrada por item). */
  wgerExerciseId?: number;
  /** Fonte da mídia física deste registro, quando adotada nesta rodada. */
  mediaSource?: "workout-free-videos" | "wger";
  /** Licença da mídia física deste registro, quando adotada nesta rodada. */
  mediaLicense?: string;
  /**
   * Contraindicações por condição, como CLASSIFICAÇÃO DA FONTE (ex.:
   * MoveYourBody) — nunca diagnóstico clínico do GUTO. Só é preenchido
   * com fonte real identificável; enquanto nenhuma fonte validada cobrir
   * o exercício, o campo fica AUSENTE (as contraindicações operacionais
   * do GUTO continuam sendo os avoidIfTags). O pré-filtro de segurança
   * honra este campo quando presente (ver isCatalogLimitationExcluded).
   */
  contraindications?: string[];
  /** Esforço articular declarado pela fonte audiovisual, quando existir. */
  jointEffort?: string;
}

// Base path for exercise videos in the frontend public folder
const V = "/exercise/visuals";

export const ValidatedExerciseCatalog: CatalogExercise[] = [
  // ─── AQUECIMENTO ───────────────────────────────────────────────────────────
  {
    id: "bike_academia",
    canonicalNamePt: "Bike academia",
    namesByLanguage: {
      "pt-BR": "Bike academia",
      "it-IT": "Cyclette",
      "en-US": "Stationary bike",
    },
    aliasesByLanguage: {
      "pt-BR": ["bike", "bicicleta ergométrica", "bicicleta academia"],
      "it-IT": ["bici da camera", "bike", "cyclette"],
      "en-US": ["bike", "exercise bike", "spin bike"],
    },
    muscleGroup: "aquecimento",
    videoUrl: `${V}/aquecimento-aerobico/bike_academia.mp4`,
    sourceFileName: "bike_academia.mp4",
    videoProvider: "local",
    movementPattern: "cardio",
    equipment: "bike",
    tags: ["aquecimento", "cardio"],
    importedExerciseId: "2138",
    targetMuscle: "cardiovascular system",
    primaryMuscles: ["cardiovascular system"],
    secondaryMuscles: ["quadriceps", "hamstrings", "calves"],
    sourceCategory: "cardio",
    instructionsByLanguage: {
      "pt-BR": ["Ajuste a altura e a posição do assento para garantir o alinhamento adequado.", "Coloque os pés nos pedais e prenda-os com as tiras, se disponíveis.", "Comece a pedalar em um ritmo confortável.", "Mantenha um ritmo constante e aumente a resistência conforme desejar.", "Contraia o abdômen para manter a estabilidade e a postura adequada.", "Continue pedalando pela duração desejada do treino.", "Diminua gradualmente a resistência e reduza o ritmo antes de parar completamente.", "Alongue as pernas e desacelere o corpo após o treino."],
      "it-IT": ["Regola l'altezza e la posizione del sedile per garantire il corretto allineamento.", "Metti i piedi sui pedali e fissali con le cinghie, se disponibili.", "Inizia a pedalare a un ritmo confortevole.", "Mantieni un ritmo costante e aumenta la resistenza come desiderato.", "Coinvolgi i muscoli centrali per mantenere la stabilità e una postura corretta.", "Continua a pedalare per la durata desiderata del tuo allenamento.", "Diminuire gradualmente la resistenza e rallentare prima di fermarsi completamente.", "Allunga le gambe e rinfrescati dopo l'allenamento."],
      "en-US": ["Adjust the seat height and position to ensure proper alignment.", "Place your feet on the pedals and secure them with the straps if available.", "Start pedaling at a comfortable pace.", "Maintain a steady rhythm and increase the resistance as desired.", "Engage your core muscles to maintain stability and proper posture.", "Continue pedaling for the desired duration of your workout.", "Gradually decrease the resistance and slow down before coming to a complete stop.", "Stretch your legs and cool down after the workout."],
    },
    instructionsProvenance: { pt: "opengym-i18n", it: "opengym-i18n" },
  },
  {
    id: "burpee",
    moveyourbodyId: "Ex4",
    contraindications: ["heart_issues", "joint_injuries"],
    level: "advanced",
    canonicalNamePt: "Burpee",
    namesByLanguage: {
      "pt-BR": "Burpee",
      "it-IT": "Burpee",
      "en-US": "Burpee",
    },
    aliasesByLanguage: {
      "pt-BR": ["burpee"],
      "it-IT": ["burpee"],
      "en-US": ["burpee"],
    },
    muscleGroup: "aquecimento",
    videoUrl: `${V}/aquecimento-aerobico/burpee.mp4`,
    sourceFileName: "burpee.mp4",
    videoProvider: "local",
    movementPattern: "cardio",
    equipment: "bodyweight",
    tags: ["aquecimento", "cardio", "corpo-livre", "high_impact", "salto"],
    // Salto + agachamento + flexão: alto impacto. Contraindicado para
    // joelho, tornozelo e lombar (Regra Soberana 1 — proteger o corpo).
    avoidIfTags: ["knee", "ankle", "lower_back", "knee_sensitive"],
    importedExerciseId: "1160",
    targetMuscle: "cardiovascular system",
    primaryMuscles: ["cardiovascular system"],
    secondaryMuscles: ["quadriceps", "hamstrings", "calves", "front delts", "chest"],
    sourceCategory: "cardio",
    instructionsByLanguage: {
      "pt-BR": ["Comece em pé, com os pés afastados na largura dos ombros.", "Abaixe o corpo até a posição de agachamento, flexionando os joelhos e colocando as mãos no chão à sua frente.", "Lance os pés para trás, assumindo a posição de flexão de braços.", "Faça uma flexão de braços, mantendo o corpo em linha reta.", "Salte com os pés de volta à posição de agachamento.", "Salte de forma explosiva, estendendo os braços acima da cabeça.", "Aterrisse suavemente e abaixe imediatamente o corpo de volta à posição de agachamento para iniciar a próxima repetição."],
      "it-IT": ["Inizia in posizione eretta, con i piedi alla larghezza delle spalle.", "Abbassa il corpo in posizione accovacciata piegando le ginocchia e appoggiando le mani sul pavimento davanti a te.", "Rimetti i piedi in posizione di piegamenti.", "Fai una flessione, mantenendo il corpo in linea retta.", "Rimetti i piedi in posizione squat.", "Salta su esplosivamente, allungando le braccia sopra la testa.", "Atterra dolcemente e poi si abbassa subito in posizione accovacciato per iniziare la prossima ripetizione."],
      "en-US": ["Start in a standing position with your feet shoulder-width apart.", "Lower your body into a squat position by bending your knees and placing your hands on the floor in front of you.", "Kick your feet back into a push-up position.", "Perform a push-up, keeping your body in a straight line.", "Jump your feet back into the squat position.", "Jump up explosively, reaching your arms overhead.", "Land softly and immediately lower back into a squat position to begin the next repetition."],
    },
    instructionsProvenance: { pt: "opengym-i18n", it: "opengym-i18n" },
  },
  {
    id: "caminhada_esteira_inclinada",
    canonicalNamePt: "Caminhada esteira inclinada",
    namesByLanguage: {
      "pt-BR": "Caminhada esteira inclinada",
      "it-IT": "Camminata sul tapis roulant in salita",
      "en-US": "Incline treadmill walk",
    },
    aliasesByLanguage: {
      "pt-BR": ["esteira inclinada", "caminhada esteira"],
      "it-IT": ["tapis roulant", "camminata inclinata"],
      "en-US": ["treadmill walk", "incline walk"],
    },
    muscleGroup: "aquecimento",
    videoUrl: `${V}/aquecimento-aerobico/caminhada_esteira_inclinada.mp4`,
    sourceFileName: "caminhada_esteira_inclinada.mp4",
    videoProvider: "local",
    movementPattern: "cardio",
    equipment: "esteira",
    tags: ["aquecimento", "cardio"],
    importedExerciseId: "3666",
    targetMuscle: "cardiovascular system",
    primaryMuscles: ["cardiovascular system"],
    secondaryMuscles: ["quadriceps", "hamstrings", "calves"],
    sourceCategory: "cardio",
    machineKind: "cardio",
    instructionsByLanguage: {
      "pt-BR": ["Ajuste o nível de inclinação da esteira para a intensidade desejada.", "Fique em pé sobre a esteira, com os pés afastados na largura dos ombros.", "Comece a caminhar em um ritmo confortável, mantendo a execução adequada.", "Contraia o abdômen e mantenha as costas retas durante todo o exercício.", "Continue caminhando na esteira inclinada pela duração desejada do seu treino cardiovascular.", "Diminua gradualmente a inclinação e a velocidade da esteira para desacelerar antes de parar."],
      "it-IT": ["Regola il livello di inclinazione del tapis roulant all'intensità desiderata.", "Stai sul tapis roulant con i piedi alla larghezza delle spalle.", "Inizia a camminare a un ritmo confortevole, assicurandoti di mantenere la forma corretta.", "Coinvolgi i muscoli centrali e mantieni la schiena dritta durante l'esercizio.", "Continua a camminare sul tapis roulant inclinato per la durata desiderata del tuo allenamento cardio.", "Diminuire gradualmente l'inclinazione e la velocità del tapis roulant per raffreddarlo prima di fermarsi."],
      "en-US": ["Adjust the incline level on the treadmill to your desired intensity.", "Stand on the treadmill with your feet shoulder-width apart.", "Start walking at a comfortable pace, ensuring that you maintain proper form.", "Engage your core muscles and keep your back straight throughout the exercise.", "Continue walking on the incline treadmill for the desired duration of your cardio workout.", "Gradually decrease the incline and speed of the treadmill to cool down before stopping."],
    },
    instructionsProvenance: { pt: "opengym-i18n", it: "opengym-i18n" },
  },
  {
    id: "corda_naval",
    canonicalNamePt: "Corda naval",
    namesByLanguage: {
      "pt-BR": "Corda naval",
      "it-IT": "Battle rope",
      "en-US": "Battle rope",
    },
    aliasesByLanguage: {
      "pt-BR": ["battle rope", "corda"],
      "it-IT": ["battle rope", "corda"],
      "en-US": ["battle rope", "rope waves"],
    },
    muscleGroup: "aquecimento",
    videoUrl: `${V}/aquecimento-aerobico/corda_naval.mp4`,
    sourceFileName: "corda_naval.mp4",
    videoProvider: "local",
    movementPattern: "cardio",
    equipment: "corda",
    tags: ["aquecimento", "cardio"],
    importedExerciseId: "0128",
    targetMuscle: "front delts",
    primaryMuscles: ["front delts"],
    secondaryMuscles: ["forearms", "core"],
    sourceCategory: "cardio",
    instructionsByLanguage: {
      "pt-BR": ["Fique em pé com os pés afastados na largura dos ombros e os joelhos levemente flexionados.", "Segure uma extremidade da corda em cada mão, com as palmas voltadas uma para a outra.", "Eleve os braços até a altura dos ombros, mantendo os cotovelos levemente flexionados.", "Comece a fazer ondas alternadas com as cordas, elevando e abaixando rapidamente cada braço.", "Continue pelo tempo ou número de repetições desejado."],
      "it-IT": ["Stai in piedi con i piedi alla larghezza delle spalle e le ginocchia leggermente piegate.", "Tieni un'estremità della corda in ciascuna mano, con i palmi rivolti l'uno verso l'altro.", "Alza le braccia all'altezza delle spalle, tenendo i gomiti leggermente piegati.", "Inizia a fare onde alternate con le corde sollevando e abbassando rapidamente ogni braccio.", "Continua per la durata o il numero di ripetizioni desiderate."],
      "en-US": ["Stand with your feet shoulder-width apart and knees slightly bent.", "Hold one end of the rope in each hand, with your palms facing each other.", "Raise your arms to shoulder height, keeping your elbows slightly bent.", "Begin making alternating waves with the ropes by rapidly raising and lowering each arm.", "Continue for the desired duration or number of repetitions."],
    },
    instructionsProvenance: { pt: "opengym-i18n", it: "opengym-i18n" },
  },
  {
    id: "eliptico",
    canonicalNamePt: "Elíptico",
    namesByLanguage: {
      "pt-BR": "Elíptico",
      "it-IT": "Ellittica",
      "en-US": "Elliptical",
    },
    aliasesByLanguage: {
      "pt-BR": ["eliptico", "elíptico"],
      "it-IT": ["ellittica"],
      "en-US": ["elliptical", "elliptical machine"],
    },
    muscleGroup: "aquecimento",
    videoUrl: `${V}/aquecimento-aerobico/eliptico.mp4`,
    sourceFileName: "eliptico.mp4",
    videoProvider: "local",
    movementPattern: "cardio",
    equipment: "eliptico",
    tags: ["aquecimento", "cardio"],
    importedExerciseId: "2141",
    targetMuscle: "cardiovascular system",
    primaryMuscles: ["cardiovascular system"],
    secondaryMuscles: ["quadriceps", "hamstrings", "glutes", "calves"],
    sourceCategory: "cardio",
    instructionsByLanguage: {
      "pt-BR": ["Ajuste o nível de resistência e a inclinação do aparelho elíptico conforme desejar.", "Suba nos pedais do aparelho e segure levemente as alças.", "Comece empurrando os pedais para baixo com os pés e puxando as alças em direção ao corpo.", "Continue esse movimento, alternando entre empurrar e puxar, para simular um movimento de caminhada ou corrida.", "Mantenha um ritmo constante e o abdômen contraído durante todo o exercício.", "Continue pela duração desejada do seu treino cardiovascular.", "Diminua gradualmente a intensidade e a velocidade do aparelho antes de descer."],
      "it-IT": ["Regola il livello di resistenza e l'inclinazione della macchina ellittica secondo le impostazioni desiderate.", "Sali sui pedali della macchina e afferra leggermente le maniglie.", "Inizia spingendo verso il basso con i piedi e tirando le maniglie verso il corpo.", "Continua questo movimento, alternando spinta e trazione, per simulare un movimento di camminata o corsa.", "Mantieni un ritmo costante e mantieni il core contratto durante l'esercizio.", "Continua per la durata desiderata del tuo allenamento cardio.", "Diminuire gradualmente l'intensità e la velocità della macchina prima di scendere."],
      "en-US": ["Adjust the resistance level and incline of the elliptical machine to your desired settings.", "Step onto the pedals of the machine and grip the handles lightly.", "Begin by pushing down with your feet and pulling the handles towards your body.", "Continue this motion, alternating between pushing and pulling, to simulate a walking or running motion.", "Maintain a steady pace and keep your core engaged throughout the exercise.", "Continue for the desired duration of your cardio workout.", "Gradually decrease the intensity and speed of the machine before stepping off."],
    },
    instructionsProvenance: { pt: "opengym-i18n", it: "opengym-i18n" },
  },
  {
    id: "escada_academia",
    canonicalNamePt: "Escada academia",
    namesByLanguage: {
      "pt-BR": "Escada academia",
      "it-IT": "Stepper",
      "en-US": "Stair climber",
    },
    aliasesByLanguage: {
      "pt-BR": ["escada", "stepper", "escada academia"],
      "it-IT": ["stepper", "scala"],
      "en-US": ["stair climber", "step machine"],
    },
    muscleGroup: "aquecimento",
    videoUrl: `${V}/aquecimento-aerobico/escada_academia.mp4`,
    sourceFileName: "escada_academia.mp4",
    videoProvider: "local",
    movementPattern: "cardio",
    equipment: "escada",
    tags: ["aquecimento", "cardio"],
    importedExerciseId: "2311",
    targetMuscle: "cardiovascular system",
    primaryMuscles: ["cardiovascular system"],
    secondaryMuscles: ["quadriceps", "hamstrings", "glutes", "calves"],
    sourceCategory: "cardio",
    instructionsByLanguage: {
      "pt-BR": ["Ajuste a máquina de escada para um nível confortável.", "Suba na máquina e coloque as mãos nos corrimãos para obter apoio.", "Comece a caminhar colocando um pé em um degrau e depois o outro, alternando as pernas.", "Mantenha a postura ereta e contraia o abdômen.", "Continue caminhando pela duração ou distância desejada.", "Aumente gradualmente a intensidade ou a velocidade à medida que se sentir mais confortável com o exercício.", "Lembre-se de desacelerar e se alongar após concluir o exercício."],
      "it-IT": ["Regola la macchina stepmill ad un livello confortevole.", "Sali sulla macchina e appoggia le mani sui corrimano per sostenerti.", "Inizia a camminare posizionando un piede su un gradino e poi l'altro, alternando le gambe.", "Mantieni una postura eretta e coinvolgi i muscoli centrali.", "Continua a camminare per la durata o la distanza desiderata.", "Aumenta gradualmente l'intensità o la velocità man mano che ti senti più a tuo agio con l'esercizio.", "Ricordati di fare defaticamento e stretching dopo aver completato l'esercizio."],
      "en-US": ["Adjust the stepmill machine to a comfortable level.", "Step onto the machine and place your hands on the handrails for support.", "Start walking by placing one foot on a step and then the other, alternating between legs.", "Maintain an upright posture and engage your core muscles.", "Continue walking for the desired duration or distance.", "Gradually increase the intensity or speed as you become more comfortable with the exercise.", "Remember to cool down and stretch after completing the exercise."],
    },
    instructionsProvenance: { pt: "opengym-i18n", it: "opengym-i18n" },
  },
  {
    id: "polichinelo",
    moveyourbodyId: "Ex9",
    contraindications: ["ankle_injury", "knee_pain"],
    level: "beginner",
    canonicalNamePt: "Polichinelo",
    namesByLanguage: {
      "pt-BR": "Polichinelo",
      "it-IT": "Jumping jack",
      "en-US": "Jumping jack",
    },
    aliasesByLanguage: {
      "pt-BR": ["polichinelo", "jumping jack"],
      "it-IT": ["jumping jack", "saltelli"],
      "en-US": ["jumping jack"],
    },
    muscleGroup: "aquecimento",
    videoUrl: `${V}/aquecimento-aerobico/polichinelo.mp4`,
    sourceFileName: "polichinelo.mp4",
    videoProvider: "local",
    movementPattern: "cardio",
    equipment: "bodyweight",
    tags: ["aquecimento", "cardio", "corpo-livre", "high_impact", "salto"],
    // Salto repetido = impacto no joelho/tornozelo (Regra Soberana 1).
    avoidIfTags: ["knee", "ankle", "knee_sensitive"],
    importedExerciseId: "3094",
    targetMuscle: "cardiovascular system",
    primaryMuscles: ["cardiovascular system"],
    secondaryMuscles: ["calves", "front delts", "glutes", "hip flexors"],
    sourceCategory: "cardio",
    instructionsByLanguage: {
      "pt-BR": ["Fique em pé com os pés juntos e os braços ao lado do corpo.", "Salte afastando os pés ao mesmo tempo em que eleva os braços acima da cabeça.", "Salte de volta à posição inicial.", "Aterrisse suavemente na ponta dos pés.", "Mantenha um ritmo constante.", "Continue por 30 a 60 segundos."],
      "it-IT": ["Mettiti in piedi con i piedi uniti e le braccia lungo i fianchi.", "Salta divaricando i piedi mentre porti le braccia sopra la testa.", "Salta tornando alla posizione iniziale.", "Atterra dolcemente sulla parte anteriore dei piedi.", "Mantieni un ritmo regolare.", "Continua per 30-60 secondi."],
      "en-US": ["Stand with your feet together and your arms at your sides.", "Jump your feet apart as you swing your arms overhead.", "Jump back to the start position.", "Land softly on the balls of your feet.", "Keep a steady rhythm.", "Continue for 30-60 seconds."],
    },
    instructionsProvenance: { pt: "validated-translation", it: "opengym-i18n" },
  },

  // ─── ABDÔMEN / CORE ────────────────────────────────────────────────────────
  {
    id: "abs_borboleta",
    canonicalNamePt: "Abs borboleta",
    namesByLanguage: {
      "pt-BR": "Abs borboleta",
      "it-IT": "Crunch a farfalla",
      "en-US": "Butterfly crunch",
    },
    aliasesByLanguage: {
      "pt-BR": ["borboleta", "crunch borboleta"],
      "it-IT": ["crunch farfalla"],
      "en-US": ["butterfly crunch"],
    },
    muscleGroup: "abdomen",
    videoUrl: `${V}/abdomen-core/abs_borboleta.mp4`,
    sourceFileName: "abs_borboleta.mp4",
    videoProvider: "local",
    movementPattern: "flexao",
    equipment: "bodyweight",
    tags: ["abdomen", "core"],
  },
  {
    id: "abs_canoa",
    canonicalNamePt: "Abs canoa",
    namesByLanguage: {
      "pt-BR": "Abs canoa",
      "it-IT": "Crunch a canoa",
      "en-US": "Boat crunch",
    },
    aliasesByLanguage: {
      "pt-BR": ["canoa", "crunch canoa"],
      "it-IT": ["crunch canoa"],
      "en-US": ["boat crunch"],
    },
    muscleGroup: "abdomen",
    videoUrl: `${V}/abdomen-core/abs_canoa.mp4`,
    sourceFileName: "abs_canoa.mp4",
    videoProvider: "local",
    movementPattern: "flexao",
    equipment: "bodyweight",
    tags: ["abdomen", "core"],
  },
  {
    id: "abs_infra",
    canonicalNamePt: "Abs infra",
    namesByLanguage: {
      "pt-BR": "Abs infra",
      "it-IT": "Abs inferiore",
      "en-US": "Lower abs",
    },
    aliasesByLanguage: {
      "pt-BR": ["abdominal infra", "infra"],
      "it-IT": ["abs inferiore"],
      "en-US": ["lower abs"],
    },
    muscleGroup: "abdomen",
    videoUrl: `${V}/abdomen-core/abs_infra.mp4`,
    sourceFileName: "abs_infra.mp4",
    videoProvider: "local",
    movementPattern: "flexao",
    equipment: "bodyweight",
    tags: ["abdomen", "core", "infra"],
  },
  {
    id: "abs_infra_elevacao",
    canonicalNamePt: "Abs infra elevação",
    namesByLanguage: {
      "pt-BR": "Abs infra elevação",
      "it-IT": "Abs inferiore con elevazione",
      "en-US": "Lower abs lift",
    },
    aliasesByLanguage: {
      "pt-BR": ["elevação infra", "infra elevação"],
      "it-IT": ["abs inferiore elevazione"],
      "en-US": ["lower abs lift"],
    },
    muscleGroup: "abdomen",
    videoUrl: `${V}/abdomen-core/abs_infra_elevacao.mp4`,
    sourceFileName: "abs_infra_elevacao.mp4",
    videoProvider: "local",
    movementPattern: "flexao",
    equipment: "bodyweight",
    tags: ["abdomen", "core", "infra"],
  },
  {
    id: "abs_obliquio",
    canonicalNamePt: "Abs oblíquo",
    namesByLanguage: {
      "pt-BR": "Abs oblíquo",
      "it-IT": "Obliqui",
      "en-US": "Oblique abs",
    },
    aliasesByLanguage: {
      "pt-BR": ["oblíquo", "obliquo", "abdominal oblíquo"],
      "it-IT": ["obliqui", "addominali obliqui"],
      "en-US": ["oblique", "side crunch"],
    },
    muscleGroup: "abdomen",
    videoUrl: `${V}/abdomen-core/abs_obliquio.mp4`,
    sourceFileName: "abs_obliquio.mp4",
    videoProvider: "local",
    movementPattern: "rotacao",
    equipment: "bodyweight",
    tags: ["abdomen", "core", "obliquo"],
    importedExerciseId: "0635",
    targetMuscle: "obliques",
    primaryMuscles: ["obliques"],
    secondaryMuscles: ["abdominals"],
    sourceCategory: "strength",
    instructionsByLanguage: {
      "pt-BR": ["Deite-se de costas com os joelhos dobrados e os pés apoiados no chão.", "Coloque as mãos atrás da cabeça ou cruze-as sobre o peito.", "Contraia o abdômen e eleve as escápulas do chão, girando o tronco para um dos lados.", "Faça uma pausa e depois abaixe as escápulas de volta ao chão.", "Repita do outro lado, alternando os lados a cada repetição."],
      "it-IT": ["Sdraiati sulla schiena con le ginocchia piegate e i piedi appoggiati sul pavimento.", "Metti le mani dietro la testa o incrociale sul petto.", "Coinvolgi gli addominali e solleva le scapole dal pavimento, ruotando il busto da un lato.", "Fai una pausa per un momento, quindi abbassa le scapole sul pavimento.", "Ripeti dall'altro lato, alternando i lati ad ogni ripetizione."],
      "en-US": ["Lie on your back with your knees bent and feet flat on the floor.", "Place your hands behind your head or cross them over your chest.", "Engage your abs and lift your shoulder blades off the floor, rotating your torso to one side.", "Pause for a moment, then lower your shoulder blades back down to the floor.", "Repeat on the other side, alternating sides with each repetition."],
    },
    instructionsProvenance: { pt: "opengym-i18n", it: "opengym-i18n" },
  },
  {
    id: "abs_obliquio_toque_calcanhar",
    canonicalNamePt: "Abs oblíquo toque calcanhar",
    namesByLanguage: {
      "pt-BR": "Abs oblíquo toque calcanhar",
      "it-IT": "Obliqui con tocco del tallone",
      "en-US": "Heel touch oblique",
    },
    aliasesByLanguage: {
      "pt-BR": ["toque calcanhar", "heel touch"],
      "it-IT": ["tocco tallone"],
      "en-US": ["heel touch"],
    },
    muscleGroup: "abdomen",
    videoUrl: `${V}/abdomen-core/abs_obliquioi_toque_calcanhar.mp4`,
    sourceFileName: "abs_obliquioi_toque_calcanhar.mp4",
    videoProvider: "local",
    movementPattern: "rotacao",
    equipment: "bodyweight",
    tags: ["abdomen", "core", "obliquo"],
    importedExerciseId: "0006",
    targetMuscle: "abs",
    primaryMuscles: ["abs"],
    secondaryMuscles: ["obliques"],
    sourceCategory: "calisthenics",
    instructionsByLanguage: {
      "pt-BR": ["Deite-se de costas, com os joelhos flexionados e os pés apoiados no chão.", "Estenda os braços para os lados, paralelos ao chão.", "Contraia o abdômen, eleve os ombros do chão e alcance o calcanhar direito com a mão direita.", "Retorne à posição inicial e repita do lado esquerdo, alcançando o calcanhar esquerdo com a mão esquerda.", "Continue alternando os lados pelo número desejado de repetições."],
      "it-IT": ["Sdraiati sulla schiena con le ginocchia piegate e i piedi appoggiati a terra.", "Estendi le braccia verso i lati, parallele al suolo.", "Coinvolgendo gli addominali, solleva le spalle da terra e allunga la mano destra verso il tallone destro.", "Ritorna alla posizione iniziale e ripeti sul lato sinistro, portando la mano sinistra verso il tallone sinistro.", "Continua ad alternare i lati per il numero di ripetizioni desiderato."],
      "en-US": ["Lie flat on your back with your knees bent and feet flat on the ground.", "Extend your arms straight out to the sides, parallel to the ground.", "Engaging your abs, lift your shoulders off the ground and reach your right hand towards your right heel.", "Return to the starting position and repeat on the left side, reaching your left hand towards your left heel.", "Continue alternating sides for the desired number of repetitions."],
    },
    instructionsProvenance: { pt: "opengym-i18n", it: "opengym-i18n" },
  },
  {
    id: "abs_supra_cabo",
    canonicalNamePt: "Abs supra cabo",
    namesByLanguage: {
      "pt-BR": "Abs supra cabo",
      "it-IT": "Crunch superiore al cavo",
      "en-US": "Cable crunch",
    },
    aliasesByLanguage: {
      "pt-BR": ["crunch cabo", "abdominal cabo"],
      "it-IT": ["crunch al cavo"],
      "en-US": ["cable crunch"],
    },
    muscleGroup: "abdomen",
    videoUrl: `${V}/abdomen-core/abs_supra_cabo.mp4`,
    sourceFileName: "abs_supra_cabo.mp4",
    videoProvider: "local",
    movementPattern: "flexao",
    equipment: "polia",
    tags: ["abdomen", "core", "supra"],
  },
  {
    id: "abs_supra_halter",
    canonicalNamePt: "Abs supra halter",
    namesByLanguage: {
      "pt-BR": "Abs supra halter",
      "it-IT": "Crunch superiore con manubrio",
      "en-US": "Dumbbell crunch",
    },
    aliasesByLanguage: {
      "pt-BR": ["crunch halter", "abdominal halter"],
      "it-IT": ["crunch manubrio"],
      "en-US": ["dumbbell crunch"],
    },
    muscleGroup: "abdomen",
    videoUrl: `${V}/abdomen-core/abs_supra_halter.mp4`,
    sourceFileName: "abs_supra_halter.mp4",
    videoProvider: "local",
    movementPattern: "flexao",
    equipment: "halter",
    tags: ["abdomen", "core", "supra"],
    importedExerciseId: "4624",
    targetMuscle: "abs",
    primaryMuscles: ["abs"],
    secondaryMuscles: ["obliques"],
    sourceCategory: "strength",
    instructionsByLanguage: {
      "pt-BR": ["Deite-se de costas com os joelhos flexionados e um halter segurado contra o peito.", "Contraia o abdômen.", "Eleve a cabeça e os ombros do chão.", "Faça uma pausa no topo.", "Desça de volta lentamente."],
      "it-IT": ["Sdraiati sulla schiena con le ginocchia piegate e un manubrio appoggiato al petto.", "Contrai gli addominali.", "Solleva testa e spalle da terra eseguendo un crunch.", "Fermati in alto.", "Abbassati lentamente sulla schiena."],
      "en-US": ["Lie on your back with knees bent and a dumbbell held against your chest.", "Brace your abs.", "Curl your head and shoulders off the floor.", "Pause at the top.", "Lower back down slowly."],
    },
    instructionsProvenance: { pt: "validated-translation", it: "opengym-i18n" },
  },
  {
    id: "abs_tesoura",
    canonicalNamePt: "Abs tesoura",
    namesByLanguage: {
      "pt-BR": "Abs tesoura",
      "it-IT": "Sforbiciata",
      "en-US": "Scissors abs",
    },
    aliasesByLanguage: {
      "pt-BR": ["tesoura", "scissors"],
      "it-IT": ["sforbiciata"],
      "en-US": ["scissors"],
    },
    muscleGroup: "abdomen",
    videoUrl: `${V}/abdomen-core/abs_tesoura.mp4`,
    sourceFileName: "abs_tesoura.mp4",
    videoProvider: "local",
    movementPattern: "alternado",
    equipment: "bodyweight",
    tags: ["abdomen", "core", "infra"],
    importedExerciseId: "2892",
    targetMuscle: "abs",
    primaryMuscles: ["abs"],
    secondaryMuscles: ["lower abs", "hip flexors", "core"],
    sourceCategory: "calisthenics",
    instructionsByLanguage: {
      "pt-BR": ["Deite-se de costas com os braços ao lado do corpo.", "Eleve as duas pernas um pouco acima do chão.", "Abra-as bem e depois cruze uma sobre a outra.", "Alterne qual perna fica por cima a cada repetição.", "Mantenha a lombar apoiada no chão."],
      "it-IT": ["Sdraiati sulla schiena con le braccia lungo i fianchi.", "Solleva entrambe le gambe di poco dal pavimento.", "Aprile, poi incrocia una gamba sopra l'altra.", "Alterna la gamba che sta sopra a ogni ripetizione.", "Mantieni la parte bassa della schiena aderente al pavimento."],
      "en-US": ["Lie on your back with arms by your sides.", "Lift both legs a little off the floor.", "Open them wide, then cross one over the other.", "Alternate which leg is on top with each rep.", "Keep your lower back flat on the floor."],
    },
    instructionsProvenance: { pt: "validated-translation", it: "opengym-i18n" },
  },
  {
    id: "abs_tesoura_vertical",
    canonicalNamePt: "Abs tesoura vertical",
    namesByLanguage: {
      "pt-BR": "Abs tesoura vertical",
      "it-IT": "Sforbiciata verticale",
      "en-US": "Vertical scissors",
    },
    aliasesByLanguage: {
      "pt-BR": ["tesoura vertical"],
      "it-IT": ["sforbiciata verticale"],
      "en-US": ["vertical scissors"],
    },
    muscleGroup: "abdomen",
    videoUrl: `${V}/abdomen-core/abs_tesoura_vertical.mp4`,
    sourceFileName: "abs_tesoura_vertical.mp4",
    videoProvider: "local",
    movementPattern: "alternado",
    equipment: "bodyweight",
    tags: ["abdomen", "core", "infra"],
    importedExerciseId: "2862",
    targetMuscle: "abs",
    primaryMuscles: ["abs"],
    secondaryMuscles: ["lower abs", "hip flexors", "hamstrings"],
    sourceCategory: "pilates",
    instructionsByLanguage: {
      "pt-BR": ["Deite-se de costas com o quadril elevado e as mãos apoiando-o.", "Eleve as pernas para cima.", "Desça uma perna enquanto a outra permanece elevada.", "Troque as pernas.", "Mantenha o movimento constante."],
      "it-IT": ["Sdraiati sulla schiena con i fianchi sollevati e le mani a sostenerli.", "Solleva le gambe verso l'alto.", "Abbassa una gamba mentre l'altra resta sollevata.", "Cambia gamba.", "Mantieni il movimento regolare."],
      "en-US": ["Lie on your back with your hips lifted and hands supporting them.", "Raise your legs up.", "Lower one leg while the other stays up.", "Switch legs.", "Keep the movement steady."],
    },
    instructionsProvenance: { pt: "validated-translation", it: "opengym-i18n" },
  },
  {
    id: "flexao_lateral_banco_romano",
    canonicalNamePt: "Flexão lateral banco romano",
    namesByLanguage: {
      "pt-BR": "Flexão lateral banco romano",
      "it-IT": "Flessione laterale alla panca romana",
      "en-US": "Lateral flexion roman bench",
    },
    aliasesByLanguage: {
      "pt-BR": ["banco romano lateral", "flexão lateral"],
      "it-IT": ["panca romana laterale"],
      "en-US": ["roman bench lateral flexion"],
    },
    muscleGroup: "abdomen",
    videoUrl: `${V}/abdomen-core/flexao_lateral_banco_romano.mp4`,
    sourceFileName: "flexao_lateral_banco_romano.mp4",
    videoProvider: "local",
    movementPattern: "flexao-lateral",
    equipment: "banco-romano",
    tags: ["abdomen", "core", "obliquo"],
  },
  {
    id: "perdigueiro",
    moveyourbodyId: "Ex28",
    contraindications: ["lower_back_injury", "wrist_pain", "knee_pain"],
    level: "beginner",
    canonicalNamePt: "Perdigueiro",
    namesByLanguage: {
      "pt-BR": "Perdigueiro",
      "it-IT": "Bird dog",
      "en-US": "Bird dog",
    },
    aliasesByLanguage: {
      "pt-BR": ["bird dog", "perdigueiro"],
      "it-IT": ["bird dog"],
      "en-US": ["bird dog"],
    },
    muscleGroup: "abdomen",
    videoUrl: `${V}/abdomen-core/perdigueiro.mp4`,
    sourceFileName: "perdigueiro.mp4",
    videoProvider: "local",
    movementPattern: "estabilizacao",
    equipment: "bodyweight",
    tags: ["core", "lombar", "estabilizacao"],
    importedExerciseId: "1241",
    targetMuscle: "spine",
    primaryMuscles: ["spine"],
    secondaryMuscles: ["glutes", "core", "front delts", "hamstrings"],
    sourceCategory: "calisthenics",
    instructionsByLanguage: {
      "pt-BR": ["Comece em quatro apoios, com as mãos sob os ombros e os joelhos sob o quadril.", "Estenda o braço direito para a frente e a perna esquerda para trás.", "Mantenha o quadril nivelado e as costas retas.", "Segure por um momento e retorne.", "Repita do outro lado e alterne."],
      "it-IT": ["Mettiti a quattro appoggi, con le mani sotto le spalle e le ginocchia sotto le anche.", "Estendi in avanti il braccio destro e indietro la gamba sinistra.", "Mantieni le anche alla stessa altezza e la schiena piatta.", "Mantieni la posizione per un momento, poi torna all'appoggio iniziale.", "Ripeti sull'altro lato e continua ad alternare."],
      "en-US": ["Start on all fours with hands under your shoulders and knees under your hips.", "Extend your right arm forward and left leg back.", "Keep your hips level and your back flat.", "Hold for a moment, then return.", "Repeat on the other side and alternate."],
    },
    instructionsProvenance: { pt: "validated-translation", it: "opengym-i18n" },
  },
  {
    id: "prancha_isometrica",
    moveyourbodyId: "Ex30",
    contraindications: ["lower_back_pain", "shoulder_pain"],
    level: "beginner",
    canonicalNamePt: "Prancha isométrica",
    namesByLanguage: {
      "pt-BR": "Prancha isométrica",
      "it-IT": "Plank isometrico",
      "en-US": "Isometric plank",
    },
    aliasesByLanguage: {
      "pt-BR": ["prancha", "plank", "isométrica"],
      "it-IT": ["plank", "tavola"],
      "en-US": ["plank"],
    },
    muscleGroup: "abdomen",
    // note: actual filename has typo "isomentrica" — using as-is
    videoUrl: `${V}/abdomen-core/prancha_isomentrica.mp4`,
    sourceFileName: "prancha_isomentrica.mp4",
    videoProvider: "local",
    demonstrationType: "isometric_hold",
    movementPattern: "isometrico",
    equipment: "bodyweight",
    tags: ["core", "estabilizacao"],
    importedExerciseId: "0463",
    targetMuscle: "abs",
    primaryMuscles: ["abs"],
    secondaryMuscles: ["core", "front delts", "glutes"],
    sourceCategory: "isometric",
    isometricHold: true,
    instructionsByLanguage: {
      "pt-BR": ["Deite-se de bruços e apoie-se nos antebraços, com os cotovelos sob os ombros.", "Eleve o quadril e os joelhos do chão, apoiando-se na ponta dos pés.", "Mantenha o corpo em linha reta da cabeça aos calcanhares.", "Contraia o abdômen e os glúteos.", "Segure por 20 a 60 segundos, respirando de forma constante.", "Não deixe o quadril cair nem subir demais."],
      "it-IT": ["Sdraiati a pancia in giù e sostieniti sugli avambracci, con i gomiti sotto le spalle.", "Solleva i fianchi e le ginocchia dal pavimento, appoggiandoti sulle punte dei piedi.", "Mantieni il corpo in linea retta dalla testa ai talloni.", "Contrai gli addominali e i glutei.", "Mantieni la posizione per 20-60 secondi respirando regolarmente.", "Non lasciare che i fianchi cedano o si sollevino troppo."],
      "en-US": ["Lie face down and prop yourself on your forearms, elbows under your shoulders.", "Lift your hips and knees off the floor, resting on your toes.", "Keep your body in a straight line from head to heels.", "Squeeze your abs and glutes.", "Hold for 20-60 seconds while breathing steadily.", "Don't let your hips sag or pike up."],
    },
    instructionsProvenance: { pt: "validated-translation", it: "opengym-i18n" },
  },
  {
    id: "prancha_lateral",
    moveyourbodyId: "Ex85",
    contraindications: ["wrist_injury", "shoulder_injury", "hip_injury", "lower_back_injury", "post_shoulder_surgery", "rotator_cuff_injury"],
    level: "intermediate",
    canonicalNamePt: "Prancha lateral",
    namesByLanguage: {
      "pt-BR": "Prancha lateral",
      "it-IT": "Plank laterale",
      "en-US": "Side plank",
    },
    aliasesByLanguage: {
      "pt-BR": ["prancha lateral", "plank lateral"],
      "it-IT": ["plank laterale"],
      "en-US": ["side plank"],
    },
    muscleGroup: "abdomen",
    videoUrl: `${V}/abdomen-core/prancha_lateral.mp4`,
    sourceFileName: "prancha_lateral.mp4",
    videoProvider: "local",
    movementPattern: "isometrico",
    equipment: "bodyweight",
    tags: ["core", "obliquo", "estabilizacao"],
    importedExerciseId: "0715",
    targetMuscle: "obliques",
    primaryMuscles: ["obliques"],
    secondaryMuscles: ["abdominals", "glutes", "front delts"],
    sourceCategory: "isometric",
    isometricHold: true,
    instructionsByLanguage: {
      "pt-BR": ["Deite-se de lado com o cotovelo sob o ombro e as pernas sobrepostas.", "Eleve o quadril até o corpo formar uma linha reta da cabeça aos pés.", "Mantenha o quadril alto e o pescoço neutro.", "Segure por 20 a 45 segundos.", "Desça com controle e troque de lado.", "Não deixe o quadril cair nem girar para a frente."],
      "it-IT": ["Sdraiati su un fianco con il gomito sotto la spalla e le gambe sovrapposte.", "Solleva le anche in modo che il corpo formi una linea retta dalla testa ai piedi.", "Mantieni le anche alte e il collo in posizione neutra.", "Mantieni la posizione per 20-45 secondi.", "Abbassati sotto controllo e cambia lato.", "Non lasciare che le anche cedano o ruotino in avanti."],
      "en-US": ["Lie on your side with your elbow under your shoulder and legs stacked.", "Lift your hips so your body forms a straight line from head to feet.", "Keep your hips high and your neck neutral.", "Hold for 20-45 seconds.", "Lower with control and switch sides.", "Don't let your hips drop or roll forward."],
    },
    instructionsProvenance: { pt: "validated-translation", it: "opengym-i18n" },
  },

  // ─── BRAÇOS ────────────────────────────────────────────────────────────────
  {
    id: "biceps_maquina",
    canonicalNamePt: "Bíceps máquina",
    namesByLanguage: {
      "pt-BR": "Bíceps máquina",
      "it-IT": "Curl alla macchina",
      "en-US": "Machine biceps curl",
    },
    aliasesByLanguage: {
      "pt-BR": ["rosca direta máquina", "curl máquina"],
      "it-IT": ["curl macchina"],
      "en-US": ["machine curl"],
    },
    muscleGroup: "bracos",
    videoUrl: `${V}/bracos/biceps_maquina.mp4`,
    sourceFileName: "biceps_maquina.mp4",
    videoProvider: "local",
    movementPattern: "flexao",
    equipment: "maquina",
    tags: ["biceps", "bracos"],
    importedExerciseId: "4336",
    targetMuscle: "biceps",
    primaryMuscles: ["biceps"],
    secondaryMuscles: ["brachialis", "forearms"],
    sourceCategory: "strength",
    machineKind: "biceps-curl",
    instructionsByLanguage: {
      "pt-BR": ["Ajuste o assento de modo que os cotovelos fiquem alinhados ao eixo da máquina.", "Segure as alças com as palmas para cima.", "Flexione as alças em direção aos ombros.", "Contraia o bíceps no topo.", "Desça lentamente até os braços ficarem quase estendidos."],
      "it-IT": ["Regola il sedile in modo che i gomiti siano allineati con il perno della macchina.", "Afferra le maniglie con i palmi rivolti verso l'alto.", "Fletti i gomiti portando le maniglie verso le spalle.", "Contrai i bicipiti nella posizione alta.", "Abbassa lentamente finché le braccia sono quasi distese."],
      "en-US": ["Adjust the seat so your elbows line up with the machine pivot.", "Grip the handles with palms up.", "Curl the handles toward your shoulders.", "Squeeze your biceps at the top.", "Lower slowly until your arms are nearly straight."],
    },
    instructionsProvenance: { pt: "validated-translation", it: "opengym-i18n" },
  },
  {
    id: "biceps_frontal_unilateral_polia",
    canonicalNamePt: "Bíceps frontal unilateral polia",
    namesByLanguage: {
      "pt-BR": "Bíceps frontal unilateral polia",
      "it-IT": "Curl frontale unilaterale al cavo",
      "en-US": "Unilateral cable biceps curl",
    },
    aliasesByLanguage: {
      "pt-BR": ["rosca frontal polia", "curl unilateral frontal"],
      "it-IT": ["curl unilaterale cavo"],
      "en-US": ["cable curl unilateral"],
    },
    muscleGroup: "bracos",
    videoUrl: `${V}/bracos/bicipes_frontal_unilateral_polia.mp4`,
    sourceFileName: "bicipes_frontal_unilateral_polia.mp4",
    videoProvider: "local",
    movementPattern: "flexao",
    equipment: "polia",
    tags: ["biceps", "bracos"],
    importedExerciseId: "4838",
    targetMuscle: "biceps",
    primaryMuscles: ["biceps"],
    secondaryMuscles: ["brachialis", "forearms"],
    sourceCategory: "strength",
    instructionsByLanguage: {
      "pt-BR": ["Prenda uma alça em uma polia baixa e fique de frente para a máquina.", "Segure a alça com uma mão, com o cotovelo ao lado do corpo.", "Flexione a alça em direção ao ombro.", "Contraia o bíceps no topo.", "Desça lentamente e troque de braço."],
      "it-IT": ["Collega una maniglia a un cavo basso e mettiti di fronte alla macchina.", "Afferra la maniglia con una mano e tieni il gomito lungo il fianco.", "Fletti il gomito e porta la maniglia verso la spalla.", "Contrai il bicipite nella posizione più alta.", "Abbassati lentamente e cambia braccio."],
      "en-US": ["Attach a handle to a low cable and stand facing the machine.", "Hold the handle with one hand, elbow at your side.", "Curl the handle toward your shoulder.", "Squeeze your biceps at the top.", "Lower slowly and switch arms."],
    },
    instructionsProvenance: { pt: "validated-translation", it: "opengym-i18n" },
  },
  {
    id: "biceps_lateral_unilateral_polia",
    canonicalNamePt: "Bíceps lateral unilateral polia",
    namesByLanguage: {
      "pt-BR": "Bíceps lateral unilateral polia",
      "it-IT": "Curl laterale unilaterale al cavo",
      "en-US": "Lateral unilateral cable curl",
    },
    aliasesByLanguage: {
      "pt-BR": ["rosca lateral polia"],
      "it-IT": ["curl laterale cavo"],
      "en-US": ["lateral cable curl"],
    },
    muscleGroup: "bracos",
    videoUrl: `${V}/bracos/bicipes_lateral_unilateral_polia.mp4`,
    sourceFileName: "bicipes_lateral_unilateral_polia.mp4",
    videoProvider: "local",
    movementPattern: "flexao",
    equipment: "polia",
    tags: ["biceps", "bracos"],
  },
  {
    id: "paralelas_gravitron",
    canonicalNamePt: "Paralelas gravitron",
    namesByLanguage: {
      "pt-BR": "Paralelas gravitron",
      "it-IT": "Dip assistite al gravitron",
      "en-US": "Assisted dips gravitron",
    },
    aliasesByLanguage: {
      "pt-BR": ["paralela assistida", "gravitron", "dip assistido"],
      "it-IT": ["dip assistite", "gravitron"],
      "en-US": ["assisted dips", "gravitron"],
    },
    muscleGroup: "bracos",
    videoUrl: `${V}/bracos/paralelas_gravitron.mp4`,
    sourceFileName: "paralelas_gravitron.mp4",
    videoProvider: "local",
    movementPattern: "empurrar",
    equipment: "gravitron",
    tags: ["triceps", "peito", "bracos"],
    importedExerciseId: "0019",
    targetMuscle: "triceps",
    primaryMuscles: ["triceps"],
    secondaryMuscles: ["chest", "front delts"],
    sourceCategory: "strength",
    machineKind: "assisted-pullup",
    instructionsByLanguage: {
      "pt-BR": ["Ajuste a máquina para o peso e a altura desejados.", "Ajoelhe-se sobre o apoio, de frente para a máquina, segurando as alças com as mãos.", "Abaixe o corpo flexionando os cotovelos, mantendo as costas retas e próximas à máquina.", "Faça uma breve pausa na parte inferior e, em seguida, empurre o corpo de volta à posição inicial.", "Repita pelo número desejado de repetições."],
      "it-IT": ["Regola la macchina in base al peso e all'altezza desiderati.", "Inginocchiati sul tappetino di fronte alla macchina e afferra le maniglie.", "Abbassa il corpo piegando i gomiti, mantenendo la schiena dritta e vicina alla macchina.", "Fai una pausa per un momento in basso, quindi spingiti indietro fino alla posizione di partenza.", "Ripeti per il numero di ripetizioni desiderato."],
      "en-US": ["Adjust the machine to your desired weight and height.", "Kneel down on the pad facing the machine, with your hands gripping the handles.", "Lower your body by bending your elbows, keeping your back straight and close to the machine.", "Pause for a moment at the bottom, then push yourself back up to the starting position.", "Repeat for the desired number of repetitions."],
    },
    instructionsProvenance: { pt: "opengym-i18n", it: "opengym-i18n" },
  },
  {
    id: "rosca_alternada",
    canonicalNamePt: "Rosca alternada",
    namesByLanguage: {
      "pt-BR": "Rosca alternada",
      "it-IT": "Curl alternato",
      "en-US": "Alternating dumbbell curl",
    },
    aliasesByLanguage: {
      "pt-BR": ["rosca alternada", "curl alternado"],
      "it-IT": ["curl alternato"],
      "en-US": ["alternating curl"],
    },
    muscleGroup: "bracos",
    videoUrl: `${V}/bracos/rosca_alternada.mp4`,
    sourceFileName: "rosca_alternada.mp4",
    videoProvider: "local",
    movementPattern: "flexao",
    equipment: "halter",
    tags: ["biceps", "bracos"],
    importedExerciseId: "0285",
    targetMuscle: "biceps",
    primaryMuscles: ["biceps"],
    secondaryMuscles: ["forearms"],
    sourceCategory: "strength",
    instructionsByLanguage: {
      "pt-BR": ["Fique em pé com o corpo ereto, segurando um halter em cada mão, com as palmas voltadas para a frente e os braços totalmente estendidos.", "Mantendo os braços imóveis, expire e flexione os cotovelos para elevar os pesos enquanto contrai os bíceps.", "Continue elevando os halteres até contrair completamente os bíceps e os halteres chegarem à altura dos ombros.", "Mantenha a posição contraída por uma breve pausa, contraindo bem os bíceps.", "Inspire e comece a abaixar lentamente os halteres de volta à posição inicial.", "Repita pelo número desejado de repetições, alternando os braços."],
      "it-IT": ["Stai dritto con un manubrio in ogni mano, palmi rivolti in avanti e braccia completamente estese.", "Mantenendo ferme le braccia superiori, espira e solleva i pesi mentre contrai i bicipiti.", "Continua ad alzare i manubri finché i bicipiti non sono completamente contratti e i manubri non sono all'altezza delle spalle.", "Mantieni la posizione contratta per una breve pausa mentre stringi i bicipiti.", "Inspira e inizia lentamente ad abbassare i manubri fino alla posizione iniziale.", "Ripeti per il numero desiderato di ripetizioni, alternando le braccia."],
      "en-US": ["Stand up straight with a dumbbell in each hand, palms facing forward and arms fully extended.", "Keeping your upper arms stationary, exhale and curl the weights while contracting your biceps.", "Continue to raise the dumbbells until your biceps are fully contracted and the dumbbells are at shoulder level.", "Hold the contracted position for a brief pause as you squeeze your biceps.", "Inhale and slowly begin to lower the dumbbells back to the starting position.", "Repeat for the desired number of repetitions, alternating arms."],
    },
    instructionsProvenance: { pt: "opengym-i18n", it: "opengym-i18n" },
  },
  {
    id: "rosca_alternada_halter_sentado",
    canonicalNamePt: "Rosca alternada halter sentado",
    namesByLanguage: {
      "pt-BR": "Rosca alternada halter sentado",
      "it-IT": "Curl alternato con manubri seduto",
      "en-US": "Seated alternating dumbbell curl",
    },
    aliasesByLanguage: {
      "pt-BR": ["rosca inclinada", "rosca sentado", "curl sentado"],
      "it-IT": ["curl alternato seduto", "curl inclinato"],
      "en-US": ["seated curl", "incline curl"],
    },
    muscleGroup: "bracos",
    videoUrl: `${V}/bracos/rosca_alternada_halter_sentado.mp4`,
    sourceFileName: "rosca_alternada_halter_sentado.mp4",
    videoProvider: "local",
    movementPattern: "flexao",
    equipment: "halter",
    tags: ["biceps", "bracos"],
    importedExerciseId: "3761",
    targetMuscle: "biceps",
    primaryMuscles: ["biceps"],
    secondaryMuscles: ["brachialis", "forearms"],
    sourceCategory: "strength",
    instructionsByLanguage: {
      "pt-BR": ["Sente-se ereto segurando um halter em cada mão, com os braços estendidos para baixo.", "Mantenha os cotovelos ao lado do corpo.", "Flexione um halter até a altura do ombro.", "Desça lentamente.", "Alterne os braços e evite balançar o corpo."],
      "it-IT": ["Siediti con il busto eretto, tenendo un manubrio in ciascuna mano e le braccia lungo i fianchi.", "Tieni i gomiti vicino ai fianchi.", "Porta un manubrio verso la spalla flettendo il gomito.", "Abbassa lentamente.", "Alterna le braccia ed evita di dondolare."],
      "en-US": ["Sit upright holding a dumbbell in each hand with arms hanging.", "Keep your elbows by your sides.", "Curl one dumbbell up to shoulder height.", "Lower slowly.", "Alternate arms and avoid swinging."],
    },
    instructionsProvenance: { pt: "validated-translation", it: "opengym-i18n" },
  },
  {
    id: "rosca_martelo_alternada",
    canonicalNamePt: "Rosca martelo alternada",
    namesByLanguage: {
      "pt-BR": "Rosca martelo alternada",
      "it-IT": "Curl martello alternato",
      "en-US": "Alternating hammer curl",
    },
    aliasesByLanguage: {
      "pt-BR": ["rosca martelo", "hammer curl"],
      "it-IT": ["curl martello"],
      "en-US": ["hammer curl"],
    },
    muscleGroup: "bracos",
    videoUrl: `${V}/bracos/rosca_martelo_alternada.mp4`,
    sourceFileName: "rosca_martelo_alternada.mp4",
    videoProvider: "local",
    movementPattern: "flexao",
    equipment: "halter",
    tags: ["biceps", "bracos"],
  },
  {
    id: "rosca_polia_corda",
    canonicalNamePt: "Rosca polia corda",
    namesByLanguage: {
      "pt-BR": "Rosca polia corda",
      "it-IT": "Curl al cavo con corda",
      "en-US": "Cable rope curl",
    },
    aliasesByLanguage: {
      "pt-BR": ["rosca corda", "curl corda"],
      "it-IT": ["curl cavo corda"],
      "en-US": ["rope curl"],
    },
    muscleGroup: "bracos",
    videoUrl: `${V}/bracos/rosca_polia_corda.mp4`,
    sourceFileName: "rosca_polia_corda.mp4",
    videoProvider: "local",
    movementPattern: "flexao",
    equipment: "polia",
    tags: ["biceps", "bracos"],
    importedExerciseId: "0165",
    targetMuscle: "biceps",
    primaryMuscles: ["biceps"],
    secondaryMuscles: ["forearms"],
    sourceCategory: "strength",
    instructionsByLanguage: {
      "pt-BR": ["Fique em pé com o tronco ereto, os pés afastados na largura dos ombros e os joelhos levemente flexionados.", "Segure a corda do cabo com uma pegada supinada, as palmas voltadas uma para a outra e os braços completamente estendidos.", "Mantendo os braços imóveis, expire e flexione os cotovelos, elevando a carga enquanto contrai os bíceps.", "Continue elevando a corda do cabo até que os bíceps estejam completamente contraídos e a corda esteja na altura dos ombros.", "Mantenha a posição contraída por uma breve pausa, contraindo bem os bíceps.", "Inspire e comece a abaixar lentamente a corda do cabo de volta à posição inicial.", "Repita pelo número desejado de repetições."],
      "it-IT": ["Stai in piedi dritti con i piedi larghi alle spalle e con una leggera piega delle ginocchia.", "Tieni l'attacco della corda con una presa supina, palmi rivolti l'uno verso l'altro e le braccia completamente estese.", "Mantenendo ferme le braccia superiori, espira e solleva i pesi mentre contrai i bicipiti.", "Continua ad alzare l'attacco della corda del cavo finché i bicipiti non sono completamente contratti e la corda non è all'altezza delle spalle.", "Mantieni la posizione contratta per una breve pausa mentre stringi i bicipiti.", "Inspira e inizia lentamente ad abbassare il collegamento della corda del cavo fino alla posizione iniziale.", "Ripeti per il numero desiderato di ripetizioni."],
      "en-US": ["Stand upright with your feet shoulder-width apart and a slight bend in your knees.", "Hold the cable rope attachment with an underhand grip, palms facing each other, and your arms fully extended.", "Keeping your upper arms stationary, exhale and curl the weights while contracting your biceps.", "Continue to raise the cable rope attachment until your biceps are fully contracted and the rope is at shoulder level.", "Hold the contracted position for a brief pause as you squeeze your biceps.", "Inhale and slowly begin to lower the cable rope attachment back to the starting position.", "Repeat for the desired number of repetitions."],
    },
    instructionsProvenance: { pt: "opengym-i18n", it: "opengym-i18n" },
  },
  {
    id: "rosca_unilateral_halter_sentado",
    canonicalNamePt: "Rosca unilateral halter sentado",
    namesByLanguage: {
      "pt-BR": "Rosca unilateral halter sentado",
      "it-IT": "Curl unilaterale con manubrio seduto",
      "en-US": "Seated unilateral dumbbell curl",
    },
    aliasesByLanguage: {
      "pt-BR": ["rosca unilateral sentado"],
      "it-IT": ["curl unilaterale seduto"],
      "en-US": ["unilateral seated curl"],
    },
    muscleGroup: "bracos",
    videoUrl: `${V}/bracos/rosca_unilareal_halter_sentado.mp4`,
    sourceFileName: "rosca_unilareal_halter_sentado.mp4",
    videoProvider: "local",
    movementPattern: "flexao",
    equipment: "halter",
    tags: ["biceps", "bracos"],
  },
  {
    id: "triceps_barra_v_cabo",
    wfvSlug: "cable-tricep-extension-with-v-bar",
    level: "beginner",
    canonicalNamePt: "Tríceps barra V cabo",
    namesByLanguage: {
      "pt-BR": "Tríceps barra V cabo",
      "it-IT": "Pushdown barra V al cavo",
      "en-US": "Cable V-bar triceps pushdown",
    },
    aliasesByLanguage: {
      "pt-BR": ["tríceps corda", "tríceps barra v", "pushdown"],
      "it-IT": ["pushdown barra v", "tricipite cavo"],
      "en-US": ["v-bar pushdown", "triceps pushdown"],
    },
    muscleGroup: "bracos",
    videoUrl: `${V}/bracos/triceps_barra_v_cabo.mp4`,
    sourceFileName: "triceps_barra_v_cabo.mp4",
    videoProvider: "local",
    movementPattern: "extensao",
    equipment: "polia",
    tags: ["triceps", "bracos"],
    importedExerciseId: "0241",
    targetMuscle: "triceps",
    primaryMuscles: ["triceps"],
    secondaryMuscles: ["forearms"],
    sourceCategory: "strength",
    instructionsByLanguage: {
      "pt-BR": ["Prenda uma barra V à máquina de cabos na regulagem mais alta.", "Fique em pé de frente para a máquina de cabos, com os pés afastados na largura dos ombros.", "Segure a barra V com uma pegada pronada, as palmas voltadas para baixo e as mãos afastadas na largura dos ombros.", "Mantenha os cotovelos próximos ao tronco e os braços imóveis durante todo o exercício.", "Contraia os tríceps e expire enquanto empurra a barra V para baixo até estender completamente os braços.", "Faça uma breve pausa embaixo do movimento, contraindo bem os tríceps.", "Inspire enquanto retorna lentamente a barra V à posição inicial, mantendo o controle.", "Repita pelo número desejado de repetições."],
      "it-IT": ["Collega un attacco a V-bar alla macchina a cavo al massimo dei punti.", "Stai di fronte alla macchina per cavi con i piedi a larghezza delle spalle.", "Afferra la V-bar con una presa prona, i palmi rivolti verso il basso e le mani alla larghezza delle spalle.", "Tieni i gomiti vicini ai fianchi e le braccia superiori ferme durante l'esercizio.", "Attiva i tricipiti ed espira mentre spingi la V-bar verso il basso finché le braccia non sono completamente estese.", "Fermati un attimo alla base del movimento, stringendo i tricipiti.", "Inspira mentre riporti lentamente la V-bar alla posizione di partenza, mantenendo il controllo.", "Ripeti per il numero desiderato di ripetizioni."],
      "en-US": ["Attach a v-bar attachment to the cable machine at the highest setting.", "Stand facing the cable machine with your feet shoulder-width apart.", "Grasp the v-bar with an overhand grip, palms facing down, and your hands shoulder-width apart.", "Keep your elbows close to your sides and your upper arms stationary throughout the exercise.", "Engage your triceps and exhale as you push the v-bar down until your arms are fully extended.", "Pause for a moment at the bottom of the movement, squeezing your triceps.", "Inhale as you slowly return the v-bar to the starting position, maintaining control.", "Repeat for the desired number of repetitions."],
    },
    instructionsProvenance: { pt: "opengym-i18n", it: "opengym-i18n" },
  },
  {
    id: "triceps_coice_cabo",
    canonicalNamePt: "Tríceps coice cabo",
    namesByLanguage: {
      "pt-BR": "Tríceps coice cabo",
      "it-IT": "Kickback al cavo",
      "en-US": "Cable triceps kickback",
    },
    aliasesByLanguage: {
      "pt-BR": ["coice tríceps", "kickback cabo"],
      "it-IT": ["kickback cavo"],
      "en-US": ["cable kickback"],
    },
    muscleGroup: "bracos",
    videoUrl: `${V}/bracos/triceps_coice_cabo.mp4`,
    sourceFileName: "triceps_coice_cabo.mp4",
    videoProvider: "local",
    movementPattern: "extensao",
    equipment: "polia",
    tags: ["triceps", "bracos"],
    importedExerciseId: "0860",
    targetMuscle: "triceps",
    primaryMuscles: ["triceps"],
    secondaryMuscles: ["front delts"],
    sourceCategory: "strength",
    instructionsByLanguage: {
      "pt-BR": ["Fique em pé de frente para uma máquina de cabos, com os pés afastados na largura dos ombros.", "Segure a alça do cabo com a mão direita e dê um passo para trás para criar tensão no cabo.", "Flexione levemente os joelhos e incline o tronco para a frente a partir do quadril, mantendo as costas retas.", "Mantenha o braço próximo ao corpo e o cotovelo flexionado a 90 graus.", "Estenda o antebraço para trás, esticando completamente o braço.", "Faça uma breve pausa e, em seguida, retorne lentamente à posição inicial.", "Repita pelo número desejado de repetições e depois troque de lado."],
      "it-IT": ["Stai di fronte a una macchina per cavi con i piedi distanti alla larghezza delle spalle.", "Tieni la maniglia del cavo con la mano destra e fai un passo indietro per creare tensione nel cavo.", "Piega leggermente le ginocchia e piega in avanti ai fianchi, mantenendo la schiena dritta.", "Tieni il braccio superiore vicino al corpo e il gomito piegato a 90 gradi.", "Allunga l'avambraccio all'indietro, raddrizzando completamente il braccio.", "Fermati un attimo, poi torna lentamente alla posizione iniziale.", "Ripeti per il numero desiderato di ripetizioni, poi cambia lato."],
      "en-US": ["Stand facing a cable machine with your feet shoulder-width apart.", "Hold the cable handle with your right hand and step back to create tension in the cable.", "Bend your knees slightly and hinge forward at the hips, keeping your back straight.", "Keep your upper arm close to your body and your elbow bent at a 90-degree angle.", "Extend your forearm backward, straightening your arm fully.", "Pause for a moment, then slowly return to the starting position.", "Repeat for the desired number of repetitions, then switch sides."],
    },
    instructionsProvenance: { pt: "opengym-i18n", it: "opengym-i18n" },
  },
  {
    id: "triceps_coice_halter_banco",
    canonicalNamePt: "Tríceps coice halter apoio banco",
    namesByLanguage: {
      "pt-BR": "Tríceps coice halter apoio banco",
      "it-IT": "Kickback con manubrio appoggiato alla panca",
      "en-US": "Dumbbell kickback on bench",
    },
    aliasesByLanguage: {
      "pt-BR": ["coice halter banco", "kickback halter"],
      "it-IT": ["kickback manubrio"],
      "en-US": ["dumbbell kickback"],
    },
    muscleGroup: "bracos",
    videoUrl: `${V}/bracos/triceps_coice_halter_apoio_banco.mp4`,
    sourceFileName: "triceps_coice_halter_apoio_banco.mp4",
    videoProvider: "local",
    movementPattern: "extensao",
    equipment: "halter",
    tags: ["triceps", "bracos"],
  },
  {
    id: "triceps_frances_cabo",
    canonicalNamePt: "Tríceps francês cabo",
    namesByLanguage: {
      "pt-BR": "Tríceps francês cabo",
      "it-IT": "French press al cavo",
      "en-US": "Cable overhead triceps extension",
    },
    aliasesByLanguage: {
      "pt-BR": ["tríceps francês", "french press cabo"],
      "it-IT": ["french press cavo", "tricipite overhead"],
      "en-US": ["overhead cable extension", "french press cable"],
    },
    muscleGroup: "bracos",
    videoUrl: `${V}/bracos/triceps_frances_cabo.mp4`,
    sourceFileName: "triceps_frances_cabo.mp4",
    videoProvider: "local",
    movementPattern: "extensao",
    equipment: "polia",
    tags: ["triceps", "bracos"],
    importedExerciseId: "0194",
    targetMuscle: "triceps",
    primaryMuscles: ["triceps"],
    secondaryMuscles: ["front delts"],
    sourceCategory: "strength",
    instructionsByLanguage: {
      "pt-BR": ["Prenda uma corda à parte alta de uma máquina de cabos.", "Fique em pé de costas para a máquina, com os pés afastados na largura dos ombros.", "Segure a corda com as duas mãos, com as palmas voltadas uma para a outra, e leve as mãos acima da cabeça.", "Mantenha os braços próximos à cabeça e os cotovelos apontados para a frente.", "Abaixe lentamente a corda atrás da cabeça, flexionando os cotovelos.", "Faça uma breve pausa e, em seguida, estenda os braços para cima de volta à posição inicial.", "Repita pelo número desejado de repetições."],
      "it-IT": ["Attacca una corda a una macchina per cavi in una posizione alta.", "Mettiti di spalle alla macchina con i piedi a larghezza delle spalle.", "Afferra la corda con entrambe le mani, palmi rivolti l'uno verso l'altro, e porta le mani sopra la testa.", "Tieni le braccia superiori vicine alla testa e i gomiti rivolti in avanti.", "Abbassa lentamente la corda dietro la testa piegando i gomiti.", "Fermati un attimo, poi rialza le braccia fino alla posizione iniziale.", "Ripeti per il numero desiderato di ripetizioni."],
      "en-US": ["Attach a rope to a cable machine at a high position.", "Stand facing away from the machine with your feet shoulder-width apart.", "Grasp the rope with both hands, palms facing each other, and bring your hands above your head.", "Keep your upper arms close to your head and your elbows pointing forward.", "Slowly lower the rope behind your head by bending your elbows.", "Pause for a moment, then extend your arms back up to the starting position.", "Repeat for the desired number of repetitions."],
    },
    instructionsProvenance: { pt: "opengym-i18n", it: "opengym-i18n" },
  },
  {
    id: "triceps_polia_alta",
    canonicalNamePt: "Tríceps polia alta",
    namesByLanguage: {
      "pt-BR": "Tríceps polia alta",
      "it-IT": "Estensione tricipite polia alta",
      "en-US": "High cable triceps extension",
    },
    aliasesByLanguage: {
      "pt-BR": ["tríceps polia", "polia alta tríceps"],
      "it-IT": ["tricipite polia alta"],
      "en-US": ["high cable extension"],
    },
    muscleGroup: "bracos",
    videoUrl: `${V}/bracos/triceps_frences_polia_alta.mp4`,
    sourceFileName: "triceps_frences_polia_alta.mp4",
    videoProvider: "local",
    movementPattern: "extensao",
    equipment: "polia",
    tags: ["triceps", "bracos"],
    importedExerciseId: "1722",
    targetMuscle: "triceps",
    primaryMuscles: ["triceps"],
    secondaryMuscles: ["side delts"],
    sourceCategory: "strength",
    instructionsByLanguage: {
      "pt-BR": ["Prenda uma corda a uma polia alta e fique em pé de costas para a máquina.", "Segure a corda com as duas mãos e estenda os braços acima da cabeça.", "Mantenha os cotovelos próximos à cabeça e os braços imóveis.", "Abaixe lentamente a corda atrás da cabeça, flexionando os cotovelos.", "Faça uma breve pausa e, em seguida, estenda os braços de volta à posição inicial.", "Repita pelo número desejado de repetições."],
      "it-IT": ["Attacca una corda a una carrucola alta e mettiti di spalle alla macchina.", "Afferra la corda con entrambe le mani e estendi le braccia sopra la testa.", "Tieni i gomiti vicini alla testa e le braccia superiori ferme.", "Abbassa lentamente la corda dietro la testa piegando i gomiti.", "Fermati un attimo, poi riporta le braccia alla posizione iniziale.", "Ripeti per il numero desiderato di ripetizioni."],
      "en-US": ["Attach a rope to a high pulley and stand facing away from the machine.", "Grasp the rope with both hands and extend your arms overhead.", "Keep your elbows close to your head and your upper arms stationary.", "Slowly lower the rope behind your head by bending your elbows.", "Pause for a moment, then extend your arms back to the starting position.", "Repeat for the desired number of repetitions."],
    },
    instructionsProvenance: { pt: "opengym-i18n", it: "opengym-i18n" },
  },
  {
    id: "triceps_martelo_maquina",
    canonicalNamePt: "Tríceps martelo máquina",
    namesByLanguage: {
      "pt-BR": "Tríceps martelo máquina",
      "it-IT": "Tricipite martello alla macchina",
      "en-US": "Machine hammer triceps",
    },
    aliasesByLanguage: {
      "pt-BR": ["martelo máquina", "tríceps máquina martelo"],
      "it-IT": ["tricipite macchina martello"],
      "en-US": ["machine triceps hammer"],
    },
    muscleGroup: "bracos",
    videoUrl: `${V}/bracos/triceps_martelo_maquina.mp4`,
    sourceFileName: "triceps_martelo_maquina.mp4",
    videoProvider: "local",
    movementPattern: "extensao",
    equipment: "maquina",
    tags: ["triceps", "bracos"],
  },
  {
    id: "triceps_testa_barra",
    wfvSlug: "ez-bar-skullcrusher",
    level: "intermediate",
    jointEffort: "wrist",
    canonicalNamePt: "Tríceps testa barra",
    namesByLanguage: {
      "pt-BR": "Tríceps testa barra",
      "it-IT": "French press con bilanciere",
      "en-US": "EZ bar skull crusher",
    },
    aliasesByLanguage: {
      "pt-BR": ["skull crusher", "testa barra"],
      "it-IT": ["skull crusher", "french press bilanciere"],
      "en-US": ["skull crusher", "lying triceps extension"],
    },
    muscleGroup: "bracos",
    videoUrl: `${V}/bracos/triceps_testa_barra.mp4`,
    sourceFileName: "triceps_testa_barra.mp4",
    videoProvider: "local",
    movementPattern: "extensao",
    equipment: "barra",
    tags: ["triceps", "bracos"],
    importedExerciseId: "0060",
    targetMuscle: "triceps",
    primaryMuscles: ["triceps"],
    secondaryMuscles: ["front delts"],
    sourceCategory: "strength",
    instructionsByLanguage: {
      "pt-BR": ["Deite-se de costas em um banco, com os pés apoiados no chão e a cabeça na extremidade do banco.", "Segure a barra com uma pegada pronada, com as mãos afastadas na largura dos ombros, e estenda os braços para cima, acima do peito.", "Mantendo os braços imóveis, abaixe lentamente a barra em direção à testa flexionando os cotovelos.", "Faça uma breve pausa quando a barra estiver logo acima da testa e, em seguida, estenda os braços para retornar à posição inicial.", "Repita pelo número desejado de repetições."],
      "it-IT": ["Sdraiati su una panca con i piedi appoggiati a terra e la testa all'estremità della panca.", "Tieni il bilanciere con una presa prona, le mani alla larghezza delle spalle ed estendi le braccia verso l'alto sul petto.", "Mantenendo ferma la parte superiore delle braccia, abbassare lentamente il bilanciere verso la fronte piegando i gomiti.", "Fai una pausa per un momento quando il bilanciere è appena sopra la fronte, quindi estendi le braccia fino alla posizione iniziale.", "Ripeti per il numero di ripetizioni desiderato."],
      "en-US": ["Lie flat on a bench with your feet flat on the ground and your head at the end of the bench.", "Hold the barbell with an overhand grip, hands shoulder-width apart, and extend your arms straight up over your chest.", "Keeping your upper arms stationary, slowly lower the barbell towards your forehead by bending your elbows.", "Pause for a moment when the barbell is just above your forehead, then extend your arms back up to the starting position.", "Repeat for the desired number of repetitions."],
    },
    instructionsProvenance: { pt: "opengym-i18n", it: "opengym-i18n" },
  },

  // ─── COSTAS ────────────────────────────────────────────────────────────────
  {
    id: "crucifixo_inverso_maquina",
    wfvSlug: "machine-reverse-fly",
    level: "beginner",
    canonicalNamePt: "Crucifixo inverso máquina",
    namesByLanguage: {
      "pt-BR": "Crucifixo inverso máquina",
      "it-IT": "Croci inverse alla macchina",
      "en-US": "Reverse fly machine",
    },
    aliasesByLanguage: {
      "pt-BR": ["crucifixo inverso", "voador inverso"],
      "it-IT": ["croci inverse", "pec deck inverso"],
      "en-US": ["reverse fly", "rear delt machine"],
    },
    muscleGroup: "costas",
    videoUrl: `${V}/costas/crucifixo_inverso_maquina.mp4`,
    sourceFileName: "crucifixo_inverso_maquina.mp4",
    videoProvider: "local",
    movementPattern: "puxar",
    equipment: "maquina",
    tags: ["costas", "deltoides-posterior"],
    importedExerciseId: "0602",
    targetMuscle: "rear delts",
    primaryMuscles: ["rear-delts"],
    secondaryMuscles: ["trapezius", "rhomboids"],
    sourceCategory: "strength",
    machineKind: "pec-deck",
    instructionsByLanguage: {
      "pt-BR": ["Ajuste a altura do assento e posicione-se na máquina com o peito apoiado no encosto acolchoado e os pés apoiados no chão.", "Segure as alças com uma pegada pronada e mantenha os braços levemente flexionados.", "Expire e aproxime as escápulas enquanto puxa as alças para trás e para fora, afastando-as do corpo.", "Faça uma breve pausa no pico da contração e, em seguida, inspire e retorne lentamente à posição inicial.", "Repita pelo número desejado de repetições."],
      "it-IT": ["Regola l'altezza del sedile e posizionati sulla macchina con il petto contro l'imbottitura e i piedi appoggiati sul pavimento.", "Afferra le maniglie con una presa prona e tieni le braccia leggermente piegate.", "Espira e stringi insieme le scapole mentre tiri le maniglie indietro e verso l'esterno, lontano dal corpo.", "Fermati per un momento al picco della contrazione, quindi inspira e ritorna lentamente alla posizione di partenza.", "Ripeti per il numero di ripetizioni desiderato."],
      "en-US": ["Adjust the seat height and position yourself on the machine with your chest against the pad and your feet flat on the floor.", "Grasp the handles with an overhand grip and keep your arms slightly bent.", "Exhale and squeeze your shoulder blades together as you pull the handles back and outward, away from your body.", "Pause for a moment at the peak contraction, then inhale and slowly return to the starting position.", "Repeat for the desired number of repetitions."],
    },
    instructionsProvenance: { pt: "opengym-i18n", it: "opengym-i18n" },
  },
  {
    id: "puxada_atras_maquina",
    canonicalNamePt: "Puxada atrás máquina",
    namesByLanguage: {
      "pt-BR": "Puxada atrás máquina",
      "it-IT": "Lat machine dietro",
      "en-US": "Behind-the-neck lat pulldown",
    },
    aliasesByLanguage: {
      "pt-BR": ["puxada atrás", "lat machine atrás"],
      "it-IT": ["lat machine dietro"],
      "en-US": ["behind-neck pulldown"],
    },
    muscleGroup: "costas",
    videoUrl: `${V}/costas/puxada_atras_maquina.mp4`,
    sourceFileName: "puxada_atras_maquina.mp4",
    videoProvider: "local",
    movementPattern: "puxar",
    equipment: "maquina",
    tags: ["costas", "dorsais"],
    importedExerciseId: "1325",
    targetMuscle: "lats",
    primaryMuscles: ["lats"],
    secondaryMuscles: ["biceps", "rhomboids", "rear delts"],
    sourceCategory: "strength",
    instructionsByLanguage: {
      "pt-BR": ["Sente-se na estação de puxada com as coxas embaixo dos apoios.", "Segure a barra com pegada pronada aberta, braços estendidos.", "Incline a cabeça levemente para a frente e puxe a barra para baixo, atrás da cabeça, até a base da nuca.", "Faça uma pausa e contraia as escápulas.", "Deixe a barra subir lentamente até os braços ficarem estendidos."],
      "it-IT": ["Siediti alla lat machine con le cosce sotto i cuscini.", "Afferra la barra larga con presa prona, braccia tese.", "Inclina leggermente la testa in avanti e tira la barra dietro la testa fino alla base del collo.", "Fai una pausa e stringi le scapole.", "Lascia risalire lentamente la barra finché le braccia non sono tese."],
      "en-US": ["Sit at the pulldown station with your thighs under the pads.", "Grip the bar wide with an overhand grip, arms straight.", "Tilt your head slightly forward and pull the bar down behind your head to the base of your neck.", "Pause and squeeze your shoulder blades.", "Let the bar rise slowly until your arms are straight."],
    },
    instructionsProvenance: { pt: "opengym-i18n", it: "opengym-i18n" },
  },
  {
    id: "puxada_frente",
    wfvSlug: "lat-pull-down",
    level: "beginner",
    canonicalNamePt: "Puxada frente",
    namesByLanguage: {
      "pt-BR": "Puxada frente",
      "it-IT": "Lat machine avanti",
      "en-US": "Lat pulldown",
    },
    aliasesByLanguage: {
      "pt-BR": ["puxada frente", "lat machine frente", "pulley frente"],
      "it-IT": ["lat machine", "pulley alto"],
      "en-US": ["lat pulldown", "cable pulldown"],
    },
    muscleGroup: "costas",
    videoUrl: `${V}/costas/puxada_frente.mp4`,
    sourceFileName: "puxada_frente.mp4",
    videoProvider: "local",
    movementPattern: "puxar",
    equipment: "maquina",
    tags: ["costas", "dorsais"],
    importedExerciseId: "0198",
    targetMuscle: "lats",
    primaryMuscles: ["lats"],
    secondaryMuscles: ["biceps", "forearms"],
    sourceCategory: "strength",
    instructionsByLanguage: {
      "pt-BR": ["Ajuste a máquina de puxada alta de modo que o assento fique em uma altura confortável e o apoio para os joelhos esteja firme.", "Sente-se no assento com as costas retas e os pés totalmente apoiados no chão.", "Segure a barra do cabo com uma pegada pronada, com as mãos um pouco mais afastadas do que a largura dos ombros.", "Incline-se levemente para trás e contraia o abdômen.", "Puxe a barra do cabo para baixo em direção ao peito, aproximando as escápulas.", "Faça uma breve pausa na parte inferior do movimento e, em seguida, libere lentamente a barra de volta à posição inicial.", "Repita pelo número desejado de repetições."],
      "it-IT": ["Regola la macchina a scorrimento del cavo in modo che il sedile sia a un'altezza comoda e il protettore del corpo sia fissato.", "Siediti sul sedile con la schiena dritta e i piedi appoggiati a terra.", "Afferra la barra con una presa prona, leggermente più larga della larghezza delle spalle.", "Appoggiati leggermente all'indietro e attiva il core.", "Tira la barra a cavo verso il petto, stringendo le scapole insieme.", "Fermati un attimo alla base del movimento, poi rilasci lentamente la barra alla posizione iniziale.", "Ripeti per il numero desiderato di ripetizioni."],
      "en-US": ["Adjust the cable pulldown machine so that the seat is at a comfortable height and the knee pad is secured.", "Sit on the seat with your back straight and your feet flat on the ground.", "Grasp the cable bar with an overhand grip, slightly wider than shoulder-width apart.", "Lean back slightly and engage your core.", "Pull the cable bar down towards your chest, squeezing your shoulder blades together.", "Pause for a moment at the bottom of the movement, then slowly release the bar back to the starting position.", "Repeat for the desired number of repetitions."],
    },
    instructionsProvenance: { pt: "opengym-i18n", it: "opengym-i18n" },
  },
  {
    id: "remada_baixa_polia",
    wfvSlug: "seated-cable-row",
    level: "beginner",
    canonicalNamePt: "Remada baixa polia",
    namesByLanguage: {
      "pt-BR": "Remada baixa polia",
      "it-IT": "Rematore basso al cavo",
      "en-US": "Seated cable row",
    },
    aliasesByLanguage: {
      "pt-BR": ["remada baixa", "polia baixa", "remada sentado"],
      "it-IT": ["rematore basso", "remo cavo basso"],
      "en-US": ["cable row", "seated row"],
    },
    muscleGroup: "costas",
    videoUrl: `${V}/costas/remada_baixa_polia.mp4`,
    sourceFileName: "remada_baixa_polia.mp4",
    videoProvider: "local",
    movementPattern: "puxar",
    equipment: "polia",
    tags: ["costas"],
    importedExerciseId: "0180",
    targetMuscle: "upper back",
    primaryMuscles: ["lats", "upper-back"],
    secondaryMuscles: ["biceps", "forearms"],
    sourceCategory: "strength",
    instructionsByLanguage: {
      "pt-BR": ["Sente-se na máquina com os pés totalmente apoiados nos suportes e os joelhos levemente flexionados.", "Segure as alças com uma pegada pronada, com as palmas voltadas para baixo.", "Mantenha as costas retas e incline-se levemente para a frente, preservando uma leve flexão dos cotovelos.", "Puxe as alças em direção ao corpo, aproximando as escápulas.", "Faça uma breve pausa no pico do movimento e, em seguida, libere lentamente as alças de volta à posição inicial.", "Repita pelo número desejado de repetições."],
      "it-IT": ["Siediti sulla macchina con i piedi piatti sui poggiapiedi e le ginocchia leggermente piegate.", "Afferra le maniglie con una presa prona, palmi rivolti verso il basso.", "Mantieni la schiena dritta e inclinati leggermente in avanti, mantenendo una leggera piega dei gomiti.", "Tira le maniglie verso il corpo, stringendo le scapole insieme.", "Fermati un attimo al picco del movimento, poi rilasci lentamente le maniglie alla posizione iniziale.", "Ripeti per il numero desiderato di ripetizioni."],
      "en-US": ["Sit on the machine with your feet flat on the footrests and your knees slightly bent.", "Grasp the handles with an overhand grip, palms facing down.", "Keep your back straight and lean slightly forward, maintaining a slight bend in your elbows.", "Pull the handles towards your body, squeezing your shoulder blades together.", "Pause for a moment at the peak of the movement, then slowly release the handles back to the starting position.", "Repeat for the desired number of repetitions."],
    },
    instructionsProvenance: { pt: "opengym-i18n", it: "opengym-i18n" },
  },
  {
    id: "remada_cavalinho",
    canonicalNamePt: "Remada cavalinho",
    namesByLanguage: {
      "pt-BR": "Remada cavalinho",
      "it-IT": "Rematore T-bar",
      "en-US": "T-bar row",
    },
    aliasesByLanguage: {
      "pt-BR": ["cavalinho", "remada T"],
      "it-IT": ["rematore T-bar", "rematore con bilanciere ancorato"],
      "en-US": ["t-bar row", "landmine row"],
    },
    muscleGroup: "costas",
    videoUrl: `${V}/costas/remada_cavalinho.mp4`,
    sourceFileName: "remada_cavalinho.mp4",
    videoProvider: "local",
    movementPattern: "puxar",
    equipment: "barra",
    tags: ["costas"],
  },
  {
    id: "remada_frontal_cross",
    canonicalNamePt: "Remada frontal cross",
    namesByLanguage: {
      "pt-BR": "Remada frontal cross",
      "it-IT": "Rematore frontale al cavo",
      "en-US": "Cable front row",
    },
    aliasesByLanguage: {
      "pt-BR": ["remada frontal", "cross frontal"],
      "it-IT": ["remo frontale cavo"],
      "en-US": ["cable front row"],
    },
    muscleGroup: "costas",
    videoUrl: `${V}/costas/remada_frontal_cross.mp4`,
    sourceFileName: "remada_frontal_cross.mp4",
    videoProvider: "local",
    movementPattern: "puxar",
    equipment: "polia",
    tags: ["costas"],
    importedExerciseId: "5090",
    targetMuscle: "upper back",
    primaryMuscles: ["upper back"],
    secondaryMuscles: ["lats", "rhomboids", "biceps", "rear delts"],
    sourceCategory: "strength",
    instructionsByLanguage: {
      "pt-BR": ["Ajuste uma polia na altura do peito, segure a alça e afaste-se até haver tensão.", "Fique em pé, ereto, com o abdômen contraído.", "Puxe a alça em direção às costelas, levando os cotovelos para trás.", "Aproxime as escápulas.", "Retorne lentamente até os braços ficarem estendidos."],
      "it-IT": ["Regola il cavo all'altezza del petto e afferra la maniglia, arretrando finché il cavo è in tensione.", "Stai eretto con il centro del corpo contratto.", "Tira la maniglia verso le costole portando i gomiti indietro.", "Avvicina le scapole tra loro.", "Torna lentamente alla posizione iniziale finché le braccia sono distese."],
      "en-US": ["Set a cable at chest height and hold the handle, stepping back until there is tension.", "Stand tall with your core braced.", "Pull the handle toward your ribs, driving your elbows back.", "Squeeze your shoulder blades together.", "Return slowly until your arms are straight."],
    },
    instructionsProvenance: { pt: "validated-translation", it: "opengym-i18n" },
  },
  {
    id: "remada_neutra_maquina",
    canonicalNamePt: "Remada neutra máquina",
    namesByLanguage: {
      "pt-BR": "Remada neutra máquina",
      "it-IT": "Rematore neutro alla macchina",
      "en-US": "Neutral grip machine row",
    },
    aliasesByLanguage: {
      "pt-BR": ["remada neutra", "remada máquina"],
      "it-IT": ["rematore neutro macchina"],
      "en-US": ["machine row", "neutral row"],
    },
    muscleGroup: "costas",
    videoUrl: `${V}/costas/remada_neutra_maquina.mp4`,
    sourceFileName: "remada_neutra_maquina.mp4",
    videoProvider: "local",
    movementPattern: "puxar",
    equipment: "maquina",
    tags: ["costas"],
    importedExerciseId: "0588",
    targetMuscle: "upper back",
    primaryMuscles: ["upper-back"],
    secondaryMuscles: ["biceps", "forearms"],
    sourceCategory: "strength",
    machineKind: "seated-row",
    instructionsByLanguage: {
      "pt-BR": ["Ajuste a altura do assento e os apoios para os pés para garantir a execução correta.", "Sente-se na máquina com os pés totalmente apoiados nos suportes e os joelhos levemente flexionados.", "Segure as alças com uma pegada fechada, mantendo as palmas voltadas uma para a outra.", "Mantenha as costas retas e incline-se levemente para a frente.", "Puxe as alças em direção ao tronco, aproximando as escápulas.", "Faça uma breve pausa no ponto máximo do movimento.", "Libere lentamente as alças e retorne à posição inicial.", "Repita pelo número desejado de repetições."],
      "it-IT": ["Regola l'altezza del sedile e i poggiapiedi per garantire la forma corretta.", "Siediti sulla macchina con i piedi appoggiati sulle pedane e le ginocchia leggermente piegate.", "Afferra le maniglie con una presa stretta, i palmi rivolti l'uno verso l'altro.", "Tieni la schiena dritta e inclinati leggermente in avanti.", "Tira le maniglie verso il busto, stringendo insieme le scapole.", "Fermati un attimo al culmine del movimento.", "Rilascia lentamente le maniglie e torna alla posizione di partenza.", "Ripeti per il numero di ripetizioni desiderato."],
      "en-US": ["Adjust the seat height and footrests to ensure proper form.", "Sit on the machine with your feet flat on the footrests and your knees slightly bent.", "Grasp the handles with a narrow grip, palms facing each other.", "Keep your back straight and lean slightly forward.", "Pull the handles towards your torso, squeezing your shoulder blades together.", "Pause for a moment at the peak of the movement.", "Slowly release the handles and return to the starting position.", "Repeat for the desired number of repetitions."],
    },
    instructionsProvenance: { pt: "opengym-i18n", it: "opengym-i18n" },
  },

  // ─── OMBRO ─────────────────────────────────────────────────────────────────
  {
    id: "desenvolvimento_sentado",
    moveyourbodyId: "Ex58",
    contraindications: ["shoulder_injury", "rotator_cuff_injury", "elbow_injury", "wrist_injury", "cervical_spine_injury", "shoulder_impingement", "high_blood_pressure", "post_shoulder_surgery"],
    level: "beginner",
    canonicalNamePt: "Desenvolvimento sentado",
    namesByLanguage: {
      "pt-BR": "Desenvolvimento sentado",
      "it-IT": "Military press seduto",
      "en-US": "Seated shoulder press",
    },
    aliasesByLanguage: {
      "pt-BR": ["desenvolvimento", "military press", "press ombro"],
      "it-IT": ["military press", "press spalle"],
      "en-US": ["shoulder press", "military press"],
    },
    muscleGroup: "ombro",
    videoUrl: `${V}/ombro/desenvolvimento_sentado.mp4`,
    sourceFileName: "desenvolvimento_sentado.mp4",
    videoProvider: "local",
    movementPattern: "empurrar",
    equipment: "halter",
    tags: ["ombro", "deltoides"],
    importedExerciseId: "0405",
    targetMuscle: "front delts",
    primaryMuscles: ["front-delts"],
    secondaryMuscles: ["triceps", "upper back", "side delts"],
    sourceCategory: "strength",
    instructionsByLanguage: {
      "pt-BR": ["Sente-se em um banco com um halter em cada mão, apoiados nas coxas.", "Eleve os halteres até a altura dos ombros, com as palmas voltadas para a frente.", "Eleve os halteres até que os braços estejam totalmente estendidos acima da cabeça.", "Faça uma breve pausa no ponto mais alto e, em seguida, abaixe lentamente os halteres de volta à altura dos ombros.", "Repita pelo número desejado de repetições."],
      "it-IT": ["Siediti su una panca con un manubrio in ogni mano, appoggiato sulle cosce.", "Alza i manubri all'altezza delle spalle, palmi rivolti in avanti.", "Premi i manubri verso l'alto finché le braccia non sono completamente estese sopra la testa.", "Fermati un attimo in cima, poi abbassa lentamente i manubri all'altezza delle spalle.", "Ripeti per il numero desiderato di ripetizioni."],
      "en-US": ["Sit on a bench with a dumbbell in each hand, resting on your thighs.", "Raise the dumbbells to shoulder height, palms facing forward.", "Press the dumbbells upward until your arms are fully extended overhead.", "Pause for a moment at the top, then slowly lower the dumbbells back to shoulder height.", "Repeat for the desired number of repetitions."],
    },
    instructionsProvenance: { pt: "opengym-i18n", it: "opengym-i18n" },
  },
  {
    id: "elevacao_frontal_anilha",
    canonicalNamePt: "Elevação frontal anilha",
    namesByLanguage: {
      "pt-BR": "Elevação frontal anilha",
      "it-IT": "Alzate frontali con disco",
      "en-US": "Plate front raise",
    },
    aliasesByLanguage: {
      "pt-BR": ["frontal anilha", "elevação frontal disco"],
      "it-IT": ["alzate frontali disco"],
      "en-US": ["plate front raise", "disc front raise"],
    },
    muscleGroup: "ombro",
    videoUrl: `${V}/ombro/elevacao_frontal_anilha.mp4`,
    sourceFileName: "elevacao_frontal_anilha.mp4",
    videoProvider: "local",
    movementPattern: "elevacao",
    equipment: "anilha",
    tags: ["ombro", "deltoides-anterior"],
    importedExerciseId: "4847",
    targetMuscle: "front delts",
    primaryMuscles: ["front delts"],
    secondaryMuscles: ["upper chest", "trapezius", "core"],
    sourceCategory: "strength",
    instructionsByLanguage: {
      "pt-BR": ["Fique em pé segurando uma anilha com as duas mãos na altura das coxas.", "Mantenha os braços quase estendidos.", "Eleve a anilha para cima, acima da cabeça.", "Faça uma pausa no topo.", "Desça lentamente."],
      "it-IT": ["Stai in piedi tenendo un disco con entrambe le mani davanti alle cosce.", "Mantieni le braccia quasi distese.", "Solleva il disco davanti a te e sopra la testa.", "Fermati nella posizione più alta.", "Abbassati lentamente."],
      "en-US": ["Stand holding a weight plate with both hands at your thighs.", "Keep your arms nearly straight.", "Raise the plate up and overhead.", "Pause at the top.", "Lower slowly."],
    },
    instructionsProvenance: { pt: "validated-translation", it: "opengym-i18n" },
  },
  {
    id: "elevacao_frontal_sentado_barra",
    canonicalNamePt: "Elevação frontal sentado barra",
    namesByLanguage: {
      "pt-BR": "Elevação frontal sentado barra",
      "it-IT": "Alzate frontali seduto con bilanciere",
      "en-US": "Seated barbell front raise",
    },
    aliasesByLanguage: {
      "pt-BR": ["frontal sentado", "elevação frontal barra"],
      "it-IT": ["alzate frontali seduto"],
      "en-US": ["seated front raise", "barbell front raise"],
    },
    muscleGroup: "ombro",
    videoUrl: `${V}/ombro/elevacao_frontal_sentado_barra.mp4`,
    sourceFileName: "elevacao_frontal_sentado_barra.mp4",
    videoProvider: "local",
    movementPattern: "elevacao",
    equipment: "barra",
    tags: ["ombro", "deltoides-anterior"],
    importedExerciseId: "3726",
    targetMuscle: "front delts",
    primaryMuscles: ["front delts"],
    secondaryMuscles: ["upper chest", "trapezius"],
    sourceCategory: "strength",
    instructionsByLanguage: {
      "pt-BR": ["Sente-se em um banco segurando uma barra com pegada pronada, apoiada sobre as coxas.", "Eleve a barra à frente do corpo até a altura dos ombros.", "Faça uma pausa no topo.", "Desça lentamente até as coxas.", "Mantenha as costas retas e evite balançar o corpo."],
      "it-IT": ["Siediti su una panca, afferra il bilanciere con presa prona e appoggialo sulle cosce.", "Solleva il bilanciere diritto davanti a te fino all'altezza delle spalle.", "Fai una pausa nella posizione più alta.", "Abbassalo lentamente sulle cosce.", "Tieni la schiena dritta ed evita di oscillare."],
      "en-US": ["Sit on a bench holding a barbell with an overhand grip, resting on your thighs.", "Raise the bar straight in front of you to shoulder height.", "Pause at the top.", "Lower it slowly to your thighs.", "Keep your back straight and avoid swinging."],
    },
    instructionsProvenance: { pt: "validated-translation", it: "opengym-i18n" },
  },
  {
    id: "elevacao_lateral_halter_sentado",
    canonicalNamePt: "Elevação lateral halter sentado",
    namesByLanguage: {
      "pt-BR": "Elevação lateral halter sentado",
      "it-IT": "Alzate laterali seduto con manubri",
      "en-US": "Seated dumbbell lateral raise",
    },
    aliasesByLanguage: {
      "pt-BR": ["lateral sentado", "elevação lateral sentado"],
      "it-IT": ["alzate laterali seduto"],
      "en-US": ["seated lateral raise"],
    },
    muscleGroup: "ombro",
    videoUrl: `${V}/ombro/elevacao_lateral_halter_sentado.mp4`,
    sourceFileName: "elevacao_lateral_halter_sentado.mp4",
    videoProvider: "local",
    movementPattern: "elevacao",
    equipment: "halter",
    tags: ["ombro", "deltoides-lateral"],
    importedExerciseId: "0396",
    targetMuscle: "side delts",
    primaryMuscles: ["side delts"],
    secondaryMuscles: ["traps", "upper back"],
    sourceCategory: "strength",
    instructionsByLanguage: {
      "pt-BR": ["Sente-se em um banco com os pés apoiados no chão e um halter em cada mão, apoiados nas coxas.", "Mantenha as costas retas e o abdômen contraído.", "Eleve os halteres para os lados, mantendo os cotovelos levemente flexionados, até que os braços fiquem paralelos ao chão.", "Faça uma breve pausa no ponto mais alto e, em seguida, abaixe lentamente os halteres de volta à posição inicial.", "Repita pelo número desejado de repetições."],
      "it-IT": ["Siediti su una panca con i piedi piatti a terra e un manubrio in ogni mano, appoggiato sulle cosce.", "Tieni la schiena dritta e il core attivo.", "Alza i manubri ai lati con una leggera piega dei gomiti, finché le braccia non sono parallele al suolo.", "Fermati un attimo in cima, poi abbassa lentamente i manubri fino alla posizione iniziale.", "Ripeti per il numero desiderato di ripetizioni."],
      "en-US": ["Sit on a bench with your feet flat on the ground and a dumbbell in each hand, resting on your thighs.", "Keep your back straight and core engaged.", "Raise the dumbbells to your sides with a slight bend in your elbows, until your arms are parallel to the ground.", "Pause for a moment at the top, then slowly lower the dumbbells back down to the starting position.", "Repeat for the desired number of repetitions."],
    },
    instructionsProvenance: { pt: "opengym-i18n", it: "opengym-i18n" },
  },
  {
    id: "elevacao_lateral_simultanea_sentado",
    canonicalNamePt: "Elevação lateral simultânea sentado",
    namesByLanguage: {
      "pt-BR": "Elevação lateral simultânea sentado",
      "it-IT": "Alzate laterali simultanee seduto",
      "en-US": "Simultaneous seated lateral raise",
    },
    aliasesByLanguage: {
      "pt-BR": ["lateral simultâneo sentado"],
      "it-IT": ["alzate laterali contemporanee"],
      "en-US": ["bilateral lateral raise seated"],
    },
    muscleGroup: "ombro",
    videoUrl: `${V}/ombro/elevacao_lateral_simultanea_sentado.mp4`,
    sourceFileName: "elevacao_lateral_simultanea_sentado.mp4",
    videoProvider: "local",
    movementPattern: "elevacao",
    equipment: "halter",
    tags: ["ombro", "deltoides-lateral"],
    importedExerciseId: "0395",
    targetMuscle: "side delts",
    primaryMuscles: ["side delts"],
    secondaryMuscles: ["traps", "triceps"],
    sourceCategory: "strength",
    instructionsByLanguage: {
      "pt-BR": ["Sente-se em um banco com os pés apoiados no chão e um halter em cada mão, apoiados nas coxas.", "Mantenha as costas retas e o abdômen contraído.", "Eleve os halteres para os lados, mantendo os cotovelos levemente flexionados, até que os braços fiquem paralelos ao chão.", "Faça uma breve pausa no ponto mais alto e, em seguida, abaixe lentamente os halteres de volta à posição inicial.", "Repita pelo número desejado de repetições."],
      "it-IT": ["Siediti su una panca con i piedi piatti a terra e un manubrio in ogni mano, appoggiato sulle cosce.", "Tieni la schiena dritta e il core attivo.", "Alza i manubri ai lati con una leggera piega dei gomiti, finché le braccia non sono parallele al suolo.", "Fermati un attimo in cima, poi abbassa lentamente i manubri fino alla posizione iniziale.", "Ripeti per il numero desiderato di ripetizioni."],
      "en-US": ["Sit on a bench with your feet flat on the ground and a dumbbell in each hand, resting on your thighs.", "Keep your back straight and core engaged.", "Raise the dumbbells to your sides with a slight bend in your elbows, until your arms are parallel to the ground.", "Pause for a moment at the top, then slowly lower the dumbbells back down to the starting position.", "Repeat for the desired number of repetitions."],
    },
    instructionsProvenance: { pt: "opengym-i18n", it: "opengym-i18n" },
  },
  {
    id: "elevacao_lateral_unilateral_banco",
    canonicalNamePt: "Elevação lateral unilateral banco",
    namesByLanguage: {
      "pt-BR": "Elevação lateral unilateral banco",
      "it-IT": "Alzata laterale unilaterale alla panca",
      "en-US": "Unilateral lateral raise on bench",
    },
    aliasesByLanguage: {
      "pt-BR": ["lateral unilateral banco"],
      "it-IT": ["alzata laterale unilaterale"],
      "en-US": ["unilateral lateral raise"],
    },
    muscleGroup: "ombro",
    videoUrl: `${V}/ombro/elevacao_lateral_unilateral_banco.mp4`,
    sourceFileName: "elevacao_lateral_unilateral_banco.mp4",
    videoProvider: "local",
    movementPattern: "elevacao",
    equipment: "halter",
    tags: ["ombro", "deltoides-lateral"],
    importedExerciseId: "0323",
    targetMuscle: "side delts",
    primaryMuscles: ["side delts"],
    secondaryMuscles: ["trapezius", "triceps"],
    sourceCategory: "strength",
    instructionsByLanguage: {
      "pt-BR": ["Ajuste um banco em uma inclinação baixa e deite-se de lado sobre ele, com a cabeça voltada para a parte de cima.", "Segure um halter com a mão de cima na frente do quadril, braço quase estendido.", "Eleve o halter para fora e para cima até o braço apontar para o teto.", "Faça uma pausa e depois abaixe-o lentamente até o início.", "Termine as repetições, depois vire para o outro lado e troque de braço."],
      "it-IT": ["Regola una panca a una leggera inclinazione e sdraiati sul fianco lungo di essa, con la testa verso l'alto.", "Tieni un manubrio con la mano superiore davanti ai fianchi, braccio quasi teso.", "Solleva il manubrio verso l'esterno e verso l'alto finché il braccio non punta al soffitto.", "Fai una pausa, poi abbassalo lentamente alla posizione iniziale.", "Completa le ripetizioni, poi girati e cambia braccio."],
      "en-US": ["Set a bench to a low incline and lie on your side along it, head toward the top.", "Hold a dumbbell in your top hand in front of your hips, arm almost straight.", "Raise the dumbbell out and up until your arm points at the ceiling.", "Pause, then lower it slowly to the start.", "Finish your reps, then turn over and switch arms."],
    },
    instructionsProvenance: { pt: "opengym-i18n", it: "opengym-i18n" },
  },
  {
    id: "remada_alta_com_elevacao_halter_sentado",
    canonicalNamePt: "Remada alta com elevação halter sentado",
    namesByLanguage: {
      "pt-BR": "Remada alta com elevação halter sentado",
      "it-IT": "Remata alta con elevazione con manubri seduto",
      "en-US": "Upright row with lateral raise seated",
    },
    aliasesByLanguage: {
      "pt-BR": ["remada alta elevação sentado"],
      "it-IT": ["remata alta elevazione"],
      "en-US": ["upright row lateral raise"],
    },
    muscleGroup: "ombro",
    videoUrl: `${V}/ombro/remada_alta_com_elevacao_halter_sentado.mp4`,
    sourceFileName: "remada_alta_com_elevacao_halter_sentado.mp4",
    videoProvider: "local",
    movementPattern: "elevacao",
    equipment: "halter",
    tags: ["ombro", "deltoides"],
  },
  {
    id: "remada_alta_guiada",
    canonicalNamePt: "Remada alta guiada",
    namesByLanguage: {
      "pt-BR": "Remada alta guiada",
      "it-IT": "Remata alta guidata",
      "en-US": "Guided upright row",
    },
    aliasesByLanguage: {
      "pt-BR": ["remada alta smith", "upright row guiado"],
      "it-IT": ["remata alta guidata"],
      "en-US": ["machine upright row"],
    },
    muscleGroup: "ombro",
    videoUrl: `${V}/ombro/remada_alta_guiada.mp4`,
    sourceFileName: "remada_alta_guiada.mp4",
    videoProvider: "local",
    movementPattern: "puxar",
    equipment: "maquina",
    tags: ["ombro", "trapezio"],
    importedExerciseId: "0775",
    targetMuscle: "side delts",
    primaryMuscles: ["side delts"],
    secondaryMuscles: ["traps", "biceps"],
    sourceCategory: "strength",
    machineKind: "smith",
    instructionsByLanguage: {
      "pt-BR": ["Fique em pé com os pés afastados na largura dos ombros, de frente para a máquina Smith.", "Segure a barra com uma pegada pronada, com as mãos ligeiramente mais afastadas que a largura dos ombros.", "Mantenha as costas retas e contraia o abdômen.", "Puxe a barra em direção ao queixo, conduzindo o movimento com os cotovelos.", "Faça uma breve pausa no topo e, em seguida, abaixe lentamente a barra até a posição inicial.", "Repita pelo número desejado de repetições."],
      "it-IT": ["Stai con i piedi alla larghezza delle spalle, di fronte alla multipower.", "Afferra il bilanciere con una presa prona, con le mani leggermente più larghe della larghezza delle spalle.", "Tieni la schiena dritta e il core contratto.", "Tira il bilanciere verso il mento, guidandolo con i gomiti.", "Fermati per un momento in alto, quindi abbassa lentamente il bilanciere nella posizione iniziale.", "Ripeti per il numero di ripetizioni desiderato."],
      "en-US": ["Stand with your feet shoulder-width apart, facing the smith machine.", "Grasp the barbell with an overhand grip, hands slightly wider than shoulder-width apart.", "Keep your back straight and your core engaged.", "Pull the barbell up towards your chin, leading with your elbows.", "Pause for a moment at the top, then slowly lower the barbell back down to the starting position.", "Repeat for the desired number of repetitions."],
    },
    instructionsProvenance: { pt: "opengym-i18n", it: "opengym-i18n" },
  },
  {
    id: "remada_alta_halter",
    moveyourbodyId: "Ex105",
    contraindications: ["shoulder_injury", "rotator_cuff_injury", "shoulder_impingement", "wrist_injury", "elbow_injury", "neck_injury", "post_shoulder_surgery"],
    level: "intermediate",
    canonicalNamePt: "Remada alta halter",
    namesByLanguage: {
      "pt-BR": "Remada alta halter",
      "it-IT": "Remata alta con manubri",
      "en-US": "Dumbbell upright row",
    },
    aliasesByLanguage: {
      "pt-BR": ["remada alta", "upright row"],
      "it-IT": ["remata alta manubri"],
      "en-US": ["upright row"],
    },
    muscleGroup: "ombro",
    videoUrl: `${V}/ombro/remada_alta_halter.mp4`,
    sourceFileName: "remada_alta_halter.mp4",
    videoProvider: "local",
    movementPattern: "puxar",
    equipment: "halter",
    tags: ["ombro", "trapezio"],
    importedExerciseId: "0437",
    targetMuscle: "side delts",
    primaryMuscles: ["side delts"],
    secondaryMuscles: ["traps", "biceps"],
    sourceCategory: "strength",
    instructionsByLanguage: {
      "pt-BR": ["Fique em pé com os pés afastados na largura dos ombros, segurando um halter em cada mão com uma pegada pronada.", "Deixe os halteres pendentes à frente das coxas, com os braços completamente estendidos.", "Mantendo as costas retas e o abdômen contraído, expire e eleve os halteres verticalmente em direção ao queixo, conduzindo o movimento com os cotovelos.", "Faça uma breve pausa no topo e, em seguida, inspire e abaixe lentamente os halteres até a posição inicial.", "Repita pelo número desejado de repetições."],
      "it-IT": ["Stai con i piedi a larghezza delle spalle, tenendo un manubrio in ogni mano con una presa sopra la testa.", "Lascia che i manubri pendano davanti alle cosce, con le braccia completamente estese.", "Tenendo la schiena dritta e il core attivo, espira e solleva i manubri verso il mento, iniziando con i gomiti.", "Fermati un attimo in cima, poi inspira e abbassa lentamente i manubri fino alla posizione iniziale.", "Ripeti per il numero desiderato di ripetizioni."],
      "en-US": ["Stand with your feet shoulder-width apart, holding a dumbbell in each hand with an overhand grip.", "Let the dumbbells hang in front of your thighs, with your arms fully extended.", "Keeping your back straight and your core engaged, exhale and lift the dumbbells straight up towards your chin, leading with your elbows.", "Pause for a moment at the top, then inhale and slowly lower the dumbbells back down to the starting position.", "Repeat for the desired number of repetitions."],
    },
    instructionsProvenance: { pt: "opengym-i18n", it: "opengym-i18n" },
  },
  {
    id: "serrote",
    canonicalNamePt: "Serrote",
    namesByLanguage: {
      "pt-BR": "Serrote",
      "it-IT": "Rematore a un braccio",
      "en-US": "One-arm dumbbell row",
    },
    aliasesByLanguage: {
      "pt-BR": ["serrote", "remada unilateral", "one arm row"],
      "it-IT": ["rematore unilaterale", "one arm row"],
      "en-US": ["one-arm row", "single arm row"],
    },
    muscleGroup: "costas",
    videoUrl: `${V}/costas/serrote.mp4`,
    sourceFileName: "serrote.mp4",
    videoProvider: "local",
    movementPattern: "puxar",
    equipment: "halter",
    tags: ["costas"],
    importedExerciseId: "0292",
    targetMuscle: "upper back",
    primaryMuscles: ["lats", "upper-back"],
    secondaryMuscles: ["biceps", "forearms"],
    sourceCategory: "strength",
    instructionsByLanguage: {
      "pt-BR": ["Fique em pé com os pés afastados na largura dos ombros, segurando um halter em uma das mãos, com a palma voltada para o corpo.", "Flexione levemente os joelhos e incline o tronco para a frente a partir dos quadris, mantendo as costas retas e o abdômen contraído.", "Deixe o halter pender em direção ao chão, com o braço totalmente estendido.", "Puxe o halter em direção ao peito, mantendo o cotovelo próximo ao corpo e aproximando as escápulas.", "Faça uma breve pausa no ponto mais alto e, em seguida, abaixe lentamente o halter até a posição inicial.", "Repita pelo número desejado de repetições e depois troque de lado."],
      "it-IT": ["Stai in piedi con i piedi a larghezza delle spalle, tenendo un manubrio in una mano con il palmo rivolto verso il corpo.", "Flette leggermente le ginocchia e incurva in avanti sui fianchi, mantenendo la schiena dritta e il core attivo.", "Lascia che il manubrio penda dritto verso il pavimento, con il braccio completamente esteso.", "Tira il manubrio verso il petto, tenendo il gomito vicino al corpo e stringendo le scapole insieme.", "Fermati un attimo in cima, poi abbassa lentamente il manubrio fino alla posizione di partenza.", "Ripeti per il numero desiderato di ripetizioni, poi cambia lato."],
      "en-US": ["Stand with your feet shoulder-width apart, holding a dumbbell in one hand with your palm facing your body.", "Bend your knees slightly and hinge forward at the hips, keeping your back straight and your core engaged.", "Let the dumbbell hang straight down towards the floor, with your arm fully extended.", "Pull the dumbbell up towards your chest, keeping your elbow close to your body and squeezing your shoulder blades together.", "Pause for a moment at the top, then slowly lower the dumbbell back down to the starting position.", "Repeat for the desired number of repetitions, then switch sides."],
    },
    instructionsProvenance: { pt: "opengym-i18n", it: "opengym-i18n" },
  },

  // ─── PEITO ─────────────────────────────────────────────────────────────────
  {
    id: "crucifixo_maquina",
    canonicalNamePt: "Crucifixo máquina",
    namesByLanguage: {
      "pt-BR": "Crucifixo máquina",
      "it-IT": "Croci alla macchina",
      "en-US": "Machine fly",
    },
    aliasesByLanguage: {
      "pt-BR": ["crossover", "voador", "pec deck", "crucifixo"],
      "it-IT": ["croci macchina", "pec deck"],
      "en-US": ["machine fly", "pec deck"],
    },
    muscleGroup: "peito",
    videoUrl: `${V}/peito/crucifixo_maquina.mp4`,
    sourceFileName: "crucifixo_maquina.mp4",
    videoProvider: "local",
    movementPattern: "adducao",
    equipment: "maquina",
    tags: ["peito"],
    importedExerciseId: "1030",
    targetMuscle: "pectorals",
    primaryMuscles: ["pectorals"],
    secondaryMuscles: ["front delts", "rear delts", "chest"],
    sourceCategory: "strength",
    machineKind: "pec-deck",
    instructionsByLanguage: {
      "pt-BR": ["Sente-se na máquina com as costas apoiadas e os braços na altura do peito.", "Apoie os antebraços ou as mãos nas almofadas, com os cotovelos levemente flexionados.", "Junte os braços à frente do peito.", "Contraia por um momento e depois abra lentamente até sentir o peito alongar.", "Mantenha os ombros para baixo e para trás."],
      "it-IT": ["Siediti alla pec deck con la schiena aderente allo schienale e le braccia all'altezza del petto.", "Appoggia gli avambracci o le mani sui cuscinetti, con i gomiti leggermente piegati.", "Avvicina le braccia davanti al petto.", "Contrai per un momento, poi apri lentamente finché senti allungare il petto.", "Mantieni le spalle abbassate e arretrate."],
      "en-US": ["Sit on the pec deck with your back flat and the arms at chest level.", "Place your forearms or hands on the pads with elbows slightly bent.", "Bring the arms together in front of your chest.", "Squeeze for a moment, then open slowly until you feel a chest stretch.", "Keep your shoulders down and back."],
    },
    instructionsProvenance: { pt: "validated-translation", it: "opengym-i18n" },
  },
  {
    id: "flexao",
    moveyourbodyId: "Ex5",
    contraindications: ["wrist_pain", "shoulder_injury"],
    level: "beginner",
    canonicalNamePt: "Flexão",
    namesByLanguage: {
      "pt-BR": "Flexão",
      "it-IT": "Flessioni",
      "en-US": "Push-up",
    },
    aliasesByLanguage: {
      "pt-BR": ["flexão", "flexao", "push-up"],
      "it-IT": ["flessioni", "push up"],
      "en-US": ["push-up", "push up"],
    },
    muscleGroup: "peito",
    videoUrl: `${V}/peito/flexao.mp4`,
    sourceFileName: "flexao.mp4",
    videoProvider: "local",
    movementPattern: "empurrar",
    equipment: "bodyweight",
    tags: ["peito", "triceps", "corpo-livre"],
    importedExerciseId: "0662",
    targetMuscle: "pectorals",
    primaryMuscles: ["pectorals"],
    secondaryMuscles: ["triceps", "front delts", "core"],
    sourceCategory: "calisthenics",
    instructionsByLanguage: {
      "pt-BR": ["Comece em posição de prancha alta com as mãos um pouco mais afastadas que a largura dos ombros e os pés juntos.", "Contraia o abdômen e abaixe o corpo em direção ao chão flexionando os cotovelos, mantendo o corpo em linha reta.", "Faça uma pausa quando o peito estiver logo acima do chão e, em seguida, empurre-se de volta à posição inicial estendendo os braços.", "Repita pelo número desejado de repetições."],
      "it-IT": ["Inizia in una posizione di plancia alta con le mani leggermente più larghe della larghezza delle spalle e i piedi uniti.", "Coinvolgi il core e abbassa il corpo verso terra piegando i gomiti, mantenendo il corpo in linea retta.", "Fai una pausa per un momento quando il petto è appena sopra il suolo, quindi ritorna alla posizione di partenza raddrizzando le braccia.", "Ripeti per il numero di ripetizioni desiderato."],
      "en-US": ["Start in a high plank position with your hands slightly wider than shoulder-width apart and your feet together.", "Engage your core and lower your body towards the ground by bending your elbows, keeping your body in a straight line.", "Pause for a moment when your chest is just above the ground, then push yourself back up to the starting position by straightening your arms.", "Repeat for the desired number of repetitions."],
    },
    instructionsProvenance: { pt: "opengym-i18n", it: "opengym-i18n" },
  },
  {
    id: "supino_baixo_maquina",
    canonicalNamePt: "Supino baixo máquina",
    namesByLanguage: {
      "pt-BR": "Supino baixo máquina",
      "it-IT": "Chest press bassa alla macchina",
      "en-US": "Low machine chest press",
    },
    aliasesByLanguage: {
      "pt-BR": ["supino baixo", "chest press baixo"],
      "it-IT": ["chest press bassa"],
      "en-US": ["low chest press"],
    },
    muscleGroup: "peito",
    videoUrl: `${V}/peito/supino_baixo_maquina.mp4`,
    sourceFileName: "supino_baixo_maquina.mp4",
    videoProvider: "local",
    movementPattern: "empurrar",
    equipment: "maquina",
    tags: ["peito"],
  },
  {
    id: "supino_declinado",
    canonicalNamePt: "Supino declinado",
    namesByLanguage: {
      "pt-BR": "Supino declinado",
      "it-IT": "Panca declinata",
      "en-US": "Decline bench press",
    },
    aliasesByLanguage: {
      "pt-BR": ["supino declinado", "decline press"],
      "it-IT": ["panca declinata"],
      "en-US": ["decline press", "decline bench"],
    },
    muscleGroup: "peito",
    videoUrl: `${V}/peito/supino_declinado.mp4`,
    sourceFileName: "supino_declinado.mp4",
    videoProvider: "local",
    movementPattern: "empurrar",
    equipment: "barra",
    tags: ["peito"],
    importedExerciseId: "0033",
    targetMuscle: "pectorals",
    primaryMuscles: ["chest"],
    secondaryMuscles: ["triceps", "front delts"],
    sourceCategory: "strength",
    instructionsByLanguage: {
      "pt-BR": ["Deite-se em um banco declinado com os pés presos e a cabeça mais baixa que o quadril.", "Segure a barra com pegada pronada, um pouco mais aberta que a largura dos ombros.", "Retire a barra do suporte e abaixe-a lentamente em direção ao peito, mantendo os cotovelos próximos ao corpo.", "Faça uma pausa na parte de baixo e depois empurre a barra de volta à posição inicial.", "Repita pelo número desejado de repetições."],
      "it-IT": ["Sdraiati su una panca declinata con i piedi fissati e la testa più in basso rispetto ai fianchi.", "Afferra il bilanciere con una presa prona leggermente più larga della larghezza delle spalle.", "Togli il bilanciere e abbassalo lentamente verso il petto, mantenendo i gomiti piegati.", "Fermati per un momento in basso, quindi riporta il bilanciere nella posizione iniziale.", "Ripeti per il numero di ripetizioni desiderato."],
      "en-US": ["Lie on a decline bench with your feet secured and your head lower than your hips.", "Grasp the barbell with an overhand grip slightly wider than shoulder-width apart.", "Unrack the barbell and lower it slowly towards your chest, keeping your elbows tucked in.", "Pause for a moment at the bottom, then push the barbell back up to the starting position.", "Repeat for the desired number of repetitions."],
    },
    instructionsProvenance: { pt: "opengym-i18n", it: "opengym-i18n" },
  },
  {
    id: "supino_inclinado",
    wfvSlug: "incline-bench-press",
    level: "intermediate",
    jointEffort: "shoulder",
    canonicalNamePt: "Supino inclinado",
    namesByLanguage: {
      "pt-BR": "Supino inclinado",
      "it-IT": "Panca inclinata",
      "en-US": "Incline bench press",
    },
    aliasesByLanguage: {
      "pt-BR": ["supino inclinado", "incline press"],
      "it-IT": ["panca inclinata", "incline press"],
      "en-US": ["incline press", "incline bench"],
    },
    muscleGroup: "peito",
    videoUrl: `${V}/peito/supino_inclinado.mp4`,
    sourceFileName: "supino_inclinado.mp4",
    videoProvider: "local",
    movementPattern: "empurrar",
    equipment: "barra",
    tags: ["peito"],
    importedExerciseId: "0047",
    targetMuscle: "pectorals",
    primaryMuscles: ["chest"],
    secondaryMuscles: ["front delts", "triceps"],
    sourceCategory: "strength",
    instructionsByLanguage: {
      "pt-BR": ["Ajuste um banco inclinado a um ângulo de 45 graus.", "Deite-se no banco com os pés apoiados no chão.", "Segure a barra com pegada pronada, um pouco mais aberta que a largura dos ombros.", "Retire a barra do suporte e abaixe-a lentamente em direção ao peito, mantendo os cotovelos a um ângulo de 45 graus.", "Faça uma pausa na parte de baixo e depois empurre a barra de volta à posição inicial.", "Repita pelo número desejado de repetições."],
      "it-IT": ["Installa una panca inclinata con un angolo di 45 gradi.", "Sdraiati sulla panca con i piedi appoggiati a terra.", "Afferra il bilanciere con una presa prona, leggermente più larga della larghezza delle spalle.", "Togli il bilanciere e abbassalo lentamente verso il petto, mantenendo i gomiti ad un angolo di 45 gradi.", "Fermati per un momento in basso, quindi riporta il bilanciere nella posizione iniziale.", "Ripeti per il numero di ripetizioni desiderato."],
      "en-US": ["Set up an incline bench at a 45-degree angle.", "Lie down on the bench with your feet flat on the ground.", "Grasp the barbell with an overhand grip, slightly wider than shoulder-width apart.", "Unrack the barbell and lower it slowly towards your chest, keeping your elbows at a 45-degree angle.", "Pause for a moment at the bottom, then push the barbell back up to the starting position.", "Repeat for the desired number of repetitions."],
    },
    instructionsProvenance: { pt: "opengym-i18n", it: "opengym-i18n" },
  },
  {
    id: "supino_inclinado_cross_bilateral",
    canonicalNamePt: "Supino inclinado cross bilateral",
    namesByLanguage: {
      "pt-BR": "Supino inclinado cross bilateral",
      "it-IT": "Panca inclinata ai cavi bilaterale",
      "en-US": "Bilateral incline cable press",
    },
    aliasesByLanguage: {
      "pt-BR": ["cross bilateral inclinado"],
      "it-IT": ["panca inclinata cavi"],
      "en-US": ["incline cable press"],
    },
    muscleGroup: "peito",
    videoUrl: `${V}/peito/supino_inclinado_cross_bilateral.mp4`,
    sourceFileName: "supino_inclinado_cross_bilateral.mp4",
    videoProvider: "local",
    movementPattern: "empurrar",
    equipment: "polia",
    tags: ["peito"],
    importedExerciseId: "0169",
    targetMuscle: "pectorals",
    primaryMuscles: ["chest"],
    secondaryMuscles: ["front delts", "triceps"],
    sourceCategory: "strength",
    instructionsByLanguage: {
      "pt-BR": ["Ajuste o banco a uma inclinação de 45 graus.", "Prenda as alças do cabo nas polias altas.", "Sente-se no banco de frente para a máquina de cabo com os pés apoiados no chão.", "Segure as alças com pegada pronada e leve-as até a altura dos ombros.", "Empurre as alças para frente e para cima até que os braços fiquem totalmente estendidos.", "Faça uma pausa e depois abaixe lentamente as alças de volta à posição inicial.", "Repita pelo número desejado de repetições."],
      "it-IT": ["Regola la panca con un'inclinazione di 45 gradi.", "Attacca le maniglie dei cavi alle carrucole alte.", "Siediti sulla panca rivolto verso la macchina a cavo con i piedi piatti a terra.", "Afferra le maniglie con una presa prona e portale all'altezza delle spalle.", "Spingi le maniglie in avanti e verso l'alto finché le braccia non sono completamente estese.", "Fermati un attimo, poi abbassa lentamente le maniglie fino alla posizione iniziale.", "Ripeti per il numero desiderato di ripetizioni."],
      "en-US": ["Adjust the bench to a 45-degree incline.", "Attach the cable handles to the high pulleys.", "Sit on the bench facing the cable machine with your feet flat on the ground.", "Grasp the handles with an overhand grip and bring them to shoulder height.", "Push the handles forward and upward until your arms are fully extended.", "Pause for a moment, then slowly lower the handles back to the starting position.", "Repeat for the desired number of repetitions."],
    },
    instructionsProvenance: { pt: "opengym-i18n", it: "opengym-i18n" },
  },
  {
    id: "supino_inclinado_halter",
    canonicalNamePt: "Supino inclinado halter",
    namesByLanguage: {
      "pt-BR": "Supino inclinado halter",
      "it-IT": "Panca inclinata con manubri",
      "en-US": "Incline dumbbell press",
    },
    aliasesByLanguage: {
      "pt-BR": ["inclinado halter", "supino inclinado halteres"],
      "it-IT": ["panca inclinata manubri"],
      "en-US": ["incline dumbbell", "incline db press"],
    },
    muscleGroup: "peito",
    videoUrl: `${V}/peito/supino_inclinado_halter.mp4`,
    sourceFileName: "supino_inclinado_halter.mp4",
    videoProvider: "local",
    movementPattern: "empurrar",
    equipment: "halter",
    tags: ["peito"],
    importedExerciseId: "0314",
    targetMuscle: "pectorals",
    primaryMuscles: ["chest"],
    secondaryMuscles: ["front delts", "triceps"],
    sourceCategory: "strength",
    instructionsByLanguage: {
      "pt-BR": ["Ajuste um banco inclinado em um ângulo de 45 graus.", "Sente-se no banco com os pés apoiados no chão e as costas firmemente pressionadas contra o banco.", "Segure um halter em cada mão, com as palmas voltadas para frente, e eleve-os até a altura dos ombros.", "Abaixe lentamente os halteres até as laterais do peito, mantendo os cotovelos em um ângulo de 90 graus.", "Empurre os halteres de volta à posição inicial, estendendo totalmente os braços.", "Repita pelo número desejado de repetições."],
      "it-IT": ["Installa una panca inclinata con un angolo di 45 gradi.", "Siediti sulla panca con i piedi piatti a terra e la schiena premuta saldamente contro la panca.", "Tieni un manubrio in ogni mano, palmi rivolti in avanti, e sollevali all'altezza delle spalle.", "Abbassa lentamente i manubri ai lati del petto, mantenendo i gomiti a 90 gradi.", "Spingi i manubri di nuovo alla posizione iniziale, estendendo completamente le braccia.", "Ripeti per il numero desiderato di ripetizioni."],
      "en-US": ["Set up an incline bench at a 45-degree angle.", "Sit on the bench with your feet flat on the ground and your back pressed firmly against the bench.", "Hold a dumbbell in each hand, palms facing forward, and lift them to shoulder height.", "Slowly lower the dumbbells to the sides of your chest, keeping your elbows at a 90-degree angle.", "Push the dumbbells back up to the starting position, fully extending your arms.", "Repeat for the desired number of repetitions."],
    },
    instructionsProvenance: { pt: "opengym-i18n", it: "opengym-i18n" },
  },
  {
    id: "supino_reto",
    canonicalNamePt: "Supino reto",
    namesByLanguage: {
      "pt-BR": "Supino reto",
      "it-IT": "Panca piana",
      "en-US": "Flat bench press",
    },
    aliasesByLanguage: {
      "pt-BR": ["supino reto", "supino", "bench press"],
      "it-IT": ["panca piana", "bench press"],
      "en-US": ["bench press", "flat bench"],
    },
    muscleGroup: "peito",
    videoUrl: `${V}/peito/supino_reto.mp4`,
    sourceFileName: "supino_reto.mp4",
    videoProvider: "local",
    movementPattern: "empurrar",
    equipment: "barra",
    tags: ["peito"],
    importedExerciseId: "0025",
    targetMuscle: "pectorals",
    primaryMuscles: ["chest"],
    secondaryMuscles: ["triceps", "front delts"],
    sourceCategory: "strength",
    instructionsByLanguage: {
      "pt-BR": ["Deite-se em um banco com os pés apoiados no chão e as costas pressionadas contra o banco.", "Segure a barra com pegada pronada, um pouco mais aberta que a largura dos ombros.", "Retire a barra do suporte e segure-a diretamente acima do peito com os braços totalmente estendidos.", "Abaixe a barra lentamente em direção ao peito, mantendo os cotovelos próximos ao corpo.", "Faça uma pausa quando a barra tocar o peito.", "Empurre a barra de volta à posição inicial estendendo os braços.", "Repita pelo número desejado de repetições."],
      "it-IT": ["Sdraiati su una panca con i piedi appoggiati a terra e la schiena premuta contro la panca.", "Afferra il bilanciere con una presa prona leggermente più larga della larghezza delle spalle.", "Solleva il bilanciere dal rack e tienilo direttamente sopra il petto con le braccia completamente distese.", "Abbassa lentamente il bilanciere verso il petto, mantenendo i gomiti piegati.", "Fai una pausa per un momento quando il bilanciere tocca il tuo petto.", "Spingi il bilanciere nella posizione iniziale estendendo le braccia.", "Ripeti per il numero di ripetizioni desiderato."],
      "en-US": ["Lie flat on a bench with your feet flat on the ground and your back pressed against the bench.", "Grasp the barbell with an overhand grip slightly wider than shoulder-width apart.", "Lift the barbell off the rack and hold it directly above your chest with your arms fully extended.", "Lower the barbell slowly towards your chest, keeping your elbows tucked in.", "Pause for a moment when the barbell touches your chest.", "Push the barbell back up to the starting position by extending your arms.", "Repeat for the desired number of repetitions."],
    },
    instructionsProvenance: { pt: "opengym-i18n", it: "opengym-i18n" },
  },
  {
    id: "supino_reto_cross_bilateral",
    canonicalNamePt: "Supino reto cross bilateral",
    namesByLanguage: {
      "pt-BR": "Supino reto cross bilateral",
      "it-IT": "Panca piana ai cavi bilaterale",
      "en-US": "Bilateral flat cable press",
    },
    aliasesByLanguage: {
      "pt-BR": ["cross bilateral reto", "supino reto cabo"],
      "it-IT": ["panca piana cavi"],
      "en-US": ["flat cable press"],
    },
    muscleGroup: "peito",
    videoUrl: `${V}/peito/supino_reto_cross_bilateral.mp4`,
    sourceFileName: "supino_reto_cross_bilateral.mp4",
    videoProvider: "local",
    movementPattern: "empurrar",
    equipment: "polia",
    tags: ["peito"],
    importedExerciseId: "0151",
    targetMuscle: "pectorals",
    primaryMuscles: ["chest"],
    secondaryMuscles: ["triceps", "front delts"],
    sourceCategory: "strength",
    instructionsByLanguage: {
      "pt-BR": ["Ajuste a máquina de cabo na altura do peito e prenda as alças.", "Fique de costas para a máquina com os pés na largura dos ombros.", "Segure as alças com pegada pronada e dê um passo à frente para criar tensão nos cabos.", "Apoie os pés firmemente no chão e contraia o abdômen.", "Flexione os cotovelos e leve as mãos até a altura dos ombros, mantendo os cotovelos em um ângulo de 90 graus.", "Empurre as alças para frente, estendendo totalmente os braços à sua frente.", "Faça uma pausa e depois reverta lentamente o movimento, trazendo as mãos de volta à altura dos ombros.", "Repita pelo número desejado de repetições."],
      "it-IT": ["Regola la macchina a cavo all'altezza del petto e fissa le maniglie.", "Mettiti di spalle alla macchina con i piedi a larghezza delle spalle.", "Afferra le maniglie con una presa prona e avanza per creare tensione nei cavi.", "Posiziona i piedi saldamente a terra e attiva il core.", "Piega i gomiti e porta le mani all'altezza delle spalle, mantenendo i gomiti a un angolo di 90 gradi.", "Spingi le maniglie in avanti, estendendo completamente le braccia davanti a te.", "Fermati un attimo, poi inverti lentamente il movimento, riportando le mani all'altezza delle spalle.", "Ripeti per il numero desiderato di ripetizioni."],
      "en-US": ["Adjust the cable machine to chest height and attach the handles.", "Stand facing away from the machine with your feet shoulder-width apart.", "Grasp the handles with an overhand grip and step forward to create tension in the cables.", "Position your feet firmly on the ground and engage your core.", "Bend your elbows and bring your hands to shoulder level, keeping your elbows at a 90-degree angle.", "Push the handles forward, extending your arms fully in front of you.", "Pause for a moment, then slowly reverse the movement, bringing your hands back to shoulder level.", "Repeat for the desired number of repetitions."],
    },
    instructionsProvenance: { pt: "opengym-i18n", it: "opengym-i18n" },
  },
  {
    id: "supino_reto_fechado_halter",
    canonicalNamePt: "Supino reto fechado halter",
    namesByLanguage: {
      "pt-BR": "Supino reto fechado halter",
      "it-IT": "Panca piana presa stretta con manubri",
      "en-US": "Close-grip dumbbell press",
    },
    aliasesByLanguage: {
      "pt-BR": ["supino fechado halter", "close grip halter"],
      "it-IT": ["panca piana presa stretta"],
      "en-US": ["close grip dumbbell press"],
    },
    muscleGroup: "peito",
    videoUrl: `${V}/peito/supino_reto_fechado_halter.mp4`,
    sourceFileName: "supino_reto_fechado_halter.mp4",
    videoProvider: "local",
    movementPattern: "empurrar",
    equipment: "halter",
    tags: ["peito", "triceps"],
    importedExerciseId: "0296",
    targetMuscle: "triceps",
    primaryMuscles: ["triceps"],
    secondaryMuscles: ["chest", "front delts"],
    sourceCategory: "strength",
    instructionsByLanguage: {
      "pt-BR": ["Sente-se em um banco reto com um halter em cada mão, apoiados sobre as coxas.", "Usando as coxas para ajudar a elevar os halteres, eleve-os um de cada vez até conseguir segurá-los à sua frente, afastados na largura dos ombros.", "Ao atingir a largura dos ombros, gire os punhos para a frente, deixando as palmas das mãos voltadas para longe de você. Essa será a posição inicial.", "Ao inspirar, abaixe lentamente os halteres ao lado do corpo até ficarem aproximadamente na altura do peito.", "Ao expirar, use os tríceps para elevar os halteres de volta à posição inicial.", "Repita pelo número desejado de repetições."],
      "it-IT": ["Siediti su una panca piatta con un manubrio in ogni mano, appoggiato sulle cosce.", "Usando le cosce per aiutare a sollevare i manubri, solleva i manubri uno alla volta così da poterli tenere davanti a te alla larghezza delle spalle.", "Una volta a larghezza delle spalle, ruota i polsi in avanti in modo che i palmi delle mani siano rivolti lontano. Questa sarà la tua posizione di partenza.", "Mentre inspiri, abbassa lentamente i manubri ai lati finché non saranno all'altezza del petto.", "Mentre espiri, usa i tricipiti per sollevare i manubri fino alla posizione iniziale.", "Ripeti per il numero desiderato di ripetizioni."],
      "en-US": ["Sit on a flat bench with a dumbbell in each hand, resting on your thighs.", "Using your thighs to help raise the dumbbells, lift the dumbbells one at a time so that you can hold them in front of you at shoulder width.", "Once at shoulder width, rotate your wrists forward so that the palms of your hands are facing away from you. This will be your starting position.", "As you breathe in, slowly lower the dumbbells to your side until they are about level with your chest.", "As you exhale, use your triceps to lift the dumbbells back to the starting position.", "Repeat for the desired number of repetitions."],
    },
    instructionsProvenance: { pt: "opengym-i18n", it: "opengym-i18n" },
  },
  {
    id: "supino_reto_maquina",
    canonicalNamePt: "Supino reto máquina",
    namesByLanguage: {
      "pt-BR": "Supino reto máquina",
      "it-IT": "Chest press alla macchina",
      "en-US": "Machine flat press",
    },
    aliasesByLanguage: {
      "pt-BR": ["chest press", "supino máquina", "chest press máquina"],
      "it-IT": ["chest press macchina"],
      "en-US": ["machine chest press", "chest press machine"],
    },
    muscleGroup: "peito",
    videoUrl: `${V}/peito/supino_reto_maquina.mp4`,
    sourceFileName: "supino_reto_maquina.mp4",
    videoProvider: "local",
    movementPattern: "empurrar",
    equipment: "maquina",
    tags: ["peito"],
    importedExerciseId: "0577",
    targetMuscle: "pectorals",
    primaryMuscles: ["chest"],
    secondaryMuscles: ["triceps", "front delts"],
    sourceCategory: "strength",
    machineKind: "chest-press",
    instructionsByLanguage: {
      "pt-BR": ["Ajuste a altura do banco e posicione-se na máquina com as costas totalmente apoiadas no encosto.", "Segure as alças com pegada pronada e posicione os cotovelos em um ângulo de 90 graus.", "Empurre as alças para a frente até que os braços fiquem totalmente estendidos, expirando durante o movimento.", "Faça uma pausa breve ao final do movimento e, em seguida, retorne lentamente à posição inicial, inspirando enquanto faz isso.", "Repita pelo número desejado de repetições."],
      "it-IT": ["Regola l'altezza del sedile e posizionati sulla macchina con la schiena appoggiata al cuscino.", "Afferra le maniglie con una presa prona e posiziona i gomiti con un angolo di 90 gradi.", "Spingi le maniglie in avanti finché le braccia non sono completamente distese, espirando durante il movimento.", "Fai una breve pausa alla fine del movimento, quindi ritorna lentamente alla posizione di partenza, inspirando mentre lo fai.", "Ripeti per il numero di ripetizioni desiderato."],
      "en-US": ["Adjust the seat height and position yourself on the machine with your back flat against the pad.", "Grasp the handles with an overhand grip and position your elbows at a 90-degree angle.", "Push the handles forward until your arms are fully extended, exhaling during the movement.", "Pause briefly at the end of the movement, then slowly return to the starting position, inhaling as you do so.", "Repeat for the desired number of repetitions."],
    },
    instructionsProvenance: { pt: "opengym-i18n", it: "opengym-i18n" },
  },

  // ─── PERNAS / GLÚTEOS / PANTURRILHA ────────────────────────────────────────
  {
    id: "aducao_abducao_elevacao_quadril",
    canonicalNamePt: "Adução e abdução com elevação de quadril",
    namesByLanguage: {
      "pt-BR": "Adução e abdução com elevação de quadril",
      "it-IT": "Adduzione e abduzione con elevazione del bacino",
      "en-US": "Hip raise with abduction and adduction",
    },
    aliasesByLanguage: {
      "pt-BR": ["adução abdução elevação"],
      "it-IT": ["adduzione abduzione elevazione"],
      "en-US": ["hip raise abduction"],
    },
    muscleGroup: "pernas",
    videoUrl: `${V}/pernas-gluteos-panturrilha/aducao_abducao_com_elevacao_de_quadril.mp4`,
    sourceFileName: "aducao_abducao_com_elevacao_de_quadril.mp4",
    videoProvider: "local",
    movementPattern: "glutes",
    equipment: "bodyweight",
    tags: ["gluteos", "pernas"],
  },
  {
    id: "afundo_halter",
    canonicalNamePt: "Afundo halter",
    namesByLanguage: {
      "pt-BR": "Afundo halter",
      "it-IT": "Affondo con manubri",
      "en-US": "Dumbbell lunge",
    },
    aliasesByLanguage: {
      "pt-BR": ["afundo", "afundo caminhando", "lunge halter"],
      "it-IT": ["affondo manubri", "lunge"],
      "en-US": ["lunge", "walking lunge"],
    },
    muscleGroup: "pernas",
    videoUrl: `${V}/pernas-gluteos-panturrilha/afundo_halter.mp4`,
    sourceFileName: "afundo_halter.mp4",
    videoProvider: "local",
    movementPattern: "unilateral",
    equipment: "halter",
    tags: ["pernas", "gluteos", "lunge_loaded"],
    // Afundo com carga estressa o joelho da perna da frente (Regra Soberana 1).
    avoidIfTags: ["knee", "knee_sensitive"],
    importedExerciseId: "0336",
    targetMuscle: "glutes",
    primaryMuscles: ["glutes"],
    secondaryMuscles: ["quadriceps", "hamstrings", "calves"],
    sourceCategory: "strength",
    instructionsByLanguage: {
      "pt-BR": ["Fique em pé com os pés afastados na largura dos ombros, segurando um halter em cada mão.", "Dê um passo à frente com o pé direito, abaixando o corpo até a posição de avanço.", "Mantenha as costas retas e o peito elevado enquanto abaixa o corpo.", "Empurre o chão com o calcanhar direito para retornar à posição inicial.", "Repita com a perna esquerda.", "Alterne as pernas pelo número desejado de repetições."],
      "it-IT": ["Stai con i piedi a larghezza delle spalle, tenendo un manubrio in ciascuna mano.", "Fai un passo avanti con il piede destro, abbassando il corpo in posizione di affondamento.", "Tieni la schiena dritta e il petto sollevato mentre abbassi il corpo.", "Spingi attraverso il tallone destro per tornare alla posizione di partenza.", "Ripeti con la gamba sinistra.", "Alterna le gambe per il numero desiderato di ripetizioni."],
      "en-US": ["Stand with your feet shoulder-width apart, holding a dumbbell in each hand.", "Take a step forward with your right foot, lowering your body into a lunge position.", "Keep your back straight and your chest up as you lower your body.", "Push through your right heel to return to the starting position.", "Repeat with your left leg.", "Alternate legs for the desired number of repetitions."],
    },
    instructionsProvenance: { pt: "opengym-i18n", it: "opengym-i18n" },
  },
  {
    id: "afundo_smith",
    canonicalNamePt: "Afundo smith",
    namesByLanguage: {
      "pt-BR": "Afundo smith",
      "it-IT": "Affondo al multipower",
      "en-US": "Smith machine lunge",
    },
    aliasesByLanguage: {
      "pt-BR": ["afundo smith", "lunge smith"],
      "it-IT": ["affondo multipower"],
      "en-US": ["smith lunge"],
    },
    muscleGroup: "pernas",
    videoUrl: `${V}/pernas-gluteos-panturrilha/afundo_smith.mp4`,
    sourceFileName: "afundo_smith.mp4",
    videoProvider: "local",
    movementPattern: "unilateral",
    equipment: "smith",
    tags: ["pernas", "gluteos", "lunge_loaded"],
    // Afundo com carga estressa o joelho da perna da frente (Regra Soberana 1).
    avoidIfTags: ["knee", "knee_sensitive"],
  },
  {
    id: "agachamento_halter_abaixo",
    wfvSlug: "dumbbell-goblet-squat",
    level: "beginner",
    jointEffort: "knee",
    canonicalNamePt: "Agachamento halter abaixo",
    namesByLanguage: {
      "pt-BR": "Agachamento halter abaixo",
      "it-IT": "Squat con manubrio basso",
      "en-US": "Goblet squat low",
    },
    aliasesByLanguage: {
      "pt-BR": ["goblet squat", "agachamento goblet"],
      "it-IT": ["squat manubrio basso", "goblet squat"],
      "en-US": ["goblet squat"],
    },
    muscleGroup: "pernas",
    videoUrl: `${V}/pernas-gluteos-panturrilha/agachamanto_halter_abaixo.mp4`,
    sourceFileName: "agachamanto_halter_abaixo.mp4",
    videoProvider: "local",
    movementPattern: "agachamento",
    equipment: "halter",
    tags: ["pernas", "gluteos"],
    importedExerciseId: "1760",
    targetMuscle: "quads",
    primaryMuscles: ["quadriceps", "gluteal", "adductors"],
    secondaryMuscles: ["glutes", "hamstrings", "calves"],
    sourceCategory: "strength",
    instructionsByLanguage: {
      "pt-BR": ["Fique em pé com os pés afastados na largura dos ombros, segurando um halter na vertical contra o peito com as duas mãos.", "Mantendo o peito elevado e o abdômen contraído, abaixe o corpo até a posição de agachamento, levando o quadril para trás e dobrando os joelhos.", "Continue abaixando até que as coxas fiquem paralelas ao chão ou até onde conseguir descer confortavelmente.", "Faça uma breve pausa embaixo e empurre o chão com os calcanhares para retornar à posição inicial.", "Repita pelo número desejado de repetições."],
      "it-IT": ["Stai con i piedi a larghezza delle spalle, tenendo un manubrio verticalmente contro il petto con entrambe le mani.", "Mantenendo il petto sollevato e il core attivo, abbassa il corpo in posizione squat spingendo indietro i fianchi e piegando le ginocchia.", "Continua ad abbassare finché le cosce non sono parallele al suolo, o il più in basso che puoi comodamente.", "Fermati un attimo in fondo, poi spingi attraverso i talloni per tornare alla posizione di partenza.", "Ripeti per il numero desiderato di ripetizioni."],
      "en-US": ["Stand with your feet shoulder-width apart, holding a dumbbell vertically against your chest with both hands.", "Keeping your chest up and core engaged, lower your body down into a squat position by pushing your hips back and bending your knees.", "Continue lowering until your thighs are parallel to the ground, or as low as you can comfortably go.", "Pause for a moment at the bottom, then push through your heels to return to the starting position.", "Repeat for the desired number of repetitions."],
    },
    instructionsProvenance: { pt: "opengym-i18n", it: "opengym-i18n" },
  },
  {
    id: "agachamento_halter_frente",
    canonicalNamePt: "Agachamento halter frente",
    namesByLanguage: {
      "pt-BR": "Agachamento halter frente",
      "it-IT": "Squat con manubrio frontale",
      "en-US": "Front dumbbell squat",
    },
    aliasesByLanguage: {
      "pt-BR": ["agachamento frontal halter"],
      "it-IT": ["squat frontale manubrio"],
      "en-US": ["front squat dumbbell"],
    },
    muscleGroup: "pernas",
    videoUrl: `${V}/pernas-gluteos-panturrilha/agachamanto_halter_frente.mp4`,
    sourceFileName: "agachamanto_halter_frente.mp4",
    videoProvider: "local",
    movementPattern: "agachamento",
    equipment: "halter",
    tags: ["pernas", "gluteos"],
    importedExerciseId: "1760",
    targetMuscle: "quads",
    primaryMuscles: ["quadriceps", "gluteal", "adductors"],
    secondaryMuscles: ["glutes", "hamstrings", "calves"],
    sourceCategory: "strength",
    instructionsByLanguage: {
      "pt-BR": ["Fique em pé com os pés afastados na largura dos ombros, segurando um halter na vertical contra o peito com as duas mãos.", "Mantendo o peito elevado e o abdômen contraído, abaixe o corpo até a posição de agachamento, levando o quadril para trás e dobrando os joelhos.", "Continue abaixando até que as coxas fiquem paralelas ao chão ou até onde conseguir descer confortavelmente.", "Faça uma breve pausa embaixo e empurre o chão com os calcanhares para retornar à posição inicial.", "Repita pelo número desejado de repetições."],
      "it-IT": ["Stai con i piedi a larghezza delle spalle, tenendo un manubrio verticalmente contro il petto con entrambe le mani.", "Mantenendo il petto sollevato e il core attivo, abbassa il corpo in posizione squat spingendo indietro i fianchi e piegando le ginocchia.", "Continua ad abbassare finché le cosce non sono parallele al suolo, o il più in basso che puoi comodamente.", "Fermati un attimo in fondo, poi spingi attraverso i talloni per tornare alla posizione di partenza.", "Ripeti per il numero desiderato di ripetizioni."],
      "en-US": ["Stand with your feet shoulder-width apart, holding a dumbbell vertically against your chest with both hands.", "Keeping your chest up and core engaged, lower your body down into a squat position by pushing your hips back and bending your knees.", "Continue lowering until your thighs are parallel to the ground, or as low as you can comfortably go.", "Pause for a moment at the bottom, then push through your heels to return to the starting position.", "Repeat for the desired number of repetitions."],
    },
    instructionsProvenance: { pt: "opengym-i18n", it: "opengym-i18n" },
  },
  {
    id: "agachamento_livre",
    canonicalNamePt: "Agachamento livre",
    namesByLanguage: {
      "pt-BR": "Agachamento livre",
      "it-IT": "Squat libero",
      "en-US": "Bodyweight squat",
    },
    aliasesByLanguage: {
      "pt-BR": ["agachamento", "squat"],
      "it-IT": ["squat", "squat libero"],
      "en-US": ["squat", "air squat"],
    },
    muscleGroup: "pernas",
    videoUrl: `${V}/pernas-gluteos-panturrilha/agachamanto_livre.mp4`,
    sourceFileName: "agachamanto_livre.mp4",
    videoProvider: "local",
    movementPattern: "agachamento",
    equipment: "bodyweight",
    tags: ["pernas", "gluteos", "corpo-livre"],
    importedExerciseId: "3948",
    targetMuscle: "quads",
    primaryMuscles: ["quads"],
    secondaryMuscles: ["glutes", "hamstrings", "core"],
    sourceCategory: "calisthenics",
    instructionsByLanguage: {
      "pt-BR": ["Fique em pé com os pés na largura dos ombros.", "Estenda os braços à frente para equilibrar.", "Leve o quadril para trás e para baixo até as coxas ficarem paralelas ao chão.", "Mantenha o peito erguido.", "Empurre o chão com os pés para subir."],
      "it-IT": ["Stai in piedi con i piedi alla larghezza delle spalle.", "Porta le braccia in avanti per mantenere l'equilibrio.", "Spingi le anche indietro e verso il basso finché le cosce sono parallele al pavimento.", "Mantieni il petto aperto.", "Spingi con i piedi per tornare in piedi."],
      "en-US": ["Stand with feet shoulder-width apart.", "Reach your arms forward for balance.", "Sit your hips back and down until your thighs are parallel.", "Keep your chest up.", "Drive through your feet to stand."],
    },
    instructionsProvenance: { pt: "validated-translation", it: "opengym-i18n" },
  },
  {
    id: "agachamento_isometrico_parede",
    moveyourbodyId: "Ex70",
    contraindications: ["knee_injury", "knee_replacement", "hip_injury", "lower_back_injury", "ankle_injury", "osteoarthritis_of_knee", "post_knee_surgery"],
    level: "beginner",
    canonicalNamePt: "Agachamento isométrico parede",
    namesByLanguage: {
      "pt-BR": "Agachamento isométrico parede",
      "it-IT": "Squat isometrico a parete",
      "en-US": "Wall sit",
    },
    aliasesByLanguage: {
      "pt-BR": ["cadeira invisível", "wall sit", "agachamento parede"],
      "it-IT": ["wall sit", "sedia invisibile"],
      "en-US": ["wall sit"],
    },
    muscleGroup: "pernas",
    videoUrl: `${V}/pernas-gluteos-panturrilha/agachamento_isometrico_apoio_parede.mp4`,
    sourceFileName: "agachamento_isometrico_apoio_parede.mp4",
    videoProvider: "local",
    demonstrationType: "isometric_hold",
    movementPattern: "isometrico",
    equipment: "bodyweight",
    tags: ["pernas", "isometrico"],
    importedExerciseId: "0734",
    targetMuscle: "quads",
    primaryMuscles: ["quads"],
    secondaryMuscles: ["glutes", "hamstrings", "calves"],
    sourceCategory: "isometric",
    isometricHold: true,
    instructionsByLanguage: {
      "pt-BR": ["Fique em pé com as costas encostadas em uma parede e caminhe com os pés para a frente.", "Deslize para baixo até os joelhos ficarem flexionados a cerca de 90 graus.", "Mantenha as costas apoiadas na parede e o peso nos calcanhares.", "Segure a posição respirando de forma constante.", "Segure por 20 a 60 segundos e, ao final, deslize de volta para cima pela parede."],
      "it-IT": ["Stai con la schiena contro un muro e porta i piedi in avanti.", "Scivola verso il basso finché le ginocchia sono piegate a circa 90 gradi.", "Mantieni la schiena aderente al muro e il peso sui talloni.", "Mantieni la posizione respirando regolarmente.", "Mantieni per 20-60 secondi, poi risali lungo il muro per terminare."],
      "en-US": ["Stand with your back against a wall and walk your feet forward.", "Slide down until your knees are bent to about 90 degrees.", "Keep your back flat against the wall and your weight on your heels.", "Hold the position while breathing steadily.", "Hold for 20-60 seconds, then slide back up the wall to finish."],
    },
    instructionsProvenance: { pt: "validated-translation", it: "opengym-i18n" },
  },
  {
    id: "agachamento_smith",
    canonicalNamePt: "Agachamento smith",
    namesByLanguage: {
      "pt-BR": "Agachamento smith",
      "it-IT": "Squat al multipower",
      "en-US": "Smith machine squat",
    },
    aliasesByLanguage: {
      "pt-BR": ["agachamento smith", "squat smith"],
      "it-IT": ["squat multipower", "squat smith"],
      "en-US": ["smith squat"],
    },
    muscleGroup: "pernas",
    videoUrl: `${V}/pernas-gluteos-panturrilha/aguachamaneto_smith.mp4`,
    sourceFileName: "aguachamaneto_smith.mp4",
    videoProvider: "local",
    movementPattern: "agachamento",
    equipment: "smith",
    tags: ["pernas", "gluteos"],
    importedExerciseId: "0770",
    targetMuscle: "quads",
    primaryMuscles: ["quadriceps", "gluteal", "adductors"],
    secondaryMuscles: ["glutes", "hamstrings", "calves"],
    sourceCategory: "strength",
    machineKind: "smith",
    instructionsByLanguage: {
      "pt-BR": ["Prepare a máquina Smith com a barra em uma altura adequada para o agachamento.", "Fique em pé com os pés afastados na largura dos ombros e as pontas ligeiramente voltadas para fora.", "Posicione-se sob a barra, apoiando-a sobre a parte superior dos trapézios e os ombros.", "Segure a barra com uma pegada ampla, ligeiramente mais aberta que a largura dos ombros.", "Contraia o abdômen, retire a barra do suporte e dê um passo para trás para se afastar dele.", "Mantendo o peito elevado e as costas retas, inicie o agachamento flexionando o quadril e os joelhos.", "Abaixe o corpo até as coxas ficarem paralelas ao chão ou ligeiramente abaixo.", "Faça uma breve pausa embaixo e, em seguida, empurre o chão com os calcanhares para retornar à posição inicial.", "Repita pelo número desejado de repetições."],
      "it-IT": ["Imposta la Smith Machine con il bilanciere a un'altezza adeguata per il tuo squat.", "Stai con i piedi alla larghezza delle spalle, le dita leggermente rivolte verso l'esterno.", "Posizionati sotto il bilanciere, appoggiandolo sulle trappole superiori e sulle spalle.", "Afferra il bilanciere con una presa ampia, leggermente più larga della larghezza delle spalle.", "Coinvolgi il core e sblocca il bilanciere, facendo un passo indietro per liberare il rack.", "Tenendo il petto in alto e la schiena dritta, inizia lo squat piegando le anche e le ginocchia.", "Abbassa il corpo finché le cosce non sono parallele al suolo o leggermente al di sotto.", "Fermati per un momento in fondo, quindi guida con i talloni per tornare alla posizione di partenza.", "Ripeti per il numero di ripetizioni desiderato."],
      "en-US": ["Set up the smith machine with the barbell at an appropriate height for your squat.", "Stand with your feet shoulder-width apart, toes slightly turned out.", "Position yourself under the barbell, resting it on your upper traps and shoulders.", "Grip the barbell with a wide grip, slightly wider than shoulder-width apart.", "Engage your core and unrack the barbell, stepping back to clear the rack.", "Keeping your chest up and back straight, initiate the squat by bending at the hips and knees.", "Lower your body until your thighs are parallel to the ground or slightly below.", "Pause for a moment at the bottom, then drive through your heels to return to the starting position.", "Repeat for the desired number of repetitions."],
    },
    instructionsProvenance: { pt: "opengym-i18n", it: "opengym-i18n" },
  },
  {
    id: "posterior_unilateral_vertical_maquina",
    canonicalNamePt: "Posterior unilateral vertical máquina",
    namesByLanguage: {
      "pt-BR": "Posterior unilateral vertical máquina",
      "it-IT": "Leg curl unilaterale verticale alla macchina",
      "en-US": "Unilateral vertical machine leg curl",
    },
    aliasesByLanguage: {
      "pt-BR": ["leg curl vertical unilateral"],
      "it-IT": ["leg curl verticale"],
      "en-US": ["vertical leg curl unilateral"],
    },
    muscleGroup: "pernas",
    videoUrl: `${V}/pernas-gluteos-panturrilha/bosterior_unilateral_vertical_maquina.mp4`,
    sourceFileName: "bosterior_unilateral_vertical_maquina.mp4",
    videoProvider: "local",
    movementPattern: "flexao",
    equipment: "maquina",
    tags: ["pernas", "posteriores"],
    importedExerciseId: "4347",
    targetMuscle: "hamstrings",
    primaryMuscles: ["hamstrings"],
    secondaryMuscles: ["calves", "glutes"],
    sourceCategory: "strength",
    machineKind: "leg-curl",
    instructionsByLanguage: {
      "pt-BR": ["Fique em pé de frente para a máquina e posicione a almofada atrás do tornozelo da perna de trabalho.", "Segure os apoios para se equilibrar.", "Flexione o calcanhar em direção aos glúteos.", "Contraia o posterior da coxa no topo.", "Desça lentamente e troque de perna."],
      "it-IT": ["Stai rivolto verso la macchina e regola il cuscinetto dietro la caviglia della gamba che lavori.", "Afferra i sostegni per mantenere l'equilibrio.", "Fletti il ginocchio portando il tallone verso i glutei.", "Contrai il femorale nella posizione alta.", "Abbassa lentamente la gamba, poi cambia lato."],
      "en-US": ["Stand facing the machine and set the pad behind your working ankle.", "Hold the supports for balance.", "Curl your heel toward your glutes.", "Squeeze your hamstring at the top.", "Lower slowly, then switch legs."],
    },
    instructionsProvenance: { pt: "validated-translation", it: "opengym-i18n" },
  },
  {
    id: "bulgaro_halter",
    canonicalNamePt: "Búlgaro halter",
    namesByLanguage: {
      "pt-BR": "Búlgaro halter",
      "it-IT": "Squat bulgaro con manubri",
      "en-US": "Bulgarian split squat with dumbbells",
    },
    aliasesByLanguage: {
      "pt-BR": ["búlgaro", "split squat búlgaro"],
      "it-IT": ["bulgaro manubri", "split squat bulgaro"],
      "en-US": ["bulgarian split squat", "bulgarian squat"],
    },
    muscleGroup: "pernas",
    videoUrl: `${V}/pernas-gluteos-panturrilha/bulgado_halter.mp4`,
    sourceFileName: "bulgado_halter.mp4",
    videoProvider: "local",
    movementPattern: "unilateral",
    equipment: "halter",
    tags: ["pernas", "gluteos"],
    importedExerciseId: "2290",
    targetMuscle: "quads",
    primaryMuscles: ["quads"],
    secondaryMuscles: ["glutes", "hamstrings", "adductors", "core"],
    sourceCategory: "strength",
    instructionsByLanguage: {
      "pt-BR": ["Fique em pé a um passo de distância de um banco, segurando um halter em cada mão.", "Apoie o peito do pé de trás sobre o banco.", "Desça em linha reta até a coxa da frente ficar aproximadamente paralela ao chão.", "Mantenha o tronco ereto e o joelho da frente alinhado com a ponta do pé.", "Empurre o chão com o calcanhar da frente para subir.", "Termine todas as repetições e troque de perna."],
      "it-IT": ["Posizionati a un passo dalla panca tenendo un manubrio in ogni mano.", "Appoggia la parte superiore del piede posteriore sulla panca.", "Scendi verticalmente finché la coscia anteriore è circa parallela al pavimento.", "Mantieni il busto eretto e il ginocchio anteriore in linea con le dita del piede.", "Spingi dal tallone anteriore per rialzarti.", "Completa le ripetizioni, poi cambia gamba."],
      "en-US": ["Stand a stride length in front of a bench holding a dumbbell in each hand.", "Rest the top of your back foot on the bench.", "Lower straight down until your front thigh is about parallel to the floor.", "Keep your torso upright and your front knee tracking over your toes.", "Drive through your front heel to stand back up.", "Finish all reps, then switch legs."],
    },
    instructionsProvenance: { pt: "validated-translation", it: "opengym-i18n" },
  },
  {
    id: "bulgaro_apoio_cadeira",
    canonicalNamePt: "Búlgaro apoio cadeira",
    namesByLanguage: {
      "pt-BR": "Búlgaro apoio cadeira",
      "it-IT": "Squat bulgaro con appoggio alla sedia",
      "en-US": "Bulgarian split squat on chair",
    },
    aliasesByLanguage: {
      "pt-BR": ["búlgaro cadeira"],
      "it-IT": ["bulgaro sedia"],
      "en-US": ["chair bulgarian squat"],
    },
    muscleGroup: "pernas",
    videoUrl: `${V}/pernas-gluteos-panturrilha/bulgaro_apoio_cadeira.mp4`,
    sourceFileName: "bulgaro_apoio_cadeira.mp4",
    videoProvider: "local",
    movementPattern: "unilateral",
    equipment: "bodyweight",
    tags: ["pernas", "gluteos", "corpo-livre"],
    importedExerciseId: "3743",
    targetMuscle: "quads",
    primaryMuscles: ["quads"],
    secondaryMuscles: ["glutes", "hamstrings", "adductors", "core"],
    sourceCategory: "calisthenics",
    instructionsByLanguage: {
      "pt-BR": ["Fique em pé de costas para uma cadeira e apoie o peito de um dos pés sobre ela.", "Dê um passo à frente com o outro pé até ficar estável.", "Desça o joelho de trás em direção ao chão.", "Empurre o chão com o pé da frente para subir.", "Termine as repetições e troque de perna."],
      "it-IT": ["Stai con la schiena rivolta a una sedia e appoggia su di essa la parte superiore di un piede.", "Porta in avanti l'altro piede finché è stabile.", "Abbassa il ginocchio posteriore verso il pavimento.", "Spingi con il piede anteriore per tornare in piedi.", "Completa le ripetizioni, poi cambia gamba."],
      "en-US": ["Stand facing away from a chair and rest the top of one foot on it.", "Step your front foot forward so it is stable.", "Lower your back knee toward the floor.", "Push through your front foot to stand.", "Finish your reps, then switch legs."],
    },
    instructionsProvenance: { pt: "validated-translation", it: "opengym-i18n" },
  },
  {
    id: "cadeira_abdutora",
    wfvSlug: "hip-abduction-machine",
    level: "beginner",
    canonicalNamePt: "Cadeira abdutora",
    namesByLanguage: {
      "pt-BR": "Cadeira abdutora",
      "it-IT": "Abduttore alla macchina",
      "en-US": "Hip abduction machine",
    },
    aliasesByLanguage: {
      "pt-BR": ["abdutora", "hip abduction"],
      "it-IT": ["abduttore macchina"],
      "en-US": ["hip abduction"],
    },
    muscleGroup: "pernas",
    videoUrl: `${V}/pernas-gluteos-panturrilha/cadeira_abdutora.mp4`,
    sourceFileName: "cadeira_abdutora.mp4",
    videoProvider: "local",
    movementPattern: "abducao",
    equipment: "maquina",
    tags: ["pernas", "gluteos"],
    importedExerciseId: "0597",
    targetMuscle: "abductors",
    primaryMuscles: ["gluteal"],
    secondaryMuscles: ["glutes", "hamstrings"],
    sourceCategory: "strength",
    machineKind: "hip-abduction",
    instructionsByLanguage: {
      "pt-BR": ["Ajuste a altura do assento para que os joelhos formem um ângulo de 90 graus.", "Sente-se na máquina, com as costas apoiadas no encosto e os pés nos apoios.", "Coloque as mãos nas alças laterais para manter a estabilidade.", "Contraia os abdutores e afaste lentamente as pernas da linha média do corpo.", "Faça uma breve pausa no fim do movimento e, em seguida, aproxime lentamente as pernas, retornando à posição inicial.", "Repita pelo número desejado de repetições."],
      "it-IT": ["Regola l'altezza del sedile in modo che le ginocchia formino un angolo di 90 gradi.", "Siediti sulla macchina con la schiena appoggiata allo schienale e i piedi sulle pedane.", "Metti le mani sulle maniglie laterali per stabilità.", "Coinvolgi i tuoi abduttori e allarga lentamente le gambe, lontano dalla linea mediana del tuo corpo.", "Fermati un attimo alla fine del movimento, poi riporta lentamente le gambe alla posizione di partenza.", "Ripeti per il numero di ripetizioni desiderato."],
      "en-US": ["Adjust the seat height so that your knees are at a 90-degree angle.", "Sit on the machine with your back against the backrest and your feet on the footrests.", "Place your hands on the side handles for stability.", "Engage your abductors and slowly push your legs apart, away from the midline of your body.", "Pause for a moment at the end of the movement, then slowly bring your legs back together to the starting position.", "Repeat for the desired number of repetitions."],
    },
    instructionsProvenance: { pt: "opengym-i18n", it: "opengym-i18n" },
  },
  {
    id: "cadeira_adutora",
    wfvSlug: "hip-adduction-machine",
    level: "beginner",
    canonicalNamePt: "Cadeira adutora",
    namesByLanguage: {
      "pt-BR": "Cadeira adutora",
      "it-IT": "Adduttore alla macchina",
      "en-US": "Hip adduction machine",
    },
    aliasesByLanguage: {
      "pt-BR": ["adutora", "hip adduction"],
      "it-IT": ["adduttore macchina"],
      "en-US": ["hip adduction"],
    },
    muscleGroup: "pernas",
    videoUrl: `${V}/pernas-gluteos-panturrilha/cadeira_adutora.mp4`,
    sourceFileName: "cadeira_adutora.mp4",
    videoProvider: "local",
    movementPattern: "aducao",
    equipment: "maquina",
    tags: ["pernas"],
    importedExerciseId: "0598",
    targetMuscle: "adductors",
    primaryMuscles: ["adductors"],
    secondaryMuscles: ["hamstrings", "glutes"],
    sourceCategory: "strength",
    machineKind: "hip-abduction",
    instructionsByLanguage: {
      "pt-BR": ["Ajuste a altura do assento e posicione-se na máquina com as costas apoiadas no encosto.", "Coloque os pés nos apoios e segure as alças para manter a estabilidade.", "Contraia os músculos adutores e aproxime lentamente as pernas, contraindo a parte interna das coxas.", "Faça uma breve pausa no ponto de máxima contração e, em seguida, retorne lentamente à posição inicial.", "Repita pelo número desejado de repetições."],
      "it-IT": ["Regola l'altezza del sedile e posizionati sulla macchina con la schiena appoggiata allo schienale.", "Posiziona i piedi sui poggiapiedi e afferra le maniglie per stabilità.", "Coinvolgi i muscoli adduttori e unisci lentamente le gambe, stringendo l'interno delle cosce.", "Fai una pausa per un momento al picco della contrazione, quindi ritorna lentamente alla posizione di partenza.", "Ripeti per il numero di ripetizioni desiderato."],
      "en-US": ["Adjust the seat height and position yourself on the machine with your back against the backrest.", "Place your feet on the footrests and grasp the handles for stability.", "Engage your adductor muscles and slowly bring your legs together, squeezing your inner thighs.", "Pause for a moment at the peak contraction, then slowly return to the starting position.", "Repeat for the desired number of repetitions."],
    },
    instructionsProvenance: { pt: "opengym-i18n", it: "opengym-i18n" },
  },
  {
    id: "cadeira_extensora",
    wfvSlug: "leg-extension",
    level: "beginner",
    jointEffort: "knee",
    canonicalNamePt: "Cadeira extensora",
    namesByLanguage: {
      "pt-BR": "Cadeira extensora",
      "it-IT": "Leg extension",
      "en-US": "Leg extension",
    },
    aliasesByLanguage: {
      "pt-BR": ["extensora", "leg extension"],
      "it-IT": ["leg extension"],
      "en-US": ["leg extension"],
    },
    muscleGroup: "pernas",
    videoUrl: `${V}/pernas-gluteos-panturrilha/cadeira_extensora.mp4`,
    sourceFileName: "cadeira_extensora.mp4",
    videoProvider: "local",
    movementPattern: "extensao",
    equipment: "maquina",
    tags: ["pernas", "quadriceps"],
    importedExerciseId: "0585",
    targetMuscle: "quads",
    primaryMuscles: ["quadriceps"],
    secondaryMuscles: ["hamstrings"],
    sourceCategory: "strength",
    machineKind: "leg-extension",
    instructionsByLanguage: {
      "pt-BR": ["Ajuste a altura do assento e o encosto da máquina ao seu corpo.", "Sente-se na máquina, com as costas apoiadas no encosto e os pés no apoio acolchoado.", "Segure as alças ou as barras laterais para manter a estabilidade.", "Estenda as pernas para a frente, endireitando os joelhos e elevando o peso.", "Faça uma breve pausa no alto e, em seguida, abaixe lentamente o peso de volta à posição inicial.", "Repita pelo número desejado de repetições."],
      "it-IT": ["Regola l'altezza del sedile e lo schienale della macchina per adattarli al tuo corpo.", "Siediti sulla macchina con la schiena appoggiata allo schienale e i piedi sul poggiapiedi.", "Afferra le maniglie o le barre laterali per garantire stabilità.", "Estendi le gambe in avanti raddrizzando le ginocchia, sollevando il peso.", "Fermati per un momento in alto, quindi abbassa lentamente il peso nella posizione iniziale.", "Ripeti per il numero di ripetizioni desiderato."],
      "en-US": ["Adjust the seat height and backrest of the machine to fit your body.", "Sit on the machine with your back against the backrest and your feet on the footpad.", "Grasp the handles or sidebars for stability.", "Extend your legs forward by straightening your knees, lifting the weight.", "Pause for a moment at the top, then slowly lower the weight back to the starting position.", "Repeat for the desired number of repetitions."],
    },
    instructionsProvenance: { pt: "opengym-i18n", it: "opengym-i18n" },
  },
  {
    id: "elevacao_quadril_barra_banco",
    wfvSlug: "barbell-hip-thrust",
    level: "intermediate",
    canonicalNamePt: "Elevação de quadril barra banco",
    namesByLanguage: {
      "pt-BR": "Elevação de quadril barra banco",
      "it-IT": "Hip thrust con bilanciere e panca",
      "en-US": "Barbell hip thrust on bench",
    },
    aliasesByLanguage: {
      "pt-BR": ["hip thrust", "elevação quadril barra"],
      "it-IT": ["hip thrust bilanciere"],
      "en-US": ["hip thrust", "barbell hip thrust"],
    },
    muscleGroup: "pernas",
    videoUrl: `${V}/pernas-gluteos-panturrilha/elevacao_quadril_barra_banco.mp4`,
    sourceFileName: "elevacao_quadril_barra_banco.mp4",
    videoProvider: "local",
    movementPattern: "extensao-quadril",
    equipment: "barra",
    tags: ["gluteos", "pernas"],
    importedExerciseId: "1060",
    targetMuscle: "glutes",
    primaryMuscles: ["glutes"],
    secondaryMuscles: ["hamstrings", "quadriceps", "core"],
    sourceCategory: "strength",
    instructionsByLanguage: {
      "pt-BR": ["Sente-se no chão com a parte superior das costas apoiada em um banco e uma barra acolchoada sobre o quadril.", "Apoie os pés na largura do quadril e empurre o chão com os calcanhares.", "Eleve o quadril até o tronco ficar nivelado com o chão.", "Contraia os glúteos no topo e mantenha o queixo recolhido.", "Desça o quadril com controle.", "Repita sem arquear a lombar."],
      "it-IT": ["Siediti a terra con la parte alta della schiena appoggiata a una panca e un bilanciere imbottito sui fianchi.", "Appoggia i piedi alla larghezza dei fianchi e spingi attraverso i talloni.", "Solleva i fianchi finché il busto è allineato con il pavimento.", "Contrai i glutei in cima e mantieni il mento rientrato.", "Abbassa i fianchi mantenendo il controllo.", "Ripeti senza inarcare la parte bassa della schiena."],
      "en-US": ["Sit on the floor with your upper back against a bench and a padded barbell over your hips.", "Plant your feet hip-width apart and drive through your heels.", "Lift your hips until your torso is level with the floor.", "Squeeze your glutes at the top and keep your chin tucked.", "Lower your hips under control.", "Repeat without arching your lower back."],
    },
    instructionsProvenance: { pt: "validated-translation", it: "opengym-i18n" },
  },
  {
    id: "elevacao_quadril_barra_solo",
    canonicalNamePt: "Elevação de quadril barra solo",
    namesByLanguage: {
      "pt-BR": "Elevação de quadril barra solo",
      "it-IT": "Hip thrust con bilanciere a terra",
      "en-US": "Floor barbell hip thrust",
    },
    aliasesByLanguage: {
      "pt-BR": ["hip thrust solo", "elevação quadril solo"],
      "it-IT": ["hip thrust a terra"],
      "en-US": ["floor hip thrust"],
    },
    muscleGroup: "pernas",
    videoUrl: `${V}/pernas-gluteos-panturrilha/elevacao_quadril_barra_solo.mp4`,
    sourceFileName: "elevacao_quadril_barra_solo.mp4",
    videoProvider: "local",
    movementPattern: "extensao-quadril",
    equipment: "barra",
    tags: ["gluteos", "pernas"],
    importedExerciseId: "1409",
    targetMuscle: "glutes",
    primaryMuscles: ["glutes"],
    secondaryMuscles: ["hamstrings", "lower back"],
    sourceCategory: "strength",
    instructionsByLanguage: {
      "pt-BR": ["Comece deitado de costas no chão, com os joelhos flexionados e os pés apoiados no chão.", "Posicione uma barra sobre o quadril, segurando-a firmemente com as duas mãos.", "Contraia os glúteos e o abdômen e, em seguida, eleve o quadril do chão até que o corpo forme uma linha reta dos joelhos aos ombros.", "Faça uma breve pausa no ponto mais alto, contraindo os glúteos.", "Abaixe lentamente o quadril de volta à posição inicial.", "Repita pelo número desejado de repetições."],
      "it-IT": ["Inizia sdraiandoti sulla schiena a terra con le ginocchia piegate e i piedi appoggiati sul pavimento.", "Posiziona un bilanciere sui fianchi, tenendolo saldamente con entrambe le mani.", "Coinvolgi i glutei e i muscoli centrali, quindi solleva i fianchi da terra finché il tuo corpo non forma una linea retta dalle ginocchia alle spalle.", "Fermati un attimo in alto, contraendo i glutei.", "Abbassa lentamente i fianchi fino alla posizione iniziale.", "Ripeti per il numero di ripetizioni desiderato."],
      "en-US": ["Start by lying flat on your back on the ground with your knees bent and feet flat on the floor.", "Place a barbell across your hips, holding it securely with both hands.", "Engage your glutes and core muscles, then lift your hips off the ground until your body forms a straight line from your knees to your shoulders.", "Pause for a moment at the top, squeezing your glutes.", "Slowly lower your hips back down to the starting position.", "Repeat for the desired number of repetitions."],
    },
    instructionsProvenance: { pt: "opengym-i18n", it: "opengym-i18n" },
  },
  {
    id: "legpress_45",
    wfvSlug: "leg-press",
    level: "beginner",
    jointEffort: "knee",
    canonicalNamePt: "Leg press 45",
    namesByLanguage: {
      "pt-BR": "Leg press 45",
      "it-IT": "Leg press 45°",
      "en-US": "45° leg press",
    },
    aliasesByLanguage: {
      "pt-BR": ["leg press", "prensa pernas"],
      "it-IT": ["leg press"],
      "en-US": ["leg press"],
    },
    muscleGroup: "pernas",
    videoUrl: `${V}/pernas-gluteos-panturrilha/legpress_45.mp4`,
    sourceFileName: "legpress_45.mp4",
    videoProvider: "local",
    movementPattern: "empurrar",
    equipment: "maquina",
    tags: ["pernas", "quadriceps", "gluteos"],
    importedExerciseId: "0739",
    targetMuscle: "quads",
    primaryMuscles: ["quadriceps", "gluteal", "adductors"],
    secondaryMuscles: ["glutes", "hamstrings"],
    sourceCategory: "strength",
    machineKind: "leg-press",
    instructionsByLanguage: {
      "pt-BR": ["Ajuste o assento e a plataforma da máquina de trenó em uma posição confortável.", "Sente-se na máquina de trenó com as costas apoiadas no encosto e os pés afastados na largura dos ombros sobre a plataforma.", "Segure as alças nas laterais do assento para obter estabilidade.", "Empurre a plataforma para longe do corpo estendendo as pernas e mantendo os calcanhares apoiados nela.", "Continue empurrando até as pernas ficarem quase totalmente estendidas, mas sem travar os joelhos.", "Faça uma breve pausa no ponto mais alto do movimento e, em seguida, abaixe lentamente a plataforma em direção ao corpo flexionando os joelhos.", "Repita pelo número desejado de repetições."],
      "it-IT": ["Regola il sedile e la pedana della macchina da slitta in una posizione comoda.", "Siediti sulla macchina da slitta con la schiena contro lo schienale e i piedi alla larghezza delle spalle sulla pedana.", "Afferra le maniglie ai lati del sedile per garantire stabilità.", "Allontana la pedana dal corpo estendendo le gambe e mantenendo i talloni sulla pedana.", "Continua a spingere finché le gambe non sono quasi completamente estese, ma senza bloccare le ginocchia.", "Fai una pausa per un momento nella parte superiore del movimento, quindi abbassa lentamente la pedana verso il corpo piegando le ginocchia.", "Ripeti per il numero di ripetizioni desiderato."],
      "en-US": ["Adjust the seat and footplate of the sled machine to a comfortable position.", "Sit on the sled machine with your back against the backrest and your feet shoulder-width apart on the footplate.", "Grip the handles on the sides of the seat for stability.", "Push the footplate away from your body by extending your legs, keeping your heels on the footplate.", "Continue pushing until your legs are almost fully extended, but without locking your knees.", "Pause for a moment at the top of the movement, then slowly lower the footplate back towards your body by bending your knees.", "Repeat for the desired number of repetitions."],
    },
    instructionsProvenance: { pt: "opengym-i18n", it: "opengym-i18n" },
  },
  {
    id: "panturrilha_em_pe_maquina",
    wfvSlug: "standing-machine-calf-raise",
    level: "beginner",
    canonicalNamePt: "Panturrilha em pé máquina",
    namesByLanguage: {
      "pt-BR": "Panturrilha em pé máquina",
      "it-IT": "Polpaccio in piedi alla macchina",
      "en-US": "Standing calf raise machine",
    },
    aliasesByLanguage: {
      "pt-BR": ["panturrilha em pé", "calf raise em pé"],
      "it-IT": ["polpaccio in piedi"],
      "en-US": ["standing calf raise"],
    },
    muscleGroup: "pernas",
    videoUrl: `${V}/pernas-gluteos-panturrilha/panturrilha_em_pe_maquina.mp4`,
    sourceFileName: "panturrilha_em_pe_maquina.mp4",
    videoProvider: "local",
    movementPattern: "extensao-plantar",
    equipment: "maquina",
    tags: ["panturrilha"],
    importedExerciseId: "0605",
    targetMuscle: "calves",
    primaryMuscles: ["calves"],
    secondaryMuscles: ["soleus", "ankle stabilizers"],
    sourceCategory: "strength",
    machineKind: "calf-raise",
    instructionsByLanguage: {
      "pt-BR": ["Ajuste a máquina à sua altura e fique em pé com os pés afastados na largura dos ombros.", "Posicione os ombros sob as almofadas e segure as alças para obter estabilidade.", "Eleve os calcanhares o máximo possível estendendo os tornozelos.", "Faça uma breve pausa no alto e depois abaixe lentamente os calcanhares até a posição inicial.", "Repita pelo número desejado de repetições."],
      "it-IT": ["Regola la macchina alla tua altezza e stai con i piedi alla larghezza delle spalle.", "Posiziona le spalle sotto le imbottiture e tieni le maniglie per stabilità.", "Alza i talloni il più in alto possibile estendendo le caviglie.", "Fai una pausa per un momento in alto, quindi abbassa lentamente i talloni nella posizione iniziale.", "Ripeti per il numero di ripetizioni desiderato."],
      "en-US": ["Adjust the machine to your height and stand with your feet shoulder-width apart.", "Place your shoulders under the pads and hold onto the handles for stability.", "Raise your heels as high as possible by extending your ankles.", "Pause for a moment at the top, then slowly lower your heels back down to the starting position.", "Repeat for the desired number of repetitions."],
    },
    instructionsProvenance: { pt: "opengym-i18n", it: "opengym-i18n" },
  },
  {
    id: "panturrilha_escada",
    canonicalNamePt: "Panturrilha escada",
    namesByLanguage: {
      "pt-BR": "Panturrilha escada",
      "it-IT": "Polpaccio sulle scale",
      "en-US": "Stair calf raise",
    },
    aliasesByLanguage: {
      "pt-BR": ["panturrilha escada", "calf raise escada"],
      "it-IT": ["polpaccio scala"],
      "en-US": ["stair calf raise"],
    },
    muscleGroup: "pernas",
    videoUrl: `${V}/pernas-gluteos-panturrilha/panturrilha_escada.mp4`,
    sourceFileName: "panturrilha_escada.mp4",
    videoProvider: "local",
    movementPattern: "extensao-plantar",
    equipment: "escada",
    tags: ["panturrilha"],
  },
  {
    id: "panturrilha_sentado_maquina",
    wfvSlug: "seated-calf-raise",
    level: "beginner",
    canonicalNamePt: "Panturrilha sentado máquina",
    namesByLanguage: {
      "pt-BR": "Panturrilha sentado máquina",
      "it-IT": "Polpaccio seduto alla macchina",
      "en-US": "Seated calf raise machine",
    },
    aliasesByLanguage: {
      "pt-BR": ["panturrilha sentado", "calf raise sentado"],
      "it-IT": ["polpaccio seduto"],
      "en-US": ["seated calf raise"],
    },
    muscleGroup: "pernas",
    videoUrl: `${V}/pernas-gluteos-panturrilha/panturrilha_sentado_maquina.mp4`,
    sourceFileName: "panturrilha_sentado_maquina.mp4",
    videoProvider: "local",
    movementPattern: "extensao-plantar",
    equipment: "maquina",
    tags: ["panturrilha"],
    importedExerciseId: "0594",
    targetMuscle: "calves",
    primaryMuscles: ["calves"],
    secondaryMuscles: ["soleus", "ankle stabilizers"],
    sourceCategory: "strength",
    machineKind: "calf-raise",
    instructionsByLanguage: {
      "pt-BR": ["Ajuste a altura do assento de modo que os joelhos fiquem ligeiramente flexionados e os pés totalmente apoiados na plataforma.", "Coloque as pontas dos pés sobre a plataforma, com os calcanhares suspensos para fora da borda.", "Segure as alças ou as laterais do assento para obter estabilidade.", "Empurre com a parte anterior dos pés para elevar os calcanhares o máximo possível.", "Faça uma breve pausa no alto e depois abaixe lentamente os calcanhares até a posição inicial.", "Repita pelo número desejado de repetições."],
      "it-IT": ["Regola l'altezza del sedile in modo che le ginocchia siano leggermente piegate e i piedi siano appoggiati sulla pedana.", "Posiziona le dita dei piedi sulla pedana con i talloni che pendono dal bordo.", "Afferra le maniglie o i lati del sedile per stabilità.", "Spingi attraverso le punte dei piedi per sollevare i talloni il più in alto possibile.", "Fai una pausa per un momento in alto, quindi abbassa lentamente i talloni nella posizione iniziale.", "Ripeti per il numero di ripetizioni desiderato."],
      "en-US": ["Adjust the seat height so that your knees are slightly bent and your feet are flat on the footplate.", "Place your toes on the footplate with your heels hanging off the edge.", "Grasp the handles or the sides of the seat for stability.", "Push through the balls of your feet to raise your heels as high as possible.", "Pause for a moment at the top, then slowly lower your heels back down to the starting position.", "Repeat for the desired number of repetitions."],
    },
    instructionsProvenance: { pt: "opengym-i18n", it: "opengym-i18n" },
  },
  {
    id: "posterior_deitado_maquina_unilateral",
    canonicalNamePt: "Posterior deitado máquina unilateral",
    namesByLanguage: {
      "pt-BR": "Posterior deitado máquina unilateral",
      "it-IT": "Leg curl prono unilaterale alla macchina",
      "en-US": "Unilateral prone machine leg curl",
    },
    aliasesByLanguage: {
      "pt-BR": ["leg curl unilateral", "posterior unilateral deitado"],
      "it-IT": ["leg curl unilaterale"],
      "en-US": ["unilateral leg curl"],
    },
    muscleGroup: "pernas",
    videoUrl: `${V}/pernas-gluteos-panturrilha/posterioir_deitado_maquinaunilateral.mp4`,
    sourceFileName: "posterioir_deitado_maquinaunilateral.mp4",
    videoProvider: "local",
    movementPattern: "flexao",
    equipment: "maquina",
    tags: ["pernas", "posteriores"],
    importedExerciseId: "1590",
    targetMuscle: "hamstrings",
    primaryMuscles: ["hamstrings"],
    secondaryMuscles: ["calves"],
    sourceCategory: "strength",
    machineKind: "leg-curl",
    instructionsByLanguage: {
      "pt-BR": ["Deite-se de bruços na máquina e coloque uma perna sob a almofada, acima do calcanhar.", "Segure as alças e mantenha o quadril pressionado para baixo.", "Flexione o calcanhar em direção aos glúteos.", "Contraia o posterior da coxa no topo.", "Desça lentamente e troque de perna após as repetições."],
      "it-IT": ["Sdraiati a pancia in giù sulla macchina e posiziona una gamba sotto il rullo sopra il tallone.", "Afferra le maniglie e mantieni i fianchi premuti verso il basso.", "Porta il tallone verso i glutei.", "Contrai il femorale nel punto più alto.", "Abbassa lentamente, poi cambia gamba dopo aver completato le ripetizioni."],
      "en-US": ["Lie face down on the machine and place one leg under the pad above your heel.", "Hold the handles and keep your hips pressed down.", "Curl your heel up toward your glutes.", "Squeeze your hamstring at the top.", "Lower slowly, then switch legs after your reps."],
    },
    instructionsProvenance: { pt: "validated-translation", it: "opengym-i18n" },
  },
  {
    id: "posterior_deitado_maquina",
    canonicalNamePt: "Posterior deitado máquina",
    namesByLanguage: {
      "pt-BR": "Posterior deitado máquina",
      "it-IT": "Leg curl prono alla macchina",
      "en-US": "Prone machine leg curl",
    },
    aliasesByLanguage: {
      "pt-BR": ["leg curl deitado", "posterior deitado"],
      "it-IT": ["leg curl prono"],
      "en-US": ["prone leg curl", "lying leg curl"],
    },
    muscleGroup: "pernas",
    videoUrl: `${V}/pernas-gluteos-panturrilha/posterior_deitado_maquina.mp4`,
    sourceFileName: "posterior_deitado_maquina.mp4",
    videoProvider: "local",
    movementPattern: "flexao",
    equipment: "maquina",
    tags: ["pernas", "posteriores"],
    importedExerciseId: "0586",
    targetMuscle: "hamstrings",
    primaryMuscles: ["hamstring"],
    secondaryMuscles: ["calves"],
    sourceCategory: "strength",
    machineKind: "leg-curl",
    instructionsByLanguage: {
      "pt-BR": ["Ajuste a máquina ao seu corpo e selecione o peso desejado.", "Deite-se de bruços na máquina, com as pernas estendidas e os calcanhares encostados na alavanca acolchoada.", "Segure as alças ou as laterais da máquina para manter a estabilidade.", "Mantenha a parte superior do corpo imóvel, expire e flexione as pernas o máximo possível sem elevar o quadril do apoio.", "Mantenha brevemente a posição de contração enquanto contrai os músculos posteriores das coxas.", "Inspire e abaixe lentamente a alavanca de volta à posição inicial.", "Repita pelo número desejado de repetições."],
      "it-IT": ["Regola la macchina per adattarla al tuo corpo e seleziona il peso desiderato.", "Sdraiati a faccia in giù sulla macchina con le gambe dritte e i talloni contro la leva imbottita.", "Afferra le maniglie o i lati della macchina per mantenerla stabile.", "Mantenendo ferma la parte superiore del corpo, espira e piega le gambe il più possibile senza sollevare i fianchi dal cuscino.", "Mantieni la posizione contratta per una breve pausa mentre contrai i muscoli posteriori della coscia.", "Inspira e abbassa lentamente la leva nella posizione iniziale.", "Ripeti per il numero di ripetizioni desiderato."],
      "en-US": ["Adjust the machine to fit your body and select the desired weight.", "Lie face down on the machine with your legs straight and your heels against the padded lever.", "Grasp the handles or the sides of the machine for stability.", "Keeping your upper body stationary, exhale and curl your legs up as far as possible without lifting your hips off the pad.", "Hold the contracted position for a brief pause as you squeeze your hamstrings.", "Inhale and slowly lower the lever back to the starting position.", "Repeat for the desired number of repetitions."],
    },
    instructionsProvenance: { pt: "opengym-i18n", it: "opengym-i18n" },
  },
  {
    id: "posterior_maquina",
    canonicalNamePt: "Posterior máquina",
    namesByLanguage: {
      "pt-BR": "Posterior máquina",
      "it-IT": "Leg curl alla macchina",
      "en-US": "Machine leg curl",
    },
    aliasesByLanguage: {
      "pt-BR": ["leg curl", "posterior máquina"],
      "it-IT": ["leg curl macchina"],
      "en-US": ["leg curl"],
    },
    muscleGroup: "pernas",
    videoUrl: `${V}/pernas-gluteos-panturrilha/posterior_maquina.mp4`,
    sourceFileName: "posterior_maquina.mp4",
    videoProvider: "local",
    movementPattern: "flexao",
    equipment: "maquina",
    tags: ["pernas", "posteriores"],
  },
  {
    id: "sobe_desce_caixote_unilateral",
    canonicalNamePt: "Sobe desce caixote unilateral",
    namesByLanguage: {
      "pt-BR": "Sobe desce caixote unilateral",
      "it-IT": "Step up unilaterale",
      "en-US": "Unilateral box step-up",
    },
    aliasesByLanguage: {
      "pt-BR": ["step up", "sobe desce caixote", "box step"],
      "it-IT": ["step up"],
      "en-US": ["step up", "box step-up"],
    },
    muscleGroup: "pernas",
    videoUrl: `${V}/pernas-gluteos-panturrilha/sobe_desce_caxote_unilateral.mp4`,
    sourceFileName: "sobe_desce_caxote_unilateral.mp4",
    videoProvider: "local",
    movementPattern: "unilateral",
    equipment: "caixote",
    tags: ["pernas", "gluteos"],
    importedExerciseId: "9490",
    targetMuscle: "glutes",
    primaryMuscles: ["glutes"],
    secondaryMuscles: ["quadriceps", "hamstrings", "calves"],
    sourceCategory: "calisthenics",
    instructionsByLanguage: {
      "pt-BR": ["Fique em pé de frente para um caixote ou banco firme, em uma altura confortável.", "Coloque um pé inteiro sobre o caixote.", "Empurre o caixote com esse calcanhar e suba sobre ele.", "Desça de volta com controle.", "Termine as repetições e troque de perna."],
      "it-IT": ["Stai in piedi di fronte a un box o a una panca stabile, a un'altezza adeguata.", "Appoggia completamente un piede sul box.", "Spingi attraverso il tallone e sali sul box fino a stare in piedi.", "Scendi dal box con un movimento controllato.", "Completa le ripetizioni, poi cambia gamba."],
      "en-US": ["Stand facing a sturdy box or bench at a comfortable height.", "Place one foot fully on the box.", "Press through that heel and stand up on the box.", "Step back down with control.", "Finish your reps, then switch legs."],
    },
    instructionsProvenance: { pt: "validated-translation", it: "opengym-i18n" },
  },
  // ─── FONTES 2026-12-18: Workout Free Videos (CC0) + Wger (CC BY-SA 4.0) ───
  {
    id: "barra_fixa",
    wfvSlug: "wide-grip-pull-up",
    mediaSource: "workout-free-videos",
    mediaLicense: "CC0 1.0",
    level: "intermediate",
    jointEffort: "shoulder",
    canonicalNamePt: "Barra fixa pegada larga",
    namesByLanguage: {
      "pt-BR": "Barra fixa pegada larga",
      "it-IT": "Trazioni presa larga",
      "en-US": "Wide-Grip Pull-Up",
    },
    aliasesByLanguage: {
      "pt-BR": ["barra fixa pegada larga"],
      "it-IT": ["trazioni presa larga"],
      "en-US": ["wide-grip pull-up"],
    },
    muscleGroup: "costas",
    videoUrl: `${V}/costas/barra_fixa.mp4`,
    sourceFileName: "barra_fixa.mp4",
    videoProvider: "local",
    movementPattern: "puxar",
    equipment: "barra_fixa",
    tags: ["costas", "puxar"],
    targetMuscle: "lats",
    primaryMuscles: ["lats"],
    secondaryMuscles: ["biceps", "upperBack"],
    sourceCategory: "compound",
    instructionsByLanguage: {
      "pt-BR": ["Comece pendurado, braços estendidos", "Puxe o peito em direção à barra", "Desça por completo a cada repetição"],
      "it-IT": ["Parti da sospensione completa", "Porta il petto verso la sbarra", "Scendi completamente a ogni ripetizione"],
      "en-US": ["Start from a dead hang", "Pull the chest toward the bar", "Lower all the way each rep"],
    },
    instructionsProvenance: { pt: "validated-translation", it: "workout-free-videos-i18n" },
  },
  {
    id: "barra_fixa_supinada",
    wfvSlug: "chin-up",
    mediaSource: "workout-free-videos",
    mediaLicense: "CC0 1.0",
    level: "beginner",
    jointEffort: "shoulder",
    canonicalNamePt: "Barra fixa supinada",
    namesByLanguage: {
      "pt-BR": "Barra fixa supinada",
      "it-IT": "Trazioni a presa supina",
      "en-US": "Chin-Up",
    },
    aliasesByLanguage: {
      "pt-BR": ["barra fixa supinada"],
      "it-IT": ["trazioni a presa supina"],
      "en-US": ["chin-up"],
    },
    muscleGroup: "costas",
    videoUrl: `${V}/costas/barra_fixa_supinada.mp4`,
    sourceFileName: "barra_fixa_supinada.mp4",
    videoProvider: "local",
    movementPattern: "puxar",
    equipment: "barra_fixa",
    tags: ["costas", "puxar"],
    targetMuscle: "lats",
    primaryMuscles: ["lats"],
    secondaryMuscles: ["biceps", "upperBack"],
    sourceCategory: "compound",
    instructionsByLanguage: {
      "pt-BR": ["Segure a barra na largura dos ombros, palmas voltadas para você", "Puxe os cotovelos para baixo até o queixo passar claramente da barra", "Desça por completo até pendurar com controle"],
      "it-IT": ["Afferra la sbarra larghezza spalle con i palmi rivolti verso di te", "Tira i gomiti verso il basso portando il mento oltre la sbarra", "Scendi completamente fino alla distensione controllata"],
      "en-US": ["Grip the bar shoulder-width with palms facing you", "Pull elbows down to bring your chin clearly over the bar", "Lower all the way back to a controlled dead hang"],
    },
    instructionsProvenance: { pt: "validated-translation", it: "workout-free-videos-i18n" },
  },
  {
    id: "remada_invertida",
    wfvSlug: "high-inverted-row",
    mediaSource: "workout-free-videos",
    mediaLicense: "CC0 1.0",
    level: "beginner",
    canonicalNamePt: "Remada invertida",
    namesByLanguage: {
      "pt-BR": "Remada invertida",
      "it-IT": "Rematore inverso",
      "en-US": "Inverted Row",
    },
    aliasesByLanguage: {
      "pt-BR": ["remada invertida"],
      "it-IT": ["rematore inverso"],
      "en-US": ["inverted row"],
    },
    muscleGroup: "costas",
    videoUrl: `${V}/costas/remada_invertida.mp4`,
    sourceFileName: "remada_invertida.mp4",
    videoProvider: "local",
    movementPattern: "puxar",
    equipment: "barra",
    tags: ["costas", "puxar"],
    targetMuscle: "upperBack",
    primaryMuscles: ["upperBack"],
    secondaryMuscles: ["lats", "biceps"],
    sourceCategory: "compound",
    instructionsByLanguage: {
      "pt-BR": ["Pendure-se sob uma barra fixa com o corpo reto dos ombros aos calcanhares", "Puxe o peito até tocar a barra, apertando a parte alta das costas", "Desça com controle sem deixar o quadril cair"],
      "it-IT": ["Appenditi sotto un bilanciere fisso mantenendo il corpo in linea", "Tira il petto verso la barra contraendo la parte alta della schiena", "Scendi con controllo senza far cedere i fianchi"],
      "en-US": ["Hang underneath a racked bar with body straight from shoulders to heels", "Pull the chest up to touch the bar while squeezing the upper back", "Lower under control without letting the hips sag"],
    },
    instructionsProvenance: { pt: "validated-translation", it: "workout-free-videos-i18n" },
  },
  {
    id: "supino_halteres",
    wfvSlug: "dumbbell-bench-press",
    mediaSource: "workout-free-videos",
    mediaLicense: "CC0 1.0",
    level: "beginner",
    jointEffort: "shoulder",
    canonicalNamePt: "Supino com halteres",
    namesByLanguage: {
      "pt-BR": "Supino com halteres",
      "it-IT": "Panca piana con manubri",
      "en-US": "Dumbbell Bench Press",
    },
    aliasesByLanguage: {
      "pt-BR": ["supino com halteres"],
      "it-IT": ["panca piana con manubri"],
      "en-US": ["dumbbell bench press"],
    },
    muscleGroup: "peito",
    videoUrl: `${V}/peito/supino_halteres.mp4`,
    sourceFileName: "supino_halteres.mp4",
    videoProvider: "local",
    movementPattern: "empurrar",
    equipment: "halter",
    tags: ["empurrar", "peito"],
    targetMuscle: "chest",
    primaryMuscles: ["chest"],
    secondaryMuscles: ["triceps", "shoulders"],
    sourceCategory: "compound",
    instructionsByLanguage: {
      "pt-BR": ["Empurre a partir do meio do peito, punhos alinhados sobre os cotovelos", "Mantenha as escápulas firmes no banco", "Desça em dois segundos e empurre sem quicar"],
      "it-IT": ["Spingi dal centro del petto con i polsi sopra i gomiti", "Tieni le scapole ben ferme sulla panca", "Scendi in due secondi, spingi senza rimbalzare"],
      "en-US": ["Press from mid-chest with wrists stacked over elbows", "Keep shoulder blades pinned to the bench", "Lower for two seconds, press without bouncing"],
    },
    instructionsProvenance: { pt: "validated-translation", it: "workout-free-videos-i18n" },
  },
  {
    id: "remada_curvada_barra",
    wfvSlug: "bent-over-row",
    mediaSource: "workout-free-videos",
    mediaLicense: "CC0 1.0",
    level: "intermediate",
    jointEffort: "lowBack",
    canonicalNamePt: "Remada curvada com barra",
    namesByLanguage: {
      "pt-BR": "Remada curvada com barra",
      "it-IT": "Rematore con bilanciere",
      "en-US": "Barbell Bent-Over Row",
    },
    aliasesByLanguage: {
      "pt-BR": ["remada curvada com barra"],
      "it-IT": ["rematore con bilanciere"],
      "en-US": ["barbell bent-over row"],
    },
    muscleGroup: "costas",
    videoUrl: `${V}/costas/remada_curvada_barra.mp4`,
    sourceFileName: "remada_curvada_barra.mp4",
    videoProvider: "local",
    movementPattern: "puxar",
    equipment: "barra",
    tags: ["costas", "puxar"],
    targetMuscle: "upperBack",
    primaryMuscles: ["upperBack"],
    secondaryMuscles: ["lats", "lowerBack"],
    sourceCategory: "compound",
    instructionsByLanguage: {
      "pt-BR": ["Incline o tronco a cerca de 45 graus, costas retas", "Puxe a barra em direção ao umbigo", "Desça sem perder a inclinação do tronco"],
      "it-IT": ["Inclinati a circa 45 gradi con la schiena piatta", "Tira il bilanciere verso l'ombelico", "Scendi senza perdere l'inclinazione"],
      "en-US": ["Hinge to about 45 degrees, flat back", "Row the bar to the belly button", "Lower without losing the hinge"],
    },
    instructionsProvenance: { pt: "validated-translation", it: "workout-free-videos-i18n" },
  },
  {
    id: "remada_curvada_halteres",
    wfvSlug: "bent-over-dumbbell-row",
    mediaSource: "workout-free-videos",
    mediaLicense: "CC0 1.0",
    level: "beginner",
    jointEffort: "lowBack",
    canonicalNamePt: "Remada curvada com halteres",
    namesByLanguage: {
      "pt-BR": "Remada curvada com halteres",
      "it-IT": "Rematore a busto flesso con manubri",
      "en-US": "Bent-Over Dumbbell Row",
    },
    aliasesByLanguage: {
      "pt-BR": ["remada curvada com halteres"],
      "it-IT": ["rematore a busto flesso con manubri"],
      "en-US": ["bent-over dumbbell row"],
    },
    muscleGroup: "costas",
    videoUrl: `${V}/costas/remada_curvada_halteres.mp4`,
    sourceFileName: "remada_curvada_halteres.mp4",
    videoProvider: "local",
    movementPattern: "puxar",
    equipment: "halter",
    tags: ["costas", "puxar"],
    targetMuscle: "middleBack",
    primaryMuscles: ["middleBack"],
    secondaryMuscles: ["lats", "biceps"],
    sourceCategory: "compound",
    instructionsByLanguage: {
      "pt-BR": ["Incline o tronco pelo quadril, costas retas e halteres pendendo sob os ombros", "Puxe os dois halteres em direção ao quadril, apertando o meio das costas", "Desça com controle sem perder a posição do tronco"],
      "it-IT": ["Piegati dalle anche con schiena piatta e manubri sotto le spalle", "Tira entrambi i manubri verso i fianchi contraendo il centro schiena", "Scendi con controllo senza perdere la posizione del busto"],
      "en-US": ["Hinge forward at the hips with a flat back and dumbbells hanging below shoulders", "Row both dumbbells toward the hips while squeezing the mid-back", "Lower under control without losing your hip hinge"],
    },
    instructionsProvenance: { pt: "validated-translation", it: "workout-free-videos-i18n" },
  },
  {
    id: "remada_apoiada_halteres",
    wfvSlug: "chest-supported-dumbbell-row",
    mediaSource: "workout-free-videos",
    mediaLicense: "CC0 1.0",
    level: "beginner",
    canonicalNamePt: "Remada com halteres com apoio no banco",
    namesByLanguage: {
      "pt-BR": "Remada com halteres com apoio no banco",
      "it-IT": "Rematore con manubri su panca inclinata",
      "en-US": "Chest-Supported Dumbbell Row",
    },
    aliasesByLanguage: {
      "pt-BR": ["remada com halteres com apoio no banco"],
      "it-IT": ["rematore con manubri su panca inclinata"],
      "en-US": ["chest-supported dumbbell row"],
    },
    muscleGroup: "costas",
    videoUrl: `${V}/costas/remada_apoiada_halteres.mp4`,
    sourceFileName: "remada_apoiada_halteres.mp4",
    videoProvider: "local",
    movementPattern: "puxar",
    equipment: "halter",
    tags: ["costas", "puxar"],
    targetMuscle: "upperBack",
    primaryMuscles: ["upperBack"],
    secondaryMuscles: ["lats", "biceps"],
    sourceCategory: "compound",
    instructionsByLanguage: {
      "pt-BR": ["Deite de peito num banco inclinado, braços pendendo retos", "Puxe os halteres em direção ao quadril, levando os cotovelos para trás", "Aperte as escápulas e desça devagar"],
      "it-IT": ["Appoggia il petto su una panca inclinata con le braccia distese", "Tira i manubri verso i fianchi portando indietro i gomiti", "Stringi le scapole in alto, poi abbassa lentamente"],
      "en-US": ["Lie chest-down on an incline bench with arms hanging straight", "Row the dumbbells toward the hips, driving elbows back", "Squeeze the shoulder blades together, then lower slowly"],
    },
    instructionsProvenance: { pt: "validated-translation", it: "workout-free-videos-i18n" },
  },
  {
    id: "pullover_polia",
    wfvSlug: "straight-arm-lat-pull-down",
    mediaSource: "workout-free-videos",
    mediaLicense: "CC0 1.0",
    level: "intermediate",
    canonicalNamePt: "Pullover na polia",
    namesByLanguage: {
      "pt-BR": "Pullover na polia",
      "it-IT": "Pulldown a braccia tese",
      "en-US": "Straight-Arm Pulldown",
    },
    aliasesByLanguage: {
      "pt-BR": ["pullover na polia"],
      "it-IT": ["pulldown a braccia tese"],
      "en-US": ["straight-arm pulldown"],
    },
    muscleGroup: "costas",
    videoUrl: `${V}/costas/pullover_polia.mp4`,
    sourceFileName: "pullover_polia.mp4",
    videoProvider: "local",
    movementPattern: "puxar",
    equipment: "polia",
    tags: ["costas", "puxar"],
    targetMuscle: "lats",
    primaryMuscles: ["lats"],
    secondaryMuscles: [],
    sourceCategory: "isolation",
    instructionsByLanguage: {
      "pt-BR": ["Braços quase retos, leve inclinação do tronco", "Desça a barra em arco até as coxas", "Sinta os dorsais, não os tríceps"],
      "it-IT": ["Braccia quasi tese, leggera inclinazione in avanti", "Porta la barra in basso fino alle cosce con un arco", "Senti i dorsali, non i tricipiti"],
      "en-US": ["Arms nearly straight, slight hinge", "Sweep the bar down to the thighs", "Feel the lats, not the triceps"],
    },
    instructionsProvenance: { pt: "validated-translation", it: "workout-free-videos-i18n" },
  },
  {
    id: "terra",
    wfvSlug: "deadlifts",
    mediaSource: "workout-free-videos",
    mediaLicense: "CC0 1.0",
    level: "intermediate",
    jointEffort: "lowBack",
    canonicalNamePt: "Levantamento terra",
    namesByLanguage: {
      "pt-BR": "Levantamento terra",
      "it-IT": "Stacco da terra con bilanciere",
      "en-US": "Barbell Deadlift",
    },
    aliasesByLanguage: {
      "pt-BR": ["levantamento terra"],
      "it-IT": ["stacco da terra con bilanciere"],
      "en-US": ["barbell deadlift"],
    },
    muscleGroup: "pernas",
    videoUrl: `${V}/pernas-gluteos-panturrilha/terra.mp4`,
    sourceFileName: "terra.mp4",
    videoProvider: "local",
    movementPattern: "extensao-quadril",
    equipment: "barra",
    tags: ["extensao-quadril", "pernas"],
    targetMuscle: "hamstrings",
    primaryMuscles: ["hamstrings"],
    secondaryMuscles: ["glutes", "lowerBack"],
    sourceCategory: "compound",
    instructionsByLanguage: {
      "pt-BR": ["Pés na largura do quadril, barra sobre o meio do pé e coluna firme", "Empurre o chão para longe mantendo a barra junto às canelas", "Estenda quadril e joelhos juntos e desça com controle"],
      "it-IT": ["Piedi larghezza fianchi, bilanciere sopra il mesopiede e schiena compatta", "Spingi via il pavimento tenendo la barra vicina alle tibie", "Distendi insieme anche e ginocchia, poi scendi con controllo"],
      "en-US": ["Set feet hip-width with the bar over mid-foot and spine braced", "Push the floor away while keeping the bar close to the shins", "Lock out hips and knees together, then hinge back down under control"],
    },
    instructionsProvenance: { pt: "validated-translation", it: "workout-free-videos-i18n" },
  },
  {
    id: "stiff_barra",
    wfvSlug: "stiff-leg-deadlift",
    mediaSource: "workout-free-videos",
    mediaLicense: "CC0 1.0",
    level: "intermediate",
    jointEffort: "lowBack",
    canonicalNamePt: "Stiff com barra",
    namesByLanguage: {
      "pt-BR": "Stiff com barra",
      "it-IT": "Stacco a gambe tese",
      "en-US": "Stiff-Leg Deadlift",
    },
    aliasesByLanguage: {
      "pt-BR": ["stiff com barra"],
      "it-IT": ["stacco a gambe tese"],
      "en-US": ["stiff-leg deadlift"],
    },
    muscleGroup: "pernas",
    videoUrl: `${V}/pernas-gluteos-panturrilha/stiff_barra.mp4`,
    sourceFileName: "stiff_barra.mp4",
    videoProvider: "local",
    movementPattern: "extensao-quadril",
    equipment: "barra",
    tags: ["extensao-quadril", "pernas"],
    targetMuscle: "hamstrings",
    primaryMuscles: ["hamstrings"],
    secondaryMuscles: ["glutes", "lowerBack"],
    sourceCategory: "compound",
    instructionsByLanguage: {
      "pt-BR": ["Joelhos levemente flexionados, barra junto às pernas", "Incline o tronco até sentir forte alongamento dos posteriores", "Volte empurrando o quadril para a frente"],
      "it-IT": ["Ginocchia morbide, bilanciere vicino alle gambe", "Inclinati finché senti un forte allungamento dei femorali", "Risali spingendo il bacino in avanti"],
      "en-US": ["Soft knees, bar close to the legs", "Hinge until you feel a strong hamstring stretch", "Return by driving the hips forward"],
    },
    instructionsProvenance: { pt: "validated-translation", it: "workout-free-videos-i18n" },
  },
  {
    id: "bom_dia",
    wfvSlug: "good-mornings",
    mediaSource: "workout-free-videos",
    mediaLicense: "CC0 1.0",
    level: "advanced",
    jointEffort: "lowBack",
    canonicalNamePt: "Bom dia com barra",
    namesByLanguage: {
      "pt-BR": "Bom dia com barra",
      "it-IT": "Good morning",
      "en-US": "Good Morning",
    },
    aliasesByLanguage: {
      "pt-BR": ["bom dia com barra"],
      "it-IT": ["good morning"],
      "en-US": ["good morning"],
    },
    muscleGroup: "pernas",
    videoUrl: `${V}/pernas-gluteos-panturrilha/bom_dia.mp4`,
    sourceFileName: "bom_dia.mp4",
    videoProvider: "local",
    movementPattern: "extensao-quadril",
    equipment: "barra",
    tags: ["extensao-quadril", "pernas"],
    targetMuscle: "glutes",
    primaryMuscles: ["glutes"],
    secondaryMuscles: ["hamstrings", "lowerBack"],
    sourceCategory: "compound",
    instructionsByLanguage: {
      "pt-BR": ["Barra na parte alta das costas, joelhos levemente flexionados", "Empurre o quadril para trás até o tronco ficar quase paralelo ao chão", "Suba contraindo os glúteos"],
      "it-IT": ["Bilanciere sulla parte alta della schiena, ginocchia morbide", "Porta il bacino indietro finché il busto è quasi parallelo", "Risali contraendo i glutei"],
      "en-US": ["Bar on the upper back, soft knees", "Push the hips back until the torso nears parallel", "Stand up by squeezing the glutes"],
    },
    instructionsProvenance: { pt: "validated-translation", it: "workout-free-videos-i18n" },
  },
  {
    id: "agachamento_barra",
    wfvSlug: "barbell-back-squat",
    mediaSource: "workout-free-videos",
    mediaLicense: "CC0 1.0",
    level: "intermediate",
    jointEffort: "knee, lowBack",
    canonicalNamePt: "Agachamento com barra",
    namesByLanguage: {
      "pt-BR": "Agachamento com barra",
      "it-IT": "Squat con bilanciere",
      "en-US": "Barbell Back Squat",
    },
    aliasesByLanguage: {
      "pt-BR": ["agachamento com barra"],
      "it-IT": ["squat con bilanciere"],
      "en-US": ["barbell back squat"],
    },
    muscleGroup: "pernas",
    videoUrl: `${V}/pernas-gluteos-panturrilha/agachamento_barra.mp4`,
    sourceFileName: "agachamento_barra.mp4",
    videoProvider: "local",
    movementPattern: "agachamento",
    equipment: "barra",
    tags: ["agachamento", "pernas"],
    targetMuscle: "quads",
    primaryMuscles: ["quads"],
    secondaryMuscles: ["glutes", "adductors"],
    sourceCategory: "compound",
    instructionsByLanguage: {
      "pt-BR": ["Firme o tronco antes de descer", "Joelhos acompanham a direção da ponta dos pés", "Suba empurrando com o pé inteiro"],
      "it-IT": ["Mantieni il busto in tensione prima di scendere", "Le ginocchia seguono la direzione delle punte dei piedi", "Spingi con tutto il piede"],
      "en-US": ["Brace before you descend", "Knees track over the toes", "Drive up through the whole foot"],
    },
    instructionsProvenance: { pt: "validated-translation", it: "workout-free-videos-i18n" },
  },
  {
    id: "hack_maquina",
    wfvSlug: "machine-hack-squat",
    mediaSource: "workout-free-videos",
    mediaLicense: "CC0 1.0",
    level: "intermediate",
    jointEffort: "knee",
    canonicalNamePt: "Agachamento hack",
    namesByLanguage: {
      "pt-BR": "Agachamento hack",
      "it-IT": "Hack squat",
      "en-US": "Hack Squat",
    },
    aliasesByLanguage: {
      "pt-BR": ["agachamento hack"],
      "it-IT": ["hack squat"],
      "en-US": ["hack squat"],
    },
    muscleGroup: "pernas",
    videoUrl: `${V}/pernas-gluteos-panturrilha/hack_maquina.mp4`,
    sourceFileName: "hack_maquina.mp4",
    videoProvider: "local",
    movementPattern: "agachamento",
    equipment: "maquina",
    tags: ["agachamento", "pernas"],
    targetMuscle: "quads",
    primaryMuscles: ["quads"],
    secondaryMuscles: ["glutes"],
    sourceCategory: "compound",
    instructionsByLanguage: {
      "pt-BR": ["Costas retas contra o encosto", "Desça fundo com controle", "Empurre com o meio do pé"],
      "it-IT": ["Schiena piatta contro lo schienale", "Scendi in profondità con controllo", "Spingi con il centro del piede"],
      "en-US": ["Back flat against the pad", "Sink deep with control", "Push through the mid-foot"],
    },
    instructionsProvenance: { pt: "validated-translation", it: "workout-free-videos-i18n" },
  },
  {
    id: "desenvolvimento_barra",
    wfvSlug: "military-press",
    mediaSource: "workout-free-videos",
    mediaLicense: "CC0 1.0",
    level: "intermediate",
    jointEffort: "shoulder, lowBack",
    canonicalNamePt: "Desenvolvimento com barra",
    namesByLanguage: {
      "pt-BR": "Desenvolvimento com barra",
      "it-IT": "Lento avanti con bilanciere",
      "en-US": "Overhead Press",
    },
    aliasesByLanguage: {
      "pt-BR": ["desenvolvimento com barra"],
      "it-IT": ["lento avanti con bilanciere"],
      "en-US": ["overhead press"],
    },
    muscleGroup: "ombro",
    videoUrl: `${V}/ombro/desenvolvimento_barra.mp4`,
    sourceFileName: "desenvolvimento_barra.mp4",
    videoProvider: "local",
    movementPattern: "empurrar",
    equipment: "barra",
    tags: ["empurrar", "ombro"],
    targetMuscle: "shoulders",
    primaryMuscles: ["shoulders"],
    secondaryMuscles: ["triceps", "traps"],
    sourceCategory: "compound",
    instructionsByLanguage: {
      "pt-BR": ["Contraia abdômen e glúteos antes de cada repetição", "Empurre em linha reta, passando à frente do rosto", "Termine com os braços ao lado das orelhas"],
      "it-IT": ["Contrai addome e glutei prima di ogni ripetizione", "Spingi in linea retta davanti al viso", "Concludi con le braccia accanto alle orecchie"],
      "en-US": ["Brace abs and squeeze glutes before each rep", "Press in a straight line past the face", "Finish with biceps beside the ears"],
    },
    instructionsProvenance: { pt: "validated-translation", it: "workout-free-videos-i18n" },
  },
  {
    id: "elevacao_lateral_halter",
    wfvSlug: "dumbbell-lateral-raise",
    mediaSource: "workout-free-videos",
    mediaLicense: "CC0 1.0",
    level: "beginner",
    canonicalNamePt: "Elevação lateral com halteres",
    namesByLanguage: {
      "pt-BR": "Elevação lateral com halteres",
      "it-IT": "Alzate laterali con manubri",
      "en-US": "Dumbbell Lateral Raise",
    },
    aliasesByLanguage: {
      "pt-BR": ["elevação lateral com halteres"],
      "it-IT": ["alzate laterali con manubri"],
      "en-US": ["dumbbell lateral raise"],
    },
    muscleGroup: "ombro",
    videoUrl: `${V}/ombro/elevacao_lateral_halter.mp4`,
    sourceFileName: "elevacao_lateral_halter.mp4",
    videoProvider: "local",
    movementPattern: "elevacao",
    equipment: "halter",
    tags: ["elevacao", "ombro"],
    targetMuscle: "shoulders",
    primaryMuscles: ["shoulders"],
    secondaryMuscles: ["traps"],
    sourceCategory: "isolation",
    instructionsByLanguage: {
      "pt-BR": ["Cotovelos levemente flexionados", "Suba até a altura dos ombros, guiando pelos cotovelos", "Desça devagar, sem balançar"],
      "it-IT": ["Gomiti leggermente flessi", "Sali fino all'altezza delle spalle, guidando con i gomiti", "Scendi lentamente, senza dondolare"],
      "en-US": ["Soft bend in the elbows", "Raise to shoulder height, lead with the elbows", "Lower slowly, no swinging"],
    },
    instructionsProvenance: { pt: "validated-translation", it: "workout-free-videos-i18n" },
  },
  {
    id: "elevacao_frontal_halter",
    wfvSlug: "dumbbell-front-raise",
    mediaSource: "workout-free-videos",
    mediaLicense: "CC0 1.0",
    level: "beginner",
    jointEffort: "shoulder",
    canonicalNamePt: "Elevação frontal com halteres",
    namesByLanguage: {
      "pt-BR": "Elevação frontal com halteres",
      "it-IT": "Alzate frontali con manubri",
      "en-US": "Dumbbell Front Raise",
    },
    aliasesByLanguage: {
      "pt-BR": ["elevação frontal com halteres"],
      "it-IT": ["alzate frontali con manubri"],
      "en-US": ["dumbbell front raise"],
    },
    muscleGroup: "ombro",
    videoUrl: `${V}/ombro/elevacao_frontal_halter.mp4`,
    sourceFileName: "elevacao_frontal_halter.mp4",
    videoProvider: "local",
    movementPattern: "elevacao",
    equipment: "halter",
    tags: ["elevacao", "ombro"],
    targetMuscle: "shoulders",
    primaryMuscles: ["shoulders"],
    secondaryMuscles: [],
    sourceCategory: "isolation",
    instructionsByLanguage: {
      "pt-BR": ["Em pé, firme, halteres à frente das coxas", "Suba os braços até a altura dos ombros, cotovelos levemente flexionados", "Desça devagar sem balançar o tronco"],
      "it-IT": ["Stai dritto con i manubri davanti alle cosce", "Solleva le braccia fino all'altezza delle spalle con gomiti morbidi", "Abbassa lentamente senza oscillare con il busto"],
      "en-US": ["Stand tall with dumbbells resting in front of the thighs", "Raise the arms to shoulder height with a soft bend in the elbows", "Lower slowly without swinging the torso"],
    },
    instructionsProvenance: { pt: "validated-translation", it: "workout-free-videos-i18n" },
  },
  {
    id: "rosca_direta_barra",
    wfvSlug: "standing-barbell-curl",
    mediaSource: "workout-free-videos",
    mediaLicense: "CC0 1.0",
    level: "beginner",
    jointEffort: "wrist",
    canonicalNamePt: "Rosca direta com barra",
    namesByLanguage: {
      "pt-BR": "Rosca direta com barra",
      "it-IT": "Curl con bilanciere in piedi",
      "en-US": "Standing Barbell Curl",
    },
    aliasesByLanguage: {
      "pt-BR": ["rosca direta com barra"],
      "it-IT": ["curl con bilanciere in piedi"],
      "en-US": ["standing barbell curl"],
    },
    muscleGroup: "bracos",
    videoUrl: `${V}/bracos/rosca_direta_barra.mp4`,
    sourceFileName: "rosca_direta_barra.mp4",
    videoProvider: "local",
    movementPattern: "flexao",
    equipment: "barra",
    tags: ["bracos", "flexao"],
    targetMuscle: "biceps",
    primaryMuscles: ["biceps"],
    secondaryMuscles: ["forearm"],
    sourceCategory: "isolation",
    instructionsByLanguage: {
      "pt-BR": ["Cotovelos fixos junto ao corpo", "Flexione sem inclinar o tronco para trás", "Desça até a extensão completa"],
      "it-IT": ["I gomiti restano fermi lungo i fianchi", "Fletti senza inclinarti all'indietro", "Scendi fino alla completa estensione"],
      "en-US": ["Elbows stay pinned to the sides", "Curl without leaning back", "Lower all the way to full extension"],
    },
    instructionsProvenance: { pt: "validated-translation", it: "workout-free-videos-i18n" },
  },
  {
    id: "rosca_martelo_halter",
    wfvSlug: "standing-hammer-curl",
    mediaSource: "workout-free-videos",
    mediaLicense: "CC0 1.0",
    level: "beginner",
    canonicalNamePt: "Rosca martelo com halteres",
    namesByLanguage: {
      "pt-BR": "Rosca martelo com halteres",
      "it-IT": "Hammer Curl in piedi",
      "en-US": "Standing Hammer Curl",
    },
    aliasesByLanguage: {
      "pt-BR": ["rosca martelo com halteres"],
      "it-IT": ["hammer curl in piedi"],
      "en-US": ["standing hammer curl"],
    },
    muscleGroup: "bracos",
    videoUrl: `${V}/bracos/rosca_martelo_halter.mp4`,
    sourceFileName: "rosca_martelo_halter.mp4",
    videoProvider: "local",
    movementPattern: "flexao",
    equipment: "halter",
    tags: ["bracos", "flexao"],
    targetMuscle: "biceps",
    primaryMuscles: ["biceps"],
    secondaryMuscles: ["forearm"],
    sourceCategory: "isolation",
    instructionsByLanguage: {
      "pt-BR": ["Segure os halteres em pegada neutra, palmas uma de frente para a outra", "Mantenha os cotovelos junto ao corpo ao flexionar", "Desça com controle até a extensão completa dos braços"],
      "it-IT": ["Impugna i manubri con presa neutra, palmi uno verso l'altro", "Tieni i gomiti aderenti ai fianchi mentre fletti le braccia", "Abbassa con controllo fino a completa estensione"],
      "en-US": ["Hold dumbbells with a neutral grip, palms facing each other", "Keep elbows tucked at your sides as you curl up", "Lower under control to full arm extension"],
    },
    instructionsProvenance: { pt: "validated-translation", it: "workout-free-videos-i18n" },
  },
  {
    id: "rosca_polia_barra",
    wfvSlug: "cable-curl",
    mediaSource: "workout-free-videos",
    mediaLicense: "CC0 1.0",
    level: "beginner",
    canonicalNamePt: "Rosca na polia",
    namesByLanguage: {
      "pt-BR": "Rosca na polia",
      "it-IT": "Curl ai cavi bassi",
      "en-US": "Standing Cable Curl",
    },
    aliasesByLanguage: {
      "pt-BR": ["rosca na polia"],
      "it-IT": ["curl ai cavi bassi"],
      "en-US": ["standing cable curl"],
    },
    muscleGroup: "bracos",
    videoUrl: `${V}/bracos/rosca_polia_barra.mp4`,
    sourceFileName: "rosca_polia_barra.mp4",
    videoProvider: "local",
    movementPattern: "flexao",
    equipment: "polia",
    tags: ["bracos", "flexao"],
    targetMuscle: "biceps",
    primaryMuscles: ["biceps"],
    secondaryMuscles: ["forearm"],
    sourceCategory: "isolation",
    instructionsByLanguage: {
      "pt-BR": ["De frente para a polia baixa, pés na largura dos ombros", "Cotovelos junto ao corpo, flexione com fluidez em direção aos ombros", "Contraia o bíceps no topo e desça devagar, com tensão constante"],
      "it-IT": ["Mettiti di fronte al cavo basso con i piedi larghezza spalle", "Tieni i gomiti aderenti ai fianchi e solleva in modo fluido verso le spalle", "Contrai i bicipiti in alto, poi abbassa lentamente con tensione costante"],
      "en-US": ["Stand facing the low pulley with feet shoulder-width apart", "Keep elbows tucked at your sides and curl smoothly toward the shoulders", "Squeeze the biceps at the top, then lower slowly under constant tension"],
    },
    instructionsProvenance: { pt: "validated-translation", it: "workout-free-videos-i18n" },
  },
  {
    id: "triceps_frances_halter",
    wfvSlug: "two-arm-dumbbell-extension",
    mediaSource: "workout-free-videos",
    mediaLicense: "CC0 1.0",
    level: "beginner",
    jointEffort: "shoulder",
    canonicalNamePt: "Tríceps francês com halter",
    namesByLanguage: {
      "pt-BR": "Tríceps francês com halter",
      "it-IT": "Estensione tricipiti sopra la testa con manubrio",
      "en-US": "Seated Overhead Dumbbell Extension",
    },
    aliasesByLanguage: {
      "pt-BR": ["tríceps francês com halter"],
      "it-IT": ["estensione tricipiti sopra la testa con manubrio"],
      "en-US": ["seated overhead dumbbell extension"],
    },
    muscleGroup: "bracos",
    videoUrl: `${V}/bracos/triceps_frances_halter.mp4`,
    sourceFileName: "triceps_frances_halter.mp4",
    videoProvider: "local",
    movementPattern: "extensao",
    equipment: "halter",
    tags: ["bracos", "extensao"],
    targetMuscle: "triceps",
    primaryMuscles: ["triceps"],
    secondaryMuscles: [],
    sourceCategory: "isolation",
    instructionsByLanguage: {
      "pt-BR": ["Segure o disco superior de um halter acima da cabeça com as duas mãos", "Mantenha os braços verticais e os cotovelos apontando para a frente", "Desça atrás da cabeça em alongamento completo e estenda com firmeza"],
      "it-IT": ["Afferra con entrambe le mani il disco superiore di un manubrio sopra la testa", "Mantieni le braccia verticali e i gomiti rivolti in avanti", "Scendi dietro la testa in pieno allungamento, poi distendi"],
      "en-US": ["Cup the top plate of one dumbbell overhead with both hands", "Keep upper arms vertical and elbows pointing forward", "Lower behind the head for a full stretch, then extend cleanly"],
    },
    instructionsProvenance: { pt: "validated-translation", it: "workout-free-videos-i18n" },
  },
  {
    id: "mergulho_banco",
    wfvSlug: "tricep-bench-dip",
    mediaSource: "workout-free-videos",
    mediaLicense: "CC0 1.0",
    level: "beginner",
    jointEffort: "shoulder, wrist",
    canonicalNamePt: "Mergulho no banco",
    namesByLanguage: {
      "pt-BR": "Mergulho no banco",
      "it-IT": "Dip su panca",
      "en-US": "Bench Dip",
    },
    aliasesByLanguage: {
      "pt-BR": ["mergulho no banco"],
      "it-IT": ["dip su panca"],
      "en-US": ["bench dip"],
    },
    muscleGroup: "bracos",
    videoUrl: `${V}/bracos/mergulho_banco.mp4`,
    sourceFileName: "mergulho_banco.mp4",
    videoProvider: "local",
    movementPattern: "empurrar",
    equipment: "banco",
    tags: ["bracos", "empurrar"],
    targetMuscle: "triceps",
    primaryMuscles: ["triceps"],
    secondaryMuscles: ["shoulders"],
    sourceCategory: "compound",
    instructionsByLanguage: {
      "pt-BR": ["Mãos na largura dos ombros na borda do banco, calcanhares elevados e costas próximas ao banco", "Desça devagar até os cotovelos alinharem com os ombros, sem encolher os ombros", "Suba contraindo os tríceps, sem travar os cotovelos com força"],
      "it-IT": ["Mani larghezza spalle sul bordo, talloni sollevati e schiena vicina alla panca", "Scendi lentamente fino ad allineare gomiti e spalle senza alzarle", "Risali contraendo i tricipiti senza bloccare del tutto i gomiti"],
      "en-US": ["Place hands shoulder-width on the bench edge with heels elevated and back close", "Lower slowly until elbows reach shoulder height without shrugging", "Press back up squeezing the triceps without locking out the elbows hard"],
    },
    instructionsProvenance: { pt: "validated-translation", it: "workout-free-videos-i18n" },
  },
  {
    id: "paralelas_livres",
    wfvSlug: "chest-dip",
    mediaSource: "workout-free-videos",
    mediaLicense: "CC0 1.0",
    level: "intermediate",
    jointEffort: "shoulder",
    canonicalNamePt: "Paralelas para peito",
    namesByLanguage: {
      "pt-BR": "Paralelas para peito",
      "it-IT": "Dip per il petto",
      "en-US": "Chest Dip",
    },
    aliasesByLanguage: {
      "pt-BR": ["paralelas para peito"],
      "it-IT": ["dip per il petto"],
      "en-US": ["chest dip"],
    },
    muscleGroup: "peito",
    videoUrl: `${V}/peito/paralelas_livres.mp4`,
    sourceFileName: "paralelas_livres.mp4",
    videoProvider: "local",
    movementPattern: "empurrar",
    equipment: "paralelas",
    tags: ["empurrar", "peito"],
    targetMuscle: "chest",
    primaryMuscles: ["chest"],
    secondaryMuscles: ["triceps", "shoulders"],
    sourceCategory: "compound",
    instructionsByLanguage: {
      "pt-BR": ["Incline o tronco levemente para a frente", "Desça até os ombros ficarem logo abaixo dos cotovelos", "Suba sem travar os cotovelos com força"],
      "it-IT": ["Inclina leggermente il busto in avanti", "Scendi finché le spalle sono appena sotto i gomiti", "Risali senza bloccare i gomiti con forza"],
      "en-US": ["Lean the torso slightly forward", "Lower until shoulders are just below elbows", "Press up without locking out hard"],
    },
    instructionsProvenance: { pt: "validated-translation", it: "workout-free-videos-i18n" },
  },
  {
    id: "face_pull",
    wfvSlug: "cable-face-pull",
    mediaSource: "workout-free-videos",
    mediaLicense: "CC0 1.0",
    level: "beginner",
    canonicalNamePt: "Face pull na polia",
    namesByLanguage: {
      "pt-BR": "Face pull na polia",
      "it-IT": "Face Pull ai cavi",
      "en-US": "Cable Face Pull",
    },
    aliasesByLanguage: {
      "pt-BR": ["face pull na polia"],
      "it-IT": ["face pull ai cavi"],
      "en-US": ["cable face pull"],
    },
    muscleGroup: "ombro",
    videoUrl: `${V}/ombro/face_pull.mp4`,
    sourceFileName: "face_pull.mp4",
    videoProvider: "local",
    movementPattern: "puxar",
    equipment: "polia",
    tags: ["ombro", "puxar"],
    targetMuscle: "shoulders",
    primaryMuscles: ["shoulders"],
    secondaryMuscles: ["upperBack", "traps"],
    sourceCategory: "isolation",
    instructionsByLanguage: {
      "pt-BR": ["Pés em posição alternada, braços estendidos e pegada pronada na corda", "Puxe a corda em direção ao rosto, cotovelos altos", "Pause apertando as escápulas e volte devagar, com controle"],
      "it-IT": ["Assumi una posizione sfalsata con braccia distese e presa prona sulla corda", "Tira la corda verso il viso mantenendo i gomiti alti", "Fermati stringendo le scapole, poi ritorna lentamente con controllo"],
      "en-US": ["Take a split stance with arms extended and an overhand grip on the rope", "Pull the rope toward your face while keeping elbows high", "Pause with shoulder blades squeezed, then return slowly under control"],
    },
    instructionsProvenance: { pt: "validated-translation", it: "workout-free-videos-i18n" },
  },
  {
    id: "crucifixo_inverso_halter",
    wfvSlug: "bent-over-dumbbell-reverse-fly",
    mediaSource: "workout-free-videos",
    mediaLicense: "CC0 1.0",
    level: "beginner",
    jointEffort: "lowBack",
    canonicalNamePt: "Crucifixo inverso com halteres",
    namesByLanguage: {
      "pt-BR": "Crucifixo inverso com halteres",
      "it-IT": "Alzate a 90 gradi con manubri",
      "en-US": "Bent-Over Dumbbell Reverse Fly",
    },
    aliasesByLanguage: {
      "pt-BR": ["crucifixo inverso com halteres"],
      "it-IT": ["alzate a 90 gradi con manubri"],
      "en-US": ["bent-over dumbbell reverse fly"],
    },
    muscleGroup: "ombro",
    videoUrl: `${V}/ombro/crucifixo_inverso_halter.mp4`,
    sourceFileName: "crucifixo_inverso_halter.mp4",
    videoProvider: "local",
    movementPattern: "puxar",
    equipment: "halter",
    tags: ["ombro", "puxar"],
    targetMuscle: "rearDelts",
    primaryMuscles: ["rearDelts"],
    secondaryMuscles: ["upperBack"],
    sourceCategory: "isolation",
    instructionsByLanguage: {
      "pt-BR": ["Incline o tronco pelo quadril, costas retas e joelhos levemente flexionados", "Suba os halteres para os lados, guiando pelos cotovelos", "Desça devagar sem balançar o tronco"],
      "it-IT": ["Piegati dalle anche con schiena piatta e ginocchia morbide", "Solleva i manubri lateralmente guidando il movimento con i gomiti", "Abbassa lentamente senza slanciare il busto"],
      "en-US": ["Hinge forward at the hips with a flat back and soft knees", "Raise the dumbbells out to the sides leading with the elbows", "Lower slowly without swinging the torso"],
    },
    instructionsProvenance: { pt: "validated-translation", it: "workout-free-videos-i18n" },
  },
  {
    id: "ponte_glutea",
    wfvSlug: "bodyweight-glute-bridge",
    mediaSource: "workout-free-videos",
    mediaLicense: "CC0 1.0",
    level: "beginner",
    canonicalNamePt: "Ponte glútea",
    namesByLanguage: {
      "pt-BR": "Ponte glútea",
      "it-IT": "Ponte glutei",
      "en-US": "Glute Bridge",
    },
    aliasesByLanguage: {
      "pt-BR": ["ponte glútea"],
      "it-IT": ["ponte glutei"],
      "en-US": ["glute bridge"],
    },
    muscleGroup: "pernas",
    videoUrl: `${V}/pernas-gluteos-panturrilha/ponte_glutea.mp4`,
    sourceFileName: "ponte_glutea.mp4",
    videoProvider: "local",
    movementPattern: "extensao-quadril",
    equipment: "bodyweight",
    tags: ["extensao-quadril", "pernas"],
    targetMuscle: "glutes",
    primaryMuscles: ["glutes"],
    secondaryMuscles: ["hamstrings", "abs"],
    sourceCategory: "isolation",
    instructionsByLanguage: {
      "pt-BR": ["Deite de costas, joelhos flexionados e calcanhares próximos aos glúteos", "Empurre pelos calcanhares até alinhar joelhos, quadril e ombros", "Contraia forte os glúteos no topo, sem arquear a lombar"],
      "it-IT": ["Sdraiati supino con ginocchia piegate e talloni vicini ai glutei", "Spingi sui talloni fino ad allineare ginocchia, anche e spalle", "Contrai forte i glutei in alto senza inarcare la zona lombare"],
      "en-US": ["Lie on your back with knees bent and heels close to the glutes", "Drive through the heels to lift hips into a straight line from knees to shoulders", "Squeeze the glutes hard at the top without overarching the lower back"],
    },
    instructionsProvenance: { pt: "validated-translation", it: "workout-free-videos-i18n" },
  },
  {
    id: "superman_solo",
    wfvSlug: "superman",
    mediaSource: "workout-free-videos",
    mediaLicense: "CC0 1.0",
    level: "beginner",
    canonicalNamePt: "Superman no solo",
    namesByLanguage: {
      "pt-BR": "Superman no solo",
      "it-IT": "Superman",
      "en-US": "Superman",
    },
    aliasesByLanguage: {
      "pt-BR": ["superman no solo"],
      "it-IT": ["superman"],
      "en-US": ["superman"],
    },
    muscleGroup: "costas",
    videoUrl: `${V}/costas/superman_solo.mp4`,
    sourceFileName: "superman_solo.mp4",
    videoProvider: "local",
    movementPattern: "extensao",
    equipment: "bodyweight",
    tags: ["costas", "extensao"],
    targetMuscle: "lowerBack",
    primaryMuscles: ["lowerBack"],
    secondaryMuscles: ["glutes"],
    sourceCategory: "isolation",
    instructionsByLanguage: {
      "pt-BR": ["Deite de bruços, braços estendidos", "Suba braços e pernas juntos", "Segure dois segundos no topo"],
      "it-IT": ["Sdraiati prono con le braccia distese", "Solleva braccia e gambe insieme", "Mantieni due secondi in alto"],
      "en-US": ["Lie face down, arms extended", "Lift arms and legs together", "Hold two seconds at the top"],
    },
    instructionsProvenance: { pt: "validated-translation", it: "workout-free-videos-i18n" },
  },
  {
    id: "hiperextensao_maquina",
    wfvSlug: "hyperextension",
    mediaSource: "workout-free-videos",
    mediaLicense: "CC0 1.0",
    level: "beginner",
    jointEffort: "lowBack",
    canonicalNamePt: "Hiperextensão na máquina",
    namesByLanguage: {
      "pt-BR": "Hiperextensão na máquina",
      "it-IT": "Estensioni per la schiena",
      "en-US": "Back Extension",
    },
    aliasesByLanguage: {
      "pt-BR": ["hiperextensão na máquina"],
      "it-IT": ["estensioni per la schiena"],
      "en-US": ["back extension"],
    },
    muscleGroup: "pernas",
    videoUrl: `${V}/pernas-gluteos-panturrilha/hiperextensao_maquina.mp4`,
    sourceFileName: "hiperextensao_maquina.mp4",
    videoProvider: "local",
    movementPattern: "extensao-quadril",
    equipment: "maquina",
    tags: ["extensao-quadril", "pernas"],
    targetMuscle: "glutes",
    primaryMuscles: ["glutes"],
    secondaryMuscles: ["hamstrings", "lowerBack"],
    sourceCategory: "compound",
    instructionsByLanguage: {
      "pt-BR": ["Apoio logo abaixo da dobra do quadril", "Desça inclinando o tronco, costas retas", "Suba até o corpo formar uma linha"],
      "it-IT": ["Cuscino appena sotto la piega dell'anca", "Scendi con la schiena piatta", "Risali finché il corpo forma una linea"],
      "en-US": ["Pad just below the hip crease", "Hinge down with a flat back", "Rise until the body forms a line"],
    },
    instructionsProvenance: { pt: "validated-translation", it: "workout-free-videos-i18n" },
  },
  {
    id: "abducao_cabo",
    wfvSlug: "cable-hip-abduction",
    mediaSource: "workout-free-videos",
    mediaLicense: "CC0 1.0",
    level: "beginner",
    canonicalNamePt: "Abdução de quadril na polia",
    namesByLanguage: {
      "pt-BR": "Abdução de quadril na polia",
      "it-IT": "Abduzione d'anca ai cavi",
      "en-US": "Cable Hip Abduction",
    },
    aliasesByLanguage: {
      "pt-BR": ["abdução de quadril na polia"],
      "it-IT": ["abduzione d'anca ai cavi"],
      "en-US": ["cable hip abduction"],
    },
    muscleGroup: "pernas",
    videoUrl: `${V}/pernas-gluteos-panturrilha/abducao_cabo.mp4`,
    sourceFileName: "abducao_cabo.mp4",
    videoProvider: "local",
    movementPattern: "abducao",
    equipment: "polia",
    tags: ["abducao", "pernas"],
    targetMuscle: "abductors",
    primaryMuscles: ["abductors"],
    secondaryMuscles: ["glutes"],
    sourceCategory: "isolation",
    instructionsByLanguage: {
      "pt-BR": ["Tornozeleira na perna de fora", "Leve a perna para fora sem inclinar o tronco", "Volte em dois segundos"],
      "it-IT": ["Cavigliera sulla caviglia esterna", "Porta la gamba in fuori senza inclinarti", "Torna in due secondi"],
      "en-US": ["Cuff on the outside ankle", "Sweep the leg out without leaning", "Return over two seconds"],
    },
    instructionsProvenance: { pt: "validated-translation", it: "workout-free-videos-i18n" },
  },
  {
    id: "aducao_cabo",
    wfvSlug: "cable-hip-adduction",
    mediaSource: "workout-free-videos",
    mediaLicense: "CC0 1.0",
    level: "beginner",
    canonicalNamePt: "Adução de quadril na polia",
    namesByLanguage: {
      "pt-BR": "Adução de quadril na polia",
      "it-IT": "Adduzione d'anca ai cavi",
      "en-US": "Cable Hip Adduction",
    },
    aliasesByLanguage: {
      "pt-BR": ["adução de quadril na polia"],
      "it-IT": ["adduzione d'anca ai cavi"],
      "en-US": ["cable hip adduction"],
    },
    muscleGroup: "pernas",
    videoUrl: `${V}/pernas-gluteos-panturrilha/aducao_cabo.mp4`,
    sourceFileName: "aducao_cabo.mp4",
    videoProvider: "local",
    movementPattern: "adducao",
    equipment: "polia",
    tags: ["adducao", "pernas"],
    targetMuscle: "adductors",
    primaryMuscles: ["adductors"],
    secondaryMuscles: ["glutes"],
    sourceCategory: "isolation",
    instructionsByLanguage: {
      "pt-BR": ["Prenda a tornozeleira na polia baixa e fique de lado, segurando a estrutura", "Cruze a perna de trabalho à frente da perna de apoio, com fluidez", "Controle a volta para fora sem inclinar o tronco"],
      "it-IT": ["Aggancia la cavigliera al cavo basso e tieniti di lato al telaio", "Porta la gamba di lavoro davanti alla gamba d'appoggio con fluidità", "Controlla il ritorno verso l'esterno senza inclinare il busto"],
      "en-US": ["Attach an ankle strap to the low pulley and stand sideways holding the frame", "Sweep the working leg smoothly across the front of the standing leg", "Control the return back out to the side without leaning the torso"],
    },
    instructionsProvenance: { pt: "validated-translation", it: "workout-free-videos-i18n" },
  },
  {
    id: "posterior_nordico",
    wfvSlug: "nordic-hamstring-curl",
    mediaSource: "workout-free-videos",
    mediaLicense: "CC0 1.0",
    level: "advanced",
    jointEffort: "knee",
    canonicalNamePt: "Flexão nórdica",
    namesByLanguage: {
      "pt-BR": "Flexão nórdica",
      "it-IT": "Nordic hamstring curl",
      "en-US": "Nordic Hamstring Curl",
    },
    aliasesByLanguage: {
      "pt-BR": ["flexão nórdica"],
      "it-IT": ["nordic hamstring curl"],
      "en-US": ["nordic hamstring curl"],
    },
    muscleGroup: "pernas",
    videoUrl: `${V}/pernas-gluteos-panturrilha/posterior_nordico.mp4`,
    sourceFileName: "posterior_nordico.mp4",
    videoProvider: "local",
    movementPattern: "flexao",
    equipment: "bodyweight",
    tags: ["flexao", "pernas"],
    targetMuscle: "hamstrings",
    primaryMuscles: ["hamstrings"],
    secondaryMuscles: [],
    sourceCategory: "isolation",
    instructionsByLanguage: {
      "pt-BR": ["Ajoelhe com os tornozelos presos", "Desça o corpo para a frente o mais devagar possível", "Amorteça com as mãos e empurre para voltar"],
      "it-IT": ["Inginocchiati con le caviglie bloccate", "Scendi in avanti con il corpo il più lentamente possibile", "Frena con le mani e spingi per risalire"],
      "en-US": ["Kneel with ankles anchored", "Lower the body forward as slowly as possible", "Catch with the hands, push back up"],
    },
    instructionsProvenance: { pt: "validated-translation", it: "workout-free-videos-i18n" },
  },
  {
    id: "panturrilha_corporal",
    wfvSlug: "bodyweight-standing-calf-raise",
    mediaSource: "workout-free-videos",
    mediaLicense: "CC0 1.0",
    level: "beginner",
    canonicalNamePt: "Panturrilha em pé peso corporal",
    namesByLanguage: {
      "pt-BR": "Panturrilha em pé peso corporal",
      "it-IT": "Calf Raise in piedi a corpo libero",
      "en-US": "Bodyweight Standing Calf Raise",
    },
    aliasesByLanguage: {
      "pt-BR": ["panturrilha em pé peso corporal"],
      "it-IT": ["calf raise in piedi a corpo libero"],
      "en-US": ["bodyweight standing calf raise"],
    },
    muscleGroup: "pernas",
    videoUrl: `${V}/pernas-gluteos-panturrilha/panturrilha_corporal.mp4`,
    sourceFileName: "panturrilha_corporal.mp4",
    videoProvider: "local",
    movementPattern: "extensao-plantar",
    equipment: "bodyweight",
    tags: ["extensao-plantar", "pernas"],
    targetMuscle: "calves",
    primaryMuscles: ["calves"],
    secondaryMuscles: [],
    sourceCategory: "isolation",
    instructionsByLanguage: {
      "pt-BR": ["Em pé, firme, antepés no chão ou na borda de um degrau", "Suba nas pontas dos pés com fluidez e pause na contração máxima", "Desça devagar até o alongamento completo"],
      "it-IT": ["Stai dritto con gli avampiedi a terra o sul bordo di un gradino", "Sollevati sulle punte e fai una breve pausa in contrazione", "Scendi lentamente fino al massimo allungamento"],
      "en-US": ["Stand tall with balls of the feet on the floor or a step edge", "Rise smoothly onto the toes and pause at peak contraction", "Lower slowly until the heels reach a full stretch"],
    },
    instructionsProvenance: { pt: "validated-translation", it: "workout-free-videos-i18n" },
  },
  {
    id: "agachamento_salto",
    wfvSlug: "bodyweight-jump-squat",
    mediaSource: "workout-free-videos",
    mediaLicense: "CC0 1.0",
    level: "beginner",
    jointEffort: "knee",
    canonicalNamePt: "Agachamento com salto",
    namesByLanguage: {
      "pt-BR": "Agachamento com salto",
      "it-IT": "Jump Squat",
      "en-US": "Bodyweight Squat Jump",
    },
    aliasesByLanguage: {
      "pt-BR": ["agachamento com salto"],
      "it-IT": ["jump squat"],
      "en-US": ["bodyweight squat jump"],
    },
    muscleGroup: "aquecimento",
    videoUrl: `${V}/aquecimento-aerobico/agachamento_salto.mp4`,
    sourceFileName: "agachamento_salto.mp4",
    videoProvider: "local",
    movementPattern: "agachamento",
    equipment: "bodyweight",
    tags: ["agachamento", "aquecimento"],
    targetMuscle: "cardio",
    primaryMuscles: ["cardio"],
    secondaryMuscles: ["quads", "glutes", "calves"],
    sourceCategory: "compound",
    instructionsByLanguage: {
      "pt-BR": ["Braços cruzados no peito, desça em agachamento até as coxas ficarem paralelas", "Exploda para cima a partir dos antepés", "Aterrisse macio nas pontas dos pés e emende o próximo agachamento"],
      "it-IT": ["Incrocia le braccia sul petto e scendi in squat fino alla parallela", "Esplodi dritto verso l'alto spingendo sugli avampiedi", "Atterra morbido sulle punte passando subito allo squat successivo"],
      "en-US": ["Cross arms over your chest and squat down until thighs reach parallel", "Explode straight upward off the balls of your feet", "Land softly on the toes and flow straight into the next squat"],
    },
    instructionsProvenance: { pt: "validated-translation", it: "workout-free-videos-i18n" },
  },
  {
    id: "remo_ergometro",
    wfvSlug: "concept-2-rowing-machine",
    mediaSource: "workout-free-videos",
    mediaLicense: "CC0 1.0",
    level: "beginner",
    canonicalNamePt: "Remo ergômetro",
    namesByLanguage: {
      "pt-BR": "Remo ergômetro",
      "it-IT": "Vogatore (Rowing Machine)",
      "en-US": "Rowing Machine",
    },
    aliasesByLanguage: {
      "pt-BR": ["remo ergômetro"],
      "it-IT": ["vogatore (rowing machine)"],
      "en-US": ["rowing machine"],
    },
    muscleGroup: "aquecimento",
    videoUrl: `${V}/aquecimento-aerobico/remo_ergometro.mp4`,
    sourceFileName: "remo_ergometro.mp4",
    videoProvider: "local",
    movementPattern: "cardio",
    equipment: "maquina",
    tags: ["aquecimento", "cardio"],
    targetMuscle: "cardio",
    primaryMuscles: ["cardio"],
    secondaryMuscles: ["upperBack", "quads", "glutes"],
    sourceCategory: "compound",
    instructionsByLanguage: {
      "pt-BR": ["Empurre forte com as pernas primeiro, braços retos e costas firmes", "Incline levemente para trás e puxe a alça até as costelas inferiores", "Volte na ordem inversa: estenda os braços, incline o tronco, depois flexione os joelhos"],
      "it-IT": ["Spingi prima forte con le gambe tenendo braccia distese e schiena dritta", "Inclinati leggermente indietro e tira la maniglia verso le costole basse", "Torna in ordine inverso: distendi braccia, inclina busto, poi piega ginocchia"],
      "en-US": ["Drive hard with the legs first while keeping arms straight and back tall", "Lean back slightly and pull the handle smoothly to the lower ribs", "Recover in reverse order: arms out, hinge forward, then bend the knees"],
    },
    instructionsProvenance: { pt: "validated-translation", it: "workout-free-videos-i18n" },
  },
  {
    id: "farmers_walk",
    wfvSlug: "farmers-walk",
    mediaSource: "workout-free-videos",
    mediaLicense: "CC0 1.0",
    level: "beginner",
    canonicalNamePt: "Caminhada do fazendeiro",
    namesByLanguage: {
      "pt-BR": "Caminhada do fazendeiro",
      "it-IT": "Farmer's Walk con manubri",
      "en-US": "Dumbbell Farmer's Carry",
    },
    aliasesByLanguage: {
      "pt-BR": ["caminhada do fazendeiro"],
      "it-IT": ["farmer's walk con manubri"],
      "en-US": ["dumbbell farmer's carry"],
    },
    muscleGroup: "bracos",
    videoUrl: `${V}/bracos/farmers_walk.mp4`,
    sourceFileName: "farmers_walk.mp4",
    videoProvider: "local",
    movementPattern: "estabilizacao",
    equipment: "halter",
    tags: ["bracos", "estabilizacao"],
    targetMuscle: "forearm",
    primaryMuscles: ["forearm"],
    secondaryMuscles: ["traps", "abs"],
    sourceCategory: "compound",
    instructionsByLanguage: {
      "pt-BR": ["Segure halteres pesados junto ao corpo, ombros para baixo", "Caminhe ereto, passos rápidos e controlados, abdômen firme", "Evite que os halteres balancem ou batam nas pernas"],
      "it-IT": ["Afferra saldamente i manubri lungo i fianchi con spalle basse", "Cammina dritto a passi rapidi e controllati, core contratto", "Evita che i manubri oscillino o urtino le gambe"],
      "en-US": ["Grip heavy dumbbells tightly at your sides with shoulders packed down", "Walk tall with quick, controlled steps and a braced core", "Keep the dumbbells from swinging or bumping your legs"],
    },
    instructionsProvenance: { pt: "validated-translation", it: "workout-free-videos-i18n" },
  },
  {
    id: "dead_bug",
    wfvSlug: "dead-bug",
    mediaSource: "workout-free-videos",
    mediaLicense: "CC0 1.0",
    level: "intermediate",
    canonicalNamePt: "Dead bug",
    namesByLanguage: {
      "pt-BR": "Dead bug",
      "it-IT": "Dead Bug",
      "en-US": "Dead Bug",
    },
    aliasesByLanguage: {
      "pt-BR": ["dead bug"],
      "it-IT": ["dead bug"],
      "en-US": ["dead bug"],
    },
    muscleGroup: "abdomen",
    videoUrl: `${V}/abdomen-core/dead_bug.mp4`,
    sourceFileName: "dead_bug.mp4",
    videoProvider: "local",
    movementPattern: "estabilizacao",
    equipment: "bodyweight",
    tags: ["abdomen", "estabilizacao"],
    targetMuscle: "abs",
    primaryMuscles: ["abs"],
    secondaryMuscles: ["hipFlexors"],
    sourceCategory: "isolation",
    instructionsByLanguage: {
      "pt-BR": ["Deite de costas com a lombar pressionada contra o chão", "Estenda braço e perna opostos devagar, expirando", "Volte ao centro com controle e alterne os lados"],
      "it-IT": ["Sdraiati supino schiacciando bene la zona lombare a terra", "Estendi lentamente braccio e gamba opposti mentre espiri", "Torna al centro con controllo e alterna i lati"],
      "en-US": ["Lie on your back with lower back pressed flat into the floor", "Extend opposite arm and leg slowly while exhaling", "Return to center with control and alternate sides"],
    },
    instructionsProvenance: { pt: "validated-translation", it: "workout-free-videos-i18n" },
  },
  {
    id: "encolhimento_halter",
    wfvSlug: "dumbbell-shrug",
    mediaSource: "workout-free-videos",
    mediaLicense: "CC0 1.0",
    level: "beginner",
    canonicalNamePt: "Encolhimento com halteres",
    namesByLanguage: {
      "pt-BR": "Encolhimento com halteres",
      "it-IT": "Scrollate con manubri",
      "en-US": "Dumbbell Shrug",
    },
    aliasesByLanguage: {
      "pt-BR": ["encolhimento com halteres"],
      "it-IT": ["scrollate con manubri"],
      "en-US": ["dumbbell shrug"],
    },
    muscleGroup: "costas",
    videoUrl: `${V}/costas/encolhimento_halter.mp4`,
    sourceFileName: "encolhimento_halter.mp4",
    videoProvider: "local",
    movementPattern: "elevacao",
    equipment: "halter",
    tags: ["costas", "elevacao"],
    targetMuscle: "traps",
    primaryMuscles: ["traps"],
    secondaryMuscles: [],
    sourceCategory: "isolation",
    instructionsByLanguage: {
      "pt-BR": ["Halteres junto ao corpo, pegada neutra", "Encolha os ombros direto para cima", "Desça até o alongamento completo"],
      "it-IT": ["Manubri ai lati, presa neutra", "Scrolla le spalle in verticale", "Scendi fino a sentire il massimo allungamento"],
      "en-US": ["Dumbbells at the sides, neutral grip", "Shrug straight up", "Lower to a full stretch"],
    },
    instructionsProvenance: { pt: "validated-translation", it: "workout-free-videos-i18n" },
  },
  {
    id: "pullover_halter",
    wgerExerciseId: 161,
    mediaSource: "wger",
    mediaLicense: "CC BY-SA 4.0",
    canonicalNamePt: "Pullover com halter",
    namesByLanguage: {
      "pt-BR": "Pullover com halter",
      "it-IT": "Pullover con manubrio",
      "en-US": "Cross-Bench Dumbbell Pullover",
    },
    aliasesByLanguage: {
      "pt-BR": ["pullover com halter"],
      "it-IT": ["pullover con manubrio"],
      "en-US": ["cross-bench dumbbell pullover"],
    },
    muscleGroup: "costas",
    videoUrl: `${V}/costas/pullover_halter.mp4`,
    sourceFileName: "pullover_halter.mp4",
    videoProvider: "local",
    movementPattern: "puxar",
    equipment: "halter",
    tags: ["costas", "puxar"],
    targetMuscle: "lats",
    primaryMuscles: ["lats"],
    secondaryMuscles: ["pectorals"],
    sourceCategory: "strength",
    instructionsByLanguage: {
      "pt-BR": ["Segure um halter com as palmas planas sob o disco superior e os polegares ao redor da barra", "Deite de costas atravessado num banco reto, só a parte alta das costas e os ombros apoiados, pés na largura dos ombros", "Com o halter acima do peito, braços estendidos e levemente flexionados (cerca de 15 graus), desça-o para trás e para baixo em arco, o mais baixo que for confortável", "Suba devagar pelo mesmo arco até a posição inicial"],
      "it-IT": ["Afferra un manubrio con i palmi piatti sotto il disco superiore e i pollici intorno al bilanciere", "Sdraiati di schiena trasversalmente su una panca piana, appoggiando solo la parte alta della schiena e le spalle, piedi larghezza spalle", "Con il manubrio sopra il petto, braccia distese e leggermente flesse (circa 15 gradi), abbassalo indietro e in basso descrivendo un arco, il più in basso possibile senza disagio", "Risali lentamente lungo lo stesso arco fino alla posizione iniziale"],
      "en-US": ["Grasp a moderately weighted dumbbell with palms flat against the underside of the top plates and thumbs around the bar", "Lie on your back across a flat bench so only your upper back and shoulders touch the bench, feet shoulder-width apart", "With the dumbbell at arm's length above your chest and arms bent about 15 degrees, lower it backward and downward in a semicircular arc as low as comfortably possible", "Raise it slowly back along the same arc to the starting point"],
    },
    instructionsProvenance: { pt: "validated-translation", it: "validated-translation" },
  },

];

// ─── Helpers ───────────────────────────────────────────────────────────────────

// Gate15A B1/B2: an isometric hold is intentionally still. Its one-frame
// MP4 is valid as a static POSTURE reference; time progression must not be
// required for this demonstration type. Exercise technique is a separate review.
export type ExerciseMediaVerifier = (videoUrl: string) => boolean;

/**
 * Verificação FÍSICA real do arquivo MP4 de demonstração em `public/exercise/visuals/`.
 * Nunca fabrica mídia falsa nem assume que o caminho em catálogo existe sem checagem física.
 * Em ambiente Node.js verifica existência real e tamanho > 0 bytes via `process.getBuiltinModule`.
 * Em navegador sem `mediaVerifier` explícito falha fechado (`false`).
 */
export function hasValidPhysicalExerciseMedia(
  videoUrl: string | undefined | null,
  options?: { mediaVerifier?: ExerciseMediaVerifier },
): boolean {
  if (!videoUrl || typeof videoUrl !== "string") return false;
  if (!videoUrl.startsWith("/exercise/visuals/") || !videoUrl.endsWith(".mp4")) return false;
  if (videoUrl.includes("..") || videoUrl.includes("\\")) return false;

  if (options?.mediaVerifier) {
    return Boolean(options.mediaVerifier(videoUrl));
  }

  // Server-side real filesystem check using Node 22+ built-in module loader (zero client bundler impact)
  if (typeof process !== "undefined" && typeof process.getBuiltinModule === "function") {
    try {
      const nodeFs = process.getBuiltinModule("node:fs") as
        | { existsSync(p: string): boolean; statSync(p: string): { isFile(): boolean; size: number } }
        | undefined;
      const nodePath = process.getBuiltinModule("node:path") as
        | { join(...parts: string[]): string; normalize(p: string): string }
        | undefined;
      if (!nodeFs || !nodePath) return false;
      const publicRoot = nodePath.join(process.cwd(), "public");
      const cleaned = nodePath.normalize(videoUrl).replace(/^(\.\.(\/|\\|$))+/, "");
      const fullPath = nodePath.join(publicRoot, cleaned);
      if (!fullPath.startsWith(publicRoot)) return false;
      if (!nodeFs.existsSync(fullPath)) return false;
      const stat = nodeFs.statSync(fullPath);
      return stat.isFile() && stat.size > 0;
    } catch {
      return false;
    }
  }

  return false;
}

/**
 * Regra de produto (P2): NENHUM exercício pode ser considerado prescritível oficialmente
 * sem vídeo MP4 físico válido disponível no ambiente.
 */
export function isOfficialExercisePrescribable(
  exercise: CatalogExercise,
  options?: { mediaVerifier?: ExerciseMediaVerifier },
): boolean {
  return (
    exercise.videoProvider === "local" &&
    hasValidPhysicalExerciseMedia(exercise.videoUrl, options)
  );
}

export function validateExercisesMediaPrescribability(
  exercises: Array<{ kbId?: string; name: string }>,
  options?: { mediaVerifier?: ExerciseMediaVerifier },
): {
  valid: boolean;
  prescribableCount: number;
  missingMediaExercises: Array<{ kbId?: string; name: string; videoUrl?: string }>;
} {
  const missingMediaExercises: Array<{ kbId?: string; name: string; videoUrl?: string }> = [];
  let prescribableCount = 0;

  for (const ex of exercises) {
    const catalogEntry = ex.kbId ? getCatalogById(ex.kbId) : undefined;
    if (!catalogEntry) {
      missingMediaExercises.push({ kbId: ex.kbId, name: ex.name });
      continue;
    }
    if (!isOfficialExercisePrescribable(catalogEntry, options)) {
      missingMediaExercises.push({
        kbId: catalogEntry.id,
        name: ex.name,
        videoUrl: catalogEntry.videoUrl,
      });
      continue;
    }
    prescribableCount += 1;
  }

  return {
    valid: missingMediaExercises.length === 0,
    prescribableCount,
    missingMediaExercises,
  };
}


export interface SessionExerciseMediaRef {
  catalogId?: string | null;
  kbId?: string | null;
  name?: string | null;
}

function normalizeMediaToken(value: string): string {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim().replace(/\s+/g, " ");
}

/**
 * Readback de mídia para exercícios de sessões persistidas (inclusive IDs
 * legados): resolve a entrada oficial por catalogId, kbId (variantes
 * hífen/underscore e prefixo legado), nome canônico e aliases. Nunca
 * fabrica caminho: sem entrada oficial correspondente retorna null.
 */
export function resolveCatalogMediaForSessionExercise(
  ref: SessionExerciseMediaRef,
  options?: { mediaVerifier?: ExerciseMediaVerifier },
): { entry: CatalogExercise; videoUrl: string; hasPhysicalMedia: boolean } | null {
  const catalog = getAggregatedExerciseCatalog();
  const finish = (entry: CatalogExercise) => ({
    entry,
    videoUrl: entry.videoUrl,
    hasPhysicalMedia: isOfficialExercisePrescribable(entry, options),
  });
  const variants = (id?: string | null): string[] => {
    const t = id?.trim() ?? "";
    if (!t) return [];
    return [...new Set([t, t.replace(/-/g, "_"), t.replace(/_/g, "-")])];
  };

  for (const cand of [...variants(ref.catalogId), ...variants(ref.kbId)]) {
    const entry = getCatalogById(cand);
    if (entry) return finish(entry);
  }

  for (const cand of variants(ref.kbId)) {
    const parts = cand.split(/[-_]+/).filter(Boolean);
    for (let n = parts.length - 1; n >= 1; n -= 1) {
      const entry = getCatalogById(parts.slice(0, n).join("_"));
      if (entry) return finish(entry);
    }
  }

  const nameN = ref.name ? normalizeMediaToken(ref.name) : "";
  if (nameN) {
    const canonicalValues = (e: CatalogExercise) => [
      e.canonicalNamePt,
      ...Object.values(e.namesByLanguage),
    ];
    const aliasValues = (e: CatalogExercise) => Object.values(e.aliasesByLanguage).flat();
    const exactTier = [canonicalValues, aliasValues];
    const exact = catalog.find((e) =>
      exactTier.some((valuesOf) => valuesOf(e).some((v) => normalizeMediaToken(v) === nameN)),
    );
    if (exact) return finish(exact);

    const longestUniquePrefix = (valuesOf: (e: CatalogExercise) => string[]) => {
      let best: CatalogExercise | undefined;
      let bestLen = 0;
      let tied = false;
      for (const e of catalog) {
        for (const v of valuesOf(e)) {
          const vn = normalizeMediaToken(v);
          if (vn.length >= 4 && nameN.startsWith(`${vn} `)) {
            if (vn.length > bestLen) { best = e; bestLen = vn.length; tied = false; }
            else if (vn.length === bestLen && best !== e) { tied = true; }
          }
        }
      }
      return tied ? undefined : best;
    };
    const byCanonical = longestUniquePrefix(canonicalValues);
    if (byCanonical) return finish(byCanonical);
    const byAlias = longestUniquePrefix(aliasValues);
    if (byAlias) return finish(byAlias);
  }

  return null;
}

const catalogById = new Map<string, CatalogExercise>(
  ValidatedExerciseCatalog.map((e) => [e.id, e])
);

// Exercícios customizados aprovados no fluxo VIVO do Estúdio (submissão
// validada + revisão Admin identificada e datada), registrados pelo servidor.
// Aprovação histórica em JSON solto continua em quarentena: NÃO é autoridade
// de revisão técnica e nunca entra por aqui.
const customCatalogById = new Map<string, CatalogExercise>();

export function registerCustomCatalogExercises(entries: readonly CatalogExercise[]): void {
  for (const entry of entries) {
    if (!catalogById.has(entry.id)) customCatalogById.set(entry.id, entry);
  }
}

export function getAggregatedExerciseCatalog(): CatalogExercise[] {
  return [...ValidatedExerciseCatalog, ...customCatalogById.values()];
}

export function getCatalogById(id: string): CatalogExercise | undefined {
  return catalogById.get(id) ?? customCatalogById.get(id);
}

export function getCatalogByGroup(group: CatalogMuscleGroup): CatalogExercise[] {
  return getAggregatedExerciseCatalog().filter((e) => e.muscleGroup === group);
}

export function getExerciseName(id: string, language: CatalogLanguage): string {
  const entry = getCatalogById(id);
  if (!entry) return id;
  return entry.namesByLanguage[language] ?? entry.canonicalNamePt;
}

export function findByAlias(alias: string, language: CatalogLanguage): CatalogExercise | undefined {
  const normalized = alias.toLowerCase().trim();
  return getAggregatedExerciseCatalog().find((e) =>
    (e.aliasesByLanguage[language] ?? []).some((a) => a.toLowerCase() === normalized)
  );
}

export function getExercisesForFocus(
  focusKey: string,
  location: "gym" | "home" | "park" = "gym"
): { warmup: string[]; main: string[] } {
  switch (focusKey) {
    case "chest_triceps":
      return {
        warmup: location === "gym" ? ["bike_academia", "escada_academia", "prancha_isometrica"] : ["polichinelo", "perdigueiro", "prancha_isometrica"],
        main: location === "gym"
          ? ["supino_reto", "supino_inclinado_halter", "crucifixo_maquina", "supino_reto_maquina", "triceps_barra_v_cabo", "triceps_frances_cabo", "paralelas_gravitron", "flexao"]
          : ["flexao", "triceps_barra_v_cabo", "paralelas_gravitron"],
      };
    case "back_biceps":
      return {
        warmup: location === "gym" ? ["bike_academia", "escada_academia", "prancha_isometrica"] : ["polichinelo", "perdigueiro", "prancha_isometrica"],
        main: location === "gym"
          ? ["puxada_frente", "remada_baixa_polia", "remada_cavalinho", "remada_neutra_maquina", "biceps_maquina", "rosca_alternada_halter_sentado"]
          // park/home: no dumbbell/machine → bodyweight pulling substitutes
          : ["flexao", "perdigueiro", "prancha_isometrica", "burpee"],
      };
    case "legs_core":
      return {
        warmup: location === "gym" ? ["bike_academia", "prancha_isometrica"] : ["polichinelo", "perdigueiro"],
        main: location === "gym"
          ? ["legpress_45", "cadeira_extensora", "posterior_maquina", "agachamento_livre", "afundo_halter", "prancha_isometrica"]
          // park/home: no dumbbell → agachamento livre + bodyweight conditioning
          : ["agachamento_livre", "prancha_isometrica", "burpee", "perdigueiro"],
      };
    case "shoulders_abs":
      return {
        warmup: location === "gym" ? ["bike_academia", "prancha_isometrica"] : ["polichinelo", "perdigueiro"],
        main: location === "gym"
          ? ["desenvolvimento_sentado", "elevacao_lateral_halter_sentado", "remada_alta_halter", "abs_supra_halter", "prancha_isometrica", "prancha_lateral"]
          // park/home: no dumbbell/machine → bodyweight core/cardio
          : ["flexao", "perdigueiro", "prancha_isometrica", "abs_obliquio", "prancha_lateral"],
      };
    case "full_body":
    default:
      return {
        warmup: ["polichinelo", "perdigueiro"],
        // park/home: no dumbbell → replace serrote with bodyweight perdigueiro
        main: location === "gym"
          ? ["agachamento_livre", "flexao", "serrote", "prancha_isometrica"]
          : ["agachamento_livre", "flexao", "perdigueiro", "prancha_isometrica"],
      };
  }
}

// ─── Safety / location derivation ─────────────────────────────────────────────

const GYM_ONLY_EQUIPMENT = new Set([
  "bike", "esteira", "escada", "elliptical", "halter", "barra", "barra-w",
  "máquina", "maquina", "polia", "cabo", "leg-press", "smith", "gravitron", "banco",
]);

/**
 * Returns the locations where this exercise can be performed. If the catalog
 * entry already declares `locations`, those win. Otherwise we derive from
 * equipment: bodyweight/no-equipment/caixote/box can run anywhere; named
 * machines/free-weights are gym-only by default.
 */
export function getExerciseLocations(exercise: CatalogExercise): CatalogLocation[] {
  if (exercise.locations && exercise.locations.length > 0) return exercise.locations;
  const eq = (exercise.equipment ?? "").toLowerCase().trim();
  if (!eq || eq === "bodyweight" || eq === "corpo-livre" || eq === "nenhum") {
    return ["gym", "home", "park"];
  }
  if (eq === "caixote" || eq === "caixa" || eq === "box" || eq === "step") {
    return ["gym", "home", "park"];
  }
  if (eq === "corda" || eq === "battle rope") {
    return ["gym", "park"];
  }
  for (const token of GYM_ONLY_EQUIPMENT) {
    if (eq.includes(token)) return ["gym"];
  }
  return ["gym"];
}

// ─── Camada determinística de segurança (patologia / lesão / limitação) ─────────
//
// Regra Soberana 1: a segurança do corpo NÃO pode depender só do prompt do LLM.
// Antes de o treino ser entregue, exercícios de alto estresse para a região
// lesionada são REMOVIDOS (ou substituídos por `applySafeExerciseSubstitutions`)
// de forma determinística.
//
// O catálogo carrega `movementPattern`, `tags`, `equipment` e (em poucos casos)
// `avoidIfTags`. Como a maioria dos exercícios não traz `avoidIfTags` explícito,
// `getExerciseRiskTags` deriva as regiões de risco a partir desses metadados +
// id/nome canônico. É uma rede de segurança baseada em termos (permitida pela
// Regra 3), nunca a única proteção — o LLM curador continua orientado a evitar.

/** Regiões canônicas de risco (alinhadas ao bodyRegion do dirty-data-resolver). */
export type SafetyRegion =
  | "knee"
  | "lower_back"
  | "shoulder"
  | "wrist"
  | "elbow"
  | "ankle"
  | "hip";

function stripCatalogAccents(value: string): string {
  return value.normalize("NFD").replace(/[̀-ͯ]/g, "");
}

/**
 * Converte um token livre (bodyRegion resolvido, riskTag ou avoidIfTag) numa
 * região canônica de risco. Aceita PT/IT/EN e tags do tipo "knee_sensitive".
 */
export function toSafetyRegion(token: string): SafetyRegion | undefined {
  const t = stripCatalogAccents(token.toLowerCase()).trim();
  if (!t) return undefined;
  if (/(joelho|knee|ginocchio|patela|menisco)/.test(t)) return "knee";
  if (/(lombar|coluna|hernia|lower.?back|schiena|disco)/.test(t) || t.startsWith("lower_back") || t.startsWith("lower-back")) return "lower_back";
  if (/(ombro|shoulder|spalla|manguito|rotador)/.test(t)) return "shoulder";
  if (/(punho|wrist|polso)/.test(t)) return "wrist";
  if (/(cotovelo|elbow|gomito)/.test(t)) return "elbow";
  if (/(tornozelo|ankle|caviglia)/.test(t)) return "ankle";
  if (/(quadril|\bhip\b|anca|fianco)/.test(t)) return "hip";
  return undefined;
}

/**
 * Regiões corporais de alto estresse que um exercício impõe, derivadas de forma
 * determinística do catálogo (movementPattern + tags + equipment + id/nome).
 * Exportada para teste e reuso. NUNCA chama IA.
 */
export function getExerciseRiskTags(exercise: CatalogExercise): SafetyRegion[] {
  const regions = new Set<SafetyRegion>();

  // 1. avoidIfTags explícito é autoritativo.
  for (const tag of exercise.avoidIfTags ?? []) {
    const region = toSafetyRegion(tag);
    if (region) regions.add(region);
  }

  const hay = stripCatalogAccents(`${exercise.id} ${exercise.canonicalNamePt}`).toLowerCase();
  const mp = stripCatalogAccents((exercise.movementPattern ?? "").toLowerCase());
  const tags = (exercise.tags ?? []).map((t) => t.toLowerCase());
  const equip = (exercise.equipment ?? "").toLowerCase();
  const group = exercise.muscleGroup;
  const has = (re: RegExp) => re.test(hay);
  const tagHas = (...wanted: string[]) => wanted.some((w) => tags.includes(w));

  // Impacto / pliometria / corrida → joelho + tornozelo.
  if (tagHas("high_impact", "salto") || has(/salto|jump|burpee|polichinelo|corrida|sprint|pliometr/)) {
    regions.add("knee");
    regions.add("ankle");
  }
  // Agachamento → joelho + quadril (+ lombar se carga axial em barra/smith).
  if (mp === "agachamento" || has(/agachament|\bsquat\b/)) {
    regions.add("knee");
    regions.add("hip");
    if (equip === "barra" || equip === "smith") regions.add("lower_back");
  }
  // Avanço / afundo / búlgaro / step-up → joelho + quadril.
  if (mp === "unilateral" || has(/afundo|\blunge\b|bulgaro|avanco|sobe_desce|step.?up/)) {
    regions.add("knee");
    regions.add("hip");
  }
  // Cadeira extensora (leg extension) → joelho.
  if (has(/extensora|leg.?extension/) || (group === "pernas" && mp === "extensao")) {
    regions.add("knee");
  }
  // Leg press / prensa → joelho.
  if (has(/legpress|leg.?press|prensa/)) {
    regions.add("knee");
  }
  // Levantamento terra / stiff / good morning / hiperextensão → lombar + quadril.
  if (has(/terra|deadlift|stiff|good.?morning|levantamento|hiperexten|peso.?morto/)) {
    regions.add("lower_back");
    regions.add("hip");
  }
  // Remada curvada / cavalinho (tronco fletido, livre) → lombar.
  if (has(/cavalinho|remada.?curvada/)) {
    regions.add("lower_back");
  }
  // Desenvolvimento / militar / arnold (acima da cabeça) → ombro.
  if (has(/desenvolvimento|overhead|militar|arnold/)) {
    regions.add("shoulder");
  }
  // Elevações (lateral/frontal) e remada alta / upright row → ombro.
  if (mp === "elevacao" || has(/remada.?alta|upright/)) {
    regions.add("shoulder");
  }
  // Paralelas / mergulho / dips / gravitron → ombro + punho + cotovelo.
  if (has(/paralelas|mergulho|\bdips\b|gravitron/)) {
    regions.add("shoulder");
    regions.add("wrist");
    regions.add("elbow");
  }
  // Flexão de braço (push-up, apoio nas mãos) → punho + cotovelo.
  if (exercise.id === "flexao" || has(/push.?up|flexao de braco/)) {
    regions.add("wrist");
    regions.add("elbow");
  }
  // Tríceps testa (skullcrusher) → cotovelo.
  if (has(/triceps.?testa|skull/)) {
    regions.add("elbow");
  }

  return [...regions];
}

/** Explicit operational declaration: the user cannot safely rely on lower-body
 * movement/standing for exercise execution. This is not a diagnosis. */
export function hasSevereMobilityRestrictionText(value: string): boolean {
  const text = stripCatalogAccents(value.toLowerCase()).replace(/[^a-z0-9\s]+/g, " ").replace(/\s+/g, " ");
  return /\b(cadeirante|wheelchair(?: user)?|sedia a rotelle)\b/.test(text) ||
    /\b(?:nao consigo|nao posso)\s+(?:ficar em pe|andar|caminhar|movimentar (?:as )?pernas)\b/.test(text) ||
    /\b(?:cannot|can t)\s+(?:stand|walk|move (?:my )?legs)\b/.test(text) ||
    /\bnon (?:riesco a|posso)\s+(?:stare in piedi|camminare|muovere le gambe)\b/.test(text);
}

/** Catalog-only operational rule for severe lower-body mobility declarations. */
export function exerciseRequiresLowerBodyMobility(exercise: CatalogExercise): boolean {
  if (exercise.muscleGroup === "pernas") return true;
  const hay = stripCatalogAccents(`${exercise.id} ${exercise.canonicalNamePt} ${exercise.movementPattern || ""} ${(exercise.tags || []).join(" ")}`).toLowerCase();
  return /\b(bike|biciclet|esteira|treadmill|escada|stair|corrida|run|sprint|polichinelo|jumping jack|burpee|agach|squat|afundo|lunge|step.?up|panturr|calf|legpress|leg.?press|extensora|flexora|posterior|glute|adutora|abdutora|abs_infra|elevacao de pernas|leg.?raise|perdigueiro|bird.?dog)\b/.test(hay);
}

/**
 * Filtra IDs de exercício pela região lesionada / riskTags do usuário.
 * Função pura, determinística — sem efeitos colaterais, sem Gemini.
 *
 * Um exercício é REMOVIDO quando:
 *   - declara `avoidIfTags` que casa com um riskTag bruto OU a região do usuário; ou
 *   - `getExerciseRiskTags` indica que ele estressa a região lesionada.
 */
export function filterExercisesBySafety(
  ids: string[],
  options: { userRiskTags?: string[]; userBodyRegion?: string }
): string[] {
  const rawTags = (options.userRiskTags ?? []).map((t) => t.toLowerCase());
  const severeMobility = hasSevereMobilityRestrictionText(options.userBodyRegion || "");
  const userRegions = new Set<SafetyRegion>();
  const regionFromBody = options.userBodyRegion ? toSafetyRegion(options.userBodyRegion) : undefined;
  if (regionFromBody) userRegions.add(regionFromBody);
  for (const tag of rawTags) {
    const region = toSafetyRegion(tag);
    if (region) userRegions.add(region);
  }
  const tagSet = new Set(rawTags);

  // Sem região/riskTag/limitação operacional → comportamento normal.
  if (userRegions.size === 0 && tagSet.size === 0 && !severeMobility) return ids;

  return ids.filter((id) => {
    const ex = getCatalogById(id);
    if (!ex) return true;
    if (severeMobility && exerciseRequiresLowerBodyMobility(ex)) return false;

    // 1. avoidIfTags explícito casando com riskTag bruto ou região do usuário.
    const avoid = (ex.avoidIfTags ?? []).map((t) => t.toLowerCase());
    if (
      avoid.some((t) => {
        if (tagSet.has(t)) return true;
        const r = toSafetyRegion(t);
        return r !== undefined && userRegions.has(r);
      })
    ) {
      return false;
    }

    // 2. risco derivado do catálogo casando com a região lesionada.
    if (getExerciseRiskTags(ex).some((region) => userRegions.has(region))) {
      return false;
    }

    return true;
  });
}

const PRIMARY_TARGET_TAGS = [
  "triceps",
  "biceps",
  "peito",
  "costas",
  "ombro",
  "quadriceps",
  "posteriores",
  "gluteos",
  "panturrilha",
  "abdomen",
  "core",
] as const;

export type ExerciseSubstitutionRejectionReason =
  | "target_mismatch"
  | "movement_mismatch";

export interface ExerciseSubstitutionValidation {
  valid: boolean;
  reason?: ExerciseSubstitutionRejectionReason;
  originalTargets: string[];
  substituteTargets: string[];
}

function normalizeCatalogToken(value?: string): string {
  return (value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

function exercisePrimaryTargets(exercise: CatalogExercise): string[] {
  const tags = new Set((exercise.tags || []).map(normalizeCatalogToken));

  if (exercise.muscleGroup === "bracos") {
    if (tags.has("triceps")) return ["triceps"];
    if (tags.has("biceps")) return ["biceps"];
  }

  const explicit = PRIMARY_TARGET_TAGS.filter((target) => tags.has(target));
  if (explicit.length > 0) return explicit;

  if (exercise.muscleGroup === "abdomen") return ["abdomen", "core"];
  return [exercise.muscleGroup];
}

function movementIsCompatibleForTarget(targets: string[], candidate: CatalogExercise): boolean {
  const movement = normalizeCatalogToken(candidate.movementPattern);

  if (targets.includes("triceps")) {
    return movement === "extensao" || movement === "empurrar";
  }

  if (targets.includes("biceps")) {
    return movement === "flexao";
  }

  return true;
}

/**
 * Professional gate for workout substitutions.
 *
 * `muscleGroup: "bracos"` is too broad: biceps and triceps are not equivalent
 * training targets. This validation is the canonical blocker that prevents a
 * text/model suggestion from swapping one arm target for the other.
 */
export function validateExerciseSubstitute(
  original: CatalogExercise,
  substitute: CatalogExercise
): ExerciseSubstitutionValidation {
  const originalTargets = exercisePrimaryTargets(original);
  const substituteTargets = exercisePrimaryTargets(substitute);
  const sameTarget = originalTargets.some((target) => substituteTargets.includes(target));

  if (!sameTarget) {
    return {
      valid: false,
      reason: "target_mismatch",
      originalTargets,
      substituteTargets,
    };
  }

  if (!movementIsCompatibleForTarget(originalTargets, substitute)) {
    return {
      valid: false,
      reason: "movement_mismatch",
      originalTargets,
      substituteTargets,
    };
  }

  return { valid: true, originalTargets, substituteTargets };
}

/**
 * Suggests substitute exercise IDs for one given exercise. Prefers explicit
 * substitutes declared on the catalog entry; falls back to the same muscle
 * group with compatible locations and professional target validation.
 */
export function suggestExerciseSubstitutes(
  id: string,
  options: {
    location?: CatalogLocation;
    userRiskTags?: string[];
    userBodyRegion?: string;
    mediaVerifier?: ExerciseMediaVerifier;
  } = {}
): string[] {
  const ex = getCatalogById(id);
  if (!ex) return [];

  const candidates = ex.substitutes && ex.substitutes.length > 0
    ? ex.substitutes
        .map((sid) => getCatalogById(sid))
        .filter((c): c is CatalogExercise => Boolean(c))
    : getCatalogByGroup(ex.muscleGroup).filter((c) => c.id !== id);

  const filtered = candidates.filter((c) => {
    // Require verified physical official media — never prescribe an exercise without valid MP4!
    if (!isOfficialExercisePrescribable(c, { mediaVerifier: options.mediaVerifier })) return false;
    if (!validateExerciseSubstitute(ex, c).valid) return false;
    if (options.location && !getExerciseLocations(c).includes(options.location)) return false;
    if (!c.videoUrl) return false;
    return true;
  });

  // Stimulus preservation (P0#2): rank candidates so the SAME movement
  // pattern comes first, then same muscle group. Never just take the first
  // exercise of the muscle group (e.g. supino empurrar -> crucifixo adducao).
  const deterministic = [...filtered].sort((a, b) => {
    const aSameMovement = a.movementPattern === ex.movementPattern ? 0 : 1;
    const bSameMovement = b.movementPattern === ex.movementPattern ? 0 : 1;
    if (aSameMovement !== bSameMovement) return aSameMovement - bSameMovement;
    return a.id.localeCompare(b.id);
  });
  // OpenGym Coach ORIGINAL (vendor/opengym-coach, exercise-substitutes.js):
  // o ranking de substitutos — familias revisadas deles primeiro, depois
  // relacionados por tipo+musculo — lidera a ordem sobre os candidatos JA
  // filtrados pelo GUTO (midia, seguranca e validacao profissional acima
  // sao soberanos). Quem o algoritmo original nao ordena (sem base de
  // familia/relacao) segue na ordem deterministica. Sem dados da fonte no
  // exercicio (targetMuscle/sourceCategory ausentes), o original devolve
  // [] e a ordem deterministica governa sozinha.
  const ogRanked = rankSubstitutesWithOpenGym(ex, filtered);
  const ogIds = new Set(ogRanked.map((c) => c.id));
  const ranked = ogRanked.length > 0
    ? [...ogRanked, ...deterministic.filter((c) => !ogIds.has(c.id))]
    : deterministic;

  return filterExercisesBySafety(
    ranked.map((c) => c.id),
    { userRiskTags: options.userRiskTags, userBodyRegion: options.userBodyRegion }
  );
}

