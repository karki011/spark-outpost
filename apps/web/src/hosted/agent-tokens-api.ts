import { z } from 'zod';
import {
  agentTokenListSchema,
  createAgentTokenResponseSchema,
  type AgentTokenList,
  type CreateAgentTokenRequest,
  type CreateAgentTokenResponse,
} from '@spark-outpost/contracts';
import { request } from '../api/client.ts';

export const agentTokenKeys = {
  all: ['hosted', 'agent-tokens'] as const,
};

export const agentTokensApi = {
  list: (): Promise<AgentTokenList> => request(agentTokenListSchema, '/hosted/agent-tokens'),
  create: (body: CreateAgentTokenRequest): Promise<CreateAgentTokenResponse> =>
    request(createAgentTokenResponseSchema, '/hosted/agent-tokens', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  revoke: (id: string): Promise<null> =>
    request(z.null(), `/hosted/agent-tokens/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      body: '{}',
    }),
};
