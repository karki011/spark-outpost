import {
  keepMemoryLearnedResponseSchema,
  memoryLearningStateSchema,
  type KeepMemoryLearned,
  type KeepMemoryLearnedResponse,
  type MemoryLearningSetting,
  type MemoryLearningState,
} from '@spark-outpost/contracts';
import { request } from './client.ts';

export const memoryLearningKey = ['memory-learning'] as const;

const change = (path: string, method: string, body?: unknown) =>
  request(memoryLearningStateSchema, `/memory/learning${path}`, {
    method,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });

export const memoryLearningApi = {
  state: (): Promise<MemoryLearningState> => request(memoryLearningStateSchema, '/memory/learning'),
  set: (setting: MemoryLearningSetting) => change('/setting', 'PUT', setting),
  remove: (id: string) => change(`/${id}`, 'DELETE'),
  removeAll: () => change('', 'DELETE'),
  keep: (id: string, input: KeepMemoryLearned): Promise<KeepMemoryLearnedResponse> =>
    request(keepMemoryLearnedResponseSchema, `/memory/learning/${id}/keep`, {
      method: 'POST',
      body: JSON.stringify(input),
    }),
};
