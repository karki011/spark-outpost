import type { ConversationSummary } from '@spark-outpost/contracts';
import { RecentChats } from './RecentChats.tsx';
import { useMenuCommand } from '../desktop/use-menu-command.ts';
import { preloadSettings, preloadView } from './lazy-views.tsx';
import { LockButton } from '../app-lock/LockButton.tsx';
import { SIDEBAR_LOCK_ICON } from './SidebarLock.tsx';
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { setupApi, setupKey } from '../api/setup.ts';
import type { ScoutMood } from '../brand/BlobScout.tsx';
import { UserBlob } from '../brand/UserBlob.tsx';
import { SidebarToggle, useSidebarLayout } from '../conversations/sidebar-layout.tsx';
import { requestProjectMenu } from '../chat/project/project-menu-request.ts';
import { useRecordingId } from '../meetings/index.ts';
import { useRemoteClient } from '../phone/use-remote-client.ts';
import { browserViewAvailable } from '../browser-view/view-store.ts';
import { hasModifier } from '../ui/shortcuts.ts';
import { useStableCallback } from '../ui/use-stable-callback.ts';
import { PinIcon, SearchIcon } from '../ui/icons.tsx';
import { SparkSwitcher } from '../remote-sparks/SparkSwitcher.tsx';
import { ComputerLinksMenu } from '../remote-sparks/ComputerLinks.tsx';
import { SidebarRecording } from './SidebarRecording.tsx';
import { UpdateBlob } from './UpdateBlob.tsx';
import { PlanRing } from './PlanRing.tsx';
import { VIEWS, type AppView } from './Destinations.tsx';
import {
  useNavigationShortcuts,
  navigationTitle,
  navigationAriaKeys,
} from './navigation-shortcut.ts';
import { SETTINGS_ICON } from './navigation-icons.tsx';
import { isHiddenView } from './saved-view.ts';
import { CommandPalette } from './CommandPalette.tsx';
import './navigation.css';

interface NavigationProps {
  view: AppView;
  waiting: number;
  ticketsWaiting: number;
  ticketNotices: number;
  githubUpdates: boolean;
  mood: ScoutMood;
  onView: (view: AppView) => void;
  onSettings: () => void;
  onNew: () => string;
  onOpenChat: (id: string) => void;
  openPull: (id: string, mine: boolean) => void;
}

interface NavigationState extends NavigationProps {
  search: () => void;
  pickCamp: () => void;
  destinations: typeof VIEWS;
  shortcuts: AppView[];
  pins: AppView[];
  pin: (id: AppView) => boolean;
}
const order: AppView[] = [
  'github',
  'tickets',
  'today',
  'browser',
  'map',
  'sparks',
  'spark-run',
  'analytics',
  'docs',
  'phone',
  'threads',
  'chats',
  'home',
];
const ORDERED_VIEWS = VIEWS.toSorted((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
const KEY = 'spark-outpost.navigation.pins';
function readPins(): AppView[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(saved)
      ? Array.from(
          new Set(saved.filter((key): key is AppView => VIEWS.some((item) => item.id === key))),
        )
      : [];
  } catch {
    return [];
  }
}
const Context = createContext<NavigationState | null>(null);
export function useNavigation() {
  const navigation = useContext(Context);
  if (!navigation) throw new Error('Navigation needs a workspace');
  return navigation;
}
export function Navigation({ children, ...props }: NavigationProps & { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const [pins, setPins] = useState(readPins);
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
  const pin = useStableCallback((id: AppView) => {
    const next = pins.includes(id) ? pins.filter((p) => p !== id) : [...pins, id];
    try {
      localStorage.setItem(KEY, JSON.stringify(next));
      setPins(next);
      return true;
    } catch {
      return false;
    }
  });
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
      pin,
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
      pin,
    ],
  );
  return (
    <Context.Provider value={value}>
      {children}
      {open && <CommandPalette close={() => setOpen(false)} />}
    </Context.Provider>
  );
}

export function PinnedDestinations() {
  const {
    pins,
    pin,
    destinations,
    view,
    onView,
    shortcuts,
    ticketsWaiting,
    ticketNotices,
    githubUpdates,
  } = useNavigation();
  const [failed, setFailed] = useState(false);
  const visible = pins.flatMap((id) => destinations.filter((d) => d.id === id));
  if (!visible.length) return null;
  return (
    <div className="pinned-destinations">
      <div className="section-label">Pinned</div>
      {visible.map(({ id, label, icon }) => {
        const index = shortcuts.indexOf(id) + 1;
        return (
          <div className="nav-pin-row" key={id}>
            <button
              type="button"
              className="btn destination"
              data-view={id}
              aria-current={view === id ? 'page' : undefined}
              aria-keyshortcuts={index ? navigationAriaKeys(index) : undefined}
              title={index ? navigationTitle(label, index) : label}
              onPointerEnter={() => preloadView(id)}
              onClick={() => onView(id)}
            >
              {icon}
              {label}
              {id === 'tickets' && ticketsWaiting + ticketNotices > 0 && (
                <small>
                  {ticketsWaiting > 0 && (
                    <span
                      aria-label={
                        ticketsWaiting === 1
                          ? '1 ticket needs attention'
                          : ticketsWaiting + ' tickets need attention'
                      }
                    >
                      {ticketsWaiting}
                    </span>
                  )}
                  {ticketNotices > 0 && (
                    <span
                      aria-label={
                        ticketNotices === 1
                          ? '1 ticket update to look at'
                          : ticketNotices + ' ticket updates to look at'
                      }
                    >
                      {ticketsWaiting ? ' · ' : ''}
                      {ticketNotices}
                    </span>
                  )}
                </small>
              )}
              {id === 'github' && githubUpdates && <small>New</small>}
            </button>
            <button
              type="button"
              className="icon-btn pin-active"
              aria-label={'Unpin ' + label}
              onClick={() => setFailed(!pin(id))}
            >
              <PinIcon />
            </button>
          </div>
        );
      })}
      {failed && <small role="alert">Couldn’t save pins on this device.</small>}
    </div>
  );
}

export function SidebarProfile() {
  const { mood, onSettings, onView } = useNavigation();
  const layout = useSidebarLayout();
  const { remote } = useRemoteClient();
  const setup = useQuery({ queryKey: setupKey, queryFn: setupApi.get });
  const name = setup.data?.profile.displayName.trim() || 'You';
  const recording = useRecordingId();
  function settings() {
    layout?.closeDrawer();
    onSettings();
  }
  return (
    <div className="nav-profile">
      <button
        type="button"
        onClick={settings}
        className="nav-user btn"
        aria-label={'Your profile, ' + name}
      >
        <UserBlob displayName={name} size={28} mood={mood} />
        <span>{name}</span>
      </button>
      {!remote && (
        <LockButton className="icon-btn" onlyWhenReady>
          {SIDEBAR_LOCK_ICON}
        </LockButton>
      )}
      {!remote && <UpdateBlob />}
      {!remote && recording && <SidebarRecording id={recording} />}
      {!layout?.narrow && <PlanRing />}
      {remote ? <ComputerLinksMenu /> : <SparkSwitcher onManage={() => onView('phone')} />}
      <button
        type="button"
        aria-label="Settings"
        title="Settings"
        className="icon-btn"
        onClick={settings}
        onPointerEnter={preloadSettings}
      >
        {SETTINGS_ICON}
      </button>
    </div>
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
  if (!layout?.hidden && !layout?.floating) return null;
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
