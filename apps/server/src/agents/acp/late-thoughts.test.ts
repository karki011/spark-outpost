import { expect, it } from 'vitest';
import { THINKING_STEP, createUpdateMapper } from './session-updates.ts';

const text = (value: string, messageId: string) =>
  ({
    sessionUpdate: 'agent_message_chunk',
    messageId,
    content: { type: 'text', text: value },
  }) as const;
const thought = (messageId: string) =>
  ({
    sessionUpdate: 'agent_thought_chunk',
    messageId,
    content: { type: 'text', text: 'a' },
  }) as const;

it('ignores a thought that arrives after its own message started its reply text', () => {
  const mapper = createUpdateMapper();
  mapper.map(text('Yes. The', 'm1'));
  expect(mapper.map(thought('m1'))).toEqual([]);
  expect(mapper.map(text(' rest', 'm1'))).toEqual([
    { kind: 'text_delta', delta: ' rest', messageId: 'm1' },
  ]);
  expect(mapper.map(thought('m2'))).toEqual([
    { kind: 'step_started', name: THINKING_STEP },
    { kind: 'thought_delta', delta: 'a', messageId: 'm2' },
  ]);
});

it('keeps a thought that follows a tool call in the same message', () => {
  const mapper = createUpdateMapper();
  mapper.map(text('Checking.', 'm1'));
  mapper.map({
    sessionUpdate: 'tool_call',
    toolCallId: 't',
    title: 'Read',
    kind: 'read',
    status: 'pending',
  });
  expect(mapper.map(thought('m1'))).toContainEqual({
    kind: 'thought_delta',
    delta: 'a',
    messageId: 'm1',
  });
});
