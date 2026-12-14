import {
  NOT_A_PREFERENCE,
  aboutMeHeadingLevel,
  aboutMeLineFrom,
  memoryLineText,
} from './about-me.ts';
import { TEAMMATE_NAME_MAX, sparkNameKey } from './teammates.ts';

export interface MemoryAddressee {
  id: string;
  name: string;
}

export interface MemoryNames {
  sparks: readonly MemoryAddressee[];
  assistantName: string | null;
}

export type MemoryCommandRejection = 'unknown_name' | 'several_names' | 'mixed' | 'multiline';

export type ParsedMemoryCommand =
  | { kind: 'spark'; spark: MemoryAddressee; text: string }
  | { kind: 'about_me'; text: string }
  | { kind: 'rejected'; reason: MemoryCommandRejection };

type Addressee = { kind: 'spark'; spark: MemoryAddressee } | { kind: 'about_me' };
type Address = Addressee | { kind: 'several' } | { kind: 'unknown' } | { kind: 'none' };

const CUE = /(?<![\p{L}\p{N}_])(?:please\s+)?remember(?![\p{L}\p{N}_])/giu;
const BODY = new RegExp(`^(?:\\s+that)?\\s+${NOT_A_PREFERENCE}(.+)$`, 'isu');
const BETWEEN_NAMES = /\s*(?:,|&|\band\b)\s*|\s+(?=@)/iu;
const UNKNOWN_NAME_MAX_WORDS = 3;
const SECOND_SENTENCE = /[.!;]\s+\S/u;
const ALSO_DO =
  /\b(?:and|then)\s+(?:(?:then|also|please)\s+)*(?:deploy|push|commit|merge|fix|run|open|create|start|delete|send|install|update|write)\b/iu;

const JOINED_REQUEST = new RegExp(
  [
    '\\band\\s+(?:also|then|please)\\b',
    ',\\s*(?:then|also|please)\\b',
    '\\bthen\\s+also\\b',
    '\\balso\\s+please\\b',
  ].join('|'),
  'iu',
);

function addressKey(name: string): string {
  return sparkNameKey(name.normalize('NFKC').replace(/^@/, ''));
}

function addressee(key: string, names: MemoryNames): Addressee | null {
  if (key === '') return null;
  const spark = names.sparks.find((entry) => addressKey(entry.name) === key);
  if (spark) return { kind: 'spark', spark };
  const assistant = names.assistantName ? addressKey(names.assistantName) : '';
  return assistant === key ? { kind: 'about_me' } : null;
}

function addressOf(prefix: string, names: MemoryNames): Address {
  const typed = prefix.trim();
  if (typed === '') return { kind: 'none' };
  const named = typed.replace(/[,:]$/u, '').trim();
  const one = addressee(addressKey(named), names);
  if (one) return one;
  const parts = named.split(BETWEEN_NAMES).filter((part) => part.trim() !== '');
  if (parts.length > 1 && parts.every((part) => addressee(addressKey(part), names))) {
    return { kind: 'several' };
  }
  const addressed = typed.startsWith('@') || /[,:]$/u.test(typed);
  const short =
    named.length <= TEAMMATE_NAME_MAX + 1 && named.split(/\s+/).length <= UNKNOWN_NAME_MAX_WORDS;
  return addressed && short ? { kind: 'unknown' } : { kind: 'none' };
}

function commandFor(to: Addressee, message: string, body: string): ParsedMemoryCommand | null {
  if (message.endsWith('?')) return null;
  if (/[\r\n]/.test(message)) return { kind: 'rejected', reason: 'multiline' };
  if (SECOND_SENTENCE.test(body) || JOINED_REQUEST.test(body) || ALSO_DO.test(body))
    return { kind: 'rejected', reason: 'mixed' };
  const text = memoryLineText(body);
  if (text === '' || aboutMeHeadingLevel(text) > 0) return null;
  return to.kind === 'spark'
    ? { kind: 'spark', spark: to.spark, text }
    : { kind: 'about_me', text };
}

export function memoryCommandTo(
  raw: string,
  to: MemoryAddressee | 'about_me',
): ParsedMemoryCommand | null {
  const message = raw.trim();
  for (const cue of message.matchAll(CUE)) {
    const body = BODY.exec(message.slice(cue.index + cue[0].length))?.[1];
    if (body === undefined) continue;
    const picked: Addressee =
      to === 'about_me' ? { kind: 'about_me' } : { kind: 'spark', spark: to };
    return commandFor(picked, message, body);
  }
  return null;
}

export function parseMemoryCommand(raw: string, names: MemoryNames): ParsedMemoryCommand | null {
  const message = raw.trim();
  let first: Address | null = null;
  for (const cue of message.matchAll(CUE)) {
    const body = BODY.exec(message.slice(cue.index + cue[0].length))?.[1];
    if (body === undefined) continue;
    const address = addressOf(message.slice(0, cue.index), names);
    first ??= address;
    if (address.kind === 'spark' || address.kind === 'about_me') {
      return commandFor(address, message, body);
    }
  }
  if (first === null || first.kind === 'none' || message.endsWith('?')) return null;
  if (first.kind === 'several') return { kind: 'rejected', reason: 'several_names' };
  return aboutMeLineFrom(message) === null ? { kind: 'rejected', reason: 'unknown_name' } : null;
}
