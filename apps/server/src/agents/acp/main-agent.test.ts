import type { SessionUpdate } from '@agentclientprotocol/sdk/unstable';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SteerOutcome, SteerRequests } from '../../providers/provider.ts';
import { createMainAgent } from './main-agent.ts';

const FOLLOW_MS = 1_000;

const text: SessionUpdate = {
  sessionUpdate: 'agent_message_chunk',
  content: { type: 'text', text: 'On it' },
};
const marked = (mark: Record<string, unknown>): SessionUpdate => ({
  sessionUpdate: 'session_info_update',
  _meta: { sparkSubagent: mark },
});
const usage = (kind: string | null, cost = true): SessionUpdate => ({
  sessionUpdate: 'usage_update',
  used: 1,
  size: 2,
  ...(cost ? { cost: { amount: 1, currency: 'USD' } } : {}),
  ...(kind ? { _meta: { '_claude/origin': { kind } } } : {}),
});

function tracked() {
  const states: boolean[] = [];
  const main = createMainAgent((outputs) => {
    for (const output of outputs) if (output.kind === 'main_agent') states.push(output.working);
  }, FOLLOW_MS);
  const steering: { send: ((text: string) => Promise<SteerOutcome>) | null } = { send: null };
  const requests: SteerRequests = {
    attach(send) {
      steering.send = send;
      return () => undefined;
    },
  };
  main.noting(requests)?.attach(async (message) => message !== 'refuse');
  return { main, states, steer: async (message: string) => steering.send?.(message) };
}

describe('whether the main agent works', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('works from the prompt until its result, even while the prompt stays open for sub-agents', () => {
    const { main, states } = tracked();
    main.prompted();
    main.see(text);
    main.see(usage(null, false));
    expect(states).toEqual([true]);
    main.see(usage('human'));
    expect(states).toEqual([true, false]);
  });

  it('stays stopped while only sub-agents and background commands report', () => {
    const { main, states } = tracked();
    main.prompted();
    main.see(usage('human'));
    main.see({
      sessionUpdate: 'tool_call',
      toolCallId: 'c1',
      title: 'Read a.ts',
      _meta: { sparkSubagent: { event: 'update', id: 'a' } },
    });
    main.see(marked({ event: 'spawned', id: 'b', parentId: 'a', name: 'B', task: 'Look' }));
    main.see(marked({ event: 'ended', id: 'b', state: 'done' }));
    main.see(marked({ event: 'task', id: 't', ended: true }));
    main.see({ sessionUpdate: 'tool_call_update', toolCallId: 'c0', status: 'in_progress' });
    expect(states).toEqual([true, false]);
  });

  it('works again when it continues by itself, until that work ends', () => {
    const { main, states } = tracked();
    main.parked();
    main.see(marked({ event: 'task', id: 'turn-1', ended: false, turn: true }));
    main.see(usage('task-notification', false));
    main.see(marked({ event: 'task', id: 'turn-1', ended: true, turn: true }));
    expect(states).toEqual([false, true]);
    main.see(usage('task-notification'));
    expect(states).toEqual([false, true, false]);
  });

  it('keeps working past the end of older work until it answered the prompt sent into it', () => {
    const { main, states } = tracked();
    main.parked();
    main.see(text);
    main.prompted();
    main.see(usage('task-notification'));
    expect(states).toEqual([false, true]);
    main.see(usage('human'));
    expect(states).toEqual([false, true, false]);
  });

  it('works on a message it accepted while its prompt was open for sub-agents only', async () => {
    const { main, states, steer } = tracked();
    main.prompted();
    main.see(usage('human'));
    await steer('refuse');
    expect(states).toEqual([true, false]);
    await steer('Any news?');
    expect(states).toEqual([true, false, true]);
  });

  it('gives a message accepted mid-work a moment to be picked up before it counts as stopped', async () => {
    const { main, states, steer } = tracked();
    main.prompted();
    await steer('Any news?');
    main.see(usage('human'));
    await vi.advanceTimersByTimeAsync(FOLLOW_MS - 1);
    main.see(text);
    await vi.advanceTimersByTimeAsync(FOLLOW_MS);
    expect(states).toEqual([true]);

    await steer('And now?');
    main.see(usage('human'));
    await vi.advanceTimersByTimeAsync(FOLLOW_MS);
    expect(states).toEqual([true, false]);
  });

  it('ignores a late yes to a message once the turn only waits, and says nothing after the turn', async () => {
    const { main, states, steer } = tracked();
    main.prompted();
    main.parked();
    await steer('Any news?');
    expect(states).toEqual([true, false]);

    main.prompted();
    await steer('Any news?');
    main.see(usage('human'));
    main.dispose();
    await vi.advanceTimersByTimeAsync(FOLLOW_MS);
    expect(states).toEqual([true, false, true]);
  });
});
