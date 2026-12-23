import {
  promptCacheExpired,
  type CacheRebuild,
  type PromptCacheLast,
} from '@spark-outpost/contracts';
import { formatTokens } from '../chat/composer/model-options.ts';
import { formatCost } from './format.ts';

const MINUTE_MS = 60_000;

export const CACHE_EXPIRED = 'Prompt cache may have expired';

export type CacheState = 'warm' | 'cold' | 'unknown';

export interface CacheView {
  state: CacheState;
  text: string;
  tip: string;
}

function expiresAt(last: PromptCacheLast): number | null {
  if (last.ttlSeconds === null) return null;
  return Date.parse(last.at) + last.ttlSeconds * 1000;
}

function lifetimeText(last: PromptCacheLast): string {
  return last.ttlSeconds === 3600 ? '1 hour' : '5 minutes';
}

function tokensText(tokens: number, usd: number | null): string {
  const cost = usd === null ? '' : ` (${formatCost(usd, 'estimated')})`;
  return `${formatTokens(tokens)} tokens${cost}`;
}

function rewriteText(tokens: number, usd: number | null): string {
  return `~${tokensText(tokens, usd)}`;
}

function estimateNote(last: PromptCacheLast): string {
  if (last.rewriteUsd === null) return '';
  return last.estimateBy === 'claude-code'
    ? ' The price is Claude Code’s estimate.'
    : ' The price is about tokens × the list cache-write price.';
}

function knownTip(last: PromptCacheLast): string {
  const lifetime =
    last.expired === true
      ? 'Claude Code reported that the cache had likely expired when this session resumed.'
      : `Spark estimates up to ${lifetimeText(last)} after the last request. Parts of the cache may expire sooner.`;
  return `${lifetime} Rebuilding the full cache could write ${tokensText(last.contextTokens, last.rewriteUsd)}.${estimateNote(last)}`;
}

const UNKNOWN_TIP = 'Cache lifetime unknown. Spark shows when it last received usage data.';

export function rewriteCost(last: PromptCacheLast): string {
  return tokensText(last.contextTokens, last.rewriteUsd);
}

export function rewriteSentence(last: PromptCacheLast): string {
  return `possible rewrite ${rewriteText(last.contextTokens, last.rewriteUsd)}`;
}

export function lastUsedText(last: PromptCacheLast, now: number): string {
  const minutes = Math.floor(Math.max(0, now - Date.parse(last.at)) / MINUTE_MS);
  return minutes < 1 ? 'last used just now' : `last used ${minutes} min ago`;
}

function coldView(last: PromptCacheLast): CacheView {
  return {
    state: 'cold',
    text: `Cache may have expired · ${rewriteSentence(last)}`,
    tip: knownTip(last),
  };
}

export function cacheView(last: PromptCacheLast, now: number): CacheView {
  if (last.expired === true) return coldView(last);
  const expiry = expiresAt(last);
  if (expiry === null) {
    return { state: 'unknown', text: `Cache ${lastUsedText(last, now)}`, tip: UNKNOWN_TIP };
  }
  if (promptCacheExpired(Date.parse(last.at), last.ttlSeconds!, now)) return coldView(last);
  const left = Math.min(Math.ceil((expiry - now) / MINUTE_MS), last.ttlSeconds! / 60);
  return {
    state: 'warm',
    text: left === 0 ? 'Cache expiring now' : `Cache warm · ~${left} min left`,
    tip: knownTip(last),
  };
}

export function nextCacheChange(last: PromptCacheLast, now: number): number | null {
  if (last.expired === true) return null;
  const expiry = expiresAt(last);
  if (expiry === null) {
    const at = Date.parse(last.at);
    const minutes = Math.floor(Math.max(0, now - at) / MINUTE_MS);
    return at + (minutes + 1) * MINUTE_MS;
  }
  if (now > expiry) return null;
  if (expiry - now <= MINUTE_MS) return expiry + 1;
  const left = Math.ceil((expiry - now) / MINUTE_MS);
  return expiry - (left - 1) * MINUTE_MS;
}

export function cacheHitText(rate: number): string {
  return `${Math.round(rate * 100)}%`;
}

export function rebuildText(rebuild: CacheRebuild): string {
  return `This turn re-wrote ${tokensText(rebuild.tokens, rebuild.usd)}`;
}

export const REBUILD_TIP =
  'The first request of this turn wrote at least half of the previous turn’s context to the prompt cache again, usually because the cache had expired or the model changed. The price is about tokens × the list cache-write price.';
