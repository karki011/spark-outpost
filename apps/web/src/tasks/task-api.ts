import {
  taskDetailSchema,
  taskLinkSchema,
  type AddTaskLinkRequest,
  type TaskDetail,
  type TaskLink,
} from '@spark-outpost/contracts';
import { LOCAL_CONNECTION } from '../places/place-connection.ts';
import { apiFor } from '../places/place-queries.ts';
import type { PlaceConnection } from '../places/place.ts';

export const taskKeys = {
  all: ['tasks'] as const,
  task: (id: string) => ['tasks', id] as const,
  changes: (id: string) => ['tasks', id, 'changes'] as const,
};

export function createTaskApi({ request }: PlaceConnection) {
  return {
    get: (id: string): Promise<TaskDetail> => request(taskDetailSchema, `/tasks/${id}`),
    addLink: (id: string, link: AddTaskLinkRequest): Promise<TaskLink> =>
      request(taskLinkSchema, `/tasks/${id}/links`, { method: 'POST', body: JSON.stringify(link) }),
    markdownUrl: (id: string, kind: 'plan') => `/api/tasks/${id}/artifacts/${kind}.md`,
  };
}

export const taskApi = apiFor(LOCAL_CONNECTION, createTaskApi);
