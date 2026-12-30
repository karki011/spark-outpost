import {
  agentConnectorsResponseSchema,
  type AgentConnectorsResponse,
} from '@spark-outpost/contracts';
import type { PlaceConnection } from '../places/place.ts';

export const agentConnectorsKey = ['agent-connectors'] as const;

export function createAgentConnectorsApi({ request }: PlaceConnection) {
  return {
    fetch: (): Promise<AgentConnectorsResponse> =>
      request(agentConnectorsResponseSchema, '/agent-connectors'),
  };
}
