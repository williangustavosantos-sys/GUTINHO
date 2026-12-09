import { promises as fs } from 'node:fs';
import path from 'node:path';
import * as webpushImport from 'web-push';
import type { PushSubscription } from 'web-push';

const webpush = ((webpushImport as unknown as { default?: typeof webpushImport }).default ??
  webpushImport) as typeof webpushImport;

function dataDir(): string {
  return process.env.GUTO_DATA_DIR?.trim() || path.join(process.cwd(), '.guto-data');
}
function vapidFile(): string {
  return path.join(dataDir(), 'vapid-keys.json');
}
function subsFile(): string {
  return path.join(dataDir(), 'push-subscriptions.json');
}

interface VapidKeyPair {
  publicKey: string;
  privateKey: string;
  subject: string;
}

interface StoredUserSubscription {
  userId: string;
  subscription: PushSubscription;
  createdAt: string;
}

let cachedVapid: VapidKeyPair | null = null;

/**
 * Loads VAPID keys from env (`VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY`) or
 * generates & persists a local dev VAPID keypair in `.guto-data/vapid-keys.json`.
 */
export async function getOrCreateVapidKeys(): Promise<VapidKeyPair> {
  if (cachedVapid) return cachedVapid;

  const envPub = process.env.VAPID_PUBLIC_KEY?.trim();
  const envPriv = process.env.VAPID_PRIVATE_KEY?.trim();
  const subject = process.env.VAPID_SUBJECT?.trim() || 'mailto:piloto@guto.local';

  if (envPub && envPriv) {
    cachedVapid = { publicKey: envPub, privateKey: envPriv, subject };
    webpush.setVapidDetails(subject, envPub, envPriv);
    return cachedVapid;
  }

  await fs.mkdir(dataDir(), { recursive: true });
  try {
    const raw = await fs.readFile(vapidFile(), 'utf8');
    const parsed = JSON.parse(raw) as VapidKeyPair;
    if (parsed.publicKey && parsed.privateKey) {
      cachedVapid = { ...parsed, subject: parsed.subject || subject };
      webpush.setVapidDetails(cachedVapid.subject, cachedVapid.publicKey, cachedVapid.privateKey);
      return cachedVapid;
    }
  } catch {
    // Generate new pair below
  }

  const generated = webpush.generateVAPIDKeys();
  cachedVapid = {
    publicKey: generated.publicKey,
    privateKey: generated.privateKey,
    subject,
  };
  await fs.writeFile(vapidFile(), JSON.stringify(cachedVapid, null, 2), 'utf8');
  webpush.setVapidDetails(subject, cachedVapid.publicKey, cachedVapid.privateKey);
  return cachedVapid;
}

async function readSubscriptions(): Promise<StoredUserSubscription[]> {
  try {
    const raw = await fs.readFile(subsFile(), 'utf8');
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as StoredUserSubscription[]) : [];
  } catch {
    return [];
  }
}

async function writeSubscriptions(subs: StoredUserSubscription[]): Promise<void> {
  await fs.mkdir(dataDir(), { recursive: true });
  const tmp = `${subsFile()}.${Date.now()}.tmp`;
  await fs.writeFile(tmp, JSON.stringify(subs, null, 2), 'utf8');
  await fs.rename(tmp, subsFile());
}

export async function savePushSubscription(
  userId: string,
  subscription: PushSubscription,
): Promise<{ countForUser: number }> {
  const existing = await readSubscriptions();
  const filtered = existing.filter(
    (s) => !(s.userId === userId && s.subscription.endpoint === subscription.endpoint),
  );
  filtered.push({
    userId,
    subscription,
    createdAt: new Date().toISOString(),
  });
  await writeSubscriptions(filtered);
  return { countForUser: filtered.filter((s) => s.userId === userId).length };
}

export async function removePushSubscription(
  userId: string,
  endpoint: string,
): Promise<{ countForUser: number }> {
  const existing = await readSubscriptions();
  const filtered = existing.filter(
    (s) => !(s.userId === userId && s.subscription.endpoint === endpoint),
  );
  await writeSubscriptions(filtered);
  return { countForUser: filtered.filter((s) => s.userId === userId).length };
}

export async function listPushSubscriptionsForUser(userId: string): Promise<StoredUserSubscription[]> {
  const all = await readSubscriptions();
  return all.filter((s) => s.userId === userId);
}

export async function sendWebPushToUser(
  userId: string,
  payload: { title: string; body: string; url?: string; tag?: string },
): Promise<{
  attempted: number;
  delivered: number;
  expiredRemoved: number;
  errors: string[];
}> {
  const subs = await listPushSubscriptionsForUser(userId);
  if (subs.length === 0) {
    return { attempted: 0, delivered: 0, expiredRemoved: 0, errors: [] };
  }

  await getOrCreateVapidKeys();
  let delivered = 0;
  let expiredRemoved = 0;
  const errors: string[] = [];
  const deadEndpoints = new Set<string>();

  for (const item of subs) {
    try {
      await webpush.sendNotification(
        item.subscription,
        JSON.stringify({
          title: payload.title,
          body: payload.body,
          url: payload.url ?? '/',
          tag: payload.tag ?? 'guto-proactive',
        }),
      );
      delivered += 1;
    } catch (err: unknown) {
      const statusCode = (err as { statusCode?: number })?.statusCode;
      if (statusCode === 404 || statusCode === 410) {
        deadEndpoints.add(item.subscription.endpoint);
        expiredRemoved += 1;
      } else {
        errors.push(err instanceof Error ? err.message : 'Push dispatch failed');
      }
    }
  }

  if (deadEndpoints.size > 0) {
    const all = await readSubscriptions();
    const cleaned = all.filter((s) => !deadEndpoints.has(s.subscription.endpoint));
    await writeSubscriptions(cleaned);
  }

  return {
    attempted: subs.length,
    delivered,
    expiredRemoved,
    errors,
  };
}
