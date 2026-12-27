import { createVoiceId, enrollmentHandler, withVoiceIdSettings } from './voice-id.ts';
import { createOutput } from './output.ts';
import { createWake } from './wake.ts';
import { randomUUID } from 'node:crypto';
import {
  voicePurposeSchema,
  type VoiceEvent,
  type VoiceFnSetting,
  type VoiceHelperMessage,
  type VoiceListenResult,
  type VoiceSettings,
  type VoiceStatus,
} from '@spark-outpost/contracts';
import { createShortcut } from './voice-shortcut.ts';
import type { VoiceEffects } from './voice-effects.ts';
import { createListens } from './listens.ts';
import { meetingBlocker } from './meeting-readiness.ts';
import { createModelStore, removeRetiredModels } from './model-store.ts';

export type SettingsPatch = Partial<Omit<VoiceSettings, 'enabled' | 'model' | 'shortcut'>>;
const NOT_READY: VoiceListenResult = { ok: false, error: 'model_missing' };

export function createVoice(effects: VoiceEffects) {
  const { helper } = effects;
  let settings = { ...effects.settings };
  let loaded: Promise<boolean> | null = null;
  let watchId: string | null = null;
  let watchRevision = 0;
  let binding = false;
  let crashedHold: string | undefined;
  let held: { token: string; listen?: string; queued?: boolean } | null = null;
  let fnPressedAt = 0;
  let fnTaken = false;
  let inputMonitoring = false;
  let accessibility = false;
  let fnSetting: VoiceFnSetting = 'emoji';
  const speaker = createVoiceId(effects);
  const listens = createListens(effects);
  const output = createOutput(effects, () => settings, listens.active);
  let disposed = false;
  let modelReady = false;
  const wake = createWake(
    effects,
    () => settings,
    () => modelReady && !listens.active() && !speaker.busy(),
    () => publish(),
    output.hush,
    speaker.credentials,
  );

  const store = createModelStore({
    dir: effects.modelDir,
    models: effects.models,
    fetch: effects.fetch,
    changed: () => publish(),
    log: effects.log,
  });

  const snapshot = (): VoiceStatus => ({
    supported: true,
    ...(effects.screenGranted && { screenGranted: effects.screenGranted() }),
    ...(effects.renderKokoro && { kokoroAvailable: true }),
    speakerEnrolled: speaker.enrolled(),
    wakeState: wake.state(),
    cloudConfigured: effects.cloudConfigured?.() ?? false,
    helper: effects.helperExists() ? 'ready' : 'missing',
    settings: { ...settings },
    mic: effects.micStatus(),
    inputMonitoring,
    accessibility,
    fnSetting,
    fnActive: watchId !== null,
    fnPressedAt,
    fnTaken,
    shortcutFailed: shortcut.failed(),
    model: store.state(settings.model).state,
    models: store.snapshot(),
    language: effects.language,
  });
  const publish = () => effects.changed(snapshot());

  const meetingReason = (model: boolean) =>
    meetingBlocker({ helper: effects.helperExists(), enabled: settings.enabled, model });

  const commit = (next: VoiceSettings) => {
    settings = !next.handsFree && next.conversation ? { ...next, conversation: false } : next;
    effects.save(settings);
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

  const shortcut = createShortcut(
    effects,
    () => settings,
    () => press(),
    snapshot,
    publish,
    commit,
  );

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
    shortcut.bindShortcut();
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
      if (ok && loaded === attempt) {
        modelReady = true;
        wake.sync();
      }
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
    if (settings.enabled && !listens.active()) await ensureLoaded();
    publish();
  };

  const sendPress = () => {
    const event: VoiceEvent = { kind: 'press', ...(held && { holdId: held.token }) };
    if (!effects.sendFocused(event)) effects.sendIsland(event);
    else if (settings.speakAnswers) effects.sendIsland({ kind: 'speechInterrupted' });
  };

  const press = (hold = false) => {
    if (!settings.enabled || effects.locked()) return;
    const active = listens.latest();
    if (active && hold && listens.stopping(active)) {
      held = { token: randomUUID(), queued: true };
      return;
    }
    if (active) return listens.stop(active);
    hush();
    held = hold ? { token: randomUUID() } : null;
    sendPress();
  };

  const pressQueued = () => {
    if (!held?.queued || listens.active()) return;
    held = { token: held.token };
    sendPress();
  };

  const release = () => {
    const id = held?.listen;
    held = null;
    if (id) listens.stop(id);
  };

  const hush = () => {
    wake.quiet();
    output.hush();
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
    wake.route(message);
    if (
      message.event === 'meeting_ended' ||
      (message.event === 'error' && effects.meetingRecording())
    )
      queueMicrotask(wake.sync);
    output.route(message);
    listens.route(message, () => {
      wake.sync();
      pressQueued();
    });
  };

  helper.onMessage(route);
  let recovery: ReturnType<typeof setTimeout> | undefined;
  helper.onExit(() => {
    const recover = modelReady && settings.enabled && settings.wakeWord && !disposed;
    if (recover) {
      clearTimeout(recovery);
      recovery = setTimeout(() => {
        if (!disposed && settings.enabled && settings.wakeWord) void ensureLoaded();
      }, 500);
    }
    if (held) crashedHold = held.token;
    modelReady = false;
    wake.exit();
    loaded = null;
    held = null;
    listens.failAll();
    output.exit();
    watchId = null;
    watchRevision++;
    binding = false;
    fnTaken = false;
    if (!disposed && settings.enabled && settings.shortcutMode === 'fn') void applyKeys();
  });

  return {
    currentSettings: () => settings,
    status: async () => {
      const before = `${fnSetting} ${accessibility} ${inputMonitoring}`;
      await refreshHelperStatus();
      if (`${fnSetting} ${accessibility} ${inputMonitoring}` !== before || !watchId)
        await watchKeys();
      await store.refresh();
      return snapshot();
    },
    resumeKeys: async () => {
      wake.resume();
      if (!disposed && settings.enabled && settings.shortcutMode === 'fn') await applyKeys();
    },
    enroll: enrollmentHandler({
      speaker,
      effects,
      wake,
      hush,
      ensureLoaded,
      publish,
      commit,
      settings: () => settings,
      disposed: () => disposed,
      listens,
    }),
    syncIsland: wake.sync,
    follow: wake.follow,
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
      if (effects.micStatus() === 'not_determined') await effects.askMic();
      await store.refresh();
      publish();
      if (await store.present(settings.model)) await ensureLoaded();
      else fetchModel();
      await applyKeys();
      wake.sync();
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
      speaker.cancel();
      wake.stop();
      held = null;
      const disabled = { enabled: false, wakeWord: false, handsFree: false, meetingWake: false };
      commit({ ...settings, ...disabled });
      const downloading = store.downloading();
      if (downloading !== null) store.cancel(downloading);
      listens.cancelAll();
      hush();
      await applyKeys();
      helper.kill();
      return snapshot();
    },
    async update(patch: SettingsPatch): Promise<VoiceStatus> {
      if (patch.conversation === false || patch.handsFree === false) wake.quiet();
      if (patch.wakeName !== undefined && patch.wakeName !== settings.wakeName) wake.stop();
      if (patch.verifySpeaker !== undefined && patch.verifySpeaker !== settings.verifySpeaker)
        wake.stop();
      if (patch.verifySpeaker === false || patch.wakeWord === false) speaker.releaseModel();
      commit(withVoiceIdSettings(settings, patch));
      wake.sync();
      const mute = patch.speakAnswers === false || patch.handsFree === false;
      if (mute || patch.elevenLabs !== undefined || patch.kokoro !== undefined) hush();
      await applyKeys();
      return snapshot();
    },

    setShortcut: shortcut.setShortcut,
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
      if (listens.active() || speaker.busy()) return { ok: false, error: 'busy' };
      if (file === undefined && effects.micStatus() !== 'granted')
        return { ok: false, error: 'mic_denied' };
      const begun = listens.begin(owner);
      const ready = await ensureLoaded();
      const wanted = begun() && !disposed && settings.enabled && !effects.locked();
      const afterLoad = holdFailure();
      if (afterLoad) return afterLoad;
      if (!ready) return NOT_READY;
      if (!wanted) return { ok: false, error: 'invalid' };
      if (effects.meetingRecording()) return { ok: false, error: 'meeting' };
      if (listens.active() || speaker.busy()) return { ok: false, error: 'busy' };
      wake.stop();
      hush();
      const id = randomUUID();
      if (held && holdId === held.token) held.listen = id;
      listens.add(id, owner, parsed.data);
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
      if (typeof id === 'string' && listens.owner(id) === owner) listens.stop(id);
    },

    cancel(owner: number, id: unknown) {
      if (typeof id !== 'string' || listens.owner(id) !== owner) return;
      listens.cancel(id);
      wake.sync();
      pressQueued();
    },
    speak: output.speak,
    hush,
    press,
    silence() {
      speaker.cancel();
      wake.pause();
      held = null;
      listens.cancelAll();
      hush();
    },

    dropOwner(owner: number) {
      speaker.dropOwner(owner);
      listens.cancelAll(owner);
      wake.sync();
      output.drop(owner);
      pressQueued();
    },

    meetingState() {
      const reason = meetingReason(store.state(settings.model).state === 'ready');
      return { available: reason === null, reason };
    },

    async prepareMeeting(): Promise<string | null> {
      const reason = meetingReason(true);
      if (reason) return reason;
      if (listens.active() || speaker.busy())
        return 'Voice is listening. Start the meeting when it is done.';
      hush();
      const reasonAfterLoad = meetingReason(await ensureLoaded());
      if (!reasonAfterLoad) wake.stop();
      return reasonAfterLoad;
    },

    pressIsland(holdId?: unknown) {
      if (!settings.enabled || listens.active() || effects.locked() || disposed) return;
      const waiting = held !== null && held.token === holdId && !held.listen;
      if (holdId !== undefined && holdId !== crashedHold && !waiting) return;
      effects.sendIsland({ kind: 'press', ...(typeof holdId === 'string' && { holdId }) });
    },

    testPress(file: unknown) {
      if (!effects.allowFileInput || typeof file !== 'string' || !settings.enabled) return;
      hush();
      effects.sendIsland({ kind: 'press', file });
    },

    dispose() {
      speaker.cancel();
      disposed = true;
      clearTimeout(recovery);
      wake.dispose();
      output.exit();
      held = null;
      shortcut.dispose();
      store.dispose();
      helper.kill();
    },
  };
}
