import { describe, expect, it } from 'vitest';
import type { ConversationDetail, CrewMember, MemberMessage, Run } from '@spark-outpost/contracts';
import { steerStatus } from './steer-model.ts';

const TOP = 'top';
const SLOW = 'slow';
const ADA = 'ada';
const NOT_SEEN = { taken: false, answered: false };
const TAKEN = { taken: true, answered: false };

const run = (status: Run['status']) =>
  ({ id: TOP, status, parentRunId: null, provider: 'claude' }) as Run;

const member = (runId: string, name: string, role: string, status: CrewMember['status']) =>
  ({ runId, name, role, status, provider: 'claude', toolCalls: 1 }) as unknown as CrewMember;

const lead = member(TOP, 'Claude', 'chat-agent', 'running');

const detail = (crew: CrewMember[]) =>
  ({
    runs: [run('running')],
    messages: [],
    activity: { [TOP]: [{ name: 'Read `a.ts`', done: true }] },
    memberMessages: [],
    orchestrations: { [TOP]: { runId: TOP, crew } },
  }) as unknown as ConversationDetail;

const steer = (extra: Partial<MemberMessage> = {}): MemberMessage => ({
  id: 'a',
  runId: TOP,
  body: 'how is it going?',
  urgency: 'now',
  status: 'queued',
  messageId: null,
  createdAt: '2026-12-09T22:25:00.000Z',
  deliveredAt: null,
  ...extra,
});

describe('a message sent now while the turn waits on a Spark', () => {
  const running = run('running');

  it('names the running Spark as the reader, since its step takes the message', () => {
    const waiting = detail([lead, member(SLOW, 'Slowpoke', 'spark', 'running')]);
    expect(steerStatus(steer(), waiting, running, false, NOT_SEEN)).toEqual({
      text: 'Sent · Slowpoke reads it at its next step',
      tone: 'wait',
    });
  });

  it('names no Spark when several run, since any of them may take it', () => {
    const waiting = detail([
      lead,
      member(SLOW, 'Slowpoke', 'spark', 'running'),
      member(ADA, 'Ada', 'spark', 'running'),
    ]);
    expect(steerStatus(steer(), waiting, running, false, NOT_SEEN).text).toBe(
      'Sent · A running Spark reads it at its next step',
    );
  });

  it('says which Spark took it in, not the provider both run on', () => {
    const finished = detail([lead, member(SLOW, 'Slowpoke', 'spark', 'succeeded')]);
    const taken = steer({
      status: 'delivered',
      deliveredRunId: SLOW,
      deliveredAt: '2026-12-09T22:25:30.000Z',
    });
    expect(steerStatus(taken, finished, running, false, TAKEN).text).toBe('Slowpoke took this in');
  });

  it('keeps the agent as the reader once no Spark runs', () => {
    const after = detail([lead, member(SLOW, 'Slowpoke', 'spark', 'succeeded')]);
    expect(steerStatus(steer(), after, running, false, NOT_SEEN).text).toBe(
      'Sent · Claude reads it at its next step',
    );
  });
});
