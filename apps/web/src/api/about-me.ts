import { aboutMeViewSchema, type AboutMeView } from '@spark-outpost/contracts';
import { LOCAL_CONNECTION } from '../places/place-connection.ts';
import { apiFor } from '../places/place-queries.ts';
import type { PlaceConnection } from '../places/place.ts';

export const aboutMeKey = ['about-me'] as const;

export function createAboutMeApi({ request }: PlaceConnection) {
  return {
    view: (): Promise<AboutMeView> => request(aboutMeViewSchema, '/about-me'),
    save: (draft: { text: string; base: string }): Promise<AboutMeView> =>
      request(aboutMeViewSchema, '/about-me', { method: 'PUT', body: JSON.stringify(draft) }),
    remove: (id: string, forget: boolean): Promise<AboutMeView> =>
      request(aboutMeViewSchema, `/about-me/${id}?forget=${forget}`, { method: 'DELETE' }),
  };
}

export const aboutMeApi = apiFor(LOCAL_CONNECTION, createAboutMeApi);
