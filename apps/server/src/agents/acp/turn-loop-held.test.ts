import { describe, expect, it } from 'vitest';
import { cycleEnds, parkedInOwnCycle, settle, stopped } from '../../../test/fake-prompt-loop.ts';

describe('a message the idle inbox accepted after the hold ceiling', () => {
  it('is prompted even when the wait ends in the same moment it was accepted', async () => {
    const turn = await parkedInOwnCycle();

    turn.busy(false);
    turn.say(cycleEnds);
    const outcome = await turn.steer('Any news?');
    await settle();

    expect(outcome).toBe('overdue');
    expect(turn.prompts).toHaveLength(2);
    expect(turn.prompts[1]).toContain('Any news?');

    turn.say(stopped('end_turn'));
    expect(await turn.ended).toBe('end_turn');
    expect(turn.prompts).toHaveLength(2);
  });

  it('is prompted once when the wait is still open as it arrives', async () => {
    const turn = await parkedInOwnCycle();

    expect(await turn.steer('Any news?')).toBe('overdue');
    await settle();
    expect(turn.prompts).toHaveLength(2);

    turn.busy(false);
    turn.say(stopped('end_turn'));
    expect(await turn.ended).toBe('end_turn');
    expect(turn.prompts).toHaveLength(2);
  });

  it('is refused, not stored, once the wait has closed', async () => {
    const turn = await parkedInOwnCycle();
    turn.busy(false);
    turn.say(cycleEnds);
    await settle();

    expect(await turn.steer('Too late')).toBe(false);
    expect(await turn.ended).toBe('end_turn');
    expect(turn.prompts).toHaveLength(1);
  });

  it('is not prompted after Stop', async () => {
    const turn = await parkedInOwnCycle();

    turn.abort();
    await turn.steer('Any news?');

    expect(await turn.ended).toBe('cancelled');
    expect(turn.prompts).toHaveLength(1);
  });
});
