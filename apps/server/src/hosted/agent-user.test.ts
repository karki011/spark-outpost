import { afterEach, describe, expect, it } from 'vitest';
import { agentKillArgs, agentSpawn, agentUser, useAgentUser } from './agent-user.ts';

const AGENT = { name: 'spark-agent', home: '/home/spark-agent' };

afterEach(() => useAgentUser(null));

describe('agent user', () => {
  it('starts an agent as itself when no agent user is set', () => {
    expect(agentUser()).toBeNull();
    expect(agentSpawn('node', ['agent.js'], { PATH: '/bin', HOME: '/home/node' })).toEqual({
      command: 'node',
      args: ['agent.js'],
      env: { PATH: '/bin', HOME: '/home/node' },
    });
  });

  it('starts an agent through sudo as the agent user, with its own home', () => {
    useAgentUser(AGENT);
    const spawned = agentSpawn('node', ['agent.js', '--x'], {
      PATH: '/bin',
      HOME: '/home/node',
      USER: 'node',
    });
    expect(spawned.command).toBe('/usr/bin/sudo');
    expect(spawned.args).toEqual([
      '-n',
      '-E',
      '-u',
      'spark-agent',
      '--',
      'node',
      'agent.js',
      '--x',
    ]);
    expect(spawned.env).toEqual({
      PATH: '/bin',
      HOME: '/home/spark-agent',
      USER: 'spark-agent',
      LOGNAME: 'spark-agent',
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
