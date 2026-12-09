import { describe, expect, it } from 'vitest';
import type { PermissionGate } from '../../providers/provider.ts';
import { readingTurnReviews } from './do-handlers.ts';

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
