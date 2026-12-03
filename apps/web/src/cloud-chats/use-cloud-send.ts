import { useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { Project } from '@spark-outpost/contracts';
import { ApiError } from '../api/client.ts';
import { useStableCallback } from '../ui/use-stable-callback.ts';
import { cloudChatKeys, cloudChatsApi } from './cloud-chats-api.ts';
import {
  chooseCloudTarget,
  cloudTargetOf,
  noteCloudSend,
  openCloudChat,
} from './cloud-selection.ts';

export const CLOUD_NO_ATTACHMENTS =
  'Attachments stay on this Mac. Remove them to run this chat in the cloud.';
export const CLOUD_START_PENDING = 'The cloud chat is still starting. Send again once it opens.';

interface PendingStart {
  key: string;
  id: string;
  messageId: string;
}

function startKey(connectionId: string, projectId: string | null, content: string): string {
  return JSON.stringify([connectionId, projectId, content]);
}

export function definitelyRefused(error: unknown): boolean {
  return error instanceof ApiError && error.status >= 400 && error.status < 500;
}

export function useCloudSend(conversationId: string, repos: readonly Project[]) {
  const client = useQueryClient();
  const pendingStart = useRef<PendingStart | null>(null);
  const inFlight = useRef(false);
  const [pending, setPending] = useState(false);
  const send = useStableCallback(async (content: string, files: readonly unknown[]) => {
    const connectionId = cloudTargetOf(conversationId);
    if (!connectionId) return false;
    if (inFlight.current) throw new Error(CLOUD_START_PENDING);
    if (files.length > 0) {
      noteCloudSend(conversationId, CLOUD_NO_ATTACHMENTS);
      throw new Error(CLOUD_NO_ATTACHMENTS);
    }
    noteCloudSend(conversationId, null);
    const projectId = repos[0]?.id ?? null;
    const key = startKey(connectionId, projectId, content);
    if (pendingStart.current?.key !== key) {
      pendingStart.current = { key, id: crypto.randomUUID(), messageId: crypto.randomUUID() };
    }
    const { id, messageId } = pendingStart.current;
    inFlight.current = true;
    setPending(true);
    try {
      const chat = await cloudChatsApi.start({
        id,
        messageId,
        connectionId,
        projectId,
        task: content,
      });
      pendingStart.current = null;
      chooseCloudTarget(conversationId, null);
      await client.invalidateQueries({ queryKey: cloudChatKeys.list });
      openCloudChat(chat.id);
      return true;
    } catch (error) {
      if (definitelyRefused(error)) pendingStart.current = null;
      noteCloudSend(conversationId, (error as Error).message);
      throw error;
    } finally {
      inFlight.current = false;
      setPending(false);
    }
  });
  return { send, pending };
}
