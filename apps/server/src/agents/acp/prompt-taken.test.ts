import { describe, expect, it } from 'vitest';
import type { ProviderMessage, SteerOutcome, SteerRequests } from '../../providers/provider.ts';
import { createPromptTaken } from './prompt-taken.ts';

const settle = () => new Promise((resolve) => setTimeout(resolve, 5));

function steeringThrough(waitMs: number) {
  let send: ((text: ProviderMessage) => Promise<SteerOutcome>) | null = null;
  const steering: SteerRequests = {
    attach(given) {
      send = given;
      return () => undefined;
    },
  };
  const taken = createPromptTaken(waitMs);
  const reached: ProviderMessage[] = [];
  taken.steeringAfter(steering)?.attach(async (text) => {
    reached.push(text);
    return true;
  });
  return { taken, reached, steer: (text: string) => send!(text) };
}

describe('a message sent right after a prompt', () => {
  it('reaches the agent only once the agent has answered something to that prompt', async () => {
    const { taken, reached, steer } = steeringThrough(60_000);
    taken.sent();
    const outcome = steer('And the tests');
    await settle();
    expect(reached).toEqual([]);

    taken.answered();
    expect(await outcome).toBe(true);
    expect(reached).toEqual(['And the tests']);
  });

  it('goes ahead when the agent stays silent', async () => {
    const { taken, reached, steer } = steeringThrough(10);
    taken.sent();
    await steer('And the tests');
    expect(reached).toEqual(['And the tests']);
  });

  it('goes at once when no prompt is waiting to be taken', async () => {
    const { reached, steer } = steeringThrough(60_000);
    await steer('And the tests');
    expect(reached).toEqual(['And the tests']);
  });
});
