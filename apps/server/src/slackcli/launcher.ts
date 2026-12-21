import { mkdir, rename, writeFile } from 'node:fs/promises';
import { createHash, randomUUID } from 'node:crypto';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

export async function agentLauncher(file: string, home = homedir()) {
  if (process.platform === 'win32') return file;
  const base = join(home, '.local', 'share', 'spark-outpost', 'slackcli');
  const id = createHash('sha256')
    .update(JSON.stringify([process.execPath, import.meta.url, file]))
    .digest('hex')
    .slice(0, 16);
  const dir = join(base, id);
  const launcher = join(dir, 'slackcli');
  const entry = fileURLToPath(new URL('./agent-command.ts', import.meta.url));
  const command = [process.execPath, '--import', import.meta.resolve('tsx'), entry, file, base]
    .map((word) => "'" + word.replaceAll("'", "'\\''") + "'")
    .join(' ');
  const script = '#!/bin/sh\nexport ELECTRON_RUN_AS_NODE=1\nexec ' + command + ' "$@"\n';
  try {
    await mkdir(dir, { recursive: true, mode: 0o700 });
    const temp = join(dir, randomUUID());
    await writeFile(temp, script, { flag: 'wx', mode: 0o700 });
    await rename(temp, launcher);
    return launcher;
  } catch {
    return file;
  }
}
