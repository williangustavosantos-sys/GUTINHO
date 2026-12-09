import crypto from 'node:crypto';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import {
  getOrCreateFirebaseUser,
  isCloudSqlConfigured,
  loadAuthUsersFromPostgres,
  saveAuthUsersToPostgres,
} from '../src/db/guto-pg-repository.ts';
import { verifyFirebaseBearerToken } from '../src/lib/firebase-admin.ts';

export type LocalAuthRole = 'admin' | 'empresa' | 'coach' | 'aluno' | 'individual';

export interface LocalAuthUserRecord {
  id: string;
  email: string;
  name: string;
  role: LocalAuthRole;
  orgId: string | null;
  linkedUserId: string;
  passwordSalt: string;
  passwordHash: string;
  createdAt: string;
}

export interface AuthSessionPayload {
  userId: string;
  email: string;
  name: string;
  role: LocalAuthRole;
  orgId: string | null;
  linkedUserId: string;
  exp: number;
}

function dataDir(): string {
  return process.env.GUTO_DATA_DIR?.trim() || path.join(process.cwd(), '.guto-data');
}
function authFile(): string {
  return path.join(dataDir(), 'auth-users.json');
}
function secretFile(): string {
  return path.join(dataDir(), 'auth-secret.txt');
}
export const SESSION_COOKIE_NAME = 'guto_session';

let cachedSecret: string | null = null;
let authWriteChain: Promise<void> = Promise.resolve();

function withAuthLock<T>(fn: () => Promise<T>): Promise<T> {
  const run = authWriteChain.then(fn, fn);
  authWriteChain = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

async function atomicWriteJson(filePath: string, data: unknown): Promise<void> {
  await fs.mkdir(dataDir(), { recursive: true });
  const tmp = `${filePath}.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2, 6)}.tmp`;
  await fs.writeFile(tmp, JSON.stringify(data, null, 2), 'utf8');
  await fs.rename(tmp, filePath);
}

async function getSessionSecret(): Promise<string> {
  const fromEnv = process.env.GUTO_AUTH_SECRET?.trim();
  if (fromEnv && fromEnv.length >= 24) {
    cachedSecret = fromEnv;
    return cachedSecret;
  }
  if (cachedSecret) return cachedSecret;
  await fs.mkdir(dataDir(), { recursive: true });
  try {
    const saved = (await fs.readFile(secretFile(), 'utf8')).trim();
    if (saved.length >= 24) {
      cachedSecret = saved;
      return cachedSecret;
    }
  } catch {
    // Generate fresh cryptographically random 256-bit secret below
  }
  const fresh = crypto.randomBytes(32).toString('hex');
  await fs.writeFile(secretFile(), fresh, 'utf8');
  cachedSecret = fresh;
  return cachedSecret;
}

/**
 * Forces rotation of the locally generated HMAC session secret (unless overridden by GUTO_AUTH_SECRET env).
 */
export async function rotateSessionSecret(): Promise<{ rotated: boolean; source: 'env' | 'file' }> {
  const fromEnv = process.env.GUTO_AUTH_SECRET?.trim();
  if (fromEnv && fromEnv.length >= 24) {
    cachedSecret = fromEnv;
    return { rotated: false, source: 'env' };
  }
  await fs.mkdir(dataDir(), { recursive: true });
  const fresh = crypto.randomBytes(32).toString('hex');
  const tmp = `${secretFile()}.${process.pid}.${Date.now()}.tmp`;
  await fs.writeFile(tmp, fresh, 'utf8');
  await fs.rename(tmp, secretFile());
  cachedSecret = fresh;
  return { rotated: true, source: 'file' };
}

export function hashPassword(password: string, salt?: string): { salt: string; hash: string } {
  const s = salt ?? crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, s, 64).toString('hex');
  return { salt: s, hash };
}

export function verifyPassword(password: string, salt: string, expectedHash: string): boolean {
  const derived = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(expectedHash, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

export async function signSessionToken(payload: AuthSessionPayload): Promise<string> {
  const secret = await getSessionSecret();
  const body = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', secret).update(body).digest('base64url');
  return `${body}.${sig}`;
}

export async function verifySessionToken(token: string | undefined | null): Promise<AuthSessionPayload | null> {
  if (!token || !token.includes('.')) return null;
  const [body, sig] = token.split('.');
  if (!body || !sig) return null;
  const secret = await getSessionSecret();
  const expected = crypto.createHmac('sha256', secret).update(body).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const decoded = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as AuthSessionPayload;
    if (!decoded || typeof decoded.exp !== 'number' || decoded.exp < Date.now()) {
      return null;
    }
    return decoded;
  } catch {
    return null;
  }
}

/**
 * Reads persisted auth users.
 * PILOT SECURITY: Hardcoded demo credentials are NO LONGER created automatically.
 * - If `GUTO_BOOTSTRAP_ADMIN_EMAIL` & `GUTO_BOOTSTRAP_ADMIN_PASSWORD` (>= 8 chars) are set and
 *   no users exist yet, creates that single Admin account automatically.
 * - Legacy demo seed is strictly opt-in via `GUTO_ALLOW_DEMO_SEED=true` for isolated dev testing only.
 */
async function persistAuthUsers(users: LocalAuthUserRecord[]): Promise<void> {
  // Exclusive production write path when Cloud SQL PostgreSQL is configured
  if (isCloudSqlConfigured()) {
    await saveAuthUsersToPostgres(users);
    return;
  }
  await atomicWriteJson(authFile(), users);
}

async function readAuthUsers(): Promise<LocalAuthUserRecord[]> {
  // Exclusive production read path when Cloud SQL PostgreSQL is configured
  if (isCloudSqlConfigured()) {
    const fromPg = await loadAuthUsersFromPostgres();
    if (fromPg.length > 0) {
      return fromPg as LocalAuthUserRecord[];
    }
  } else {
    await fs.mkdir(dataDir(), { recursive: true });
    try {
      const raw = await fs.readFile(authFile(), 'utf8');
      const parsed = JSON.parse(raw) as unknown;
      if (Array.isArray(parsed) && parsed.length > 0) {
        return parsed as LocalAuthUserRecord[];
      }
    } catch {
      // No users persisted yet
    }
  }

  const bootstrapEmail = process.env.GUTO_BOOTSTRAP_ADMIN_EMAIL?.trim().toLowerCase();
  const bootstrapPassword = process.env.GUTO_BOOTSTRAP_ADMIN_PASSWORD ?? '';
  if (bootstrapEmail && bootstrapEmail.includes('@') && bootstrapPassword.length >= 8) {
    const { salt, hash } = hashPassword(bootstrapPassword);
    const adminUser: LocalAuthUserRecord = {
      id: `auth-admin-${crypto.randomBytes(4).toString('hex')}`,
      email: bootstrapEmail,
      name: 'Admin GUTO',
      role: 'admin',
      orgId: null,
      linkedUserId: 'admin-root',
      passwordSalt: salt,
      passwordHash: hash,
      createdAt: new Date().toISOString(),
    };
    await persistAuthUsers([adminUser]);
    return [adminUser];
  }

  return [];
}

export async function hasAnyRegisteredUsers(): Promise<boolean> {
  const users = await readAuthUsers();
  return users.length > 0;
}

/**
 * First-time secure Admin bootstrap for a fresh pilot deployment.
 * Strictly fails if ANY account already exists (cannot be used to escalate privileges).
 */
export async function bootstrapFirstAdmin(params: {
  email: string;
  password: string;
  name?: string;
}): Promise<{ user: Omit<LocalAuthUserRecord, 'passwordHash' | 'passwordSalt'>; token: string }> {
  const email = params.email.trim().toLowerCase();
  if (!email || !email.includes('@')) {
    throw new Error('Informe um e-mail válido para o Admin inicial.');
  }
  if (!params.password || params.password.length < 8) {
    throw new Error('A senha do Admin precisa ter pelo menos 8 caracteres.');
  }

  return withAuthLock(async () => {
    const existing = await readAuthUsers();
    if (existing.length > 0) {
      throw new Error('Bootstrap bloqueado: já existem contas cadastradas neste servidor.');
    }

    const { salt, hash } = hashPassword(params.password);
    const record: LocalAuthUserRecord = {
      id: `auth-admin-${crypto.randomBytes(5).toString('hex')}`,
      email,
      name: params.name?.trim() || 'Admin GUTO',
      role: 'admin',
      orgId: null,
      linkedUserId: 'admin-root',
      passwordSalt: salt,
      passwordHash: hash,
      createdAt: new Date().toISOString(),
    };

    await persistAuthUsers([record]);

    const payload: AuthSessionPayload = {
      userId: record.id,
      email: record.email,
      name: record.name,
      role: record.role,
      orgId: record.orgId,
      linkedUserId: record.linkedUserId,
      exp: Date.now() + 7 * 24 * 60 * 60 * 1000,
    };
    const token = await signSessionToken(payload);
    const { passwordHash: _h, passwordSalt: _s, ...safeUser } = record;
    return { user: safeUser, token };
  });
}

export async function authenticateLocalUser(
  email: string,
  password: string,
): Promise<{ user: Omit<LocalAuthUserRecord, 'passwordHash' | 'passwordSalt'>; token: string } | null> {
  const users = await readAuthUsers();
  const found = users.find((u) => u.email === email.trim().toLowerCase());
  if (!found) return null;
  if (!verifyPassword(password, found.passwordSalt, found.passwordHash)) return null;

  const payload: AuthSessionPayload = {
    userId: found.id,
    email: found.email,
    name: found.name,
    role: found.role,
    orgId: found.orgId,
    linkedUserId: found.linkedUserId,
    exp: Date.now() + 7 * 24 * 60 * 60 * 1000,
  };
  const token = await signSessionToken(payload);
  const { passwordHash: _h, passwordSalt: _s, ...safeUser } = found;
  return { user: safeUser, token };
}

export function validateRealPassword(password: string): { ok: true } | { ok: false; error: string } {
  const raw = typeof password === 'string' ? password : '';
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length < 8) {
    return { ok: false, error: 'A senha precisa ter pelo menos 8 caracteres.' };
  }
  if (/^[•*·.]+$/.test(trimmed)) {
    return { ok: false, error: 'Defina uma senha real (não utilize máscara de preenchimento).' };
  }
  return { ok: true };
}

/**
 * Reconciles the organization claim on every auth record linked to a Duo
 * (used when the official Studio/Duo link migrates, e.g. leaving a gym).
 * Returns how many records were updated.
 */
export async function updateLocalUserOrgIdByLinkedUserId(
  linkedUserId: string,
  orgId: string,
): Promise<number> {
  const target = linkedUserId.trim();
  if (!target) return 0;
  return withAuthLock(async () => {
    const users = await readAuthUsers();
    let updated = 0;
    for (const user of users) {
      if (user.linkedUserId === target && user.orgId !== orgId) {
        user.orgId = orgId;
        updated += 1;
      }
    }
    if (updated > 0) await persistAuthUsers(users);
    return updated;
  });
}

export async function findLocalUserByEmail(
  email: string,
): Promise<Omit<LocalAuthUserRecord, 'passwordHash' | 'passwordSalt'> | null> {
  const normalized = email.trim().toLowerCase();
  if (!normalized) return null;
  const users = await readAuthUsers();
  const found = users.find((u) => u.email === normalized);
  if (!found) return null;
  const { passwordHash: _h, passwordSalt: _s, ...safeUser } = found;
  return safeUser;
}

export async function deleteLocalUserByEmail(email: string): Promise<boolean> {
  const normalized = email.trim().toLowerCase();
  if (!normalized) return false;
  return withAuthLock(async () => {
    const users = await readAuthUsers();
    const next = users.filter((u) => u.email !== normalized);
    if (next.length === users.length) return false;
    await persistAuthUsers(next);
    return true;
  });
}

export async function registerLocalUser(params: {
  email: string;
  password: string;
  name: string;
  role?: LocalAuthRole;
  orgId?: string | null;
  linkedUserId?: string;
}): Promise<{ user: Omit<LocalAuthUserRecord, 'passwordHash' | 'passwordSalt'>; token: string }> {
  const email = params.email.trim().toLowerCase();
  if (!email || !email.includes('@')) {
    throw new Error('Informe um e-mail válido.');
  }
  const passCheck = validateRealPassword(params.password);
  if (!passCheck.ok) {
    throw new Error(passCheck.error);
  }

  return withAuthLock(async () => {
    const users = await readAuthUsers();
    if (users.some((u) => u.email === email)) {
      throw new Error('Já existe uma conta cadastrada com este e-mail.');
    }

    const { salt, hash } = hashPassword(params.password);
    const id = `auth-${crypto.randomBytes(6).toString('hex')}`;
    const linkedUserId = params.linkedUserId?.trim() || `user-${crypto.randomBytes(5).toString('hex')}`;
    const record: LocalAuthUserRecord = {
      id,
      email,
      name: params.name.trim() || email.split('@')[0],
      role: params.role ?? 'individual',
      orgId: params.orgId ?? null,
      linkedUserId,
      passwordSalt: salt,
      passwordHash: hash,
      createdAt: new Date().toISOString(),
    };

    users.push(record);
    await persistAuthUsers(users);

    const payload: AuthSessionPayload = {
      userId: record.id,
      email: record.email,
      name: record.name,
      role: record.role,
      orgId: record.orgId,
      linkedUserId: record.linkedUserId,
      exp: Date.now() + 7 * 24 * 60 * 60 * 1000,
    };
    const token = await signSessionToken(payload);
    const { passwordHash: _h, passwordSalt: _s, ...safeUser } = record;
    return { user: safeUser, token };
  });
}

export function buildSessionCookieOptions(maxAgeSec: number = 7 * 24 * 60 * 60) {
  return {
    httpOnly: true,
    sameSite: 'none' as const,
    secure: true,
    partitioned: true,
    path: '/',
    maxAge: maxAgeSec,
  };
}

/**
 * Resolves a signed session from either the `guto_session` cookie or `Authorization: Bearer <token>`.
 */
export async function resolveRequestSession(req: {
  cookies?: { get(name: string): { value: string } | undefined };
  headers?: { get(name: string): string | null };
}): Promise<AuthSessionPayload | null> {
  const cookieToken = req.cookies?.get(SESSION_COOKIE_NAME)?.value;
  if (cookieToken) {
    const parsed = await verifySessionToken(cookieToken);
    if (parsed) return parsed;
  }
  const authHeader = req.headers?.get('authorization') ?? req.headers?.get('Authorization');
  if (authHeader && authHeader.toLowerCase().startsWith('bearer ')) {
    const bearer = authHeader.slice(7).trim();
    if (bearer) {
      const localSession = await verifySessionToken(bearer);
      if (localSession) return localSession;

      const decodedFirebase = await verifyFirebaseBearerToken(authHeader);
      if (decodedFirebase?.uid) {
        const email = decodedFirebase.email?.trim().toLowerCase() ?? `${decodedFirebase.uid}@firebase.local`;
        const name = decodedFirebase.name ?? email.split('@')[0] ?? 'Usuário';
        if (isCloudSqlConfigured()) {
          await getOrCreateFirebaseUser({
            uid: decodedFirebase.uid,
            email,
            displayName: name,
            linkedUserId: decodedFirebase.uid,
          }).catch(() => null);
        }
        return {
          userId: decodedFirebase.uid,
          email,
          name,
          role: 'individual',
          orgId: null,
          linkedUserId: decodedFirebase.uid,
          exp: (decodedFirebase.exp ? decodedFirebase.exp * 1000 : Date.now() + 3600_000),
        };
      }
    }
  }
  return null;
}

/**
 * Checks that cookie-authenticated state-changing requests come from the same origin (or non-browser server caller).
 */
export function isTrustedOrigin(req: {
  headers: { get(name: string): string | null };
  nextUrl?: { origin?: string };
}): boolean {
  const origin = req.headers.get('origin');
  if (!origin) return true; // Direct server-to-server / curl / same-origin non-CORS
  const host = req.headers.get('x-forwarded-host') ?? req.headers.get('host');
  if (!host) return true;
  try {
    const parsed = new URL(origin);
    if (parsed.host === host) return true;
    if (req.nextUrl?.origin && parsed.origin === req.nextUrl.origin) return true;
    return false;
  } catch {
    return false;
  }
}

export interface AccessDecision {
  allowed: boolean;
  status: 200 | 401 | 403;
  reason?: string;
}

/**
 * Enforces basic real session ownership on student routes:
 * - If a signed session exists:
 *   - `aluno` / `individual` may ONLY access their own `linkedUserId` (403 on cross-user access!).
 *   - `admin` may inspect pilot records.
 *   - `coach` / `empresa` NEVER access private student chat/state routes (403 privacy wall).
 * - If no session cookie/Bearer is present:
 *   - Allows `local-demo-lucas` and `pending-onboarding` for initial preview/onboarding,
 *     and rejects unauthenticated access to any other persisted user record with 401!
 */
export function authorizeStudentAccess(
  session: AuthSessionPayload | null,
  targetUserId: string,
  options?: { allowUnauthenticatedIfNoServerRecord?: boolean },
): AccessDecision {
  const cleanTarget = targetUserId.trim();
  if (!cleanTarget) {
    return { allowed: false, status: 401, reason: 'Identificador de usuário ausente.' };
  }

  if (session) {
    if (session.role === 'admin') {
      return { allowed: true, status: 200 };
    }
    if (session.role === 'coach' || session.role === 'empresa') {
      return {
        allowed: false,
        status: 403,
        reason:
          'Muralha de privacidade: contas de Coach/Empresa acessam apenas a visão operacional do Portal Estúdio, nunca o estado privado ou conversa da Dupla.',
      };
    }
    if (session.linkedUserId !== cleanTarget) {
      return {
        allowed: false,
        status: 403,
        reason: `Acesso negado: sua sessão (${session.linkedUserId}) não pode acessar dados de outro usuário (${cleanTarget}).`,
      };
    }
    return { allowed: true, status: 200 };
  }

  // No session attached: allow public local preview & fresh onboarding only
  if (
    cleanTarget === 'local-demo-lucas' ||
    cleanTarget === 'pending-onboarding' ||
    options?.allowUnauthenticatedIfNoServerRecord
  ) {
    return { allowed: true, status: 200 };
  }

  return {
    allowed: false,
    status: 401,
    reason: 'Sessão necessária para acessar os dados desta Dupla. Faça login em /api/auth ou conclua o Pacto.',
  };
}

/**
 * Enforces Studio role access on Coach / Empresa / Admin routes.
 */
export function authorizeStudioRole(
  session: AuthSessionPayload | null,
  allowedRoles: ReadonlyArray<LocalAuthRole>,
): AccessDecision {
  if (!session) {
    return {
      allowed: false,
      status: 401,
      reason: 'Autenticação necessária para esta operação do Portal Estúdio. Entre como Coach, Empresa ou Admin.',
    };
  }
  if (!allowedRoles.includes(session.role)) {
    return {
      allowed: false,
      status: 403,
      reason: `Permissão insuficiente: perfil "${session.role}" não pode executar esta ação do Portal Estúdio.`,
    };
  }
  return { allowed: true, status: 200 };
}
