import {
  agentConnectorsResponseSchema,
  type AgentConnectorsResponse,
} from '@spark-outpost/contracts';
import { LOCAL_CONNECTION } from '../places/place-connection.ts';
import { apiFor } from '../places/place-queries.ts';
import type { PlaceConnection } from '../places/place.ts';

export const agentConnectorsKey = ['agent-connectors'] as const;

export function createAgentConnectorsApi({ request }: PlaceConnection) {
  return {
    fetch: (): Promise<AgentConnectorsResponse> =>
      request(agentConnectorsResponseSchema, '/agent-connectors'),
  };
}

export function fetchAgentConnectors(): Promise<AgentConnectorsResponse> {
  return apiFor(LOCAL_CONNECTION, createAgentConnectorsApi).fetch();
}
