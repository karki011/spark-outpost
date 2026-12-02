import { z } from 'zod';
import { hostedMeSchema, type HostedMe } from '@spark-outpost/contracts';
import { request } from '../api/client.ts';

export const SIGN_IN_PATH = '/api/hosted/sign-in';

export const hostedKeys = {
  me: ['hosted', 'me'] as const,
};

export const hostedApi = {
  me: (): Promise<HostedMe> => request(hostedMeSchema, '/hosted/me'),
  signOut: (): Promise<null> =>
    request(z.null(), '/hosted/sign-out', { method: 'POST', body: '{}' }),
};
