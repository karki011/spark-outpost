import { needsInput, type ConversationSummary } from '@spark-outpost/contracts';
import { isRunning } from '../../conversations/row-state.ts';
import { recencyLabel } from '../../conversations/recency.ts';
import { MAC } from '../../ui/shortcuts.ts';

export const SHOWN_ROWS = 8;

export function showsCards(count: number): boolean {
  return count <= SHOWN_ROWS;
}

type Chord = Pick<
  KeyboardEvent,
  'code' | 'metaKey' | 'ctrlKey' | 'altKey' | 'shiftKey' | 'isComposing'
>;

export function switcherStep(event: Chord, mac: boolean = MAC): 1 | -1 | null {
  if (!mac || !event.metaKey || event.ctrlKey || event.altKey || event.isComposing) return null;
  if (event.code !== 'Backquote') return null;
  return event.shiftKey ? -1 : 1;
}

export function menuStep(command: string, mac: boolean = MAC): 1 | -1 | null {
  if (!mac) return null;
  if (command === 'switch-chat-next') return 1;
  return command === 'switch-chat-previous' ? -1 : null;
}

export function releasesSwitcher(event: Pick<KeyboardEvent, 'key'>): boolean {
  return event.key === 'Meta';
}

export type SwitcherKey =
  | { kind: 'step'; by: 1 | -1 }
  | { kind: 'row'; row: number }
  | { kind: 'needs' }
  | { kind: 'open' }
  | { kind: 'find' }
  | { kind: 'close' };

export function switcherKey(event: Chord, mac: boolean = MAC): SwitcherKey | null {
  const by = switcherStep(event, mac);
  if (by) return { kind: 'step', by };
  if (event.code === 'Escape') return { kind: 'close' };
  if (event.code === 'Enter') return { kind: 'open' };
  if (event.code === 'ArrowDown' || event.code === 'ArrowRight') return { kind: 'step', by: 1 };
  if (event.code === 'ArrowUp' || event.code === 'ArrowLeft') return { kind: 'step', by: -1 };
  if (event.code === 'KeyN') return { kind: 'needs' };
  if (event.code === 'KeyK') return { kind: 'find' };
  const digit = /^Digit([1-8])$/.exec(event.code);
  return digit ? { kind: 'row', row: Number(digit[1]) - 1 } : null;
}

export function notedRecent(recent: readonly string[], id: string): string[] {
  return [id, ...recent.filter((other) => other !== id)];
}

function belongs(
  chat: ConversationSummary,
  recent: ReadonlySet<string>,
  currentId: string | null,
  now: number,
): boolean {
  if (chat.archivedAt) return false;
  if (chat.id === currentId || recent.has(chat.id)) return true;
  if (needsInput(chat) || isRunning(chat)) return true;
  return recencyLabel(chat.updatedAt, now) === 'Today';
}

export function switcherChats(
  chats: readonly ConversationSummary[],
  recent: readonly string[],
  currentId: string | null,
  now: number = Date.now(),
): ConversationSummary[] {
  const order = currentId ? notedRecent(recent, currentId) : recent;
  const rank = new Map(order.map((id, index) => [id, index]));
  const rankOf = (chat: ConversationSummary) => rank.get(chat.id) ?? order.length;
  const shownBefore = new Set(recent);
  return chats
    .filter((chat) => belongs(chat, shownBefore, currentId, now))
    .toSorted((a, b) => rankOf(a) - rankOf(b) || b.updatedAt.localeCompare(a.updatedAt));
}

export function stepped(index: number, by: 1 | -1, count: number): number {
  if (count === 0) return 0;
  return (index + by + count) % count;
}

export function firstChoice(
  ids: readonly string[],
  currentId: string | null,
  by: 1 | -1,
): number | null {
  if (ids[0] === currentId) return ids.length > 1 ? stepped(0, by, ids.length) : null;
  if (ids.length === 0) return null;
  return by === 1 ? 0 : ids.length - 1;
}

export function nextNeeding(chats: readonly ConversationSummary[], index: number): number {
  for (let offset = 1; offset <= chats.length; offset += 1) {
    const at = (index + offset) % chats.length;
    if (needsInput(chats[at]!)) return at;
  }
  return index;
}

export function windowStart(index: number, count: number, size: number = SHOWN_ROWS): number {
  if (count <= size) return 0;
  return Math.min(Math.max(0, index - size + 1), count - size);
}
