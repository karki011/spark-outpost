import type { DesktopSpeech } from '../voice/speech-bridge.ts';
import { plainLine } from './plain-line.ts';

const LIMIT = 4000;

function spokenText(markdown: string, final: boolean) {
  const prose = markdown.replace(/(```|~~~)[\s\S]*?(?:\1|$)/g, ' ');
  const line = plainLine(final ? prose : prose.replace(/\[[^\]]*(?:\]\([^)]*)?$/, ''));
  if (final) return line.slice(0, LIMIT);
  const sentences = line.slice(0, LIMIT).match(/^.*[.!?。！？]["'”’)]?(?=\s)/u);
  return sentences?.[0] ?? '';
}

export function createSpokenAnswer(
  speech: Pick<DesktopSpeech, 'speak' | 'hush'>,
  finish: (outcome: 'played' | 'silent' | 'interrupted') => void,
) {
  let sent = '';
  let ready = '';
  let final = false;
  let stopped = false;
  let pending = false;
  let playing: string | null = null;
  let silent = false;

  function cancel(hush = true) {
    if (stopped) return;
    stopped = true;
    if (hush && (pending || playing)) void speech.hush();
    finish('interrupted');
  }

  function advance() {
    if (pending || playing || stopped) return;
    const next = ready.slice(sent.length).trim();
    if (!next || silent) {
      if (final) {
        stopped = true;
        finish(silent || !sent ? 'silent' : 'played');
      }
      return;
    }
    pending = true;
    const first = !sent;
    sent = ready;
    void speech.speak(next).then(
      (id) => {
        if (stopped) return;
        pending = false;
        if (!id && !first) return cancel(false);
        playing = id;
        silent = !id;
        if (silent) advance();
      },
      () => cancel(false),
    );
  }

  return {
    cancel,
    update(markdown: string, complete = false) {
      if (final || stopped) return;
      final = complete;
      ready = spokenText(markdown, final);
      if (!ready.startsWith(sent)) return cancel();
      advance();
    },
    spoken(id: string, interrupted: boolean) {
      if (stopped || playing !== id) return;
      playing = null;
      if (interrupted) cancel(false);
      else advance();
    },
  };
}
