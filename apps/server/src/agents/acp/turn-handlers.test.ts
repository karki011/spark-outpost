import { describe, expect, it } from 'vitest';
import type { ProviderOutput } from '../../providers/provider.ts';
import { turnHandlers, type HandlerFacts, type TurnGates } from './turn-handlers.ts';

function handlers(refused: TurnGates['refused']) {
  const pushed: ProviderOutput[][] = [];
  const facts = {
    definition: { id: 'claude', name: 'Claude' },
    policy: null,
    gates: { gated: null, doing: null, rails: null, questions: null, refused },
    signal: new AbortController().signal,
    mapper: { clientAction: (name: string) => [{ kind: 'note', name }] },
    requests: { see: () => undefined },
    push: (outputs: ProviderOutput[]) => pushed.push(outputs),
    audit: undefined,
  } as unknown as HandlerFacts;
  return turnHandlers(facts);
}

const editRequest = {
  sessionId: 's',
  toolCall: { toolCallId: 't', title: 'Edit a.ts', kind: 'edit' as const },
  options: [{ optionId: 'no', name: 'No', kind: 'reject_once' as const }],
};

const unwithdrawn = new AbortController().signal;

describe('a permission request the turn declines', () => {
  it('is recorded through the gate’s refusal recorder', async () => {
    const seen: [string, string][] = [];
    const answer = await handlers(async (what, reason) => {
      seen.push([what, reason]);
    }).permission(editRequest, 1, unwithdrawn);
    expect(answer.outcome).toEqual({ outcome: 'selected', optionId: 'no' });
    expect(seen).toEqual([['Edit a.ts', 'A pull request review only reads']]);
  });

  it('is answered cancelled without a note when the agent already withdrew it', async () => {
    const seen: string[] = [];
    const withdrawn = AbortSignal.abort();
    const answer = await handlers(async (what) => {
      seen.push(what);
    }).permission(editRequest, 1, withdrawn);
    expect(answer.outcome).toEqual({ outcome: 'cancelled' });
    expect(seen).toEqual([]);
  });

  it('is still declined when recording fails or there is no recorder', async () => {
    const failing = handlers(() => Promise.reject(new Error('db down')));
    await expect(failing.permission(editRequest, 1, unwithdrawn)).resolves.toMatchObject({
      outcome: { outcome: 'selected', optionId: 'no' },
    });
    await expect(handlers(null).permission(editRequest, 1, unwithdrawn)).resolves.toMatchObject({
      outcome: { outcome: 'selected', optionId: 'no' },
    });
  });
});
