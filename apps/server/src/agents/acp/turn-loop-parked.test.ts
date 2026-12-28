import { describe, expect, it } from 'vitest';
import type { SteerReceipt } from '../../providers/provider.ts';
import {
  cycleEnds,
  looping,
  parkedInOwnCycle,
  parkedOnBackgroundWork,
  settle,
} from '../../../test/fake-prompt-loop.ts';

function parkedOnly(): { receipt: SteerReceipt; told: string[] } {
  const told: string[] = [];
  return {
    told,
    receipt: {
      parkedOnly: true,
      stored: () => told.push('stored'),
      prompted: () => told.push('prompted') > 0,
      promptFailed: () => told.push('prompt failed'),
    },
  };
}

describe('a thread report offered to a turn', () => {
  it('becomes a follow-up prompt while the agent is parked on background work', async () => {
    const turn = await parkedOnBackgroundWork();
    const { receipt, told } = parkedOnly();

    expect(await turn.steer('Report from a thread', receipt)).toBe(true);
    await settle();

    expect(told).toEqual(['stored', 'prompted']);
    expect(turn.prompts).toEqual(['Start', 'Report from a thread']);
  });

  it('is refused while the agent still works on its prompt', async () => {
    const turn = looping();
    await settle();
    const { receipt, told } = parkedOnly();

    expect(await turn.steer('Report from a thread', receipt)).toBe(false);

    expect(told).toEqual([]);
    expect(turn.prompts).toEqual(['Start']);
  });

  it('is refused, not held, once the parked agent starts working again', async () => {
    const turn = await parkedInOwnCycle();
    const { receipt, told } = parkedOnly();

    expect(await turn.steer('Report from a thread', receipt)).toBe(false);
    await settle();

    expect(told).toEqual([]);
    expect(turn.prompts).toEqual(['Start']);
  });

  it('is refused when the background work has already ended', async () => {
    const turn = await parkedOnBackgroundWork();
    turn.busy(false);
    const { receipt, told } = parkedOnly();

    expect(await turn.steer('Report from a thread', receipt)).toBe(false);

    expect(told).toEqual([]);
    turn.say(cycleEnds);
    expect(turn.prompts).toEqual(['Start']);
  });

  it('is not prompted after Stop', async () => {
    const turn = await parkedOnBackgroundWork();
    const { receipt, told } = parkedOnly();

    turn.abort();
    await turn.steer('Report from a thread', receipt);

    expect(await turn.ended).toBe('cancelled');
    expect(told).not.toContain('prompted');
    expect(turn.prompts).toEqual(['Start']);
  });
});
