import { useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { ConversationSummary } from '@spark-outpost/contracts';
import { api } from '../api/client.ts';
import { patchSummaries, refreshLists } from '../conversations/chat-summary-cache.ts';
import { RenameInput } from '../conversations/RenameInput.tsx';

const RENAME_HINT = 'Double-click to rename';

type Named = Pick<ConversationSummary, 'title' | 'titleSource'>;

interface ChatTitleProps {
  chat: ConversationSummary | undefined;
  heading: string;
  draft: boolean;
}

export function ChatTitle({ chat, heading, draft }: ChatTitleProps) {
  const client = useQueryClient();
  const [editingId, setEditingId] = useState<string | null>(null);
  const latest = useRef(0);
  const pending = useRef(0);
  const queue = useRef<Promise<void>>(Promise.resolve());
  const saved = useRef<Named | null>(null);
  const renamable = chat !== undefined && !draft && chat.archivedAt === null;
  const editing = renamable && editingId === chat.id;
  if (editingId !== null && !editing) setEditingId(null);

  const rename = (id: string, title: string | null) => {
    setEditingId(null);
    if (!chat || chat.id !== id || !renamable || title === null) return;
    if (pending.current === 0) saved.current = { title: chat.title, titleSource: chat.titleSource };
    const save = ++latest.current;
    pending.current += 1;
    patchSummaries(client, id, { title, titleSource: 'user' });
    queue.current = queue.current
      .then(() => api.updateConversation(id, { title }))
      .then(
        (summary) => {
          saved.current = { title: summary.title, titleSource: summary.titleSource };
          if (save === latest.current) patchSummaries(client, id, summary);
        },
        () => {
          if (save === latest.current && saved.current) patchSummaries(client, id, saved.current);
          void refreshLists(client);
        },
      )
      .finally(() => {
        pending.current -= 1;
      });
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
    <h1
      className="chat-title"
      title={hints.join(' · ') || undefined}
      onDoubleClick={renamable ? () => setEditingId(chat.id) : undefined}
    >
      {heading}
    </h1>
  );
}
