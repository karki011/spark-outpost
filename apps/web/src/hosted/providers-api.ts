import {
  hostedProvidersSchema,
  type HostedProviderId,
  type HostedProviders,
} from '@spark-outpost/contracts';
import { request } from '../api/client.ts';

export const providerKeys = {
  all: ['hosted', 'providers'] as const,
};

const keyPath = (provider: HostedProviderId) =>
  `/spark-run/providers/${encodeURIComponent(provider)}/key`;

export const providersApi = {
  list: (): Promise<HostedProviders> => request(hostedProvidersSchema, '/spark-run/providers'),
  setKey: (provider: HostedProviderId, key: string): Promise<HostedProviders> =>
    request(hostedProvidersSchema, keyPath(provider), {
      method: 'PUT',
      body: JSON.stringify({ key }),
    }),
  removeKey: (provider: HostedProviderId): Promise<HostedProviders> =>
    request(hostedProvidersSchema, keyPath(provider), { method: 'DELETE', body: '{}' }),
};
