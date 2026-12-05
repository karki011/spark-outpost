import { aboutMeViewSchema, type AboutMeView } from '@spark-outpost/contracts';
import { request } from './client.ts';

export const aboutMeKey = ['about-me'] as const;

export const aboutMeApi = {
  view: (): Promise<AboutMeView> => request(aboutMeViewSchema, '/about-me'),
  save: (draft: { text: string; base: string }): Promise<AboutMeView> =>
    request(aboutMeViewSchema, '/about-me', { method: 'PUT', body: JSON.stringify(draft) }),
  remove: (id: string, forget: boolean): Promise<AboutMeView> =>
    request(aboutMeViewSchema, `/about-me/${id}?forget=${forget}`, { method: 'DELETE' }),
};
