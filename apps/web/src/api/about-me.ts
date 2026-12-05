import { aboutMeViewSchema, type AboutMeView } from '@spark-outpost/contracts';
import { request } from './client.ts';

export const aboutMeKey = ['about-me'] as const;

function lineBody(text: string): string {
  return JSON.stringify({ text });
}

export const aboutMeApi = {
  view: (): Promise<AboutMeView> => request(aboutMeViewSchema, '/about-me'),
  add: (text: string): Promise<AboutMeView> =>
    request(aboutMeViewSchema, '/about-me', { method: 'POST', body: lineBody(text) }),
  edit: (id: string, text: string): Promise<AboutMeView> =>
    request(aboutMeViewSchema, `/about-me/${id}`, { method: 'PATCH', body: lineBody(text) }),
  remove: (id: string, forget: boolean): Promise<AboutMeView> =>
    request(aboutMeViewSchema, `/about-me/${id}?forget=${forget}`, { method: 'DELETE' }),
};
