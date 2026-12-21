import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import { runSlackcli } from './account.ts';
import { prepareSession, refreshOnce } from './recovery.ts';

async function main(file: string, dir: string, args: string[]) {
  const local =
    ['--help', '-h', '--version', '-V'].includes(args[0] ?? '') ||
    ['--help', '-h'].includes(args.at(-1) ?? '') ||
    ['auth', 'logs', 'update'].includes(args[0] ?? '');
  const ready = local
    ? args
    : await prepareSession(file, args, runSlackcli, () =>
        refreshOnce(dir, async () => {
          await promisify(execFile)(file, ['auth', 'login-auto', '--headless', '--timeout', '20'], {
            timeout: 30000,
            env: { ...process.env, CI: '1' },
          }).catch(() => undefined);
        }),
      );
  if (!ready) {
    console.error(
      'Slack identity could not be verified. Command not sent. Check your connection or sign in again in Settings → Connectors → Slack.',
    );
    return 1;
  }
  const child = spawn(file, ready, { stdio: 'inherit' });
  return new Promise<number>((resolve, reject) => {
    child.once('error', reject);
    child.once('exit', (code) => resolve(code ?? 1));
  });
}
process.exitCode = await main(process.argv[2]!, process.argv[3]!, process.argv.slice(4)).catch(
  () => {
    console.error('Slack command failed. Verify delivery before retrying.');
    return 1;
  },
);
