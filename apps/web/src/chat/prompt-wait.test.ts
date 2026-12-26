import { describe, expect, it } from 'vitest';
import {
  COMMAND_STARTED,
  EventType,
  PROMPT_SENT_ACTIVITY,
  type RunEvent,
} from '@spark-outpost/contracts';
import { applyRunEvent, initialRunProjection, type RunProjection } from './run-projection.ts';
import { awaitsReply } from './prompt-wait.ts';
import { leadStep } from './turn/live-label.ts';

const started: RunEvent = { type: EventType.RUN_STARTED, runId: 'r', threadId: 't' };

function promptSent(agent: unknown, at: number, extra: object = {}): RunEvent {
  return {
    type: EventType.ACTIVITY_SNAPSHOT,
    messageId: PROMPT_SENT_ACTIVITY,
    activityType: PROMPT_SENT_ACTIVITY,
    content: { agent },
    replace: true,
    timestamp: at,
    ...extra,
  } as RunEvent;
}

const note: RunEvent[] = [
  { type: EventType.STEP_STARTED, stepName: 'Using Smart Two' },
  { type: EventType.STEP_FINISHED, stepName: 'Using Smart Two' },
];
const text: RunEvent = { type: EventType.TEXT_MESSAGE_CONTENT, messageId: 'm', delta: 'Hello' };
const thought: RunEvent = { type: EventType.REASONING_START, messageId: 'th' };

function replay(events: readonly RunEvent[]): RunProjection {
  return events.reduce(
    (state, event, index) => applyRunEvent(state, index + 1, event),
    initialRunProjection,
  );
}

function lead(stream: RunProjection) {
  return leadStep({
    subagents: [],
    commands: [],
    steps: stream.steps,
    publishing: null,
    writing: stream.writing,
    prompt: stream.prompt,
    starting: !stream.replied,
  });
}

function label(stream: RunProjection): string {
  return lead(stream).label;
}

describe('the wait before the first agent output', () => {
  it('starts, then waits for the agent from the prompt-sent moment, then follows the output', () => {
    expect(label(initialRunProjection)).toBe('Starting');
    expect(label(replay([started]))).toBe('Starting');
    const waiting = replay([started, promptSent('Claude', 5_000)]);
    expect(waiting.prompt).toEqual({ agent: 'Claude', since: 5_000 });
    expect(label(waiting)).toBe('Waiting for Claude');
    const answering = replay([started, promptSent('Claude', 5_000), text]);
    expect(answering).toMatchObject({ prompt: null, replied: true });
    expect(label(answering)).toBe('Writing');
  });

  it('keeps Starting through the notes Spark adds before the prompt goes out', () => {
    const noted = replay([started, ...note]);
    expect(noted).toMatchObject({ prompt: null, replied: false });
    expect(label(noted)).toBe('Starting');
    expect(label(replay([started, ...note, promptSent('Codex', 9)]))).toBe('Waiting for Codex');
  });

  it.each([
    ['a thought', thought],
    ['a tool call', { type: EventType.TOOL_CALL_START, toolCallId: 'c', toolCallName: 'Read' }],
    ['a step', { type: EventType.STEP_STARTED, stepName: 'Reading your message' }],
    ['a command', { type: EventType.CUSTOM, name: COMMAND_STARTED, value: {} }],
  ] as [string, RunEvent][])('ends the wait at %s', (_name, output) => {
    const stream = replay([started, promptSent('Claude', 5_000), output]);
    expect(stream).toMatchObject({ prompt: null, replied: true });
  });

  it('goes back to Thinking, never to waiting, between steps once output has begun', () => {
    const stream = replay([
      started,
      promptSent('Claude', 5_000),
      { type: EventType.STEP_STARTED, stepName: 'Thinking' },
      thought,
      { type: EventType.STEP_FINISHED, stepName: 'Thinking' },
    ]);
    expect(label(stream)).toBe('Thinking');
  });

  it('ignores a later prompt in the same turn, such as a steered message', () => {
    const steered = replay([
      started,
      promptSent('Claude', 5_000),
      text,
      promptSent('Claude', 9_000),
    ]);
    expect(steered).toMatchObject({ prompt: null, replied: true });
    expect(label(steered)).toBe('Writing');
  });

  it('rebuilds the same label and clock when the events are replayed after a reload', () => {
    const events = [started, ...note, promptSent('Claude', 5_000)];
    const live = replay(events);
    const reloaded = replay(events);
    expect(reloaded.prompt).toEqual(live.prompt);
    expect(lead(reloaded)).toEqual(lead(live));
    expect(lead(reloaded)).toMatchObject({
      label: 'Waiting for Claude',
      since: 5_000,
      before: 'reply',
    });
  });

  it('never waits when the provider does not say the prompt was sent', () => {
    const silent = replay([started]);
    expect(label(silent)).toBe('Starting');
    const thinking = replay([started, { type: EventType.STEP_STARTED, stepName: 'Thinking' }]);
    expect(thinking).toMatchObject({ prompt: null, replied: true });
    expect(label(thinking)).toBe('Thinking');
    expect(label(replay([started, text]))).toBe('Writing');
    expect(
      label(replay([started, text, { type: EventType.TEXT_MESSAGE_END, messageId: 'm' }])),
    ).toBe('Thinking');
  });

  it('skips Starting when a live session takes the prompt at once', () => {
    const labels = [started, promptSent('Claude', 100)].map((_event, index, events) =>
      label(replay(events.slice(0, index + 1))),
    );
    expect(labels).toEqual(['Starting', 'Waiting for Claude']);
  });

  it('does not call a turn that already replied Starting while its events are still loading', () => {
    const loading = initialRunProjection;
    const none = { steps: 0, text: '', todo: false };
    expect(awaitsReply(loading, none)).toBe(true);
    expect(awaitsReply(loading, { ...none, steps: 2 })).toBe(false);
    expect(awaitsReply(loading, { ...none, text: 'Hello.' })).toBe(false);
    expect(awaitsReply(loading, { ...none, todo: true })).toBe(false);
    expect(awaitsReply(replay([started]), { ...none, steps: 2 })).toBe(true);
    expect(awaitsReply(replay([started, text]), none)).toBe(false);
  });

  it('ends the wait when the first agent output is a plan or a to-do list', () => {
    const activity = (activityType: string, extra: object = {}) =>
      ({
        type: EventType.ACTIVITY_SNAPSHOT,
        messageId: activityType,
        activityType,
        content: {},
        replace: true,
        ...extra,
      }) as RunEvent;
    const waiting = [started, promptSent('Claude', 5)];
    for (const type of ['todo', 'plan', 'plan_draft']) {
      const planned = replay([...waiting, activity(type)]);
      expect(planned).toMatchObject({ prompt: null, replied: true });
      expect(label(planned)).toBe('Thinking');
    }
    expect(replay([...waiting, activity('todo', { subagentRunId: 's' })]).replied).toBe(false);
    expect(replay([...waiting, activity('orchestration')]).replied).toBe(false);
    const early = replay([started, activity('todo'), promptSent('Claude', 5)]);
    expect(early).toMatchObject({ prompt: { agent: 'Claude' }, replied: false });
    expect(label(early)).toBe('Waiting for Claude');
  });

  it('ignores a malformed event and one from a sub-agent', () => {
    expect(replay([started, promptSent('', 5)]).prompt).toBeNull();
    expect(replay([started, promptSent(7, 5)]).prompt).toBeNull();
    expect(replay([started, promptSent('Claude', 5, { subagentRunId: 's' })]).prompt).toBeNull();
    const subagentText = { ...text, subagentRunId: 's' } as RunEvent;
    expect(replay([started, promptSent('Claude', 5), subagentText]).prompt).not.toBeNull();
  });
});
