import { expect, it } from 'vitest';
import { guideTarget, guideFollowUp } from './screen-guide.ts';
it('matches explicit control labels and standalone follow-ups only', () => {
  expect(guideTarget('Where is the Zoom In button?')).toBe('Zoom In');
  expect(guideTarget('Please point to Search on my screen')).toBeNull();
  expect(guideTarget('Show me the Foo\nBar switch')).toBeNull();
  expect(guideTarget('Show me ' + '界'.repeat(43) + ' button')).toBeNull();
  expect(guideTarget('Show me ' + '界'.repeat(42) + ' button')).toBe('界'.repeat(42));
  expect(guideFollowUp('Click it.')).toBe(true);
  expect(guideFollowUp('Click it and submit.')).toBe(false);
});

it('allows exactly 128 UTF-8 bytes for a guide label', () => {
  const label = '🔎'.repeat(32);
  expect(guideTarget('Show me ' + label + ' button')).toBe(label);
  expect(guideTarget('Show me ' + label + 'x button')).toBeNull();
});
