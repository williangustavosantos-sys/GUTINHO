import crypto from 'node:crypto';
import type { AuthSessionPayload } from './guto-auth';

export type SweepAuthMode = 'scheduler_secret' | 'cloud_scheduler_oidc' | 'admin_session';

export interface SweepAuthResult {
  authorized: boolean;
  status: 200 | 401 | 403;
  mode?: SweepAuthMode;
  triggerSource?: 'cloud_scheduler' | 'manual_api';
  actor?: string;
  reason?: string;
}

export interface SweepAuthHeaders {
  schedulerSecretHeader?: string | null;
  authorizationHeader?: string | null;
  cloudSchedulerHeader?: string | null;
}

export interface SweepAuthEnv {
  GUTO_SCHEDULER_SECRET?: string;
  GUTO_SCHEDULER_SA_EMAIL?: string;
  GUTO_SCHEDULER_AUDIENCE?: string;
  APP_URL?: string;
}

/**
 * Constant-time secret verification (protects against timing side-channels).
 * Requires configured secret to be at least 24 characters to prevent weak tokens.
 */
export function verifySchedulerSecretTimingSafe(
  provided: string | null | undefined,
  expected: string | null | undefined,
): boolean {
  const cleanExpected = expected?.trim() ?? '';
  const cleanProvided = provided?.trim() ?? '';
  if (cleanExpected.length < 24 || cleanProvided.length === 0) {
    return false;
  }
  const a = Buffer.from(cleanProvided, 'utf8');
  const b = Buffer.from(cleanExpected, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function extractBearerToken(authorizationHeader: string | null | undefined): string | null {
  if (!authorizationHeader) return null;
  const match = authorizationHeader.match(/^Bearer\s+(.+)$/i);
  return match?.[1]?.trim() || null;
}

export interface GoogleOidcTokenInfo {
  iss?: string;
  aud?: string;
  email?: string;
  email_verified?: string | boolean;
  exp?: string | number;
}

/**
 * Verifies a Google Cloud Scheduler OIDC Bearer JWT via Google's tokeninfo endpoint.
 * Enforces issuer, email verification, exact service account match, audience match, and expiration.
 */
export async function verifyCloudSchedulerOidcToken(
  token: string,
  env: SweepAuthEnv,
  fetcher: typeof fetch = fetch,
): Promise<{ valid: boolean; email?: string; reason?: string }> {
  const expectedEmail = env.GUTO_SCHEDULER_SA_EMAIL?.trim().toLowerCase();
  if (!expectedEmail) {
    return { valid: false, reason: 'GUTO_SCHEDULER_SA_EMAIL não configurado.' };
  }

  // OIDC JWTs always have 3 dot-separated segments
  if (token.split('.').length !== 3) {
    return { valid: false, reason: 'Token OIDC malformado.' };
  }

  try {
    const res = await fetcher(
      `https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(token)}`,
      { method: 'GET', cache: 'no-store' },
    );
    if (!res.ok) {
      return { valid: false, reason: `Validação OIDC recusada (HTTP ${res.status}).` };
    }
    const info = (await res.json()) as GoogleOidcTokenInfo;
    const iss = String(info.iss ?? '');
    if (iss !== 'https://accounts.google.com' && iss !== 'accounts.google.com') {
      return { valid: false, reason: 'Emissor OIDC inválido.' };
    }
    const emailVerified = info.email_verified === true || info.email_verified === 'true';
    const tokenEmail = String(info.email ?? '').trim().toLowerCase();
    if (!emailVerified || tokenEmail !== expectedEmail) {
      return { valid: false, reason: 'Service Account OIDC não autorizada.' };
    }

    const expectedAudience = (env.GUTO_SCHEDULER_AUDIENCE || env.APP_URL || '').trim();
    if (expectedAudience) {
      const tokenAud = String(info.aud ?? '').trim();
      const normalizedExpected = expectedAudience.replace(/\/+$/, '');
      const normalizedAud = tokenAud.replace(/\/+$/, '');
      if (
        normalizedAud !== normalizedExpected &&
        !normalizedAud.startsWith(`${normalizedExpected}/`)
      ) {
        return { valid: false, reason: 'Audience OIDC divergente.' };
      }
    }

    const expSec = Number(info.exp ?? 0);
    if (!Number.isFinite(expSec) || expSec * 1000 <= Date.now()) {
      return { valid: false, reason: 'Token OIDC expirado.' };
    }

    return { valid: true, email: tokenEmail };
  } catch {
    return { valid: false, reason: 'Falha ao verificar token OIDC.' };
  }
}

/**
 * Authorizes an incoming request to `/api/guto/proactive/sweep`.
 * Fail-closed: accepts ONLY:
 * 1) Valid `X-Guto-Scheduler-Secret` or `Authorization: Bearer <GUTO_SCHEDULER_SECRET>` (timing-safe)
 * 2) Valid Google Cloud Scheduler OIDC Bearer JWT for `GUTO_SCHEDULER_SA_EMAIL`
 * 3) Authenticated `admin` session (returns 403 for authenticated non-admins, 401 for anonymous)
 */
export async function evaluateProactiveSweepAuthorization(params: {
  headers: SweepAuthHeaders;
  session: AuthSessionPayload | null;
  env?: SweepAuthEnv;
  oidcFetcher?: typeof fetch;
}): Promise<SweepAuthResult> {
  const env = params.env ?? {
    GUTO_SCHEDULER_SECRET: process.env.GUTO_SCHEDULER_SECRET,
    GUTO_SCHEDULER_SA_EMAIL: process.env.GUTO_SCHEDULER_SA_EMAIL,
    GUTO_SCHEDULER_AUDIENCE: process.env.GUTO_SCHEDULER_AUDIENCE,
    APP_URL: process.env.APP_URL,
  };

  const bearer = extractBearerToken(params.headers.authorizationHeader);

  // 1) Shared scheduler secret (X-Guto-Scheduler-Secret or Bearer)
  if (
    verifySchedulerSecretTimingSafe(params.headers.schedulerSecretHeader, env.GUTO_SCHEDULER_SECRET) ||
    verifySchedulerSecretTimingSafe(bearer, env.GUTO_SCHEDULER_SECRET)
  ) {
    return {
      authorized: true,
      status: 200,
      mode: 'scheduler_secret',
      triggerSource: 'cloud_scheduler',
      actor: params.headers.cloudSchedulerHeader ? 'cloud_scheduler_secret' : 'scheduler_secret',
    };
  }

  // 2) Google Cloud Scheduler OIDC Bearer token
  if (bearer && env.GUTO_SCHEDULER_SA_EMAIL?.trim()) {
    const oidc = await verifyCloudSchedulerOidcToken(bearer, env, params.oidcFetcher);
    if (oidc.valid) {
      return {
        authorized: true,
        status: 200,
        mode: 'cloud_scheduler_oidc',
        triggerSource: 'cloud_scheduler',
        actor: oidc.email ?? 'cloud_scheduler_oidc',
      };
    }
  }

  // 3) Authenticated Admin session
  if (params.session) {
    if (params.session.role === 'admin') {
      return {
        authorized: true,
        status: 200,
        mode: 'admin_session',
        triggerSource: 'manual_api',
        actor: params.session.email,
      };
    }
    return {
      authorized: false,
      status: 403,
      reason: 'Apenas Admin ou Cloud Scheduler autenticado pode acionar a varredura proativa.',
    };
  }

  return {
    authorized: false,
    status: 401,
    reason: 'Autenticação obrigatória para /api/guto/proactive/sweep.',
  };
}
