import { createContext, useContext, type ReactNode } from 'react';
import { QueryClientContext, QueryClientProvider, type QueryClient } from '@tanstack/react-query';
import { LOCAL_CONNECTION } from './place-connection.ts';
import { connectionOf, placeApi } from './place-queries.ts';
import type { Place, PlaceConnection } from './place.ts';

const NO_OTHER_PLACES: readonly QueryClient[] = [];

export const OtherPlacesContext = createContext<readonly QueryClient[]>(NO_OTHER_PLACES);

export function usePlaceConnection(): PlaceConnection {
  const client = useContext(QueryClientContext);
  return client ? connectionOf(client) : LOCAL_CONNECTION;
}

export function usePlace(): Place {
  return usePlaceConnection().place;
}

export function usePlaceApi<T>(create: (connection: PlaceConnection) => T): T {
  return placeApi(usePlaceConnection(), create);
}

interface PlaceScopeProps {
  placeId: string;
  children: ReactNode;
}

export function PlaceScope({ placeId, children }: PlaceScopeProps) {
  const current = usePlace();
  const others = useContext(OtherPlacesContext);
  if (current.id === placeId) return children;
  const queries = others.find((client) => connectionOf(client).place.id === placeId);
  if (!queries) return null;
  return <QueryClientProvider client={queries}>{children}</QueryClientProvider>;
}
