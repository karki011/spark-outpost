import { WebContentsView } from 'electron';
import {
  remoteSparkOrigin,
  sparkPairingEntry,
  type RemoteSparkBridgeToHost,
  type RemoteSparkPhase,
  type RemoteSparkPlace,
} from '@spark-outpost/contracts';
import type { AppLockGate } from '../app-lock-gate.ts';
import {
  watchAccessCookie,
  watchDeviceCookie,
  type CookieJar,
  type DeviceCookieEvents,
} from './cookie.ts';
import { answerFailed, isNotLoadedPage, loadFailed, notLoadedPage } from './load-state.ts';
import { guardRemoteNavigation } from './navigation.ts';
import { remoteSparkSession, watchPairAnswer, type RemoteSparkGuards } from './partition.ts';
import { trackPhase } from './phase.ts';
import {
  SIGN_IN_NOTE,
  stripAction,
  stripLayout,
  stripPage,
  stripSession,
  type StripAction,
} from './strip.ts';

export type RemoteSparkOpen = Extract<RemoteSparkBridgeToHost, { kind: 'remote-spark:open' }>;

export interface RemoteSparkSurfaceHooks extends DeviceCookieEvents {
  guards: RemoteSparkGuards;
  gate: AppLockGate | undefined;
  accessChanged(value: string | null): void;
  openExternal(url: string): void;
  phase(phase: RemoteSparkPhase | null): void;
  action(action: StripAction): void;
  closed(): void;
}

export interface RemoteSparkSurface {
  place: RemoteSparkPlace;
  raise?(): void;
  focus(): void;
  close(): void;
}

export interface SurfaceFrame {
  place: RemoteSparkPlace;
  size(): number[];
  alive(): boolean;
}

export interface RemoteSparkViews {
  all: readonly WebContentsView[];
  layOut(): void;
  focus(): void;
  setVisible(visible: boolean): void;
  dispose(): void;
}

const GUARDED = {
  sandbox: true,
  contextIsolation: true,
  nodeIntegration: false,
  devTools: false,
} as const;
const SIGN_IN_PAGE_CSS =
  '.AuthBox-AuthGroup,.AuthServiceLogin,a.js-idp,.js-login-view>.kumo-divider{display:none!important}';

export function createRemoteSparkViews(
  spark: RemoteSparkOpen,
  hooks: RemoteSparkSurfaceHooks,
  frame: SurfaceFrame,
): RemoteSparkViews {
  const { hostname } = spark;
  const { place } = frame;
  const target = remoteSparkSession(spark.id, hostname, hooks.guards);
  const strip = new WebContentsView({
    webPreferences: { ...GUARDED, session: stripSession(), javascript: false },
  });
  const remote = new WebContentsView({ webPreferences: { ...GUARDED, session: target } });
  const all = [strip, remote];
  const origin = remoteSparkOrigin(hostname);
  let current = '';
  let disposed = false;

  const watch = watchDeviceCookie(target.cookies as CookieJar, hostname, {
    changed(value) {
      hooks.changed(value);
      phase.signInChanged();
      showStrip();
    },
    signedOut() {
      hooks.signedOut();
      phase.signInChanged();
      showStrip();
    },
  });
  const access = watchAccessCookie(target.cookies as CookieJar, hostname, hooks.accessChanged);
  const phase = trackPhase(hostname, watch.holds, hooks.phase);
  const stopPairWatch = watchPairAnswer(target, hostname, {
    answered: phase.pairAnswered,
    ended: phase.signInChanged,
  });

  const layOut = () => {
    const [width = 0, height = 0] = frame.size();
    const bounds = stripLayout(width, height, phase.signingIn());
    strip.setBounds(bounds.strip);
    remote.setBounds(bounds.remote);
  };
  const showStrip = () => {
    if (strip.webContents.isDestroyed()) return;
    const note = phase.signingIn() ? SIGN_IN_NOTE : null;
    void strip.webContents
      .loadURL(stripPage(spark.name, hostname, { place, note, movable: watch.holds() }))
      .catch(() => undefined);
  };
  const act = (url: string) => {
    const action = stripAction(url, place, watch.holds());
    if (action !== null) hooks.action(action);
  };
  strip.webContents.setWindowOpenHandler(({ url }) => {
    act(url);
    return { action: 'deny' };
  });
  strip.webContents.on('will-navigate', (event, url) => {
    event.preventDefault();
    act(url);
  });
  guardRemoteNavigation(remote.webContents, hostname, hooks.openExternal, () => current);

  const pairingEntry = (code: string | null) => sparkPairingEntry(hostname, spark.deviceName, code);
  let entry = `${origin}/`;
  const load = async (url: string) => {
    if (disposed || !frame.alive() || remote.webContents.isDestroyed()) return;
    await remote.webContents.loadURL(url).catch(() => undefined);
  };
  const showNotLoaded = () => void load(notLoadedPage(spark.name, hostname, entry));
  const checkSignIn = async () => {
    if (!watch.holds()) return;
    const status = await target
      .fetch(`${origin}/api/remote/session`, { credentials: 'include' })
      .then((response) => response.status)
      .catch(() => null);
    if (status !== 401 || !watch.holds()) return;
    await watch.forget().catch(() => undefined);
    entry = pairingEntry(null);
    await load(entry);
  };
  const pageChanged = (url: string) => {
    const noted = phase.signingIn();
    current = url;
    phase.shows(url);
    if (phase.signingIn()) {
      void remote.webContents.insertCSS(SIGN_IN_PAGE_CSS).catch(() => undefined);
    }
    if (phase.signingIn() === noted) return;
    showStrip();
    layOut();
  };
  remote.webContents.on('did-fail-load', (_event, code, _text, url, isMainFrame) => {
    if (isMainFrame && loadFailed(code) && !isNotLoadedPage(url)) showNotLoaded();
  });
  remote.webContents.on('did-navigate-in-page', (_event, url, isMainFrame) => {
    if (isMainFrame) pageChanged(url);
  });
  remote.webContents.on('did-finish-load', () => {
    if (phase.signingIn())
      void remote.webContents.insertCSS(SIGN_IN_PAGE_CSS).catch(() => undefined);
  });
  remote.webContents.on('did-navigate', (_event, url, httpCode) => {
    pageChanged(url);
    if (!url.startsWith(`${origin}/`)) return;
    if (answerFailed(httpCode)) showNotLoaded();
    else void checkSignIn();
  });

  const signedIn = async (): Promise<boolean> => {
    if (spark.cookie === null) return false;
    try {
      await watch.place(spark.cookie);
      return true;
    } catch {
      hooks.guards.log('Could not use the saved sign-in for a remote Spark window.');
      return false;
    }
  };
  const start = async () => {
    if (spark.access !== null) await access.place(spark.access).catch(() => undefined);
    const paired = await signedIn();
    showStrip();
    if (!paired) entry = pairingEntry(spark.code);
    await load(entry);
  };
  void start();

  return {
    all,
    layOut,
    focus() {
      if (!remote.webContents.isDestroyed()) remote.webContents.focus();
    },
    setVisible(visible) {
      for (const view of all) view.setVisible(visible);
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      watch.stop();
      access.stop();
      stopPairWatch();
      phase.end();
      for (const view of all) {
        if (!view.webContents.isDestroyed()) view.webContents.close();
      }
    },
  };
}
