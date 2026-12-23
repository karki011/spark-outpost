import * as acp from '@agentclientprotocol/sdk/unstable';
import { objectFields } from './object-fields.ts';
import { SDK_MESSAGE_METHOD } from './request-usage.ts';

type Fields = Record<string, unknown>;

function writesText(fields: Fields): boolean {
  if (fields.method !== acp.methods.client.session.update) return false;
  const update = objectFields(objectFields(fields.params).update);
  return (
    update.sessionUpdate === 'agent_message_chunk' && Boolean(objectFields(update.content).text)
  );
}

function completesMessage(fields: Fields): boolean {
  if (fields.method !== SDK_MESSAGE_METHOD) return false;
  const message = objectFields(objectFields(fields.params).message);
  return message.type === 'assistant' && message.parent_tool_use_id === null;
}

function messageEnded(sessionId: unknown): Fields {
  return {
    jsonrpc: '2.0',
    method: acp.methods.client.session.update,
    params: {
      sessionId,
      update: {
        sessionUpdate: 'agent_message_chunk',
        content: { type: 'text', text: '' },
        _meta: { spark: { messageEnded: true } },
      },
    },
  };
}

export function createMessageEnds(): (message: unknown) => unknown[] {
  const writing = new Set<unknown>();
  return (message) => {
    const fields = objectFields(message);
    const { sessionId } = objectFields(fields.params);
    if (writesText(fields)) writing.add(sessionId);
    if (!completesMessage(fields) || !writing.delete(sessionId)) return [message];
    return [message, messageEnded(sessionId)];
  };
}

export function markMessageEnds(stream: acp.Stream): acp.Stream {
  const mark = createMessageEnds();
  const readable = stream.readable.pipeThrough(
    new TransformStream<acp.AnyMessage, acp.AnyMessage>({
      transform(message, controller) {
        for (const each of mark(message)) controller.enqueue(each as acp.AnyMessage);
      },
    }),
  );
  return { readable, writable: stream.writable };
}
