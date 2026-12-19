import { expect, it } from 'vitest';
import { jsonrpc, pair } from './stream.fixture.ts';
import { subagentStopId, taskIdOf } from './task-ids.ts';

type Link = Awaited<ReturnType<typeof pair>>;

const cancel = { cancel: {} };
const update = (fields: Record<string, unknown>) => ({
  jsonrpc,
  method: 'session/update',
  params: { sessionId: 'root', update: fields },
});

async function seen(link: Link, fields: Record<string, unknown>) {
  const checkpoint = { jsonrpc, method: '_checkpoint', params: {} };
  link.send(update(fields));
  link.send(checkpoint);
  for (;;) {
    const message = await link.read();
    if (message && 'method' in message && message.method === checkpoint.method) return;
  }
}

function stopper(link: Link) {
  let id = 10;
  return async (asyncTaskId: string) => {
    id += 1;
    const sent = link.writes.length;
    await link.write({
      jsonrpc,
      id,
      method: '_session/async_task/stop',
      params: { sessionId: 'root', asyncTaskId },
    });
    return { id, written: link.writes.slice(sent) };
  };
}

it('cancels a terminal only while the agent advertises cancel for it', async () => {
  const link = await pair();
  const stop = stopper(link);
  const task = taskIdOf({ sessionId: 'root', type: 'terminal', id: 'tc' });

  const early = await stop(task);
  expect(early.written).toEqual([]);
  expect(await link.read()).toMatchObject({ id: early.id, error: { code: -32602 } });

  await seen(link, { sessionUpdate: 'terminal_update', terminalId: 'tc', capabilities: cancel });
  const allowed = await stop(task);
  expect(allowed.written).toEqual([
    {
      jsonrpc,
      id: allowed.id,
      method: 'terminal/cancel',
      params: { sessionId: 'root', terminalId: 'tc' },
    },
  ]);

  await seen(link, { sessionUpdate: 'terminal_update', terminalId: 'tc', capabilities: null });
  const withdrawn = await stop(task);
  expect(withdrawn.written).toEqual([]);
  expect(await link.read()).toMatchObject({ id: withdrawn.id, error: expect.anything() });
});

it('cancels a tool call only while it is unfinished and advertises cancel', async () => {
  const link = await pair();
  const stop = stopper(link);
  const task = taskIdOf({ sessionId: 'root', type: 'tool_call', id: 't1' });
  const call = { sessionUpdate: 'tool_call_update', toolCallId: 't1' };

  await seen(link, { ...call, status: 'in_progress', capabilities: {} });
  expect((await stop(task)).written).toEqual([]);
  expect(await link.read()).toMatchObject({ error: expect.anything() });

  await seen(link, { ...call, capabilities: cancel });
  expect((await stop(task)).written).toMatchObject([
    { method: 'tool_call/cancel', params: { sessionId: 'root', toolCallId: 't1' } },
  ]);

  await seen(link, { ...call, status: 'completed' });
  expect((await stop(task)).written).toEqual([]);
  expect(await link.read()).toMatchObject({ error: expect.anything() });
});

it('cancels a sub-agent only while its parent says Spark may', async () => {
  const link = await pair();
  const stop = stopper(link);
  const child = { sessionUpdate: 'subagent_update', sessionId: 'child' };

  expect((await stop(subagentStopId('child'))).written).toEqual([]);
  expect(await link.read()).toMatchObject({ error: expect.anything() });

  await seen(link, { ...child, title: 'Review', capabilities: cancel });
  const allowed = await stop(subagentStopId('child'));
  expect(allowed.written).toEqual([
    { jsonrpc, method: 'session/cancel', params: { sessionId: 'child' } },
  ]);
  expect(await link.read()).toEqual({ jsonrpc, id: allowed.id, result: {} });

  await seen(link, { ...child, capabilities: null });
  expect((await stop(subagentStopId('child'))).written).toEqual([]);
  expect(await link.read()).toMatchObject({ error: expect.anything() });
});

it('refuses to stop something that is not a background task', async () => {
  const link = await pair();
  const refused = await stopper(link)('not-a-task');
  expect(refused.written).toEqual([]);
  expect(await link.read()).toMatchObject({ id: refused.id, error: expect.anything() });
});
