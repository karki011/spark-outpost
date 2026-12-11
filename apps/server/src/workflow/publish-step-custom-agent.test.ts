import { describe, expect, it, vi } from 'vitest';
import type { Db } from '../persistence/db.ts';
import type { TurnResult } from './agent-turn.ts';
import { publishStep, type PublishStepDeps, type PublishStepTurn } from './publish-step.ts';
import type { RunInput } from './run-input.ts';

const reply: TurnResult = { outcome: 'succeeded', error: null, text: 'Built.', messageId: 'm' };

function setup(provider: string) {
  const query = vi.fn(() => Promise.reject(new Error('reached the publish work')));
  const deps = { db: { query } as unknown as Db } as PublishStepDeps;
  const input = {
    provider,
    mode: 'do',
    level: 'full-auto',
    userRequest: 'Add CSV export and open a pull request',
    parentRunId: null,
    assistant: false,
    followUpRound: false,
    workflowStarted: false,
    projectRoots: ['/repo'],
    identity: { runId: 'r', threadId: 'c' },
    workspaceId: 'w',
  } as unknown as RunInput;
  const step = {
    lease: { runId: 'r' },
    input,
    append: vi.fn(async () => null),
    control: { signal: new AbortController().signal, reason: () => null, stop: vi.fn() },
    reply,
  } as unknown as PublishStepTurn;
  return { deps, step, query };
}

describe('the publish prompt', () => {
  it('is never sent in a custom agent’s chat, even at Full auto → PR when asked', async () => {
    const { deps, step, query } = setup('acp');

    expect(await publishStep(deps, step)).toBe(reply);
    expect(query).not.toHaveBeenCalled();
  });

  it('still goes on to publish for Claude at Full auto → PR', async () => {
    const { deps, step, query } = setup('claude');

    await expect(publishStep(deps, step)).rejects.toThrow('reached the publish work');
    expect(query).toHaveBeenCalled();
  });
});
