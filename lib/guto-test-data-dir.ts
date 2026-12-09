import { mkdtempSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { after } from 'node:test';

/**
 * Test-only isolation: points the local file fallback stores at a unique
 * temporary directory so parallel test files never share `.guto-data`.
 * Production defaults are unchanged when GUTO_DATA_DIR is not set.
 */
export function isolateTestDataDir(prefix = 'guto-test-data-'): string {
  const dir = mkdtempSync(path.join(os.tmpdir(), prefix));
  process.env.GUTO_DATA_DIR = dir;
  after(async () => {
    delete process.env.GUTO_DATA_DIR;
    await rm(dir, { recursive: true, force: true });
  });
  return dir;
}

export function testDataDir(): string {
  return process.env.GUTO_DATA_DIR?.trim() || path.join(process.cwd(), '.guto-data');
}
