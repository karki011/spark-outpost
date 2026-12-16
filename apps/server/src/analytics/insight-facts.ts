import type { CacheTtlSeconds, InsightChat } from '@spark-outpost/contracts';
import { roundTo } from './tally.ts';

export interface TurnCache {
  firstWrite: number;
  lastContext: number;
  lastAt: Date;
  model: string | null;
  ttlSeconds: CacheTtlSeconds | null;
}

export interface InsightTurn {
  latency?: { version: number; ms: number };
  id: string;
  conversationId: string;
  title: string;
  listed: boolean;
  at: Date;
  finishedAt: Date | null;
  failed: boolean;
  provider: string;
  model: string | null;
  modelLabel: string;
  effort: string | null;
  contextUsed: number | null;
  contextSize: number | null;
  costUsd: number;
  inputTokens: number | null;
  cachedReadTokens: number | null;
  cachedWriteTokens: number | null;
  error: string | null;
  bad: boolean;
  reverted: boolean;
  corrected: boolean;
  reAsked: boolean;
  cache: TurnCache | null;
}

export interface ApprovalFact {
  conversationId: string;
  title: string;
  listed: boolean;
  allowed: boolean;
  waitMs: number;
}

export interface ChatHit {
  conversationId: string;
  title: string;
  listed: boolean;
  usd: number | null;
}

const MAX_CHATS = 3;

export function topChats(hits: readonly ChatHit[]): InsightChat[] {
  const chats = new Map<string, InsightChat>();
  for (const hit of hits) {
    if (!hit.listed) continue;
    const chat = chats.get(hit.conversationId) ?? {
      conversationId: hit.conversationId,
      title: hit.title,
      count: 0,
      usd: null,
    };
    chat.count += 1;
    if (hit.usd !== null) chat.usd = roundTo((chat.usd ?? 0) + hit.usd, 6);
    chats.set(hit.conversationId, chat);
  }
  return [...chats.values()]
    .sort((a, b) => (b.usd ?? 0) - (a.usd ?? 0) || b.count - a.count)
    .slice(0, MAX_CHATS);
}

export function shareOf(usd: number | null, totalUsd: number): number | null {
  if (usd === null || totalUsd <= 0) return null;
  return roundTo(Math.min(1, usd / totalUsd));
}

export function byChat<T extends { conversationId: string }>(items: readonly T[]): T[][] {
  const chats = new Map<string, T[]>();
  for (const item of items) {
    const chat = chats.get(item.conversationId);
    if (chat) chat.push(item);
    else chats.set(item.conversationId, [item]);
  }
  return [...chats.values()];
}
