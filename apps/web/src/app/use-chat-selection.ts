import { useRef } from 'react';
import type { ChatSplitControl } from '../chat/split/use-chat-split.ts';
import { closeCloudChat } from '../cloud-chats/cloud-selection.ts';
import { useStableCallback } from '../ui/use-stable-callback.ts';

export function useChatSelection(split: ChatSplitControl, cloudChatId: string | null) {
  const behindCloud = useRef(false);
  const selectChat = useStableCallback((id: string) => {
    if (!behindCloud.current) closeCloudChat();
    behindCloud.current = false;
    split.show(id);
  });
  const leaveChat = useStableCallback((id: string) => {
    const left = split.leave(id);
    behindCloud.current = !left && cloudChatId !== null;
    queueMicrotask(() => {
      behindCloud.current = false;
    });
    return left;
  });
  return { selectChat, leaveChat };
}
