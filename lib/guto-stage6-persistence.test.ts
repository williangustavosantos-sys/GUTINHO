import test from 'node:test';
import { isolateTestDataDir } from './guto-test-data-dir';
const TEST_DATA_DIR = isolateTestDataDir('guto-stage6-persistence-');
import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import type { GoogleGenAI } from '@google/genai';
import { createInitialGutoState } from './guto-seed';
import {
  RevisionConflictError,
  serverFileGutoRepository,
} from './guto-storage';
import {
  captureCognitiveEpisode,
  getEpisodeAssimilationState,
  recoverInterruptedAssimilations,
  runCognitiveConsolidationWithGemini,
} from './guto-cognitive-map';
import {
  authenticateLocalUser,
  rotateSessionSecret,
  signSessionToken,
  verifySessionToken,
} from './guto-auth';

import {
  auditDuoPostgresIntegrity,
  deleteDuoFromPostgres,
  isCloudSqlConfigured,
} from '../src/db/guto-pg-repository.ts';

const DATA_DIR = TEST_DATA_DIR;
const DUPLAS_DIR = path.join(DATA_DIR, 'duplas');

async function removeDuoDirSafe(userId: string): Promise<void> {
  await Promise.all([
    fs.rm(path.join(DUPLAS_DIR, userId), { recursive: true, force: true }),
    deleteDuoFromPostgres(userId).catch(() => undefined),
  ]);
}

test('Beta 1.1: Persistência isolada por Dupla + gravações simultâneas de 2 Duplas sem perda nem colisão', async () => {
  const userA = `test-duo-alpha-${Date.now()}`;
  const userB = `test-duo-beta-${Date.now()}`;

  try {
    const stateA = createInitialGutoState('2026-05-14');
    stateA.access.userId = userA;
    stateA.settings.userName = 'ALFA';

    const stateB = createInitialGutoState('2026-05-14');
    stateB.access.userId = userB;
    stateB.settings.userName = 'BETA';

    // Capture distinct cognitive episodes for each Duo
    const capA = captureCognitiveEpisode(stateA, {
      rawExcerpt: 'Treino melhor às 07h antes das reuniões de produto.',
      date: '2026-05-14',
      source: 'chat',
    });
    const capB = captureCognitiveEpisode(stateB, {
      rawExcerpt: 'Sinto o joelho esquerdo pesado quando corro no asfalto.',
      date: '2026-05-14',
      source: 'chat',
    });

    // Save both Duos concurrently across rapid waves
    const [savedA1, savedB1] = await Promise.all([
      serverFileGutoRepository.save(userA, capA.nextState),
      serverFileGutoRepository.save(userB, capB.nextState),
    ]);

    assert.equal(savedA1.revision, 1);
    assert.equal(savedB1.revision, 1);

    // Concurrent subsequent saves on each Duo
    const [savedA2, savedB2] = await Promise.all([
      serverFileGutoRepository.saveWithRevisionCheck(
        userA,
        { ...savedA1, xpTotal: 250 },
        savedA1.revision,
      ),
      serverFileGutoRepository.saveWithRevisionCheck(
        userB,
        { ...savedB1, xpTotal: 420 },
        savedB1.revision,
      ),
    ]);

    assert.equal(savedA2.revision, 2);
    assert.equal(savedB2.revision, 2);

    // Optimistic concurrency rejects stale revision on Duo A without affecting Duo B
    await assert.rejects(
      () =>
        serverFileGutoRepository.saveWithRevisionCheck(
          userA,
          { ...savedA1, xpTotal: 999 },
          1,
        ),
      (err: unknown) => err instanceof RevisionConflictError && err.serverState.revision === 2,
    );

    // Verify isolation on active backend (Cloud SQL PostgreSQL in production, or per-Duo JSON offline)
    if (isCloudSqlConfigured()) {
      const [auditA, auditB] = await Promise.all([
        auditDuoPostgresIntegrity(userA),
        auditDuoPostgresIntegrity(userB),
      ]);
      assert.equal(auditA.exists, true);
      assert.equal(auditA.episodesCount, 1);
      assert.equal(auditA.evidenceIntegrityOk, true);
      assert.equal(auditB.exists, true);
      assert.equal(auditB.episodesCount, 1);
      assert.equal(auditB.evidenceIntegrityOk, true);
    } else {
      const filesA = await fs.readdir(path.join(DUPLAS_DIR, userA));
      assert.ok(filesA.includes('core.json'));
      assert.ok(filesA.includes('episodes.json'));
      assert.ok(filesA.includes('learnings.json'));
      assert.ok(filesA.includes('relations.json'));
    }

    // Reload both Duos and verify zero cross-contamination
    const [loadedA, loadedB] = await Promise.all([
      serverFileGutoRepository.load(userA),
      serverFileGutoRepository.load(userB),
    ]);

    assert.equal(loadedA?.settings.userName, 'ALFA');
    assert.equal(loadedA?.xpTotal, 250);
    assert.ok(
      loadedA?.cognitiveMap?.episodes.some((e) => e.rawExcerpt.includes('07h')),
    );
    assert.equal(loadedB?.settings.userName, 'BETA');
    assert.equal(loadedB?.xpTotal, 420);
    assert.ok(
      loadedB?.cognitiveMap?.episodes.some((e) => e.rawExcerpt.includes('joelho esquerdo')),
    );
  } finally {
    await Promise.all([removeDuoDirSafe(userA), removeDuoDirSafe(userB)]);
  }
});

test('Beta 1.2: Reserva MEANT persistida ANTES da chamada ao Gemini + recuperação após interrupção sem perda', async () => {
  const userId = `test-meant-crash-${Date.now()}`;

  try {
    const base = createInitialGutoState('2026-05-14');
    base.access.userId = userId;
    const cap = captureCognitiveEpisode(base, {
      rawExcerpt: 'Durmo mal toda vez que tomo café depois das 17h.',
      date: '2026-05-14',
      source: 'chat',
    });
    assert.ok(cap.captured);
    const savedInitial = await serverFileGutoRepository.save(userId, cap.nextState);
    const epId = savedInitial.cognitiveMap!.episodes[0].id;
    assert.equal(getEpisodeAssimilationState(savedInitial.cognitiveMap!.episodes[0]), 'OWED');

    // Simulated Gemini client that crashes mid-flight AFTER onClaimBatchPersisted has persisted MEANT!
    const events: string[] = [];
    const crashingAi = {
      models: {
        generateContent: async () => {
          events.push('gemini_called');
          // Verify disk ALREADY has MEANT persisted before Gemini threw!
          const onDiskMidFlight = await serverFileGutoRepository.load(userId);
          const epOnDisk = onDiskMidFlight?.cognitiveMap?.episodes.find((e) => e.id === epId);
          assert.equal(
            epOnDisk ? getEpisodeAssimilationState(epOnDisk) : null,
            'MEANT',
            'Episode MUST already be persisted as MEANT on disk before Gemini responds',
          );
          throw new Error('Simulated mid-flight server crash / network timeout');
        },
      },
    } as unknown as GoogleGenAI;

    await runCognitiveConsolidationWithGemini({
      state: savedInitial,
      ai: crashingAi,
      onClaimBatchPersisted: async (claimedState) => {
        events.push('meant_persisted');
        await serverFileGutoRepository.save(userId, claimedState);
      },
    });

    assert.deepEqual(events.slice(0, 2), ['meant_persisted', 'gemini_called']);

    // Simulate server restart: reload from disk and verify MEANT survived
    const reloadedAfterCrash = await serverFileGutoRepository.load(userId);
    assert.ok(reloadedAfterCrash);
    const crashedEp = reloadedAfterCrash.cognitiveMap?.episodes.find((e) => e.id === epId);
    assert.equal(getEpisodeAssimilationState(crashedEp!), 'MEANT');

    // Recover interrupted MEANT -> OWED cleanly
    const recovered = recoverInterruptedAssimilations(reloadedAfterCrash, { staleThresholdMs: 0 });
    assert.deepEqual(recovered.recoveredIds, [epId]);
    const recoveredEp = recovered.nextState.cognitiveMap?.episodes.find((e) => e.id === epId);
    assert.equal(getEpisodeAssimilationState(recoveredEp!), 'OWED');
    assert.equal(recoveredEp?.retryCount, 1);

    // Subsequent successful run transitions OWED -> LIVED with grounded learning
    const healthyAi = {
      models: {
        generateContent: async () => ({
          text: JSON.stringify({
            reflectionNote: 'Sinal de sensibilidade à cafeína após as 17h.',
            operations: [
              {
                action: 'create_learning',
                domain: 'energy',
                statement: 'Café após as 17h prejudica o sono.',
                status: 'emerging_hypothesis',
                supportingEpisodeIds: [epId],
                evidenceQuotes: ['tomo café depois das 17h'],
              },
            ],
          }),
        }),
      },
    } as unknown as GoogleGenAI;

    const finalRes = await runCognitiveConsolidationWithGemini({
      state: recovered.nextState,
      ai: healthyAi,
      onClaimBatchPersisted: async (claimedState) => {
        await serverFileGutoRepository.save(userId, claimedState);
      },
    });
    assert.equal(finalRes.ran, true);
    assert.equal(finalRes.episodesProcessed, 1);
    assert.equal(finalRes.createdLearnings.length, 1);
    const livedEp = finalRes.nextState.cognitiveMap?.episodes.find((e) => e.id === epId);
    assert.equal(getEpisodeAssimilationState(livedEp!), 'LIVED');
  } finally {
    await removeDuoDirSafe(userId);
  }
});

test('Beta 1.3: Migração verificável e não-destrutiva de legado dupla-store.json preserva arquivo original', async () => {
  const legacyFile = path.join(DATA_DIR, 'dupla-store.json');
  const legacyUserId = `test-legacy-mig-${Date.now()}`;
  const existedBefore = await fs
    .access(legacyFile)
    .then(() => true)
    .catch(() => false);
  const previousContent = existedBefore ? await fs.readFile(legacyFile, 'utf8') : null;

  try {
    await fs.mkdir(DATA_DIR, { recursive: true });
    const legacyState = createInitialGutoState('2026-05-14');
    legacyState.access.userId = legacyUserId;
    legacyState.settings.userName = 'LEGADO';
    legacyState.xpTotal = 777;

    const existingMap = previousContent ? (JSON.parse(previousContent) as Record<string, unknown>) : {};
    existingMap[legacyUserId] = legacyState;
    await fs.writeFile(legacyFile, JSON.stringify(existingMap, null, 2), 'utf8');

    const report = await serverFileGutoRepository.migrateLegacySingleFileIfPresent();
    assert.equal(report.legacyFileFound, true);
    assert.equal(report.legacyFilePreserved, true);
    assert.ok(report.migratedUserIds.includes(legacyUserId));

    // Legacy file MUST still exist (non-destructive)
    const legacyStillExists = await fs
      .access(legacyFile)
      .then(() => true)
      .catch(() => false);
    assert.equal(legacyStillExists, true);

    // Migrated Duo MUST be readable from isolated per-Duo storage
    const migrated = await serverFileGutoRepository.load(legacyUserId);
    assert.equal(migrated?.settings.userName, 'LEGADO');
    assert.equal(migrated?.xpTotal, 777);
  } finally {
    await removeDuoDirSafe(legacyUserId);
    if (previousContent !== null) {
      await fs.writeFile(legacyFile, previousContent, 'utf8');
    } else {
      await fs.rm(legacyFile, { force: true });
    }
  }
});

test('Beta 1.4: Rotação de segredo HMAC invalida tokens antigos e bloqueia credenciais demo', async () => {
  const oldDemoAdmin = await authenticateLocalUser('admin@guto.studio', 'guto-pilot-2026');
  assert.equal(oldDemoAdmin, null);

  const tokenBefore = await signSessionToken({
    userId: 'rot-1',
    email: 'rot@test.local',
    name: 'Rotação',
    role: 'admin',
    orgId: null,
    linkedUserId: 'admin-root',
    exp: Date.now() + 60_000,
  });
  assert.ok(await verifySessionToken(tokenBefore));

  const rot = await rotateSessionSecret();
  if (rot.rotated) {
    const verifiedAfter = await verifySessionToken(tokenBefore);
    assert.equal(verifiedAfter, null, 'Old session token must be invalid after secret rotation');
  }
});
