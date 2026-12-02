import {
  approvalAnswerContent,
  getApproval,
  insertApproval,
  settleIfDue,
  settlePending,
} from '../persistence/approvals.ts';
import type { Db, Queryable } from '../persistence/db.ts';
import { claimNextJob, renewLease } from '../persistence/jobs.ts';
import {
  describeCommand,
  finishCommand,
  insertCommand,
  saveCommandOutput,
} from '../persistence/run-commands.ts';
import { appendRunEvents, isCancelRequested } from '../persistence/run-events.ts';
import { onRunSignal } from '../persistence/run-signals.ts';
import { withRunUsage } from '../workflow/run-usage.ts';
import type { CommandSteps, RunStore } from './run-store.ts';

export function pgCommandSteps(db: Queryable): CommandSteps {
  return {
    startCommand: (runId, command) => insertCommand(db, runId, command),
    describeCommand: (described) => describeCommand(db, described),
    saveCommandOutput: (id, output, outputChars) => saveCommandOutput(db, id, output, outputChars),
    finishCommand: (finished, output) => finishCommand(db, finished, output),
  };
}

export function pgRunStore(db: Db): RunStore {
  return {
    claimNext: (leaseSeconds) => claimNextJob(db, leaseSeconds),
    renewLease: (lease, leaseSeconds) => renewLease(db, lease, leaseSeconds),
    isCancelRequested: (runId) => isCancelRequested(db, runId),
    onSignal: onRunSignal,
    appendEvents: async (lease, events, options) =>
      appendRunEvents(db, lease, await withRunUsage(db, lease.runId, events), options),
    insertCard: (card, settled) => insertApproval(db, card, settled),
    getCard: (id) => getApproval(db, id),
    cardAnswer: (id) => approvalAnswerContent(db, id),
    settleCard: (id, settlement) => settlePending(db, id, settlement),
    settleCardIfDue: (id, optionId) => settleIfDue(db, id, optionId),
    ...pgCommandSteps(db),
  };
}

interface RunStoreSource {
  db: Db;
  runStore?: RunStore | undefined;
}

export function runStoreOf(source: RunStoreSource): RunStore {
  return source.runStore ?? pgRunStore(source.db);
}
