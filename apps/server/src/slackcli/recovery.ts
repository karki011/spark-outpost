import { commandOptions } from './operations.ts';
import { DatabaseSync } from 'node:sqlite';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { identity, type RunSlackcli } from './account.ts';

export async function refreshOnce(dir: string, refresh: () => Promise<void>) {
  const db = new DatabaseSync(join(dir, 'refresh.sqlite'));
  try {
    db.exec('PRAGMA busy_timeout=0');
    const deadline = Date.now() + 33000;
    for (;;) {
      try {
        db.exec('BEGIN IMMEDIATE');
        break;
      } catch (error) {
        if ((error as { errcode?: number }).errcode !== 5 || Date.now() >= deadline) throw error;
        await delay(200);
      }
    }
    db.exec('CREATE TABLE IF NOT EXISTS cooldown (id INTEGER PRIMARY KEY, at_ms INTEGER)');
    const last = db.prepare('SELECT at_ms FROM cooldown WHERE id=1').get();
    if (!last || Date.now() - Number(last.at_ms) >= 60000) {
      await refresh();
      db.prepare('INSERT OR REPLACE INTO cooldown VALUES(1,?)').run(Date.now());
    }
    db.exec('COMMIT');
  } finally {
    db.close();
  }
}

export async function prepareSession(
  file: string,
  args: string[],
  run: RunSlackcli,
  refresh: () => Promise<void>,
  retryRead?: () => Promise<boolean>,
) {
  const selection = commandOptions(args);
  if ('error' in selection) return null;
  const { workspace, stop, index } = selection;
  const who = async (selector = workspace) =>
    identity(
      await run(file, ['auth', 'whoami', '--json', ...(selector ? ['--workspace', selector] : [])]),
    );
  const before = await who();
  if (retryRead && !(await retryRead())) return null;
  if (before?.source === 'env_token') return before.status === 'ok' && !retryRead ? args : null;
  const profile = before?.profile;
  if (!profile) return before?.status === 'ok' && !retryRead ? args : null;
  if (profile.startsWith('-')) return null;
  const pinned =
    index < 0
      ? args.toSpliced(stop, 0, '--workspace', profile)
      : args.toSpliced(index, args[index] === '--workspace' ? 2 : 1, '--workspace', profile);
  if (before.status === 'ok' && !retryRead) return pinned;
  if (!before.workspace_id || !before.user_id) return null;
  if (before.status === 'ok') return pinned;
  if (before.auth_type !== 'browser' || before.status !== 'auth_failed') return null;
  await refresh();
  const after = await who(profile);
  if (
    after?.status !== 'ok' ||
    after.profile !== profile ||
    after.workspace_id !== before.workspace_id ||
    after.user_id !== before.user_id
  )
    return null;
  return pinned;
}
