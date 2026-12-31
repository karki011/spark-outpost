import { assistantKeys, createAssistantApi } from '../api/assistant.ts';
import { Skeleton } from '../ui/loading/Skeleton.tsx';
import { Fragment, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  guideLink,
  shownChatTitle,
  type ConversationSummary,
  type GithubInbox,
  type TicketInbox,
} from '@spark-outpost/contracts';
import { queryKeys, useApi } from '../api/client.ts';
import { usePlaceApi } from '../places/PlaceScope.tsx';
import { useLockAction } from '../app-lock/use-lock-action.ts';
import { ChatFace } from '../brand/ChatFace.tsx';
import { useProjects } from '../chat/project/use-chat-repos.ts';
import { requestMessageJump } from '../chat/message-jump.ts';
import { patchSummaries, refreshLists } from '../conversations/chat-summary-cache.ts';
import { inChatLists } from '../conversations/run-chats.ts';
import { requestFeedback } from '../help/feedback-request.ts';
import { useRemoteClient } from '../phone/use-remote-client.ts';
import { githubKeys } from '../reviews/github-api.ts';
import { requestSessionPalette } from '../sessions/palette-request.ts';
import { paletteEntries } from '../sessions/palette-model.ts';
import { focusOpenedSession } from '../sessions/focus-session.ts';
import { ticketKeys } from '../tickets/tickets-api.ts';
import { requestTicket } from '../tickets/ticket-request.ts';
import {
  ClockIcon,
  ChatPlusIcon,
  FolderPlusIcon,
  PinIcon,
  SearchIcon,
  XIcon,
} from '../ui/icons.tsx';
import { keysText, NEW_CHAT_KEYS } from '../ui/Keys.tsx';
import { sparkDesktop } from '../desktop/desktop-bridge.ts';
import { shortcutText } from '../ui/shortcuts.ts';
import { usePhoneSheet } from '../ui/phone-sheet/use-phone-sheet.ts';
import { useDebouncedValue } from '../ui/use-debounced-value.ts';
import { useSparkPause } from './pause/use-spark-pause.ts';
import { SIDEBAR_LOCK_ICON } from './SidebarLock.tsx';
import { preloadView } from './lazy-views.tsx';
import { CommandClock } from './CommandClock.tsx';
import { useNavigation } from './navigation/navigation-context.ts';
import {
  FEEDBACK_ICON,
  NEWS_ICON,
  PAUSE_ICON,
  RESUME_ICON,
  SETTINGS_ICON,
  THREADS_ICON,
} from './navigation-icons.tsx';
import { navigationHint } from './navigation-shortcut.ts';

interface Command {
  group: string;
  id: string;
  label: string;
  icon: ReactNode;
  hint?: string | undefined;
  run: () => void;
  pin?: () => void;
  pinned?: boolean;
  disabled?: boolean;
}
function useCommands(text: string) {
  const api = useApi();
  const assistantApi = usePlaceApi(createAssistantApi);
  const client = useQueryClient();
  const nav = useNavigation();
  const [pinFailed, setPinFailed] = useState('');
  const { remote } = useRemoteClient();
  const pause = useSparkPause();
  const lock = useLockAction();
  const projects = useProjects();
  const query = text.trim().toLowerCase();
  const delayed = useDebouncedValue(query, 200);
  const conversations = useQuery({
    queryKey: queryKeys.conversations,
    queryFn: api.listConversations,
  });
  const hits = useQuery({
    queryKey: queryKeys.conversationSearch(delayed),
    queryFn: ({ signal }) => api.searchConversations(delayed, signal),
    enabled: delayed !== '',
  });
  const pin = useMutation({
    mutationFn: (chat: ConversationSummary) =>
      api.updateConversation(chat.id, { pinned: !chat.pinnedAt }),
    onSuccess: (saved) => {
      patchSummaries(client, saved.id, saved);
      void refreshLists(client);
    },
  });
  const commands: Command[] = [];
  const match = (label: string) => label.toLowerCase().includes(query);
  const recent = useMemo(() => {
    const names = new Map(projects.data?.map((p) => [p.id, p.name]));
    const entries = paletteEntries(
      (conversations.data ?? []).filter(inChatLists),
      query === delayed ? (hits.data ?? []).filter(inChatLists) : [],
      names,
      query,
    );
    return query
      ? entries.slice(0, 24)
      : entries.toSorted((a, b) => b.chat.updatedAt.localeCompare(a.chat.updatedAt)).slice(0, 3);
  }, [projects.data, conversations.data, hits.data, query, delayed]);
  for (const { chat, place, agent } of recent) {
    commands.push({
      group: query ? 'Sessions' : 'Recent',
      id: chat.id,
      label: shownChatTitle(chat.title),
      hint: [agent, place].filter(Boolean).join(' · '),
      icon: <ChatFace chatId={chat.id} size="row" />,
      run: () => {
        const terminal = chat.sessionType === 'terminal';
        if (chat.match && !terminal) requestMessageJump(chat.id, chat.match);
        if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
        nav.onOpenChat(chat.id);
        focusOpenedSession(terminal);
      },
      ...(!chat.archivedAt ? { pin: () => pin.mutate(chat), pinned: !!chat.pinnedAt } : {}),
    });
  }
  const ticketHint = [
    nav.ticketsWaiting && nav.ticketsWaiting + ' need you',
    nav.ticketNotices && nav.ticketNotices + ' new',
  ]
    .filter(Boolean)
    .join(' · ');
  const destination = (id: string) => nav.destinations.find((item) => item.id === id);
  const tickets = destination('tickets');
  if (query && tickets) {
    for (const t of (client.getQueryData<TicketInbox>(ticketKeys.inbox)?.tickets ?? [])
      .filter((t) => match(t.key + ' ' + t.title))
      .slice(0, 6)) {
      commands.push({
        id: t.source + '-' + t.key,
        group: 'Tickets',
        label: t.key + ' · ' + t.title,
        icon: tickets.icon,
        run: () => requestTicket(t),
      });
    }
  }
  const github = destination('github');
  if (query && github) {
    for (const pr of (client.getQueryData<GithubInbox>(githubKeys.inbox)?.items ?? [])
      .filter((p) => match(p.repo + ' #' + p.number + ' ' + p.title))
      .slice(0, 6)) {
      commands.push({
        id: 'pr-' + pr.id,
        group: 'Pull requests',
        label: '#' + pr.number + ' · ' + pr.title,
        hint: pr.repo,
        icon: github.icon,
        run: () => nav.openPull(pr.id, pr.mine),
      });
    }
  }
  for (const { id, label, icon } of nav.destinations) {
    const alias =
      id === 'tickets'
        ? 'Jira Linear ServiceNow'
        : id === 'github'
          ? 'reviews pull requests'
          : id === 'sparks'
            ? 'workflows'
            : id === 'threads'
              ? 'home'
              : id === 'memory'
                ? 'about me preferences camp briefings'
                : '';
    if (!match(label + ' ' + alias)) continue;
    const index = nav.shortcuts.indexOf(id) + 1;
    const hint =
      id === 'tickets' && ticketHint ? ticketHint : index ? navigationHint(index) : undefined;
    commands.push({
      id,
      group: 'Navigate',
      label,
      icon,
      hint,
      run: () => nav.onView(id),
      ...(id !== 'chats'
        ? {
            pin: () =>
              setPinFailed(
                nav.pin(id)
                  ? ''
                  : !nav.pins.includes(id) && nav.pins.length >= nav.pinLimit
                    ? 'Remove a shortcut before adding another.'
                    : 'Couldn’t save pins on this device.',
              ),
            pinned: nav.pins.includes(id),
          }
        : {}),
    });
  }
  const assistant = useQuery({ queryKey: assistantKeys.settings, queryFn: assistantApi.settings });
  const assistantId = assistant.data?.conversationId;
  if (assistantId && match('Assistant history Ask Spark Scout voice log')) {
    commands.push({
      group: 'Actions',
      id: 'assistant-history',
      label: 'Assistant history',
      icon: <ClockIcon />,
      hint: 'Ask Spark',
      run: () => nav.onOpenChat(assistantId),
    });
  }
  const actions: Omit<Command, 'group'>[] = [
    {
      id: 'new',
      label: 'New chat',
      icon: <ChatPlusIcon />,
      hint: keysText(NEW_CHAT_KEYS),
      run: nav.onNew,
    },
    {
      id: 'camp',
      label: 'Select camp',
      icon: <FolderPlusIcon />,
      hint: sparkDesktop() ? shortcutText(['mod', 'shift', 'N']) : undefined,
      run: nav.pickCamp,
    },
    { id: 'sessions', label: 'All sessions', icon: THREADS_ICON, run: requestSessionPalette },
    { id: 'settings', label: 'Settings', icon: SETTINGS_ICON, run: nav.onSettings },
    {
      id: 'pause',
      label: pause.paused ? 'Resume Spark' : 'Pause Spark',
      icon: pause.paused ? RESUME_ICON : PAUSE_ICON,
      disabled: pause.saving,
      run: () => pause.setPaused(!pause.paused),
    },
    {
      id: 'news',
      label: 'What’s new',
      icon: NEWS_ICON,
      run: () => {
        window.location.assign(guideLink('whats-new'));
      },
    },
    { id: 'feedback', label: 'Send feedback', icon: FEEDBACK_ICON, run: requestFeedback },
  ];
  if (lock && !remote)
    actions.push({ id: 'lock', label: lock.title, icon: SIDEBAR_LOCK_ICON, run: lock.run });
  for (const action of actions)
    if (
      match(action.label) ||
      (action.id === 'camp' && match('new camp add folder clone repository'))
    )
      commands.push({ ...action, group: 'Actions' });
  return {
    commands,
    pin,
    pinFailed,
    ticketHint,
    loading: conversations.isPending || (!!query && (delayed !== query || hits.isPending)),
    failed: !!query && query === delayed && hits.isError,
  };
}

export function CommandPalette({ close }: { close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [text, setText] = useState('');
  const [active, setActive] = useState('');
  const { commands, loading, failed, pin, pinFailed, ticketHint } = useCommands(text);
  const { view, onView, destinations } = useNavigation();
  const current = Math.max(
    0,
    commands.findIndex((c) => c.id === active),
  );
  const today = destinations.some((d) => d.id === 'today');
  const handle = usePhoneSheet({ sheet: ref, onDismiss: close });
  function pick(c: Command | undefined) {
    if (!c || c.disabled) return;
    ref.current?.close();
    close();
    c.run();
  }
  useLayoutEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    input.current?.focus();
    return () => dialog.close();
  }, []);
  return (
    <dialog
      ref={ref}
      className="command-sheet phone-sheet"
      aria-modal="true"
      aria-label="Search & commands"
      onCancel={close}
      onPointerDown={(e) => {
        if (e.target === e.currentTarget) {
          e.preventDefault();
          close();
        }
      }}
      onKeyDown={(e) => {
        if (e.nativeEvent.isComposing) return;
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
          e.preventDefault();
          if (!commands.length) return;
          const next =
            (current + (e.key === 'ArrowDown' ? 1 : -1) + commands.length) % commands.length;
          setActive(commands[next]!.id);
          input.current?.focus();
          ref.current?.querySelector('#command-' + next)?.scrollIntoView({ block: 'nearest' });
        } else if (e.key === 'Enter' && e.target === input.current) {
          e.preventDefault();
          pick(commands[current]);
        }
      }}
    >
      <div className="command-inner">
        <header className="phone-sheet-handle" {...handle}>
          <SearchIcon />
          <input
            ref={input}
            aria-label="Search Spark"
            placeholder="Search Spark or run a command…"
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              setActive('');
            }}
            role="combobox"
            aria-haspopup="grid"
            aria-expanded="true"
            aria-controls="command-grid"
            aria-autocomplete="list"
            aria-activedescendant={commands.length ? 'command-' + current : undefined}
          />
          <button type="button" className="icon-btn" aria-label="Close" onClick={close}>
            <XIcon />
            <span>Done</span>
          </button>
        </header>
        <div className="command-results">
          <div role="grid" aria-label="Commands" id="command-grid">
            {commands.map((c, i) => (
              <Fragment key={c.id}>
                {commands[i - 1]?.group !== c.group && (
                  <div role="row">
                    <div role="columnheader" aria-colspan={2}>
                      <h3 className="section-label">{c.group}</h3>
                    </div>
                  </div>
                )}
                <div
                  className={'nav-pin-row' + (i === current ? ' chosen' : '')}
                  role="row"
                  aria-label={[c.group, c.label, c.hint].filter(Boolean).join(', ')}
                  aria-selected={i === current}
                  id={'command-' + i}
                  onPointerMove={() => setActive(c.id)}
                >
                  <div role="gridcell" className="command-cell">
                    <button
                      className="btn destination"
                      type="button"
                      disabled={!!c.disabled}
                      aria-label={c.label}
                      aria-current={c.group === 'Navigate' && c.id === view ? 'page' : undefined}
                      onClick={() => pick(c)}
                    >
                      {c.icon}
                      <span>{c.label}</span>
                      {c.hint && (
                        <small
                          className={c.id === 'tickets' && ticketHint ? 'activity-hint' : undefined}
                        >
                          {c.hint}
                        </small>
                      )}
                    </button>
                  </div>
                  {c.pin && (
                    <div role="gridcell">
                      <button
                        type="button"
                        className={'icon-btn' + (c.pinned ? ' pin-active' : '')}
                        title={(c.pinned ? 'Unpin ' : 'Pin ') + c.label}
                        aria-pressed={!!c.pinned}
                        disabled={pin.isPending}
                        onClick={c.pin}
                      >
                        <PinIcon />
                      </button>
                    </div>
                  )}
                </div>
              </Fragment>
            ))}
          </div>
          {pinFailed && <p role="alert">{pinFailed}</p>}
          {pin.isError && <p role="alert">Couldn’t update this pin. Try again.</p>}
          {loading && <Skeleton label="Searching…" shape="list" rows={3} />}
          {!commands.length && !loading && !failed && <p role="status">No matches</p>}
          {failed && <p role="status">Couldn’t search older messages.</p>}
        </div>
        <footer>
          ↑ ↓ Navigate · Enter to open{' '}
          <CommandClock
            onOpen={
              today
                ? () => {
                    close();
                    onView('today');
                  }
                : undefined
            }
            onIntent={() => preloadView('today')}
          />
        </footer>
      </div>
    </dialog>
  );
}
