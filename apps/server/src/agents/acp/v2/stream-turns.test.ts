import { setTimeout as delay } from 'node:timers/promises';
import { expect, it, vi } from 'vitest';
import { accepted, idle, jsonrpc, pair, prompt, running } from './stream.fixture.ts';

const checkpoint = { jsonrpc, method: '_checkpoint', params: {} };
const steer = { ...prompt, id: 2, method: '_session/steering' };

const update = (fields: Record<string, unknown>, sessionId = 'root') => ({
  jsonrpc,
  method: 'session/update',
  params: { sessionId, update: fields },
});
const state = (name: string, fields: Record<string, unknown> = {}) =>
  update({ sessionUpdate: 'state_update', state: name, ...fields });

async function nothingYet(link: Awaited<ReturnType<typeof pair>>) {
  link.send(checkpoint);
  expect(await link.read()).toEqual(checkpoint);
}

it('ends a turn whose prompt the agent folded into work already running', async () => {
  const link = await pair();
  link.send(running);
  await nothingYet(link);
  await link.write(prompt);
  link.send(accepted);
  await nothingYet(link);
  link.send(idle());
  expect(await link.read()).toMatchObject({ id: 1, result: { stopReason: 'end_turn' } });
});

it('does not end a prompt at the idle of earlier work the agent had not yet accepted it into', async () => {
  const link = await pair();
  link.send(running);
  await nothingYet(link);
  await link.write(prompt);
  link.send(idle());
  await nothingYet(link);
  link.send(accepted);
  await nothingYet(link);
  link.send(running);
  link.send(idle('root', 'max_tokens'));
  expect(await link.read()).toMatchObject({ id: 1, result: { stopReason: 'max_tokens' } });
});

it('ends at an idle that came before the response when the prompt was echoed before it', async () => {
  const link = await pair();
  link.send(running);
  await nothingYet(link);
  await link.write(prompt);
  link.send(update({ sessionUpdate: 'user_message', messageId: 'a' }));
  link.send(idle('root', 'refusal'));
  await nothingYet(link);
  link.send(accepted);
  expect(await link.read()).toMatchObject({ id: 1, result: { stopReason: 'refusal' } });
});

it.each(['unknown', '_vendor_busy'])(
  'never reads the %s state as idle, and ends the turn at the idle after it',
  async (name) => {
    const link = await pair();
    await link.write(prompt);
    link.send(accepted);
    link.send(state(name));
    await nothingYet(link);
    link.send(idle());
    expect(await link.read()).toMatchObject({ id: 1, result: { stopReason: 'end_turn' } });
  },
);

it('follows a resumed session that is still running, and counts no completion for its snapshot', async () => {
  const link = await pair();
  await link.write({ jsonrpc, id: 3, method: 'session/resume', params: { sessionId: 'root' } });
  link.send(running);
  link.send({ jsonrpc, id: 3, result: {} });
  expect(await link.read()).toMatchObject({ id: 3 });
  expect(await link.read()).toMatchObject({ method: 'session/update' });
  await link.write(prompt);
  link.send(accepted);
  link.send(idle());
  expect(await link.read()).toMatchObject({ id: 1, result: { stopReason: 'end_turn' } });

  const idleResume = await pair();
  await idleResume.write({
    jsonrpc,
    id: 3,
    method: 'session/resume',
    params: { sessionId: 'root' },
  });
  idleResume.send(idle());
  idleResume.send({ jsonrpc, id: 3, result: {} });
  expect(await idleResume.read()).toMatchObject({ id: 3 });
  expect(await idleResume.read()).toMatchObject({
    params: { update: { sessionUpdate: 'available_commands_update' } },
  });
  await nothingYet(idleResume);
});

it('sends a steer to the agent as soon as the turn has a prompt out', async () => {
  const link = await pair();
  await link.write(prompt);
  await link.write(steer);
  expect(link.writes.at(-1)).toEqual({ ...prompt, id: 2 });
});

it('says an accepted steer was accepted, and that its work may follow the stop', async () => {
  const link = await pair();
  await link.write(prompt);
  link.send(running);
  link.send(accepted);
  await nothingYet(link);
  await link.write(steer);
  link.send({ jsonrpc, id: 2, result: { messageId: 'b' } });
  expect(await link.read()).toMatchObject({ id: 2, result: { outcome: 'accepted' } });
  link.send(idle());
  expect(await link.read()).toMatchObject({
    id: 1,
    result: { stopReason: 'end_turn', _meta: { sparkV2Stop: { laterPrompts: 1 } } },
  });
});

it.each([
  ['withdrawn', { error: { code: -32800, message: 'Request cancelled' } }, { error: {} }],
  ['inserted late', { result: { messageId: 'b' } }, { result: { outcome: 'queued' } }],
])(
  'stops without waiting for a steer the agent still holds (%s)',
  async (_name, answer, expected) => {
    const link = await pair();
    await link.write(prompt);
    link.send(running);
    link.send(accepted);
    await nothingYet(link);
    await link.write(steer);
    link.send(idle());
    expect(await link.read()).toMatchObject({
      id: 1,
      result: { stopReason: 'end_turn', _meta: { sparkV2Stop: { laterPrompts: 0 } } },
    });
    await vi.waitFor(() =>
      expect(link.writes.at(-1)).toEqual({
        jsonrpc,
        method: '$/cancel_request',
        params: { requestId: 2 },
      }),
    );
    link.send({ jsonrpc, id: 2, ...answer });
    expect(await link.read()).toMatchObject({ id: 2, ...expected });
  },
);

it('answers a steer itself once the turn has reached its end', async () => {
  const link = await pair();
  await link.write(prompt);
  link.send(running);
  link.send(idle());
  await nothingYet(link);
  await link.write(steer);
  expect(await link.read()).toMatchObject({ id: 2, result: { outcome: 'promptRequired' } });
  expect(link.writes).toHaveLength(2);
});

it.each([
  ['absent', {}, false],
  ['null', { stopReason: null }, false],
  ['given', { stopReason: 'end_turn' }, true],
])('carries whether the idle named a stop reason (%s)', async (_name, fields, reasonReported) => {
  const link = await pair();
  await link.write(prompt);
  link.send(running);
  link.send(accepted);
  link.send(state('idle', fields));
  expect(await link.read()).toMatchObject({
    id: 1,
    result: { stopReason: 'end_turn', _meta: { sparkV2Stop: { reasonReported } } },
  });
});

it.each([
  ['not reported', {}, ['t1']],
  ['null', { background: null }, ['t1']],
  ['empty', { background: [] }, []],
  ['naming the call', { background: [{ type: 'tool_call', toolCallId: 't1' }] }, ['t1']],
])(
  'names the open tool calls the stop may not abandon (background %s)',
  async (_name, fields, liveTools) => {
    const link = await pair();
    await link.write(prompt);
    link.send(running);
    link.send(
      update({
        sessionUpdate: 'tool_call_update',
        toolCallId: 't1',
        status: 'in_progress',
      }),
    );
    expect(await link.read()).toMatchObject({ params: { update: { toolCallId: 't1' } } });
    link.send(accepted);
    link.send(state('idle', { stopReason: 'end_turn', ...fields }));
    const messages = [await link.read()];
    if ('background' in fields && fields.background?.length) messages.push(await link.read());
    expect(messages.at(-1)).toMatchObject({
      id: 1,
      result: { _meta: { sparkV2Stop: { liveTools } } },
    });
  },
);

it('follows a new session before any prompt, and marks both ends of work the agent started', async () => {
  const link = await pair();
  await link.write({ jsonrpc, id: 3, method: 'session/new', params: { cwd: '/work' } });
  link.send({ jsonrpc, id: 3, result: { sessionId: 'root' } });
  expect(await link.read()).toMatchObject({ id: 3 });
  expect(await link.read()).toMatchObject({ method: 'session/update' });
  link.send(running);
  link.send(state('idle', { background: [] }));
  expect(await link.read()).toMatchObject({
    params: { update: { sessionUpdate: 'session_info_update', _meta: { sparkV2Running: true } } },
  });
  expect(await link.read()).toMatchObject({
    params: {
      update: {
        sessionUpdate: 'session_info_update',
        _meta: { sparkV2Idle: true, sparkV2Stop: { liveTools: [] } },
      },
    },
  });
});

it.each(['unknown', '_vendor_busy'])(
  'does not end an unaccepted prompt at an idle that only followed the %s state',
  async (name) => {
    const link = await pair();
    await link.write(prompt);
    link.send(state(name));
    link.send(idle());
    await nothingYet(link);
    link.send(accepted);
    await nothingYet(link);
    link.send(running);
    link.send(idle('root', 'max_tokens'));
    expect(await link.read()).toMatchObject({ id: 1, result: { stopReason: 'max_tokens' } });
  },
);

it('does not end an unaccepted prompt at the idle of a resumed session it had no state for', async () => {
  const link = await pair();
  await link.write({ jsonrpc, id: 3, method: 'session/resume', params: { sessionId: 'root' } });
  link.send({ jsonrpc, id: 3, result: {} });
  expect(await link.read()).toMatchObject({ id: 3 });
  expect(await link.read()).toMatchObject({ method: 'session/update' });
  await link.write(prompt);
  link.send(running);
  link.send(idle());
  await nothingYet(link);
  link.send(accepted);
  await nothingYet(link);
  link.send(running);
  link.send(idle('root', 'refusal'));
  expect(await link.read()).toMatchObject({ id: 1, result: { stopReason: 'refusal' } });
});

it('ends a fresh prompt at the idle after confirmed work, before the response', async () => {
  const link = await pair();
  await link.write(prompt);
  link.send(running);
  link.send(idle());
  await nothingYet(link);
  link.send(accepted);
  expect(await link.read()).toMatchObject({ id: 1, result: { stopReason: 'end_turn' } });
});

it('says when the agent starts running again after the turn, with nothing shown yet', async () => {
  const link = await pair();
  await link.write(prompt);
  link.send(running);
  link.send(accepted);
  link.send(idle());
  expect(await link.read()).toMatchObject({ id: 1 });
  link.send(state('requires_action'));
  expect(await link.read()).toMatchObject({
    params: { update: { sessionUpdate: 'session_info_update', _meta: { sparkV2Running: true } } },
  });
  link.send(running);
  await nothingYet(link);
});

it('names the open tool calls of each session apart when two use the same id', async () => {
  const link = await pair();
  await link.write(prompt);
  link.send(running);
  link.send(accepted);
  link.send(update({ sessionUpdate: 'subagent_update', sessionId: 'c', title: 'Review' }));
  const call = { sessionUpdate: 'tool_call_update', toolCallId: 't1' };
  link.send(update({ ...call, status: 'completed' }));
  link.send(update({ ...call, status: 'in_progress' }, 'c'));
  link.send(update({ sessionUpdate: 'state_update', state: 'running' }, 'c'));
  link.send(state('idle', { stopReason: 'end_turn' }));
  let message = await link.read();
  while (message && !('id' in message)) message = await link.read();
  expect(message).toMatchObject({
    id: 1,
    result: { _meta: { sparkV2Stop: { liveTools: [], childLiveTools: { c: ['t1'] } } } },
  });
});

const WAIT_MS = 30;

it.each(['unknown', '_vendor_busy'])(
  'ends an accepted prompt with the idle that followed the %s state once the agent stays idle',
  async (name) => {
    const link = await pair(2, WAIT_MS);
    await link.write(prompt);
    link.send(state(name));
    link.send(idle('root', 'refusal'));
    await nothingYet(link);
    link.send(accepted);
    await nothingYet(link);
    expect(await link.read()).toMatchObject({ id: 1, result: { stopReason: 'refusal' } });
  },
);

it('ends at the following idle when the agent runs inside the wait, long after the wait', async () => {
  const link = await pair(2, WAIT_MS);
  await link.write(prompt);
  link.send(state('unknown'));
  link.send(idle('root', 'refusal'));
  link.send(accepted);
  link.send(running);
  await nothingYet(link);
  await delay(WAIT_MS * 4);
  await nothingYet(link);
  link.send(idle('root', 'max_tokens'));
  expect(await link.read()).toMatchObject({ id: 1, result: { stopReason: 'max_tokens' } });
});

it('never takes a state it does not know for the idle that ends the wait', async () => {
  const link = await pair(2, WAIT_MS);
  await link.write(prompt);
  link.send(state('unknown'));
  link.send(idle());
  link.send(accepted);
  link.send(state('_vendor_busy'));
  await nothingYet(link);
  await delay(WAIT_MS * 4);
  await nothingYet(link);
  link.send(idle('root', 'max_tokens'));
  expect(await link.read()).toMatchObject({ id: 1, result: { stopReason: 'max_tokens' } });
});

it('ends a prompt on a resumed session with no snapshot at its early idle once the agent stays idle', async () => {
  const link = await pair(2, WAIT_MS);
  await link.write({ jsonrpc, id: 3, method: 'session/resume', params: { sessionId: 'root' } });
  link.send({ jsonrpc, id: 3, result: {} });
  expect(await link.read()).toMatchObject({ id: 3 });
  expect(await link.read()).toMatchObject({ method: 'session/update' });
  await link.write(prompt);
  link.send(running);
  link.send(idle('root', 'max_tokens'));
  await nothingYet(link);
  link.send(accepted);
  expect(await link.read()).toMatchObject({ id: 1, result: { stopReason: 'max_tokens' } });
});

it('ends a prompt folded into earlier work whose idle came before the response', async () => {
  const link = await pair(2, WAIT_MS);
  link.send(running);
  await nothingYet(link);
  await link.write(prompt);
  link.send(idle());
  link.send(accepted);
  expect(await link.read()).toMatchObject({ id: 1, result: { stopReason: 'end_turn' } });
});

it('ends an accepted prompt as unreported when an idle agent never reports any state', async () => {
  const link = await pair(2, WAIT_MS);
  await link.write(prompt);
  link.send(accepted);
  await nothingYet(link);
  expect(await link.read()).toMatchObject({
    id: 1,
    result: { stopReason: 'end_turn', _meta: { sparkV2Stop: { reasonReported: false } } },
  });
  link.send(running);
  expect(await link.read()).toMatchObject({
    params: { update: { sessionUpdate: 'session_info_update', _meta: { sparkV2Running: true } } },
  });
});

it('keeps waiting for a resumed session that accepted the prompt and never reported a state', async () => {
  const link = await pair(2, WAIT_MS);
  await link.write({ jsonrpc, id: 3, method: 'session/resume', params: { sessionId: 'root' } });
  link.send({ jsonrpc, id: 3, result: {} });
  expect(await link.read()).toMatchObject({ id: 3 });
  expect(await link.read()).toMatchObject({ method: 'session/update' });
  await link.write(prompt);
  link.send(accepted);
  await delay(WAIT_MS * 4);
  await nothingYet(link);
  link.send(idle());
  expect(await link.read()).toMatchObject({ id: 1, result: { stopReason: 'end_turn' } });
});
