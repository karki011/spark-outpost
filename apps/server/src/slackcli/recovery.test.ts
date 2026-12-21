import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { expect, it, vi } from 'vitest';
import { slackcliUses } from '../approvals/slackcli-commands.ts';
import { parseWhoami } from './account.ts';
import { agentLauncher } from './launcher.ts';
import { prepareSession, refreshOnce } from './recovery.ts';

const failed = {
  workspace_id: 'T1',
  user_id: 'U1',
  auth_type: 'browser',
  status: 'unreachable',
  error: { http_status: 403 },
};
const ok = { workspace_id: 'T1', user_id: 'U1', auth_type: 'browser', status: 'ok' };
const send = ['messages', 'send', '--message', 'hello'];

it('recognizes both reported whoami errors and keeps network failures separate', () => {
  for (const value of [failed, { error: failed.error }])
    expect(parseWhoami(JSON.stringify(value))?.status).toBe('auth_failed');
  expect(parseWhoami(JSON.stringify({ ...failed, error: { http_status: 503 } }))?.status).toBe(
    'unreachable',
  );
});

it('checks the selected account and puts the workspace flag after the subcommand', async () => {
  for (const workspace of [[], ['--workspace', 'T1'], ['--workspace=T1']]) {
    const run = vi
      .fn()
      .mockResolvedValueOnce(JSON.stringify(failed))
      .mockResolvedValueOnce(JSON.stringify(ok));
    const refresh = vi.fn();
    const args = await prepareSession('cli', [...send, ...workspace], run, refresh);
    expect(refresh).toHaveBeenCalledOnce();
    expect(run).toHaveBeenCalledWith('cli', [
      'auth',
      'whoami',
      '--json',
      ...(workspace.length ? ['--workspace', 'T1'] : []),
    ]);
    expect(args).toEqual([...send, ...(workspace.length ? workspace : ['--workspace', 'T1'])]);
  }
});

it.each([failed, { ...ok, user_id: 'other' }, { ...ok, workspace_id: 'other' }, null])(
  'stops on a failed refresh or changed identity %j',
  async (after) => {
    const run = vi
      .fn()
      .mockResolvedValueOnce(JSON.stringify(failed))
      .mockResolvedValueOnce(JSON.stringify(after));
    expect(await prepareSession('cli', send, run, vi.fn())).toBeNull();
  },
);

it('does not launch a browser on an ambiguous error, non-browser account or outage', async () => {
  for (const account of [
    { error: failed.error },
    { ...failed, auth_type: 'bot' },
    { ...failed, error: null },
    null,
  ]) {
    const refresh = vi.fn();
    expect(
      await prepareSession('cli', send, async () => JSON.stringify(account), refresh),
    ).toBeNull();
    expect(refresh).not.toHaveBeenCalled();
  }
});

it('shares a browser refresh between concurrent workers and backs off', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'spark-refresh-'));
  try {
    const login = vi.fn(async () => {});
    await Promise.all(Array.from({ length: 6 }, () => refreshOnce(dir, login)));
    await refreshOnce(dir, login);
    expect(login).toHaveBeenCalledOnce();
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

it.skipIf(process.platform === 'win32')(
  'runs the approved command once even if Slack loses the send acknowledgement',
  async () => {
    const dir = await mkdtemp(join(tmpdir(), "Spark's test "));
    try {
      const file = join(dir, 'fake-cli');
      const log = join(dir, 'calls');
      await writeFile(
        file,
        `#!/bin/sh
cd "$(dirname "$0")"
case "$1 $2" in
  "auth whoami") if test -f signed; then echo '${JSON.stringify(ok)}'; else echo '${JSON.stringify(failed)}'; exit 1; fi ;;
  "auth login-auto") echo refresh >>calls; touch signed ;;
  "messages send") echo "$*" >>calls; exit 7 ;;
esac
`,
        { mode: 0o700 },
      );
      const launcher = await agentLauncher(file, dir);
      expect(slackcliUses(`"${launcher}" messages send --message hello`)).toEqual(['write']);
      expect(slackcliUses(`"${launcher}" auth login-auto`)).toEqual(['sign_in']);
      await expect(promisify(execFile)(launcher, send)).rejects.toMatchObject({ code: 7 });
      expect(await readFile(log, 'utf8')).toBe(
        'refresh\nmessages send --message hello --workspace T1\n',
      );
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  },
);
