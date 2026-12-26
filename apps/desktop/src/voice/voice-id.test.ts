import { readFile, truncate, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { expect, it, vi } from 'vitest';
import { VOICE_DEFAULT_SETTINGS } from '@spark-outpost/contracts';
import { createVoiceId, speakerModel, withVoiceIdSettings } from './voice-id.ts';
import { setup } from './voice-test-fixture.ts';

const owner = Array<number>(256).fill(1 / 16);
const stranger = owner.map((n) => -n);
const loaded = async () => true;

async function fixture() {
  const { helper, dir, voice, view } = await setup();
  const model = path.join(dir, speakerModel.file);
  await writeFile(model, '');
  await truncate(model, speakerModel.size);
  const vault = {
    isEncryptionAvailable: () => true,
    encryptString: (s: string) => Buffer.from(s.split('').reverse().join('')),
    decryptString: (b: Buffer) => b.toString().split('').reverse().join(''),
  };
  const ask = vi
    .spyOn(helper, 'ask')
    .mockResolvedValue({ event: 'voice_sample', id: 'a', embedding: owner });
  const speaker = createVoiceId({
    helper,
    modelDir: dir,
    voiceStorage: vault,
    allowFileInput: false,
    locked: () => view.locked,
    meetingRecording: () => view.meeting,
    micStatus: () => 'granted',
    fetch: vi.fn(),
  });
  return { speaker, ask, voice, view, dir, model };
}

it('stores only an encrypted centroid after three consistent samples and deletes it on forget', async () => {
  const { speaker, ask, voice, dir, model } = await fixture();
  expect(await speaker.enroll('prepare', loaded)).toBe(true);
  expect(ask).not.toHaveBeenCalled();
  expect(await speaker.enroll(1, loaded)).toBe(false);
  expect(await speaker.enroll(0, loaded)).toBe(true);
  ask.mockResolvedValueOnce({ event: 'voice_sample', id: 'b', embedding: stranger });
  expect(await speaker.enroll(1, loaded)).toBe(false);
  expect(await speaker.enroll(1, loaded)).toBe(true);
  expect(speaker.credentials()).toBeNull();
  expect(await speaker.enroll(2, loaded)).toBe(true);
  expect(speaker.credentials()).toEqual({ speakerModel: model, speakerProfile: owner });
  const profile = path.join(dir, 'speaker.enc');
  expect(await readFile(profile, 'utf8')).not.toContain('0.0625');
  await writeFile(profile, 'corrupt');
  expect(speaker.credentials()).toBeNull();
  speaker.forget();
  expect(speaker.enrolled()).toBe(false);
  voice.dispose();
});

it('ignores stale enrollment results and never accepts an unapproved recording source', async () => {
  const { speaker, ask, voice, view } = await fixture();
  expect(await speaker.enroll(0, loaded, 'fixture.wav')).toBe(false);
  view.meeting = true;
  expect(await speaker.enroll(0, loaded)).toBe(false);
  view.meeting = false;
  view.locked = true;
  expect(await speaker.enroll(0, loaded)).toBe(false);
  view.locked = false;
  expect(ask).not.toHaveBeenCalled();
  ask.mockImplementationOnce(async () => {
    speaker.cancel();
    return { event: 'voice_sample', id: 'c', embedding: owner };
  });
  expect(await speaker.enroll(0, loaded)).toBe(false);
  expect(speaker.busy()).toBe(false);
  voice.dispose();
});

it('releases unfinished enrollment only when the recording window goes away', async () => {
  const { voice, dir, helper } = await setup();
  await voice.turnOn();
  await voice.update({ wakeWord: true });
  const model = path.join(dir, speakerModel.file);
  await writeFile(model, '');
  await truncate(model, speakerModel.size);
  vi.spyOn(helper, 'ask').mockResolvedValue({ event: 'voice_sample', id: 'a', embedding: owner });
  expect(await voice.enroll(0, 17)).toBe(true);
  voice.dropOwner(18);
  expect(await voice.enroll(1, 18)).toBe(false);
  expect(await voice.prepareMeeting()).toContain('listening');
  voice.dropOwner(17);
  expect(await voice.enroll(1, 17)).toBe(false);
  expect((await voice.status()).wakeState).toBe('ready');
  expect(await voice.prepareMeeting()).toBeNull();
  voice.dispose();
});

it('disarms unverified wake and meeting questions, and clears hands-free on removal', async () => {
  const { voice, helper, island, view, emit } = await setup();
  const send = vi.spyOn(helper, 'send');
  await voice.turnOn();
  await voice.update({ wakeWord: true, handsFree: true, meetingWake: true });
  const status = await voice.update({ verifySpeaker: true });
  expect(send).toHaveBeenCalledWith({ op: 'disarm' });
  expect(status.wakeState).toBe('unavailable');
  expect(status.settings.meetingWake).toBe(false);
  view.meeting = true;
  await voice.update({ meetingWake: true });
  emit({
    event: 'meeting_line',
    id: 'm',
    source: 'you',
    text: 'Spark, read my mail',
    startMs: 0,
    endMs: 1000,
  });
  expect(island.some((e) => e.kind === 'wake')).toBe(false);
  await voice.enroll('forget');
  expect((await voice.status()).settings).toMatchObject({
    wakeWord: false,
    handsFree: false,
    verifySpeaker: false,
  });
  expect(
    withVoiceIdSettings(
      { ...VOICE_DEFAULT_SETTINGS, verifySpeaker: true, handsFree: true },
      { verifySpeaker: false },
    ).handsFree,
  ).toBe(false);
  voice.dispose();
});
