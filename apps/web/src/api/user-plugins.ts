import { z } from 'zod';
import {
  userPluginsResponseSchema,
  type UserPluginsResponse,
  type UserPluginUpdate,
} from '@spark-outpost/contracts';
import { LOCAL_CONNECTION } from '../places/place-connection.ts';
import { apiFor } from '../places/place-queries.ts';
import type { PlaceConnection } from '../places/place.ts';

export const userPluginsKey = ['user-plugins'] as const;

export function createUserPluginsApi({ request }: PlaceConnection) {
  return {
    list: (): Promise<UserPluginsResponse> => request(userPluginsResponseSchema, '/user-plugins'),
    set: (key: string, change: UserPluginUpdate): Promise<unknown> =>
      request(z.unknown(), `/user-plugins/${encodeURIComponent(key)}`, {
        method: 'PUT',
        body: JSON.stringify(change),
      }),
    review: (key: string): Promise<UserPluginsResponse> =>
      request(userPluginsResponseSchema, `/user-plugins/${encodeURIComponent(key)}/review`, {
        method: 'POST',
      }),
  };
}

export const userPluginsApi = apiFor(LOCAL_CONNECTION, createUserPluginsApi);
