import { EventEmitter } from 'node:events';
import { setImmediate } from 'node:timers/promises';
import type { BrowserWindow } from 'electron';
import { expect, it } from 'vitest';
import { watchWindowVisibility } from './window-visibility.ts';

it('reports the native window on request and as it leaves and returns to the screen', async () => {
  const window = Object.assign(new EventEmitter(), {
    visible: true,
    minimized: true,
    closed: false,
    isVisible: () => window.visible,
    isMinimized: () => window.minimized,
    isDestroyed: () => window.closed,
  });
  const states: boolean[] = [];
  const report = watchWindowVisibility(window as unknown as BrowserWindow, (on) => states.push(on));
  report();
  expect(states).toEqual([false]);
  window.emit('restore');
  window.minimized = false;
  await setImmediate();
  window.emit('blur');
  await setImmediate();
  expect(states).toEqual([false, true]);
  window.visible = false;
  window.emit('hide');
  await setImmediate();
  window.visible = true;
  window.emit('show');
  await setImmediate();
  window.minimized = true;
  window.emit('minimize');
  await setImmediate();
  window.emit('restore');
  window.closed = true;
  window.emit('closed');
  await setImmediate();
  expect(states).toEqual([false, true, false, true, false]);
  expect(window.listenerCount('show')).toBe(0);
});

it('handles macOS hiding the window without Electron show or hide events', async () => {
  let visible = true;
  const win = Object.assign(new EventEmitter(), {
    isVisible: () => visible,
    isMinimized: () => false,
    isDestroyed: () => false,
  });
  const listeners = new Map<number, { name: string | null; fire: () => void }>();
  const states: boolean[] = [];
  let id = 0;
  const report = watchWindowVisibility(win as unknown as BrowserWindow, (v) => states.push(v), {
    subscribeLocalNotification(name, cb) {
      listeners.set(++id, { name, fire: () => cb(name ?? '', {}, '') });
      return id;
    },
    unsubscribeLocalNotification(token) {
      listeners.delete(token);
    },
  });
  report();
  async function notify(event: string) {
    for (const { name, fire } of listeners.values()) if (name === event) fire();
    await setImmediate();
  }
  visible = false;
  await notify('NSWindowDidOrderOffScreenNotification');
  await notify('NSApplicationDidHideNotification');
  visible = true;
  await notify('NSWindowDidLayoutNotification');
  expect(states).toEqual([true, false, true]);
  win.emit('closed');
  expect(listeners.size).toBe(0);
});
