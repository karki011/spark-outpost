import { describe, expect, it } from 'vitest';
import type { ConversationDetail, CrewMember, MemberMessage, Run } from '@spark-outpost/contracts';
import { busyOf } from './use-composer-busy.ts';

const TOP = 'top';
const SENDING = 'Sending to the running turn…';

const run = { id: TOP, status: 'running', userMessageId: 'ask' } as Run;

const member = (runId: string, name: string, role: string, status: CrewMember['status']) =>
  ({ runId, name, role, status, provider: 'claude', toolCalls: 1 }) as unknown as CrewMember;

const steer = {
  id: 'n',
  runId: TOP,
  body: 'how is it going?',
  urgency: 'now',
  status: 'queued',
  messageId: null,
  createdAt: '2026-12-09T22:25:00.000Z',
  deliveredAt: null,
} as MemberMessage;

function detail(sparkStatus: CrewMember['status'] | null, queued = 0): ConversationDetail {
  const crew = [member(TOP, 'Claude', 'chat-agent', 'running')];
  if (sparkStatus) crew.push(member('slow', 'Slowpoke', 'spark', sparkStatus));
  return {
    runs: [run],
    messages: [],
    memberMessages: [steer],
    orchestrations: { [TOP]: { runId: TOP, crew } },
    queue: Array.from({ length: queued }, (_, index) => ({ id: `q${index}` })),
  } as unknown as ConversationDetail;
}

const input = { waitingOn: 0, background: null, agent: 'Claude', notice: SENDING };

describe('what the composer knows while a turn runs', () => {
  it('names the working Spark and says the message goes to it', () => {
    const busy = busyOf(detail('running', 2), input);
    expect(busy.facts).toEqual({
      wait: { kind: 'sparks', names: ['Slowpoke'] },
      agent: 'Claude',
      queued: 2,
    });
    expect(busy.notice).toBe('Sending to Slowpoke…');
  });

  it('keeps the given notice and the sub-agent wait once no Spark works', () => {
    const busy = busyOf(detail('succeeded'), { ...input, waitingOn: 2 });
    expect(busy.facts.wait).toEqual({ kind: 'agents', count: 2, background: null });
    expect(busy.notice).toBe(SENDING);
  });

  it('treats a chat that has not loaded as a plain turn with nothing queued', () => {
    expect(busyOf(undefined, input)).toEqual({
      facts: { wait: { kind: 'turn' }, agent: 'Claude', queued: 0 },
      notice: SENDING,
    });
  });
});
