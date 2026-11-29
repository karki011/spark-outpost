import os from 'node:os';
import type { TerminalColors } from '@spark-outpost/contracts';
import { spawn as spawnNodePty } from 'node-pty';
import { childEnvironment } from '../setup/environment.ts';
import type { StartObserver } from './start-timing.ts';
import { interactiveShell, type InteractiveShell } from '../setup/default-shell.ts';
import { cliDeps, cliRun, ptyArgs } from './windows-cli.ts';

export interface PtyProcess {
  readonly pid: number;
  ready?: Promise<void>;
  write(data: string): void;
  resize(cols: number, rows: number): void;
  colors?(colors: TerminalColors): void;
  onData(listener: (data: string) => void): void;
  onExit(listener: (exit: { exitCode: number; signal?: number | undefined }) => void): void;
  kill?(): void;
  pause?(): void;
  resume?(): void;
  detach?(): void;
  screen?(): Promise<string | null>;
}

export interface PtyOptions {
  cols: number;
  rows: number;
  cwd?: string;
  command?: string;
  args?: string[];
  env?: Record<string, string>;
  sessionId?: string;
  adopt?: boolean;
  colors?: TerminalColors | undefined;
  observer?: StartObserver;
}

export type SpawnPty = (options: PtyOptions) => PtyProcess;

export function shellEnvironment(env: NodeJS.ProcessEnv): Record<string, string> {
  const clean = childEnvironment(env);
  for (const flag of ['NO_COLOR', 'FORCE_COLOR', 'CLICOLOR', 'CLICOLOR_FORCE']) delete clean[flag];
  return { ...clean, TERM: 'xterm-256color', COLORTERM: 'truecolor' };
}

const WINDOWS_SHELL_ENV: Record<string, string> =
  process.platform === 'win32' ? { CHERE_INVOKING: '1', MSYS2_PATH_TYPE: 'inherit' } : {};

export function loginShellSpawner(shell: string | InteractiveShell = interactiveShell()): SpawnPty {
  const login = typeof shell === 'string' ? { file: shell, args: ['-l'] } : shell;
  return ({ cols, rows, cwd, command, args, env }) => {
    const environment = { ...shellEnvironment(process.env), ...WINDOWS_SHELL_ENV, ...env };
    const run = command
      ? cliRun(command, args ?? [], process.platform, cliDeps(environment))
      : { ...login, verbatim: false };
    const pty = spawnNodePty(run.file, ptyArgs(run), {
      name: 'xterm-256color',
      cols,
      rows,
      cwd: cwd ?? os.homedir(),
      env: environment,
    });
    return {
      pid: pty.pid,
      write: (data) => pty.write(data),
      resize: (c, r) => pty.resize(c, r),
      onData: (listener) => {
        pty.onData(listener);
      },
      onExit: (listener) => {
        pty.onExit(listener);
      },
      pause: () => pty.pause(),
      resume: () => pty.resume(),
    };
  };
}
