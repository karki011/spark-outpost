import { describe, expect, it } from 'vitest';
import { createStartClock, startsReply } from './start-clock.ts';

function clockAt(times: number[]) {
  let index = 0;
  return createStartClock(() => times[Math.min(index++, times.length - 1)]!);
}

describe('the turn start clock', () => {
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

  it('counts text, thinking and tool calls as the start of a reply, not session notes', () => {
    expect(startsReply({ kind: 'thought_delta', delta: 'hm' })).toBe(true);
    expect(startsReply({ kind: 'tool_started', id: '1', name: 'Read' })).toBe(true);
    expect(startsReply({ kind: 'agent_info', name: 'Claude', version: '1' })).toBe(false);
  });
});
