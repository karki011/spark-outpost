import {
  polishResultSchema,
  type PolishRequest,
  type PolishResult,
} from '@spark-outpost/contracts';
import type { PlaceConnection } from '../places/place.ts';

export function createPolishApi({ request }: PlaceConnection) {
  return {
    polish: (body: PolishRequest, signal: AbortSignal): Promise<PolishResult> =>
      request(polishResultSchema, '/composer/polish', {
        method: 'POST',
        body: JSON.stringify(body),
        signal,
      }),
  };
}
