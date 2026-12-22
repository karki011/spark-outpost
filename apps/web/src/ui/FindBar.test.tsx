// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FindBar, type FindBarProps } from './FindBar.tsx';

afterEach(cleanup);

function bar(props: Partial<FindBarProps> = {}) {
  return (
    <FindBar
      label="Find in chat"
      text="plan"
      found={{ active: 3, matches: 12 }}
      maxLength={200}
      focusRequest={0}
      onText={() => undefined}
      onStep={() => undefined}
      onClose={() => undefined}
      {...props}
    />
  );
}

const input = () => screen.getByRole<HTMLInputElement>('searchbox', { name: 'Find in chat' });
const button = (name: string) => screen.getByRole<HTMLButtonElement>('button', { name });
const count = () => screen.getByRole('status').textContent;

describe('FindBar', () => {
  it('steps forward on Enter, back on Shift-Enter and with its buttons', () => {
    const onStep = vi.fn();
    render(bar({ onStep }));
    fireEvent.keyDown(input(), { key: 'Enter' });
    fireEvent.keyDown(input(), { key: 'Enter', shiftKey: true });
    fireEvent.click(button('Next match'));
    fireEvent.click(button('Previous match'));
    expect(onStep.mock.calls).toEqual([[1], [-1], [1], [-1]]);
  });

  it('leaves Enter and Escape to an input method that is composing', () => {
    const onStep = vi.fn();
    const onClose = vi.fn();
    render(bar({ onStep, onClose }));
    fireEvent.keyDown(input(), { key: 'Enter', isComposing: true });
    fireEvent.keyDown(input(), { key: 'Escape', isComposing: true });
    expect(onStep).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('closes on Escape from any control and keeps the key from the page', () => {
    const onClose = vi.fn();
    const onWindowKey = vi.fn();
    window.addEventListener('keydown', onWindowKey);
    render(bar({ onClose }));
    expect(fireEvent.keyDown(input(), { key: 'Escape' })).toBe(false);
    expect(fireEvent.keyDown(button('Next match'), { key: 'Escape' })).toBe(false);
    window.removeEventListener('keydown', onWindowKey);
    expect(onClose).toHaveBeenCalledTimes(2);
    expect(onWindowKey).not.toHaveBeenCalled();
  });

  it('takes focus and selects the text only for a focus request', () => {
    const { rerender } = render(bar());
    expect(document.activeElement).toBe(document.body);
    rerender(bar({ focusRequest: 1 }));
    expect(document.activeElement).toBe(input());
    expect([input().selectionStart, input().selectionEnd]).toEqual([0, 4]);
    input().blur();
    rerender(bar({ focusRequest: 1, found: { active: 4, matches: 12 } }));
    expect(document.activeElement).toBe(document.body);
    rerender(bar({ focusRequest: 2 }));
    expect(document.activeElement).toBe(input());
  });

  it('shows a count that is still growing as unfinished', () => {
    const { rerender } = render(bar({ searching: true }));
    expect(count()).toBe('3 of 12+');
    rerender(bar({ searching: true, found: { active: 0, matches: 0 } }));
    expect(count()).toBe('Searching…');
    rerender(bar({ found: { active: 0, matches: 0 } }));
    expect(count()).toBe('No matches');
    rerender(bar({ searching: true, text: '', found: null }));
    expect(count()).toBe('');
  });

  it('has nothing to step through without text', () => {
    render(bar({ text: '', found: null }));
    expect(button('Next match').disabled).toBe(true);
    expect(button('Previous match').disabled).toBe(true);
    expect(button('Close find').disabled).toBe(false);
  });
});
