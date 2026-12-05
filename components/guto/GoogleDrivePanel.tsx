'use client';

import { useEffect, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  CloudUpload,
  FileJson,
  FolderLock,
  Loader2,
  LogOut,
  RefreshCw,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import { parseAndValidateGutoDriveBackup, serializeGutoDriveBackup } from '@/lib/guto-drive';
import {
  getGoogleDriveAccessToken,
  initGoogleDriveAuth,
  isGoogleDriveConfigured,
  signInWithGoogleDrive,
  signOutGoogleDrive,
} from '@/lib/google-drive-auth';
import type { GutoState } from '@/lib/guto-types';

interface DriveFileItem {
  id: string;
  name: string;
  mimeType: string;
  modifiedTime?: string;
  size?: string;
  webViewLink?: string;
}

interface GoogleDrivePanelProps {
  state: GutoState;
  onImportState: (imported: GutoState) => void;
}

type PendingDriveAction =
  | { kind: 'upload_backup'; fileName: string }
  | { kind: 'restore_backup'; file: DriveFileItem }
  | { kind: 'delete_file'; file: DriveFileItem };

export default function GoogleDrivePanel({
  state,
  onImportState,
}: GoogleDrivePanelProps) {
  const [configured, setConfigured] = useState<boolean | null>(null);
  const [needsAuth, setNeedsAuth] = useState(true);
  const [user, setUser] = useState<User | null>(null);
  const [isLoggingIn, setIsLoggingIn] = useState(false);
  const [loadingFiles, setLoadingFiles] = useState(false);
  const [files, setFiles] = useState<DriveFileItem[]>([]);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [pendingAction, setPendingAction] = useState<PendingDriveAction | null>(null);
  const [executingAction, setExecutingAction] = useState(false);

  const loadFiles = async (explicitToken?: string) => {
    const token = explicitToken ?? getGoogleDriveAccessToken();
    if (!token) {
      setNeedsAuth(true);
      return;
    }
    setLoadingFiles(true);
    setErrorMessage(null);
    try {
      const res = await fetch('/api/drive', {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = (await res.json()) as {
        ok?: boolean;
        files?: DriveFileItem[];
        error?: string;
      };
      if (res.status === 401) {
        setNeedsAuth(true);
        return;
      }
      if (!res.ok || !data.ok) {
        setErrorMessage(data.error ?? 'Não foi possível listar backups da pasta GUTO.');
        return;
      }
      setFiles(data.files ?? []);
    } catch {
      setErrorMessage('Erro de rede ao consultar a pasta GUTO no Google Drive.');
    } finally {
      setLoadingFiles(false);
    }
  };

  useEffect(() => {
    let unsub: (() => void) | null = null;
    let cancelled = false;
    async function init() {
      const ok = await isGoogleDriveConfigured();
      if (cancelled) return;
      setConfigured(ok);
      if (!ok) {
        setNeedsAuth(true);
        return;
      }
      unsub = await initGoogleDriveAuth(
        (u, token) => {
          if (cancelled) return;
          setUser(u);
          setNeedsAuth(false);
          void loadFiles(token);
        },
        () => {
          if (cancelled) return;
          setUser(null);
          setNeedsAuth(true);
        },
      );
    }
    void init();
    return () => {
      cancelled = true;
      unsub?.();
    };
  }, []);

  const handleSignIn = async () => {
    setIsLoggingIn(true);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      const res = await signInWithGoogleDrive();
      setUser(res.user);
      setNeedsAuth(false);
      setStatusMessage(`Conectado como ${res.user.email ?? res.user.displayName ?? 'conta Google'}.`);
      await loadFiles(res.accessToken);
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Login Google cancelado ou indisponível.',
      );
    } finally {
      setIsLoggingIn(false);
    }
  };

  const handleSignOut = async () => {
    await signOutGoogleDrive();
    setUser(null);
    setFiles([]);
    setNeedsAuth(true);
    setStatusMessage('Desconectado do Google Drive.');
  };

  const executeConfirmedAction = async () => {
    if (!pendingAction) return;
    const token = getGoogleDriveAccessToken();
    if (!token) {
      setPendingAction(null);
      setNeedsAuth(true);
      return;
    }

    setExecutingAction(true);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      if (pendingAction.kind === 'upload_backup') {
        const res = await fetch('/api/drive', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            fileName: pendingAction.fileName,
            content: serializeGutoDriveBackup(state),
            userConfirmed: true,
          }),
        });
        const data = (await res.json()) as { ok?: boolean; error?: string };
        if (!res.ok || !data.ok) {
          setErrorMessage(data.error ?? 'Falha ao salvar backup na pasta GUTO.');
          return;
        }
        setStatusMessage(`Backup "${pendingAction.fileName}" salvo na pasta exclusiva GUTO.`);
        await loadFiles(token);
      } else if (pendingAction.kind === 'restore_backup') {
        const res = await fetch(
          `/api/drive?fileId=${encodeURIComponent(pendingAction.file.id)}`,
          {
            headers: { Authorization: `Bearer ${token}` },
          },
        );
        const data = (await res.json()) as { ok?: boolean; content?: string; error?: string };
        if (!res.ok || !data.ok || !data.content) {
          setErrorMessage(data.error ?? 'Não foi possível ler este backup da pasta GUTO.');
          return;
        }
        const restored = parseAndValidateGutoDriveBackup(data.content);
        if (!restored.ok) {
          setErrorMessage(restored.error);
          return;
        }
        onImportState(restored.state);
        const episodesCount = restored.state.cognitiveMap?.episodes.length ?? 0;
        const learningsCount = restored.state.cognitiveMap?.learnings.length ?? 0;
        setStatusMessage(
          `Dupla "${restored.state.settings.userName}" restaurada (${restored.state.xpTotal} XP · ${episodesCount} episódios · ${learningsCount} aprendizados).`,
        );
      } else if (pendingAction.kind === 'delete_file') {
        const res = await fetch(
          `/api/drive?fileId=${encodeURIComponent(pendingAction.file.id)}&confirmed=true`,
          {
            method: 'DELETE',
            headers: { Authorization: `Bearer ${token}` },
          },
        );
        const data = (await res.json()) as { ok?: boolean; error?: string };
        if (!res.ok || !data.ok) {
          setErrorMessage(data.error ?? 'Falha ao remover backup da pasta GUTO.');
          return;
        }
        setStatusMessage(`Backup "${pendingAction.file.name}" removido da pasta GUTO.`);
        await loadFiles(token);
      }
    } finally {
      setExecutingAction(false);
      setPendingAction(null);
    }
  };

  const suggestedFileName = `guto-dupla-${state.settings.userName
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')}-${state.activeDate}.json`;

  return (
    <div className="guto-card rounded-[20px] p-3 space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <FolderLock className="w-3.5 h-3.5 text-cyan-600" />
          <span className="text-[10.5px] font-extrabold uppercase tracking-[0.12em] text-cyan-700 dark:text-cyan-400">
            Google Drive · Pasta exclusiva GUTO
          </span>
        </div>
        {!needsAuth && user && (
          <button
            type="button"
            onClick={() => void handleSignOut()}
            className="text-[10.5px] font-bold text-slate-500 hover:text-rose-600 inline-flex items-center gap-1 cursor-pointer"
          >
            <LogOut className="w-3 h-3" />
            Desconectar
          </button>
        )}
      </div>

      {configured === false && (
        <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed">
          Conexão Google Drive pronta para ser ativada assim que a configuração do projeto estiver
          sincronizada.
        </p>
      )}

      {needsAuth ? (
        <div className="space-y-2">
          <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed">
            Escopo mínimo (<code>drive.file</code>): o GUTO acessa exclusivamente os backups criados
            por ele dentro da pasta <strong>GUTO</strong> — nunca lê nem lista outros arquivos do seu
            Drive.
          </p>
          <button
            type="button"
            disabled={isLoggingIn}
            onClick={() => void handleSignIn()}
            className="w-full rounded-full bg-white hover:bg-slate-50 text-[#1f1f1f] border border-[#747775]/40 px-4 py-2 text-xs font-semibold shadow-sm inline-flex items-center justify-center gap-2.5 cursor-pointer disabled:opacity-60 transition-colors"
          >
            {isLoggingIn ? (
              <Loader2 className="w-4 h-4 animate-spin text-slate-600" />
            ) : (
              <svg
                version="1.1"
                xmlns="http://www.w3.org/2000/svg"
                viewBox="0 0 48 48"
                className="w-4 h-4 shrink-0"
                aria-hidden="true"
              >
                <path
                  fill="#EA4335"
                  d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
                />
                <path
                  fill="#4285F4"
                  d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
                />
                <path
                  fill="#FBBC05"
                  d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
                />
                <path
                  fill="#34A853"
                  d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
                />
              </svg>
            )}
            <span>Sign in with Google</span>
          </button>
        </div>
      ) : (
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2 text-[11px] text-slate-600 dark:text-slate-300">
            <span className="truncate font-semibold">{user?.email ?? user?.displayName}</span>
            <button
              type="button"
              onClick={() => void loadFiles()}
              disabled={loadingFiles}
              className="guto-cyan-outline rounded-full px-2 py-0.5 text-[10px] font-bold inline-flex items-center gap-1 cursor-pointer"
            >
              <RefreshCw className={`w-3 h-3 ${loadingFiles ? 'animate-spin' : ''}`} />
              Atualizar
            </button>
          </div>

          <button
            type="button"
            onClick={() =>
              setPendingAction({ kind: 'upload_backup', fileName: suggestedFileName })
            }
            className="w-full guto-cyan-cta rounded-full py-2 px-3 text-[11px] font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <CloudUpload className="w-3.5 h-3.5" />
            Salvar backup na pasta GUTO
          </button>

          {files.length === 0 && !loadingFiles && (
            <p className="text-[10.5px] text-slate-500 dark:text-slate-400">
              Nenhum backup encontrado ainda dentro da pasta exclusiva <strong>GUTO</strong>.
            </p>
          )}

          {files.length > 0 && (
            <div className="max-h-36 overflow-y-auto space-y-1.5 pr-0.5">
              {files.map((file) => (
                <div
                  key={file.id}
                  className="rounded-xl bg-white/80 dark:bg-slate-900/60 border border-cyan-100 dark:border-slate-700 px-2.5 py-1.5 flex items-center justify-between gap-2"
                >
                  <div className="min-w-0 flex items-center gap-1.5">
                    <FileJson className="w-3.5 h-3.5 text-cyan-600 shrink-0" />
                    <span className="text-[11px] font-semibold truncate text-[#0D2235] dark:text-white">
                      {file.name}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => setPendingAction({ kind: 'restore_backup', file })}
                      className="text-[10px] font-bold text-cyan-700 dark:text-cyan-300 underline inline-flex items-center gap-0.5 cursor-pointer"
                    >
                      <RotateCcw className="w-2.5 h-2.5" />
                      Restaurar
                    </button>
                    <button
                      type="button"
                      aria-label={`Excluir ${file.name}`}
                      onClick={() => setPendingAction({ kind: 'delete_file', file })}
                      className="text-rose-500 hover:text-rose-700 p-0.5 cursor-pointer"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {statusMessage && (
        <p className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
          {statusMessage}
        </p>
      )}
      {errorMessage && (
        <p className="text-[11px] font-semibold text-rose-600 dark:text-rose-300">{errorMessage}</p>
      )}

      {/* Mandatory explicit confirmation dialog for save, restore, and delete */}
      {pendingAction && (
        <div
          role="alertdialog"
          aria-modal="true"
          aria-label="Confirmar ação no Google Drive"
          className="rounded-2xl border-2 border-cyan-400 bg-white dark:bg-slate-900 p-3 space-y-2 shadow-lg"
        >
          <p className="text-xs font-extrabold text-[#0D2235] dark:text-white">
            {pendingAction.kind === 'upload_backup'
              ? 'Confirmar gravação na pasta GUTO?'
              : pendingAction.kind === 'restore_backup'
                ? 'Confirmar restauração deste backup?'
                : 'Confirmar exclusão deste backup?'}
          </p>
          <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed">
            {pendingAction.kind === 'upload_backup'
              ? `Será criado o arquivo "${pendingAction.fileName}" dentro da pasta exclusiva GUTO no seu Google Drive contendo a Dupla completa (Mapa Cognitivo, cargas aprendidas, treinos, dieta, agenda e XP).`
              : pendingAction.kind === 'restore_backup'
                ? `O estado atual da Dupla será substituído pelo backup "${pendingAction.file.name}" verificado na pasta GUTO.`
                : `O backup "${pendingAction.file.name}" será removido permanentemente da pasta GUTO no Google Drive. Esta ação não pode ser desfeita.`}
          </p>
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              disabled={executingAction}
              onClick={() => setPendingAction(null)}
              className="rounded-full px-3 py-1 text-[11px] font-bold text-slate-600 dark:text-slate-300 border border-slate-300 dark:border-slate-700 cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="button"
              disabled={executingAction}
              onClick={() => void executeConfirmedAction()}
              className={`rounded-full px-3 py-1 text-[11px] font-extrabold inline-flex items-center gap-1 cursor-pointer ${
                pendingAction.kind === 'delete_file'
                  ? 'bg-rose-600 text-white'
                  : 'guto-cyan-cta'
              }`}
            >
              {executingAction && <Loader2 className="w-3 h-3 animate-spin" />}
              {pendingAction.kind === 'delete_file'
                ? 'Confirmar exclusão'
                : pendingAction.kind === 'restore_backup'
                  ? 'Confirmar restauração'
                  : 'Confirmar gravação'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
