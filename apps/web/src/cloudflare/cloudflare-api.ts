import { z } from 'zod';
import {
  cloudflareConnectionSchema,
  cloudflareReachSchema,
  cloudflareSetupSchema,
  type CloudflareConnection,
  type CloudflareReach,
  type CloudflareSetup,
  type ConnectCloudflareRequest,
  type StartCloudflareReachRequest,
  type UpdateCloudflareRequest,
} from '@spark-outpost/contracts';
import { LOCAL_CONNECTION } from '../places/place-connection.ts';
import { apiFor } from '../places/place-queries.ts';
import type { PlaceConnection } from '../places/place.ts';

export const cloudflareKeys = {
  connection: ['cloudflare'] as const,
  setup: ['cloudflare-setup'] as const,
  madeKeys: ['cloudflare-made-keys'] as const,
  reach: ['cloudflare-reach'] as const,
};

export const ARTIFACT_SHARE_KEY = ['artifact-share'] as const;

export function createCloudflareApi({ request }: PlaceConnection) {
  return {
    connection: (): Promise<CloudflareConnection> =>
      request(cloudflareConnectionSchema, '/cloudflare'),
    connect: (body: ConnectCloudflareRequest): Promise<CloudflareConnection> =>
      request(cloudflareConnectionSchema, '/cloudflare', {
        method: 'PUT',
        body: JSON.stringify(body),
      }),
    update: (body: UpdateCloudflareRequest): Promise<CloudflareConnection> =>
      request(cloudflareConnectionSchema, '/cloudflare', {
        method: 'PATCH',
        body: JSON.stringify(body),
      }),
    check: (): Promise<CloudflareConnection> =>
      request(cloudflareConnectionSchema, '/cloudflare/check', { method: 'POST', body: '{}' }),
    setup: (): Promise<CloudflareSetup> => request(cloudflareSetupSchema, '/cloudflare/setup'),
    startSetup: (): Promise<CloudflareSetup> =>
      request(cloudflareSetupSchema, '/cloudflare/setup', { method: 'POST', body: '{}' }),
    cancelSetup: (): Promise<CloudflareSetup> =>
      request(cloudflareSetupSchema, '/cloudflare/setup', { method: 'DELETE' }),
    reach: (): Promise<CloudflareReach> => request(cloudflareReachSchema, '/cloudflare/reach'),
    startReach: (body: StartCloudflareReachRequest): Promise<CloudflareReach> =>
      request(cloudflareReachSchema, '/cloudflare/reach', {
        method: 'POST',
        body: JSON.stringify(body),
      }),
    resumeReach: (): Promise<CloudflareReach> =>
      request(cloudflareReachSchema, '/cloudflare/reach/resume', { method: 'POST', body: '{}' }),
    cancelReach: (): Promise<CloudflareReach> =>
      request(cloudflareReachSchema, '/cloudflare/reach/setup', { method: 'DELETE' }),
    removeReach: (): Promise<CloudflareReach> =>
      request(cloudflareReachSchema, '/cloudflare/reach', { method: 'DELETE' }),
    disconnect: (): Promise<null> => request(z.null(), '/cloudflare', { method: 'DELETE' }),
  };
}

export const cloudflareApi = apiFor(LOCAL_CONNECTION, createCloudflareApi);
