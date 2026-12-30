import { commandOutputResponseSchema, type CommandOutputResponse } from '@spark-outpost/contracts';
import { LOCAL_CONNECTION } from '../../places/place-connection.ts';
import { apiFor } from '../../places/place-queries.ts';
import type { PlaceConnection } from '../../places/place.ts';

export const commandOutputKey = (runId: string, id: string, running: boolean) =>
  ['command-output', runId, id, running ? 'running' : 'ended'] as const;

export function createCommandApi({ request }: PlaceConnection) {
  return {
    output: (runId: string, id: string): Promise<CommandOutputResponse> =>
      request(commandOutputResponseSchema, `/runs/${runId}/commands/${id}/output`),
  };
}

export function fetchCommandOutput(runId: string, id: string): Promise<CommandOutputResponse> {
  return apiFor(LOCAL_CONNECTION, createCommandApi).output(runId, id);
}
