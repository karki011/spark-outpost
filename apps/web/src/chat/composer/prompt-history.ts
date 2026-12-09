import { pastedSecretKinds } from '@spark-outpost/contracts';

const STORE_KEY = 'spark-outpost.prompt-history';
export const MAX_HISTORY_ENTRIES = 200;
export const MAX_HISTORY_CHARS = 8_000;

type Entry = [chat: string, text: string];

function isEntry(value: unknown): value is Entry {
  return (
    Array.isArray(value) &&
    value.length === 2 &&
    typeof value[0] === 'string' &&
    typeof value[1] === 'string' &&
    value[1] !== ''
  );
}

function readEntries(): Entry[] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(STORE_KEY) ?? '[]');
    return Array.isArray(parsed) ? parsed.filter(isEntry) : [];
  } catch {
    return [];
  }
}

export function recordPrompt(conversationId: string, typed: string): void {
  const text = typed.trim();
  if (!text || text.length > MAX_HISTORY_CHARS || pastedSecretKinds(text).length > 0) return;
  try {
    const others = readEntries().filter(([chat, old]) => chat !== conversationId || old !== text);
    const kept = [...others, [conversationId, text]].slice(-MAX_HISTORY_ENTRIES);
    localStorage.setItem(STORE_KEY, JSON.stringify(kept));
  } catch {
    return;
  }
}

export function promptHistory(conversationId: string): string[] {
  const entries = readEntries();
  const own = entries.filter(([chat]) => chat === conversationId).map(([, text]) => text);
  if (own.length > 0) return own;
  const texts = entries.map(([, text]) => text);
  return texts.filter((text, index) => texts.lastIndexOf(text) === index);
}

export interface HistoryPosition {
  index: number;
}

interface HistoryKey {
  key: 'ArrowUp' | 'ArrowDown';
  draft: string;
  selectionStart: number;
  selectionEnd: number;
  entries: readonly string[];
  position: HistoryPosition | null;
}

interface HistoryStep {
  draft: string;
  position: HistoryPosition | null;
}

function isRecalled(
  draft: string,
  entries: readonly string[],
  position: HistoryPosition | null,
): boolean {
  return position !== null && entries[position.index] === draft;
}

function recall(entries: readonly string[], index: number): HistoryStep {
  return { draft: entries[index]!, position: { index } };
}

export function historyStep(input: HistoryKey): HistoryStep | null {
  const { key, draft, selectionStart, selectionEnd, entries, position } = input;
  if (selectionStart !== selectionEnd || entries.length === 0) return null;
  if (!isRecalled(draft, entries, position)) {
    return key === 'ArrowUp' && draft === '' ? recall(entries, entries.length - 1) : null;
  }
  const index = position!.index;
  const atEnd = selectionStart === draft.length;
  if (key === 'ArrowUp') {
    const onFirstLine = !draft.slice(0, selectionStart).includes('\n');
    return index > 0 && (atEnd || onFirstLine) ? recall(entries, index - 1) : null;
  }
  if (draft.slice(selectionEnd).includes('\n')) return null;
  return index + 1 < entries.length ? recall(entries, index + 1) : { draft: '', position: null };
}
