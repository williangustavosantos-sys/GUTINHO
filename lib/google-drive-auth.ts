'use client';

import { getApps, initializeApp, type FirebaseApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  type Auth,
  type Unsubscribe,
  type User,
} from 'firebase/auth';
import { getFirebaseClientAuth, isFirebaseConfigured } from './firebase-client';

export const GOOGLE_DRIVE_SCOPES = [
  'https://www.googleapis.com/auth/drive.file',
] as const;

let firebaseApp: FirebaseApp | null = null;
let firebaseAuth: Auth | null = null;
let isSigningIn = false;
// Access token is strictly cached in memory (never localStorage or sessionStorage).
let cachedAccessToken: string | null = null;

async function ensureFirebaseAuth(): Promise<Auth | null> {
  if (firebaseAuth) return firebaseAuth;
  if (isFirebaseConfigured()) {
    firebaseAuth = getFirebaseClientAuth();
    return firebaseAuth;
  }
  const res = await fetch('/api/drive/config', { cache: 'no-store' });
  if (!res.ok) return null;
  const data = (await res.json()) as {
    configured?: boolean;
    config?: Record<string, string> | null;
  };
  if (!data.configured || !data.config) return null;

  const existing = getApps();
  firebaseApp = existing.length > 0 ? existing[0] : initializeApp(data.config);
  firebaseAuth = getAuth(firebaseApp);
  return firebaseAuth;
}

export async function isGoogleDriveConfigured(): Promise<boolean> {
  const auth = await ensureFirebaseAuth();
  return Boolean(auth);
}

export async function initGoogleDriveAuth(
  onAuthSuccess?: (user: User, token: string) => void,
  onAuthFailure?: () => void,
): Promise<Unsubscribe | null> {
  const auth = await ensureFirebaseAuth();
  if (!auth) {
    cachedAccessToken = null;
    onAuthFailure?.();
    return null;
  }

  return onAuthStateChanged(auth, (user: User | null) => {
    if (user) {
      if (cachedAccessToken) {
        onAuthSuccess?.(user, cachedAccessToken);
      } else if (!isSigningIn) {
        cachedAccessToken = null;
        onAuthFailure?.();
      }
    } else {
      cachedAccessToken = null;
      onAuthFailure?.();
    }
  });
}

export async function signInWithGoogleDrive(): Promise<{
  user: User;
  accessToken: string;
}> {
  const auth = await ensureFirebaseAuth();
  if (!auth) {
    throw new Error(
      'Google Drive sign-in is not yet configured on this project. Complete the Google Drive connection card first.',
    );
  }

  const provider = new GoogleAuthProvider();
  for (const scope of GOOGLE_DRIVE_SCOPES) {
    provider.addScope(scope);
  }

  try {
    isSigningIn = true;
    const result = await signInWithPopup(auth, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      throw new Error('Could not obtain Google Drive access token.');
    }
    cachedAccessToken = credential.accessToken;
    return { user: result.user, accessToken: cachedAccessToken };
  } finally {
    isSigningIn = false;
  }
}

export function getGoogleDriveAccessToken(): string | null {
  return cachedAccessToken;
}

export async function signOutGoogleDrive(): Promise<void> {
  cachedAccessToken = null;
  if (firebaseAuth) {
    await firebaseAuth.signOut();
  }
}
