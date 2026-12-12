// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { LIST_WIDTH, ListResizer, useListWidth } from './ListResizer.tsx';

function List() {
  const { width, setWidth, style } = useListWidth();
  return (
    <section className="rv-list" style={style}>
      <ListResizer width={width} onWidth={setWidth} />
    </section>
  );
}

const handle = () => screen.getByRole('separator', { name: 'Resize list' });
const shown = () => handle().getAttribute('aria-valuenow');
const stored = () => localStorage.getItem(LIST_WIDTH.key);

beforeEach(() => localStorage.clear());
afterEach(cleanup);

describe('the list’s resize handle', () => {
  it('is a focusable vertical separator from 280 to 560, at 468 until moved', () => {
    render(<List />);
    expect(handle().getAttribute('aria-orientation')).toBe('vertical');
    expect(handle().getAttribute('aria-valuemin')).toBe('280');
    expect(handle().getAttribute('aria-valuemax')).toBe('560');
    expect(shown()).toBe('468');
    expect(handle().tabIndex).toBe(0);
    expect(stored()).toBeNull();
  });

  it('steps 16 pixels with the arrow keys and remembers the width', () => {
    render(<List />);
    fireEvent.keyDown(handle(), { key: 'ArrowRight' });
    expect(shown()).toBe('484');
    expect(stored()).toBe('484');
    fireEvent.keyDown(handle(), { key: 'ArrowLeft' });
    fireEvent.keyDown(handle(), { key: 'ArrowLeft' });
    expect(shown()).toBe('452');
    expect(
      document.querySelector<HTMLElement>('.rv-list')?.style.getPropertyValue('--rv-list-w'),
    ).toBe('452px');
  });

  it('stops at its limits', () => {
    render(<List />);
    fireEvent.keyDown(handle(), { key: 'Home' });
    expect(shown()).toBe('280');
    fireEvent.keyDown(handle(), { key: 'ArrowLeft' });
    expect(shown()).toBe('280');
    fireEvent.keyDown(handle(), { key: 'End' });
    fireEvent.keyDown(handle(), { key: 'ArrowRight' });
    expect(shown()).toBe('560');
  });

  it('starts at the remembered width and resets on a double-click', () => {
    localStorage.setItem(LIST_WIDTH.key, '540');
    render(<List />);
    expect(shown()).toBe('540');
    fireEvent.doubleClick(handle());
    expect(shown()).toBe('468');
    expect(stored()).toBeNull();
  });
});
