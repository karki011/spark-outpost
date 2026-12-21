import type { SessionUpdate } from '@agentclientprotocol/sdk/unstable';
import { describe, expect, it } from 'vitest';
import { createSubagentRouter } from '../subagent-stream.ts';
import { createTurnMapper } from '../subagent-updates.ts';
import { createCommandTracker } from '../command-output.ts';
import { createReplyText } from '../../../workflow/reply-text.ts';
import { createBackgroundWork, endsAgentCycle } from '../background-work.ts';
import { createUpdateMapper } from './updates.ts';
import { fromV2ToolCall } from './tool-call.ts';
import { taskTargetOf } from './task-ids.ts';

const text = (text: string) => ({ type: 'text', text });

function session() {
  const map = createUpdateMapper();
  const route = createSubagentRouter();
  const turn = createTurnMapper('Test', false);
  const commands = createCommandTracker(true);
  const work = createBackgroundWork();
  function send(sessionUpdate: string, fields: Record<string, unknown>, sessionId = 'root') {
    const messages = map({ sessionId, update: { sessionUpdate, ...fields } });
    return messages.flatMap((params) => {
      const message = route({ jsonrpc: '2.0', method: 'session/update', params }) as {
        params: { update: SessionUpdate };
      } | null;
      if (!message) return [];
      const { update } = message.params;
      work.see(update);
      return [...commands.see(update), ...turn.map(update)];
    });
  }
  return { send, work, map };
}

describe('v2 session updates through Spark’s v1 consumers', () => {
  it('appends only new text when a complete message follows chunks and skips unknown content', () => {
    const { send } = session();
    expect(send('agent_message_chunk', { messageId: 'a', content: text('hello') })).toMatchObject([
      { kind: 'text_delta', delta: 'hello' },
    ]);
    expect(
      send('agent_message', {
        messageId: 'a',
        content: [text('hello world'), { type: '_unknown' }],
      }),
    ).toMatchObject([{ kind: 'text_delta', delta: ' world' }]);
    expect(send('agent_thought', { messageId: 'b', content: [text('think')] })).toContainEqual({
      kind: 'thought_delta',
      messageId: 'b',
      delta: 'think',
    });
    expect(send('_unknown', {})).toEqual([]);
  });

  it('corrects an anonymous message without appending another copy', async () => {
    const { send } = session();
    const reply = createReplyText(async () => undefined);
    const outputs = [
      ...send('agent_message_chunk', { content: text('first draft ') }),
      ...send('agent_message', { content: [text('fixed text')] }),
    ];
    for (const output of outputs) if (output.kind === 'text_delta') await reply.write(output);
    await reply.flush();
    expect(reply.result().text).toBe('fixed text');
    expect(reply.result().agentMessages).toHaveLength(1);
  });

  it('replaces corrections, truncations and empty snapshots before appending again', () => {
    const { send } = session();
    send('agent_message_chunk', { messageId: 'm', content: text('abc') });
    for (const delta of ['axc', 'ax', '']) {
      expect(
        send('agent_message', { messageId: 'm', content: delta ? [text(delta)] : [] }),
      ).toMatchObject([{ kind: 'text_delta', messageId: 'm', delta, replace: true }]);
    }
    expect(send('agent_message', { messageId: 'm', content: [text('again')] })).toEqual([
      { kind: 'text_delta', messageId: 'm', delta: 'again' },
    ]);
  });

  it('deduplicates root background references but retains them past a child idle', () => {
    const { work, send } = session();
    const ref = { type: 'subagent', sessionId: 'c' };
    send('subagent_update', { sessionId: 'c', title: 'Review' });
    send('state_update', { background: [ref, ref] });
    expect(work.count()).toEqual({ agents: 1, tasks: 0, names: ['Review'] });
    send('subagent_update', { sessionId: 'c', state: { state: 'idle' } });
    expect(work.count().agents).toBe(1);
    send('state_update', { background: [] });
    expect(work.busy()).toBe(false);
    send('state_update', { background: [ref] });
    expect(work.count().agents).toBe(1);
    send('state_update', { background: [] });
    expect(work.busy()).toBe(false);
  });

  it('merges usage patches per session and waits for explicit v2 idle despite cost', () => {
    const map = createUpdateMapper();
    const usage = (patch: Record<string, unknown>, sessionId = 's') =>
      map({ sessionId, update: { sessionUpdate: 'usage_update', ...patch } })[0]
        ?.update as SessionUpdate;
    const cost = { currency: 'USD', amount: 0.05 };
    const full = usage({ used: 120, size: 1000, cost });
    expect(endsAgentCycle(full)).toBe(false);
    expect(endsAgentCycle({ ...full, _meta: {} })).toBe(true);
    expect(usage({ used: 130 })).toMatchObject({ used: 130, size: 1000, cost });
    expect(usage({ used: 1 }, 'other')).not.toHaveProperty('cost');
    expect(usage({ size: null, cost: null })).toMatchObject({ used: 130, size: 0, cost: null });
  });

  it('keeps child activity off the main transcript and reports child usage and outcome', () => {
    const { send, work } = session();
    expect(
      send('subagent_update', { sessionId: 'c', title: 'Linter', description: 'Check' }),
    ).toContainEqual({
      kind: 'subagent_started',
      id: 'c',
      parentId: null,
      name: 'Linter',
      task: 'Check',
    });
    expect(work.busy()).toBe(true);
    expect(send('agent_message', { messageId: 'm', content: [text('Done')] }, 'c')).toEqual([]);
    const call = { toolCallId: 't', name: 'Read', kind: 'read' };
    for (const id of ['root', 'c'])
      expect(send('tool_call_update', call, id)).toContainEqual(
        expect.objectContaining({ kind: 'tool_started', id: 't' }),
      );
    const outputs = send('subagent_update', {
      sessionId: 'c',
      state: {
        state: 'idle',
        stopReason: 'end_turn',
        _meta: { claudeCode: { usage: { total_tokens: 10, tool_uses: 1, duration_ms: 50 } } },
      },
    });
    expect(outputs).toContainEqual({
      kind: 'subagent_report',
      id: 'c',
      report: { message: 'Done', usage: { tokens: 10, toolUses: 1, durationMs: 50 } },
    });
    expect(outputs).toContainEqual({ kind: 'subagent_finished', id: 'c', state: 'done' });
    expect(work.busy()).toBe(false);
  });

  it('streams terminal bytes across split UTF-8 and finishes with the terminal exit code', () => {
    const { send } = session();
    const terminalId = 'term';
    const toolCallId = 'call';
    send('terminal_update', { terminalId, cwd: '/work' });
    expect(
      send('tool_call_update', {
        toolCallId,
        title: 'pwd',
        kind: 'execute',
        content: [{ type: 'terminal', terminalId }],
      }),
    ).toContainEqual(expect.objectContaining({ kind: 'command_started', cwd: '/work' }));
    const bytes = Buffer.from('🌳');
    const chunk = (part: Buffer) =>
      send('terminal_output_chunk', { terminalId, data: part.toString('base64') });
    expect(chunk(bytes.subarray(0, 2))).toEqual([]);
    expect(chunk(bytes.subarray(2))).toContainEqual({
      kind: 'command_output',
      id: 'call',
      data: '🌳',
    });
    send('terminal_update', { terminalId, exitStatus: { exitCode: 9 } });
    expect(send('tool_call_update', { toolCallId, status: 'failed' })).toContainEqual({
      kind: 'command_finished',
      id: 'call',
      failed: true,
      exitCode: 9,
    });
  });

  it('replaces terminal output when the snapshot arrives after a tool reference', () => {
    const { send } = session();
    const terminalId = 'term';
    send('tool_call_update', {
      toolCallId: 't',
      title: 'pwd',
      kind: 'execute',
      content: [{ type: 'terminal', terminalId }],
    });
    expect(
      send('terminal_update', {
        terminalId,
        output: { data: Buffer.from('/work').toString('base64') },
      }),
    ).toContainEqual({ kind: 'command_output', id: 't', data: '/work', replace: true });
  });

  it('preserves the cost and context window', () => {
    const { send } = session();
    expect(
      send('usage_update', { used: 120, size: 1000, cost: { currency: 'USD', amount: 0.05 } }),
    ).toEqual([{ kind: 'usage', contextUsed: 120, contextSize: 1000, costUsd: 0.05 }]);
  });

  it('keeps a single text chunk when the command completes without content', () => {
    const { send } = session();
    const toolCallId = 'pwd';
    send('tool_call_update', { toolCallId, title: 'pwd', kind: 'execute', status: 'pending' });
    send('tool_call_content_chunk', {
      toolCallId,
      content: { type: 'content', content: text('/work') },
    });
    expect(send('tool_call_update', { toolCallId, status: 'completed' })).toContainEqual(
      expect.objectContaining({ kind: 'command_output', id: toolCallId, data: '/work' }),
    );
  });

  it('joins tool text chunks and closes cancelled calls', () => {
    const { send } = session();
    const toolCallId = 't';
    send('tool_call_update', { toolCallId, name: 'Read', status: 'pending' });
    for (const chunk of ['he', 'llo'])
      send('tool_call_content_chunk', {
        toolCallId,
        content: { type: 'content', content: text(chunk) },
      });
    const result = send('tool_call_update', { toolCallId, status: 'cancelled' });
    expect(result).toContainEqual(
      expect.objectContaining({ kind: 'tool_result', id: 't', output: 'hello' }),
    );
    expect(result).not.toContainEqual(expect.objectContaining({ failed: true }));
    expect(result).toContainEqual({
      kind: 'step_started',
      name: expect.stringMatching(/^Stopped: /),
    });
  });

  it('gives a background command the agent lets Spark cancel a stoppable task with a safe id', () => {
    const map = createUpdateMapper();
    const background = [{ type: 'terminal', terminalId: 'tc' }];
    map({
      sessionId: 'root',
      update: { sessionUpdate: 'terminal_update', terminalId: 'tc', capabilities: { cancel: {} } },
    });
    const [spawned] = map({
      sessionId: 'root',
      update: { sessionUpdate: 'state_update', state: 'idle', background },
    }).map((params) => params.update as Record<string, unknown>);
    expect(spawned).toMatchObject({ sessionUpdate: 'async_task_spawned', canStop: true });
    expect(spawned!.asyncTaskId).toMatch(/^[A-Za-z0-9_-]{1,200}$/);
    expect(taskTargetOf(spawned!.asyncTaskId)).toEqual({
      sessionId: 'root',
      type: 'terminal',
      id: 'tc',
    });
  });

  it('shows each file of a multi-file patch and skips files it cannot match', () => {
    const patch = {
      format: 'git_patch',
      text:
        '--- a/src/a.ts\n+++ b/src/a.ts\n@@ -1 +1 @@\n-one\n+two\n' +
        '--- a/src/b.ts\n+++ b/src/b.ts\n@@ -1 +1 @@\n-red\n+blue\n',
    };
    const changes = ['a', 'b', 'c'].map((name) => ({
      operation: 'modify',
      path: `/work/src/${name}.ts`,
    }));
    expect(fromV2ToolCall({ content: [{ type: 'diff', changes, patch }] })).toMatchObject({
      content: [
        { type: 'diff', path: '/work/src/a.ts', oldText: 'one', newText: 'two' },
        { type: 'diff', path: '/work/src/b.ts', oldText: 'red', newText: 'blue' },
      ],
      locations: [
        { path: '/work/src/a.ts' },
        { path: '/work/src/b.ts' },
        { path: '/work/src/c.ts' },
      ],
    });
  });

  it('marks a sub-agent the agent lets Spark cancel as stoppable', () => {
    const { send } = session();
    const state = { state: 'running' };
    expect(
      send('subagent_update', {
        sessionId: 'c',
        title: 'Builder',
        capabilities: { cancel: {} },
        state,
      }),
    ).toContainEqual(expect.objectContaining({ kind: 'subagent_started', id: 'c', canStop: true }));
    expect(send('subagent_update', { sessionId: 'd', title: 'Reader', state })).toContainEqual(
      expect.not.objectContaining({ canStop: true }),
    );
  });

  it('keeps both paths of moves even without a patch, and converts single-file hunks', () => {
    const changes = [{ operation: 'move', oldPath: '/work/a', path: '/work/b' }];
    const diff = { type: 'diff', changes };
    expect(fromV2ToolCall({ content: [diff] }).locations).toEqual([
      { path: '/work/a' },
      { path: '/work/b' },
    ]);
    const patch = { format: 'git_patch', text: '--- a/a\n+++ b/b\n@@ -1 +1 @@\n-one\n+two\n' };
    expect(fromV2ToolCall({ content: [{ ...diff, patch }] }).content).toEqual([
      { type: 'diff', path: '/work/b', oldText: 'one', newText: 'two' },
    ]);
    expect(
      fromV2ToolCall({
        content: [{ ...diff, patch, changes: [{ ...changes[0], oldPath: '/work/.env' }] }],
      }).content,
    ).toEqual([]);
  });

  it('keeps a child working while it waits on its own background command', () => {
    const { work, send } = session();
    const terminal = { type: 'terminal', terminalId: 'tc' };
    const idle = (background: unknown[]) => ({
      sessionId: 'c',
      state: { state: 'idle', stopReason: 'end_turn', background },
    });
    send('subagent_update', { sessionId: 'c', title: 'Builder' });
    send('state_update', { background: [{ type: 'subagent', sessionId: 'c' }] });
    send('state_update', { state: 'running', background: [terminal] }, 'c');
    const waiting = send('subagent_update', idle([terminal]));
    expect(waiting.filter((output) => output.kind === 'subagent_finished')).toEqual([]);
    expect(work.count()).toEqual({ agents: 1, tasks: 0, names: ['Builder'] });
    send('subagent_update', {
      sessionId: 'c',
      state: { state: 'running', background: [terminal] },
    });
    send('state_update', { state: 'running', background: [] }, 'c');
    expect(send('subagent_update', idle([]))).toContainEqual({
      kind: 'subagent_finished',
      id: 'c',
      state: 'done',
    });
    expect(send('subagent_update', idle([]))).toEqual([]);
  });

  it('ends a cancelled child at once, even with background work left', () => {
    const { send } = session();
    send('subagent_update', { sessionId: 'c', title: 'Builder' });
    const state = {
      state: 'idle',
      stopReason: 'cancelled',
      background: [{ type: 'terminal', terminalId: 'tc' }],
    };
    expect(send('subagent_update', { sessionId: 'c', state })).toContainEqual({
      kind: 'subagent_finished',
      id: 'c',
      state: 'cancelled',
    });
  });

  it('reopens a finished child that runs again and shows its later steps', () => {
    const { send, map } = session();
    const idle = { sessionId: 'c', state: { state: 'idle', stopReason: 'end_turn' } };
    send('subagent_update', { sessionId: 'c', title: 'Builder', description: 'Build' });
    expect(map.workerId('c')).toBe('c');
    send('subagent_update', idle);
    expect(map.workerId('c')).toBeNull();
    expect(send('subagent_update', { sessionId: 'c', state: { state: 'running' } })).toContainEqual(
      {
        kind: 'subagent_started',
        id: 'c:generation:2',
        parentId: null,
        name: 'Builder',
        task: 'Build',
      },
    );
    expect(map.workerId('c')).toBeNull();
    expect(map.workerId('c:generation:2')).toBe('c');
    const call = { toolCallId: 't', name: 'Read', kind: 'read' };
    expect(send('tool_call_update', call, 'c')).toContainEqual(
      expect.objectContaining({ kind: 'tool_started', id: 't', subagent: 'c:generation:2' }),
    );
    expect(send('subagent_update', idle)).toContainEqual({
      kind: 'subagent_finished',
      id: 'c:generation:2',
      state: 'done',
    });
  });

  it('reopens a finished child from its own running state, before its parent reports it', () => {
    const { send } = session();
    send('subagent_update', { sessionId: 'c', title: 'Builder', description: 'Build' });
    send('subagent_update', { sessionId: 'c', state: { state: 'idle', stopReason: 'end_turn' } });
    expect(send('state_update', { state: 'running' }, 'c')).toContainEqual({
      kind: 'subagent_started',
      id: 'c:generation:2',
      parentId: null,
      name: 'Builder',
      task: 'Build',
    });
    const call = { toolCallId: 't', name: 'Read', kind: 'read' };
    expect(send('tool_call_update', call, 'c')).toContainEqual(
      expect.objectContaining({ kind: 'tool_started', id: 't', subagent: 'c:generation:2' }),
    );
    expect(send('subagent_update', { sessionId: 'c', state: { state: 'running' } })).toEqual([]);
  });

  it('tracks background lists independently from child agents and ignores repeated lists', () => {
    const { work, send } = session();
    const state = { state: 'idle', background: [{ type: 'tool_call', toolCallId: 't' }] };
    send('state_update', state);
    send('state_update', state);
    expect(work.count().tasks).toBe(1);
    send('state_update', { state: 'running' });
    expect(work.busy()).toBe(true);
    send('state_update', { state: 'idle', background: [] });
    expect(work.busy()).toBe(false);
  });

  it('keeps the visible checklist when unrelated markdown is dismissed', () => {
    const { send } = session();
    const entries = [{ content: 'Test', priority: 'high', status: 'pending' }];
    expect(send('plan_update', { plan: { type: 'items', planId: 'p', entries } })).toEqual([
      { kind: 'plan', entries },
    ]);
    expect(send('plan_removed', { planId: 'other' })).toEqual([]);
    expect(send('plan_removed', { planId: 'p' })).toEqual([{ kind: 'plan', entries: [] }]);
  });
});
