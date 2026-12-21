import type { RunChanges, RunEvent } from '@spark-outpost/contracts';
import type { Captured } from '../about-me/activity.ts';
import type { EndedTurn } from '../crew-flows/trigger-events.ts';
import type { Lease } from '../persistence/jobs.ts';
import type { SparkPreferences } from '../persistence/setup.ts';
import type { UsageHold, UsageWait } from '../persistence/usage-waits.ts';
import type { ChangedTurn } from '../tickets/chat-link.ts';
import type { RunInput } from '../workflow/run-input.ts';

export interface RunTurnRecords {
  runInput(runId: string): Promise<RunInput>;
  preferences(workspaceId: string): Promise<SparkPreferences>;
  runChanges(workspaceId: string, runId: string): Promise<RunChanges>;
  recordOtherRootEnds(workspaceId: string, runId: string): Promise<void>;
  recordKeptChanges(workspaceId: string, runId: string, known?: RunChanges): Promise<void>;
  keepChatFiles(base: string | undefined, input: RunInput, lease: Lease): Promise<void>;
  artifactActivity(
    conversationId: string,
    link: { conversationId: string; artifactId: string },
  ): Promise<RunEvent | null>;
  noteEndedTurn(turn: EndedTurn, changed: boolean): Promise<void>;
  linkTicketForReply(turn: ChangedTurn): Promise<void>;
  captureAboutMe(workspaceId: string, runId: string): Promise<Captured | null>;
  usageWait(runId: string): Promise<UsageWait>;
  holdForUsageLimit(lease: Lease, hold: UsageHold): Promise<void>;
}
