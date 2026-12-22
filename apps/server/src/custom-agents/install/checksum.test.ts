import { createHash } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { verifySha256 } from './checksum.ts';

let folder: string;
let file: string;
const bytes = Buffer.alloc(3 * 1024 * 1024, 'spark');
const sha256 = createHash('sha256').update(bytes).digest('hex');

beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), 'agent-checksum-'));
  file = join(folder, 'download');
  await writeFile(file, bytes);
});
afterEach(() => rm(folder, { recursive: true, force: true }));

it('accepts the listed checksum and refuses any other', async () => {
  const { signal } = new AbortController();
  await expect(verifySha256(file, sha256, signal)).resolves.toBeUndefined();
  await writeFile(file, Buffer.concat([bytes, Buffer.from('!')]));
  await expect(verifySha256(file, sha256, signal)).rejects.toMatchObject({
    reason: 'wrong_checksum',
  });
});

it('stops when it is cancelled', async () => {
  await expect(verifySha256(file, sha256, AbortSignal.abort())).rejects.toThrow();
});
