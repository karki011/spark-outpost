import type { DesktopSpeech } from '../voice/speech-bridge.ts';
import { plainLine, withoutGuideInk } from './plain-line.ts';

const LIMIT = 4000;

function stableInline(prose: string) {
  const text = prose.replace(/\[[^\]]*(?:\]\([^)]*)?$/, '');
  const start = text.lastIndexOf('\n') + 1;
  const line = text.slice(start);
  const listMarker = /^\s{0,3}\*\s/.exec(line);
  const open = new Map<string, number>();
  for (const match of line.matchAll(/\*+|_+|~~|\x60+/g)) {
    const marker = match[0];
    if (
      marker.startsWith('_') &&
      /[\p{L}\p{N}]$/u.test(line.slice(0, match.index)) &&
      /^[\p{L}\p{N}]/u.test(line.slice(match.index + marker.length))
    )
      continue;
    if (listMarker && match.index < listMarker[0].length) continue;
    if (open.has(marker)) open.delete(marker);
    else open.set(marker, match.index);
  }
  const first = open.values().next();
  return first.done ? text : text.slice(0, start + first.value) + '…';
}

function spokenText(markdown: string, final: boolean) {
  const prose = withoutGuideInk(markdown).replace(/(```|~~~)[\s\S]*?(?:\1|$)/g, ' ');
  const line = plainLine(final ? prose : stableInline(prose));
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
