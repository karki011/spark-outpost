import { describe, expect, it } from 'vitest';
import { createStartClock, startsReply } from './start-clock.ts';

function clockAt(times: number[]) {
  let index = 0;
  return createStartClock(() => times[Math.min(index++, times.length - 1)]!);
}

describe('the turn start clock', () => {
  it('only measures replies with a negotiated version and freezes at first output', () => {
    const clock = clockAt([10, 40, 88]);
    clock.negotiated(1);
    expect(clock.metrics()).toBeNull();
    clock.firstOutput();
    clock.negotiated(2);
    clock.mark('later');
    expect(clock.metrics()).toEqual({ acpVersion: 1, firstOutputMs: 30 });
    const other = clockAt([10, 80]);
    other.firstOutput();
    expect(other.metrics()).toBeNull();
  });

  it('reports each phase and the total once, at the first agent output', () => {
    const clock = clockAt([100, 150, 1150, 4150]);
    clock.mark('work place');
    clock.mark('agent process');
    expect(clock.firstOutput()).toBe(
      'work place 50 ms, agent process 1000 ms, first output 3000 ms; total 4050 ms',
    );
    clock.mark('late');
    expect(clock.firstOutput()).toBeNull();
  });

  it('adds the wait in the queue after the total, which still starts at the claim', () => {
    const clock = createStartClock(() => 100, 2400.4);
    expect(clock.firstOutput()).toBe('first output 0 ms; total 0 ms, after 2400 ms in the queue');
  });

  it('counts text, thinking and tool calls as the start of a reply, not session notes', () => {
    expect(startsReply({ kind: 'thought_delta', delta: 'hm' })).toBe(true);
    expect(startsReply({ kind: 'tool_started', id: '1', name: 'Read' })).toBe(true);
    expect(
      startsReply({ kind: 'command_started', id: '2', command: 'pwd', cwd: null, live: false }),
    ).toBe(true);
    expect(startsReply({ kind: 'agent_info', name: 'Claude', version: '1' })).toBe(false);
  });
});
