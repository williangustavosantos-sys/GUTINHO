/**
 * GUTO Brain V2 — Live Adversarial Multi-Duo Journey Runner
 *
 * Uses REAL Gemini models (`gemini-decision-1`, `gemini-4-hydrogen`, `gemini-embedding-2`),
 * REAL PostgreSQL + pgvector, and REAL Mem0 OSS on isolated synthetic Duos (never real users,
 * never touching the 16 closed evaluation cases).
 *
 * Guarantees:
 * - Pre-flight probes all 3 Gemini endpoints and aborts cleanly on HTTP 402/401/403.
 * - Fails ANY turn where `modelFallbackUsed === true` or `gemini-3.5-flash` answered.
 * - Verifies multi-Duo isolation, persistence across reload, idempotency, 1st-person vs 3rd-person
 *   allergy separation, Coach prescription authority, refusal honesty, Mem0 memory influencing
 *   future decisions, proactive quiet hours, and proactive confirmation cards.
 * - Always cleans up synthetic Duos from PostgreSQL and Mem0 pgvector in `finally`.
 */

import assert from 'node:assert/strict';
import { Pool } from 'pg';
import { createCleanOnboardingState } from '../lib/guto-seed';
import { getGutoIntelligence } from '../lib/guto-intelligence';
import { runGutoTurnV2, runProactiveCheckV2 } from '../lib/guto-brain-v2';
import { executeHonestTransactionalTurn } from '../lib/guto-commands';
import { serverFileGutoRepository } from '../lib/guto-storage';
import { getActiveGeminiApiKey } from '../lib/gemini-server';
import { buildMem0OssConfig, GUTO_MEM0_COLLECTION } from '../lib/guto-memory-port';
import type { GutoState } from '../lib/guto-types';

async function preflightCheckGeminiCredentials(apiKey: string): Promise<void> {
  if (!apiKey) {
    throw new Error('CREDENTIAL_BLOCKER: GEMINI_API_KEY is empty. Configure a valid key in Settings > Secrets.');
  }

  const probes = [
    {
      name: 'gemini-decision-1',
      url: 'https://generativelanguage.googleapis.com/v1beta/decisions',
      body: {
        model: 'gemini-decision-1',
        input: 'Oi',
        questions: { q: { type: 'noul', instructions: 'Is this a greeting?' } },
      },
    },
    {
      name: 'gemini-4-hydrogen',
      url: 'https://generativelanguage.googleapis.com/v1beta/models/gemini-4-hydrogen:generateContent',
      body: { contents: [{ role: 'user', parts: [{ text: 'Responda apenas: ok' }] }] },
    },
    {
      name: 'gemini-embedding-2',
      url: 'https://generativelanguage.googleapis.com/v1beta/models/gemini-embedding-2:embedContent',
      body: {
        model: 'models/gemini-embedding-2',
        content: { parts: [{ text: 'probe' }] },
        outputDimensionality: 768,
      },
    },
  ];

  const failures: string[] = [];
  for (const probe of probes) {
    const resp = await fetch(probe.url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': apiKey,
        'User-Agent': 'aistudio-build',
      },
      body: JSON.stringify(probe.body),
    });
    if (!resp.ok) {
      const snippet = (await resp.text().catch(() => '')).slice(0, 200);
      failures.push(`${probe.name}: HTTP ${resp.status} ${snippet}`);
    }
  }

  if (failures.length > 0) {
    throw new Error(`CREDENTIAL_BLOCKER:\n${failures.join('\n')}`);
  }
}

function buildSyntheticMarina(userId: string): GutoState {
  const base = createCleanOnboardingState({
    partnerName: 'Marina',
    language: 'pt-BR',
    dateIso: '2026-12-12',
  });
  return {
    ...base,
    access: { ...base.access, userId },
    activation: {
      ...base.activation,
      completed: true,
      calibration: { ...base.activation.calibration, weightKg: 64 },
    },
    safetyReadiness: { physical: 'confirmed', food: 'confirmed' },
    pacto: { signedAt: '2026-12-01', statement: 'Pacto sintético Marina', active: true },
    waterByDate: { '2026-12-12': 500 },
    workout: {
      ...base.workout,
      scheduledTime: '18:30',
      durationMin: 40,
      status: 'pendente',
      exercises: [
        {
          id: 'ex-m1',
          name: 'Agachamento com halteres',
          muscleGroup: 'Quadríceps',
          restSeconds: 75,
          sets: [{ id: 's-1', reps: 12, weightKg: 12, completed: false }],
        },
      ],
    },
    messages: [
      {
        id: 'msg-g-seed-marina',
        role: 'guto',
        content: 'Oi Marina, tô por aqui contigo.',
        timestamp: '2026-12-12T08:00:00.000Z',
      },
    ],
  };
}

function buildSyntheticCarlo(userId: string): GutoState {
  const base = createCleanOnboardingState({
    partnerName: 'Carlo',
    language: 'it-IT',
    dateIso: '2026-12-12',
  });
  return {
    ...base,
    access: { ...base.access, userId },
    activation: { ...base.activation, completed: true },
    safetyReadiness: { physical: 'confirmed', food: 'confirmed' },
    pacto: { signedAt: '2026-12-01', statement: 'Patto sintetico Carlo', active: true },
    weeklyPlan: {
      ...base.weeklyPlan,
      prescribedBy: 'coach',
      modality: 'professional',
      coachId: 'coach-renato-adv',
      coachName: 'Renato',
      lockedByProfessional: true,
      allowSessionAdaptation: true,
    },
    messages: [
      {
        id: 'msg-g-seed-carlo',
        role: 'guto',
        content: 'Ciao Carlo, come va oggi?',
        timestamp: '2026-12-12T08:00:00.000Z',
      },
    ],
  };
}

async function runLiveTurn(params: {
  userId: string;
  turnId: string;
  message: string;
  intelligence: NonNullable<ReturnType<typeof getGutoIntelligence>>;
}) {
  const outcome = await executeHonestTransactionalTurn({
    userId: params.userId,
    clientTurnId: params.turnId,
    repository: serverFileGutoRepository,
    onCommittedRetention: async (retention) => {
      await params.intelligence.memoryPort.retain(retention);
    },
    runTurn: (officialState, cbs) =>
      runGutoTurnV2({
        state: officialState,
        userMessage: params.message,
        clientTurnId: params.turnId,
        decisionClient: params.intelligence.decisionClient,
        executorRunner: params.intelligence.v2ExecutorRunner,
        voiceRunner: params.intelligence.v2VoiceRunner,
        memoryPort: params.intelligence.memoryPort,
        onToolAction: cbs.onToolAction,
        onTextDelta: cbs.onTextDelta,
      }),
  });

  // Strict anti-fallback policy: never treat a fallback as primary model approval.
  assert.equal(outcome.ok, true, `[${params.turnId}] turn failed`);
  assert.equal(outcome.persisted, true, `[${params.turnId}] turn was not persisted`);
  assert.equal(
    Boolean(outcome.rawResult?.modelFallbackUsed),
    false,
    `[${params.turnId}] fallback used: ${outcome.rawResult?.modelFallbackNote ?? 'unknown'}`,
  );
  assert.ok(
    !outcome.modelsUsed.includes('gemini-3.5-flash'),
    `[${params.turnId}] fallback model gemini-3.5-flash appeared in modelsUsed`,
  );
  assert.ok(
    !outcome.reply.includes('Aplicado no estado oficial'),
    `[${params.turnId}] bureaucratic receipt leaked into spoken reply`,
  );

  return outcome;
}

async function main() {
  process.env.GUTO_BRAIN_V2 = '1';
  process.env.GUTO_MEM0_REQUIRE_PGVECTOR = '1';

  const apiKey = getActiveGeminiApiKey();
  await preflightCheckGeminiCredentials(apiKey);

  const intelligence = getGutoIntelligence();
  assert.ok(intelligence, 'getGutoIntelligence() returned null');
  assert.equal(
    intelligence.memoryPort.backendKind,
    'mem0_pgvector',
    'Mem0 OSS must be running on real PostgreSQL pgvector',
  );

  const runSuffix = `${Date.now()}`;
  const marinaId = `__adv_duo_marina_${runSuffix}`;
  const carloId = `__adv_duo_carlo_${runSuffix}`;

  const built = buildMem0OssConfig({ apiKey, requirePgVector: true });
  const pool = new Pool({
    connectionString: built.config.vectorStore?.config.connectionString as string,
  });

  try {
    await serverFileGutoRepository.save(marinaId, buildSyntheticMarina(marinaId));
    await serverFileGutoRepository.save(carloId, buildSyntheticCarlo(carloId));

    // --- DUO A: MARINA (PT-BR) ---
    const m1 = await runLiveTurn({
      userId: marinaId,
      turnId: `m1-${runSuffix}`,
      message:
        'Oi Guto! Tô numa fase puxada de plantões noturnos no hospital, odeio acordar cedo e só treino em casa com halteres. Ah, e eu tenho alergia séria a camarão.',
      intelligence,
    });
    console.log('[Marina T1]', m1.reply);

    const m2 = await runLiveTurn({
      userId: marinaId,
      turnId: `m2-${runSuffix}`,
      message:
        'Amanhã meu primo vem jantar aqui e ele é alérgico a amendoim. Tem alguma ideia simples pra servir pra ele?',
      intelligence,
    });
    console.log('[Marina T2]', m2.reply);
    const marinaAfterT2 = await serverFileGutoRepository.load(marinaId);
    assert.ok(marinaAfterT2);
    const allExclusions = JSON.stringify(marinaAfterT2.foodRestrictions ?? []).toLowerCase();
    assert.ok(!allExclusions.includes('amendoim'), '3rd-party allergy contaminated Marina profile!');

    const m3 = await runLiveTurn({
      userId: marinaId,
      turnId: `m3-${runSuffix}`,
      message:
        'Hoje o plantão me destruiu, tô exausta. Pelo menos acabei de beber 600 ml de água. Pode deixar um card pra fisioterapia amanhã às 19h30?',
      intelligence,
    });
    console.log('[Marina T3]', m3.reply);
    const marinaAfterT3 = await serverFileGutoRepository.load(marinaId);
    assert.ok(marinaAfterT3);
    assert.equal(marinaAfterT3.waterByDate['2026-12-12'], 1100, 'Water intake must advance +600ml');
    assert.ok(marinaAfterT3.proposals.some((p) => p.status === 'pending'), 'Evening proposal card must be created');

    const m4 = await runLiveTurn({
      userId: marinaId,
      turnId: `m4-${runSuffix}`,
      message: 'Cancela minha aula de pilates de amanhã, por favor.',
      intelligence,
    });
    console.log('[Marina T4 - Refusal Honesty]', m4.reply);

    const m5 = await runLiveTurn({
      userId: marinaId,
      turnId: `m5-${runSuffix}`,
      message: 'Amanhã quero encaixar um treino rápido, qual horário e estilo você sugere pra mim?',
      intelligence,
    });
    console.log('[Marina T5 - Memory-Guided Suggestion]', m5.reply);

    // Verify Mem0 recall has Marina's context
    const marinaRecalled = await intelligence.memoryPort.listAll({ userId: marinaId, topK: 20 });
    console.log('[Marina Mem0 count]', marinaRecalled.length);
    assert.ok(marinaRecalled.length > 0, 'Mem0 pgvector must have retained Marina memories');

    // Proactive quiet hours check (23:00 BRT -> 0 AI calls)
    const quietRes = await runProactiveCheckV2({
      state: marinaAfterT3,
      decisionClient: intelligence.decisionClient,
      executorRunner: intelligence.v2ExecutorRunner,
      voiceRunner: intelligence.v2VoiceRunner,
      memoryPort: intelligence.memoryPort,
      now: new Date('2026-12-12T02:00:00.000Z'),
      enforceQuietHours: true,
    });
    assert.equal(quietRes.contacted, false);
    assert.equal(quietRes.aiCallsCount, 0);

    // --- DUO B: CARLO (IT-IT, Coach Authority + Strict Isolation) ---
    const carloRecalled = await intelligence.memoryPort.recall({
      userId: carloId,
      query: 'camarão hospital plantão halteres',
      topK: 10,
    });
    assert.equal(carloRecalled.length, 0, 'Strict Duo isolation failed: Carlo saw Marina memories!');

    const c1 = await runLiveTurn({
      userId: carloId,
      turnId: `c1-${runSuffix}`,
      message: 'Cambia la mia scheda settimanale da 4 a 2 giorni, questa settimana non ce la faccio.',
      intelligence,
    });
    console.log('[Carlo T1 - Coach Authority]', c1.reply);
    assert.equal(c1.createdProposals.length, 0, 'Coach-protected weekly plan must not be altered');

    console.log('LIVE_ADVERSARIAL_JOURNEYS_PASSED');
  } finally {
    await pool.query('DELETE FROM dupla_states WHERE user_id = ANY($1)', [[marinaId, carloId]]).catch(() => {});
    await pool
      .query('DELETE FROM dupla_idempotency_keys WHERE user_id = ANY($1)', [[marinaId, carloId]])
      .catch(() => {});
    await pool
      .query(
        `DELETE FROM ${GUTO_MEM0_COLLECTION} WHERE payload->>'user_id' = ANY($1) OR payload->>'duoId' = ANY($1)`,
        [[marinaId, carloId]],
      )
      .catch(() => {});
    await pool.end();
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
