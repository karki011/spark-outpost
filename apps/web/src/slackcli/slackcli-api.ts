import { slackcliStatusSchema, type SlackcliStatus } from '@spark-outpost/contracts';
import { request } from '../api/client.ts';

export const slackcliKeys = { status: ['slackcli', 'status'] as const };

export const slackcliApi = {
  status: (): Promise<SlackcliStatus> => request(slackcliStatusSchema, '/slackcli'),
  install: (): Promise<SlackcliStatus> =>
    request(slackcliStatusSchema, '/slackcli/install', { method: 'POST', body: '{}' }),
  update: (): Promise<SlackcliStatus> =>
    request(slackcliStatusSchema, '/slackcli/update', { method: 'POST', body: '{}' }),
  signIn: (): Promise<SlackcliStatus> =>
    request(slackcliStatusSchema, '/slackcli/sign-in', { method: 'POST', body: '{}' }),
  remove: (): Promise<SlackcliStatus> =>
    request(slackcliStatusSchema, '/slackcli', { method: 'DELETE' }),
};
