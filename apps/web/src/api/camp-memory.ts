import {
  campMemoryListSchema,
  campMemoryStateSchema,
  type CampMemoryAction,
} from '@spark-outpost/contracts';
import { request } from './client.ts';

const path = '/memory/camps';

export const campMemoryApi = {
  list: () => request(campMemoryListSchema, path),
  state: (id: string, signal: AbortSignal) =>
    request(campMemoryStateSchema, `${path}/${id}`, { signal }),
  change: (id: string, input: CampMemoryAction) =>
    request(campMemoryStateSchema, `${path}/${id}`, {
      method: 'POST',
      body: JSON.stringify(input),
    }),
};
