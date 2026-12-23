import { describe, expect, it } from 'vitest';
import { createTurnEnd } from './turn-end.ts';

describe('whether the agent has finished its turn', () => {
  it('is known at once after it ended, and when it ends within the wait', async () => {
    const turn = createTurnEnd();
    const asked = turn.within(60_000);
    expect(turn.reached()).toBe(false);
    turn.reach();
    expect(await asked).toBe(true);
    expect(await turn.within(60_000)).toBe(true);
  });

  it('is no while the agent keeps working', async () => {
    expect(await createTurnEnd().within(5)).toBe(false);
  });
});
