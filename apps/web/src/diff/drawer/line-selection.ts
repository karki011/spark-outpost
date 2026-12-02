import type { Text } from '@codemirror/state';

export type DiffSide = 'old' | 'new';

export interface LineSelection {
  side: DiffSide;
  from: number;
  to: number;
  text: string;
}

export interface LineComment {
  where: string;
  text: string;
  note: string;
}

const MAX_LINES = 80;
const MAX_CHARS = 6_000;
const CUT_MARK = '…';

function capped(lines: string[]): string {
  const kept: string[] = [];
  let size = 0;
  for (const line of lines.slice(0, MAX_LINES)) {
    size += line.length + 1;
    if (size > MAX_CHARS) break;
    kept.push(line);
  }
  if (kept.length === lines.length) return kept.join('\n');
  return [...kept, CUT_MARK].join('\n');
}

export function selectedLines(doc: Text, from: number, to: number, side: DiffSide) {
  if (from === to) return null;
  const first = doc.lineAt(Math.min(from, to));
  const end = Math.max(from, to);
  const reached = doc.lineAt(end);
  const last =
    reached.from === end && reached.number > first.number ? reached.number - 1 : reached.number;
  const lines: string[] = [];
  for (let number = first.number; number <= last; number += 1) lines.push(doc.line(number).text);
  if (lines.every((line) => line.trim() === '')) return null;
  const selection: LineSelection = { side, from: first.number, to: last, text: capped(lines) };
  return selection;
}

export function linesLabel(selection: Pick<LineSelection, 'from' | 'to'>): string {
  return selection.from === selection.to
    ? `line ${selection.from}`
    : `lines ${selection.from}–${selection.to}`;
}

export function whereLabel(path: string, selection: Pick<LineSelection, 'side' | 'from' | 'to'>) {
  const lines = linesLabel(selection);
  return selection.side === 'old' ? `${path}, ${lines} before the change` : `${path}, ${lines}`;
}

export function sameSelection(a: LineSelection | null, b: LineSelection | null): boolean {
  if (a === null || b === null) return a === b;
  return a.side === b.side && a.from === b.from && a.to === b.to && a.text === b.text;
}
