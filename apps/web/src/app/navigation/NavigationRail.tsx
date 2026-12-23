import { useRailTooltip } from './use-rail-tooltip.ts';
import { useConcealed } from '../../app-lock/use-app-lock.ts';
import {
  type ComponentPropsWithoutRef,
  type ReactNode,
  lazy,
  Suspense,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { phoneKeys } from '../../phone/phone-api.ts';
import { Skeleton } from '../../ui/loading/Skeleton.tsx';
import { useSidebarLayout } from '../../conversations/sidebar-layout.tsx';
import { useRemoteClient } from '../../phone/use-remote-client.ts';
import { useRecordingId } from '../../meetings/index.ts';
import { MicIcon, SearchIcon, StrokeIcon, XIcon } from '../../ui/icons.tsx';
import { useNavigation } from './navigation-context.ts';
import { preloadSettings, preloadView } from '../lazy-views.tsx';
import { SETTINGS_ICON } from '../navigation-icons.tsx';
import { navigationTitle, navigationAriaKeys } from '../navigation-shortcut.ts';
import { SidebarRecording } from '../SidebarRecording.tsx';
import { UpdateBlob } from '../UpdateBlob.tsx';
import type { AppView } from '../Destinations.tsx';
import { RailProfile } from './RailProfile.tsx';
import { ShortcutEditor } from './ShortcutEditor.tsx';
import './rail.css';

const LiveAssistant = lazy(async () => ({
  default: (await import('../../meetings/assistant/LiveAssistant.tsx')).LiveAssistant,
}));

type Panel = 'More' | 'Customize navigation' | 'Profile' | 'Meeting assistant';
function RailButton({
  tip,
  onPointerEnter,
  ...props
}: ComponentPropsWithoutRef<'button'> & { tip: string | undefined }) {
  const { triggerProps, tooltip } = useRailTooltip(tip);
  if (!tip) return <button {...props} onPointerEnter={onPointerEnter} />;
  return (
    <>
      <button
        {...props}
        {...triggerProps}
        onPointerEnter={(event) => {
          onPointerEnter?.(event);
          triggerProps.onPointerEnter(event);
        }}
      />
      {tooltip}
    </>
  );
}

function Badge({ id }: { id: AppView }) {
  const { ticketsWaiting: w, ticketNotices: n, githubUpdates, waiting } = useNavigation();
  if (id === 'tickets' && (w || n))
    return (
      <small className="rail-count">
        {w > 0 && (
          <span aria-label={w === 1 ? '1 ticket needs attention' : w + ' tickets need attention'}>
            {w}
          </span>
        )}
        {n > 0 && (
          <span
            aria-label={n === 1 ? '1 ticket update to look at' : n + ' ticket updates to look at'}
          >
            {w ? ' · ' : ''}
            {n}
          </span>
        )}
      </small>
    );
  if (id === 'github' && githubUpdates) return <small className="rail-count">New</small>;
  if (id === 'chats' && waiting > 0)
    return (
      <small className="rail-count">
        {waiting}
        <span className="sr-only">{waiting === 1 ? ' chat needs you' : ' chats need you'}</span>
      </small>
    );
  return null;
}

export function NavigationRail({ children }: { children: ReactNode }) {
  const { destinations, pins, view, onView, onSettings, shortcuts, search } = useNavigation();
  const layout = useSidebarLayout();
  const phone = !!layout?.narrow;
  const { remote, session } = useRemoteClient();
  const queryClient = useQueryClient();
  const assistant = remote && session?.switches.meetingAssistant === true;
  const recording = useRecordingId();
  const [panel, setPanel] = useState<Panel | null>(null);
  const locked = useConcealed();
  if (panel && (locked || (panel === 'Meeting assistant' && !assistant))) setPanel(null);
  const dialog = useRef<HTMLDialogElement>(null);
  function close() {
    dialog.current?.close();
    setPanel(null);
  }
  useLayoutEffect(() => {
    const el = dialog.current;
    if (!el) return;
    el.showModal();
    return () => el.close();
  }, [panel]);
  const visible: AppView[] = ['chats', ...pins];
  const moreButton = (
    <RailButton
      type="button"
      className="rail-item"
      aria-label="More"
      tip={phone ? undefined : 'More'}
      aria-haspopup="dialog"
      aria-expanded={panel === 'More'}
      aria-current={!visible.includes(view) && view !== 'threads' ? 'page' : undefined}
      onClick={() => {
        if (remote) void queryClient.invalidateQueries({ queryKey: phoneKeys.session });
        setPanel('More');
      }}
    >
      <span className="rail-icon">
        <StrokeIcon path="M4 12h1M11.5 12h1M19 12h1" />
      </span>
      <span className="rail-label">More</span>
    </RailButton>
  );
  const settings = (
    <RailButton
      type="button"
      className={phone ? 'rail-link' : 'rail-item'}
      aria-label="Settings"
      tip={phone ? undefined : 'Settings'}
      onPointerEnter={preloadSettings}
      onClick={() => {
        close();
        onSettings();
      }}
    >
      {phone ? SETTINGS_ICON : <span className="rail-icon">{SETTINGS_ICON}</span>}
      {phone ? 'Settings' : <span className="rail-label">Settings</span>}
    </RailButton>
  );
  function destination(id: AppView, more = false) {
    const item = destinations.find((d) => d.id === id);
    if (!item) return null;
    const { label, icon } = item;
    const index = shortcuts.indexOf(id) + 1;
    return (
      <RailButton
        type="button"
        key={id}
        data-view={id}
        className={more ? 'rail-link' : 'rail-item'}
        aria-current={
          view === id ||
          (!more && id === 'chats' && view === 'threads' && !pins.includes('threads'))
            ? 'page'
            : undefined
        }
        aria-keyshortcuts={index ? navigationAriaKeys(index) : undefined}
        tip={phone || more ? undefined : index ? navigationTitle(label, index) : label}
        title={more && index ? navigationTitle(label, index) : undefined}
        onPointerEnter={() => preloadView(id)}
        onClick={() => {
          close();
          if (id === 'chats' && (phone || view === 'chats')) {
            layout?.reveal();
            return;
          }
          onView(id);
        }}
      >
        {more ? icon : <span className="rail-icon">{icon}</span>}
        {more ? label : <span className="rail-label">{id === 'phone' ? 'Remote' : label}</span>}
        <Badge id={id} />
      </RailButton>
    );
  }
  return (
    <>
      <nav
        className="rail"
        aria-label="Workspace"
        inert={layout?.drawer}
        onContextMenu={(e) => {
          if (!phone) {
            e.preventDefault();
            setPanel('Customize navigation');
          }
        }}
      >
        {visible.map((id) => destination(id))}
        {children}
        {phone ? (
          moreButton
        ) : (
          <div className="rail-bottom">
            {!remote && <UpdateBlob />}
            {!remote && recording && <SidebarRecording id={recording} />}
            {moreButton}
            {settings}
            <RailProfile onSelect={() => setPanel('Profile')} />
          </div>
        )}
      </nav>
      {panel && (
        <dialog
          key={panel}
          ref={dialog}
          className={panel === 'Meeting assistant' ? 'rail-assistant' : 'rail-sheet'}
          data-panel={panel}
          aria-modal="true"
          aria-label={panel}
          onCancel={close}
          onPointerDown={(e) => {
            if (e.target === e.currentTarget) {
              e.preventDefault();
              close();
            }
          }}
        >
          {panel === 'Meeting assistant' ? (
            <Suspense fallback={<Skeleton label="Loading meeting assistant" />}>
              <LiveAssistant surface="phone" onClose={close} />
            </Suspense>
          ) : (
            <div className="rail-content">
              <header>
                <strong>{panel}</strong>
                <button className="icon-btn" type="button" aria-label="Close" onClick={close}>
                  <XIcon />
                </button>
              </header>
              {panel === 'Customize navigation' ? (
                <ShortcutEditor key={phone ? 'phone' : 'desktop'} phone={phone} close={close} />
              ) : panel === 'Profile' ? (
                <RailProfile details onSelect={close} />
              ) : (
                <>
                  {phone && (
                    <div className="rail-account">
                      <RailProfile phone onSelect={() => setPanel('Profile')} />
                      {settings}
                    </div>
                  )}
                  {assistant && (
                    <button
                      type="button"
                      className="rail-link"
                      aria-haspopup="dialog"
                      onClick={() => setPanel('Meeting assistant')}
                    >
                      <MicIcon />
                      Meeting assistant
                    </button>
                  )}
                  <button
                    type="button"
                    className="rail-link"
                    onClick={() => setPanel('Customize navigation')}
                  >
                    <StrokeIcon path="M3 7h5m4 0h9M3 17h10m4 0h4M8 4v6h4V4zM13 14v6h4v-6z" />
                    Customize navigation
                  </button>
                  <button
                    type="button"
                    className="rail-link"
                    onClick={() => {
                      close();
                      search();
                    }}
                  >
                    <SearchIcon />
                    Search &amp; commands
                  </button>
                  <hr />
                  {destinations
                    .filter((d) => !visible.includes(d.id))
                    .map((d) => destination(d.id, true))}
                </>
              )}
            </div>
          )}
        </dialog>
      )}
    </>
  );
}
