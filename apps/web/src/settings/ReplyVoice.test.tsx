// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { VOICE_DEFAULT_SETTINGS, type VoiceStatus } from '@spark-outpost/contracts';
import { ReplyVoice, VoiceService } from './ReplyVoice.tsx';

const { update, take, read, kokoro } = vi.hoisted(() => ({
  update: vi.fn(),
  kokoro: vi.fn(),
  take: vi.fn(),
  read: vi.fn(),
}));
vi.mock('../voice/speech-bridge.ts', () => ({
  desktopSpeech: () => ({ update, kokoro }),
  useSpeechStatusState: () => [read(), take],
}));
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

const local: VoiceStatus = {
  supported: true,
  helper: 'ready',
  settings: { ...VOICE_DEFAULT_SETTINGS, enabled: true, speakAnswers: true },
  mic: 'granted',
  inputMonitoring: false,
  accessibility: false,
  fnSetting: 'emoji',
  fnActive: false,
  fnTaken: false,
  shortcutFailed: false,
  model: 'ready',
  models: { 'parakeet-v3': { state: 'ready', progress: null, problem: null } },
  language: 'en',
};
const cloud = {
  ...local,
  cloudConfigured: true,
  settings: { ...local.settings, elevenLabs: true, voiceId: 'my-voice' },
};
const button = (name: string) => screen.getByRole('button', { name });
const key = () => screen.getByLabelText<HTMLInputElement>('ElevenLabs API key');

it('shows local settings only on supported hosts and never enables listening on connect', async () => {
  const view = render(<VoiceService />);
  expect(view.container.textContent).toBe('');
  read.mockReturnValue({ ...local, settings: VOICE_DEFAULT_SETTINGS });
  view.rerender(<VoiceService />);
  fireEvent.click(button('ElevenLabs, Connect'));
  expect(screen.getByText(/Turn on Voice and Speak answers/)).toBeTruthy();
  expect(document.activeElement).toBe(key());
  fireEvent.change(key(), { target: { value: ' sample-only-key ' } });
  fireEvent.change(screen.getByLabelText('ElevenLabs voice ID'), { target: { value: 'my-voice' } });
  update.mockResolvedValue(cloud);
  fireEvent.click(button('Save and enable'));
  await waitFor(() => expect(take).toHaveBeenCalledWith(cloud));
  expect(update).toHaveBeenCalledWith({
    elevenLabs: true,
    voiceId: 'my-voice',
    apiKey: 'sample-only-key',
  });
  expect(document.activeElement).toBe(button('ElevenLabs, Connect'));
});
it('keeps the existing key on voice changes and only deletes it on Forget key', async () => {
  render(<ReplyVoice status={cloud} take={take} />);
  update.mockResolvedValue(cloud);
  for (const [action, patch] of [
    ['Save and enable', { elevenLabs: true, voiceId: 'my-voice' }],
    ['Use Mac voice', { elevenLabs: false }],
    ['Forget key', { elevenLabs: false, apiKey: '' }],
  ] as const) {
    fireEvent.click(button('Reply voice, ElevenLabs'));
    expect(key().value).toBe('');
    fireEvent.click(button(action));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(update).toHaveBeenLastCalledWith(patch);
  }
});
it('clears a rejected replacement, reports failure and lets Escape restore focus', async () => {
  render(<ReplyVoice status={cloud} take={take} />);
  const open = button('Reply voice, ElevenLabs');
  fireEvent.click(open);
  fireEvent.change(key(), { target: { value: 'sample-only-key' } });
  update.mockResolvedValue(null);
  fireEvent.click(button('Save and enable'));
  await screen.findByRole('alert');
  expect(key().value).toBe('');
  expect(take).not.toHaveBeenCalled();
  fireEvent.keyDown(key(), { key: 'Escape' });
  expect(document.activeElement).toBe(open);
});
it('downloads and previews locally before switching from cloud without deleting the key', async () => {
  kokoro.mockResolvedValueOnce(false).mockResolvedValue(true);
  update.mockResolvedValue(local);
  render(<ReplyVoice status={{ ...cloud, kokoroAvailable: true }} take={take} />);
  fireEvent.click(button('Reply voice, ElevenLabs'));
  fireEvent.click(button('Download · 93 MB'));
  fireEvent.click(await screen.findByRole('button', { name: 'Preview Heart' }));
  await screen.findByRole('button', { name: 'Preview Heart' });
  expect(kokoro.mock.calls).toEqual([['status'], ['install'], ['heart']]);
  fireEvent.click(button('Use Heart'));
  await waitFor(() => expect(update).toHaveBeenCalledWith({ elevenLabs: false, kokoro: 'heart' }));
});
