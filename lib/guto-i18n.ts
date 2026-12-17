import type { AppLanguage, AppTab, FitnessObjective, TrainingStatusLevel } from './guto-types';

export interface ActivationCopy {
  selectLanguage: string;
  continueBtn: string;
  backAria: string;
  restrictedAccess: string;
  emailLabel: string;
  emailPlaceholder: string;
  passwordLabel: string;
  passwordPlaceholder: string;
  inviteLabel: string;
  invitePlaceholder: string;
  enterBtn: string;
  validatingInvite: string;
  studioPortalLink: string;
  inviteBannerPrefix: string;
  inviteBannerPill: string;
  inviteBannerSuffix: string;
  loginErrEmail: string;
  loginErrPassword: string;
  loginErrInvite: string;
  beforeStartTitle: string;
  beforeStartSub: string;
  aiCardTitle: string;
  aiCardBody: string;
  healthCardTitle: string;
  healthCardBody: string;
  respCardTitle: string;
  respCardBody: string;
  acceptHealth: string;
  acceptTermsPre: string;
  termsOfUse: string;
  andWord: string;
  privacyPolicy: string;
  duoNameEyebrow: string;
  yourNamePlaceholder: string;
  duoNameDesc: string;
  nameRuleHint: string;
  nameLogoPreviewLabel: string;
  nameErrEmpty: string;
  nameErrTooShort: string;
  nameErrTooLong: string;
  scanEyebrow: string;
  calibrationTitle: string;
  subStep1: string;
  subStep2: string;
  countryLabel: string;
  cityLabel: string;
  cityPlaceholder: string;
  femaleLabel: string;
  maleLabel: string;
  ageLabel: string;
  weightLabel: string;
  heightLabel: string;
  dietRestrictionsLabel: string;
  eatEverythingBtn: string;
  noDietRestrictionsValue: string;
  dietRestrictionsPlaceholder: string;
  trainingStatusLabel: string;
  statusOptions: ReadonlyArray<{ id: TrainingStatusLevel; label: string }>;
  objectiveLabel: string;
  objectiveOptions: ReadonlyArray<{ key: string; label: string; value: FitnessObjective }>;
  limitationsLabel: string;
  limitationsPlaceholder: string;
  locationLabel: string;
  locationPlaceholder: string;
  nextProfileBtn: string;
  saveToPactoBtn: string;
  pactoTitle: string;
  pactoDesc: string;
  holdToActivate: string;
  holdPrompt: string;
  holdInterrupted: string;
  pactoCalibratedPrefix: string;
  pactoProtSuffix: string;
  pactoSealedEyebrow: string;
  pactoSealedTitle: string;
  pactoRewardEyebrow: string;
  pactoRewardTitle: string;
  pactoRewardBody: string;
  pactoEnterBtn: string;
}

const ACTIVATION_COPY: Record<AppLanguage, ActivationCopy> = {
  'pt-BR': {
    selectLanguage: 'SELECIONE SEU IDIOMA',
    continueBtn: 'CONTINUAR',
    backAria: 'Voltar etapa anterior',
    restrictedAccess: 'ACESSO POR CONVITE',
    emailLabel: 'USUÁRIO OU E-MAIL',
    emailPlaceholder: 'seu@email.com',
    passwordLabel: 'SENHA',
    passwordPlaceholder: 'Sua senha',
    inviteLabel: 'CÓDIGO DE CONVITE (ESTÚDIO OU GUTO-BETA)',
    invitePlaceholder: 'MIL-1234 ou GUTO-BETA',
    enterBtn: 'ENTRAR',
    validatingInvite: 'VALIDANDO CONVITE...',
    studioPortalLink: 'Acesso Estúdio / Coach',
    inviteBannerPrefix: 'ACESSO POR',
    inviteBannerPill: 'CONVITE',
    inviteBannerSuffix: 'DO ESTÚDIO OU INDIVIDUAL (GUTO-BETA).',
    loginErrEmail: 'Informe seu usuário ou e-mail.',
    loginErrPassword: 'Informe sua senha de acesso.',
    loginErrInvite: 'Informe o código de convite (do estúdio ou GUTO-BETA).',
    beforeStartTitle: 'ANTES DE COMEÇAR',
    beforeStartSub: 'Leia e confirme abaixo para continuar.',
    aiCardTitle: 'O GUTO É UMA IA',
    aiCardBody: 'Companheiro digital com IA para treino, dieta e rotina. Não substitui médico ou nutricionista.',
    healthCardTitle: 'DADOS DE SAÚDE E FITNESS',
    healthCardBody: 'Usa peso, altura, objetivo, limitações e histórico real para adaptar sua rotina.',
    respCardTitle: 'RESPONSABILIDADE',
    respCardBody: 'Ao sentir dor, tontura ou mal-estar, interrompa o treino e procure um profissional.',
    acceptHealth: 'Aceito que o GUTO use meus dados de saúde/fitness para gerar treino e rotina.',
    acceptTermsPre: 'Li e aceito os',
    termsOfUse: 'Termos de Uso',
    andWord: 'e a',
    privacyPolicy: 'Política de Privacidade',
    duoNameEyebrow: 'NOME DA DUPLA',
    yourNamePlaceholder: 'SEU NOME OU APELIDO',
    duoNameDesc: 'Defina como o GUTO vai chamar você. Esse nome entra direto na marca oficial da Dupla.',
    nameRuleHint: 'Use um nome curto ou apelido (2 a 12 caracteres) para não quebrar o logo.',
    nameLogoPreviewLabel: 'PRÉVIA DA MARCA NO APP',
    nameErrEmpty: 'Digite como o GUTO vai chamar você.',
    nameErrTooShort: 'Use pelo menos 2 letras.',
    nameErrTooLong: 'Use no máximo 12 caracteres para manter o logo equilibrado.',
    scanEyebrow: 'ESCANEAMENTO GUTO',
    calibrationTitle: 'CALIBRAGEM INICIAL',
    subStep1: '1. Corpo & Local',
    subStep2: '2. Perfil & Metas',
    countryLabel: 'PAÍS',
    cityLabel: 'CIDADE',
    cityPlaceholder: 'São Paulo',
    femaleLabel: 'feminino',
    maleLabel: 'masculino',
    ageLabel: 'IDADE',
    weightLabel: 'PESO KG',
    heightLabel: 'ALT. CM',
    dietRestrictionsLabel: 'RESTRIÇÕES ALIMENTARES',
    eatEverythingBtn: 'COMO DE TUDO',
    noDietRestrictionsValue: 'Sem restrições alimentares',
    dietRestrictionsPlaceholder: 'Ex: Sem lactose, vegetariano...',
    trainingStatusLabel: 'ESTADO ATUAL DE TREINO',
    statusOptions: [
      { id: 'parado', label: 'PARADO' },
      { id: 'voltando', label: 'VOLTANDO' },
      { id: 'treinando', label: 'TREINO' },
      { id: 'avancado', label: 'AVANÇADO' },
    ],
    objectiveLabel: 'OBJETIVO PRINCIPAL',
    objectiveOptions: [
      { key: 'def', label: 'EMAGRECER', value: 'definicao' },
      { key: 'hip', label: 'HIPERTROFIA', value: 'hipertrofia' },
      { key: 'perf', label: 'PERFORMANCE', value: 'performance' },
      { key: 'sau', label: 'SAÚDE', value: 'recomposicao' },
      { key: 'cons', label: 'CONSISTÊNCIA', value: 'recomposicao' },
    ],
    limitationsLabel: 'LIMITAÇÃO FÍSICA OU DOR',
    limitationsPlaceholder: 'Ex: Nenhuma, ou desconforto no ombro...',
    locationLabel: 'LOCAL DE TREINO',
    locationPlaceholder: 'Ex: Academia completa, casa com halteres...',
    nextProfileBtn: 'PRÓXIMO: PERFIL',
    saveToPactoBtn: 'SALVAR E IR AO PACTO',
    pactoTitle: 'Tem certeza?',
    pactoDesc: 'Este é o nascimento real da nossa Dupla. Treino, dieta e rotina calibrados do zero para a sua realidade.',
    holdToActivate: 'SEGURE PARA ATIVAR',
    holdPrompt: 'Pressione e segure o ícone por 2 segundos.',
    holdInterrupted: 'Continue pressionando até fechar o anel luminoso.',
    pactoCalibratedPrefix: 'Sua meta diária foi calibrada em',
    pactoProtSuffix: 'g prot',
    pactoSealedEyebrow: 'PACTO SELADO',
    pactoSealedTitle: 'A Dupla nasceu.',
    pactoRewardEyebrow: 'PRÊMIO DE ATIVAÇÃO',
    pactoRewardTitle: 'Reserva Inicial da Dupla',
    pactoRewardBody: 'Seus primeiros 100 XP já estão ativos. Treino, dieta e rotina prontos para começar juntos.',
    pactoEnterBtn: 'COMEÇAR JORNADA',
  },
  'it-IT': {
    selectLanguage: 'SELEZIONA LA TUA LINGUA',
    continueBtn: 'CONTINUA',
    backAria: 'Torna al passaggio precedente',
    restrictedAccess: 'ACCESSO SU INVITO',
    emailLabel: 'UTENTE O EMAIL',
    emailPlaceholder: 'tuo@email.it',
    passwordLabel: 'PASSWORD',
    passwordPlaceholder: 'La tua password',
    inviteLabel: 'CODICE INVITO (STUDIO O GUTO-BETA)',
    invitePlaceholder: 'MIL-1234 o GUTO-BETA',
    enterBtn: 'ENTRA',
    validatingInvite: 'VERIFICA INVITO...',
    studioPortalLink: 'Portale Studio / Coach',
    inviteBannerPrefix: 'ACCESSO CON',
    inviteBannerPill: 'INVITO',
    inviteBannerSuffix: 'DELLO STUDIO O INDIVIDUALE (GUTO-BETA).',
    loginErrEmail: 'Inserisci il tuo nome utente o email.',
    loginErrPassword: 'Inserisci la password di accesso.',
    loginErrInvite: 'Inserisci il codice invito (dello studio o GUTO-BETA).',
    beforeStartTitle: 'PRIMA DI INIZIARE',
    beforeStartSub: 'Leggi e conferma qui sotto per continuare.',
    aiCardTitle: 'GUTO È UN’IA',
    aiCardBody: 'Compagno digitale con IA per allenamento, alimentazione e routine. Non sostituisce medico o nutrizionista.',
    healthCardTitle: 'DATI SALUTE E FITNESS',
    healthCardBody: 'Usa peso, altezza, obiettivo, limitazioni e storico reale per adattare la tua routine.',
    respCardTitle: 'RESPONSABILITÀ',
    respCardBody: 'In caso di dolore, vertigini o malessere, fermati subito e rivolgiti a un professionista.',
    acceptHealth: 'Accetto che GUTO usi i miei dati fitness per creare allenamento e routine.',
    acceptTermsPre: 'Ho letto e accetto i',
    termsOfUse: 'Termini d’Uso',
    andWord: 'e la',
    privacyPolicy: 'Privacy Policy',
    duoNameEyebrow: 'NOME DELLA COPPIA',
    yourNamePlaceholder: 'IL TUO NOME',
    duoNameDesc: 'Scegli come GUTO ti chiamerà. Questo nome entra direttamente nel logo della Coppia.',
    nameRuleHint: 'Usa un nome breve o soprannome (2–12 caratteri) per mantenere il logo pulito.',
    nameLogoPreviewLabel: 'ANTEPRIMA DEL LOGO',
    nameErrEmpty: 'Scrivi come GUTO deve chiamarti.',
    nameErrTooShort: 'Usa almeno 2 lettere.',
    nameErrTooLong: 'Usa al massimo 12 caratteri per non spezzare il logo.',
    scanEyebrow: 'SCANSIONE GUTO',
    calibrationTitle: 'CALIBRAZIONE INIZIALE',
    subStep1: '1. Corpo & Città',
    subStep2: '2. Profilo & Obiettivi',
    countryLabel: 'PAESE',
    cityLabel: 'CITTÀ',
    cityPlaceholder: 'Milano',
    femaleLabel: 'donna',
    maleLabel: 'uomo',
    ageLabel: 'ETÀ',
    weightLabel: 'PESO KG',
    heightLabel: 'ALT. CM',
    dietRestrictionsLabel: 'RESTRIZIONI ALIMENTARI',
    eatEverythingBtn: 'MANGIO TUTTO',
    noDietRestrictionsValue: 'Nessuna restrizione alimentare',
    dietRestrictionsPlaceholder: 'Es: Senza lattosio, vegetariano...',
    trainingStatusLabel: 'STATO ATTUALE DI ALLENAMENTO',
    statusOptions: [
      { id: 'parado', label: 'FERMO' },
      { id: 'voltando', label: 'RIPRENDO' },
      { id: 'treinando', label: 'ATTIVO' },
      { id: 'avancado', label: 'AVANZATO' },
    ],
    objectiveLabel: 'OBIETTIVO PRINCIPALE',
    objectiveOptions: [
      { key: 'def', label: 'DIMAGRIRE', value: 'definicao' },
      { key: 'hip', label: 'IPERTROFIA', value: 'hipertrofia' },
      { key: 'perf', label: 'PERFORMANCE', value: 'performance' },
      { key: 'sau', label: 'SALUTE', value: 'recomposicao' },
      { key: 'cons', label: 'COSTANZA', value: 'recomposicao' },
    ],
    limitationsLabel: 'LIMITAZIONE FISICA O DOLORE',
    limitationsPlaceholder: 'Es: Nessuna, oppure fastidio alla spalla...',
    locationLabel: 'DOVE TI ALLENI',
    locationPlaceholder: 'Es: Palestra completa, casa con manubri...',
    nextProfileBtn: 'AVANTI: PROFILO',
    saveToPactoBtn: 'SALVA E VAI AL PATTO',
    pactoTitle: 'Ci sei?',
    pactoDesc: 'Questa è la nascita reale della nostra coppia. Allenamento, dieta e routine calibrati da zero per te.',
    holdToActivate: 'TIENI PREMUTO',
    holdPrompt: 'Tieni premuto l’icona per 2 secondi.',
    holdInterrupted: 'Continua a tenere premuto finché il cerchio si chiude.',
    pactoCalibratedPrefix: 'Il tuo target giornaliero è calibrato su',
    pactoProtSuffix: 'g prot',
    pactoSealedEyebrow: 'PATTO SIGILLATO',
    pactoSealedTitle: 'La Coppia è nata.',
    pactoRewardEyebrow: 'PREMIO DI ATTIVAZIONE',
    pactoRewardTitle: 'Riserva Iniziale della Coppia',
    pactoRewardBody: 'I tuoi primi 100 XP sono già attivi. Allenamento, dieta e routine pronti per iniziare.',
    pactoEnterBtn: 'INIZIA IL PERCORSO',
  },
  'en-US': {
    selectLanguage: 'SELECT YOUR LANGUAGE',
    continueBtn: 'CONTINUE',
    backAria: 'Go back',
    restrictedAccess: 'INVITE ACCESS',
    emailLabel: 'USER OR EMAIL',
    emailPlaceholder: 'you@email.com',
    passwordLabel: 'PASSWORD',
    passwordPlaceholder: 'Your password',
    inviteLabel: 'INVITE CODE (STUDIO OR GUTO-BETA)',
    invitePlaceholder: 'MIL-1234 or GUTO-BETA',
    enterBtn: 'ENTER',
    validatingInvite: 'VALIDATING INVITE...',
    studioPortalLink: 'Studio / Coach Portal',
    inviteBannerPrefix: 'INVITE-ONLY',
    inviteBannerPill: 'ACCESS',
    inviteBannerSuffix: 'FROM YOUR STUDIO OR INDIVIDUAL (GUTO-BETA).',
    loginErrEmail: 'Enter your username or email.',
    loginErrPassword: 'Enter your password.',
    loginErrInvite: 'Enter your invite code (studio code or GUTO-BETA).',
    beforeStartTitle: 'BEFORE WE START',
    beforeStartSub: 'Review and confirm below to continue.',
    aiCardTitle: 'GUTO IS AN AI',
    aiCardBody: 'AI companion for training, nutrition, and daily rhythm. Does not replace a doctor or dietitian.',
    healthCardTitle: 'HEALTH & FITNESS DATA',
    healthCardBody: 'Uses your weight, height, goal, limitations, and real history to adapt your routine.',
    respCardTitle: 'RESPONSIBILITY',
    respCardBody: 'If you feel pain, dizziness, or discomfort, stop training and consult a professional.',
    acceptHealth: 'I agree that GUTO may use my fitness data to build my training and routine.',
    acceptTermsPre: 'I have read and accept the',
    termsOfUse: 'Terms of Use',
    andWord: 'and',
    privacyPolicy: 'Privacy Policy',
    duoNameEyebrow: 'DUO NAME',
    yourNamePlaceholder: 'YOUR FIRST NAME',
    duoNameDesc: 'Choose what GUTO calls you. This becomes part of your Duo brand mark across the app.',
    nameRuleHint: 'Use a short first name or nickname (2–12 characters) so the logo stays crisp.',
    nameLogoPreviewLabel: 'LIVE LOGO PREVIEW',
    nameErrEmpty: 'Tell GUTO what to call you.',
    nameErrTooShort: 'Use at least 2 letters.',
    nameErrTooLong: 'Keep it under 12 characters so it fits the logo cleanly.',
    scanEyebrow: 'GUTO SCAN',
    calibrationTitle: 'INITIAL CALIBRATION',
    subStep1: '1. Body & Location',
    subStep2: '2. Profile & Goals',
    countryLabel: 'COUNTRY',
    cityLabel: 'CITY',
    cityPlaceholder: 'New York',
    femaleLabel: 'female',
    maleLabel: 'male',
    ageLabel: 'AGE',
    weightLabel: 'WEIGHT KG',
    heightLabel: 'HEIGHT CM',
    dietRestrictionsLabel: 'DIETARY RESTRICTIONS',
    eatEverythingBtn: 'NO RESTRICTIONS',
    noDietRestrictionsValue: 'No dietary restrictions',
    dietRestrictionsPlaceholder: 'e.g. Lactose-free, vegetarian...',
    trainingStatusLabel: 'CURRENT TRAINING LEVEL',
    statusOptions: [
      { id: 'parado', label: 'STARTING' },
      { id: 'voltando', label: 'RETURNING' },
      { id: 'treinando', label: 'ACTIVE' },
      { id: 'avancado', label: 'ADVANCED' },
    ],
    objectiveLabel: 'MAIN GOAL',
    objectiveOptions: [
      { key: 'def', label: 'FAT LOSS', value: 'definicao' },
      { key: 'hip', label: 'HYPERTROPHY', value: 'hipertrofia' },
      { key: 'perf', label: 'PERFORMANCE', value: 'performance' },
      { key: 'sau', label: 'HEALTH', value: 'recomposicao' },
      { key: 'cons', label: 'CONSISTENCY', value: 'recomposicao' },
    ],
    limitationsLabel: 'INJURIES OR PHYSICAL LIMITS',
    limitationsPlaceholder: 'e.g. None, or mild shoulder pain...',
    locationLabel: 'TRAINING ENVIRONMENT',
    locationPlaceholder: 'e.g. Full gym, home dumbbells...',
    nextProfileBtn: 'NEXT: PROFILE',
    saveToPactoBtn: 'SAVE & GO TO PACT',
    pactoTitle: 'Ready for this?',
    pactoDesc: 'This is the real birth of our Duo. Training, nutrition, and rhythm calibrated from scratch for your reality.',
    holdToActivate: 'HOLD TO ACTIVATE',
    holdPrompt: 'Press and hold the icon for 2 seconds.',
    holdInterrupted: 'Keep holding until the light ring closes.',
    pactoCalibratedPrefix: 'Your daily target is calibrated to',
    pactoProtSuffix: 'g prot',
    pactoSealedEyebrow: 'PACT SEALED',
    pactoSealedTitle: 'Your Duo is live.',
    pactoRewardEyebrow: 'ACTIVATION REWARD',
    pactoRewardTitle: 'Initial Duo Reserve',
    pactoRewardBody: 'Your first 100 XP reserve is unlocked. Training, nutrition, and rhythm are ready.',
    pactoEnterBtn: 'START JOURNEY',
  },
};

export function getActivationCopy(language: AppLanguage): ActivationCopy {
  return ACTIVATION_COPY[language] ?? ACTIVATION_COPY['pt-BR'];
}

export function getNavLabels(language: AppLanguage): Record<AppTab, string> {
  if (language === 'it-IT') {
    return {
      guto: 'GUTO',
      missao: 'SESSIONE',
      dieta: 'DIETA',
      arena: 'ARENA',
      evoluir: 'EVOLVI',
      percurso: 'PERCORSO',
    };
  }
  if (language === 'en-US') {
    return {
      guto: 'GUTO',
      missao: 'MISSION',
      dieta: 'DIET',
      arena: 'ARENA',
      evoluir: 'EVOLVE',
      percurso: 'JOURNEY',
    };
  }
  return {
    guto: 'GUTO',
    missao: 'MISSÃO',
    dieta: 'DIETA',
    arena: 'ARENA',
    evoluir: 'EVOLUIR',
    percurso: 'PERCURSO',
  };
}

export function getProposalConfirmationLine(language: AppLanguage, detail: string): string {
  if (language === 'it-IT') return `Fatto. ${detail}`;
  if (language === 'en-US') return `Done. ${detail}`;
  return `Feito. ${detail}`;
}

export function getProposalRejectionLine(language: AppLanguage, title: string): string {
  if (language === 'it-IT') return `Va bene, non ho salvato "${title}". Restiamo così.`;
  if (language === 'en-US') return `Got it, I didn't save "${title}". Keeping everything as is.`;
  return `Beleza, não salvei "${title}". Seguimos sem alterar nada.`;
}

/**
 * Textos do CARD de compromisso (proposta e confirmação) no idioma da
 * conversa (DOT-07): o card é superfície do usuário — não pode sair em
 * PT-BR dentro de conversas em italiano ou inglês.
 */
export interface CommitmentCardCopy {
  confirmPrefix: string;
  reschedulePrefix: string;
  cancelPrefix: string;
  closePrefix: string;
  revisedPrefix: string;
  dateConnector: string;
  timeUnknownLabel: string;
  startKnownEndUnknownLabel: (start: string) => string;
  rescheduleWorkoutTitle: (start: string, title: string) => string;
  suggestionTitle: (start: string, workoutTime: string) => string;
  impactDefault: string;
  impactRescheduleWorkout: (from: string, to: string) => string;
  impactSuggestionBlocked: (reason: string, workoutTime: string) => string;
  confirmedInJourney: (title: string, date: string, range: string) => string;
  noTimeDefinedMessage: string;
}

export function getCommitmentCardCopy(language: AppLanguage): CommitmentCardCopy {
  if (language === 'it-IT') {
    return {
      confirmPrefix: 'Conferma nel Percorso: ',
      reschedulePrefix: 'Ripianifica: ',
      cancelPrefix: 'Annulla: ',
      closePrefix: 'Chiudi: ',
      revisedPrefix: 'Conferma (aggiornato): ',
      dateConnector: 'il',
      timeUnknownLabel: 'orario da definire',
      startKnownEndUnknownLabel: (start) => `dalle ${start}, fine da definire`,
      rescheduleWorkoutTitle: (start, title) => `Sposta l'allenamento di oggi alle ${start}: ${title}`,
      suggestionTitle: (start, workoutTime) => `Suggerimento di orario nel Percorso (${start}) — l'allenamento ufficiale resta alle ${workoutTime}`,
      impactDefault: 'Entra ufficialmente nel Percorso solo dopo la tua conferma.',
      impactRescheduleWorkout: (from, to) =>
        `Entra nel Percorso e cambia l'orario della sessione di oggi (${from} → ${to}) solo dopo la tua conferma. La scheda settimanale del professionista resta intatta.`,
      impactSuggestionBlocked: (reason, workoutTime) =>
        `Adattamento non consentito (${reason}). Questa scheda salva solo un suggerimento di orario nel Percorso — non sposta l'allenamento ufficiale delle ${workoutTime}.`,
      confirmedInJourney: (title, date, range) => `${title} confermato nel Percorso (${date} · ${range}).`,
      noTimeDefinedMessage:
        'Questo impegno non ha ancora un orario definito (inizio e/o fine). Definisci l’orario prima di confermare — non verrà inventato nessun orario.',
    };
  }
  if (language === 'en-US') {
    return {
      confirmPrefix: 'Confirm in Journey: ',
      reschedulePrefix: 'Reschedule: ',
      cancelPrefix: 'Cancel: ',
      closePrefix: 'Close: ',
      revisedPrefix: 'Confirm (updated): ',
      dateConnector: 'on',
      timeUnknownLabel: 'time to be defined',
      startKnownEndUnknownLabel: (start) => `from ${start}, end to be defined`,
      rescheduleWorkoutTitle: (start, title) => `Move today's workout to ${start}: ${title}`,
      suggestionTitle: (start, workoutTime) => `Schedule suggestion in Journey (${start}) — official workout stays at ${workoutTime}`,
      impactDefault: 'It only becomes official in your Journey after you confirm.',
      impactRescheduleWorkout: (from, to) =>
        `It joins the Journey and moves today's session (${from} → ${to}) only after you confirm. The professional's weekly plan stays untouched.`,
      impactSuggestionBlocked: (reason, workoutTime) =>
        `Session adaptation not allowed (${reason}). This card only saves a schedule suggestion in the Journey — it does not move the official ${workoutTime} workout.`,
      confirmedInJourney: (title, date, range) => `${title} confirmed in your Journey (${date} · ${range}).`,
      noTimeDefinedMessage:
        'This commitment has no defined time yet (start and/or end). Set the time before confirming — no time will be invented.',
    };
  }
  return {
    confirmPrefix: 'Confirmar no Percurso: ',
    reschedulePrefix: 'Reagendar: ',
    cancelPrefix: 'Cancelar: ',
    closePrefix: 'Encerrar: ',
    revisedPrefix: 'Confirmar (atualizado): ',
    dateConnector: 'em',
    timeUnknownLabel: 'horário a definir',
    startKnownEndUnknownLabel: (start) => `a partir das ${start}, término a definir`,
    rescheduleWorkoutTitle: (start, title) => `Remarcar treino de hoje para ${start}: ${title}`,
    suggestionTitle: (start, workoutTime) => `Sugestão de horário na Agenda (${start}) — treino oficial segue às ${workoutTime}`,
    impactDefault: 'Só entra oficialmente no Percurso depois que você confirmar.',
    impactRescheduleWorkout: (from, to) =>
      `Só entra na Agenda e altera o horário da sessão de hoje (${from} → ${to}) depois que você confirmar. A ficha semanal do profissional permanece intacta.`,
    impactSuggestionBlocked: (reason, workoutTime) =>
      `Permissão de adaptação bloqueada (${reason}). Este card salva apenas uma sugestão de horário na Agenda — não remarca o treino oficial das ${workoutTime}.`,
    confirmedInJourney: (title, date, range) => `${title} confirmado no Percurso (${date} · ${range}).`,
    noTimeDefinedMessage:
      'Este compromisso está sem horário definido (início e/ou término). Defina o horário antes de confirmar — nenhum horário será inventado.',
  };
}

export interface Phase2Copy {
  // Common & App shell
  dayPrefix: string;
  streakDaysSuffix: string;
  settingsAria: string;
  syncTooltipPending: string;
  syncTooltipSaved: string;
  syncTooltipOffline: string;
  evolutionReachedEyebrow: string;
  evolutionReachedBodyPrefix: string;
  evolutionReachedBodySuffix: string;
  avatarTapLines: [string, string, string];
  monthsUpper: readonly string[];
  weekdaysInitials: readonly string[];
  objectiveLabels: Record<FitnessObjective, string>;
  // GutoHubView
  hubBadgeTitle: string;
  hubTapHint: string;
  hubStagePrefix: string;
  hubNextLevelPrefix: string;
  hubMaxLevel: string;
  hubKpiWorkout: string;
  hubKpiDiet: string;
  hubKpiRoutine: string;
  hubDone: string;
  hubOpen: string;
  hubRest: string;
  hubConversationTitle: string;
  hubProactivePrefix: string;
  hubPendingProposals: string;
  hubConfirmBtn: string;
  hubRejectBtn: string;
  hubThinking: string;
  hubComposerPlaceholder: string;
  hubSendAria: string;
  hubVoiceStartAria: string;
  hubVoiceStopAria: string;
  hubVoiceListening: string;
  hubVoiceUnsupported: string;
  hubQuickActions: readonly { label: string; prompt: string }[];
  // MissionView
  missionEyebrow: string;
  missionDefaultFocus: string;
  missionRestEyebrow: string;
  missionRestTitle: string;
  missionRestBody: string;
  missionRestTip: string;
  missionRestAskGutoBtn: string;
  missionStatusDone: string;
  missionStatusAdapted: string;
  missionStatusReady: string;
  missionSafetyActive: string;
  missionSetsLabel: string;
  missionVolumeLabel: string;
  missionTimeLabel: string;
  missionStartBtn: string;
  missionFocusActiveBtn: string;
  missionFocusTimerLabel: string;
  missionStopTimerBtn: string;
  missionFinishBtn: string;
  missionFinishedBadge: string;
  missionAdaptTimeTitle: string;
  missionAdaptTimeHint: string;
  missionSwapBtn: string;
  missionCancelSwapBtn: string;
  missionSafeAlternativesTitle: string;
  missionNoAlternatives: string;
  missionAdaptedFromPrefix: string;
  missionRestSecondsSuffix: string;
  missionSetPrefix: string;
  missionRepsSuffix: string;
  // DietView
  dietEyebrow: string;
  dietCaloriesLabel: string;
  dietProteinLabel: string;
  dietCarbsLabel: string;
  dietFatLabel: string;
  dietWaterTitle: string;
  dietWaterGoalPrefix: string;
  dietWaterAddBtn: string;
  dietObservationsTitle: string;
  dietNoObservations: string;
  dietOfficialPlanTitle: string;
  dietLoggedTag: string;
  dietLogMealBtn: string;
  dietSubToggleBtn: string;
  dietSubCloseBtn: string;
  dietSubTitle: string;
  dietSubOriginalLabel: string;
  dietSubGramsLabel: string;
  dietSubTargetLabel: string;
  dietSubCalcBtn: string;
  dietSubResultEquiv: string;
  dietSubApplyHint: string;
  dietQuickLogTitle: string;
  dietQuickLogPlaceholder: string;
  dietQuickLogBtn: string;
  dietTodayLogTitle: string;
  dietNoMealsToday: string;
  dietCategories: Record<'cafe' | 'almoco' | 'lanche' | 'jantar' | 'pos_treino', string>;
  // ArenaView
  arenaEyebrow: string;
  arenaTitle: string;
  arenaXpLabel: string;
  arenaStreakLabel: string;
  arenaStageLabel: string;
  arenaChallengeEyebrow: string;
  arenaChallengeTitle: string;
  arenaChallengeBody: string;
  arenaChallengeCompleted: string;
  arenaChallengeReward: string;
  arenaChallengeUnit: string;
  arenaLeaderboardTitle: string;
  arenaLeaderboardHint: string;
  arenaYouBadge: string;
  arenaPactoActive: string;
  arenaPactoProtected: string;
  arenaNextMilestoneTitle: string;
  arenaNextMilestoneDone: string;
  // EvolveView
  evolveEyebrow: string;
  evolveTitle: string;
  evolveCurrentStage: string;
  evolveProgressPrefix: string;
  evolveMaxReached: string;
  evolveTapToReact: string;
  evolveStagesTitle: string;
  evolveUnlocked: string;
  evolveLocked: string;
  evolveXpGuideTitle: string;
  evolveXpWorkout: string;
  evolveXpMeal: string;
  evolveXpCommitment: string;
  evolveXpWater: string;
  evolveXpWeekly: string;
  // JourneyView
  journeyEyebrow: string;
  journeyTitle: string;
  journeyTabCalendar: string;
  journeyTabCommitments: string;
  journeyTabMemory: string;
  journeyCalendarSummary: string;
  journeyTrainedDays: string;
  journeyRestDays: string;
  journeySelectedDay: string;
  journeyDayValidated: string;
  journeyDayPending: string;
  journeyDayPartial: string;
  journeyDayInterrupted: string;
  journeyAdvanceDayBtn: string;
  journeyCommitmentsTitle: string;
  journeyAddCommitmentPlaceholder: string;
  journeyAddCommitmentBtn: string;
  journeyNoCommitments: string;
  journeyCategoryLabels: Record<'treino' | 'trabalho' | 'pessoal' | 'saude', string>;
  journeyMemoryTitle: string;
  journeyMemoryPlaceholder: string;
  journeyMemoryAddBtn: string;
  journeyActiveFactsTitle: string;
  journeyCognitiveLearningsTitle: string;
  journeyManualMemoriesTitle: string;
  journeyNoMemories: string;
  journeyPinLabel: string;
  journeyArchiveLabel: string;
  journeyAuditTitle: string;
  journeyNoAudit: string;
  // SettingsModal
  settingsTitle: string;
  settingsCloseAria: string;
  settingsSectionProfile: string;
  settingsLanguageLabel: string;
  settingsObjectiveLabel: string;
  settingsEnvironmentLabel: string;
  settingsSectionGoals: string;
  settingsCaloriesLabel: string;
  settingsProteinLabel: string;
  settingsWaterLabel: string;
  settingsSectionProtection: string;
  settingsProtectionTitle: string;
  settingsProtectionDesc: string;
  settingsProtectionActive: string;
  settingsProtectionInactive: string;
  settingsSectionDrive: string;
  settingsDriveDesc: string;
  settingsDriveBackupBtn: string;
  settingsDriveRestoreBtn: string;
  settingsDriveBusy: string;
  settingsSectionExport: string;
  settingsExportJsonBtn: string;
  settingsSaveBtn: string;
  settingsSavedToast: string;
  settingsNewDuoLink: string;
}

const PHASE2_COPY: Record<AppLanguage, Phase2Copy> = {
  'pt-BR': {
    dayPrefix: 'DIA',
    streakDaysSuffix: 'd',
    settingsAria: 'Abrir configurações',
    syncTooltipPending: 'Sincronizando com o servidor...',
    syncTooltipSaved: 'Salvo no servidor',
    syncTooltipOffline: 'Modo local (aguardando conexão)',
    evolutionReachedEyebrow: 'EVOLUÇÃO DESBLOQUEADA',
    evolutionReachedBodyPrefix: 'A Dupla subiu para o estágio',
    evolutionReachedBodySuffix: 'Consistência real gera evolução real.',
    avatarTapLines: [
      'Tô aqui com você. O plano de hoje está na mesa — vamos fechar sem enrolação.',
      'Cada treino real conta na nossa reserva. Me chama se precisar adaptar algo.',
      'Sem desculpa hoje: se o tempo apertou, eu ajusto a sessão e a gente entrega do mesmo jeito.',
    ],
    monthsUpper: ['JAN', 'FEV', 'MAR', 'ABR', 'MAI', 'JUN', 'JUL', 'AGO', 'SET', 'OUT', 'NOV', 'DEZ'],
    weekdaysInitials: ['D', 'S', 'T', 'Q', 'Q', 'S', 'S'],
    objectiveLabels: {
      hipertrofia: 'Hipertrofia',
      recomposicao: 'Recomposição',
      definicao: 'Definição',
      performance: 'Performance',
    },
    hubBadgeTitle: 'CENTRAL DA DUPLA',
    hubTapHint: 'Toque no GUTO',
    hubStagePrefix: 'Nível',
    hubNextLevelPrefix: 'Faltam',
    hubMaxLevel: 'Estágio máximo atingido',
    hubKpiWorkout: 'Treino',
    hubKpiDiet: 'Dieta',
    hubKpiRoutine: 'Rotina',
    hubDone: 'Feito',
    hubOpen: 'Aberto',
    hubRest: 'Descanso',
    hubConversationTitle: 'CONVERSA COM O GUTO',
    hubProactivePrefix: 'GUTO CHAMOU',
    hubPendingProposals: 'CONFIRMAÇÃO NECESSÁRIA',
    hubConfirmBtn: 'Confirmar',
    hubRejectBtn: 'Recusar',
    hubThinking: 'GUTO está analisando seu contexto...',
    hubComposerPlaceholder: 'Fale com o GUTO sobre treino, dieta ou rotina...',
    hubSendAria: 'Enviar mensagem',
    hubVoiceStartAria: 'Falar por voz',
    hubVoiceStopAria: 'Parar gravação de voz',
    hubVoiceListening: 'Ouvindo você... toque novamente para parar.',
    hubVoiceUnsupported: 'Entrada por voz indisponível neste navegador.',
    hubQuickActions: [
      { label: 'Só tenho 25 min hoje', prompt: 'Só tenho 25 minutos para treinar hoje. Adapta minha sessão sem perder o foco.' },
      { label: 'Trocar comida hoje', prompt: 'Quero ajustar minha próxima refeição mantendo as metas do plano.' },
      { label: 'Como estou na semana?', prompt: 'Faz um resumo direto do meu momento na semana e do que mais importa hoje.' },
    ],
    missionEyebrow: 'MISSÃO DE HOJE',
    missionDefaultFocus: 'Execução focada',
    missionRestEyebrow: 'DIA DE RECUPERAÇÃO',
    missionRestTitle: 'Descanso Programado',
    missionRestBody: 'Hoje não há sessão de força programada. Recuperar bem, dormir direito e bater proteína faz parte da evolução da Dupla.',
    missionRestTip: 'Se quiser fazer mobilidade leve ou antecipar um treino, converse com o GUTO.',
    missionRestAskGutoBtn: 'Falar com o GUTO',
    missionStatusDone: 'VALIDADO',
    missionStatusAdapted: 'ADAPTADO',
    missionStatusReady: 'PRONTO',
    missionSafetyActive: 'Proteção ativa:',
    missionSetsLabel: 'Séries',
    missionVolumeLabel: 'Volume',
    missionTimeLabel: 'Duração',
    missionStartBtn: 'INICIAR TREINO',
    missionFocusActiveBtn: 'EM EXECUÇÃO',
    missionFocusTimerLabel: 'Descanso',
    missionStopTimerBtn: 'Zerar',
    missionFinishBtn: 'FINALIZAR (+30 XP)',
    missionFinishedBadge: 'MISSÃO CONCLUÍDA (+30 XP)',
    missionAdaptTimeTitle: 'Tempo apertou hoje?',
    missionAdaptTimeHint: 'Ajuste rápido para caber na sua janela real (não altera o plano do Coach).',
    missionSwapBtn: 'Trocar',
    missionCancelSwapBtn: 'Fechar',
    missionSafeAlternativesTitle: 'Alternativas seguras para hoje',
    missionNoAlternatives: 'Nenhuma alternativa segura cadastrada para este padrão. Peça ao GUTO no chat.',
    missionAdaptedFromPrefix: 'Substituiu:',
    missionRestSecondsSuffix: 's descanso',
    missionSetPrefix: 'Série',
    missionRepsSuffix: 'reps',
    dietEyebrow: 'PLANO ALIMENTAR',
    dietCaloriesLabel: 'Calorias',
    dietProteinLabel: 'Proteína',
    dietCarbsLabel: 'Carbos',
    dietFatLabel: 'Gorduras',
    dietWaterTitle: 'Hidratação de hoje',
    dietWaterGoalPrefix: 'Meta:',
    dietWaterAddBtn: '+250 ml',
    dietObservationsTitle: 'Observações & Restrições da Dieta',
    dietNoObservations: 'Sem restrições ativas registradas.',
    dietOfficialPlanTitle: 'Refeições do Plano Oficial',
    dietLoggedTag: 'Registrada',
    dietLogMealBtn: 'Registrar refeição',
    dietSubToggleBtn: 'Substituir alimento',
    dietSubCloseBtn: 'Fechar calculadora',
    dietSubTitle: 'Calculadora de Equivalência',
    dietSubOriginalLabel: 'Alimento do plano',
    dietSubGramsLabel: 'Gramas',
    dietSubTargetLabel: 'Trocar por',
    dietSubCalcBtn: 'Calcular equivalência',
    dietSubResultEquiv: 'Equivalência sugerida:',
    dietSubApplyHint: 'Para gravar uma mudança permanente na dieta oficial, peça confirmação ao GUTO no chat.',
    dietQuickLogTitle: 'Registro rápido fora do plano',
    dietQuickLogPlaceholder: 'Ex: 2 ovos mexidos + 1 pão francês',
    dietQuickLogBtn: 'Registrar refeição',
    dietTodayLogTitle: 'Consumo registrado hoje',
    dietNoMealsToday: 'Nenhuma refeição registrada hoje ainda.',
    dietCategories: {
      cafe: 'Café da Manhã',
      almoco: 'Almoço',
      lanche: 'Lanche',
      jantar: 'Jantar',
      pos_treino: 'Pós-Treino',
    },
    arenaEyebrow: 'ARENA DA DUPLA',
    arenaTitle: 'Ritmo & Desafios',
    arenaXpLabel: 'XP Total',
    arenaStreakLabel: 'Sequência',
    arenaStageLabel: 'Estágio',
    arenaChallengeEyebrow: 'DESAFIO SEMANAL',
    arenaChallengeTitle: '4 Treinos na Semana',
    arenaChallengeBody: 'Valide 4 sessões reais nesta semana (segunda a domingo) para liberar o bônus idempotente na reserva.',
    arenaChallengeCompleted: 'Bônus semanal conquistado (+100 XP)',
    arenaChallengeReward: '+100 XP',
    arenaChallengeUnit: 'treinos nesta semana',
    arenaLeaderboardTitle: 'Referência de Consistência',
    arenaLeaderboardHint: 'Comparativo ilustrativo de ritmo semanal — apenas seus dados reais contam na sua reserva.',
    arenaYouBadge: 'SUA DUPLA',
    arenaPactoActive: 'Pacto Ativo',
    arenaPactoProtected: 'Modo Proteção de XP Ativo',
    arenaNextMilestoneTitle: 'Próximo marco da Dupla',
    arenaNextMilestoneDone: 'Nível máximo de evolução alcançado!',
    evolveEyebrow: 'EVOLUÇÃO DO AVATAR',
    evolveTitle: 'Forma da Dupla',
    evolveCurrentStage: 'Estágio Atual',
    evolveProgressPrefix: 'Faltam',
    evolveMaxReached: 'Forma máxima desbloqueada',
    evolveTapToReact: 'Toque no GUTO para interagir',
    evolveStagesTitle: 'Jornada de Estágios',
    evolveUnlocked: 'Desbloqueado',
    evolveLocked: 'Bloqueado',
    evolveXpGuideTitle: 'Como sua reserva real cresce',
    evolveXpWorkout: 'Concluir missão oficial do dia (Treino, Hidratação ou Dieta): +30 XP (1x/dia)',
    evolveXpMeal: 'Dia oficial perdido sem Proteção de XP: -20 XP',
    evolveXpCommitment: 'Reserva inicial do Pacto (+100 XP): não entra no ranking SEMANA/MÊS',
    evolveXpWater: 'Água, refeições, compromissos e toques no avatar: 0 XP extra',
    evolveXpWeekly: 'Estágios: Baby (0) · Teen (500) · Adult (1500) · Supreme (3000)',
    journeyEyebrow: 'PERCURSO & MEMÓRIA',
    journeyTitle: 'Histórico Vivo',
    journeyTabCalendar: 'Calendário',
    journeyTabCommitments: 'Rotina',
    journeyTabMemory: 'Memória',
    journeyCalendarSummary: 'Resumo do mês',
    journeyTrainedDays: 'Treinos validados',
    journeyRestDays: 'Dias registrados',
    journeySelectedDay: 'Dia selecionado',
    journeyDayValidated: 'Treino validado',
    journeyDayPending: 'Sem treino validado',
    journeyDayPartial: 'Treino parcial',
    journeyDayInterrupted: 'Treino interrompido',
    journeyAdvanceDayBtn: 'Avançar 1 dia (simular)',
    journeyCommitmentsTitle: 'Compromissos de hoje',
    journeyAddCommitmentPlaceholder: 'Ex: Reunião às 14h ou treino às 18h',
    journeyAddCommitmentBtn: 'Adicionar',
    journeyNoCommitments: 'Nenhum compromisso cadastrado para hoje.',
    journeyCategoryLabels: {
      treino: 'Treino',
      trabalho: 'Trabalho',
      pessoal: 'Pessoal',
      saude: 'Saúde',
    },
    journeyMemoryTitle: 'O que o GUTO sabe sobre você',
    journeyMemoryPlaceholder: 'Ex: Tenho alergia a amendoim / Prefiro treinar às 7h',
    journeyMemoryAddBtn: 'Salvar memória',
    journeyActiveFactsTitle: 'Fatos Operacionais Ativos',
    journeyCognitiveLearningsTitle: 'Aprendizados Consolidados',
    journeyManualMemoriesTitle: 'Memórias da Dupla',
    journeyNoMemories: 'Nenhuma memória registrada ainda.',
    journeyPinLabel: 'Fixar',
    journeyArchiveLabel: 'Arquivar',
    journeyAuditTitle: 'Decisões recentes do GUTO',
    journeyNoAudit: 'Nenhuma ação registrada ainda.',
    settingsTitle: 'Configurações da Dupla',
    settingsCloseAria: 'Fechar configurações',
    settingsSectionProfile: 'Perfil & Idioma',
    settingsLanguageLabel: 'Idioma do aplicativo',
    settingsObjectiveLabel: 'Objetivo principal',
    settingsEnvironmentLabel: 'Local de treino',
    settingsSectionGoals: 'Metas Diárias',
    settingsCaloriesLabel: 'Calorias (kcal)',
    settingsProteinLabel: 'Proteína (g)',
    settingsWaterLabel: 'Água (ml)',
    settingsSectionProtection: 'Proteção de XP',
    settingsProtectionTitle: 'Modo Viagem / Recuperação',
    settingsProtectionDesc: 'Congela ganhos e perdas de XP quando você está doente ou viajando sem culpa.',
    settingsProtectionActive: 'Proteção ativa',
    settingsProtectionInactive: 'Proteção desativada',
    settingsSectionDrive: 'Backup no Google Drive',
    settingsDriveDesc: 'Salve ou restaure o backup criptografado da sua Dupla diretamente na sua conta Google Drive.',
    settingsDriveBackupBtn: 'Salvar no Drive',
    settingsDriveRestoreBtn: 'Restaurar do Drive',
    settingsDriveBusy: 'Sincronizando Drive...',
    settingsSectionExport: 'Portabilidade de Dados',
    settingsExportJsonBtn: 'Exportar JSON da Dupla',
    settingsSaveBtn: 'Salvar alterações',
    settingsSavedToast: 'Configurações salvas.',
    settingsNewDuoLink: 'Trocar conta / Novo convite',
  },
  'it-IT': {
    dayPrefix: 'GIORNO',
    streakDaysSuffix: 'g',
    settingsAria: 'Apri impostazioni',
    syncTooltipPending: 'Sincronizzazione con il server...',
    syncTooltipSaved: 'Salvato sul server',
    syncTooltipOffline: 'Modalità locale (in attesa di rete)',
    evolutionReachedEyebrow: 'EVOLUZIONE SBLOCCATA',
    evolutionReachedBodyPrefix: 'La Coppia è salita allo stadio',
    evolutionReachedBodySuffix: 'La costanza reale genera evoluzione reale.',
    avatarTapLines: [
      'Sono qui con te. Il piano di oggi è pronto — chiudiamolo senza scuse.',
      'Ogni allenamento reale conta nella nostra riserva. Chiamami se serve adattare qualcosa.',
      'Niente scuse oggi: se hai poco tempo, adatto la sessione e portiamo comunque a casa il risultato.',
    ],
    monthsUpper: ['GEN', 'FEB', 'MAR', 'APR', 'MAG', 'GIU', 'LUG', 'AGO', 'SET', 'OTT', 'NOV', 'DIC'],
    weekdaysInitials: ['D', 'L', 'M', 'M', 'G', 'V', 'S'],
    objectiveLabels: {
      hipertrofia: 'Ipertrofia',
      recomposicao: 'Ricomposizione',
      definicao: 'Definizione',
      performance: 'Performance',
    },
    hubBadgeTitle: 'CENTRALE DELLA COPPIA',
    hubTapHint: 'Tocca GUTO',
    hubStagePrefix: 'Livello',
    hubNextLevelPrefix: 'Mancano',
    hubMaxLevel: 'Stadio massimo raggiunto',
    hubKpiWorkout: 'Sessione',
    hubKpiDiet: 'Dieta',
    hubKpiRoutine: 'Routine',
    hubDone: 'Fatto',
    hubOpen: 'Aperto',
    hubRest: 'Riposo',
    hubConversationTitle: 'CONVERSAZIONE CON GUTO',
    hubProactivePrefix: 'GUTO TI SCRIVE',
    hubPendingProposals: 'CONFERMA RICHIESTA',
    hubConfirmBtn: 'Conferma',
    hubRejectBtn: 'Rifiuta',
    hubThinking: 'GUTO sta analizzando il tuo contesto...',
    hubComposerPlaceholder: 'Scrivi a GUTO su allenamento, dieta o routine...',
    hubSendAria: 'Invia messaggio',
    hubVoiceStartAria: 'Parla con la voce',
    hubVoiceStopAria: 'Ferma registrazione vocale',
    hubVoiceListening: 'Ti sto ascoltando... tocca di nuovo per fermare.',
    hubVoiceUnsupported: 'Input vocale non disponibile su questo browser.',
    hubQuickActions: [
      { label: 'Ho solo 25 min oggi', prompt: 'Ho solo 25 minuti per allenarmi oggi. Adatta la sessione senza perdere il focus.' },
      { label: 'Sostituisci un pasto', prompt: 'Voglio adattare il mio prossimo pasto restando nei macro del piano.' },
      { label: 'Come sta andando la settimana?', prompt: 'Fammi un riepilogo diretto della mia settimana e di cosa conta di più oggi.' },
    ],
    missionEyebrow: 'SESSIONE DI OGGI',
    missionDefaultFocus: 'Esecuzione mirata',
    missionRestEyebrow: 'GIORNO DI RECUPERO',
    missionRestTitle: 'Riposo Programmato',
    missionRestBody: 'Oggi non c’è nessuna seduta di forza in programma. Recuperare bene, dormire e centrare le proteine fa parte del percorso.',
    missionRestTip: 'Se vuoi fare mobilità leggera o anticipare una sessione, parlane con GUTO.',
    missionRestAskGutoBtn: 'Parla con GUTO',
    missionStatusDone: 'VALIDATO',
    missionStatusAdapted: 'ADATTATO',
    missionStatusReady: 'PRONTO',
    missionSafetyActive: 'Protezione attiva:',
    missionSetsLabel: 'Serie',
    missionVolumeLabel: 'Volume',
    missionTimeLabel: 'Durata',
    missionStartBtn: 'INIZIA SESSIONE',
    missionFocusActiveBtn: 'IN CORSO',
    missionFocusTimerLabel: 'Recupero',
    missionStopTimerBtn: 'Azzera',
    missionFinishBtn: 'COMPLETA (+30 XP)',
    missionFinishedBadge: 'MISSIONE COMPLETATA (+30 XP)',
    missionAdaptTimeTitle: 'Poco tempo oggi?',
    missionAdaptTimeHint: 'Adattamento rapido per la tua finestra reale (non modifica il piano del Coach).',
    missionSwapBtn: 'Cambia',
    missionCancelSwapBtn: 'Chiudi',
    missionSafeAlternativesTitle: 'Alternative sicure per oggi',
    missionNoAlternatives: 'Nessuna alternativa sicura in elenco. Chiedi a GUTO in chat.',
    missionAdaptedFromPrefix: 'Sostituisce:',
    missionRestSecondsSuffix: 's recupero',
    missionSetPrefix: 'Serie',
    missionRepsSuffix: 'rip',
    dietEyebrow: 'PIANO ALIMENTARE',
    dietCaloriesLabel: 'Calorie',
    dietProteinLabel: 'Proteine',
    dietCarbsLabel: 'Carbo',
    dietFatLabel: 'Grassi',
    dietWaterTitle: 'Idratazione di oggi',
    dietWaterGoalPrefix: 'Target:',
    dietWaterAddBtn: '+250 ml',
    dietObservationsTitle: 'Note & Restrizioni Alimentari',
    dietNoObservations: 'Nessuna restrizione attiva registrata.',
    dietOfficialPlanTitle: 'Pasti del Piano Ufficiale',
    dietLoggedTag: 'Registrato',
    dietLogMealBtn: 'Registra pasto',
    dietSubToggleBtn: 'Sostituisci alimento',
    dietSubCloseBtn: 'Chiudi calcolatore',
    dietSubTitle: 'Calcolatore di Equivalenza',
    dietSubOriginalLabel: 'Alimento del piano',
    dietSubGramsLabel: 'Grammi',
    dietSubTargetLabel: 'Sostituisci con',
    dietSubCalcBtn: 'Calcola equivalenza',
    dietSubResultEquiv: 'Equivalenza suggerita:',
    dietSubApplyHint: 'Per salvare una modifica permanente alla dieta ufficiale, chiedi conferma a GUTO in chat.',
    dietQuickLogTitle: 'Registrazione rapida fuori piano',
    dietQuickLogPlaceholder: 'Es: 2 uova strapazzate + pane integrale',
    dietQuickLogBtn: 'Registra pasto',
    dietTodayLogTitle: 'Consumo registrato oggi',
    dietNoMealsToday: 'Nessun pasto registrato oggi.',
    dietCategories: {
      cafe: 'Colazione',
      almoco: 'Pranzo',
      lanche: 'Spuntino',
      jantar: 'Cena',
      pos_treino: 'Post-Workout',
    },
    arenaEyebrow: 'ARENA DELLA COPPIA',
    arenaTitle: 'Ritmo & Sfide',
    arenaXpLabel: 'XP Totali',
    arenaStreakLabel: 'Serie',
    arenaStageLabel: 'Stadio',
    arenaChallengeEyebrow: 'SFIDA SETTIMANALE',
    arenaChallengeTitle: '4 Sessioni a Settimana',
    arenaChallengeBody: 'Valida 4 sessioni reali questa settimana (lunedì–domenica) per sbloccare il bonus idempotente nella riserva.',
    arenaChallengeCompleted: 'Bonus settimanale conquistato (+100 XP)',
    arenaChallengeReward: '+100 XP',
    arenaChallengeUnit: 'sessioni questa settimana',
    arenaLeaderboardTitle: 'Riferimento di Costanza',
    arenaLeaderboardHint: 'Confronto illustrativo di ritmo — nella tua riserva contano solo i tuoi dati reali.',
    arenaYouBadge: 'LA TUA COPPIA',
    arenaPactoActive: 'Patto Attivo',
    arenaPactoProtected: 'Protezione XP Attiva',
    arenaNextMilestoneTitle: 'Prossimo traguardo della Coppia',
    arenaNextMilestoneDone: 'Livello massimo di evoluzione raggiunto!',
    evolveEyebrow: 'EVOLUZIONE AVATAR',
    evolveTitle: 'Forma della Coppia',
    evolveCurrentStage: 'Stadio Attuale',
    evolveProgressPrefix: 'Mancano',
    evolveMaxReached: 'Forma massima sbloccata',
    evolveTapToReact: 'Tocca GUTO per interagire',
    evolveStagesTitle: 'Percorso degli Stadi',
    evolveUnlocked: 'Sbloccato',
    evolveLocked: 'Bloccato',
    evolveXpGuideTitle: 'Come cresce la tua riserva reale',
    evolveXpWorkout: 'Completare la missione ufficiale del giorno: +30 XP (1x/giorno)',
    evolveXpMeal: 'Giorno perso senza Protezione XP: -20 XP',
    evolveXpCommitment: 'Riserva iniziale del Patto (+100 XP): esclusa dalla classifica SETTIMANA/MESE',
    evolveXpWater: 'Acqua, pasti e impegni: 0 XP extra',
    evolveXpWeekly: 'Stadi: Baby (0) · Teen (500) · Adult (1500) · Supreme (3000)',
    journeyEyebrow: 'PERCORSO & MEMORIA',
    journeyTitle: 'Storico Vivo',
    journeyTabCalendar: 'Calendario',
    journeyTabCommitments: 'Routine',
    journeyTabMemory: 'Memoria',
    journeyCalendarSummary: 'Riepilogo del mese',
    journeyTrainedDays: 'Sessioni validate',
    journeyRestDays: 'Giorni registrati',
    journeySelectedDay: 'Giorno selezionato',
    journeyDayValidated: 'Sessione validata',
    journeyDayPending: 'Nessuna sessione validata',
    journeyDayPartial: 'Sessione parziale',
    journeyDayInterrupted: 'Sessione interrotta',
    journeyAdvanceDayBtn: 'Avanza 1 giorno (simula)',
    journeyCommitmentsTitle: 'Impegni di oggi',
    journeyAddCommitmentPlaceholder: 'Es: Riunione alle 14 o palestra alle 18',
    journeyAddCommitmentBtn: 'Aggiungi',
    journeyNoCommitments: 'Nessun impegno registrato per oggi.',
    journeyCategoryLabels: {
      treino: 'Allenamento',
      trabalho: 'Lavoro',
      pessoal: 'Personale',
      saude: 'Salute',
    },
    journeyMemoryTitle: 'Cosa sa GUTO di te',
    journeyMemoryPlaceholder: 'Es: Allergia alle arachidi / Preferisco allenarmi alle 7',
    journeyMemoryAddBtn: 'Salva memoria',
    journeyActiveFactsTitle: 'Fatti Operativi Attivi',
    journeyCognitiveLearningsTitle: 'Apprendimenti Consolidati',
    journeyManualMemoriesTitle: 'Memorie della Coppia',
    journeyNoMemories: 'Nessuna memoria registrata finora.',
    journeyPinLabel: 'Fissa',
    journeyArchiveLabel: 'Archivia',
    journeyAuditTitle: 'Decisioni recenti di GUTO',
    journeyNoAudit: 'Nessuna azione registrata finora.',
    settingsTitle: 'Impostazioni della Coppia',
    settingsCloseAria: 'Chiudi impostazioni',
    settingsSectionProfile: 'Profilo & Lingua',
    settingsLanguageLabel: 'Lingua dell’app',
    settingsObjectiveLabel: 'Obiettivo principale',
    settingsEnvironmentLabel: 'Ambiente di allenamento',
    settingsSectionGoals: 'Target Giornalieri',
    settingsCaloriesLabel: 'Calorie (kcal)',
    settingsProteinLabel: 'Proteine (g)',
    settingsWaterLabel: 'Acqua (ml)',
    settingsSectionProtection: 'Protezione XP',
    settingsProtectionTitle: 'Modalità Viaggio / Recupero',
    settingsProtectionDesc: 'Congela guadagni e perdite XP quando sei in viaggio o in recupero senza sensi di colpa.',
    settingsProtectionActive: 'Protezione attiva',
    settingsProtectionInactive: 'Protezione disattivata',
    settingsSectionDrive: 'Backup su Google Drive',
    settingsDriveDesc: 'Salva o ripristina il backup della tua Coppia direttamente sul tuo account Google Drive.',
    settingsDriveBackupBtn: 'Salva su Drive',
    settingsDriveRestoreBtn: 'Ripristina da Drive',
    settingsDriveBusy: 'Sincronizzazione Drive...',
    settingsSectionExport: 'Portabilità dei Dati',
    settingsExportJsonBtn: 'Esporta JSON della Coppia',
    settingsSaveBtn: 'Salva modifiche',
    settingsSavedToast: 'Impostazioni salvate.',
    settingsNewDuoLink: 'Cambia account / Nuovo invito',
  },
  'en-US': {
    dayPrefix: 'DAY',
    streakDaysSuffix: 'd',
    settingsAria: 'Open settings',
    syncTooltipPending: 'Syncing with server...',
    syncTooltipSaved: 'Saved on server',
    syncTooltipOffline: 'Local mode (waiting for connection)',
    evolutionReachedEyebrow: 'EVOLUTION UNLOCKED',
    evolutionReachedBodyPrefix: 'Your Duo reached stage',
    evolutionReachedBodySuffix: 'Real consistency drives real evolution.',
    avatarTapLines: [
      'I’m right here with you. Today’s plan is on the table — let’s get it done.',
      'Every real workout counts in our reserve. Call me if we need to adapt.',
      'No excuses today: if your schedule tightened up, I’ll adapt the session and we still deliver.',
    ],
    monthsUpper: ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'],
    weekdaysInitials: ['S', 'M', 'T', 'W', 'T', 'F', 'S'],
    objectiveLabels: {
      hipertrofia: 'Hypertrophy',
      recomposicao: 'Recomposition',
      definicao: 'Fat Loss',
      performance: 'Performance',
    },
    hubBadgeTitle: 'DUO COMMAND',
    hubTapHint: 'Tap GUTO',
    hubStagePrefix: 'Level',
    hubNextLevelPrefix: 'Need',
    hubMaxLevel: 'Max stage reached',
    hubKpiWorkout: 'Workout',
    hubKpiDiet: 'Diet',
    hubKpiRoutine: 'Routine',
    hubDone: 'Done',
    hubOpen: 'Open',
    hubRest: 'Rest',
    hubConversationTitle: 'CONVERSATION WITH GUTO',
    hubProactivePrefix: 'GUTO REACHED OUT',
    hubPendingProposals: 'CONFIRMATION REQUIRED',
    hubConfirmBtn: 'Confirm',
    hubRejectBtn: 'Decline',
    hubThinking: 'GUTO is analyzing your context...',
    hubComposerPlaceholder: 'Talk to GUTO about training, diet, or routine...',
    hubSendAria: 'Send message',
    hubVoiceStartAria: 'Start voice input',
    hubVoiceStopAria: 'Stop voice input',
    hubVoiceListening: 'Listening... tap again to stop.',
    hubVoiceUnsupported: 'Voice input is unavailable in this browser.',
    hubQuickActions: [
      { label: 'Only 25 min today', prompt: 'I only have 25 minutes to train today. Adapt my session without losing focus.' },
      { label: 'Swap a meal today', prompt: 'I want to adjust my next meal while keeping my daily macro targets.' },
      { label: 'How is my week going?', prompt: 'Give me an honest summary of my week and what matters most today.' },
    ],
    missionEyebrow: 'TODAY’S MISSION',
    missionDefaultFocus: 'Focused execution',
    missionRestEyebrow: 'RECOVERY DAY',
    missionRestTitle: 'Scheduled Rest Day',
    missionRestBody: 'No strength session is scheduled today. Proper recovery, sleep, and hitting protein are part of the Duo’s evolution.',
    missionRestTip: 'If you want light mobility or to shift a workout forward, talk to GUTO.',
    missionRestAskGutoBtn: 'Talk to GUTO',
    missionStatusDone: 'VALIDATED',
    missionStatusAdapted: 'ADAPTED',
    missionStatusReady: 'READY',
    missionSafetyActive: 'Safety guard:',
    missionSetsLabel: 'Sets',
    missionVolumeLabel: 'Volume',
    missionTimeLabel: 'Duration',
    missionStartBtn: 'START WORKOUT',
    missionFocusActiveBtn: 'IN PROGRESS',
    missionFocusTimerLabel: 'Rest',
    missionStopTimerBtn: 'Reset',
    missionFinishBtn: 'FINISH (+30 XP)',
    missionFinishedBadge: 'MISSION COMPLETED (+30 XP)',
    missionAdaptTimeTitle: 'Short on time today?',
    missionAdaptTimeHint: 'Quick adjustment for your real window (never overwrites your Coach plan).',
    missionSwapBtn: 'Swap',
    missionCancelSwapBtn: 'Close',
    missionSafeAlternativesTitle: 'Safe alternatives for today',
    missionNoAlternatives: 'No safe catalog alternatives listed. Ask GUTO in chat.',
    missionAdaptedFromPrefix: 'Replaced:',
    missionRestSecondsSuffix: 's rest',
    missionSetPrefix: 'Set',
    missionRepsSuffix: 'reps',
    dietEyebrow: 'NUTRITION PLAN',
    dietCaloriesLabel: 'Calories',
    dietProteinLabel: 'Protein',
    dietCarbsLabel: 'Carbs',
    dietFatLabel: 'Fat',
    dietWaterTitle: 'Today’s Hydration',
    dietWaterGoalPrefix: 'Goal:',
    dietWaterAddBtn: '+250 ml',
    dietObservationsTitle: 'Diet Notes & Restrictions',
    dietNoObservations: 'No active restrictions recorded.',
    dietOfficialPlanTitle: 'Official Plan Meals',
    dietLoggedTag: 'Logged',
    dietLogMealBtn: 'Log Meal',
    dietSubToggleBtn: 'Swap food',
    dietSubCloseBtn: 'Close calculator',
    dietSubTitle: 'Equivalence Calculator',
    dietSubOriginalLabel: 'Plan food',
    dietSubGramsLabel: 'Grams',
    dietSubTargetLabel: 'Swap with',
    dietSubCalcBtn: 'Calculate equivalence',
    dietSubResultEquiv: 'Suggested equivalence:',
    dietSubApplyHint: 'To make a permanent change to your official diet, confirm it with GUTO in chat.',
    dietQuickLogTitle: 'Quick off-plan log',
    dietQuickLogPlaceholder: 'e.g. 2 scrambled eggs + whole wheat toast',
    dietQuickLogBtn: 'Log Meal',
    dietTodayLogTitle: 'Logged today',
    dietNoMealsToday: 'No meals logged today yet.',
    dietCategories: {
      cafe: 'Breakfast',
      almoco: 'Lunch',
      lanche: 'Snack',
      jantar: 'Dinner',
      pos_treino: 'Post-Workout',
    },
    arenaEyebrow: 'DUO ARENA',
    arenaTitle: 'Rhythm & Challenges',
    arenaXpLabel: 'Total XP',
    arenaStreakLabel: 'Streak',
    arenaStageLabel: 'Stage',
    arenaChallengeEyebrow: 'WEEKLY CHALLENGE',
    arenaChallengeTitle: '4 Workouts This Week',
    arenaChallengeBody: 'Validate 4 real workouts this week (Monday–Sunday) to unlock the idempotent weekly bonus.',
    arenaChallengeCompleted: 'Weekly bonus earned (+100 XP)',
    arenaChallengeReward: '+100 XP',
    arenaChallengeUnit: 'workouts this week',
    arenaLeaderboardTitle: 'Consistency Benchmark',
    arenaLeaderboardHint: 'Illustrative pace benchmark — only your real logged data counts in your reserve.',
    arenaYouBadge: 'YOUR DUO',
    arenaPactoActive: 'Pact Active',
    arenaPactoProtected: 'XP Protection Mode Active',
    arenaNextMilestoneTitle: 'Next Duo Milestone',
    arenaNextMilestoneDone: 'Maximum evolution stage reached!',
    evolveEyebrow: 'AVATAR EVOLUTION',
    evolveTitle: 'Duo Form',
    evolveCurrentStage: 'Current Stage',
    evolveProgressPrefix: 'Need',
    evolveMaxReached: 'Max form unlocked',
    evolveTapToReact: 'Tap GUTO to interact',
    evolveStagesTitle: 'Evolution Stages',
    evolveUnlocked: 'Unlocked',
    evolveLocked: 'Locked',
    evolveXpGuideTitle: 'How your real reserve grows',
    evolveXpWorkout: 'Complete today’s official mission (Workout, Hydration, or Diet): +30 XP (1x/day)',
    evolveXpMeal: 'Missed official mission without XP Protection: -20 XP',
    evolveXpCommitment: 'Initial Pact reserve (+100 XP): excluded from Weekly/Monthly Arena',
    evolveXpWater: 'Water, meals, commitments, and avatar taps: 0 extra XP',
    evolveXpWeekly: 'Stages: Baby (0) · Teen (500) · Adult (1500) · Supreme (3000)',
    journeyEyebrow: 'JOURNEY & MEMORY',
    journeyTitle: 'Living History',
    journeyTabCalendar: 'Calendar',
    journeyTabCommitments: 'Routine',
    journeyTabMemory: 'Memory',
    journeyCalendarSummary: 'Month summary',
    journeyTrainedDays: 'Validated workouts',
    journeyRestDays: 'Logged days',
    journeySelectedDay: 'Selected day',
    journeyDayValidated: 'Workout validated',
    journeyDayPartial: 'Partial workout',
    journeyDayInterrupted: 'Interrupted workout',
    journeyDayPending: 'No workout validated',
    journeyAdvanceDayBtn: 'Advance 1 day (simulate)',
    journeyCommitmentsTitle: 'Today’s Commitments',
    journeyAddCommitmentPlaceholder: 'e.g. Meeting at 2 PM or gym at 6 PM',
    journeyAddCommitmentBtn: 'Add',
    journeyNoCommitments: 'No commitments scheduled for today.',
    journeyCategoryLabels: {
      treino: 'Workout',
      trabalho: 'Work',
      pessoal: 'Personal',
      saude: 'Health',
    },
    journeyMemoryTitle: 'What GUTO knows about you',
    journeyMemoryPlaceholder: 'e.g. Peanut allergy / Prefer training at 7 AM',
    journeyMemoryAddBtn: 'Save memory',
    journeyActiveFactsTitle: 'Active Operational Facts',
    journeyCognitiveLearningsTitle: 'Consolidated Learnings',
    journeyManualMemoriesTitle: 'Duo Memories',
    journeyNoMemories: 'No memories recorded yet.',
    journeyPinLabel: 'Pin',
    journeyArchiveLabel: 'Archive',
    journeyAuditTitle: 'Recent GUTO Decisions',
    journeyNoAudit: 'No actions recorded yet.',
    settingsTitle: 'Duo Settings',
    settingsCloseAria: 'Close settings',
    settingsSectionProfile: 'Profile & Language',
    settingsLanguageLabel: 'App language',
    settingsObjectiveLabel: 'Main goal',
    settingsEnvironmentLabel: 'Training location',
    settingsSectionGoals: 'Daily Targets',
    settingsCaloriesLabel: 'Calories (kcal)',
    settingsProteinLabel: 'Protein (g)',
    settingsWaterLabel: 'Water (ml)',
    settingsSectionProtection: 'XP Protection',
    settingsProtectionTitle: 'Travel / Recovery Mode',
    settingsProtectionDesc: 'Freezes XP gains and losses while traveling or recovering, guilt-free.',
    settingsProtectionActive: 'Protection active',
    settingsProtectionInactive: 'Protection off',
    settingsSectionDrive: 'Google Drive Backup',
    settingsDriveDesc: 'Save or restore your Duo backup directly in your Google Drive account.',
    settingsDriveBackupBtn: 'Save to Drive',
    settingsDriveRestoreBtn: 'Restore from Drive',
    settingsDriveBusy: 'Syncing Drive...',
    settingsSectionExport: 'Data Portability',
    settingsExportJsonBtn: 'Export Duo JSON',
    settingsSaveBtn: 'Save changes',
    settingsSavedToast: 'Settings saved.',
    settingsNewDuoLink: 'Switch account / New invite',
  },
};

export function getPhase2Copy(language: AppLanguage): Phase2Copy {
  return PHASE2_COPY[language] ?? PHASE2_COPY['pt-BR'];
}
