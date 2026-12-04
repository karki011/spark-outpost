import { execFile, spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';

export interface DockerResult {
  code: number;
  stdout: string;
  stderr: string;
}

export interface DockerRunner {
  run(args: readonly string[]): Promise<DockerResult>;
  spawn(args: readonly string[]): ChildProcessWithoutNullStreams;
}

const CLI_ENV_KEYS = ['PATH', 'HOME', 'DOCKER_HOST', 'DOCKER_CONTEXT', 'DOCKER_CONFIG'] as const;
const MAX_OUTPUT = 8 * 1024 * 1024;
export const DOCKER_CALL_TIMEOUT_MS = 120_000;

export function cliEnv(source: NodeJS.ProcessEnv): Record<string, string> {
  const env: Record<string, string> = {};
  for (const key of CLI_ENV_KEYS) {
    const value = source[key];
    if (value) env[key] = value;
  }
  return env;
}

export function dockerCli(
  binary = 'docker',
  source: NodeJS.ProcessEnv = process.env,
  timeoutMs = DOCKER_CALL_TIMEOUT_MS,
): DockerRunner {
  const env = cliEnv(source);
  return {
    run(args) {
      return new Promise((resolve) => {
        execFile(
          binary,
          [...args],
          {
            env,
            maxBuffer: MAX_OUTPUT,
            encoding: 'utf8',
            timeout: timeoutMs,
            killSignal: 'SIGKILL',
          },
          (error, stdout, stderr) => {
            if (error?.killed) {
              resolve({ code: 1, stdout: '', stderr: 'The docker command timed out.' });
              return;
            }
            const code = error ? (typeof error.code === 'number' ? error.code : 1) : 0;
            resolve({ code, stdout, stderr });
          },
        );
      });
    },
    spawn(args) {
      return spawn(binary, [...args], { env, stdio: 'pipe' });
    },
  };
}
