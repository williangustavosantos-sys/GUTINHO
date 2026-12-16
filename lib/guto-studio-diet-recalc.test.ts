import test from 'node:test';
import { isolateTestDataDir } from './guto-test-data-dir';
const TEST_DATA_DIR = isolateTestDataDir('guto-studio-diet-recalc-');
void TEST_DATA_DIR;
import assert from 'node:assert/strict';

import { applyInitialCalibration, completeActivationPacto } from './guto-engine';
import { serverFileGutoRepository } from './guto-storage';
import {
  createStudioStudent,
  recalculatePrescribedSlots,
  updateStudentOfficialDietByProfessional,
} from './guto-studio';
import type { PrescribedMealSlot } from './guto-types';

// Gate 15A (Est.2): o servidor recalcula os macros da dieta publicada e
// carimba a versão de segurança alimentar contra a qual validou.

test('recalculatePrescribedSlots ignora os macros do navegador e usa o catálogo', () => {
  const slots: PrescribedMealSlot[] = [
    {
      category: 'cafe',
      label: 'Café da manhã',
      targetTime: '07:30',
      items: [
        { id: 'i1', foodKey: 'eggs', name: 'Ovos', grams: 100, calories: 9999, proteinGrams: 999, carbsGrams: 999, fatGrams: 999 },
        { id: 'i2', foodKey: 'alimento_livre_da_nutri', name: 'Receita caseira', grams: 80, calories: 210, proteinGrams: 9, carbsGrams: 20, fatGrams: 10 },
      ],
    },
  ];
  const out = recalculatePrescribedSlots(slots);
  // eggs no catálogo: 143 kcal, 12.6 P, 0.7 C, 9.5 F por 100 g.
  assert.equal(out[0].items[0].calories, 143);
  assert.equal(out[0].items[0].proteinGrams, 13);
  assert.equal(out[0].items[0].carbsGrams, 1);
  assert.equal(out[0].items[0].fatGrams, 10);
  // Fora do catálogo: valores do autor preservados.
  assert.equal(out[0].items[1].calories, 210);
});

test('Publicação profissional grava macros recalculados e carimba validatedAgainstFoodVersion', async () => {
  const created = await createStudioStudent({
    organizationId: 'org-movimento-milano',
    coachId: 'coach-marco-rossi',
    name: 'Aluno Recalc',
    email: `recalc-${Date.now()}@example.test`,
    language: 'pt-BR',
    activeDate: '2026-06-01',
  });
  let state = created.initialState;
  state = applyInitialCalibration(
    state,
    {
      country: 'Brasil',
      city: 'São Paulo',
      sex: 'masculino',
      age: 30,
      weightKg: 80,
      heightCm: 178,
      fitnessLevel: 'treinando',
      dietaryRestrictions: '',
      eatsEverything: true,
      limitations: '',
      trainingLocation: 'academia',
    },
    'recomposicao',
  );
  state = completeActivationPacto(state);
  const userId = state.access.userId;
  await serverFileGutoRepository.save(userId, state);

  const res = await updateStudentOfficialDietByProfessional({
    userId,
    authorId: 'nutri-1',
    authorName: 'Dra. Teste',
    sourceLabel: 'Dieta Teste',
    slots: [
      {
        category: 'cafe',
        label: 'Café da manhã',
        targetTime: '07:30',
        items: [
          { id: 'i1', foodKey: 'eggs', name: 'Ovos', grams: 150, calories: 9999, proteinGrams: 999, carbsGrams: 999, fatGrams: 999 },
        ],
      },
    ],
    actor: { role: 'nutritionist', actorId: 'nutri-1', actorName: 'Dra. Teste', canPrescribeDiet: true },
  });
  assert.equal(res.ok, true, res.ok ? '' : res.error);
  const stored = await serverFileGutoRepository.load(userId);
  assert.ok(stored);
  const item = stored.dietPlan.slots[0].items[0];
  // 150 g de eggs: 143*1.5=214.5→215 kcal (round), 12.6*1.5=18.9→19 P.
  assert.equal(item.calories, 215);
  assert.equal(item.proteinGrams, 19);
  assert.equal(stored.dietPlan.validatedAgainstFoodVersion, stored.foodSafetyVersion ?? 0);
  assert.equal(stored.dietPlan.prescribedBy, 'nutritionist');
});
