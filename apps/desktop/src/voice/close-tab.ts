import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';

export async function inspectTab(path: string, browser: string, signal: AbortSignal) {
  const child = spawn(path, ['--close-tab'], {
    stdio: ['pipe', 'pipe', 'ignore'],
  });
  const lines = createInterface({ input: child.stdout });
  const expire = () => child.kill();
  const timeout = setTimeout(expire, 6000);
  const cancel = () => child.stdin.end();
  signal.addEventListener('abort', cancel, { once: true });
  child.once('close', () => {
    clearTimeout(timeout);
    signal.removeEventListener('abort', cancel);
  });
  child.on('error', () => lines.close());
  child.stdin.on('error', () => lines.close());
  const output = lines[Symbol.asyncIterator]();
  child.stdin.write(browser + '\n');
  const first = await output.next();
  if (first.done) return null;
  timeout.refresh();
  const { name }: { name: unknown } = JSON.parse(first.value);
  if (typeof name !== 'string' || !name) return null;
  return {
    name,
    close: async () => {
      timeout.refresh();
      child.stdin.end('confirm\n');
      return (await output.next()).value === 'closed';
    },
  };
}
