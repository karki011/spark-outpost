import { QueryClient, type QueryClientConfig } from '@tanstack/react-query';
import { LOCAL_CONNECTION } from './place-connection.ts';
import type { PlaceConnection } from './place.ts';

const connections = new WeakMap<QueryClient, PlaceConnection>();
const built = new WeakMap<PlaceConnection, Map<unknown, unknown>>();

export function createPlaceQueries(
  connection: PlaceConnection,
  config?: QueryClientConfig,
): QueryClient {
  const client = new QueryClient(config);
  connections.set(client, connection);
  return client;
}

export function connectionOf(client: QueryClient): PlaceConnection {
  return connections.get(client) ?? LOCAL_CONNECTION;
}

export function placeApi<T>(
  connection: PlaceConnection,
  create: (connection: PlaceConnection) => T,
): T {
  const apis = built.get(connection) ?? new Map<unknown, unknown>();
  built.set(connection, apis);
  if (!apis.has(create)) apis.set(create, create(connection));
  return apis.get(create) as T;
}
