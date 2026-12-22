import { makeOwnFolder, removeOwnFolder } from '../agents/acp/own-folder.ts';
import type { SetupKind } from './session-types.ts';
import type { PtyProcess, SpawnPty } from './pty.ts';

export function startSetupPty(
  spawn: SpawnPty,
  { env, ownFolder }: SetupKind,
  size: { cols: number; rows: number },
): PtyProcess {
  const folder = ownFolder ? makeOwnFolder() : null;
  try {
    const pty = spawn({ ...size, ...(env ? { env } : {}), ...(folder ? { cwd: folder } : {}) });
    if (folder) pty.onExit(() => void removeOwnFolder(folder));
    return pty;
  } catch (error) {
    if (folder) void removeOwnFolder(folder);
    throw error;
  }
}
