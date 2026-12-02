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

export class LeaseLostError extends Error {
  constructor(lease: Lease) {
    super(`Lease for job ${lease.jobId} is no longer held by this worker.`);
  }
}

export interface CommandSteps {
  startCommand(runId: string, command: CommandStarted): Promise<void>;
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

export interface RunStore extends RunCards, CommandSteps {
  claimNext(leaseSeconds: number): Promise<Lease | null>;
  renewLease(lease: Lease, leaseSeconds: number): Promise<boolean>;
  isCancelRequested(runId: string): Promise<boolean>;
  onSignal(runId: string, listener: () => void): () => void;
  appendEvents(lease: Lease, events: readonly RunEvent[], options?: AppendOptions): Promise<number>;
}
