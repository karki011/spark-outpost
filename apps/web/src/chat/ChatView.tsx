import { ChatContent } from './ChatContent.tsx';
import { useAttachments } from './attachments/use-attachments.ts';
import { useSessionDraft } from './use-session-choice.tsx';

export interface ChatViewProps {
  conversationId: string;
  onOpenChat: (conversationId: string) => void;
}

export function ChatView({ suspended, ...props }: ChatViewProps & { suspended?: boolean }) {
  const attachments = useAttachments();
  const draft = useSessionDraft();
  return suspended ? null : <ChatContent {...props} attachments={attachments} draft={draft} />;
}
