import { describe, expect, it } from 'vitest';
import { queuedMessageSchema } from './crew-messages.ts';

const queued = {
  id: '11111111-1111-4111-8111-111111111111',
  content: '“Orders API” finished its turn',
  position: 1,
  continueRunId: null,
  createdAt: '2026-12-28T10:00:00.000Z',
};

describe('a queued message', () => {
  it('may say that it reaches the agent while the agent waits', () => {
    const report = { ...queued, origin: 'chat', threadNote: 'report', reachesWaitingAgent: true };
    expect(queuedMessageSchema.parse(report)).toEqual(report);
    expect(queuedMessageSchema.parse(queued).reachesWaitingAgent).toBeUndefined();
  });

  it('refuses a mark that is not true or false', () => {
    expect(queuedMessageSchema.safeParse({ ...queued, reachesWaitingAgent: 'yes' }).success).toBe(
      false,
    );
  });
});
