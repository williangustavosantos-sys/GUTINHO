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
