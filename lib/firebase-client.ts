'use client';

import { getApps, initializeApp, type FirebaseApp } from 'firebase/app';
import { getAuth, type Auth } from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  getFirestore,
  limit,
  query,
  runTransaction,
  serverTimestamp,
  where,
  type Firestore,
} from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';
import { getEpisodeAssimilationState } from './guto-cognitive-map';
import type {
  CognitiveEpisode,
  CognitiveLearning,
  CognitiveTemporalEdge,
  GutoState,
} from './guto-types';

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId: string | undefined;
    email: string | null | undefined;
    emailVerified: boolean | undefined;
    isAnonymous: boolean | undefined;
    tenantId: string | null | undefined;
    providerInfo: Array<{
      providerId: string;
      displayName: string | null;
      email: string | null;
      photoUrl: string | null;
    }>;
  };
}

let cachedApp: FirebaseApp | null = null;
let cachedAuth: Auth | null = null;
let cachedDb: Firestore | null = null;
let connectionTested = false;

export function isFirebaseConfigured(): boolean {
  return Boolean(
    firebaseConfig?.projectId &&
      firebaseConfig?.apiKey &&
      firebaseConfig?.firestoreDatabaseId,
  );
}

export function getFirebaseClientApp(): FirebaseApp {
  if (cachedApp) return cachedApp;
  const existing = getApps();
  cachedApp = existing.length > 0 ? existing[0] : initializeApp(firebaseConfig);
  return cachedApp;
}

export function getFirebaseClientAuth(): Auth {
  if (cachedAuth) return cachedAuth;
  cachedAuth = getAuth(getFirebaseClientApp());
  return cachedAuth;
}

export function getFirebaseClientDb(): Firestore {
  if (cachedDb) return cachedDb;
  cachedDb = getFirestore(
    getFirebaseClientApp(),
    firebaseConfig.firestoreDatabaseId,
  );
  return cachedDb;
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null,
): never {
  const auth = getFirebaseClientAuth();
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData.map((provider) => ({
          providerId: provider.providerId,
          displayName: provider.displayName,
          email: provider.email,
          photoUrl: provider.photoURL,
        })) ?? [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

/**
 * Verifies client-side Firestore connectivity against the provisioned database ID.
 * Expects either a document or a permission-denied response (both confirm online reachability).
 */
export async function testFirestoreConnection(): Promise<{
  reachable: boolean;
  offline: boolean;
}> {
  if (!isFirebaseConfigured()) {
    return { reachable: false, offline: false };
  }
  if (connectionTested) {
    return { reachable: true, offline: false };
  }
  connectionTested = true;
  try {
    const db = getFirebaseClientDb();
    await getDocFromServer(doc(db, 'test', 'connection'));
    return { reachable: true, offline: false };
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
      return { reachable: false, offline: true };
    }
    // Permission denied or not-found means the Firestore server responded cleanly.
    return { reachable: true, offline: false };
  }
}

function sanitizeDocId(raw: string): string {
  const clean = raw.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120);
  return clean || 'doc_default';
}

function stripUndefinedDeep<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((item) => stripUndefinedDeep(item)) as unknown as T;
  }
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v !== undefined) {
        out[k] = stripUndefinedDeep(v);
      }
    }
    return out as T;
  }
  return value;
}

/**
 * Transactional multi-device cloud mirror for an authenticated verified Firebase user.
 * Stores compact Duo core under /duplas/{uid} and unbounded cognitive histories in subcollections:
 *   /duplas/{uid}/episodes/{episodeId}
 *   /duplas/{uid}/learnings/{learningId}
 *   /duplas/{uid}/relations/{relationId}
 *
 * NOTE: Does NOT replace the Node.js server authority for background scheduler, REM, or proactivity.
 */
export async function syncDuoToFirestore(state: GutoState): Promise<{
  duoId: string;
  revision: number;
  syncedEpisodes: number;
  syncedLearnings: number;
  syncedRelations: number;
}> {
  const auth = getFirebaseClientAuth();
  const user = auth.currentUser;
  if (!user || !user.emailVerified) {
    throw new Error('Autenticação Google verificada necessária para sincronizar com o Firestore.');
  }

  const db = getFirebaseClientDb();
  const duoId = user.uid;
  const duoRef = doc(db, 'duplas', duoId);

  // Strip unbounded arrays from core document — they live in subcollections
  const compactStateData = stripUndefinedDeep({
    ...state,
    cognitiveMap: state.cognitiveMap
      ? {
          ...state.cognitiveMap,
          episodes: [],
          learnings: [],
          relations: [],
        }
      : undefined,
  });

  const userName = (state.settings.userName || 'DUPLA').trim().slice(0, 12) || 'DUPLA';
  const livingProfileSummary = state.cognitiveMap?.livingProfileSummary
    ? state.cognitiveMap.livingProfileSummary.slice(0, 320)
    : undefined;

  let finalRevision = Math.max(1, Math.floor(state.revision || 1));

  try {
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(duoRef);
      const basePayload: Record<string, unknown> = {
        ownerUid: duoId,
        duoId,
        userName,
        language: state.settings.language,
        activeDate: state.activeDate,
        xpTotal: Math.max(0, Math.min(1_000_000, Number(state.xpTotal || 0))),
        stateData: compactStateData,
        updatedAt: serverTimestamp(),
      };
      if (state.access.tenantId) {
        basePayload.tenantId = sanitizeDocId(state.access.tenantId);
      }
      if (livingProfileSummary) {
        basePayload.livingProfileSummary = livingProfileSummary;
      }

      if (!snap.exists()) {
        basePayload.revision = finalRevision;
        basePayload.createdAt = serverTimestamp();
        tx.set(duoRef, basePayload);
      } else {
        const existingData = snap.data();
        const existingRev = typeof existingData.revision === 'number' ? existingData.revision : 1;
        finalRevision = Math.max(existingRev, finalRevision);
        basePayload.revision = finalRevision;
        basePayload.createdAt = existingData.createdAt;
        tx.set(duoRef, basePayload);
      }
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `duplas/${duoId}`);
  }

  // Sync bounded recent slice of cognitive subcollections (avoiding unbounded client writes)
  const episodes = (state.cognitiveMap?.episodes ?? []).slice(-60);
  const learnings = (state.cognitiveMap?.learnings ?? []).slice(-60);
  const relations = (state.cognitiveMap?.relations ?? []).slice(-60);

  let syncedEpisodes = 0;
  for (const ep of episodes) {
    const epId = sanitizeDocId(ep.id);
    const epRef = doc(db, 'duplas', duoId, 'episodes', epId);
    try {
      await runTransaction(db, async (tx) => {
        const existing = await tx.get(epRef);
        const assimilationState = getEpisodeAssimilationState(ep);
        if (!existing.exists()) {
          const docData: Record<string, unknown> = {
            ownerUid: duoId,
            duoId,
            date: ep.date,
            source: ep.source,
            rawExcerpt: ep.rawExcerpt.slice(0, 480) || '-',
            domainHint: ep.domainHint,
            assimilationState,
            surprisalScore: Math.max(0, Math.min(1, Number(ep.surprisalScore ?? 0.5))),
            retracted: Boolean(ep.retracted),
            retryCount: Math.max(0, Math.min(50, Math.floor(ep.retryCount ?? 0))),
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          };
          if (ep.refusalReason) {
            docData.refusalReason = ep.refusalReason.slice(0, 240);
          }
          tx.set(epRef, docData);
          syncedEpisodes += 1;
        } else {
          const prev = existing.data();
          if (prev.assimilationState !== assimilationState || prev.retryCount !== (ep.retryCount ?? 0)) {
            const updateData: Record<string, unknown> = {
              assimilationState,
              retryCount: Math.max(0, Math.min(50, Math.floor(ep.retryCount ?? 0))),
              updatedAt: serverTimestamp(),
            };
            if (ep.refusalReason) {
              updateData.refusalReason = ep.refusalReason.slice(0, 240);
            }
            tx.update(epRef, updateData);
            syncedEpisodes += 1;
          }
        }
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `duplas/${duoId}/episodes/${epId}`);
    }
  }

  let syncedLearnings = 0;
  for (const l of learnings) {
    const lId = sanitizeDocId(l.id);
    const lRef = doc(db, 'duplas', duoId, 'learnings', lId);
    try {
      await runTransaction(db, async (tx) => {
        const existing = await tx.get(lRef);
        const supporting = l.supportingEpisodeIds.slice(0, 50);
        const contradicting = l.contradictingEpisodeIds.slice(0, 50);
        if (!existing.exists()) {
          const docData: Record<string, unknown> = {
            ownerUid: duoId,
            duoId,
            domain: l.domain,
            statement: l.statement.slice(0, 400),
            status: l.status,
            supportingEpisodeIds: supporting,
            contradictingEpisodeIds: contradicting,
            validFrom: l.validFrom,
            needsRevalidation: Boolean(l.needsRevalidation),
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          };
          if (l.contextCondition) docData.contextCondition = l.contextCondition.slice(0, 240);
          if (l.validUntil) docData.validUntil = l.validUntil;
          tx.set(lRef, docData);
          syncedLearnings += 1;
        } else if (existing.data().status !== 'retracted') {
          const updateData: Record<string, unknown> = {
            domain: l.domain,
            statement: l.statement.slice(0, 400),
            status: l.status,
            supportingEpisodeIds: supporting,
            contradictingEpisodeIds: contradicting,
            needsRevalidation: Boolean(l.needsRevalidation),
            updatedAt: serverTimestamp(),
          };
          if (l.contextCondition) updateData.contextCondition = l.contextCondition.slice(0, 240);
          if (l.validUntil) updateData.validUntil = l.validUntil;
          tx.update(lRef, updateData);
          syncedLearnings += 1;
        }
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `duplas/${duoId}/learnings/${lId}`);
    }
  }

  let syncedRelations = 0;
  for (const rel of relations) {
    const relId = sanitizeDocId(rel.id);
    const relRef = doc(db, 'duplas', duoId, 'relations', relId);
    try {
      await runTransaction(db, async (tx) => {
        const existing = await tx.get(relRef);
        if (!existing.exists()) {
          const docData: Record<string, unknown> = {
            ownerUid: duoId,
            duoId,
            subject: rel.subject.slice(0, 120),
            relation: rel.relation.slice(0, 120),
            object: rel.object.slice(0, 180),
            evidenceEpisodeIds: rel.evidenceEpisodeIds.slice(0, 50),
            validFrom: rel.validFrom,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          };
          if (rel.validUntil) docData.validUntil = rel.validUntil;
          if (rel.supersededById) docData.supersededById = sanitizeDocId(rel.supersededById);
          tx.set(relRef, docData);
          syncedRelations += 1;
        } else if (rel.validUntil && !existing.data().validUntil) {
          const updateData: Record<string, unknown> = {
            validUntil: rel.validUntil,
            updatedAt: serverTimestamp(),
          };
          if (rel.supersededById) updateData.supersededById = sanitizeDocId(rel.supersededById);
          tx.update(relRef, updateData);
          syncedRelations += 1;
        }
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `duplas/${duoId}/relations/${relId}`);
    }
  }

  return {
    duoId,
    revision: finalRevision,
    syncedEpisodes,
    syncedLearnings,
    syncedRelations,
  };
}

/**
 * Loads the authenticated user's Duo snapshot + cognitive subcollections from Firestore
 * (enforcing explicit ownerUid filters and query limits).
 */
export async function loadDuoFromFirestore(): Promise<GutoState | null> {
  const auth = getFirebaseClientAuth();
  const user = auth.currentUser;
  if (!user || !user.emailVerified) {
    return null;
  }

  const db = getFirebaseClientDb();
  const duoId = user.uid;
  const duoRef = doc(db, 'duplas', duoId);

  try {
    const snap = await getDoc(duoRef);
    if (!snap.exists()) return null;
    const core = snap.data();
    const baseState = core.stateData as GutoState | undefined;
    if (!baseState) return null;

    const [epSnap, learnSnap, relSnap] = await Promise.all([
      getDocs(
        query(
          collection(db, 'duplas', duoId, 'episodes'),
          where('ownerUid', '==', duoId),
          limit(100),
        ),
      ),
      getDocs(
        query(
          collection(db, 'duplas', duoId, 'learnings'),
          where('ownerUid', '==', duoId),
          limit(100),
        ),
      ),
      getDocs(
        query(
          collection(db, 'duplas', duoId, 'relations'),
          where('ownerUid', '==', duoId),
          limit(100),
        ),
      ),
    ]);

    const episodes: CognitiveEpisode[] = epSnap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        date: String(data.date ?? baseState.activeDate),
        recordedAt: new Date().toISOString(),
        source: data.source ?? 'chat',
        rawExcerpt: String(data.rawExcerpt ?? ''),
        domainHint: data.domainHint ?? 'other',
        assimilationState: data.assimilationState ?? 'OWED',
        surprisalScore: typeof data.surprisalScore === 'number' ? data.surprisalScore : 0.5,
        consolidated: data.assimilationState === 'LIVED',
        retracted: Boolean(data.retracted),
        refusalReason: typeof data.refusalReason === 'string' ? data.refusalReason : undefined,
        retryCount: typeof data.retryCount === 'number' ? data.retryCount : 0,
      };
    });

    const learnings: CognitiveLearning[] = learnSnap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        domain: data.domain ?? 'other',
        statement: String(data.statement ?? ''),
        contextCondition:
          typeof data.contextCondition === 'string' ? data.contextCondition : undefined,
        status: data.status ?? 'emerging_hypothesis',
        supportingEpisodeIds: Array.isArray(data.supportingEpisodeIds)
          ? data.supportingEpisodeIds
          : [],
        contradictingEpisodeIds: Array.isArray(data.contradictingEpisodeIds)
          ? data.contradictingEpisodeIds
          : [],
        validFrom: String(data.validFrom ?? baseState.activeDate),
        validUntil: typeof data.validUntil === 'string' ? data.validUntil : undefined,
        needsRevalidation: Boolean(data.needsRevalidation),
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        revisionHistory: [],
      };
    });

    const relations: CognitiveTemporalEdge[] = relSnap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        subject: String(data.subject ?? ''),
        relation: String(data.relation ?? ''),
        object: String(data.object ?? ''),
        evidenceEpisodeIds: Array.isArray(data.evidenceEpisodeIds)
          ? data.evidenceEpisodeIds
          : [],
        validFrom: String(data.validFrom ?? baseState.activeDate),
        validUntil: typeof data.validUntil === 'string' ? data.validUntil : undefined,
        supersededById:
          typeof data.supersededById === 'string' ? data.supersededById : undefined,
        recordedAt: new Date().toISOString(),
      };
    });

    return {
      ...baseState,
      revision: typeof core.revision === 'number' ? core.revision : baseState.revision,
      cognitiveMap: {
        episodes,
        learnings,
        relations,
        livingProfileSummary:
          typeof core.livingProfileSummary === 'string'
            ? core.livingProfileSummary
            : baseState.cognitiveMap?.livingProfileSummary,
        lastConsolidatedAt: baseState.cognitiveMap?.lastConsolidatedAt,
        lastRemSynthesisAt: baseState.cognitiveMap?.lastRemSynthesisAt,
        pendingConsolidationCount: episodes.filter(
          (e) => !e.retracted && getEpisodeAssimilationState(e) === 'OWED',
        ).length,
      },
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `duplas/${duoId}`);
  }
}
