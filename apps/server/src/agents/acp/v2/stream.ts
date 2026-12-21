import type { AnyMessage, AnyResponse, Stream } from '@agentclientprotocol/sdk/unstable';
import { effectiveAcpV2 } from '../../../persistence/acp-v2-settings.ts';
import { objectFields } from '../object-fields.ts';
import { STEER_METHOD } from '../steering.ts';
import { ASYNC_TASK_STOP_METHOD } from '../task-stop.ts';
import { LATER_WORK_MS, stopMeta } from '../turn-stop.ts';
import { createForeground, type RequestId, type TurnEnd } from './foreground.ts';
import {
  advertised,
  fromV2Request,
  fromV2Result,
  toV2Request,
  toV2Result,
  type Fields,
} from './setup.ts';
import { stoppedSubagentOf, taskTargetOf } from './task-ids.ts';
import { createTaskOutputs } from './task-output.ts';
import { createUpdateMapper, type LiveToolCalls } from './updates.ts';

type Id = RequestId;
interface Call {
  method: string;
  params: Fields;
}

const OPENING_METHODS = ['session/resume', 'session/load', 'session/new', 'session/fork'];
const CANCEL_REQUEST_METHOD = '$/cancel_request';
const NOT_STOPPABLE = 'The agent does not let this background work be stopped on its own.';

function stopped(end: TurnEnd, live: LiveToolCalls): AnyMessage {
  const { id, idle, acceptedSteers: laterPrompts } = end;
  const { stopReason, usage, _meta } = idle;
  if (stopReason === 'error') {
    const { code, message, data } = objectFields(idle.error);
    return {
      jsonrpc: '2.0',
      id,
      error: {
        code: typeof code === 'number' ? code : -32603,
        message: typeof message === 'string' ? message : 'Agent stopped with an error.',
        data,
      },
    };
  }
  const reasonReported = typeof stopReason === 'string' && stopReason !== '';
  return {
    jsonrpc: '2.0',
    id,
    result: {
      stopReason: reasonReported ? stopReason : 'end_turn',
      usage,
      _meta: { ...objectFields(_meta), ...stopMeta({ reasonReported, ...live, laterPrompts }) },
    },
  };
}

export type ProtocolStream = Stream & { readonly wireVersion?: 1 | 2 | undefined };

export function protocolStream(
  stream: Stream,
  acpV2?: boolean,
  launchEnv?: NodeJS.ProcessEnv,
  activityWaitMs = LATER_WORK_MS,
): ProtocolStream {
  return effectiveAcpV2(acpV2 ?? null)
    ? negotiateStream(stream, launchEnv, activityWaitMs)
    : stream;
}

export function retryLegacy(response: AnyResponse): boolean {
  if (!('error' in response)) return false;
  const { code, data } = response.error;
  if (code === -32022) {
    const { supported } = objectFields(data);
    return !Array.isArray(supported) || supported.includes(1);
  }
  return code === -32600 || code === -32602;
}

function negotiateStream(
  stream: Stream,
  launchEnv: NodeJS.ProcessEnv | undefined,
  activityWaitMs: number,
): ProtocolStream {
  const sent = new Map<Id, Call>();
  const received = new Map<Id, Call>();
  const writer = stream.writable.getWriter();
  const outputs = createTaskOutputs();
  const updates = createUpdateMapper(outputs);
  let retrying = false;
  let version: 1 | 2 | undefined;
  const foreground = createForeground();
  let deliver!: (message: AnyMessage) => void;
  let activityWait: NodeJS.Timeout | undefined;
  let closed = false;

  const outbound = (message: AnyMessage): AnyMessage => {
    if (version === 1) return message;
    if ('method' in message) {
      const { method } = message;
      const params = objectFields(message.params);
      if ('id' in message) sent.set(message.id, { method, params });
      if (method === '_spark/worker_message') {
        const childId = updates.workerId(params.childId);
        if (!childId) throw new Error('Worker no longer running');
        return { ...message, params: { ...params, childId } };
      }
      if (method === 'session/prompt' && 'id' in message) {
        foreground.prompted(message.id, params.sessionId);
        return message;
      }
      if (method === 'session/resume' || method === 'session/load') {
        foreground.resuming(params.sessionId);
      }
      if (method === ASYNC_TASK_STOP_METHOD) {
        const target = taskTargetOf(params.asyncTaskId);
        if (!target || target.type === 'subagent') throw new Error('Unknown background task');
        if (!updates.cancellable(target)) throw new Error(NOT_STOPPABLE);
        const { sessionId, id } = target;
        return target.type === 'terminal'
          ? { ...message, method: 'terminal/cancel', params: { sessionId, terminalId: id } }
          : { ...message, method: 'tool_call/cancel', params: { sessionId, toolCallId: id } };
      }
      if (method === STEER_METHOD && 'id' in message) {
        foreground.steered(message.id);
        return {
          ...message,
          method: 'session/prompt',
          params: { sessionId: params.sessionId, prompt: params.prompt },
        };
      }
      return { ...message, ...toV2Request(method, params, launchEnv) };
    }
    const call = received.get(message.id);
    received.delete(message.id);
    if (!call || 'error' in message) return message;
    return {
      ...message,
      result: toV2Result(call.method, objectFields(message.result), call.params),
    };
  };

  const withdraw = (heldSteers: readonly Id[]) =>
    Promise.all(
      heldSteers.map((requestId) =>
        writer.write({ jsonrpc: '2.0', method: CANCEL_REQUEST_METHOD, params: { requestId } }),
      ),
    );

  const finish = async () => {
    const end = foreground.end();
    if (!end) return;
    clearTimeout(activityWait);
    deliver(stopped(end, updates.liveToolCalls(foreground.root())));
    await withdraw(end.heldSteers);
  };

  const awaitActivity = (id: Id) => {
    clearTimeout(activityWait);
    activityWait = setTimeout(() => {
      if (closed || !foreground.activityOverdue(id)) return;
      finish().catch(() => undefined);
    }, activityWaitMs);
    activityWait.unref();
  };

  const close = () => {
    closed = true;
    clearTimeout(activityWait);
    outputs.close();
  };

  const readable = stream.readable.pipeThrough(
    new TransformStream<AnyMessage, AnyMessage>({
      start(controller) {
        deliver = (message) => controller.enqueue(message);
      },
      flush() {
        closed = true;
        clearTimeout(activityWait);
      },
      async transform(message, controller) {
        if (version === 1) return controller.enqueue(message);
        if ('method' in message) {
          const { method } = message;
          const params = objectFields(message.params);
          if (method === 'session/update') {
            const { sessionId } = params;
            for (const mapped of updates(params, foreground.anonymousId(sessionId)))
              controller.enqueue({ ...message, params: mapped });
            const update = objectFields(params.update);
            if (update.sessionUpdate === 'user_message') {
              foreground.echoed(sessionId, update.messageId);
            }
            if (update.sessionUpdate !== 'state_update') return;
            const change = foreground.state(sessionId, update);
            if (change === 'turn_idle') return finish();
            if (change === null) return;
            const _meta =
              change === 'cycle_started'
                ? { sparkV2Running: true }
                : { sparkV2Idle: true, ...stopMeta(updates.liveToolCalls(sessionId)) };
            controller.enqueue({
              ...message,
              params: { sessionId, update: { sessionUpdate: 'session_info_update', _meta } },
            });
            return;
          }
          const mapped = fromV2Request(method, params);
          if ('id' in message) {
            const denied =
              method === 'session/request_permission' &&
              Array.isArray(mapped.params.options) &&
              !mapped.params.options.length;
            if (
              denied ||
              (method === 'elicitation/create' && mapped.params.mode === '_unsupported')
            ) {
              await writer.write({
                jsonrpc: '2.0',
                id: message.id,
                result: toV2Result(method, {}, params),
              });
              return;
            }
            received.set(message.id, { method, params });
          }
          return controller.enqueue({ ...message, ...mapped });
        }
        const { id } = message;
        const call = sent.get(id);
        sent.delete(id);
        if (!call) return controller.enqueue(message);
        const { method, params } = call;
        if (method === 'initialize') {
          if (!retrying && retryLegacy(message)) {
            retrying = true;
            sent.set(id, call);
            await writer.write({ jsonrpc: '2.0', id, method, params });
            return;
          }
          if ('error' in message) return controller.enqueue(message);
          const selected = objectFields(message.result).protocolVersion;
          if (selected !== 1 && (selected !== 2 || retrying)) {
            return controller.enqueue({
              jsonrpc: '2.0',
              id,
              error: {
                code: -32022,
                message: 'Agent selected an unsupported ACP version. Check the adapter version.',
              },
            });
          }
          const capabilities = objectFields(objectFields(message.result).capabilities);
          if (selected === 2 && !advertised(capabilities.session)) {
            return controller.enqueue({
              jsonrpc: '2.0',
              id,
              error: {
                code: -32601,
                message: 'This ACP v2 agent does not advertise chat sessions.',
              },
            });
          }
          version = selected;
          if (version === 1) return controller.enqueue(message);
        }
        if (method === STEER_METHOD) {
          const { messageId } = 'error' in message ? {} : objectFields(message.result);
          const inserted = typeof messageId === 'string' && messageId !== '';
          const placement = foreground.steerAnswered(id, inserted);
          if ('error' in message) return controller.enqueue(message);
          const outcome = inserted ? (placement ?? 'queued') : 'promptRequired';
          return controller.enqueue({ ...message, result: { outcome } });
        }
        if (method === 'session/prompt') {
          if ('error' in message) {
            controller.enqueue(message);
            await withdraw(foreground.promptFailed(id));
            return;
          }
          const acceptance = foreground.promptAccepted(id, objectFields(message.result).messageId);
          if (acceptance === 'await_activity') awaitActivity(id);
          return finish();
        }
        if ('error' in message) return controller.enqueue(message);
        const result = fromV2Result(method, objectFields(message.result), params);
        if (OPENING_METHODS.includes(method)) {
          if (method !== 'session/fork') foreground.opened(result.sessionId ?? params.sessionId);
          result.availableCommands ??= [];
        }
        controller.enqueue({ ...message, result });
        if (Array.isArray(result.availableCommands)) {
          const commands = {
            sessionUpdate: 'available_commands_update',
            availableCommands: result.availableCommands,
          };
          for (const mapped of updates({
            sessionId: result.sessionId ?? params.sessionId,
            update: commands,
          })) {
            controller.enqueue({ jsonrpc: '2.0', method: 'session/update', params: mapped });
          }
        }
      },
    }),
  );
  return {
    get wireVersion() {
      return version;
    },
    readable,
    writable: new WritableStream<AnyMessage>({
      write(message) {
        if (
          version === 2 &&
          'method' in message &&
          message.method === STEER_METHOD &&
          'id' in message &&
          !foreground.steerable(objectFields(message.params).sessionId)
        ) {
          deliver({ jsonrpc: '2.0', id: message.id, result: { outcome: 'promptRequired' } });
          return;
        }
        const stopped =
          version === 2 && 'method' in message && message.method === ASYNC_TASK_STOP_METHOD
            ? stoppedSubagentOf(objectFields(message.params).asyncTaskId)
            : null;
        if (stopped !== null && 'id' in message) {
          const child = { sessionId: stopped, type: 'subagent' as const, id: stopped };
          if (!updates.cancellable(child)) {
            deliver({
              jsonrpc: '2.0',
              id: message.id,
              error: { code: -32602, message: NOT_STOPPABLE },
            });
            return;
          }
          deliver({ jsonrpc: '2.0', id: message.id, result: {} });
          return writer.write({
            jsonrpc: '2.0',
            method: 'session/cancel',
            params: { sessionId: stopped },
          });
        }
        let outgoing: AnyMessage;
        try {
          outgoing = outbound(message);
        } catch (error) {
          if (!('id' in message) || !('method' in message)) throw error;
          sent.delete(message.id);
          deliver({
            jsonrpc: '2.0',
            id: message.id,
            error: {
              code: -32602,
              message: error instanceof Error ? error.message : 'Invalid session parameters',
            },
          });
          return;
        }
        return writer.write(outgoing);
      },
      close: () => {
        close();
        return writer.close();
      },
      abort: (reason) => {
        close();
        return writer.abort(reason);
      },
    }),
  };
}
