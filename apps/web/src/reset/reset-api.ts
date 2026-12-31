import { resetReportSchema, type ResetReport } from '@spark-outpost/contracts';
import { LOCAL_CONNECTION } from '../places/place-connection.ts';
import { apiFor } from '../places/place-queries.ts';
import type { PlaceConnection } from '../places/place.ts';

export function createResetApi({ request }: PlaceConnection) {
  return {
    resetSparkOutpost: (keepApiKeys: boolean): Promise<ResetReport> =>
      request(resetReportSchema, '/reset', {
        method: 'POST',
        body: JSON.stringify({ keepApiKeys }),
      }),
  };
}

export function resetSparkOutpost(keepApiKeys: boolean): Promise<ResetReport> {
  return apiFor(LOCAL_CONNECTION, createResetApi).resetSparkOutpost(keepApiKeys);
}
