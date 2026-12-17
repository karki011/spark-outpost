import type { AnyMessage } from '@agentclientprotocol/sdk/unstable';
import { afterEach, expect, it, vi } from 'vitest';
import { protocolStream } from './stream.ts';
import { subagentStopId, taskIdOf } from './task-ids.ts';

const jsonrpc = '2.0' as const;
const init = {
  jsonrpc,
  id: 0,
  method: 'initialize',
  params: { protocolVersion: 1, clientInfo: { name: 'spark', version: '1' } },
};
const prompt = {
  jsonrpc,
  id: 1,
  method: 'session/prompt',
  params: { sessionId: 'root', prompt: [{ type: 'text', text: 'Hello' }] },
};
const idle = (sessionId = 'root', stopReason = 'end_turn') => ({
  jsonrpc,
  method: 'session/update',
  params: { sessionId, update: { sessionUpdate: 'state_update', state: 'idle', stopReason } },
});
const running = {
  ...idle(),
  params: { sessionId: 'root', update: { sessionUpdate: 'state_update', state: 'running' } },
};
const accepted = { jsonrpc, id: 1, result: { messageId: 'a' } };

afterEach(() => {
  vi.unstubAllEnvs();
});

async function initialize(acpV2?: boolean) {
  const writes: AnyMessage[] = [];
  let send!: (message: AnyMessage) => void;
  const stream = protocolStream(
    {
      readable: new ReadableStream<AnyMessage>({
        start(controller) {
          send = (m) => controller.enqueue(m);
        },
      }),
      writable: new WritableStream<AnyMessage>({
        write(m) {
          writes.push(m);
        },
      }),
    },
    acpV2,
  );
  const reader = stream.readable.getReader();
  const writer = stream.writable.getWriter();
  const read = async () => (await reader.read()).value;
  const write = (m: AnyMessage) => writer.write(m);
  await write(init);
  return { write, read, send, writes, stream };
}

it.each([
  [undefined, undefined, 1],
  [undefined, '1', 2],
  [false, '1', 1],
  [true, '0', 2],
] as const)('offers the configured version (saved %s, env %s)', async (saved, env, version) => {
  vi.stubEnv('SPARK_ACP_V2', env);
  const { writes } = await initialize(saved);
  expect(writes[0]).toMatchObject({ params: { protocolVersion: version } });
});

it.each([-32000, -32603])(
  'passes through initialization error %i without retrying',
  async (code) => {
    const { read, send, writes } = await initialize(true);
    const response = { jsonrpc, id: 0, error: { code, message: 'Initialization failed' } };
    send(response);
    expect(await read()).toEqual(response);
    expect(writes).toHaveLength(1);
  },
);

it('returns a second version rejection without another retry', async () => {
  const { read, send, writes } = await initialize(true);
  const error = { code: -32022, message: 'Unsupported protocol version' };
  send({ jsonrpc, id: 0, error });
  send({ jsonrpc, id: 0, error });
  expect(await read()).toEqual({ jsonrpc, id: 0, error });
  expect(writes.slice(1)).toEqual([init]);
});

async function pair(version = 2) {
  const { write, read, send, writes, stream } = await initialize(true);
  expect(writes[0]).toMatchObject({ params: { protocolVersion: 2 } });
  if (version < 0)
    send({ jsonrpc, id: 0, error: { code: version, message: 'Unsupported initialization' } });
  send({
    jsonrpc,
    id: 0,
    result: { protocolVersion: Math.max(1, version), capabilities: { session: {} } },
  });
  expect(await read()).toMatchObject({ id: 0, result: { protocolVersion: 1 } });
  expect(stream.wireVersion).toBe(Math.max(1, version));
  return { write, read, send, writes };
}

it.each([1, -32602, -32600, -32022])(
  'preserves v1 after downgrade or rejected initialization (%i)',
  async (version) => {
    const { write, read, send, writes } = await pair(version);
    if (version < 0) expect(writes[1]).toEqual(init);
    await write(prompt);
    expect(writes.at(-1)).toEqual(prompt);
    const result = { jsonrpc, id: 1, result: { stopReason: 'end_turn' } };
    send(result);
    expect(await read()).toEqual(result);
    expect(writes).toHaveLength(version === 1 ? 2 : 3);
  },
);

it.each([true, false])('waits for both acceptance and root idle (idle first %s)', async (early) => {
  const { write, read, send } = await pair();
  await write(prompt);
  send(running);
  send(idle('child', 'cancelled'));
  send(early ? idle() : accepted);
  const checkpoint = { jsonrpc, method: '_checkpoint', params: {} };
  send(checkpoint);
  expect(await read()).toEqual(checkpoint);
  send(early ? accepted : idle());
  expect(await read()).toMatchObject({ id: 1, result: { stopReason: 'end_turn' } });
});

it('combines concurrent steering into a single stop and passes through cancellation', async () => {
  const { write, read, send, writes } = await pair();
  await write(prompt);
  send(running);
  send(accepted);
  const checkpoint = { jsonrpc, method: '_checkpoint', params: {} };
  send(checkpoint);
  expect(await read()).toEqual(checkpoint);
  await write({ ...prompt, id: 2, method: '_session/steering' });
  expect(writes.at(-1)).toEqual({ ...prompt, id: 2 });
  send({ jsonrpc, id: 2, result: { messageId: 'b' } });
  expect(await read()).toMatchObject({ id: 2, result: { outcome: 'accepted' } });
  const cancel = { jsonrpc, method: 'session/cancel', params: { sessionId: 'root' } };
  await write(cancel);
  expect(writes.at(-1)).toEqual(cancel);
  send(idle('root', 'cancelled'));
  expect(await read()).toMatchObject({ id: 1, result: { stopReason: 'cancelled' } });
});

it('does not replay failed work or offer unknown permissions', async () => {
  const { write, read, send, writes } = await pair();
  await write(prompt);
  send(running);
  send({
    jsonrpc,
    id: 1,
    method: 'session/request_permission',
    params: { sessionId: 'root', title: 'unknown', subject: { type: 'unsupported' } },
  });
  send(accepted);
  send(idle('root', 'error'));
  expect(await read()).toMatchObject({ id: 1, error: { code: -32603 } });
  expect(writes).toHaveLength(3);
  expect(writes.at(-1)).toMatchObject({ id: 1, result: { outcome: { outcome: 'cancelled' } } });
});

it('settles background work after the initial stop and never sends a stale steer', async () => {
  const { write, read, send, writes } = await pair();
  await write(prompt);
  send(running);
  send(accepted);
  send(idle());
  expect(await read()).toMatchObject({ id: 1, result: { stopReason: 'end_turn' } });
  await write({ ...prompt, id: 2, method: '_session/steering' });
  expect(await read()).toMatchObject({ id: 2, result: { outcome: 'promptRequired' } });
  expect(writes).toHaveLength(2);
  send(running);
  send(idle());
  expect(await read()).toMatchObject({
    params: { update: { sessionUpdate: 'session_info_update', _meta: { sparkV2Idle: true } } },
  });
});

it.each([0, 3, '2', null])('refuses invalid negotiated version %s', async (protocolVersion) => {
  const { send, read, stream, writes } = await initialize(true);
  send({ jsonrpc, id: 0, result: { protocolVersion } });
  expect(await read()).toMatchObject({ error: { code: -32022 } });
  expect(stream.wireVersion).toBeUndefined();
  expect(writes).toHaveLength(1);
});

it('does not retry a peer explicitly excluding v1', async () => {
  const { send, read, stream, writes } = await initialize(true);
  const response = {
    jsonrpc,
    id: 0,
    error: { code: -32022, message: 'Unsupported', data: { requested: 2, supported: [3] } },
  };
  send(response);
  expect(await read()).toEqual(response);
  expect(stream.wireVersion).toBeUndefined();
  expect(writes).toHaveLength(1);
});

it('rejects a higher version on the v1 retry', async () => {
  const { send, read, stream, writes } = await initialize(true);
  send({ jsonrpc, id: 0, error: { code: -32602, message: 'Invalid params' } });
  send({ jsonrpc, id: 0, result: { protocolVersion: 2 } });
  expect(await read()).toMatchObject({ error: { code: -32022 } });
  expect(writes[1]).toEqual(init);
  expect(stream.wireVersion).toBeUndefined();
});

it.each([undefined, null, true, [1]])(
  'requires a session capability object on v2 (%j)',
  async (session) => {
    const { send, read, stream, writes } = await initialize(true);
    send({ jsonrpc, id: 0, result: { protocolVersion: 2, capabilities: { session } } });
    expect(await read()).toMatchObject({ error: { code: -32601 } });
    expect(stream.wireVersion).toBeUndefined();
    expect(writes).toHaveLength(1);
  },
);

it('ignores stale idle snapshots until the new foreground starts', async () => {
  const { write, send, read } = await pair();
  await write(prompt);
  send(idle());
  send(accepted);
  send(idle());
  send(running);
  send(idle('root', 'cancelled'));
  expect(await read()).toMatchObject({ id: 1, result: { stopReason: 'cancelled' } });
});

it('clears stale available commands when resume omits the replacement list', async () => {
  const { write, send, read } = await pair();
  await write({ jsonrpc, id: 3, method: 'session/resume', params: { sessionId: 'root' } });
  send({ jsonrpc, id: 3, result: {} });
  expect(await read()).toMatchObject({ id: 3 });
  expect(await read()).toMatchObject({
    params: { update: { sessionUpdate: 'available_commands_update', availableCommands: [] } },
  });
});

it('keeps steering local until the agent actually starts foreground work', async () => {
  const { write, send, read, writes } = await pair();
  await write(prompt);
  send(accepted);
  await write({ ...prompt, id: 2, method: '_session/steering' });
  expect(await read()).toMatchObject({ id: 2, result: { outcome: 'later' } });
  expect(writes).toHaveLength(2);
});

it('does not inherit foreground state from a background cycle', async () => {
  const { write, read, send, writes } = await pair();
  await write(prompt);
  send(running);
  send(accepted);
  send(idle());
  expect(await read()).toMatchObject({ id: 1 });
  send(running);
  const checkpoint = { jsonrpc, method: '_checkpoint', params: {} };
  send(checkpoint);
  expect(await read()).toEqual(checkpoint);
  await write({ ...prompt, id: 2 });
  await write({ ...prompt, id: 3, method: '_session/steering' });
  expect(await read()).toMatchObject({ id: 3, result: { outcome: 'later' } });
  expect(writes).toHaveLength(3);
  send({ ...accepted, id: 2 });
  send(idle());
  send(running);
  send(idle('root', 'cancelled'));
  expect(await read()).toMatchObject({ id: 2, result: { stopReason: 'cancelled' } });
});

it('keeps anonymous corrections together across a stale idle', async () => {
  const { write, read, send } = await pair();
  await write(prompt);
  const update = (sessionUpdate: string, content: unknown) => ({
    jsonrpc,
    method: 'session/update',
    params: { sessionId: 'root', update: { sessionUpdate, content } },
  });
  send(update('agent_message_chunk', { type: 'text', text: 'draft' }));
  expect(await read()).toMatchObject({ params: { update: { content: { text: 'draft' } } } });
  send(idle());
  send(running);
  send(update('agent_message', [{ type: 'text', text: 'corrected' }]));
  const corrected = await read();
  expect(corrected).toMatchObject({ params: { update: { _meta: { sparkV2Replace: true } } } });
});

it('separates anonymous background text from the next prompt even when idle is delayed', async () => {
  const { write, send, read } = await pair();
  await write(prompt);
  send(running);
  send(accepted);
  send(idle());
  expect(await read()).toMatchObject({ id: 1 });
  send(running);
  const snapshot = {
    jsonrpc,
    method: 'session/update',
    params: {
      sessionId: 'root',
      update: { sessionUpdate: 'agent_message', content: [{ type: 'text', text: 'same' }] },
    },
  };
  send(snapshot);
  expect(await read()).toMatchObject({ params: { update: { content: { text: 'same' } } } });
  await write({ ...prompt, id: 2 });
  send(idle());
  send(running);
  send(snapshot);
  send({ ...accepted, id: 2 });
  send(idle());
  expect(await read()).toMatchObject({ params: { update: { content: { text: 'same' } } } });
  expect(await read()).toMatchObject({ id: 2 });
});

it('preserves a completed foreground while background output starts before acceptance', async () => {
  const { write, read, send } = await pair();
  const snapshot = (text: string) => ({
    jsonrpc,
    method: 'session/update',
    params: {
      sessionId: 'root',
      update: { sessionUpdate: 'agent_message', content: [{ type: 'text', text }] },
    },
  });
  await write(prompt);
  send(running);
  send(snapshot('reply'));
  expect(await read()).toMatchObject({ params: { update: { content: { text: 'reply' } } } });
  send(idle('root', 'cancelled'));
  send(running);
  send(snapshot('reply'));
  send(accepted);
  expect(await read()).toMatchObject({ params: { update: { content: { text: 'reply' } } } });
  expect(await read()).toMatchObject({ id: 1, result: { stopReason: 'cancelled' } });
  send(idle());
  expect(await read()).toMatchObject({ params: { update: { _meta: { sparkV2Idle: true } } } });
  send(snapshot('draft'));
  expect(await read()).toMatchObject({ params: { update: { content: { text: 'draft' } } } });
  send(idle());
  send(snapshot('fixed'));
  expect(await read()).toMatchObject({ params: { update: { _meta: { sparkV2Replace: true } } } });
});

it('turns a task stop into the agent’s own cancel for a command, a tool call and a sub-agent', async () => {
  const { write, read, writes } = await pair();
  const stop = (id: number, asyncTaskId: string) =>
    write({
      jsonrpc,
      id,
      method: '_session/async_task/stop',
      params: { sessionId: 'root', asyncTaskId },
    });
  await stop(5, taskIdOf({ sessionId: 'child', type: 'terminal', id: 'tc' }));
  expect(writes.at(-1)).toEqual({
    jsonrpc,
    id: 5,
    method: 'terminal/cancel',
    params: { sessionId: 'child', terminalId: 'tc' },
  });
  await stop(6, taskIdOf({ sessionId: 'root', type: 'tool_call', id: 't1' }));
  expect(writes.at(-1)).toMatchObject({
    method: 'tool_call/cancel',
    params: { sessionId: 'root', toolCallId: 't1' },
  });
  await stop(7, subagentStopId('child'));
  expect(writes.at(-1)).toEqual({
    jsonrpc,
    method: 'session/cancel',
    params: { sessionId: 'child' },
  });
  expect(await read()).toEqual({ jsonrpc, id: 7, result: {} });
  await stop(8, 'not-a-task');
  expect(await read()).toMatchObject({ id: 8, error: expect.anything() });
});
