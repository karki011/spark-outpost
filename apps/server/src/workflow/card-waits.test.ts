import { describe, expect, it } from 'vitest';
import {
  DENIAL_STREAK_NOTE,
  REVIEW_NEVER_WAITS,
  UNATTENDED_NEVER_WAITS,
  denialStreak,
  neverWaits,
  nextDenialStreak,
  noWaitRefusal,
} from './card-waits.ts';

describe('noWaitRefusal', () => {
  it('refuses for reviews and for runs nobody started by hand', () => {
    expect(noWaitRefusal({ readsOnly: true })).toBe(REVIEW_NEVER_WAITS);
    expect(noWaitRefusal({ unattended: true })).toBe(UNATTENDED_NEVER_WAITS);
    expect(noWaitRefusal({})).toBeNull();
  });
});

describe('neverWaits', () => {
  it('turns an ask into a refusal that names what it would have asked', () => {
    expect(neverWaits({ verdict: 'ask', reason: 'Pushing asks' }, UNATTENDED_NEVER_WAITS)).toEqual({
      verdict: 'reject',
      reason: `${UNATTENDED_NEVER_WAITS} It would have asked: Pushing asks`,
    });
    expect(neverWaits({ verdict: 'ask', reason: null }, UNATTENDED_NEVER_WAITS)).toEqual({
      verdict: 'reject',
      reason: UNATTENDED_NEVER_WAITS,
    });
  });

  it('leaves allows and refusals alone', () => {
    const allowed = { verdict: 'allow', by: 'level' } as const;
    expect(neverWaits(allowed, UNATTENDED_NEVER_WAITS)).toBe(allowed);
  });
});

describe('nextDenialStreak', () => {
  it('counts refused and expired cards, resets on an allow and ignores the rest', () => {
    expect(nextDenialStreak(1, 'denied')).toBe(2);
    expect(nextDenialStreak(2, 'expired')).toBe(3);
    expect(nextDenialStreak(2, 'allowed')).toBe(0);
    expect(nextDenialStreak(2, 'cancelled')).toBe(2);
  });
});

describe('denialStreak', () => {
  it('steers one note on the third refusal in a row', () => {
    const notes: string[] = [];
    const settled = denialStreak(async (note) => notes.push(note));
    for (const status of ['denied', 'expired', 'allowed', 'denied', 'denied'] as const) {
      settled(status);
    }
    expect(notes).toEqual([]);
    settled('expired');
    expect(notes).toEqual([DENIAL_STREAK_NOTE]);
    settled('denied');
    expect(notes).toEqual([DENIAL_STREAK_NOTE]);
  });
});
