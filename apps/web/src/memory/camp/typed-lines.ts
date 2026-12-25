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
  tooLong: boolean;
}

export function typedLines(draft: AddDraft): TypedLine[] {
  const byKey = new Map(aboutMeRows(draft.text).map((row) => [memoryLineKey(row), row]));
  return [...byKey].map(([key, text]) => {
    const problem = memoryLineProblem(text);
    return {
      key,
      text,
      section: draft.sections[key] ?? campSectionFor(text),
      problem: problem ? lineProblemWords(problem) : (draft.problems[key] ?? null),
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

export function splitText(text: string, max: number): string[] {
  const sentences = text.split(/(?<=[.!?;])\s+/);
  const pieces = sentences.flatMap((sentence) =>
    sentence.length <= max ? [sentence] : packed(sentence.split(/\s+/), max),
  );
  return packed(pieces, max);
}

export function withSplitLine(draft: AddDraft, line: TypedLine, max: number): AddDraft {
  const parts = splitText(line.text, max);
  const sections = { ...draft.sections };
  for (const part of parts) sections[memoryLineKey(part)] = line.section;
  return { ...draft, sections, text: replaceRow(draft.text, line.key, parts) };
}
