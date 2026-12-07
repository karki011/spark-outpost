import {
  cacheHitCounts,
  INSIGHT_HEAVY_CONTEXT,
  INSIGHT_MIN_TURNS,
  type CacheRebuildInsight,
  type ContextWeightInsight,
} from '@spark-outpost/contracts';
import { cacheWriteUsd, isCacheRebuild } from '../usage/prompt-cache.ts';
import { cardPriceFor, type ModelPrice } from '../usage/prices.ts';
import { byChat, shareOf, topChats, type ChatHit, type InsightTurn } from './insight-facts.ts';
import { roundTo } from './tally.ts';

const HEAVY_SHARE = 0.1;
const LONGEST_CACHE_SECONDS = 3600;
const ASSUMED_CACHE_SECONDS: Record<string, number> = { codex: 1800 };

type PriceFor = (provider: string, model: string | null) => ModelPrice | null;
type CachedTurn = InsightTurn & { cache: NonNullable<InsightTurn['cache']> };

interface Rebuild {
  tokens: number;
  usd: number | null;
  cause: 'afterIdle' | 'afterModelChange' | 'other';
  fromTurnTotals: boolean;
}

function hasCache(turn: InsightTurn): turn is CachedTurn {
  return turn.cache !== null;
}

function recordedRebuild(
  turn: CachedTurn,
  previous: CachedTurn,
  ttl: CachedTurn['cache']['ttlSeconds'],
  priceFor: PriceFor,
): Rebuild | null {
  if (!isCacheRebuild(turn.cache.firstWrite, previous.cache.lastContext)) return null;
  const idleSeconds = (turn.at.getTime() - previous.cache.lastAt.getTime()) / 1000;
  const cause =
    ttl !== null && idleSeconds > ttl
      ? 'afterIdle'
      : turn.cache.model !== previous.cache.model
        ? 'afterModelChange'
        : 'other';
  return {
    tokens: turn.cache.firstWrite,
    usd: cacheWriteUsd(priceFor(turn.provider, turn.cache.model), turn.cache.firstWrite, ttl),
    cause,
    fromTurnTotals: false,
  };
}

function uncachedInput(turn: InsightTurn): number | null {
  if (turn.inputTokens === null) return null;
  const counts = cacheHitCounts(turn.provider, {
    input: turn.inputTokens,
    cachedRead: turn.cachedReadTokens ?? 0,
    cachedWrite: turn.cachedWriteTokens ?? 0,
  });
  return Math.max(0, counts.input - counts.read);
}

function comparableByTotals(turn: InsightTurn, previous: InsightTurn): boolean {
  return (previous.contextUsed ?? 0) > 0 && uncachedInput(turn) !== null;
}

function totalsRebuild(
  turn: InsightTurn,
  previous: InsightTurn,
  priceFor: PriceFor,
): Rebuild | null {
  const context = previous.contextUsed!;
  const idleSeconds = (turn.at.getTime() - (previous.finishedAt ?? previous.at).getTime()) / 1000;
  const lifetime = ASSUMED_CACHE_SECONDS[turn.provider] ?? LONGEST_CACHE_SECONDS;
  if (idleSeconds <= lifetime || uncachedInput(turn)! < context) return null;
  const price = priceFor(turn.provider, turn.model);
  const perToken = price ? (price.inputPerMillion - price.cachedInputPerMillion) / 1_000_000 : null;
  return {
    tokens: context,
    usd: perToken === null ? null : Math.max(0, context * perToken),
    cause: 'afterIdle',
    fromTurnTotals: true,
  };
}

export function cacheRebuildInsight(
  turns: readonly InsightTurn[],
  totalUsd: number,
  priceFor: PriceFor = cardPriceFor,
): CacheRebuildInsight {
  const evidence = {
    rebuilds: 0,
    tokens: 0,
    afterIdle: 0,
    afterModelChange: 0,
    other: 0,
    unpriced: 0,
    fromTurnTotals: 0,
  };
  const hits: ChatHit[] = [];
  let sample = 0;
  let usd: number | null = null;
  for (const chat of byChat(turns)) {
    let previous: InsightTurn | null = null;
    let previousCached: CachedTurn | null = null;
    let ttl: CachedTurn['cache']['ttlSeconds'] = null;
    for (const turn of chat) {
      let rebuild: Rebuild | null = null;
      if (hasCache(turn)) {
        ttl = turn.cache.ttlSeconds ?? ttl;
        if (previousCached) {
          sample += 1;
          rebuild = recordedRebuild(turn, previousCached, ttl, priceFor);
        }
        previousCached = turn;
      } else if (previous && comparableByTotals(turn, previous)) {
        sample += 1;
        rebuild = totalsRebuild(turn, previous, priceFor);
      }
      previous = turn;
      if (!rebuild) continue;
      evidence.rebuilds += 1;
      evidence.tokens += rebuild.tokens;
      evidence[rebuild.cause] += 1;
      if (rebuild.fromTurnTotals) evidence.fromTurnTotals += 1;
      if (rebuild.usd === null) evidence.unpriced += 1;
      else usd = (usd ?? 0) + rebuild.usd;
      hits.push({ ...turn, usd: rebuild.usd });
    }
  }
  const rounded = usd === null ? null : roundTo(usd, 6);
  return {
    id: 'cache_rebuilds',
    state:
      sample < INSIGHT_MIN_TURNS ? 'not_enough_data' : evidence.rebuilds > 0 ? 'found' : 'clear',
    sample,
    minSample: INSIGHT_MIN_TURNS,
    usd: rounded,
    basis: rounded === null ? null : 'estimated',
    share: shareOf(rounded, totalUsd),
    chats: topChats(hits),
    evidence,
  };
}

export function contextWeightInsight(
  turns: readonly InsightTurn[],
  totalUsd: number,
): ContextWeightInsight {
  const measured = turns.filter(
    (turn) => turn.contextUsed !== null && turn.contextSize !== null && turn.contextSize > 0,
  );
  const heavy = measured.filter(
    (turn) => turn.contextUsed! / turn.contextSize! >= INSIGHT_HEAVY_CONTEXT,
  );
  const usd = roundTo(
    heavy.reduce((sum, turn) => sum + turn.costUsd, 0),
    6,
  );
  const enough = measured.length >= INSIGHT_MIN_TURNS;
  return {
    id: 'context_weight',
    state: !enough
      ? 'not_enough_data'
      : heavy.length >= measured.length * HEAVY_SHARE
        ? 'found'
        : 'clear',
    sample: measured.length,
    minSample: INSIGHT_MIN_TURNS,
    usd: heavy.length > 0 ? usd : null,
    basis: heavy.length > 0 ? 'measured' : null,
    share: heavy.length > 0 ? shareOf(usd, totalUsd) : null,
    chats: topChats(heavy.map((turn) => ({ ...turn, usd: turn.costUsd }))),
    evidence: { heavyTurns: heavy.length, threshold: INSIGHT_HEAVY_CONTEXT },
  };
}
