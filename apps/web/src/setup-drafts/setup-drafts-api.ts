import { setupDraftsSchema, type SetupDrafts, type SetupTarget } from '@spark-outpost/contracts';
import type { PlaceConnection } from '../places/place.ts';

export const setupDraftsKey = ['setup-drafts'] as const;

export function createSetupDraftsApi({ request }: PlaceConnection) {
  return {
    list: (): Promise<SetupDrafts> => request(setupDraftsSchema, '/setup-drafts'),
    clear: (target: SetupTarget): Promise<SetupDrafts> =>
      request(setupDraftsSchema, `/setup-drafts/${target}`, { method: 'DELETE' }),
  };
}
