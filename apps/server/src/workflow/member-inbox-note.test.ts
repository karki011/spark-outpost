import { describe, expect, it } from 'vitest';
import type { RunInbox } from '../run-store/run-inbox.ts';
import type { SteerOutcome } from '../providers/provider.ts';
import { openMemberInbox } from './member-inbox.ts';

const quietStore = {
  claimMessages: async () => [],
  handQueueToTurn: async () => [],
  settleAtRunEnd: async () => undefined,
} as unknown as RunInbox;

function inbox(steerTimeoutMs = 1_000) {
  return openMemberInbox(quietStore, {
    conversationId: 'chat-1',
    runId: 'run-1',
    topRunId: 'run-1',
    pollMs: 60_000,
    steerTimeoutMs,
    append: async () => null,
  });
}

describe('a note from Spark to the running agent', () => {
  it('is not sent when the agent cannot be steered', async () => {
    const opened = inbox();
    expect(await opened.note('Change approach.')).toBe(false);
    await opened.dispose();
  });

  it('reports whether the agent took it in', async () => {
    const sent: unknown[] = [];
    const answers: SteerOutcome[] = [true, 'later', 'overdue', false];
    const opened = inbox();
    opened.attach(async (text) => {
      sent.push(text);
      return answers.shift()!;
    });
    const results = [];
    for (let index = 0; index < 4; index += 1) results.push(await opened.note('Change approach.'));
    expect(results).toEqual([true, false, true, false]);
    expect(sent).toEqual(Array(4).fill('Change approach.'));
    await opened.dispose();
  });

  it('gives up when the agent does not answer in time', async () => {
    const opened = inbox(10);
    opened.attach(() => new Promise<SteerOutcome>(() => undefined));
    expect(await opened.note('Change approach.')).toBe(false);
    await opened.dispose();
  });

  it('is not sent once the inbox is closed', async () => {
    const opened = inbox();
    let sent = 0;
    opened.attach(async () => {
      sent += 1;
      return true;
    });
    await opened.dispose();
    expect(await opened.note('Change approach.')).toBe(false);
    expect(sent).toBe(0);
  });
});
