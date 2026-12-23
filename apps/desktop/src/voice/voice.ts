import { randomUUID } from 'node:crypto';
import {
  voicePurposeSchema,
  type VoiceEvent,
  type VoiceFnSetting,
  type VoiceHelperMessage,
  type VoiceListenResult,
  type VoiceSettings,
  type VoiceShortcutResult,
  type VoiceStatus,
  VOICE_DEFAULT_SHORTCUT,
} from '@spark-outpost/contracts';
import { SHORTCUT_INVALID, SHORTCUT_TAKEN } from '../companion.ts';
import { isAccelerator } from '../companion-settings.ts';
import type { VoiceEffects } from './voice-effects.ts';
import { createModelStore, removeRetiredModels } from './model-store.ts';

export type SettingsPatch = Partial<Pick<VoiceSettings, 'speakAnswers' | 'shortcutMode' | 'hold'>>;

const NOT_READY: VoiceListenResult = { ok: false, error: 'model_missing' };

const MEETING_NEEDS_HELPER = 'This build of Spark Outpost cannot record meetings.';
const MEETING_NEEDS_VOICE = 'Turn on Voice in Settings → Voice to record meetings.';
const MEETING_NEEDS_MODEL =
  'Voice is still getting its speech model. Settings → Voice shows its download.';

export function createVoice(effects: VoiceEffects) {
  const { helper } = effects;
  let settings = { ...effects.settings };
  let loaded: Promise<boolean> | null = null;
  let registered: string | null = null;
  let shortcutFailed = false;
  let watchId: string | null = null;
  let watchRevision = 0;
  let binding = false;
  let crashedHold: string | undefined;
  let held: { token: string; listen?: string } | null = null;
  let fnPressedAt = 0;
  let fnTaken = false;
  let inputMonitoring = false;
  let accessibility = false;
  let fnSetting: VoiceFnSetting = 'emoji';
  const listens = new Map<string, number>();
  let speaking: { id: string; owner: number } | null = null;
  let disposed = false;

  const store = createModelStore({
    dir: effects.modelDir,
    models: effects.models,
    fetch: effects.fetch,
    changed: () => publish(),
    log: effects.log,
  });

  const snapshot = (): VoiceStatus => ({
    supported: true,
    helper: effects.helperExists() ? 'ready' : 'missing',
    settings: { ...settings },
    mic: effects.micStatus(),
    inputMonitoring,
    accessibility,
    fnSetting,
    fnActive: watchId !== null,
    fnPressedAt,
    fnTaken,
    shortcutFailed,
    model: store.state(settings.model).state,
    models: store.snapshot(),
    language: effects.language,
  });
  const publish = () => effects.changed(snapshot());

  const commit = (next: VoiceSettings) => {
    settings = next;
    effects.save(next);
  };

  const refreshHelperStatus = async () => {
    if (!effects.helperExists()) return;
    try {
      const answer = await helper.ask({ op: 'status' }, (message) => message.event === 'status');
      if (answer.event !== 'status') return;
      if (answer.fnWatching === false) {
        watchId = null;
        release();
        fnTaken = false;
      }
      inputMonitoring = answer.inputMonitoring;
      accessibility = answer.accessibility === true;
      fnSetting = answer.fnSetting;
    } catch (error) {
      effects.log(`Voice status failed: ${(error as Error).message}`);
    }
  };

  const bindShortcut = () => {
    const wanted = settings.enabled ? settings.shortcut : null;
    if (registered === wanted) return;
    if (registered) effects.unregister(registered);
    registered = null;
    shortcutFailed = false;
    if (!wanted) return;
    if (effects.register(wanted, () => press())) registered = wanted;
    else shortcutFailed = true;
  };

  const rebind = (next: string): boolean => {
    const previous = registered;
    if (previous) effects.unregister(previous);
    registered = null;
    if (effects.register(next, () => press())) {
      registered = next;
      shortcutFailed = false;
      return true;
    }
    if (previous && effects.register(previous, () => press())) registered = previous;
    else shortcutFailed = true;
    return false;
  };

  const watchKeys = async () => {
    if (disposed) return;
    const take = fnSetting !== 'free';
    const want = settings.enabled && settings.shortcutMode === 'fn' && (!take || accessibility);
    if (!want && !watchId && !binding) return;
    const revision = ++watchRevision;
    watchId = null;
    fnTaken = false;
    release();
    if (!effects.helperExists()) return;
    binding = true;
    const answer = await helper
      .ask({ op: 'keys', fn: want, hold: settings.hold, take: want && take }, (message) =>
        ['keys', 'error'].includes(message.event),
      )
      .catch(() => null);
    if (disposed || revision !== watchRevision) return;
    binding = false;
    const watching = want && answer?.event === 'keys';
    fnTaken = watching && answer?.event === 'keys' && answer.taking === true;
    if (watching && (!take || fnTaken)) watchId = answer.id;
    if (want && !watchId) effects.log('Voice could not start the Fn key monitor.');
    if (watching && !watchId) helper.send({ op: 'keys', fn: false, hold: false, take: false });
  };

  const applyKeys = async () => {
    if (disposed) return;
    bindShortcut();
    await refreshHelperStatus();
    if (disposed) return;
    await watchKeys();
    if (!disposed) publish();
  };

  const ensureLoaded = (): Promise<boolean> => {
    if (loaded) return loaded;
    const id = settings.model;
    const attempt = (async () => {
      if (!(await store.present(id))) return false;
      if (disposed || !settings.enabled) return false;
      const answer = await helper
        .ask(
          {
            op: 'load',
            path: store.path(id),
            sha256: store.model(id).sha256,
            vad: effects.vadPath,
          },
          (message) => message.event === 'loaded' || message.event === 'error',
        )
        .catch(() => null);
      const ok = answer?.event === 'loaded';
      if (!ok) store.failed(id, 'The speech model could not be loaded.');
      return ok;
    })();
    loaded = attempt;
    void attempt.then((ok) => {
      if (!ok && loaded === attempt) loaded = null;
      publish();
    });
    return attempt;
  };

  const fetchModel = () => {
    if (store.downloading() !== null) return;
    void finishFetch();
  };

  const finishFetch = async () => {
    const outcome = await store.download(settings.model);
    if (outcome !== 'ready') return;
    if (settings.enabled && listens.size === 0) await ensureLoaded();
    publish();
  };

  const press = (hold = false) => {
    if (!settings.enabled || effects.locked()) return;
    const active = [...listens.keys()].at(-1);
    if (active) {
      helper.send({ op: 'stop', id: active });
      return;
    }
    hush();
    held = hold ? { token: randomUUID() } : null;
    const event: VoiceEvent = { kind: 'press', ...(held && { holdId: held.token }) };
    if (!effects.sendFocused(event)) effects.sendIsland(event);
  };

  const release = () => {
    const id = held?.listen;
    held = null;
    if (id && listens.has(id)) helper.send({ op: 'stop', id });
  };

  const hush = () => {
    if (!speaking) return;
    const { id, owner } = speaking;
    speaking = null;
    helper.send({ op: 'hush' });
    effects.sendTo(owner, { kind: 'spoken', id, interrupted: true });
  };

  const route = (message: VoiceHelperMessage) => {
    if (
      message.event === 'fn_twice' ||
      message.event === 'key_down' ||
      message.event === 'key_up'
    ) {
      if (!watchId || message.id !== watchId || disposed) return;
      if (message.event === 'key_up') return release();
      if (message.event === 'key_down' && (!settings.hold || held)) return;
      if (settings.enabled && settings.shortcutMode === 'fn' && !effects.locked()) {
        fnPressedAt = Date.now();
        press(message.event === 'key_down');
        publish();
      }
      return;
    }
    if (message.id === null) return;
    const id = message.id;
    if (speaking?.id === id && (message.event === 'spoken' || message.event === 'interrupted')) {
      const owner = speaking.owner;
      speaking = null;
      effects.sendTo(owner, { kind: 'spoken', id, interrupted: message.event === 'interrupted' });
      return;
    }
    const owner = listens.get(id);
    if (owner === undefined) return;
    const send = (event: VoiceEvent) => effects.sendTo(owner, event);
    switch (message.event) {
      case 'level':
        return send({ kind: 'level', id, level: message.level });
      case 'speech':
        return send({ kind: 'speech', id });
      case 'partial':
        return send({ kind: 'partial', id, text: message.text });
      case 'final':
        listens.delete(id);
        return send({ kind: 'final', id, text: message.text, reason: message.reason });
      case 'cancelled':
        listens.delete(id);
        return send({ kind: 'cancelled', id });
      case 'error':
        listens.delete(id);
        return send({ kind: 'error', id, error: message.error });
      default:
        return undefined;
    }
  };

  helper.onMessage(route);
  helper.onExit(() => {
    crashedHold = held?.token;
    loaded = null;
    for (const [id, owner] of listens)
      effects.sendTo(owner, { kind: 'error', id, error: 'failed' });
    held = null;
    listens.clear();
    speaking = null;
    watchId = null;
    watchRevision++;
    binding = false;
    fnTaken = false;
    if (!disposed && settings.enabled && settings.shortcutMode === 'fn') void applyKeys();
  });

  return {
    async status(): Promise<VoiceStatus> {
      const before = `${fnSetting} ${accessibility} ${inputMonitoring}`;
      await refreshHelperStatus();
      if (`${fnSetting} ${accessibility} ${inputMonitoring}` !== before || !watchId)
        await watchKeys();
      await store.refresh();
      return snapshot();
    },

    async resumeKeys() {
      if (!disposed && settings.enabled && settings.shortcutMode === 'fn') await applyKeys();
    },

    async start() {
      await removeRetiredModels(effects.modelDir);
      await store.refresh();
      if (!settings.enabled) return;
      await applyKeys();
      const present = await store.present(settings.model);
      if (disposed || !settings.enabled) return;
      if (present) void ensureLoaded();
      else fetchModel();
    },

    async turnOn(): Promise<VoiceStatus> {
      commit({ ...settings, enabled: true });
      if (effects.micStatus() !== 'granted') await effects.askMic();
      await store.refresh();
      publish();
      if (await store.present(settings.model)) await ensureLoaded();
      else fetchModel();
      await applyKeys();
      return snapshot();
    },

    download(): VoiceStatus {
      fetchModel();
      return snapshot();
    },

    cancelDownload(): VoiceStatus {
      store.cancel(settings.model);
      return snapshot();
    },

    async turnOff(): Promise<VoiceStatus> {
      held = null;
      commit({ ...settings, enabled: false });
      const downloading = store.downloading();
      if (downloading !== null) store.cancel(downloading);
      for (const id of listens.keys()) helper.send({ op: 'cancel', id });
      hush();
      await applyKeys();
      helper.kill();
      return snapshot();
    },

    async update(patch: SettingsPatch): Promise<VoiceStatus> {
      commit({ ...settings, ...patch });
      if (patch.speakAnswers === false) hush();
      await applyKeys();
      return snapshot();
    },

    setShortcut(accelerator: string | null): VoiceShortcutResult {
      const fail = (error: string) => ({ status: snapshot(), error });
      const next = accelerator ?? VOICE_DEFAULT_SHORTCUT;
      if (!isAccelerator(next)) return fail(SHORTCUT_INVALID);
      const owner = effects.takenBy(next);
      if (owner) return fail(`This shortcut already opens ${owner}.`);
      if (next === settings.shortcut) return { status: snapshot(), error: null };
      if (settings.enabled && !rebind(next)) {
        publish();
        return fail(SHORTCUT_TAKEN);
      }
      commit({ ...settings, shortcut: next });
      publish();
      return { status: snapshot(), error: null };
    },

    shortcut: () => (settings.enabled ? settings.shortcut : null),

    async listen(
      owner: number,
      purpose: unknown,
      hint: unknown,
      file: unknown,
      holdId?: unknown,
    ): Promise<VoiceListenResult> {
      const holdFailure = (): VoiceListenResult | null => {
        if (holdId === undefined) return null;
        if (holdId === crashedHold && !disposed && settings.enabled && !effects.locked())
          return { ok: false, error: 'failed' };
        if (!held || holdId !== held.token || held.listen) return { ok: false, error: 'invalid' };
        return null;
      };
      const beforeLoad = holdFailure();
      if (beforeLoad) return beforeLoad;
      const parsed = voicePurposeSchema.safeParse(purpose);
      if (!settings.enabled || !parsed.success) return { ok: false, error: 'invalid' };
      if (file !== undefined && (!effects.allowFileInput || typeof file !== 'string'))
        return { ok: false, error: 'file_input_off' };
      if (effects.meetingRecording()) return { ok: false, error: 'meeting' };
      if (listens.size > 0) return { ok: false, error: 'busy' };
      if (file === undefined && effects.micStatus() !== 'granted')
        return { ok: false, error: 'mic_denied' };
      const ready = await ensureLoaded();
      const afterLoad = holdFailure();
      if (afterLoad) return afterLoad;
      if (!ready) return NOT_READY;
      if (disposed || !settings.enabled || effects.locked()) return { ok: false, error: 'invalid' };
      if (effects.meetingRecording()) return { ok: false, error: 'meeting' };
      if (listens.size) return { ok: false, error: 'busy' };
      speaking = null;
      const id = randomUUID();
      if (held && holdId === held.token) held.listen = id;
      listens.set(id, owner);
      helper.send(
        {
          op: 'listen',
          purpose: parsed.data,
          language: effects.language,
          hint: typeof hint === 'string' ? hint.slice(0, 600) : '',
          ...(typeof file === 'string' ? { file } : {}),
        },
        id,
      );
      return { ok: true, id };
    },

    stop(owner: number, id: unknown) {
      if (typeof id === 'string' && listens.get(id) === owner) helper.send({ op: 'stop', id });
    },

    cancel(owner: number, id: unknown) {
      if (typeof id !== 'string' || listens.get(id) !== owner) return;
      listens.delete(id);
      helper.send({ op: 'cancel', id });
      effects.sendTo(owner, { kind: 'cancelled', id });
    },

    speak(owner: number, text: unknown): string | null {
      if (!settings.enabled || !settings.speakAnswers || effects.voiceOver()) return null;
      if (typeof text !== 'string' || text.trim() === '' || listens.size > 0) return null;
      const id = randomUUID();
      speaking = { id, owner };
      helper.send({ op: 'speak', text: text.slice(0, 4_000) }, id);
      return id;
    },

    hush,
    press,

    silence() {
      held = null;
      for (const [id, owner] of [...listens]) {
        listens.delete(id);
        helper.send({ op: 'cancel', id });
        effects.sendTo(owner, { kind: 'cancelled', id });
      }
      hush();
    },

    meetingState() {
      if (!effects.helperExists()) return { available: false, reason: MEETING_NEEDS_HELPER };
      if (!settings.enabled) return { available: false, reason: MEETING_NEEDS_VOICE };
      if (store.state(settings.model).state !== 'ready') {
        return { available: false, reason: MEETING_NEEDS_MODEL };
      }
      return { available: true, reason: null };
    },

    async prepareMeeting(): Promise<string | null> {
      if (!effects.helperExists()) return MEETING_NEEDS_HELPER;
      if (!settings.enabled) return MEETING_NEEDS_VOICE;
      if (listens.size > 0) return 'Voice is listening. Start the meeting when it is done.';
      hush();
      return (await ensureLoaded()) ? null : MEETING_NEEDS_MODEL;
    },

    pressIsland(holdId?: unknown) {
      if (!settings.enabled || listens.size > 0 || effects.locked() || disposed) return;
      if (holdId !== undefined && (!held || held.token !== holdId || held.listen)) return;
      effects.sendIsland({ kind: 'press', ...(typeof holdId === 'string' && { holdId }) });
    },

    testPress(file: unknown) {
      if (!effects.allowFileInput || typeof file !== 'string' || !settings.enabled) return;
      hush();
      effects.sendIsland({ kind: 'press', file });
    },

    dispose() {
      disposed = true;
      held = null;
      if (registered) effects.unregister(registered);
      registered = null;
      store.dispose();
      helper.kill();
    },
  };
}
