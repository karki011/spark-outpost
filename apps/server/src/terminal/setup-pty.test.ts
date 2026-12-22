import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it, vi } from 'vitest';
import { customAgentLaunch } from '../custom-agents/launch.ts';
import { signInLaunch } from '../custom-agents/sign-in.ts';
import type { PtyOptions, PtyProcess } from './pty.ts';
import { startSetupPty } from './setup-pty.ts';

const SIZE = { cols: 80, rows: 24 };

function fakePty() {
  const opened: PtyOptions[] = [];
  let exit: (code: number | null) => void = () => undefined;
  const pty = { onExit: (listener: typeof exit) => (exit = listener) } as unknown as PtyProcess;
  const spawn = (options: PtyOptions) => {
    opened.push(options);
    return pty;
  };
  return { opened, spawn, exit: () => exit(0) };
}

function signIn(installFolder: string | null) {
  const launch = customAgentLaunch(
    {
      source: 'registry',
      installFolder,
      command: 'npx',
      args: ['-y', 'agent@1.0.0'],
      env: {},
      secretEnvKeys: [],
      trustProjectFolders: false,
    },
    {},
  );
  const method = { id: 'login', name: 'Log in', type: 'terminal' as const, args: ['login'] };
  return { type: 'setup' as const, entry: null, ...signInLaunch(launch, method) };
}

it('signs a package agent in from an empty folder of its own, gone when the terminal ends', async () => {
  const { opened, spawn, exit } = fakePty();
  startSetupPty(spawn, signIn(null), SIZE);
  const folder = opened[0]!.cwd!;
  expect(existsSync(join(folder, 'package.json'))).toBe(true);
  exit();
  await vi.waitFor(() => expect(existsSync(folder)).toBe(false));
});

it('leaves other setup terminals in the home folder', () => {
  const { opened, spawn } = fakePty();
  startSetupPty(spawn, signIn('/agents/kiro/1.0.0'), SIZE);
  expect(opened[0]!.cwd).toBeUndefined();
});
