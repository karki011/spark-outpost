import { expect, it, vi } from 'vitest';
import { voiceChallenge } from './voice-challenge.ts';
const phrase = 'Allow opening Notes code 1 2 3 4';
const wake = { kind: 'wake', text: phrase, verifiedAddressed: true, handsFree: false } as const;
const key = 'approval';
it('requires a single fresh matching native event for this card', () => {
  const check = voiceChallenge();
  for (const event of [
    { kind: 'wake', text: phrase, handsFree: false },
    { ...wake, meetingId: 'meeting' },
    { ...wake, text: 'Yes' },
    { kind: 'speakerRejected' },
  ] as const) {
    check.handle({ key, phrase });
    check.observe(event);
    check.observe(wake);
    expect(check.handle({ key })).toBe(false);
  }
  check.handle({ key, phrase });
  check.observe(wake);
  expect(check.handle({ key: 'other' })).toBe(false);
  check.handle({ key, phrase });
  check.observe(wake);
  expect(check.handle({ key })).toBe(true);
  expect(check.handle({ key })).toBe(false);
});
it('expires even after a verified event', () => {
  vi.useFakeTimers();
  try {
    const check = voiceChallenge();
    check.handle({ key, phrase });
    check.observe(wake);
    vi.advanceTimersByTime(20000);
    expect(check.handle({ key })).toBe(false);
  } finally {
    vi.useRealTimers();
  }
});
