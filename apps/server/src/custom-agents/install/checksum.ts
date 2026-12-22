import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { AgentInstallError } from './engine-types.ts';

export async function verifySha256(
  file: string,
  expected: string,
  signal: AbortSignal,
): Promise<void> {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(file, { highWaterMark: 1024 * 1024, signal })) {
    hash.update(chunk as Buffer);
  }
  if (hash.digest('hex') === expected) return;
  throw new AgentInstallError(
    'wrong_checksum',
    'The download doesn’t match the checksum in the registry, so Spark didn’t install it. Try again later.',
  );
}
