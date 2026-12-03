import { execFile } from 'node:child_process';
import { chmod } from 'node:fs/promises';
import { dirname, join } from 'node:path';

export interface AgentUser {
  name: string;
  home: string;
}

export interface AgentSpawn {
  command: string;
  args: string[];
  env: Record<string, string>;
}

export const SUDO = '/usr/bin/sudo';
export const KILL = '/bin/kill';
export const SHARED_FOLDER_MODE = 0o2770;
export const PASS_THROUGH_MODE = 0o2710;
export const READ_ONLY_FOLDER_MODE = 0o2750;
export const CHECKOUT_ROOT_MODE = 0o3770;
export const POINTER_FILE_MODE = 0o640;

let current: AgentUser | null = null;

export function useAgentUser(user: AgentUser | null): void {
  current = user;
}

export function agentUser(): AgentUser | null {
  return current;
}

export function agentSpawn(
  command: string,
  args: readonly string[],
  env: Record<string, string>,
  user: AgentUser | null = current,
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
  const user = current;
  if (!user || pids.length === 0) return;
  execFile(SUDO, agentKillArgs(user, signal, pids), { timeout: 10_000 }, () => undefined);
}

export async function shareWithAgent(folder: string, mode = SHARED_FOLDER_MODE): Promise<void> {
  if (current) await chmod(folder, mode);
}

export async function guardCheckout(checkout: string): Promise<void> {
  if (!current) return;
  const worktrees = dirname(checkout);
  await chmod(dirname(worktrees), READ_ONLY_FOLDER_MODE);
  await chmod(worktrees, READ_ONLY_FOLDER_MODE);
  await chmod(checkout, CHECKOUT_ROOT_MODE);
  await chmod(join(checkout, '.git'), POINTER_FILE_MODE);
}
