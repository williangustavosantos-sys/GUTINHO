import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { computeIncrementalDiff } from '../src/db/guto-pg-repository.ts';
import {
  evaluateProactiveSweepAuthorization,
  verifySchedulerSecretTimingSafe,
} from './guto-scheduler-auth';
import type { AuthSessionPayload } from './guto-auth';

describe('Beta 1 Hardening — Incremental Diff & Protected Cloud Scheduler Sweep', () => {
  it('computes exact incremental diff without rewriting unchanged rows or deleting retained IDs', () => {
    const existing = new Map<string, string>([
      ['ep-1', JSON.stringify({ id: 'ep-1', state: 'LIVED', excerpt: 'Treinei cedo' })],
      ['ep-2', JSON.stringify({ id: 'ep-2', state: 'OWED', excerpt: 'Dor no joelho' })],
      ['ep-3', JSON.stringify({ id: 'ep-3', state: 'REFUSED', excerpt: 'Removido' })],
    ]);

    const incoming = [
      { id: 'ep-1', state: 'LIVED', excerpt: 'Treinei cedo' }, // unchanged
      { id: 'ep-2', state: 'LIVED', excerpt: 'Dor no joelho' }, // updated
      { id: 'ep-4', state: 'OWED', excerpt: 'Novo episódio' }, // inserted
    ];

    const diff = computeIncrementalDiff(existing, incoming);

    assert.equal(diff.unchangedCount, 1);
    assert.deepEqual(
      diff.toUpsert.map((r) => r.id),
      ['ep-2', 'ep-4'],
    );
    assert.deepEqual(diff.toDeleteIds, ['ep-3']);
  });

  it('rejects weak or mismatched scheduler secrets with constant-time validation', () => {
    const strongSecret = 'guto-beta1-scheduler-secret-2026-xyz987654';
    assert.equal(verifySchedulerSecretTimingSafe(strongSecret, strongSecret), true);
    assert.equal(verifySchedulerSecretTimingSafe('wrong-secret', strongSecret), false);
    assert.equal(verifySchedulerSecretTimingSafe('short', 'short'), false);
    assert.equal(verifySchedulerSecretTimingSafe(null, strongSecret), false);
  });

  it('denies unauthenticated requests (401) and non-admin sessions (403) on proactive sweep', async () => {
    const anon = await evaluateProactiveSweepAuthorization({
      headers: {},
      session: null,
      env: { GUTO_SCHEDULER_SECRET: 'guto-beta1-scheduler-secret-2026-xyz987654' },
    });
    assert.equal(anon.authorized, false);
    assert.equal(anon.status, 401);

    const coachSession: AuthSessionPayload = {
      userId: 'coach-1',
      email: 'coach@studio.test',
      name: 'Coach',
      role: 'coach',
      orgId: 'org-1',
      linkedUserId: 'coach-1',
      exp: Date.now() + 60_000,
    };
    const coachRes = await evaluateProactiveSweepAuthorization({
      headers: {},
      session: coachSession,
      env: { GUTO_SCHEDULER_SECRET: 'guto-beta1-scheduler-secret-2026-xyz987654' },
    });
    assert.equal(coachRes.authorized, false);
    assert.equal(coachRes.status, 403);
  });

  it('authorizes valid Cloud Scheduler secret, valid OIDC SA JWT, and Admin session', async () => {
    const secret = 'guto-beta1-scheduler-secret-2026-xyz987654';

    const bySecret = await evaluateProactiveSweepAuthorization({
      headers: {
        schedulerSecretHeader: secret,
        cloudSchedulerHeader: 'true',
      },
      session: null,
      env: { GUTO_SCHEDULER_SECRET: secret },
    });
    assert.equal(bySecret.authorized, true);
    assert.equal(bySecret.mode, 'scheduler_secret');
    assert.equal(bySecret.triggerSource, 'cloud_scheduler');

    // Mocked Google OIDC tokeninfo verification
    const fakeFetcher = (async () =>
      new Response(
        JSON.stringify({
          iss: 'https://accounts.google.com',
          email: 'guto-scheduler-invoker@gen-lang-client-0549616001.iam.gserviceaccount.com',
          email_verified: 'true',
          aud: 'https://guto-beta1.europe-west1.run.app',
          exp: Math.floor(Date.now() / 1000) + 300,
        }),
        { status: 200 },
      )) as unknown as typeof fetch;

    const byOidc = await evaluateProactiveSweepAuthorization({
      headers: { authorizationHeader: 'Bearer header.payload.signature' },
      session: null,
      env: {
        GUTO_SCHEDULER_SA_EMAIL:
          'guto-scheduler-invoker@gen-lang-client-0549616001.iam.gserviceaccount.com',
        GUTO_SCHEDULER_AUDIENCE: 'https://guto-beta1.europe-west1.run.app',
      },
      oidcFetcher: fakeFetcher,
    });
    assert.equal(byOidc.authorized, true);
    assert.equal(byOidc.mode, 'cloud_scheduler_oidc');
    assert.equal(byOidc.triggerSource, 'cloud_scheduler');

    // Wrong audience fails closed
    const badAudience = await evaluateProactiveSweepAuthorization({
      headers: { authorizationHeader: 'Bearer header.payload.signature' },
      session: null,
      env: {
        GUTO_SCHEDULER_SA_EMAIL:
          'guto-scheduler-invoker@gen-lang-client-0549616001.iam.gserviceaccount.com',
        GUTO_SCHEDULER_AUDIENCE: 'https://other-service.run.app',
      },
      oidcFetcher: fakeFetcher,
    });
    assert.equal(badAudience.authorized, false);
    assert.equal(badAudience.status, 401);

    // Admin session succeeds as manual_api
    const adminSession: AuthSessionPayload = {
      userId: 'admin-1',
      email: 'admin@guto.app',
      name: 'Admin',
      role: 'admin',
      orgId: null,
      linkedUserId: 'admin-root',
      exp: Date.now() + 60_000,
    };
    const byAdmin = await evaluateProactiveSweepAuthorization({
      headers: {},
      session: adminSession,
      env: {},
    });
    assert.equal(byAdmin.authorized, true);
    assert.equal(byAdmin.mode, 'admin_session');
    assert.equal(byAdmin.triggerSource, 'manual_api');
  });
});

it('fails closed instead of choosing a local authority in production or with partial SQL config', async () => {
  const { isCloudSqlConfigured } = await import('../src/db/index.ts');
  assert.throws(() => isCloudSqlConfigured({ NODE_ENV:'production' }), /PostgreSQL/);
  assert.throws(() => isCloudSqlConfigured({ NODE_ENV:'development', SQL_HOST:'localhost' }), /PostgreSQL/);
  assert.equal(isCloudSqlConfigured({ NODE_ENV:'test' }), false);
  assert.equal(isCloudSqlConfigured({ NODE_ENV:'production', SQL_HOST:'localhost', SQL_USER:'test', SQL_PASSWORD:'test', SQL_DB_NAME:'test' }), true);
});
