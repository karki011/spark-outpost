import { directBundleId } from './pilot-apps.ts';

export function isWindowClose(command: string | null) {
  return command === 'window:close' || !!command?.startsWith('window:close:');
}

const small =
  'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(
    ' ',
  );
const tens = 'twenty thirty forty fifty sixty seventy eighty ninety'.split(' ');

function percentage(text: string) {
  if (/^(100|[1-9]?\d)$/.test(text)) return text;
  if (text === 'one hundred') return '100';
  const n = small.indexOf(text);
  if (n >= 0) return String(n);
  const words = text.split(/[ -]/);
  const base = tens.indexOf(words[0]!);
  if (base < 0 || words.length > 2) return null;
  const unit = words[1] === undefined ? 0 : small.indexOf(words[1]);
  if (unit < 0 || unit > 9 || (unit === 0 && words.length > 1)) return null;
  return String((base + 2) * 10 + unit);
}

export function quickCommand(text: string): string | null {
  if (typeof text !== 'string' || text.length > 100 || /\p{C}/u.test(text)) return null;
  const spoken = text
    .trim()
    .toLowerCase()
    .replace(/ +/g, ' ')
    .replace(/[.!?]$/, '')
    .replace(/^please /, '')
    .replace(/,? please$/, '');
  if (
    /^(?:what(?: is|['’]s)|check|read) (?:(?:my|the) )?(?:output |system )?volume(?: level)?$/.test(
      spoken,
    )
  )
    return 'volume:read';
  const volume =
    /^(?:set |change )?(?:(?:the|my) )?(?:output |system )?volume (?:to )?(\d{1,3}|[a-z]+(?:[ -][a-z]+)?)(?: ?%| percent)?$/.exec(
      spoken,
    );
  const value = volume && percentage(volume[1]!.replace(/ percent$/, ''));
  if (value) return 'volume:' + value;
  const adjust =
    /^(?:turn )?(?:(?:the|my) )?volume (up|down)$/.exec(spoken) ??
    /^turn (up|down) (?:the |my )?volume$/.exec(spoken);
  if (adjust) return 'volume:' + adjust[1];
  if (/^(?:raise|lower) (?:the |my )?volume$/.test(spoken))
    return spoken.startsWith('raise') ? 'volume:up' : 'volume:down';
  const mute = /^(mute|unmute) (?:the |my )?(?:sound|volume|speakers|mac|output)$/.exec(spoken);
  if (mute) return 'volume:' + mute[1];
  const music = /^(pause|resume|play) (?:the |my )?(?:apple )?music$/.exec(spoken);
  if (music) return music[1] === 'pause' ? 'music:pause' : 'music:resume';
  const track =
    /^(?:play |skip to )?(?:the )?(next|previous) (?:song|track)(?: in (?:apple )?music)?$/.exec(
      spoken,
    );
  if (track) return 'music:' + track[1];
  const action =
    /^(?:(?:could|can|would) you (?:please )?)?(close|zoom) (?:the |this |my )?(?:active |current |focused )?window$/.exec(
      spoken,
    );
  if (action) return 'window:' + action[1]!;
  const close =
    /^(?:(?:could|can|would) you (?:please )?)?close (?:the |my )?([a-z0-9]+(?: [a-z0-9]+){0,3}?)(?:['’]s)?(?: app| application)?(?: window)?(?: for me)?$/.exec(
      spoken,
    );
  const target = close?.[1];
  if (
    target &&
    !/\b(?:all|other|another|every|this|that|these|those|and|then|or|except|tab|tabs|windows?|app|application|chats?|sessions?|tickets?|issues?|prs?|pull requests?|projects?|camps?|file|document|it|not|please)\b/.test(
      target,
    )
  ) {
    const bundle = directBundleId(target);
    return 'window:close:' + (bundle ?? 'name:' + target);
  }
  if (/^hide (?:the |this |my )?(?:active |current )?app(?:lication)?$/.test(spoken))
    return 'window:hide';
  if (
    /^(?:enter|go|go into) full[ -]?screen(?: mode)?$|^make (?:this|the) window full[ -]?screen$/.test(
      spoken,
    )
  )
    return 'window:fullscreen';
  if (/^(?:leave|exit) full[ -]?screen(?: mode)?$/.test(spoken)) return 'window:exit-fullscreen';
  const window =
    /^(minimize|minimise|center|centre) (?:the |this |my )?(?:active |current )?window$/.exec(
      spoken,
    );
  if (window) return window[1]!.startsWith('min') ? 'window:minimize' : 'window:center';
  const move =
    /^move (?:the |this |my )?(?:active |current )?window (?:to (?:the )?)?(left|right|top|bottom|center|(?:next|other) (?:screen|display|monitor))$/.exec(
      spoken,
    );
  return move ? 'window:' + (move[1]!.includes(' ') ? 'next' : move[1]) : null;
}
