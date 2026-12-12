import { describe, expect, it } from 'vitest';
import { withoutCampMoveLine } from '@spark-outpost/contracts';
import { CAMP_MOVE_REASON_MAX, campMoveReason } from './camp-move-line.ts';

describe('campMoveReason', () => {
  it('reads the reason from a labelled line at the end of a reply', () => {
    const reply = 'Done with the plan.\n\nMove to a camp: the API and the app ship separately.';
    expect(campMoveReason(reply)).toBe('The API and the app ship separately.');
  });

  it('accepts markdown emphasis, a quote and a question mark', () => {
    expect(campMoveReason('> **Move to a camp?:** two pieces')).toBe('Two pieces');
    expect(campMoveReason('- move this chat to a camp: *split it*')).toBe('Split it');
  });

  it('offers with no reason when the line has none', () => {
    expect(campMoveReason('Move to a camp:')).toBe('');
  });

  it('ignores the words inside a sentence', () => {
    expect(campMoveReason('You could move to a camp: later maybe')).toBeNull();
    expect(campMoveReason('Nothing to split here.')).toBeNull();
  });

  it('clips a long reason', () => {
    const reason = campMoveReason(`Move to a camp: ${'x'.repeat(500)}`);
    expect(reason).toHaveLength(CAMP_MOVE_REASON_MAX);
    expect(reason?.endsWith('…')).toBe(true);
  });

  it('leaves the shown reply without the labelled line and keeps every other line', () => {
    const reply = 'Plan.\n\nYou could move to a camp: later.\n**Move to a camp:** two pieces';
    expect(withoutCampMoveLine(reply)).toBe('Plan.\n\nYou could move to a camp: later.');
  });
});
