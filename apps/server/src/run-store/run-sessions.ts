import type { AgentCommand } from '@spark-outpost/contracts';
import type { NewCompaction } from '../persistence/compactions.ts';
import type {
  ContextReading,
  ProviderSessionRecord,
  SessionStart,
} from '../persistence/provider-sessions.ts';
import type { NewSessionEvent } from '../persistence/session-events.ts';
import type { MissedMessage, ProviderOutput } from '../providers/provider.ts';
import type { RunInput } from '../workflow/run-input.ts';
import type { ResumeDecision } from '../workflow/session-decision.ts';

export interface SessionPlan {
  chatTurn: boolean;
  conversation: boolean;
  key: string;
  hash: string;
  stored: ProviderSessionRecord | null;
  decision: ResumeDecision;
  handoffReason: string | null;
  handoff: string | null;
  missed: MissedMessage[];
  commands: AgentCommand[];
  followUp: RunInput['followUp'];
}

export interface SessionFinish {
  lastMessageId: string | null;
  replyHash: string;
  context: ContextReading | null;
  promptHash?: string;
}

export interface RunSessions {
  planSession(input: RunInput, idleMs: number, now: Date): Promise<SessionPlan | null>;
  startSession(start: SessionStart): Promise<{ rowId: string | null } | 'taken'>;
  recordSessionEvent(event: NewSessionEvent): Promise<void>;
  recordReportedCost(sessionRowId: string, costUsd: number): Promise<void>;
  recordAppliedSettings(
    sessionRowId: string,
    applied: Extract<ProviderOutput, { kind: 'session_settings' }>,
  ): Promise<void>;
  recordSessionCommands(sessionRowId: string, commands: readonly AgentCommand[]): Promise<void>;
  forgetPrompt(sessionRowId: string): Promise<void>;
  settleContext(
    ownerRunId: string,
    sessionRowId: string | null,
    used: number,
    compaction: NewCompaction | null,
  ): Promise<void>;
  finishSession(sessionRowId: string, finish: SessionFinish): Promise<void>;
  closeSession(sessionRowId: string, reason: string): Promise<void>;
}
