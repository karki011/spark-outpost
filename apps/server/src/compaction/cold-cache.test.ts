import { describe, expect, it } from 'vitest';
import { coldCacheAt, coldCardReason, coldLine, idleText } from './cold-cache.ts';

const NOW = new Date('2026-12-03T12:00:00Z');
const ago = (seconds: number) => new Date(NOW.getTime() - seconds * 1000);
const write = (seconds: number, ttlSeconds: 300 | 3600 | null) => ({
  provider: 'claude',
  model: null,
  lastAt: ago(seconds),
  lastContext: 182_000,
  ttlSeconds,
});

describe('coldCacheAt', () => {
  it('is warm inside the lifetime the last request reported', () => {
    expect(coldCacheAt(write(299, 300), NOW)).toBeNull();
    expect(coldCacheAt(write(300, 300), NOW)).toBeNull();
    expect(coldCacheAt(write(3_000, 3600), NOW)).toBeNull();
  });

  it('is cold after it, with the idle time and the tokens to re-write', () => {
    expect(coldCacheAt(write(301, 300), NOW)).toEqual({
      idleMs: 301_000,
      tokens: 182_000,
      rewriteUsd: null,
    });
    expect(coldCacheAt(write(3_601, 3600), NOW)?.idleMs).toBe(3_601_000);
  });

  it('is never cold without a reported lifetime or a recorded request', () => {
    expect(coldCacheAt(write(86_400, null), NOW)).toBeNull();
    expect(coldCacheAt(null, NOW)).toBeNull();
  });
});

describe('the cold cache wording', () => {
  it('says how long the chat was idle', () => {
    expect(idleText(30_000)).toBe('1 min');
    expect(idleText(10 * 60_000)).toBe('10 min');
    expect(idleText(3 * 3_600_000)).toBe('3h');
    expect(idleText(3 * 3_600_000 + 20 * 60_000)).toBe('3h 20m');
    expect(coldLine(3 * 3_600_000)).toBe(
      'Context compacted because the prompt cache had expired (idle 3h)',
    );
  });

  it('gives the card the idle time, the tokens and the price when known', () => {
    const reason = coldCardReason({ idleMs: 3 * 3_600_000, tokens: 182_000, rewriteUsd: 3.64 });
    expect(reason).toContain('idle 3h');
    expect(reason).toContain('about 182K tokens (about $3.64)');
    expect(coldCardReason({ idleMs: 60_000, tokens: 182_000, rewriteUsd: null })).toContain(
      'about 182K tokens.',
    );
  });
});
