import type { SessionUpdate } from '@agentclientprotocol/sdk/unstable';
import { expect, it } from 'vitest';
import { createCommandTracker } from '../command-output.ts';
import { createToolUpdates } from './tool-updates.ts';

const terminalId = 'term';
const id = 'call';
function session() {
  const map = createToolUpdates();
  const commands = createCommandTracker(true);
  const send = (update: Record<string, unknown>) =>
    map(update).flatMap((item) => commands.see(item as SessionUpdate));
  const call = (fields: Record<string, unknown>) =>
    send({ sessionUpdate: 'tool_call_update', toolCallId: id, ...fields });
  const start = () =>
    call({ kind: 'execute', title: 'build', content: [{ type: 'terminal', terminalId }] });
  const chunk = (bytes: Buffer, offset: number) =>
    send({
      sessionUpdate: 'terminal_output_chunk',
      terminalId,
      data: bytes.toString('base64'),
      offset,
    });
  const snapshot = (bytes: Buffer | null, offset = 0) =>
    send({
      sessionUpdate: 'terminal_update',
      terminalId,
      output: bytes ? { data: bytes.toString('base64'), offset } : null,
    });
  return { call, start, chunk, snapshot };
}

it('uses byte offsets after a snapshot and marks gaps without joining split characters', () => {
  const { start, chunk, snapshot } = session();
  start();
  const bytes = Buffer.from('🌳');
  chunk(bytes.subarray(0, 2), 0);
  expect(snapshot(bytes, 10)).toMatchObject([{ data: '🌳', replace: true }]);
  expect(chunk(Buffer.from('a'), 14)).toMatchObject([{ data: 'a' }]);
  expect(chunk(bytes.subarray(0, 2), 15)).toEqual([]);
  expect(chunk(Buffer.from('ghi'), 19)).toMatchObject([
    { data: '\n[… output discontinuity …]\nghi' },
  ]);
  expect(snapshot(bytes.subarray(0, 2))).toMatchObject([{ replace: true, data: '' }]);
  expect(chunk(bytes.subarray(2), 2)).toMatchObject([{ data: '🌳' }]);
});

it('clears terminal output and decoder state on an explicit null', () => {
  const { start, chunk, snapshot } = session();
  start();
  chunk(Buffer.from('abc'), 0);
  chunk(Buffer.from('🌳').subarray(0, 2), 3);
  expect(snapshot(null)).toMatchObject([{ data: '', replace: true }]);
  expect(chunk(Buffer.from('b'), 0)).toMatchObject([{ data: 'b' }]);
});

it('accepts a late execute classification exactly once', () => {
  const { start, call, chunk } = session();
  expect(call({})).toEqual([]);
  expect(start()).toMatchObject([{ kind: 'command_started', command: 'build' }]);
  expect(start()).toEqual([]);
  expect(chunk(Buffer.from('abc'), 0)).toMatchObject([{ kind: 'command_output', data: 'abc' }]);
  expect(call({ status: 'completed' })).toMatchObject([{ kind: 'command_finished' }]);
  expect(start()).toEqual([]);
});

it('skips replayed bytes without moving the terminal offset backwards', () => {
  const { start, chunk } = session();
  start();
  expect(chunk(Buffer.from('abc'), 0)).toMatchObject([{ data: 'abc' }]);
  expect(chunk(Buffer.from('ab'), 0)).toEqual([]);
  expect(chunk(Buffer.from('bcd'), 1)).toMatchObject([{ data: 'd' }]);
  expect(chunk(Buffer.from('e'), 4)).toMatchObject([{ data: 'e' }]);
  const bytes = Buffer.from('🌳');
  expect(chunk(bytes.subarray(0, 2), 5)).toEqual([]);
  expect(chunk(bytes, 5)).toMatchObject([{ data: '🌳' }]);
});
