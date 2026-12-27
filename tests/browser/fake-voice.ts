import type { Page } from '@playwright/test';

export interface FakeVoiceOptions {
  enabled?: boolean;
  speakAnswers?: boolean;
  jevRouting?: boolean;
  wakeWord?: boolean;
  screenAware?: boolean;
  verifySpeaker?: boolean;
  mic?: 'granted' | 'denied' | 'not_determined';
  searchFailure?: boolean;
  listenError?: string;
  listenDelayMs?: number;
  language?: string;
  downloaded?: boolean;
  downloadStepMs?: number;
  accessibility?: boolean;
  tapFails?: boolean;
  islandOff?: boolean;
}

export interface VoiceCall {
  op: string;
  args: unknown[];
}

export async function installFakeVoice(page: Page, options: FakeVoiceOptions = {}) {
  await page.addInitScript((settings) => {
    const none = () => () => undefined;
    const calls: { op: string; args: unknown[] }[] = [];
    const routing: { op: string; args: unknown[] }[] = [];
    const listeners: ((event: unknown) => void)[] = [];
    const changes: ((status: unknown) => void)[] = [];
    const opened: string[] = [];
    let counter = 0;
    let utterance = 0;
    const modelId = 'parakeet-v3';
    const state = {
      enabled: settings.enabled ?? true,
      speakAnswers: settings.speakAnswers ?? false,
      jevRouting: settings.jevRouting ?? false,
      wakeWord: settings.wakeWord ?? false,
      wakeName: null,
      shortcutMode: 'keys',
      shortcut: 'Alt+Shift+V',
      hold: false,
      model: modelId,
    };
    type Row = { state: string; progress: number | null; problem: string | null };
    const downloaded = settings.downloaded ?? settings.enabled !== false;
    const row: Row = { state: downloaded ? 'ready' : 'missing', progress: null, problem: null };
    let downloading: { timer: number } | null = null;
    const status = () => ({
      supported: true,
      speakerEnrolled: settings.verifySpeaker,
      wakeState: settings.verifySpeaker ? 'ready' : 'off',
      helper: 'ready',
      settings: {
        enabled: state.enabled,
        verifySpeaker: settings.verifySpeaker,
        wakeWord: state.wakeWord,
        wakeName: state.wakeName,
        screenAware: settings.screenAware ?? false,
        speakAnswers: state.speakAnswers,
        jevRouting: state.jevRouting,
        shortcutMode: state.shortcutMode,
        shortcut: state.shortcut,
        hold: state.hold,
        model: state.model,
      },
      mic: settings.mic ?? 'granted',
      inputMonitoring: false,
      accessibility: settings.accessibility ?? false,
      fnSetting: 'emoji',
      fnActive:
        state.shortcutMode === 'fn' && (settings.accessibility ?? false) && !settings.tapFails,
      fnTaken:
        state.shortcutMode === 'fn' && (settings.accessibility ?? false) && !settings.tapFails,
      shortcutFailed: false,
      model: row.state,
      models: { [modelId]: { ...row } },
      language: settings.language ?? 'en',
    });
    const record = (op: string, ...args: unknown[]) => calls.push({ op, args });
    const publish = () => changes.forEach((change) => change(status()));
    const download = () => {
      if (downloading || row.state === 'ready') return;
      Object.assign(row, { state: 'downloading', progress: 0, problem: null });
      const timer = window.setInterval(() => {
        const progress = Math.min(1, Math.round(((row.progress ?? 0) + 0.25) * 100) / 100);
        if (progress < 1) {
          row.progress = progress;
        } else {
          window.clearInterval(timer);
          downloading = null;
          Object.assign(row, { state: 'ready', progress: null, problem: null });
        }
        publish();
      }, settings.downloadStepMs ?? 400);
      downloading = { timer };
    };
    Object.assign(window, {
      voiceCalls: calls,
      voiceRouting: routing,
      openedChats: opened,
      voiceFnPress: () =>
        changes.forEach((change) => change({ ...status(), fnPressedAt: Date.now() })),
      voiceEmit: (event: unknown) => listeners.forEach((listener) => listener(event)),
      sparkDesktop: {
        platform: 'darwin',
        companion: {
          get: async () => (settings.islandOff ? { enabled: false } : null),
          onChange: none,
        },
        updates: { get: async () => null, onChange: none },
        island: {
          geometry: async () => ({
            notch: false,
            top: 24,
            notchWidth: 0,
            docked: true,
            menuBar: 24,
          }),
          onGeometry: none,
          onCommand: none,
          onEscape: none,
          sparkFocused: async () => false,
          onSparkFocus: none,
          pathForFile: () => null,
          setInteractive: () => undefined,
          setFocusable: () => undefined,
          drag: () => undefined,
          openChat: (id: string) => opened.push(id),
          setRestSize: () => undefined,
        },
        speech: {
          pilotPreview: async () => ({ browser: 'Chrome', query: 'ocean waves' }),
          pilotChallenge: async () => true,
          pilotSearch: async (content: string | null) => {
            if (content === null) return record('dismissSearch');
            record('pilotSearch', content);
            if (settings.searchFailure) throw new Error('Desktop disconnected');
            return { ok: true, message: 'Opened a YouTube search.' };
          },
          status: async () => status(),
          turnOn: async () => {
            record('turnOn');
            state.enabled = true;
            download();
            publish();
            return status();
          },
          download: async () => {
            record('download');
            download();
            publish();
            return status();
          },
          cancelDownload: async () => {
            record('cancelDownload');
            if (downloading) {
              window.clearInterval(downloading.timer);
              downloading = null;
              Object.assign(row, { state: 'missing', progress: null, problem: null });
            }
            publish();
            return status();
          },
          turnOff: async () => {
            record('turnOff');
            state.enabled = false;
            if (downloading) {
              window.clearInterval(downloading.timer);
              Object.assign(row, { state: 'missing', progress: null, problem: null });
              downloading = null;
            }
            publish();
            return status();
          },
          update: async (patch: Record<string, unknown>) => {
            record('update', patch);
            Object.assign(state, patch);
            publish();
            return status();
          },
          setShortcut: async (accelerator: string | null) => {
            record('setShortcut', accelerator);
            if (accelerator === 'Alt+Space')
              return { status: status(), error: 'This shortcut already opens Quick chat.' };
            state.shortcut = accelerator ?? 'Alt+Shift+V';
            publish();
            return { status: status(), error: null };
          },
          listen: async (purpose: string, hint: string) => {
            record('listen', purpose, hint);
            if (settings.listenError) return { ok: false, error: settings.listenError };
            counter += 1;
            const id = `listen-${counter}`;
            if (settings.listenDelayMs)
              await new Promise((resolve) => setTimeout(resolve, settings.listenDelayMs));
            record('resolved', id);
            return { ok: true, id };
          },
          stop: async (id: string) => record('stop', id),
          cancel: async (id: string) => {
            record('cancel', id);
            listeners.forEach((listener) => listener({ kind: 'cancelled', id }));
          },
          speak: async (text: string) => {
            record('speak', text);
            return `spoken-${++utterance}`;
          },
          follow: async () => record('follow'),
          hush: async () => record('hush'),
          setPressTarget: async (on: boolean) => {
            routing.push({ op: 'setPressTarget', args: [on] });
          },
          pressIsland: async () => {
            routing.push({ op: 'pressIsland', args: [] });
          },
          openSettings: async (pageName: string) => record('openSettings', pageName),
          onEvent: (callback: (event: unknown) => void) => {
            listeners.push(callback);
            return () => listeners.splice(listeners.indexOf(callback), 1);
          },
          onChange: (callback: (next: unknown) => void) => {
            changes.push(callback);
            return () => changes.splice(changes.indexOf(callback), 1);
          },
        },
        onOpenChat: none,
      },
    });
  }, options);
}

export const voiceCalls = (page: Page) =>
  page.evaluate(() => (window as unknown as { voiceCalls: VoiceCall[] }).voiceCalls);

export const voiceRouting = (page: Page) =>
  page.evaluate(() => (window as unknown as { voiceRouting: VoiceCall[] }).voiceRouting);

export const emitVoice = (page: Page, event: unknown) =>
  page.evaluate((payload) => {
    (window as unknown as { voiceEmit: (event: unknown) => void }).voiceEmit(payload);
  }, event);

async function listens(page: Page): Promise<VoiceCall[]> {
  return (await voiceCalls(page)).filter((call) => call.op === 'listen');
}

export async function press(page: Page): Promise<{ id: string; purpose: string }> {
  const before = (await listens(page)).length;
  await emitVoice(page, { kind: 'press' });
  await page.waitForFunction(
    (count) =>
      (window as unknown as { voiceCalls: VoiceCall[] }).voiceCalls.filter(
        (call) => call.op === 'listen',
      ).length > count,
    before,
  );
  const latest = (await listens(page)).at(-1)!;
  if (latest.args[0] !== 'dictation')
    await page
      .locator('.isl[data-voice="listening"]')
      .or(page.getByRole('button', { name: 'Done', exact: true }))
      .waitFor();
  return { id: `listen-${before + 1}`, purpose: String(latest.args[0]) };
}

export async function say(page: Page, text: string): Promise<{ id: string; purpose: string }> {
  const listen = await press(page);
  await emitVoice(page, { kind: 'speech', id: listen.id });
  await emitVoice(page, { kind: 'final', id: listen.id, text, reason: 'paused' });
  return listen;
}
