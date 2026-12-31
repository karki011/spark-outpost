import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { ConversationSummary } from '@spark-outpost/contracts';
import { queryKeys, useApi } from '../../api/client.ts';
import { useMenuCommand } from '../../desktop/use-menu-command.ts';
import { useStableCallback } from '../../ui/use-stable-callback.ts';
import { focusOpenedSession } from '../focus-session.ts';
import { requestSessionPalette } from '../palette-request.ts';
import { isTerminalSession } from '../session-line.ts';
import { noteChatShown, recentChats } from './recent-chats.ts';
import {
  firstChoice,
  menuStep,
  nextNeeding,
  releasesSwitcher,
  stepped,
  switcherChats,
  switcherKey,
  switcherStep,
  windowStart,
} from './switcher-model.ts';

const ChatSwitcher = lazy(() =>
  import('./ChatSwitcher.tsx').then((module) => ({ default: module.ChatSwitcher })),
);

const NO_CHATS: readonly ConversationSummary[] = [];

interface Cycle {
  ids: readonly string[];
  index: number;
}

interface ChatSwitcherHostProps {
  currentId: string | null;
  onOpenChat: (chatId: string) => void;
}

export function ChatSwitcherHost({ currentId, onOpenChat }: ChatSwitcherHostProps) {
  const api = useApi();
  const conversations = useQuery({
    queryKey: queryKeys.conversations,
    queryFn: api.listConversations,
  });
  const all = conversations.data ?? NO_CHATS;
  const [shown, setShown] = useState<Cycle | null>(null);
  const latest = useRef<Cycle | null>(null);
  const commandHeld = useRef(false);
  const setCycle = (next: Cycle | null) => {
    latest.current = next;
    setShown(next);
  };
  const cycleChats = (cycle: Cycle) => {
    const byId = new Map(all.map((chat) => [chat.id, chat]));
    const chats = cycle.ids.flatMap((id) => byId.get(id) ?? []);
    return { chats, index: Math.min(cycle.index, Math.max(0, chats.length - 1)) };
  };

  useEffect(() => {
    if (currentId) noteChatShown(currentId);
  }, [currentId]);

  const close = useStableCallback(() => setCycle(null));
  const openAt = useStableCallback((at: number) => {
    const cycle = latest.current;
    setCycle(null);
    const chat = cycle ? cycleChats(cycle).chats[at] : undefined;
    if (!chat) return;
    if (chat.id !== currentId) (document.activeElement as HTMLElement | null)?.blur();
    onOpenChat(chat.id);
    focusOpenedSession(isTerminalSession(chat));
  });
  const find = useStableCallback(() => {
    setCycle(null);
    requestSessionPalette();
  });
  const begin = useStableCallback((by: 1 | -1) => {
    const ids = switcherChats(all, recentChats(), currentId).map((chat) => chat.id);
    const index = firstChoice(ids, currentId, by);
    if (index !== null) setCycle({ ids, index });
  });
  const press = useStableCallback((cycle: Cycle, event: KeyboardEvent) => {
    const key = switcherKey(event);
    if (!key) return;
    const { chats, index } = cycleChats(cycle);
    if (key.kind === 'close') close();
    else if (key.kind === 'find') find();
    else if (key.kind === 'open') openAt(index);
    else if (key.kind === 'row') {
      const at = windowStart(index, chats.length) + key.row;
      if (at < chats.length) openAt(at);
    } else if (key.kind === 'needs') setCycle({ ids: cycle.ids, index: nextNeeding(chats, index) });
    else setCycle({ ids: cycle.ids, index: stepped(index, key.by, chats.length) });
  });
  const step = useStableCallback((by: 1 | -1) => {
    const cycle = latest.current;
    if (!cycle) begin(by);
    else
      setCycle({ ids: cycle.ids, index: stepped(cycleChats(cycle).index, by, cycle.ids.length) });
  });
  const release = useStableCallback((cycle: Cycle) => openAt(cycleChats(cycle).index));
  useMenuCommand((command) => {
    const by = menuStep(command);
    if (!by || document.querySelector('[aria-modal="true"]:not([aria-label="Switch chat"])'))
      return;
    step(by);
    const cycle = latest.current;
    if (cycle && !commandHeld.current) release(cycle);
  });
  const lost = useStableCallback(() => {
    commandHeld.current = false;
    close();
  });

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      commandHeld.current = event.metaKey;
      const cycle = latest.current;
      if (cycle) {
        event.preventDefault();
        event.stopPropagation();
        press(cycle, event);
        return;
      }
      const by = switcherStep(event);
      if (!by || document.querySelector('[aria-modal="true"]')) return;
      event.preventDefault();
      event.stopPropagation();
      if (!event.repeat) begin(by);
    };
    const onKeyUp = (event: KeyboardEvent) => {
      commandHeld.current = event.metaKey;
      const cycle = latest.current;
      if (cycle && releasesSwitcher(event)) release(cycle);
    };
    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('keyup', onKeyUp, true);
    window.addEventListener('blur', lost);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('keyup', onKeyUp, true);
      window.removeEventListener('blur', lost);
    };
  }, [press, begin, release, lost]);

  if (!shown) return null;
  const { chats, index } = cycleChats(shown);
  return (
    <Suspense fallback={null}>
      <ChatSwitcher chats={chats} index={index} onPick={openAt} onFind={find} onClose={close} />
    </Suspense>
  );
}
