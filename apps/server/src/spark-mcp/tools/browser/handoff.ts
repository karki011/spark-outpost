import {
  SPARK_ACTION_KIND,
  browserOrigin,
  originAndPath,
  providerLabel,
  type BrowserHandoff,
  type BrowserHandoffAction,
} from '@spark-outpost/contracts';
import { BrowserHostError } from '../../../browser/host-client.ts';
import { getApproval } from '../../../persistence/approvals.ts';
import { endSignInWaitIfMessaged, messagesKnownTo } from '../../../persistence/browser-handoffs.ts';
import type { Queryable } from '../../../persistence/db.ts';
import { runEvents } from '../../../workflow/run-events.ts';
import { actionRun, postCard } from '../../actions/confirm.ts';
import { SparkToolError, type SparkToolContext } from '../../tool.ts';
import { asToolError, auditBrowser, browserSession, type BrowserDecision } from './context.ts';
import { cardDecision } from './gate.ts';
import { pageScrub } from './scrub.ts';

const TOOL = 'spark_browser_sign_in';

export const HANDOFF_WAIT_MS = 55 * 60_000;

export const HANDOFF_DONE_NOTE =
  'The user finished in the tab and handed it back. Read the page to check that it is signed in. You never see what they typed; do not ask for it.';
export const HANDOFF_STILL_WAITING =
  'The user has not finished signing in yet, and the tab is still theirs. Call spark_browser_sign_in with handOver true again to keep waiting; Spark sets no limit.';
export const HANDOFF_CANCELLED = 'The user cancelled the sign-in. Do not ask again unless they do.';
export const HANDOFF_TAB_CLOSED =
  'The user closed the tab, so the sign-in was cancelled. Do not ask again unless they do.';
export const HANDOFF_TAB_GONE =
  'The tab you handed over is gone, so nothing was handed back. Open the site again and check whether it is signed in before asking the user again.';
export const HANDOFF_MESSAGED =
  'The user sent you a message instead of finishing the sign-in, so the tab is yours again. Their message reaches you separately: once you have it, do what it says. If you do not have it yet, do not guess it; finish your turn and wait for it. If they want you to sign in, use a saved sign-in from spark_browser_signins; never ask for a password or type one. If they still want to sign in themselves, hand the tab over again.';
export const HANDOFF_MESSAGED_NO_TAB =
  'The user sent you a message instead of finishing the sign-in, and the tab could not be handed back. Their message reaches you separately: once you have it, do what it says. If you do not have it yet, do not guess it; finish your turn and wait for it. Open the site again if you still need it.';
const NOT_A_PAGE = 'Open the sign-in page in your tab first; the tab is not on a web page.';

interface Waiting {
  approvalId: string;
  tabId: string;
  site: string;
  agent: string;
}

const leftWaiting = new Map<string, Waiting & { runId: string }>();
const unreleased = new Map<string, Waiting & { runId: string }>();

function leftBy(runId: string, tab: string | undefined): Waiting | undefined {
  return [...leftWaiting.values()].findLast(
    (left) => left.runId === runId && (tab === undefined || left.tabId === tab),
  );
}

async function agentName(db: Queryable, runId: string): Promise<string> {
  const { rows } = await db.query<{ provider: string | null }>(
    'SELECT provider FROM runs WHERE id = $1',
    [runId],
  );
  const provider = rows[0]?.provider;
  return provider ? providerLabel(provider) : 'The agent';
}

async function waitingHandoff(
  db: Queryable,
  runId: string,
  tab: string | undefined,
): Promise<Waiting | null> {
  const { rows } = await db.query<{ id: string; action: BrowserHandoffAction }>(
    `SELECT id, payload->'sparkAction' AS action FROM approvals
     WHERE run_id = $1 AND kind = $2 AND status = 'pending'
       AND payload->'sparkAction'->>'action' = 'browser_handoff'
       AND ($3::text IS NULL OR payload->'sparkAction'->>'tabId' = $3)
     ORDER BY created_at DESC LIMIT 1`,
    [runId, SPARK_ACTION_KIND, tab ?? null],
  );
  const row = rows[0];
  if (!row) return null;
  return {
    approvalId: row.id,
    tabId: row.action.tabId,
    site: row.action.site,
    agent: row.action.agent,
  };
}

async function startHandoff(context: SparkToolContext, tab: string | undefined): Promise<Waiting> {
  const session = browserSession(context);
  const run = actionRun(context.scope);
  const page = await session.host
    .request(
      { op: 'page', chatId: session.chatId, runId: session.runId, tab, settle: true },
      context.signal,
    )
    .catch((error: unknown) => {
      throw asToolError(error);
    });
  const site = browserOrigin(page.url);
  if (site === null || site === 'file://' || page.url === 'about:blank') {
    throw new SparkToolError(NOT_A_PAGE);
  }
  const action: BrowserHandoffAction = {
    action: 'browser_handoff',
    agent: await agentName(context.deps.db, run.runId),
    site,
    tabId: page.tabId,
  };
  const card = await postCard(context.deps.db, run, action, {
    path: 'confirm',
    requested: false,
    observed: [],
    declineName: 'Cancel',
  });
  return { approvalId: card.id, tabId: page.tabId, site, agent: action.agent };
}

function holdTab(
  context: SparkToolContext,
  tabId: string,
  handoff: BrowserHandoff | null,
  releases?: string,
) {
  const session = browserSession(context);
  return session.host.request({
    op: 'hand_over',
    chatId: session.chatId,
    runId: session.runId,
    tab: tabId,
    handoff,
    ...(releases ? { releases } : {}),
  });
}

async function giveBack(context: SparkToolContext, waiting: Waiting, runId: string) {
  let tabClosed = false;
  const released = await holdTab(context, waiting.tabId, null, waiting.approvalId).catch(
    (error: unknown) => {
      tabClosed = error instanceof BrowserHostError && error.code === 'no_tab';
      return null;
    },
  );
  if (released || tabClosed) unreleased.delete(waiting.approvalId);
  else if (!context.scope.actions?.signal.aborted) {
    unreleased.set(waiting.approvalId, { ...waiting, runId });
    console.warn(`Run ${runId}: tab ${waiting.tabId} could not be given back after a sign-in.`);
  }
  return { released, tabClosed };
}

async function giveBackLeftovers(context: SparkToolContext, runId: string): Promise<void> {
  for (const left of [...unreleased.values()]) {
    if (left.runId === runId) await giveBack(context, left, runId);
  }
}

function forgetLeftover(runId: string, tabId: string): void {
  for (const left of [...unreleased.values()]) {
    if (left.runId === runId && left.tabId === tabId) unreleased.delete(left.approvalId);
  }
}

export function forgetHandoffs(runId: string): void {
  for (const handoffs of [leftWaiting, unreleased]) {
    for (const [approvalId, left] of handoffs) {
      if (left.runId === runId) handoffs.delete(approvalId);
    }
  }
}

function record(
  context: SparkToolContext,
  waiting: Waiting,
  decision: BrowserDecision,
  result: string,
) {
  auditBrowser(context, {
    tool: TOOL,
    action: 'hand_over',
    page: waiting.site,
    place: null,
    decision,
    detail: {
      approvalId: waiting.approvalId,
      by: decision === 'waiting_for_user' ? null : 'user',
      result,
    },
  });
}

async function announceSettled(context: SparkToolContext, approvalId: string) {
  const card = await getApproval(context.deps.db, approvalId);
  if (!card || card.status === 'pending') return null;
  await context.scope.actions?.append(runEvents.approvalDecided(card)).catch(() => undefined);
  return card;
}

function stopped(context: SparkToolContext): boolean {
  return context.signal?.aborted === true || context.scope.actions?.signal.aborted === true;
}

export async function handOver(context: SparkToolContext, tab: string | undefined) {
  const run = actionRun(context.scope);
  const known = await messagesKnownTo(context.deps.db, run.runId);
  await giveBackLeftovers(context, run.runId);
  const resumed = leftBy(run.runId, tab) ?? (await waitingHandoff(context.deps.db, run.runId, tab));
  const waiting = resumed ?? (await startHandoff(context, tab));
  const { approvalId, agent, site, tabId } = waiting;
  const answered =
    resumed !== null && (await getApproval(context.deps.db, approvalId))?.status !== 'pending';
  if (!answered) {
    await holdTab(context, tabId, { agent, site, approvalId }).catch((error: unknown) => {
      throw asToolError(error);
    });
    forgetLeftover(run.runId, tabId);
  }
  if (!resumed) record(context, waiting, 'waiting_for_user', 'waiting');
  await endSignInWaitIfMessaged(context.deps.db, run.runId, known);
  const outcome = await cardDecision(context, approvalId, HANDOFF_WAIT_MS);
  if (outcome === 'pending' && !stopped(context)) {
    leftWaiting.set(approvalId, { ...waiting, runId: run.runId });
    return { outcome: 'waiting_for_user', tab: tabId, site, message: HANDOFF_STILL_WAITING };
  }
  const { released, tabClosed } = await giveBack(context, waiting, run.runId);
  leftWaiting.delete(approvalId);
  const settled = await announceSettled(context, approvalId).catch((error: unknown) => {
    if (outcome === 'allowed' || stopped(context)) return null;
    leftWaiting.set(approvalId, { ...waiting, runId: run.runId });
    throw error;
  });
  if (outcome !== 'allowed' && stopped(context)) {
    record(context, waiting, 'user_declined', 'stopped');
    return { outcome: 'cancelled', tab: tabId, site, message: HANDOFF_CANCELLED };
  }
  if (settled?.status === 'cancelled' && settled.decidedBy === 'user') {
    record(context, waiting, 'user_declined', 'messaged');
    const message = released ? HANDOFF_MESSAGED : HANDOFF_MESSAGED_NO_TAB;
    return { outcome: 'user_sent_message', tab: tabId, site, message };
  }
  if (outcome !== 'allowed' && tabClosed) {
    record(context, waiting, 'user_declined', 'tab_closed');
    return { outcome: 'tab_closed', tab: tabId, site, message: HANDOFF_TAB_CLOSED };
  }
  if (outcome !== 'allowed') {
    record(context, waiting, 'user_declined', 'cancelled');
    return { outcome: 'cancelled', tab: tabId, site, message: HANDOFF_CANCELLED };
  }
  if (!released) {
    record(context, waiting, 'user_allowed', 'tab_gone');
    return { outcome: 'tab_gone', tab: tabId, site, message: HANDOFF_TAB_GONE };
  }
  record(context, waiting, 'user_allowed', 'handed_back');
  const hidden = await pageScrub(context);
  return {
    outcome: 'handed_back',
    tab: tabId,
    page: hidden(originAndPath(released.url)),
    note: HANDOFF_DONE_NOTE,
  };
}
