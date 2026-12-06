import test from 'node:test';
import assert from 'node:assert/strict';
import type { GoogleGenAI } from '@google/genai';
import { createInitialGutoState } from './guto-seed';
import {
  buildCompactCognitiveContext,
  captureCognitiveEpisode,
  getEpisodeAssimilationState,
  isCognitiveLowSignalMessage,
  recoverInterruptedAssimilations,
  runCognitiveConsolidationWithGemini,
  selectScopedLearningsForConsolidation,
  verifyEvidenceGrounding,
} from './guto-cognitive-map';
import {
  buildGutoBackupAppProperties,
  buildGutoBackupListQuery,
  buildGutoFolderLookupQuery,
  isVerifiedGutoBackupMetadata,
  parseAndValidateGutoDriveBackup,
  serializeGutoDriveBackup,
} from './guto-drive';
import { GOOGLE_DRIVE_SCOPES } from './google-drive-auth';
import type { CognitiveLearning } from './guto-types';

function createMockAi(responseFn: (promptText: string) => string | Error): GoogleGenAI {
  return {
    models: {
      generateContent: async (args: { contents: Array<{ parts: Array<{ text?: string }> }> }) => {
        const promptText = args.contents?.[0]?.parts?.[0]?.text ?? '';
        const out = responseFn(promptText);
        if (out instanceof Error) throw out;
        return { text: out };
      },
    },
  } as unknown as GoogleGenAI;
}

test('Beta1-1: Full episode retention (>135 episodes) without silent 120-item truncation', () => {
  let state = createInitialGutoState('2026-06-01');
  const baseMs = Date.parse('2026-06-01T08:00:00Z');
  for (let i = 1; i <= 135; i += 1) {
    const day = String(((i - 1) % 28) + 1).padStart(2, '0');
    const month = i <= 28 ? '06' : i <= 56 ? '07' : i <= 84 ? '08' : i <= 112 ? '09' : '10';
    const res = captureCognitiveEpisode(state, {
      rawExcerpt: `Episódio real número ${i}: ajustei minha rotina de treino e sono neste dia.`,
      date: `2026-${month}-${day}`,
      nowMs: baseMs + i * 3600_000,
    });
    assert.ok(res.captured, `Episode ${i} should be captured`);
    assert.equal(getEpisodeAssimilationState(res.captured), 'OWED');
    state = res.nextState;
  }
  assert.equal(state.cognitiveMap?.episodes.length, 135);
  assert.equal(state.cognitiveMap?.pendingConsolidationCount, 135);
  assert.match(state.cognitiveMap!.episodes[0].rawExcerpt, /Episódio real número 1:/);
  assert.match(state.cognitiveMap!.episodes[134].rawExcerpt, /Episódio real número 135:/);
});

test('Beta1-2: Short substantive messages are captured while pure phatics are skipped', () => {
  const shortSubstantive = [
    'Dormi mal.',
    'Joelho doeu',
    'Viajo sexta',
    'Odeio peixe',
    'Treinei bem',
    'Sem fome hoje',
  ];
  for (const msg of shortSubstantive) {
    assert.equal(
      isCognitiveLowSignalMessage(msg),
      false,
      `Short meaningful message "${msg}" must NOT be dropped`,
    );
  }

  const phatics = ['Oi', 'Oi Guto', 'Bom dia', 'ok', 'valeu!', 'Ciao Guto', 'Thanks', 'kkk', '👍'];
  for (const msg of phatics) {
    assert.equal(
      isCognitiveLowSignalMessage(msg),
      true,
      `Pure phatic "${msg}" should be skipped`,
    );
  }

  let state = createInitialGutoState('2026-06-10');
  const cap = captureCognitiveEpisode(state, { rawExcerpt: 'Dormi mal.', date: '2026-06-10' });
  assert.ok(cap.captured);
  assert.equal(cap.captured.rawExcerpt, 'Dormi mal.');
  assert.equal(cap.captured.assimilationState, 'OWED');
});

test('Beta1-3: Identical phrasing on different days is preserved; rapid same-day double submit is deduped', () => {
  let state = createInitialGutoState('2026-06-10');
  const t1 = Date.parse('2026-06-10T09:00:00Z');

  const day1 = captureCognitiveEpisode(state, {
    rawExcerpt: 'Dormi mal.',
    date: '2026-06-10',
    nowMs: t1,
  });
  assert.ok(day1.captured);
  state = day1.nextState;

  // Accidental double-click 30 seconds later on same day -> deduped
  const rapidDup = captureCognitiveEpisode(state, {
    rawExcerpt: 'Dormi mal.',
    date: '2026-06-10',
    nowMs: t1 + 30_000,
  });
  assert.equal(rapidDup.captured, null);
  assert.equal(rapidDup.skippedReason, 'same_day_rapid_duplicate');

  // Exact same phrase 3 days later -> distinct real experience!
  const day4 = captureCognitiveEpisode(state, {
    rawExcerpt: 'Dormi mal.',
    date: '2026-06-13',
    nowMs: t1 + 3 * 86_400_000,
  });
  assert.ok(day4.captured, 'Same phrasing on a different day MUST be captured');
  assert.equal(day4.nextState.cognitiveMap?.episodes.length, 2);
});

test('Beta1-4: OWED->MEANT->LIVED/REFUSED bounded batch + crash recovery never marks unpresented episodes LIVED', async () => {
  let state = createInitialGutoState('2026-06-10');
  const baseMs = Date.parse('2026-06-10T08:00:00Z');
  for (let i = 1; i <= 5; i += 1) {
    const cap = captureCognitiveEpisode(state, {
      rawExcerpt: `Dia ${i}: quando durmo tarde fico sem foco na manhã seguinte.`,
      date: `2026-06-${String(10 + i).padStart(2, '0')}`,
      nowMs: baseMs + i * 86_400_000,
    });
    state = cap.nextState;
  }
  const epIds = state.cognitiveMap!.episodes.map((e) => e.id);

  // Simulate an interrupted run where episode 0 was stuck in MEANT 10 minutes ago
  state.cognitiveMap!.episodes[0].assimilationState = 'MEANT';
  state.cognitiveMap!.episodes[0].claimedAt = new Date(Date.now() - 10 * 60_000).toISOString();

  const recovered = recoverInterruptedAssimilations(state);
  assert.deepEqual(recovered.recoveredIds, [epIds[0]]);
  assert.equal(getEpisodeAssimilationState(recovered.nextState.cognitiveMap!.episodes[0]), 'OWED');
  assert.equal(recovered.nextState.cognitiveMap!.episodes[0].retryCount, 1);

  // Run consolidation with maxBatchSize = 2: only first 2 episodes are presented and transitioned!
  const mockAi = createMockAi(() =>
    JSON.stringify({
      reflectionNote: 'Consolidado lote de 2 episódios.',
      livingProfileSummary: 'Pessoa perde foco matinal após noites dormindo tarde.',
      operations: [
        {
          action: 'create_learning',
          domain: 'energy',
          status: 'consolidated',
          statement: 'Dormir tarde reduz significativamente o foco na manhã seguinte.',
          contextCondition: 'manhãs após dormir tarde',
          supportingEpisodeIds: [epIds[0], epIds[1]],
          evidenceQuotes: ['quando durmo tarde fico sem foco'],
        },
        // Attempt to cite episode 4 which was NOT presented in this batch -> MUST be rejected!
        {
          action: 'create_learning',
          domain: 'other',
          status: 'emerging_hypothesis',
          statement: 'Tentativa não apresentada',
          supportingEpisodeIds: [epIds[4]],
          evidenceQuotes: ['qualquer coisa'],
        },
      ],
    }),
  );

  const res = await runCognitiveConsolidationWithGemini({
    state: recovered.nextState,
    ai: mockAi,
    maxBatchSize: 2,
  });

  assert.equal(res.ran, true);
  assert.equal(res.episodesProcessed, 2);
  assert.equal(res.remainingOwedCount, 3);
  assert.equal(res.createdLearnings.length, 1);
  assert.equal(res.rejectedOperationsCount, 1);
  assert.equal(res.livingProfileUpdated, true);
  assert.equal(res.createdLearnings[0].evidenceAnchors?.length, 2);

  const finalEps = res.nextState.cognitiveMap!.episodes;
  assert.equal(getEpisodeAssimilationState(finalEps[0]), 'LIVED');
  assert.equal(getEpisodeAssimilationState(finalEps[1]), 'LIVED');
  // Unpresented episodes 2, 3, 4 MUST remain OWED!
  assert.equal(getEpisodeAssimilationState(finalEps[2]), 'OWED');
  assert.equal(getEpisodeAssimilationState(finalEps[3]), 'OWED');
  assert.equal(getEpisodeAssimilationState(finalEps[4]), 'OWED');

  // If next consolidation fails with invalid JSON, claimed episodes roll back to OWED (never LIVED)
  const failingAi = createMockAi(() => 'NOT VALID JSON AT ALL');
  const failedRes = await runCognitiveConsolidationWithGemini({
    state: res.nextState,
    ai: failingAi,
    maxBatchSize: 2,
  });
  assert.equal(failedRes.episodesProcessed, 0);
  assert.equal(failedRes.remainingOwedCount, 3);
  assert.equal(getEpisodeAssimilationState(failedRes.nextState.cognitiveMap!.episodes[2]), 'OWED');
  assert.equal(failedRes.nextState.cognitiveMap!.episodes[2].retryCount, 1);
});

test('Beta1-5: Relevance-gated cognitive recall blocks unrelated learnings/relations while keeping matching ones', () => {
  const state = createInitialGutoState('2026-06-15');
  state.cognitiveMap = {
    episodes: [],
    livingProfileSummary: 'Treina melhor de manhã e evita peixe.',
    learnings: [
      {
        id: 'lrn-sleep',
        domain: 'energy',
        statement: 'Dormir depois da meia-noite derruba o foco nas reuniões da manhã.',
        contextCondition: 'dias após dormir tarde',
        status: 'consolidated',
        supportingEpisodeIds: ['ep-1', 'ep-2'],
        contradictingEpisodeIds: [],
        validFrom: '2026-06-01',
        createdAt: '2026-06-01T10:00:00Z',
        updatedAt: '2026-06-10T10:00:00Z',
        revisionHistory: [],
      },
      {
        id: 'lrn-knee',
        domain: 'training',
        statement: 'Agachamento profundo incomoda o joelho esquerdo após viagens longas.',
        contextCondition: 'após viagem',
        status: 'consolidated',
        supportingEpisodeIds: ['ep-3', 'ep-4'],
        contradictingEpisodeIds: [],
        validFrom: '2026-06-02',
        createdAt: '2026-06-02T10:00:00Z',
        updatedAt: '2026-06-10T10:00:00Z',
        revisionHistory: [],
      },
    ],
    relations: [
      {
        id: 'rel-1',
        subject: 'Lucas',
        relation: 'prefere_evitar',
        object: 'tilápia e peixes brancos',
        evidenceEpisodeIds: ['ep-5'],
        validFrom: '2026-06-05',
        recordedAt: '2026-06-05T10:00:00Z',
      },
    ],
    pendingConsolidationCount: 0,
  };

  // Unrelated question -> 0 learnings & 0 relations leaked!
  const unrelated = buildCompactCognitiveContext(
    state,
    'Que horas fecha a farmácia perto do metrô?',
  );
  assert.equal(unrelated.activeLearnings.length, 0);
  assert.equal(unrelated.activeRelations.length, 0);

  // Relevant knee question -> returns ONLY knee learning!
  const kneeQuery = buildCompactCognitiveContext(
    state,
    'Meu joelho esquerdo está estranho para fazer agachamento depois da viagem.',
  );
  assert.equal(kneeQuery.activeLearnings.length, 1);
  assert.equal(kneeQuery.activeLearnings[0].id, 'lrn-knee');
  assert.equal(kneeQuery.activeRelations.length, 0);
  assert.ok(kneeQuery.livingProfileSummary?.includes('Treina melhor'));

  // Scoped consolidation only brings relevant learnings into incremental batch
  const scoped = selectScopedLearningsForConsolidation({
    allActiveLearnings: state.cognitiveMap.learnings as CognitiveLearning[],
    batchEpisodes: [
      {
        id: 'ep-new',
        date: '2026-06-15',
        recordedAt: '2026-06-15T09:00:00Z',
        source: 'chat',
        rawExcerpt: 'Voltei de viagem e o joelho esquerdo incomodou no agachamento.',
        domainHint: 'training',
        surprisalScore: 0.8,
        assimilationState: 'OWED',
        consolidated: false,
      },
    ],
    mode: 'incremental',
  });
  assert.equal(scoped.length, 1);
  assert.equal(scoped[0].id, 'lrn-knee');
});

test('Beta1-6: Evidence grounding rejects fabricated quotes and unpresented episode IDs', () => {
  const presented = new Map([
    [
      'ep-1',
      {
        id: 'ep-1',
        date: '2026-06-10',
        recordedAt: '2026-06-10T10:00:00Z',
        source: 'chat' as const,
        rawExcerpt: 'Quando corro na chuva fico gripado na semana seguinte.',
        domainHint: 'energy' as const,
        surprisalScore: 0.8,
        assimilationState: 'MEANT' as const,
        consolidated: false,
      },
    ],
  ]);

  const fabricatedQuote = verifyEvidenceGrounding({
    episodeIds: ['ep-1'],
    presentedEpisodeMap: presented,
    statementText: 'Adora correr na neve',
    evidenceQuotes: ['adoro correr na neve todos os dias'],
  });
  assert.equal(fabricatedQuote.grounded, false);
  assert.equal(fabricatedQuote.rejectionReason, 'fabricated_evidence_quote');

  const valid = verifyEvidenceGrounding({
    episodeIds: ['ep-1'],
    presentedEpisodeMap: presented,
    statementText: 'Correr na chuva costuma deixar gripado.',
    evidenceQuotes: ['corro na chuva fico gripado'],
  });
  assert.equal(valid.grounded, true);
  assert.deepEqual(valid.verifiedIds, ['ep-1']);
});

test('Beta1-7: Google Drive least-privilege drive.file isolation + 403 non-GUTO guard + 100% round-trip restore', () => {
  // 1) Least-privilege scope ONLY
  assert.deepEqual([...GOOGLE_DRIVE_SCOPES], ['https://www.googleapis.com/auth/drive.file']);

  // 2) Folder & list queries restrict strictly to GUTO folder + appProperties
  const folderQ = buildGutoFolderLookupQuery();
  assert.match(folderQ, /name = 'GUTO'/);
  assert.match(folderQ, /gutoApp/);
  assert.match(folderQ, /gutoFolder/);

  const listQ = buildGutoBackupListQuery('folder-guto-123');
  assert.match(listQ, /'folder-guto-123' in parents/);
  assert.match(listQ, /gutoBackup/);

  // 3) Ownership & origin validation blocks non-GUTO files (403)
  assert.equal(
    isVerifiedGutoBackupMetadata(
      {
        id: 'file-external-999',
        name: 'imposto-de-renda.pdf',
        mimeType: 'application/pdf',
        parents: ['root'],
        trashed: false,
      },
      'folder-guto-123',
    ).valid,
    false,
  );
  assert.equal(
    isVerifiedGutoBackupMetadata(
      {
        id: 'file-spoof-json',
        name: 'other.json',
        mimeType: 'application/json',
        parents: ['folder-guto-123'],
        trashed: false,
        appProperties: {},
      },
      'folder-guto-123',
    ).valid,
    false,
  );
  assert.equal(
    isVerifiedGutoBackupMetadata(
      {
        id: 'file-outside-folder',
        name: 'guto-backup.json',
        mimeType: 'application/json',
        parents: ['some-other-folder'],
        trashed: false,
        appProperties: { gutoApp: 'true', gutoBackup: 'true' },
      },
      'folder-guto-123',
    ).valid,
    false,
  );

  // Verified GUTO backup inside GUTO folder passes!
  const richState = createInitialGutoState('2026-06-20');
  richState.settings.userName = 'Camila';
  richState.xpTotal = 1480;
  richState.learnedLoadsByExercise = {
    'ex-supino': {
      exerciseKey: 'ex-supino',
      exerciseName: 'Supino reto com halteres',
      previousLoadKg: 24,
      nextLoadKg: 26,
      decision: 'PROGRESS',
      reasonCode: 'DOUBLE_PROGRESSION_EARNED',
      repTarget: '8-12',
      updatedOnDate: '2026-06-20',
      updatedAt: '2026-06-20T12:00:00Z',
    },
  };
  richState.cognitiveMap = {
    episodes: [
      {
        id: 'ep-rt-1',
        date: '2026-06-18',
        recordedAt: '2026-06-18T11:00:00Z',
        source: 'chat',
        rawExcerpt: 'Treinar cedo antes das 8h melhora meu humor o dia inteiro.',
        domainHint: 'routine',
        surprisalScore: 0.85,
        assimilationState: 'LIVED',
        assimilatedAt: '2026-06-19T04:05:00Z',
        consolidated: true,
      },
    ],
    learnings: [
      {
        id: 'lrn-rt-1',
        domain: 'routine',
        statement: 'Treinar antes das 8h sustenta humor e energia ao longo do dia.',
        contextCondition: 'dias úteis',
        status: 'consolidated',
        supportingEpisodeIds: ['ep-rt-1'],
        contradictingEpisodeIds: [],
        evidenceAnchors: [
          {
            episodeId: 'ep-rt-1',
            excerpt: 'Treinar cedo antes das 8h melhora meu humor o dia inteiro.',
          },
        ],
        validFrom: '2026-06-18',
        createdAt: '2026-06-19T04:05:00Z',
        updatedAt: '2026-06-19T04:05:00Z',
        revisionHistory: [],
      },
    ],
    relations: [
      {
        id: 'rel-rt-1',
        subject: 'Camila',
        relation: 'treina_melhor_em',
        object: 'manhã antes das 8h',
        evidenceEpisodeIds: ['ep-rt-1'],
        validFrom: '2026-06-18',
        recordedAt: '2026-06-19T04:05:00Z',
      },
    ],
    livingProfileSummary: 'Camila rende muito melhor treinando antes das 8h.',
    lastConsolidatedAt: '2026-06-19T04:05:00Z',
    lastRemSynthesisAt: '2026-06-20T04:05:00Z',
    pendingConsolidationCount: 0,
  };

  const props = buildGutoBackupAppProperties(richState);
  assert.equal(
    isVerifiedGutoBackupMetadata(
      {
        id: 'file-guto-ok',
        name: 'guto-dupla-camila-2026-06-20.json',
        mimeType: 'application/json',
        parents: ['folder-guto-123'],
        trashed: false,
        appProperties: props,
      },
      'folder-guto-123',
    ).valid,
    true,
  );

  // 4) 100% round-trip serialization & restore integrity
  const serialized = serializeGutoDriveBackup(richState);
  const restored = parseAndValidateGutoDriveBackup(serialized);
  assert.equal(restored.ok, true);
  if (restored.ok) {
    assert.equal(restored.state.settings.userName, 'Camila');
    assert.equal(restored.state.xpTotal, 1480);
    assert.equal(restored.state.learnedLoadsByExercise?.['ex-supino']?.nextLoadKg, 26);
    assert.equal(restored.state.cognitiveMap?.episodes.length, 1);
    assert.equal(restored.state.cognitiveMap?.episodes[0].assimilationState, 'LIVED');
    assert.equal(restored.state.cognitiveMap?.learnings.length, 1);
    assert.equal(restored.state.cognitiveMap?.learnings[0].evidenceAnchors?.length, 1);
    assert.equal(restored.state.cognitiveMap?.relations.length, 1);
    assert.equal(
      restored.state.cognitiveMap?.livingProfileSummary,
      'Camila rende muito melhor treinando antes das 8h.',
    );
  }
});
