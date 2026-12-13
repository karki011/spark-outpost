import {
  freshUpdate,
  type AttentionItem,
  type ConversationSummary,
} from '@spark-outpost/contracts';
import { formatClock, type HourCycle } from '../calendar/clock-format.ts';
import { FINISHED_SUB } from '../conversations/row-state.ts';
import type { NeedItem } from './home-model.ts';

export interface ReviewItem {
  chat: ConversationSummary;
  clean: boolean;
  needsYou: boolean;
  line: string;
  attentionKey: string | null;
}

function finishedLine(item: NeedItem, cycle: HourCycle): string {
  if (item.sub !== FINISHED_SUB) return item.sub || 'Finished';
  const at = Date.parse(item.chat.latestRun?.finishedAt ?? '');
  return Number.isFinite(at) ? `Finished ${formatClock(at, cycle)}` : 'Finished';
}

function needsYou(chat: ConversationSummary): boolean {
  return chat.thread?.status === 'needs_you';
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
      line: finishedLine(item, cycle),
      attentionKey: null,
    }));
  return [...clean, ...finished];
}
