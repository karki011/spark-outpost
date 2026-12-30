import { z } from 'zod';
import {
  remoteSparkLinksSchema,
  remoteSparkListSchema,
  remoteSparkSchema,
  type AddRemoteSparkRequest,
  type RemoteSpark,
  type RemoteSparkLinks,
  type RemoteSparkList,
  type RemoteSparkPlace,
} from '@spark-outpost/contracts';
import { LOCAL_CONNECTION } from '../places/place-connection.ts';
import { apiFor } from '../places/place-queries.ts';
import type { PlaceConnection } from '../places/place.ts';

export const remoteSparkKeys = {
  all: ['remote-sparks'] as const,
  links: ['remote-sparks', 'links'] as const,
};

export function createRemoteSparksApi(connection: PlaceConnection) {
  const { request } = connection;
  return {
    list: (): Promise<RemoteSparkList> => request(remoteSparkListSchema, '/remote-sparks'),
    links: (): Promise<RemoteSparkLinks> => request(remoteSparkLinksSchema, '/remote-sparks/links'),
    add: (body: AddRemoteSparkRequest): Promise<RemoteSpark> =>
      request(remoteSparkSchema, '/remote-sparks', { method: 'POST', body: JSON.stringify(body) }),
    rename: async (id: string, name: string): Promise<void> => {
      await request(z.unknown(), `/remote-sparks/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ name }),
      });
    },
    remove: async (id: string): Promise<void> => {
      await request(z.unknown(), `/remote-sparks/${id}`, { method: 'DELETE' });
    },
    renameLocal: async (name: string | null): Promise<void> => {
      await request(z.unknown(), '/remote-sparks/local', {
        method: 'PUT',
        body: JSON.stringify({ name }),
      });
    },
    setIcon: async (id: string, png: string): Promise<void> => {
      await request(z.unknown(), `/remote-sparks/${id}/icon`, {
        method: 'PUT',
        body: JSON.stringify({ png }),
      });
    },
    removeIcon: async (id: string): Promise<void> => {
      await request(z.unknown(), `/remote-sparks/${id}/icon`, { method: 'DELETE' });
    },
    open: async (id: string, place: RemoteSparkPlace): Promise<void> => {
      await request(z.unknown(), `/remote-sparks/${id}/open`, {
        method: 'POST',
        body: JSON.stringify({ place }),
      });
    },
  };
}

export const remoteSparksApi = apiFor(LOCAL_CONNECTION, createRemoteSparksApi);
