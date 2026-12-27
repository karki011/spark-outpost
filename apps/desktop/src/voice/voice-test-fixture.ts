import { mkdtemp, rm, truncate, writeFile } from 'node:fs/promises';
import { mkdirSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, vi } from 'vitest';
import {
  VOICE_DEFAULT_SETTINGS,
  VOICE_MODELS,
  VOICE_PARAKEET_V3,
  type VoiceEvent,
  type VoiceMicPermission,
  type VoiceStatus,
} from '@spark-outpost/contracts';
import { fakeVoiceHelper } from './fake-helper.ts';
import { startVoiceHelper } from './helper-process.ts';
import { createVoice } from './voice.ts';

const dirs: string[] = [];
afterEach(async () => {
  await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

export async function setup(
  options: { model?: boolean; mic?: VoiceMicPermission; enabled?: boolean } = {},
) {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'voice-'));
  dirs.push(dir);
  if (options.model !== false) {
    mkdirSync(dir, { recursive: true });
    const file = path.join(dir, VOICE_PARAKEET_V3.file);
    await writeFile(file, '');
    await truncate(file, VOICE_PARAKEET_V3.size);
  }
  const sent: { owner: number; event: VoiceEvent }[] = [];
  const island: VoiceEvent[] = [];
  const focused: VoiceEvent[] = [];
  const view = { target: false, meeting: false, island: true, locked: false };
  const registered = new Map<string, () => void>();
  const elsewhere = new Set<string>();
  const saved: unknown[] = [];
  const published: VoiceStatus[] = [];
  let mic: VoiceMicPermission = options.mic ?? 'granted';
  const askMic = vi.fn(async () => {
    mic = 'granted';
    return true;
  });
  let child: ReturnType<typeof fakeVoiceHelper>;
  const helper = startVoiceHelper({
    spawn: () => (child = fakeVoiceHelper()),
    log: () => undefined,
  });
  let registration: string | null = null;
  helper.onMessage((msg) => {
    if (msg.event === 'keys') registration = msg.id;
  });
  const key = (event: 'key_down' | 'key_up' | 'fn_twice', id = registration) => {
    child.stdout.emit('data', Buffer.from(JSON.stringify({ id, event }) + '\n'));
  };
  const effects: Parameters<typeof createVoice>[0] = {
    helper,
    voiceStorage: {
      isEncryptionAvailable: () => true,
      encryptString: (s) => Buffer.from(s),
      decryptString: (b) => b.toString(),
    },
    islandAvailable: () => view.island,
    helperExists: () => true,
    settings: { ...VOICE_DEFAULT_SETTINGS, enabled: options.enabled ?? false },
    save: (settings) => saved.push(settings),
    micStatus: () => mic,
    askMic,
    modelDir: dir,
    models: VOICE_MODELS,
    vadPath: '/vad.bin',
    fetch: vi.fn(async () => new Response('nope', { status: 500 })),
    locked: () => view.locked,
    register: (accelerator, run) => {
      if (elsewhere.has(accelerator)) return false;
      registered.set(accelerator, run);
      return true;
    },
    unregister: (accelerator) => registered.delete(accelerator),
    takenBy: (accelerator) => (accelerator === 'Alt+Space' ? 'Quick chat' : null),
    sendTo: (owner, event) => sent.push({ owner, event }),
    sendIsland: (event) => island.push(event),
    meetingRecording: () => view.meeting,
    sendFocused: (event) => {
      if (!view.target) return false;
      focused.push(event);
      return true;
    },
    voiceOver: () => false,
    language: 'en',
    allowFileInput: false,
    changed: (status) => published.push(status),
    log: () => undefined,
  };
  return {
    effects,
    voice: createVoice(effects),
    askMic,
    emit: (message: unknown) =>
      child.stdout.emit('data', Buffer.from(JSON.stringify(message) + '\n')),
    key,
    registration: () => registration,
    sent,
    island,
    focused,
    view,
    registered,
    elsewhere,
    saved,
    helper,
    dir,
    published,
  };
}
