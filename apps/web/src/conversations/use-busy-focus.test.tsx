// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { useBusyFocus } from './use-busy-focus.ts';

afterEach(cleanup);

function Busy({ ids }: { ids: readonly string[] }) {
  const { listRef, headRef, onFocus, onBlur } = useBusyFocus(ids);
  return (
    <div>
      <button type="button" ref={headRef}>
        Project
      </button>
      <ul ref={listRef}>
        {ids.map((id) => (
          <li key={id}>
            <button type="button" data-busy-chat={id} onFocus={onFocus} onBlur={onBlur}>
              {id}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

describe('useBusyFocus', () => {
  it('moves focus to the row after the one that left', () => {
    const { rerender } = render(<Busy ids={['A', 'B', 'C']} />);
    screen.getByRole('button', { name: 'B' }).focus();
    rerender(<Busy ids={['A', 'C']} />);
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'C' }));
  });

  it('follows the focused row when a row before it leaves first', () => {
    const { rerender } = render(<Busy ids={['A', 'B', 'C', 'D']} />);
    screen.getByRole('button', { name: 'B' }).focus();
    rerender(<Busy ids={['B', 'C', 'D']} />);
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'B' }));
    rerender(<Busy ids={['C', 'D']} />);
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'C' }));
  });

  it('falls back to the project head when the last row leaves', () => {
    const { rerender } = render(<Busy ids={['A']} />);
    screen.getByRole('button', { name: 'A' }).focus();
    rerender(<Busy ids={[]} />);
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Project' }));
  });
});
