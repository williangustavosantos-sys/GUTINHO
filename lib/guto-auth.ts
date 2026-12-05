import crypto from 'node:crypto';
import { promises as fs } from 'node:fs';
import path from 'node:path';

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

const DATA_DIR = path.join(process.cwd(), '.guto-data');
const AUTH_FILE = path.join(DATA_DIR, 'auth-users.json');
const SECRET_FILE = path.join(DATA_DIR, 'auth-secret.txt');
export const SESSION_COOKIE_NAME = 'guto_session';

let cachedSecret: string | null = null;

async function getSessionSecret(): Promise<string> {
  if (cachedSecret) return cachedSecret;
  const fromEnv = process.env.GUTO_AUTH_SECRET?.trim();
  if (fromEnv && fromEnv.length >= 24) {
    cachedSecret = fromEnv;
    return cachedSecret;
  }
  await fs.mkdir(DATA_DIR, { recursive: true });
  try {
    const saved = (await fs.readFile(SECRET_FILE, 'utf8')).trim();
    if (saved.length >= 24) {
      cachedSecret = saved;
      return cachedSecret;
    }
  } catch {
    // Generate below
  }
  const fresh = crypto.randomBytes(32).toString('hex');
  await fs.writeFile(SECRET_FILE, fresh, 'utf8');
  cachedSecret = fresh;
  return cachedSecret;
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

async function readOrSeedAuthUsers(): Promise<LocalAuthUserRecord[]> {
  await fs.mkdir(DATA_DIR, { recursive: true });
  try {
    const raw = await fs.readFile(AUTH_FILE, 'utf8');
    const parsed = JSON.parse(raw) as unknown;
    if (Array.isArray(parsed) && parsed.length > 0) {
      return parsed as LocalAuthUserRecord[];
    }
  } catch {
    // Seed local studio pilot accounts
  }

  const now = new Date().toISOString();
  const makeSeed = (
    id: string,
    email: string,
    name: string,
    role: LocalAuthRole,
    orgId: string | null,
    linkedUserId: string,
    password: string,
  ): LocalAuthUserRecord => {
    const { salt, hash } = hashPassword(password);
    return {
      id,
      email: email.toLowerCase(),
      name,
      role,
      orgId,
      linkedUserId,
      passwordSalt: salt,
      passwordHash: hash,
      createdAt: now,
    };
  };

  const seeded: LocalAuthUserRecord[] = [
    makeSeed('auth-admin', 'admin@guto.studio', 'Admin GUTO', 'admin', null, 'admin-root', 'guto-pilot-2026'),
    makeSeed('auth-empresa', 'gestao@studio-milano.guto', 'Direção Studio Milano', 'empresa', 'org-studio-milano', 'empresa-milano', 'guto-pilot-2026'),
    makeSeed('auth-coach', 'coach@studio-milano.guto', 'Coach Marco', 'coach', 'org-studio-milano', 'coach-marco', 'guto-pilot-2026'),
    makeSeed('auth-aluno-demo', 'aluno@guto.studio', 'Aluno Piloto', 'aluno', 'org-studio-milano', 'local-demo-lucas', 'guto-pilot-2026'),
    makeSeed('auth-individual', 'individual@guto.app', 'Usuário Individual', 'individual', null, 'individual-pilot-1', 'guto-pilot-2026'),
  ];

  await fs.writeFile(AUTH_FILE, JSON.stringify(seeded, null, 2), 'utf8');
  return seeded;
}

export async function authenticateLocalUser(
  email: string,
  password: string,
): Promise<{ user: Omit<LocalAuthUserRecord, 'passwordHash' | 'passwordSalt'>; token: string } | null> {
  const users = await readOrSeedAuthUsers();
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
  if (!params.password || params.password.length < 6) {
    throw new Error('A senha precisa ter pelo menos 6 caracteres.');
  }

  const users = await readOrSeedAuthUsers();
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
  const tmp = `${AUTH_FILE}.${Date.now()}.tmp`;
  await fs.writeFile(tmp, JSON.stringify(users, null, 2), 'utf8');
  await fs.rename(tmp, AUTH_FILE);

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
      return verifySessionToken(bearer);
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

