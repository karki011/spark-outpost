import type { AnyMessage } from '@agentclientprotocol/sdk/unstable';
import { expect } from 'vitest';
import { protocolStream } from './stream.ts';

export const jsonrpc = '2.0' as const;
export const init = {
  jsonrpc,
  id: 0,
  method: 'initialize',
  params: { protocolVersion: 1, clientInfo: { name: 'spark', version: '1' } },
};
export const prompt = {
  jsonrpc,
  id: 1,
  method: 'session/prompt',
  params: { sessionId: 'root', prompt: [{ type: 'text', text: 'Hello' }] },
};
export const idle = (sessionId = 'root', stopReason = 'end_turn') => ({
  jsonrpc,
  method: 'session/update',
  params: { sessionId, update: { sessionUpdate: 'state_update', state: 'idle', stopReason } },
});
export const running = {
  ...idle(),
  params: { sessionId: 'root', update: { sessionUpdate: 'state_update', state: 'running' } },
};
export const accepted = { jsonrpc, id: 1, result: { messageId: 'a' } };

export async function initialize(acpV2?: boolean, activityWaitMs?: number) {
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
    undefined,
    activityWaitMs,
  );
  const reader = stream.readable.getReader();
  const writer = stream.writable.getWriter();
  const read = async () => (await reader.read()).value;
  const write = (m: AnyMessage) => writer.write(m);
  await write(init);
  return { write, read, send, writes, stream };
}

export async function pair(version = 2, activityWaitMs?: number) {
  const { write, read, send, writes, stream } = await initialize(true, activityWaitMs);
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
