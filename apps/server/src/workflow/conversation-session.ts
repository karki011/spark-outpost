import { SESSION_CLOSE_REASONS } from '../persistence/provider-sessions.ts';
import type { StoredSession } from '../providers/provider.ts';
import { STOPPED_REPLY, type ResumeDecision } from './session-decision.ts';

export const CONVERSATION_KEY_PREFIX = 'chat:';

const CLOSED_BY_THE_USER = new Set<string>([
  SESSION_CLOSE_REASONS.fresh,
  SESSION_CLOSE_REASONS.compacted,
  SESSION_CLOSE_REASONS.movedToFreshChat,
  SESSION_CLOSE_REASONS.archived,
  SESSION_CLOSE_REASONS.sparkChanged,
]);

export interface ConversationCandidate {
  parentRunId: string | null;
  followUpLane?: boolean;
  workflowLane?: boolean;
}

export function usesConversationSession(input: ConversationCandidate): boolean {
  return input.parentRunId === null && input.followUpLane !== true && input.workflowLane !== true;
}

export function conversationKey(provider: string, acpAgentId?: string | null): string {
  const key = `${CONVERSATION_KEY_PREFIX}${provider}`;
  return acpAgentId ? `${key}:${acpAgentId}` : key;
}

export interface ConversationStored {
  sessionId: string;
  cwd: string;
  additionalDirs: readonly string[];
  lastReplyHash: string | null;
  closeReason: string | null;
}

export interface ConversationDecisionInput {
  stored: ConversationStored | null;
  continuing: boolean;
}

const fresh = (freshReason: string | null): ResumeDecision => ({ resume: null, freshReason });

export function resumesNextTurn(closeReason: string | null): boolean {
  return closeReason === null || !CLOSED_BY_THE_USER.has(closeReason);
}

export function decideConversationResume(input: ConversationDecisionInput): ResumeDecision {
  const { stored } = input;
  if (!stored) return fresh(null);
  if (!resumesNextTurn(stored.closeReason)) return fresh(stored.closeReason);
  const resume: StoredSession = {
    sessionId: stored.sessionId,
    cwd: stored.cwd,
    additionalDirectories: [...stored.additionalDirs],
  };
  if (stored.lastReplyHash === null && input.continuing) {
    return { resume, freshReason: null, interrupted: true };
  }
  if (stored.lastReplyHash === STOPPED_REPLY) return { resume, freshReason: null, stopped: true };
  return { resume, freshReason: null };
}
