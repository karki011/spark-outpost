import { Firefly } from '../brand/ActivityMark.tsx';
import { useQuery } from '@tanstack/react-query';
import { SPARK_RUN_STATUS_WORDS, type CloudChat } from '@spark-outpost/contracts';
import { FoldSection } from '../conversations/FoldSection.tsx';
import { useNavigation } from '../app/navigation/navigation-context.ts';
import type { SidebarFolds } from '../conversations/use-sidebar-folds.ts';
import { useRemoteClient } from '../phone/use-remote-client.ts';
import { CloudIcon } from '../ui/icons.tsx';
import { LOCAL_CONNECTION } from '../places/place-connection.ts';
import { apiFor } from '../places/place-queries.ts';
import { cloudChatKeys, createCloudChatsApi } from './cloud-chats-api.ts';
import { openCloudChat, useOpenCloudChatId } from './cloud-selection.ts';
import './cloud-chats.css';

const cloudChatsApi = apiFor(LOCAL_CONNECTION, createCloudChatsApi);

const FOLD_KEY = 'section:cloud';
const LIST_POLL_MS = 30_000;

interface CloudChatRowsProps {
  archived: boolean;
  search: string;
  folds: SidebarFolds;
}

function rowLine(chat: CloudChat): string {
  if (chat.start === 'starting') return 'Starting';
  if (chat.start === 'failed') return 'Didn’t start';
  if (chat.working) return 'Working';
  return chat.status ? SPARK_RUN_STATUS_WORDS[chat.status] : 'Cloud chat';
}

function CloudRow({ chat, selected }: { chat: CloudChat; selected: boolean }) {
  const { onView } = useNavigation();
  const line = rowLine(chat);
  return (
    <li className={selected ? 'row cloud-row active' : 'row cloud-row'} data-cloud-chat={chat.id}>
      <button
        type="button"
        className="row-open"
        aria-current={selected ? 'page' : undefined}
        title={`${chat.title} · Cloud · ${chat.sparkName} · ${line}`}
        onClick={() => {
          openCloudChat(chat.id);
          onView('chats');
        }}
      >
        <span className="st" aria-hidden="true">
          {chat.working && chat.start !== 'failed' ? <Firefly /> : <CloudIcon />}
        </span>
        <span className="rt">
          <span className="row-title-line">
            <span className="tt">{chat.title}</span>
          </span>
          <span className="row-line">{line}</span>
        </span>
        <span className="cloud-row-tag">
          <CloudIcon />
          Cloud
          <span className="sr-only"> · {chat.sparkName}</span>
        </span>
      </button>
    </li>
  );
}

export function useCloudChatList() {
  const phone = useRemoteClient();
  return useQuery({
    queryKey: cloudChatKeys.list,
    queryFn: cloudChatsApi.list,
    enabled: !phone.remote,
    refetchInterval: LIST_POLL_MS,
  });
}

export function useHasCloudChats(archived: boolean, search = ''): boolean {
  const list = useCloudChatList();
  const needle = search.trim().toLowerCase();
  return (list.data?.chats ?? []).some(
    (chat) => chat.archived === archived && chat.title.toLowerCase().includes(needle),
  );
}

export function CloudChatRows({ archived, search, folds }: CloudChatRowsProps) {
  const { view } = useNavigation();
  const openId = useOpenCloudChatId();
  const list = useCloudChatList();
  const needle = search.trim().toLowerCase();
  const chats = (list.data?.chats ?? []).filter(
    (chat) => chat.archived === archived && chat.title.toLowerCase().includes(needle),
  );
  if (chats.length === 0) return null;
  const key = `${FOLD_KEY}:${archived ? 'history' : 'active'}`;
  return (
    <FoldSection
      label="Cloud"
      open={needle !== '' || folds.isOpen(key)}
      onToggle={() => folds.toggle(key)}
    >
      <ul className="rows" aria-label="Cloud chats">
        {chats.map((chat) => (
          <CloudRow key={chat.id} chat={chat} selected={view === 'chats' && chat.id === openId} />
        ))}
      </ul>
    </FoldSection>
  );
}
