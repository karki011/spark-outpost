import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { ApiError } from '../api/client.ts';
import { useStableCallback } from '../ui/use-stable-callback.ts';
import { cloudChatKeys, cloudChatsApi } from './cloud-chats-api.ts';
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
  type PendingCloudStart,
} from './cloud-selection.ts';

export const CLOUD_NO_ATTACHMENTS =
  'Attachments stay on this Mac. Remove them to run this chat in the cloud.';
export const CLOUD_START_PENDING = 'The cloud chat is still starting. Send again once it opens.';
export const CLOUD_START_UNCHECKED =
  'Spark couldn’t check whether your earlier message started a cloud chat. Try again.';
export const CLOUD_START_EARLIER =
  'Your earlier message had already started a cloud chat, so it’s open now.';

function startKey(connectionId: string, projectId: string | null, content: string): string {
  return JSON.stringify([connectionId, projectId, content]);
}

export function definitelyRefused(error: unknown): boolean {
  return error instanceof ApiError && error.status >= 400 && error.status < 500;
}

type StartState = 'saved' | 'opening' | 'absent';

async function startState(id: string): Promise<StartState | null> {
  try {
    const list = await cloudChatsApi.list();
    if (list.chats.some((chat) => chat.id === id)) return 'saved';
    return list.opening.includes(id) ? 'opening' : 'absent';
  } catch {
    return null;
  }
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
  const settledStart = async (key: string): Promise<PendingCloudStart> => {
    const held = heldCloudStart(conversationId);
    if (held?.key === key) return held;
    if (held) {
      const state = await startState(held.id);
      if (state === null) throw new Error(CLOUD_START_UNCHECKED);
      if (state === 'opening') throw new Error(CLOUD_START_PENDING);
      if (state === 'saved') {
        await opened(held.id);
        throw new Error(CLOUD_START_EARLIER);
      }
      forgetCloudStart(conversationId, held.id);
    }
    return holdCloudStart(conversationId, key);
  };
  const start = async (connectionId: string, content: string): Promise<boolean> => {
    let held: PendingCloudStart;
    try {
      held = await settledStart(startKey(connectionId, projectId, content));
    } catch (error) {
      noteCloudSend(conversationId, (error as Error).message);
      throw error;
    }
    try {
      const chat = await cloudChatsApi.start({
        id: held.id,
        messageId: held.messageId,
        connectionId,
        projectId,
        task: content,
      });
      await opened(chat.id);
      return true;
    } catch (error) {
      if (!definitelyRefused(error)) held.ambiguous = true;
      else {
        const state = held.ambiguous ? await startState(held.id) : 'absent';
        if (state === 'saved') {
          await opened(held.id);
          return true;
        }
        if (state === 'absent') forgetCloudStart(conversationId, held.id);
      }
      noteCloudSend(conversationId, (error as Error).message);
      throw error;
    }
  };
  const send = useStableCallback(async (content: string, files: readonly unknown[]) => {
    const connectionId = cloudTargetOf(conversationId);
    if (!connectionId) return false;
    if (files.length > 0) {
      noteCloudSend(conversationId, CLOUD_NO_ATTACHMENTS);
      throw new Error(CLOUD_NO_ATTACHMENTS);
    }
    if (!claimCloudSend(conversationId)) throw new Error(CLOUD_START_PENDING);
    noteCloudSend(conversationId, null);
    setPending(true);
    try {
      return await start(connectionId, content);
    } finally {
      releaseCloudSend(conversationId);
      setPending(false);
    }
  });
  return { send, pending };
}
