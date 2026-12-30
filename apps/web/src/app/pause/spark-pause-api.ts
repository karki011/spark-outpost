import { sparkPauseSchema, type SparkPause } from '@spark-outpost/contracts';
import { LOCAL_CONNECTION } from '../../places/place-connection.ts';
import { apiFor } from '../../places/place-queries.ts';
import type { PlaceConnection } from '../../places/place.ts';

export const sparkPauseKey = ['spark-pause'] as const;

export function createSparkPauseApi({ request }: PlaceConnection) {
  return {
    get: (): Promise<SparkPause> => request(sparkPauseSchema, '/spark-pause'),
    set: (paused: boolean): Promise<SparkPause> =>
      request(sparkPauseSchema, '/spark-pause', {
        method: 'PUT',
        body: JSON.stringify({ paused }),
      }),
  };
}

export const sparkPauseApi = apiFor(LOCAL_CONNECTION, createSparkPauseApi);
