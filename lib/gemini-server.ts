import { GoogleGenAI } from '@google/genai';

const depletedUntilByKey = new Map<string, number>();

function isPlaceholderKey(key: string): boolean {
  return !key || key === 'MY_GEMINI_API_KEY';
}

function isManagedProxyKey(key: string): boolean {
  return key.startsWith('__AIST');
}

/**
 * Resolves all configured Gemini API keys from server environment variables.
 * Supports `GEMINI_API_KEY` plus numbered/named backups (`GEMINI_API_KEY_BACKUP_1`,
 * `GEMINI_API_KEY_BACKUP_2`, etc.). When AI Studio's managed proxy key is present
 * alongside explicit user project backup keys, tries explicit project keys first
 * and keeps the managed proxy as last candidate.
 */
export function listConfiguredGeminiApiKeys(env: NodeJS.ProcessEnv = process.env): string[] {
  const primary = env.GEMINI_API_KEY?.trim() ?? '';
  const backupNames = Object.keys(env)
    .filter((k) => /^GEMINI_API_KEY_BACKUP(_\d+)?$/i.test(k))
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));

  const backups = backupNames
    .map((name) => env[name]?.trim() ?? '')
    .filter((k) => !isPlaceholderKey(k));

  const rawOrdered =
    !isPlaceholderKey(primary) && isManagedProxyKey(primary) && backups.length > 0
      ? [...backups]
      : [...(!isPlaceholderKey(primary) ? [primary] : []), ...backups];

  const deduped: string[] = [];
  for (const k of rawOrdered) {
    if (!deduped.includes(k)) deduped.push(k);
  }
  return deduped;
}

export function isGeminiApiKeyDepleted(apiKey: string, nowMs = Date.now()): boolean {
  const until = depletedUntilByKey.get(apiKey);
  if (!until) return false;
  if (nowMs >= until) {
    depletedUntilByKey.delete(apiKey);
    return false;
  }
  return true;
}

export function markGeminiApiKeyDepleted(
  apiKey: string,
  reason: 'billing_402' | 'quota_429' | 'auth_401_403',
  nowMs = Date.now(),
): void {
  if (!apiKey) return;
  const ttlMs =
    reason === 'billing_402' || reason === 'auth_401_403' ? 30 * 60_000 : 15_000;
  depletedUntilByKey.set(apiKey, nowMs + ttlMs);
}

export function classifyKeyRotationReason(
  err: unknown,
): 'billing_402' | 'quota_429' | 'auth_401_403' | null {
  const msg = err instanceof Error ? err.message : String(err ?? '');
  if (msg.includes('402') || msg.includes('prepayment credits') || msg.includes('billing')) {
    return 'billing_402';
  }
  if (msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED') || msg.includes('quota')) {
    return 'quota_429';
  }
  if (msg.includes('401') || msg.includes('API_KEY_INVALID') || msg.includes('API key not valid')) {
    return 'auth_401_403';
  }
  return null;
}

export function listHealthyGeminiApiKeys(env: NodeJS.ProcessEnv = process.env): string[] {
  const all = listConfiguredGeminiApiKeys(env);
  const nowMs = Date.now();
  const healthy = all.filter((k) => !isGeminiApiKeyDepleted(k, nowMs));
  if (healthy.length > 0) {
    return healthy;
  }
  return all;
}

let keyRotationCursor = 0;

/**
 * Distributes requests evenly across all healthy configured project keys
 * via round-robin starting offset so burst turns do not exhaust a single project's RPM.
 */
export function listRotatedHealthyGeminiApiKeys(env: NodeJS.ProcessEnv = process.env): string[] {
  const keys = listHealthyGeminiApiKeys(env);
  if (keys.length <= 1) return keys;
  const start = keyRotationCursor % keys.length;
  keyRotationCursor = (keyRotationCursor + 1) % keys.length;
  return [...keys.slice(start), ...keys.slice(0, start)];
}

export function getActiveGeminiApiKey(env: NodeJS.ProcessEnv = process.env): string {
  return listHealthyGeminiApiKeys(env)[0] ?? '';
}

export function getGeminiServerClientForKey(apiKey: string): GoogleGenAI {
  return new GoogleGenAI({
    apiKey,
  });
}

export function getGeminiServerClient(): GoogleGenAI | null {
  const apiKey = getActiveGeminiApiKey();
  if (!apiKey) {
    return null;
  }
  return getGeminiServerClientForKey(apiKey);
}
