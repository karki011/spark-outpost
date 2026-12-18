import { newDraftId } from '../api/client.ts';
import type { ChatSplitControl } from '../chat/split/use-chat-split.ts';
import { closeCloudChat } from '../cloud-chats/cloud-selection.ts';
import { useStableCallback } from '../ui/use-stable-callback.ts';

export function useChatSelection(split: ChatSplitControl, visible: boolean) {
  const selectChat = useStableCallback((id: string) => {
    closeCloudChat();
    split.show(id);
  });
  const leaveChat = useStableCallback((id: string) => {
    if (split.leave(id)) return true;
    if (!visible && split.primary === id) {
      const draft = newDraftId();
      split.show(draft);
      return draft;
    }
    return false;
  });
  return { selectChat, leaveChat };
}
