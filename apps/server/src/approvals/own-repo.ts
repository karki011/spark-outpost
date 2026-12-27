import {
  API_FIELD_FLAGS,
  apiEndpoint,
  apiMethod,
  apiWords,
  flagName,
  flagValues,
  ghPullRead,
} from './gh-reads.ts';
import { gitSubcommand, pushTargetOf } from './git-commands.ts';

export interface OwnRepo {
  host: string;
  slug: string;
  branch: string | null;
  pull: number | null;
  reviewers?: readonly string[];
  replyPulls?: readonly number[];
  byName?: boolean;
  followUp?: 'on' | 'ask' | 'off';
}

export function replyPullsOf(own: OwnRepo): readonly number[] {
  return own.replyPulls ?? (own.pull === null ? [] : [own.pull]);
}

function numbered(pulls: readonly number[]): string {
  return pulls.map((pull) => `#${pull}`).join(', ');
}

export function replyScopeNote(own: OwnRepo): string | null {
  if (own.followUp === undefined) return null;
  if (own.followUp === 'off') {
    return 'Follow up on pull requests is off in Settings → Integrations → GitHub, so the agent does not reply on pull requests.';
  }
  if (own.followUp === 'ask') {
    return 'Follow up on pull requests asks before pushing and replying, so Spark posts the replies after the user confirms them.';
  }
  const pulls = replyPullsOf(own);
  if (pulls.length === 0) {
    return `Follow up on pull requests is already on. Spark found no open pull request in ${own.slug} that it follows up for this chat, so the setting is not what is missing.`;
  }
  return `Follow up on pull requests is already on. This chat's own open pull requests in ${own.slug} are ${numbered(pulls)}; this command names another pull request or does more than reply.`;
}

const URL_WORD = /^[a-z][a-z0-9+.-]*:\/\/|^[\w.+-]+@[\w.-]+:/i;
const REPO_PLACEHOLDER = '{owner}/{repo}';
const GIT_ELSEWHERE = new Set(['-C', '--git-dir', '--work-tree']);
const GIT_FETCHES = new Set(['clone', 'fetch', 'pull', 'ls-remote']);
const GH_ELSEWHERE = /^(?:-R|--repo|--hostname)(?:=|$)/;
const REPLY_MUTATIONS = new Set([
  ...['addPullRequestReviewThreadReply', 'addPullRequestReviewComment', 'addComment'],
  ...['resolveReviewThread', 'unresolveReviewThread'],
]);
const MUTATION_CALL = /\b([A-Za-z_]\w*)\s*\(\s*input\s*:/g;
const DELETES_COMMENT = '--delete-last';
const deletesComment = (token: string) => flagName(token) === DELETES_COMMENT;
const ENV_ELSEWHERE = /\b(?:GH_HOST|GH_REPO|GIT_DIR|GIT_WORK_TREE)=/;

function isUrl(word: string): boolean {
  return URL_WORD.test(word);
}

function ownUrl(word: string, own: OwnRepo): boolean {
  const lowered = word.toLowerCase();
  const hosts = [own.host, `api.${own.host}`, `ssh.${own.host}`];
  const onHost = hosts.some(
    (host) => lowered.includes(`://${host}/`) || lowered.includes(`@${host}:`),
  );
  return onHost && new RegExp(`[/:]${escaped(own.slug)}(?:\\.git)?(?:[/?#]|$)`).test(lowered);
}

function escaped(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function ownGitUse(args: readonly string[], own: OwnRepo): boolean {
  const sub = gitSubcommand(args);
  if (!sub || args.some((token) => GIT_ELSEWHERE.has(flagName(token)))) return false;
  if (GIT_FETCHES.has(sub.name)) {
    const repo = sub.rest.find((token) => !token.startsWith('-'));
    return repo !== undefined && isUrl(repo) && ownUrl(repo, own);
  }
  if (sub.name !== 'push' || !own.branch) return false;
  const target = pushTargetOf(sub.rest);
  if (target.widens || !target.remote) return false;
  if (isUrl(target.remote) && !ownUrl(target.remote, own)) return false;
  return target.branches.length > 0 && target.branches.every((name) => name === own.branch);
}

function ownSelector(word: string, own: OwnRepo): boolean {
  if (isUrl(word)) return ownUrl(word, own);
  if (word === own.branch) return true;
  return own.pull !== null && word.replace(/^#/, '') === String(own.pull);
}

function selectors(args: readonly string[]): string[] {
  return args.filter((token, index) => {
    if (token.startsWith('-')) return false;
    const previous = args[index - 1];
    return !previous || !previous.startsWith('-') || previous.includes('=');
  });
}

function namesOwnPull(args: readonly string[], own: OwnRepo): boolean {
  return selectors(args).every((word) => ownSelector(word, own));
}

function opensOwnPull(args: readonly string[], own: OwnRepo): boolean {
  if (!own.branch) return false;
  const heads = flagValues(args, new Set(['-H', '--head']));
  return heads.every((head) => head === own.branch) && namesOwnPull(args, own);
}

function onlyReplyMutations(args: readonly string[], own: OwnRepo): boolean {
  if (args.some((token) => flagName(token) === '--input')) return false;
  const text = flagValues(args, API_FIELD_FLAGS).join('\n');
  if (!/\bmutation\b/.test(text)) return false;
  const calls = [...text.matchAll(MUTATION_CALL)].map((match) => match[1]!);
  const replies = replyPullsOf(own).length > 0;
  return replies && calls.length > 0 && calls.every((name) => REPLY_MUTATIONS.has(name));
}

function ownGraphql(args: readonly string[], own: OwnRepo): boolean {
  if (args.some((token) => flagName(token) === '--input')) return false;
  const text = flagValues(args, API_FIELD_FLAGS).join('\n');
  return !/\bmutation\b/.test(text) || onlyReplyMutations(args, own);
}

function replyEndpoint(endpoint: string, own: OwnRepo): boolean {
  const pulls = replyPullsOf(own);
  if (pulls.length === 0) return false;
  const repo = `(?:${escaped(REPO_PLACEHOLDER)}|${escaped(own.slug)})`;
  const pull = `(?:${pulls.join('|')})`;
  const routes = [
    `pulls/${pull}/comments(?:/\\d+/replies)?`,
    `issues/${pull}/comments`,
    'pulls/comments/\\d+/replies',
  ];
  return new RegExp(`^/?repos/${repo}/(?:${routes.join('|')})/?$`, 'i').test(endpoint);
}

function repliesThroughApi(args: readonly string[], own: OwnRepo): boolean {
  const endpoint = apiEndpoint(args);
  if (!endpoint || isUrl(endpoint)) return false;
  if (endpoint === 'graphql') return onlyReplyMutations(args, own);
  return apiMethod(args) === 'POST' && replyEndpoint(endpoint, own);
}

function ownApi(given: readonly string[], own: OwnRepo): boolean {
  const args = apiWords(given);
  const endpoint = apiEndpoint(args);
  if (!endpoint) return false;
  if (isUrl(endpoint)) return apiMethod(args) === 'GET' && ownUrl(endpoint, own);
  if (endpoint === 'graphql') return ownGraphql(args, own);
  if (reviewRequestOf(['api', ...given], own)?.kind === 'allowed') return true;
  return apiMethod(args) === 'GET' || repliesThroughApi(args, own);
}

const PULL_IN_URL = /\/pull\/(\d+)(?:[/?#]|$)/;

const REPO_FLAGS = new Set(['-R', '--repo']);

function namesOwnRepo(value: string, own: OwnRepo): boolean {
  const named = value.toLowerCase();
  return named === own.slug || named === `${own.host}/${own.slug}`;
}

function repliesElsewhere(args: readonly string[], own: OwnRepo | null): boolean {
  return args.some((token, index) => {
    if (/^-R[^=]/.test(token)) return !(own && namesOwnRepo(token.slice(2), own));
    if (!GH_ELSEWHERE.test(token)) return false;
    if (!own || !REPO_FLAGS.has(flagName(token))) return true;
    const inline = token.indexOf('=');
    const value = inline === -1 ? (args[index + 1] ?? '') : token.slice(inline + 1);
    return !namesOwnRepo(value, own);
  });
}

const TEXT_FLAGS = new Set(['-b', '--body', '-F', '--body-file', '-t', '--title']);

function repoFlagValues(args: readonly string[]): string[] {
  return args.flatMap((token, index) => {
    if (TEXT_FLAGS.has(args[index - 1] ?? '')) return [];
    if (/^-R[^=]/.test(token)) return [token.slice(2)];
    if (!REPO_FLAGS.has(flagName(token))) return [];
    const inline = token.indexOf('=');
    return [inline === -1 ? (args[index + 1] ?? '') : token.slice(inline + 1)];
  });
}

function namesOwnRepoItself(args: readonly string[], own: OwnRepo): boolean {
  if (repoFlagValues(args).some((value) => namesOwnRepo(value, own))) return true;
  if (args[0] !== 'api') return selectors(args.slice(2)).some((word) => isUrl(word));
  const endpoint = apiEndpoint(apiWords(args.slice(1))) ?? '';
  return new RegExp(`^/?repos/${escaped(own.slug)}/`, 'i').test(endpoint);
}

function replySelector(word: string, own: OwnRepo): boolean {
  const pulls = replyPullsOf(own);
  if (isUrl(word)) {
    const named = PULL_IN_URL.exec(word)?.[1];
    return ownUrl(word, own) && named !== undefined && pulls.includes(Number(named));
  }
  if (word === own.branch) return own.pull !== null;
  return /^#?\d+$/.test(word) && pulls.includes(Number(word.replace(/^#/, '')));
}

function commentsOnOwnPull(rest: readonly string[], own: OwnRepo): boolean {
  if (rest.some((word) => isUrl(word) && !ownUrl(word, own))) return false;
  const named = selectors(rest);
  if (named.length === 0) return own.pull !== null;
  return replyPullsOf(own).length > 0 && named.every((word) => replySelector(word, own));
}

export function ownPullReply(args: readonly string[], own: OwnRepo): boolean {
  if (repliesElsewhere(args, own)) return false;
  if (own.byName && !namesOwnRepoItself(args, own)) return false;
  const [group, verb, ...rest] = args;
  if (group === 'api') return repliesThroughApi(apiWords(args.slice(1)), own);
  if (group !== 'pr' || verb !== 'comment' || rest.some(deletesComment)) return false;
  return commentsOnOwnPull(rest, own);
}

export function commentsOnAnotherPull(args: readonly string[], own: OwnRepo | null): boolean {
  if (repliesElsewhere(args, own)) return false;
  const [group, verb, ...rest] = args;
  if (group !== 'pr' || verb !== 'comment' || rest.some(deletesComment)) return false;
  if (rest.some((word) => isUrl(word) && !(own && ownUrl(word, own)))) return false;
  return !(own && ownPullReply(args, own));
}

const HOST_FLAG = /^--hostname(?:=|$)/;

const DEFAULT_HOST = 'github.com';

function hostOfUrl(word: string): string | null {
  return URL.canParse(word) ? new URL(word).host.toLowerCase() : null;
}

function hostOfRepo(value: string): string | null {
  const parts = value.split('/');
  return parts.length === 3 ? parts[0]!.toLowerCase() : null;
}

function besideText(rest: readonly string[]): string[] {
  const kept: string[] = [];
  for (let index = 0; index < rest.length; index += 1) {
    if (TEXT_FLAGS.has(rest[index]!)) index += 1;
    else kept.push(rest[index]!);
  }
  return kept;
}

export function commentsInAnotherRepo(args: readonly string[], own: OwnRepo | null): boolean {
  const [group, verb, ...rest] = args;
  if (group !== 'pr' || verb !== 'comment' || rest.some(deletesComment)) return false;
  if (args.some((token) => HOST_FLAG.test(token))) return false;
  const host = own?.host ?? DEFAULT_HOST;
  const urls = besideText(rest).filter((word) => isUrl(word) && !(own && ownUrl(word, own)));
  if (urls.some((word) => hostOfUrl(word) !== host)) return false;
  const named = repoFlagValues(args).map(hostOfRepo);
  if (named.some((found) => found !== null && found !== host)) return false;
  return urls.length > 0 || repliesElsewhere(args, own);
}

export function ownGhUse(args: readonly string[], own: OwnRepo): boolean {
  if (args.some((token) => GH_ELSEWHERE.test(token))) return false;
  const [group, verb, ...rest] = args;
  if (!group) return false;
  if (group === 'api') return ownApi(args.slice(1), own);
  if (!verb || rest.some((word) => isUrl(word) && !ownUrl(word, own))) return false;
  if (ghPullRead(group, verb)) return true;
  if (group !== 'pr') return false;
  if (verb === 'comment') return commentsOnOwnPull(rest, own);
  return (verb === 'create' || verb === 'edit') && opensOwnPull(rest, own);
}

export function namesAnotherRepo(command: string): boolean {
  return ENV_ELSEWHERE.test(command);
}

export type ReviewRequest = { kind: 'allowed' } | { kind: 'refused'; reason: string };

const ADD_REVIEWER = new Set(['--add-reviewer']);
const REVIEWER_FIELD = /^(reviewers|team_reviewers)\[\]=(.+)$/;
const REVIEW_ROUTE = /^\/?repos\/([^/]+\/[^/]+)\/pulls\/(\d+)\/requested_reviewers\/?$/i;
const REVIEWER_ALIASES: Readonly<Record<string, string>> = {
  copilot: 'copilot-pull-request-reviewer[bot]',
};
const NOT_OWN_PULL_REASON =
  "Review can be re-requested only on this chat's own open pull request while Follow up on pull requests is on";

interface Requested {
  ownPull: boolean;
  names: string[];
  plain: boolean;
}

function reviewerName(word: string): string {
  return word.trim().replace(/^@/, '').toLowerCase();
}

function editRequest(rest: readonly string[], own: OwnRepo): Requested | null {
  const names = flagValues(rest, ADD_REVIEWER).flatMap((value) => value.split(','));
  if (names.length === 0) return null;
  const elsewhere = rest.some((word) => isUrl(word) && !ownUrl(word, own));
  return {
    ownPull: own.pull !== null && !elsewhere && namesOwnPull(rest, own),
    names: names.map(reviewerName).filter(Boolean),
    plain: true,
  };
}

function apiRequest(given: readonly string[], own: OwnRepo): Requested | null {
  const args = apiWords(given);
  const route = REVIEW_ROUTE.exec(apiEndpoint(args) ?? '');
  if (!route || apiMethod(args) !== 'POST') return null;
  const repo = route[1]!.toLowerCase();
  const org = own.slug.split('/')[0]!;
  const fields = flagValues(args, API_FIELD_FLAGS).map((field) => REVIEWER_FIELD.exec(field));
  const names = fields.flatMap((field) => {
    if (!field) return [];
    const name = reviewerName(field[2]!);
    return [field[1] === 'team_reviewers' ? `${org}/${name}` : name];
  });
  const ownRepo = repo === REPO_PLACEHOLDER || repo === own.slug;
  return {
    ownPull: ownRepo && own.pull !== null && route[2] === String(own.pull),
    names,
    plain: fields.every(Boolean) && !args.some((token) => flagName(token) === '--input'),
  };
}

function knownReviewer(name: string, known: ReadonlySet<string>): boolean {
  return known.has(name) || known.has(REVIEWER_ALIASES[name] ?? '');
}

function judgedRequest(found: Requested, own: OwnRepo): ReviewRequest {
  if (!found.ownPull) return { kind: 'refused', reason: NOT_OWN_PULL_REASON };
  if (!found.plain || found.names.length === 0) {
    return {
      kind: 'refused',
      reason: `Re-request review with gh pr edit ${own.pull} --add-reviewer <login>, or POST only reviewers[] and team_reviewers[] fields to this pull request's requested_reviewers`,
    };
  }
  const known = new Set(own.reviewers ?? []);
  const added = found.names.filter((name) => !knownReviewer(name, known));
  if (added.length === 0) return { kind: 'allowed' };
  const already = known.size > 0 ? [...known].join(', ') : 'nobody yet';
  return {
    kind: 'refused',
    reason: `A follow-up re-requests review only from reviewers already on pull request #${own.pull} (${already}); ${added.join(', ')} would be new, and adding reviewers is the user's call`,
  };
}

export function reviewRequestOf(args: readonly string[], own: OwnRepo): ReviewRequest | null {
  if (args.some((token) => GH_ELSEWHERE.test(token))) return null;
  const [group, verb, ...rest] = args;
  let found: Requested | null = null;
  if (group === 'api') found = apiRequest(args.slice(1), own);
  else if (group === 'pr' && verb === 'edit') found = editRequest(rest, own);
  return found ? judgedRequest(found, own) : null;
}
