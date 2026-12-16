import { tmpdir } from 'node:os';
import { describe, expect, it } from 'vitest';
import { isAlive, processTable } from '../../terminal/process-group.ts';
import { startAgentProcess, type AgentProcess } from './agent-process.ts';

const STRAY_JOB = [
  "const { spawn } = require('node:child_process');",
  "const job = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 300000)'], { detached: true, stdio: 'ignore' });",
  "process.stderr.write('job ' + job.pid + '\\n');",
  'setInterval(() => {}, 1000);',
].join('\n');
const AGENT_ENV = {
  PATH: process.env.PATH ?? '',
  ...(process.env.SystemRoot ? { SystemRoot: process.env.SystemRoot } : {}),
};

async function until<T>(read: () => T | null | Promise<T | null>): Promise<T> {
  for (let tries = 0; tries < 250; tries += 1) {
    const value = await read();
    if (value !== null) return value;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error('timed out');
}

function forceKill(pid: number): void {
  try {
    process.kill(pid, 'SIGKILL');
  } catch {
    return;
  }
}

async function agentWithJob(): Promise<{ agent: AgentProcess; root: number; job: number }> {
  const agent = startAgentProcess(
    null,
    { command: process.execPath, args: ['-e', STRAY_JOB] },
    tmpdir(),
    AGENT_ENV,
  );
  agent.exited.catch(() => undefined);
  let job: number | null = null;
  try {
    job = await until(() => {
      const match = /job (\d+)/.exec(agent.stderrTail());
      return match ? Number(match[1]) : null;
    });
    const started = job;
    const root = await until(
      async () => (await processTable()).find((row) => row.pid === started)?.ppid ?? null,
    );
    return { agent, root, job };
  } catch (error) {
    await agent.kill();
    if (job !== null) forceKill(job);
    throw error;
  }
}

async function gone(pid: number): Promise<boolean> {
  return until(() => (isAlive(pid) ? null : true)).catch(() => false);
}

describe('stopping an agent process', () => {
  it('ends the agent and a job it started in its own process group', async () => {
    const { agent, root, job } = await agentWithJob();
    try {
      agent.stopping();
      await agent.kill();
      expect(await gone(job)).toBe(true);
      expect(await gone(root)).toBe(true);
    } finally {
      forceKill(job);
      forceKill(root);
    }
  });

  it('ends a job seen at the stop even when the agent has already exited', async () => {
    const { agent, root, job } = await agentWithJob();
    try {
      agent.stopping();
      await new Promise((resolve) => setTimeout(resolve, 100));
      forceKill(root);
      await agent.exited.catch(() => undefined);
      expect(isAlive(job)).toBe(true);
      await agent.kill();
      expect(await gone(job)).toBe(true);
    } finally {
      forceKill(job);
    }
  });

  it('kills once however often it is asked', async () => {
    const { agent, root, job } = await agentWithJob();
    try {
      const first = agent.kill();
      expect(agent.kill()).toBe(first);
      await first;
      expect(await gone(job)).toBe(true);
    } finally {
      forceKill(job);
      forceKill(root);
    }
  });
});

it('restarts a v1-only agent after it rejects v2 and exits', async () => {
  const script = `
    process.stdin.once('data', chunk => {
      const {id, params} = JSON.parse(chunk.toString());
      const response = params.protocolVersion === 2
        ? {error:{code:-32602,message:'Unknown protocol'}}
        : {result:{protocolVersion:1}};
      console.log(JSON.stringify({jsonrpc:'2.0', id, ...response}));
      if (response.error) process.exit(1);
      setInterval(()=>{},1000);
    });`;
  const agent = startAgentProcess(
    null,
    { command: process.execPath, args: ['-e', script] },
    tmpdir(),
    AGENT_ENV,
    { acpV2: true },
  );
  try {
    const reader = agent.stream.readable.getReader();
    await agent.stream.writable
      .getWriter()
      .write({ jsonrpc: '2.0', id: 0, method: 'initialize', params: { protocolVersion: 1 } });
    const result = await Promise.race([reader.read(), agent.exited]);
    expect(result.value).toMatchObject({ id: 0, result: { protocolVersion: 1 } });
    expect(agent.stream.wireVersion).toBe(1);
  } finally {
    await agent.kill();
  }
});
