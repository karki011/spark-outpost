import { memoryLineKey } from '@spark-outpost/contracts';

const ONE_TIME =
  /\b(?:this time|this once|this one time|just once|just this once|only this time|for now|for today|today only|only today|right now|for the moment|in this chat|for this (?:one|task|change|pr|pull request|branch|ticket|session|chat|run|commit|bug|issue))\b/iu;

const LASTING =
  /\b(?:remember(?! to\b)|from now on|going forward|every time|each time|whenever)\b/iu;

export function oneTimeRequest(text: string): boolean {
  return ONE_TIME.test(text) && !LASTING.test(text);
}

const ENVIRONMENT = new RegExp(
  [
    '\\b(?:failed|fails) (?:to|here|with|on)\\b',
    '\\bpermission denied\\b',
    '\\bcommand not found\\b',
    '\\bnot installed\\b',
    '\\btimed out\\b',
    '\\brate limited\\b',
    "\\b(?:didn't|didnt|doesn't|doesnt|does not|did not|won't|wont) work\\b",
    '\\bis (?:broken|down|flaky) (?:again|today|right now)\\b',
    '\\bstack trace\\b',
    '\\b(?:ENOENT|EACCES|EPERM|EADDRINUSE|ECONNREFUSED|ECONNRESET|ETIMEDOUT|ENOTFOUND|ERESOLVE|ELIFECYCLE|E404|EINTEGRITY)\\b',
    '\\bnpm ERR!',
    '--legacy-peer-deps\\b',
  ].join('|'),
  'iu',
);

const STANDING_INSTRUCTION =
  /\b(?:if|when|whenever|in case|unless|every time|each time|ask|tell|stop|show|warn|let me know)\b/iu;

const LATER_CLAUSE =
  /[?!.,;:]\s*(?:please\s+)?(?:always|never|ask|tell|stop|show|warn|let me know)\b/iu;
const STANDING_FROM_NOW = /\b(?:from now on|going forward)\b/iu;

function standingInstruction(text: string, failure: RegExpExecArray): boolean {
  if (STANDING_INSTRUCTION.test(text.slice(0, failure.index))) return true;
  if (LATER_CLAUSE.test(text.slice(failure.index + failure[0].length))) return true;
  return STANDING_FROM_NOW.test(text);
}

export function environmentNoise(text: string): boolean {
  const failure = ENVIRONMENT.exec(text);
  if (failure === null) return false;
  return !standingInstruction(text, failure);
}

const NEGATIVE = /\b(?:never|don't|dont|do not|stop|no longer|avoid|without)\b/giu;
const FILLER = /\b(?:always|please|do|i prefer|i want you to|you should|make sure to)\b/giu;

function refuses(text: string): boolean {
  NEGATIVE.lastIndex = 0;
  return NEGATIVE.test(text);
}

function subject(text: string): string {
  return memoryLineKey(text)
    .replace(NEGATIVE, ' ')
    .replace(FILLER, ' ')
    .replace(/\b(\p{L}{3,}?)(?:ing|s)\b/gu, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

export function sameSubject(one: string, other: string): boolean {
  const about = subject(one);
  return about !== '' && about === subject(other);
}

export function opposes(one: string, other: string): boolean {
  return refuses(one) !== refuses(other) && sameSubject(one, other);
}

export interface SavedLine {
  id: string;
  text: string;
}

export function lineToReplace(body: string, lines: readonly SavedLine[]): SavedLine | null {
  const key = memoryLineKey(body);
  return (
    lines.find((line) => memoryLineKey(line.text) !== key && sameSubject(line.text, body)) ?? null
  );
}
