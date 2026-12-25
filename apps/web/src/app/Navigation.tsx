import { NavigationRail } from './navigation/NavigationRail.tsx';
import { useNavigationPins } from './navigation/use-navigation-pins.ts';
import type { ConversationSummary } from '@spark-outpost/contracts';
import { RecentChats } from './RecentChats.tsx';
import { useFindMenu } from '../desktop/use-find-menu.ts';
import { useMenuCommand } from '../desktop/use-menu-command.ts';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Context, useNavigation, type NavigationProps } from './navigation/navigation-context.ts';
import { SidebarToggle, useSidebarLayout } from '../conversations/sidebar-layout.tsx';
import { requestProjectMenu } from '../chat/project/project-menu-request.ts';
import { useRemoteClient } from '../phone/use-remote-client.ts';
import { browserViewAvailable } from '../browser-view/view-store.ts';
import { hasModifier } from '../ui/shortcuts.ts';
import { useStableCallback } from '../ui/use-stable-callback.ts';
import { SearchIcon } from '../ui/icons.tsx';
import { VIEWS, type AppView } from './Destinations.tsx';
import { useNavigationShortcuts } from './navigation-shortcut.ts';
import { isHiddenView } from './saved-view.ts';
import { CommandPalette } from './CommandPalette.tsx';
import './navigation.css';

const order: AppView[] = [
  'github',
  'tickets',
  'today',
  'browser',
  'map',
  'sparks',
  'spark-run',
  'memory',
  'analytics',
  'docs',
  'phone',
  'threads',
  'chats',
  'home',
];
const ORDERED_VIEWS = VIEWS.toSorted((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
export function Navigation({
  children,
  chats,
  focusedId,
  ...props
}: NavigationProps & {
  children: ReactNode;
  chats: readonly ConversationSummary[];
  focusedId: string | null;
}) {
  const [open, setOpen] = useState(false);

  const layout = useSidebarLayout();
  const phone = layout?.narrow ?? false;
  const { remote } = useRemoteClient();
  const browser = browserViewAvailable();
  const { destinations, shortcuts } = useMemo(() => {
    const destinations = ORDERED_VIEWS.filter(
      ({ id }) => !isHiddenView(id, { phone, remote, browser }),
    );
    const keys: AppView[] = phone
      ? ['home', 'chats', 'analytics', 'tickets', 'docs']
      : [
          'home',
          'chats',
          'browser',
          'today',
          'tickets',
          'github',
          'sparks',
          'map',
          'analytics',
          'docs',
          'phone',
          'spark-run',
        ];
    const shortcuts = keys.filter((key) => destinations.some((d) => d.id === key));
    return { destinations, shortcuts };
  }, [phone, remote, browser]);
  const { pins, pinLimit, pin, savePins } = useNavigationPins(phone, destinations);
  useNavigationShortcuts(shortcuts, props.onView);
  const search = useStableCallback(() => {
    layout?.closeDrawer();
    setOpen(true);
  });
  const pickCamp = useStableCallback(() => requestProjectMenu(props.onNew()));
  useMenuCommand((command) => {
    if (document.querySelector('[aria-modal="true"]')) return;
    if (command === 'new-chat') props.onNew();
    if (command === 'select-camp') pickCamp();
  });
  useFindMenu();
  useEffect(() => {
    const shortcut = (e: KeyboardEvent) => {
      if (
        !hasModifier(e) ||
        !e.shiftKey ||
        e.altKey ||
        e.key.toLowerCase() !== 'n' ||
        e.repeat ||
        e.isComposing ||
        document.querySelector('[aria-modal="true"]')
      )
        return;
      e.preventDefault();
      pickCamp();
    };
    window.addEventListener('keydown', shortcut);
    return () => window.removeEventListener('keydown', shortcut);
  }, [pickCamp]);
  const {
    view,
    waiting,
    ticketsWaiting,
    ticketNotices,
    githubUpdates,
    mood,
    onView,
    onNew,
    onOpenChat,
    onSettings,
  } = props;
  const openPull = useStableCallback(props.openPull);
  const value = useMemo(
    () => ({
      view,
      waiting,
      ticketsWaiting,
      ticketNotices,
      githubUpdates,
      mood,
      onView,
      onNew,
      onOpenChat,
      onSettings,
      openPull,
      search,
      pickCamp,
      destinations,
      shortcuts,
      pins,
      pinLimit,
      pin,
      savePins,
    }),
    [
      view,
      waiting,
      ticketsWaiting,
      ticketNotices,
      githubUpdates,
      mood,
      onView,
      onNew,
      onOpenChat,
      onSettings,
      openPull,
      search,
      pickCamp,
      destinations,
      shortcuts,
      pins,
      pinLimit,
      pin,
      savePins,
    ],
  );
  return (
    <Context.Provider value={value}>
      <NavigationRail key={phone ? 'phone' : 'desktop'}>
        {!phone && (
          <RecentChats
            chats={chats}
            id={focusedId}
            narrow={false}
            inChat={view === 'chats'}
            onReturn={() => {
              onView('chats');
              layout?.reveal();
            }}
            onOpen={(id) => {
              onOpenChat(id);
              layout?.reveal();
            }}
          />
        )}
      </NavigationRail>
      {children}
      {open && <CommandPalette close={() => setOpen(false)} />}
    </Context.Provider>
  );
}

export function ViewToolbar({
  chats,
  id,
}: {
  chats: readonly ConversationSummary[];
  id: string | null;
}) {
  const { search, onView, onOpenChat } = useNavigation();
  const layout = useSidebarLayout();
  if (!layout?.narrow) return null;
  return (
    <div className="workspace-tools">
      <SidebarToggle />
      <button className="icon-btn" aria-label="Search & commands" type="button" onClick={search}>
        <SearchIcon />
      </button>
      <RecentChats
        chats={chats}
        id={id}
        narrow={layout.narrow}
        onReturn={() => onView('chats')}
        onOpen={onOpenChat}
      />
    </div>
  );
}
