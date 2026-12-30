import {
  googleSignInFlowSchema,
  hostedSparkListSchema,
  hostedSparkSchema,
  hostedSparkSignOutSchema,
  newRunOptionsSchema,
  type GoogleSignInFlow,
  type HostedSpark,
  type HostedSparkList,
  type HostedSparkSignOut,
  type NewRunOptions,
} from '@spark-outpost/contracts';
import { LOCAL_CONNECTION } from '../places/place-connection.ts';
import { apiFor } from '../places/place-queries.ts';
import type { PlaceConnection } from '../places/place.ts';

export const hostedSparkKeys = {
  all: ['hosted-sparks'] as const,
  list: ['hosted-sparks', 'list'] as const,
  options: (id: string) => ['hosted-sparks', 'options', id] as const,
};

const spark = (id: string) => `/hosted-sparks/${encodeURIComponent(id)}`;
const post = (body: unknown = {}): RequestInit => ({ method: 'POST', body: JSON.stringify(body) });

export function createHostedSparksApi(connection: PlaceConnection) {
  const { request } = connection;
  return {
    list: (): Promise<HostedSparkList> => request(hostedSparkListSchema, '/hosted-sparks'),
    add: (address: string): Promise<HostedSpark> =>
      request(hostedSparkSchema, '/hosted-sparks', post({ address })),
    signIn: (id: string): Promise<GoogleSignInFlow> =>
      request(googleSignInFlowSchema, `${spark(id)}/sign-in`, post()),
    cancelSignIn: (id: string): Promise<GoogleSignInFlow> =>
      request(googleSignInFlowSchema, `${spark(id)}/sign-in`, { method: 'DELETE' }),
    check: (id: string): Promise<HostedSpark> =>
      request(hostedSparkSchema, `${spark(id)}/check`, post()),
    options: (id: string): Promise<NewRunOptions> =>
      request(newRunOptionsSchema, `${spark(id)}/options`),
    signOut: (id: string): Promise<HostedSparkSignOut> =>
      request(hostedSparkSignOutSchema, `${spark(id)}/sign-out`, post()),
    remove: (id: string): Promise<HostedSparkSignOut> =>
      request(hostedSparkSignOutSchema, spark(id), { method: 'DELETE' }),
  };
}

export const hostedSparksApi = apiFor(LOCAL_CONNECTION, createHostedSparksApi);
