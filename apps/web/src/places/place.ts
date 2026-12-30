import type { z } from 'zod';

export type PlaceKind = 'local' | 'computer' | 'hosted';

export interface Place {
  id: string;
  kind: PlaceKind;
  name: string;
  origin: string;
}

export const LOCAL_PLACE_ID = 'local';

export const LOCAL_PLACE: Place = {
  id: LOCAL_PLACE_ID,
  kind: 'local',
  name: 'This computer',
  origin: '',
};

export type PlaceStream = Pick<
  EventSource,
  'onopen' | 'onmessage' | 'onerror' | 'readyState' | 'close'
>;

export interface PlaceAccess {
  headers: () => Record<string, string>;
  openStream: (url: string) => PlaceStream;
}

export interface PlaceConnection {
  place: Place;
  send: (path: string, init?: RequestInit) => Promise<Response>;
  read: <T>(schema: z.ZodType<T>, response: Response, path: string) => Promise<T>;
  request: <T>(schema: z.ZodType<T>, path: string, init?: RequestInit) => Promise<T>;
  openStream: (pathname: string) => PlaceStream;
}
