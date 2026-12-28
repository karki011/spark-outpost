import { execFile, spawn, type ChildProcess } from 'node:child_process';
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { setTimeout as delay } from 'node:timers/promises';
import { promisify } from 'node:util';
import { downloadLocalVision, localVisionStatus } from './local-vision.ts';

const run = promisify(execFile);
const prefixes =
  process.arch === 'arm64' ? ['/opt/homebrew', '/usr/local'] : ['/usr/local', '/opt/homebrew'];
const binary = (name: string) =>
  prefixes.map((base) => base + '/bin/' + name).find((path) => existsSync(path));
export function ollamaInstall() {
  const app = existsSync('/Applications/Ollama.app') ? '/Applications/Ollama.app' : null;
  if (app) return { kind: 'app', path: app } as const;
  const cli = binary('ollama');
  if (cli) return { kind: 'cli', path: cli } as const;
  const brew = binary('brew');
  return brew ? ({ kind: 'brew', path: brew } as const) : null;
}
export function createVisionSetup() {
  let service: ChildProcess | undefined;
  let active: AbortController | undefined;
  const stop = () => {
    service?.kill();
    service = undefined;
  };
  const status = async () => {
    const state = await localVisionStatus();
    if (state !== 'unavailable' || process.platform !== 'darwin') return state;
    const install = ollamaInstall();
    if (!install) return 'unavailable' as const;
    return install.kind === 'brew' ? ('install' as const) : ('stopped' as const);
  };
  const start = async (action: unknown, signal: AbortSignal) => {
    if ((await localVisionStatus(signal)) !== 'unavailable') return;
    let entry = ollamaInstall();
    if (entry?.kind === 'brew' && action === 'install') {
      await run(entry.path, ['install', 'ollama'], {
        signal,
        timeout: 900000,
        env: {
          HOME: homedir(),
          PATH: prefixes.map((p) => p + '/bin').join(':') + ':/usr/bin:/bin:/usr/sbin:/sbin',
          HOMEBREW_NO_AUTO_UPDATE: '1',
          HOMEBREW_NO_INSTALL_CLEANUP: '1',
          NONINTERACTIVE: '1',
        },
      });
      entry = ollamaInstall();
    }
    signal.throwIfAborted();
    if (!entry || entry.kind === 'brew') throw new Error('Ollama is not installed.');
    if (entry.kind === 'app') {
      await run('/usr/sbin/spctl', ['--assess', '--type', 'execute', entry.path], {
        signal,
        timeout: 10000,
      });
      await run('/usr/bin/open', ['-g', entry.path], { signal, timeout: 10000 });
    } else if (!service) {
      const child = spawn(entry.path, ['serve'], {
        stdio: 'ignore',
        env: {
          HOME: homedir(),
          PATH: '/usr/bin:/bin:/usr/sbin:/sbin',
          OLLAMA_HOST: '127.0.0.1:11434',
        },
      });
      service = child;
      child.once('error', () => {
        if (service === child) service = undefined;
      });
      child.once('exit', () => {
        if (service === child) service = undefined;
      });
    }
    const until = Date.now() + 12000;
    while (Date.now() < until) {
      await delay(300, undefined, { signal });
      if ((await localVisionStatus(signal)) !== 'unavailable') return;
      if (entry.kind === 'cli' && !service) break;
    }
    throw new Error('Ollama did not start.');
  };
  return {
    cancel: () => active?.abort(),
    dispose() {
      active?.abort();
      stop();
    },
    async handle(action: unknown) {
      if (action === 'cancel') active?.abort();
      if (action === 'status' || action === 'cancel' || active || process.platform !== 'darwin')
        return status();
      const previous = service;
      active = new AbortController();
      const { signal } = active;
      try {
        if (action === 'download') await downloadLocalVision(signal);
        else if (action === 'install' || action === 'start') await start(action, signal);
        const result = await status();
        signal.throwIfAborted();
        return result;
      } catch {
        if (service !== previous) stop();
        return 'error' as const;
      } finally {
        active = undefined;
      }
    },
  };
}
