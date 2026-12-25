import { randomUUID } from 'node:crypto';
import type { VoiceSettings, VoiceHelperMessage } from '@spark-outpost/contracts';
import type { VoiceEffects } from './voice-effects.ts';

export function createOutput(
  effects: Pick<
    VoiceEffects,
    'sendTo' | 'helper' | 'renderSpeech' | 'meetingRecording' | 'locked' | 'voiceOver'
  >,
  settings: () => VoiceSettings,
  busy: () => boolean,
) {
  let current: { id: string; owner: number; abort: AbortController } | null = null;
  function finish(interrupted: boolean) {
    if (!current) return;
    const { owner, id, abort } = current;
    current = null;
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
      if (['spoken', 'interrupted', 'error'].includes(message.event))
        finish(message.event !== 'spoken');
    },
    speak(owner: number, text: unknown) {
      const prefs = settings();
      if (
        !prefs.enabled ||
        !prefs.speakAnswers ||
        effects.voiceOver() ||
        busy() ||
        effects.locked() ||
        effects.meetingRecording()
      )
        return null;
      if (typeof text !== 'string' || !text.trim()) return null;
      hush();
      const id = randomUUID();
      const abort = new AbortController();
      current = { owner, id, abort };
      const line = text.slice(0, 4000);
      const play = (audio?: string) => {
        if (current?.id !== id) return;
        if (effects.locked() || effects.meetingRecording() || busy() || effects.voiceOver())
          return finish(true);
        effects.helper.send(
          { op: 'speak', text: line, ...(audio && { voice: 'mp3:' + audio }) },
          id,
        );
      };
      if (prefs.elevenLabs && effects.renderSpeech) {
        void effects.renderSpeech(line, prefs.voiceId, abort.signal).then(play, () => play());
      } else play();
      return id;
    },
  };
}
