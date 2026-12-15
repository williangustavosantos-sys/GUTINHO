import test from 'node:test';
import { isolateTestDataDir } from './guto-test-data-dir';
const TEST_DATA_DIR = isolateTestDataDir('guto-beta1-invite-gate-');
import assert from 'node:assert/strict';
import { createCleanOnboardingState } from './guto-seed';
import { validateGutoStateSnapshot } from './guto-engine';
import { redeemInviteCode } from './guto-studio';
import { executeAuthoritativeDuoCommand } from './guto-commands';
import type { GutoRepository } from './guto-storage';
import type { GutoState } from './guto-types';

void TEST_DATA_DIR;

function createInMemoryRepo(initial: Record<string, GutoState>): GutoRepository {
  const store = new Map<string, GutoState>();
  for (const [k, v] of Object.entries(initial)) {
    store.set(k, structuredClone(v));
  }
  return {
    async load(userId: string) {
      const found = store.get(userId);
      return found ? structuredClone(found) : null;
    },
    async save(userId: string, state: GutoState) {
      const copy = structuredClone(state);
      store.set(userId, copy);
      return structuredClone(copy);
    },
    async saveWithRevisionCheck(userId: string, nextState: GutoState, expectedRevision?: number) {
      const current = store.get(userId);
      if (current && typeof expectedRevision === 'number' && expectedRevision !== current.revision) {
        const err = new Error('RevisionConflictError');
        err.name = 'RevisionConflictError';
        throw err;
      }
      const committed: GutoState = {
        ...structuredClone(nextState),
        revision: (current?.revision ?? 0) + 1,
      };
      store.set(userId, committed);
      return structuredClone(committed);
    },
    async listAllUserIds() {
      return [...store.keys()];
    },
    async migrateLegacySingleFileIfPresent() {
      return {
        legacyFileFound: false,
        legacyFilePreserved: false,
        migratedUserIds: [],
        skippedUserIds: [],
        invalidUserIds: [],
      };
    },
    async migrateLocalSqliteToPostgres() {
      return {
        postgresConfigured: false,
        sqlitePreserved: true,
        migratedUserIds: [],
        skippedUserIds: [],
        failedUserIds: [],
      };
    },
  };
}

test('Invite gate (a): createCleanOnboardingState without inviteCode starts with empty inviteCode', () => {
  const clean = createCleanOnboardingState({
    dateIso: '2026-12-14',
    userId: 'duo-invite-gate-a',
    language: 'pt-BR',
  });
  assert.equal(clean.activation.inviteCode, '');

  const explicit = createCleanOnboardingState({
    dateIso: '2026-12-14',
    userId: 'duo-invite-gate-a2',
    language: 'pt-BR',
    inviteCode: 'GUTO-BETA',
  });
  assert.equal(explicit.activation.inviteCode, 'GUTO-BETA');
});

test('Invite gate (b): normalization preserves empty/absent inviteCode and keeps a real code', () => {
  const base = createCleanOnboardingState({
    dateIso: '2026-12-14',
    userId: 'duo-invite-gate-b',
    language: 'pt-BR',
  });

  const empty = validateGutoStateSnapshot({
    ...structuredClone(base),
    activation: { ...base.activation, inviteCode: '' },
  });
  assert.ok(empty);
  assert.equal(empty.activation.inviteCode, '');

  const absentRaw = structuredClone(base) as unknown as Record<string, unknown>;
  const absentActivation = { ...(absentRaw.activation as Record<string, unknown>) };
  delete absentActivation.inviteCode;
  absentRaw.activation = absentActivation;
  const absent = validateGutoStateSnapshot(absentRaw);
  assert.ok(absent);
  assert.equal(absent.activation.inviteCode, '');

  const withCode = validateGutoStateSnapshot({
    ...structuredClone(base),
    activation: { ...base.activation, inviteCode: 'GUTO-BETA' },
  });
  assert.ok(withCode);
  assert.equal(withCode.activation.inviteCode, 'GUTO-BETA');
});

test('Invite gate (c): redeemInviteCode rejects empty, blank and absent codes with 400', async () => {
  const stamp = Date.now();
  const email = `synth-invite-gate-${stamp}@synth-test.local`;

  const empty = await redeemInviteCode({
    inviteCode: '',
    email,
    password: 'RealPassword#2026',
    language: 'pt-BR',
  });
  assert.equal(empty.ok, false);
  if (!empty.ok) assert.equal(empty.status, 400);

  const blank = await redeemInviteCode({
    inviteCode: '   ',
    email,
    password: 'RealPassword#2026',
    language: 'pt-BR',
  });
  assert.equal(blank.ok, false);
  if (!blank.ok) assert.equal(blank.status, 400);

  const absent = await redeemInviteCode({
    inviteCode: undefined as unknown as string,
    email,
    password: 'RealPassword#2026',
    language: 'pt-BR',
  });
  assert.equal(absent.ok, false);
  if (!absent.ok) assert.equal(absent.status, 400);
});

test('Invite gate (d): pending-onboarding cannot advance update_onboarding to step 6', async () => {
  const pending = createCleanOnboardingState({
    dateIso: '2026-12-14',
    userId: 'pending-onboarding',
    language: 'pt-BR',
  });
  assert.equal(pending.activation.currentStep, 1);
  const repo = createInMemoryRepo({ 'pending-onboarding': pending });

  const refused = await executeAuthoritativeDuoCommand({
    userId: 'pending-onboarding',
    repository: repo,
    expectedRevision: pending.revision,
    idempotencyKey: `invite-gate-step6-${Date.now()}`,
    command: { type: 'update_onboarding', step: 6 },
  });
  assert.equal(refused.ok, false);
  assert.equal(refused.persisted, false);

  const afterStep = await repo.load('pending-onboarding');
  assert.ok(afterStep);
  assert.equal(afterStep.activation.currentStep, 1);
  assert.equal(afterStep.activation.completed, false);

  // Calibration path (which defaults to step 6) is gated as well.
  const current = await repo.load('pending-onboarding');
  assert.ok(current);
  const refusedCalibration = await executeAuthoritativeDuoCommand({
    userId: 'pending-onboarding',
    repository: repo,
    expectedRevision: current.revision,
    idempotencyKey: `invite-gate-calibration-${Date.now()}`,
    command: {
      type: 'update_onboarding',
      calibration: current.activation.calibration,
      objective: 'recomposicao',
    },
  });
  assert.equal(refusedCalibration.ok, false);
  const afterCalibration = await repo.load('pending-onboarding');
  assert.ok(afterCalibration);
  assert.equal(afterCalibration.activation.currentStep, 1);
  assert.equal(afterCalibration.activation.completed, false);
});

test('Invite gate (e): a real account advances update_onboarding normally', async () => {
  const userId = 'duo-invite-gate-real';
  const real = createCleanOnboardingState({
    dateIso: '2026-12-14',
    userId,
    language: 'pt-BR',
    inviteCode: 'GUTO-BETA',
  });
  const repo = createInMemoryRepo({ [userId]: real });

  const advanced = await executeAuthoritativeDuoCommand({
    userId,
    repository: repo,
    expectedRevision: real.revision,
    idempotencyKey: `invite-gate-real-step6-${Date.now()}`,
    command: { type: 'update_onboarding', step: 6 },
  });
  assert.equal(advanced.ok, true);

  const after = await repo.load(userId);
  assert.ok(after);
  assert.equal(after.activation.currentStep, 6);
});
