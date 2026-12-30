import {
  keepMemoryLearnedResponseSchema,
  memoryLearningStateSchema,
  type KeepMemoryLearned,
  type KeepMemoryLearnedResponse,
  type MemoryLearningSetting,
  type MemoryLearningState,
} from '@spark-outpost/contracts';
import { LOCAL_CONNECTION } from '../places/place-connection.ts';
import { apiFor } from '../places/place-queries.ts';
import type { PlaceConnection } from '../places/place.ts';

export const memoryLearningKey = ['memory-learning'] as const;

export function createMemoryLearningApi({ request }: PlaceConnection) {
  const change = (path: string, method: string, body?: unknown) =>
    request(memoryLearningStateSchema, `/memory/learning${path}`, {
      method,
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });

  return {
    state: (): Promise<MemoryLearningState> =>
      request(memoryLearningStateSchema, '/memory/learning'),
    set: (setting: MemoryLearningSetting) => change('/setting', 'PUT', setting),
    remove: (id: string) => change(`/${id}`, 'DELETE'),
    removeAll: () => change('', 'DELETE'),
    keep: (id: string, input: KeepMemoryLearned): Promise<KeepMemoryLearnedResponse> =>
      request(keepMemoryLearnedResponseSchema, `/memory/learning/${id}/keep`, {
        method: 'POST',
        body: JSON.stringify(input),
      }),
  };
}

export const memoryLearningApi = apiFor(LOCAL_CONNECTION, createMemoryLearningApi);
