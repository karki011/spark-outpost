import { quickCommand } from './quick-command.ts';
export { quickCommand, isWindowClose } from './quick-command.ts';
import { pastedSecretKinds } from './secrets.ts';

export interface PilotSearch {
  browser: 'Chrome' | 'Safari';
  query: string;
}

export function parsePilotSearch(text: string): PilotSearch | null {
  if (typeof text !== 'string' || text.length > 300 || /[\p{C}]/u.test(text)) return null;
  const spoken = text
    .trim()
    .replace(/ +/g, ' ')
    .replace(/[.?!]$/, '');
  const match =
    /^(?:please )?(?:open|launch|in) ((?:google )?chrome|safari)[,.]? (?:and )?(?:(?:go to|open) you ?tube[,.]? (?:and )?search for|search (?:on )?you ?tube for) (.+)$/i.exec(
      spoken,
    );
  if (!match) return null;
  const query = match[2]!;
  if (
    query.length > 140 ||
    !/^[\p{L}\p{N}][\p{L}\p{M}\p{N} '’&+-]*$/u.test(query) ||
    pastedSecretKinds(query).length ||
    /\b(?:then|instead|cancel|actually|and (?:play|open|click|post|send|like|subscribe|share))\b/i.test(
      query,
    )
  )
    return null;
  return { browser: match[1]!.toLowerCase() === 'safari' ? 'Safari' : 'Chrome', query };
}

export function pilotCloseTab(text: string): string | null {
  if (typeof text !== 'string' || text.length > 120 || /[\p{C}]/u.test(text)) return null;
  const match =
    /^(?:please )?close (?:the |my |this )?(?:(?:current|active|selected) )?(?:(.+) tab|tab(?: in (.+))?)[.!?]?$/i.exec(
      text
        .trim()
        .replace(/ +/g, ' ')
        .replace(/[.!?]$/, '')
        .replace(/^(close (?:the )?(?:current |active |selected )?tab) and brave$/i, '$1 in Brave'),
    );
  if (!match) return null;
  const name = match[1] ?? match[2] ?? 'browser';
  if (
    !/^[\p{L}\p{N}][\p{L}\p{N} .+-]{0,63}$/u.test(name) ||
    /\b(?:all|other|and|then|except|every|last|next|previous|first|second|third)\b/i.test(name)
  )
    return null;
  return /^google chrome$/i.test(name) ? 'Chrome' : name;
}

export function pilotInstruction(text: string): string | null {
  const match =
    /^(?:(?:hey\s+)?spark[,.:!]?\s+)?(?:please\s+)?pilot\s+mode(?=$|[\s,.:!?-])[\s,.:!?-]*/i.exec(
      text.trim(),
    );
  return match ? text.trim().slice(match[0].length) : null;
}

export function pilotCorrection(text: string): string | null {
  const spoken = text.trim().replace(/^(?:hey\s+)?spark[,.:!]?\s+/i, '');
  if (/^(?:never\s*mind|cancel that|stop pilot|forget it|stop|cancel|wait)[.!?]*$/i.test(spoken))
    return '';
  if (
    quickCommand(spoken) ||
    pilotCloseTab(spoken) ||
    parsePilotSearch(spoken) ||
    pilotPosition(spoken)
  )
    return spoken;
  const task = pilotInstruction(spoken);
  if (task !== null) return task || null;
  const change =
    /^(?:actually|instead|(?:no[, ]+)?i meant(?!\s+to\b)|change that to|change of plans|scratch that|i changed my mind|no[, ]+instead|stop[, ]+instead)[\s,.:!?—-]+(.+)$/i.exec(
      spoken,
    );
  if (!change) return null;
  const next = change[1]!.trim();
  if (/^(?:never\s*mind|stop|cancel|cancel that|forget it)[.!?]*$/i.test(next)) return '';
  return pilotInstruction(next) ?? next;
}

const ordinals = ['first', 'second', 'third', 'fourth', 'fifth'];

export function pilotPosition(text: string): number | null {
  const match =
    /^play (?:the )?(?:(first|second|third|fourth|fifth|1st|2nd|3rd|4th|5th) (?:one|result|video)|(?:video |result )?(?:number )?([1-5]|one|two|three|four|five))[.!?]?$/i.exec(
      text.trim().toLowerCase(),
    );
  if (!match) return null;
  const word = match[1] ?? match[2]!;
  if (/^\d/.test(word)) return Number(word[0]);
  return (match[1] ? ordinals : ['one', 'two', 'three', 'four', 'five']).indexOf(word) + 1;
}
