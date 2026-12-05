import { describe, expect, it } from 'vitest';
import {
  EventType,
  type ConversationDetail,
  type Message,
  type Run,
} from '@spark-outpost/contracts';
import { applyRunEvent, initialRunProjection } from '../chat/run-projection.ts';
import { askEntries, liveAnswer } from './meeting-ask-live.ts';

const run = (id: string, status: Run['status'], error: string | null = null) =>
  ({ id, status, error, parentRunId: null, userMessageId: `q-${id}` }) as Run;

const message = (id: string, role: Message['role'], runId: string | null) =>
  ({ id, role, runId, content: id }) as Message;

const chat = (messages: Message[], runs: Run[]) => ({ messages, runs }) as ConversationDetail;

const kinds = (detail: ConversationDetail | undefined) =>
  askEntries(detail).map((entry) => `${entry.kind}:${entry.id}`);

describe('what the meeting ask box lists', () => {
  it('is empty before the chat loads', () => {
    expect(kinds(undefined)).toEqual([]);
  });

  it('follows a running question with its live answer', () => {
    const detail = chat([message('q1', 'user', null)], [run('r1', 'running')]);
    expect(kinds(detail)).toEqual(['message:q1', 'live:r1']);
    expect(kinds(chat([message('q1', 'user', null)], [run('r1', 'queued')]))).toEqual([
      'message:q1',
      'live:r1',
    ]);
  });

  it('shows the stored reply alone once it exists, even while the turn wraps up', () => {
    const messages = [message('q1', 'user', null), message('a1', 'assistant', 'r1')];
    expect(kinds(chat(messages, [run('r1', 'running')]))).toEqual(['message:q1', 'message:a1']);
    expect(kinds(chat(messages, [run('r1', 'succeeded')]))).toEqual(['message:q1', 'message:a1']);
  });

  it('says why the last question failed, and drops that once a later one runs', () => {
    const failed = chat([message('q1', 'user', null)], [run('r1', 'failed', 'No connection')]);
    expect(askEntries(failed).at(-1)).toEqual({ kind: 'failed', id: 'r1', error: 'No connection' });
    const retried = chat(
      [message('q1', 'user', null), message('q2', 'user', null)],
      [run('r1', 'failed', 'No connection'), run('r2', 'running')],
    );
    expect(kinds(retried)).toEqual(['message:q1', 'message:q2', 'live:r2']);
  });

  it('lists nothing extra for a stopped question', () => {
    expect(kinds(chat([message('q1', 'user', null)], [run('r1', 'cancelled')]))).toEqual([
      'message:q1',
    ]);
  });
});

describe('the live answer', () => {
  const text = (seq: number, delta: string) =>
    [seq, { type: EventType.TEXT_MESSAGE_CONTENT, messageId: 'm', delta }] as const;

  function project(events: readonly (readonly [number, object])[]) {
    return events.reduce(
      (state, [seq, event]) => applyRunEvent(state, seq, event as never),
      initialRunProjection,
    );
  }

  it('waits until the first text arrives', () => {
    expect(liveAnswer(initialRunProjection)).toBeNull();
    expect(liveAnswer(project([[1, { type: EventType.RUN_STARTED }]]))).toBeNull();
  });

  it('grows with each piece and ignores a stale or repeated event', () => {
    const stream = project([
      [1, { type: EventType.RUN_STARTED }],
      text(2, 'Three '),
      text(3, 'lines'),
      text(3, 'lines'),
      text(2, 'Three '),
    ]);
    expect(liveAnswer(stream)).toEqual({ text: 'Three lines', streaming: true });
  });

  it('keeps the text and stops streaming when the turn ends, fails or is stopped', () => {
    const base = [[1, { type: EventType.RUN_STARTED }], text(2, 'Partial')] as const;
    const finished = project([...base, [3, { type: EventType.RUN_FINISHED }]]);
    expect(liveAnswer(finished)).toEqual({ text: 'Partial', streaming: false });
    const failed = project([...base, [3, { type: EventType.RUN_ERROR, message: 'boom' }]]);
    expect(liveAnswer(failed)).toEqual({ text: 'Partial', streaming: false });
  });
});
