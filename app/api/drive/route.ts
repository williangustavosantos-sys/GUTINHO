import { NextRequest, NextResponse } from 'next/server';
import {
  buildGutoBackupAppProperties,
  buildGutoBackupListQuery,
  buildGutoFolderLookupQuery,
  GUTO_DRIVE_FOLDER_APP_PROPERTIES,
  GUTO_DRIVE_FOLDER_MIME,
  GUTO_DRIVE_FOLDER_NAME,
  isVerifiedGutoBackupMetadata,
  parseAndValidateGutoDriveBackup,
  type DriveFileMetadata,
} from '@/lib/guto-drive';

export const runtime = 'nodejs';

const DRIVE_FILES_API = 'https://www.googleapis.com/drive/v3/files';
const DRIVE_UPLOAD_API = 'https://www.googleapis.com/upload/drive/v3/files';

function extractBearerHeader(req: NextRequest): string | null {
  const auth = req.headers.get('authorization') ?? req.headers.get('Authorization');
  if (!auth || !auth.toLowerCase().startsWith('bearer ')) return null;
  const token = auth.slice(7).trim();
  return token ? `Bearer ${token}` : null;
}

async function findGutoFolderId(authHeader: string): Promise<string | null> {
  const url = new URL(DRIVE_FILES_API);
  url.searchParams.set('pageSize', '5');
  url.searchParams.set('orderBy', 'createdTime asc');
  url.searchParams.set('fields', 'files(id,name,mimeType,appProperties,trashed)');
  url.searchParams.set('q', buildGutoFolderLookupQuery());

  const res = await fetch(url.toString(), {
    headers: { Authorization: authHeader },
  });
  if (!res.ok) {
    throw new Error(`Google Drive folder lookup failed (${res.status}).`);
  }
  const data = (await res.json()) as { files?: DriveFileMetadata[] };
  const folder = (data.files ?? []).find((f) => f.id && !f.trashed);
  return folder?.id ?? null;
}

async function findOrCreateGutoFolderId(authHeader: string): Promise<string> {
  const existing = await findGutoFolderId(authHeader);
  if (existing) return existing;

  const res = await fetch(`${DRIVE_FILES_API}?fields=id,name,mimeType,appProperties`, {
    method: 'POST',
    headers: {
      Authorization: authHeader,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      name: GUTO_DRIVE_FOLDER_NAME,
      mimeType: GUTO_DRIVE_FOLDER_MIME,
      appProperties: GUTO_DRIVE_FOLDER_APP_PROPERTIES,
    }),
  });
  const data = (await res.json()) as DriveFileMetadata & { error?: { message?: string } };
  if (!res.ok || !data.id) {
    throw new Error(data.error?.message ?? `Failed to create exclusive GUTO folder (${res.status}).`);
  }
  return data.id;
}

async function fetchDriveFileMetadata(
  authHeader: string,
  fileId: string,
): Promise<{ ok: true; meta: DriveFileMetadata } | { ok: false; status: number; error: string }> {
  const url = `${DRIVE_FILES_API}/${encodeURIComponent(fileId)}?fields=id,name,mimeType,parents,trashed,modifiedTime,size,appProperties`;
  const res = await fetch(url, {
    headers: { Authorization: authHeader },
  });
  if (!res.ok) {
    return {
      ok: false,
      status: res.status === 404 ? 403 : res.status,
      error:
        res.status === 404
          ? 'Acesso bloqueado: arquivo não acessível ou fora do escopo exclusivo do GUTO.'
          : `Google Drive metadata check failed (${res.status}).`,
    };
  }
  const meta = (await res.json()) as DriveFileMetadata;
  return { ok: true, meta };
}

export async function GET(req: NextRequest) {
  const authHeader = extractBearerHeader(req);
  if (!authHeader) {
    return NextResponse.json({ ok: false, error: 'Google Drive authorization required.' }, { status: 401 });
  }

  try {
    const fileId = req.nextUrl.searchParams.get('fileId')?.trim();
    const gutoFolderId = await findGutoFolderId(authHeader);

    if (fileId) {
      if (!/^[a-zA-Z0-9_-]{8,128}$/.test(fileId)) {
        return NextResponse.json({ ok: false, error: 'Invalid fileId.' }, { status: 400 });
      }

      // STRICT ORIGIN & FOLDER VERIFICATION BEFORE READING ANY FILE
      const metaCheck = await fetchDriveFileMetadata(authHeader, fileId);
      if (!metaCheck.ok) {
        return NextResponse.json({ ok: false, error: metaCheck.error }, { status: metaCheck.status });
      }
      const verified = isVerifiedGutoBackupMetadata(metaCheck.meta, gutoFolderId);
      if (!verified.valid) {
        return NextResponse.json(
          { ok: false, error: verified.reason ?? 'Acesso negado a arquivo externo ao GUTO.' },
          { status: 403 },
        );
      }

      const res = await fetch(`${DRIVE_FILES_API}/${encodeURIComponent(fileId)}?alt=media`, {
        headers: { Authorization: authHeader },
      });
      if (!res.ok) {
        return NextResponse.json(
          { ok: false, error: `Google Drive read failed (${res.status}).` },
          { status: res.status },
        );
      }
      const content = await res.text();
      const validated = parseAndValidateGutoDriveBackup(content);
      if (!validated.ok) {
        return NextResponse.json({ ok: false, error: validated.error }, { status: 422 });
      }
      return NextResponse.json({
        ok: true,
        fileId,
        fileName: metaCheck.meta.name ?? 'backup.json',
        folderName: GUTO_DRIVE_FOLDER_NAME,
        content,
      });
    }

    // List ONLY verified GUTO backups inside the exclusive GUTO folder
    if (!gutoFolderId) {
      return NextResponse.json({
        ok: true,
        folderName: GUTO_DRIVE_FOLDER_NAME,
        folderId: null,
        files: [],
      });
    }

    const query = req.nextUrl.searchParams.get('q')?.trim() ?? '';
    const url = new URL(DRIVE_FILES_API);
    url.searchParams.set('pageSize', '25');
    url.searchParams.set('orderBy', 'modifiedTime desc');
    url.searchParams.set('fields', 'files(id,name,mimeType,modifiedTime,size,webViewLink,appProperties)');
    url.searchParams.set('q', buildGutoBackupListQuery(gutoFolderId, query));

    const res = await fetch(url.toString(), {
      headers: { Authorization: authHeader },
    });
    const data = (await res.json()) as { files?: DriveFileMetadata[]; error?: { message?: string } };
    if (!res.ok) {
      return NextResponse.json(
        { ok: false, error: data.error?.message ?? `Google Drive list failed (${res.status}).` },
        { status: res.status },
      );
    }
    return NextResponse.json({
      ok: true,
      folderName: GUTO_DRIVE_FOLDER_NAME,
      folderId: gutoFolderId,
      files: data.files ?? [],
    });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : 'Google Drive request failed.' },
      { status: 500 },
    );
  }
}

export async function POST(req: NextRequest) {
  const authHeader = extractBearerHeader(req);
  if (!authHeader) {
    return NextResponse.json({ ok: false, error: 'Google Drive authorization required.' }, { status: 401 });
  }

  try {
    const body = (await req.json()) as {
      fileName?: string;
      content?: string;
      userConfirmed?: boolean;
    };

    if (!body.userConfirmed) {
      return NextResponse.json(
        { ok: false, error: 'Explicit user confirmation is required before saving to Google Drive.' },
        { status: 400 },
      );
    }

    const content = typeof body.content === 'string' ? body.content : '';
    if (!content) {
      return NextResponse.json({ ok: false, error: 'File content cannot be empty.' }, { status: 400 });
    }

    const validated = parseAndValidateGutoDriveBackup(content);
    if (!validated.ok) {
      return NextResponse.json({ ok: false, error: validated.error }, { status: 400 });
    }

    const gutoFolderId = await findOrCreateGutoFolderId(authHeader);

    const rawName = (body.fileName?.trim() || `guto-backup-${validated.state.activeDate}.json`)
      .replace(/[\\/]+/g, '-')
      .slice(0, 110);
    const fileName = rawName.endsWith('.json') ? rawName : `${rawName}.json`;
    const mimeType = 'application/json';
    const appProperties = buildGutoBackupAppProperties(validated.state);

    const boundary = `guto_drive_${Date.now().toString(36)}`;
    const metadata = JSON.stringify({
      name: fileName,
      mimeType,
      parents: [gutoFolderId],
      appProperties,
    });
    const multipartBody = [
      `--${boundary}`,
      'Content-Type: application/json; charset=UTF-8',
      '',
      metadata,
      `--${boundary}`,
      `Content-Type: ${mimeType}; charset=UTF-8`,
      '',
      content,
      `--${boundary}--`,
    ].join('\r\n');

    const res = await fetch(
      `${DRIVE_UPLOAD_API}?uploadType=multipart&fields=id,name,mimeType,modifiedTime,size,webViewLink,parents,appProperties`,
      {
        method: 'POST',
        headers: {
          Authorization: authHeader,
          'Content-Type': `multipart/related; boundary=${boundary}`,
        },
        body: multipartBody,
      },
    );
    const data = (await res.json()) as Record<string, unknown>;
    if (!res.ok) {
      return NextResponse.json(
        { ok: false, error: 'Failed to save backup inside exclusive GUTO folder.' },
        { status: res.status },
      );
    }
    return NextResponse.json(
      { ok: true, folderName: GUTO_DRIVE_FOLDER_NAME, folderId: gutoFolderId, file: data },
      { status: 201 },
    );
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : 'Google Drive upload failed.' },
      { status: 500 },
    );
  }
}

export async function DELETE(req: NextRequest) {
  const authHeader = extractBearerHeader(req);
  if (!authHeader) {
    return NextResponse.json({ ok: false, error: 'Google Drive authorization required.' }, { status: 401 });
  }

  try {
    const fileId = req.nextUrl.searchParams.get('fileId')?.trim();
    const confirmed = req.nextUrl.searchParams.get('confirmed') === 'true';
    if (!confirmed) {
      return NextResponse.json(
        { ok: false, error: 'Explicit user confirmation is required before deleting a GUTO backup.' },
        { status: 400 },
      );
    }
    if (!fileId || !/^[a-zA-Z0-9_-]{8,128}$/.test(fileId)) {
      return NextResponse.json({ ok: false, error: 'Valid fileId is required.' }, { status: 400 });
    }

    // STRICT ORIGIN & FOLDER VERIFICATION BEFORE DELETING ANY FILE
    const gutoFolderId = await findGutoFolderId(authHeader);
    const metaCheck = await fetchDriveFileMetadata(authHeader, fileId);
    if (!metaCheck.ok) {
      return NextResponse.json({ ok: false, error: metaCheck.error }, { status: metaCheck.status });
    }
    const verified = isVerifiedGutoBackupMetadata(metaCheck.meta, gutoFolderId);
    if (!verified.valid) {
      return NextResponse.json(
        { ok: false, error: verified.reason ?? 'Exclusão bloqueada: arquivo não pertence à pasta GUTO.' },
        { status: 403 },
      );
    }

    const res = await fetch(`${DRIVE_FILES_API}/${encodeURIComponent(fileId)}`, {
      method: 'DELETE',
      headers: { Authorization: authHeader },
    });
    if (!res.ok && res.status !== 204) {
      return NextResponse.json(
        { ok: false, error: `Google Drive delete failed (${res.status}).` },
        { status: res.status },
      );
    }
    return NextResponse.json({ ok: true, deletedFileId: fileId, folderName: GUTO_DRIVE_FOLDER_NAME });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : 'Google Drive delete failed.' },
      { status: 500 },
    );
  }
}
