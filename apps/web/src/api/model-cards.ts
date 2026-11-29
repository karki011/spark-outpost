import {
  modelCardsResponseSchema,
  type AddedModelUpdate,
  type DelegationTierUpdate,
  type ModelCardsResponse,
  type ProviderId,
} from '@spark-outpost/contracts';
import { request } from './client.ts';

export const modelCardsKey = ['model-cards'] as const;

export const modelCardsApi = {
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
};
