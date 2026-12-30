import {
  hostedRunViewSchema,
  newRunOptionsSchema,
  startHostedRunResponseSchema,
  type HostedCardAnswer,
  type HostedPublishChoice,
  type HostedRunView,
  type NewRunOptions,
  type StartHostedRunRequest,
  type StartHostedRunResponse,
} from '@spark-outpost/contracts';
import { LOCAL_CONNECTION } from '../places/place-connection.ts';
import { apiFor } from '../places/place-queries.ts';
import type { PlaceConnection } from '../places/place.ts';

export const hostedRunKeys = {
  options: ['hosted-run', 'options'] as const,
  view: (id: string) => ['hosted-run', 'view', id] as const,
};

const post = (body: unknown): RequestInit => ({ method: 'POST', body: JSON.stringify(body) });
const chat = (id: string) => `/spark-run/chats/${encodeURIComponent(id)}`;

export function createHostedRunApi(connection: PlaceConnection) {
  const { request } = connection;
  return {
    options: (): Promise<NewRunOptions> => request(newRunOptionsSchema, '/spark-run/new-run'),
    start: (body: StartHostedRunRequest): Promise<StartHostedRunResponse> =>
      request(startHostedRunResponseSchema, '/spark-run/new-run', post(body)),
    view: (id: string): Promise<HostedRunView> => request(hostedRunViewSchema, `${chat(id)}/view`),
    send: (id: string, messageId: string, text: string): Promise<HostedRunView> =>
      request(hostedRunViewSchema, `${chat(id)}/messages`, post({ messageId, text })),
    stop: (id: string): Promise<HostedRunView> =>
      request(hostedRunViewSchema, `${chat(id)}/stop`, post({})),
    answer: (id: string, cardId: string, body: HostedCardAnswer): Promise<HostedRunView> =>
      request(hostedRunViewSchema, `${chat(id)}/cards/${encodeURIComponent(cardId)}`, post(body)),
    publish: (id: string, publish: HostedPublishChoice): Promise<HostedRunView> =>
      request(hostedRunViewSchema, `${chat(id)}/publish`, post({ publish })),
  };
}

export const hostedRunApi = apiFor(LOCAL_CONNECTION, createHostedRunApi);
