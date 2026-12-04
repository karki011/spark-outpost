import { chmod } from 'node:fs/promises';
import { dirname, join } from 'node:path';

export interface AgentUser {
  name: string;
  home: string;
}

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
