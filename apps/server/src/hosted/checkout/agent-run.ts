import { spawn, type ChildProcess } from 'node:child_process';
import { agentSpawn } from '../agent-user.ts';

const AGENT_COMMAND_MS = 10 * 60_000;
const ERROR_TAIL = 2_000;

export class AgentCommandError extends Error {}

function agentEnv(): Record<string, string> {
  return { PATH: process.env.PATH ?? '/usr/bin:/bin', LC_ALL: 'C', COPYFILE_DISABLE: '1' };
}

export function spawnAsAgent(command: string, args: readonly string[]): ChildProcess {
  const launch = agentSpawn(command, args, agentEnv());
  return spawn(launch.command, launch.args, {
    cwd: '/',
    env: launch.env,
    stdio: ['pipe', 'pipe', 'pipe'],
    timeout: AGENT_COMMAND_MS,
  });
}

export function finished(child: ChildProcess, okCodes: readonly number[] = [0]): Promise<void> {
  let tail = '';
  child.stderr?.on('data', (chunk: Buffer) => {
    tail = (tail + chunk.toString('utf8')).slice(-ERROR_TAIL);
  });
  return new Promise((resolve, reject) => {
    child.once('error', (error) => reject(new AgentCommandError(error.message)));
    child.once('close', (code) => {
      if (code !== null && okCodes.includes(code)) return resolve();
      reject(
        new AgentCommandError(`exit ${code ?? 'signal'}: ${tail.trim().split('\n')[0] ?? ''}`),
      );
    });
  });
}

export async function runAsAgent(command: string, args: readonly string[]): Promise<void> {
  const child = spawnAsAgent(command, args);
  child.stdin?.end();
  child.stdout?.resume();
  await finished(child);
}
