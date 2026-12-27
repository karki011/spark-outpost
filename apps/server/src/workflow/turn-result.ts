import type { StartClock } from './start-clock.ts';
import type { RunSnapshot } from '../persistence/run-snapshots.ts';
import type { SparkPreferences } from '../persistence/setup.ts';
import type { AgentMessageRef } from '../persistence/run-events.ts';
import type { UsageLimitStop } from './usage-wait.ts';
import type { EditObserver } from './approval-gate.ts';
import type { ProviderOutput } from '../providers/provider.ts';

export interface TurnOptions {
  onOutput?: (output: ProviderOutput) => void;
  onProduced?: (output: ProviderOutput) => void;
  backupAlsoFor?: string;
  recordsPlan?: boolean;
  observeEdits?: EditObserver | undefined;
  stopNow?: AbortSignal;
  keepSnapshot?: RunSnapshot | undefined;
  secondPrompt?: boolean;
  prefs?: SparkPreferences;
  clock?: StartClock;
}

export interface TurnResult {
  outcome: 'succeeded' | 'failed' | 'cancelled' | 'lease_lost';
  error: string | null;
  text: string;
  messageId: string | null;
  finalReply?: string | null;
  agentMessages?: AgentMessageRef[];
  quota?: boolean;
  usageLimit?: UsageLimitStop;
}
