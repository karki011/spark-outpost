import {
  byThreadUrgency,
  shownChatTitle,
  type ConversationSummary,
  type ThreadRow,
} from '@spark-outpost/contracts';
import { MenuItem } from '../../conversations/MenuShell.tsx';
import { ThreadStatusWord } from '../../conversations/ThreadStatusWord.tsx';
import { useThreads } from '../../tasks/use-threads.ts';
import { useOpenThread, useThreadOnScreen } from '../split/open-thread.ts';
import { HeadMenu } from './HeadMenu.tsx';

const NO_ROWS: readonly ThreadRow[] = [];

interface ThreadSwitcherProps {
  chat: ConversationSummary;
  onOpenChat: (conversationId: string) => void;
}

export function ThreadSwitcher({ chat, onOpenChat }: ThreadSwitcherProps) {
  const parent = chat.parent ?? null;
  const parentId = parent?.id ?? null;
  const threads = byThreadUrgency(useThreads(parentId).data ?? NO_ROWS);
  const parentOnScreen = useThreadOnScreen(parentId ?? '');
  const openBeside = useOpenThread(parentId, onOpenChat);
  const place = threads.findIndex((thread) => thread.id === chat.id) + 1;
  if (!parent || threads.length < 2 || place === 0) return null;

  const count = `${place} of ${threads.length}`;
  const parentTitle = shownChatTitle(parent.title);
  return (
    <HeadMenu
      label={`${count} threads of ${parentTitle}`}
      menuLabel={`Threads of ${parentTitle}`}
      face={count}
    >
      {(close) =>
        threads.map((thread) => (
          <MenuItem
            key={thread.id}
            label={shownChatTitle(thread.title)}
            checked={thread.id === chat.id}
            trailing={<ThreadStatusWord status={thread.status} staticWorking />}
            onSelect={() => {
              close();
              if (thread.id === chat.id) return;
              if (parentOnScreen) openBeside(thread.id);
              else onOpenChat(thread.id);
            }}
          />
        ))
      }
    </HeadMenu>
  );
}
