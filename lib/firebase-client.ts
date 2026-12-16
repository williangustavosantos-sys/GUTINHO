'use client';

import { getApps, initializeApp, type FirebaseApp } from 'firebase/app';
import { getAuth, type Auth } from 'firebase/auth';
import firebaseConfig from '../firebase-applet-config.json';

/**
 * Est.3 — Autoridade única: o Firestore NÃO é mais um canal de estado da
 * Dupla. As funções de sync/load/test de estado foram removidas — a verdade
 * oficial vive no servidor (PostgreSQL via /api/state e comandos
 * autoritativos). Este módulo permanece apenas como base de AUTENTICAÇÃO
 * Firebase usada pelo login do Google Drive (`google-drive-auth`).
 */
let cachedApp: FirebaseApp | null = null;
let cachedAuth: Auth | null = null;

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
