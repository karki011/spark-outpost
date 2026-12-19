import type { SessionUpdate } from '@agentclientprotocol/sdk/unstable';
import { expect, it } from 'vitest';
import { createBackgroundWork } from '../background-work.ts';
import { createSubagentRouter } from '../subagent-stream.ts';
import { UNREPORTED_END } from './background.ts';
import { createUpdateMapper } from './updates.ts';

const terminal = { type: 'terminal', terminalId: 'term' };
const toolCall = { type: 'tool_call', toolCallId: 't1' };
const cancel = { cancel: {} };

function session() {
  const map = createUpdateMapper();
  const route = createSubagentRouter();
  const work = createBackgroundWork(() => 1000);
  const send = (sessionUpdate: string, fields: Record<string, unknown>) => {
    for (const params of map({ sessionId: 'root', update: { sessionUpdate, ...fields } })) {
      const routed = route({ jsonrpc: '2.0', method: 'session/update', params }) as {
        params: { update: SessionUpdate };
      } | null;
      if (routed) work.see(routed.params.update);
    }
  };
  const state = (background?: unknown, name = 'idle') =>
    send('state_update', { state: name, ...(background === undefined ? {} : { background }) });
  const tasks = () => work.changedTasks();
  return { map, send, state, work, tasks };
}

it.each([
  ['absent', undefined],
  ['null', null],
])('keeps listed work running when a later list is %s, and ends it on an empty one', (_n, list) => {
  const { state, work, tasks } = session();
  state([terminal]);
  expect(tasks()).toMatchObject([{ state: 'running' }]);
  state(list);
  expect(tasks()).toEqual([]);
  expect(work.busy()).toBe(true);
  state([]);
  expect(work.busy()).toBe(false);
});

it('counts a background item of a type it does not know as running work it cannot stop', () => {
  const { state, work, tasks } = session();
  const future = { type: 'workflow', workflowId: 'w1' };
  state([future]);
  expect(work.busy()).toBe(true);
  expect(tasks()).toMatchObject([
    { title: 'Background work (workflow)', state: 'running', canStop: false },
  ]);
  state([future]);
  expect(tasks()).toEqual([]);
  state([]);
  expect(work.busy()).toBe(false);
  expect(tasks()).toMatchObject([{ state: 'stopped', summary: UNREPORTED_END }]);
});

it.each([
  ['a clean exit', { exitStatus: { exitCode: 0 } }, 'completed'],
  ['a failing exit', { exitStatus: { exitCode: 2 } }, 'failed'],
  ['a signal', { exitStatus: { signal: 'SIGTERM' } }, 'stopped'],
])('ends a listed terminal the way it exited (%s)', (_name, exit, expected) => {
  const { send, state, tasks } = session();
  state([terminal]);
  send('terminal_update', { terminalId: 'term', ...exit });
  state([]);
  expect(tasks().at(-1)).toMatchObject({ state: expected });
  expect(tasks()).toEqual([]);
});

it.each([
  ['completed', 'completed'],
  ['failed', 'failed'],
  ['cancelled', 'stopped'],
])('ends a listed tool call with its final status (%s)', (status, expected) => {
  const { send, state, tasks } = session();
  send('tool_call_update', { toolCallId: 't1', status: 'in_progress' });
  state([toolCall]);
  send('tool_call_update', { toolCallId: 't1', status });
  state([]);
  expect(tasks().at(-1)).toMatchObject({ state: expected });
});

it('does not call work finished when it leaves the list with no reported outcome', () => {
  const { state, tasks } = session();
  state([terminal, toolCall]);
  tasks();
  state([]);
  expect(tasks()).toMatchObject([
    { state: 'stopped', summary: UNREPORTED_END },
    { state: 'stopped', summary: UNREPORTED_END },
  ]);
});

it('offers Stop for a listed item only while the agent advertises cancel for it', () => {
  const { send, state, tasks } = session();
  state([terminal, toolCall]);
  expect(tasks()).toMatchObject([{ canStop: false }, { canStop: false }]);
  send('terminal_update', { terminalId: 'term', capabilities: cancel });
  expect(tasks()).toMatchObject([{ toolCallId: 'term', canStop: true }]);
  send('tool_call_update', { toolCallId: 't1', status: 'in_progress', capabilities: cancel });
  expect(tasks()).toMatchObject([{ toolCallId: 't1', canStop: true }]);
  send('terminal_update', { terminalId: 'term', capabilities: null });
  expect(tasks()).toMatchObject([{ toolCallId: 'term', canStop: false }]);
  send('tool_call_update', { toolCallId: 't1', capabilities: {} });
  expect(tasks()).toMatchObject([{ toolCallId: 't1', canStop: false }]);
});

it('treats an open call as live while the session runs, the list is unreported or it is named', () => {
  const { map, send, state } = session();
  send('tool_call_update', {
    toolCallId: 't1',
    status: 'in_progress',
    content: [{ type: 'terminal', terminalId: 'term' }],
  });
  send('tool_call_update', { toolCallId: 't2', status: 'pending' });
  send('tool_call_update', { toolCallId: 'done', status: 'completed' });
  state([], 'running');
  expect(map.liveToolCalls()).toEqual(['t1', 't2']);
  state(undefined);
  expect(map.liveToolCalls()).toEqual(['t1', 't2']);
  state([terminal]);
  expect(map.liveToolCalls()).toEqual(['t1']);
  state([{ type: 'tool_call', toolCallId: 't2' }]);
  expect(map.liveToolCalls()).toEqual(['t2']);
  state([]);
  expect(map.liveToolCalls()).toEqual([]);
});
