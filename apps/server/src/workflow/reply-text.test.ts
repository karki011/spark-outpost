import { createHash } from 'node:crypto';
import { EventType, type RunEvent } from '@spark-outpost/contracts';
import { describe, expect, it } from 'vitest';
import { createReplyText } from './reply-text.ts';

function recorded() {
  const events: RunEvent[] = [];
  const reply = createReplyText(async (event) => {
    events.push(event);
    return events.length;
  });
  return { events, reply };
}

describe('the text of a turn', () => {
  it('opens one message and streams every piece into it', async () => {
    const { events, reply } = recorded();

    await reply.say('Hello');
    await reply.say('');
    await reply.say(' there');

    expect(events.map((event) => event.type)).toEqual([
      EventType.TEXT_MESSAGE_START,
      EventType.TEXT_MESSAGE_CONTENT,
      EventType.TEXT_MESSAGE_CONTENT,
    ]);
    expect(reply.result().text).toBe('Hello there');
    expect(reply.result().messageId).not.toBeNull();
  });

  it('has no message and no final reply when nothing was said', () => {
    const { reply } = recorded();

    expect(reply.result()).toEqual({
      text: '',
      messageId: null,
      finalReply: null,
      agentMessages: [],
    });
  });

  it("lists each agent message once, in order, fingerprinted on the agent's own text", () => {
    const { reply } = recorded();
    reply.noteAgent({ kind: 'text_delta', delta: 'Hel', messageId: 'm1' });
    reply.noteAgent({ kind: 'text_delta', delta: 'lo', messageId: 'm1' });
    reply.noteAgent({ kind: 'text_delta', delta: '\n\nBye', messageId: 'm2', newMessage: true });
    reply.noteAgent({ kind: 'text_delta', delta: 'no id' });
    const sha = (text: string) => `sha256:${createHash('sha256').update(text).digest('hex')}`;
    expect(reply.result().agentMessages).toEqual([
      { id: 'm1', fingerprint: sha('Hello') },
      { id: 'm2', fingerprint: sha('Bye') },
    ]);
  });
});

describe('the final reply of a turn', () => {
  it('is the final message, without the commentary before it', async () => {
    const { reply } = recorded();

    reply.mark('commentary', 0);
    await reply.say('I will count the tracked and untracked files.');
    expect(reply.mark('commentary', 0)).toBe(false);
    await reply.say('\n\nCounting now.');
    expect(reply.mark('final', 0)).toBe(true);
    await reply.say('\n\n3');
    expect(reply.mark('final', 0)).toBe(false);
    await reply.say(' files');

    expect(reply.result().text).toBe(
      'I will count the tracked and untracked files.\n\nCounting now.\n\n3 files',
    );
    expect(reply.result().finalReply).toBe('3 files');
  });

  it('is unknown when the agent never marks a final message', async () => {
    const { reply } = recorded();

    reply.mark(undefined, 0);
    await reply.say('I looked and it is 3.');
    reply.mark('commentary', 0);
    await reply.say('\n\nStill 3.');

    expect(reply.result().finalReply).toBeNull();
  });

  it('follows the latest final message when a turn has more than one', async () => {
    const { reply } = recorded();

    reply.mark('final', 0);
    await reply.say('First answer.');
    reply.mark('commentary', 0);
    await reply.say('\n\nChecking again.');
    reply.mark('final', 0);
    await reply.say('\n\nSecond answer.');

    expect(reply.result().finalReply).toBe('Second answer.');
  });

  it('starts after text that is still held back when the final message begins', async () => {
    const { reply } = recorded();

    reply.mark('commentary', 0);
    await reply.say('Looking');
    reply.mark('final', 5);
    await reply.say(' now.\n\nDone.');

    expect(reply.result().finalReply).toBe('Done.');
  });

  it('is unknown when the final message is empty', async () => {
    const { reply } = recorded();

    await reply.say('Looking.');
    reply.mark('final', 0);

    expect(reply.result().finalReply).toBeNull();
  });
});

it('rebuilds the visible reply with redaction when a snapshot corrects earlier text', async () => {
  const events: RunEvent[] = [];
  const reply = createReplyText(async (event) => events.push(event), ['SECRET']);
  await reply.write({ kind: 'text_delta', messageId: 'a', delta: 'first ', phase: 'commentary' });
  await reply.write({
    kind: 'text_delta',
    messageId: 'b',
    newMessage: true,
    delta: '\n\nlast',
    phase: 'final',
  });
  await reply.write({
    kind: 'text_delta',
    messageId: 'a',
    delta: 'updated SECRET ',
    replace: true,
  });
  await reply.flush();
  expect(reply.result().text).toContain('updated');
  expect(reply.result().text).not.toContain('first');
  expect(reply.result().finalReply).toBe('last');
  expect(JSON.stringify(events)).not.toContain('SECRET');
  expect(events).toContainEqual(expect.objectContaining({ activityType: 'spark.reply.replace' }));
});

it('does not count a title line it will hide as text that is still to show', async () => {
  const reply = createReplyText(async () => undefined, [], true);
  await reply.write({
    kind: 'text_delta',
    messageId: 'a',
    delta: 'Started.\n\nTitle: Show the river ',
  });
  expect(reply.soFar()).toEqual({ shown: 'Started.', held: 0 });
  await reply.write({ kind: 'text_delta', messageId: 'a', delta: 'paragraph' });
  expect(reply.soFar()).toEqual({ shown: 'Started.', held: 0 });
  await reply.write({
    kind: 'text_delta',
    messageId: 'b',
    newMessage: true,
    delta: '\n\nDone now.',
  });
  await reply.flush();
  expect(reply.result().text).toBe('Started.\n\nDone now.');
});

it('places a step before a title line that may still come back, not inside it', async () => {
  const reply = createReplyText(async () => undefined, [], true);
  await reply.write({
    kind: 'text_delta',
    messageId: 'a',
    delta: 'Started.\n\nTitle: Show the river\n\nBye now. ',
  });
  expect(reply.soFar()).toEqual({ shown: 'Started.', held: 0 });
  await reply.write({
    kind: 'text_delta',
    messageId: 'a',
    delta: 'This line is far too long to be a short sign-off.',
  });
  await reply.flush();
  expect(reply.result().text).toContain('Started.\n\nTitle: Show the river\n\nBye now.');
});

it('still counts held text that is no title', async () => {
  const reply = createReplyText(async () => undefined, [], true);
  await reply.write({ kind: 'text_delta', messageId: 'a', delta: 'Started.\n\nTit' });
  expect(reply.soFar()).toEqual({ shown: 'Started.', held: 5 });
});

describe('releasing the held word of a reply', () => {
  const shownBy = (events: readonly RunEvent[]) =>
    events.map((event) => ('delta' in event ? event.delta : '')).join('');

  it('shows the last word and keeps the count of held text right', async () => {
    const { events, reply } = recorded();
    await reply.write({ kind: 'text_delta', delta: 'Running the tests.' });
    expect(reply.soFar()).toEqual({ shown: 'Running the ', held: 6 });

    await reply.releaseWord();

    expect(shownBy(events)).toBe('Running the tests.');
    expect(reply.soFar()).toEqual({ shown: 'Running the tests.', held: 0 });
    await reply.write({ kind: 'text_delta', delta: '\n\nAll 3 pass.', phase: 'final' });
    await reply.flush();
    expect(shownBy(events)).toBe('Running the tests.\n\nAll 3 pass.');
    expect(reply.result().finalReply).toBe('All 3 pass.');
  });

  it('keeps the order when a card asks while the first text is still being written', async () => {
    const events: RunEvent[] = [];
    let start = () => {};
    const started = new Promise<void>((resolve) => (start = resolve));
    const reply = createReplyText(async (event) => {
      if (event.type === EventType.TEXT_MESSAGE_START) await started;
      events.push(event);
    });
    const writing = reply.write({ kind: 'text_delta', delta: 'May I run it?' });
    const releasing = reply.releaseWord();
    start();
    await Promise.all([writing, releasing]);

    expect(shownBy(events)).toBe('May I run it?');
  });

  it('still hides a title line', async () => {
    const events: RunEvent[] = [];
    const reply = createReplyText(async (event) => events.push(event), [], true);
    await reply.write({ kind: 'text_delta', delta: 'All done.\n\nTitle: Fix the clock' });
    await reply.releaseWord();
    expect(shownBy(events)).toBe('All done.');
    await reply.flush();
    expect(await reply.endTitle()).toMatchObject({ title: 'Fix the clock' });
    expect(reply.result().text).toBe('All done.');
  });
});
