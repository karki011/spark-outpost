import { useSyncExternalStore } from 'react';

interface PendingMessage {
  text: string;
  messageId: string;
  uncertain: boolean;
}

const drafts = new Map<string, string>();
const pendingMessages = new Map<string, PendingMessage>();
const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function setCloudDraft(chatId: string, text: string) {
  if (text === '') drafts.delete(chatId);
  else drafts.set(chatId, text);
  for (const listener of listeners) listener();
}

export function clearCloudDraft(chatId: string, sentText: string) {
  if (drafts.get(chatId) === sentText) setCloudDraft(chatId, '');
}

export function useCloudDraft(chatId: string): string {
  return useSyncExternalStore(subscribe, () => drafts.get(chatId) ?? '');
}

export function cloudMessageId(chatId: string, text: string): string {
  const pending = pendingMessages.get(chatId);
  if (pending?.text === text) return pending.messageId;
  const messageId = crypto.randomUUID();
  pendingMessages.set(chatId, { text, messageId, uncertain: false });
  return messageId;
}

export function settleCloudMessage(chatId: string, messageId: string) {
  if (pendingMessages.get(chatId)?.messageId === messageId) pendingMessages.delete(chatId);
}

export function failCloudMessage(chatId: string, messageId: string, refused: boolean) {
  const pending = pendingMessages.get(chatId);
  if (pending?.messageId !== messageId) return;
  if (!refused) pending.uncertain = true;
  else if (!pending.uncertain) pendingMessages.delete(chatId);
}
