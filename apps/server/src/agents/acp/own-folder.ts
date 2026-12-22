import { mkdtempSync, writeFileSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export function makeOwnFolder(): string {
  const folder = mkdtempSync(join(tmpdir(), 'spark-outpost-agent-'));
  writeFileSync(join(folder, 'package.json'), '{}');
  return folder;
}

export function removeOwnFolder(folder: string): Promise<void> {
  return rm(folder, { recursive: true, force: true }).catch(() => undefined);
}
