import { NextRequest, NextResponse } from 'next/server';

export const runtime = 'nodejs';

const DRIVE_FILES_API = 'https://www.googleapis.com/drive/v3/files';
const DRIVE_UPLOAD_API = 'https://www.googleapis.com/upload/drive/v3/files';

function extractBearerHeader(req: NextRequest): string | null {
  const auth = req.headers.get('authorization') ?? req.headers.get('Authorization');
  if (!auth || !auth.toLowerCase().startsWith('bearer ')) return null;
  const token = auth.slice(7).trim();
  return token ? `Bearer ${token}` : null;
}

export async function GET(req: NextRequest) {
  const authHeader = extractBearerHeader(req);
  if (!authHeader) {
    return NextResponse.json({ ok: false, error: 'Google Drive authorization required.' }, { status: 401 });
  }

  try {
    const fileId = req.nextUrl.searchParams.get('fileId')?.trim();
    if (fileId) {
      if (!/^[a-zA-Z0-9_-]{8,128}$/.test(fileId)) {
        return NextResponse.json({ ok: false, error: 'Invalid fileId.' }, { status: 400 });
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
      return NextResponse.json({ ok: true, fileId, content });
    }

    const query = req.nextUrl.searchParams.get('q')?.trim() ?? '';
    const escaped = query.replace(/['\\]/g, '\\$&');
    const qParam = escaped
      ? `trashed = false and name contains '${escaped}'`
      : 'trashed = false';
    const url = new URL(DRIVE_FILES_API);
    url.searchParams.set('pageSize', '20');
    url.searchParams.set('orderBy', 'modifiedTime desc');
    url.searchParams.set('fields', 'files(id,name,mimeType,modifiedTime,size,webViewLink)');
    url.searchParams.set('q', qParam);

    const res = await fetch(url.toString(), {
      headers: { Authorization: authHeader },
    });
    const data = (await res.json()) as { files?: unknown[]; error?: { message?: string } };
    if (!res.ok) {
      return NextResponse.json(
        { ok: false, error: data.error?.message ?? `Google Drive list failed (${res.status}).` },
        { status: res.status },
      );
    }
    return NextResponse.json({ ok: true, files: data.files ?? [] });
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
      mimeType?: string;
      userConfirmed?: boolean;
    };

    if (!body.userConfirmed) {
      return NextResponse.json(
        { ok: false, error: 'Explicit user confirmation is required before saving to Google Drive.' },
        { status: 400 },
      );
    }

    const fileName = (body.fileName?.trim() || `guto-backup-${new Date().toISOString().slice(0, 10)}.json`).slice(0, 120);
    const mimeType = body.mimeType?.trim() || 'application/json';
    const content = typeof body.content === 'string' ? body.content : '';
    if (!content) {
      return NextResponse.json({ ok: false, error: 'File content cannot be empty.' }, { status: 400 });
    }

    const boundary = `guto_drive_${Date.now().toString(36)}`;
    const metadata = JSON.stringify({ name: fileName, mimeType });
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

    const res = await fetch(`${DRIVE_UPLOAD_API}?uploadType=multipart&fields=id,name,mimeType,modifiedTime,webViewLink`, {
      method: 'POST',
      headers: {
        Authorization: authHeader,
        'Content-Type': `multipart/related; boundary=${boundary}`,
      },
      body: multipartBody,
    });
    const data = (await res.json()) as Record<string, unknown>;
    if (!res.ok) {
      return NextResponse.json(
        { ok: false, error: 'Failed to save file to Google Drive.' },
        { status: res.status },
      );
    }
    return NextResponse.json({ ok: true, file: data }, { status: 201 });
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
        { ok: false, error: 'Explicit user confirmation is required before deleting a Google Drive file.' },
        { status: 400 },
      );
    }
    if (!fileId || !/^[a-zA-Z0-9_-]{8,128}$/.test(fileId)) {
      return NextResponse.json({ ok: false, error: 'Valid fileId is required.' }, { status: 400 });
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
    return NextResponse.json({ ok: true, deletedFileId: fileId });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : 'Google Drive delete failed.' },
      { status: 500 },
    );
  }
}
