import { useMemo } from 'react';
import { queryOptions, useQuery } from '@tanstack/react-query';
import type { Approval, ConversationDetail } from '@spark-outpost/contracts';
import { assistantKeys, createAssistantApi } from '../api/assistant.ts';
import { queryKeys, useApi } from '../api/client.ts';
import { usePlaceApi } from '../places/PlaceScope.tsx';
import { createIslandApi, islandApi, islandKeys } from './island-api.ts';

function assistantQueryFor(from: ReturnType<typeof createIslandApi>) {
  return queryOptions({
    queryKey: islandKeys.assistant,
    queryFn: from.assistant,
    staleTime: Infinity,
  });
}

export const assistantQuery = assistantQueryFor(islandApi);

export function useAssistantQuery() {
  return assistantQueryFor(usePlaceApi(createIslandApi));
}

export function useAssistant(enabled = true) {
  const api = useApi();
  const id = useQuery({ ...useAssistantQuery(), enabled });
  const detail = useQuery({
    queryKey: queryKeys.conversation(id.data ?? 'none'),
    queryFn: () => api.getConversation(id.data!),
    enabled: enabled && id.data !== undefined,
  });
  return { id: id.data ?? null, error: id.error, detail: detail.data };
}

export function assistantCards(detail: ConversationDetail | undefined) {
  const byRun = new Map<string, Approval[]>();
  for (const approval of detail?.approvals ?? []) {
    if (!approval.payload.sparkAction) continue;
    byRun.set(approval.runId, [...(byRun.get(approval.runId) ?? []), approval]);
  }
  return byRun;
}

function waitingAssistantCards(detail: ConversationDetail | undefined): Approval[] {
  return (detail?.approvals ?? []).filter(
    (approval) => approval.payload.sparkAction !== undefined && approval.status === 'pending',
  );
}

export function useAssistantInbox() {
  const api = useApi();
  const assistantApi = usePlaceApi(createAssistantApi);
  const view = useQuery({ queryKey: assistantKeys.settings, queryFn: assistantApi.settings });
  const id = view.data?.conversationId ?? null;
  const detail = useQuery({
    queryKey: queryKeys.conversation(id ?? 'none'),
    queryFn: () => api.getConversation(id!),
    enabled: id !== null,
  });
  return useMemo(
    () => ({ conversationId: id, cards: waitingAssistantCards(detail.data) }),
    [id, detail.data],
  );
}
