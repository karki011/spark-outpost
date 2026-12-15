import music from './sound/music.mp3';
import welcome from './sound/welcome.mp3';

export const levels = { master: 'Master', world: 'Footsteps', music: 'Music', voice: 'Voice' };
export type Mix = Record<keyof typeof levels, number> & { greetings: boolean };
const defaults: Mix = { master: 70, world: 85, music: 18, voice: 90, greetings: false };
const key = 'spark.pinewater.mix';

export function readMix(): Mix {
  try {
    const saved = JSON.parse(localStorage.getItem(key) ?? '{}');
    const mix = { ...defaults, greetings: saved?.greetings === true };
    for (const k of Object.keys(levels) as (keyof typeof levels)[]) {
      if (Number.isInteger(saved?.[k]) && saved[k] >= 0 && saved[k] <= 100) mix[k] = saved[k];
    }
    return mix;
  } catch {
    return defaults;
  }
}

export function saveMix(mix: Mix) {
  try {
    localStorage.setItem(key, JSON.stringify(mix));
  } catch {
    return;
  }
}

export function valleySound(onError: () => void) {
  const ac = new AudioContext();
  const master = ac.createGain();
  master.gain.value = 0;
  master.connect(ac.destination);
  const tracks = { world: ac.createGain(), music: ac.createGain(), voice: ac.createGain() };
  for (const gain of Object.values(tracks)) gain.connect(master);
  const controller = new AbortController();
  const decoded = new Map<string, Promise<AudioBuffer>>();
  let currentVoice: AudioBufferSourceNode | null = null;
  let version = 0;
  let nextGreeting = 0;
  let playing = false;
  let score: AudioBufferSourceNode | null = null;

  function fail() {
    if (!controller.signal.aborted) onError();
  }

  function load(url: string) {
    let buffer = decoded.get(url);
    if (!buffer) {
      buffer = fetch(url, { signal: controller.signal })
        .then((response) => response.arrayBuffer())
        .then((bytes) => ac.decodeAudioData(bytes));
      decoded.set(url, buffer);
    }
    return buffer;
  }

  async function startMusic() {
    const buffer = await load(music);
    if (!playing || score) return;
    score = ac.createBufferSource();
    score.buffer = buffer;
    score.loop = true;
    score.connect(tracks.music);
    score.start();
  }

  function silence() {
    version++;
    currentVoice?.stop();
    currentVoice = null;
  }

  async function speak() {
    silence();
    const request = version;
    const buffer = await load(welcome);
    if (!playing || request !== version) return;
    currentVoice = ac.createBufferSource();
    currentVoice.buffer = buffer;
    currentVoice.connect(tracks.voice);
    currentVoice.start();
  }

  function strike(t: number, pitch: number, strength: number) {
    const oscillator = ac.createOscillator();
    oscillator.frequency.setValueAtTime(pitch, t);
    oscillator.frequency.exponentialRampToValueAtTime(pitch / 2, t + 0.13);
    const level = ac.createGain();
    level.gain.setValueAtTime(0, t);
    level.gain.linearRampToValueAtTime(strength, t + 0.006);
    level.gain.exponentialRampToValueAtTime(0.00001, t + 0.15);
    oscillator.connect(level).connect(tracks.world);
    oscillator.start(t);
    oscillator.stop(t + 0.16);
  }

  return {
    update(mix: Mix, active: boolean) {
      playing = active && mix.master > 0;
      const t = ac.currentTime;
      master.gain.setTargetAtTime(mix.master * 0.008, t, 0.02);
      for (const k of ['world', 'music', 'voice'] as const) {
        tracks[k].gain.setTargetAtTime(mix[k] / 100, t, 0.02);
      }
      if (!playing || !mix.voice) silence();
      if (!playing) {
        void ac.suspend().catch(fail);
        return;
      }
      void ac.resume().catch(fail);
      if (mix.music && !score) void startMusic().catch(fail);
    },
    greet(preview = false) {
      if (!playing || (!preview && ac.currentTime < nextGreeting)) return;
      nextGreeting = ac.currentTime + 18;
      void speak().catch(fail);
    },
    step(mounted: boolean) {
      if (!playing) return;
      const t = ac.currentTime;
      const variance = 0.94 + Math.random() * 0.12;
      strike(t, 109 * variance, 0.135);
      if (mounted) {
        strike(t, 345 * variance, 0.11);
        strike(t + 0.086, 143 * variance, 0.1);
        strike(t + 0.088, 378 * variance, 0.08);
      }
    },
    dispose() {
      playing = false;
      controller.abort();
      silence();
      void ac.close();
    },
  };
}
