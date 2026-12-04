import { mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { agentUser, useAgentUser } from '../agent-user.ts';
import { runSandbox, useRunSandbox, type RunSandbox } from './run-sandbox.ts';
import { agentKillArgs, agentSpawn, sharedSandbox } from './shared.ts';

const AGENT = { name: 'spark-agent', home: '/home/spark-agent' };

afterEach(() => {
  useAgentUser(null);
  useRunSandbox(null);
});

function output(child: ReturnType<RunSandbox['spawn']>['child']) {
  let text = '';
  child.stdout.on('data', (chunk: Buffer) => {
    text += chunk.toString('utf8');
  });
  return new Promise<{ code: number | null; text: string }>((resolve) => {
    child.once('close', (code) => resolve({ code, text }));
  });
}

describe('shared run sandbox', () => {
  it('is the sandbox every spawn uses until another is set', () => {
    expect(runSandbox()).toBe(sharedSandbox);
    const other: RunSandbox = { spawn: sharedSandbox.spawn };
    useRunSandbox(other);
    expect(runSandbox()).toBe(other);
  });

  it('starts a command as itself when no agent user is set', () => {
    expect(agentUser()).toBeNull();
    expect(agentSpawn('node', ['agent.js'], { PATH: '/bin', HOME: '/home/node' }, null)).toEqual({
      command: 'node',
      args: ['agent.js'],
      env: { PATH: '/bin', HOME: '/home/node' },
    });
  });

  it.skipIf(process.platform === 'win32')(
    'runs a plain child process in the given folder with only the given environment',
    async () => {
      const dir = await realpath(await mkdtemp(join(tmpdir(), 'spark-sandbox-')));
      try {
        const started = sharedSandbox.spawn('run-1', {
          command: process.execPath,
          args: ['-e', 'console.log(process.cwd(), process.env.MARK, process.env.HOME ?? "-")'],
          env: { MARK: 'local' },
          cwd: dir,
        });
        started.child.stdin.end();
        expect(await output(started.child)).toEqual({ code: 0, text: `${dir} local -\n` });
        await started.killTree();
      } finally {
        await rm(dir, { recursive: true, force: true });
      }
    },
  );

  it('starts a command through sudo as the agent user, with its own home', () => {
    useAgentUser(AGENT);
    const spawned = agentSpawn(
      'node',
      ['agent.js', '--x'],
      { PATH: '/bin', HOME: '/home/node', USER: 'node' },
      agentUser(),
    );
    expect(spawned).toEqual({
      command: '/usr/bin/sudo',
      args: ['-n', '-E', '-u', 'spark-agent', '--', 'node', 'agent.js', '--x'],
      env: {
        PATH: '/bin',
        HOME: '/home/spark-agent',
        USER: 'spark-agent',
        LOGNAME: 'spark-agent',
      },
    });
  });

  it('signals agent processes through sudo with plain signal names', () => {
    expect(agentKillArgs(AGENT, 'SIGKILL', [12, -40])).toEqual([
      '-n',
      '-u',
      'spark-agent',
      '/bin/kill',
      '-s',
      'KILL',
      '--',
      '12',
      '-40',
    ]);
  });
});
