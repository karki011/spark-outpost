import { useQuery } from '@tanstack/react-query';
import {
  DEFAULT_ASSISTANT_IDENTITY,
  assistantSpeaker,
  type AssistantIdentity,
} from '@spark-outpost/contracts';
import { usePlaceApi } from '../places/PlaceScope.tsx';
import { assistantKeys, createAssistantApi } from './assistant.ts';

const IDENTITY_FRESH_MS = 30_000;

export function useAssistantIdentity(enabled = true): AssistantIdentity {
  const assistantApi = usePlaceApi(createAssistantApi);
  const view = useQuery({
    queryKey: assistantKeys.settings,
    queryFn: assistantApi.settings,
    staleTime: IDENTITY_FRESH_MS,
    enabled,
  });
  return view.data?.identity ?? DEFAULT_ASSISTANT_IDENTITY;
}

export function useAssistantSpeaker(enabled = true): string {
  return assistantSpeaker(useAssistantIdentity(enabled));
}
