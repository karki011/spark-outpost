import type { Page } from '@playwright/test';

interface PaneCall {
  kind: string;
  payload: unknown;
}

export async function withDesktopBrowser(page: Page) {
  await page.addInitScript(() => {
    const calls: { kind: string; payload: unknown }[] = [];
    const stateListeners = new Set<(state: unknown) => void>();
    const snapshotListeners = new Set<(snapshot: unknown) => void>();
    const pickListeners = new Set<(pick: unknown) => void>();
    const textListeners = new Set<(selected: unknown) => void>();
    const shortcutListeners = new Set<(event: unknown) => void>();
    const foundListeners = new Set<(found: unknown) => void>();
    const viewStateListeners = new Set<(state: unknown) => void>();
    const viewShortcutListeners = new Set<(event: unknown) => void>();
    const viewIntentListeners = new Set<(intent: unknown) => void>();
    const menuListeners = new Set<(command: unknown) => void>();
    const noop = () => () => undefined;
    let signedIn = [
      { origin: 'http://localhost', cookies: 2 },
      { origin: 'https://docs.example.com', cookies: 1 },
    ];
    const tab = (id: string, change: Record<string, unknown>) => ({
      id,
      title: '',
      url: '',
      owner: 'user',
      active: false,
      place: 'local',
      loading: false,
      canGoBack: false,
      canGoForward: false,
      pinned: false,
      kept: false,
      handoff: null,
      driving: false,
      picking: false,
      lastAction: null,
      error: null,
      audible: false,
      muted: false,
      zoom: 1,
      ...change,
    });
    const viewStates = new Map<string, unknown>();
    const viewPickListeners = new Set<(pick: unknown) => void>();
    let downloadList: unknown[] = [];
    const downloadListeners = new Set<(list: unknown) => void>();
    let searchEngine = 'duckduckgo';
    let linksIn = 'spark';
    const openLinkListeners = new Set<(url: unknown) => void>();
    let archiveSetting = { on: true, afterMinutes: 720 };
    const siteIcons = new Map<string, string>();
    const iconListeners = new Set<(profile: unknown) => void>();
    Object.assign(window, {
      browserCalls: calls,
      desktopMenu: (command: string) => menuListeners.forEach((listener) => listener(command)),
      browserPush: (
        chatId: string,
        tabs: Record<string, unknown>[],
        extra: Record<string, unknown> = {},
      ) => {
        const state = {
          chatId,
          tabs: tabs.map((item, index) => tab(`t${index + 1}`, item)),
          ...extra,
        };
        stateListeners.forEach((listener) => listener(state));
      },
      browserSnapshot: (chatId: string, image: string | null) =>
        snapshotListeners.forEach((listener) => listener({ chatId, image })),
      browserPick: (pick: unknown) => pickListeners.forEach((listener) => listener(pick)),
      browserViewPick: (pick: unknown) => viewPickListeners.forEach((listener) => listener(pick)),
      browserSelectedText: (selected: unknown) =>
        textListeners.forEach((listener) => listener(selected)),
      browserShortcut: (event: unknown) => shortcutListeners.forEach((listener) => listener(event)),
      browserFound: (found: unknown) => foundListeners.forEach((listener) => listener(found)),
      browserViewIcon: (profile: string, origin: string, icon: string | null) => {
        if (icon === null) siteIcons.delete(`${profile} ${origin}`);
        else siteIcons.set(`${profile} ${origin}`, icon);
        iconListeners.forEach((listener) => listener(profile));
      },
      browserViewPush: (
        profile: string,
        tabs: Record<string, unknown>[],
        favorites: Record<string, unknown>[] = [],
        extra: Record<string, unknown> = {},
      ) => {
        const state = {
          profile,
          tabs: tabs.map((item, index) => tab(`v${index + 1}`, item)),
          favorites,
          ...extra,
        };
        viewStates.set(profile, state);
        viewStateListeners.forEach((listener) => listener(state));
      },
      browserDownloadsPush: (list: unknown[]) => {
        downloadList = list;
        downloadListeners.forEach((listener) => listener(list));
      },
      browserViewShortcut: (event: unknown) =>
        viewShortcutListeners.forEach((listener) => listener(event)),
      browserViewIntent: (intent: unknown) =>
        viewIntentListeners.forEach((listener) => listener(intent)),
      browserViewOpenLink: (url: string) => openLinkListeners.forEach((listener) => listener(url)),
      sparkDesktop: {
        platform: 'darwin',
        companion: { get: async () => null, onChange: noop },
        island: { geometry: async () => null, onGeometry: noop, onCommand: noop },
        updates: { get: async () => null, onChange: noop },
        onOpenChat: noop,
        menu: {
          onCommand: (listener: (command: unknown) => void) => {
            menuListeners.add(listener);
            return () => menuListeners.delete(listener);
          },
          reportSidebar: () => undefined,
        },
        browserView: {
          state: async (profile: string) => viewStates.get(profile) ?? null,
          place: async (placement: unknown) =>
            calls.push({ kind: 'view-place', payload: placement }),
          placeSlot: async (slot: unknown) =>
            calls.push({ kind: 'view-place-slot', payload: slot }),
          command: async (profile: string, command: unknown) => {
            calls.push({ kind: 'view-command', payload: { profile, command } });
            return true;
          },
          start: async (profile: string) => {
            calls.push({ kind: 'view-start', payload: profile });
            return viewStates.get(profile) ?? { profile, tabs: [tab('v1', { active: true })] };
          },
          onState: (listener: (state: unknown) => void) => {
            viewStateListeners.add(listener);
            return () => viewStateListeners.delete(listener);
          },
          downloads: async () => downloadList,
          downloadAct: async (request: unknown) => {
            calls.push({ kind: 'download-act', payload: request });
            return true;
          },
          onDownloads: (listener: (list: unknown) => void) => {
            downloadListeners.add(listener);
            return () => downloadListeners.delete(listener);
          },
          archive: async () => archiveSetting,
          setArchive: async (setting: { on: boolean; afterMinutes: number }) => {
            calls.push({ kind: 'view-archive', payload: setting });
            archiveSetting = setting;
            return archiveSetting;
          },
          icons: async (profile: string, origins: string[]) => {
            calls.push({ kind: 'view-icons', payload: { profile, origins } });
            const found = origins.flatMap((origin) => {
              const icon = siteIcons.get(`${profile} ${origin}`);
              return icon ? [[origin, icon] as const] : [];
            });
            return Object.fromEntries(found);
          },
          onIconsChanged: (listener: (profile: unknown) => void) => {
            iconListeners.add(listener);
            return () => iconListeners.delete(listener);
          },
          searchEngine: async () => searchEngine,
          setSearchEngine: async (engine: string) => {
            calls.push({ kind: 'view-search-engine', payload: engine });
            searchEngine = engine;
            return searchEngine;
          },
          linksIn: async () => linksIn,
          setLinksIn: async (choice: string) => {
            calls.push({ kind: 'view-links-in', payload: choice });
            linksIn = choice;
            return linksIn;
          },
          openTab: async (profile: string, url: string) => {
            calls.push({ kind: 'view-open-tab', payload: { profile, url } });
            return (window as unknown as { browserViewFull?: boolean }).browserViewFull !== true;
          },
          onOpenLink: (listener: (url: unknown) => void) => {
            openLinkListeners.add(listener);
            return () => openLinkListeners.delete(listener);
          },
          pageText: async (profile: string, tabId: string) => {
            calls.push({ kind: 'view-page-text', payload: { profile, tabId } });
            return {
              url: 'https://docs.example.com/deploying',
              title: 'Deploying your app',
              text: 'Promote the preview to production with acme deploy --prod.',
              main: true,
            };
          },
          clearZooms: async (profile: string) => {
            calls.push({ kind: 'view-clear-zooms', payload: profile });
            return true;
          },
          onPicked: (listener: (pick: unknown) => void) => {
            viewPickListeners.add(listener);
            return () => viewPickListeners.delete(listener);
          },
          onIntent: (listener: (intent: unknown) => void) => {
            viewIntentListeners.add(listener);
            return () => viewIntentListeners.delete(listener);
          },
          fromChat: async (request: unknown) => {
            calls.push({ kind: 'view-from-chat', payload: request });
            return { ok: true };
          },
          onSnapshot: noop,
          onShortcut: (listener: (event: unknown) => void) => {
            viewShortcutListeners.add(listener);
            return () => viewShortcutListeners.delete(listener);
          },
          onFound: noop,
        },
        browser: {
          state: async () => null,
          place: async (placement: unknown) => calls.push({ kind: 'place', payload: placement }),
          command: async (chatId: string, command: { command?: string }) => {
            calls.push({ kind: 'command', payload: { chatId, command } });
            if (command.command !== 'close') return true;
            return (window as unknown as { browserClosed?: unknown }).browserClosed ?? true;
          },
          start: async (placement: { chatId: string }) => {
            calls.push({ kind: 'start', payload: placement });
            return { chatId: placement.chatId, tabs: [tab('t1', { active: true })] };
          },
          sites: async () => signedIn,
          signOut: async (origin: string | null) => {
            calls.push({ kind: 'signOut', payload: { origin } });
            signedIn = origin === null ? [] : signedIn.filter((site) => site.origin !== origin);
            return signedIn;
          },
          onState: (listener: (state: unknown) => void) => {
            stateListeners.add(listener);
            return () => stateListeners.delete(listener);
          },
          onSnapshot: (listener: (snapshot: unknown) => void) => {
            snapshotListeners.add(listener);
            return () => snapshotListeners.delete(listener);
          },
          onPicked: (listener: (pick: unknown) => void) => {
            pickListeners.add(listener);
            return () => pickListeners.delete(listener);
          },
          onSelectedText: (listener: (selected: unknown) => void) => {
            textListeners.add(listener);
            return () => textListeners.delete(listener);
          },
          onShortcut: (listener: (event: unknown) => void) => {
            shortcutListeners.add(listener);
            return () => shortcutListeners.delete(listener);
          },
          onFound: (listener: (found: unknown) => void) => {
            foundListeners.add(listener);
            return () => foundListeners.delete(listener);
          },
        },
      },
    });
  });
}

export const calls = (page: Page, kind: string) =>
  page.evaluate(
    (wanted) =>
      (window as unknown as { browserCalls: PaneCall[] }).browserCalls
        .filter((call) => call.kind === wanted)
        .map((call) => call.payload),
    kind,
  );
