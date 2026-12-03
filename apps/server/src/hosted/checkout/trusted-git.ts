import { execFile } from 'node:child_process';
import { sendInput } from '../../projects/child-input.ts';

const GIT_TIMEOUT_MS = 120_000;
const MAX_BUFFER = 64 * 1024 * 1024;

export const TRUSTED_CONFIG: readonly string[] = [
  'core.hooksPath=/dev/null',
  'core.fsmonitor=false',
  'core.untrackedCache=false',
  'core.attributesFile=/dev/null',
  'core.excludesFile=/dev/null',
  'core.pager=cat',
  'core.askPass=',
  'core.sshCommand=false',
  'core.symlinks=true',
  'core.protectNTFS=true',
  'core.protectHFS=true',
  'core.autocrlf=false',
  'credential.helper=',
  'diff.external=',
  'diff.ignoreSubmodules=all',
  'status.submoduleSummary=false',
  'submodule.recurse=false',
  'fetch.recurseSubmodules=false',
  'push.recurseSubmodules=no',
  'protocol.allow=never',
  'protocol.https.allow=always',
  'http.followRedirects=false',
  'gc.auto=0',
  'maintenance.auto=false',
  'commit.gpgSign=false',
  'tag.gpgSign=false',
  'advice.detachedHead=false',
].flatMap((setting) => ['-c', setting]);

export interface GitPlace {
  gitDir: string;
  workTree: string;
}

export interface TrustedGitOptions {
  env?: Record<string, string> | undefined;
  input?: string | undefined;
  signal?: AbortSignal | undefined;
  timeoutMs?: number | undefined;
}

export class TrustedGitError extends Error {
  constructor(
    message: string,
    readonly stderr: string,
    readonly code: number | string | null,
    readonly stdout = '',
  ) {
    super(message);
  }
}

export function trustedEnv(place: GitPlace, extra: Record<string, string> = {}) {
  return {
    PATH: process.env.PATH ?? '/usr/bin:/bin',
    HOME: place.workTree,
    LC_ALL: 'C',
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_CONFIG_GLOBAL: '/dev/null',
    GIT_ATTR_NOSYSTEM: '1',
    GIT_TERMINAL_PROMPT: '0',
    GIT_ALLOW_PROTOCOL: 'https',
    GIT_NO_REPLACE_OBJECTS: '1',
    GIT_OPTIONAL_LOCKS: '0',
    GIT_ASKPASS: '',
    SSH_ASKPASS: '',
    ...extra,
  };
}

export function trustedArgs(place: GitPlace, args: readonly string[]): string[] {
  return [`--git-dir=${place.gitDir}`, `--work-tree=${place.workTree}`, ...TRUSTED_CONFIG, ...args];
}

export function trustedGit(
  place: GitPlace,
  args: readonly string[],
  options: TrustedGitOptions = {},
): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = execFile(
      'git',
      trustedArgs(place, args),
      {
        cwd: place.workTree,
        timeout: options.timeoutMs ?? GIT_TIMEOUT_MS,
        maxBuffer: MAX_BUFFER,
        env: trustedEnv(place, options.env),
        signal: options.signal,
      },
      (error, stdout, stderr) => {
        if (!error) return resolve(stdout);
        const code = (error as { code?: number | string }).code ?? null;
        const failed = `git ${args[0] ?? ''} failed`;
        reject(new TrustedGitError(failed, String(stderr), code, String(stdout)));
      },
    );
    sendInput(child, options.input ?? '');
  });
}
