// Correspondências catálogo oficial <-> biblioteca OpenGym (fundador, 2026-12-18).
//
// Auditoria de identidade exercício a exercício: nome (PT/EN/IT),
// equipamento, músculo-alvo e — nos casos duvidosos — a demonstração
// oficial do GUTO. Correspondência incerta = SEM correspondência
// (fail-closed): o exercício permanece no catálogo como está, sem
// enriquecimento e fora do pool prescritível, até existir prova.
// Os campos transferidos vivem INLINE nos registros de
// guto-exercise-catalog.ts (importedExerciseId, targetMuscle,
// primaryMuscles, secondaryMuscles, sourceCategory, machineKind,
// isometricHold, instructionsByLanguage, instructionsProvenance);
// esta tabela é a proveniência auditável da decisão de pareamento.
//
// A fonte NÃO tem campo de nível (level) em nenhum registro, nem
// force/mechanic, nem contraindicações: nível NÃO foi transferido
// (o level do catálogo segue ausente — lacuna declarada, não
// inventada) e as contraindicações continuam sendo apenas os
// avoidIfTags que o catálogo já tinha.

export interface CatalogOpenGymMatch {
  catalogId: string;
  importedId: string;
  /** Evidência conjunta que sustenta a identidade. */
  basis: string;
}

export const CATALOG_OPEN_GYM_MATCHES: CatalogOpenGymMatch[] = [
  { catalogId: "abs_obliquio", importedId: "0635", basis: "nome EN (oblique crunch) e alvo (obliques) coincidem" },
  { catalogId: "abs_obliquio_toque_calcanhar", importedId: "0006", basis: "nome EN (alternate heel touchers) descreve exatamente o movimento do vídeo" },
  { catalogId: "abs_supra_halter", importedId: "4624", basis: "único registro de crunch com halter da fonte (dumbbell crunch up); equipamento e alvo coincidem" },
  { catalogId: "abs_tesoura", importedId: "2892", basis: "descrição da fonte (cruzar as pernas no chão) = tesoura horizontal do vídeo" },
  { catalogId: "abs_tesoura_vertical", importedId: "2862", basis: "descrição da fonte (pernas elevadas trocando) = tesoura vertical do vídeo" },
  { catalogId: "afundo_halter", importedId: "0336", basis: "nome EN (dumbbell lunge); a fonte classifica o alvo como glutes — registrado" },
  { catalogId: "agachamento_halter_abaixo", importedId: "1760", basis: "os aliases nos três idiomas declaram \"goblet squat\" — mesmo registro-fonte do agachamento_halter_frente, dois vídeos do mesmo exercício" },
  { catalogId: "agachamento_halter_frente", importedId: "1760", basis: "nome EN (dumbbell goblet squat); identidade já auditada por frame na missão de correspondências" },
  { catalogId: "agachamento_isometrico_parede", importedId: "0734", basis: "nome EN (sit/wall sit) e hold coincidem" },
  { catalogId: "agachamento_livre", importedId: "3948", basis: "a fonte não tem \"bodyweight squat\"; air squat é o agachamento corporal dela" },
  { catalogId: "agachamento_smith", importedId: "0770", basis: "nome EN (smith squat) coincide" },
  { catalogId: "biceps_frontal_unilateral_polia", importedId: "4838", basis: "nome EN (cable one arm curl) e aliases do catálogo coincidem" },
  { catalogId: "biceps_maquina", importedId: "4336", basis: "nome EN (lever biceps curl), equipamento e alvo (biceps) coincidem" },
  { catalogId: "bike_academia", importedId: "2138", basis: "nome EN/equipamento (stationary bike) e demonstração coincidem; 2279 é duplicata v.4 da fonte" },
  { catalogId: "bulgaro_apoio_cadeira", importedId: "3743", basis: "nome EN literal (bulgarian split squat with chair)" },
  { catalogId: "bulgaro_halter", importedId: "2290", basis: "nome EN (dumbbell bulgarian split squat) coincide" },
  { catalogId: "burpee", importedId: "1160", basis: "nome e movimento (calisthenics, corpo inteiro) coincidem" },
  { catalogId: "cadeira_abdutora", importedId: "0597", basis: "nome EN (lever seated hip abduction) coincide" },
  { catalogId: "cadeira_adutora", importedId: "0598", basis: "nome EN (lever seated hip adduction); o machineKind da fonte diz \"hip-abduction\" — erro da fonte, vale o nome" },
  { catalogId: "cadeira_extensora", importedId: "0585", basis: "nome EN (lever leg extension) coincide" },
  { catalogId: "caminhada_esteira_inclinada", importedId: "3666", basis: "nome EN idêntico (walking on incline treadmill); o equipment \"leverage machine\" da fonte é erro dela — vale o \"esteira\" do catálogo" },
  { catalogId: "corda_naval", importedId: "0128", basis: "nome EN (battling ropes) e demonstração coincidem" },
  { catalogId: "crucifixo_inverso_maquina", importedId: "0602", basis: "nome EN (lever seated reverse fly) coincide" },
  { catalogId: "crucifixo_maquina", importedId: "1030", basis: "nome EN (lever pec deck fly) coincide" },
  { catalogId: "desenvolvimento_sentado", importedId: "0405", basis: "nome EN (dumbbell seated shoulder press) coincide" },
  { catalogId: "elevacao_frontal_anilha", importedId: "4847", basis: "único registro de elevação frontal com anilha da fonte (weighted plate front raise)" },
  { catalogId: "elevacao_frontal_sentado_barra", importedId: "3726", basis: "nome EN (barbell seated front raise) coincide" },
  { catalogId: "elevacao_lateral_halter_sentado", importedId: "0396", basis: "nome EN (dumbbell seated lateral raise) coincide — identidade própria do catálogo" },
  { catalogId: "elevacao_lateral_simultanea_sentado", importedId: "0395", basis: "v.2 do mesmo seated lateral raise na fonte; a execução bilateral é a forma padrão do exercício" },
  { catalogId: "elevacao_lateral_unilateral_banco", importedId: "0323", basis: "nome EN (dumbbell incline one arm lateral raise) coincide" },
  { catalogId: "elevacao_quadril_barra_banco", importedId: "1060", basis: "nome EN (barbell hip thrust) com banco coincide" },
  { catalogId: "elevacao_quadril_barra_solo", importedId: "1409", basis: "nome EN (barbell glute bridge) no solo — identidade própria; NÃO é a ponte corporal da KB" },
  { catalogId: "eliptico", importedId: "2141", basis: "nome EN (elliptical trainer) e demonstração coincidem" },
  { catalogId: "escada_academia", importedId: "2311", basis: "nome EN (walking on stepmill) e demonstração coincidem" },
  { catalogId: "flexao", importedId: "0662", basis: "nome EN (push-up) coincide" },
  { catalogId: "legpress_45", importedId: "0739", basis: "nome EN (sled 45° leg press) coincide" },
  { catalogId: "panturrilha_em_pe_maquina", importedId: "0605", basis: "nome EN (lever standing calf raise) coincide" },
  { catalogId: "panturrilha_sentado_maquina", importedId: "0594", basis: "nome EN (lever seated calf raise) coincide" },
  { catalogId: "paralelas_gravitron", importedId: "0019", basis: "registro kneeling assisted dip = paralela no gravitron; 0009 é a variante de peito" },
  { catalogId: "perdigueiro", importedId: "1241", basis: "nome EN (bird dog) e padrão de estabilização coincidem — identidade própria, sem relação com Pallof press" },
  { catalogId: "polichinelo", importedId: "3094", basis: "nome EN (jumping jack) e movimento coincidem" },
  { catalogId: "posterior_deitado_maquina", importedId: "0586", basis: "nome EN (lever lying leg curl) coincide" },
  { catalogId: "posterior_deitado_maquina_unilateral", importedId: "1590", basis: "nome EN (lever lying single leg curl) coincide" },
  { catalogId: "posterior_unilateral_vertical_maquina", importedId: "4347", basis: "nome EN (lever standing leg curl) coincide" },
  { catalogId: "prancha_isometrica", importedId: "0463", basis: "nome EN (front plank) e hold isométrico coincidem" },
  { catalogId: "prancha_lateral", importedId: "0715", basis: "nome EN (side plank) e hold coincidem" },
  { catalogId: "puxada_atras_maquina", importedId: "1325", basis: "nome EN (cable wide grip rear pulldown behind neck); a estação é \"maquina\" no vocabulário do catálogo, mesma classe da puxada_frente" },
  { catalogId: "puxada_frente", importedId: "0198", basis: "nome EN (cable pulldown) coincide" },
  { catalogId: "remada_alta_guiada", importedId: "0775", basis: "nome EN (smith upright row) coincide" },
  { catalogId: "remada_alta_halter", importedId: "0437", basis: "nome EN (dumbbell upright row) coincide" },
  { catalogId: "remada_baixa_polia", importedId: "0180", basis: "nome EN (cable low seated row) coincide" },
  { catalogId: "remada_frontal_cross", importedId: "5090", basis: "nome EN (cable standing row) e posição em pé coincidem" },
  { catalogId: "remada_neutra_maquina", importedId: "0588", basis: "nome EN (lever narrow grip seated row) coincide — identidade própria, sem relação com a remada de peito apoiado da KB" },
  { catalogId: "rosca_alternada", importedId: "0285", basis: "nome EN (dumbbell alternate bicep curl) coincide" },
  { catalogId: "rosca_alternada_halter_sentado", importedId: "3761", basis: "nome EN (dumbbell seated bicep curl) coincide" },
  { catalogId: "rosca_polia_corda", importedId: "0165", basis: "nome EN (cable hammer curl with rope) e aliases coincidem" },
  { catalogId: "serrote", importedId: "0292", basis: "nome EN (dumbbell one arm bent-over row) coincide" },
  { catalogId: "sobe_desce_caixote_unilateral", importedId: "9490", basis: "nome EN (step up on box) coincide" },
  { catalogId: "supino_declinado", importedId: "0033", basis: "nome EN (barbell decline bench press) coincide" },
  { catalogId: "supino_inclinado", importedId: "0047", basis: "nome EN (barbell incline bench press) coincide" },
  { catalogId: "supino_inclinado_cross_bilateral", importedId: "0169", basis: "nome EN (cable incline bench press) coincide" },
  { catalogId: "supino_inclinado_halter", importedId: "0314", basis: "nome EN (dumbbell incline bench press) coincide — identidade própria do catálogo" },
  { catalogId: "supino_reto", importedId: "0025", basis: "nome EN (barbell bench press) coincide" },
  { catalogId: "supino_reto_cross_bilateral", importedId: "0151", basis: "nome EN (cable bench press) coincide" },
  { catalogId: "supino_reto_fechado_halter", importedId: "0296", basis: "nome EN (dumbbell close-grip press); a fonte classifica o alvo como triceps — registrado, o grupo do catálogo continua peito" },
  { catalogId: "supino_reto_maquina", importedId: "0577", basis: "nome EN (lever chest press) coincide" },
  { catalogId: "triceps_barra_v_cabo", importedId: "0241", basis: "nome EN (cable pushdown v-bar) coincide" },
  { catalogId: "triceps_coice_cabo", importedId: "0860", basis: "nome EN (cable kickback) coincide" },
  { catalogId: "triceps_frances_cabo", importedId: "0194", basis: "aliases do catálogo (\"overhead cable extension\", \"french press cable\") = cable overhead triceps extension with rope" },
  { catalogId: "triceps_polia_alta", importedId: "1722", basis: "o nome do arquivo do vídeo (triceps_frences_polia_alta) e o nome IT provam extensão overhead na polia alta, não pushdown" },
  { catalogId: "triceps_testa_barra", importedId: "0060", basis: "nome EN (barbell lying triceps extension/skull crusher); o \"EZ bar\" do nome EN do catálogo é consistente com o equipamento barra" },
];

export interface CatalogWithoutOpenGymMatch {
  catalogId: string;
  /** Por que nenhuma correspondência foi aceita (fail-closed). */
  reason: string;
}

export const CATALOG_WITHOUT_OPEN_GYM_MATCH: CatalogWithoutOpenGymMatch[] = [
  { catalogId: "abs_borboleta", reason: "nenhum crunch borboleta (butterfly) existe na fonte" },
  { catalogId: "abs_canoa", reason: "a fonte só tem poses de yoga \"boat\"; hollow hold/rock é outro exercício" },
  { catalogId: "abs_infra", reason: "o nome é rótulo de foco, não exercício; a família leg-raise é disputada por dois registros do GUTO" },
  { catalogId: "abs_infra_elevacao", reason: "o nome é rótulo de foco, não exercício; a família leg-raise é disputada por dois registros do GUTO" },
  { catalogId: "abs_supra_cabo", reason: "posição (ajoelhado 0175, sentado 0212, em pé 0226) não verificável sem visão — três candidatos distintos" },
  { catalogId: "aducao_abducao_elevacao_quadril", reason: "combinação ponte+abdução; a fonte tem a ponte simples (2471), que é outro exercício" },
  { catalogId: "afundo_smith", reason: "a fonte só tem sprint/rear/curtsey no smith" },
  { catalogId: "biceps_lateral_unilateral_polia", reason: "só existe o registro genérico 4838, já pareado ao frontal unilateral" },
  { catalogId: "flexao_lateral_banco_romano", reason: "nenhum roman-chair side bend na fonte" },
  { catalogId: "panturrilha_escada", reason: "nenhum calf raise em degrau com peso corporal na fonte" },
  { catalogId: "posterior_maquina", reason: "posição (sentado 0599 x deitado 0586) não verificável sem visão; os aliases do catálogo são genéricos (\"leg curl\")" },
  { catalogId: "remada_alta_com_elevacao_halter_sentado", reason: "exercício combinado, sem registro correspondente na fonte" },
  { catalogId: "remada_cavalinho", reason: "a fonte só tem landmine unilateral (4038/4039/5034) e T-bar em máquina (0606) — nenhum é a remada T bilateral com barra ancorada do vídeo" },
  { catalogId: "rosca_martelo_alternada", reason: "só variantes incline/preacher/sentado/bola/strict/prone — nenhuma em pé alternada simples" },
  { catalogId: "rosca_unilateral_halter_sentado", reason: "só a variante com bola de estabilidade (1668) — apoio diferente do vídeo" },
  { catalogId: "supino_baixo_maquina", reason: "\"low chest press\" não existe na fonte; o decline (1300) não é \"baixo\" sem prova visual" },
  { catalogId: "triceps_coice_halter_banco", reason: "os registros da fonte (0333/0354) são em pé inclinado SEM banco; o vídeo usa apoio de banco" },
  { catalogId: "triceps_martelo_maquina", reason: "nenhum registro lever \"hammer\" identificável na fonte" },
];
