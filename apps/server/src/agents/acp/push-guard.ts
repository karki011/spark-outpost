import { mkdir, mkdtemp, rename, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { NO_PUSH_URL, withGitConfig } from './agent-env.ts';

const NO_PUSHING = `[url "${NO_PUSH_URL}"]\n\tpushInsteadOf = ""\n`;

export interface PushGuard {
  apply(cannotPush: boolean): Promise<void>;
  guarded(env: Record<string, string>): Record<string, string>;
  remove(): Promise<void>;
}

export async function createPushGuard(cannotPush: boolean): Promise<PushGuard> {
  const dir = await mkdtemp(join(tmpdir(), 'spark-push-'));
  const file = join(dir, 'push.gitconfig');
  let removed = false;
  const apply = async (blocked: boolean) => {
    if (removed) return;
    await mkdir(dir, { recursive: true, mode: 0o700 });
    await writeFile(`${file}.next`, blocked ? NO_PUSHING : '');
    await rename(`${file}.next`, file);
  };
  await apply(cannotPush);
  return {
    apply,
    guarded: (env) => withGitConfig(env, 'include.path', file),
    remove: async () => {
      removed = true;
      await rm(dir, { recursive: true, force: true });
    },
  };
}
