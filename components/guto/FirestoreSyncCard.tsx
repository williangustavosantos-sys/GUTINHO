'use client';

import { useEffect, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { Cloud, CloudDownload, CloudUpload, Loader2 } from 'lucide-react';
import {
  getFirebaseClientAuth,
  isFirebaseConfigured,
  loadDuoFromFirestore,
  syncDuoToFirestore,
} from '@/lib/firebase-client';
import type { GutoState } from '@/lib/guto-types';

interface FirestoreSyncCardProps {
  state: GutoState;
  onImportState: (imported: GutoState) => void;
}

export default function FirestoreSyncCard({
  state,
  onImportState,
}: FirestoreSyncCardProps) {
  const [user, setUser] = useState<User | null>(null);
  const [busy, setBusy] = useState<'push' | 'pull' | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isFirebaseConfigured()) return;
    const auth = getFirebaseClientAuth();
    return onAuthStateChanged(auth, (u) => {
      setUser(u);
    });
  }, []);

  if (!isFirebaseConfigured()) {
    return null;
  }

  const handleSyncPush = async () => {
    setBusy('push');
    setError(null);
    setStatus(null);
    try {
      const res = await syncDuoToFirestore(state);
      setStatus(
        `Sincronizado (rev ${res.revision}): ${res.syncedEpisodes} ep., ${res.syncedLearnings} aprend., ${res.syncedRelations} rel.`,
      );
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message.slice(0, 180)
          : 'Erro ao sincronizar Dupla no Firestore.',
      );
    } finally {
      setBusy(null);
    }
  };

  const handleSyncPull = async () => {
    setBusy('pull');
    setError(null);
    setStatus(null);
    try {
      const loaded = await loadDuoFromFirestore();
      if (!loaded) {
        setStatus('Nenhuma cópia na nuvem encontrada para esta conta.');
        return;
      }
      onImportState(loaded);
      setStatus(`Dupla restaurada da nuvem (rev ${loaded.revision}).`);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message.slice(0, 180)
          : 'Erro ao restaurar Dupla do Firestore.',
      );
    } finally {
      setBusy(null);
    }
  };

  const lang = state.settings.language;
  const copy =
    lang === 'it-IT'
      ? {
          title: 'CLOUD MULTI-DISPOSITIVO (FIRESTORE)',
          signInHint:
            'Accedi con il tuo account Google qui sotto per attivare la sincronizzazione cloud della Coppia e della memoria cognitiva tra dispositivi.',
          activeAccount: 'Account attivo:',
          syncBtn: 'Sincronizza',
          loadBtn: 'Ripristina',
        }
      : lang === 'en-US'
        ? {
            title: 'MULTI-DEVICE CLOUD (FIRESTORE)',
            signInHint:
              'Sign in with your Google account below to enable cloud sync of your Duo and cognitive memory across devices.',
            activeAccount: 'Active account:',
            syncBtn: 'Sync',
            loadBtn: 'Load',
          }
        : {
            title: 'NUVEM MULTI-DISPOSITIVO (FIRESTORE)',
            signInHint:
              'Entre com sua conta Google abaixo para habilitar sincronização transacional da Dupla e subcoleções cognitivas entre dispositivos.',
            activeAccount: 'Conta ativa:',
            syncBtn: 'Sincronizar',
            loadBtn: 'Carregar',
          };

  return (
    <div className="guto-card rounded-[20px] p-3 space-y-2">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-[10px] font-extrabold uppercase tracking-[0.12em] text-cyan-700 dark:text-cyan-400">
          <Cloud className="w-3.5 h-3.5" />
          {copy.title}
        </div>
      </div>

      {!user ? (
        <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-snug">
          {copy.signInHint}
        </p>
      ) : (
        <>
          <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-snug">
            {copy.activeAccount}{' '}
            <strong className="text-[#0D2235] dark:text-white">{user.email}</strong>.
          </p>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              disabled={busy !== null}
              onClick={() => void handleSyncPush()}
              className="guto-cyan-cta rounded-full py-2 px-3 inline-flex items-center justify-center gap-1.5 text-[11px] font-bold cursor-pointer disabled:opacity-60"
            >
              {busy === 'push' ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <CloudUpload className="w-3.5 h-3.5" />
              )}
              {copy.syncBtn}
            </button>
            <button
              type="button"
              disabled={busy !== null}
              onClick={() => void handleSyncPull()}
              className="guto-cyan-outline rounded-full py-2 px-3 inline-flex items-center justify-center gap-1.5 text-[11px] font-bold text-[#0D2235] dark:text-cyan-100 cursor-pointer disabled:opacity-60"
            >
              {busy === 'pull' ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <CloudDownload className="w-3.5 h-3.5" />
              )}
              {copy.loadBtn}
            </button>
          </div>
        </>
      )}

      {status && (
        <p className="text-[11px] font-semibold text-cyan-800 dark:text-cyan-200">{status}</p>
      )}
      {error && (
        <p className="text-[11px] font-semibold text-rose-700 dark:text-rose-300">{error}</p>
      )}
    </div>
  );
}
