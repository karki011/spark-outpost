import type { VoiceSettings } from '@spark-outpost/contracts';
import { existsSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { downloadModel, modelPath, modelPresent } from './model.ts';
import type { VoiceEffects } from './voice-effects.ts';

export const speakerModel = {
  file: 'voxceleb_resnet34_LM.onnx',
  url: 'https://huggingface.co/Wespeaker/wespeaker-voxceleb-resnet34-LM/resolve/f0c48c298fd835726c27956a5d617bad7115627e/voxceleb_resnet34_LM.onnx',
  size: 26530309,
  sha256: '7bb2f06e9df17cdf1ef14ee8a15ab08ed28e8d0ef5054ee135741560df2ec068',
};

function valid(value: unknown): value is number[] {
  return (
    Array.isArray(value) &&
    value.length === 256 &&
    value.every(Number.isFinite) &&
    Math.abs(Math.hypot(...value) - 1) < 0.0001
  );
}

export function createVoiceId(
  effects: Pick<
    VoiceEffects,
    | 'helper'
    | 'voiceStorage'
    | 'modelDir'
    | 'fetch'
    | 'locked'
    | 'allowFileInput'
    | 'meetingRecording'
    | 'micStatus'
  >,
) {
  const { voiceStorage: vault, modelDir: dir, helper } = effects;
  const model = modelPath(dir, speakerModel);
  const profile = path.join(dir, 'speaker.enc');
  const samples: number[][] = [];
  let pending: AbortController | null = null;
  let recording = false;
  let owner: number | undefined;
  function releaseModel() {
    if (helper.running()) helper.send({ op: 'release_speaker' });
  }

  function cancel() {
    owner = undefined;
    samples.length = 0;
    pending?.abort();
    releaseModel();
    if (recording && helper.running()) helper.send({ op: 'voice_sample_cancel' });
  }

  function credentials() {
    try {
      if (!existsSync(profile) || !vault?.isEncryptionAvailable()) return null;
      const vector: unknown = JSON.parse(vault.decryptString(readFileSync(profile)));
      if (valid(vector)) return { speakerModel: model, speakerProfile: vector };
    } catch {
      return null;
    }
    return null;
  }

  async function enroll(
    step: number | 'prepare',
    load: () => Promise<boolean>,
    file?: string,
    sender?: number,
  ) {
    if (
      pending ||
      (owner !== undefined && owner !== sender) ||
      !vault?.isEncryptionAvailable() ||
      (file !== undefined && (!effects.allowFileInput || !file))
    )
      return false;
    if (step === 0) samples.length = 0;
    if (step !== 'prepare' && (step !== samples.length || step > 2)) return false;
    const controller = new AbortController();
    pending = controller;
    owner = sender;
    const { signal } = controller;
    const allowed = () =>
      !signal.aborted &&
      !effects.locked() &&
      !effects.meetingRecording() &&
      (file !== undefined || effects.micStatus() === 'granted');
    try {
      if (!allowed() || !(await load()) || !allowed()) return false;
      if (!(await modelPresent(dir, speakerModel))) {
        await downloadModel({
          dir,
          model: speakerModel,
          fetch: effects.fetch,
          signal,
          progress: () => {},
        });
      }
      if (!allowed()) return false;
      if (step === 'prepare') return true;
      recording = true;
      const timer = setTimeout(cancel, 12_000);
      const response = await helper
        .ask({ op: 'voice_sample', speakerModel: model, ...(file && { file }) }, (message) =>
          ['voice_sample', 'voice_rejected', 'cancelled', 'error'].includes(message.event),
        )
        .finally(() => clearTimeout(timer));
      recording = false;
      if (!allowed() || response.event !== 'voice_sample' || !valid(response.embedding))
        return false;
      const vector = response.embedding;
      if (samples.some((sample) => sample.reduce((sum, n, i) => sum + n * vector[i]!, 0) < 0.45))
        return false;
      if (step < 2) {
        samples.push(vector);
        return true;
      }
      const sum = vector.map((n, i) => samples.reduce((acc, sample) => acc + sample[i]!, n));
      const norm = Math.hypot(...sum);
      const encrypted = vault.encryptString(JSON.stringify(sum.map((n) => n / norm)));
      writeFileSync(profile + '.tmp', encrypted, { mode: 0o600 });
      renameSync(profile + '.tmp', profile);
      samples.length = 0;
      return true;
    } catch {
      if (recording) cancel();
      return false;
    } finally {
      recording = false;
      pending = null;
      if (!samples.length) owner = undefined;
    }
  }

  return {
    cancel,
    releaseModel,
    dropOwner(id: number) {
      if (owner === id) cancel();
    },
    credentials,
    enroll,
    busy: () => !!pending || samples.length > 0,
    enrolled: () => existsSync(profile),
    forget() {
      cancel();
      rmSync(profile, { force: true });
      rmSync(profile + '.tmp', { force: true });
    },
  };
}

export function withVoiceIdSettings(settings: VoiceSettings, patch: Partial<VoiceSettings>) {
  const next = { ...settings, ...patch };
  if (next.verifySpeaker) next.meetingWake = false;
  if (settings.verifySpeaker && !next.verifySpeaker) next.handsFree = false;
  return next;
}

export function enrollmentHandler({
  speaker,
  effects,
  wake,
  hush,
  ensureLoaded,
  publish,
  commit,
  settings,
  disposed,
  listens,
}: {
  speaker: ReturnType<typeof createVoiceId>;
  effects: VoiceEffects;
  wake: { stop(): void; sync(): void };
  hush(): void;
  ensureLoaded(): Promise<boolean>;
  publish(): void;
  commit(settings: VoiceSettings): void;
  settings(): VoiceSettings;
  disposed(): boolean;
  listens: { active(): boolean };
}) {
  return async function enroll(
    step: number | 'prepare' | 'cancel' | 'forget',
    sender?: number,
    file?: string,
  ) {
    if (step === 'cancel' || step === 'forget') {
      if (step === 'cancel') speaker.cancel();
      if (step === 'forget') {
        wake.stop();
        speaker.forget();
        commit({
          ...settings(),
          verifySpeaker: false,
          wakeWord: false,
          handsFree: false,
          meetingWake: false,
        });
      }
      wake.sync();
      publish();
      return true;
    }
    if (
      disposed() ||
      !settings().enabled ||
      listens.active() ||
      effects.locked() ||
      effects.meetingRecording()
    )
      return false;
    wake.stop();
    hush();
    const ok = await speaker.enroll(step, ensureLoaded, file, sender);
    if (ok && step === 2) commit({ ...settings(), verifySpeaker: true, meetingWake: false });
    wake.sync();
    publish();
    return ok;
  };
}
