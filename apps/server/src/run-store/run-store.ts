import type {
  AgentContent,
  Approval,
  CommandDescribed,
  CommandFinished,
  CommandStarted,
  RunEvent,
} from '@spark-outpost/contracts';
import type { NewApproval, Settlement } from '../persistence/approvals.ts';
import type { Lease } from '../persistence/jobs.ts';
import type { AppendOptions } from '../persistence/run-events.ts';
import type { RunChildren } from './run-children.ts';
import type { RunDispatch } from './run-dispatch.ts';
import type { RunGateFacts } from './run-gate-facts.ts';
import type { RunReports, RunAudit } from './run-reports.ts';
import type { RunInbox } from './run-inbox.ts';
import type { RunRequests } from './run-requests.ts';
import type { RunSessions } from './run-sessions.ts';
import type { RunTurnRecords } from './run-turn-records.ts';

export const RUN_SIGNAL_FALLBACK_MS = 2_000;

export class LeaseLostError extends Error {
  constructor(lease: Lease) {
    super(`Lease for job ${lease.jobId} is no longer held by this worker.`);
  }
}

export interface CommandSteps {
  startCommand(
    runId: string,
    command: CommandStarted,
    folder?: string | null,
    subagent?: string | null,
  ): Promise<void>;
  describeCommand(described: CommandDescribed): Promise<void>;
  saveCommandOutput(id: string, output: string, outputChars: number): Promise<void>;
  finishCommand(finished: CommandFinished, output: string): Promise<void>;
}

export interface RunCards {
  insertCard(card: NewApproval, settled?: Settlement): Promise<Approval>;
  getCard(id: string): Promise<Approval | null>;
  cardAnswer(id: string): Promise<AgentContent | null>;
  settleCard(id: string, settlement: Settlement): Promise<Approval | null>;
  settleCardIfDue(id: string, optionId: string): Promise<Approval | null>;
}

export interface RunStore
  extends
    RunCards,
    CommandSteps,
    RunRequests,
    RunReports,
    RunAudit,
    RunDispatch,
    RunChildren,
    RunGateFacts,
    RunSessions,
    RunInbox,
    RunTurnRecords {
  prepareBookmark(lease: Lease, workspaceId: string, provider: string): Promise<void>;
  markExhausted(lease: Lease): Promise<void>;
  autoHandoff(workspaceId: string, runId: string): Promise<void>;
  claimNext(leaseSeconds: number): Promise<Lease | null>;
  renewLease(lease: Lease, leaseSeconds: number): Promise<boolean>;
  appendEvents(lease: Lease, events: readonly RunEvent[], options?: AppendOptions): Promise<number>;
}
