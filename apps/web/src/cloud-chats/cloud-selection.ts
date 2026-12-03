import { useSyncExternalStore } from 'react';
import type { StartCloudChatRequest } from '@spark-outpost/contracts';

interface CloudSelection {
  openId: string | null;
  targets: ReadonlyMap<string, string>;
  notes: ReadonlyMap<string, string>;
}

let state: CloudSelection = { openId: null, targets: new Map(), notes: new Map() };
const listeners = new Set<() => void>();

function update(next: Partial<CloudSelection>): void {
  state = { ...state, ...next };
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function withEntry(
  map: ReadonlyMap<string, string>,
  key: string,
  value: string | null,
): Map<string, string> {
  const next = new Map(map);
  if (value === null) next.delete(key);
  else next.set(key, value);
  return next;
}

export function openCloudChat(id: string): void {
  update({ openId: id });
}

export function closeCloudChat(id: string | null = null): void {
  if (state.openId === null) return;
  if (id !== null && state.openId !== id) return;
  update({ openId: null });
}

export function useOpenCloudChatId(): string | null {
  return useSyncExternalStore(subscribe, () => state.openId);
}

export function chooseCloudTarget(conversationId: string, connectionId: string | null): void {
  update({
    targets: withEntry(state.targets, conversationId, connectionId),
    notes: withEntry(state.notes, conversationId, null),
  });
}

export function cloudTargetOf(conversationId: string): string | null {
  return state.targets.get(conversationId) ?? null;
}

export function useCloudTarget(conversationId: string): string | null {
  return useSyncExternalStore(subscribe, () => state.targets.get(conversationId) ?? null);
}

export function noteCloudSend(conversationId: string, note: string | null): void {
  update({ notes: withEntry(state.notes, conversationId, note) });
}

export function useCloudSendNote(conversationId: string): string | null {
  return useSyncExternalStore(subscribe, () => state.notes.get(conversationId) ?? null);
}

export type CloudStartBody = Omit<StartCloudChatRequest, 'id' | 'messageId'>;

export interface PendingCloudStart {
  key: string;
  id: string;
  messageId: string;
  request: CloudStartBody;
}

const pendingStarts = new Map<string, PendingCloudStart>();

export function heldCloudStart(conversationId: string): PendingCloudStart | null {
  return pendingStarts.get(conversationId) ?? null;
}

export function holdCloudStart(
  conversationId: string,
  key: string,
  request: CloudStartBody,
): PendingCloudStart {
  const start = {
    key,
    id: crypto.randomUUID(),
    messageId: crypto.randomUUID(),
    request,
  };
  pendingStarts.set(conversationId, start);
  return start;
}

const sendingStarts = new Set<string>();

export function claimCloudSend(conversationId: string): boolean {
  if (sendingStarts.has(conversationId)) return false;
  sendingStarts.add(conversationId);
  return true;
}

export function releaseCloudSend(conversationId: string): void {
  sendingStarts.delete(conversationId);
}

export function forgetCloudStart(conversationId: string, id: string): void {
  if (pendingStarts.get(conversationId)?.id === id) pendingStarts.delete(conversationId);
}
