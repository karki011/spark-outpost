import {
  aboutMeRows,
  campSectionFor,
  memoryLineKey,
  memoryLineProblem,
  type CampSection,
} from '@spark-outpost/contracts';
import { lineProblemWords } from '../memory-words.ts';

export interface AddDraft {
  text: string;
  sections: Record<string, CampSection>;
  operations: Record<string, string>;
  problems: Record<string, string>;
  error: string | null;
}

export const EMPTY_DRAFT: AddDraft = {
  text: '',
  sections: {},
  operations: {},
  problems: {},
  error: null,
};

export interface TypedLine {
  key: string;
  text: string;
  section: CampSection;
  problem: string | null;
  blocked: boolean;
  tooLong: boolean;
}

function own<Value>(values: Record<string, Value>, key: string): Value | null {
  return Object.hasOwn(values, key) ? (values[key] ?? null) : null;
}

export function typedLines(draft: AddDraft): TypedLine[] {
  const byKey = new Map(aboutMeRows(draft.text).map((row) => [memoryLineKey(row), row]));
  return [...byKey].map(([key, text]) => {
    const problem = memoryLineProblem(text);
    return {
      key,
      text,
      section: own(draft.sections, key) ?? campSectionFor(text),
      problem: problem ? lineProblemWords(problem) : own(draft.problems, key),
      blocked: problem !== null,
      tooLong: problem === 'too_long',
    };
  });
}

function replaceRow(text: string, key: string, next: readonly string[]): string {
  return text
    .split(/\r?\n/)
    .flatMap((row) => {
      const [content] = aboutMeRows(row);
      return content !== undefined && memoryLineKey(content) === key ? next : [row];
    })
    .join('\n');
}

export function withoutLine(draft: AddDraft, key: string): AddDraft | null {
  const text = replaceRow(draft.text, key, []);
  return text.trim() === '' ? null : { ...draft, text };
}

function packed(pieces: readonly string[], max: number): string[] {
  const parts: string[] = [];
  for (const piece of pieces) {
    const last = parts.at(-1);
    if (last !== undefined && last.length + 1 + piece.length <= max) {
      parts[parts.length - 1] = `${last} ${piece}`;
    } else {
      parts.push(piece);
    }
  }
  return parts;
}

function cutBefore(word: string, max: number): number {
  let end = max;
  while (end > 1 && aboutMeRows(word.slice(end)).length === 0) end -= 1;
  return end > 1 && /[\uD800-\uDBFF]/.test(word[end - 1]!) ? end - 1 : end;
}

function chopped(word: string, max: number): string[] {
  const pieces: string[] = [];
  let rest = word;
  while (rest.length > max) {
    const end = cutBefore(rest, max);
    pieces.push(rest.slice(0, end));
    rest = rest.slice(end);
  }
  return [...pieces, rest];
}

export function splitText(text: string, max: number): string[] {
  const sentences = text.split(/(?<=[.!?;])\s+/);
  const pieces = sentences.flatMap((sentence) =>
    sentence.length <= max
      ? [sentence]
      : packed(
          sentence.split(/\s+/).flatMap((word) => chopped(word, max)),
          max,
        ),
  );
  return packed(pieces, max);
}

const letters = (text: string) => text.replace(/\s+/g, '');

export function canSplit(text: string, max: number): boolean {
  const read = splitText(text, max).flatMap((part) => aboutMeRows(part));
  return letters(read.join('')) === letters(text);
}

export function withSplitLine(draft: AddDraft, line: TypedLine, max: number): AddDraft {
  if (!canSplit(line.text, max)) return draft;
  const parts = splitText(line.text, max);
  const read = parts.flatMap((part) => aboutMeRows(part));
  const others = new Set(typedLines(draft).map((typed) => typed.key));
  const chosen = read
    .map(memoryLineKey)
    .filter((key) => !others.has(key))
    .map((key) => [key, line.section]);
  const sections = Object.fromEntries([...Object.entries(draft.sections), ...chosen]);
  return { ...draft, sections, text: replaceRow(draft.text, line.key, parts) };
}
