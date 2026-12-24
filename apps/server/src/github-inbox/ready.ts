import type {
  GithubInboxGroup,
  GithubInboxReady,
  GithubReadyBlocker,
} from '@spark-outpost/contracts';
import { goalFor, scoreMet } from '@spark-outpost/contracts';
import type { PrFollowUpSettings } from '../persistence/pr-settings.ts';
import type { InboxPull } from './group.ts';
import { goalScore } from '../pr-follow-up/goals.ts';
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
  const blockers: GithubReadyBlocker[] = cleanBlockers(owned.pull, owned.openItems).filter(
    (b) => b !== 'branch',
  );
  if (github.stackedOn !== null) blockers.push('stacked');
  if (github.conflict) blockers.push('conflict');
  else if (github.behind) blockers.push('behind');
  const newHead = owned.pull.headSha !== github.headSha;
  const unchecked = blockers.length === 0 && !shownClean(owned.pull);
  if (newHead && goalScore(owned.pull) && !blockers.includes('score')) blockers.push('score');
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
    score: goalScore(owned.pull, github.headSha),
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

export function inboxReadiness(
  pull: InboxPull & { host: string },
  owned: OwnedPull | undefined,
  settings: PrFollowUpSettings,
  branches: ReadonlyMap<string, number>,
): GithubInboxReady | null {
  if (!pull.mine) return null;
  const stack = stackedOn(pull, branches);
  if (judgedBySpark(owned, true))
    return readiness(owned, {
      headSha: pull.headSha,
      conflict: pull.conflict,
      behind: pull.behind,
      stackedOn: stack,
    });
  const required = goalFor(settings.goals, pull.host + '/' + pull.repo, pull.number)?.score;
  if (!required) return null;
  const score = {
    ...required,
    ...(pull.scoreUnavailable ? { unavailable: true } : {}),
    actual: settings.bots.has(required.bot) ? (pull.scores?.[required.bot] ?? null) : null,
  };
  if (scoreMet(score)) return null;
  const blockers: GithubReadyBlocker[] = ['score'];
  if (pull.draft) blockers.push('draft');
  if (pull.checks !== 'passing') blockers.push('checks');
  if (pull.changesRequested) blockers.push('changes_requested');
  if (pull.openThreads) blockers.push('threads');
  if (pull.conflict) blockers.push('conflict');
  else if (pull.behind) blockers.push('behind');
  if (stack !== null) blockers.push('stacked');
  return {
    state: stateOf(blockers),
    score,
    blockers,
    since: null,
    checkedHeadSha: pull.headSha,
    checkedAt: null,
    chatTitle: null,
    stackedOn: stack,
    followUpItems: 0,
  };
}
