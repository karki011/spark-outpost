import { describe, expect, it } from 'vitest';
import { createMessageEnds } from './claude-message-end.ts';
import { messageEnd } from './message-phase.ts';

const said = (text: string, sessionId = 's1') => ({
  jsonrpc: '2.0',
  method: 'session/update',
  params: {
    sessionId,
    update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text } },
  },
});
const complete = (parent: string | null = null, sessionId = 's1') => ({
  jsonrpc: '2.0',
  method: '_claude/sdkMessage',
  params: { sessionId, message: { type: 'assistant', parent_tool_use_id: parent, message: {} } },
});

function endsIn(messages: readonly unknown[]): number {
  const mark = createMessageEnds();
  return messages
    .flatMap((message) => mark(message))
    .filter((message) => {
      const { params } = message as { params: { update?: { _meta?: unknown } } };
      return messageEnd(params.update?._meta).length > 0;
    }).length;
}

describe('the end of a Claude message', () => {
  it('follows the complete message once Claude wrote text', () => {
    const mark = createMessageEnds();
    expect(mark(said('NOTED'))).toHaveLength(1);
    const [report, end] = mark(complete());
    expect(report).toEqual(complete());
    expect(end).toMatchObject({
      params: { sessionId: 's1', update: { content: { type: 'text', text: '' } } },
    });
  });

  it('is told once per text, and not for thinking or a tool call alone', () => {
    expect(endsIn([complete(), said('One'), complete(), complete()])).toBe(1);
  });

  it('is not told for a sub-agent’s message or another session', () => {
    expect(endsIn([said('One'), complete('toolu_1'), complete(null, 's2')])).toBe(0);
  });
});
