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
  const target = command.startsWith('window:close:') ? command.slice('window:close:'.length) : null;
  const exporting = command.startsWith('export:');
  const child = spawn(path, ['--quick-command'], {
    stdio: ['pipe', 'pipe', 'ignore'],
    signal,
    timeout: exporting ? 0 : command.startsWith('open:') ? 15000 : 5000,
  });
  const lines = createInterface({ input: child.stdout });
  child.on('error', () => lines.close());
  child.stdin.on('error', () => lines.close());
  let timedOut = false;
  function expire() {
    timedOut = true;
    lines.close();
    child.kill();
  }
  let timer = exporting ? setTimeout(expire, 15000) : undefined;
  const output = lines[Symbol.asyncIterator]();
  try {
    child.stdin.write((target !== null ? 'window:close' : command) + '\n');
    const first = await output.next();
    if (first.done || signal.aborted) return null;
    if (command.startsWith('open:') || command.startsWith('export:')) {
      if (first.value !== command) return null;
    } else if (command.startsWith('volume:')) {
      if (first.value !== 'volume') return null;
    } else {
      const app = JSON.parse(first.value) as MacAppFacts;
      if (target !== null) {
        const matches = target.startsWith('name:')
          ? target.slice(5) === app.name.toLowerCase()
          : target === app.bundleId;
        if (!matches || !target) return 'window:mismatch';
        const issuer = new Map([
          ['com.tinyspeck.slackmacgap', 'BQR82RBBHL'],
          ['com.google.Chrome', 'EQHXZ8M8AV'],
          ['us.zoom.xos', 'BJ4HAAB9B3'],
        ]).get(app.bundleId ?? '');
        if (issuer && app.signature.teamId !== issuer) return null;
      }
      const blocked = macAppRefusal(app, pids());
      const windowOnly =
        (command === 'window:close' || target !== null) &&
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
    if (!(await confirm()) || signal.aborted || timedOut) return null;
    if (exporting) {
      clearTimeout(timer);
      timer = setTimeout(expire, 35000);
    }
    child.stdin.end('confirm\n');
    const result = await output.next();
    if (exporting && timedOut && !signal.aborted) return 'export:pending';
    return result.done || signal.aborted ? null : result.value;
  } finally {
    clearTimeout(timer);
    lines.close();
    if (!timedOut) child.kill();
  }
}
