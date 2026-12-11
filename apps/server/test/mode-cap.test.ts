import { describe, expect, it } from 'vitest';
import { proposedAboveOwnMode } from '../src/threads/mode-cap.ts';

describe('the mode a thread may start in', () => {
  it('names the thread in the refusal', () => {
    expect(proposedAboveOwnMode('“Orders page”')).toContain('“Orders page” cannot be proposed');
  });
});
