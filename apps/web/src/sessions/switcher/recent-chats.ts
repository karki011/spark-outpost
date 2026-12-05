import { notedRecent } from './switcher-model.ts';

let recent: readonly string[] = [];

export function noteChatShown(id: string): void {
  recent = notedRecent(recent, id);
}

export function recentChats(): readonly string[] {
  return recent;
}
