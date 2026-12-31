import { describe, expect, it } from 'vitest';
import type { SteerReceipt } from '../../providers/provider.ts';
import {
  looping,
  parkedInOwnCycle,
  parkedOnBackgroundWork,
  settle,
} from '../../../test/fake-prompt-loop.ts';

function fromThread(): { receipt: SteerReceipt; told: string[] } {
  const told: string[] = [];
  return {
    told,
    receipt: {
      fromChat: true,
      stored: () => told.push('stored'),
      prompted: () => told.push('prompted') > 0,
      promptFailed: () => told.push('prompt failed'),
    },
  };
}

describe('a thread report offered to a turn', () => {
  it('becomes a follow-up prompt while the agent is parked on background work', async () => {
    const turn = await parkedOnBackgroundWork();
    const { receipt, told } = fromThread();

    expect(await turn.steer('Report from a thread', receipt)).toBe(true);
    await settle();

    expect(told).toEqual(['stored', 'prompted']);
    expect(turn.prompts).toEqual(['Start', 'Report from a thread']);
  });

  it('is not prompted by the idle inbox while the agent still works on its prompt', async () => {
    const turn = looping();
    await settle();
    const { receipt, told } = fromThread();

    expect(await turn.steer('Report from a thread', receipt)).toBe(false);

    expect(told).toEqual([]);
    expect(turn.prompts).toEqual(['Start']);
  });

  it('waits, and is not held for the ceiling, once the parked agent works again by itself', async () => {
    const turn = await parkedInOwnCycle();
    const { receipt, told } = fromThread();

    expect(await turn.steer('Report from a thread', receipt)).toBe('later');
    expect(await turn.steer('Report from a thread', receipt)).toBe('later');
    await settle();

    expect(told).toEqual([]);
    expect(turn.prompts).toEqual(['Start']);
  });

  it('is still taken when the background work ended while the agent waits', async () => {
    const turn = await parkedOnBackgroundWork();
    turn.busy(false);
    const { receipt, told } = fromThread();

    expect(await turn.steer('Report from a thread', receipt)).toBe(true);
    await settle();

    expect(told).toEqual(['stored', 'prompted']);
    expect(turn.prompts).toEqual(['Start', 'Report from a thread']);
  });

  it('is not prompted after Stop', async () => {
    const turn = await parkedOnBackgroundWork();
    const { receipt, told } = fromThread();

    turn.abort();
    await turn.steer('Report from a thread', receipt);

    expect(await turn.ended).toBe('cancelled');
    expect(told).not.toContain('prompted');
    expect(turn.prompts).toEqual(['Start']);
  });
});
