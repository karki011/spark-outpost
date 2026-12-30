import { z } from 'zod';
import { backgroundOutputSchema, type BackgroundOutput } from '@spark-outpost/contracts';
import { LOCAL_CONNECTION } from '../places/place-connection.ts';
import { apiFor } from '../places/place-queries.ts';
import type { PlaceConnection } from '../places/place.ts';

export const backgroundTaskKeys = {
  output: (runId: string, taskId: string) => ['background-task', 'output', runId, taskId] as const,
};

const at = (runId: string, taskId: string, rest: string) =>
  `/runs/${runId}/background-tasks/${encodeURIComponent(taskId)}/${rest}`;

const stopResponseSchema = z.object({ requested: z.boolean() });

export function createBackgroundTasksApi({ request }: PlaceConnection) {
  return {
    output: (runId: string, taskId: string, signal?: AbortSignal): Promise<BackgroundOutput> =>
      request(backgroundOutputSchema, at(runId, taskId, 'output'), signal ? { signal } : {}),
    stop: (runId: string, taskId: string): Promise<{ requested: boolean }> =>
      request(stopResponseSchema, at(runId, taskId, 'stop'), { method: 'POST', body: '{}' }),
    message: async (runId: string, childId: string, text: string): Promise<'direct' | 'relay'> => {
      const result = await request(
        z.object({ accepted: z.literal(true), route: z.enum(['direct', 'relay']) }),
        `/runs/${runId}/subagents/${encodeURIComponent(childId)}/messages`,
        {
          method: 'POST',
          body: JSON.stringify({ id: crypto.randomUUID(), text }),
        },
      );
      return result.route;
    },
    stopSubagent: (runId: string, subagentId: string): Promise<{ requested: boolean }> =>
      request(
        stopResponseSchema,
        `/runs/${runId}/subagents/${encodeURIComponent(subagentId)}/stop`,
        {
          method: 'POST',
          body: '{}',
        },
      ),
  };
}

export const backgroundTasksApi = apiFor(LOCAL_CONNECTION, createBackgroundTasksApi);
