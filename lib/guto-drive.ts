import { validateGutoStateSnapshot } from './guto-engine';
import type { GutoState } from './guto-types';

export const GUTO_DRIVE_FOLDER_NAME = 'GUTO';
export const GUTO_DRIVE_FOLDER_MIME = 'application/vnd.google-apps.folder';
export const GUTO_DRIVE_BACKUP_VERSION = '2';

export const GUTO_DRIVE_FOLDER_APP_PROPERTIES = {
  gutoApp: 'true',
  gutoFolder: 'backups',
} as const;

export interface DriveFileMetadata {
  id?: string;
  name?: string;
  mimeType?: string;
  parents?: string[];
  trashed?: boolean;
  modifiedTime?: string;
  size?: string;
  webViewLink?: string;
  appProperties?: Record<string, string>;
}

export function buildGutoFolderLookupQuery(): string {
  return [
    `name = '${GUTO_DRIVE_FOLDER_NAME}'`,
    `mimeType = '${GUTO_DRIVE_FOLDER_MIME}'`,
    'trashed = false',
    "appProperties has { key='gutoApp' and value='true' }",
    "appProperties has { key='gutoFolder' and value='backups' }",
  ].join(' and ');
}

export function buildGutoBackupListQuery(folderId: string, nameFilter?: string): string {
  const safeFolderId = folderId.replace(/['\\]/g, '');
  const clauses = [
    `'${safeFolderId}' in parents`,
    'trashed = false',
    "mimeType = 'application/json'",
    "appProperties has { key='gutoApp' and value='true' }",
    "appProperties has { key='gutoBackup' and value='true' }",
  ];
  const trimmed = nameFilter?.trim();
  if (trimmed) {
    const escaped = trimmed.replace(/['\\]/g, '\\$&');
    clauses.push(`name contains '${escaped}'`);
  }
  return clauses.join(' and ');
}

export function buildGutoBackupAppProperties(state: GutoState): Record<string, string> {
  return {
    gutoApp: 'true',
    gutoBackup: 'true',
    gutoBackupVersion: GUTO_DRIVE_BACKUP_VERSION,
    gutoUserName: (state.settings.userName || 'Dupla').slice(0, 48),
    gutoActiveDate: state.activeDate,
  };
}

/**
 * Verifies strict GUTO ownership & isolation BEFORE allowing restore/read or delete.
 * Any file outside the exclusive GUTO folder or missing GUTO appProperties is rejected with 403.
 */
export function isVerifiedGutoBackupMetadata(
  meta: DriveFileMetadata | null | undefined,
  gutoFolderId: string | null | undefined,
): { valid: boolean; reason?: string } {
  if (!gutoFolderId) {
    return { valid: false, reason: 'Pasta exclusiva GUTO não existe nesta conta Google Drive.' };
  }
  if (!meta || !meta.id) {
    return { valid: false, reason: 'Metadados do arquivo inválidos ou ausentes.' };
  }
  if (meta.trashed) {
    return { valid: false, reason: 'Arquivo está na lixeira do Google Drive.' };
  }
  if (meta.mimeType !== 'application/json') {
    return { valid: false, reason: 'Arquivo não é um backup JSON do GUTO.' };
  }
  const props = meta.appProperties ?? {};
  if (props.gutoApp !== 'true' || props.gutoBackup !== 'true') {
    return {
      valid: false,
      reason: 'Acesso bloqueado: este arquivo não foi criado pelo GUTO (origem não verificada).',
    };
  }
  if (!Array.isArray(meta.parents) || !meta.parents.includes(gutoFolderId)) {
    return {
      valid: false,
      reason: 'Acesso bloqueado: este arquivo está fora da pasta exclusiva GUTO.',
    };
  }
  return { valid: true };
}

export function serializeGutoDriveBackup(state: GutoState): string {
  return JSON.stringify(state, null, 2);
}

/**
 * Validates and restores a complete GutoState snapshot from Drive JSON content.
 * Preserves 100% of Duo data (cognitiveMap, episodes, learnings, relations, learnedLoads, XP, workouts, facts, memories, commitments).
 */
export function parseAndValidateGutoDriveBackup(rawContent: string): {
  ok: true;
  state: GutoState;
} | {
  ok: false;
  error: string;
} {
  try {
    const parsed = JSON.parse(rawContent) as unknown;
    const candidate =
      parsed &&
      typeof parsed === 'object' &&
      'state' in (parsed as Record<string, unknown>) &&
      (parsed as Record<string, unknown>).format === 'guto-duo-backup-v2'
        ? (parsed as Record<string, unknown>).state
        : parsed;

    const validated = validateGutoStateSnapshot(candidate);
    if (!validated) {
      return { ok: false, error: 'Conteúdo não é um snapshot válido de backup da Dupla GUTO.' };
    }
    return { ok: true, state: validated };
  } catch {
    return { ok: false, error: 'JSON inválido no arquivo de backup.' };
  }
}
