import {
  acceptMemorySuggestionResponseSchema,
  memorySuggestionsStateSchema,
  type AcceptMemorySuggestion,
  type AcceptMemorySuggestionResponse,
  type MemorySuggestionsState,
} from '@spark-outpost/contracts';
import type { PlaceConnection } from '../places/place.ts';

export const memorySuggestionsKey = ['memory-suggestions'] as const;

export function createMemorySuggestionsApi({ request }: PlaceConnection) {
  const change = (path: string, method: string, body: unknown = {}) =>
    request(memorySuggestionsStateSchema, `/memory/suggestions${path}`, {
      method,
      body: JSON.stringify(body),
    });

  return {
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
}
