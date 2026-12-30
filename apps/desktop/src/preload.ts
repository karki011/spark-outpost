import { contextBridge, ipcRenderer, webFrame, webUtils, type IpcRendererEvent } from 'electron';
import { IPC, type DragPhase } from './ipc-channels.ts';
import { applySeed } from './storage-seed.ts';
import { hourCycleFromArgs } from './hour-cycle-arg.ts';
import { themeFromArgs } from './theme-arg.ts';

function listen<T>(channel: string, callback: (payload: T) => void): () => void {
  const handler = (_event: IpcRendererEvent, payload: T) => callback(payload);
  ipcRenderer.on(channel, handler);
  return () => {
    ipcRenderer.removeListener(channel, handler);
  };
}

function restoreSettings(): void {
  try {
    const entries: unknown = ipcRenderer.sendSync(IPC.storageSeed);
    if (entries && typeof entries === 'object')
      applySeed(localStorage, entries as Record<string, string>);
  } catch {
    return;
  }
}

function initiallyLocked(): boolean {
  try {
    return ipcRenderer.sendSync(IPC.lockInitiallyLocked) === true;
  } catch {
    return false;
  }
}

restoreSettings();

const macOnly = {
  macControl: {
    status: () => ipcRenderer.invoke(IPC.macControlStatus),
    prompt: () => ipcRenderer.invoke(IPC.macControlPrompt),
    openSettings: () => ipcRenderer.invoke(IPC.macControlOpenSettings),
    stop: () => ipcRenderer.invoke(IPC.macControlStop),
    resume: () => ipcRenderer.invoke(IPC.macControlResume),
    indicator: () => ipcRenderer.invoke(IPC.macControlIndicator),
    onIndicator: (callback: (state: unknown) => void) =>
      listen(IPC.macControlIndicatorChanged, callback),
  },
  speech: {
    screen: (request: unknown) => ipcRenderer.invoke(IPC.voiceScreen, request),
    pilotPreview: (preview: string) => ipcRenderer.invoke(IPC.voicePilotSearch, { preview }),
    pilotChallenge: (voiceChallenge: unknown) =>
      ipcRenderer.invoke(IPC.voicePilotSearch, { voiceChallenge }),
    pilotSearch: (content: string | null) => ipcRenderer.invoke(IPC.voicePilotSearch, content),
    kokoro: (action: unknown) => ipcRenderer.invoke(IPC.voiceKokoro, action),
    vision: (action: unknown) => ipcRenderer.invoke(IPC.voiceVision, action),
    enroll: (step: unknown) => ipcRenderer.invoke(IPC.voiceEnroll, step),
    status: () => ipcRenderer.invoke(IPC.voiceStatus),
    turnOn: () => ipcRenderer.invoke(IPC.voiceTurnOn),
    turnOff: () => ipcRenderer.invoke(IPC.voiceTurnOff),
    download: () => ipcRenderer.invoke(IPC.voiceDownload),
    cancelDownload: () => ipcRenderer.invoke(IPC.voiceCancelDownload),
    update: (patch: unknown) => ipcRenderer.invoke(IPC.voiceUpdate, patch),
    setShortcut: (accelerator: string | null) =>
      ipcRenderer.invoke(IPC.voiceSetShortcut, accelerator),
    listen: (purpose: string, hint: string, file?: string, holdId?: string) =>
      ipcRenderer.invoke(IPC.voiceListen, purpose, hint, file, holdId),
    stop: (id: string) => ipcRenderer.invoke(IPC.voiceStop, id),
    cancel: (id: string) => ipcRenderer.invoke(IPC.voiceCancel, id),
    speak: (text: string) => ipcRenderer.invoke(IPC.voiceSpeak, text),
    follow: () => ipcRenderer.invoke(IPC.voiceFollow),
    hush: () => ipcRenderer.invoke(IPC.voiceHush),
    testPress: (file: string) => ipcRenderer.invoke(IPC.voiceTestPress, file),
    setPressTarget: (on: boolean) => ipcRenderer.invoke(IPC.voicePressTarget, on),
    pressIsland: (holdId?: string) => ipcRenderer.invoke(IPC.voicePressIsland, holdId),
    openSettings: (page: string) => ipcRenderer.invoke(IPC.voiceOpenSettings, page),
    onEvent: (callback: (event: unknown) => void) => listen(IPC.voiceEvent, callback),
    onChange: (callback: (status: unknown) => void) => listen(IPC.voiceChanged, callback),
  },
};

contextBridge.exposeInMainWorld('sparkDesktop', {
  ...(process.platform === 'darwin' ? macOnly : {}),
  platform: process.platform,
  theme: {
    saved: themeFromArgs(process.argv),
    save: (theme: string) => ipcRenderer.send(IPC.themeSave, theme),
  },
  rendered: () => ipcRenderer.send(IPC.appRendered),
  companion: {
    get: () => ipcRenderer.invoke(IPC.companionGet),
    setEnabled: (on: boolean) => ipcRenderer.invoke(IPC.companionSetEnabled, on),
    setShortcut: (action: string, accelerator: string | null) =>
      ipcRenderer.invoke(IPC.companionSetShortcut, action, accelerator),
    setSound: (on: boolean) => ipcRenderer.invoke(IPC.companionSetSound, on),
    setIslandSize: (size: string) => ipcRenderer.invoke(IPC.companionSetIslandSize, size),
    setIslandHeight: (height: number) => ipcRenderer.invoke(IPC.companionSetIslandHeight, height),
    previewIslandHeight: (height: number) =>
      ipcRenderer.invoke(IPC.companionPreviewIslandHeight, height),
    setAutoExpand: (on: boolean) => ipcRenderer.invoke(IPC.companionSetAutoExpand, on),
    setHideInShare: (on: boolean) => ipcRenderer.invoke(IPC.companionSetHideInShare, on),
    setNotify: (on: boolean) => ipcRenderer.invoke(IPC.companionSetNotify, on),
    setMenuBar: (on: boolean) => ipcRenderer.invoke(IPC.companionSetMenuBar, on),
    onChange: (callback: (status: unknown) => void) => listen(IPC.companionChanged, callback),
  },
  attention: {
    report: (report: unknown) => ipcRenderer.send(IPC.attentionReport, report),
  },
  meetingAlert: {
    show: (payload: unknown) => ipcRenderer.send(IPC.meetingAlertShow, payload),
    hide: () => ipcRenderer.send(IPC.meetingAlertHide),
    onAction: (callback: (action: unknown) => void) => listen(IPC.meetingAlertAction, callback),
    presence: () => ipcRenderer.invoke(IPC.presenceGet),
    autoJoined: () => ipcRenderer.send(IPC.meetingAutoJoined),
    onPayload: (callback: (payload: unknown) => void) => listen(IPC.meetingAlertPayload, callback),
    onPlace: (callback: (place: unknown) => void) => listen(IPC.meetingAlertPlace, callback),
    onLeave: (callback: () => void) => listen(IPC.meetingAlertLeave, callback),
    act: (action: unknown) => ipcRenderer.send(IPC.meetingAlertAct, action),
    gone: () => ipcRenderer.send(IPC.meetingAlertGone),
    ready: () => ipcRenderer.send(IPC.meetingAlertReady),
    focus: () => ipcRenderer.send(IPC.meetingAlertFocus),
    onTakeFocus: (callback: () => void) => listen(IPC.meetingAlertTakeFocus, callback),
    setRegions: (regions: unknown) => ipcRenderer.send(IPC.meetingAlertRegions, regions),
    pointerMoved: () => ipcRenderer.send(IPC.meetingAlertPointerMoved),
  },
  clock: {
    hourCycle: hourCycleFromArgs(process.argv),
    onHourCycle: (callback: (cycle: unknown) => void) => listen(IPC.hourCycleChanged, callback),
  },
  viewing: {
    onScreenChange: (callback: (onScreen: boolean) => void) => {
      const unsubscribe = listen(IPC.screenChanged, callback);
      ipcRenderer.send(IPC.screenRequest);
      return unsubscribe;
    },
    report: (chats: string | readonly string[] | null) =>
      ipcRenderer.send(IPC.viewingReport, chats),
    get: () => ipcRenderer.invoke(IPC.viewedGet),
    onChange: (callback: (viewed: unknown) => void) => listen(IPC.viewedChanged, callback),
  },
  island: {
    geometry: () => ipcRenderer.invoke(IPC.islandGeometry),
    onGeometry: (callback: (geometry: unknown) => void) =>
      listen(IPC.islandGeometryChanged, callback),
    onCommand: (callback: (action: unknown) => void) => listen(IPC.islandCommand, callback),
    onEscape: (callback: () => void) => listen(IPC.islandEscape, callback),
    onPointer: (callback: (point: unknown) => void) => listen(IPC.islandPointer, callback),
    sparkFocused: () => ipcRenderer.invoke(IPC.islandSparkFocused),
    pathForFile: (file: File) => webUtils.getPathForFile(file) || null,
    onSparkFocus: (callback: (focused: unknown) => void) => listen(IPC.islandSparkFocus, callback),
    setInteractive: (on: boolean) => ipcRenderer.send(IPC.islandInteractive, on),
    setRegions: (regions: unknown) => ipcRenderer.send(IPC.islandRegions, regions),
    pointerMoved: () => ipcRenderer.send(IPC.islandPointerMoved),
    setFocusable: (on: boolean) => ipcRenderer.send(IPC.islandFocusable, on),
    drag: (phase: DragPhase, x: number, y: number) => ipcRenderer.send(IPC.islandDrag, phase, x, y),
    openChat: (id: string | null, runId?: string, pilotApprovalId?: string) =>
      ipcRenderer.send(IPC.islandOpenChat, id, runId ?? null, pilotApprovalId),
    openSettings: (target: string) => ipcRenderer.send(IPC.islandOpenSettings, target),
    setRestSize: (size: { width: number; height: number } | null) =>
      ipcRenderer.send(IPC.islandRestSize, size),
    ready: () => ipcRenderer.send(IPC.islandReady),
  },
  updates: {
    get: () => ipcRenderer.invoke(IPC.updatesGet),
    check: () => ipcRenderer.invoke(IPC.updatesCheck),
    setChannel: (channel: string) => ipcRenderer.invoke(IPC.updatesSetChannel, channel),
    setAutoDownload: (on: boolean) => ipcRenderer.invoke(IPC.updatesSetAutoDownload, on),
    cancelRestart: () => ipcRenderer.invoke(IPC.updatesCancelRestart),
    install: () => ipcRenderer.invoke(IPC.updatesInstall),
    preview: () => ipcRenderer.invoke(IPC.updatesPreview),
    onChange: (callback: (status: unknown) => void) => listen(IPC.updatesChanged, callback),
  },
  privacy: {
    openFullDiskAccess: () => ipcRenderer.invoke(IPC.privacyOpenFullDiskAccess),
  },
  lock: {
    initiallyLocked: initiallyLocked(),
    status: () => ipcRenderer.invoke(IPC.lockStatus),
    onChange: (callback: (status: unknown) => void) => listen(IPC.lockChanged, callback),
    lockNow: () => ipcRenderer.invoke(IPC.lockNow),
    unlockWithTouchId: () => ipcRenderer.invoke(IPC.lockUnlockTouchId),
    unlockWithCode: (code: string) => ipcRenderer.invoke(IPC.lockUnlockCode, code),
    setCode: (input: unknown) => ipcRenderer.invoke(IPC.lockSetCode, input),
    set: (patch: unknown) => ipcRenderer.invoke(IPC.lockSet, patch),
    recover: () => ipcRenderer.invoke(IPC.lockRecover),
  },
  sparkRules: {
    openFile: () => ipcRenderer.invoke(IPC.sparkRulesOpenFile),
  },
  browser: {
    state: (chatId: string) => ipcRenderer.invoke(IPC.browserState, chatId),
    place: (placement: unknown) => ipcRenderer.invoke(IPC.browserPlace, placement),
    command: (chatId: string, command: unknown) =>
      ipcRenderer.invoke(IPC.browserCommand, chatId, command),
    start: (placement: unknown) => ipcRenderer.invoke(IPC.browserStart, placement),
    sites: () => ipcRenderer.invoke(IPC.browserSites),
    signOut: (origin: string | null) => ipcRenderer.invoke(IPC.browserSignOut, { origin }),
    onState: (callback: (state: unknown) => void) => listen(IPC.browserStateChanged, callback),
    onSnapshot: (callback: (snapshot: unknown) => void) => listen(IPC.browserSnapshot, callback),
    onPicked: (callback: (pick: unknown) => void) => listen(IPC.browserPicked, callback),
    onSelectedText: (callback: (selected: unknown) => void) =>
      listen(IPC.browserSelectedText, callback),
    onShortcut: (callback: (event: unknown) => void) => listen(IPC.browserShortcut, callback),
    onFound: (callback: (found: unknown) => void) => listen(IPC.browserFound, callback),
    zoom: () => webFrame.getZoomFactor(),
  },
  browserView: {
    state: (profile: string) => ipcRenderer.invoke(IPC.browserViewState, profile),
    place: (placement: unknown) => ipcRenderer.invoke(IPC.browserViewPlace, placement),
    placeSlot: (slot: unknown) => ipcRenderer.invoke(IPC.browserViewPlaceSlot, slot),
    command: (profile: string, command: unknown) =>
      ipcRenderer.invoke(IPC.browserViewCommand, profile, command),
    start: (profile: string) => ipcRenderer.invoke(IPC.browserViewStart, profile),
    fromChat: (request: unknown) => ipcRenderer.invoke(IPC.browserToView, request),
    pageText: (profile: string, tabId: string) =>
      ipcRenderer.invoke(IPC.browserViewPageText, profile, tabId),
    clearZooms: (profile: string) => ipcRenderer.invoke(IPC.browserViewClearZooms, profile),
    icons: (profile: string, origins: string[]) =>
      ipcRenderer.invoke(IPC.browserViewIcons, profile, origins),
    onIconsChanged: (callback: (profile: unknown) => void) =>
      listen(IPC.browserViewIconsChanged, callback),
    onPicked: (callback: (pick: unknown) => void) => listen(IPC.browserViewPicked, callback),
    searchEngine: () => ipcRenderer.invoke(IPC.browserViewSearchEngine),
    setSearchEngine: (engine: string) => ipcRenderer.invoke(IPC.browserViewSetSearchEngine, engine),
    linksIn: () => ipcRenderer.invoke(IPC.browserViewLinksIn),
    setLinksIn: (choice: string) => ipcRenderer.invoke(IPC.browserViewSetLinksIn, choice),
    openTab: (profile: string, url: string) =>
      ipcRenderer.invoke(IPC.browserViewOpenTab, profile, url),
    onOpenLink: (callback: (url: unknown) => void) => listen(IPC.browserViewOpenLink, callback),
    archive: () => ipcRenderer.invoke(IPC.browserViewArchive),
    setArchive: (setting: unknown) => ipcRenderer.invoke(IPC.browserViewSetArchive, setting),
    onIntent: (callback: (intent: unknown) => void) => listen(IPC.browserViewIntent, callback),
    onState: (callback: (state: unknown) => void) => listen(IPC.browserViewStateChanged, callback),
    onSnapshot: (callback: (snapshot: unknown) => void) =>
      listen(IPC.browserViewSnapshot, callback),
    onShortcut: (callback: (event: unknown) => void) => listen(IPC.browserViewShortcut, callback),
    onFound: (callback: (found: unknown) => void) => listen(IPC.browserViewFound, callback),
    downloads: () => ipcRenderer.invoke(IPC.browserDownloads),
    downloadAct: (request: unknown) => ipcRenderer.invoke(IPC.browserDownloadAct, request),
    onDownloads: (callback: (list: unknown) => void) =>
      listen(IPC.browserDownloadsChanged, callback),
  },
  help: {
    info: () => ipcRenderer.invoke(IPC.helpInfo),
    exportDiagnostics: () => ipcRenderer.invoke(IPC.helpExportDiagnostics),
    showLogs: () => ipcRenderer.invoke(IPC.helpShowLogs),
    memory: () => ipcRenderer.invoke(IPC.helpMemory),
  },
  menu: {
    onCommand: (callback: (command: unknown) => void) => listen(IPC.menuCommand, callback),
    reportSettings: (shown: boolean) => ipcRenderer.send(IPC.menuSettingsShown, shown),
    reportSidebar: (shown: boolean | null) => ipcRenderer.send(IPC.menuSidebarShown, shown),
  },
  onOpenSettings: (callback: (target: string) => void) => {
    const take = () =>
      void ipcRenderer.invoke(IPC.pendingSettings).then((target: unknown) => {
        if (typeof target === 'string') callback(target);
      });
    take();
    return listen(IPC.openSettings, take);
  },
  onOpenChat: (callback: (id: string, runId: string | null, pilotApprovalId?: string) => void) => {
    const take = () =>
      void ipcRenderer.invoke(IPC.pendingChat).then((pending: unknown) => {
        const { id, runId, pilotApprovalId } = (pending ?? {}) as {
          id?: unknown;
          runId?: unknown;
          pilotApprovalId?: unknown;
        };
        if (typeof id === 'string')
          callback(
            id,
            typeof runId === 'string' ? runId : null,
            typeof pilotApprovalId === 'string' ? pilotApprovalId : undefined,
          );
      });
    take();
    return listen(IPC.openChat, take);
  },
});
