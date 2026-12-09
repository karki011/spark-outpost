import { execFile } from 'node:child_process';
import { cliDeps, commandRun, verbatimOption } from '../terminal/windows-cli.ts';
import { childEnvironment } from './environment.ts';

export interface CommandResult {
  code: number;
  stdout: string;
  stderr: string;
  timedOut?: boolean;
}

export type RunCommand = (
  file: string,
  args: string[],
  timeoutMs: number,
  input?: string,
) => Promise<CommandResult>;

const DEFAULT_MAX_BUFFER = 1024 * 1024;

export const runCommandWithBuffer = (
  file: string,
  args: string[],
  timeoutMs: number,
  maxBuffer: number,
  input?: string,
): Promise<CommandResult> =>
  new Promise((resolve) => {
    const env = childEnvironment(process.env);
    const run = commandRun(file, args, process.platform, cliDeps(env));
    const child = execFile(
      run.file,
      run.args,
      { timeout: timeoutMs, maxBuffer, env, ...verbatimOption(run) },
      (error, stdout, stderr) => {
        const code = error ? (typeof error.code === 'number' ? error.code : -1) : 0;
        resolve({
          code,
          stdout: String(stdout),
          stderr: String(stderr),
          timedOut: error?.killed === true,
        });
      },
    );
    child.stdin?.end(input);
  });

export const runCommand: RunCommand = (file, args, timeoutMs, input) =>
  runCommandWithBuffer(file, args, timeoutMs, DEFAULT_MAX_BUFFER, input);
