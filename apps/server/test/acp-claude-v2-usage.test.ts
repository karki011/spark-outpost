import { V2Session } from '@agentclientprotocol/claude-agent-acp/dist/v2/session.js';
import { expect, it, vi } from 'vitest';
import { parseRequestUsage, SDK_MESSAGE_METHOD } from '../src/agents/acp/request-usage.ts';

it('emits only live, opted-in, top-level Claude v2 usage without message content', async () => {
  const notify = vi.fn(async (_method: string, _params: unknown) => {});
  const Session = V2Session as unknown as new (...args: unknown[]) => {
    handle(message: unknown): Promise<void> | void;
    emitAssistantUsage?: boolean;
  };
  const connection = {
    translator: { updates: () => [] },
    air: {},
    promptSuggestions: {},
    logger: console,
    ctx: { notify },
    send: vi.fn(),
    sessionTurnStarted: vi.fn(),
    sessionIndexChanged: vi.fn(),
  };
  const session = new Session('root', process.cwd(), [], connection, {}, false);
  const message = {
    id: 'msg_1',
    model: 'sonnet',
    content: [{ type: 'text', text: 'private answer' }],
    usage: {
      input_tokens: 2,
      output_tokens: 6,
      cache_read_input_tokens: 42,
      cache_creation_input_tokens: 300,
      cache_creation: { ephemeral_5m_input_tokens: 100, ephemeral_1h_input_tokens: 200 },
      extra: 'private field',
    },
  };
  const assistant = { type: 'assistant', parent_tool_use_id: null, message };
  await session.handle(assistant);
  session.emitAssistantUsage = true;
  await session.handle({ ...assistant, isReplay: true });
  await session.handle({ ...assistant, parent_tool_use_id: 'child' });
  await session.handle({ ...assistant, message: { ...message, model: '<synthetic>' } });
  expect(notify).not.toHaveBeenCalled();
  await session.handle(assistant);
  expect(notify).toHaveBeenCalledTimes(1);
  const [method, params] = notify.mock.calls[0]!;
  expect(method).toBe(SDK_MESSAGE_METHOD);
  expect(params).toMatchObject({ sessionId: 'root' });
  expect(JSON.stringify(params)).not.toContain('private');
  expect(parseRequestUsage(params)).toEqual({
    key: 'msg_1',
    model: 'sonnet',
    input: 2,
    output: 6,
    cachedRead: 42,
    cachedWrite: 300,
    buckets: { short: 100, long: 200 },
  });
});
