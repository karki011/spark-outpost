import { describe, expect, it } from 'vitest';
import type { PermissionGate } from '../../providers/provider.ts';
import type { PathPolicy } from '../../projects/path-policy.ts';
import { readingTurnReviews, reviewPermission, type DoWorkspace } from './do-handlers.ts';

const asked = (kind: 'read' | 'search' | 'edit' | 'execute') => ({
  sessionId: 's',
  toolCall: { toolCallId: 't', title: 'Read a.ts', kind },
  options: [],
});
const gate = (readable?: readonly string[]): PermissionGate => ({
  review: async () => ({ outcome: 'cancelled', note: '' }),
  ...(readable ? { readable } : {}),
});

describe('which permission requests a reading turn sends to the gate', () => {
  it('sends the read tools only when the gate has readable folders', () => {
    expect(readingTurnReviews(asked('read'), gate(['/copies/run']))).toBe(true);
    expect(readingTurnReviews(asked('search'), gate(['/copies/run']))).toBe(true);
    expect(readingTurnReviews(asked('read'), gate())).toBe(false);
    expect(readingTurnReviews(asked('read'))).toBe(false);
    expect(readingTurnReviews(asked('edit'), gate(['/copies/run']))).toBe(false);
    expect(readingTurnReviews(asked('execute'))).toBe(true);
  });
});

describe('a permission request the agent withdraws', () => {
  const edit = {
    sessionId: 's',
    toolCall: { toolCallId: 't', title: 'Edit a.ts', kind: 'edit' as const },
    options: [{ optionId: 'yes', name: 'Allow', kind: 'allow_once' as const }],
  };

  function waitingCard(turn = new AbortController()) {
    const notes: string[] = [];
    let raised!: () => void;
    const shown = new Promise<void>((resolve) => {
      raised = resolve;
    });
    const workspace: DoWorkspace = {
      policy: { roots: [] } as unknown as PathPolicy,
      cwd: '/work',
      gate: {
        review: (_request, signal) =>
          new Promise((resolve) => {
            raised();
            signal.addEventListener('abort', () =>
              resolve({ outcome: 'cancelled', note: 'Cancelled: Edit a.ts (stopped)' }),
            );
          }),
      },
      signal: turn.signal,
      report: () => undefined,
      annotate: (note) => notes.push(note),
      mode: () => null,
    };
    return { workspace, notes, shown, turn };
  }

  it('is dismissed and answered cancelled, with a note that the agent stopped asking', async () => {
    const { workspace, notes, shown } = waitingCard();
    const agentCancel = new AbortController();
    const answer = reviewPermission(edit, 7, workspace, [], agentCancel.signal);
    await shown;
    agentCancel.abort();
    await expect(answer).resolves.toEqual({ outcome: { outcome: 'cancelled' } });
    expect(notes).toEqual(['Withdrawn: Edit a.ts (the agent stopped asking)']);
  });

  it('keeps the stop wording when the user stopped the turn', async () => {
    const { workspace, notes, shown, turn } = waitingCard();
    const answer = reviewPermission(edit, 7, workspace, [], new AbortController().signal);
    await shown;
    turn.abort();
    await expect(answer).resolves.toEqual({ outcome: { outcome: 'cancelled' } });
    expect(notes).toEqual(['Cancelled: Edit a.ts (stopped)']);
  });
});
