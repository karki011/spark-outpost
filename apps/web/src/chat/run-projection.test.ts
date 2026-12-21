import { describe, expect, it } from 'vitest';
import {
  APPROVAL_REQUESTED,
  EventType,
  OWN_SUBAGENT_METADATA,
  SUBAGENTS_ACTIVITY,
  TURN_WATCH_ACTIVITY,
  modelSwitchText,
  type RunEvent,
} from '@spark-outpost/contracts';
import {
  applyRunEvent,
  initialRunProjection,
  shownSteps,
  shownText,
  streamLeads,
  viewSteps,
  type RunProjection,
} from './run-projection.ts';
import { approval } from './approvals/test-approval.ts';

const events: RunEvent[] = [
  { type: EventType.RUN_STARTED, runId: 'r', threadId: 't' },
  { type: EventType.STEP_STARTED, stepName: 'Reading' },
  { type: EventType.STEP_FINISHED, stepName: 'Reading' },
  { type: EventType.TEXT_MESSAGE_START, messageId: 'm', role: 'assistant' },
  { type: EventType.TEXT_MESSAGE_CONTENT, messageId: 'm', delta: 'Hello ' },
  { type: EventType.TEXT_MESSAGE_CONTENT, messageId: 'm', delta: 'world' },
  { type: EventType.TEXT_MESSAGE_END, messageId: 'm' },
  { type: EventType.RUN_FINISHED, runId: 'r', threadId: 't', outcome: { type: 'success' } },
];

function replay(list: [number, RunEvent][]): RunProjection {
  return list.reduce(
    (state, [seq, event]) => applyRunEvent(state, seq, event),
    initialRunProjection,
  );
}

describe('applyRunEvent', () => {
  it('does not count a watchdog record as output from the agent', () => {
    const before = replay([[1, { ...events[0]!, timestamp: 1_000 }]]);
    const after = applyRunEvent(before, 2, {
      type: EventType.ACTIVITY_SNAPSHOT,
      messageId: 'w',
      activityType: TURN_WATCH_ACTIVITY,
      content: { state: 'prompt', quiet: true },
      timestamp: 90_000,
    } as RunEvent);

    expect(after.lastAt).toBe(1_000);
    expect(after.lastSeq).toBe(1);
  });

  it('marks the turn as writing while its own reply text streams, until a step or the end', () => {
    const at = (count: number) => replay(events.slice(0, count).map((event, i) => [i + 1, event]));
    expect(at(4).writing).toBe(false);
    expect(at(5).writing).toBe(true);
    expect(at(7).writing).toBe(false);
    const sub = applyRunEvent(at(4), 9, {
      type: EventType.TEXT_MESSAGE_CONTENT,
      messageId: 's',
      delta: 'x',
      subagentRunId: 'child',
    } as RunEvent);
    expect(sub.writing).toBe(false);
    expect(
      applyRunEvent(at(5), 9, { type: EventType.STEP_STARTED, stepName: 'Read' }).writing,
    ).toBe(false);
    const childStep = {
      type: EventType.STEP_STARTED,
      stepName: 'Read',
      subagentRunId: 'child',
    } as RunEvent;
    expect(applyRunEvent(at(5), 9, childStep).writing).toBe(true);
  });

  it('notes how much reply text had arrived when each card was asked, once', () => {
    const asked = (id: string): RunEvent => ({
      type: EventType.CUSTOM,
      name: APPROVAL_REQUESTED,
      value: { ...approval, id },
    });
    const state = replay([
      [1, { type: EventType.TEXT_MESSAGE_START, messageId: 'm', role: 'assistant' }],
      [2, { type: EventType.TEXT_MESSAGE_CONTENT, messageId: 'm', delta: 'Creating it. ' }],
      [3, asked(approval.id)],
      [4, { type: EventType.TEXT_MESSAGE_CONTENT, messageId: 'm', delta: 'Done.' }],
      [5, asked(approval.id)],
      [6, { type: EventType.TEXT_MESSAGE_END, messageId: 'm', timestamp: 42 }],
    ]);
    expect(state.approvalAt).toEqual({ [approval.id]: 13 });
    expect(state.replyEnd?.at).toBe(42);
  });

  it('builds steps, text, and the final status', () => {
    const state = replay(events.map((event, index) => [index + 1, event]));
    expect(state).toMatchObject({
      status: 'succeeded',
      steps: [{ name: 'Reading', done: true }],
      text: 'Hello world',
      lastSeq: 8,
    });
  });

  it("keeps a worker's reply in the chat run out of the chat's own text", () => {
    const worker = { subagentRunId: 'w' };
    const withWorker: RunEvent[] = [
      events[0]!,
      { type: EventType.SUBAGENT_STARTED, name: 'conversation', ...worker },
      { type: EventType.TEXT_MESSAGE_START, messageId: 'a', role: 'assistant', ...worker },
      { type: EventType.TEXT_MESSAGE_CONTENT, messageId: 'a', delta: 'Still building.', ...worker },
      { type: EventType.TEXT_MESSAGE_END, messageId: 'a', ...worker },
      { type: EventType.SUBAGENT_FINISHED, ...worker },
      ...events.slice(3),
    ];
    const state = replay(withWorker.map((event, index) => [index + 1, event]));
    expect(state).toMatchObject({ status: 'succeeded', text: 'Hello world' });
  });

  it("lists the agent's own sub-agents with their current step and what the agent waits on", () => {
    const own = { subagentRunId: 's1' };
    const live: RunEvent[] = [
      events[0]!,
      {
        type: EventType.SUBAGENT_STARTED,
        name: 'Explore',
        description: 'Find the routes',
        metadata: OWN_SUBAGENT_METADATA,
        ...own,
      },
      {
        type: EventType.ACTIVITY_SNAPSHOT,
        messageId: SUBAGENTS_ACTIVITY,
        activityType: SUBAGENTS_ACTIVITY,
        content: { waitingOn: 1 },
        replace: true,
      },
      { type: EventType.STEP_STARTED, stepName: 'Read routes.ts', ...own },
    ];
    const state = replay(live.map((event, index) => [index + 1, event]));
    expect(state.subagents.waitingOn).toBe(1);
    expect(state.subagents.rows).toEqual([
      expect.objectContaining({ name: 'Explore', state: 'working', step: 'Read routes.ts' }),
    ]);
    expect(state.steps).toEqual([{ name: 'Read routes.ts', done: false, subagent: true }]);
    const ended = applyRunEvent(state, 9, { type: EventType.SUBAGENT_FINISHED, ...own });
    expect(ended.subagents.rows[0]).toMatchObject({ state: 'done', step: null });
  });

  it('lists no sub-agents for the worker of a stored crew turn', () => {
    const crew: RunEvent[] = [
      events[0]!,
      { type: EventType.SUBAGENT_STARTED, name: 'conversation', subagentRunId: 'w' },
    ];
    expect(replay(crew.map((event, index) => [index + 1, event])).subagents.rows).toEqual([]);
  });

  it('keeps a step open when it was only closed because the run stopped', () => {
    const state = replay([
      [1, { type: EventType.STEP_STARTED, stepName: 'Running tests' }],
      [
        2,
        {
          type: EventType.STEP_FINISHED,
          stepName: 'Running tests',
          metadata: { spark: { interrupted: true } },
        },
      ],
      [
        3,
        { type: EventType.RUN_FINISHED, runId: 'r', threadId: 't', outcome: { type: 'cancelled' } },
      ],
    ]);
    expect(state.steps).toEqual([{ name: 'Running tests', done: false }]);
    expect(state.status).toBe('cancelled');
  });

  it('carries the diffs of a finished edit onto its step and its view', () => {
    const diffs = [{ path: 'a.ts', added: 1, removed: 0, oldText: null, newText: 'x\n' }];
    const state = replay([
      [1, { type: EventType.STEP_STARTED, stepName: 'Edit `a.ts`' }],
      [
        2,
        {
          type: EventType.STEP_FINISHED,
          stepName: 'Edit `a.ts`',
          metadata: { spark: { diffs } },
        },
      ],
    ]);
    expect(state.steps[0]?.diffs).toEqual(diffs);
    expect(viewSteps(state.steps)[0]?.diffs).toEqual(diffs);
  });

  it('finishes the step of the tool call that ended, not every step with that name', () => {
    const started = (toolCallId: string): RunEvent => ({
      type: EventType.STEP_STARTED,
      stepName: 'Search',
      metadata: { spark: { toolCallId } },
    });
    const state = replay([
      [1, started('a')],
      [2, started('b')],
      [
        3,
        {
          type: EventType.STEP_FINISHED,
          stepName: 'Search',
          metadata: { spark: { toolCallId: 'b' } },
        },
      ],
    ]);
    expect(state.steps.map((step) => step.done)).toEqual([false, true]);
  });

  it('finishes the oldest open step by name when a run has no tool call ids', () => {
    const state = replay([
      [1, { type: EventType.STEP_STARTED, stepName: 'Search' }],
      [2, { type: EventType.STEP_STARTED, stepName: 'Search' }],
      [3, { type: EventType.STEP_FINISHED, stepName: 'Search' }],
    ]);
    expect(state.steps).toEqual([
      { name: 'Search', done: true },
      { name: 'Search', done: false },
    ]);
  });

  it('keeps thinking text with its Thinking step and ignores tool call events', () => {
    const state = replay([
      [1, { type: EventType.STEP_STARTED, stepName: 'Thinking' }],
      [2, { type: EventType.REASONING_START, messageId: 'th' }],
      [3, { type: EventType.REASONING_MESSAGE_START, messageId: 'th', role: 'reasoning' }],
      [4, { type: EventType.REASONING_MESSAGE_CONTENT, messageId: 'th', delta: 'Check ' }],
      [5, { type: EventType.REASONING_MESSAGE_CONTENT, messageId: 'th', delta: 'the tests' }],
      [6, { type: EventType.REASONING_MESSAGE_END, messageId: 'th' }],
      [7, { type: EventType.REASONING_END, messageId: 'th' }],
      [8, { type: EventType.STEP_FINISHED, stepName: 'Thinking' }],
      [9, { type: EventType.TOOL_CALL_START, toolCallId: 'a', toolCallName: 'Read' }],
      [10, { type: EventType.TOOL_CALL_ARGS, toolCallId: 'a', delta: '{}' }],
      [11, { type: EventType.TOOL_CALL_END, toolCallId: 'a' }],
      [12, { type: EventType.TOOL_CALL_RESULT, toolCallId: 'a', messageId: 'm', content: 'ok' }],
    ]);
    expect(state.steps).toEqual([
      { name: 'Thinking', done: true, reasoningId: 'th', thought: 'Check the tests' },
    ]);
    expect(viewSteps(state.steps)).toEqual([
      { name: 'Thinking', status: 'done', reasoningId: 'th', thought: 'Check the tests' },
    ]);
    expect(state.lastSeq).toBe(12);
  });

  it('does not attach thinking to a step that already finished', () => {
    const state = replay([
      [1, { type: EventType.STEP_STARTED, stepName: 'Reading' }],
      [2, { type: EventType.STEP_FINISHED, stepName: 'Reading' }],
      [3, { type: EventType.REASONING_START, messageId: 'th' }],
      [4, { type: EventType.REASONING_MESSAGE_CONTENT, messageId: 'th', delta: 'lost' }],
    ]);
    expect(state.steps).toEqual([{ name: 'Reading', done: true }]);
  });

  it('ignores replayed events it has already applied', () => {
    const numbered = events.map((event, index): [number, RunEvent] => [index + 1, event]);
    const withReplay = [...numbered.slice(0, 6), ...numbered.slice(3)];
    expect(replay(withReplay).text).toBe('Hello world');
  });

  it('reports cancellation and errors', () => {
    const cancelled = applyRunEvent(initialRunProjection, 1, {
      type: EventType.RUN_FINISHED,
      runId: 'r',
      threadId: 't',
      outcome: { type: 'cancelled' },
    });
    expect(cancelled.status).toBe('cancelled');
    const failed = applyRunEvent(initialRunProjection, 1, {
      type: EventType.RUN_ERROR,
      message: 'Rate limit reached',
    });
    expect(failed).toMatchObject({ status: 'failed', error: 'Rate limit reached' });
  });
});

describe('a model switch during a run', () => {
  const change = {
    provider: 'codex',
    signIn: 'ChatGPT sign-in',
    from: { id: 'gpt-6.1-sol', label: 'GPT-6.1 Sol' },
    to: { id: 'gpt-6-sol', label: '6 Sol' },
    learned: true,
  };
  const activity = (content: Record<string, unknown>): RunEvent => ({
    type: EventType.ACTIVITY_SNAPSHOT,
    messageId: 'model_switch',
    activityType: 'model_switch',
    content,
    replace: true,
  });

  it('is kept for the live note and ignores a malformed payload', () => {
    expect(replay([[1, activity(change)]]).modelSwitch).toEqual(change);
    expect(replay([[1, activity({ from: 'x' })]]).modelSwitch).toBeNull();
    expect(modelSwitchText(change)).toBe(
      "Your ChatGPT sign-in can't use GPT-6.1 Sol, so this turn ran on 6 Sol instead.",
    );
  });
});

describe("the agent's to-do during a run", () => {
  const todo = (entries: unknown[]): RunEvent => ({
    type: EventType.ACTIVITY_SNAPSHOT,
    messageId: 'todo',
    activityType: 'todo',
    content: { entries },
    replace: true,
  });
  const entry = (content: string, status: string) => ({ content, priority: 'medium', status });

  it('starts empty and keeps the latest list as items tick', () => {
    expect(initialRunProjection.todo).toBeNull();
    const state = replay([
      [1, todo([entry('Read', 'in_progress'), entry('Fix', 'pending')])],
      [2, todo([entry('Read', 'completed'), entry('Fix', 'in_progress')])],
    ]);
    expect(state.todo?.map((item) => item.status)).toEqual(['completed', 'in_progress']);
  });

  it('ignores a malformed list and keeps the last good one', () => {
    const state = replay([
      [1, todo([entry('Read', 'completed')])],
      [2, todo([{ content: 'Read', status: 'nonsense' }])],
    ]);
    expect(state.todo).toEqual([entry('Read', 'completed')]);
  });
});

describe('a run that repeats a tool call', () => {
  const repeat = (content: unknown): RunEvent => ({
    type: EventType.ACTIVITY_SNAPSHOT,
    messageId: 'tool_repeat',
    activityType: 'tool_repeat',
    content: content as Record<string, unknown>,
    replace: true,
  });

  it('shows the latest count and clears once a file changed', () => {
    expect(initialRunProjection.repeating).toBeNull();
    const shown = { repeating: true, what: 'same command', count: 4, call: 'Run `pnpm test`' };
    const state = replay([
      [1, repeat(shown)],
      [2, repeat({ ...shown, count: 5 })],
    ]);
    expect(state.repeating).toBe('Repeating · same command 5 times');
    expect(
      replay([
        [1, repeat(shown)],
        [2, repeat({ repeating: false })],
      ]).repeating,
    ).toBeNull();
  });

  it('ignores a malformed record', () => {
    expect(replay([[1, repeat({ repeating: 'yes' })]]).repeating).toBeNull();
  });
});

describe('viewSteps', () => {
  it('folds a failure note into the step it names and keeps open steps open', () => {
    expect(
      viewSteps([
        { name: 'Read `a.ts`', done: true },
        { name: 'Failed: Read `a.ts`', done: true },
        { name: 'Search', done: false },
        { name: 'Failed: Unknown', done: true },
        { name: 'Run `pnpm test`', done: true },
        { name: 'Stopped: Run `pnpm test`', done: true },
      ]),
    ).toEqual([
      { name: 'Read `a.ts`', status: 'failed' },
      { name: 'Search', status: 'open' },
      { name: 'Failed: Unknown', status: 'done' },
      { name: 'Run `pnpm test`', status: 'stopped' },
    ]);
  });
});

describe('shownText', () => {
  const streaming: RunProjection = {
    ...initialRunProjection,
    status: 'running',
    text: 'Hello wor',
    lastSeq: 7,
  };
  const done: RunProjection = { ...streaming, status: 'succeeded', text: 'Hello world' };

  it('keeps the streamed text while the run is live, even if a refetch has the final text', () => {
    expect(shownText(streaming, 'Hello world', false)).toBe('Hello wor');
  });

  it('keeps the streamed text while the stream catches up to a finished run', () => {
    expect(streamLeads(streaming, true)).toBe(true);
    expect(shownText(streaming, 'Hello world', true)).toBe('Hello wor');
  });

  it('hands over to the persisted text once the stream has finished', () => {
    expect(streamLeads(done, true)).toBe(false);
    expect(shownText(done, 'Hello world!', true)).toBe('Hello world!');
  });

  it('keeps the streamed text until the persisted message arrives', () => {
    expect(shownText(done, undefined, true)).toBe('Hello world');
  });

  it('uses the persisted text for a finished run that never streamed', () => {
    expect(streamLeads(initialRunProjection, true)).toBe(false);
    expect(shownText(initialRunProjection, 'Stored reply', true)).toBe('Stored reply');
  });
});

describe('shownSteps', () => {
  const saved = [{ name: 'Thinking', done: true, reasoningId: 'th' }];
  const stream = { steps: [{ name: 'Thinking', done: true, reasoningId: 'th', thought: 'live' }] };

  it('shows the stream while it leads or nothing is saved yet', () => {
    expect(shownSteps(stream, saved, true)).toBe(stream.steps);
    expect(shownSteps(stream, [], false)).toBe(stream.steps);
  });

  it('keeps thinking text already streamed once the saved steps take over', () => {
    expect(shownSteps(stream, saved, false)).toEqual(stream.steps);
    expect(shownSteps({ steps: [] }, saved, false)).toBe(saved);
  });

  it('keeps the time of the last event when it carries one, and forgets it when it does not', () => {
    const step = applyRunEvent(initialRunProjection, 1, {
      type: EventType.STEP_FINISHED,
      stepName: 'Read `a.ts`',
      timestamp: 1_000,
    });
    expect(step.lastAt).toBe(1_000);
    const text = applyRunEvent(step, 2, {
      type: EventType.TEXT_MESSAGE_CONTENT,
      messageId: 'm',
      delta: 'Hi',
    });
    expect(text.lastAt).toBeNull();
  });
});

it('replaces streamed text on an authoritative correction before later deltas', () => {
  const old = applyRunEvent(initialRunProjection, 1, {
    type: EventType.TEXT_MESSAGE_CONTENT,
    messageId: 'm',
    delta: 'abc',
  });
  const fixed = applyRunEvent(old, 2, {
    type: EventType.ACTIVITY_SNAPSHOT,
    activityType: 'spark.reply.replace',
    messageId: 'm',
    content: { text: 'axc' },
    replace: true,
  });
  const appended = applyRunEvent(fixed, 3, {
    type: EventType.TEXT_MESSAGE_CONTENT,
    messageId: 'm',
    delta: 'd',
  });
  expect(appended.text).toBe('axcd');
});
