import { z } from 'zod';
import {
  workflowFileSchema,
  workflowRunSchema,
  workflowSummarySchema,
  workflowUsageSchema,
  type SaveWorkflow,
  type StartWorkflowRun,
  type WorkflowFile,
  type WorkflowRun,
  type WorkflowSummary,
  type WorkflowUsage,
} from '@spark-outpost/contracts';
import { LOCAL_CONNECTION } from '../places/place-connection.ts';
import { apiFor } from '../places/place-queries.ts';
import type { PlaceConnection } from '../places/place.ts';

const workflowListSchema = z.object({ workflows: z.array(workflowSummarySchema) });

export const workflowKeys = {
  all: ['crew-workflows'] as const,
  one: (id: string) => ['crew-workflows', id] as const,
  usage: (id: string) => ['crew-workflows', id, 'usage'] as const,
};

const json = (method: string, body: unknown): RequestInit => ({
  method,
  body: JSON.stringify(body),
});

export function createWorkflowsApi({ request }: PlaceConnection) {
  return {
    list: async (): Promise<WorkflowSummary[]> =>
      (await request(workflowListSchema, '/workflows')).workflows,
    get: (id: string): Promise<WorkflowFile> => request(workflowFileSchema, `/workflows/${id}`),
    usage: (id: string): Promise<WorkflowUsage> =>
      request(workflowUsageSchema, `/workflows/${id}/usage`),
    save: (input: SaveWorkflow): Promise<WorkflowFile> =>
      request(workflowFileSchema, `/workflows/${input.workflow.id}`, json('PUT', input)),
    remove: (id: string): Promise<null> =>
      request(z.null(), `/workflows/${id}`, { method: 'DELETE' }),
    startRun: (id: string, input: Partial<StartWorkflowRun> = {}): Promise<WorkflowRun> =>
      request(workflowRunSchema, `/workflows/${id}/runs`, json('POST', input)),
  };
}

export const workflowsApi = apiFor(LOCAL_CONNECTION, createWorkflowsApi);
