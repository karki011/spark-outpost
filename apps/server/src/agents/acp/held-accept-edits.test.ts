import { describe, expect, it, vi } from 'vitest';
import type * as acp from '@agentclientprotocol/sdk/unstable';
import { createEditsHold, holdAcceptEdits } from './held-accept-edits.ts';

const SESSION = 's1';

function message(fields: Record<string, unknown>): acp.AnyMessage {
  return { jsonrpc: '2.0', ...fields } as acp.AnyMessage;
}

function setMode(id: number, modeId: string) {
  return message({ id, method: 'session/set_mode', params: { sessionId: SESSION, modeId } });
}

function modeUpdate(currentModeId: string) {
  return message({
    method: 'session/update',
    params: { sessionId: SESSION, update: { sessionUpdate: 'current_mode_update', currentModeId } },
  });
}

function optionsUpdate(currentValue: string) {
  return message({
    method: 'session/update',
    params: {
      sessionId: SESSION,
      update: {
        sessionUpdate: 'config_option_update',
        configOptions: [
          { id: 'mode', type: 'select', currentValue, options: [] },
          { id: 'model', type: 'select', currentValue: 'default', options: [] },
        ],
      },
    },
  });
}

function at(value: unknown, path: string): unknown {
  return path
    .split('.')
    .reduce<unknown>((inner, key) => (inner as Record<string, unknown> | null)?.[key], value);
}

describe('createEditsHold', () => {
  it('runs Claude in default while Spark and the chat see Accept edits', () => {
    const hold = createEditsHold();
    expect(at(hold.toAgent(setMode(1, 'acceptEdits')), 'params.modeId')).toBe('default');
    const update = hold.fromAgent(modeUpdate('default'));
    expect(at(update.message, 'params.update.currentModeId')).toBe('acceptEdits');
    expect(update.send).toEqual([]);
    const options = hold.fromAgent(optionsUpdate('default')).message;
    expect(at(options, 'params.update.configOptions.0.currentValue')).toBe('acceptEdits');
    expect(at(options, 'params.update.configOptions.1.currentValue')).toBe('default');
  });

  it('sends Manual and other modes as they are', () => {
    const hold = createEditsHold();
    hold.toAgent(setMode(1, 'acceptEdits'));
    expect(at(hold.toAgent(setMode(2, 'default')), 'params.modeId')).toBe('default');
    expect(at(hold.fromAgent(modeUpdate('default')).message, 'params.update.currentModeId')).toBe(
      'default',
    );
    expect(at(hold.toAgent(setMode(3, 'plan')), 'params.modeId')).toBe('plan');
  });

  it('turns the mode back when Claude switches itself to Accept edits, once', () => {
    const hold = createEditsHold();
    const switched = hold.fromAgent(modeUpdate('acceptEdits'));
    expect(at(switched.message, 'params.update.currentModeId')).toBe('acceptEdits');
    expect(switched.send).toHaveLength(1);
    const sent = switched.send[0]!;
    expect(at(sent, 'method')).toBe('session/set_mode');
    expect(at(sent, 'params')).toEqual({ sessionId: SESSION, modeId: 'default' });
    expect(hold.fromAgent(optionsUpdate('acceptEdits')).send).toEqual([]);
    expect(hold.fromAgent(message({ id: at(sent, 'id'), result: {} })).message).toBeNull();
    expect(at(hold.fromAgent(modeUpdate('default')).message, 'params.update.currentModeId')).toBe(
      'acceptEdits',
    );
    expect(hold.fromAgent(modeUpdate('acceptEdits')).send).toHaveLength(1);
  });

  it('tries again when Claude refuses the reset, and again on its next Accept edits report', () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const hold = createEditsHold();
    let sent = hold.fromAgent(modeUpdate('acceptEdits')).send[0]!;
    const refused = (request: acp.AnyMessage) =>
      hold.fromAgent(message({ id: at(request, 'id'), error: { code: -32603, message: 'no' } }));
    for (let attempt = 1; attempt < 3; attempt += 1) {
      const again = refused(sent);
      expect(again.message).toBeNull();
      expect(at(again.send[0]!, 'params.modeId')).toBe('default');
      sent = again.send[0]!;
    }
    expect(refused(sent).send).toEqual([]);
    expect(errors).toHaveBeenCalledTimes(3);
    expect(hold.fromAgent(modeUpdate('acceptEdits')).send).toHaveLength(1);
    errors.mockRestore();
  });

  it('lets go when Claude moves to another mode, such as Plan', () => {
    const hold = createEditsHold();
    hold.toAgent(setMode(1, 'acceptEdits'));
    expect(at(hold.fromAgent(modeUpdate('plan')).message, 'params.update.currentModeId')).toBe(
      'plan',
    );
    expect(at(hold.fromAgent(modeUpdate('default')).message, 'params.update.currentModeId')).toBe(
      'default',
    );
  });

  it('shows Accept edits in the answer to a mode change made through the config option', () => {
    const hold = createEditsHold();
    const sent = hold.toAgent(
      message({
        id: 7,
        method: 'session/set_config_option',
        params: { sessionId: SESSION, configId: 'mode', value: 'acceptEdits' },
      }),
    );
    expect(at(sent, 'params.value')).toBe('default');
    const answer = hold.fromAgent(
      message({
        id: 7,
        result: { configOptions: [{ id: 'mode', type: 'select', currentValue: 'default' }] },
      }),
    );
    expect(at(answer.message, 'result.configOptions.0.currentValue')).toBe('acceptEdits');
  });

  it('turns a session that opens in Accept edits back to default', () => {
    const hold = createEditsHold();
    hold.toAgent(message({ id: 1, method: 'session/load', params: { sessionId: SESSION } }));
    const opened = hold.fromAgent(
      message({
        id: 1,
        result: { modes: { currentModeId: 'acceptEdits', availableModes: [] } },
      }),
    );
    expect(at(opened.message, 'result.modes.currentModeId')).toBe('acceptEdits');
    expect(at(opened.send[0]!, 'params.modeId')).toBe('default');
  });
});

describe('holdAcceptEdits', () => {
  it('writes the turned-back mode to Claude and keeps its answer from Spark', async () => {
    const written: acp.AnyMessage[] = [];
    let push!: (value: acp.AnyMessage) => void;
    const readable = new ReadableStream<acp.AnyMessage>({
      start(controller) {
        push = (value) => controller.enqueue(value);
      },
    });
    const writable = new WritableStream<acp.AnyMessage>({
      write: (value) => void written.push(value),
    });
    const held = holdAcceptEdits({ readable, writable });
    const reader = held.readable.getReader();
    const writer = held.writable.getWriter();
    await writer.write(setMode(1, 'acceptEdits'));
    expect(at(written[0]!, 'params.modeId')).toBe('default');
    push(modeUpdate('acceptEdits'));
    expect(at((await reader.read()).value!, 'params.update.currentModeId')).toBe('acceptEdits');
    push(modeUpdate('default'));
    expect(at((await reader.read()).value!, 'params.update.currentModeId')).toBe('acceptEdits');
    expect(at(written[1]!, 'params.modeId')).toBe('default');
  });
});
