import { z } from 'zod';
import {
  workflowRunLogSchema,
  workflowRunSchema,
  type WorkflowRun,
  type WorkflowRunLog,
  type WorkflowRunLogQuery,
} from '@spark-outpost/contracts';
import { LOCAL_CONNECTION } from '../places/place-connection.ts';
import { apiFor } from '../places/place-queries.ts';
import type { PlaceConnection } from '../places/place.ts';

const runListSchema = z.object({ runs: z.array(workflowRunSchema) });

export const workflowRunKeys = {
  all: ['crew-workflow-runs'] as const,
  list: (workflowId: string) => ['crew-workflow-runs', 'list', workflowId] as const,
  one: (runId: string) => ['crew-workflow-runs', 'one', runId] as const,
  log: (filters: WorkflowRunLogQuery) => ['crew-workflow-runs', 'log', filters] as const,
  ofTurn: (turnRunId: string) => ['crew-workflow-runs', 'of-turn', turnRunId] as const,
};

function logAddress(query: WorkflowRunLogQuery): string {
  const params = new URLSearchParams(
    Object.entries(query).filter((entry): entry is [string, string] => entry[1] !== undefined),
  );
  return params.size > 0 ? `/workflow-runs?${params.toString()}` : '/workflow-runs';
}

export function createWorkflowRunsApi({ request }: PlaceConnection) {
  return {
    log: (query: WorkflowRunLogQuery): Promise<WorkflowRunLog> =>
      request(workflowRunLogSchema, logAddress(query)),
    list: async (workflowId: string): Promise<WorkflowRun[]> =>
      (await request(runListSchema, `/workflows/${workflowId}/runs`)).runs,
    ofTurn: (turnRunId: string): Promise<WorkflowRun> =>
      request(workflowRunSchema, `/workflow-runs/of-turn/${turnRunId}`),
    get: (runId: string): Promise<WorkflowRun> =>
      request(workflowRunSchema, `/workflow-runs/${runId}`),
    stop: (runId: string): Promise<WorkflowRun> =>
      request(workflowRunSchema, `/workflow-runs/${runId}/stop`, { method: 'POST' }),
  };
}

export const workflowRunsApi = apiFor(LOCAL_CONNECTION, createWorkflowRunsApi);
