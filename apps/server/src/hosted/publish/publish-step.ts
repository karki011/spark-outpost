import { runChanges } from '../../projects/run-changes.ts';
import type { TurnResult } from '../../workflow/agent-turn.ts';
import type { ChatTurnContext } from '../../workflow/chat-turn-hooks.ts';
import { DEFAULT_BRANCH_PREFIX } from '../../projects/worktrees.ts';
import { HOSTED_GIT_SECRET } from '../claude-account.ts';
import { emptyTree } from '../checkout/hosted-git.ts';
import { hostedCheckoutAt, type HostedCheckout } from '../checkout/layout.ts';
import { trustedGit } from '../checkout/trusted-git.ts';
import { auditHosted } from '../run-audit.ts';
import { buildCommit, PublishRefusedError } from './commit.ts';
import {
  claimPublish,
  publishOutstanding,
  finishPublish,
  publishTargetOf,
  type PublishOutcome,
  type PublishTarget,
} from './publish-record.ts';
import { publishWork, type PublishWork } from './publish-work.ts';
import { openOrFindPull, remoteOf, speaksGitHub } from './pull-request.ts';
import { PushRefusedError, pushBranch } from './push.ts';

export const NO_CHANGES_LINE = 'Nothing to publish: this turn changed no files.';
export const NO_TOKEN_LINE =
  'Not published: this Spark has no git token. Ask the person who runs it to add one.';
export const STOPPED_LINE = 'Not published: the run was stopped while publishing.';
const FAILED_LINE = 'Not published: something went wrong while publishing.';
const TITLE_MAX = 72;

class StoppedError extends Error {}

export interface PublishSeams {
  push: typeof pushBranch;
}

const REAL: PublishSeams = { push: pushBranch };

function shortOf(commit: string): string {
  return commit.slice(0, 8);
}

function titleOf(text: string): string {
  const line = text.trim().split('\n')[0]?.trim() ?? '';
  return (line || 'Changes from a hosted run').slice(0, TITLE_MAX);
}

function messageOf(title: string, target: PublishTarget): string {
  const by = target.starter.name ?? target.starter.email ?? 'someone';
  return `${title}\n\nMade in a hosted Spark run started by ${by}.\n`;
}

async function conversationTitle(turn: ChatTurnContext): Promise<string> {
  const { rows } = await turn.deps.db.query<{ title: string }>(
    'SELECT title FROM conversations WHERE id = $1',
    [turn.input.identity.threadId],
  );
  return titleOf(rows[0]?.title ?? turn.input.userRequest);
}

function stopIfAsked(signal: AbortSignal): void {
  if (signal.aborted) throw new StoppedError(STOPPED_LINE);
}

async function moveBranch(
  checkout: HostedCheckout,
  work: PublishWork,
  commit: string,
  head: string | null,
) {
  const place = { gitDir: checkout.gitDir, workTree: emptyTree() };
  const ref = `refs/heads/${work.record.branch}`;
  await trustedGit(place, ['update-ref', ref, commit, head ?? '0'.repeat(commit.length)]);
}

async function headCommit(checkout: HostedCheckout): Promise<string | null> {
  const place = { gitDir: checkout.gitDir, workTree: emptyTree() };
  const head = await trustedGit(place, ['rev-parse', '--verify', '-q', 'HEAD^{commit}']).catch(
    () => '',
  );
  return head.trim() || null;
}

async function publishNow(
  turn: ChatTurnContext,
  checkout: HostedCheckout,
  target: PublishTarget,
  seams: PublishSeams,
): Promise<PublishOutcome> {
  const { deps, control } = turn;
  const work = await publishWork(
    deps.db,
    checkout,
    target,
    deps.branchPrefix ?? DEFAULT_BRANCH_PREFIX,
  );
  const secrets = deps.shipAccess?.secrets;
  const token = await secrets?.get(HOSTED_GIT_SECRET).catch(() => null);
  if (!token) return { status: 'not_published', line: NO_TOKEN_LINE, outstanding: true };
  stopIfAsked(control.signal);
  const title = await conversationTitle(turn);
  const built = await buildCommit(checkout, work.author, messageOf(title, target));
  const branch = work.record.branch;
  let commit: string;
  if (built.kind === 'commit') {
    await moveBranch(checkout, work, built.commit, built.head);
    commit = built.commit;
  } else {
    const head = await headCommit(checkout);
    if (!head || head === work.record.baseCommit)
      return { status: 'not_published', line: NO_CHANGES_LINE };
    commit = head;
  }
  stopIfAsked(control.signal);
  const place = { gitDir: checkout.gitDir, workTree: emptyTree() };
  await seams.push(place, work.repository, token, commit, branch, control.signal);
  const pushed = { branch, commit };
  const host = new URL(work.repository.url).host;
  const repo = remoteOf(work.repository);
  const fetchFn = deps.shipAccess?.fetch ?? fetch;
  if (!repo || !(await speaksGitHub(fetchFn, repo, token, control.signal))) {
    const line = `Pushed ${branch} (${shortOf(commit)}). No pull request: ${host} is not GitHub.`;
    return { status: 'pushed', line, ...pushed };
  }
  try {
    const pull = await openOrFindPull(
      fetchFn,
      repo,
      token,
      { branch, base: work.base, title, body: messageOf(title, target).split('\n\n')[1] ?? '' },
      control.signal,
    );
    const verb = pull.created ? 'opened' : 'updated';
    const line = `Pushed ${branch} (${shortOf(commit)}) and ${verb} pull request #${pull.number}.`;
    return { status: 'published', line, ...pushed, pull };
  } catch (error) {
    const why =
      error instanceof Error && !control.signal.aborted ? error.message : 'it was stopped';
    const line = `Pushed ${branch} (${shortOf(commit)}), but the pull request was not opened: ${why}.`;
    return { status: 'pushed', line, ...pushed, outstanding: true };
  }
}

function failureOf(error: unknown, signal: AbortSignal): PublishOutcome {
  if (signal.aborted || error instanceof StoppedError)
    return { status: 'not_published', line: STOPPED_LINE, outstanding: true };
  if (error instanceof PublishRefusedError || error instanceof PushRefusedError) {
    return { status: 'not_published', line: error.message, outstanding: true };
  }
  console.error('Hosted publishing failed', error instanceof Error ? error.name : 'unknown');
  return { status: 'not_published', line: FAILED_LINE, outstanding: true };
}

async function changedThisTurn(turn: ChatTurnContext): Promise<boolean> {
  const changes = await runChanges(turn.deps.db, turn.input.workspaceId, turn.lease.runId, true);
  return changes.files.length > 0;
}

export async function hostedPublishStep(
  turn: ChatTurnContext,
  reply: TurnResult,
  seams: PublishSeams = REAL,
): Promise<TurnResult> {
  if (reply.outcome !== 'succeeded' || turn.control.signal.aborted) return reply;
  const root = turn.input.projectRoots[0];
  const checkout = root ? hostedCheckoutAt(root) : null;
  if (!checkout) return reply;
  const conversationId = turn.input.identity.threadId;
  const target = await publishTargetOf(turn.deps.db, conversationId);
  if (!target || target.choice !== 'pull_request') return reply;
  const runId = turn.lease.runId;
  if (!(await claimPublish(turn.deps.db, runId, conversationId))) return reply;
  const due =
    (await changedThisTurn(turn).catch(() => true)) ||
    (await publishOutstanding(turn.deps.db, conversationId, runId));
  const outcome = due
    ? await publishNow(turn, checkout, target, seams).catch((error: unknown) =>
        failureOf(error, turn.control.signal),
      )
    : { status: 'not_published' as const, line: NO_CHANGES_LINE };
  await finishPublish(turn.deps.db, runId, outcome);
  await auditHosted(
    turn.deps.db,
    runId,
    { kind: 'hosted', user: target.starter },
    {
      action: 'hosted_publish',
      outcome: outcome.status,
      branch: outcome.branch ?? null,
      commit: outcome.commit ?? null,
      pullRequest: outcome.pull?.number ?? null,
    },
  );
  return reply;
}
