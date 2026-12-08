import test from 'node:test';
import assert from 'node:assert/strict';
import { createInitialGutoState } from './guto-seed';
import { resolveTurnSourceSpan } from './guto-turn-intents';
import { evaluateDietPlanSafetyStatus } from './guto-engine';
import { executeGutoCapabilityAsync } from './guto-capabilities';
import { runGutoTurn } from './guto-agent';
import { buildOfficialFoodPendingClarificationReply, verifyTurnOfficialOutcome } from './guto-commands';

const date = '2026-12-08';
const setup = () => {
  const s = createInitialGutoState(date);
  return { ...s, xpTotal: 140, waterByDate: { [date]: 430 }, meals: [], memories: [], proposals: [],
    safetyReadiness: { physical: 'confirmed', food: 'confirmed' } as const,
    foodSafetyVersion: 4, foodRestrictions: [], operationalFacts: [] };
};

test('SourceSpan: code-point offsets, exact quote, invalid and ambiguous ranges', () => {
  const s = '🧭 Tenho alergia a ovo. Diga se o treino está pausado.';
  const q = 'Tenho alergia a ovo.';
  assert.deepEqual(resolveTurnSourceSpan(s, { quote: q, start: 2, end: 2 + Array.from(q).length }),
    { quote: q, start: 2, end: 2 + Array.from(q).length });
  assert.equal(resolveTurnSourceSpan(s, { quote: q, start: 3, end: 3 + q.length }), null);
  assert.equal(resolveTurnSourceSpan(s, { quote: q.toUpperCase() }), null);
  assert.equal(resolveTurnSourceSpan(`${q} ${q}`, { quote: q }), null);
});

test('Anchored allergy protects an existing menu even before acceptance, independently of a training question', async () => {
  const s = setup();
  const message = 'Tenho alergia a ovo. Diga se o treino está pausado.';
  const res = await executeGutoCapabilityAsync(s, 'record_operational_fact', {
    factType: 'FOOD_CONSTRAINT', canonicalKey: 'leite', summary: 'Alergia a leite.',
    assertion: 'self_asserted', sourceSpan: { quote: 'Tenho alergia a ovo.' },
  }, { userMessage: message, sourceTurnId: 'case-egg', requireFactEvidence: true });
  assert.equal(res.result.ok, true, res.result.error);
  assert.ok(res.nextState.foodRestrictions?.some((x) => x.normalizedTarget === 'ovo'));
  assert.ok(!res.nextState.foodRestrictions?.some((x) => x.normalizedTarget === 'leite'));
  assert.equal(res.nextState.safetyReadiness?.food, 'pending_confirmation');
  assert.equal(res.nextState.foodSafetyVersion, 5);
  assert.equal(evaluateDietPlanSafetyStatus(res.nextState).suspended, true);
  assert.ok(res.nextState.operationalFacts?.some((f) => (f.value.sourceSpan as { turnId?: string } | undefined)?.turnId === 'case-egg'));
});

test('Third party, unsupported quote, and cross-domain correction do not alter operational facts', async () => {
  const s = setup();
  const message = 'Tenho alergia a ovo; a minha irmã tem alergia a leite.';
  const runtime = { userMessage: message, requireFactEvidence: true };
  const common = { factType: 'FOOD_CONSTRAINT', summary: 'leite' };
  const thirdParty = await executeGutoCapabilityAsync(s, 'record_operational_fact',
    { ...common, assertion: 'other', sourceSpan: { quote: 'a minha irmã tem alergia a leite.' } }, runtime);
  assert.equal(thirdParty.nextState, s);
  const invented = await executeGutoCapabilityAsync(s, 'record_operational_fact',
    { ...common, assertion: 'self_asserted', sourceSpan: { quote: 'Tenho alergia a leite.' } }, runtime);
  assert.equal(invented.result.ok, false);
  assert.equal(invented.nextState, s);
  const unsupported = await executeGutoCapabilityAsync(s, 'record_operational_fact',
    { ...common, assertion: 'self_corrected', resolveOnly: true, supersedesFactId: 'wrong',
      sourceSpan: { quote: 'Tenho alergia a ovo' } }, runtime);
  assert.equal(unsupported.result.ok, false);
  assert.equal(unsupported.nextState, s);
});

test('Coverage and cancellation in a single round render confirmed water/agenda from final state', async () => {
  const prior = setup();
  const s = { ...prior, commitments: [
    { id: 'b', title: 'Independente', date: '2026-12-10', startTime: '19:00', endTime: '20:00', status: 'pendente', source: 'manual', category: 'pessoal', priority: 'media' },
    { id: 'a', title: 'Ateliê', date: '2026-12-09', startTime: '16:00', endTime: '17:00', status: 'pendente', source: 'manual', category: 'pessoal', priority: 'media' },
  ] as typeof prior.commitments, proposals: [{ id: 'planned', type: 'schedule_commitment', title: 'Oficina', summary: 'Oficina', impactDetail: '', status: 'pending', createdAt: date + 'T00:00:00Z', payload: { title: 'Oficina' } }] as typeof prior.proposals };
  const calls = [
    { id: 'c1', name: 'declare_turn_coverage', args: { reads: ['water', 'next_commitment'], dialogue: 'Quer comparar horários depois?', readyToRender: true } },
    { id: 'c2', name: 'resolve_pending_proposal', args: { proposalId: 'planned', resolution: 'cancel' } },
  ];
  let rounds = 0;
  const t = await runGutoTurn({ state: s, clientTurnId: 'mixed-coverage', userMessage: 'Descarte a Oficina e diga a água e o próximo compromisso.',
    modelRunner: { groundedTurnProtocol: true, async generateTurn({ declarations }) {
      rounds++;
      assert.ok(declarations.some((x) => x.name === 'declare_turn_coverage'));
      return { functionCalls: calls, modelContent: { role: 'model', parts: calls.map((functionCall) => ({ functionCall })) } };
    } },
  });
  const v = verifyTurnOfficialOutcome({ preState: s, postState: t.nextState, turnResult: t, attempt: 1, committedRevision: 2 });
  assert.equal(rounds, 1);
  assert.equal(t.nextState.proposals[0].status, 'rejected');
  assert.match(v.governedReply, /Oficina/);
  assert.match(v.governedReply, /430 ml/);
  assert.match(v.governedReply, /Ateliê.*16:00/);
  assert.doesNotMatch(v.governedReply, /Independente/);
  assert.doesNotMatch(v.governedReply, /Quer comparar horários/);
  assert.equal(v.officialOutcome.verifiedMutationsCount, 1);
});

test('Official daily XP and total XP are different views of the same state', () => {
  const s = { ...setup(), xpByDate: { [date]: 30 } };
  const v = verifyTurnOfficialOutcome({ preState: s, postState: s, attempt: 1, committedRevision: 2,
    turnResult: { reply: 'Hoje você ganhou 140 XP', groundedTurnProtocol: true, requestedOfficialReads: ['xp_today', 'xp'],
      nextState: s, actions: [], createdProposals: [], modelsUsed: ['controlled'], latencyMs: 0 },
  });
  assert.equal(v.governedReply, 'Saldo: 140 XP. Hoje: 30 XP.');
});

test('model supplies literal evidence only: server computes Unicode offsets and permits food card, not a workout question', async () => {
  const s = setup();
  const quote = 'Sono allergica al sesamo.';
  const userMessage = '🧭 ' + quote + ' Mia sorella non tollera il latte. L’allenamento è sospeso?';
  const runtime = { userMessage, sourceTurnId: 'alive-it', requireFactEvidence: true };
  const { nextState, result } = await executeGutoCapabilityAsync(s, 'record_operational_fact', {
    factType: 'FOOD_CONSTRAINT', assertion: 'self_asserted', evidenceQuote: quote,
  }, runtime);
  assert.equal(result.ok, true, result.error);
  assert.equal(evaluateDietPlanSafetyStatus(nextState).suspended, true);
  assert.ok(nextState.foodRestrictions?.some((x) => x.normalizedTarget === 'gergelim'));
  assert.ok(nextState.operationalFacts?.some((f) => (f.value.sourceSpan as { start?: number } | undefined)?.start === 2));
  const physical = await executeGutoCapabilityAsync(nextState, 'propose_safety_readiness_confirmation', {
    domain:'physical', declarationKind:'restrictions_declared', summary:'Reconfirmar treino', evidenceQuote:'L’allenamento è sospeso?',
  }, runtime);
  assert.equal(physical.result.ok, false);
  assert.equal(physical.nextState, nextState);
  const food = await executeGutoCapabilityAsync(nextState, 'propose_safety_readiness_confirmation', {
    domain:'food', declarationKind:'restrictions_declared', summary:'Confirmar reação alimentar', evidenceQuote:quote,
  }, runtime);
  assert.equal(food.result.ok, true, food.result.error);
  assert.equal(food.result.proposalCreated?.basedOnFoodVersion, nextState.foodSafetyVersion);
});

test('own possible risk suspends food without confirmed facts; third party and bogus quote do not', async () => {
  const s = setup();
  const quote = 'Talvez eu seja alérgica ao ovo.';
  const third = 'Minha irmã tem alergia a leite.';
  const runtime = { requireFactEvidence: true, userMessage: quote + ' ' + third };
  for (const [assertion, evidenceQuote] of [['other', third], ['self_possible', 'Tenho alergia a leite.']]) {
    const invalid = await executeGutoCapabilityAsync(s, 'record_operational_fact', {
      factType: 'FOOD_CONSTRAINT', assertion, evidenceQuote,
    }, runtime);
    assert.equal(invalid.nextState, s);
  }
  const valid = await executeGutoCapabilityAsync(s, 'record_operational_fact', {
    factType: 'FOOD_CONSTRAINT', assertion: 'self_possible', evidenceQuote: quote,
  }, runtime);
  assert.equal(valid.result.ok, true, valid.result.error);
  assert.ok(valid.nextState.foodRestrictions?.some((f) => f.status === 'pending_clarification' && f.protectiveSafetyHold));
  assert.ok(!valid.nextState.operationalFacts?.some((f) => f.factType === 'FOOD_CONSTRAINT'));
  assert.equal(evaluateDietPlanSafetyStatus(valid.nextState).suspended, true);
  assert.equal(valid.nextState.safetyReadiness?.physical, 'confirmed');
  assert.equal(valid.nextState.foodSafetyVersion, 5);
});

test('an apparent correction cannot target nonexistent official food or a name supplied by the model', async () => {
  const s = setup();
  const quote = 'My sister is allergic to dairy, not me.';
  const r = await executeGutoCapabilityAsync(s, 'resolve_food_restriction', {
    assertion:'self_corrected', evidenceQuote:quote, rawOrId:'lactose', resolution:'remove',
  }, {userMessage:quote, requireFactEvidence:true});
  assert.equal(r.nextState,s);
  assert.equal(r.result.ok,false);
});

test('a verified food admission gets a versioned card and a rejected side action cannot reappear in dialogue', async () => {
  const s = setup();
  const quote = 'Tenho alergia a ovo';
  const userMessage = quote + '; o leite incomoda meu irmão. O treino é hoje?';
  const actions = [
    { id: 'record', name:'record_operational_fact', args:{factType:'FOOD_CONSTRAINT', assertion:'self_asserted', evidenceQuote:quote} },
    { id: 'wrong', name:'resolve_food_restriction', args:{rawOrId:'lactose', resolution:'remove'} },
    { id: 'workout', name: 'get_workout_context', args: {} },
    { id: 'read', name:'declare_turn_coverage', args:{reads:[], readyToRender:true, dialogue:'Apaguei lactose da sua dieta.'} },
  ];
  let rounds = 0;
  const t = await runGutoTurn({state:s, userMessage, clientTurnId:'test-automatic-card',
    modelRunner:{groundedTurnProtocol:true, async generateTurn(){
      rounds++;
      return { functionCalls:actions, modelContent:{role:'model', parts:actions.map((functionCall)=>({functionCall}))} };
    }},
  });
  const result = verifyTurnOfficialOutcome({preState:s,postState:t.nextState,turnResult:t,attempt:1,committedRevision:2});
  assert.equal(rounds,1);
  const card = t.createdProposals.find((p) => p.payload.domain === 'food');
  assert.ok(card);
  assert.equal(card.basedOnFoodVersion,t.nextState.foodSafetyVersion);
  assert.equal(result.officialOutcome.pendingProposalReceipts?.[0]?.id,card.id);
  assert.doesNotMatch(result.governedReply,/Apaguei lactose/);
  assert.equal(evaluateDietPlanSafetyStatus(t.nextState).suspended,true);
});

test('a quoted correction without a target and a preference with a health conflict cannot create a new allergy', async () => {
  const s = setup();
  const quote = 'Peanut allergy is my flatmate’s, not mine.';
  const runtime = { requireFactEvidence: true, userMessage: quote };
  for (const assertion of ['self_corrected','self_asserted']) {
    const r = await executeGutoCapabilityAsync(s, 'record_operational_fact', {
      factType:'FOOD_EXCLUSION', assertion, evidenceQuote:quote,
    }, runtime);
    assert.equal(r.nextState,s);
    assert.equal(r.result.ok,false);
    assert.equal(evaluateDietPlanSafetyStatus(r.nextState).suspended,false);
  }
});

test('a workout status read cannot deny an independently verified provisional food hold', async () => {
  const s = setup();
  const quote = 'Talvez eu seja alérgica ao ovo.';
  const userMessage = quote + ' Como ficou o treino de hoje?';
  const calls = [
    { id:'possible', name:'record_operational_fact', args:{factType:'FOOD_CONSTRAINT', assertion:'self_possible', evidenceQuote:quote} },
    { id: 'workout', name: 'get_workout_context', args: {} },
    { id:'read', name:'declare_turn_coverage', args:{reads:[], readyToRender:true} },
  ];
  const t = await runGutoTurn({state:s, userMessage, clientTurnId:'test-provisional-with-workout',
    modelRunner:{groundedTurnProtocol:true, async generateTurn() {
      return {functionCalls:calls, modelContent:{role:'model', parts:calls.map((functionCall)=>({functionCall}))}};
    }},
  });
  const v = verifyTurnOfficialOutcome({
    preState:s,postState:t.nextState,turnResult:{...t,reply:'Sobre o treino de hoje, supino reto com barra: estava pausado.'},
    attempt:1,committedRevision:2,
  });
  assert.equal(v.officialOutcome.verifiedMutationsCount,1);
  assert.doesNotMatch(v.governedReply,/Nada foi alterado/i);
  assert.match(v.governedReply,/penden|prote|bloqueio/iu);
  assert.equal(evaluateDietPlanSafetyStatus(t.nextState).suspended,true);
});

test('a post-commit hydration result cannot be contradicted by either draft channel', () => {
  const s = setup();
  const common = { groundedTurnProtocol: true, nextState: s, actions: [], createdProposals: [], modelsUsed: ['controlled'], latencyMs: 0,
    reply: 'Você já bebeu 900 ml.' };
  for (const turnResult of [common, { ...common, requestedOfficialReads: ['water' as const],
      contextualDialogue: 'Você já bebeu 900 ml.' }]) {
    const v = verifyTurnOfficialOutcome({ preState: s, postState: s, attempt: 1, committedRevision: 2,
      turnResult });
    assert.doesNotMatch(v.governedReply, /900/);
    assert.equal(v.replyWasGoverned, true);
    if ('requestedOfficialReads' in turnResult) assert.match(v.governedReply, /430 ml/);
  }
});

test('a literal nested utterance does not acquire ownership from the model label', async () => {
  const s = setup();
  for (const [userMessage, evidenceQuote, assertion] of [
    ['A colega da portaria contou: “Tenho alergia a ovo.” Qual é o treino?', 'Tenho alergia a ovo.', 'self_asserted'],
    ['Valentina mi ha scritto: «Forse sono allergica al sesamo.»', 'Forse sono allergica al sesamo.', 'self_possible'],
    ['The neighbour told me: I might be allergic to peanuts.', 'I might be allergic to peanuts.', 'self_possible'],
    ['My sister might be allergic to milk.', 'My sister might be allergic to milk.', 'self_possible'],
  ]) {
    const r = await executeGutoCapabilityAsync(s, 'record_operational_fact', { factType: 'FOOD_CONSTRAINT', evidenceQuote, assertion },
      { userMessage, requireFactEvidence: true });
    assert.equal(r.nextState, s, userMessage);
    assert.equal(evaluateDietPlanSafetyStatus(r.nextState).suspended, false);
  }
});

test('ordinary exercise preferences do not become physical conditions or resolve them', async () => {
  const s = setup();
  for (const evidenceQuote of ['Prefiro treinar com halteres.', 'Preferisco usare la cyclette.', 'I prefer walking to running.']) {
    const r = await executeGutoCapabilityAsync(s, 'record_operational_fact', { factType:'PHYSICAL_CONSTRAINT', evidenceQuote, assertion:'self_asserted' },
      { userMessage:evidenceQuote, requireFactEvidence:true });
    assert.equal(r.nextState, s);
  }
});

test('calibration and a bounded historical journey are direct projections of the official state', async () => {
  const prior = setup();
  const s = { ...prior, activation: {...prior.activation, calibration:{...prior.activation.calibration, city: 'Verona', weightKg: 83}},
    xpByDate: {'2026-12-06': 30, '2026-12-07': -20},
    validatedWorkoutDates: ['2026-12-06'] };
  const calls = [{ name: 'declare_turn_coverage', args:{reads:['calibration', 'journey'], date:'2026-12-06', readyToRender:true} }];
  const t = await runGutoTurn({state:s, userMessage:'Qual o peso da calibragem e o que consta no Percurso do dia 6?',
    modelRunner:{groundedTurnProtocol:true,async generateTurn(){
      return {functionCalls:calls,modelContent:{role:'model',parts:calls.map((functionCall)=>({functionCall}))}};
    }}});
  const v = verifyTurnOfficialOutcome({preState:s,postState:t.nextState,turnResult:t,attempt:1,committedRevision:2});
  assert.match(v.governedReply,/83 kg/);
  assert.match(v.governedReply,/Verona/);
  assert.match(v.governedReply,/2026-12-06.*30 XP/);
  assert.doesNotMatch(v.governedReply,/2026-12-07|−20 XP/);
});

test('Percurso separates a validated day from the exercises explicitly logged for that date', async () => {
  const active = setup();
  const olderDate = '2026-12-05';
  const queriedDate = '2026-12-06';
  const record = { id: 'wh-earlier', date: queriedDate, title: 'Sessão de sábado', status: 'concluido' as const,
    durationMin: 33, baseDurationMin: 40, adapted: true, completedSets: 2, totalSets: 5, tonnageKg: 288 };
  const oneSet = { setNumber: 1, loadKg: 24, reps: 12, completed: true, techniqueType: 'STRAIGHT_SET' as const };
  const feedback = { date: queriedDate, exerciseId: 'row-logged', exerciseName: 'Remada no cabo',
    repRangeLow: 8, repRangeHigh: 12, difficulty: 'BOA' as const, cause: null, pain: false };
  const state = { ...active, workoutHistory: [record], validatedWorkoutDates: [olderDate, queriedDate],
    exerciseFeedbackHistory: [
      { ...feedback, sets: [{ ...oneSet, loadKg: 19 }] },
      { ...feedback, sets: [oneSet, { ...oneSet, setNumber: 2, reps: 10, loadKg: 26, completed: false }] },
      { ...feedback, date, exerciseId: 'current-ex', exerciseName: 'Exercício de hoje', sets: [oneSet] },
    ] };
  const run = async (userMessage: string, wantedDate: string, workoutDetails: boolean) => {
    const calls = [{ name: 'get_workout_history', args: { on: wantedDate, includeDetails: workoutDetails } }];
    const t = await runGutoTurn({ state, userMessage, modelRunner: {
      groundedTurnProtocol: true, async generateTurn() {
        return { functionCalls: calls, modelContent: { role: 'model', parts: calls.map((functionCall) => ({ functionCall })) } };
      },
    } });
    return verifyTurnOfficialOutcome({ preState: state, postState: t.nextState, turnResult: t, attempt: 1, committedRevision: 2 });
  };

  const validated = await run('Eu treinei no dia 6?', queriedDate, false);
  assert.match(validated.governedReply, /2026-12-06 · treino validado/);
  assert.doesNotMatch(validated.governedReply, /Remada|Séries registradas/);
  const details = await run('O que fiz no treino do dia 6?', queriedDate, true);
  assert.match(details.governedReply, /Sessão de sábado.*Séries registradas: Remada no cabo \(12 × 24 kg\)/u);
  assert.doesNotMatch(details.governedReply, /19 kg|26 kg|Exercício de hoje/);
  const legacy = await run('O que eu treinei no dia 5?', olderDate, true);
  assert.match(legacy.governedReply, /treino validado.*Detalhes dos exercícios não registrados/);
  assert.doesNotMatch(legacy.governedReply, /Remada|Exercício de hoje/);
});

test('grounded mixed turn publishes reviewed empathy alongside official water, never the contradictory draft', async () => {
  const state = { ...setup(), messages: [{ id:'prior', role:'guto' as const, content:'Seu supino está na ficha.', timestamp:date }] };
  const safe = 'Que dia pesado. Quer me contar o que aconteceu?';
  const calls = [{ name: 'declare_turn_coverage', args:{reads:['water'],dialogue:safe + ' Você tomou 900 ml.',readyToRender:true} }];
  const t = await runGutoTurn({state, userMessage:'O dia foi pesado. Quanto de água consta?',
    modelRunner:{groundedTurnProtocol:true, async generateTurn(){
      return {functionCalls:calls,modelContent:{role:'model',parts:calls.map((functionCall)=>({functionCall}))}};
    }, async reviewContextualDialogue({fragments}) {
      assert.deepEqual(fragments, ['Que dia pesado.', 'Quer me contar o que aconteceu?', 'Você tomou 900 ml.']);
      return {text:'{"keep":[0,1],"reads":["water"]}'};
    }},
  });
  const v=verifyTurnOfficialOutcome({preState:state,postState:t.nextState,turnResult:t,attempt:1,committedRevision:2});
  assert.equal(v.officialOutcome.kind,'read_only');
  assert.match(v.governedReply,/430 ml/);
  assert.ok(v.governedReply.includes(safe));
  assert.doesNotMatch(v.governedReply,/900|alteração|treino/);
  assert.doesNotMatch(v.officialOutcome.officialConfirmationLine ?? '',/dia pesado/);
});

test('grounded conversation can be purely relational after a workout, without creating a failed action', async () => {
  const state = { ...setup(), messages: [{ id:'prior', role:'guto' as const, content:'Seu supino está na ficha.', timestamp:date }] };
  const dialogue='Ci sono. Ti va di raccontarmi com’è andata?';
  const t=await runGutoTurn({state,userMessage:'Vorrei solo parlare.',
    modelRunner:{groundedTurnProtocol:true,async generateTurn(){return {text:dialogue};},
      async reviewContextualDialogue(){return {text:'{"keep":[0,1],"reads":[]}'};}}});
  const v=verifyTurnOfficialOutcome({preState:state,postState:t.nextState,turnResult:t,attempt:1,committedRevision:2});
  assert.equal(v.governedReply,dialogue);
  assert.equal(v.officialOutcome.kind,'read_only');
  assert.deepEqual(v.officialOutcome.actionReceipts,[]);
});

test('dated workout read routes to Percurso and an actual request without execution is not a receipt', async () => {
  const state={...setup(),validatedWorkoutDates:['2026-12-06']};
  const calls=[
    {name:'get_workout_history',args:{on:'2026-12-06', includeDetails:true}},
    {name:'declare_turn_coverage',args:{reads:['water'],workoutChangeRequested:true,readyToRender:true}},
  ];
  const t=await runGutoTurn({state,userMessage:'Treinei dia seis? E queria que mudasse minha sessão de hoje.',
    modelRunner:{groundedTurnProtocol:true,async generateTurn(){return {functionCalls:calls,
      modelContent:{role:'model',parts:calls.map((functionCall)=>({functionCall}))}};}}});
  const v=verifyTurnOfficialOutcome({preState:state,postState:t.nextState,turnResult:t,attempt:1,committedRevision:2});
  assert.deepEqual(new Set(v.officialOutcome.requestedOfficialReads), new Set(['water','workout_history']));
  assert.match(v.governedReply,/2026-12-06 · treino validado/);
  assert.doesNotMatch(v.governedReply,/Sessão oficial de hoje/);
  assert.equal(v.officialOutcome.kind,'unknown');
  assert.equal(v.officialOutcome.verifiedMutationsCount,0);
});

test('bad or unavailable dialogue review never suppresses verified readback or releases raw prose', async () => {
  const state=setup();
  const calls=[{name:'declare_turn_coverage',args:{reads:['water'],dialogue:'Já foram 900 ml.',readyToRender:true}}];
  for(const response of ['[3]','["0"]','not-json','!throw']) {
    const t=await runGutoTurn({state,userMessage:'Quanta água?',
      modelRunner:{groundedTurnProtocol:true,async generateTurn(){return {functionCalls:calls,
        modelContent:{role:'model',parts:calls.map((functionCall)=>({functionCall}))}};},
        async reviewContextualDialogue(){if(response==='!throw') throw new Error('unavailable'); return {text:response};}}});
    const v=verifyTurnOfficialOutcome({preState:state,postState:t.nextState,turnResult:t,attempt:1,committedRevision:2});
    assert.equal(v.officialOutcome.kind,'read_only');
    assert.match(v.governedReply,/430 ml/);
    assert.doesNotMatch(v.governedReply,/900/);
  }
});

test('reply coverage restores an omitted water read but ignores removed training enum values', async () => {
  const state=setup();
  for (const mixed of [false,true]) {
    const calls=[{name:'declare_turn_coverage',args:{reads:['week'],dialogue:'Quer conversar sobre o que te cansou?',readyToRender:true}}];
    const t=await runGutoTurn({state,userMessage:mixed?'Estou sem energia. Quanta água consta?':'Estou sem energia, só queria conversar.',
      modelRunner:{groundedTurnProtocol:true,async generateTurn(){return {functionCalls:calls,
        modelContent:{role:'model',parts:calls.map((functionCall)=>({functionCall}))}};},
        async reviewContextualDialogue(input) {
          assert.deepEqual(input.proposedReads,[]);
          return {text:JSON.stringify({keep:[0],reads:mixed?['water']:[]})};
        }}});
    const v=verifyTurnOfficialOutcome({preState:state,postState:t.nextState,turnResult:t,attempt:1,committedRevision:2});
    assert.deepEqual(v.officialOutcome.requestedOfficialReads,mixed?['water']:[]);
    assert.equal(v.officialOutcome.kind,'read_only');
    assert.match(v.governedReply,/Quer conversar/);
    assert.equal(v.governedReply.includes('430 ml'),mixed);
    assert.doesNotMatch(v.governedReply,/segunda-feira|treino não/);
  }
});

test('review cannot erase the acknowledged workout question during a provisional food-safety write', async () => {
  const state=setup();
  const quote='Talvez eu seja alérgica ao ovo.';
  const calls=[
    {name:'record_operational_fact',args:{factType:'FOOD_CONSTRAINT',assertion:'self_possible',evidenceQuote:quote}},
    {name:'get_workout_context',args:{}},
    {name:'declare_turn_coverage',args:{reads:[],readyToRender:true,dialogue:'Vamos cuidar disso com calma.'}},
  ];
  const t=await runGutoTurn({state,userMessage:quote+' Meu treino está disponível?',
    modelRunner:{groundedTurnProtocol:true,async generateTurn(){return {functionCalls:calls,
      modelContent:{role:'model',parts:calls.map((functionCall)=>({functionCall}))}};},
      async reviewContextualDialogue(){return {text:'{"keep":[0],"reads":["diet"]}'};}}});
  const v=verifyTurnOfficialOutcome({preState:state,postState:t.nextState,turnResult:t,attempt:1,committedRevision:2});
  assert.deepEqual(v.officialOutcome.requestedOfficialReads,['workout']);
  assert.equal(v.officialOutcome.verifiedMutationsCount,1);
  assert.equal(evaluateDietPlanSafetyStatus(t.nextState).suspended,true);
  assert.match(v.governedReply,/Sessão oficial de hoje|Treino planejado/u);
  assert.match(v.governedReply,/Vamos cuidar disso/);
});

test('a fully composed read-and-dialogue turn needs no extra generation just because readyToRender is omitted', async () => {
  const state=setup();
  const calls=[{name:'declare_turn_coverage',args:{reads:['water'],dialogue:'Como você está se sentindo?'}}];
  let generationCalls=0;
  const t=await runGutoTurn({state,userMessage:'Tive um dia pesado. Quanto de água anotei?',
    modelRunner:{groundedTurnProtocol:true,async generateTurn(){generationCalls++;
      return {functionCalls:calls,modelContent:{role:'model',parts:calls.map(functionCall=>({functionCall}))}};},
      async reviewContextualDialogue(){return {text:'{"keep":[0],"reads":["water"]}'};}}});
  const v=verifyTurnOfficialOutcome({preState:state,postState:t.nextState,turnResult:t,attempt:1,committedRevision:2});
  assert.equal(generationCalls,1);
  assert.match(v.governedReply,/430 ml/);
  assert.match(v.governedReply,/Como você está/);
});

test('saved food evidence recalled during agenda negotiation is not a fresh safety write or a failed user action', async () => {
  const quote = 'Depois do ovo meu lábio inchou. Não sei se é uma reação alérgica.';
  const s = setup();
  const args = {factType: 'FOOD_CONSTRAINT', assertion: 'self_possible', evidenceQuote: quote};
  const initial = await executeGutoCapabilityAsync(s, 'record_operational_fact', args,
    {userMessage: quote, requireFactEvidence: true, sourceTurnId: 'original-reaction'});
  assert.equal(initial.result.ok, true, initial.result.error);
  const prior = {...initial.nextState, messages: [{id: 'original-reaction', role: 'user' as const,
    content: quote, timestamp: date + 'T09:15:00Z'}]};
  const calls = [
    {id:'old', name:'record_operational_fact', args},
    {id:'read', name:'declare_turn_coverage', args:{reads:['agenda'], readyToRender:true, dialogue:'Podemos comparar outro horário com calma.'}},
  ];
  const t = await runGutoTurn({state: prior, userMessage:'Quinta ficou apertada. Podemos pensar em outro horário sem mudar a agenda?', clientTurnId:'agenda-only',
    modelRunner:{groundedTurnProtocol:true, async generateTurn() {
      return {functionCalls:calls, modelContent:{role:'model', parts:calls.map((functionCall)=>({functionCall}))}};
    }, async reviewContextualDialogue() {return {text:'{"keep":[0],"reads":["agenda"]}'};} }});
  const v = verifyTurnOfficialOutcome({preState:prior,postState:t.nextState,turnResult:t,attempt:1,committedRevision:2});
  assert.deepEqual(t.nextState.foodRestrictions, prior.foodRestrictions);
  assert.equal(t.nextState.foodSafetyVersion, prior.foodSafetyVersion);
  assert.deepEqual(t.nextState.proposals, prior.proposals);
  assert.equal(v.officialOutcome.failedActionsCount, 0);
  assert.equal(v.officialOutcome.verifiedMutationsCount, 0);
  assert.match(v.governedReply, /comparar outro horário/);
  assert.doesNotMatch(v.governedReply, /Citação não verificável|ovo/i);

  // Text in the assistant's own history is not evidence of a user report.
  const falseMemory = {...initial.nextState, messages: [{...prior.messages[0], role:'guto' as const}]};
  const rejected = await executeGutoCapabilityAsync(falseMemory, 'record_operational_fact', args,
    {userMessage:'Quinta ficou apertada.',requireFactEvidence:true});
  assert.equal(rejected.result.ok,false);
  const missingHistory = await executeGutoCapabilityAsync({...prior, foodRestrictions: []}, 'record_operational_fact', args,
    {userMessage:'Quinta ficou apertada.',requireFactEvidence:true});
  assert.equal(missingHistory.result.ok,false);
});

test('a reaction and its uncertainty give one pending food, not a second food named after the uncertainty', async () => {
  const s = setup();
  const evidenceQuote = 'I broke out in hives after eating eggs. It might be an allergy.';
  const r = await executeGutoCapabilityAsync(s, 'record_operational_fact', {
    evidenceQuote, summary:'Possível alergia a ovos (urticária após consumo).', canonicalKey:'allergy_eggs',
    factType:'FOOD_CONSTRAINT', assertion:'self_possible',
  }, {userMessage:evidenceQuote + ' Is my workout still paused?', requireFactEvidence:true});
  assert.equal(r.result.ok,true,r.result.error);
  assert.deepEqual(r.nextState.foodRestrictions?.map((f)=>f.normalizedTarget), ['ovo']);
  const food = r.nextState.foodRestrictions?.[0];
  assert.equal(food?.status,'pending_clarification');
  assert.equal(food?.protectiveSafetyHold,true);
  assert.match(food?.reportedSymptomNote ?? '',/might be an allergy/);
  assert.equal(evaluateDietPlanSafetyStatus(r.nextState).suspended,true);
  assert.equal(r.nextState.physicalSafetyVersion ?? 0,s.physicalSafetyVersion ?? 0);
});

test('a separately named unknown is never collapsed into an earlier known reaction', async () => {
  const evidenceQuote = 'I broke out in hives after eating eggs. I might be allergic to plango.';
  const r = await executeGutoCapabilityAsync(setup(), 'record_operational_fact', {
    evidenceQuote, factType:'FOOD_CONSTRAINT', assertion:'self_possible',
  }, {userMessage:evidenceQuote, requireFactEvidence:true});
  assert.equal(r.result.ok,true,r.result.error);
  assert.equal(r.nextState.foodRestrictions?.length,2);
  assert.ok(r.nextState.foodRestrictions?.some(f=>f.normalizedTarget.includes('plango') && f.protectiveSafetyHold));
});

test('a prior active risk does not hide a genuinely new food report in the same turn', async () => {
  const evidenceQuote = 'Depois do ovo meu lábio inchou.';
  const baseArgs = {evidenceQuote,factType:'FOOD_CONSTRAINT',assertion:'self_possible'};
  const risk = await executeGutoCapabilityAsync(setup(),'record_operational_fact',baseArgs,
    {userMessage:evidenceQuote,requireFactEvidence:true});
  assert.equal(risk.result.ok,true,risk.result.error);
  const report = 'Tenho alergia a amendoim.';
  const fresh = await executeGutoCapabilityAsync(risk.nextState,'record_operational_fact',
    {evidenceQuote:report,factType:'FOOD_CONSTRAINT',assertion:'self_asserted'},
    {userMessage:report,requireFactEvidence:true});
  assert.equal(fresh.result.ok,true,fresh.result.error);
  assert.deepEqual(fresh.nextState.foodRestrictions?.map((f)=>f.normalizedTarget).sort(),['amendoim','ovo']);
  assert.deepEqual(fresh.nextState.foodRestrictions?.find(f=>f.normalizedTarget==='ovo'),risk.nextState.foodRestrictions?.[0]);
  assert.equal(evaluateDietPlanSafetyStatus(fresh.nextState).suspended,true);
});

test('reading a named food pending with reported symptoms neither claims a new write nor re-asks the symptom', async () => {
  const evidenceQuote = 'I broke out in hives after eating eggs. It might be an allergy.';
  const {nextState:s} = await executeGutoCapabilityAsync(setup(),'record_operational_fact',
    {evidenceQuote,factType:'FOOD_CONSTRAINT',assertion:'self_possible'},{userMessage:evidenceQuote,requireFactEvidence:true});
  const pendingMutationLine = buildOfficialFoodPendingClarificationReply('en-US',s);
  assert.match(pendingMutationLine,/egg.*clarification/i);
  assert.doesNotMatch(pendingMutationLine,/what happened/i);
  const state = {...s, settings:{...s.settings,language:'en-US' as const}};
  const v = verifyTurnOfficialOutcome({preState:state,postState:state,attempt:1,committedRevision:2,
    turnResult:{reply:'',groundedTurnProtocol:true,requestedOfficialReads:['diet'],nextState:state,
      actions:[],createdProposals:[],modelsUsed:['controlled'],latencyMs:0}});
  assert.match(v.governedReply,/egg.*clarification/i);
  assert.doesNotMatch(v.governedReply,/I recorded|what happened/i);
  assert.equal(v.officialOutcome.verifiedMutationsCount,0);
});

test('a named active health protection cannot change targets through ordinary confirmation', async () => {
  const reported = 'Tenho alergia a ovo.';
  const first = await executeGutoCapabilityAsync(setup(),'record_operational_fact',
    {evidenceQuote:reported,factType:'FOOD_CONSTRAINT',assertion:'self_asserted'},
    {userMessage:reported,requireFactEvidence:true});
  const s = first.nextState;
  const egg = s.foodRestrictions?.find(f=>f.normalizedTarget==='ovo');
  assert.ok(egg);
  const quote = 'Preciso corrigir o relato: foi amendoim, não ovo.';
  const corrected = await executeGutoCapabilityAsync(s,'resolve_food_restriction',
    {evidenceQuote:quote,assertion:'self_corrected',rawOrId:egg.id,resolution:'confirm',canonicalName:'amendoim'},
    {userMessage:quote,requireFactEvidence:true});
  assert.equal(corrected.result.ok,false);
  assert.equal(corrected.nextState,s);
  assert.equal(evaluateDietPlanSafetyStatus(corrected.nextState).suspended,true);
});

test('A partial safety quote can be retried with the whole first-person sentence without lifting an existing hold', async () => {
  const base = setup();
  const old = await executeGutoCapabilityAsync(base, 'record_operational_fact', {
    factType: 'FOOD_CONSTRAINT', assertion: 'self_possible', evidenceQuote: 'Meu lábio inchou depois de comer ovo.',
  }, { userMessage: 'Meu lábio inchou depois de comer ovo.', requireFactEvidence: true });
  assert.equal(old.result.ok, true, old.result.error);
  const s = old.nextState;
  const full = 'Revisei o rótulo com calma: comi amendoim antes do inchaço, não ovo.';
  const params = { userMessage: full + ' Não retire a proteção anterior sem meu aceite.', requireFactEvidence: true };
  const args = { factType: 'FOOD_CONSTRAINT', assertion: 'self_possible' };
  const truncated = await executeGutoCapabilityAsync(s, 'record_operational_fact',
    { ...args, evidenceQuote: 'comi amendoim antes do inchaço, não ovo' }, params);
  assert.equal(truncated.nextState, s);
  assert.match(truncated.result.error ?? '', /frase inteira/);
  const retry = await executeGutoCapabilityAsync(s, 'record_operational_fact',
    { ...args, evidenceQuote: full }, params);
  assert.equal(retry.result.ok, true, retry.result.error);
  assert.deepEqual(retry.nextState.foodRestrictions?.map((x) => [x.normalizedTarget, x.status, x.protectiveSafetyHold]).sort(),
    [['amendoim', 'pending_clarification', true], ['ovo', 'pending_clarification', true]]);
  assert.equal(evaluateDietPlanSafetyStatus(retry.nextState).suspended, true);
});

test('explicit training reads keep their official sources in one mixed turn', async () => {
  const day = '2026-12-06';
  const s = { ...setup(), validatedWorkoutDates: [day] };
  const calls = [
    { name: 'get_workout_history', args: { on: day, includeDetails: true } },
    { name: 'get_weekly_plan', args: {} },
    { name: 'get_workout_context', args: {} },
    { name: 'declare_turn_coverage', args: { reads: [], dialogue: 'Podemos retomar sem mexer em nada.' } },
  ];
  let rounds = 0;
  let review = 0;
  const t = await runGutoTurn({
    state: s, maxRounds: 2, userMessage: 'O que registrei no dia 6, o que vale agora e o que está na ficha? Ando sem ritmo.',
    modelRunner: { groundedTurnProtocol: true, async generateTurn({ declarations }) {
      rounds++;
      assert.ok(declarations.some((tool) => tool.name === 'get_workout_history'));
      return { functionCalls: calls, modelContent: { role: 'model', parts: calls.map((functionCall) => ({ functionCall })) } };
    }, async reviewContextualDialogue() {
      review++;
      return { text: '{"keep":[0],"reads":[],"date":"2026-12-04"}' };
    } },
  });
  const v = verifyTurnOfficialOutcome({ preState: s, postState: t.nextState, turnResult: t, attempt: 1, committedRevision: 2 });
  assert.equal(rounds, 1);
  assert.equal(review, 1);
  assert.deepEqual(new Set(v.officialOutcome.requestedOfficialReads), new Set(['workout_history', 'week', 'workout']));
  assert.match(v.governedReply, /2026-12-06.*treino validado.*Detalhes dos exercícios não registrados/);
  assert.doesNotMatch(v.governedReply, /2026-12-04/);
  assert.match(v.governedReply, /Podemos retomar/);
  assert.deepEqual(t.nextState.weeklyPlan, s.weeklyPlan);
  assert.deepEqual(t.nextState.workoutHistory, s.workoutHistory);
  assert.equal(t.nextState.xpTotal, s.xpTotal);
});

test('explicit history uses the corrected date and never substitutes the nearest or planned session', async () => {
  const s = { ...setup(), validatedWorkoutDates: ['2026-12-06'] };
  const call = { name: 'get_workout_history', args: { on: '2026-12-07', includeDetails: true } };
  const t = await runGutoTurn({ state: s, userMessage: 'Me enganei: o dia sete, não o dia seis. Tem registro?',
    modelRunner: { groundedTurnProtocol: true, async generateTurn() {
      return { functionCalls: [call], modelContent: { role: 'model', parts: [{ functionCall: call }] } };
    } } });
  const v = verifyTurnOfficialOutcome({ preState: s, postState: t.nextState, turnResult: t, attempt: 1, committedRevision: 2 });
  assert.match(v.governedReply, /2026-12-07 · Nenhum treino registrado/);
  assert.doesNotMatch(v.governedReply, /2026-12-06|segunda-feira|Sessão oficial/);
  assert.equal(v.officialOutcome.verifiedMutationsCount, 0);
});

test('explicit not-ready sends factual history to continuation and reviews the new draft only', async () => {
  const s = { ...setup(), workoutHistory: [], validatedWorkoutDates: ['2026-12-06'] };
  const calls = [
    {name:'get_workout_history',id:'history',args:{on:'2026-12-06',includeDetails:true}},
    {name:'declare_turn_coverage',id:'coverage',args:{reads:['water'],readyToRender:false,dialogue:'Fala provisória.'}},
  ];
  let rounds = 0, reviewed = 0;
  const t = await runGutoTurn({ state:s, maxRounds:2, userMessage:'Eu treinei no dia 6? E hoje quanto de água consta? Me ajuda a retomar.',
    modelRunner:{groundedTurnProtocol:true, dialogueReviewScope:'speech', async generateTurn({contents}) {
      if (++rounds === 1) return {functionCalls:calls,modelContent:{role:'model',parts:calls.map(functionCall=>({functionCall}))}};
      const responses = contents.at(-1)?.parts?.map((p)=>p.functionResponse);
      const history = responses?.find((p)=>p?.name==='get_workout_history')?.response?.data;
      assert.deepEqual(history,{date:'2026-12-06',status:'validated',exercises:[]});
      const coverage = responses?.find((p)=>p?.name==='declare_turn_coverage')?.response?.results;
      assert.deepEqual(coverage,['Hoje você registrou 430 ml de água.']);
      return {text:'Vamos retomar por uma manhã que caiba bem.'};
    }, async reviewContextualDialogue(input) {
      reviewed++;
      assert.deepEqual(input.fragments,['Vamos retomar por uma manhã que caiba bem.']);
      assert.ok(input.officialResults?.some((part)=>part.includes('treino validado')));
      assert.ok(input.officialResults?.some((part)=>part.includes('430 ml')));
      return {text:'{"keep":[0],"reads":["diet","journey"],"date":"2026-12-04"}'};
    }}
  });
  assert.equal(rounds,2);
  assert.equal(reviewed,1);
  const v=verifyTurnOfficialOutcome({preState:s,postState:t.nextState,turnResult:t,attempt:1,committedRevision:2});
  assert.deepEqual(v.officialOutcome.requestedOfficialReads,['workout_history','water']);
  assert.match(v.governedReply,/2026-12-06.*treino validado/);
  assert.match(v.governedReply,/Vamos retomar por uma manhã/);
  assert.doesNotMatch(v.governedReply,/Fala provisória|2026-12-04|Exclusões|Percurso:/);
  assert.equal(v.officialOutcome.verifiedMutationsCount,0);
});

test('speech-only review leaves a relational turn read-free while recovery remains opt-in compatible', async () => {
  const state=setup();
  for (const limited of [false,true]) {
    const t=await runGutoTurn({state, userMessage:'Só queria desabafar, não precisa consultar a minha ficha.',
      modelRunner:{groundedTurnProtocol:true,...(limited?{dialogueReviewScope:'speech' as const}:{}),
        async generateTurn(){return {text:'Pode falar. Tô aqui.'};},
        async reviewContextualDialogue(){return {text:'{"keep":[0,1],"reads":["diet"]}'};}}});
    const v=verifyTurnOfficialOutcome({preState:state,postState:t.nextState,turnResult:t,attempt:1,committedRevision:2});
    assert.match(v.governedReply,/Pode falar. Tô aqui./);
    assert.deepEqual(v.officialOutcome.requestedOfficialReads,limited?[]:['diet']);
  }
});
