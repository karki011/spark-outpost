import type { HostedRepository } from '../run-settings.ts';
import { tokenEnvironment } from '../repo-projects.ts';
import { TrustedGitError, trustedGit, type GitPlace } from '../checkout/trusted-git.ts';

const PUSH_TIMEOUT_MS = 5 * 60_000;
const AUTH_REFUSED =
  /authentication failed|could not read username|terminal prompts disabled|\b40[13]\b/i;
const UNREACHABLE =
  /could not resolve host|failed to connect|connection (?:refused|timed out)|timed out|ssl/i;

export class PushRefusedError extends Error {}

export function pushRefspec(commit: string, branch: string): string {
  if (!/^[0-9a-f]{40}([0-9a-f]{24})?$/.test(commit)) throw new PushRefusedError('Not published.');
  return `${commit}:refs/heads/${branch}`;
}

export function refusedLine(output: string, host: string): string {
  const rejected = output.split('\n').find((line) => line.startsWith('!'));
  if (rejected && /non-fast-forward|fetch first|stale info/.test(rejected)) {
    return `Not published: the branch on ${host} has commits this run doesn’t have.`;
  }
  if (rejected) {
    return `Not published: ${host} refused the push, for example because of a branch rule.`;
  }
  if (AUTH_REFUSED.test(output)) {
    return `Not published: ${host} refused the git token. Check that it can push to this repository.`;
  }
  if (UNREACHABLE.test(output)) return `Not published: Spark couldn’t reach ${host}.`;
  return `Not published: the push to ${host} failed.`;
}

export async function pushBranch(
  place: GitPlace,
  repository: HostedRepository,
  token: string,
  commit: string,
  branch: string,
  signal: AbortSignal,
): Promise<void> {
  const host = new URL(repository.url).host;
  try {
    await trustedGit(
      place,
      [
        'push',
        '--porcelain',
        '--no-recurse-submodules',
        repository.url,
        pushRefspec(commit, branch),
      ],
      { env: tokenEnvironment(repository, token), signal, timeoutMs: PUSH_TIMEOUT_MS },
    );
  } catch (error) {
    if (signal.aborted) throw error;
    if (!(error instanceof TrustedGitError)) throw error;
    throw new PushRefusedError(refusedLine(`${error.stdout}\n${error.stderr}`, host));
  }
}
