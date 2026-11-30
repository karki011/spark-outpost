import { WebContentsView, type BaseWindow } from 'electron';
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
  framePage,
  isTileMenu,
  SIGN_IN_NOTE,
  stripLayout,
  stripSession,
  tilePage,
} from './strip.ts';

export type RemoteSparkOpen = Extract<RemoteSparkBridgeToHost, { kind: 'remote-spark:open' }>;

export interface RemoteSparkSurfaceHooks extends DeviceCookieEvents {
  guards: RemoteSparkGuards;
  gate: AppLockGate | undefined;
  accessChanged(value: string | null): void;
  openExternal(url: string): void;
  phase(phase: RemoteSparkPhase | null): void;
  menu(movable: boolean): void;
  closed(): void;
}

export interface RemoteSparkSurface {
  place: RemoteSparkPlace;
  window(): BaseWindow | null;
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
  const target = remoteSparkSession(spark.id, hostname, hooks.guards);
  const local = { ...GUARDED, session: stripSession(), javascript: false };
  const frameView = new WebContentsView({ webPreferences: local });
  const tile = new WebContentsView({ webPreferences: local });
  const remote = new WebContentsView({ webPreferences: { ...GUARDED, session: target } });
  const all = [frameView, remote, tile];
  const origin = remoteSparkOrigin(hostname);
  let current = '';
  let disposed = false;

  const watch = watchDeviceCookie(target.cookies as CookieJar, hostname, {
    changed(value) {
      hooks.changed(value);
      phase.signInChanged();
      showFrame();
    },
    signedOut() {
      hooks.signedOut();
      phase.signInChanged();
      showFrame();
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
    frameView.setBounds(bounds.frame);
    remote.setBounds(bounds.remote);
    tile.setBounds(bounds.tile);
  };
  let shownNote: string | null | undefined;
  const showFrame = () => {
    const note = phase.signingIn() ? SIGN_IN_NOTE : null;
    if (note === shownNote || frameView.webContents.isDestroyed()) return;
    shownNote = note;
    void frameView.webContents.loadURL(framePage(note)).catch(() => undefined);
  };
  const act = (url: string) => {
    if (isTileMenu(url)) hooks.menu(watch.holds());
  };
  for (const view of [frameView, tile]) {
    view.webContents.setWindowOpenHandler(({ url }) => {
      if (view === tile) act(url);
      return { action: 'deny' };
    });
    view.webContents.on('will-navigate', (event, url) => {
      event.preventDefault();
      if (view === tile) act(url);
    });
  }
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
    showFrame();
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
    showFrame();
    if (!tile.webContents.isDestroyed()) {
      void tile.webContents.loadURL(tilePage(spark.name, hostname)).catch(() => undefined);
    }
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
