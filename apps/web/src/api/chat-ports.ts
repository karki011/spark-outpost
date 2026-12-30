import { chatPortsResponseSchema, type ChatPortsResponse } from '@spark-outpost/contracts';
import { LOCAL_CONNECTION } from '../places/place-connection.ts';
import { apiFor } from '../places/place-queries.ts';
import type { PlaceConnection } from '../places/place.ts';

export const chatPortsKey = ['chat-ports'] as const;

export function createChatPortsApi({ request }: PlaceConnection) {
  return {
    fetch: (): Promise<ChatPortsResponse> => request(chatPortsResponseSchema, '/chat-ports'),
  };
}

export function fetchChatPorts(): Promise<ChatPortsResponse> {
  return apiFor(LOCAL_CONNECTION, createChatPortsApi).fetch();
}
