import { memoryLineKey } from '@spark-outpost/contracts';

const ONE_TIME =
  /\b(?:this time|this once|just once|just this once|for now|for today|today only|only today|for this (?:one|task|change|pr|pull request|branch|ticket))\b/iu;

export function oneTimeRequest(text: string): boolean {
  return ONE_TIME.test(text);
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

export function opposes(one: string, other: string): boolean {
  if (refuses(one) === refuses(other)) return false;
  const about = subject(one);
  return about !== '' && about === subject(other);
}
