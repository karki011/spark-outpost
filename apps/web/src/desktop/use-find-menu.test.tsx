// @vitest-environment jsdom
import { cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { findCommandOf } from '../ui/find-keys.ts';
import { MAC } from '../ui/shortcuts.ts';
import { useFindMenu } from './use-find-menu.ts';

let choose: (command: unknown) => void;
let heard: { command: string | null; target: EventTarget | null }[];

const onKey = (event: KeyboardEvent) =>
  heard.push({ command: findCommandOf(event), target: event.target });

beforeEach(() => {
  heard = [];
  const listeners = new Set<(command: unknown) => void>();
  choose = (command) => listeners.forEach((listener) => listener(command));
  Object.assign(window, {
    sparkDesktop: {
      menu: {
        onCommand: (listener: (command: unknown) => void) => {
          listeners.add(listener);
          return () => listeners.delete(listener);
        },
      },
    },
  });
  window.addEventListener('keydown', onKey);
});

afterEach(() => {
  cleanup();
  window.removeEventListener('keydown', onKey);
  Reflect.deleteProperty(window, 'sparkDesktop');
  document.body.replaceChildren();
});

function focusInput(className = ''): HTMLInputElement {
  const box = document.createElement('div');
  box.className = className;
  const input = document.createElement('input');
  box.append(input);
  document.body.append(box);
  input.focus();
  return input;
}

describe('a Find command from the Edit menu', () => {
  it('reaches the focused element as its own key, once', () => {
    renderHook(() => useFindMenu());
    const input = focusInput();
    for (const command of ['find', 'find-next', 'find-previous']) choose(command);
    expect(heard).toEqual([
      { command: 'find', target: input },
      { command: 'find-next', target: input },
      { command: 'find-previous', target: input },
    ]);
  });

  it('sends Use Selection for Find only where it has a key', () => {
    renderHook(() => useFindMenu());
    choose('find-selection');
    expect(heard.map((key) => key.command)).toEqual(MAC ? ['find-selection'] : []);
  });

  it('never reaches a focused terminal', () => {
    renderHook(() => useFindMenu());
    const input = focusInput('xterm');
    let typed = 0;
    input.addEventListener('keydown', () => (typed += 1));
    choose('find');
    expect(typed).toBe(0);
    expect(heard).toEqual([{ command: 'find', target: document.body }]);
  });

  it('ignores other menu commands, and stops once unmounted', () => {
    const hook = renderHook(() => useFindMenu());
    choose('new-chat');
    choose(null);
    hook.unmount();
    choose('find');
    expect(heard).toEqual([]);
  });
});
