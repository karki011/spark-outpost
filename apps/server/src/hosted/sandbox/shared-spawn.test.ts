import type * as childProcess from 'node:child_process';
import { EventEmitter } from 'node:events';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useAgentUser } from '../agent-user.ts';
import { sharedSandbox } from './shared.ts';

const spawned = vi.hoisted(() => [] as unknown[][]);

vi.mock('node:child_process', async (actual) => ({
  ...(await actual<typeof childProcess>()),
  spawn: (...args: unknown[]) => {
    spawned.push(args);
    return new EventEmitter();
  },
}));

afterEach(() => {
  useAgentUser(null);
  spawned.length = 0;
});

describe('shared run sandbox spawn', () => {
  it('starts a hosted command through sudo as the agent user with the same options', () => {
    useAgentUser({ name: 'spark-agent', home: '/home/spark-agent' });
    const abort = new AbortController();
    sharedSandbox.spawn('chat1', {
      command: 'tar',
      args: ['-x', '-f', '-'],
      env: { PATH: '/usr/bin:/bin', LC_ALL: 'C', HOME: '/root' },
      cwd: '/',
      timeout: 600_000,
      signal: abort.signal,
    });
    expect(spawned).toEqual([
      [
        '/usr/bin/sudo',
        ['-n', '-E', '-u', 'spark-agent', '--', 'tar', '-x', '-f', '-'],
        {
          cwd: '/',
          env: {
            PATH: '/usr/bin:/bin',
            LC_ALL: 'C',
            HOME: '/home/spark-agent',
            USER: 'spark-agent',
            LOGNAME: 'spark-agent',
          },
          stdio: ['pipe', 'pipe', 'pipe'],
          detached: false,
          timeout: 600_000,
          signal: abort.signal,
        },
      ],
    ]);
  });

  it.skipIf(process.platform === 'win32')(
    'starts a local command as itself, in its own group when asked',
    () => {
      sharedSandbox.spawn(null, {
        command: 'node',
        args: ['agent.js'],
        env: { PATH: '/bin' },
        cwd: '/work',
        ownGroup: true,
      });
      expect(spawned).toEqual([
        [
          'node',
          ['agent.js'],
          { cwd: '/work', env: { PATH: '/bin' }, stdio: ['pipe', 'pipe', 'pipe'], detached: true },
        ],
      ]);
    },
  );
});
