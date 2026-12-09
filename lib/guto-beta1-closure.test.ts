import test from 'node:test';
import { isolateTestDataDir } from './guto-test-data-dir';
const TEST_DATA_DIR = isolateTestDataDir('guto-beta1-closure-');
import assert from 'node:assert/strict';
import {
  authenticateLocalUser,
  deleteLocalUserByEmail,
  type AuthSessionPayload,
} from './guto-auth';
import {
  calculateNutritionTargetV2,
  generateFullDayPlanWithHighs,
  resolveAdaptiveMealSchedule,
} from './guto-highs-nutrition';
import {
  createStudioCoach,
  createStudioStudent,
  getStudioDirectory,
  redeemInviteCode,
  resolveCoachRecordForSession,
} from './guto-studio';
import {
  deleteDuoFromPostgres,
  isCloudSqlConfigured,
  loadStudioDirectoryFromPostgres,
  saveStudioDirectoryToPostgres,
} from '../src/db/guto-pg-repository.ts';

async function cleanupSyntheticTestEntities(params: {
  emails: string[];
  userIds: string[];
  coachIds?: string[];
}) {
  for (const email of params.emails) {
    await deleteLocalUserByEmail(email).catch(() => false);
  }
  if (isCloudSqlConfigured()) {
    for (const uid of params.userIds) {
      await deleteDuoFromPostgres(uid).catch(() => null);
    }
    const dir = await loadStudioDirectoryFromPostgres();
    if (dir) {
      const emailSet = new Set(params.emails.map((e) => e.toLowerCase()));
      const uidSet = new Set(params.userIds);
      const coachSet = new Set(params.coachIds ?? []);
      dir.students = dir.students.filter(
        (s) => !emailSet.has((s.email || '').toLowerCase()) && !uidSet.has(s.userId),
      );
      if (coachSet.size > 0) {
        dir.coaches = dir.coaches.filter((c) => !coachSet.has(c.id));
      }
      await saveStudioDirectoryToPostgres(dir);
    }
  }
}

test('Auth hardening: blocks GUTO-BETA account takeover, placeholder passwords, invite replay, and concurrent double-activation', async () => {
  const stamp = Date.now();
  const indEmail = `synth-ind-${stamp}@synth-test.local`;
  const stuEmail = `synth-stu-${stamp}@synth-test.local`;
  const attackerEmail = `synth-atk-${stamp}@synth-test.local`;
  const createdUserIds: string[] = [];

  try {
    // 1. Placeholder dots password MUST be rejected
    const badDots = await redeemInviteCode({
      inviteCode: 'GUTO-BETA',
      email: indEmail,
      password: '••••••••',
      language: 'pt-BR',
    });
    assert.equal(badDots.ok, false);
    if (!badDots.ok) assert.equal(badDots.status, 400);

    // 2. Short password (<8 chars) MUST be rejected
    const badShort = await redeemInviteCode({
      inviteCode: 'GUTO-BETA',
      email: indEmail,
      password: '123',
      language: 'pt-BR',
    });
    assert.equal(badShort.ok, false);

    // 3. Legitimate first-time activation with real password under internal GUTO Individual org + Coach
    const first = await redeemInviteCode({
      inviteCode: 'GUTO-BETA',
      email: indEmail,
      password: 'RealPassword#2026',
      language: 'pt-BR',
    });
    assert.equal(first.ok, true);
    if (!first.ok) throw new Error('expected ok');
    createdUserIds.push(first.state.access.userId);
    assert.equal(first.state.access.tenantId, 'org-guto-individual');
    assert.ok(first.sessionToken.length > 20);

    // 4. Account takeover attempt: attacker knows indEmail + GUTO-BETA -> MUST FAIL (409) and never leak state
    const hijack = await redeemInviteCode({
      inviteCode: 'GUTO-BETA',
      email: indEmail,
      password: 'AttackerPassword#999',
      language: 'pt-BR',
    });
    assert.equal(hijack.ok, false);
    if (!hijack.ok) assert.equal(hijack.status, 409);

    // 5. Returning user authenticates ONLY with their real scrypt password
    const wrongPassAuth = await authenticateLocalUser(indEmail, 'WrongPassword#123');
    assert.equal(wrongPassAuth, null);
    const validAuth = await authenticateLocalUser(indEmail, 'RealPassword#2026');
    assert.ok(validAuth);
    assert.equal(validAuth.user.linkedUserId, first.state.access.userId);

    // 6. Studio invite created by Coach: wrong email blocked (403), concurrent race activates ONLY ONCE, replay blocked (409)
    const createdStudent = await createStudioStudent({
      organizationId: 'org-movimento-milano',
      coachId: 'coach-marco-rossi',
      name: 'Synth Studio Aluno',
      email: stuEmail,
      language: 'it-IT',
    });
    createdUserIds.push(createdStudent.student.userId);

    const wrongEmailAttempt = await redeemInviteCode({
      inviteCode: createdStudent.student.inviteCode,
      email: attackerEmail,
      password: 'AttackerPassword#999',
    });
    assert.equal(wrongEmailAttempt.ok, false);
    if (!wrongEmailAttempt.ok) assert.equal(wrongEmailAttempt.status, 403);

    // Concurrency test: 2 simultaneous redemption attempts for the same unused Studio invite
    const [r1, r2] = await Promise.all([
      redeemInviteCode({
        inviteCode: createdStudent.student.inviteCode,
        email: stuEmail,
        password: 'StudentRealPass#2026',
        language: 'it-IT',
      }),
      redeemInviteCode({
        inviteCode: createdStudent.student.inviteCode,
        email: stuEmail,
        password: 'StudentRealPass#2026',
        language: 'it-IT',
      }),
    ]);
    const okCount = [r1, r2].filter((r) => r.ok).length;
    const conflictCount = [r1, r2].filter((r) => !r.ok && r.status === 409).length;
    assert.equal(okCount, 1, 'Exactly one concurrent activation may succeed');
    assert.equal(conflictCount, 1, 'Second concurrent activation must fail with 409');

    // Subsequent replay of already-activated Studio invite MUST FAIL (409)
    const replay = await redeemInviteCode({
      inviteCode: createdStudent.student.inviteCode,
      email: stuEmail,
      password: 'StudentRealPass#2026',
    });
    assert.equal(replay.ok, false);
    if (!replay.ok) assert.equal(replay.status, 409);
  } finally {
    await cleanupSyntheticTestEntities({
      emails: [indEmail, stuEmail, attackerEmail],
      userIds: createdUserIds,
    });
  }
});

test('Coach-to-Coach isolation inside the same organization resolves each Coach strictly to their own students', async () => {
  const stamp = Date.now();
  const coachBEmail = `synth-coach-b-${stamp}@synth-test.local`;
  const studentAEmail = `synth-stu-a-${stamp}@synth-test.local`;
  const studentBEmail = `synth-stu-b-${stamp}@synth-test.local`;
  const createdUserIds: string[] = [];
  const createdCoachIds: string[] = [];

  try {
    const coachB = await createStudioCoach({
      organizationId: 'org-movimento-milano',
      name: 'Synth Coach B',
      email: coachBEmail,
      specialty: 'Mobilidade',
    });
    createdCoachIds.push(coachB.id);

    const stuA = await createStudioStudent({
      organizationId: 'org-movimento-milano',
      coachId: 'coach-marco-rossi',
      name: 'Synth Aluno A',
      email: studentAEmail,
    });
    const stuB = await createStudioStudent({
      organizationId: 'org-movimento-milano',
      coachId: coachB.id,
      name: 'Synth Aluno B',
      email: studentBEmail,
    });
    createdUserIds.push(stuA.student.userId, stuB.student.userId);

    const dir = await getStudioDirectory();
    const sessionCoachA: AuthSessionPayload = {
      userId: 'auth-coach-a',
      email: 'marco@movimentomilano.it',
      name: 'Coach Marco Rossi',
      role: 'coach',
      orgId: 'org-movimento-milano',
      linkedUserId: 'coach-marco-rossi',
      exp: Date.now() + 60_000,
    };
    const sessionCoachB: AuthSessionPayload = {
      userId: 'auth-coach-b',
      email: coachBEmail,
      name: coachB.name,
      role: 'coach',
      orgId: 'org-movimento-milano',
      linkedUserId: coachB.id,
      exp: Date.now() + 60_000,
    };

    const resolvedA = resolveCoachRecordForSession(dir, sessionCoachA);
    const resolvedB = resolveCoachRecordForSession(dir, sessionCoachB);
    assert.equal(resolvedA?.id, 'coach-marco-rossi');
    assert.equal(resolvedB?.id, coachB.id);

    const visibleToA = dir.students.filter((s) => s.orgId === sessionCoachA.orgId && s.coachId === resolvedA?.id);
    const visibleToB = dir.students.filter((s) => s.orgId === sessionCoachB.orgId && s.coachId === resolvedB?.id);
    assert.ok(visibleToA.some((s) => s.userId === stuA.student.userId));
    assert.ok(!visibleToA.some((s) => s.userId === stuB.student.userId), 'Coach A must NOT see Coach B student');
    assert.ok(visibleToB.some((s) => s.userId === stuB.student.userId));
    assert.ok(!visibleToB.some((s) => s.userId === stuA.student.userId), 'Coach B must NOT see Coach A student');
  } finally {
    await cleanupSyntheticTestEntities({
      emails: [coachBEmail, studentAEmail, studentBEmail],
      userIds: createdUserIds,
      coachIds: createdCoachIds,
    });
  }
});

test('HiGHS adaptive full-day plan balances meal calories realistically, adapts to routine, and never duplicates yogurt/food families in a slot', async () => {
  const target = calculateNutritionTargetV2({
    sex: 'masculino',
    age: 32,
    weightKg: 80,
    heightCm: 178,
    weeklyFrequency: 4,
    objective: 'hipertrofia',
  });

  // 1. Standard 4-meal Italian plan (the exact scenario that previously gave 1021/311/819/489 & "Yogurt, Yogurt")
  const plan4 = await generateFullDayPlanWithHighs({
    target,
    restrictionsAndExclusions: [],
    language: 'it-IT',
  });
  assert.equal(plan4.ok, true);
  assert.equal(plan4.slots.length, 4);

  const calByCat = Object.fromEntries(
    plan4.slots.map((s) => [s.category, s.items.reduce((a, i) => a + i.calories, 0)]),
  );
  const totalCal = plan4.totals.calories;
  const calErrPct = Math.abs(totalCal - target.calories.target) / target.calories.target;
  assert.ok(calErrPct <= 0.08, `Daily calorie error ${(calErrPct * 100).toFixed(1)}% should stay <= 8%`);

  // Lunch and dinner must be substantial main meals, never starved under breakfast/snack
  assert.ok(calByCat.almoco > calByCat.lanche, `Lunch (${calByCat.almoco}) must exceed snack (${calByCat.lanche})`);
  assert.ok(calByCat.almoco >= totalCal * 0.27, `Lunch (${calByCat.almoco}) too small for ${totalCal}`);
  assert.ok(calByCat.cafe <= totalCal * 0.28, `Breakfast (${calByCat.cafe}) too large for ${totalCal}`);
  assert.ok(calByCat.jantar >= totalCal * 0.22, `Dinner (${calByCat.jantar}) too small for ${totalCal}`);

  // No slot may contain both greek_yogurt and soy_yogurt
  for (const slot of plan4.slots) {
    const keys = slot.items.map((i) => i.foodKey);
    const yogurtCount = keys.filter((k) => k === 'greek_yogurt' || k === 'soy_yogurt').length;
    assert.ok(yogurtCount <= 1, `Slot ${slot.category} must not contain multiple yogurt types`);
  }

  // 2. Intermittent fasting / no-breakfast routine adapts cleanly to 3 meals (no cafe)
  const planIF = await generateFullDayPlanWithHighs({
    target,
    restrictionsAndExclusions: ['intolerância à lactose'],
    language: 'pt-BR',
    mealPlanOptions: {
      routineNotes: ['Faço jejum intermitente e pulo o café da manhã'],
    },
  });
  assert.equal(planIF.ok, true);
  assert.equal(planIF.slots.length, 3);
  assert.ok(!planIF.slots.some((s) => s.category === 'cafe'));
  for (const slot of planIF.slots) {
    assert.ok(!slot.items.some((i) => i.foodKey === 'greek_yogurt'), 'Lactose restriction must be respected');
  }

  // 3. 5-meal routine includes post-workout slot with balanced shares summing to 1.0
  const sched5 = resolveAdaptiveMealSchedule({
    language: 'pt-BR',
    options: { mealsPerDay: 5 },
  });
  assert.equal(sched5.length, 5);
  assert.ok(sched5.some((s) => s.category === 'pos_treino'));
  const shareSum = sched5.reduce((a, s) => a + s.calorieShare, 0);
  assert.ok(Math.abs(shareSum - 1) < 0.001);
});
