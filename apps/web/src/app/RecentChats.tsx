import { useRailTooltip } from './navigation/use-rail-tooltip.ts';
import { useMemo } from 'react';
import {
  campThreadStatus,
  shownChatTitle,
  THREAD_STATUS_WORDS,
  type ConversationSummary,
  type LiveThreads,
} from '@spark-outpost/contracts';
import { ChatFace } from '../brand/ChatFace.tsx';
import { RowFace } from '../conversations/RowFace.tsx';
import { leaderOfChat, useCampLeaders, type CampLeaders } from '../projects/camp-leaders.ts';
import { inChatLists } from '../conversations/run-chats.ts';
import { asLead, liveThreadsByParent, liveThreadsText } from '../conversations/thread-parents.ts';
import { recentChats } from '../sessions/switcher/recent-chats.ts';
import { switcherChats } from '../sessions/switcher/switcher-model.ts';
import { VIEWS } from './Destinations.tsx';

export function RecentChats({
  chats,
  id,
  narrow,
  inChat = false,
  onReturn,
  onOpen,
}: {
  chats: readonly ConversationSummary[];
  id: string | null;
  narrow: boolean;
  inChat?: boolean;
  onReturn: () => void;
  onOpen: (id: string) => void;
}) {
  const leaders = useCampLeaders();
  const liveThreads = useMemo(() => liveThreadsByParent(chats), [chats]);
  const current = chats.find((chat) => chat.id === id);
  const others = useMemo(() => {
    if (narrow) return [];
    const candidates = chats.filter(
      (chat) => inChatLists(chat) && !chat.archivedAt && chat.id !== id,
    );
    const limit = current ? 4 : 5;
    const recent = switcherChats(candidates, recentChats(), id);
    if (recent.length >= limit) return recent.slice(0, limit);
    const older = candidates
      .filter((chat) => !recent.includes(chat))
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    return [...recent, ...older.slice(0, limit - recent.length)];
  }, [chats, id, narrow, current]);
  if (!narrow && !current && !others.length) return null;
  return (
    <div className="recent-chats" role="group" aria-label="Recent chats">
      {(current || narrow) && (
        <ReturnToChat
          current
          active={inChat}
          chat={current && asLead(current, liveThreads.get(current.id))}
          threads={current && liveThreads.get(current.id)}
          leaders={leaders}
          onReturn={onReturn}
        />
      )}
      {others.map((chat) => (
        <ReturnToChat
          key={chat.id}
          chat={asLead(chat, liveThreads.get(chat.id))}
          threads={liveThreads.get(chat.id)}
          leaders={leaders}
          onReturn={() => onOpen(chat.id)}
        />
      ))}
    </div>
  );
}

function ReturnToChat({
  current = false,
  active = false,
  chat,
  threads,
  leaders,
  onReturn,
}: {
  current?: boolean;
  active?: boolean;
  chat: ConversationSummary | undefined;
  threads?: LiveThreads | undefined;
  leaders: CampLeaders;
  onReturn: () => void;
}) {
  const leader =
    chat && (leaders.byConversation.has(chat.id) || !chat.teammate)
      ? leaderOfChat(leaders, chat)
      : null;
  const status = chat && campThreadStatus(chat);
  const counts = threads ? liveThreadsText(threads) : null;
  const words = status
    ? [THREAD_STATUS_WORDS[status], ...(counts ? [counts] : [])].join(' · ')
    : '';
  const label =
    chat && status
      ? `${active ? 'Current chat' : current ? 'Back to' : 'Open'} ${shownChatTitle(chat.title)} · ${words}`
      : 'Back to Camps';
  const { triggerProps, tooltip } = useRailTooltip(label);
  return (
    <>
      <button
        type="button"
        className="icon-btn return-chat"
        aria-label={label}
        aria-current={active || undefined}
        data-status={status}
        {...triggerProps}
        onClick={onReturn}
      >
        {chat ? (
          leader || chat.teammate ? (
            <RowFace chat={chat} leader={leader} state="idle" />
          ) : (
            <ChatFace chatId={chat.id} size="row" />
          )
        ) : (
          VIEWS.find(({ id }) => id === 'chats')?.icon
        )}
      </button>
      {tooltip}
    </>
  );
}
