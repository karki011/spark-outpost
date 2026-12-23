import type { Approval, RunEvent } from '@spark-outpost/contracts';
import { describe, expect, it } from 'vitest';
import type { ProviderOutput } from '../providers/provider.ts';
import { runEvents } from './run-events.ts';
import { createReplyText } from './reply-text.ts';
import { createWordRelease, settlesLeadWord } from './word-release.ts';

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
    ['the end of a message', { kind: 'message_ended' }, true],
    ['more text', { kind: 'text_delta', delta: 'and' }, false],
  ])('%s', (_name, output, releases) => {
    expect(settlesLeadWord(output)).toBe(releases);
  });
});

describe('cards', () => {
  const card = (payload: object) =>
    runEvents.approvalRequested({ id: 'a', payload } as unknown as Approval);

  function recorded() {
    const order: string[] = [];
    const words = createWordRelease(
      async () => {
        order.push('event');
        return 7;
      },
      {
        releaseWord: async () => void order.push('word'),
        write: async () => void order.push('text'),
      },
    );
    return { order, words };
  }

  async function orderOf(event: RunEvent) {
    const { order, words } = recorded();
    expect(await words.append(event)).toBe(7);
    return order;
  }

  it('shows the held word before a card of the lead', async () => {
    expect(await orderOf(card({}))).toEqual(['word', 'event']);
  });

  it("leaves it for a sub-agent's card and any other event", async () => {
    expect(await orderOf(card({ subagent: 's' }))).toEqual(['event']);
    expect(await orderOf(runEvents.stepStarted('Reading'))).toEqual(['event']);
  });

  it('shows the last word of text that arrives while a card is open, whatever started before it', async () => {
    const { order, words } = recorded();
    const text = { kind: 'text_delta', delta: 'Which colour?' } as const;
    await words.write(text);
    await words.append(card({}));
    await words.before(command);
    await words.write(text);
    expect(order).toEqual(['text', 'word', 'event', 'word', 'text', 'word']);
  });

  it("does not wait for the answer to one of Spark's own confirm cards, which is never recorded", async () => {
    const { order, words } = recorded();
    const confirm = { id: 'a', kind: 'spark_action', payload: {} } as unknown as Approval;
    await words.append(runEvents.approvalRequested(confirm));
    await words.write({ kind: 'text_delta', delta: 'Going on' });
    expect(order).toEqual(['word', 'event', 'text']);
  });

  it('holds the last word again once every open card is answered', async () => {
    const { order, words } = recorded();
    await words.append(card({}));
    await words.append(runEvents.approvalDecided({ id: 'a', payload: {} } as unknown as Approval));
    order.length = 0;
    await words.write({ kind: 'text_delta', delta: 'Going on' });
    expect(order).toEqual(['text']);
  });
});

describe('a finished message while a command still runs', () => {
  async function shownAfter(delta: string) {
    const reply = createReplyText(async () => undefined);
    const words = createWordRelease(async () => undefined as never, reply);
    await words.write({ kind: 'text_delta', delta });
    const before = reply.text();
    await words.before({ kind: 'message_ended' });
    return { before, after: reply.text() };
  }

  it('shows the last word at once', async () => {
    expect(await shownAfter('The answer is 42')).toEqual({
      before: 'The answer is ',
      after: 'The answer is 42',
    });
  });

  it.each(['The key is sk-ant-api03-abcd', 'Authorization: Bearer abc', 'API_KEY=abc'])(
    'still holds what may be a secret: %s',
    async (delta) => {
      const { before, after } = await shownAfter(delta);
      expect(after).toBe(before);
    },
  );
});
