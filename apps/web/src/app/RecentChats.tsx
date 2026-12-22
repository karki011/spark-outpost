import { useRailTooltip } from './navigation/use-rail-tooltip.ts';
import { useMemo } from 'react';
import {
  campThreadStatus,
  shownChatTitle,
  THREAD_STATUS_WORDS,
  type ConversationSummary,
} from '@spark-outpost/contracts';
import { ChatFace } from '../brand/ChatFace.tsx';
import { RowFace } from '../conversations/RowFace.tsx';
import { leaderOfChat, useCampLeaders, type CampLeaders } from '../projects/camp-leaders.ts';
import { inChatLists } from '../conversations/run-chats.ts';
import { recentChats } from '../sessions/switcher/recent-chats.ts';
import { switcherChats } from '../sessions/switcher/switcher-model.ts';
import { VIEWS } from './Destinations.tsx';

export function RecentChats({
  chats,
  id,
  narrow,
  onReturn,
  onOpen,
}: {
  chats: readonly ConversationSummary[];
  id: string | null;
  narrow: boolean;
  onReturn: () => void;
  onOpen: (id: string) => void;
}) {
  const leaders = useCampLeaders();
  const current = chats.find((chat) => chat.id === id);
  const others = useMemo(() => {
    if (narrow) return [];
    return switcherChats(chats.filter(inChatLists), recentChats(), id)
      .filter((chat) => chat.id !== id)
      .slice(0, current ? 4 : 5);
  }, [chats, id, narrow, current]);
  if (!narrow && !current && !others.length) return null;
  return (
    <div className="recent-chats" role="group" aria-label="Recent chats">
      {(current || narrow) && (
        <ReturnToChat current chat={current} leaders={leaders} onReturn={onReturn} />
      )}
      {others.map((chat) => (
        <ReturnToChat
          key={chat.id}
          chat={chat}
          leaders={leaders}
          onReturn={() => onOpen(chat.id)}
        />
      ))}
    </div>
  );
}

function ReturnToChat({
  current = false,
  chat,
  leaders,
  onReturn,
}: {
  current?: boolean;
  chat: ConversationSummary | undefined;
  leaders: CampLeaders;
  onReturn: () => void;
}) {
  const leader =
    chat && (leaders.byConversation.has(chat.id) || !chat.teammate)
      ? leaderOfChat(leaders, chat)
      : null;
  const status = chat && campThreadStatus(chat);
  const label =
    chat && status
      ? `${current ? 'Back to' : 'Open'} ${shownChatTitle(chat.title)} · ${THREAD_STATUS_WORDS[status]}`
      : 'Back to Camps';
  const { triggerProps, tooltip } = useRailTooltip(label);
  return (
    <>
      <button
        type="button"
        className="icon-btn return-chat"
        aria-label={label}
        data-current={current || undefined}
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
