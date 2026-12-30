import {
  queueResponseSchema,
  type AnnotationInput,
  type QueueResponse,
} from '@spark-outpost/contracts';
import { LOCAL_CONNECTION } from '../../places/place-connection.ts';
import { apiFor } from '../../places/place-queries.ts';
import type { PlaceConnection } from '../../places/place.ts';

const path = (conversationId: string, rest = '') => `/conversations/${conversationId}/queue${rest}`;

export function createQueueApi({ request }: PlaceConnection) {
  return {
    add: (
      conversationId: string,
      id: string,
      content: string,
      origin?: 'voice' | 'pages',
      attachmentIds: readonly string[] = [],
      annotations: readonly AnnotationInput[] = [],
      fromCommand = false,
    ): Promise<QueueResponse> =>
      request(queueResponseSchema, path(conversationId), {
        method: 'POST',
        body: JSON.stringify({
          id,
          content,
          ...(origin ? { origin } : {}),
          ...(attachmentIds.length > 0 ? { attachmentIds } : {}),
          ...(annotations.length > 0 ? { annotations } : {}),
          ...(fromCommand ? { fromCommand } : {}),
        }),
      }),
    edit: (conversationId: string, id: string, content: string): Promise<QueueResponse> =>
      request(queueResponseSchema, path(conversationId, `/${id}`), {
        method: 'PATCH',
        body: JSON.stringify({ content }),
      }),
    order: (conversationId: string, ids: readonly string[]): Promise<QueueResponse> =>
      request(queueResponseSchema, path(conversationId, '/order'), {
        method: 'PUT',
        body: JSON.stringify({ ids }),
      }),
    remove: (conversationId: string, id: string): Promise<QueueResponse> =>
      request(queueResponseSchema, path(conversationId, `/${id}`), {
        method: 'DELETE',
        body: '{}',
      }),
    sendFirst: (
      conversationId: string,
      id: string,
      content: string,
      attachmentIds: readonly string[] = [],
      annotations: readonly AnnotationInput[] = [],
    ): Promise<QueueResponse> =>
      request(queueResponseSchema, path(conversationId, '/send-now'), {
        method: 'POST',
        body: JSON.stringify({ id, content, attachmentIds, annotations }),
      }),
    sendNow: (conversationId: string, id: string): Promise<QueueResponse> =>
      request(queueResponseSchema, path(conversationId, `/${id}/send-now`), {
        method: 'POST',
        body: '{}',
      }),
    resendSteer: (conversationId: string, id: string): Promise<QueueResponse> =>
      request(queueResponseSchema, `/conversations/${conversationId}/steers/${id}/resend`, {
        method: 'POST',
        body: '{}',
      }),
    dropSteer: (conversationId: string, id: string): Promise<QueueResponse> =>
      request(queueResponseSchema, `/conversations/${conversationId}/steers/${id}`, {
        method: 'DELETE',
        body: '{}',
      }),
  };
}

export const queueApi = apiFor(LOCAL_CONNECTION, createQueueApi);
