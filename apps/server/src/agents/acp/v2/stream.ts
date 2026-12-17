import { randomUUID } from 'node:crypto';
import type { AnyMessage, AnyResponse, Stream } from '@agentclientprotocol/sdk/unstable';
import { effectiveAcpV2 } from '../../../persistence/acp-v2-settings.ts';
import { objectFields } from '../object-fields.ts';
import { STEER_METHOD } from '../steering.ts';
import { ASYNC_TASK_STOP_METHOD } from '../task-stop.ts';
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
import { createUpdateMapper } from './updates.ts';

type Id = string | number | null;
interface Call {
  method: string;
  params: Fields;
}
interface Foreground {
  anonymousId: string;
  id: Id;
  sessionId: unknown;
  pending: Set<Id>;
  idle?: Fields;
}

function stopped(id: Id, idle: Fields): AnyMessage {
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
  return { jsonrpc: '2.0', id, result: { stopReason: stopReason ?? 'end_turn', usage, _meta } };
}

export type ProtocolStream = Stream & { readonly wireVersion?: 1 | 2 | undefined };

export function protocolStream(
  stream: Stream,
  acpV2?: boolean,
  launchEnv?: NodeJS.ProcessEnv,
): ProtocolStream {
  return effectiveAcpV2(acpV2 ?? null) ? negotiateStream(stream, launchEnv) : stream;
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

function negotiateStream(stream: Stream, launchEnv?: NodeJS.ProcessEnv): ProtocolStream {
  const sent = new Map<Id, Call>();
  const received = new Map<Id, Call>();
  const writer = stream.writable.getWriter();
  const outputs = createTaskOutputs();
  const updates = createUpdateMapper(outputs);
  let retrying = false;
  let version: 1 | 2 | undefined;
  let turn: Foreground | undefined;
  let root: unknown;
  let active = false;
  let deliver!: (message: AnyMessage) => void;

  const outbound = (message: AnyMessage): AnyMessage => {
    if (version === 1) return message;
    if ('method' in message) {
      const { method } = message;
      const params = objectFields(message.params);
      if ('id' in message) sent.set(message.id, { method, params });
      if (method === 'session/prompt' && 'id' in message) {
        active = false;
        root = params.sessionId;
        turn = {
          anonymousId: randomUUID(),
          id: message.id,
          sessionId: params.sessionId,
          pending: new Set([message.id]),
        };
        return message;
      }
      if (method === ASYNC_TASK_STOP_METHOD) {
        const target = taskTargetOf(params.asyncTaskId);
        if (!target || target.type === 'subagent') throw new Error('Unknown background task');
        const { sessionId, id } = target;
        return target.type === 'terminal'
          ? { ...message, method: 'terminal/cancel', params: { sessionId, terminalId: id } }
          : { ...message, method: 'tool_call/cancel', params: { sessionId, toolCallId: id } };
      }
      if (method === STEER_METHOD && 'id' in message) {
        turn?.pending.add(message.id);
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

  const finish = (controller: TransformStreamDefaultController<AnyMessage>) => {
    if (!turn?.idle || turn.pending.size) return;
    controller.enqueue(stopped(turn.id, turn.idle));
    turn = undefined;
  };

  const readable = stream.readable.pipeThrough(
    new TransformStream<AnyMessage, AnyMessage>({
      start(controller) {
        deliver = (message) => controller.enqueue(message);
      },
      async transform(message, controller) {
        if (version === 1) return controller.enqueue(message);
        if ('method' in message) {
          const { method } = message;
          const params = objectFields(message.params);
          if (method === 'session/update') {
            const anonymousId =
              turn && params.sessionId === turn.sessionId && !turn.idle
                ? turn.anonymousId
                : undefined;
            for (const mapped of updates(params, anonymousId))
              controller.enqueue({ ...message, params: mapped });
            const update = objectFields(params.update);
            if (root && params.sessionId === root && update.sessionUpdate === 'state_update') {
              if (update.state === 'running' || update.state === 'requires_action') {
                active = true;
              } else if (update.state === 'idle' && active) {
                active = false;
                if (turn && !turn.idle) {
                  turn.idle = update;
                  finish(controller);
                } else {
                  controller.enqueue({
                    ...message,
                    params: {
                      sessionId: root,
                      update: {
                        sessionUpdate: 'session_info_update',
                        _meta: { sparkV2Idle: true },
                      },
                    },
                  });
                }
              }
            }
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
        if (method === 'session/prompt' || method === STEER_METHOD) {
          turn?.pending.delete(id);
          if ('error' in message) {
            if (method === 'session/prompt') {
              turn = undefined;
              active = false;
            }
            controller.enqueue(message);
          } else if (method === STEER_METHOD) {
            const { messageId } = objectFields(message.result);
            const outcome =
              typeof messageId === 'string' && messageId ? 'accepted' : 'promptRequired';
            controller.enqueue({ ...message, result: { outcome } });
          }
          finish(controller);
          return;
        }
        if ('error' in message) return controller.enqueue(message);
        const result = fromV2Result(method, objectFields(message.result), params);
        if (
          ['session/resume', 'session/load', 'session/new', 'session/fork'].includes(method) &&
          result.availableCommands == null
        ) {
          result.availableCommands = [];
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
          (!active ||
            !turn ||
            turn.idle ||
            turn.sessionId !== objectFields(message.params).sessionId)
        ) {
          const outcome =
            turn &&
            !active &&
            !turn.idle &&
            turn.sessionId === objectFields(message.params).sessionId
              ? 'later'
              : 'promptRequired';
          deliver({ jsonrpc: '2.0', id: message.id, result: { outcome } });
          return;
        }
        const stopped =
          version === 2 && 'method' in message && message.method === ASYNC_TASK_STOP_METHOD
            ? stoppedSubagentOf(objectFields(message.params).asyncTaskId)
            : null;
        if (stopped !== null && 'id' in message) {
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
        outputs.close();
        return writer.close();
      },
      abort: (reason) => {
        outputs.close();
        return writer.abort(reason);
      },
    }),
  };
}
