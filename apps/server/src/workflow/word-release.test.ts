import type { Approval, RunEvent } from '@spark-outpost/contracts';
import { describe, expect, it } from 'vitest';
import type { ProviderOutput } from '../providers/provider.ts';
import { runEvents } from './run-events.ts';
import { releasingBeforeCards, settlesLeadWord } from './word-release.ts';

const command = { kind: 'command_started', id: 'c', command: 'ls', cwd: null, live: true } as const;

describe('when the held word may be shown', () => {
  it.each<[string, ProviderOutput, boolean]>([
    ['a tool step', { kind: 'step_started', name: 'Read a.ts', tool: true }, true],
    ['a tool call', { kind: 'tool_started', id: 't', name: 'Read' }, true],
    ['a command', command, true],
    ['a note', { kind: 'step_started', name: 'Switched to Plan mode' }, false],
    ['a finished step', { kind: 'step_finished', name: 'Read a.ts', tool: true }, false],
    [
      "a sub-agent's step",
      { kind: 'step_started', name: 'Read', tool: true, subagent: 's' },
      false,
    ],
    ["a sub-agent's call", { kind: 'tool_started', id: 't', name: 'Read', subagent: 's' }, false],
    ["a sub-agent's command", { ...command, subagent: 's' }, false],
    ['the main agent stopping', { kind: 'main_agent', working: false }, true],
    ['the main agent going on', { kind: 'main_agent', working: true }, false],
    ['more text', { kind: 'text_delta', delta: 'and' }, false],
  ])('%s', (_name, output, releases) => {
    expect(settlesLeadWord(output)).toBe(releases);
  });
});

describe('cards', () => {
  const card = (payload: object) =>
    runEvents.approvalRequested({ id: 'a', payload } as unknown as Approval);

  async function orderOf(event: RunEvent) {
    const order: string[] = [];
    const append = releasingBeforeCards(
      async () => {
        order.push('event');
        return 7;
      },
      {
        releaseWord: async () => {
          order.push('word');
        },
      },
    );
    expect(await append(event)).toBe(7);
    return order;
  }

  it('shows the held word before a card of the lead', async () => {
    expect(await orderOf(card({}))).toEqual(['word', 'event']);
  });

  it("leaves it for a sub-agent's card and any other event", async () => {
    expect(await orderOf(card({ subagent: 's' }))).toEqual(['event']);
    expect(await orderOf(runEvents.stepStarted('Reading'))).toEqual(['event']);
  });
});
