import { execFile } from 'node:child_process';
import { z } from 'zod';
import type { SlackcliAccount, SlackcliWorkspace } from '@spark-outpost/contracts';

const CHECK_MS = 20_000;
const SIGN_IN_SECONDS = 300;

const whoamiSchema = z.object({
  status: z.enum(['ok', 'auth_failed', 'unreachable']).optional(),
  auth_type: z.string().nullish(),
  profile: z.string().nullish(),
  source: z.string().nullish(),
  user_id: z.string().nullish(),
  workspace_id: z.string().nullish(),
  error: z.object({ http_status: z.number().optional() }).nullish().catch(null),
  workspace_name: z.string().nullish(),
  user: z.string().nullish(),
});

export type RunSlackcli = (file: string, args: readonly string[]) => Promise<string>;

export const runSlackcli: RunSlackcli = (file, args) =>
  new Promise((resolve) => {
    execFile(
      file,
      [...args],
      { timeout: CHECK_MS, maxBuffer: 64 * 1024, env: { ...process.env, CI: '1' } },
      (_error, stdout) => resolve(String(stdout)),
    );
  });

export function identity(stdout: string) {
  let value: unknown;
  try {
    value = JSON.parse(stdout);
  } catch {
    return null;
  }
  const parsed = whoamiSchema.safeParse(value);
  if (!parsed.success) return null;
  const data = parsed.data;
  if (
    data.status !== 'ok' &&
    data.error?.http_status === 403 &&
    (data.auth_type === 'browser' || !data.status)
  ) {
    return { ...data, status: 'auth_failed' as const };
  }
  return data.status ? { ...data, status: data.status } : null;
}

export function parseWhoami(stdout: string): SlackcliAccount | null {
  const account = identity(stdout);
  if (!account) return null;
  const { status, workspace_name: workspace, user } = account;
  return { status, workspace: workspace ?? null, user: user ?? null };
}

export async function slackcliAccount(
  file: string,
  run: RunSlackcli = runSlackcli,
): Promise<SlackcliAccount | null> {
  return parseWhoami(await run(file, ['auth', 'whoami', '--json']));
}

export function parseVersion(stdout: string): string | null {
  return /\b(\d+\.\d+\.\d+)\b/.exec(stdout)?.[1] ?? null;
}

export async function slackcliVersion(
  file: string,
  run: RunSlackcli = runSlackcli,
): Promise<string | null> {
  return parseVersion(await run(file, ['--version']));
}

export function olderVersion(installed: string, wanted: string): boolean {
  const [a, b] = [installed, wanted].map((version) => version.split('.').map(Number));
  for (let index = 0; index < 3; index += 1) {
    if (a![index] !== b![index]) return a![index]! < b![index]!;
  }
  return false;
}

export function signInWithBrowser(file: string): Promise<boolean> {
  return new Promise((resolve) => {
    execFile(
      file,
      ['auth', 'login-auto', '--timeout', String(SIGN_IN_SECONDS)],
      { timeout: (SIGN_IN_SECONDS + 30) * 1000, maxBuffer: 1024 * 1024 },
      (error) => resolve(error === null),
    );
  });
}

const WORKSPACES_MAX = 20;

const authListSchema = z.object({
  workspaces: z.array(z.object({ workspace_name: z.string(), is_default: z.boolean().optional() })),
});

export function parseWorkspaces(stdout: string): SlackcliWorkspace[] {
  let value: unknown;
  try {
    value = JSON.parse(stdout);
  } catch {
    return [];
  }
  const parsed = authListSchema.safeParse(value);
  if (!parsed.success) return [];
  return parsed.data.workspaces.slice(0, WORKSPACES_MAX).map((workspace) => ({
    name: workspace.workspace_name,
    isDefault: workspace.is_default === true,
  }));
}

export async function slackcliWorkspaces(
  file: string,
  run: RunSlackcli = runSlackcli,
): Promise<SlackcliWorkspace[]> {
  return parseWorkspaces(await run(file, ['auth', 'list', '--json']));
}
