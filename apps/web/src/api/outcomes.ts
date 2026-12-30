import {
  outcomeResponseSchema,
  type OutcomeResponse,
  type SaveFeedbackRequest,
} from '@spark-outpost/contracts';
import type { PlaceConnection } from '../places/place.ts';

export const outcomeKeys = {
  all: ['outcome'] as const,
  run: (runId: string) => ['outcome', runId] as const,
};

export function createOutcomesApi({ request }: PlaceConnection) {
  return {
    get: (runId: string): Promise<OutcomeResponse> =>
      request(outcomeResponseSchema, `/runs/${runId}/outcome`),
    saveFeedback: (runId: string, feedback: SaveFeedbackRequest): Promise<OutcomeResponse> =>
      request(outcomeResponseSchema, `/runs/${runId}/feedback`, {
        method: 'PUT',
        body: JSON.stringify(feedback),
      }),
  };
}
