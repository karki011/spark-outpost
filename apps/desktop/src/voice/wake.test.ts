import { VOICE_DEFAULT_SETTINGS } from '@spark-outpost/contracts';
import { createWake } from './wake.ts';
import { createOutput } from './output.ts';
import { expect, it, vi } from 'vitest';
import { setup } from './voice-test-fixture.ts';
import { createElevenLabs } from './eleven.ts';
import { readFile } from 'node:fs/promises';
import path from 'node:path';

it('resumes opted-in wake detection after a late microphone grant with the model loaded', async () => {
  const { voice, helper } = await setup({ enabled: true, mic: 'not_determined' });
  const send = vi.spyOn(helper, 'send');
  await voice.start();
  await voice.update({ wakeWord: true });
  await vi.waitFor(async () => expect((await voice.status()).model).toBe('ready'));
  expect((await voice.status()).wakeState).toBe('off');
  await voice.turnOn();
  await vi.waitFor(async () => expect((await voice.status()).wakeState).toBe('ready'));
  expect(send.mock.calls.filter(([msg]) => msg.op === 'wake')).toHaveLength(1);
  voice.dispose();
});

it('disarms across lock, dictation and opt-out and resumes after unlock', async () => {
  const { voice, helper } = await setup();
  const send = vi.spyOn(helper, 'send');
  await voice.turnOn();
  const count = () => send.mock.calls.filter(([message]) => message.op === 'wake').length;
  expect(count()).toBe(0);
  await voice.update({ wakeWord: true });
  expect(count()).toBe(1);
  expect((await voice.status()).wakeState).toBe('ready');
  voice.silence();
  expect(send).toHaveBeenCalledWith({ op: 'disarm' });
  await voice.resumeKeys();
  expect(count()).toBe(2);
  const answer = await voice.listen(1, 'command', '', undefined);
  if (!answer.ok) throw new Error(answer.error);
  voice.cancel(1, answer.id);
  expect(count()).toBe(3);
  await voice.update({ wakeWord: false });
  await voice.resumeKeys();
  expect(count()).toBe(3);
  voice.dispose();
});

it('rearms the listener when an opted-in assistant name changes or clears', async () => {
  const { voice, helper } = await setup();
  const send = vi.spyOn(helper, 'send');
  await voice.turnOn();
  await voice.update({ wakeWord: true, wakeName: 'Nova' });
  await voice.update({ wakeName: 'Luna' });
  await voice.update({ wakeName: null });
  expect(send.mock.calls.flatMap(([m]) => (m.op === 'wake' ? [m.wakeName] : []))).toEqual([
    'Nova',
    'Luna',
    undefined,
  ]);
  voice.dispose();
});

it('keeps meeting questions separate and only uses explicitly opted-in microphone lines', async () => {
  const { voice, view, emit, island } = await setup();
  await voice.turnOn();
  await voice.update({ wakeWord: true, handsFree: true });
  await voice.prepareMeeting();
  view.meeting = true;
  const line = {
    event: 'meeting_line',
    id: 'meeting',
    source: 'you',
    startMs: 0,
    endMs: 1200,
    text: 'Hey Spark, recap?',
  };
  emit(line);
  await voice.update({ meetingWake: true });
  emit({ ...line, source: 'others' });
  emit({ ...line, text: 'Tell Spark about that.' });
  expect(island.filter((e) => e.kind === 'wake')).toEqual([]);
  emit(line);
  expect(island.at(-1)).toEqual({
    kind: 'wake',
    text: 'recap?',
    handsFree: false,
    meetingId: 'meeting',
  });
  emit({ ...line, text: 'Hey Nova, recap?' });
  await voice.update({ wakeName: 'Nova' });
  emit({ ...line, text: 'Nova, recap?' });
  emit({ ...line, text: 'Hey Novalee, recap?' });
  expect(island.filter((e) => e.kind === 'wake')).toHaveLength(1);
  emit({ ...line, text: 'Hey, Nova! Any actions?' });
  expect(island.at(-1)).toEqual({
    kind: 'wake',
    text: 'Any actions?',
    handsFree: false,
    meetingId: 'meeting',
  });
  voice.dispose();
});

it('keeps the key encrypted and only calls ElevenLabs with reply text while configured', async () => {
  const { dir, voice } = await setup();
  const request = vi.fn(
    async () => new Response('sample', { headers: { 'content-type': 'audio/mpeg' } }),
  );
  const vault = {
    isEncryptionAvailable: () => true,
    encryptString: (s: string) => Buffer.from(s.split('').reverse().join('')),
    decryptString: (b: Buffer) => b.toString().split('').reverse().join(''),
  };
  const provider = createElevenLabs(dir, vault, request);
  const render = () => provider.render('Three tasks', undefined, new AbortController().signal);
  expect(await render()).toBeUndefined();
  expect(request).not.toHaveBeenCalled();
  expect(await provider.save('dummy-test-key')).toBe(true);
  expect(await readFile(path.join(dir, 'voice-key.enc'), 'utf8')).not.toContain('dummy-test-key');
  await provider.load();
  expect(await render()).toBe(Buffer.from('sample').toString('base64'));
  expect(request).toHaveBeenCalledWith(
    expect.stringContaining('https://api.elevenlabs.io/v1/text-to-speech/'),
    expect.objectContaining({
      body: JSON.stringify({ text: 'Three tasks', model_id: 'eleven_flash_v2_5' }),
      redirect: 'error',
    }),
  );
  await provider.save('');
  expect(await render()).toBeUndefined();
  expect(request).toHaveBeenCalledTimes(1);
  voice.dispose();
});

it.each([false, true])(
  'forwards verification only on addressed live audio (file input %s)',
  async (allowFileInput) => {
    const { voice, effects, helper, island } = await setup();
    const send = vi.spyOn(helper, 'send').mockReturnValue('test');
    const profile = { speakerModel: 'model', speakerProfile: [1, 0] };
    const wake = createWake(
      { ...effects, allowFileInput, wakeFile: 'test.wav' },
      () => ({
        ...VOICE_DEFAULT_SETTINGS,
        enabled: true,
        wakeWord: true,
        verifySpeaker: true,
        handsFree: true,
        conversation: true,
      }),
      () => true,
      vi.fn(),
      vi.fn(),
      () => profile,
    );
    wake.sync();
    const id = send.mock.calls[0]?.[1];
    if (!id) throw new Error('Missing wake session');
    expect(send.mock.calls[0]?.[0]).toMatchObject(profile);
    const question = {
      event: 'wake_question',
      id,
      text: 'Open Calendar',
      addressed: true,
      verifiedAddressed: true,
    } as const;
    const paused = {
      event: 'wake_question',
      id,
      text: 'Can you open a Zoom app?',
      afterWake: true,
    } as const;
    wake.route(paused);
    wake.route({ ...paused, text: 'Close this window' });
    wake.route(question);
    wake.route({ ...question, conversation: true });
    const event = { kind: 'wake', text: question.text, handsFree: true };
    expect(island.filter((e) => e.kind === 'wake')).toEqual([
      { ...event, text: paused.text, ...(!allowFileInput && { directOpen: true }) },
      { ...event, text: 'Close this window' },
      allowFileInput ? event : { ...event, verifiedAddressed: true },
      { ...event, conversation: true },
    ]);
    wake.dispose();
    voice.dispose();
  },
);

it('drops stale questions after Island goes away and starts a fresh listener on return', async () => {
  const { voice, view, emit, island, helper } = await setup();
  const send = vi.spyOn(helper, 'send');
  await voice.turnOn();
  await voice.update({ wakeWord: true, handsFree: true });
  const session = () => send.mock.calls.filter(([m]) => m.op === 'wake').at(-1)?.[1];
  const first = session();
  view.island = false;
  voice.syncIsland();
  expect((await voice.status()).wakeState).toBe('off');
  view.island = true;
  voice.syncIsland();
  expect(session()).not.toBe(first);
  emit({ event: 'wake_question', id: first, text: 'stale' });
  emit({ event: 'wake_question', id: session(), verifiedAddressed: true, text: 'new' });
  emit({ event: 'wake_question', id: session(), addressed: true, text: 'Open Zoom for me.' });
  emit({ event: 'wake_question', id: session(), afterWake: true, text: 'Open Zoom' });
  emit({
    event: 'wake_question',
    id: session(),
    addressed: true,
    text: 'Bring Clock to the front',
  });
  emit({
    event: 'wake_question',
    id: session(),
    addressed: true,
    text: 'Show me that same app again',
  });
  emit({ event: 'wake_question', id: session(), text: 'Bring Clock to the front' });
  emit({ event: 'wake_question', id: session(), addressed: true, text: 'Read Zoom' });
  expect(island.filter((e) => e.kind === 'wake')).toEqual([
    { kind: 'wake', handsFree: true, text: 'new' },
    { kind: 'wake', handsFree: true, text: 'Open Zoom for me.', directOpen: true },
    { kind: 'wake', handsFree: true, text: 'Open Zoom', directOpen: true },
    { kind: 'wake', handsFree: true, text: 'Bring Clock to the front', directOpen: true },
    { kind: 'wake', handsFree: true, text: 'Show me that same app again', directOpen: true },
    { kind: 'wake', handsFree: true, text: 'Bring Clock to the front' },
    { kind: 'wake', handsFree: true, text: 'Read Zoom' },
  ]);
  voice.dispose();
});

it('drops late ElevenLabs audio after hush and uses native speech if a request fails', async () => {
  const { helper, voice } = await setup();
  const send = vi.spyOn(helper, 'send');
  const renderSpeech = vi.fn(async () => 'sample');
  const sendTo = vi.fn();
  const off = () => false;
  const output = createOutput(
    { helper, renderSpeech, sendTo, locked: off, meetingRecording: off, voiceOver: off },
    () => ({ ...VOICE_DEFAULT_SETTINGS, enabled: true, speakAnswers: true, elevenLabs: true }),
    off,
  );
  const first = output.speak(1, 'Interrupted');
  output.hush();
  await Promise.resolve();
  expect(sendTo).toHaveBeenCalledWith(1, { kind: 'spoken', id: first, interrupted: true });
  expect(send.mock.calls.some(([r]) => r.op === 'speak')).toBe(false);
  renderSpeech.mockRejectedValueOnce(new Error('offline'));
  const second = output.speak(1, 'Read this');
  await vi.waitFor(() =>
    expect(send).toHaveBeenCalledWith({ op: 'speak', text: 'Read this' }, second),
  );
  output.hush();
  voice.dispose();
});

it('interrupts speech and Pilot only for a stop from the current listener', async () => {
  const { voice, emit, island, helper } = await setup();
  const send = vi.spyOn(helper, 'send');
  await voice.turnOn();
  await voice.update({ wakeWord: true });
  const id = send.mock.calls.find(([m]) => m.op === 'wake')?.[1];
  expect(id).toBeTruthy();
  emit({ event: 'wake_stop', id: 'old' });
  emit({ event: 'wake_question', id, text: 'stop.' });
  emit({ event: 'wake_stop', id });
  await voice.update({ wakeWord: false });
  emit({ event: 'wake_question', id, text: 'Cancel' });
  expect(island.filter((e) => e.kind === 'wakeStop')).toHaveLength(2);
  expect(island.filter((e) => e.kind === 'wake')).toHaveLength(0);
  voice.dispose();
});

it('cancels queued speech between sentences when a shortcut dictates into a chat', async () => {
  const { voice, view, island, focused } = await setup({ enabled: true });
  await voice.start();
  await voice.update({ speakAnswers: true });
  view.target = true;
  voice.press();
  expect(focused).toEqual([{ kind: 'press' }]);
  expect(island).toEqual([{ kind: 'speechInterrupted' }]);
  voice.dispose();
});

it('reloads the model and rearms wake after an unexpected helper exit', async () => {
  const { voice, helper, published } = await setup();
  await voice.turnOn();
  await voice.update({ wakeWord: true });
  published.length = 0;
  helper.kill();
  await vi.waitFor(() => expect(published.at(-1)?.wakeState).toBe('ready'), { timeout: 3000 });
  voice.dispose();
});

it('limits conversational follow-ups to an opted-in listener and ends them on request', async () => {
  const { voice, emit, island, helper } = await setup();
  const send = vi.spyOn(helper, 'send');
  await voice.turnOn();
  await voice.update({ wakeWord: true, handsFree: true, conversation: true });
  const id = send.mock.calls.find(([m]) => m.op === 'wake')?.[1];
  voice.follow();
  expect(send).toHaveBeenCalledWith({ op: 'follow', conversation: true });
  emit({ event: 'wake_question', id, conversation: true, text: 'And tomorrow?' });
  expect(island).toContainEqual({
    kind: 'wake',
    conversation: true,
    handsFree: true,
    text: 'And tomorrow?',
  });
  voice.follow(false);
  expect(send).toHaveBeenCalledWith({ op: 'follow', conversation: false });
  voice.follow();
  emit({ event: 'wake_question', id, conversation: true, text: 'End conversation.' });
  expect(island).toContainEqual({ kind: 'wakeStop' });
  await voice.update({ handsFree: false });
  expect((await voice.status()).settings.conversation).toBe(false);
  emit({ event: 'wake_question', id, conversation: true, text: 'Ignored' });
  expect(island.filter((e) => e.kind === 'wake')).toHaveLength(1);
  voice.dispose();
});
