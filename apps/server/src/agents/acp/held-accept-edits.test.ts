import { describe, expect, it, vi } from 'vitest';
import type * as acp from '@agentclientprotocol/sdk/unstable';
import { UNGATED_TITLE, createEditsHold, holdAcceptEdits } from './held-accept-edits.ts';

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

function sentBy(hold: ReturnType<typeof createEditsHold>, request: acp.AnyMessage) {
  return hold.toAgent(request).message;
}

function at(value: unknown, path: string): unknown {
  return path
    .split('.')
    .reduce<unknown>((inner, key) => (inner as Record<string, unknown> | null)?.[key], value);
}

describe('createEditsHold', () => {
  it('runs Claude in default while Spark and the chat see Accept edits', () => {
    const hold = createEditsHold();
    expect(at(sentBy(hold, setMode(1, 'acceptEdits')), 'params.modeId')).toBe('default');
    const update = hold.fromAgent(modeUpdate('default'));
    expect(at(update.message, 'params.update.currentModeId')).toBe('acceptEdits');
    expect(update.send).toEqual([]);
    const options = hold.fromAgent(optionsUpdate('default')).message;
    expect(at(options, 'params.update.configOptions.0.currentValue')).toBe('acceptEdits');
    expect(at(options, 'params.update.configOptions.1.currentValue')).toBe('default');
  });

  it('resets through the mode option when Claude reports its mode as one', () => {
    const hold = createEditsHold();
    const [reset] = hold.fromAgent(optionsUpdate('acceptEdits')).send;
    expect(at(reset, 'method')).toBe('session/set_config_option');
    expect(at(reset, 'params')).toEqual({ sessionId: SESSION, configId: 'mode', value: 'default' });
  });

  it('keeps holding Accept edits when Claude refuses to switch to another mode', () => {
    const hold = createEditsHold();
    sentBy(hold, setMode(1, 'acceptEdits'));
    hold.fromAgent(message({ id: 1, result: {} }));
    sentBy(hold, setMode(2, 'plan'));
    hold.fromAgent(message({ id: 2, error: { code: -32603, message: 'no' } }));
    const shown = hold.fromAgent(modeUpdate('default')).message;
    expect(at(shown, 'params.update.currentModeId')).toBe('acceptEdits');
  });

  it('holds a refused reset while a switch away is unanswered, and resets once the switch fails', () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const hold = createEditsHold();
    sentBy(hold, setMode(1, 'acceptEdits'));
    hold.fromAgent(message({ id: 1, result: {} }));
    const [reset] = hold.fromAgent(modeUpdate('acceptEdits')).send;
    sentBy(hold, setMode(2, 'plan'));
    const refused = message({ id: at(reset, 'id'), error: { code: 1, message: 'no' } });
    expect(hold.fromAgent(refused).send).toEqual([]);
    const failed = hold.fromAgent(message({ id: 2, error: { code: 1, message: 'no' } }));
    expect(at(failed.send[0], 'params.modeId')).toBe('default');
    const shown = hold.fromAgent(modeUpdate('default')).message;
    expect(at(shown, 'params.update.currentModeId')).toBe('acceptEdits');
    errors.mockRestore();
  });

  it('does not reset an Accept edits report that arrives while a switch away is unanswered', () => {
    const hold = createEditsHold();
    sentBy(hold, setMode(1, 'acceptEdits'));
    sentBy(hold, setMode(2, 'plan'));
    expect(hold.fromAgent(modeUpdate('acceptEdits')).send).toEqual([]);
    expect(hold.fromAgent(message({ id: 2, result: {} })).send).toEqual([]);
    const shown = hold.fromAgent(modeUpdate('plan')).message;
    expect(at(shown, 'params.update.currentModeId')).toBe('plan');
  });

  it('keeps holding while a switch to Manual is unanswered, and after it is refused', () => {
    const hold = createEditsHold();
    sentBy(hold, setMode(1, 'acceptEdits'));
    hold.fromAgent(message({ id: 1, result: {} }));
    sentBy(hold, setMode(2, 'default'));
    const pending = hold.fromAgent(modeUpdate('default')).message;
    expect(at(pending, 'params.update.currentModeId')).toBe('acceptEdits');
    hold.fromAgent(message({ id: 2, error: { code: 1, message: 'no' } }));
    const refused = hold.fromAgent(modeUpdate('default')).message;
    expect(at(refused, 'params.update.currentModeId')).toBe('acceptEdits');
  });

  it('ignores an older switch that succeeds after Accept edits was picked again', () => {
    const hold = createEditsHold();
    sentBy(hold, setMode(1, 'acceptEdits'));
    hold.fromAgent(message({ id: 1, result: {} }));
    sentBy(hold, setMode(2, 'plan'));
    sentBy(hold, setMode(3, 'acceptEdits'));
    hold.fromAgent(message({ id: 2, result: {} }));
    hold.fromAgent(message({ id: 3, result: {} }));
    const shown = hold.fromAgent(modeUpdate('default')).message;
    expect(at(shown, 'params.update.currentModeId')).toBe('acceptEdits');
  });

  it('resets when a switch away is refused after Claude went back to Accept edits by itself', () => {
    const hold = createEditsHold();
    sentBy(hold, setMode(1, 'acceptEdits'));
    hold.fromAgent(message({ id: 1, result: {} }));
    sentBy(hold, setMode(2, 'plan'));
    hold.fromAgent(message({ id: 2, result: {} }));
    sentBy(hold, setMode(3, 'plan'));
    hold.fromAgent(modeUpdate('acceptEdits'));
    const refused = hold.fromAgent(message({ id: 3, error: { code: 1, message: 'no' } }));
    expect(at(refused.send[0], 'params.modeId')).toBe('default');
    const shown = hold.fromAgent(modeUpdate('default')).message;
    expect(at(shown, 'params.update.currentModeId')).toBe('acceptEdits');
  });

  it('sends Manual and other modes as they are', () => {
    const hold = createEditsHold();
    sentBy(hold, setMode(1, 'acceptEdits'));
    expect(at(sentBy(hold, setMode(2, 'default')), 'params.modeId')).toBe('default');
    hold.fromAgent(message({ id: 2, result: {} }));
    expect(at(hold.fromAgent(modeUpdate('default')).message, 'params.update.currentModeId')).toBe(
      'default',
    );
    expect(at(sentBy(hold, setMode(3, 'plan')), 'params.modeId')).toBe('plan');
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

  it('tries again when Claude refuses the reset, then stops the turn and the next prompt', () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const hold = createEditsHold();
    const turn = message({ id: 5, method: 'session/prompt', params: { sessionId: SESSION } });
    hold.toAgent(turn);
    let sent = hold.fromAgent(modeUpdate('acceptEdits')).send[0]!;
    const refused = (request: acp.AnyMessage) =>
      hold.fromAgent(message({ id: at(request, 'id'), error: { code: -32603, message: 'no' } }));
    for (let attempt = 1; attempt < 3; attempt += 1) {
      const again = refused(sent);
      expect(again.message).toBeNull();
      expect(at(again.send[0]!, 'params.modeId')).toBe('default');
      sent = again.send[0]!;
    }
    const stopped = refused(sent);
    expect(stopped.message).toBeNull();
    expect(at(stopped.send[0]!, 'method')).toBe('session/cancel');
    const ended = hold.fromAgent(message({ id: 5, result: { stopReason: 'cancelled' } }));
    expect(at(ended.message, 'error.message')).toBe(UNGATED_TITLE);
    expect(at(ended.message, 'result')).toBeUndefined();
    expect(errors).toHaveBeenCalledTimes(3);
    const prompt = message({ id: 9, method: 'session/prompt', params: { sessionId: SESSION } });
    const blocked = hold.toAgent(prompt);
    expect(at(blocked.message, 'params.modeId')).toBe('default');
    expect(at(blocked.reply, 'error.message')).toBe(UNGATED_TITLE);
    hold.fromAgent(message({ id: at(blocked.message, 'id'), result: {} }));
    expect(hold.toAgent(prompt)).toEqual({ message: prompt, reply: null });
    errors.mockRestore();
  });

  it('does not retry a refused reset once the chat has left Accept edits', () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const hold = createEditsHold();
    const sent = hold.fromAgent(modeUpdate('acceptEdits')).send[0]!;
    sentBy(hold, setMode(2, 'plan'));
    const late = hold.fromAgent(message({ id: at(sent, 'id'), error: { code: 1, message: 'no' } }));
    expect(late).toEqual({ message: null, send: [] });
    errors.mockRestore();
  });

  it('lets go when Claude moves to another mode, such as Plan', () => {
    const hold = createEditsHold();
    sentBy(hold, setMode(1, 'acceptEdits'));
    expect(at(hold.fromAgent(modeUpdate('plan')).message, 'params.update.currentModeId')).toBe(
      'plan',
    );
    expect(at(hold.fromAgent(modeUpdate('default')).message, 'params.update.currentModeId')).toBe(
      'default',
    );
  });

  it('shows Accept edits in the answer to a mode change made through the config option', () => {
    const hold = createEditsHold();
    const sent = sentBy(
      hold,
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
    sentBy(hold, message({ id: 1, method: 'session/load', params: { sessionId: SESSION } }));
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
