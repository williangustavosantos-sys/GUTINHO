import test from 'node:test';
import assert from 'node:assert/strict';
import { createCleanOnboardingState } from './guto-seed';
import { scanDeterministicProactiveTriggers } from './guto-proactive';
import type { GutoState } from './guto-types';

// Est.4 — Proatividade: detector de lesão lê as fontes oficiais via
// collectActivePhysicalLimitations (inclui calibration.limitations);
// viagens detectadas pelo Percurso em PT/IT/EN; dormência NÃO pausa
// a proatividade no Beta 1 (decisão intencional do fundador).

function baseState(): GutoState {
  const state = createCleanOnboardingState({ dateIso: '2026-06-01' });
  state.activation.completed = true;
  state.activeDate = '2026-06-01';
  return state;
}

test('lesão declarada na calibragem (sem memória nem fato) colide com o treino de hoje', () => {
  const state = baseState();
  state.activation.calibration.limitations = 'dor no joelho direito';
  state.workout = {
    ...state.workout,
    status: 'pendente',
    title: 'Treino de pernas',
    exercises: [
      {
        id: 'ex-agach',
        kbId: 'agachamento-livre',
        name: 'Agachamento livre',
        muscleGroup: 'pernas',
        restSeconds: 120,
        sets: [{ id: 's1', reps: 8, weightKg: 60, completed: false }],
      },
    ],
  };
  const scan = scanDeterministicProactiveTriggers(state, { enforceQuietHours: false });
  assert.ok(
    scan.triggers.some((t) => t.kind === 'injury_vs_workout'),
    `esperava injury_vs_workout; gatilhos: ${scan.triggers.map((t) => t.kind).join(', ')}`,
  );
});

test('viagem em inglês pelo Percurso (título) e por categoria disparam os gatilhos', () => {
  const state = baseState();
  state.commitments = [
    {
      id: 'cmt-en',
      date: '2026-06-02',
      startTime: '09:00',
      endTime: '11:00',
      title: 'Flight to Lisbon',
      category: 'pessoal',
      priority: 'alta',
      status: 'pendente',
      source: 'manual',
    },
    {
      id: 'cmt-cat',
      date: '2026-06-02',
      startTime: '18:00',
      endTime: '19:00',
      title: 'Lisboa',
      category: 'viagem',
      priority: 'media',
      status: 'pendente',
      source: 'manual',
    },
  ];
  const scan = scanDeterministicProactiveTriggers(state, { enforceQuietHours: false });
  const travel = scan.triggers.filter((t) => t.kind === 'upcoming_travel');
  assert.equal(travel.length, 2, `esperava 2 upcoming_travel; veio: ${JSON.stringify(scan.triggers.map((t) => t.kind))}`);
});

test('vínculo dormente NÃO silencia a varredura no Beta 1', () => {
  const state = baseState();
  state.relationshipLifecycle = {
    state: 'DORMANT_PENDING_VALIDATION',
    lastPresenceDay: '2026-05-01',
    consecutiveAbsenceDays: 31,
    enteredStateAt: '2026-05-20T00:00:00.000Z',
    lastEvaluatedAt: '2026-06-01T00:00:00.000Z',
  };
  state.commitments = [
    {
      id: 'cmt-dorm',
      date: '2026-06-02',
      startTime: '08:00',
      endTime: '09:00',
      title: 'Viagem a trabalho',
      category: 'viagem',
      priority: 'alta',
      status: 'pendente',
      source: 'manual',
    },
  ];
  const scan = scanDeterministicProactiveTriggers(state, { enforceQuietHours: false });
  assert.ok(scan.triggers.some((t) => t.kind === 'upcoming_travel'));
  assert.ok(!scan.silenceReason?.includes('DORMANT'), 'dormência não pode ser a razão de silêncio');
});
