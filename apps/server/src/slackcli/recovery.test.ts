import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { expect, it, vi } from 'vitest';
import { slackcliUses } from '../approvals/slackcli-commands.ts';
import { parseWhoami } from './account.ts';
import { agentLauncher } from './launcher.ts';
import { prepareSession, refreshOnce, receipt, sharedRefresh } from './recovery.ts';

const failed = {
  profile: 'T1-2',
  workspace_id: 'T1',
  user_id: 'U1',
  auth_type: 'browser',
  status: 'unreachable',
  error: { http_status: 403 },
};
const ok = {
  profile: 'T1-2',
  workspace_id: 'T1',
  user_id: 'U1',
  auth_type: 'browser',
  status: 'ok',
};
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
    expect(args).toEqual([...send, '--workspace', 'T1-2']);
  }
});

it.each([
  failed,
  { ...ok, profile: 'T1' },
  { ...ok, user_id: 'other' },
  { ...ok, workspace_id: 'other' },
  null,
])('stops on a failed refresh or changed identity %j', async (after) => {
  const run = vi
    .fn()
    .mockResolvedValueOnce(JSON.stringify(failed))
    .mockResolvedValueOnce(JSON.stringify(after));
  expect(await prepareSession('cli', send, run, vi.fn())).toBeNull();
});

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
  'runs the approved command once under default rules even if Slack loses the send acknowledgement',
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
      const rules = { user: join(dir, 'user'), managed: join(dir, 'managed') };
      const launcher = await agentLauncher(file, dir, rules);
      for (const effect of ['ask', 'deny']) {
        await writeFile(
          rules.managed,
          JSON.stringify({ permissions: { [effect]: ['Slackcli(auth)'] } }),
        );
        await expect(
          promisify(execFile)(launcher, ['messages', 'send', '--message', '--help']),
        ).rejects.toMatchObject({
          code: 1,
          stderr: expect.stringMatching(/expired.*Slackcli\(auth\).*Settings/),
        });
        await expect(readFile(log)).rejects.toMatchObject({ code: 'ENOENT' });
      }
      await writeFile(rules.managed, '{');
      await expect(promisify(execFile)(launcher, send)).rejects.toMatchObject({
        code: 1,
        stderr: expect.stringContaining('could not validate its rules'),
      });
      await expect(readFile(log)).rejects.toMatchObject({ code: 'ENOENT' });
      await rm(rules.managed);
      expect(slackcliUses(`"${launcher}" messages send --message hello`)).toEqual(['write']);
      expect(slackcliUses(`"${launcher}" auth login-auto`)).toEqual(['sign_in']);
      await expect(promisify(execFile)(launcher, send)).rejects.toMatchObject({ code: 7 });
      expect(await readFile(log, 'utf8')).toBe(
        'refresh\nmessages send --message hello --workspace T1-2\n',
      );
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  },
  20000,
);

it('distinguishes operands, selectors and end of options', async () => {
  for (const value of ['--workspace', '--workspace=other', '--', '--help', '-h']) {
    const run = vi.fn().mockResolvedValue(JSON.stringify(ok));
    const args = ['messages', 'send', '--message', value, '--workspace=T1'];
    expect(await prepareSession('cli', args, run, vi.fn())).toEqual([
      ...args.slice(0, -1),
      '--workspace',
      'T1-2',
    ]);
    expect(run.mock.calls[0]?.[1]).toEqual(['auth', 'whoami', '--json', '--workspace', 'T1']);
  }
  const run = vi
    .fn()
    .mockResolvedValueOnce(JSON.stringify(failed))
    .mockResolvedValueOnce(JSON.stringify(ok));
  expect(await prepareSession('cli', [...send, '--', '--workspace'], run, vi.fn())).toEqual([
    ...send,
    '--workspace',
    'T1-2',
    '--',
    '--workspace',
  ]);
  expect(
    await prepareSession('cli', [...send, '--workspace=A', '--workspace=B'], run, vi.fn()),
  ).toBeNull();
});

it.skipIf(process.platform === 'win32')(
  'only retries a refused JSON read once after verified recovery',
  async () => {
    const dir = await mkdtemp(join(tmpdir(), 'slack-read-'));
    try {
      const file = join(dir, 'cli');
      const rules = { user: join(dir, 'user'), managed: join(dir, 'managed') };
      await writeFile(
        file,
        `#!/bin/sh
cd "$(dirname "$0")"
echo "$*" >>calls
case "$1 $2" in
  "auth whoami") if test -f signed; then echo '${JSON.stringify(ok)}'; else echo '${JSON.stringify(failed)}'; exit 1; fi ;;
  "auth login-auto") touch signed ;;
  "conversations read") echo help ;;
  "team info") echo success ;;
  "emoji get") if test -f concurrent; then echo recovered; else touch signed concurrent; echo '{"error":{"code":"auth_failed"}}' >&2; exit 5; fi ;;
  "users info") echo '{"error":{"code":"missing_scope"}}' >&2; exit 3 ;;
  "users list") echo partial; echo '{"error":{"code":"auth_failed"}}' >&2; exit 4 ;;
  "emoji list") printf '%20000s\\n' warning >&2; echo '{"error":{"code":"invalid_auth"}}' >&2; exit 5 ;;
esac
`,
        { mode: 0o700 },
      );
      const launcher = await agentLauncher(file, dir, rules);
      await expect(
        promisify(execFile)(launcher, ['conversations', 'read', 'C123', '--limit', '2', '--help']),
      ).resolves.toMatchObject({ stdout: 'help\n' });
      await expect(
        promisify(execFile)(launcher, [
          'conversations',
          'read',
          '--help',
          '--workspace=A',
          '--workspace=B',
        ]),
      ).resolves.toMatchObject({ stdout: 'help\n' });
      await expect(
        promisify(execFile)(launcher, ['messages', 'send', '--message']),
      ).rejects.toMatchObject({ code: 2, stderr: 'Missing value for --message\n' });
      const read = (group: string, verb: string) =>
        promisify(execFile)(launcher, [group, verb, '--json']);
      await expect(read('team', 'info')).resolves.toMatchObject({ stdout: 'success\n' });
      await expect(read('users', 'info')).rejects.toMatchObject({
        code: 3,
        stderr: expect.stringContaining('missing_scope'),
      });
      await expect(read('users', 'list')).rejects.toMatchObject({ code: 4, stdout: 'partial\n' });
      await expect(read('emoji', 'list')).rejects.toMatchObject({ code: 5 });
      await expect(read('emoji', 'get')).resolves.toMatchObject({ stdout: 'recovered\n' });
      expect((await readFile(join(dir, 'calls'), 'utf8')).trim().split('\n')).toEqual([
        'conversations read C123 --limit 2 --help',
        'conversations read --help --workspace=A --workspace=B',
        'team info --json',
        'users info --json',
        'users list --json',
        'emoji list --json',
        'auth whoami --json',
        'auth login-auto --headless --timeout 20',
        'auth whoami --json --workspace T1-2',
        'emoji list --json --workspace T1-2',
        'emoji get --json',
        'auth whoami --json',
        'emoji get --json --workspace T1-2',
      ]);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  },
  20000,
);

it('refuses to retry when the CLI account configuration changed during a read', async () => {
  const refresh = vi.fn();
  expect(
    await prepareSession(
      'cli',
      ['team', 'info', '--json'],
      async () => JSON.stringify(ok),
      refresh,
      async () => false,
    ),
  ).toBeNull();
  expect(refresh).not.toHaveBeenCalled();
});

it('keeps healthy legacy sessions usable but never recovers or retries without evidence', async () => {
  const run = async () => JSON.stringify({ status: 'ok' });
  const refresh = vi.fn();
  expect(await prepareSession('cli', send, run, refresh)).toEqual(send);
  expect(
    await prepareSession('cli', ['team', 'info', '--json'], run, refresh, async () => true),
  ).toBeNull();
  expect(refresh).not.toHaveBeenCalled();
});

it('binds a concurrent recovery to the original configuration and exact account', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'shared-read-'));
  try {
    const digest = receipt('initial', 'T1-2', 'T1', 'U1');
    await refreshOnce(dir, async () => {}, digest);
    expect(await sharedRefresh(dir, digest)).toBe(true);
    expect(await sharedRefresh(dir, receipt('other', 'T1-2', 'T1', 'U1'))).toBe(false);
    expect(await sharedRefresh(dir, receipt('initial', 'T1', 'T1', 'U2'))).toBe(false);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
