import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { FRAME, encodeFrame, encodeJsonFrame } from './framing.ts';

const SLOW_READER = `
const { createHash } = require('node:crypto');
setTimeout(() => {
  const hash = createHash('sha256');
  let bytes = 0;
  process.stdin.on('data', (chunk) => { bytes += chunk.length; hash.update(chunk); });
  process.stdin.on('end', () => console.log(bytes + ' ' + hash.digest('hex')));
}, 1000);`;

describe('run-exec wrapper', () => {
  it('stops reading while the command is not reading and keeps every byte in order', async () => {
    const folder = mkdtempSync(join(tmpdir(), 'sl-'));
    try {
      const wrapper = spawn(
        process.execPath,
        ['--disable-warning=ExperimentalWarning', join(import.meta.dirname, 'run-exec.ts')],
        { env: { PATH: process.env.PATH ?? '', TMPDIR: join(folder, 'tmp') }, stdio: 'pipe' },
      );
      let stdout = '';
      wrapper.stdout.on('data', (chunk: Buffer) => (stdout += chunk.toString('utf8')));
      const exited = new Promise<number | null>((resolve) => wrapper.on('exit', resolve));
      wrapper.stdin.write(
        encodeJsonFrame(FRAME.start, {
          command: process.execPath,
          args: ['-e', SLOW_READER],
          cwd: folder,
          env: {},
        }),
      );
      const hash = createHash('sha256');
      let total = 0;
      for (let index = 0; index < 256; index += 1) {
        const chunk = Buffer.alloc(64 * 1024, index % 251);
        chunk.write(`chunk-${index}|`);
        hash.update(chunk);
        total += chunk.length;
        wrapper.stdin.write(encodeFrame(FRAME.stdin, chunk));
      }
      wrapper.stdin.write(encodeFrame(FRAME.stdinEnd));
      await new Promise((resolve) => setTimeout(resolve, 500));
      expect(wrapper.stdin.writableLength).toBeGreaterThan(4 * 1024 * 1024);
      expect(await exited).toBe(0);
      expect(stdout.trim()).toBe(`${total} ${hash.digest('hex')}`);
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  }, 20_000);
});
