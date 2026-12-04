import { chmod, chown, lstat, unlink } from 'node:fs/promises';

export const SOCKET_MODE = 0o660;

export interface SocketFiles {
  chown(path: string, uid: number, gid: number): Promise<void>;
  chmod(path: string, mode: number): Promise<void>;
}

export interface SocketClient {
  clientUid: number;
  clientGid: number;
}

export async function removeStaleSocket(path: string): Promise<void> {
  const found = await lstat(path).catch(() => null);
  if (!found) return;
  if (!found.isSocket()) {
    throw new Error('SPARK_LAUNCHER_SOCKET names something that is not a socket.');
  }
  await unlink(path);
}

export async function restrictSocket(
  path: string,
  client: SocketClient,
  files: SocketFiles = { chown, chmod },
): Promise<void> {
  await files.chmod(path, SOCKET_MODE);
  await files.chown(path, client.clientUid, client.clientGid);
}
