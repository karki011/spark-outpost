import { useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { conversationSummarySchema, isTrackedTerminalProvider } from '@spark-outpost/contracts';
import { forgetDraft, queryKeys, useApi } from '../api/client.ts';
import { usePlaceApi, usePlaceConnection } from '../places/PlaceScope.tsx';
import { createNativeTerminalApi } from './terminal-api.ts';
import type { SessionChoice } from './SessionTypePicker.tsx';

interface TerminalStartRequest {
  conversationId: string;
  choice: SessionChoice;
  projectIds: string[];
  agentMode: string | null;
  prompt: string;
  onLaunched(): void;
  onFailed(created: boolean): void;
}

export function useTerminalStart() {
  const client = useQueryClient();
  const api = useApi();
  const { request } = usePlaceConnection();
  const nativeTerminalApi = usePlaceApi(createNativeTerminalApi);
  const [modes, setModes] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const message = useRef<{ id: string; prompt: string } | null>(null);
  const start = async ({
    conversationId,
    choice,
    projectIds,
    agentMode,
    prompt,
    onLaunched,
    onFailed,
  }: TerminalStartRequest) => {
    if (message.current?.prompt !== prompt) message.current = { id: crypto.randomUUID(), prompt };
    const messageId = message.current.id;
    setBusy(true);
    setError(null);
    let created = false;
    try {
      await request(conversationSummarySchema, '/conversations', {
        method: 'POST',
        body: JSON.stringify({ id: conversationId, ...choice, projectIds }),
      });
      created = true;
      forgetDraft(conversationId);
      const provider = choice.terminalProvider;
      if (agentMode && isTrackedTerminalProvider(provider))
        await api.updateChatSettings(conversationId, { provider, agentMode });
      await nativeTerminalApi.launch(
        conversationId,
        prompt ? { provider, prompt, messageId } : { provider },
      );
      await Promise.all([
        client.invalidateQueries({ queryKey: queryKeys.conversation(conversationId) }),
        client.invalidateQueries({ queryKey: queryKeys.conversations }),
      ]);
      onLaunched();
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : 'The terminal could not start.');
      onFailed(created);
    } finally {
      setBusy(false);
    }
  };
  return { busy, error, start, modes, setModes };
}
