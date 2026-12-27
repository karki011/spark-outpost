import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { macAppRefusal, type MacAppFacts } from '@spark-outpost/contracts';

export async function runQuickCommand(
  path: string,
  pids: () => Set<number>,
  command: string,
  signal: AbortSignal,
  confirm: () => Promise<boolean>,
) {
  signal.throwIfAborted();
  const child = spawn(path, ['--quick-command'], {
    stdio: ['pipe', 'pipe', 'ignore'],
    signal,
    timeout: command.startsWith('export:') ? 35000 : command.startsWith('open:') ? 15000 : 5000,
  });
  const lines = createInterface({ input: child.stdout });
  child.on('error', () => lines.close());
  child.stdin.on('error', () => lines.close());
  const output = lines[Symbol.asyncIterator]();
  try {
    child.stdin.write(command + '\n');
    const first = await output.next();
    if (first.done || signal.aborted) return null;
    if (command.startsWith('open:') || command.startsWith('export:')) {
      if (first.value !== command) return null;
    } else if (command.startsWith('volume:')) {
      if (first.value !== 'volume') return null;
    } else {
      const app = JSON.parse(first.value) as MacAppFacts;
      const blocked = macAppRefusal(app, pids());
      const windowOnly =
        command === 'window:close' &&
        app.signature.valid &&
        ((blocked === 'browser' &&
          (app.signature.apple ||
            (!!app.signature.teamId && !app.bundleId?.toLowerCase().startsWith('com.apple.')))) ||
          (blocked === 'system_settings' &&
            app.signature.apple &&
            app.bundleId === 'com.apple.systempreferences'));
      if (blocked && !windowOnly) return null;
      if (
        command.startsWith('music:') &&
        (app.bundleId !== 'com.apple.Music' || !app.signature.apple)
      )
        return null;
    }
    if (!(await confirm()) || signal.aborted) return null;
    child.stdin.end('confirm\n');
    const result = await output.next();
    return result.done || signal.aborted ? null : result.value;
  } finally {
    lines.close();
    child.kill();
  }
}
