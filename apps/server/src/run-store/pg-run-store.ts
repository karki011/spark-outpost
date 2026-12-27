import { bookmark, prepareBookmark } from '../usage/checkpoint.ts';
import { handoff } from '../usage/handoff.ts';
import type { Approval } from '@spark-outpost/contracts';
import {
  approvalAnswerContent,
  getApproval,
  insertApproval,
  settleIfDue,
  settlePending,
  type NewApproval,
  type Settlement,
} from '../persistence/approvals.ts';
import {
  clearTaskStop,
  keepTaskOutputFile,
  requestedTaskActions,
} from '../persistence/background-tasks.ts';
import type { Db, Queryable } from '../persistence/db.ts';
import { claimNextJob, renewLease } from '../persistence/jobs.ts';
import { requestedMode } from '../persistence/requested-modes.ts';
import {
  describeCommand,
  finishCommand,
  insertCommand,
  saveCommandOutput,
} from '../persistence/run-commands.ts';
import { appendRunEvents, isCancelRequested } from '../persistence/run-events.ts';
import { claimWorkerMessage, finishWorkerMessage } from '../persistence/worker-messages.ts';
import { onRunSignal } from '../persistence/run-signals.ts';
import { chatTarget, type ResolveTarget } from '../workflow/queue-drain.ts';
import { withRunUsage } from '../workflow/run-usage.ts';
import { answerPlanFromQueue } from '../plans/plan-queue-answer.ts';
import { pgRunDispatch } from './pg-run-dispatch.ts';
import { pgRunGateFacts } from './pg-run-gate-facts.ts';
import { pgRunInbox } from './pg-run-inbox.ts';
import { pgRunSessions } from './pg-run-sessions.ts';
import { pgRunTurnRecords } from './pg-run-turn-records.ts';
import { pgRunReports } from './pg-run-reports.ts';
import type { RunRequests } from './run-requests.ts';
import type { CommandSteps, RunStore } from './run-store.ts';

export function pgCommandSteps(db: Queryable): CommandSteps {
  return {
    startCommand: (runId, command, folder, subagent) =>
      insertCommand(db, runId, command, folder, subagent),
    describeCommand: (described) => describeCommand(db, described),
    saveCommandOutput: (id, output, outputChars) => saveCommandOutput(db, id, output, outputChars),
    finishCommand: (finished, output) => finishCommand(db, finished, output),
  };
}

function pgRunRequests(db: Db): RunRequests {
  return {
    isCancelRequested: (runId) => isCancelRequested(db, runId),
    onSignal: onRunSignal,
    requestedMode: (runId) => requestedMode(db, runId),
    claimWorkerMessage: (runId, id) => claimWorkerMessage(db, runId, id),
    finishWorkerMessage: (id, accepted) => finishWorkerMessage(db, id, accepted),
    requestedTaskActions: (runId) => requestedTaskActions(db, runId),
    clearTaskStop: (runId, taskId) => clearTaskStop(db, runId, taskId),
    keepTaskOutputFile: (runId, taskId, path) => keepTaskOutputFile(db, runId, taskId, path),
  };
}

async function insertCard(db: Db, card: NewApproval, settled?: Settlement): Promise<Approval> {
  const inserted = await insertApproval(db, card, settled);
  if (settled || !card.payload.plan) return inserted;
  await answerPlanFromQueue(db, inserted.id).catch((error: unknown) => {
    console.error(`Could not answer plan ${inserted.id} from the queue`, error);
  });
  return inserted;
}

export function pgRunStore(db: Db, queueTarget: ResolveTarget = chatTarget(db)): RunStore {
  return {
    prepareBookmark: (lease, workspaceId, provider) =>
      prepareBookmark(db, lease, workspaceId, provider),
    markExhausted: (lease) => bookmark(db, lease, 'exhausted'),
    autoHandoff: async (workspaceId, runId) => {
      await handoff(db, workspaceId, runId, 'auto');
    },
    claimNext: (leaseSeconds) => claimNextJob(db, leaseSeconds),
    renewLease: (lease, leaseSeconds) => renewLease(db, lease, leaseSeconds),
    appendEvents: async (lease, events, options) =>
      appendRunEvents(db, lease, await withRunUsage(db, lease.runId, events), options),
    insertCard: (card, settled) => insertCard(db, card, settled),
    getCard: (id) => getApproval(db, id),
    cardAnswer: (id) => approvalAnswerContent(db, id),
    settleCard: (id, settlement) => settlePending(db, id, settlement),
    settleCardIfDue: (id, optionId) => settleIfDue(db, id, optionId),
    ...pgCommandSteps(db),
    ...pgRunRequests(db),
    ...pgRunReports(db),
    ...pgRunDispatch(db, queueTarget),
    ...pgRunGateFacts(db),
    ...pgRunSessions(db),
    ...pgRunInbox(db),
    ...pgRunTurnRecords(db),
  };
}
