import {
  hostedProvidersSchema,
  type HostedProviderId,
  type HostedProviders,
} from '@spark-outpost/contracts';
import { LOCAL_CONNECTION } from '../places/place-connection.ts';
import { apiFor } from '../places/place-queries.ts';
import type { PlaceConnection } from '../places/place.ts';

export const providerKeys = {
  all: ['hosted', 'providers'] as const,
};

const keyPath = (provider: HostedProviderId) =>
  `/spark-run/providers/${encodeURIComponent(provider)}/key`;

export function createProvidersApi(connection: PlaceConnection) {
  const { request } = connection;
  return {
    list: (): Promise<HostedProviders> => request(hostedProvidersSchema, '/spark-run/providers'),
    setKey: (provider: HostedProviderId, key: string): Promise<HostedProviders> =>
      request(hostedProvidersSchema, keyPath(provider), {
        method: 'PUT',
        body: JSON.stringify({ key }),
      }),
    removeKey: (provider: HostedProviderId): Promise<HostedProviders> =>
      request(hostedProvidersSchema, keyPath(provider), { method: 'DELETE', body: '{}' }),
  };
}

export const providersApi = apiFor(LOCAL_CONNECTION, createProvidersApi);
