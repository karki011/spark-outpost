import { describe, expect, it } from 'vitest';
import type { SteerReceipt, SteerRequests } from '../../providers/provider.ts';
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

describe('a stored message whose prompt request is sent', () => {
  type Send = Parameters<SteerRequests['attach']>[0];

  async function promptedThrough(refusal: Error | null) {
    let send: Send | null = null;
    const steering: SteerRequests = {
      attach: (given) => {
        send = given;
        return () => undefined;
      },
    };
    const turn = await parkedInOwnCycle(steering);
    const ended = turn.ended.catch((error: unknown) => error);
    if (refusal) turn.refusePrompts(refusal);
    const told: string[] = [];
    const receipt: SteerReceipt = {
      stored: () => told.push('stored'),
      prompted: () => told.push('prompted') > 0,
      promptFailed: () => told.push('prompt failed'),
    };
    await send!('Any news?', receipt);
    await settle();
    return { turn, ended, told };
  }

  it('tells the receipt the request failed when the connection rejects it, and fails the turn', async () => {
    const hungUp = new Error('The agent hung up.');
    const { ended, told } = await promptedThrough(hungUp);

    expect(told).toEqual(['stored', 'prompted', 'prompt failed']);
    expect(await ended).toBe(hungUp);
  });

  it('says nothing more to the receipt once the request was taken', async () => {
    const { turn, ended, told } = await promptedThrough(null);

    expect(told).toEqual(['stored', 'prompted']);
    expect(turn.prompts).toHaveLength(2);
    turn.busy(false);
    turn.say(stopped('end_turn'));
    expect(await ended).toBe('end_turn');
  });
});
