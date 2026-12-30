import type { z } from 'zod';
import { LOCAL_PLACE, type Place, type PlaceAccess, type PlaceConnection } from './place.ts';

export class ApiError extends Error {
  readonly status: number;
  readonly url: string | null;
  readonly body: unknown;

  constructor(status: number, message: string, url: string | null = null, body: unknown = null) {
    super(message);
    this.status = status;
    this.url = url;
    this.body = body;
  }
}

async function send(url: string, init: RequestInit | undefined, credential: HeadersInit) {
  try {
    return await fetch(url, {
      ...init,
      headers: { 'Content-Type': 'application/json', ...init?.headers, ...credential },
    });
  } catch (cause) {
    if (init?.signal?.aborted) throw cause;
    throw new ApiError(0, 'The server could not be reached.', url);
  }
}

async function read<T>(schema: z.ZodType<T>, response: Response, url: string): Promise<T> {
  const payload: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const message =
      payload &&
      typeof payload === 'object' &&
      'error' in payload &&
      typeof payload.error === 'string'
        ? payload.error
        : `The server responded with ${response.status}.`;
    throw new ApiError(response.status, message, url, payload);
  }
  return schema.parse(payload);
}

function connect(place: Place, access: PlaceAccess | null): PlaceConnection {
  const apiUrl = (path: string) => `${place.origin}/api${path}`;
  const sendTo = (path: string, init?: RequestInit) =>
    send(apiUrl(path), init, access ? access.headers() : {});
  return {
    place,
    send: sendTo,
    read: (schema, response, path) => read(schema, response, apiUrl(path)),
    request: async (schema, path, init) => read(schema, await sendTo(path, init), apiUrl(path)),
    openStream: (pathname) =>
      access ? access.openStream(`${place.origin}${pathname}`) : new EventSource(pathname),
  };
}

export const LOCAL_CONNECTION: PlaceConnection = connect(LOCAL_PLACE, null);

export function connectPlace(place: Place, access: PlaceAccess): PlaceConnection {
  if (place.kind === 'local' || !/^https?:\/\/[^/]+$/.test(place.origin)) {
    throw new Error('A place other than this computer needs its own origin.');
  }
  return connect(place, access);
}
