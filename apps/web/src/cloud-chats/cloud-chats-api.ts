import { z } from 'zod';
import {
  cloudChatListSchema,
  cloudChatPageSchema,
  cloudChatSchema,
  cloudTargetListSchema,
  settledCloudStartSchema,
  type CloudChat,
  type CloudChatList,
  type CloudChatPage,
  type CloudTargetList,
  type HostedCardAnswer,
  type SettledCloudStart,
  type StartCloudChatRequest,
  type UpdateCloudChatRequest,
} from '@spark-outpost/contracts';
import { LOCAL_CONNECTION } from '../places/place-connection.ts';
import { apiFor } from '../places/place-queries.ts';
import type { PlaceConnection } from '../places/place.ts';

export const cloudChatKeys = {
  all: ['cloud-chats'] as const,
  list: ['cloud-chats', 'list'] as const,
  targets: (projectId: string | null) => ['cloud-chats', 'targets', projectId ?? ''] as const,
  page: (id: string) => ['cloud-chats', 'page', id] as const,
};

const chat = (id: string) => `/cloud-chats/${encodeURIComponent(id)}`;
const post = (body: unknown = {}): RequestInit => ({ method: 'POST', body: JSON.stringify(body) });

export function createCloudChatsApi(connection: PlaceConnection) {
  const { request } = connection;
  return {
    list: (): Promise<CloudChatList> => request(cloudChatListSchema, '/cloud-chats'),
    targets: (projectId: string | null): Promise<CloudTargetList> =>
      request(
        cloudTargetListSchema,
        projectId
          ? `/cloud-chats/targets?projectId=${encodeURIComponent(projectId)}`
          : '/cloud-chats/targets',
      ),
    start: (body: StartCloudChatRequest): Promise<CloudChat> =>
      request(cloudChatSchema, '/cloud-chats', post(body)),
    page: (id: string): Promise<CloudChatPage> => request(cloudChatPageSchema, chat(id)),
    retry: (id: string): Promise<CloudChat> =>
      request(cloudChatSchema, `${chat(id)}/retry`, post()),
    settle: (id: string): Promise<SettledCloudStart> =>
      request(settledCloudStartSchema, `${chat(id)}/settle`, post()),
    send: (id: string, messageId: string, text: string): Promise<CloudChatPage> =>
      request(cloudChatPageSchema, `${chat(id)}/messages`, post({ messageId, text })),
    stop: (id: string): Promise<CloudChatPage> =>
      request(cloudChatPageSchema, `${chat(id)}/stop`, post()),
    answer: (id: string, cardId: string, body: HostedCardAnswer): Promise<CloudChatPage> =>
      request(cloudChatPageSchema, `${chat(id)}/cards/${encodeURIComponent(cardId)}`, post(body)),
    update: (id: string, body: UpdateCloudChatRequest): Promise<CloudChat> =>
      request(cloudChatSchema, chat(id), { method: 'PATCH', body: JSON.stringify(body) }),
    remove: (id: string): Promise<null> => request(z.null(), chat(id), { method: 'DELETE' }),
  };
}

export const cloudChatsApi = apiFor(LOCAL_CONNECTION, createCloudChatsApi);
