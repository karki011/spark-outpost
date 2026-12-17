import { useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { ConversationSummary } from '@spark-outpost/contracts';
import { api } from '../api/client.ts';
import { patchSummaries, refreshLists } from '../conversations/chat-summary-cache.ts';
import { RenameInput } from '../conversations/RenameInput.tsx';

const RENAME_HINT = 'Double-click to rename';

interface ChatTitleProps {
  chat: ConversationSummary | undefined;
  heading: string;
  draft: boolean;
}

export function ChatTitle({ chat, heading, draft }: ChatTitleProps) {
  const client = useQueryClient();
  const [editing, setEditing] = useState(false);
  const latest = useRef(0);
  const renamable = chat !== undefined && !draft && chat.archivedAt === null;

  const rename = (title: string | null) => {
    setEditing(false);
    if (!chat || title === null) return;
    const before = { title: chat.title, titleSource: chat.titleSource };
    const save = ++latest.current;
    const current = () => save === latest.current;
    patchSummaries(client, chat.id, { title, titleSource: 'user' });
    api.updateConversation(chat.id, { title }).then(
      (saved) => {
        if (current()) patchSummaries(client, chat.id, saved);
      },
      () => {
        if (current()) patchSummaries(client, chat.id, before);
        void refreshLists(client);
      },
    );
  };

  if (editing && chat && renamable) {
    return (
      <h1 className="chat-title editing">
        <RenameInput title={chat.title} label="Chat name" onDone={rename} />
      </h1>
    );
  }
  const hints = [
    chat?.titleSource === 'auto' ? 'Renamed by Spark' : null,
    renamable ? RENAME_HINT : null,
  ].filter(Boolean);
  return (
    <h1
      className="chat-title"
      title={hints.join(' · ') || undefined}
      onDoubleClick={renamable ? () => setEditing(true) : undefined}
    >
      {heading}
    </h1>
  );
}
