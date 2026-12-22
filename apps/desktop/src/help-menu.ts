import type { BaseWindow, MenuItemConstructorOptions } from 'electron';
import type { FindCommand } from '@spark-outpost/contracts';
import { editMenu } from './edit-menu.ts';
import { formatMenu } from './format-menu.ts';

export type MenuPaneShortcut =
  | 'close_tab'
  | 'reload'
  | 'hard_reload'
  | 'zoom_in'
  | 'zoom_out'
  | 'zoom_reset'
  | 'print'
  | 'find'
  | 'find_next'
  | 'find_previous'
  | 'find_selection';

export interface HelpActions {
  dev: boolean;
  sidebarShown: boolean | null;
  openSettings: () => void;
  lockAvailable: boolean;
  locked: boolean;
  lockNow: () => void;
  newChat: () => void;
  selectCamp: () => void;
  toggleSidebar: () => void;
  switchChat: (by: 1 | -1) => void;
  find: (command: FindCommand) => void;
  sendFeedback: () => void;
  exportDiagnostics: () => void;
  showLogs: () => void;
  paneShortcut: (shortcut: MenuPaneShortcut) => boolean;
}

type WindowAction = (window: BaseWindow) => void;

export const ZOOM_LEVEL_STEP = 0.5;

export function windowContents(window: BaseWindow) {
  return 'webContents' in window
    ? (window.webContents as { reload(): void; reloadIgnoringCache(): void; zoomLevel: number })
    : null;
}

function changeZoom(window: BaseWindow, change: (level: number) => number): void {
  const contents = windowContents(window);
  if (contents) contents.zoomLevel = change(contents.zoomLevel);
}

export function paneFirst(
  actions: HelpActions,
  shortcut: MenuPaneShortcut,
  fallback: WindowAction,
): NonNullable<MenuItemConstructorOptions['click']> {
  return (_item, window) => {
    if ((!actions.locked && actions.paneShortcut(shortcut)) || !window) return;
    fallback(window);
  };
}

export function newChatItems(actions: HelpActions): MenuItemConstructorOptions[] {
  return [
    {
      label: 'New Chat',
      accelerator: 'CommandOrControl+N',
      enabled: !actions.locked,
      registerAccelerator: false,
      click: actions.newChat,
    },
    {
      label: 'Select Camp…',
      accelerator: 'Shift+CommandOrControl+N',
      enabled: !actions.locked,
      registerAccelerator: false,
      click: actions.selectCamp,
    },
    { type: 'separator' },
  ];
}

function appMenu(actions: HelpActions): MenuItemConstructorOptions {
  return {
    role: 'appMenu',
    submenu: [
      { role: 'about' },
      { type: 'separator' },
      {
        label: 'Settings…',
        accelerator: 'CommandOrControl+,',
        enabled: !actions.locked,
        click: actions.openSettings,
      },
      {
        label: 'Lock Spark Outpost',
        accelerator: 'Shift+CommandOrControl+L',
        enabled: actions.lockAvailable,
        click: actions.lockNow,
      },
      { type: 'separator' },
      { role: 'services' },
      { type: 'separator' },
      { role: 'hide' },
      { role: 'hideOthers' },
      { role: 'unhide' },
      { type: 'separator' },
      { role: 'quit' },
    ],
  };
}

export function developerItems(actions: HelpActions): MenuItemConstructorOptions[] {
  return actions.dev ? [{ role: 'toggleDevTools' }] : [];
}

export function zoomItems(actions: HelpActions): MenuItemConstructorOptions[] {
  const zoomIn = paneFirst(actions, 'zoom_in', (window) =>
    changeZoom(window, (level) => level + ZOOM_LEVEL_STEP),
  );
  return [
    {
      label: 'Actual Size',
      accelerator: 'CommandOrControl+0',
      click: paneFirst(actions, 'zoom_reset', (window) => changeZoom(window, () => 0)),
    },
    { label: 'Zoom In', accelerator: 'CommandOrControl+Plus', click: zoomIn },
    {
      label: 'Zoom In',
      accelerator: 'CommandOrControl+=',
      visible: false,
      acceleratorWorksWhenHidden: true,
      click: zoomIn,
    },
    {
      label: 'Zoom Out',
      accelerator: 'CommandOrControl+-',
      click: paneFirst(actions, 'zoom_out', (window) =>
        changeZoom(window, (level) => level - ZOOM_LEVEL_STEP),
      ),
    },
  ];
}

export function appMenuTemplate(actions: HelpActions, mac = true): MenuItemConstructorOptions[] {
  const switchChat: MenuItemConstructorOptions[] = mac
    ? [
        {
          label: 'Switch Chat',
          accelerator: 'Command+`',
          enabled: !actions.locked,
          click: () => actions.switchChat(1),
        },
        {
          label: 'Switch Chat Backwards',
          accelerator: 'Shift+Command+`',
          enabled: !actions.locked,
          click: () => actions.switchChat(-1),
        },
      ]
    : [];
  return [
    appMenu(actions),
    {
      label: 'File',
      submenu: [
        ...newChatItems(actions),
        {
          label: 'Close Window',
          accelerator: 'CommandOrControl+W',
          click: paneFirst(actions, 'close_tab', (window) => window.close()),
        },
        { type: 'separator' },
        {
          label: 'Print…',
          accelerator: 'CommandOrControl+P',
          enabled: !actions.locked,
          click: paneFirst(actions, 'print', () => undefined),
        },
      ],
    },
    editMenu(actions, mac ? 'mac' : 'windows'),
    formatMenu(!actions.locked),
    {
      label: 'View',
      submenu: [
        {
          label: actions.sidebarShown ? 'Hide Sidebar' : 'Show Sidebar',
          accelerator: 'Control+Command+S',
          registerAccelerator: false,
          enabled: !actions.locked && actions.sidebarShown !== null,
          click: actions.toggleSidebar,
        },
        ...switchChat,
        { type: 'separator' },
        {
          label: 'Reload',
          accelerator: 'CommandOrControl+R',
          click: paneFirst(actions, 'reload', (window) => windowContents(window)?.reload()),
        },
        {
          label: 'Force Reload',
          accelerator: 'Shift+CommandOrControl+R',
          click: paneFirst(actions, 'hard_reload', (window) =>
            windowContents(window)?.reloadIgnoringCache(),
          ),
        },
        ...developerItems(actions),
        { type: 'separator' },
        ...zoomItems(actions),
      ],
    },
    { role: 'windowMenu' },
    {
      role: 'help',
      submenu: [
        { label: 'Send Feedback…', enabled: !actions.locked, click: actions.sendFeedback },
        {
          label: 'Export Diagnostics…',
          enabled: !actions.locked,
          click: actions.exportDiagnostics,
        },
        { type: 'separator' },
        { label: 'Show Logs in Finder', enabled: !actions.locked, click: actions.showLogs },
      ],
    },
  ];
}

export type ReleaseStage = 'Alpha' | 'Beta';

export function releaseStage(beta: boolean, platform: NodeJS.Platform): ReleaseStage | null {
  if (platform === 'win32') return 'Alpha';
  return beta ? 'Beta' : null;
}

export function aboutVersion(
  version: string,
  stage: ReleaseStage | null,
): { applicationVersion: string; version?: string } {
  return stage ? { applicationVersion: version, version: stage } : { applicationVersion: version };
}
