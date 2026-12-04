import test from 'node:test';
import assert from 'node:assert/strict';
import { createCleanOnboardingState } from './guto-seed';
import {
  applyInitialCalibration,
  calculateEvolutionStage,
  completeActivationPacto,
} from './guto-engine';
import { executeGutoCapability, getFunctionDeclarationsForDomains, inferInitialDomainsForTurn } from './guto-capabilities';
import {
  PACTO_INITIAL_XP_RESERVE,
  calculateMissionStreakWithProtection,
  clampMissPenalty,
  evaluateRelationshipLifecycle,
  officialDayKey,
  operationalDayKey,
  rankArenaRows,
  recordOfficialUserPresence,
  shouldPauseProactivityForBond,
} from './guto-time-and-bond';
import { buildReadyContextDossier, getActiveOperationalFacts } from './guto-memory';

test('Etapa 1.1: Pacto awards canonical 100 XP initial reserve and seeds calibration operational facts', () => {
  let state = createCleanOnboardingState({ dateIso: '2026-06-01', partnerName: 'Marina', language: 'pt-BR' });
  assert.equal(state.xpTotal, 0, 'Before Pacto, clean Duo starts at 0 XP');

  state = applyInitialCalibration(
    state,
    {
      ...state.activation.calibration,
      country: 'Brasil',
      city: 'São Paulo',
      weightKg: 64,
      dietaryRestrictions: 'Intolerância à lactose',
      eatsEverything: false,
      limitations: 'Desconforto leve no joelho esquerdo',
    },
    'recomposicao',
  );
  assert.equal(state.xpTotal, 0, 'Calibration alone does not award Pacto reserve');

  const sealed = completeActivationPacto(state);
  assert.equal(sealed.pacto.active, true);
  assert.equal(sealed.xpTotal, PACTO_INITIAL_XP_RESERVE, 'Sealing Pacto grants canonical 100 XP initial reserve');
  assert.equal(calculateEvolutionStage(sealed.xpTotal).id, 'baby');
  assert.equal(sealed.timezone, 'America/Sao_Paulo');
  assert.equal(sealed.relationshipLifecycle?.state, 'ACTIVE');

  const facts = getActiveOperationalFacts(sealed.operationalFacts, '2026-06-01');
  assert.ok(facts.some((f) => f.factType === 'FOOD_CONSTRAINT' && f.summary.includes('lactose')));
  assert.ok(facts.some((f) => f.factType === 'PHYSICAL_CONSTRAINT' && f.summary.includes('joelho')));
});

test('Etapa 1.2: Operational day cutoff at 04:00 local time keeps 00:30 workouts on previous operational day', () => {
  // 2026-06-10 00:30 in Europe/Rome (UTC+2 in June => 2026-06-09T22:30:00Z)
  const lateNight = new Date('2026-06-09T22:30:00.000Z');
  assert.equal(officialDayKey(lateNight, 'Europe/Rome'), '2026-06-10');
  assert.equal(operationalDayKey(lateNight, 'Europe/Rome'), '2026-06-09');

  // 2026-06-10 04:05 in Europe/Rome (2026-06-10T02:05:00Z)
  const earlyMorning = new Date('2026-06-10T02:05:00.000Z');
  assert.equal(officialDayKey(earlyMorning, 'Europe/Rome'), '2026-06-10');
  assert.equal(operationalDayKey(earlyMorning, 'Europe/Rome'), '2026-06-10');
});

test('Etapa 1.3: FactImpactMap isolates FOOD_EXCLUSION from Coach alerts while PHYSICAL_CONSTRAINT alerts Coach', () => {
  let state = completeActivationPacto(createCleanOnboardingState({ dateIso: '2026-06-01', partnerName: 'Marina' }));
  const alertsBefore = state.coachAlerts.length;

  // "Não gosta de tilápia" -> FOOD_EXCLUSION -> impacts ONLY NUTRITION, NEVER Coach workout alerts!
  const fishRes = executeGutoCapability(state, 'record_operational_fact', {
    factType: 'FOOD_EXCLUSION',
    canonicalKey: 'tilapia',
    summary: 'Não gosta de tilápia',
  });
  assert.equal(fishRes.result.ok, true);
  assert.equal(fishRes.result.data?.coachAlertSent, false);
  assert.deepEqual(fishRes.result.data?.impactDomains, ['NUTRITION']);
  assert.equal(fishRes.nextState.coachAlerts.length, alertsBefore);
  state = fishRes.nextState;

  // "Prefere treinar de manhã" -> BEHAVIORAL_PREFERENCE -> permanent, no Coach alert, later superseded by evening
  const prefMorning = executeGutoCapability(state, 'record_operational_fact', {
    factType: 'BEHAVIORAL_PREFERENCE',
    canonicalKey: 'horario_treino',
    summary: 'Prefere treinar de manhã',
  });
  assert.equal(prefMorning.result.ok, true);
  assert.equal(prefMorning.nextState.coachAlerts.length, alertsBefore);
  state = prefMorning.nextState;

  // Contradiction / update: changes preference to evening -> supersedes morning fact!
  const prefEvening = executeGutoCapability(state, 'record_operational_fact', {
    factType: 'BEHAVIORAL_PREFERENCE',
    canonicalKey: 'horario_treino',
    summary: 'Prefere treinar à noite agora',
    supersedesQuery: 'manhã',
  });
  assert.equal(prefEvening.result.ok, true);
  assert.equal(prefEvening.result.data?.supersededCount, 1);
  state = prefEvening.nextState;

  // Verify permanent preference NEVER decays even 200 days later!
  const active200DaysLater = getActiveOperationalFacts(state.operationalFacts, '2026-12-20');
  assert.ok(active200DaysLater.some((f) => f.summary.includes('à noite')));
  assert.equal(active200DaysLater.some((f) => f.summary.includes('de manhã')), false);

  // Physical constraint -> DOES alert Coach!
  const shoulder = executeGutoCapability(state, 'record_operational_fact', {
    factType: 'PHYSICAL_CONSTRAINT',
    canonicalKey: 'ombro_direito',
    summary: 'Dor aguda no ombro direito ao empurrar',
  });
  assert.equal(shoulder.result.ok, true);
  assert.equal(shoulder.result.data?.coachAlertSent, true);
  assert.equal(shoulder.nextState.coachAlerts.length, alertsBefore + 1);
});

test('Etapa 1.4: Permanent relational memories NEVER expire after 90+ days; ongoing situations track until resolved', async () => {
  let state = completeActivationPacto(createCleanOnboardingState({ dateIso: '2026-06-01', partnerName: 'Marina' }));

  const routine = executeGutoCapability(state, 'record_relational_memory', {
    category: 'rotina',
    content: 'Às quartas-feiras trabalha até tarde',
    permanence: 'permanent',
  });
  assert.equal(routine.result.ok, true);
  assert.equal(routine.result.data?.expiresAt, null);
  state = routine.nextState;

  // 180 days later, permanent memory is STILL delivered ready in Context Dossier!
  const futureState = { ...state, activeDate: '2026-12-01' };
  const dossier = await buildReadyContextDossier({
    state: futureState,
    userMessage: 'Como organizo minha quarta-feira?',
  });
  assert.ok(dossier.relevantMemories.some((m) => m.content.includes('quartas-feiras')));
});

test('Etapa 1.5: Relationship lifecycle degrades deterministically without destructive death and restores on official return', () => {
  const initial = recordOfficialUserPresence(undefined, '2026-06-01');
  assert.equal(initial.state, 'ACTIVE');

  const d3 = evaluateRelationshipLifecycle(initial, '2026-06-04');
  assert.equal(d3.snapshot.state, 'AT_RISK');
  assert.equal(shouldPauseProactivityForBond(d3.snapshot.state), false);

  const d7 = evaluateRelationshipLifecycle(d3.snapshot, '2026-06-08');
  assert.equal(d7.snapshot.state, 'DECAYING');

  const d14 = evaluateRelationshipLifecycle(d7.snapshot, '2026-06-15');
  assert.equal(d14.snapshot.state, 'DORMANT_PENDING_VALIDATION');
  assert.equal(shouldPauseProactivityForBond(d14.snapshot.state), true);

  // Official user return explicitly restores ACTIVE and flags returnedFromDormant
  const returned = recordOfficialUserPresence(d14.snapshot, '2026-06-20');
  assert.equal(returned.state, 'ACTIVE');
  assert.equal(returned.returnedFromDormant, true);
});

test('Etapa 1.6: Mission streak bridges GUTO-protected days, clamps miss penalty, and ranks Arena deterministically', () => {
  const streak = calculateMissionStreakWithProtection(
    ['2026-06-01', '2026-06-02', '2026-06-04'],
    '2026-06-04',
    ['2026-06-03'],
  );
  assert.equal(streak, 3, 'Protected day bridges streak without inflating completed count');
  assert.equal(clampMissPenalty(100), -30);
  assert.equal(clampMissPenalty(12), -12);

  const ranked = rankArenaRows(
    [
      {
        userId: 'u2',
        displayName: 'Bruno',
        teamId: 't1',
        teamName: 'Studio A',
        totalXp: 1120,
        periodXp: 240,
        streak: 5,
        completedMissions: 12,
        firstMissionCompletedAt: '2026-05-02T10:00:00Z',
        lastMissionCompletedAt: '2026-06-04T10:00:00Z',
        bondState: 'ACTIVE',
      },
      {
        userId: 'u1',
        displayName: 'Marina',
        teamId: 't1',
        teamName: 'Studio A',
        totalXp: 2450,
        periodXp: 310,
        streak: 9,
        completedMissions: 20,
        firstMissionCompletedAt: '2026-05-01T10:00:00Z',
        lastMissionCompletedAt: '2026-06-04T12:00:00Z',
        bondState: 'ACTIVE',
      },
    ],
    'weekly',
  );
  assert.equal(ranked[0].userId, 'u1');
  assert.equal(ranked[0].avatarStage, 'adult');
  assert.equal(ranked[1].avatarStage, 'teen');
});

test('Etapa 1.7: Zero keyword gating mounts all chat capabilities even for indirect phrasing + get_weekly_plan anchors Day 1', () => {
  const domains = inferInitialDomainsForTurn({
    userMessage: 'Hoje meu estômago tá meio embrulhado e a cabeça cheia',
    mode: 'chat',
  });
  const decls = getFunctionDeclarationsForDomains(domains).map((d) => d.name);
  assert.ok(decls.includes('record_operational_fact'));
  assert.ok(decls.includes('record_relational_memory'));
  assert.ok(decls.includes('get_nutrition_plan'));
  assert.ok(decls.includes('adapt_today_workout'));
  assert.equal(decls.includes('unlock_capabilities'), false);
  assert.equal(decls.includes('record_temporary_context'), false);

  const day1 = completeActivationPacto(createCleanOnboardingState({ dateIso: '2026-06-01', partnerName: 'Marina' }));
  const week = executeGutoCapability(day1, 'get_weekly_plan', {});
  assert.equal(week.result.ok, true);
  assert.equal(week.result.data?.daysTogether, 1);
  assert.equal(week.result.data?.hasAnyCompletedWorkouts, false);
  assert.equal(week.result.data?.completedWorkoutsCount, 0);
});
