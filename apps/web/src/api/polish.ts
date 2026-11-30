import {
  polishResultSchema,
  type PolishRequest,
  type PolishResult,
} from '@spark-outpost/contracts';
import { request } from './client.ts';

export const polishApi = {
  polish: (body: PolishRequest, signal: AbortSignal): Promise<PolishResult> =>
    request(polishResultSchema, '/composer/polish', {
      method: 'POST',
      body: JSON.stringify(body),
      signal,
    }),
};
