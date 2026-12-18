import test from 'node:test';
import { isolateTestDataDir } from './guto-test-data-dir';
const TEST_DATA_DIR = isolateTestDataDir('guto-duo-multiday-proof-');
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import { promises as fs } from 'node:fs';
import {
  advanceStateToDate,
  applyInitialCalibration,
  calculateEvolutionStage,
  commitProposal,
  completeActivationPacto,
  evaluateDietPlanSafetyStatus,
  resolveOfficialDailyMission,
  updateCalibrationProfileAndReevaluate,
} from './guto-engine';
import { executeGutoCapability } from './guto-capabilities';
import { runGutoTurn, runProactiveCheck, type AgentModelRunner } from './guto-agent';
import { createCleanOnboardingState, shiftIsoDate } from './guto-seed';
import { interpretFoodDeclarationsSemantically } from './guto-food-safety';
import {
  closeGutoSqliteDb,
  loadDuoFromSqlite,
  saveDuoToSqliteTransactional,
  searchCognitiveFtsBm25,
} from './guto-sqlite';
import { projectGutoAvatarPresentation } from './guto-avatar-presentation';
import { rankArenaRows } from './guto-time-and-bond';
import { buildGutoVoiceInstruction } from './guto-voice';
import { GET as getStudioExercises } from '../app/api/studio/exercises/route';
import type { GutoState } from './guto-types';

function createScriptedRunner(
  turns: Array<() => ReturnType<AgentModelRunner['generateTurn']> extends Promise<infer R> ? R : never>,
): AgentModelRunner {
  let i = 0;
  return {
    async generateTurn() {
      const fn = turns[i];
      i += 1;
      return fn ? fn() : { text: 'Combinado.' };
    },
  };
}

test('Step 4 Multi-Day 2-Duo Journey (SQLite WAL + Restart + Isolation Control + Media Route + PT/IT/EN Voice)', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'guto-multiday-2duo-'));
  const dbPath = path.join(tmpDir, 'guto-2duo.sqlite');
  const day1 = '2026-06-08'; // Monday (training day)
  const day2 = shiftIsoDate(day1, 1); // Tuesday
  const day3 = shiftIsoDate(day1, 2); // Wednesday

  try {
    // -----------------------------------------------------------------------
    // 1) ONBOARDING + PACTO: Duo A (GUTO & Rafael, pt-BR) + Duo B (GUTO & Giulia, it-IT)
    // -----------------------------------------------------------------------
    const cleanA = createCleanOnboardingState({
      userId: 'duo-rafael-a',
      language: 'pt-BR',
      dateIso: day1,
    });
    const calibratedA = applyInitialCalibration(
      {
        ...cleanA,
        safetyReadiness: { physical: 'confirmed', food: 'confirmed' },
        settings: { ...cleanA.settings, userName: 'Rafael' },
      },
      {
        ...cleanA.activation.calibration,
        fitnessLevel: 'treinando',
        trainingLocation: 'Academia completa',
        limitations: '',
      },
      'hipertrofia',
    );
    let duoA: GutoState = completeActivationPacto(calibratedA);
    assert.equal(duoA.duoName, 'GUTO & Rafael');
    assert.equal(duoA.xpTotal, 100); // Pacto initial reserve
    assert.equal(duoA.xpByDate[day1] ?? 0, 0); // Pacto buffer excluded from periodic Arena merit

    // Attach Coach Bruno (workout) and Dra. Clara (diet with eggs) to Duo A
    duoA = {
      ...duoA,
      weeklyPlan: {
        ...duoA.weeklyPlan,
        prescribedBy: 'coach',
        modality: 'professional',
        coachName: 'Coach Bruno',
        lockedByProfessional: true,
        allowSessionAdaptation: true,
      },
      workout: {
        ...duoA.workout,
        prescribedBy: 'coach',
        coachName: 'Coach Bruno',
      },
      dietPlan: {
        ...duoA.dietPlan,
        prescribedBy: 'nutritionist',
        modality: 'professional',
        authorId: 'nutri-clara',
        authorName: 'Dra. Clara',
        lockedByProfessional: true,
        sourceLabel: 'Plano Nutricional Dra. Clara',
        slots: [
          {
            category: 'cafe',
            label: 'Café da manhã',
            targetTime: '08:00',
            items: [
              {
                id: 'clara-egg-1',
                foodKey: 'eggs',
                name: 'Ovos inteiros cozidos/mexidos',
                grams: 120,
                calories: 172,
                proteinGrams: 15,
                carbsGrams: 1,
                fatGrams: 11,
              },
            ],
          },
        ],
      },
    };

    // Duo B (Isolation control in Italian)
    const cleanB = createCleanOnboardingState({
      userId: 'duo-giulia-b',
      language: 'it-IT',
      dateIso: day1,
    });
    const calibratedB = applyInitialCalibration(
      {
        ...cleanB,
        safetyReadiness: { physical: 'confirmed', food: 'confirmed' },
        settings: { ...cleanB.settings, userName: 'Giulia' },
      },
      {
        ...cleanB.activation.calibration,
        fitnessLevel: 'treinando',
        trainingLocation: 'Palestra completa',
      },
      'recomposicao',
    );
    const duoB: GutoState = completeActivationPacto(calibratedB);
    assert.equal(duoB.duoName, 'GUTO & Giulia');
    assert.equal(duoB.xpTotal, 100);

    // -----------------------------------------------------------------------
    // 2) NEGOTIATION & CONFIRMED COMMITMENT CARD IN PERCURSO (Day 1)
    // -----------------------------------------------------------------------
    const tripTurn = await runGutoTurn({
      state: duoA,
      userMessage: 'Tenho viagem de trabalho para Porto Alegre quarta-feira, das 08:00 às 19:00',
      modelRunner: createScriptedRunner([
        () => ({
          functionCalls: [
            {
              id: 'cmt-prop-1',
              name: 'propose_commitment_change',
              args: {
                mode: 'schedule',
                title: 'Viagem a trabalho para Porto Alegre',
                date: day3,
                startTime: '08:00',
                endTime: '19:00',
                category: 'viagem',
              },
            },
          ],
          modelContent: {
            role: 'model',
            parts: [
              {
                functionCall: {
                  id: 'cmt-prop-1',
                  name: 'propose_commitment_change',
                  args: {
                    mode: 'schedule',
                    title: 'Viagem a trabalho para Porto Alegre',
                    date: day3,
                    startTime: '08:00',
                    endTime: '19:00',
                    category: 'viagem',
                  },
                },
              },
            ],
          },
        }),
        () => ({
          text: 'Deixei o card da viagem para quarta (08:00–19:00) pronto para você confirmar no Percurso.',
        }),
      ]),
    });
    assert.equal(tripTurn.createdProposals.length, 1);
    assert.equal(tripTurn.nextState.commitments.length, 0); // Must NOT enter Percurso before confirmation

    const committedTrip = commitProposal(tripTurn.nextState, tripTurn.createdProposals[0].id);
    assert.equal(committedTrip.ok, true);
    duoA = committedTrip.nextState;
    assert.equal(duoA.commitments.length, 1);
    assert.ok((duoA.proactivePlannedActions ?? []).some((a) => a.status === 'planned'));

    // -----------------------------------------------------------------------
    // 3) FOOD SAFETY RESTRICTION (PT/IT/EN) WITHOUT ERASING PROFESSIONAL AUTHORSHIP
    // -----------------------------------------------------------------------
    const eggSafetyPt = await interpretFoodDeclarationsSemantically(
      'Fico com falta de ar depois de comer ovo',
      { language: 'pt-BR', disableRemoteLlm: true },
    );
    assert.equal(eggSafetyPt.items[0].classification, 'allergy');
    assert.equal(eggSafetyPt.items[0].clinicalUncertainty, 'reported_severe_reaction_unconfirmed');

    const eggSafetyIt = await interpretFoodDeclarationsSemantically(
      "Dopo aver mangiato uova mi manca l'aria",
      { language: 'it-IT', disableRemoteLlm: true },
    );
    assert.equal(eggSafetyIt.items[0].classification, 'allergy');

    duoA = updateCalibrationProfileAndReevaluate(
      duoA,
      {
        dietaryRestrictions: 'Fico com falta de ar depois de comer ovo',
        eatsEverything: false,
        interpretedFoodRestrictions: eggSafetyPt.items,
      },
      'chat',
    );
    const safetyA = evaluateDietPlanSafetyStatus(duoA);
    assert.equal(safetyA.suspended, true);
    assert.equal(duoA.dietPlan.authorName, 'Dra. Clara');
    assert.equal(duoA.dietPlan.lockedByProfessional, true);

    const chatDietA = executeGutoCapability(duoA, 'get_nutrition_plan', {});
    assert.equal(chatDietA.result.data?.usableAsRecommendation, false);
    assert.deepEqual(chatDietA.result.data?.officialPlanSlots, []);

    // -----------------------------------------------------------------------
    // 4) WORKOUT ADAPTATION (20 MIN) PRESERVING COACH BRUNO'S WEEKLY PLAN
    // -----------------------------------------------------------------------
    const origDuration = duoA.workout.baseDurationMin;
    const adaptedRes = executeGutoCapability(duoA, 'adapt_today_workout', {
      availableMinutes: 20,
      reason: 'Reunião extra antes da viagem',
    });
    assert.equal(adaptedRes.result.ok, true);
    duoA = adaptedRes.nextState;
    // FLOORPLAN-CARDS: confirmar o card aplica a adaptação preservando a ficha.
    const adaptCommit = commitProposal(duoA, adaptedRes.result.data?.proposalId as string);
    assert.equal(adaptCommit.ok, true, adaptCommit.message);
    duoA = adaptCommit.nextState;
    assert.equal(duoA.workout.durationMin, 20);
    assert.equal(duoA.workout.baseDurationMin, origDuration);
    assert.equal(duoA.weeklyPlan.coachName, 'Coach Bruno');
    assert.equal(duoA.xpTotal, 100); // Adapting gives 0 XP

    // Record temporary shoulder limitation (so Day 2/3 can trigger follow-up)
    const painRes = executeGutoCapability(duoA, 'record_temporary_context', {
      category: 'limitacao',
      content: 'Desconforto leve no ombro direito ao empurrar',
      validForDays: 1,
    });
    assert.equal(painRes.result.ok, true);
    duoA = painRes.nextState;

    // -----------------------------------------------------------------------
    // 5) MISSION & XP INTEGRITY (2B): BLOCK PARTIAL & THIRD-PARTY, ALLOW GOOD-FAITH ONCE
    // -----------------------------------------------------------------------
    const partialAttempt = executeGutoCapability(
      duoA,
      'complete_today_workout',
      {
        outcome: 'completed',
        userDeclarationQuote: 'Fiz só o aquecimento',
        declarationType: 'explicit_completion',
      },
      { mode: 'chat', userMessage: 'Fiz só o aquecimento' },
    );
    assert.equal(partialAttempt.result.ok, false);
    assert.equal(partialAttempt.nextState.xpTotal, 100);

    const thirdPartyAttempt = executeGutoCapability(
      duoA,
      'complete_today_workout',
      {
        outcome: 'completed',
        userDeclarationQuote: 'Meu irmão terminou o treino',
        declarationType: 'explicit_completion',
      },
      { mode: 'chat', userMessage: 'Meu irmão terminou o treino' },
    );
    assert.equal(thirdPartyAttempt.result.ok, false);
    assert.equal(thirdPartyAttempt.nextState.xpTotal, 100);

    const goodFaithComplete = executeGutoCapability(
      duoA,
      'complete_today_workout',
      {
        outcome: 'interrupted_adapted',
        userDeclarationQuote: 'Concluí o treino adaptado de 20 min',
        declarationType: 'explicit_completion',
      },
      { mode: 'chat', userMessage: 'Concluí o treino adaptado de 20 min' },
    );
    assert.equal(goodFaithComplete.result.ok, true);
    assert.equal(goodFaithComplete.result.xpAwarded, 30);
    duoA = goodFaithComplete.nextState;
    assert.equal(duoA.xpTotal, 130);
    assert.equal(duoA.xpByDate[day1], 30);

    // -----------------------------------------------------------------------
    // 6) PROACTIVE INITIATIVE (Day 2) + AGENDA CANCELLATION CASCADE (F06)
    // -----------------------------------------------------------------------
    duoA = advanceStateToDate(duoA, day2);
    // Day 2 loads fresh workout from Coach Bruno's original weekly plan (adaptation did NOT leak!)
    assert.equal(duoA.workout.durationMin, duoA.workout.baseDurationMin);
    assert.equal(duoA.workoutHistory.some((h) => h.date === day1 && h.adapted && h.status === 'concluido'), true);

    const proactiveRes = await runProactiveCheck({
      state: duoA,
      modelRunner: createScriptedRunner([
        () => ({
          text: 'Amanhã tem sua viagem para Porto Alegre e ontem você sentiu o ombro direito. Como está o ombro hoje para ajustarmos o treino antes da viagem?',
        }),
      ]),
    });
    assert.equal(proactiveRes.contacted, true);
    assert.ok((proactiveRes.nextState.proactive.queuedPushOutbox?.length ?? 0) >= 1);
    duoA = proactiveRes.nextState;

    // Now Rafael cancels the trip -> cascade invalidates dependent proactive actions!
    const cancelRes = executeGutoCapability(duoA, 'cancel_or_reschedule_commitment', {
      commitmentIdOrTitle: 'Porto Alegre',
      action: 'cancel',
      reason: 'Reunião virou online',
    });
    assert.equal(cancelRes.result.ok, true);
    duoA = cancelRes.nextState;
    // FLOORPLAN-CARDS: o cancelamento nasce como card; a cascata executa na
    // confirmação do card.
    assert.equal(duoA.commitments[0].status, 'pendente', 'antes do card, a viagem segue oficial');
    const cancelCommit = commitProposal(duoA, cancelRes.result.data?.proposalId as string);
    assert.equal(cancelCommit.ok, true, cancelCommit.message);
    duoA = cancelCommit.nextState;
    assert.equal(duoA.commitments[0].status, 'cancelado');
    assert.ok((duoA.proactivePlannedActions ?? []).every((a) => a.status !== 'planned'));

    // -----------------------------------------------------------------------
    // 7) PERSIST BOTH DUOS IN SQLITE WAL, SIMULATE RESTART, VERIFY ISOLATION & COHERENCE
    // -----------------------------------------------------------------------
    const saveA = await saveDuoToSqliteTransactional(duoA.access.userId, duoA, undefined, dbPath);
    const saveB = await saveDuoToSqliteTransactional(duoB.access.userId, duoB, undefined, dbPath);
    assert.equal(saveA.ok, true);
    assert.equal(saveB.ok, true);

    // Close DB handle completely & reopen fresh
    closeGutoSqliteDb();
    const reloadedA = await loadDuoFromSqlite('duo-rafael-a', dbPath);
    const reloadedB = await loadDuoFromSqlite('duo-giulia-b', dbPath);
    assert.ok(reloadedA);
    assert.ok(reloadedB);

    // Isolation proof: Giulia (Duo B) has ZERO leakage from Rafael (Duo A)
    assert.equal(reloadedB.foodRestrictions?.length ?? 0, 0);
    assert.equal(reloadedB.commitments.length, 0);
    assert.equal(reloadedB.xpTotal, 100);
    assert.equal(reloadedB.dietPlan.safetyBlocked ?? false, false);
    const ftsLeakCheck = await searchCognitiveFtsBm25({
      userId: 'duo-giulia-b',
      query: 'Porto Alegre ovo ombro',
      dbFilePath: dbPath,
    });
    assert.equal(ftsLeakCheck.length, 0);

    // Cross-surface coherence on reloaded Duo A (Mission, Avatar, Arena, Percurso)
    const missionDay1 = resolveOfficialDailyMission(reloadedA, day1);
    assert.equal(missionDay1.status, 'COMPLETED');
    const stageA = calculateEvolutionStage(reloadedA.xpTotal);
    const avatarA = projectGutoAvatarPresentation({ stage: stageA.id, xpTotal: reloadedA.xpTotal });
    assert.equal(avatarA.stage, 'baby');
    assert.equal(avatarA.condition, 'normal');
    assert.equal(avatarA.irreversibleDeathEnabled, false);
    assert.equal(avatarA.rendererGeneratesXp, false);

    const arenaWeekly = rankArenaRows(
      [
        {
          userId: reloadedA.access.userId,
          displayName: reloadedA.duoName ?? 'GUTO & Rafael',
          teamId: 'team-beta1',
          teamName: 'Beta 1',
          totalXp: reloadedA.xpTotal,
          periodXp: reloadedA.xpByDate[day1] ?? 0,
          streak: 1,
          completedMissions: 1,
          firstMissionCompletedAt: missionDay1.completedAt ?? null,
          lastMissionCompletedAt: missionDay1.completedAt ?? null,
          bondState: reloadedA.relationshipLifecycle?.state ?? 'ACTIVE',
        },
        {
          userId: reloadedB.access.userId,
          displayName: reloadedB.duoName ?? 'GUTO & Giulia',
          teamId: 'team-beta1',
          teamName: 'Beta 1',
          totalXp: reloadedB.xpTotal,
          periodXp: reloadedB.xpByDate[day1] ?? 0,
          streak: 0,
          completedMissions: 0,
          firstMissionCompletedAt: null,
          lastMissionCompletedAt: null,
          bondState: reloadedB.relationshipLifecycle?.state ?? 'ACTIVE',
        },
      ],
      'weekly',
    );
    assert.equal(arenaWeekly[0].userId, 'duo-rafael-a');
    assert.equal(arenaWeekly[0].xp, 30);
    assert.equal(arenaWeekly[1].userId, 'duo-giulia-b');
    assert.equal(arenaWeekly[1].xp, 0);

    // -----------------------------------------------------------------------
    // 8) OFFICIAL MEDIA ROUTE (126/126 MP4) + TRILINGUAL VOICE CHECK (PT/IT/EN)
    // -----------------------------------------------------------------------
    const mediaRes = await getStudioExercises();
    assert.equal(mediaRes.status, 200);
    const mediaJson = (await mediaRes.json()) as {
      ok: boolean;
      totalCatalog: number;
      physicalMediaPresentCount: number;
      prescribableCount: number;
      missingMediaCount: number;
      catalog: Array<{ id: string; videoUrl: string; hasPhysicalMedia: boolean }>;
    };
    assert.equal(mediaJson.ok, true);
    // Migração (unificação de fontes, 2026-12-18): a rota oficial serve
    // o catálogo unificado de 126 registros, todos com MP4 físico.
    assert.equal(mediaJson.totalCatalog, 126);
    assert.equal(mediaJson.physicalMediaPresentCount, 126);
    assert.equal(mediaJson.prescribableCount, 126);
    assert.equal(mediaJson.missingMediaCount, 0);
    const serroteEntry = mediaJson.catalog.find((c) => c.id === 'serrote');
    assert.equal(serroteEntry?.videoUrl, '/exercise/visuals/costas/serrote.mp4');
    assert.equal(serroteEntry?.hasPhysicalMedia, true);

    for (const lang of ['pt-BR', 'it-IT', 'en-US'] as const) {
      const voicePrompt = buildGutoVoiceInstruction(lang);
      assert.ok(voicePrompt.length > 100, `Voice instruction must be populated for ${lang}`);
    }
  } finally {
    closeGutoSqliteDb();
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});
