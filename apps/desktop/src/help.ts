import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  Menu,
  shell,
  type IpcMainEvent,
  type IpcMainInvokeEvent,
} from 'electron';
import {
  API_TOKEN_HEADER,
  DIAGNOSTICS_EXPORT_PATH,
  diagnosticsFileName,
  isBetaVersion,
  type DesktopHelpInfo,
  type DiagnosticsExport,
} from '@spark-outpost/contracts';
import { appMemoryBytes } from './app-memory.ts';
import { appLockGate } from './app-lock-gate.ts';
import { takesFind } from './find-target.ts';
import type { HelpActions } from './help-menu.ts';
import { menuTemplateFor } from './windows-menu.ts';
import { IPC } from './ipc-channels.ts';
import { openRulesFile, userRulesFile } from './spark-rules-file.ts';
import { recordUiDiagnostics } from './ui-diagnostics.ts';

const EXPORT_TIMEOUT_MS = 60_000;
const TOGGLE_SIDEBAR_COMMAND = 'toggle-sidebar';
const SWITCH_CHAT_COMMANDS = { 1: 'switch-chat-next', [-1]: 'switch-chat-previous' } as const;

export interface HelpOptions {
  version: string;
  logsFolder: string;
  rulesFile: string;
  apiUrl: string;
  token: string;
  trusted: (event: IpcMainInvokeEvent | IpcMainEvent) => boolean;
  openSettings: (target: 'settings' | 'feedback') => void;
  mainWindow: () => BrowserWindow | null;
  paneShortcut: HelpActions['paneShortcut'];
  log: (line: string) => void;
}

export interface Help {
  dispose(): void;
}

async function diagnosticsZip(apiUrl: string, token: string): Promise<Buffer> {
  const response = await fetch(`${apiUrl}${DIAGNOSTICS_EXPORT_PATH}`, {
    headers: { [API_TOKEN_HEADER]: token },
    signal: AbortSignal.timeout(EXPORT_TIMEOUT_MS),
  });
  if (!response.ok) throw new Error(`Spark couldn't collect diagnostics (${response.status}).`);
  return Buffer.from(await response.arrayBuffer());
}

function focusedWindow(): BrowserWindow | null {
  return BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0] ?? null;
}

async function saveDiagnostics(options: HelpOptions): Promise<DiagnosticsExport> {
  await recordUiDiagnostics(
    [{ kind: 'main', window: options.mainWindow() }],
    options.apiUrl,
    options.log,
  );
  const zip = await diagnosticsZip(options.apiUrl, options.token);
  const dialogOptions = {
    title: 'Export diagnostics',
    buttonLabel: 'Save',
    defaultPath: path.join(app.getPath('downloads'), diagnosticsFileName(new Date())),
    filters: [{ name: 'Zip archive', extensions: ['zip'] }],
  };
  const parent = focusedWindow();
  const { canceled, filePath } = parent
    ? await dialog.showSaveDialog(parent, dialogOptions)
    : await dialog.showSaveDialog(dialogOptions);
  if (canceled || !filePath) return { saved: false };
  await writeFile(filePath, zip, { mode: 0o600 });
  options.log(`Saved diagnostics to ${filePath}.`);
  return { saved: true, path: filePath };
}

async function showLogs(folder: string): Promise<void> {
  await mkdir(folder, { recursive: true });
  await shell.openPath(folder);
}

async function exportFromMenu(options: HelpOptions): Promise<void> {
  try {
    const result = await saveDiagnostics(options);
    if (result.saved) shell.showItemInFolder(result.path);
  } catch (error) {
    await dialog.showMessageBox({
      type: 'error',
      message: "Spark couldn't export diagnostics",
      detail: error instanceof Error ? error.message : String(error),
    });
  }
}

const CHANNELS = [
  IPC.helpInfo,
  IPC.helpExportDiagnostics,
  IPC.helpShowLogs,
  IPC.helpMemory,
  IPC.sparkRulesOpenFile,
];

export function startHelp(options: HelpOptions): Help {
  const info: DesktopHelpInfo = {
    version: options.version,
    beta: isBetaVersion(options.version),
    logsFolder: options.logsFolder,
  };
  const toMainWindow = (channel: string, payload: string) => {
    const window = options.mainWindow();
    if (appLockGate.locked()) return;
    if (window && !window.isDestroyed()) window.webContents.send(channel, payload);
  };
  const handle = (channel: string, handler: () => Promise<unknown> | unknown) => {
    ipcMain.handle(channel, (event) => (options.trusted(event) ? handler() : null));
  };
  handle(IPC.helpInfo, () => info);
  handle(IPC.helpExportDiagnostics, () => saveDiagnostics(options));
  handle(IPC.helpShowLogs, () => showLogs(options.logsFolder));
  handle(IPC.helpMemory, () => appMemoryBytes(app.getAppMetrics()));
  const rulesFile = userRulesFile(process.env, options.rulesFile);
  handle(IPC.sparkRulesOpenFile, () => openRulesFile(rulesFile, shell.openPath));
  let sidebarShown: boolean | null = true;
  let dialogOwner: Electron.WebContents | null = null;
  const onSettingsShown = (event: IpcMainEvent, shown: unknown) => {
    if (!options.trusted(event) || event.sender !== options.mainWindow()?.webContents) return;
    dialogOwner = shown === true ? event.sender : null;
  };
  ipcMain.on(IPC.menuSettingsShown, onSettingsShown);
  const buildMenu = () =>
    Menu.setApplicationMenu(
      Menu.buildFromTemplate(
        menuTemplateFor(process.platform, {
          dev: !app.isPackaged,
          sidebarShown,
          openSettings: () => options.openSettings('settings'),
          lockAvailable: appLockGate.available(),
          locked: appLockGate.locked(),
          lockNow: appLockGate.lockNow,
          newChat: () => toMainWindow(IPC.menuCommand, 'new-chat'),
          selectCamp: () => toMainWindow(IPC.menuCommand, 'select-camp'),
          toggleSidebar: () => toMainWindow(IPC.menuCommand, TOGGLE_SIDEBAR_COMMAND),
          switchChat: (by) => toMainWindow(IPC.menuCommand, SWITCH_CHAT_COMMANDS[by]),
          find: (command) => {
            if (takesFind(options.mainWindow())) toMainWindow(IPC.menuCommand, command);
          },
          sendFeedback: () => options.openSettings('feedback'),
          exportDiagnostics: () => void exportFromMenu(options),
          showLogs: () => void showLogs(options.logsFolder),
          paneShortcut: (shortcut) => {
            if (
              shortcut === 'close_tab' &&
              dialogOwner &&
              !dialogOwner.isDestroyed() &&
              dialogOwner === BrowserWindow.getFocusedWindow()?.webContents
            ) {
              toMainWindow(IPC.menuCommand, 'close-settings');
              return true;
            }
            return options.paneShortcut(shortcut);
          },
        }),
      ),
    );
  const onSidebarShown = (event: IpcMainEvent, shown: unknown) => {
    if (
      !options.trusted(event) ||
      (shown !== null && typeof shown !== 'boolean') ||
      shown === sidebarShown
    )
      return;
    sidebarShown = shown;
    buildMenu();
  };
  ipcMain.on(IPC.menuSidebarShown, onSidebarShown);
  const lockShown = () => `${appLockGate.available()} ${appLockGate.locked()}`;
  let shownLock = lockShown();
  const stopLockWatch = appLockGate.onChange(() => {
    if (shownLock === lockShown()) return;
    shownLock = lockShown();
    buildMenu();
  });
  buildMenu();
  return {
    dispose() {
      for (const channel of CHANNELS) ipcMain.removeHandler(channel);
      ipcMain.off(IPC.menuSidebarShown, onSidebarShown);
      stopLockWatch();
      ipcMain.off(IPC.menuSettingsShown, onSettingsShown);
    },
  };
}
