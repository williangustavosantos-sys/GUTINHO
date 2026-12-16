import test from 'node:test';
import { isolateTestDataDir } from './guto-test-data-dir';
const TEST_DATA_DIR = isolateTestDataDir('guto-studio-workout-gate-');
void TEST_DATA_DIR;
import assert from 'node:assert/strict';
import { applyInitialCalibration, completeActivationPacto } from './guto-engine';
import { serverFileGutoRepository } from './guto-storage';
import {
  createStudioStudent,
  reviewCustomExerciseByAdmin,
  submitCustomExerciseByCoach,
  syncApprovedCustomExercisesIntoCatalog,
  updateStudentOfficialWeeklyPlanByCoach,
} from './guto-studio';
import { getCatalogById } from './guto-exercise-catalog';
import type { WeeklyPlanDay } from './guto-types';

// Gate 15A (Est.2): B2 mídia bloqueia de fato + catalogId gravado;
// B3 custom aprovado pelo Admin vira prescritível; allowSessionAdaptation
// é configurável pelo Coach.

const CAL = {
  country: 'Brasil',
  city: 'São Paulo',
  sex: 'masculino' as const,
  age: 30,
  weightKg: 80,
  heightCm: 178,
  fitnessLevel: 'treinando' as const,
  dietaryRestrictions: '',
  eatsEverything: true,
  limitations: '',
  trainingLocation: 'academia',
};

const COACH = { actorId: 'coach-marco-rossi', actorName: 'Coach Marco Rossi', role: 'coach' as const, canPrescribeWorkout: true };

async function makeStudent(name: string) {
  const created = await createStudioStudent({
    organizationId: 'org-movimento-milano',
    coachId: 'coach-marco-rossi',
    name,
    email: `gate-${name.toLowerCase().replace(/\s+/g, '-')}-${Date.now()}@example.test`,
    language: 'pt-BR',
    activeDate: '2026-06-01',
  });
  let state = applyInitialCalibration(created.initialState, CAL, 'recomposicao');
  state = completeActivationPacto(state);
  await serverFileGutoRepository.save(created.student.userId, state);
  return created.student.userId;
}

function daysWith(kbId: string, name: string): WeeklyPlanDay[] {
  const base: WeeklyPlanDay[] = Array.from({ length: 7 }, (_, i) => ({
    dayOfWeek: i as WeeklyPlanDay['dayOfWeek'],
    title: i === 1 ? 'Treino A' : 'Descanso',
    isRestDay: i !== 1,
    focus: '',
    durationMin: i === 1 ? 60 : 0,
    scheduledTime: '07:00',
    exercises: [],
  }));
  base[1].exercises = [
    {
      id: 'ex-1',
      name,
      kbId,
      muscleGroup: 'peito',
      restSeconds: 90,
      sets: [
        { id: 's1', reps: 10, weightKg: 40, completed: false },
        { id: 's2', reps: 10, weightKg: 40, completed: false },
        { id: 's3', reps: 10, weightKg: 40, completed: false },
      ],
    },
  ];
  return base;
}

test('B2: exercício sem mídia válida BLOQUEIA a publicação (não é aviso)', async () => {
  const userId = await makeStudent('Bloqueio Midia');
  const before = await serverFileGutoRepository.load(userId);
  await assert.rejects(
    () =>
      updateStudentOfficialWeeklyPlanByCoach({
        userId,
        coachName: 'Coach Marco Rossi',
        planName: 'Ficha Inválida',
        days: daysWith('exercicio-que-nao-existe', 'Exercício Inventado'),
        actor: COACH,
      }),
    /Publicação bloqueada/,
  );
  const after = await serverFileGutoRepository.load(userId);
  assert.equal(after?.weeklyPlan.planVersion, before?.weeklyPlan.planVersion, 'plano não pode mudar quando bloqueado');
  assert.equal(after?.weeklyPlan.prescribedBy === 'coach' && after?.weeklyPlan.coachName === 'Coach Marco Rossi', false);
});

test('B2/ASA: publicação válida grava catalogId resolvido e respeita allowSessionAdaptation=false', async () => {
  const userId = await makeStudent('Publica Valida');
  const view = await updateStudentOfficialWeeklyPlanByCoach({
    userId,
    coachName: 'Coach Marco Rossi',
    planName: 'Ficha Oficial',
    days: daysWith('supino-reto-barra', 'Supino reto com barra'),
    allowSessionAdaptation: false,
    actor: COACH,
  });
  assert.ok(view);
  const stored = await serverFileGutoRepository.load(userId);
  const ex = stored?.weeklyPlan.days[1].exercises[0];
  assert.equal(ex?.catalogId, 'supino_reto', 'catalogId resolvido via mapa KB->catálogo');
  assert.equal(stored?.weeklyPlan.allowSessionAdaptation, false);
});

test('B3: custom aprovado pelo Admin entra no catálogo e pode ser prescrito', async () => {
  const submitted = await submitCustomExerciseByCoach({
    orgId: 'org-movimento-milano',
    coachId: 'coach-marco-rossi',
    coachName: 'Coach Marco Rossi',
    name: 'Remada customizada do Marco',
    muscleGroup: 'costas',
    videoUrl: '/exercise/visuals/costas/remada_cavalinho.mp4',
    durationSec: 25,
    fileSizeMb: 4.2,
    resolutionHeight: 720,
    hasAudio: false,
  });
  assert.equal(submitted.ok, true, submitted.ok ? '' : submitted.error);
  if (!submitted.ok) return;
  // Antes da aprovação: fora do catálogo.
  await syncApprovedCustomExercisesIntoCatalog();
  assert.equal(getCatalogById(`custom_${submitted.submission.id}`), undefined);

  const reviewed = await reviewCustomExerciseByAdmin({
    submissionId: submitted.submission.id,
    decision: 'approved',
    reviewerName: 'Admin GUTO',
  });
  assert.equal(reviewed.ok, true);
  const count = await syncApprovedCustomExercisesIntoCatalog();
  assert.ok(count >= 1);
  const entry = getCatalogById(`custom_${submitted.submission.id}`);
  assert.ok(entry, 'custom aprovado precisa entrar no catálogo agregado');
  assert.equal(entry?.canonicalNamePt, 'Remada customizada do Marco');
});
