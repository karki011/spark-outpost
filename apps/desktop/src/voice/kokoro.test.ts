import { VOICE_DEFAULT_SETTINGS } from '@spark-outpost/contracts';
import { expect, it, vi } from 'vitest';
import { setup } from './voice-test-fixture.ts';
import { createOutput } from './output.ts';
import { chunks, wave } from './kokoro-audio.ts';

async function outputFixture() {
  const { helper } = await setup();
  const send = vi.spyOn(helper, 'send');
  const sendTo = vi.fn();
  const renderKokoro = vi.fn().mockResolvedValue('pcm');
  const renderSpeech = vi.fn();
  const off = () => false;
  const output = createOutput(
    {
      helper,
      sendTo,
      renderKokoro,
      renderSpeech,
      locked: off,
      meetingRecording: off,
      voiceOver: off,
    },
    () => ({ ...VOICE_DEFAULT_SETTINGS, enabled: true, speakAnswers: true, kokoro: 'heart' }),
    off,
  );
  return { output, send, sendTo, renderKokoro, renderSpeech };
}
it('buffers only one sentence ahead and reports completion once', async () => {
  const { output, send, sendTo, renderKokoro } = await outputFixture();
  const id = output.speak(2, 'Hello. Good morning. Welcome back.')!;
  await vi.waitFor(() => expect(renderKokoro).toHaveBeenCalledTimes(2));
  expect(send).toHaveBeenCalledTimes(1);
  for (const text of ['Good morning.', 'Welcome back.']) {
    output.route({ event: 'spoken', id });
    await vi.waitFor(() =>
      expect(send).toHaveBeenLastCalledWith(
        expect.objectContaining({ text, voice: 'wav:pcm' }),
        id,
      ),
    );
    expect(sendTo).not.toHaveBeenCalled();
  }
  output.route({ event: 'spoken', id });
  expect(sendTo).toHaveBeenCalledExactlyOnceWith(2, { kind: 'spoken', id, interrupted: false });
});
it('falls back locally for only the unread portion', async () => {
  const { output, send, renderKokoro, renderSpeech } = await outputFixture();
  renderKokoro.mockResolvedValueOnce('ok').mockRejectedValueOnce(Error('failed'));
  const id = output.speak(2, 'Hello. Welcome back.')!;
  await vi.waitFor(() => expect(send).toHaveBeenCalledOnce());
  output.route({ event: 'spoken', id });
  await vi.waitFor(() =>
    expect(send).toHaveBeenLastCalledWith({ op: 'speak', text: 'Welcome back.' }, id),
  );
  expect(renderSpeech).not.toHaveBeenCalled();
});
it('drops a cancelled preview even if synthesis resolves later', async () => {
  const { output, send } = await outputFixture();
  const done = vi.fn();
  output.speak(3, 'Test', 'michael', done);
  output.hush();
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(send).toHaveBeenCalledExactlyOnceWith({ op: 'hush' });
  expect(done).toHaveBeenCalledExactlyOnceWith(false);
});
it('encodes 24 kHz mono and keeps normal chunks bounded', () => {
  const data = wave(new Float32Array([-2, 0, 2]));
  expect(data.readUInt32LE(24)).toBe(24000);
  expect(data.readUInt32LE(40)).toBe(6);
  expect(data.readInt16LE(48)).toBe(32767);
  expect(chunks('word '.repeat(200)).every((s) => s.length <= 180)).toBe(true);
});
