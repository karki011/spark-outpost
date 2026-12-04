import { execFile, spawn, type ChildProcess } from 'node:child_process';
import {
  isAlive,
  killProcessTree,
  processTreeNow,
  signalGroup,
} from '../../terminal/process-group.ts';
import { agentUser, type AgentUser } from '../agent-user.ts';
import type { RunProcess, RunSandbox, RunSpawn } from './run-sandbox.ts';

export interface AgentSpawn {
  command: string;
  args: string[];
  env: Record<string, string>;
}

const SUDO = '/usr/bin/sudo';
const KILL = '/bin/kill';

export function agentSpawn(
  command: string,
  args: readonly string[],
  env: Record<string, string>,
  user: AgentUser | null,
): AgentSpawn {
  if (!user) return { command, args: [...args], env };
  return {
    command: SUDO,
    args: ['-n', '-E', '-u', user.name, '--', command, ...args],
    env: { ...env, HOME: user.home, USER: user.name, LOGNAME: user.name },
  };
}

export function agentKillArgs(user: AgentUser, signal: NodeJS.Signals, pids: readonly number[]) {
  return ['-n', '-u', user.name, KILL, '-s', signal.replace(/^SIG/, ''), '--', ...pids.map(String)];
}

export function signalAsAgent(signal: NodeJS.Signals, pids: readonly number[]): void {
  const user = agentUser();
  if (!user || pids.length === 0) return;
  execFile(SUDO, agentKillArgs(user, signal, pids), { timeout: 10_000 }, () => undefined);
}

async function killOrphans(pids: readonly number[]): Promise<void> {
  for (const pid of pids.filter((candidate) => isAlive(candidate))) await killProcessTree(pid);
}

function processTree(child: ChildProcess, grouped: boolean): Omit<RunProcess, 'child'> {
  let killing: Promise<void> | null = null;
  let startedBeforeStop: number[] = [];
  return {
    stopping() {
      if (child.pid === undefined || killing) return;
      startedBeforeStop = processTreeNow(child.pid);
    },
    killTree() {
      const pid = child.pid;
      if (killing) return killing;
      if (pid === undefined) return Promise.resolve();
      const running = child.exitCode === null && child.signalCode === null;
      if (grouped) signalGroup(pid, 'SIGHUP');
      const ending = running
        ? killProcessTree(pid, undefined, undefined, startedBeforeStop)
        : killOrphans(startedBeforeStop);
      killing = grouped ? ending.then(() => void signalGroup(pid, 'SIGKILL')) : ending;
      return killing;
    },
  };
}

function spawnShared(_runKey: string | null, request: RunSpawn): RunProcess {
  const grouped = request.ownGroup === true && process.platform !== 'win32';
  const launch = agentSpawn(request.command, request.args, request.env, agentUser());
  const child = spawn(launch.command, launch.args, {
    cwd: request.cwd,
    env: launch.env,
    stdio: ['pipe', 'pipe', 'pipe'],
    detached: grouped,
    ...(request.timeout === undefined ? {} : { timeout: request.timeout }),
    ...(request.signal === undefined ? {} : { signal: request.signal }),
  });
  return { child, ...processTree(child, grouped) };
}

export const sharedSandbox: RunSandbox = { spawn: spawnShared };
