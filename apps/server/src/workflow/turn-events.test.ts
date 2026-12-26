import type { SessionUpdate } from '@agentclientprotocol/sdk/unstable';
import { describe, expect, it } from 'vitest';
import {
  EventType,
  PROMPT_SENT_ACTIVITY,
  promptSentSchema,
  stepMark,
  type RunEvent,
} from '@spark-outpost/contracts';
import { createTurnMapper } from '../agents/acp/subagent-updates.ts';
import type { ProviderOutput } from '../providers/provider.ts';
import { createTurnEvents } from './turn-events.ts';

async function eventsFor(outputs: readonly ProviderOutput[], close = true): Promise<RunEvent[]> {
  const written: RunEvent[] = [];
  const events = createTurnEvents({
    append: async (event) => {
      written.push(event);
    },
    secretValues: ['hunter2-value'],
  });
  for (const output of outputs) await events.observe(output);
  if (close) await events.close();
  return written;
}

const types = (events: readonly RunEvent[]) => events.map((event) => event.type);
const step = (kind: 'step_started' | 'step_finished', name: string): ProviderOutput => ({
  kind,
  name,
  tool: true,
});

describe('turn events', () => {
  it('stores the prompt-sent moment as one timed activity that names the agent', async () => {
    const written: RunEvent[] = [];
    const events = createTurnEvents({
      append: async (event) => void written.push(event),
      secretValues: [],
      now: () => 1_234,
    });
    await events.observe({ kind: 'prompt_sent', agent: `  ${'Claude '.repeat(30)}` });
    await events.observe({ kind: 'prompt_sent', agent: 'Claude' });
    await events.close();
    expect(written).toHaveLength(1);
    const [event] = written;
    expect(event).toMatchObject({
      type: EventType.ACTIVITY_SNAPSHOT,
      messageId: PROMPT_SENT_ACTIVITY,
      activityType: PROMPT_SENT_ACTIVITY,
      replace: true,
      timestamp: 1_234,
    });
    const content = event!.type === EventType.ACTIVITY_SNAPSHOT ? event!.content : null;
    expect(promptSentSchema.parse(content).agent).toMatch(/^Claude Claude/);
    expect(promptSentSchema.parse(content).agent.length).toBeLessThanOrEqual(80);
  });

  it('opens one step for two calls with the same name and closes it after the last', async () => {
    const events = await eventsFor([
      { kind: 'tool_started', id: 'a', name: 'Search' },
      step('step_started', 'Search'),
      { kind: 'tool_started', id: 'b', name: 'Search' },
      step('step_started', 'Search'),
      { kind: 'tool_input', id: 'a', input: { q: 1 }, secret: false },
      { kind: 'tool_result', id: 'a', output: 'one', secret: false },
      step('step_finished', 'Search'),
      { kind: 'tool_input', id: 'b', input: null, secret: false },
      { kind: 'tool_result', id: 'b', output: '', secret: false },
      step('step_finished', 'Search'),
    ]);
    expect(types(events)).toEqual([
      'TOOL_CALL_START',
      'STEP_STARTED',
      'TOOL_CALL_START',
      'TOOL_CALL_ARGS',
      'TOOL_CALL_END',
      'TOOL_CALL_RESULT',
      'TOOL_CALL_END',
      'TOOL_CALL_RESULT',
      'STEP_FINISHED',
    ]);
    expect(stepMark(events[1]!)).toEqual({ toolCallId: 'a' });
    expect(stepMark(events.at(-1)!)).toEqual({ toolCallId: 'a' });
  });

  it('marks each failed plan approval step with the id of its own tool call', async () => {
    const mapper = createTurnMapper('Fake', false);
    const declined = (toolCallId: string): SessionUpdate[] => [
      {
        sessionUpdate: 'tool_call',
        toolCallId,
        title: 'Approve Plan',
        kind: 'switch_mode',
        status: 'pending',
      },
      { sessionUpdate: 'tool_call_update', toolCallId, status: 'failed' },
    ];
    const updates = [...declined('plan-1'), ...declined('plan-2')];
    const events = await eventsFor(updates.flatMap((update) => mapper.map(update)));
    const marks = events.map((event) => ({ type: event.type, ...stepMark(event) }));
    const planSteps = marks.filter((mark) => mark.toolKind === 'switch_mode');
    expect(planSteps.map((mark) => [mark.type, mark.toolCallId])).toEqual([
      ['STEP_STARTED', 'plan-1'],
      ['STEP_FINISHED', 'plan-1'],
      ['STEP_STARTED', 'plan-2'],
      ['STEP_FINISHED', 'plan-2'],
    ]);
  });

  it("marks the agent's wait for its sub-agents on the step it opens", async () => {
    const events = await eventsFor([
      { kind: 'step_started', name: 'Waiting for sub-agents', tool: true, waits: true },
      { kind: 'step_started', name: 'Read a.ts', tool: true },
    ]);
    const marks = events.flatMap((event) =>
      event.type === EventType.STEP_STARTED ? [stepMark(event).waits ?? false] : [],
    );
    expect(marks).toEqual([true, false]);
  });

  it('ignores a repeated start, input or result, and anything for a call it never saw', async () => {
    const events = await eventsFor([
      { kind: 'tool_result', id: 'ghost', output: 'x', secret: false },
      { kind: 'tool_input', id: 'ghost', input: {}, secret: false },
      { kind: 'tool_started', id: 'a', name: 'Read' },
      { kind: 'tool_started', id: 'a', name: 'Read' },
      { kind: 'tool_result', id: 'a', output: 'early', secret: false },
      { kind: 'tool_input', id: 'a', input: { path: 'a.ts' }, secret: false },
      { kind: 'tool_input', id: 'a', input: { path: 'b.ts' }, secret: false },
      step('step_finished', 'Never started'),
    ]);
    expect(types(events)).toEqual(['TOOL_CALL_START', 'TOOL_CALL_ARGS', 'TOOL_CALL_END']);
  });

  it('streams thinking as one span, redacted, and ends it when the Thinking step finishes', async () => {
    const events = await eventsFor(
      [
        { kind: 'step_started', name: 'Thinking' },
        { kind: 'thought_delta', delta: 'use hunter2-value ' },
        { kind: 'thought_delta', delta: 'then stop' },
        { kind: 'step_finished', name: 'Thinking' },
      ],
      false,
    );
    expect(types(events).filter((type) => type !== EventType.REASONING_MESSAGE_CONTENT)).toEqual([
      'STEP_STARTED',
      'REASONING_START',
      'REASONING_MESSAGE_START',
      'REASONING_MESSAGE_END',
      'REASONING_END',
      'STEP_FINISHED',
    ]);
    const text = events.flatMap((event) =>
      event.type === EventType.REASONING_MESSAGE_CONTENT ? [event.delta] : [],
    );
    expect(text.join('')).toBe('use [redacted:secret_value] then stop');
  });

  it('rebuilds all thought messages in order when one is corrected', async () => {
    const events = await eventsFor([
      { kind: 'thought_delta', messageId: 'a', delta: 'first hunter2-value ' },
      { kind: 'thought_delta', messageId: 'b', delta: 'old ' },
      { kind: 'thought_delta', messageId: 'c', delta: 'last' },
      { kind: 'thought_delta', messageId: 'b', delta: 'new ', replace: true },
    ]);
    let text = '';
    for (const event of events) {
      if (
        event.type === EventType.ACTIVITY_SNAPSHOT &&
        event.activityType === 'spark.thought.replace'
      )
        text = '';
      if (event.type === EventType.REASONING_MESSAGE_CONTENT) text += event.delta;
    }
    expect(text).toBe('first [redacted:secret_value] new last');
    expect(JSON.stringify(events)).not.toContain('hunter2-value');
  });

  it('ends thinking that is still open when the turn closes, and only once', async () => {
    const written: RunEvent[] = [];
    const events = createTurnEvents({
      append: async (event) => {
        written.push(event);
      },
      secretValues: [],
    });
    await events.observe({ kind: 'thought_delta', delta: 'half a thought' });
    await events.close();
    await events.close();
    expect(types(written).slice(-2)).toEqual(['REASONING_MESSAGE_END', 'REASONING_END']);
    expect(types(written).filter((type) => type === EventType.REASONING_END)).toHaveLength(1);
  });

  it('marks where a step started in the reply and stamps its start and finish times', async () => {
    const written: RunEvent[] = [];
    let clock = 1_000;
    const events = createTurnEvents({
      append: async (event) => {
        written.push(event);
      },
      secretValues: [],
      replySoFar: () => ({ shown: 'First I look.', held: 2 }),
      now: () => (clock += 500),
    });
    await events.observe({ kind: 'step_started', name: 'Read a.ts', tool: true });
    await events.observe({ kind: 'step_finished', name: 'Read a.ts', tool: true });
    const [started, finished] = written;
    expect(stepMark(started!)).toEqual({
      textOffset: 15,
      textBefore: 'First I look.',
      textHeld: 2,
    });
    expect(started!.timestamp).toBe(1_500);
    expect(stepMark(finished!)).toEqual({});
    expect(finished!.timestamp).toBe(2_000);
  });

  it("names a file step by the agent's own path, spaces and commas included", async () => {
    const written = await eventsFor([
      {
        kind: 'step_started',
        name: 'Read `My File.ts`',
        tool: true,
        toolKind: 'read',
        target: '/repo/My, File.ts:4 {"file_path":"/repo/My, File.ts"}',
        path: '/repo/My, File.ts',
      },
      { kind: 'step_started', name: 'Edit', tool: true, toolKind: 'edit', target: '{"a":1}' },
    ]);
    const marks = written.filter((event) => event.type === EventType.STEP_STARTED).map(stepMark);
    expect(marks).toEqual([
      { toolKind: 'read', target: '/repo/My, File.ts' },
      { toolKind: 'edit' },
    ]);
  });

  it('keeps a callout target on any step, with secret values taken out', async () => {
    const written = await eventsFor([
      {
        kind: 'step_started',
        name: 'Opening a page in the browser',
        tool: true,
        toolKind: 'other',
        toolName: 'mcp__spark__spark_browser_open',
        callout: 'cloudzero.com',
      },
      {
        kind: 'step_started',
        name: 'Searched the web',
        tool: true,
        callout: 'docs for hunter2-value',
      },
    ]);
    const marks = written.filter((event) => event.type === EventType.STEP_STARTED).map(stepMark);
    expect(marks[0]).toMatchObject({ toolKind: 'other', target: 'cloudzero.com' });
    expect(marks[1]!.target).not.toContain('hunter2-value');
    expect(marks[1]!.target).toMatch(/^docs for /);
  });

  it('stores the tool name on the step, from the start or else from the finish', async () => {
    const long = `mcp__server__${'x'.repeat(200)}`;
    const events = await eventsFor([
      {
        kind: 'step_started',
        name: 'Bash `ls`',
        tool: true,
        toolKind: 'execute',
        toolName: 'Bash',
      },
      { kind: 'step_finished', name: 'Bash `ls`', tool: true, toolKind: 'execute' },
      { kind: 'step_started', name: 'Late', tool: true },
      { kind: 'step_finished', name: 'Late', tool: true, toolName: 'WebSearch' },
      { kind: 'step_started', name: 'Long', tool: true, toolName: long },
    ]);
    const marks = events
      .filter((event) => event.type === 'STEP_STARTED' || event.type === 'STEP_FINISHED')
      .map((event) => stepMark(event).toolName);
    expect(marks).toEqual(['Bash', 'Bash', undefined, 'WebSearch', long.slice(0, 120)]);
  });
});
