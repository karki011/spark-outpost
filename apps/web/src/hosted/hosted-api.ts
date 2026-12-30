import { z } from 'zod';
import { HOSTED_APP_CONNECT_PAGE, hostedMeSchema, type HostedMe } from '@spark-outpost/contracts';
import { LOCAL_CONNECTION } from '../places/place-connection.ts';
import { apiFor } from '../places/place-queries.ts';
import type { PlaceConnection } from '../places/place.ts';

export const SIGN_IN_PATH = '/api/hosted/sign-in';
const REQUEST_ID = /^[A-Za-z0-9_-]{43}$/;

export function appConnectRequestId(pathname: string): string | null {
  if (!pathname.startsWith(HOSTED_APP_CONNECT_PAGE)) return null;
  const id = pathname.slice(HOSTED_APP_CONNECT_PAGE.length);
  return REQUEST_ID.test(id) ? id : null;
}

export function signInPathFor(pathname: string): string {
  const requestId = appConnectRequestId(pathname);
  return requestId ? `${SIGN_IN_PATH}?request=${requestId}` : SIGN_IN_PATH;
}

export const hostedKeys = {
  me: ['hosted', 'me'] as const,
};

export function createHostedApi(connection: PlaceConnection) {
  const { request } = connection;
  return {
    me: (): Promise<HostedMe> => request(hostedMeSchema, '/hosted/me'),
    signOut: (): Promise<null> =>
      request(z.null(), '/hosted/sign-out', { method: 'POST', body: '{}' }),
  };
}

export const hostedApi = apiFor(LOCAL_CONNECTION, createHostedApi);
