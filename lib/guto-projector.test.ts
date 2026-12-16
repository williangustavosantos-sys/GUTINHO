import test from 'node:test';
import assert from 'node:assert/strict';
import { createCleanOnboardingState } from './guto-seed';
import { applyInitialCalibration, completeActivationPacto } from './guto-engine';
import { buildPromptLayers } from './guto-agent';
import { buildReadyContextDossier } from './guto-memory';
import { executeGutoCapability } from './guto-capabilities';
import type { GutoState } from './guto-types';

// Missão Beta 1 (Est.1): projetor único na ordem do fundador + relacional
// pequena com teto + fatia cognitiva fora do caminho do chat.

function makeState(dateIso: string): GutoState {
  let state = createCleanOnboardingState({ dateIso, partnerName: 'Marina', language: 'pt-BR' });
  state = applyInitialCalibration(
    state,
    {
      ...state.activation.calibration,
      country: 'Brasil',
      city: 'São Paulo',
      weightKg: 64,
      limitations: 'Joelho esquerdo incomoda ao correr',
    },
    'recomposicao',
  );
  return completeActivationPacto(state);
}

test('Pulso segue a ordem do fundador: Percurso → Dieta → Treino → Missão/XP → Perfil → agregado', () => {
  let state = makeState('2026-06-08');
  state = {
    ...state,
    foodRestrictions: [
      {
        id: 'fr-gluten',
        rawText: 'intolerância a glúten',
        normalizedTarget: 'glúten',
        classification: 'intolerance',
        status: 'confirmed',
        source: 'chat',
        recordedAt: '2026-06-08T08:00:00.000Z',
        updatedAt: '2026-06-08T08:00:00.000Z',
      },
    ],
    commitments: [
      {
        id: 'c-trip',
        date: '2026-06-10',
        endDate: '2026-06-12',
        startTime: '08:00',
        endTime: '18:00',
        title: 'Viagem a trabalho',
        category: 'viagem',
        priority: 'alta',
        status: 'pendente',
        source: 'guto',
      },
    ],
    workoutHistory: [
      { ...state.workoutHistory[0], date: '2026-06-06', status: 'concluido', adapted: false },
      { ...state.workoutHistory[0], date: '2026-06-07', status: 'concluido', adapted: true },
    ] as GutoState['workoutHistory'],
    xpByDate: { '2026-06-06': 30, '2026-06-07': 30 },
  };

  const layers = buildPromptLayers(state, { userMessage: 'Como estou?' });
  const json = layers.fullSystemInstruction.slice(
    layers.fullSystemInstruction.indexOf('Dossiê pronto da Dupla: '),
  );
  const idx = (k: string) => json.indexOf(`"${k}"`);
  assert.ok(idx('upcomingCommitments') > -1, 'percurso presente');
  assert.ok(idx('confirmedFoodRestrictions') > idx('upcomingCommitments'), 'dieta depois do percurso');
  assert.ok(idx('nutritionToday') > idx('confirmedFoodRestrictions'), 'dados da dieta depois das observações');
  assert.ok(idx('activePhysicalLimitations') > idx('nutritionToday'), 'treino depois da dieta');
  assert.ok(idx('officialMissionToday') > idx('activePhysicalLimitations'), 'missão depois do treino');
  assert.ok(idx('profile') > idx('officialMissionToday'), 'perfil depois da missão');
  assert.ok(idx('agregadoSemanal') > idx('profile'), 'agregado semanal presente após o perfil');

  const pulse = layers.contextDossierJson as Record<string, unknown>;
  const agg = pulse.agregadoSemanal as { treinosConcluidos7d: number; treinosAdaptados7d: number; xp7d: number };
  assert.equal(agg.treinosConcluidos7d, 2);
  assert.equal(agg.treinosAdaptados7d, 1);
  assert.equal(agg.xp7d, 60);
  const upcoming = pulse.upcomingCommitments as Array<{ endDate?: string }>;
  assert.equal(upcoming[0].endDate, '2026-06-12', 'percurso expõe a volta da viagem');
});

test('Relacional complementar tem teto de 15 itens no pulso', async () => {
  let state = makeState('2026-06-08');
  for (let i = 0; i < 20; i += 1) {
    const out = executeGutoCapability(state, 'record_relational_memory', {
      content: `Prefere treinar ouvindo a playlist número ${i} bem alta`,
      category: 'preferencia',
      permanence: 'permanent',
    });
    assert.equal(out.result.ok, true, out.result.summary);
    state = out.nextState;
  }
  const dossier = await buildReadyContextDossier({ state, userMessage: 'treino de hoje', embeddingClient: null });
  const layers = buildPromptLayers(state, { userMessage: 'treino de hoje', dossier });
  const pulse = layers.contextDossierJson as Record<string, unknown>;
  const prefs = (pulse.operationalFacts as { preferencesAndRoutine: string[] } | undefined)
    ?.preferencesAndRoutine.length ?? 0;
  const mems = (pulse.relevantMemories as unknown[] | undefined)?.length ?? 0;
  const unresolved = (pulse.unresolvedSituations as unknown[] | undefined)?.length ?? 0;
  assert.ok(prefs + mems + unresolved <= 15, `relacional estourou o teto: ${prefs}+${mems}+${unresolved}`);
  assert.ok(prefs + mems + unresolved > 0, 'relacional não pode sumir do pulso');
});

test('Fatia cognitiva explicitamente vazia: nada do mapa cognitivo entra no pulso', () => {
  const state = makeState('2026-06-08');
  const layers = buildPromptLayers(state, {
    userMessage: 'oi',
    cognitiveSlice: { activeLearnings: [], activeRelations: [], retrievalMode: 'lexical_fallback' },
  });
  const pulse = layers.contextDossierJson as Record<string, unknown>;
  assert.equal('cognitiveLearnings' in pulse, false);
  assert.equal('cognitiveRelations' in pulse, false);
  assert.equal('livingProfileSummary' in pulse, false);
});
