import { createLocalPilotSearch } from './pilot-search.ts';
import { createScreen, macControlEnabled } from './screen.ts';
import { downloadLocalVision, localVisionStatus } from './local-vision.ts';
import { createElevenLabs } from './eleven.ts';
import { existsSync } from 'node:fs';
import path from 'node:path';
import {
  app,
  BrowserWindow,
  globalShortcut,
  ipcMain,
  net,
  powerMonitor,
  shell,
  systemPreferences,
  safeStorage,
  webContents,
  type IpcMainInvokeEvent,
} from 'electron';
import {
  parsePilotSearch,
  VOICE_ACCESSIBILITY_SETTINGS_URL,
  VOICE_INPUT_MONITORING_SETTINGS_URL,
  VOICE_KEYBOARD_SETTINGS_URL,
  VOICE_MICROPHONE_SETTINGS_URL,
  VOICE_MODELS,
  VOICE_SILERO,
  wakeNameSchema,
  voiceShortcutModeSchema,
  type VoiceEvent,
  type VoiceListenResult,
  type VoiceMicPermission,
  type ScreenResult,
  type VoiceStatus,
} from '@spark-outpost/contracts';
import { IPC } from '../ipc-channels.ts';
import { fakeVoiceHelper } from './fake-helper.ts';
import { fakeVoiceModels } from './fake-models.ts';
import { spawnVoiceBinary, startVoiceHelper } from './helper-process.ts';
import { createMeetingCapture, type MeetingCapture } from './meeting-capture.ts';
import { appLockGate } from '../app-lock-gate.ts';
import { pressWindow, type SparkWindow } from './press-window.ts';
import { createVoice, type SettingsPatch } from './voice.ts';
import { loadVoiceSettings, saveVoiceSettings, voiceSettingsFile } from './voice-settings.ts';

export interface VoiceHostOptions {
  origin: string;
  apiToken: string;
  macPath: string;
  helperPath: string;
  modelsDir: string;
  userData: string;
  trusted(event: IpcMainInvokeEvent): boolean;
  island(): Electron.WebContents | null;
  windows(): SparkWindow[];
  appActive(): boolean;
  takenBy(accelerator: string): string | null;
  log(line: string): void;
}

export interface VoiceHost {
  meetings: MeetingCapture;
  syncIsland(): void;
  shortcut(): string | null;
  dispose(): void;
}

const INVOKE = [
  IPC.voicePilotSearch,
  IPC.voiceScreen,
  IPC.voiceEnroll,
  IPC.voiceVision,
  IPC.voiceStatus,
  IPC.voiceTurnOn,
  IPC.voiceTurnOff,
  IPC.voiceDownload,
  IPC.voiceCancelDownload,
  IPC.voiceUpdate,
  IPC.voiceSetShortcut,
  IPC.voiceListen,
  IPC.voiceStop,
  IPC.voiceCancel,
  IPC.voiceSpeak,
  IPC.voiceFollow,
  IPC.voiceHush,
  IPC.voiceTestPress,
  IPC.voicePressTarget,
  IPC.voicePressIsland,
  IPC.voiceOpenSettings,
];

const PRIVACY_PAGES: Record<string, string> = {
  microphone: VOICE_MICROPHONE_SETTINGS_URL,
  'input-monitoring': VOICE_INPUT_MONITORING_SETTINGS_URL,
  keyboard: VOICE_KEYBOARD_SETTINGS_URL,
  accessibility: VOICE_ACCESSIBILITY_SETTINGS_URL,
};

function micStatus(): VoiceMicPermission {
  const status = systemPreferences.getMediaAccessStatus('microphone');
  if (status === 'granted') return 'granted';
  return status === 'not-determined' ? 'not_determined' : 'denied';
}

function language(): string {
  const preferred = app.getPreferredSystemLanguages()[0] ?? 'en';
  return preferred.split(/[-_]/)[0]?.toLowerCase() || 'en';
}

function patchFrom(value: unknown): SettingsPatch | null {
  if (!value || typeof value !== 'object') return null;
  const record = value as Record<string, unknown>;
  const patch: SettingsPatch = {};
  for (const field of [
    'verifySpeaker',
    'screenAware',
    'localVision',
    'wakeWord',
    'handsFree',
    'conversation',
    'meetingWake',
    'jevRouting',
    'elevenLabs',
  ] as const) {
    if (typeof record[field] === 'boolean') patch[field] = record[field];
  }
  if (typeof record.voiceId === 'string' && /^[a-zA-Z0-9_-]{1,80}$/.test(record.voiceId))
    patch.voiceId = record.voiceId;
  if (typeof record.speakAnswers === 'boolean') patch.speakAnswers = record.speakAnswers;
  if (typeof record.hold === 'boolean') patch.hold = record.hold;
  const name = wakeNameSchema.nullable().safeParse(record.wakeName);
  if (name.success) patch.wakeName = name.data;
  const mode = voiceShortcutModeSchema.safeParse(record.shortcutMode);
  if (mode.success) patch.shortcutMode = mode.data;
  return patch;
}

function broadcast(status: VoiceStatus): void {
  for (const window of BrowserWindow.getAllWindows()) {
    if (!window.isDestroyed()) window.webContents.send(IPC.voiceChanged, status);
  }
}

export async function startVoiceHost(options: VoiceHostOptions): Promise<VoiceHost> {
  const fake = !app.isPackaged && process.env.SPARK_FAKE_VOICE === '1';
  const allowFileInput = !app.isPackaged && process.env.SPARK_VOICE_FILE_INPUT === '1';
  const settingsPath = voiceSettingsFile(options.userData);
  const downloads = fake
    ? fakeVoiceModels()
    : {
        models: VOICE_MODELS,
        fetch: (url: string, init: { signal: AbortSignal }) =>
          net.fetch(url, { bypassCustomProtocolHandlers: true, signal: init.signal }),
      };
  const helper = startVoiceHelper({
    spawn: fake ? fakeVoiceHelper : spawnVoiceBinary(options.helperPath, allowFileInput),
    log: options.log,
  });
  let saving = Promise.resolve();
  const pressTargets = new Set<number>();
  let capture: MeetingCapture | null = null;
  const watched = new WeakSet<Electron.WebContents>();
  const provider = createElevenLabs(options.userData, safeStorage, fetch);
  await provider.load();
  const wakeFile = allowFileInput ? process.env.SPARK_WAKE_FILE : undefined;
  const pids = () => new Set([process.pid, ...app.getAppMetrics().map((m) => m.pid)]);
  const search = createLocalPilotSearch(
    options.macPath,
    (signal) => macControlEnabled(options, signal),
    pids,
  );
  const voice = createVoice({
    voiceStorage: safeStorage,
    ...(wakeFile ? { wakeFile } : {}),
    islandAvailable: () => !!options.island(),
    cloudConfigured: provider.configured,
    renderSpeech: provider.render,
    helper,
    helperExists: () => fake || existsSync(options.helperPath),
    settings: await loadVoiceSettings(settingsPath),
    save: (settings) => {
      saving = saving
        .then(() => saveVoiceSettings(settingsPath, settings))
        .catch((error: Error) => options.log(`Could not save Voice settings: ${error.message}`));
    },
    micStatus: fake || wakeFile ? () => 'granted' : micStatus,
    askMic: () => systemPreferences.askForMediaAccess('microphone'),
    modelDir: path.join(options.userData, 'voice'),
    models: downloads.models,
    vadPath: path.join(options.modelsDir, VOICE_SILERO.file),
    fetch: downloads.fetch,
    locked: appLockGate.locked,
    register: (accelerator, run) => {
      try {
        return globalShortcut.register(accelerator, run);
      } catch {
        return false;
      }
    },
    unregister: (accelerator) => globalShortcut.unregister(accelerator),
    takenBy: options.takenBy,
    sendTo: (owner, event: VoiceEvent, command) => {
      const target = webContents.fromId(owner);
      if (target && target === options.island() && command) search.observe(event);
      if (target && !target.isDestroyed()) target.send(IPC.voiceEvent, event);
    },
    sendIsland: (event) => {
      const island = options.island();
      if (!island || island.isDestroyed()) return;
      if (event.kind === 'wake') watch(island);
      search.observe(event);
      island.send(IPC.voiceEvent, event);
    },
    sendFocused: (event) => {
      const id = pressWindow(options.windows(), options.appActive(), (each) =>
        pressTargets.has(each),
      );
      const target = id === null ? null : webContents.fromId(id);
      if (!target || target.isDestroyed()) {
        options.log('voice press: island');
        return false;
      }
      options.log('voice press: window');
      target.send(IPC.voiceEvent, event);
      return true;
    },
    meetingRecording: () => capture?.recording() ?? false,
    voiceOver: () => app.accessibilitySupportEnabled,
    language: language(),
    allowFileInput,
    changed: (status) => {
      broadcast(status);
      capture?.changed();
    },
    log: options.log,
  });
  const meetings = createMeetingCapture({
    helper,
    state: () => voice.meetingState(),
    prepare: () => {
      closeScreen();
      return voice.prepareMeeting();
    },
    language: language(),
    log: options.log,
  });
  capture = meetings;

  const watch = (sender: Electron.WebContents) => {
    if (watched.has(sender)) return;
    watched.add(sender);
    const owner = sender.id;
    const forget = () => {
      if (sender === options.island()) search.clear();
      pressTargets.delete(owner);
      voice.dropOwner(owner);
    };
    sender.on('did-navigate', forget);
    sender.on('render-process-gone', forget);
    sender.once('destroyed', forget);
  };

  const guard =
    <T>(run: (event: IpcMainInvokeEvent, ...args: unknown[]) => T, fallback: T) =>
    (event: IpcMainInvokeEvent, ...args: unknown[]) =>
      options.trusted(event) ? run(event, ...args) : fallback;

  ipcMain.handle(
    IPC.voiceStatus,
    guard(() => voice.status(), null),
  );
  ipcMain.handle(
    IPC.voiceTurnOn,
    guard(() => voice.turnOn(), null),
  );
  ipcMain.handle(
    IPC.voiceDownload,
    guard(() => voice.download(), null),
  );
  ipcMain.handle(
    IPC.voiceCancelDownload,
    guard(() => voice.cancelDownload(), null),
  );
  ipcMain.handle(
    IPC.voiceTurnOff,
    guard(() => {
      reset();
      return voice.turnOff();
    }, null),
  );
  ipcMain.handle(
    IPC.voiceUpdate,
    guard(async (_event, patch) => {
      if (patch && typeof patch === 'object' && 'apiKey' in patch) {
        if (appLockGate.locked() || !(await provider.save(patch.apiKey).catch(() => false)))
          return null;
        voice.hush();
      }
      const parsed = patchFrom(patch);
      if (parsed?.screenAware === false || parsed?.localVision === false) reset(true);
      return parsed ? voice.update(parsed) : voice.status();
    }, null),
  );
  ipcMain.handle(
    IPC.voiceSetShortcut,
    guard((_event, accelerator) => {
      if (accelerator === null || typeof accelerator === 'string')
        return voice.setShortcut(accelerator);
      return voice.status().then((status) => ({ status, error: 'Not allowed.' }));
    }, null),
  );
  ipcMain.handle(
    IPC.voiceListen,
    guard(
      (event, purpose, hint, file, holdId) => {
        watch(event.sender);
        return voice.listen(event.sender.id, purpose, hint, file, holdId);
      },
      Promise.resolve<VoiceListenResult>({ ok: false, error: 'invalid' }),
    ),
  );
  ipcMain.handle(
    IPC.voiceStop,
    guard((event, id) => voice.stop(event.sender.id, id), undefined),
  );
  ipcMain.handle(
    IPC.voiceCancel,
    guard((event, id) => voice.cancel(event.sender.id, id), undefined),
  );
  ipcMain.handle(
    IPC.voiceSpeak,
    guard((event, text) => voice.speak(event.sender.id, text), null),
  );
  ipcMain.handle(
    IPC.voiceFollow,
    guard((event) => {
      if (options.island()?.id === event.sender.id) voice.follow();
    }, undefined),
  );
  ipcMain.handle(
    IPC.voiceHush,
    guard(() => voice.hush(), undefined),
  );
  ipcMain.handle(
    IPC.voicePressTarget,
    guard((event, on) => {
      const sender = event.sender;
      if (on !== true) {
        pressTargets.delete(sender.id);
        return;
      }
      pressTargets.add(sender.id);
      watch(sender);
    }, undefined),
  );
  ipcMain.handle(
    IPC.voicePressIsland,
    guard((_event, holdId) => voice.pressIsland(holdId), undefined),
  );
  ipcMain.handle(
    IPC.voiceTestPress,
    guard((_event, file) => voice.testPress(file), undefined),
  );
  ipcMain.handle(
    IPC.voiceOpenSettings,
    guard((_event, page) => {
      const url = typeof page === 'string' ? PRIVACY_PAGES[page] : undefined;
      if (url) void shell.openExternal(url);
    }, undefined),
  );

  let download: AbortController | undefined;
  const screen = createScreen(options, pids);
  function closeScreen(keepSearch = false) {
    if (!keepSearch) search.clear();
    screen.clear();
    options.island()?.send(IPC.voiceEvent, { kind: 'screenClosed' });
  }
  const reset = (keepSearch = false) => {
    download?.abort();
    closeScreen(keepSearch);
  };
  const blocked = () => screenLocked || asleep || appLockGate.locked();
  ipcMain.handle(
    IPC.voiceEnroll,
    guard(async (event, step) => {
      if (blocked() || event.sender.id === options.island()?.id) return false;
      watch(event.sender);
      if (step === 'cancel' || step === 'forget' || step === 'prepare')
        return voice.enroll(step, event.sender.id);
      if (step !== 0 && step !== 1 && step !== 2) return false;
      const dir = allowFileInput && process.env.SPARK_ENROLL_DIR;
      if (wakeFile && !dir) return false;
      const file = dir ? path.join(dir, '0-' + step + '.wav') : undefined;
      return voice.enroll(step, event.sender.id, file);
    }, Promise.resolve(false)),
  );
  ipcMain.handle(
    IPC.voiceVision,
    guard(async (event, action) => {
      if (blocked() || event.sender.id === options.island()?.id) return 'unavailable';
      if (action === 'cancel') download?.abort();
      if (action === 'download' && !download) {
        download = new AbortController();
        try {
          await downloadLocalVision(download.signal);
        } finally {
          download = undefined;
        }
      }
      return localVisionStatus();
    }, Promise.resolve('unavailable')),
  );
  ipcMain.handle(IPC.voicePilotSearch, (event, content: unknown) => {
    const ready = () =>
      process.platform === 'darwin' &&
      event.sender === options.island() &&
      !event.sender.isDestroyed() &&
      event.senderFrame === event.sender.mainFrame &&
      options.trusted(event) &&
      !blocked() &&
      !meetings.recording() &&
      voice.currentSettings().enabled;
    if (!ready()) return { ok: false, message: 'Local action is unavailable.' };
    if (content && typeof content === 'object' && 'preview' in content)
      return typeof content.preview === 'string' ? search.context(content.preview) : null;
    return search.run(content, ready).then((result) => {
      if (result.ok && typeof content === 'string' && parsePilotSearch(content) && ready())
        voice.follow(false);
      return result;
    });
  });
  ipcMain.handle(
    IPC.voiceScreen,
    guard(
      async (event, request) => {
        if (event.sender.id !== options.island()?.id || blocked() || meetings.recording())
          return { error: 'unavailable' };
        const settings = voice.currentSettings();
        if (blocked() || !settings.enabled || !settings.screenAware)
          return { error: 'unavailable' };
        return screen.run(request, !!settings.localVision);
      },
      Promise.resolve<ScreenResult>({ error: 'unavailable' }),
    ),
  );
  let screenLocked = powerMonitor.getSystemIdleState(1) === 'locked';
  let asleep = false;
  const reconcile = () => {
    if (screenLocked || asleep || appLockGate.locked()) {
      reset();
      voice.silence();
    } else void voice.resumeKeys();
  };
  const resume = () => {
    asleep = false;
    reconcile();
  };
  const silence = () => {
    asleep = true;
    reconcile();
  };
  const lock = () => {
    screenLocked = true;
    reconcile();
  };
  const unlock = () => {
    screenLocked = false;
    reconcile();
  };
  if (screenLocked) voice.silence();
  powerMonitor.on('resume', resume);
  powerMonitor.on('lock-screen', lock);
  powerMonitor.on('unlock-screen', unlock);
  powerMonitor.on('suspend', silence);
  void voice.start();

  const stopLockWatch = appLockGate.onLockedChange(reconcile);
  return {
    meetings,
    syncIsland: () => {
      if (!options.island()) {
        screen.clear();
        search.clear();
      }
      voice.syncIsland();
    },
    shortcut: () => voice.shortcut(),
    dispose() {
      powerMonitor.off('resume', resume);
      powerMonitor.off('lock-screen', lock);
      powerMonitor.off('unlock-screen', unlock);
      powerMonitor.off('suspend', silence);
      stopLockWatch();
      for (const channel of INVOKE) ipcMain.removeHandler(channel);
      reset();
      voice.dispose();
    },
  };
}
