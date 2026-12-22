import { describe, expect, it } from 'vitest';
import { emptyAccess } from './access.ts';
import { everydayFallbacks, nextEveryday } from './everyday.ts';

const NOW = new Date('2026-12-21T12:00:00Z');
const OPUS_55 = { id: 'claude-opus-5-5', label: 'Claude Opus 5.5', description: null };

describe.each(['Opus 5.6', 'Claude Opus 5.6'])('a refused model labelled %s', (label) => {
  const refused = { id: 'claude-opus-5-6', label };
  const access = { ...emptyAccess('cli'), rejected: [{ ...refused, at: NOW.toISOString() }] };

  it('falls back to Opus 5.5 when Claude does not list it', () => {
    const fallbacks = everydayFallbacks('claude', access, []);
    expect(fallbacks.map(({ id }) => id)).toEqual(['claude-opus-5-5']);
    expect(nextEveryday('claude', access, fallbacks, refused, NOW)?.id).toBe('claude-opus-5-5');
  });

  it('uses the listed Opus 5.5 once, whatever its label', () => {
    expect(everydayFallbacks('claude', access, [OPUS_55])).toEqual([]);
    expect(nextEveryday('claude', access, [OPUS_55], refused, NOW)).toBe(OPUS_55);
  });
});
