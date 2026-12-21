import type { Phrase } from '@spark-outpost/contracts';

const PATH_MIN = 3;
const LINE_MIN = 4;

export function lastToken(text: string): string {
  let start = text.length;
  while (start > 0 && !/\s/.test(text.charAt(start - 1))) start--;
  return text.slice(start);
}

export function looksLikePath(token: string): boolean {
  return token.length >= PATH_MIN && !token.startsWith('@') && /[/.]/.test(token);
}

function pathRest(text: string, paths: readonly string[]): string | null {
  const token = lastToken(text);
  if (!looksLikePath(token)) return null;
  const match = paths.find((path) => path.startsWith(token) && path.length > token.length);
  return match ? match.slice(token.length) : null;
}

function phraseRest(text: string, phrases: readonly Phrase[]): string | null {
  const line = text.slice(text.lastIndexOf('\n') + 1).trimStart();
  if (line.length < LINE_MIN) return null;
  const lower = line.toLowerCase();
  const match = phrases.find(
    (phrase) => phrase.text.length > line.length && phrase.text.toLowerCase().startsWith(lower),
  );
  return match ? match.text.slice(line.length) : null;
}

export function suggestRest(
  text: string,
  paths: readonly string[],
  phrases: readonly Phrase[],
): string | null {
  if (text.trim() === '' || text.endsWith('\n')) return null;
  return pathRest(text, paths) ?? phraseRest(text, phrases);
}

export function firstWord(rest: string): string {
  const match = /^\s*[^\s/]+\/?/.exec(rest);
  return match?.[0] ?? rest;
}
