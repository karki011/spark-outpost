import { z } from 'zod';
import {
  workflowTriggersListSchema,
  workflowTriggersViewSchema,
  type WorkflowTriggers,
  type WorkflowTriggersList,
  type WorkflowTriggersView,
} from '@spark-outpost/contracts';
import { LOCAL_CONNECTION } from '../places/place-connection.ts';
import { apiFor } from '../places/place-queries.ts';
import type { PlaceConnection } from '../places/place.ts';

export const triggerKeys = {
  all: ['crew-workflow-triggers'] as const,
  one: (id: string) => ['crew-workflow-triggers', id] as const,
};

export function createTriggersApi({ request }: PlaceConnection) {
  return {
    list: async (): Promise<WorkflowTriggersList['triggers']> =>
      (await request(workflowTriggersListSchema, '/workflow-triggers')).triggers,
    get: (id: string): Promise<WorkflowTriggersView> =>
      request(workflowTriggersViewSchema, `/workflows/${id}/triggers`),
    save: (id: string, triggers: WorkflowTriggers): Promise<WorkflowTriggersView> =>
      request(workflowTriggersViewSchema, `/workflows/${id}/triggers`, {
        method: 'PUT',
        body: JSON.stringify(triggers),
      }),
    release: async (holdId: string): Promise<void> => {
      await request(z.null(), `/workflow-holds/${holdId}/release`, { method: 'POST' });
    },
  };
}

export const triggersApi = apiFor(LOCAL_CONNECTION, createTriggersApi);
