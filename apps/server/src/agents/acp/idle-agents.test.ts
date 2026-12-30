import { describe, expect, it } from 'vitest';
import { createIdleAgents } from './idle-agents.ts';

function agents(names: readonly string[]) {
  const closed: string[] = [];
  const byName = new Map(names.map((name) => [name, { name }]));
  const agent = (name: string) => byName.get(name)!;
  return { closed, agent, close: (name: string) => () => closed.push(name) };
}

describe('createIdleAgents', () => {
  it('closes nothing while no more agents rest than the limit', () => {
    const { closed, agent, close } = agents(['a', 'b']);
    const idle = createIdleAgents(2);
    idle.rested(agent('a'), close('a'));
    idle.rested(agent('b'), close('b'));
    expect(closed).toEqual([]);
  });

  it('closes the agent that has rested longest when one more comes to rest', () => {
    const { closed, agent, close } = agents(['a', 'b', 'c', 'd']);
    const idle = createIdleAgents(2);
    for (const name of ['a', 'b', 'c', 'd']) idle.rested(agent(name), close(name));
    expect(closed).toEqual(['a', 'b']);
  });

  it('never closes an agent that went back to work', () => {
    const { closed, agent, close } = agents(['a', 'b', 'c']);
    const idle = createIdleAgents(2);
    idle.rested(agent('a'), close('a'));
    idle.rested(agent('b'), close('b'));
    idle.left(agent('a'));
    idle.rested(agent('c'), close('c'));
    expect(closed).toEqual([]);
  });

  it('counts an agent that rests again as the newest', () => {
    const { closed, agent, close } = agents(['a', 'b', 'c']);
    const idle = createIdleAgents(2);
    idle.rested(agent('a'), close('a'));
    idle.rested(agent('b'), close('b'));
    idle.left(agent('a'));
    idle.rested(agent('a'), close('a'));
    idle.rested(agent('c'), close('c'));
    expect(closed).toEqual(['b']);
  });

  it('closes each agent once', () => {
    const { closed, agent, close } = agents(['a', 'b', 'c']);
    const idle = createIdleAgents(1);
    for (const name of ['a', 'b', 'c']) idle.rested(agent(name), close(name));
    idle.rested(agent('c'), close('c'));
    expect(closed).toEqual(['a', 'b']);
  });
});
