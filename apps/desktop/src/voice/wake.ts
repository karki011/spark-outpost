import { randomUUID } from 'node:crypto';
import {
  directAppCommand,
  pilotInstruction,
  pilotCandidate,
  refersToApp,
} from '@spark-outpost/contracts';
import type { VoiceHelperMessage, VoiceSettings, VoiceStatus } from '@spark-outpost/contracts';
import type { VoiceEffects } from './voice-effects.ts';

export function createWake(
  effects: VoiceEffects,
  settings: () => VoiceSettings,
  ready: () => boolean,
  publish: () => void,
  stopSpeech: () => void,
  credentials: () => { speakerModel: string; speakerProfile: number[] } | null,
) {
  let session: string | null = null;
  let state: NonNullable<VoiceStatus['wakeState']> = 'off';
  let timer: ReturnType<typeof setTimeout> | undefined;
  let suspended = false;
  let disposed = false;
  const allowed = () =>
    !disposed &&
    !suspended &&
    !effects.locked() &&
    settings().enabled &&
    settings().wakeWord &&
    effects.islandAvailable?.() !== false &&
    effects.micStatus() === 'granted';
  function glow(active: boolean, duration = 8000) {
    clearTimeout(timer);
    timer = undefined;
    effects.sendIsland({ kind: 'glow', active });
    if (active) timer = setTimeout(() => glow(false), duration);
  }
  function quiet() {
    if (session) effects.helper.send({ op: 'quiet' });
    if (timer) {
      glow(false);
      timer = undefined;
    }
  }
  function interrupt() {
    effects.sendIsland({ kind: 'wakeStop' });
    stopSpeech();
    quiet();
  }
  function stop() {
    if (session) {
      quiet();
      effects.helper.send({ op: 'disarm' });
      session = null;
    }
    if (state !== 'off') {
      state = 'off';
      publish();
    }
  }
  function sync() {
    if (!allowed() || !ready() || effects.meetingRecording()) return stop();
    if (session) return;
    const profile = settings().verifySpeaker ? credentials() : null;
    if (settings().verifySpeaker && !profile) {
      state = 'unavailable';
      publish();
      return;
    }
    const file = effects.allowFileInput && effects.wakeFile;
    const name = settings().wakeName;
    session = randomUUID();
    effects.helper.send(
      {
        op: 'wake',
        language: effects.language,
        ...(name && { wakeName: name }),
        ...profile,
        ...(file && { file }),
      },
      session,
    );
  }
  function follow(allowConversation = true) {
    if (session && allowed() && settings().handsFree) {
      const conversation = allowConversation && settings().conversation === true;
      effects.helper.send({ op: 'follow', conversation });
      glow(true, conversation ? 20000 : 8000);
    }
  }
  function route(message: VoiceHelperMessage) {
    if (message.id !== session && message.event !== 'meeting_line') return;
    if (!session && message.event !== 'meeting_line') return;
    if (!allowed()) return;
    if (
      message.event === 'meeting_line' &&
      message.source === 'you' &&
      effects.meetingRecording() &&
      settings().meetingWake &&
      !settings().verifySpeaker
    ) {
      const name = settings().wakeName;
      const line = message.text.normalize();
      const spark = /^\s*(?:hey[\s,]+)?spark[\s,.:!?—-]+/i.exec(line);
      const custom =
        name &&
        new RegExp(
          String.raw`^\s*hey[\s,]+${name.normalize().split(' ').join('\\s+')}[\s,.:!?—-]+`,
          'iu',
        ).exec(line);
      const prefix = spark ?? custom;
      const text = prefix && line.slice(prefix[0].length).trim();
      if (text) effects.sendIsland({ kind: 'wake', meetingId: message.id, text, handsFree: false });
      return;
    }
    if (!session || session !== message.id || effects.meetingRecording()) return;
    switch (message.event) {
      case 'armed':
        if (state !== 'ready') {
          state = 'ready';
          publish();
        }
        if (timer) glow(false);
        break;
      case 'error':
        if (timer) glow(false);
        session = null;
        state = 'unavailable';
        publish();
        break;
      case 'voice_rejected':
        glow(false);
        effects.sendIsland({ kind: 'speakerRejected' });
        break;
      case 'waking':
        glow(true);
        break;
      case 'wake_stop':
        interrupt();
        break;
      case 'wake_question': {
        glow(false);
        if (message.conversation && (!settings().handsFree || !settings().conversation)) return;
        if (
          /^(?:stop|cancel|wait|never ?mind|that's all|that’s all|end conversation|stop listening|pause listening)[.!?]*$/i.test(
            message.text.trim(),
          )
        ) {
          return interrupt();
        }
        const instruction = pilotInstruction(message.text) ?? message.text;
        effects.sendIsland({
          kind: 'wake',
          ...(message.suggestion && !message.conversation && { suggestion: message.suggestion }),
          ...((((message.addressed || message.afterWake) && !settings().verifySpeaker) ||
            (message.afterWake && settings().verifySpeaker && !effects.allowFileInput)) &&
            !message.conversation &&
            !effects.meetingRecording() &&
            (directAppCommand(message.text) ||
              pilotCandidate(instruction)?.intent === 'open_app' ||
              refersToApp(instruction)) && { directOpen: true as const }),
          ...(message.verifiedAddressed &&
            settings().verifySpeaker &&
            !message.conversation &&
            !effects.allowFileInput &&
            !effects.meetingRecording() && { verifiedAddressed: true as const }),
          ...(message.conversation && { conversation: true }),
          text: message.text,
          handsFree: settings().handsFree === true,
        });
        break;
      }
    }
  }
  return {
    sync,
    stop,
    route,
    quiet,
    follow,
    state: () => state,
    pause() {
      suspended = true;
      stop();
    },
    resume() {
      suspended = false;
      sync();
    },
    exit() {
      session = null;
      if (timer) glow(false);
      state = 'off';
    },
    dispose() {
      disposed = true;
      clearTimeout(timer);
    },
  };
}
