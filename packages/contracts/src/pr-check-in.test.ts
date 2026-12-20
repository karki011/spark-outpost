import { describe, it, expect } from 'vitest';
import { checkPlan, checkTimes } from './pr-check-in.ts';

describe('weekday PR checks', () => {
  it('keeps the selected wall time across DST and across client and server zones', () => {
    const timing = { kind: 'weekdays', time: '09:00' } as const;
    const now = new Date('2026-03-06T12:00:00Z');
    expect(checkTimes(timing, now, 'America/New_York')).toEqual([
      '2026-03-06T14:00:00.000Z',
      '2026-03-09T13:00:00.000Z',
      '2026-03-10T13:00:00.000Z',
    ]);
    expect(checkTimes(timing, now, 'Asia/Kathmandu')[0]).toBe('2026-03-09T03:15:00.000Z');
    expect(
      checkPlan.safeParse({ head: '1234567', timing, lookout: false, zone: 'Invalid/Zone' })
        .success,
    ).toBe(false);
  });
});
