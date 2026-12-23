// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import type { VoiceEvent } from '@spark-outpost/contracts';
import { MicButton } from './MicButton.tsx';
import type { DictationState } from './use-dictation.ts';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function setup(reduced = false) {
  const listeners = new Set<(event: VoiceEvent) => void>();
  const onEvent = (callback: (event: VoiceEvent) => void) => {
    listeners.add(callback);
    return () => listeners.delete(callback);
  };
  vi.stubGlobal('sparkDesktop', { speech: { onEvent } });
  vi.stubGlobal('matchMedia', () => ({
    matches: reduced,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
  const toggle = vi.fn();
  const button = (state: DictationState) => (
    <MicButton
      dictation={{
        available: true,
        active: state.phase !== 'idle',
        problem: null,
        cancel: vi.fn(),
        finish: vi.fn(),
        toggle,
        state,
      }}
    />
  );
  const view = render(button({ phase: 'listening', id: 'a', partial: 'Hello' }));
  return {
    listeners,
    toggle,
    show: (state: DictationState) => view.rerender(button(state)),
    glow: () => view.container.querySelector<HTMLElement>('.mic-glow'),
    level: (id: string) => listeners.forEach((fn) => fn({ kind: 'level', id, level: 0.7 })),
  };
}

it('glows only for the current recording and stops as soon as transcription starts', () => {
  const { listeners, toggle, show, glow, level } = setup();
  expect(screen.getByRole('status').textContent).toBe('Hello');
  level('other');
  expect(glow()?.style.getPropertyValue('--mic-level')).toBe('');
  level('a');
  expect(glow()?.style.getPropertyValue('--mic-level')).toBe('0.7');
  show({ phase: 'listening', id: 'b', partial: '' });
  level('a');
  expect(glow()?.style.getPropertyValue('--mic-level')).toBe('');
  fireEvent.click(screen.getByRole('button', { name: 'Stop dictating' }));
  expect(toggle).toHaveBeenCalledWith();
  show({ phase: 'working', id: 'b', partial: '' });
  expect(listeners.size).toBe(0);
  expect(glow()).toBeNull();
  expect(
    screen.getByRole('button', { name: 'Transcribing dictation' }).querySelector('.scout'),
  ).toBeTruthy();
  show({ phase: 'idle' });
  expect(screen.getByRole('button', { name: 'Dictate' }).querySelector('.scout')).toBeNull();
});

it('shows a static Scout without listening for levels when motion is reduced', () => {
  const { listeners, glow } = setup(true);
  expect(listeners.size).toBe(0);
  expect(glow()).toBeNull();
  expect(
    screen.getByRole('button', { name: 'Stop dictating' }).querySelector('.scout'),
  ).toBeTruthy();
});
