import type { ChildProcess } from 'node:child_process';
import { runSandbox } from '../sandbox/run-sandbox.ts';

const AGENT_COMMAND_MS = 10 * 60_000;
const ERROR_TAIL = 2_000;

export class AgentCommandError extends Error {}

function agentEnv(): Record<string, string> {
  return { PATH: process.env.PATH ?? '/usr/bin:/bin', LC_ALL: 'C', COPYFILE_DISABLE: '1' };
}

export function spawnAsAgent(
  runKey: string,
  command: string,
  args: readonly string[],
): ChildProcess {
  return runSandbox().spawn(runKey, {
    command,
    args,
    env: agentEnv(),
    cwd: '/',
    timeout: AGENT_COMMAND_MS,
  }).child;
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

export async function runAsAgent(
  runKey: string,
  command: string,
  args: readonly string[],
): Promise<void> {
  const child = spawnAsAgent(runKey, command, args);
  child.stdin?.end();
  child.stdout?.resume();
  await finished(child);
}
