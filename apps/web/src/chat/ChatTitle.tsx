import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { ConversationSummary } from '@spark-outpost/contracts';
import { refreshLists } from '../conversations/chat-summary-cache.ts';
import { renameChat } from '../conversations/rename-chat.ts';
import { RenameInput } from '../conversations/RenameInput.tsx';

const RENAME_HINT = 'Double-click to rename';

interface ChatTitleProps {
  chat: ConversationSummary | undefined;
  heading: string;
  draft: boolean;
  camp?: string | undefined;
}

export function ChatTitle({ chat, heading, draft, camp }: ChatTitleProps) {
  const client = useQueryClient();
  const [editingId, setEditingId] = useState<string | null>(null);
  const renamable = chat !== undefined && !draft && chat.archivedAt === null;
  const editing = renamable && editingId === chat.id;
  if (editingId !== null && !editing) setEditingId(null);

  const rename = (id: string, title: string | null) => {
    setEditingId(null);
    if (!chat || chat.id !== id || !renamable || title === null) return;
    renameChat(client, chat, title).catch(() => void refreshLists(client));
  };

  if (editing) {
    return (
      <h1 className="chat-title editing">
        <RenameInput
          title={chat.title}
          label="Chat name"
          onDone={(title) => rename(chat.id, title)}
        />
      </h1>
    );
  }
  const hints = [
    chat?.titleSource === 'auto' ? 'Renamed by Spark' : null,
    renamable ? RENAME_HINT : null,
  ].filter(Boolean);
  return (
    <div className="chat-heading">
      <h1
        className="chat-title"
        title={hints.join(' · ') || undefined}
        onDoubleClick={renamable ? () => setEditingId(chat.id) : undefined}
      >
        {heading}
      </h1>
      {camp && <small className="chat-phone-camp">{camp}</small>}
    </div>
  );
}
