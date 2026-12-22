import type { FindCommand } from '@spark-outpost/contracts';
import { MAC } from './shortcuts.ts';

type FindChord = Pick<
  KeyboardEvent,
  'code' | 'metaKey' | 'ctrlKey' | 'shiftKey' | 'altKey' | 'isComposing'
>;

export function findCommandOf(event: FindChord, mac = MAC): FindCommand | null {
  if (event.isComposing || event.altKey) return null;
  if (!mac && event.code === 'F3' && !event.ctrlKey && !event.metaKey) {
    return event.shiftKey ? 'find-previous' : 'find-next';
  }
  const primary = mac ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey;
  if (!primary) return null;
  if (event.code === 'KeyF') return event.shiftKey ? null : 'find';
  if (!mac) return null;
  if (event.code === 'KeyG') return event.shiftKey ? 'find-previous' : 'find-next';
  return event.code === 'KeyE' && !event.shiftKey ? 'find-selection' : null;
}

export function findKeyInit(command: FindCommand, mac = MAC): KeyboardEventInit | null {
  const base: KeyboardEventInit = {
    bubbles: true,
    cancelable: true,
    metaKey: mac,
    ctrlKey: !mac,
  };
  if (command === 'find') return { ...base, key: 'f', code: 'KeyF' };
  if (command === 'find-selection') return mac ? { ...base, key: 'e', code: 'KeyE' } : null;
  const shiftKey = command === 'find-previous';
  if (mac) return { ...base, key: 'g', code: 'KeyG', shiftKey };
  return { ...base, key: 'F3', code: 'F3', ctrlKey: false, shiftKey };
}
