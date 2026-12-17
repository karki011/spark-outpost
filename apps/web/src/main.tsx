import { lazy, StrictMode, Suspense, useLayoutEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { MutationCache, QueryCache, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ignoreAnimationIterationListeners } from './app/animation-events.ts';
import { reportCspViolationsInDev } from './app/csp-violations.ts';
import { markConnectionRestored, reportRequestError } from './app/connection/connection-store.ts';
import { configureLiveQueries } from './app/live/use-app-events.ts';
import { followDraftDefaults } from './api/chat-detail.ts';
import { configureChatRetention } from './app/chat-retention.ts';
import { AppLockCover } from './app-lock/AppLockCover.tsx';
import { coverPage, installLockGuard } from './app-lock/lock-guard.ts';
import { appLock, useAppLock, useConcealed } from './app-lock/use-app-lock.ts';
import { markScrollbarStyle } from './app/scrollbars.ts';
import { startTouchViewport } from './app/touch-viewport.ts';
import { warmTerminalFont } from './terminal/terminal-font.ts';
import { followAppearance } from './theme/appearance.ts';
import { configureHostedQueries, isHostedPage } from './hosted/deployment.ts';
import { AppMotion } from './ui/transitions.tsx';
import 'blobatar/motion.css';
import './brand/blob-motion.css';
import './app/base.css';
import './app/reduced-motion.css';
import './app/idle-motion.css';
import './ui/mac-targets.css';
import './ui/touch.css';

const queryClient = new QueryClient({
  queryCache: new QueryCache({ onError: reportRequestError, onSuccess: markConnectionRestored }),
  mutationCache: new MutationCache({ onError: reportRequestError }),
  defaultOptions: {
    queries: { staleTime: 5_000, retry: 1, networkMode: 'always' },
    mutations: { networkMode: 'always' },
  },
});
configureLiveQueries(queryClient);
if (appLock()) installLockGuard();

reportCspViolationsInDev();
markScrollbarStyle();
followAppearance();
warmTerminalFont();
startTouchViewport();
ignoreAnimationIterationListeners(EventTarget.prototype);

const IslandApp = lazy(() =>
  import('./island/IslandApp.tsx').then((module) => ({ default: module.IslandApp })),
);
const MacIndicatorApp = lazy(() =>
  import('./mac-control/MacIndicatorApp.tsx').then((module) => ({
    default: module.MacIndicatorApp,
  })),
);
const MeetingAlertApp = lazy(() =>
  import('./calendar/alert/MeetingAlertApp.tsx').then((module) => ({
    default: module.MeetingAlertApp,
  })),
);
const SettingsWindowApp = lazy(() =>
  import('./settings/SettingsWindowApp.tsx').then((module) => ({
    default: module.SettingsWindowApp,
  })),
);
const HostedApp = lazy(() =>
  import('./hosted/HostedApp.tsx').then((module) => ({ default: module.HostedApp })),
);
const hosted = isHostedPage();
if (hosted) configureHostedQueries(queryClient);
const island = !hosted && window.location.pathname === '/island';
const settingsWindow =
  !hosted && window.location.pathname === '/settings' && 'sparkDesktop' in window;
const meetingAlert = !hosted && window.location.pathname === '/meeting-alert';
const macIndicator = !hosted && window.location.pathname === '/mac-indicator';
const mainWindow = !hosted && !island && !settingsWindow && !meetingAlert && !macIndicator;
const loadApp = () => import('./app/App.tsx').then((module) => ({ default: module.App }));
const appLoading = mainWindow ? loadApp() : null;
if (mainWindow) configureChatRetention(queryClient);
if (mainWindow) followDraftDefaults(queryClient);
const App = lazy(() => appLoading ?? loadApp());

function IslandRoot() {
  const concealed = useConcealed();
  useLayoutEffect(() => {
    if (concealed) return coverPage();
  }, [concealed]);
  return (
    <Suspense fallback={null}>
      <IslandApp />
    </Suspense>
  );
}

function Root() {
  const lockable = appLock() !== null;
  const lock = useAppLock();
  const concealed = useConcealed();
  if (hosted) {
    return (
      <Suspense fallback={<div className="app" aria-hidden="true" />}>
        <HostedApp />
      </Suspense>
    );
  }
  if (island) return <IslandRoot />;
  if (meetingAlert) {
    if (concealed) return null;
    return (
      <Suspense fallback={null}>
        <MeetingAlertApp />
      </Suspense>
    );
  }
  if (settingsWindow) {
    return (
      <>
        <Suspense fallback={null}>
          <SettingsWindowApp />
        </Suspense>
        {lockable && <AppLockCover status={lock} />}
      </>
    );
  }
  if (macIndicator) {
    return (
      <Suspense fallback={null}>
        <MacIndicatorApp />
      </Suspense>
    );
  }
  return (
    <>
      <Suspense fallback={<div className="app" aria-hidden="true" />}>
        <App />
      </Suspense>
      {lockable && <AppLockCover status={lock} />}
    </>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <AppMotion>
        <Root />
      </AppMotion>
    </QueryClientProvider>
  </StrictMode>,
);
