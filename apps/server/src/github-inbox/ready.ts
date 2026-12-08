import type {
  GithubInboxGroup,
  GithubInboxReady,
  GithubReadyBlocker,
} from '@spark-outpost/contracts';
import type { TrackedPull } from '../persistence/tracked-pulls.ts';
import { cleanBlockers, shownClean } from '../pr-tracking/clean.ts';

export interface OwnedPull {
  pull: TrackedPull;
  chatTitle: string | null;
  openItems: number;
}

export interface GithubFacts {
  headSha: string;
  conflict: boolean;
  behind: boolean;
  stackedOn: number | null;
}

export function judgedBySpark(owned: OwnedPull | undefined, mine: boolean): owned is OwnedPull {
  return owned !== undefined && mine && owned.pull.prState === 'open' && owned.pull.followUp;
}

function blockersOf(owned: OwnedPull, github: GithubFacts): GithubReadyBlocker[] {
  const blockers: GithubReadyBlocker[] = cleanBlockers(owned.pull, owned.openItems);
  if (github.stackedOn !== null) blockers.push('stacked');
  if (github.conflict) blockers.push('conflict');
  else if (github.behind) blockers.push('behind');
  const newHead = owned.pull.headSha !== github.headSha;
  const unchecked = blockers.length === 0 && !shownClean(owned.pull);
  if (newHead || unchecked) blockers.push('head');
  return blockers;
}

function stateOf(blockers: readonly GithubReadyBlocker[]): GithubInboxReady['state'] {
  if (blockers.length === 0) return 'ready';
  return blockers.length === 1 ? 'almost' : 'waiting';
}

export function readiness(owned: OwnedPull, github: GithubFacts): GithubInboxReady {
  const blockers = blockersOf(owned, github);
  const state = stateOf(blockers);
  return {
    state,
    blockers,
    since: state === 'ready' ? (owned.pull.cleanSince?.toISOString() ?? null) : null,
    checkedHeadSha: owned.pull.headSha,
    checkedAt: owned.pull.lastPolledAt?.toISOString() ?? null,
    chatTitle: owned.chatTitle,
    stackedOn: github.stackedOn,
    followUpItems: owned.openItems,
  };
}

export function groupWhenJudged(
  ready: GithubInboxReady,
  fromGithub: GithubInboxGroup,
): GithubInboxGroup {
  if (ready.state === 'ready') return 'ready_to_merge';
  return fromGithub === 'ready_to_merge' ? 'waiting' : fromGithub;
}

interface BranchPull {
  host: string;
  repo: string;
  number: number;
  headRef: string;
}

const branchKey = (host: string, repo: string, branch: string) =>
  `${host}/${repo}`.toLowerCase() + ` ${branch}`;

export function openBranches(pulls: readonly BranchPull[]): Map<string, number> {
  return new Map(pulls.map((pull) => [branchKey(pull.host, pull.repo, pull.headRef), pull.number]));
}

export function stackedOn(
  pull: { host: string; repo: string; number: number; baseRef: string },
  branches: ReadonlyMap<string, number>,
): number | null {
  const parent = branches.get(branchKey(pull.host, pull.repo, pull.baseRef));
  return parent === undefined || parent === pull.number ? null : parent;
}
