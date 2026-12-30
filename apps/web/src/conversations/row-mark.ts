import {
  PLANNING_NO_CHANGES,
  THREAD_STATUS_WORDS,
  campThreadStatus,
  type ConversationSummary,
  type LiveThreads,
  type ThreadStatus,
} from '@spark-outpost/contracts';
import type { StatusMarkKind } from '../ui/status-marks.tsx';
import { finishedAt, rowLine, waitingAge } from './row-line.ts';
import { asLead } from './thread-parents.ts';
import { FINISHED_UNREAD, NOT_OPENED, rowState, type RowState, type RowTone } from './row-state.ts';

export type RowMark = StatusMarkKind;

export const THREAD_MARKS: Record<ThreadStatus, RowMark> = {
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

export function keepInSummary(chat: ConversationSummary, openIds: readonly string[]): boolean {
  if (openIds.includes(chat.id)) return true;
  const mark = markOf(chat, false);
  return mark === 'needs' || mark === 'working';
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
  threads?: LiveThreads;
}

export function busyChats(
  chats: readonly ConversationSummary[],
  openIds: readonly string[],
  liveThreads: ReadonlyMap<string, LiveThreads> = new Map(),
): BusyChat[] {
  return chats.flatMap((chat) => {
    const threads = liveThreads.get(chat.id);
    const mark = markOf(asLead(chat, threads), openIds.includes(chat.id));
    if (mark !== 'needs' && mark !== 'working') return [];
    return [threads ? { chat, mark, threads } : { chat, mark }];
  });
}

const PLAN_NOTES = { planning: PLANNING_NO_CHANGES, ready: 'needs you' };
const GENERIC_STEPS = new Set(['Working', 'Running']);

function stateWords(state: RowState): string[] {
  if (state.plan) return [state.label];
  if (state.tone === 'error') return [state.sub];
  if (state.tone === 'running') {
    return state.sub.startsWith(state.label) ? [state.sub] : [state.label, state.sub];
  }
  if (state.flag || state.label === 'Finished, needs you') return [state.label, state.sub];
  return [state.label];
}

function lineWords(chat: ConversationSummary, state: RowState, now: number): string | null {
  const line = rowLine(chat, state);
  if (!line) return null;
  if (line.kind === 'plan') return PLAN_NOTES[line.phase];
  if (line.kind === 'doing') return line.text;
  if (line.kind === 'waiting') return waitingAge(line.since, now);
  const at = finishedAt(line.at, now);
  return state.label === FINISHED_UNREAD ? `${at}, ${NOT_OPENED}` : at;
}

function stateWordsBeside(state: RowState, line: string | null): string[] {
  const words = stateWords(state);
  return line?.endsWith(NOT_OPENED) ? words.filter((word) => word !== FINISHED_UNREAD) : words;
}

export function showsFinishTime(chat: ConversationSummary, open: boolean): boolean {
  return rowLine(chat, rowState(chat, open))?.kind === 'finished';
}

export function newNote(status: string, label: string | null): string | null {
  if (!label || status.includes(NOT_OPENED)) return null;
  return status.toLowerCase().includes(label.toLowerCase()) ? 'New' : `New: ${label}`;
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
  const line = lineWords(chat, state, now);
  const words = withoutRepeats([word, ...stateWordsBeside(state, line), line]);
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
  leads: ReadonlySet<string> = new Set(),
): Tuck {
  const tuckable = subs.filter((chat) => !leads.has(chat.id) && !staysShown(chat, openIds));
  if (tuckable.length < TUCK_FROM || tuckable.length === subs.length) {
    return { shown: [...subs], done: 0 };
  }
  const hidden = new Set(tuckable.map((chat) => chat.id));
  return {
    shown: expanded ? [...subs] : subs.filter((chat) => !hidden.has(chat.id)),
    done: tuckable.length,
  };
}
