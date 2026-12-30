import {
  modelCardsResponseSchema,
  type AddedModelUpdate,
  type DelegationTierUpdate,
  type ModelCardsResponse,
  type ProviderId,
  type SwitchPicksRequest,
} from '@spark-outpost/contracts';
import { LOCAL_CONNECTION } from '../places/place-connection.ts';
import { apiFor } from '../places/place-queries.ts';
import type { PlaceConnection } from '../places/place.ts';

export const modelCardsKey = ['model-cards'] as const;

export function createModelCardsApi({ request }: PlaceConnection) {
  return {
    get: (): Promise<ModelCardsResponse> => request(modelCardsResponseSchema, '/model-cards'),
    setDelegationTier: (
      provider: ProviderId,
      update: DelegationTierUpdate,
    ): Promise<ModelCardsResponse> =>
      request(modelCardsResponseSchema, `/delegation-tiers/${provider}`, {
        method: 'PUT',
        body: JSON.stringify(update),
      }),
    setAddedModel: (provider: ProviderId, update: AddedModelUpdate): Promise<ModelCardsResponse> =>
      request(modelCardsResponseSchema, `/model-cards/${provider}/added`, {
        method: 'PUT',
        body: JSON.stringify(update),
      }),
    switchPicks: (provider: ProviderId, update: SwitchPicksRequest): Promise<ModelCardsResponse> =>
      request(modelCardsResponseSchema, `/model-cards/${provider}/switch-picks`, {
        method: 'POST',
        body: JSON.stringify(update),
      }),
  };
}

export const modelCardsApi = apiFor(LOCAL_CONNECTION, createModelCardsApi);
