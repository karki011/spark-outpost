// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { SoundControls } from './SoundControls.tsx';
import { readMix, valleySound } from './sound.ts';

vi.mock('./sound.ts', async (load) => ({
  ...(await load<Record<string, unknown>>()),
  valleySound: vi.fn(),
}));

afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.clearAllMocks();
  vi.useRealTimers();
});

const initial = {
  active: true,
  lodge: null,
  moving: true,
  riding: false,
  open: false,
  onOpenChange: vi.fn(),
};

it('starts silently, suspends audio and footfalls outside the valley and disposes on exit', () => {
  vi.useFakeTimers();
  const audio = { update: vi.fn(), greet: vi.fn(), step: vi.fn(), dispose: vi.fn() };
  vi.mocked(valleySound).mockReturnValue(audio);
  const view = render(<SoundControls {...initial} />);
  expect(valleySound).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Valley sound' }));
  expect(audio.step).toHaveBeenCalledTimes(1);
  view.rerender(<SoundControls {...initial} active={false} />);
  expect(audio.update).toHaveBeenLastCalledWith(readMix(), false);
  vi.advanceTimersByTime(1000);
  expect(audio.step).toHaveBeenCalledTimes(1);
  view.unmount();
  expect(audio.dispose).toHaveBeenCalledTimes(1);
});

it('remembers greetings and plays only on a new arrival', () => {
  const audio = { update: vi.fn(), greet: vi.fn(), step: vi.fn(), dispose: vi.fn() };
  vi.mocked(valleySound).mockReturnValue(audio);
  const view = render(<SoundControls {...initial} open />);
  fireEvent.click(screen.getByRole('radio', { name: 'Greet on arrival' }));
  expect(readMix().greetings).toBe(true);
  fireEvent.click(screen.getByRole('button', { name: 'Preview voice' }));
  expect(audio.greet).toHaveBeenCalledWith(true);
  view.rerender(<SoundControls {...initial} lodge={0} />);
  view.rerender(<SoundControls {...initial} lodge={0} open />);
  view.rerender(<SoundControls {...initial} lodge={0} />);
  expect(audio.greet).toHaveBeenCalledTimes(2);
});
