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
) => Promise<CommandResult>;

export const runCommand: RunCommand = (file, args, timeoutMs) =>
  new Promise((resolve) => {
    const env = childEnvironment(process.env);
    const run = commandRun(file, args, process.platform, cliDeps(env));
    const child = execFile(
      run.file,
      run.args,
      { timeout: timeoutMs, maxBuffer: 1024 * 1024, env, ...verbatimOption(run) },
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
    child.stdin?.end();
  });
