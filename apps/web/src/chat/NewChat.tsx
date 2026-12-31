import { Skeleton } from '../ui/loading/Skeleton.tsx';
import { QueryWait } from '../ui/loading/QueryWait.tsx';
import './new-chat.css';
import type { ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { shownChatTitle, type ConversationSummary } from '@spark-outpost/contracts';
import { queryKeys, useApi } from '../api/client.ts';
import { BlobScout } from '../brand/BlobScout.tsx';
import { ChatFace } from '../brand/ChatFace.tsx';
import { ChevronIcon, SearchIcon } from '../ui/icons.tsx';
import { useNavigation } from '../app/navigation/navigation-context.ts';
import { useProjects } from './project/use-chat-repos.ts';

export function DraftHeading() {
  return (
    <div className="draft-heading">
      <BlobScout size={58} />
      <h2>What would you like to work on?</h2>
    </div>
  );
}

export function DraftHeader({ session, tools }: { session: ReactNode; tools: ReactNode }) {
  const { search } = useNavigation();
  return (
    <>
      <h1 className="chat-title">New chat</h1>
      <div className="head-r">
        {session}
        {tools}
        <button className="btn sm" aria-label="Search & commands" onClick={() => search()}>
          <SearchIcon />
        </button>
      </div>
    </>
  );
}

function recentChats(chats: ConversationSummary[]) {
  return chats
    .filter(
      (chat) =>
        chat.archivedAt === null &&
        !chat.parent &&
        !chat.assistant &&
        !chat.runChat &&
        (chat.latestRun || chat.terminal),
    )
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    .slice(0, 3);
}

export function RecentChats({ onOpenChat }: { onOpenChat: (id: string) => void }) {
  const api = useApi();
  const recent = useQuery({
    queryKey: queryKeys.conversations,
    queryFn: api.listConversations,
    select: recentChats,
  });
  const { data: projects } = useProjects();
  const chats = recent.data;
  if (chats?.length === 0) return null;
  return (
    <section className="draft-recent" aria-label="Recent chats">
      <h3>Recent chats</h3>
      <QueryWait query={recent} what="recent chats">
        <Skeleton label="Loading recent chats" shape="list" rows={3} />
      </QueryWait>
      {chats?.map((chat) => (
        <button key={chat.id} className="btn" onClick={() => onOpenChat(chat.id)}>
          <ChatFace chatId={chat.id} size="row" />
          <span>{shownChatTitle(chat.title)}</span>
          <small>{projects?.find((p) => p.id === chat.projectIds[0])?.name}</small>
          <ChevronIcon />
        </button>
      ))}
    </section>
  );
}
