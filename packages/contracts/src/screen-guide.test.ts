import { expect, it } from 'vitest';
import { guideTarget, guideFollowUp } from './screen-guide.ts';
it('matches explicit control labels and standalone follow-ups only', () => {
  expect(guideTarget('Where is the Zoom In button?')).toBe('Zoom In');
  expect(guideTarget('Please point to Search on my screen')).toBeNull();
  expect(guideTarget('Show me the Foo\nBar switch')).toBeNull();
  expect(guideFollowUp('Click it.')).toBe(true);
  expect(guideFollowUp('Click it and submit.')).toBe(false);
});
