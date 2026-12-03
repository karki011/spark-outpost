import { useQueryClient } from '@tanstack/react-query';
import type { Project } from '@spark-outpost/contracts';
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

export function useCloudSend(conversationId: string, repos: readonly Project[]) {
  const client = useQueryClient();
  return useStableCallback(async (content: string, files: readonly unknown[]) => {
    const connectionId = cloudTargetOf(conversationId);
    if (!connectionId) return false;
    if (files.length > 0) {
      noteCloudSend(conversationId, CLOUD_NO_ATTACHMENTS);
      throw new Error(CLOUD_NO_ATTACHMENTS);
    }
    noteCloudSend(conversationId, null);
    try {
      const chat = await cloudChatsApi.start({
        id: crypto.randomUUID(),
        messageId: crypto.randomUUID(),
        connectionId,
        projectId: repos[0]?.id ?? null,
        task: content,
      });
      chooseCloudTarget(conversationId, null);
      await client.invalidateQueries({ queryKey: cloudChatKeys.list });
      openCloudChat(chat.id);
      return true;
    } catch (error) {
      noteCloudSend(conversationId, (error as Error).message);
      throw error;
    }
  });
}
