import { setupDraftsSchema, type SetupDrafts, type SetupTarget } from '@spark-outpost/contracts';
import { LOCAL_CONNECTION } from '../places/place-connection.ts';
import { apiFor } from '../places/place-queries.ts';
import type { PlaceConnection } from '../places/place.ts';

export const setupDraftsKey = ['setup-drafts'] as const;

export function createSetupDraftsApi({ request }: PlaceConnection) {
  return {
    list: (): Promise<SetupDrafts> => request(setupDraftsSchema, '/setup-drafts'),
    clear: (target: SetupTarget): Promise<SetupDrafts> =>
      request(setupDraftsSchema, `/setup-drafts/${target}`, { method: 'DELETE' }),
  };
}

export const setupDraftsApi = apiFor(LOCAL_CONNECTION, createSetupDraftsApi);
