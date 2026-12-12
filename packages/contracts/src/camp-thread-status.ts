import type { ChatPullRequestState, ConversationSummary } from './conversations.ts';
import type { NativeTerminalState } from './native-terminal.ts';
import type { RunStatus } from './runs.ts';
import { threadStatus, type ThreadPullState, type ThreadStatus } from './thread-status.ts';

const PULL_STATES: Record<ChatPullRequestState, ThreadPullState> = {
  open: 'open',
  draft: 'open',
  merged: 'merged',
  closed: 'closed',
};

type KnownTerminalState = Exclude<NativeTerminalState, 'unknown'>;

const TERMINAL_RUN: Record<KnownTerminalState, RunStatus> = {
  starting: 'running',
  working: 'running',
  waiting_for_permission: 'running',
  waiting_for_input: 'running',
  error: 'failed',
  interrupted: 'failed',
  ready: 'succeeded',
  exited: 'succeeded',
};

const TERMINAL_WAITING: ReadonlySet<NativeTerminalState> = new Set([
  'waiting_for_permission',
  'waiting_for_input',
]);

function chatRunFacts(chat: ConversationSummary) {
  return {
    started: chat.latestRun !== null,
    needsInput: chat.needsInput || Boolean(chat.latestRun?.needsYou),
    runStatus: chat.latestRun?.status ?? null,
  };
}

function runFacts(chat: ConversationSummary) {
  if (chat.sessionType !== 'terminal' || !chat.terminal) return chatRunFacts(chat);
  const state = chat.terminal.state;
  if (state === 'unknown') {
    const facts = chatRunFacts(chat);
    return { ...facts, started: true, runStatus: facts.runStatus ?? 'running' };
  }
  return { started: true, needsInput: TERMINAL_WAITING.has(state), runStatus: TERMINAL_RUN[state] };
}

export function campThreadStatus(chat: ConversationSummary): ThreadStatus {
  if (chat.thread) return chat.thread.status;
  return threadStatus({
    ...runFacts(chat),
    archived: chat.archivedAt !== null,
    taskQueued: false,
    pullRequest: chat.pullRequest ? PULL_STATES[chat.pullRequest] : null,
    keptChanges: false,
  });
}
