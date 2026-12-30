import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { CloudChat } from '@spark-outpost/contracts';
import { ApiError } from '../api/client.ts';
import { useStableCallback } from '../ui/use-stable-callback.ts';
import { LOCAL_CONNECTION } from '../places/place-connection.ts';
import { apiFor } from '../places/place-queries.ts';
import { cloudChatKeys, createCloudChatsApi } from './cloud-chats-api.ts';
import {
  chooseCloudTarget,
  claimCloudSend,
  cloudTargetOf,
  forgetCloudStart,
  heldCloudStart,
  holdCloudStart,
  noteCloudSend,
  openCloudChat,
  releaseCloudSend,
  type CloudStartBody,
  type PendingCloudStart,
} from './cloud-selection.ts';

const cloudChatsApi = apiFor(LOCAL_CONNECTION, createCloudChatsApi);

export const CLOUD_NO_ATTACHMENTS =
  'Attachments stay on this Mac. Remove them to run this chat in the cloud.';
export const CLOUD_START_PENDING = 'The cloud chat is still starting. Send again once it opens.';
export const CLOUD_START_UNCHECKED =
  'Spark couldn’t tell whether your earlier message started a cloud chat. Try again.';
export const CLOUD_START_EARLIER =
  'Your earlier message had already started a cloud chat, so it’s open now.';

export function definitelyRefused(error: unknown): boolean {
  return error instanceof ApiError && error.status >= 400 && error.status < 500;
}

function startRefused(error: unknown): boolean {
  return error instanceof ApiError && error.status === 400;
}

export function useCloudSend(conversationId: string, projectId: string | null) {
  const client = useQueryClient();
  const [pending, setPending] = useState(false);
  const opened = async (chatId: string) => {
    forgetCloudStart(conversationId, chatId);
    chooseCloudTarget(conversationId, null);
    await client.invalidateQueries({ queryKey: cloudChatKeys.list });
    openCloudChat(chatId);
  };
  const post = async (held: PendingCloudStart): Promise<void> => {
    try {
      const chat = await cloudChatsApi.start({
        id: held.id,
        messageId: held.messageId,
        ...held.request,
      });
      await opened(chat.id);
    } catch (error) {
      if (startRefused(error)) forgetCloudStart(conversationId, held.id);
      throw error;
    }
  };
  const settleEarlier = async (held: PendingCloudStart): Promise<void> => {
    let saved: CloudChat | null;
    try {
      saved = (await cloudChatsApi.settle(held.id)).chat;
    } catch (error) {
      throw new Error(CLOUD_START_UNCHECKED, { cause: error });
    }
    forgetCloudStart(conversationId, held.id);
    if (!saved) return;
    await opened(saved.id);
    throw new Error(CLOUD_START_EARLIER);
  };
  const run = async (connectionId: string | null, content: string): Promise<boolean> => {
    const request: CloudStartBody | null = connectionId
      ? { connectionId, projectId, task: content }
      : null;
    const key = request ? JSON.stringify(request) : null;
    const earlier = heldCloudStart(conversationId);
    if (earlier && earlier.key !== key) await settleEarlier(earlier);
    if (!request || !key) return false;
    await post(heldCloudStart(conversationId) ?? holdCloudStart(conversationId, key, request));
    return true;
  };
  const send = useStableCallback(async (content: string, files: readonly unknown[]) => {
    const connectionId = cloudTargetOf(conversationId);
    if (!connectionId && !heldCloudStart(conversationId)) return false;
    if (connectionId && files.length > 0) {
      noteCloudSend(conversationId, CLOUD_NO_ATTACHMENTS);
      throw new Error(CLOUD_NO_ATTACHMENTS);
    }
    if (!claimCloudSend(conversationId)) throw new Error(CLOUD_START_PENDING);
    noteCloudSend(conversationId, null);
    setPending(true);
    try {
      return await run(connectionId, content);
    } catch (error) {
      noteCloudSend(conversationId, (error as Error).message);
      throw error;
    } finally {
      releaseCloudSend(conversationId);
      setPending(false);
    }
  });
  return { send, pending };
}
