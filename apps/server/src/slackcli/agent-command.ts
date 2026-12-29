import type * as Loader from 'tsx/esm/api';
import { execFile, spawn } from 'node:child_process';
import { once } from 'node:events';
import { createRequire } from 'node:module';
import { stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join, isAbsolute } from 'node:path';
import { promisify } from 'node:util';
import { commandOptions, READS } from './operations.ts';

const [file, dir, user, managed, anchor, ...args] = process.argv.slice(2) as [
  string,
  string,
  string,
  string,
  string,
  ...string[],
];

const rulesProblem =
  'Slack session expired. Spark could not validate its rules. Check Settings → Privacy & security → Spark rules.';

async function refreshBlock() {
  const { register } = createRequire(anchor)('tsx/esm/api') as typeof Loader;
  register();
  const { loadSparkRules } = await import('../spark-rules/rules-store.ts');
  const { floorRuling } = await import('../spark-rules/resolve.ts');
  const { rules, problems } = await loadSparkRules({ user, managed });
  const rule = floorRuling(rules, 'Slackcli(auth)');
  if (problems.length) return rulesProblem;
  if (!rule || rule.effect === 'allow') return null;
  return 'Slack session expired. Your Slackcli(auth) rule prevents automatic refresh. Check Settings → Privacy & security → Spark rules.';
}

function dispatch(command: string[]) {
  const child = spawn(file, command, { stdio: 'inherit' });
  return new Promise<number>((resolve, reject) => {
    child.once('error', reject);
    child.once('exit', (code) => resolve(code ?? 1));
  });
}

function refused(stderr: Buffer) {
  const last = stderr.toString().trimEnd().split('\n').at(-1);
  try {
    return last && ['auth_failed', 'invalid_auth'].includes(JSON.parse(last)?.error?.code);
  } catch {
    return false;
  }
}

async function diagnosticTail(stream: NodeJS.ReadableStream) {
  const limit = 16384;
  let tail = Buffer.alloc(0);
  for await (const chunk of stream) {
    const data = Buffer.concat([tail, Buffer.from(chunk)]);
    const split = Math.max(0, data.length - limit);
    if (split && !process.stderr.write(data.subarray(0, split)))
      await once(process.stderr, 'drain');
    tail = data.subarray(split);
  }
  return tail;
}

async function workspaceRevision() {
  try {
    const info = await stat(join(homedir(), '.config', 'slackcli', 'workspaces.json'), {
      bigint: true,
    });
    return [info.dev, info.ino, info.ctimeNs, info.size].join('/');
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'ENOENT' ? 'missing' : null;
  }
}

async function read() {
  const revision = await workspaceRevision();
  const child = spawn(file, args, { stdio: ['inherit', 'pipe', 'pipe'] });
  let output = false;
  child.stdout.once('data', () => {
    output = true;
  });
  child.stdout.pipe(process.stdout, { end: false });
  const closed = new Promise<number>((resolve, reject) => {
    child.once('error', reject);
    child.once('close', (code) => resolve(code ?? 1));
  });
  const [code, diagnostic] = await Promise.all([closed, diagnosticTail(child.stderr)]);
  return { revision, code, diagnostic, expired: code !== 0 && !output && refused(diagnostic) };
}

async function main() {
  if (![user, managed, anchor].every((value) => value && isAbsolute(value))) {
    console.error('Slack launcher is out of date. Start a new chat to reconnect.');
    return 1;
  }
  const [group = '', verb = '', third = ''] = args;
  if (['--help', '-h', '--version', '-V', 'auth', 'logs', 'update'].includes(group))
    return dispatch(args);
  const options = commandOptions(args);
  if ('error' in options) {
    console.error(options.error);
    return 2;
  }
  if (options.help) return dispatch(args);
  const reads = Object.hasOwn(READS, group) ? READS[group] : undefined;
  const fast =
    options.json && verb !== 'download' && (reads?.has(verb) || reads?.has(verb + ' ' + third));
  const attempt = fast ? await read() : null;
  if (attempt && !attempt.expired) {
    process.stderr.write(attempt.diagnostic);
    return attempt.code;
  }
  const { prepareSession, refreshOnce, receipt, sharedRefresh } = await import('./recovery.ts');
  const { runSlackcli } = await import('./account.ts');
  const revision = attempt ? attempt.revision : await workspaceRevision();
  let reason = 'Slack identity could not be verified.';
  const ready = await prepareSession(
    file,
    args,
    runSlackcli,
    async (profile, workspace, account) => {
      const block = await refreshBlock().catch(() => rulesProblem);
      if (block) {
        reason = block;
        throw new Error(reason);
      }
      reason =
        'Slack session expired. Spark could not verify the same workspace and account after refresh.';
      await refreshOnce(
        dir,
        async () => {
          return promisify(execFile)(
            file,
            ['auth', 'login-auto', '--headless', '--timeout', '20'],
            {
              timeout: 30000,
              env: { ...process.env, CI: '1' },
            },
          ).then(
            () => true,
            () => false,
          );
        },
        receipt(revision, profile, workspace, account),
      );
    },
    attempt
      ? async (profile, workspace, account, healthy) =>
          revision !== null &&
          ((await workspaceRevision()) === revision ||
            (healthy && sharedRefresh(dir, receipt(revision, profile, workspace, account))))
      : undefined,
  ).catch(() => null);
  if (!ready) {
    if (attempt) process.stderr.write(attempt.diagnostic);
    console.error(`${reason} Sign in again in Settings → Integrations → Connectors → Slack.`);
    return 1;
  }
  return dispatch(ready);
}
process.exitCode = await main().catch(() => {
  console.error('Slack command failed. Verify delivery before retrying.');
  return 1;
});
