import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { assistantViewSchema, type AssistantAction } from '@spark-outpost/contracts';
import { z } from 'zod';
import { request } from '../api/client.ts';

const path = '/meeting-assistant';
export function useLiveView(meetingId?: string, enabled = true) {
  const queryKey = ['meeting-assistant', meetingId ?? 'current'];
  return useQuery({
    enabled,
    queryKey,
    queryFn: async ({ signal }) => {
      const result = await request(assistantViewSchema.nullable(), path, {
        signal,
        cache: 'no-store',
      });
      return meetingId && result?.id !== meetingId ? null : result;
    },
    retry: false,
    gcTime: 0,
    refetchInterval: (query) =>
      query.state.error ? 5000 : query.state.data?.busy ? 350 : query.state.data ? 1000 : 4000,
  });
}
export function useAssistant(meetingId?: string) {
  const client = useQueryClient();
  const view = useLiveView(meetingId);
  const data = view.isError ? null : view.data;
  const command = useMutation({
    mutationFn: async (action: AssistantAction) => {
      if (!data) throw new Error('Meeting is unavailable.');
      await request(z.null(), path, {
        method: 'POST',
        body: JSON.stringify({ id: data.id, action }),
      });
    },
    onSettled: () => client.invalidateQueries({ queryKey: ['meeting-assistant'] }),
  });
  return {
    data,
    error: view.error?.message ?? command.error?.message ?? null,
    pending: command.isPending,
    act: command.mutateAsync,
  };
}
