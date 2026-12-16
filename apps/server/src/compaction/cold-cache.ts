import { promptCacheExpired, type CacheTtlSeconds } from '@spark-outpost/contracts';
import { kilo } from '../agents/acp/long-context.ts';
import { cardPriceFor } from '../usage/prices.ts';
import { cacheWriteUsd } from '../usage/prompt-cache.ts';

const MINUTE_MS = 60_000;

export const COLD_LINE = 'Context compacted after estimated prompt cache expiry';

export interface LastCacheWrite {
  provider: string;
  model: string | null;
  lastAt: Date;
  lastContext: number;
  ttlSeconds: CacheTtlSeconds | null;
}

export interface ColdCache {
  idleMs: number;
  tokens: number;
  rewriteUsd: number | null;
}

export function coldCacheAt(last: LastCacheWrite | null, now: Date): ColdCache | null {
  if (!last || last.ttlSeconds === null) return null;
  const idleMs = now.getTime() - last.lastAt.getTime();
  if (!promptCacheExpired(last.lastAt.getTime(), last.ttlSeconds, now.getTime())) return null;
  const price = cardPriceFor(last.provider, last.model);
  return {
    idleMs,
    tokens: last.lastContext,
    rewriteUsd: cacheWriteUsd(price, last.lastContext, last.ttlSeconds),
  };
}

export function idleText(idleMs: number): string {
  const minutes = Math.max(1, Math.floor(idleMs / MINUTE_MS));
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest === 0 ? `${hours}h` : `${hours}h ${rest}m`;
}

function costText(usd: number | null): string {
  return usd === null ? '' : ` (about $${usd.toFixed(2)})`;
}

export function coldLine(idleMs: number): string {
  return `${COLD_LINE} (idle ${idleText(idleMs)})`;
}

export function coldCardReason(cold: ColdCache): string {
  const idle = `This chat was idle ${idleText(cold.idleMs)}, so the agent’s prompt cache may have expired.`;
  const cost = `Your message could re-write about ${kilo(cold.tokens)} tokens${costText(cold.rewriteUsd)}.`;
  const keeps =
    'Starting from a summary keeps the full transcript in Spark; the agent carries on from the summary.';
  return `${idle} ${cost} ${keeps}`;
}
