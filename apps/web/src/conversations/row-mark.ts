import {
  PLANNING_NO_CHANGES,
  THREAD_STATUS_WORDS,
  threadStatus,
  type ChatPullRequestState,
  type ConversationSummary,
  type RunStatus,
  type ThreadPullState,
  type ThreadStatus,
} from '@spark-outpost/contracts';
import { terminalMood } from '../terminal/native-state.ts';
import type { StatusMarkKind } from '../ui/status-marks.tsx';
import { finishedAt, rowLine, waitingAge } from './row-line.ts';
import { rowState, type RowState, type RowTone } from './row-state.ts';

export type RowMark = StatusMarkKind;

const THREAD_MARKS: Record<ThreadStatus, RowMark> = {
  needs_you: 'needs',
  working: 'working',
  held: 'held',
  ready_for_review: 'review',
  done: 'done',
};

const TONE_MARKS: Record<Exclude<RowTone, 'done'>, RowMark> = {
  permission: 'needs',
  asking: 'needs',
  running: 'working',
  error: 'stopped',
  idle: 'quiet',
};

const PULL_STATES: Record<ChatPullRequestState, ThreadPullState> = {
  open: 'open',
  draft: 'open',
  merged: 'merged',
  closed: 'closed',
};

const TERMINAL_RUN: Record<ReturnType<typeof terminalMood>, RunStatus> = {
  working: 'running',
  waiting: 'running',
  failed: 'failed',
  idle: 'succeeded',
  done: 'succeeded',
};

function chatRunFacts(chat: ConversationSummary) {
  return {
    started: chat.latestRun !== null,
    needsInput: chat.needsInput || Boolean(chat.latestRun?.needsYou),
    runStatus: chat.latestRun?.status ?? null,
  };
}

function runFacts(chat: ConversationSummary) {
  if (chat.sessionType !== 'terminal' || !chat.terminal) return chatRunFacts(chat);
  if (chat.terminal.state === 'unknown') {
    const facts = chatRunFacts(chat);
    return { ...facts, started: true, runStatus: facts.runStatus ?? 'running' };
  }
  const mood = terminalMood(chat.terminal.state);
  return { started: true, needsInput: mood === 'waiting', runStatus: TERMINAL_RUN[mood] };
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

export function asCampThread(chat: ConversationSummary, position: number): ConversationSummary {
  if (chat.thread) return chat;
  return { ...chat, thread: { position, status: campThreadStatus(chat) } };
}

export function rowMark(chat: ConversationSummary, state: RowState): RowMark {
  if (chat.thread) return THREAD_MARKS[chat.thread.status];
  if (state.tone !== 'done') return TONE_MARKS[state.tone];
  if (state.flag) return 'flag';
  return chat.latestRun?.needsYou ? 'needs' : 'review';
}

export function campHomeMark(mark: RowMark): RowMark {
  return mark === 'review' || mark === 'done' ? 'quiet' : mark;
}

export function markOf(chat: ConversationSummary, open: boolean): RowMark {
  return rowMark(chat, rowState(chat, open));
}

const ROLL_UP: readonly (readonly [RowMark, (count: number) => string])[] = [
  ['needs', (count) => (count === 1 ? '1 needs you' : `${count} need you`)],
  ['working', (count) => `${count} working`],
  ['held', (count) => `${count} held`],
  ['review', (count) => `${count} ready for review`],
  ['stopped', (count) => `${count} stopped`],
  ['flag', (count) => `${count} flagged`],
];

export function rollUp(chats: readonly ConversationSummary[], openIds: readonly string[]): string {
  const counts = new Map<RowMark, number>();
  for (const chat of chats) {
    const mark = markOf(chat, openIds.includes(chat.id));
    counts.set(mark, (counts.get(mark) ?? 0) + 1);
  }
  return ROLL_UP.flatMap(([mark, words]) => {
    const count = counts.get(mark) ?? 0;
    return count > 0 ? [words(count)] : [];
  }).join(' · ');
}

export interface BusyChat {
  chat: ConversationSummary;
  mark: 'needs' | 'working';
}

export function busyChats(
  chats: readonly ConversationSummary[],
  openIds: readonly string[],
): BusyChat[] {
  return chats.flatMap((chat) => {
    const mark = markOf(chat, openIds.includes(chat.id));
    return mark === 'needs' || mark === 'working' ? [{ chat, mark }] : [];
  });
}

const PLAN_NOTES = { planning: PLANNING_NO_CHANGES, ready: 'needs you' };
const GENERIC_STEPS = new Set(['Working', 'Running']);

function stateWords(state: RowState): string[] {
  if (state.plan) return [state.label];
  if (state.tone === 'error') return [state.sub];
  if (state.tone === 'running') return [state.label, state.sub];
  if (state.flag || state.label === 'Finished, needs you') return [state.label, state.sub];
  return [state.label];
}

function lineWords(chat: ConversationSummary, state: RowState, now: number): string | null {
  const line = rowLine(chat, state);
  if (!line) return null;
  if (line.kind === 'plan') return PLAN_NOTES[line.phase];
  if (line.kind === 'doing') return line.text;
  if (line.kind === 'waiting') return waitingAge(line.since, now);
  return finishedAt(line.at, now);
}

function withoutRepeats(parts: readonly (string | null)[]): string[] {
  const seen = new Set<string>();
  return parts.flatMap((part) => {
    const text = part?.trim() ?? '';
    const key = text.toLowerCase();
    if (!text || seen.has(key)) return [];
    seen.add(key);
    return [text];
  });
}

export function rowStatusText(chat: ConversationSummary, open: boolean, now: number): string {
  const state = rowState(chat, open);
  const word = chat.thread ? THREAD_STATUS_WORDS[chat.thread.status] : null;
  const words = withoutRepeats([word, ...stateWords(state), lineWords(chat, state, now)]);
  const [lead, ...rest] = words;
  if (lead === undefined) return 'Quiet';
  return [lead, ...rest.filter((part) => !GENERIC_STEPS.has(part))].join(' · ');
}

export interface Tuck {
  shown: ConversationSummary[];
  done: number;
}

const TUCK_FROM = 2;

function staysShown(chat: ConversationSummary, openIds: readonly string[]): boolean {
  if (chat.thread?.status !== 'done') return true;
  return openIds.includes(chat.id) || chat.unread || chat.needsInput || chat.attention !== null;
}

export function tuckDone(
  subs: readonly ConversationSummary[],
  openIds: readonly string[],
  expanded: boolean,
): Tuck {
  const tuckable = subs.filter((chat) => !staysShown(chat, openIds));
  if (tuckable.length < TUCK_FROM || tuckable.length === subs.length) {
    return { shown: [...subs], done: 0 };
  }
  const hidden = new Set(tuckable.map((chat) => chat.id));
  return {
    shown: expanded ? [...subs] : subs.filter((chat) => !hidden.has(chat.id)),
    done: tuckable.length,
  };
}
