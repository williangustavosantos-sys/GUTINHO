import { promises as fs } from 'node:fs';
import path from 'node:path';
import { NextResponse } from 'next/server';

export const runtime = 'nodejs';

export async function GET() {
  try {
    const configPath = path.join(process.cwd(), 'firebase-applet-config.json');
    const raw = await fs.readFile(configPath, 'utf8');
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed.apiKey !== 'string' || !parsed.apiKey) {
      return NextResponse.json({ configured: false, config: null });
    }
    return NextResponse.json({
      configured: true,
      config: {
        apiKey: parsed.apiKey,
        authDomain: parsed.authDomain,
        projectId: parsed.projectId,
        storageBucket: parsed.storageBucket,
        messagingSenderId: parsed.messagingSenderId,
        appId: parsed.appId,
      },
    });
  } catch {
    return NextResponse.json({ configured: false, config: null });
  }
}
