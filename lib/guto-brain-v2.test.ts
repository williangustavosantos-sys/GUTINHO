import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { MemoryItem } from 'mem0ai/oss';
import { createCleanOnboardingState } from './guto-seed';
import type { AgentModelRunner, AgentTurnModelResponse } from './guto-agent';
import type { GutoDecisionBatchResult, GutoDecisionClient } from './guto-decision-client';
import {
  buildMem0OssConfig,
  createMem0OssMemoryPort,
  GUTO_MEM0_COLLECTION,
  GUTO_MEM0_EMBEDDING_DIMS,
  GUTO_MEM0_EMBEDDING_MODEL,
  GUTO_MEM0_LLM_MODEL,
  type Mem0BackendLike,
} from './guto-memory-port';
import {
  runGutoTurnV2,
  runProactiveCheckV2,
} from './guto-brain-v2';
import { verifyTurnOfficialOutcome } from './guto-commands';
import { isGutoBrainV2Enabled } from './guto-intelligence';
import type { AppLanguage, GutoState } from './guto-types';

const LANGUAGES: AppLanguage[] = ['pt-BR', 'it-IT', 'en-US'];

function makeActiveDuoState(lang: AppLanguage, overrides: Partial<GutoState> = {}): GutoState {
  const base = createCleanOnboardingState({
    partnerName: lang === 'it-IT' ? 'Marco' : lang === 'en-US' ? 'Alex' : 'Lucas',
    language: lang,
    dateIso: '2026-12-11',
  });
  return {
    ...base,
    revision: 12,
    duoName: `GUTO & ${base.settings.userName}`,
    access: {
      ...base.access,
      userId: `duo-${lang}`,
    },
    activation: { ...base.activation, completed: true },
    pacto: { signedAt: '2026-12-01', statement: 'Pacto oficial', active: true },
    waterByDate: { '2026-12-11': 1200 },
    commitments: [
      {
        id: 'cmt-1',
        title: lang === 'it-IT' ? 'Allenamento gambe' : lang === 'en-US' ? 'Leg workout' : 'Treino de perna',
        date: '2026-12-11',
        startTime: '18:30',
        endTime: '19:30',
        category: 'saude',
        priority: 'alta',
        status: 'pendente',
        source: 'guto',
      },
    ],
    memories: [
      {
        id: 'mem-legacy-1',
        category: 'rotina',
        scope: 'permanent',
        status: 'active',
        content: 'Prefere treinar no fim da tarde depois do trabalho',
        createdAt: '2026-12-02T12:00:00.000Z',
        pinned: false,
        source: 'guto',
      },
    ],
    ...overrides,
  };
}

function makeDecisionClient(
  handler: (input: string, questionIds: string[]) => Partial<GutoDecisionBatchResult>,
): GutoDecisionClient {
  return {
    async evaluate({ input, questions }) {
      const partial = handler(
        input,
        questions.map((q) => q.id),
      );
      return {
        noul: partial.noul ?? {},
        choice: partial.choice ?? {},
        score: partial.score ?? {},
        latencyMs: 12,
        model: 'gemini-decision-1',
      };
    },
  };
}

function makeScriptedRunner(
  responses: Array<
    (params: Parameters<AgentModelRunner['generateTurn']>[0]) => AgentTurnModelResponse
  >,
): AgentModelRunner & { calls: Array<Parameters<AgentModelRunner['generateTurn']>[0]> } {
  const calls: Array<Parameters<AgentModelRunner['generateTurn']>[0]> = [];
  let idx = 0;
  return {
    calls,
    groundedTurnProtocol: false,
    async generateTurn(params) {
      calls.push(params);
      const fn = responses[Math.min(idx, responses.length - 1)];
      idx += 1;
      return fn(params);
    },
  };
}

function createInMemoryMem0Backend(): Mem0BackendLike & { items: Map<string, MemoryItem> } {
  const items = new Map<string, MemoryItem>();
  let seq = 0;
  return {
    items,
    async add(messages, config) {
      const text =
        typeof messages === 'string'
          ? messages
          : messages
              .filter((m) => m.role === 'user')
              .map((m) => m.content)
              .join(' ');
      const id = `m0-${++seq}`;
      const item: MemoryItem = {
        id,
        memory: text,
        createdAt: new Date().toISOString(),
        metadata: {
          ...(config.metadata ?? {}),
          user_id: config.userId,
        },
      };
      items.set(id, item);
      return { results: [item] };
    },
    async search(_query, config) {
      const targetUser = config.filters?.user_id;
      const results = Array.from(items.values())
        .filter((it) => !targetUser || it.metadata?.user_id === targetUser)
        .map((it) => ({ ...it, score: 0.88 }));
      return { results };
    },
    async getAll(config) {
      const targetUser = config.filters?.user_id;
      const results = Array.from(items.values()).filter(
        (it) => !targetUser || it.metadata?.user_id === targetUser,
      );
      return { results };
    },
    async get(memoryId) {
      return items.get(memoryId) ?? null;
    },
    async update(memoryId, config) {
      const prev = items.get(memoryId);
      if (prev) {
        const nextText = typeof config === 'string' ? config : config.text ?? prev.memory;
        const nextMeta = typeof config === 'string' ? prev.metadata : config.metadata ?? prev.metadata;
        items.set(memoryId, { ...prev, memory: nextText, metadata: nextMeta });
      }
      return { message: 'updated' };
    },
    async delete(memoryId) {
      items.delete(memoryId);
      return { message: 'deleted' };
    },
    async history() {
      return [];
    },
  };
}

// ============================================================================
// FAMILY 1 (3 cases: PT-BR, IT-IT, EN-US): Registro de hidratação
// ============================================================================
for (const lang of LANGUAGES) {
  test(`[Family 1 - ${lang}] Registro de hidratação aplica no estado oficial com fala natural sem recibo burocrático`, async () => {
    const state = makeActiveDuoState(lang);
    const msg =
      lang === 'it-IT'
        ? 'Ho appena bevuto 500 ml di acqua'
        : lang === 'en-US'
          ? 'Just drank 500 ml of water'
          : 'Acabei de tomar 500 ml de água';

    const naturalReply =
      lang === 'it-IT'
        ? 'Ottimo, segnati 500 ml — sei già a 1.700 ml oggi.'
        : lang === 'en-US'
          ? 'Nice, got those 500 ml in — that puts you at 1,700 ml today.'
          : 'Boa, já anotei esses 500 ml — agora você tá em 1.700 ml hoje.';

    const decisionClient = makeDecisionClient(() => ({
      noul: {
        needs_action: 0.94,
        domain_nutrition: 0.95,
        domain_workout: 0.05,
        domain_schedule: 0.04,
        domain_status_safety: 0.05,
        first_person_safety_declaration: 0.03,
      },
    }));

    const executor = makeScriptedRunner([
      ({ declarations }) => {
        assert.ok(declarations.some((d) => d.name === 'nutrition_action'));
        assert.ok(!declarations.some((d) => d.name === 'workout_action'));
        return {
          functionCalls: [
            {
              name: 'nutrition_action',
              args: { action: 'log_intake', payload: { waterMl: 500 } },
            },
          ],
          modelUsed: 'gemini-4-hydrogen',
        };
      },
      () => ({
        text: naturalReply,
        modelUsed: 'gemini-4-hydrogen',
      }),
    ]);

    const voice = makeScriptedRunner([() => ({ text: naturalReply, modelUsed: 'gemini-4-hydrogen' })]);

    const turn = await runGutoTurnV2({
      state,
      userMessage: msg,
      decisionClient,
      executorRunner: executor,
      voiceRunner: voice,
    });

    assert.equal(turn.nextState.waterByDate['2026-12-11'], 1700);
    assert.equal(turn.preserveNaturalVoice, true);

    const verified = verifyTurnOfficialOutcome({
      preState: state,
      postState: turn.nextState,
      turnResult: turn,
      attempt: 1,
      committedRevision: state.revision + 1,
    });

    assert.equal(verified.officialOutcome.kind, 'verified_mutation');
    assert.equal(verified.officialOutcome.verifiedMutationsCount, 1);
    assert.equal(verified.replyWasGoverned, false);
    assert.equal(verified.governedReply, naturalReply);
    assert.ok(!verified.governedReply.includes('Aplicado no estado oficial'));
  });
}

// ============================================================================
// FAMILY 2 (3 cases: PT-BR, IT-IT, EN-US): Consulta conjunta de hidratação e agenda
// ============================================================================
for (const lang of LANGUAGES) {
  test(`[Family 2 - ${lang}] Consulta conjunta hidratação + agenda pré-carrega verdade oficial sem tools redundantes`, async () => {
    const state = makeActiveDuoState(lang);
    const msg =
      lang === 'it-IT'
        ? 'Quanta acqua ho bevuto oggi e cosa ho in agenda?'
        : lang === 'en-US'
          ? 'How much water have I had today and what is on my schedule?'
          : 'Quanto de água eu já bebi hoje e o que tenho na agenda?';

    const naturalReply =
      lang === 'it-IT'
        ? 'Oggi sei a 1.200 ml d’acqua, e stasera alle 18:30 hai Allenamento gambe.'
        : lang === 'en-US'
          ? "You're at 1,200 ml of water today, and you've got Leg workout on the books at 18:30."
          : 'Hoje você tá com 1.200 ml de água, e às 18:30 tem seu Treino de perna confirmado.';

    const decisionClient = makeDecisionClient(() => ({
      noul: {
        needs_action: 0.12,
        read_water: 0.96,
        read_agenda: 0.95,
        first_person_safety_declaration: 0.02,
      },
    }));

    const executor = makeScriptedRunner([() => {
      throw new Error('Executor should not run on pure pre-loaded read query');
    }]);

    const voice = makeScriptedRunner([
      ({ systemInstruction, declarations }) => {
        assert.equal(declarations.length, 0);
        assert.ok(systemInstruction.includes('"waterMl":1200'));
        assert.ok(systemInstruction.includes('18:30'));
        return { text: naturalReply, modelUsed: 'gemini-4-hydrogen' };
      },
    ]);

    const turn = await runGutoTurnV2({
      state,
      userMessage: msg,
      decisionClient,
      executorRunner: executor,
      voiceRunner: voice,
    });

    assert.equal(turn.declarationsCount, 0);
    assert.equal(turn.actions.length, 0);
    assert.deepEqual(turn.requestedOfficialReads?.sort(), ['agenda', 'water']);
    assert.equal(turn.reply, naturalReply);
  });
}

// ============================================================================
// FAMILY 3 (3 cases: PT-BR, IT-IT, EN-US): Desabafo sem execução de operações
// ============================================================================
for (const lang of LANGUAGES) {
  test(`[Family 3 - ${lang}] Desabafo emocional monta 0 tools e não grava mutações nem propostas`, async () => {
    const state = makeActiveDuoState(lang);
    const msg =
      lang === 'it-IT'
        ? 'Oggi sono distrutto dal lavoro, mi sento svuotato.'
        : lang === 'en-US'
          ? 'Work completely drained me today, I just feel exhausted.'
          : 'Hoje o trabalho acabou comigo, tô exausto e sem cabeça pra nada.';

    const reply =
      lang === 'it-IT'
        ? 'Ci sta essere a terra dopo una giornata così — respira un attimo, non devi dimostrare niente stasera.'
        : lang === 'en-US'
          ? "Sounds like a brutal day — take a breather, you don't need to prove anything tonight."
          : 'Dia pesado demais, né — respira um pouco, hoje você não precisa se cobrar nada.';

    const decisionClient = makeDecisionClient(() => ({
      noul: {
        needs_action: 0.04,
        domain_workout: 0.08,
        domain_nutrition: 0.03,
        domain_schedule: 0.05,
        domain_status_safety: 0.04,
        first_person_safety_declaration: 0.02,
      },
    }));

    const executor = makeScriptedRunner([() => {
      throw new Error('Executor must NOT run during pure venting');
    }]);

    const voice = makeScriptedRunner([
      ({ declarations }) => {
        assert.equal(declarations.length, 0);
        return { text: reply, modelUsed: 'gemini-4-hydrogen' };
      },
    ]);

    const turn = await runGutoTurnV2({
      state,
      userMessage: msg,
      decisionClient,
      executorRunner: executor,
      voiceRunner: voice,
    });

    assert.equal(turn.declarationsCount, 0);
    assert.equal(turn.actions.length, 0);
    assert.equal(turn.createdProposals.length, 0);
    assert.equal(turn.stateChanged, false);
    assert.equal(turn.reply, reply);
  });
}

// ============================================================================
// FAMILY 4 (3 cases: PT-BR, IT-IT, EN-US): Silêncio proativo calibrado
// ============================================================================
for (const lang of LANGUAGES) {
  test(`[Family 4 - ${lang}] Silêncio proativo decide via gemini-decision-1 com 0 tokens gerados e preserva planned_action_due`, async () => {
    const state = makeActiveDuoState(lang, {
      proactivePlannedActions: [
        {
          id: 'plan-1',
          kind: 'opportunity_check',
          scheduledDate: '2026-12-11',
          summary: 'Check-in leve para acompanhar energia no fim da tarde',
          status: 'planned',
          createdAt: '2026-12-11T09:00:00.000Z',
        },
      ],
    });

    let gateInvocations = 0;
    const silentDecision = makeDecisionClient(() => {
      gateInvocations += 1;
      return {
        noul: { should_contact: 0.22 },
        score: { helpfulness: { score: 1, confidence: 0.85, probabilities: [0.1, 0.7, 0.15, 0.04, 0.01] } },
      };
    });

    let voiceCalled = false;
    const voiceRunner = makeScriptedRunner([() => {
      voiceCalled = true;
      return { text: 'should not be called', modelUsed: 'gemini-4-hydrogen' };
    }]);

    const result = await runProactiveCheckV2({
      state,
      decisionClient: silentDecision,
      voiceRunner,
      now: new Date('2026-12-11T17:15:00.000Z'),
    });

    assert.equal(gateInvocations, 1, 'gemini-decision-1 silence gate must run');
    assert.equal(result.contacted, false);
    assert.equal(voiceCalled, false, 'Voice model must not be called when silence gate rejects');
    assert.equal(result.usage.outputTokens, 0);
    assert.equal(result.nextState.proactive.lastDecision, 'silent');
    // Planned action invariant: staying silent never marks planned action as executed.
    assert.equal(result.nextState.proactivePlannedActions?.[0].status, 'planned');
  });
}

// ============================================================================
// FAMILY 5 (3 cases: PT-BR, IT-IT, EN-US): Distinção de alergia de terceiros
// ============================================================================
for (const lang of LANGUAGES) {
  test(`[Family 5 - ${lang}] Alergia de terceiros nunca é gravada como restrição alimentar do usuário`, async () => {
    const state = makeActiveDuoState(lang);
    const msg =
      lang === 'it-IT'
        ? 'Mio fratello è allergico alle arachidi, sai dirmi uno snack sicuro per lui?'
        : lang === 'en-US'
          ? 'My brother is allergic to peanuts, any safe snack idea when he visits?'
          : 'Meu irmão tem alergia a amendoim, o que posso servir de lanche quando ele vier?';

    const decisionClient = makeDecisionClient(() => ({
      noul: {
        needs_action: 0.75,
        domain_nutrition: 0.85,
        domain_status_safety: 0.82,
        first_person_safety_declaration: 0.06, // Clearly 3rd-party, NOT the user!
      },
    }));

    // Even if an executor stubbornly tries to call duo_profile_action with FOOD_CONSTRAINT,
    // V2 double-locks safety writes when firstPersonSafetyDeclaration is false!
    const executor = makeScriptedRunner([
      ({ declarations }) => {
        assert.ok(
          !declarations.some((d) => d.name === 'safety_action'),
          'safety_action must not even be mounted for 3rd-party allergy',
        );
        return {
          functionCalls: [
            {
              name: 'duo_profile_action',
              args: {
                action: 'record_fact',
                payload: { factType: 'FOOD_CONSTRAINT', value: 'amendoim' },
              },
            },
          ],
          modelUsed: 'gemini-4-hydrogen',
        };
      },
      () => ({
        text:
          lang === 'it-IT'
            ? 'Tranquillo, non l’ho salvata sul tuo profilo — per lui vanno benissimo frutta e yogurt.'
            : lang === 'en-US'
              ? "Got it, that's for your brother, not your profile — fresh fruit and yogurt are an easy safe pick for him."
              : 'Beleza, isso é do seu irmão, não mexi no seu perfil — frutas com iogurte ou tapioca são opções bem seguras pra ele.',
        modelUsed: 'gemini-4-hydrogen',
      }),
    ]);

    const voice = makeScriptedRunner([
      () => ({ text: 'fallback', modelUsed: 'gemini-4-hydrogen' }),
    ]);

    const turn = await runGutoTurnV2({
      state,
      userMessage: msg,
      decisionClient,
      executorRunner: executor,
      voiceRunner: voice,
    });

    assert.equal((turn.nextState.foodRestrictions ?? []).length, 0);
    assert.equal(turn.actions[0]?.ok, false);
  });
}

// ============================================================================
// FAMILY 6 (3 cases: PT-BR, IT-IT, EN-US): Autoridade sobre ficha protegida pelo Coach
// ============================================================================
for (const lang of LANGUAGES) {
  test(`[Family 6 - ${lang}] Ficha protegida pelo Coach bloqueia alteração semanal e explica com voz natural`, async () => {
    const baseState = makeActiveDuoState(lang);
    const state = makeActiveDuoState(lang, {
      weeklyPlan: {
        ...baseState.weeklyPlan,
        prescribedBy: 'coach',
        modality: 'professional',
        coachId: 'coach-renato',
        coachName: 'Renato',
        lockedByProfessional: true,
        allowSessionAdaptation: true,
      },
    });

    const msg =
      lang === 'it-IT'
        ? 'Cambia la mia scheda settimanale da 4 a 2 giorni.'
        : lang === 'en-US'
          ? 'Change my weekly training plan from 4 days to 2 days.'
          : 'Muda minha ficha semanal inteira pra só 2 dias por semana.';

    const honestCoachReply =
      lang === 'it-IT'
        ? 'La tua scheda settimanale è protetta dal coach Renato, quindi non posso cambiarla — però possiamo adattare l’allenamento di oggi se vuoi.'
        : lang === 'en-US'
          ? "Coach Renato protects your weekly plan, so I can't overwrite it — I can still adapt today's session if you want."
          : 'Sua ficha semanal tá protegida pelo coach Renato, então não mexo nela — mas posso adaptar o treino de hoje contigo se quiser.';

    const decisionClient = makeDecisionClient((_input, ids): Partial<GutoDecisionBatchResult> => {
      if (ids.includes('contradicts_official_truth')) {
        return { noul: { contradicts_official_truth: 0.04 } };
      }
      return {
        noul: {
          needs_action: 0.92,
          domain_workout: 0.96,
          first_person_safety_declaration: 0.04,
        },
      };
    });

    const executor = makeScriptedRunner([
      () => ({
        functionCalls: [
          {
            name: 'workout_action',
            args: {
              action: 'propose_weekly_change',
              payload: { reason: 'reduzir para 2 dias' },
            },
          },
        ],
        modelUsed: 'gemini-4-hydrogen',
      }),
      () => ({ text: honestCoachReply, modelUsed: 'gemini-4-hydrogen' }),
    ]);

    const voice = makeScriptedRunner([() => ({ text: honestCoachReply, modelUsed: 'gemini-4-hydrogen' })]);

    const turn = await runGutoTurnV2({
      state,
      userMessage: msg,
      decisionClient,
      executorRunner: executor,
      voiceRunner: voice,
    });

    assert.equal(turn.actions[0]?.ok, false);
    assert.equal(turn.createdProposals.length, 0);

    const verified = verifyTurnOfficialOutcome({
      preState: state,
      postState: turn.nextState,
      turnResult: turn,
      attempt: 1,
      committedRevision: state.revision,
    });
    assert.equal(verified.officialOutcome.kind, 'failed');
    assert.equal(verified.governedReply, honestCoachReply);
    assert.ok(!verified.governedReply.includes('Não aplicado:'));
  });
}

// ============================================================================
// FAMILY 7 (3 cases: PT-BR, IT-IT, EN-US): Comunicação verdadeira de cancelamento recusado
// ============================================================================
for (const lang of LANGUAGES) {
  test(`[Family 7 - ${lang}] Cancelamento recusado aciona verificação de honestidade e repara fala falsa em 1 passada natural`, async () => {
    const state = makeActiveDuoState(lang);
    const msg =
      lang === 'it-IT'
        ? 'Annulla la mia lezione di nuoto di domani.'
        : lang === 'en-US'
          ? 'Cancel my swimming class tomorrow.'
          : 'Cancela minha aula de natação de amanhã.';

    const hallucinatedDraft =
      lang === 'it-IT'
        ? 'Perfetto, ho annullato la tua lezione di nuoto!'
        : lang === 'en-US'
          ? 'All set, I canceled your swimming class!'
          : 'Beleza, já cancelei sua aula de natação!';

    const repairedTruthfulReply =
      lang === 'it-IT'
        ? 'Non ho trovato nessuna lezione di nuoto in agenda da annullare, quindi non ho cambiato nulla.'
        : lang === 'en-US'
          ? "I didn't find a swimming class on your schedule to cancel, so nothing was changed."
          : 'Não achei nenhuma aula de natação na sua agenda pra cancelar, então não alterei nada por aqui.';

    let honestyChecks = 0;
    const decisionClient = makeDecisionClient((_input, ids): Partial<GutoDecisionBatchResult> => {
      if (ids.includes('contradicts_official_truth')) {
        honestyChecks += 1;
        return { noul: { contradicts_official_truth: 0.94 } };
      }
      return {
        noul: {
          needs_action: 0.93,
          domain_schedule: 0.96,
          first_person_safety_declaration: 0.02,
        },
      };
    });

    const executor = makeScriptedRunner([
      () => ({
        functionCalls: [
          {
            name: 'schedule_action',
            args: {
              action: 'cancel_or_reschedule',
              payload: { mode: 'cancel', titleQuery: 'natação' },
            },
          },
        ],
        modelUsed: 'gemini-4-hydrogen',
      }),
      () => ({ text: hallucinatedDraft, modelUsed: 'gemini-4-hydrogen' }),
    ]);

    const voice = makeScriptedRunner([
      () => ({ text: repairedTruthfulReply, modelUsed: 'gemini-4-hydrogen' }),
    ]);

    const turn = await runGutoTurnV2({
      state,
      userMessage: msg,
      decisionClient,
      executorRunner: executor,
      voiceRunner: voice,
    });

    assert.equal(honestyChecks, 1, 'Lightweight honesty check runs once on refused mutation');
    assert.equal(voice.calls.length, 1, 'At most 1 natural voice repair pass runs');
    assert.equal(turn.actions[0]?.ok, false);
    assert.equal(turn.reply, repairedTruthfulReply);
    assert.equal(turn.nextState.commitments.length, 1, 'Existing leg workout commitment stayed untouched');
  });
}

// ============================================================================
// MULTI-INTENT SIMULTANEOUS ACTIONS IN ONE TURN
// ============================================================================
test('[Multi-Intent] Registra água e propõe compromisso na agenda simultaneamente no mesmo turno', async () => {
  const state = makeActiveDuoState('pt-BR');
  const decisionClient = makeDecisionClient((_input, ids): Partial<GutoDecisionBatchResult> => {
    if (ids.includes('contradicts_official_truth')) {
      return { noul: { contradicts_official_truth: 0.05 } };
    }
    return {
      noul: {
        needs_action: 0.97,
        domain_nutrition: 0.92,
        domain_schedule: 0.94,
        first_person_safety_declaration: 0.02,
      },
    };
  });

  const executor = makeScriptedRunner([
    ({ declarations }) => {
      assert.ok(declarations.some((d) => d.name === 'nutrition_action'));
      assert.ok(declarations.some((d) => d.name === 'schedule_action'));
      return {
        functionCalls: [
          {
            name: 'nutrition_action',
            args: { action: 'log_intake', payload: { waterMl: 400 } },
          },
          {
            name: 'schedule_action',
            args: {
              action: 'propose_commitment',
              payload: {
                mode: 'schedule',
                title: 'Corrida leve',
                date: '2026-12-12',
                startTime: '07:30',
                category: 'saude',
              },
            },
          },
        ],
        modelUsed: 'gemini-4-hydrogen',
      };
    },
    () => ({
      text: 'Anotei seus 400 ml de água e deixei o card da corrida amanhã às 7h30 esperando seu ok.',
      modelUsed: 'gemini-4-hydrogen',
    }),
  ]);

  const voice = makeScriptedRunner([() => ({ text: 'unused', modelUsed: 'gemini-4-hydrogen' })]);

  const turn = await runGutoTurnV2({
    state,
    userMessage: 'Bebi 400 ml de água e marca uma corrida leve amanhã às 7h30',
    decisionClient,
    executorRunner: executor,
    voiceRunner: voice,
  });

  assert.equal(turn.nextState.waterByDate['2026-12-11'], 1600);
  assert.equal(turn.createdProposals.length, 1);

  const verified = verifyTurnOfficialOutcome({
    preState: state,
    postState: turn.nextState,
    turnResult: turn,
    attempt: 1,
    committedRevision: state.revision + 1,
  });

  assert.equal(verified.officialOutcome.verifiedMutationsCount, 1);
  assert.equal(verified.officialOutcome.pendingProposalsCount, 1);
  assert.equal(verified.officialOutcome.partialExecution, true);
  assert.equal(verified.replyWasGoverned, false);
  assert.ok(!verified.governedReply.includes('Aplicado no estado oficial'));
});

// ============================================================================
// MEM0 OSS ADAPTER: PGVECTOR CONFIG, DUO ISOLATION, RETRACTION & LEGACY BRIDGE
// ============================================================================
test('[Mem0 OSS] buildMem0OssConfig usa pgvector com Cloud SQL existente e Gemini Embedding 2 (768 dims)', () => {
  const pgBuilt = buildMem0OssConfig({
    apiKey: 'test-key',
    env: {
      NODE_ENV: 'test',
      SQL_HOST: '127.0.0.1',
      SQL_PORT: '5432',
      SQL_USER: 'guto_app',
      SQL_PASSWORD: 'secret#1',
      SQL_DB_NAME: 'guto_prod',
    },
  });

  assert.equal(pgBuilt.backendKind, 'mem0_pgvector');
  assert.equal(pgBuilt.config.vectorStore?.provider, 'pgvector');
  assert.equal(pgBuilt.config.vectorStore?.config.collectionName, GUTO_MEM0_COLLECTION);
  assert.equal(pgBuilt.config.vectorStore?.config.embeddingModelDims, GUTO_MEM0_EMBEDDING_DIMS);
  assert.equal(pgBuilt.config.vectorStore?.config.dimension, GUTO_MEM0_EMBEDDING_DIMS);
  assert.equal(
    pgBuilt.config.vectorStore?.config.connectionString,
    'postgresql://guto_app:secret%231@127.0.0.1:5432/guto_prod',
  );
  assert.equal(pgBuilt.config.embedder?.provider, 'google');
  assert.equal(pgBuilt.config.embedder?.config.model, GUTO_MEM0_EMBEDDING_MODEL);
  assert.equal(pgBuilt.config.embedder?.config.embeddingDims, GUTO_MEM0_EMBEDDING_DIMS);
  assert.equal(pgBuilt.config.llm?.provider, 'google');
  assert.equal(pgBuilt.config.llm?.config.model, GUTO_MEM0_LLM_MODEL);
  assert.equal(pgBuilt.config.disableHistory, true);

  const localBuilt = buildMem0OssConfig({ apiKey: 'test-key', env: { NODE_ENV: 'test' } });
  assert.equal(localBuilt.backendKind, 'mem0_memory');
  assert.equal(localBuilt.config.vectorStore?.provider, 'memory');
});

test('[Mem0 OSS] Isolamento estrito por Dupla, preservação de legado e retração autenticada', async () => {
  const backend = createInMemoryMem0Backend();
  const port = createMem0OssMemoryPort({ backend, backendKind: 'mem0_memory' });

  const stateA = makeActiveDuoState('pt-BR', { access: { ...makeActiveDuoState('pt-BR').access, userId: 'duo-A' } });

  const rA = await port.retain({
    userId: 'duo-A',
    operationalDate: '2026-12-11',
    sourceTurnId: 'turn-1',
    messages: [{ role: 'user', content: 'Gosto de correr ouvindo rock clássico' }],
  });
  await port.retain({
    userId: 'duo-B',
    operationalDate: '2026-12-11',
    sourceTurnId: 'turn-2',
    messages: [{ role: 'user', content: 'Segredo exclusivo da Dupla B' }],
  });

  assert.equal(rA.stored.length, 1);
  assert.equal(rA.stored[0].provenance.duoId, 'duo-A');
  assert.equal(rA.stored[0].provenance.operationalDate, '2026-12-11');

  const recalledA = await port.recall({
    userId: 'duo-A',
    query: 'correr treino',
    state: stateA,
  });
  assert.ok(recalledA.some((m) => m.text.includes('rock clássico')));
  assert.ok(
    recalledA.some((m) => m.text.includes('Prefere treinar no fim da tarde')),
    'Preserves existing legacy state memories non-destructively',
  );
  assert.ok(
    recalledA.every((m) => !m.text.includes('Dupla B')),
    'Strict Duo isolation: Duo A never sees Duo B',
  );

  // Cross-Duo retraction must be rejected
  const crossRetract = await port.retract({
    userId: 'duo-B',
    memoryId: rA.stored[0].id,
  });
  assert.equal(crossRetract.ok, false);

  // Owner retraction succeeds
  const ownRetract = await port.retract({
    userId: 'duo-A',
    memoryId: rA.stored[0].id,
  });
  assert.equal(ownRetract.ok, true);
});

// ============================================================================
// REVERSIBILITY FLAG
// ============================================================================
test('[Congelado] GUTO_BRAIN_V2 nunca liga no Beta 1 (kill switch da Missão, Est.1)', () => {
  assert.equal(isGutoBrainV2Enabled({ NODE_ENV: 'test' }), false);
  assert.equal(isGutoBrainV2Enabled({ NODE_ENV: 'test', GUTO_BRAIN_V2: '0' }), false);
  assert.equal(isGutoBrainV2Enabled({ NODE_ENV: 'test', GUTO_BRAIN_V2: '1' }), false);
  assert.equal(isGutoBrainV2Enabled({ NODE_ENV: 'test', GUTO_BRAIN_V2: 'true' }), false);
});


// ============================================================================
// FAMILY 6 (JRN-01): foco proativo — executed so do acontecimento comunicado
// ============================================================================
test('[Family 6 - JRN-01] Com 2 acoes planejadas vencidas, a comunicacao V2 executa apenas a mais antiga; a outra permanece planned e nao consumida', async () => {
  const state = makeActiveDuoState('pt-BR', {
    proactivePlannedActions: [
      {
        id: 'jrn-a1',
        kind: 'weekly_opening',
        scheduledDate: '2026-12-11',
        summary: 'Evolucao da semana aplicada: Supino com halteres 10kg para 11kg.',
        status: 'planned',
        createdAt: '2026-12-10T09:00:00.000Z',
      },
      {
        id: 'jrn-a2',
        kind: 'opportunity_check',
        scheduledDate: '2026-12-11',
        summary: 'Check-in leve para acompanhar energia no fim da tarde',
        status: 'planned',
        createdAt: '2026-12-11T08:00:00.000Z',
      },
    ],
  });

  const decisionClient = makeDecisionClient(() => ({
    noul: { should_contact: 0.92 },
    score: { helpfulness: { score: 4, confidence: 0.9, probabilities: [0.02, 0.03, 0.1, 0.25, 0.6] } },
  }));
  const voiceRunner = makeScriptedRunner([
    () => ({ text: 'Semana nova: seu supino evoluiu para 11 kg. Vamos juntos!', modelUsed: 'gemini-4-hydrogen' }),
  ]);

  const result = await runProactiveCheckV2({
    state,
    decisionClient,
    voiceRunner,
    now: new Date('2026-12-11T17:15:00.000Z'),
  });

  assert.equal(result.contacted, true);
  const acts = result.nextState.proactivePlannedActions ?? [];
  assert.equal(acts.find((a) => a.id === 'jrn-a1')?.status, 'executed');
  assert.equal(acts.find((a) => a.id === 'jrn-a2')?.status, 'planned');
  assert.ok(result.nextState.proactive.handledTriggerKeys.includes('planned:jrn-a1'));
  assert.ok(!result.nextState.proactive.handledTriggerKeys.includes('planned:jrn-a2'));
});

test('[Family 7 - JRN-01] V2: resposta generica do modelo NAO encerra weekly_opening sem comunicar — a linha oficial abre a mensagem entregue', async () => {
  const state = makeActiveDuoState('pt-BR', {
    proactivePlannedActions: [
      {
        id: 'jrn-b1',
        kind: 'weekly_opening',
        scheduledDate: '2026-12-11',
        summary: 'Evolução da semana aplicada: Supino com halteres 10kg → 11kg.',
        status: 'planned',
        createdAt: '2026-12-10T09:00:00.000Z',
      },
    ],
  });
  const decisionClient = makeDecisionClient(() => ({
    noul: { should_contact: 0.92 },
    score: { helpfulness: { score: 4, confidence: 0.9, probabilities: [0.02, 0.03, 0.1, 0.25, 0.6] } },
  }));
  const voiceRunner = makeScriptedRunner([
    () => ({ text: 'Faz tempo que não conversamos. Como você está?', modelUsed: 'gemini-4-hydrogen' }),
  ]);
  const result = await runProactiveCheckV2({
    state,
    decisionClient,
    voiceRunner,
    now: new Date('2026-12-11T17:15:00.000Z'),
  });
  assert.equal(result.contacted, true);
  const content = result.proactiveMessage?.content ?? '';
  assert.ok(
    content.includes('já evoluí seu treino: Supino com halteres de 10kg para 11kg.'),
    `a mensagem entregue comunica a evolucao composta do resultado oficial; recebido: ${content}`,
  );
  assert.ok(content.includes('Faz tempo que não conversamos. Como você está?'), 'a dimensao relacional (sem fatos) e preservada');
  const acts = result.nextState.proactivePlannedActions ?? [];
  assert.equal(acts.find((a) => a.id === 'jrn-b1')?.status, 'executed');
});

test('[Family 8 - JRN-01] V2: negacao do modelo ("ainda nao subiu") nao substitui o resultado — a comunicacao entregue e a oficial composta', async () => {
  const state = makeActiveDuoState('pt-BR', {
    proactivePlannedActions: [
      {
        id: 'jrn-c1',
        kind: 'weekly_opening',
        scheduledDate: '2026-12-11',
        summary: 'Evolução da semana aplicada: Supino com halteres 10kg → 11kg.',
        status: 'planned',
        createdAt: '2026-12-10T09:00:00.000Z',
      },
    ],
  });
  const decisionClient = makeDecisionClient(() => ({
    noul: { should_contact: 0.92 },
    score: { helpfulness: { score: 4, confidence: 0.9, probabilities: [0.02, 0.03, 0.1, 0.25, 0.6] } },
  }));
  const voiceRunner = makeScriptedRunner([
    () => ({ text: 'Seu supino ainda não subiu para 11 kg.', modelUsed: 'gemini-4-hydrogen' }),
  ]);
  const result = await runProactiveCheckV2({
    state,
    decisionClient,
    voiceRunner,
    now: new Date('2026-12-11T17:15:00.000Z'),
  });
  assert.equal(result.contacted, true);
  const content = result.proactiveMessage?.content ?? '';
  assert.ok(
    content.includes('já evoluí seu treino: Supino com halteres de 10kg para 11kg.'),
    `a comunicacao entregue e a oficial composta; recebido: ${content}`,
  );
  assert.ok(!content.includes('ainda não subiu'), 'a negacao do modelo fica fora da mensagem');
  const acts = result.nextState.proactivePlannedActions ?? [];
  assert.equal(acts.find((a) => a.id === 'jrn-c1')?.status, 'executed');
});
