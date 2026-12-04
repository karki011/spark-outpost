import { mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { SOCKET_MODE, removeStaleSocket, restrictSocket } from './socket-access.ts';

describe('launcher socket access', () => {
  it('gives the socket to the client account with mode 0660', async () => {
    const calls: string[] = [];
    await restrictSocket(
      '/run/spark-launcher/launcher.sock',
      { clientUid: 1000, clientGid: 1000 },
      {
        chmod: async (path, mode) => void calls.push(`chmod ${path} ${mode.toString(8)}`),
        chown: async (path, uid, gid) => void calls.push(`chown ${path} ${uid}:${gid}`),
      },
    );
    expect(calls).toEqual([
      'chmod /run/spark-launcher/launcher.sock 660',
      'chown /run/spark-launcher/launcher.sock 1000:1000',
    ]);
    expect(SOCKET_MODE).toBe(0o660);
  });

  it('applies the mode and owner to a real socket', async () => {
    const folder = mkdtempSync(join(tmpdir(), 'sl-'));
    const path = join(folder, 's.sock');
    const server = createServer();
    try {
      await new Promise<void>((resolve) => server.listen(path, resolve));
      await restrictSocket(path, { clientUid: process.getuid!(), clientGid: process.getgid!() });
      const stat = statSync(path);
      expect(stat.mode & 0o777).toBe(0o660);
      expect(stat.uid).toBe(process.getuid!());
      expect(stat.gid).toBe(process.getgid!());
    } finally {
      server.close();
      rmSync(folder, { recursive: true, force: true });
    }
  });

  it('refuses to remove something at the socket path that is not a socket', async () => {
    const folder = mkdtempSync(join(tmpdir(), 'sl-'));
    const path = join(folder, 'file');
    writeFileSync(path, 'x');
    try {
      await expect(removeStaleSocket(path)).rejects.toThrow(/SPARK_LAUNCHER_SOCKET/);
      await removeStaleSocket(join(folder, 'missing'));
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  });
});
