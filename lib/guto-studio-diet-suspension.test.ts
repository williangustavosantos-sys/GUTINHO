import test from 'node:test';
import { isolateTestDataDir } from './guto-test-data-dir';
const TEST_DATA_DIR = isolateTestDataDir('guto-studio-diet-suspension-');
void TEST_DATA_DIR;
import assert from 'node:assert/strict';
import { applyInitialCalibration, completeActivationPacto } from './guto-engine';
import { serverFileGutoRepository } from './guto-storage';
import {
  createStudioStudent,
  setStudentOfficialDietSuspension,
  updateStudentOfficialDietByProfessional,
} from './guto-studio';

// D1 (Est.2): o profissional habilitado suspende e reativa a dieta prescrita;
// a suspensão fica registrada no plano e no histórico, sem apagar a dieta.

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

test('D1: suspender e reativar a dieta oficial pelo profissional', async () => {
  const created = await createStudioStudent({
    organizationId: 'org-movimento-milano',
    coachId: 'coach-marco-rossi',
    name: 'Aluno Suspensao',
    email: `susp-${Date.now()}@example.test`,
    language: 'pt-BR',
    activeDate: '2026-06-01',
  });
  let state = applyInitialCalibration(created.initialState, CAL, 'recomposicao');
  state = completeActivationPacto(state);
  await serverFileGutoRepository.save(created.student.userId, state);
  const userId = created.student.userId;

  const published = await updateStudentOfficialDietByProfessional({
    userId,
    authorId: 'nutri-1',
    authorName: 'Dra. Nutri',
    sourceLabel: 'Dieta Oficial (Dra. Nutri)',
    slots: [
      {
        category: 'cafe',
        label: 'Café da manhã',
        targetTime: '07:30',
        items: [
          { id: 'i1', foodKey: 'eggs', name: 'Ovos', grams: 100, calories: 0, proteinGrams: 0, carbsGrams: 0, fatGrams: 0 },
        ],
      },
    ],
  });
  assert.equal(published.ok, true);

  const suspended = await setStudentOfficialDietSuspension({
    userId,
    suspended: true,
    reason: 'Reavaliação após exame de sangue.',
  });
  assert.equal(suspended.ok, true);
  if (suspended.ok) {
    assert.equal(suspended.view.dietPlan.suspended, true);
    assert.equal(suspended.view.dietPlan.suspensionReason, 'Reavaliação após exame de sangue.');
    assert.equal(suspended.view.dietPlan.slots.length, 1, 'suspender não apaga a dieta');
  }
  const stored = await serverFileGutoRepository.load(userId);
  assert.equal(stored?.dietPlan.suspended, true);
  assert.ok(
    stored?.prescriptionHistory?.some((h) => h.changeKind === 'professional_suspension'),
    'histórico registra a suspensão',
  );

  const reactivated = await setStudentOfficialDietSuspension({ userId, suspended: false });
  assert.equal(reactivated.ok, true);
  if (reactivated.ok) {
    assert.equal(reactivated.view.dietPlan.suspended, undefined);
    assert.equal(reactivated.view.dietPlan.suspensionReason, undefined);
  }
});
