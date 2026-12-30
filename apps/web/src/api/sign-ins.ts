import { z } from 'zod';
import {
  savedSignInSchema,
  signInListSchema,
  type CreateSignInRequest,
  type SavedSignIn,
  type UpdateSignInRequest,
} from '@spark-outpost/contracts';
import { LOCAL_CONNECTION } from '../places/place-connection.ts';
import { apiFor } from '../places/place-queries.ts';
import type { PlaceConnection } from '../places/place.ts';

export const signInKeys = {
  project: (projectId: string) => ['sign-ins', projectId] as const,
};

const path = (projectId: string, id = '') => `/projects/${projectId}/sign-ins${id ? `/${id}` : ''}`;

export function createSignInsApi({ request }: PlaceConnection) {
  return {
    list: async (projectId: string): Promise<SavedSignIn[]> =>
      (await request(signInListSchema, path(projectId))).signIns,
    create: (projectId: string, body: CreateSignInRequest): Promise<SavedSignIn> =>
      request(savedSignInSchema, path(projectId), { method: 'POST', body: JSON.stringify(body) }),
    update: (projectId: string, id: string, body: UpdateSignInRequest): Promise<SavedSignIn> =>
      request(savedSignInSchema, path(projectId, id), {
        method: 'PUT',
        body: JSON.stringify(body),
      }),
    remove: (projectId: string, id: string): Promise<null> =>
      request(z.null(), path(projectId, id), { method: 'DELETE' }),
  };
}

export const signInsApi = apiFor(LOCAL_CONNECTION, createSignInsApi);
