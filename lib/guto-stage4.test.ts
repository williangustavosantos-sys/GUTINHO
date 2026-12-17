import test from 'node:test';
import assert from 'node:assert/strict';
import { buildGutoVoiceInstruction } from './guto-voice';
import { retrieveRelevantMemories } from './guto-memory';
import { evaluateDoubleProgression } from './guto-progression';
import { executeGutoCapability } from './guto-capabilities';
import { advanceStateToDate } from './guto-engine';
import {
  calculateNutritionTargetV2,
  generateFullDayPlanWithHighs,
  rebalanceRemainingDayWithHighs,
} from './guto-highs-nutrition';
import {
  authorizeStudentAccess,
  authorizeStudioRole,
  type AuthSessionPayload,
} from './guto-auth';
import { createInitialGutoState, getLocalIsoDate } from './guto-seed';
import {
  buildCompactCognitiveContext,
  buildHierarchicalFloorplan,
  captureCognitiveEpisode,
  queryCognitiveMap,
  retractEpisodeAndCascade,
} from './guto-cognitive-map';
import { buildPromptLayers } from './guto-agent';

test('9.1 GUTO Voice removes situational behavioral conditioning while preserving identity', () => {
  const pt = buildGutoVoiceInstruction('pt-BR');
  assert.doesNotMatch(pt, /Challenge flimsy excuses/i);
  assert.doesNotMatch(pt, /heavy day, welcome it/i);
  assert.match(pt, /ONE GUTO/);
  assert.match(pt, /REASON DEEPLY, SPEAK CONCISELY/i);
});

test('9.2 Low-signal greeting "Oi" returns ZERO unrelated memories', async () => {
  const state = createInitialGutoState('2026-06-10');
  state.memories = [
    {
      id: 'mem-wed',
      category: 'rotina',
      scope: 'permanent',
      status: 'active',
      content: 'Trabalha até tarde às quartas-feiras',
      createdAt: '2026-06-01T10:00:00Z',
      pinned: false,
      source: 'manual',
    },
  ];
  const res = await retrieveRelevantMemories({
    queryText: 'Oi',
    memories: state.memories,
    activeDate: '2026-06-10',
  });
  assert.equal(res.matches.length, 0);

  const unrelated = await retrieveRelevantMemories({
    queryText: 'Que horas fecha o mercado na esquina?',
    memories: state.memories,
    activeDate: '2026-06-10',
  });
  assert.equal(unrelated.matches.length, 0);
});

test('9.3 (v1.2) Progression does NOT progress on 1/3 completed sets AND a recomendação registrada NÃO é aplicada automaticamente à próxima sessão', () => {
  const incomplete = evaluateDoubleProgression({
    prescribedWorkingSetsCount: 3,
    latest: {
      exerciseId: 'ex-bench',
      exerciseName: 'Supino reto com halteres',
      date: '2026-06-10',
      repRangeLow: 8,
      repRangeHigh: 12,
      difficulty: 'BOA',
      cause: null,
      pain: false,
      sets: [
        { setNumber: 1, reps: 12, loadKg: 24, completed: true, techniqueType: 'STRAIGHT_SET' },
        { setNumber: 2, reps: 0, loadKg: 24, completed: false, techniqueType: 'STRAIGHT_SET' },
        { setNumber: 3, reps: 0, loadKg: 24, completed: false, techniqueType: 'STRAIGHT_SET' },
      ],
    },
  });
  assert.equal(incomplete.decision, 'MAINTAIN');
  assert.equal(incomplete.reasonCode, 'INCOMPLETE_PRESCRIBED_VOLUME');
  assert.equal(incomplete.recommendedNextLoadKg, 24);

  // Séries completas no topo da faixa com a carga que o USUÁRIO registrou
  // (20 kg): a avaliação classifica PROGRESS como evidência — mas, pelo
  // contrato v1.2, ela NÃO vira prescrição automática da próxima sessão.
  const baseState = advanceStateToDate(createInitialGutoState('2026-06-07'), '2026-06-08'); // Monday built from weeklyPlan
  const firstEx = baseState.workout.exercises[0];
  const originalPlanLoad = baseState.weeklyPlan.days.find((d) => d.dayOfWeek === 1)?.exercises[0]?.sets[0]?.weightKg;
  const prescribedSetsCount = firstEx.sets.length;

  const exec = executeGutoCapability(baseState, 'evaluate_exercise_progression', {
    exerciseName: firstEx.name,
    equipment: firstEx.equipment,
    repRangeLow: 8,
    repRangeHigh: 12,
    difficulty: 'BOA',
    sets: Array.from({ length: prescribedSetsCount }, () => ({
      reps: 12,
      loadKg: 20,
      completed: true,
    })),
  });
  assert.equal(exec.result.ok, true);
  assert.equal(exec.result.data?.decision, 'PROGRESS');
  assert.equal(exec.result.data?.appliedToNextSession, false, 'v1.2: a capability não promete aplicação automática');
  assert.ok(exec.nextState.learnedLoadsByExercise && Object.keys(exec.nextState.learnedLoadsByExercise).length > 0);

  // Advance to next Monday (2026-06-15): a recomendação NÃO é aplicada —
  // a sessão nasce exatamente como o plano prescreve (sem carga inventada).
  const nextMonday = advanceStateToDate(exec.nextState, '2026-06-15');
  const nextWeekPlanLoad = nextMonday.weeklyPlan.days.find((d) => d.dayOfWeek === 1)?.exercises[0]?.sets[0]?.weightKg;
  assert.equal(nextWeekPlanLoad, originalPlanLoad, 'weeklyPlan base must remain intact');
  assert.equal(
    nextMonday.workout.exercises[0].sets[0].weightKg,
    originalPlanLoad ?? 0,
    'v1.2: nenhuma carga é aplicada automaticamente à próxima sessão',
  );
});

test('9.4 HiGHS solves moqueca 920 kcal / 1220 kcal remaining accurately with complete post-rounding audit', async () => {
  const solved = await rebalanceRemainingDayWithHighs({
    remainingCalories: 1220,
    remainingProtein: 110,
    remainingCarbs: 185,
    remainingFat: 6,
    restrictionsAndExclusions: [],
    language: 'pt-BR',
  });
  assert.equal(solved.ok, true);
  assert.ok(solved.totals.calories >= 1000, `Expected >= 1000 kcal remaining allocated, got ${solved.totals.calories}`);
  assert.ok(solved.totals.proteinGrams >= 90, `Expected >= 90g protein, got ${solved.totals.proteinGrams}`);
  assert.ok(Array.isArray(solved.relaxedMacros));
  assert.ok(solved.calorieErrorPct <= 15, `Expected <= 15% calorie error, got ${solved.calorieErrorPct}%`);

  // Initial calibration full-day HiGHS plan also works cleanly
  const initialTarget = calculateNutritionTargetV2({
    sex: 'masculino',
    age: 30,
    weightKg: 78,
    heightCm: 178,
    weeklyFrequency: 4,
    objective: 'recomposicao',
  });
  const fullDay = await generateFullDayPlanWithHighs({
    target: initialTarget,
    restrictionsAndExclusions: ['sem lactose'],
    language: 'pt-BR',
  });
  assert.equal(fullDay.ok, true);
  assert.ok(fullDay.slots.length >= 3);
  assert.ok(Math.abs(fullDay.totals.calories - initialTarget.calories.target) < 250);
});

test('9.5 Operational day cutoff uses 04:00 local time', () => {
  const beforeCutoff = new Date('2026-06-10T05:30:00Z');
  assert.equal(getLocalIsoDate(beforeCutoff, 'America/Sao_Paulo'), '2026-06-09');
  const afterCutoff = new Date('2026-06-10T07:15:00Z');
  assert.equal(getLocalIsoDate(afterCutoff, 'America/Sao_Paulo'), '2026-06-10');
});

test('9.7 Session authorization enforces cross-user 403 and Coach privacy wall', () => {
  const alunoA: AuthSessionPayload = {
    userId: 'u-a',
    email: 'a@guto.app',
    name: 'Aluno A',
    role: 'aluno',
    orgId: 'org-1',
    linkedUserId: 'dupla-a',
    exp: Date.now() + 60_000,
  };
  const coach: AuthSessionPayload = {
    userId: 'u-c',
    email: 'coach@guto.studio',
    name: 'Coach Marco',
    role: 'coach',
    orgId: 'org-1',
    linkedUserId: 'coach-marco',
    exp: Date.now() + 60_000,
  };

  assert.equal(authorizeStudentAccess(alunoA, 'dupla-a').allowed, true);
  assert.equal(authorizeStudentAccess(alunoA, 'dupla-b').status, 403);
  assert.equal(authorizeStudentAccess(coach, 'dupla-a').status, 403);
  assert.equal(authorizeStudentAccess(null, 'dupla-private-1').status, 401);
  assert.equal(authorizeStudioRole(alunoA, ['coach', 'empresa', 'admin']).status, 403);
  assert.equal(authorizeStudioRole(coach, ['coach', 'empresa', 'admin']).allowed, true);
});

test('Mapa Cognitivo: Floorplan L1-L4 live view + L5 capture with surprisal gating + Retracted Grounding cascade', () => {
  let state = createInitialGutoState('2026-06-10');

  const noise = captureCognitiveEpisode(state, { rawExcerpt: 'Oi' });
  assert.equal(noise.captured, null);

  const ep1 = captureCognitiveEpisode(state, {
    rawExcerpt:
      'Segunda-feira foi muito estressante no escritório, mas fazer 20 minutos de treino leve me deixou com a cabeça muito melhor.',
    date: '2026-06-10',
  });
  assert.ok(ep1.captured);
  state = ep1.nextState;

  state = {
    ...state,
    cognitiveMap: {
      ...state.cognitiveMap!,
      learnings: [
        {
          id: 'lrn-test-1',
          domain: 'energy',
          statement: 'Treino curto leve ajuda a descarregar estresse em dias pesados.',
          contextCondition: 'dias estressantes no trabalho',
          status: 'consolidated',
          supportingEpisodeIds: [ep1.captured!.id],
          contradictingEpisodeIds: [],
          validFrom: '2026-06-10',
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
          revisionHistory: [],
        },
      ],
    },
  };

  const layers = buildPromptLayers(state, {
    userMessage: 'Hoje o trabalho foi super estressante de novo, o que faço?',
  });
  assert.ok(layers.personality.length > 50);
  assert.ok(layers.operationalRules.includes('HONESTIDADE'));
  assert.ok(Array.isArray(layers.contextDossierJson.cognitiveLearnings));

  const quietSlice = buildCompactCognitiveContext(state, 'Oi');
  assert.equal(quietSlice.activeLearnings.length, 0);

  const fp = buildHierarchicalFloorplan(state);
  assert.equal(fp.level1_identity.userName, state.settings.userName);
  assert.equal(fp.level5_episodes.activeCount, 1);
  assert.equal(fp.level6_learningsAndRelations.activeLearnings.length, 1);

  const drill = queryCognitiveMap(state, { learningId: 'lrn-test-1' }) as {
    found: boolean;
    supportingEpisodes: unknown[];
  };
  assert.equal(drill.found, true);
  assert.equal(drill.supportingEpisodes.length, 1);

  const retracted = retractEpisodeAndCascade(
    state,
    ep1.captured!.id,
    'Usuário disse que não era bem assim',
  );
  assert.equal(retracted.retractedEpisode, true);
  assert.deepEqual(retracted.affectedLearningIds, ['lrn-test-1']);
  assert.equal(retracted.nextState.cognitiveMap?.learnings[0].status, 'retracted');
  assert.equal(retracted.nextState.cognitiveMap?.episodes[0].retracted, true);
});
