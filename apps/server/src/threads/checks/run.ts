import { reportBlocked, type ReportCheck, type ThreadReport } from '@spark-outpost/contracts';
import type { EndedAsk } from '../../persistence/chat-asks.ts';
import { sendInTransaction } from '../../persistence/conversations.ts';
import { withTransaction, type Db } from '../../persistence/db.ts';
import { newId } from '../../persistence/ids.ts';
import { chatSparkPaused } from '../../persistence/spark-pause.ts';
import {
  clearStatedResult,
  lockChat,
  markSparkNote,
  moveTaskToTurn,
  taskAskProgress,
  taskAskUnchanged,
} from '../../persistence/task-asks.ts';
import {
  fixBlocker,
  markFixSent,
  roundsOf,
  type StoredRound,
} from '../../persistence/thread-checks.ts';
import type { ResolveTarget } from '../../workflow/queue-drain.ts';
import { connectedAgents } from '../plan-facts.ts';
import type { ReadBranchWork } from '../report-facts.ts';
import { taskReport } from '../reports.ts';
import { freeForNudge } from '../result-nudge.ts';
import { checkContext, type CheckContext } from './context.ts';
import { checkPlanFor, reviewerFor, reviewerOptions } from './decide.ts';
import { checkPrompt, confirmPrompt, fixPrompt } from './prompt.ts';
import { skipRound, startRound } from './start.ts';
import {
  blocking,
  checkStep,
  FIX_NOT_SENT,
  THREAD_ARCHIVED,
  type CheckStep,
  type StepFacts,
} from './step.ts';

export const NO_SNAPSHOT = "Spark has no snapshot of the thread's work";

export type CheckGate = { wait: true } | { wait: false; check?: ReportCheck };

const WAIT: CheckGate = { wait: true };

interface Checking {
  db: Db;
  ended: EndedAsk;
  context: CheckContext;
  read: ReadBranchWork | undefined;
}

function material(context: CheckContext, report: ThreadReport, base: string) {
  return { task: context.task, report, base };
}

function notChecked(reason: string): CheckGate {
  return {
    wait: false,
    check: { verdict: 'not_checked', reviewer: null, found: 0, open: [], others: [], reason },
  };
}

function roundBasics(checking: Checking) {
  const { ask } = checking.ended;
  return {
    workspaceId: checking.context.workspaceId,
    threadId: ask.to.id,
    threadTitle: checking.context.title,
    taskAskId: ask.id,
  };
}

async function plan(checking: Checking): Promise<CheckGate> {
  const { db, ended, context } = checking;
  if (!context.enabled || ended.runStatus !== 'succeeded' || !context.changedCode) {
    return { wait: false };
  }
  const report = await taskReport(db, ended, checking.read);
  if (!report) return { wait: false };
  const agents = await connectedAgents(db, context.workspaceId);
  const reviewer = reviewerFor(
    { provider: context.provider, model: context.model },
    reviewerOptions(agents),
    context.chosen,
  );
  const decided = checkPlanFor({
    enabled: true,
    turnSucceeded: true,
    changedCode: true,
    blocked: reportBlocked(report),
    reviewer,
  });
  const basics = { ...roundBasics(checking), round: 'check' as const };
  const { snapshot, base, projectId, root } = context;
  if (decided.action === 'skip') {
    if (decided.reason === null) return { wait: false };
    await skipRound(db, { ...basics, reviewer }, decided.reason);
    return WAIT;
  }
  if (!snapshot || !base || !projectId || !root) {
    await skipRound(db, { ...basics, reviewer: decided.reviewer }, NO_SNAPSHOT);
    return WAIT;
  }
  if (await chatSparkPaused(db, ended.ask.to.id)) return WAIT;
  await startRound(db, {
    ...basics,
    reviewer: decided.reviewer,
    projectId,
    root,
    snapshot,
    base,
    prompt: checkPrompt(material(context, report, base)),
  });
  return WAIT;
}

async function confirm(checking: Checking, check: StoredRound): Promise<CheckGate> {
  const { db, ended, context } = checking;
  const { snapshot, base, projectId, root } = context;
  const basics = { ...roundBasics(checking), round: 'confirm' as const };
  if (!check.reviewer || !snapshot || !base || !projectId || !root) {
    await skipRound(db, { ...basics, reviewer: check.reviewer }, NO_SNAPSHOT);
    return WAIT;
  }
  const report = await taskReport(db, ended, checking.read, true);
  if (!report) return { wait: false };
  if (await chatSparkPaused(db, ended.ask.to.id)) return WAIT;
  await startRound(db, {
    ...basics,
    reviewer: check.reviewer,
    projectId,
    root,
    snapshot,
    base,
    prompt: confirmPrompt(material(context, report, base), blocking(check.findings)),
  });
  return WAIT;
}

class FixHeld extends Error {
  constructor() {
    super('The fix round was sent or held before this pass could send it.');
  }
}

async function fix(
  checking: Checking,
  check: StoredRound,
  resolveTarget: ResolveTarget,
): Promise<CheckGate> {
  const { db, ended } = checking;
  const { ask } = ended;
  if (ask.runId === null) return { wait: false };
  const progress = await taskAskProgress(db, ask.id);
  const target = await resolveTarget(ask.to.id);
  const read = { runId: ask.runId, nudges: progress.nudges };
  await withTransaction(db, async (client) => {
    await lockChat(client, ask.to.id);
    if (!(await taskAskUnchanged(client, ask.id, read))) return;
    if (!(await freeForNudge(client, ask.to.id))) return;
    const sent = await sendInTransaction(
      client,
      ask.to.id,
      {
        id: newId(),
        content: fixPrompt(blocking(check.findings)),
        source: 'chat',
        attachmentIds: [],
        annotations: [],
      },
      target,
    );
    if (!(await markFixSent(client, check.id, sent.run.id))) throw new FixHeld();
    await markSparkNote(client, sent.run.id);
    await moveTaskToTurn(client, ask.id, sent.run.id);
    await clearStatedResult(client, ask.id);
  }).catch((error: unknown) => {
    if (!(error instanceof FixHeld)) throw error;
  });
  return WAIT;
}

async function act(
  checking: Checking,
  step: Exclude<CheckStep, { action: 'wait' | 'report' }>,
  check: StoredRound | null,
  resolveTarget: ResolveTarget,
): Promise<CheckGate> {
  if (step.action === 'plan') return plan(checking);
  if (!check) return WAIT;
  if (step.action === 'fix') return fix(checking, check, resolveTarget);
  return confirm(checking, check);
}

const BLOCKER_REASONS = { archived: THREAD_ARCHIVED, stale: FIX_NOT_SENT } as const;

async function withFixBlocker(
  db: Db,
  facts: StepFacts & { check: StoredRound | null },
  step: CheckStep,
): Promise<CheckStep> {
  if (step.action !== 'fix' || !facts.check) return step;
  const blocker = await fixBlocker(db, facts.check.id);
  return blocker ? checkStep({ ...facts, fixBlocked: BLOCKER_REASONS[blocker] }) : step;
}

export async function checkBeforeReport(
  db: Db,
  ended: EndedAsk,
  resolveTarget: ResolveTarget,
  read?: ReadBranchWork,
): Promise<CheckGate> {
  if (ended.ask.kind !== 'task') return { wait: false };
  const rounds = await roundsOf(db, ended.ask.id);
  const facts = {
    turnSucceeded: ended.runStatus === 'succeeded',
    check: rounds.check,
    confirm: rounds.confirm,
  };
  const step = await withFixBlocker(db, facts, checkStep(facts));
  if (step.action === 'wait') return WAIT;
  if (step.action === 'report') return { wait: false, check: step.check };
  const context = await checkContext(db, ended.ask.to.id, ended.ask.runId);
  if (!context) return notChecked(NO_SNAPSHOT);
  return act({ db, ended, context, read }, step, rounds.check, resolveTarget);
}
