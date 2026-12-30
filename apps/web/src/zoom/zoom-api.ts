import {
  googleSignInFlowSchema,
  zoomDisconnectedSchema,
  zoomStatusSchema,
  type GoogleSignInFlow,
  type ZoomDisconnected,
  type ZoomStatus,
} from '@spark-outpost/contracts';
import { LOCAL_CONNECTION } from '../places/place-connection.ts';
import { apiFor } from '../places/place-queries.ts';
import type { PlaceConnection } from '../places/place.ts';

export const zoomKeys = { status: ['zoom', 'status'] as const };

export function createZoomApi({ request }: PlaceConnection) {
  return {
    status: (): Promise<ZoomStatus> => request(zoomStatusSchema, '/zoom/status'),
    startSignIn: (): Promise<GoogleSignInFlow> =>
      request(googleSignInFlowSchema, '/zoom/sign-in', { method: 'POST', body: '{}' }),
    cancelSignIn: (): Promise<GoogleSignInFlow> =>
      request(googleSignInFlowSchema, '/zoom/sign-in', { method: 'DELETE' }),
    disconnect: (): Promise<ZoomDisconnected> =>
      request(zoomDisconnectedSchema, '/zoom/account', { method: 'DELETE' }),
  };
}

export const zoomApi = apiFor(LOCAL_CONNECTION, createZoomApi);
