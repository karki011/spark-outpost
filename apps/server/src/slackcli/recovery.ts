import { open, stat, unlink, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { identity, type RunSlackcli } from './account.ts';

export async function refreshOnce(dir: string, refresh: () => Promise<void>) {
  const now = Date.now();
  const minute = Math.floor(now / 60000);
  const lock = join(dir, 'refresh-' + minute);
  const previous = join(dir, 'refresh-' + (minute - 1));
  const prior = await stat(previous).catch(() => null);
  if (prior && now - prior.mtimeMs < 60000) return waitForLogin(previous);
  const handle = await open(lock, 'wx', 0o600).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== 'EEXIST') throw error;
    return null;
  });
  if (!handle) return waitForLogin(lock);
  try {
    for (const name of await readdir(dir)) {
      const slot = /^refresh-(\d+)$/.exec(name);
      if (slot && Number(slot[1]) < minute - 1) await unlink(join(dir, name)).catch(() => {});
    }
    await refresh();
  } finally {
    await handle.writeFile('done').finally(() => handle.close());
  }
}

async function waitForLogin(lock: string) {
  for (let i = 0; i < 80; i++) {
    const info = await stat(lock).catch(() => null);
    if (!info || info.size || Date.now() - info.mtimeMs > 32000) return;
    await delay(400);
  }
}

export async function prepareSession(
  file: string,
  args: string[],
  run: RunSlackcli,
  refresh: () => Promise<void>,
) {
  const flags = args.filter((a) => a === '--workspace' || a.startsWith('--workspace='));
  if (flags.length > 1) return null;
  const flag = flags[0];
  const workspace = flag === '--workspace' ? args[args.indexOf(flag) + 1] : flag?.slice(12);
  if (flag && (!workspace || workspace.startsWith('-'))) return null;
  const who = async () =>
    identity(
      await run(file, [
        'auth',
        'whoami',
        '--json',
        ...(workspace ? ['--workspace', workspace] : []),
      ]),
    );
  const before = await who();
  if (before?.status === 'ok') return args;
  if (
    before?.auth_type !== 'browser' ||
    before.status !== 'auth_failed' ||
    !before.workspace_id ||
    !before.user_id
  )
    return null;
  await refresh();
  const after = await who();
  if (
    after?.status !== 'ok' ||
    after.workspace_id !== before.workspace_id ||
    after.user_id !== before.user_id
  )
    return null;
  return workspace ? args : [...args, '--workspace', before.workspace_id];
}
