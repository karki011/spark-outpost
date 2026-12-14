import {
  acceptMemorySuggestionResponseSchema,
  memorySuggestionsStateSchema,
  type AcceptMemorySuggestion,
  type AcceptMemorySuggestionResponse,
  type MemorySuggestionsState,
} from '@spark-outpost/contracts';
import { request } from './client.ts';

export const memorySuggestionsKey = ['memory-suggestions'] as const;

const change = (path: string, method: string, body: unknown = {}) =>
  request(memorySuggestionsStateSchema, `/memory/suggestions${path}`, {
    method,
    body: JSON.stringify(body),
  });

export const memorySuggestionsApi = {
  state: (): Promise<MemorySuggestionsState> =>
    request(memorySuggestionsStateSchema, '/memory/suggestions'),
  setEnabled: (enabled: boolean) => change('/setting', 'PUT', { enabled }),
  review: () => change('/review', 'POST'),
  dismiss: (id: string) => change(`/${id}/dismiss`, 'POST'),
  offerDismissed: () => change('/dismissed', 'DELETE'),
  accept: (id: string, input: AcceptMemorySuggestion): Promise<AcceptMemorySuggestionResponse> =>
    request(acceptMemorySuggestionResponseSchema, `/memory/suggestions/${id}/accept`, {
      method: 'POST',
      body: JSON.stringify(input),
    }),
};
