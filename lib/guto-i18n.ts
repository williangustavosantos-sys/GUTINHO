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
    holdPrompt: 'Pressione e segure o ícone por 1,3 segundos.',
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
    holdPrompt: 'Tieni premuto l’icona per 1,3 secondi.',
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
    holdPrompt: 'Press and hold the icon for 1.3 seconds.',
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
