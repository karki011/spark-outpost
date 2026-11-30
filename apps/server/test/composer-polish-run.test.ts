import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { describe, expect, it } from 'vitest';
import { agentDefinitions, type AgentDefinition } from '../src/agents/acp/agents.ts';
import { runPolish } from '../src/composer-polish/run-polish.ts';
import { ProviderError } from '../src/providers/provider.ts';
import { childEnvironment } from '../src/setup/environment.ts';
import { isAlive } from '../src/terminal/process-group.ts';
import { FAKE_ACP_LAUNCH as launch } from './fake-acp-support.ts';

const definition: AgentDefinition = { ...agentDefinitions.codex, name: 'Fake' };

function methodLog() {
  return join(mkdtempSync(join(tmpdir(), 'acp-polish-')), 'methods.log');
}

function agentPid(log: string): number {
  return Number(readFileSync(log, 'utf8').split(' ')[0]);
}

async function gone(pid: number): Promise<boolean> {
  for (let tries = 0; tries < 50 && isAlive(pid); tries += 1) await delay(50);
  return !isAlive(pid);
}

function polish(
  prompt: string,
  log: string,
  extra: { signal?: AbortSignal; timeoutMs?: number; env?: Record<string, string> } = {},
) {
  return runPolish(definition, prompt, {
    model: 'smart-2',
    signal: extra.signal ?? new AbortController().signal,
    launch,
    ...(extra.timeoutMs ? { timeoutMs: extra.timeoutMs } : {}),
    env: {
      ...childEnvironment(process.env),
      FAKE_ACP_METHOD_LOG: log,
      FAKE_ACP_SESSION_CAPABILITIES: JSON.stringify({ delete: {} }),
      ...extra.env,
    },
  });
}

describe('polish run against a fake agent', { timeout: 20_000 }, () => {
  it('returns the reply on the chosen model, then deletes the session and ends the agent', async () => {
    const log = methodLog();
    const reply = await polish('tidy this draft', log);
    expect(reply.model).toBe('smart-2');
    expect(reply.text).toContain('model=smart-2');
    expect(reply.text).toContain('prompt=tidy this draft');
    expect(readFileSync(log, 'utf8')).toContain('session/delete fake-session');
    expect(await gone(agentPid(log))).toBe(true);
  });

  it('ends the agent at once when the caller stops it', async () => {
    const log = methodLog();
    const stop = new AbortController();
    const running = polish('#hang', log, { signal: stop.signal });
    for (let tries = 0; tries < 100 && !existsSync(log); tries += 1) await delay(50);
    stop.abort();
    const error = await running.catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(ProviderError);
    expect(await gone(agentPid(log))).toBe(true);
  });

  it('ends a child the agent left behind when it exited at once', async () => {
    const pidFile = join(mkdtempSync(join(tmpdir(), 'acp-polish-')), 'child.pid');
    const leaver = [
      "const { spawn } = require('node:child_process');",
      "const { writeFileSync } = require('node:fs');",
      "const child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' });",
      'writeFileSync(process.env.CHILD_PID_FILE, String(child.pid));',
      'process.exit(0);',
    ].join('\n');
    const error = await runPolish(definition, 'tidy', {
      model: null,
      signal: new AbortController().signal,
      launch: { command: process.execPath, args: ['-e', leaver] },
      env: { ...childEnvironment(process.env), CHILD_PID_FILE: pidFile },
    }).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(ProviderError);
    const child = Number(readFileSync(pidFile, 'utf8'));
    expect(child).toBeGreaterThan(0);
    expect(await gone(child)).toBe(true);
  });

  it('ends an agent that never answers once the time is up', async () => {
    const log = methodLog();
    const error = await polish('#hang', log, { timeoutMs: 1_500 }).catch(
      (caught: unknown) => caught,
    );
    expect((error as Error).message).toContain('took too long');
    expect(await gone(agentPid(log))).toBe(true);
  });
});
