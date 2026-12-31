import { vi } from 'vitest';
import type { ConversationSummary } from '@spark-outpost/contracts';
import { connectPlace } from './place-connection.ts';
import type { Place, PlaceConnection, PlaceStream } from './place.ts';

export const STUDIO: Place = {
  id: 'place-studio',
  kind: 'computer',
  name: 'Studio Mac',
  origin: 'https://studio.example',
};

export const STUDIO_TOKEN = 'studio-device-token';

export class FakeStream implements PlaceStream {
  onopen: PlaceStream['onopen'] = null;
  onmessage: PlaceStream['onmessage'] = null;
  onerror: PlaceStream['onerror'] = null;
  readyState = 1;
  closed = false;
  constructor(readonly url: string) {}
  close() {
    this.closed = true;
  }
  send(data: object) {
    this.onmessage?.call(
      this as unknown as EventSource,
      {
        data: JSON.stringify(data),
      } as MessageEvent<string>,
    );
  }
}

export interface FakePlace {
  connection: PlaceConnection;
  streams: FakeStream[];
}

export function fakeStudio(): FakePlace {
  const streams: FakeStream[] = [];
  const connection = connectPlace(STUDIO, {
    headers: () => ({ Authorization: `Bearer ${STUDIO_TOKEN}` }),
    openStream: (url) => {
      const stream = new FakeStream(url);
      streams.push(stream);
      return stream;
    },
  });
  return { connection, streams };
}

export function stubLocalStreams(): FakeStream[] {
  const streams: FakeStream[] = [];
  vi.stubGlobal(
    'EventSource',
    class extends FakeStream {
      static readonly CLOSED = 2;
      constructor(url: string) {
        super(url);
        streams.push(this);
      }
    },
  );
  return streams;
}

export function chat(id: string, title: string): ConversationSummary {
  return {
    id,
    title,
    updatedAt: '2026-12-29T10:00:00.000Z',
    projectIds: [],
    latestRun: null,
    archivedAt: null,
    pinnedAt: null,
    pinnedOrder: null,
    projectOrder: null,
    unread: false,
    needsInput: false,
    attention: null,
    titleSource: 'message',
    category: null,
  };
}

export interface SeenRequest {
  url: string;
  headers: Record<string, string>;
}

export function stubServers(answers: Record<string, unknown>): SeenRequest[] {
  const seen: SeenRequest[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string, init?: RequestInit) => {
      seen.push({ url, headers: { ...(init?.headers as Record<string, string>) } });
      const found = url in answers;
      return Promise.resolve(
        new Response(JSON.stringify(found ? answers[url] : { error: 'Not found.' }), {
          status: found ? 200 : 404,
          headers: { 'Content-Type': 'application/json' },
        }),
      );
    }),
  );
  return seen;
}
