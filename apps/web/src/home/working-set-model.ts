import {
  REPORTED_BLOCKER,
  THREAD_STATUS_WORDS,
  campThreadStatus,
  freshUpdate,
  type AttentionItem,
  type ConversationSummary,
} from '@spark-outpost/contracts';
import { formatClock, type HourCycle } from '../calendar/clock-format.ts';
import { FINISHED_SUB } from '../conversations/row-state.ts';
import { markOf } from '../conversations/row-mark.ts';
import type { NeedItem } from './home-model.ts';

export interface ReviewItem {
  chat: ConversationSummary;
  clean: boolean;
  needsYou: boolean;
  word: string;
  line: string | null;
  attentionKey: string | null;
}

function finishedLine(item: NeedItem, cycle: HourCycle): string {
  if (item.sub !== FINISHED_SUB) return item.sub || 'Finished';
  const at = Date.parse(item.chat.latestRun?.finishedAt ?? '');
  return Number.isFinite(at) ? `Finished ${formatClock(at, cycle)}` : 'Finished';
}

function needsYou(chat: ConversationSummary): boolean {
  return campThreadStatus(chat) === 'needs_you';
}

function rowWord(chat: ConversationSummary, clean: boolean): string {
  const status = campThreadStatus(chat);
  if (clean && status !== 'needs_you') return 'Ready';
  return THREAD_STATUS_WORDS[status];
}

function waitingLine(chat: ConversationSummary): string | null {
  const run = chat.latestRun;
  if (run?.status === 'cancelled') return 'Stopped';
  if (run?.needsYou) return run.needsYou;
  if (run?.status === 'succeeded' && chat.thread) return REPORTED_BLOCKER;
  return null;
}

export function reviewItems(
  need: readonly NeedItem[],
  attention: readonly AttentionItem[],
  chats: readonly ConversationSummary[],
  cycle: HourCycle,
): ReviewItem[] {
  const byId = new Map(chats.filter((chat) => !chat.archivedAt).map((chat) => [chat.id, chat]));
  const clean = attention
    .filter(
      (item) =>
        item.kind === 'pr-clean' &&
        freshUpdate(item) &&
        item.conversationId !== null &&
        byId.has(item.conversationId),
    )
    .toSorted((a, b) => b.at.localeCompare(a.at))
    .map((item): ReviewItem => ({
      chat: byId.get(item.conversationId!)!,
      clean: true,
      needsYou: needsYou(byId.get(item.conversationId!)!),
      word: rowWord(byId.get(item.conversationId!)!, true),
      line: 'PR is clean · ready to merge',
      attentionKey: item.key,
    }));
  const seen = new Set(clean.map((entry) => entry.chat.id));
  const finished = need
    .filter((item) => item.tone === 'done' && !seen.has(item.chat.id))
    .map((item): ReviewItem => ({
      chat: item.chat,
      clean: false,
      needsYou: needsYou(item.chat),
      word: rowWord(item.chat, false),
      line: finishedLine(item, cycle),
      attentionKey: null,
    }));
  const listed = new Set([...seen, ...need.map((item) => item.chat.id)]);
  const waiting = [...byId.values()]
    .filter(
      (chat) =>
        !listed.has(chat.id) &&
        chat.latestRun?.interruptionChoice !== 'fresh' &&
        markOf(chat, false) === 'needs',
    )
    .map((chat): ReviewItem => ({
      chat,
      clean: false,
      needsYou: true,
      word: THREAD_STATUS_WORDS.needs_you,
      line: waitingLine(chat),
      attentionKey: null,
    }));
  return [...clean, ...finished, ...waiting].toSorted(
    (a, b) => Number(b.needsYou) - Number(a.needsYou),
  );
}

export function needsYouCount(
  blocked: readonly Pick<NeedItem, 'chat'>[],
  review: readonly Pick<ReviewItem, 'chat' | 'needsYou'>[],
): number {
  const shown = [...blocked, ...review.filter((item) => item.needsYou)];
  return new Set(shown.map((item) => item.chat.id)).size;
}
