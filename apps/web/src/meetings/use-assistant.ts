import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useSpeechEvents } from '../voice/speech-bridge.ts';
import {
  pastedSecretKinds,
  assistantViewSchema,
  type AssistantAction,
} from '@spark-outpost/contracts';
import { z } from 'zod';
import { ApiError } from '../api/client.ts';
import { usePlaceConnection } from '../places/PlaceScope.tsx';
import { useKeptDraft } from './use-kept-draft.ts';

const path = '/meeting-assistant';
const REFUSED = new Set([401, 403, 404]);

function refused(error: unknown): boolean {
  return error instanceof ApiError && REFUSED.has(error.status);
}

export function useLiveView(meetingId?: string, enabled = true) {
  const client = useQueryClient();
  const { request } = usePlaceConnection();
  const queryKey = ['meeting-assistant', meetingId ?? 'current'];
  return useQuery({
    enabled,
    queryKey,
    queryFn: async ({ signal }) => {
      const result = await request(assistantViewSchema.nullable(), path, {
        signal,
        cache: 'no-store',
      }).catch((error: unknown) => {
        if (refused(error)) client.setQueryData(queryKey, null);
        throw error;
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
  const { request } = usePlaceConnection();
  const view = useLiveView(meetingId);
  const data = refused(view.error) || (view.isError && !view.data) ? null : view.data;
  const shown = data ? `${data.id}:${data.entries.at(-1)?.id ?? ''}` : null;
  const command = useMutation({
    onMutate: () => ({ shown }),
    mutationFn: async (action: AssistantAction) => {
      if (!data) throw new Error('Meeting is unavailable.');
      await request(z.null(), path, {
        method: 'POST',
        body: JSON.stringify({ id: data.id, action }),
      });
    },
    onSettled: () => client.invalidateQueries({ queryKey: ['meeting-assistant'] }),
  });
  const failed = command.context?.shown === shown ? command.error : null;
  return {
    data,
    unread: view.isError,
    error: view.error?.message ?? failed?.message ?? null,
    pending: command.isPending,
    act: command.mutateAsync,
  };
}

export function useAssistantDraft(meetingId: string) {
  const { draft, change } = useKeptDraft<string>(['meeting-assistant-draft', meetingId]);
  const setDraft = (next: string | ((current: string) => string)) =>
    void change((current) => (typeof next === 'function' ? next(current ?? '') : next));
  return [draft ?? '', setDraft] as const;
}

export function useMeetingWake(
  current: string | null,
  show: (id: string) => void,
  failed: () => void,
) {
  const client = useQueryClient();
  const { request } = usePlaceConnection();
  useSpeechEvents((event) => {
    if (
      event.kind !== 'wake' ||
      !current ||
      event.meetingId !== current ||
      pastedSecretKinds(event.text).length
    )
      return;
    const ask = async () => {
      const data = await request(assistantViewSchema.nullable(), path, { cache: 'no-store' });
      if (data?.id !== current || data.phoneOnly || data.mode === 'listen') return;
      show(current);
      if (data.busy) return;
      const action: AssistantAction = {
        kind: 'ask',
        question: event.text,
        requestId: crypto.randomUUID(),
      };
      await request(z.null(), path, {
        method: 'POST',
        body: JSON.stringify({ id: current, action }),
      });
      await client.invalidateQueries({ queryKey: ['meeting-assistant'] });
    };
    void ask().catch(failed);
  });
}
