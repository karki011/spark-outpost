import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { request } from 'node:http';
import { join } from 'node:path';
import { cliEnv } from '../src/hosted/launcher/docker.ts';

const SERVER_ROOT = join(import.meta.dirname, '..');
export const BASE_IMAGE = 'node:22-bookworm-slim';

export interface Docker {
  code: number;
  stdout: string;
  stderr: string;
}

export function docker(args: string[], input?: string): Docker {
  const result = spawnSync('docker', args, { encoding: 'utf8', input, timeout: 120_000 });
  return { code: result.status ?? 1, stdout: result.stdout ?? '', stderr: result.stderr ?? '' };
}

export function dockerOk(args: string[], input?: string): string {
  const result = docker(args, input);
  if (result.code !== 0) throw new Error(`docker ${args[0]} failed: ${result.stderr.trim()}`);
  return result.stdout;
}

export function dockerSkipReason(): string | null {
  if (docker(['version', '--format', '{{.Server.Version}}']).code !== 0)
    return 'No Docker daemon is reachable.';
  if (docker(['image', 'inspect', BASE_IMAGE]).code !== 0)
    return `${BASE_IMAGE} is not pulled locally.`;
  return null;
}

function engineSocket(): string {
  const host = dockerOk(['context', 'inspect', '--format', '{{.Endpoints.docker.Host}}']).trim();
  if (!host.startsWith('unix://')) throw new Error('The Docker context is not a Unix socket.');
  return host.slice('unix://'.length);
}

export function engineGet(path: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const sent = request({ socketPath: engineSocket(), path, method: 'GET' }, (response) => {
      const chunks: Buffer[] = [];
      response.on('data', (chunk: Buffer) => chunks.push(chunk));
      response.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    });
    sent.on('error', reject);
    sent.end();
  });
}

export function startLauncher(
  env: Record<string, string>,
): Promise<{ child: ChildProcess; output: () => string }> {
  const child = spawn(process.execPath, ['--import', 'tsx', 'src/hosted/launcher/main.ts'], {
    cwd: SERVER_ROOT,
    env: { ...cliEnv(process.env), ...env },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let output = '';
  return new Promise((resolve, reject) => {
    const take = (chunk: Buffer) => {
      output += chunk.toString('utf8');
      if (output.includes('"listening"')) resolve({ child, output: () => output });
    };
    child.stdout.on('data', take);
    child.stderr.on('data', take);
    child.once('exit', (code) => reject(new Error(`launcher exited with ${code}: ${output}`)));
  });
}

export async function eventually(check: () => boolean, timeoutMs = 10_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!check()) {
    if (Date.now() > deadline) throw new Error('condition not met in time');
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
}
