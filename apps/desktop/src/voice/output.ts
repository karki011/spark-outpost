import { randomUUID } from 'node:crypto';
import { chunks } from './kokoro-audio.ts';
import type { KokoroVoice, VoiceSettings, VoiceHelperMessage } from '@spark-outpost/contracts';
import type { VoiceEffects } from './voice-effects.ts';

export function createOutput(
  effects: Pick<
    VoiceEffects,
    | 'sendTo'
    | 'helper'
    | 'renderSpeech'
    | 'renderKokoro'
    | 'meetingRecording'
    | 'locked'
    | 'voiceOver'
  >,
  settings: () => VoiceSettings,
  busy: () => boolean,
) {
  let current: { id: string; owner: number; abort: AbortController } | null = null;
  let previewDone: ((ok: boolean) => void) | undefined;
  let advance: (() => void) | undefined;
  function finish(interrupted: boolean) {
    if (!current) return;
    const { owner, id, abort } = current;
    current = null;
    advance = undefined;
    previewDone?.(!interrupted);
    previewDone = undefined;
    abort.abort();
    effects.sendTo(owner, { kind: 'spoken', id, interrupted });
  }
  function hush() {
    if (!current) return;
    effects.helper.send({ op: 'hush' });
    finish(true);
  }
  return {
    hush,
    drop(owner: number) {
      if (current?.owner === owner) hush();
    },
    exit: () => finish(true),
    route(message: VoiceHelperMessage) {
      if (!current || message.id !== current.id) return;
      if (message.event === 'spoken' && advance) {
        const next = advance;
        advance = undefined;
        next();
        return;
      }
      if (['spoken', 'interrupted', 'error'].includes(message.event))
        finish(message.event !== 'spoken');
    },
    speak(owner: number, text: unknown, preview?: KokoroVoice, done?: (ok: boolean) => void) {
      const prefs = settings();
      if (
        !prefs.enabled ||
        (!preview && !prefs.speakAnswers) ||
        effects.voiceOver() ||
        busy() ||
        effects.locked() ||
        effects.meetingRecording()
      )
        return null;
      if (typeof text !== 'string' || !text.trim()) return null;
      hush();
      previewDone = done;
      const id = randomUUID();
      const abort = new AbortController();
      current = { owner, id, abort };
      const line = text.slice(0, 4000);
      const play = (audio?: string, part = line, format = 'mp3:') => {
        if (current?.id !== id) return;
        if (effects.locked() || effects.meetingRecording() || busy() || effects.voiceOver())
          return finish(true);
        effects.helper.send(
          { op: 'speak', text: part, ...(audio && { voice: format + audio }) },
          id,
        );
      };
      const local = preview ?? prefs.kokoro;
      const render = effects.renderKokoro;
      if (local && render) {
        const parts = chunks(line);
        const prepare = (part: string) => render(part, local, abort.signal).catch(() => undefined);
        const next = (index: number, ready: Promise<string | undefined>) => {
          void ready.then((audio) => {
            if (current?.id !== id) return;
            if (!audio) {
              if (preview) return finish(true);
              return play(undefined, parts.slice(index).join(' '));
            }
            play(audio, parts[index], 'wav:');
            const part = parts[index + 1];
            if (part && current?.id === id) {
              const ahead = prepare(part);
              advance = () => next(index + 1, ahead);
            }
          });
        };
        next(0, prepare(parts[0]!));
      } else if (prefs.elevenLabs && effects.renderSpeech) {
        void effects.renderSpeech(line, prefs.voiceId, abort.signal).then(play, () => play());
      } else play();
      return id;
    },
  };
}
