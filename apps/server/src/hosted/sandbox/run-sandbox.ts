import type { ChildProcessWithoutNullStreams } from 'node:child_process';
import { sharedSandbox } from './shared.ts';

export interface RunSpawn {
  command: string;
  args: readonly string[];
  env: Record<string, string>;
  cwd: string;
  ownGroup?: boolean;
  timeout?: number;
  signal?: AbortSignal | undefined;
}

export interface RunProcess {
  child: ChildProcessWithoutNullStreams;
  stopping(): void;
  killTree(): Promise<void>;
}

export interface RunSandbox {
  spawn(runKey: string | null, request: RunSpawn): RunProcess;
}

let active: RunSandbox | null = null;

export function useRunSandbox(sandbox: RunSandbox | null): void {
  active = sandbox;
}

export function runSandbox(): RunSandbox {
  return active ?? sharedSandbox;
}
