import test from 'node:test';
import { isolateTestDataDir } from './guto-test-data-dir';
const TEST_DATA_DIR = isolateTestDataDir('guto-stage3-');
import assert from 'node:assert/strict';
import {
  isLocalQuietHours,
  scanDeterministicProactiveTriggers,
} from './guto-proactive';
import { createInitialGutoState } from './guto-seed';
import { upsertOperationalFact } from './guto-memory';
import {
  authenticateLocalUser,
  hashPassword,
  signSessionToken,
  verifyPassword,
  verifySessionToken,
} from './guto-auth';
import { getOrCreateVapidKeys, savePushSubscription, listPushSubscriptionsForUser, removePushSubscription } from './guto-webpush';

test('Etapa 3.1: Proatividade respeita vínculo dormente (DORMANT_PENDING_VALIDATION), silêncio noturno e fatos PHYSICAL_CONSTRAINT', () => {
  const base = createInitialGutoState('2026-05-12');
  const withShoulderFact = upsertOperationalFact({
    existingFacts: base.operationalFacts,
    factType: 'PHYSICAL_CONSTRAINT',
    canonicalKey: 'phys:ombro_direito',
    summary: 'Dor aguda no ombro direito ao levantar acima da cabeça',
    activeDate: '2026-05-12',
    newId: 'fact-ombro-1',
  });
  const stateWithPain = {
    ...base,
    timezone: 'America/Sao_Paulo',
    operationalFacts: withShoulderFact.facts,
  };

  // 1) Normal daytime -> detects injury_vs_workout from PHYSICAL_CONSTRAINT operational fact!
  const dayScan = scanDeterministicProactiveTriggers(stateWithPain, {
    now: new Date('2026-05-12T15:00:00Z'), // 12:00 BRT
    enforceQuietHours: true,
  });
  assert.equal(dayScan.shouldInvokeAi, true);
  assert.ok(dayScan.triggers.some((t) => t.kind === 'injury_vs_workout'));

  // 2) Quiet hours (02:00 BRT = 05:00 UTC) -> respects silence
  assert.equal(isLocalQuietHours(new Date('2026-05-12T05:00:00Z'), 'America/Sao_Paulo'), true);
  assert.equal(isLocalQuietHours(new Date('2026-05-12T15:00:00Z'), 'America/Sao_Paulo'), false);
  const quietScan = scanDeterministicProactiveTriggers(stateWithPain, {
    now: new Date('2026-05-12T05:00:00Z'),
    enforceQuietHours: true,
  });
  assert.equal(quietScan.shouldInvokeAi, false);

  // 3) No unapproved 14-day dormancy auto-pause: GUTO remains able to evaluate real daytime signals
  const decayingState = {
    ...stateWithPain,
    relationshipLifecycle: {
      state: 'DECAYING' as const,
      lastPresenceDay: '2026-04-20',
      consecutiveAbsenceDays: 22,
      enteredStateAt: '2026-05-05T10:00:00Z',
      lastEvaluatedAt: '2026-05-12T10:00:00Z',
    },
  };
  const decayingScan = scanDeterministicProactiveTriggers(decayingState, {
    now: new Date('2026-05-12T15:00:00Z'),
    enforceQuietHours: true,
  });
  assert.equal(decayingScan.shouldInvokeAi, true);
});

test('Etapa 3.2: Sem teto arbitrário de mensagens/dia — um segundo evento real distinto no mesmo dia É avaliado', () => {
  const base = createInitialGutoState('2026-05-12');
  const firstEventAlreadyHandled = {
    ...base,
    proactive: {
      ...base.proactive,
      handledTriggerKeys: ['travel:trip-1:2026-05-13:08:00-18:00'],
      lastDecision: 'contacted' as const,
      lastEvaluatedAt: '2026-05-12T11:00:00Z',
    },
    commitments: [
      ...base.commitments,
      {
        id: 'trip-2',
        date: '2026-05-13',
        startTime: '09:00',
        endTime: '19:00',
        title: 'Viagem para Roma',
        category: 'viagem' as const,
        priority: 'alta' as const,
        status: 'pendente' as const,
        source: 'manual' as const,
      },
    ],
  };

  const scan = scanDeterministicProactiveTriggers(firstEventAlreadyHandled);
  assert.equal(scan.shouldInvokeAi, true, 'Distinct second real event on same day must NOT be capped arbitrarily');
  assert.ok(scan.triggers.some((t) => t.kind === 'upcoming_travel'));
});

test('Etapa 3.3: Auth local scrypt+HMAC assina/verifica sessões e autentica papéis do estúdio sem serviço pago externo', async () => {
  const { salt, hash } = hashPassword('senha-forte-123');
  assert.equal(verifyPassword('senha-forte-123', salt, hash), true);
  assert.equal(verifyPassword('senha-errada', salt, hash), false);

  const token = await signSessionToken({
    userId: 'u-test',
    email: 'coach@test.local',
    name: 'Coach Teste',
    role: 'coach',
    orgId: 'org-1',
    linkedUserId: 'coach-1',
    exp: Date.now() + 60_000,
  });
  const verified = await verifySessionToken(token);
  assert.equal(verified?.role, 'coach');
  assert.equal(verified?.email, 'coach@test.local');

  // Old hardcoded demo credentials must NOT exist automatically before pilot
  const oldDemo = await authenticateLocalUser('coach@studio-milano.guto', 'guto-pilot-2026');
  assert.equal(oldDemo, null, 'Hardcoded demo credentials must not be seeded automatically');

  // Fresh real user registration & authentication works cleanly
  const testEmail = `coach-test-${Date.now()}@pilot.local`;
  const { registerLocalUser } = await import('./guto-auth');
  const created = await registerLocalUser({
    email: testEmail,
    password: 'RealPilotPassword#2026',
    name: 'Coach Real Piloto',
    role: 'coach',
    orgId: 'org-pilot-1',
    linkedUserId: 'coach-pilot-1',
  });
  assert.equal(created.user.role, 'coach');

  const authenticated = await authenticateLocalUser(testEmail, 'RealPilotPassword#2026');
  assert.ok(authenticated);
  assert.equal(authenticated?.user.role, 'coach');
});

test('Etapa 3.4: Web Push VAPID gera/persiste par de chaves e gerencia subscriptions por userId', async () => {
  const vapid = await getOrCreateVapidKeys();
  assert.ok(vapid.publicKey.length > 30);
  assert.ok(vapid.privateKey.length > 20);

  const testUser = 'test-push-user-stage3';
  const endpoint = 'https://fcm.googleapis.com/fcm/send/test-stage3-endpoint';
  await savePushSubscription(testUser, {
    endpoint,
    keys: {
      p256dh: 'BTestKeyP256dhValueForUnitTestOnly1234567890',
      auth: 'TestAuthSecret123456',
    },
  });
  const saved = await listPushSubscriptionsForUser(testUser);
  assert.equal(saved.length, 1);
  assert.equal(saved[0].subscription.endpoint, endpoint);

  await removePushSubscription(testUser, endpoint);
  const after = await listPushSubscriptionsForUser(testUser);
  assert.equal(after.length, 0);
});
