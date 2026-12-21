import * as acp from '@agentclientprotocol/sdk/unstable';
import { objectFields } from './object-fields.ts';

export const HELD_MODE = 'acceptEdits';
const RUN_MODE = 'default';
const MODE_CONFIG = 'mode';
const INJECTED_PREFIX = 'spark-held-mode-';
const RESET_TRIES = 3;

type Fields = Record<string, unknown>;

interface Passed {
  message: acp.AnyMessage | null;
  send: acp.AnyMessage[];
}

function text(value: unknown): string | null {
  return typeof value === 'string' ? value : null;
}

function requestedMode(method: string, params: Fields): string | null {
  if (method === acp.methods.agent.session.setMode) return text(params.modeId);
  if (method === acp.methods.agent.session.setConfigOption && params.configId === MODE_CONFIG) {
    return text(params.value);
  }
  return null;
}

function withRequestedMode(method: string, params: Fields, mode: string): Fields {
  return method === acp.methods.agent.session.setMode
    ? { ...params, modeId: mode }
    : { ...params, value: mode };
}

function reportedModes(result: Fields): string[] {
  const legacy = text(objectFields(result.modes).currentModeId);
  const options = Array.isArray(result.configOptions) ? result.configOptions : [];
  const configured = options.flatMap((option) => {
    const fields = objectFields(option);
    return fields.id === MODE_CONFIG ? (text(fields.currentValue) ?? []) : [];
  });
  return legacy === null ? configured : [legacy, ...configured];
}

function shownAsHeld(result: Fields): Fields {
  const held = (mode: unknown) => (mode === RUN_MODE ? HELD_MODE : mode);
  const modes = objectFields(result.modes);
  const options = Array.isArray(result.configOptions) ? result.configOptions : null;
  return {
    ...result,
    ...('currentModeId' in result ? { currentModeId: held(result.currentModeId) } : {}),
    ...('currentModeId' in modes
      ? { modes: { ...modes, currentModeId: held(modes.currentModeId) } }
      : {}),
    ...(options
      ? {
          configOptions: options.map((option) => {
            const fields = objectFields(option);
            return fields.id === MODE_CONFIG
              ? { ...fields, currentValue: held(fields.currentValue) }
              : option;
          }),
        }
      : {}),
  };
}

interface Switching {
  sessionId: string;
  order: number;
  leaving: boolean;
  held: boolean;
  ungated: boolean;
}

function modeOption(result: Fields): boolean {
  const options = Array.isArray(result.configOptions) ? result.configOptions : [];
  return options.some((option) => objectFields(option).id === MODE_CONFIG);
}

interface Sent {
  message: acp.AnyMessage;
  reply: acp.AnyMessage | null;
}

export const UNGATED_TITLE =
  'Claude would not leave its own Accept edits, so Spark stopped the turn before a command could run without asking. Send again to retry.';

function cancelTurn(sessionId: string): acp.AnyMessage {
  return {
    jsonrpc: '2.0',
    method: acp.methods.agent.session.cancel,
    params: { sessionId },
  } as acp.AnyMessage;
}

function refusedPrompt(id: unknown): acp.AnyMessage {
  return {
    jsonrpc: '2.0',
    id,
    error: { code: -32603, message: UNGATED_TITLE },
  } as acp.AnyMessage;
}

export function createEditsHold() {
  const held = new Set<string>();
  const inAgent = new Map<string, string>();
  const requests = new Map<string | number, string | null>();
  const resets = new Map<string, string>();
  const tries = new Map<string, number>();
  const ungated = new Set<string>();
  const prompts = new Map<string | number, string>();
  const stopping = new Set<string>();
  const byConfig = new Set<string>();
  const switching = new Map<string | number, Switching>();
  const leaving = new Map<string, number>();
  const targets = new Map<string, string>();
  const latest = new Map<string, number>();
  const settled = new Map<string, Switching>();
  let switches = 0;
  let injected = 0;

  const runPlainly = (sessionId: string): acp.AnyMessage => {
    injected += 1;
    resets.set(`${INJECTED_PREFIX}${injected}`, sessionId);
    const request = byConfig.has(sessionId)
      ? {
          method: acp.methods.agent.session.setConfigOption,
          params: { sessionId, configId: MODE_CONFIG, value: RUN_MODE },
        }
      : { method: acp.methods.agent.session.setMode, params: { sessionId, modeId: RUN_MODE } };
    return { jsonrpc: '2.0', id: `${INJECTED_PREFIX}${injected}`, ...request } as acp.AnyMessage;
  };

  const seen = (
    sessionId: string,
    reported: readonly string[],
    viaConfig: boolean,
  ): acp.AnyMessage[] => {
    if (viaConfig && reported.length > 0) byConfig.add(sessionId);
    const target = targets.get(sessionId);
    if (target !== undefined && target !== RUN_MODE && reported.includes(target)) {
      held.delete(sessionId);
      ungated.delete(sessionId);
    }
    const switched = reported.includes(HELD_MODE);
    const other = reported.find((mode) => mode !== HELD_MODE && mode !== RUN_MODE);
    if (other !== undefined && !switched) {
      held.delete(sessionId);
      ungated.delete(sessionId);
      inAgent.set(sessionId, other);
      return [];
    }
    if (!switched) {
      if (reported.length > 0) {
        inAgent.set(sessionId, RUN_MODE);
        ungated.delete(sessionId);
      }
      return [];
    }
    held.add(sessionId);
    if (inAgent.get(sessionId) === HELD_MODE) return [];
    inAgent.set(sessionId, HELD_MODE);
    if (leaving.has(sessionId)) return [];
    return [runPlainly(sessionId)];
  };

  const release = (sessionId: string) => {
    held.delete(sessionId);
    ungated.delete(sessionId);
  };

  const switchAnswered = (switched: Switching, refused: boolean): acp.AnyMessage[] => {
    const { sessionId } = switched;
    const newest = latest.get(sessionId) === switched.order;
    const before = settled.get(sessionId);
    if (switched.leaving) {
      const open = (leaving.get(sessionId) ?? 1) - 1;
      if (open > 0) leaving.set(sessionId, open);
      else {
        leaving.delete(sessionId);
        targets.delete(sessionId);
      }
    }
    if (!refused) {
      if (!before || before.order < switched.order) settled.set(sessionId, switched);
      if (newest && switched.leaving) release(sessionId);
      return [];
    }
    if (!newest) return [];
    if (before?.leaving) {
      release(sessionId);
      return [];
    }
    if (switched.leaving) {
      const stuck = held.has(sessionId) && inAgent.get(sessionId) === HELD_MODE;
      return stuck && !leaving.has(sessionId) ? [runPlainly(sessionId)] : [];
    }
    if (before) {
      held.add(sessionId);
      return [];
    }
    if (switched.held) held.add(sessionId);
    else held.delete(sessionId);
    if (switched.ungated) ungated.add(sessionId);
    else ungated.delete(sessionId);
    return [];
  };

  const resetAnswered = (id: string, error: unknown): Passed => {
    const sessionId = resets.get(id);
    resets.delete(id);
    if (sessionId === undefined) return { message: null, send: [] };
    if (error === null || !held.has(sessionId) || leaving.has(sessionId)) {
      tries.delete(sessionId);
      if (error === null) ungated.delete(sessionId);
      return { message: null, send: [] };
    }
    const tried = (tries.get(sessionId) ?? 0) + 1;
    tries.set(sessionId, tried);
    console.error(`Claude refused to leave Accept edits (try ${tried} of ${RESET_TRIES})`, error);
    if (tried < RESET_TRIES) return { message: null, send: [runPlainly(sessionId)] };
    tries.delete(sessionId);
    inAgent.delete(sessionId);
    ungated.add(sessionId);
    const open = [...prompts.values()].includes(sessionId);
    if (!open) return { message: null, send: [] };
    stopping.add(sessionId);
    return { message: null, send: [cancelTurn(sessionId)] };
  };

  const toAgent = (message: acp.AnyMessage): Sent => {
    const fields = message as Fields;
    const method = text(fields.method);
    if (method === null) return { message, reply: null };
    const params = objectFields(fields.params);
    const sessionId = text(params.sessionId);
    if (method === acp.methods.agent.session.prompt && sessionId && ungated.has(sessionId)) {
      inAgent.set(sessionId, HELD_MODE);
      return { message: runPlainly(sessionId), reply: refusedPrompt(fields.id) };
    }
    if ('id' in fields) requests.set(fields.id as string | number, sessionId);
    if (method === acp.methods.agent.session.prompt && sessionId && 'id' in fields) {
      prompts.set(fields.id as string | number, sessionId);
    }
    const mode = requestedMode(method, params);
    if (sessionId === null || mode === null) return { message, reply: null };
    if (method === acp.methods.agent.session.setConfigOption) byConfig.add(sessionId);
    const leaves = mode !== HELD_MODE;
    if ('id' in fields) {
      switches += 1;
      latest.set(sessionId, switches);
      const before = { sessionId, order: switches, leaving: leaves, held: held.has(sessionId) };
      switching.set(fields.id as string | number, { ...before, ungated: ungated.has(sessionId) });
      if (leaves) leaving.set(sessionId, (leaving.get(sessionId) ?? 0) + 1);
      if (leaves) targets.set(sessionId, mode);
    }
    if (leaves) {
      if (!('id' in fields)) {
        held.delete(sessionId);
        ungated.delete(sessionId);
      }
      return { message, reply: null };
    }
    held.add(sessionId);
    inAgent.set(sessionId, RUN_MODE);
    const sent = { ...fields, params: withRequestedMode(method, params, RUN_MODE) };
    return { message: sent as acp.AnyMessage, reply: null };
  };

  const fromAgent = (message: acp.AnyMessage): Passed => {
    const fields = message as Fields;
    const method = text(fields.method);
    if (method === acp.methods.client.session.update) {
      const params = objectFields(fields.params);
      const sessionId = text(params.sessionId);
      const update = objectFields(params.update);
      if (sessionId === null) return { message, send: [] };
      const reported =
        update.sessionUpdate === 'current_mode_update'
          ? [text(update.currentModeId) ?? '']
          : update.sessionUpdate === 'config_option_update'
            ? reportedModes(update)
            : [];
      const send = seen(sessionId, reported, update.sessionUpdate === 'config_option_update');
      if (!held.has(sessionId)) return { message, send };
      return {
        message: {
          ...fields,
          params: { ...params, update: shownAsHeld(update) },
        } as acp.AnyMessage,
        send,
      };
    }
    if (method !== null || !('id' in fields)) return { message, send: [] };
    const id = fields.id as string | number;
    if (typeof id === 'string' && id.startsWith(INJECTED_PREFIX)) {
      return resetAnswered(id, 'error' in fields ? fields.error : null);
    }
    const prompted = prompts.get(id);
    prompts.delete(id);
    if (prompted !== undefined && stopping.delete(prompted)) {
      return { message: refusedPrompt(id), send: [] };
    }
    const asked = requests.get(id);
    requests.delete(id);
    const switched = switching.get(id);
    switching.delete(id);
    const retried = switched ? switchAnswered(switched, !('result' in fields)) : [];
    const result = objectFields(fields.result);
    const sessionId = asked ?? text(result.sessionId);
    if (sessionId === null || !('result' in fields)) return { message, send: retried };
    const send = [...retried, ...seen(sessionId, reportedModes(result), modeOption(result))];
    if (!held.has(sessionId)) return { message, send };
    return { message: { ...fields, result: shownAsHeld(result) } as acp.AnyMessage, send };
  };

  return { toAgent, fromAgent };
}

export function holdAcceptEdits(stream: acp.Stream): acp.Stream {
  const hold = createEditsHold();
  const writer = stream.writable.getWriter();
  let toClient: TransformStreamDefaultController<acp.AnyMessage> | null = null;
  const readable = stream.readable.pipeThrough(
    new TransformStream<acp.AnyMessage, acp.AnyMessage>({
      start(controller) {
        toClient = controller;
      },
      async transform(message, controller) {
        const { message: passed, send } = hold.fromAgent(message);
        if (passed) controller.enqueue(passed);
        for (const request of send) await writer.write(request);
      },
    }),
  );
  const writable = new WritableStream<acp.AnyMessage>({
    async write(message) {
      const { message: sent, reply } = hold.toAgent(message);
      await writer.write(sent);
      if (reply) toClient?.enqueue(reply);
    },
    close: () => writer.close(),
    abort: (reason) => writer.abort(reason),
  });
  return { readable, writable };
}
